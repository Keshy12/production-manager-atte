<?php

use Atte\Api\GoogleSheets;
use Atte\DB\MsaDB;
use Atte\Utils\Locker;

$locker = new Locker('bom_count_smd_gs_upload.lock');

if ($locker->isLocked()) {
    exit("Process is already running.");
}

try {
    $locker->lock();

    $googleSheets = new GoogleSheets();
    $MsaDB = MsaDB::getInstance();

    // 1. Load BOM defaults for THT (SKU BOM has no default, active version is used)
    $thtInfo = $MsaDB->query("SELECT id, default_bom_id FROM list__tht", \PDO::FETCH_ASSOC);
    $thtDefaultBom = [];
    foreach ($thtInfo as $row) $thtDefaultBom[$row['id']] = $row['default_bom_id'];

    // Fallback BOMs (lowest active) for THT devices without a default BOM
    $thtFallback = $MsaDB->query(
        "SELECT tht_id, MIN(id) AS bom_id FROM bom__tht WHERE isActive = 1 GROUP BY tht_id",
        \PDO::FETCH_ASSOC
    );
    $thtFallbackBom = [];
    foreach ($thtFallback as $row) $thtFallbackBom[$row['tht_id']] = $row['bom_id'];

    // 2. Load all flat BOM rows grouped by owner BOM (one query instead of one per node)
    $flatRows = $MsaDB->query(
        "SELECT bom_sku_id, bom_tht_id, bom_smd_id, parts_id, smd_id, tht_id, sku_id, quantity FROM bom__flat",
        \PDO::FETCH_ASSOC
    );
    $flat = [];
    foreach ($flatRows as $row) {
        if (!empty($row['bom_sku_id'])) {
            $flat['sku_' . $row['bom_sku_id']][] = $row;
        } elseif (!empty($row['bom_tht_id'])) {
            $flat['tht_' . $row['bom_tht_id']][] = $row;
        } elseif (!empty($row['bom_smd_id'])) {
            $flat['smd_' . $row['bom_smd_id']][] = $row;
        }
    }

    // Active SKU BOMs (lowest id wins, same rule as the flat SKU export)
    $skuBom = $MsaDB->query(
        "SELECT sku_id, MIN(id) AS bom_id FROM bom__sku WHERE isActive = 1 GROUP BY sku_id",
        \PDO::FETCH_ASSOC
    );
    $skuBomByDevice = [];
    foreach ($skuBom as $row) $skuBomByDevice[$row['sku_id']] = $row['bom_id'];

    /**
     * Collects total SMD quantity and a per-SMD-type breakdown for a BOM node.
     * SMD appear only inside THT BOMs, so SKU -> THT -> SMD and SKU -> SKU -> ... paths
     * have to be expanded recursively, multiplying quantities on the way down.
     *
     * @return array ['total' => float, 'types' => [smdId => qty]]
     */
    $countSmd = function ($type, $deviceId, $multiplier, $visited = []) use (&$countSmd, &$flat, &$skuBomByDevice, &$thtDefaultBom, &$thtFallbackBom) {
        $key = $type . '_' . $deviceId;
        if (isset($visited[$key])) return ['total' => 0.0, 'types' => []]; // cycle guard
        $visited[$key] = true;

        if ($type === 'sku') {
            $bomId = $skuBomByDevice[$deviceId] ?? null;
            $rows = $bomId ? ($flat['sku_' . $bomId] ?? []) : [];
        } else {
            $bomId = $thtDefaultBom[$deviceId] ?? null;
            if (!$bomId) $bomId = $thtFallbackBom[$deviceId] ?? null;
            $rows = $bomId ? ($flat['tht_' . $bomId] ?? []) : [];
        }

        $total = 0.0;
        $types = [];
        foreach ($rows as $row) {
            $qty = (float)$row['quantity'] * $multiplier;

            if (!empty($row['smd_id'])) {
                // Leaf: SMD board used by this BOM
                $total += $qty;
                $types[$row['smd_id']] = ($types[$row['smd_id']] ?? 0.0) + $qty;
            } elseif (!empty($row['sku_id'])) {
                $sub = $countSmd('sku', $row['sku_id'], $qty, $visited);
                $total += $sub['total'];
                foreach ($sub['types'] as $smdId => $subQty) {
                    $types[$smdId] = ($types[$smdId] ?? 0.0) + $subQty;
                }
            } elseif (!empty($row['tht_id'])) {
                $sub = $countSmd('tht', $row['tht_id'], $qty, $visited);
                $total += $sub['total'];
                foreach ($sub['types'] as $smdId => $subQty) {
                    $types[$smdId] = ($types[$smdId] ?? 0.0) + $subQty;
                }
            }
        }
        return ['total' => $total, 'types' => $types];
    };

    // SMD names + their own BOM (OUT_SMD = number of components the SMD is built of)
    $smdInfo = $MsaDB->query("SELECT id, name, default_bom_id FROM list__smd", \PDO::FETCH_ASSOC);
    $smdNames = [];
    $smdDefaultBom = [];
    foreach ($smdInfo as $row) {
        $smdNames[$row['id']] = $row['name'];
        $smdDefaultBom[$row['id']] = $row['default_bom_id'];
    }

    // Fallback BOMs (lowest active) for SMD devices without a default BOM
    $smdFallback = $MsaDB->query(
        "SELECT smd_id, MIN(id) AS bom_id FROM bom__smd WHERE isActive = 1 GROUP BY smd_id",
        \PDO::FETCH_ASSOC
    );
    $smdFallbackBom = [];
    foreach ($smdFallback as $row) $smdFallbackBom[$row['smd_id']] = $row['bom_id'];

    // OUT_SMD per SMD device: sum of component quantities in that SMD's BOM
    // (an SMD BOM contains parts only, so the sum is the number of components)
    $outSmd = [];
    foreach ($smdInfo as $row) {
        $bomId = $row['default_bom_id'] ?: ($smdFallbackBom[$row['id']] ?? null);
        if (!$bomId) {
            $outSmd[$row['id']] = null; // no BOM at all - OUT_SMD unknown
            continue;
        }
        $sum = 0.0;
        foreach ($flat['smd_' . $bomId] ?? [] as $bomRow) {
            $sum += (float)$bomRow['quantity'];
        }
        $outSmd[$row['id']] = $sum;
    }

    // 3. Build the sheet payload
    $devices = $MsaDB->query(
        "SELECT id, name, description FROM list__sku WHERE isActive = 1 AND name NOT LIKE '%_INTER' ORDER BY name ASC",
        \PDO::FETCH_ASSOC
    );

    $result = [
        ["SKU", "Opis", "Liczba Typów", "Typy SMD", "Suma komponentów"]
    ];

    foreach ($devices as $device) {
        $smd = $countSmd('sku', $device['id'], 1.0);
        if ($smd['total'] <= 0) continue; // SKU without SMD boards is not listed

        // Type breakdown: one SMD type per line, sorted by quantity desc.
        // Each line shows how many of that SMD the SKU needs and how many
        // components (OUT_SMD) that SMD is built of.
        arsort($smd['types']);
        $types = [];
        $componentsSum = 0.0;
        foreach ($smd['types'] as $smdId => $qty) {
            $name = $smdNames[$smdId] ?? "Unknown SMD ($smdId)";
            $qtyLabel = rtrim(rtrim(number_format($qty, 4, '.', ''), '0'), '.');
            $outSmdQty = $outSmd[$smdId] ?? null;
            $outLabel = $outSmdQty === null ? 'n/d' : rtrim(rtrim(number_format($outSmdQty, 4, '.', ''), '0'), '.');
            $types[] = $name . ' (' . $qtyLabel . ') — komponenty: ' . $outLabel;
            if ($outSmdQty !== null) $componentsSum += $qty * $outSmdQty;
        }

        $result[] = [
            $device['name'],
            (string)($device['description'] ?? ''),
            count($smd['types']),
            implode("\n", $types),
            round($componentsSum, 4)
        ];
    }

    // 4. Write to Google Sheet
    $spreadsheetId = '1dVUCdqrqaMKBEN_ol75SjiFODKelDKX0fqRaO94_ydM';
    $sheetName = 'ds_php_bom_count_smd';

    // RAW keeps the "\n" separators inside the "Typy SMD" cell as in-cell line breaks
    if ($googleSheets->writeToSheet($spreadsheetId, $sheetName, '', $result, 'RAW')) {
        echo "Successfully updated Google Sheet.\n";
    } else {
        throw new Exception("Failed to write data to Google Sheets");
    }

} catch (Exception $e) {
    echo "Error occurred: " . $e->getMessage() . "\n";
} finally {
    $locker->unlock();
}

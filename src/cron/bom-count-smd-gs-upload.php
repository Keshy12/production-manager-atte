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

    // 3. Build the sheet payload: one row per SKU
    $devices = $MsaDB->query(
        "SELECT id, name, description FROM list__sku WHERE isActive = 1 AND name NOT LIKE '%_INTER' ORDER BY name ASC",
        \PDO::FETCH_ASSOC
    );

    $formatQty = function ($value) {
        return rtrim(rtrim(number_format($value, 4, '.', ''), '0'), '.');
    };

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
            $outSmdQty = $outSmd[$smdId] ?? null;
            $outLabel = $outSmdQty === null ? 'n/d' : $formatQty($outSmdQty);
            $types[] = $name . ' (' . $formatQty($qty) . ') — komponenty: ' . $outLabel;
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

    $sheetId = $googleSheets->ensureSheet($spreadsheetId, $sheetName);
    if ($sheetId === false) {
        throw new Exception("Failed to prepare Google Sheet tab");
    }

    // RAW keeps the "\n" separators inside the "Typy SMD" cell as in-cell line breaks
    if (!$googleSheets->writeToSheet($spreadsheetId, $sheetName, '', $result, 'RAW')) {
        throw new Exception("Failed to write data to Google Sheets");
    }

    // 5. Readability formatting (re-applied on every run, idempotent)
    $columnWidths = [
        0 => 170, // SKU
        1 => 320, // Opis
        2 => 100, // Liczba Typów
        3 => 330, // Typy SMD
        4 => 140, // Suma komponentów
    ];
    $grey = ['red' => 0.93, 'green' => 0.93, 'blue' => 0.93];

    $requests = [];

    foreach ($columnWidths as $columnIndex => $pixelSize) {
        $requests[] = ['updateDimensionProperties' => [
            'range' => ['sheetId' => $sheetId, 'dimension' => 'COLUMNS', 'startIndex' => $columnIndex, 'endIndex' => $columnIndex + 1],
            'properties' => ['pixelSize' => $pixelSize],
            'fields' => 'pixelSize'
        ]];
    }

    // Header row + SKU column stay visible while scrolling
    $requests[] = ['updateSheetProperties' => [
        'properties' => ['sheetId' => $sheetId, 'gridProperties' => ['frozenRowCount' => 1, 'frozenColumnCount' => 1]],
        'fields' => 'gridProperties.frozenRowCount,gridProperties.frozenColumnCount'
    ]];

    // All cells: top-aligned (multi-line rows read from the top), clipped by default
    $requests[] = ['repeatCell' => [
        'range' => ['sheetId' => $sheetId, 'startColumnIndex' => 0, 'endColumnIndex' => 5],
        'cell' => ['userEnteredFormat' => ['verticalAlignment' => 'TOP', 'wrapStrategy' => 'CLIP', 'backgroundColor' => ['red' => 1, 'green' => 1, 'blue' => 1]]],
        'fields' => 'userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy,userEnteredFormat.backgroundColor'
    ]];

    // "Typy SMD": wrap so every SMD type is visible on its own line
    $requests[] = ['repeatCell' => [
        'range' => ['sheetId' => $sheetId, 'startRowIndex' => 1, 'startColumnIndex' => 3, 'endColumnIndex' => 4],
        'cell' => ['userEnteredFormat' => ['wrapStrategy' => 'WRAP']],
        'fields' => 'userEnteredFormat.wrapStrategy'
    ]];

    // Numeric columns centered
    $requests[] = ['repeatCell' => [
        'range' => ['sheetId' => $sheetId, 'startColumnIndex' => 2, 'endColumnIndex' => 3],
        'cell' => ['userEnteredFormat' => ['horizontalAlignment' => 'CENTER']],
        'fields' => 'userEnteredFormat.horizontalAlignment'
    ]];
    $requests[] = ['repeatCell' => [
        'range' => ['sheetId' => $sheetId, 'startColumnIndex' => 4, 'endColumnIndex' => 5],
        'cell' => ['userEnteredFormat' => ['horizontalAlignment' => 'CENTER']],
        'fields' => 'userEnteredFormat.horizontalAlignment'
    ]];

    // Header: bold, grey background, centered
    $requests[] = ['repeatCell' => [
        'range' => ['sheetId' => $sheetId, 'startRowIndex' => 0, 'endRowIndex' => 1, 'startColumnIndex' => 0, 'endColumnIndex' => 5],
        'cell' => ['userEnteredFormat' => [
            'textFormat' => ['bold' => true],
            'backgroundColor' => ['red' => 0.74, 'green' => 0.74, 'blue' => 0.74],
            'horizontalAlignment' => 'CENTER',
            'verticalAlignment' => 'MIDDLE'
        ]],
        'fields' => 'userEnteredFormat.textFormat.bold,userEnteredFormat.backgroundColor,userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment'
    ]];

    // Thin line under every SKU row so multi-line rows are easy to tell apart
    $requests[] = ['updateBorders' => [
        'range' => ['sheetId' => $sheetId, 'startRowIndex' => 0, 'endRowIndex' => count($result), 'startColumnIndex' => 0, 'endColumnIndex' => 5],
        'innerHorizontal' => ['style' => 'SOLID', 'color' => ['red' => 0.8, 'green' => 0.8, 'blue' => 0.8]],
        'bottom' => ['style' => 'SOLID', 'color' => ['red' => 0.8, 'green' => 0.8, 'blue' => 0.8]]
    ]];

    // Filter buttons on the header
    $requests[] = ['setBasicFilter' => [
        'filter' => ['range' => ['sheetId' => $sheetId, 'startRowIndex' => 0, 'startColumnIndex' => 0, 'endColumnIndex' => 5]]
    ]];

    // Alternating SKU shading - replace existing rules instead of stacking a new one every run
    $existingRules = $googleSheets->getConditionalFormatCount($spreadsheetId, $sheetId);
    for ($i = (int)$existingRules - 1; $i >= 0; $i--) {
        $requests[] = ['deleteConditionalFormatRule' => ['sheetId' => $sheetId, 'index' => $i]];
    }
    $requests[] = ['addConditionalFormatRule' => [
        'index' => 0,
        'rule' => [
            'ranges' => [['sheetId' => $sheetId, 'startRowIndex' => 1, 'startColumnIndex' => 0, 'endColumnIndex' => 5]],
            'booleanRule' => [
                'condition' => ['type' => 'CUSTOM_FORMULA', 'values' => [['userEnteredValue' => '=($A2<>"")*ISEVEN(ROW())']]],
                'format' => ['backgroundColor' => $grey]
            ]
        ]
    ]];

    if (!$googleSheets->batchUpdate($spreadsheetId, $requests)) {
        throw new Exception("Data written, but failed to apply sheet formatting");
    }

    echo "Successfully updated Google Sheet.\n";

} catch (Exception $e) {
    echo "Error occurred: " . $e->getMessage() . "\n";
} finally {
    $locker->unlock();
}

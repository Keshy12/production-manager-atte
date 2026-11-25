<?php
/**
 * AJAX endpoint dla strony /commissions — urządzenia z otwartymi zleceniami.
 *
 * Metoda: GET lub POST (bez parametrów).
 * Odpowiedź: application/json; charset=utf-8:
 *   {
 *     devices : [ {deviceType, deviceId, name, description, openCount, qtyTotal} ],
 *     scope   : {isAdmin, restricted}
 *   }
 *
 * Zasady:
 *   - otwarte = state IN ('active','completed') AND is_cancelled = 0.
 *   - admin widzi wszystko; non-admin tylko created_by = uid LUB odbiorca
 *     (EXISTS — bez JOIN commission__receivers).
 *   - deviceId = id z list__<typ> (nie id BOM-u); jeden wpis na (typ, id).
 *   - jedyne wejście to sesja — nic z żądania nie trafia do SQL.
 */
use Atte\DB\MsaDB;

if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . "/../../../config/config.php";
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// ------------------------------------------------------------------ autoryzacja
$isAdmin = isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;
$currentUserId = isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : 0;

if (!$isAdmin && $currentUserId <= 0) {
    http_response_code(403);
    echo json_encode(['error' => 'Brak uprawnień.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$MsaDB = MsaDB::getInstance();

try {
    $conds = [
        "cl.state IN ('active', 'completed')",
        "cl.is_cancelled = 0",
    ];
    if (!$isAdmin) {
        $uid = (int)$currentUserId;
        $conds[] = "(cl.created_by = $uid"
            . " OR EXISTS (SELECT 1 FROM commission__receivers cr_scope"
            . " WHERE cr_scope.commission_id = cl.id AND cr_scope.user_id = $uid))";
    }
    $where = implode(' AND ', $conds);

    $devices = [];
    foreach (['sku', 'tht', 'smd'] as $type) { // whitelist
        $rows = $MsaDB->query(
            "SELECT l.id AS device_id, l.name AS name, l.description AS description,
                    COUNT(*) AS open_count, COALESCE(SUM(cl.qty), 0) AS qty_total
               FROM `commission__list` cl
               JOIN `bom__$type` b ON b.id = cl.bom_id
               JOIN `list__$type` l ON l.id = b.{$type}_id
              WHERE cl.device_type = '$type' AND $where
              GROUP BY l.id, l.name, l.description",
            \PDO::FETCH_ASSOC
        );
        foreach ($rows as $row) {
            $devices[] = [
                'deviceType'  => $type,
                'deviceId'    => (int)$row['device_id'],
                'name'        => (string)($row['name'] ?? ''),
                'description' => (string)($row['description'] ?? ''),
                'openCount'   => (int)$row['open_count'],
                'qtyTotal'    => (int)$row['qty_total'],
            ];
        }
    }

    usort($devices, static function (array $a, array $b): int {
        return [$b['openCount'], $a['name']] <=> [$a['openCount'], $b['name']];
    });

    echo json_encode([
        'devices' => $devices,
        'scope'   => [
            'isAdmin'    => (bool)$isAdmin,
            'restricted' => !$isAdmin,
        ],
    ], JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    echo json_encode(['error' => 'Błąd: ' . $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
exit;

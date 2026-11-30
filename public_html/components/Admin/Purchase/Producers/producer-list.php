<?php
/**
 * List endpoint for the producers page (/admin/purchase/producers).
 *
 * Zwraca JSON: { success, rows, total, page, itemsPerPage, stats }.
 * Kontrakt jest stabilny — strona listy (producers-view.js) czyta
 * dokładnie te klucze. `stats` zawiera liczniki dla kafelków
 * (dwa wymiary: status oraz „Bez artykułów").
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\ProducerRepository;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// --- Auth gate ----------------------------------------------------------
if(!isset($_SESSION['isAdmin']) || $_SESSION['isAdmin'] !== true) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Brak uprawnień']);
    exit();
}

// --- Method gate --------------------------------------------------------
if($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Metoda nieobsługiwana']);
    exit();
}

// --- Read & sanitise filters ---
// hasArticles comes through as a literal string from jQuery's $.ajax
// (no JSON encoding). Whitelist true/false; anything else (including
// absent) is treated as null so the filter is a no-op.
$hasArticlesRaw = $_POST['hasArticles'] ?? null;
if (is_scalar($hasArticlesRaw) && ($hasArticlesRaw === 'true' || $hasArticlesRaw === '1')) {
    $hasArticles = true;
} elseif (is_scalar($hasArticlesRaw) && ($hasArticlesRaw === 'false' || $hasArticlesRaw === '0')) {
    $hasArticles = false;
} else {
    $hasArticles = null;
}

// search: przy `search[]=x` PHP daje tablicę — bez sprawdzenia typu
// trafiłaby do trim((string)…) i dawała "Array to string conversion"
// (B53). Tablica = brak filtra.
$searchRaw = $_POST['search'] ?? '';
$search = is_scalar($searchRaw) ? trim((string)$searchRaw) : '';

// Status whitelist — anything else falls back to the page default
// ('active'), a tampered client can't smuggle a literal into the SQL.
$allowedStatuses = ['all', 'active', 'inactive'];
$statusRaw = $_POST['status'] ?? 'active';
$status = is_scalar($statusRaw) && in_array($statusRaw, $allowedStatuses, true)
    ? $statusRaw
    : 'active';

$filters = [
    'status'      => $status,
    'search'      => $search,
    'hasArticles' => $hasArticles,
];

$page = isset($_POST['page']) && is_scalar($_POST['page']) ? (int)$_POST['page'] : 1;
// Single source of truth for the page size — the JS reads this value
// back from the response so the client and backend can never drift.
$itemsPerPage = 10;

try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new ProducerRepository($MsaDB);
    $result = $repo->search($filters, $page, $itemsPerPage);

    $rows = [];
    foreach ($result['rows'] as $p) {
        $rows[] = [
            'id'              => $p->id,
            'name'            => $p->name,
            'comment'         => $p->comment,
            'isActive'        => $p->isActive,
            'vendorPartCount' => $p->vendorPartCount,
        ];
    }

    // Stat tiles above the list. Each count = the current filters with
    // exactly one dimension overridden — the one the tile sets when
    // clicked — so a tile always shows what clicking it would return.
    $stats = [
        'active'     => $repo->count(array_merge($filters, ['status' => 'active'])),
        'inactive'   => $repo->count(array_merge($filters, ['status' => 'inactive'])),
        'noArticles' => $repo->count(array_merge($filters, ['hasArticles' => false])),
    ];

    echo json_encode([
        'success'      => true,
        'rows'         => $rows,
        'total'        => $result['total'],
        'page'         => $result['page'],
        'itemsPerPage' => $result['itemsPerPage'],
        'stats'        => $stats,
    ], JSON_UNESCAPED_UNICODE);
    exit();
} catch (\Throwable $e) {
    // Surowy komunikat bazy zostaje w logu serwera; do przeglądarki
    // wraca neutralny komunikat po polsku.
    error_log('producer-list error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Wystąpił błąd podczas ładowania listy']);
    exit();
}

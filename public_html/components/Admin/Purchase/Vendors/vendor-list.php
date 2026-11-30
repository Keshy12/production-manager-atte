<?php
/**
 * Endpoint AJAX: lista dostawców dla /admin/purchase/vendors.
 *
 * Wired at /public_html/components/Admin/Purchase/Vendors/vendor-list.php
 * — a real .php file under public_html/components so the .htaccess
 * POST rule (lines 7-9) stops further rewriting and Apache serves
 * it directly. Returns JSON (Content-Type: application/json) so the
 * client-side AJAX handler on vendors-view.js can render the table
 * together with the pagination controls without a page reload.
 * See AGENTS.md "AJAX endpoints (component-side)".
 *
 * Parametry (POST):
 *     status       string  'all' | 'active' | 'inactive' (domyślnie 'active')
 *     search       string  Fraza wyszukiwania (nazwa / adres / komentarz)
 *     hasArticles  string  'true' | 'false' — brak = brak filtra
 *     hasSuppliers string  'true' | 'false' — brak = brak filtra
 *     dateFrom     string  YYYY-MM-DD
 *     dateTo       string  YYYY-MM-DD
 *     page         int     Numer strony (1-based), domyślnie 1
 *
 * Odpowiedź (JSON, zawsze HTTP 200 poza bramkami 403/405):
 *     {
 *       "success":      true,
 *       "rows":         [ { id, name, address, additionalData, leadTimeDays,
 *                          comment, isActive, supplierCount, vendorPartCount } ],
 *       "total":        int,             // liczba wierszy przy tych samych filtrach
 *       "page":         int,             // efektywna strona
 *       "itemsPerPage": int,             // efektywna liczba wierszy na stronę
 *       "stats":        { active, inactive, noArticles, noSuppliers }
 *     }
 *
 * Błędy zwracane są jako {"success": false, "error": "…"} — komunikat
 * z bazy NIE trafia do payloadu (logowany jest po stronie serwera).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorRepository;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// --- Auth gate ----------------------------------------------------------
if (!isset($_SESSION['isAdmin']) || $_SESSION['isAdmin'] !== true) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Brak uprawnień']);
    exit();
}

// --- Method gate --------------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Metoda nieobsługiwana']);
    exit();
}

// --- Read & sanitise filters --------------------------------------------
// Wszystkie wartości są sprawdzane pod kątem typu: `search[]=x` trafia
// do trim((string)…) i daje "Array to string conversion" (B53).
$filterBool = static function ($raw) {
    if ($raw === 'true' || $raw === '1')  { return true; }
    if ($raw === 'false' || $raw === '0') { return false; }
    return null;
};

$readString = static function (string $key, string $default = ''): string {
    if (!isset($_POST[$key]) || !is_scalar($_POST[$key])) {
        return $default;
    }
    return trim((string)$_POST[$key]);
};

$filters = [
    'status'       => $readString('status', 'active'),
    'search'       => $readString('search'),
    'hasArticles'  => $filterBool($_POST['hasArticles']  ?? null),
    'hasSuppliers' => $filterBool($_POST['hasSuppliers'] ?? null),
    'dateFrom'     => $readString('dateFrom'),
    'dateTo'       => $readString('dateTo'),
];

// Status whitelist — anything else falls back to 'active' so a tampered
// client can't smuggle a literal into the SQL. Fallback jest zgodny
// z domyślnym filtrem strony (tylko aktywni dostawcy).
$allowedStatuses = ['all', 'active', 'inactive'];
if (!in_array($filters['status'], $allowedStatuses, true)) {
    $filters['status'] = 'active';
}

$page = isset($_POST['page']) && is_scalar($_POST['page']) ? (int)$_POST['page'] : 1;
// Single source of truth for the page size — the JS reads this value
// back from the response so the client and backend can never drift.
$itemsPerPage = 10;

try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorRepository($MsaDB);
    $result = $repo->search($filters, $page, $itemsPerPage);

    $rows = [];
    foreach ($result['rows'] as $v) {
        $rows[] = [
            'id'             => $v->id,
            'name'           => $v->name,
            'address'        => $v->address,
            'additionalData' => $v->additionalData,
            'leadTimeDays'   => $v->leadTimeDays,
            'comment'        => $v->comment,
            'isActive'       => $v->isActive,
            'supplierCount'  => $v->supplierCount,
            'vendorPartCount'=> $v->vendorPartCount,
        ];
    }

    // Stat tiles above the list. Each count = the current filters with
    // exactly one dimension overridden — the one the tile sets when
    // clicked — so a tile always shows what clicking it would return.
    // `stats['all']` nie istnieje: nigdy nie było przez nie czytane
    // (B100), a każde zapytanie to dodatkowy COUNT.
    $stats = [
        'active'      => $repo->count(array_merge($filters, ['status' => 'active'])),
        'inactive'    => $repo->count(array_merge($filters, ['status' => 'inactive'])),
        'noArticles'  => $repo->count(array_merge($filters, ['hasArticles' => false])),
        'noSuppliers' => $repo->count(array_merge($filters, ['hasSuppliers' => false])),
    ];

    echo json_encode([
        'success'      => true,
        'rows'         => $rows,
        'total'        => $result['total'],
        'page'         => $result['page'],
        'itemsPerPage' => $result['itemsPerPage'],
        'stats'        => $stats,
    ], JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    // Surowy komunikat PDO i SQLSTATE zostają w logu serwera — do
    // przeglądarki nie trafiają (B05).
    error_log('vendor-list error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Wystąpił błąd podczas ładowania listy dostawców']);
}
exit;

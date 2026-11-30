<?php
/**
 * Endpoint AJAX: lista „Artykuły u dostawców" w modalu relacji na
 * stronie /admin/purchase/vendors/edit.
 *
 * Wired at /public_html/components/Admin/Purchase/Vendors/edit/vendor-parts-modal-list.php
 * — a real .php file under public_html/components so the .htaccess
 * POST rule (lines 7-9) stops further rewriting and Apache serves
 * it directly. Returns JSON (Content-Type: application/json) so the
 * client-side AJAX handler on vendor-edit-view.js can render the table
 * together with the pagination controls without a page reload.
 * See AGENTS.md "AJAX endpoints (component-side)".
 *
 * Parametry (POST):
 *     vendor_id    int     WYMAGANY. Id dostawcy (> 0).
 *     page         int     Numer strony (1-based), domyślnie 1, minimalnie 1.
 *     itemsPerPage int     Liczba wierszy na stronę, domyślnie 10, zakres 1..100.
 *     q            string  Fraza wyszukiwania (podciąg), maks. 100 znaków.
 *     status       string  'all' | 'active' | 'inactive' (domyślnie 'all').
 *     packs        string  'all' | 'with' | 'without' (domyślnie 'all').
 *
 * Odpowiedź (JSON, zawsze HTTP 200 poza bramkami 403/405):
 *     {
 *       "success":      true,
 *       "rows":         [ { id, partName, producerName, unitName,
 *                          vendorPartNo, producerPartNo, comment,
 *                          isActive, packQuantities } ],
 *       "total":        int,             // liczba wierszy przy tych samych filtrach
 *       "page":         int,             // efektywna strona
 *       "itemsPerPage": int,             // efektywna liczba wierszy na stronę
 *       "pages":        int              // ceil(total / itemsPerPage), 0 gdy total = 0
 *     }
 *
 * Klucz `itemsPerPage` jest wspólny z pozostałymi listami modułu
 * (vendor-list.php, producer-list.php, vp-list.php) — poprzednio ten
 * endpoint posługiwał się osobnym `per_page` (B178).
 *
 * Błędy zwracane są jako {"success": false, "error": "…"} — komunikat
 * z bazy NIE trafia do payloadu (logowany jest po stronie serwera).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorPartRepository;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// --- Auth gate ----------------------------------------------------------
if (!isset($_SESSION['isAdmin']) || $_SESSION['isAdmin'] !== true) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Brak uprawnień.']);
    exit();
}

// --- Method gate --------------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Metoda nieobsługiwana.']);
    exit();
}

// --- Read & sanitise inputs --------------------------------------------
$vendorId = isset($_POST['vendor_id']) && is_scalar($_POST['vendor_id'])
    ? (int)$_POST['vendor_id']
    : 0;

$page = isset($_POST['page']) && is_scalar($_POST['page']) ? (int)$_POST['page'] : 1;
if ($page < 1) {
    $page = 1;
}

$perPage = isset($_POST['itemsPerPage']) && is_scalar($_POST['itemsPerPage'])
    ? (int)$_POST['itemsPerPage']
    : 10;
if ($perPage < 1)  { $perPage = 1; }
if ($perPage > 100) { $perPage = 100; }

$q = isset($_POST['q']) && is_scalar($_POST['q']) ? trim((string)$_POST['q']) : '';
if (mb_strlen($q) > 100) {
    $q = mb_substr($q, 0, 100);
}

// Whitelisty — nieznana wartość wraca do 'all', żeby zmieniony klient
// nie mógł przemycić literału do zapytania.
$allowedStatuses = ['all', 'active', 'inactive'];
$status = isset($_POST['status']) && is_scalar($_POST['status'])
    ? (string)$_POST['status']
    : 'all';
if (!in_array($status, $allowedStatuses, true)) {
    $status = 'all';
}

$allowedPacks = ['all', 'with', 'without'];
$packs = isset($_POST['packs']) && is_scalar($_POST['packs'])
    ? (string)$_POST['packs']
    : 'all';
if (!in_array($packs, $allowedPacks, true)) {
    $packs = 'all';
}

// --- Validation ---------------------------------------------------------
if ($vendorId <= 0) {
    echo json_encode(['success' => false, 'error' => 'Brak identyfikatora dostawcy.']);
    exit();
}

// --- Build filters ------------------------------------------------------
// Klucze zgodne z buildSearchWhere() w VendorPartRepository — brak
// klucza 'status' oznacza 'all', brak klucza 'hasPacks' = brak filtra.
$filters = [
    'vendorIds' => [$vendorId],
    // W modalu nazwa części jest pierwszą kolumną, więc operator szuka
    // po niej — a nie tylko po numerach. Strona listy artykułów tego
    // klucza nie używa i zachowuje dotychczasowe wyszukiwanie.
    'searchAlsoPartName' => true,
];

if ($q !== '') {
    $filters['search'] = $q;
}
if ($status !== 'all') {
    $filters['status'] = $status;
}
if ($packs === 'with') {
    $filters['hasPacks'] = true;
} elseif ($packs === 'without') {
    $filters['hasPacks'] = false;
}

// --- Query --------------------------------------------------------------
try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorPartRepository($MsaDB);
    $result = $repo->search($filters, $page, $perPage);

    // Mapujemy tylko pola potrzebne w tabeli — nie lejemy całego
    // obiektu VendorPart do JSON-a.
    $rows = [];
    foreach ($result['rows'] as $vp) {
        $rows[] = [
            'id'             => (int)$vp->id,
            'partName'       => $vp->partName,
            'producerName'   => $vp->producerName,
            'unitName'       => $vp->unitName,
            'vendorPartNo'   => (string)$vp->vendorPartNo,
            'producerPartNo' => $vp->producerPartNo,
            'comment'        => $vp->comment,
            'isActive'       => (bool)$vp->isActive,
            'packQuantities' => array_map('floatval', (array)$vp->packQuantities),
        ];
    }

    $total   = (int)$result['total'];
    $perPage = (int)$result['itemsPerPage'];

    echo json_encode([
        'success'      => true,
        'rows'         => $rows,
        'total'        => $total,
        'page'         => (int)$result['page'],
        'itemsPerPage' => $perPage,
        'pages'        => $total > 0 ? (int)ceil($total / $perPage) : 0,
    ], JSON_UNESCAPED_UNICODE);
    exit;
} catch (\Throwable $e) {
    // Surowy komunikat PDO i SQLSTATE zostają w logu serwera — do
    // przeglądarki nie trafiają (B05).
    error_log('vendor-parts-modal-list error: ' . $e->getMessage());
    echo json_encode([
        'success' => false,
        'error'   => 'Wystąpił błąd podczas ładowania artykułów dostawcy.',
    ], JSON_UNESCAPED_UNICODE);
}
exit;

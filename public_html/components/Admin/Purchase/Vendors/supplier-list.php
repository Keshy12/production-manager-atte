<?php
/**
 * Endpoint AJAX: lista osób kontaktowych dostawcy.
 *
 * Używany przez modal „Powiązania" na stronie /admin/purchase/vendors/edit
 * (vendor-suppliers.js). Plik leży pod public_html/components/, więc reguła
 * POST w .htaccess serwuje go wprost — patrz AGENTS.md „AJAX endpoints
 * (component-side)".
 *
 * Parametry (POST):
 *     vendor_id  int  WYMAGANY. Id dostawcy (> 0).
 *
 * Odpowiedź (JSON):
 *     {
 *       "success": true,
 *       "rows":    [ { id, name, jobTitle, phone, email, comment, isActive } ],
 *       "total":   int
 *     }
 *
 * Lista wraca w JSON, bo modal po każdej zmianie (dodanie / edycja /
 * zmiana statusu) odświeża ją w miejscu — pełne przeładowanie strony
 * gubiło niezapisane zmiany w formularzu dostawcy (B66). Dzięki JSON-owi
 * JS sam rysuje wiersze, więc w HTML nie ma już kopii danych wiersza
 * w atrybucie data-supplier-json (B174).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorSupplierRepository;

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

// --- Read & sanitise inputs --------------------------------------------
$vendorId = isset($_POST['vendor_id']) && is_scalar($_POST['vendor_id'])
    ? (int)$_POST['vendor_id']
    : 0;

// --- Validation ---------------------------------------------------------
if ($vendorId <= 0) {
    echo json_encode(['success' => false, 'error' => 'Brak identyfikatora dostawcy.']);
    exit();
}

// --- Query --------------------------------------------------------------
try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorSupplierRepository($MsaDB);
    // Aktywne i nieaktywne — operator musi widzieć obie.
    $suppliers = $repo->getByVendor($vendorId, false);

    $rows = [];
    foreach ($suppliers as $s) {
        $rows[] = [
            'id'       => (int)$s->id,
            'name'     => $s->name,
            'jobTitle' => $s->jobTitle ?? '',
            'phone'    => $s->phone ?? '',
            'email'    => $s->email ?? '',
            'comment'  => $s->comment ?? '',
            'isActive' => (bool)$s->isActive,
        ];
    }

    echo json_encode([
        'success' => true,
        'rows'    => $rows,
        'total'   => count($rows),
    ], JSON_UNESCAPED_UNICODE);
    exit;
} catch (\Throwable $e) {
    // Surowy komunikat PDO i SQLSTATE zostają w logu serwera — do
    // przeglądarki nie trafiają (B05).
    error_log('supplier-list error: ' . $e->getMessage());
    echo json_encode([
        'success' => false,
        'error'   => 'Wystąpił błąd podczas ładowania osób kontaktowych.',
    ], JSON_UNESCAPED_UNICODE);
}
exit;

<?php
/**
 * Endpoint AJAX: dodanie osoby kontaktowej dostawcy.
 *
 * Używany przez modal „Powiązania" na stronie /admin/purchase/vendors/edit
 * (vendor-edit-view.js → vendor-suppliers.js). Plik leży pod
 * public_html/components/, więc reguła POST w .htaccess serwuje go
 * wprost — patrz AGENTS.md „AJAX endpoints (component-side)".
 *
 * Kontrakt: {"success": true, "id": <int>, "message": "…"} albo
 * {"success": false, "error": "…"} (komunikat po polsku, bez treści
 * błędów PDO).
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
$readString = static function (string $key): ?string {
    if (!isset($_POST[$key]) || !is_scalar($_POST[$key])) {
        return null;
    }
    $v = trim((string)$_POST[$key]);
    return $v === '' ? null : $v;
};

$vendorId = isset($_POST['vendor_id']) && is_scalar($_POST['vendor_id'])
    ? (int)$_POST['vendor_id']
    : 0;
$name     = $readString('name') ?? '';
$jobTitle = $readString('job_title');
$phone    = $readString('phone');
$email    = $readString('email');
$comment  = $readString('comment');

// Radio statusu wysyła '0' albo '1' — zawsze jako tekst.
$isActiveRaw = $_POST['isActive'] ?? '1';
$isActive = !is_scalar($isActiveRaw) || (string)$isActiveRaw !== '0';

// --- Validation --------------------------------------------------------
if ($vendorId <= 0) {
    echo json_encode(['success' => false, 'error' => 'Nieprawidłowy identyfikator dostawcy']);
    exit();
}
if ($name === '') {
    echo json_encode(['success' => false, 'error' => 'Imię i nazwisko jest wymagane']);
    exit();
}
if ($email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
    echo json_encode(['success' => false, 'error' => 'Nieprawidłowy adres e-mail']);
    exit();
}

try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorSupplierRepository($MsaDB);
    $id    = $repo->create($vendorId, $name, $jobTitle, $phone, $email, $comment, $isActive);
    echo json_encode(['success' => true, 'id' => $id, 'message' => 'Osoba kontaktowa dodana pomyślnie']);
} catch (\InvalidArgumentException $e) {
    echo json_encode(['success' => false, 'error' => $e->getMessage()]);
} catch (\Throwable $e) {
    error_log('supplier-add error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Wystąpił błąd podczas dodawania osoby kontaktowej']);
}
exit;

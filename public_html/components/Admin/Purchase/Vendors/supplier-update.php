<?php
/**
 * Endpoint AJAX: aktualizacja osoby kontaktowej dostawcy.
 *
 * Używany przez modal „Powiązania" na stronie /admin/purchase/vendors/edit
 * (vendor-edit-view.js → vendor-suppliers.js). Plik leży pod
 * public_html/components/, więc reguła POST w .htaccess serwuje go
 * wprost — patrz AGENTS.md „AJAX endpoints (component-side)".
 *
 * Kontrakt: {"success": true, "message": "…"} albo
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

$id       = isset($_POST['id']) && is_scalar($_POST['id']) ? (int)$_POST['id'] : 0;
$name     = $readString('name') ?? '';
$jobTitle = $readString('job_title');
$phone    = $readString('phone');
$email    = $readString('email');
$comment  = $readString('comment');

// Przełącznik statusu w formularzu osoby kontaktowej — bez tego jego
// wybór był po cichu ignorowany (status zmieniał tylko osobny
// przycisk Włącz/Wyłącz).
$isActiveRaw = $_POST['isActive'] ?? null;
$isActive = is_scalar($isActiveRaw) ? ((string)$isActiveRaw === '1') : null;

// --- Validation --------------------------------------------------------
if ($id <= 0) {
    echo json_encode(['success' => false, 'error' => 'Nieprawidłowe ID osoby kontaktowej']);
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
    // `update()` zwraca false, gdy rekordu już nie ma — wtedy zapis
    // nie może zgłosić sukcesu (BaseDB::update() zwraca true także
    // przy 0 zmienionych wierszach).
    $ok = $repo->update($id, $name, $jobTitle, $phone, $email, $comment, $isActive);
    if (!$ok) {
        echo json_encode(['success' => false, 'error' => 'Nie znaleziono osoby kontaktowej #' . $id . '.']);
        exit();
    }
    echo json_encode(['success' => true, 'message' => 'Osoba kontaktowa zaktualizowana pomyślnie']);
} catch (\InvalidArgumentException $e) {
    echo json_encode(['success' => false, 'error' => $e->getMessage()]);
} catch (\Throwable $e) {
    error_log('supplier-update error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Wystąpił błąd podczas aktualizacji osoby kontaktowej']);
}
exit;

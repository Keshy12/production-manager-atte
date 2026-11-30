<?php
/**
 * Endpoint AJAX: zmiana statusu osoby kontaktowej dostawcy.
 *
 * Używany przez modal „Powiązania" na stronie /admin/purchase/vendors/edit
 * (vendor-edit-view.js → vendor-suppliers.js). Plik leży pod
 * public_html/components/, więc reguła POST w .htaccess serwuje go
 * wprost — patrz AGENTS.md „AJAX endpoints (component-side)".
 *
 * Kontrakt: {"success": true, "isActive": bool, "message": "…"} albo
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
$id = isset($_POST['id']) && is_scalar($_POST['id']) ? (int)$_POST['id'] : 0;
$isActiveRaw = $_POST['isActive'] ?? null;
$isActive = is_scalar($isActiveRaw) && in_array((string)$isActiveRaw, ['1', 'true', 'on'], true);

// --- Validation --------------------------------------------------------
if ($id <= 0) {
    echo json_encode(['success' => false, 'error' => 'Nieprawidłowe ID osoby kontaktowej']);
    exit();
}

try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorSupplierRepository($MsaDB);
    // `toggleActive()` zwraca true także przy 0 zmienionych wierszach —
    // sprawdzamy istnienie rekordu, żeby nie zgłosić sukcesu dla
    // nieistniejącej osoby kontaktowej.
    if ($repo->getById($id) === null) {
        echo json_encode(['success' => false, 'error' => 'Nie znaleziono osoby kontaktowej #' . $id . '.']);
        exit();
    }
    $repo->toggleActive($id, $isActive);
    $msg = $isActive ? 'Osoba kontaktowa włączona' : 'Osoba kontaktowa wyłączona';
    echo json_encode(['success' => true, 'isActive' => $isActive, 'message' => $msg]);
} catch (\Throwable $e) {
    error_log('supplier-toggle-active error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Wystąpił błąd podczas zmiany statusu']);
}
exit;

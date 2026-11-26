<?php
/**
 * AJAX endpoint — przełącznik trybu widoku zleceń (/commissions).
 *
 * Tryb (admin / normalny) trzymany jest w SESJI, bo to serdec decyduje
 * o zakresie danych. Zwykły użytkownik NIE MOŻE zmienić trybu — i tak
 * zawsze widzi tylko własne zlecenia.
 *
 * Kontrakt:
 *   Metoda:  POST, form-encoded (jQuery $.ajax({data: {mode: 'admin'}}))
 *   Wejście: mode = 'admin' | 'normal'
 *   Wyjście: {success: true, mode: 'admin'|'normal', restricted: bool}
 *             lub {success: false, error: '…'}
 *
 * Po zmianie klient przeładowuje listy (obie zakładki), bo zakres danych
 * zmienił się po stronie serwera.
 */
if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . "/../../../config/config.php";
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// ------------------------------------------------------------------ autoryzacja
$isAdmin = isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;

if (!$isAdmin) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'Tylko administrator może zmienić tryb widoku.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'error' => 'Metoda niedozwolona.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// ------------------------------------------------------------------ wejście
$mode = trim((string)($_POST['mode'] ?? ''));

if (!in_array($mode, ['admin', 'normal'], true)) {
    echo json_encode([
        'success' => false,
        'error' => 'Nieznany tryb widoku.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// ------------------------------------------------------------------ zapis
$_SESSION['commissions_mode'] = $mode;

echo json_encode([
    'success'    => true,
    'mode'       => $mode,
    'restricted' => ($mode === 'normal')
], JSON_UNESCAPED_UNICODE);
exit;

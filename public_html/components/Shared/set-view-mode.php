<?php
/**
 * AJAX endpoint — zmiana trybu widoku (administrator / normalny).
 *
 * Tryb trzymany jest w SESJI, bo to serdec decyduje o zakresie danych.
 * Zwykły użytkownik NIE MOŻE zmienić trybu — i tak zawsze widzi tylko
 * własne dane.
 *
 * Kontrakt:
 *   Metoda:  POST, form-encoded (jQuery $.ajax({data: {mode: 'admin'}}))
 *   Wejście: mode = 'admin' | 'normal'
 *   Wyjście: {success: true, mode: 'admin'|'normal', scope: 'all'|'own'}
 *             lub {success: false, error: '…'}
 */
if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . "/../../../config/config.php";
}

use Atte\Utils\ViewMode;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// ------------------------------------------------------------------ autoryzacja
if (!ViewMode::isAdminUser()) {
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

if (!in_array($mode, [ViewMode::MODE_ADMIN, ViewMode::MODE_NORMAL], true)) {
    echo json_encode([
        'success' => false,
        'error' => 'Nieznany tryb widoku.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// ------------------------------------------------------------------ zapis
ViewMode::setMode($mode);

echo json_encode([
    'success' => true,
    'mode'    => $mode,
    'scope'   => ViewMode::scope()
], JSON_UNESCAPED_UNICODE);
exit;

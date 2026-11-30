<?php
/**
 * CLI runner endpointu — używany przez tests/p4-smoke.php.
 *
 *   php tests/p4-run-endpoint.php <plik> <plik_json_post> <0|1 admin>
 *
 * Uruchamia endpoint w OSOBNYM procesie (endpointy kończą się `exit`,
 * więc nie da się ich includować z testu) i wypisuje na stdout tylko
 * odpowiedź (bez nagłówków HTTP).
 */
require_once __DIR__ . '/../config/config.php';

$file  = $argv[1] ?? '';
// Dane POST przychodzą jako ścieżka do pliku JSON — na Windows
// `escapeshellarg()` rozbija cudzysłowy wewnątrz JSON-a.
$postFile = $argv[2] ?? '';
$post  = (is_string($postFile) && $postFile !== '' && is_file($postFile))
    ? json_decode((string)file_get_contents($postFile), true)
    : [];
$admin = ($argv[3] ?? '1') === '1';

$_POST = is_array($post) ? $post : [];
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SESSION['isAdmin'] = $admin;

// Nagłówki HTTP nie mają znaczenia w CLI — wyciszamy ostrzeżenia o
// "headers already sent", które wynikają z tego, że skrypt testowy już
// wypisał coś na stdout.
set_error_handler(function ($no, $str, $file, $line) {
    if (str_contains($str, 'Cannot modify header information')) { return true; }
    fwrite(STDERR, $str . ' @ ' . $file . ':' . $line . PHP_EOL);
    return true;
});

include $file;

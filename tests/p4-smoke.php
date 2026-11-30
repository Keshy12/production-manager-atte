<?php
/**
 * CLI smoke test — P4 (dostawcy).
 *
 * Uruchamiany z katalogu repozytorium:
 *   php tests/p4-smoke.php
 *
 * Sprawdza:
 *   1. bramki 403 endpointów P4,
 *   2. repozytorium: create() z isActive=false, update() na brakującym id,
 *      update() z isActive, supplier create/update z isActive,
 *   3. JSON z vendor-list.php, supplier-list.php i vendor-parts-modal-list.php,
 *   4. render widoku listy i karty dostawcy (bez JS) — brak warningów.
 *
 * WSZYSTKIE zmiany w bazie są robione w transakcji z ROLLBACK — stan
 * bazy po teście jest niezmieniony.
 *
 * Wymaga działającej bazy (config/config.php + .env).
 */
require_once __DIR__ . '/../config/config.php';

use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorRepository;
use Atte\Utils\Purchase\Master\VendorSupplierRepository;

$fail = 0;
function check(string $label, bool $ok, string $detail = ''): void {
    global $fail;
    if (!$ok) { $fail++; }
    echo ($ok ? 'OK   ' : 'FAIL ') . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
}

$vendorsDir = __DIR__ . '/../public_html/components/Admin/Purchase/Vendors/';

/**
 * Uruchamia endpoint w osobnym procesie (endpointy kończą się `exit`,
 * więc nie da się ich includować z tego skryptu) i zwraca odpowiedź.
 *
 * Dane POST idą przez plik JSON — `escapeshellarg()` na Windows rozbija
 * cudzysłowy w JSON-ie, więc argument w linii poleceń byłby zniekształcony.
 */
function runEndpoint(string $file, array $post = [], bool $asAdmin = true): array {
    $payloadFile = sys_get_temp_dir() . '/p4-post-' . getmypid() . '-' . uniqid() . '.json';
    file_put_contents($payloadFile, json_encode($post, JSON_UNESCAPED_UNICODE));
    // Xdebug wypisuje ostrzeżenie o debuggerze na stderr — wyłączamy go
    // dla procesu potomnego (prefiks `XDEBUG_MODE=off` działa tylko w
    // shelli uniksowym, więc ustawiamy zmienną środowiskową).
    putenv('XDEBUG_MODE=off');
    $cmd = escapeshellcmd(PHP_BINARY) . ' ' . escapeshellarg(__DIR__ . '/p4-run-endpoint.php')
        . ' ' . escapeshellarg($file)
        . ' ' . escapeshellarg($payloadFile)
        . ' ' . ($asAdmin ? '1' : '0') . ' 2>&1';
    $out = shell_exec($cmd);
    @unlink($payloadFile);
    $out = $out === null ? '' : $out;
    // Odcinamy ewentualny śmieć z STDERR (ostatnie linie przed JSON-em).
    $pos = strpos($out, '{');
    if ($pos !== false) { $out = substr($out, $pos); }
    return ['body' => trim($out)];
}

// ---------------------------------------------------------------
// 1. Bramki endpointów (bez sesji admina)
// ---------------------------------------------------------------
echo "== 1. Bramki endpointów ==\n";
$endpoints = [
    'vendor-list.php',
    'edit/vendor-edit-save.php',
    'edit/vendor-parts-modal-list.php',
    'supplier-add.php',
    'supplier-update.php',
    'supplier-toggle-active.php',
    'supplier-list.php',
];
foreach ($endpoints as $ep) {
    $r = runEndpoint($vendorsDir . $ep, [], false);
    // Komunikat bywa zapisany jako \u0144 (json_encode bez
    // JSON_UNESCAPED_UNICODE), więc porównujemy tylko jego początek.
    check(
        $ep . ' bez sesji admina -> 403 + JSON',
        str_contains($r['body'], '"success":false') && str_contains($r['body'], 'Brak uprawnie'),
        $r['body']
    );
}

// ---------------------------------------------------------------
// 2. Repozytorium
// ---------------------------------------------------------------
echo "\n== 2. Repozytorium ==\n";
$MsaDB = MsaDB::getInstance();
$db = $MsaDB->db;
$repo = new VendorRepository($MsaDB);

$db->beginTransaction();
try {
    // CREATE z isActive=false (B10)
    $newId = $repo->create(
        'SMOKE_TEST_DOSTAWCA', 'Testowa 1', 'Dane testowe', 7, 'Komentarz',
        'PLN', null, null, 'https://example.test/sklep', false
    );
    $row = $db->query('SELECT isActive FROM `list__vendor` WHERE id = ' . (int)$newId)->fetch(PDO::FETCH_ASSOC);
    check('create() z isActive=false -> wiersz nieaktywny',
        (int)($row['isActive'] ?? 1) === 0, 'isActive=' . var_export($row['isActive'] ?? null, true));

    // UPDATE z isActive=false (B67 — jeden UPDATE)
    $ok = $repo->update(
        $newId, 'SMOKE_TEST_DOSTAWCA', 'Testowa 1', 'Dane testowe', 7, 'Komentarz',
        'PLN', null, null, 'https://example.test/sklep', false
    );
    $row = $db->query('SELECT isActive, name FROM `list__vendor` WHERE id = ' . (int)$newId)->fetch(PDO::FETCH_ASSOC);
    check('update() z isActive=false -> wiersz nieaktywny i zapisany',
        $ok === true && (int)$row['isActive'] === 0 && $row['name'] === 'SMOKE_TEST_DOSTAWCA',
        json_encode($row));

    // UPDATE na nieistniejącym id (B13)
    $ok = $repo->update(
        999999, 'NIEISTNIEJACY', null, null, null, null, 'PLN', null, null, null, true
    );
    check('update() na nieistniejącym id -> false', $ok === false, var_export($ok, true));

    // Osoba kontaktowa: create z isActive=false, update na brakującym id
    $vsRepo = new VendorSupplierRepository($MsaDB);
    $supId = $vsRepo->create($newId, 'SMOKE_TEST_OSOBA', 'Kierownik', '123', 'a@b.test', 'Komentarz', false);
    $srow = $db->query('SELECT isActive FROM `list__vendor_supplier` WHERE id = ' . (int)$supId)->fetch(PDO::FETCH_ASSOC);
    check('VendorSupplierRepository::create() z isActive=false -> nieaktywna',
        (int)($srow['isActive'] ?? 1) === 0, 'isActive=' . var_export($srow['isActive'] ?? null, true));
    $ok = $vsRepo->update(999999, 'NIEISTNIEJACA', null, null, null, null);
    check('VendorSupplierRepository::update() na nieistniejącym id -> false', $ok === false, var_export($ok, true));

    // Status osoby kontaktowej: null → nie ruszamy, 0 → zapisujemy.
    $vsRepo->update($supId, 'SMOKE_TEST_OSOBA', 'Kierownik', '123', 'a@b.test', 'Komentarz', true);
    $srow = $db->query('SELECT isActive FROM `list__vendor_supplier` WHERE id = ' . (int)$supId)->fetch(PDO::FETCH_ASSOC);
    check('osoba: update() z isActive=true → aktywna',
        (int)($srow['isActive'] ?? 0) === 1, 'isActive=' . var_export($srow['isActive'] ?? null, true));
    $vsRepo->update($supId, 'SMOKE_TEST_OSOBA', 'Kierownik', '123', 'a@b.test', 'Komentarz', false);
    $srow = $db->query('SELECT isActive FROM `list__vendor_supplier` WHERE id = ' . (int)$supId)->fetch(PDO::FETCH_ASSOC);
    check('osoba: update() z isActive=false → nieaktywna',
        (int)($srow['isActive'] ?? 1) === 0, 'isActive=' . var_export($srow['isActive'] ?? null, true));
    $vsRepo->update($supId, 'SMOKE_TEST_OSOBA', 'Kierownik', '123', 'a@b.test', 'Komentarz');
    $srow = $db->query('SELECT isActive FROM `list__vendor_supplier` WHERE id = ' . (int)$supId)->fetch(PDO::FETCH_ASSOC);
    check('osoba: update() bez flagi statusu → status bez zmian',
        (int)($srow['isActive'] ?? 1) === 0, 'isActive=' . var_export($srow['isActive'] ?? null, true));

    // Lista dostawców z filtrami (kontrakt search/count)
    $res = $repo->search(['status' => 'all', 'search' => '', 'hasArticles' => null, 'hasSuppliers' => null, 'dateFrom' => '', 'dateTo' => ''], 1, 10);
    check('search() zwraca rows/total/page/itemsPerPage',
        isset($res['rows'], $res['total'], $res['page'], $res['itemsPerPage']) && count($res['rows']) <= 10,
        'total=' . $res['total']);
    $cnt = $repo->count(['status' => 'active']);
    check('count() działa', is_int($cnt), 'active=' . $cnt);
} finally {
    $db->rollBack();
}
check('transakcja wycofana — brak smieci w bazie',
    (int)$db->query("SELECT COUNT(*) FROM `list__vendor` WHERE name = 'SMOKE_TEST_DOSTAWCA'")->fetchColumn() === 0);

// ---------------------------------------------------------------
// 3. Endpointy z sesją admina
// ---------------------------------------------------------------
echo "\n== 3. Endpointy (sesja admina) ==\n";
$r = runEndpoint($vendorsDir . 'vendor-list.php', ['status' => 'all', 'search' => '', 'page' => 1]);
$j = json_decode($r['body'], true);
check('vendor-list.php -> JSON z success/rows/total/itemsPerPage/stats',
    is_array($j) && ($j['success'] ?? false) === true && isset($j['rows'], $j['total'], $j['itemsPerPage'], $j['stats']),
    substr($r['body'], 0, 120));
check('vendor-list.php: brak stats["all"] (B100)', is_array($j) && !array_key_exists('all', $j['stats'] ?? []));
check('vendor-list.php: brak createdAt w wierszu (4.9)',
    is_array($j) && (!isset($j['rows'][0]) || !array_key_exists('createdAt', $j['rows'][0])));

$r = runEndpoint($vendorsDir . 'vendor-list.php', ['search' => ['x']], true);
check('vendor-list.php: search[]=x nie wywala "Array to string" (B53)',
    !str_contains($r['body'], 'Array to string'), substr($r['body'], 0, 120));

$vendorId = 0;
if (is_array($j) && !empty($j['rows'])) { $vendorId = (int)$j['rows'][0]['id']; }
$r = runEndpoint($vendorsDir . 'supplier-list.php', ['vendor_id' => $vendorId]);
$j = json_decode($r['body'], true);
check('supplier-list.php -> JSON z rows/total',
    is_array($j) && ($j['success'] ?? false) === true && isset($j['rows'], $j['total']), substr($r['body'], 0, 120));

$r = runEndpoint($vendorsDir . 'supplier-add.php', ['vendor_id' => 0, 'name' => 'X'], true);
check('supplier-add.php: vendor_id=0 -> walidacja', str_contains($r['body'], '"success":false'), $r['body']);
$r = runEndpoint($vendorsDir . 'supplier-add.php', ['vendor_id' => $vendorId, 'name' => ''], true);
check('supplier-add.php: pusta nazwa -> walidacja', str_contains($r['body'], '"success":false'), $r['body']);
$r = runEndpoint($vendorsDir . 'supplier-add.php', ['vendor_id' => $vendorId, 'name' => 'X', 'email' => 'niepoprawny'], true);
check('supplier-add.php: bledny email -> walidacja', str_contains($r['body'], '"success":false'), $r['body']);

$r = runEndpoint($vendorsDir . 'edit/vendor-parts-modal-list.php', ['vendor_id' => $vendorId, 'itemsPerPage' => 5], true);
$j = json_decode($r['body'], true);
check('vendor-parts-modal-list.php -> itemsPerPage w odpowiedzi (B178)',
    is_array($j) && ($j['success'] ?? false) === true && array_key_exists('itemsPerPage', $j),
    substr($r['body'], 0, 160));
check('vendor-parts-modal-list.php: brak klucza per_page',
    is_array($j) && !array_key_exists('per_page', $j));

// ---------------------------------------------------------------
// 4. Render widoków
// ---------------------------------------------------------------
echo "\n== 4. Render widokow (bez JS) ==\n";
$_SESSION['isAdmin'] = true;
$_GET = [];
$_SERVER['REQUEST_URI'] = '/admin/purchase/vendors';

ob_start();
$warnings = [];
set_error_handler(function ($no, $str, $file, $line) use (&$warnings) {
    $warnings[] = $str . ' @ ' . basename($file) . ':' . $line;
    return true;
});
include $vendorsDir . 'vendors-view.php';
$listHtml = ob_get_clean();
restore_error_handler();
check('vendors-view.php renderuje sie bez warningow', count($warnings) === 0, implode(' | ', $warnings));
check('vendors-view.php zawiera formularz listy', str_contains($listHtml, 'id="vrTableBody"'));
check('vendors-view.php: brak inline style', !str_contains($listHtml, ' style="'));
check('vendors-view.php: „Aktywni" w pasku filtrow (B38)', str_contains($listHtml, '>Aktywni<') && !str_contains($listHtml, '>Aktywne<'));
check('vendors-view.php: „Czas dostawy" zamiast „Lead time" (B177)', str_contains($listHtml, 'Czas dostawy') && !str_contains($listHtml, 'Lead'));
check('vendors-view.php: kafelek Aktywni ma aria-pressed="true" (B151)',
    (bool)preg_match('/data-status-flag="active"[^>]*aria-pressed="true"/s', $listHtml));

if ($vendorId > 0) {
    $_GET = ['id' => (string)$vendorId];
    ob_start();
    $warnings = [];
    set_error_handler(function ($no, $str, $file, $line) use (&$warnings) {
        $warnings[] = $str . ' @ ' . basename($file) . ':' . $line;
        return true;
    });
    include $vendorsDir . 'edit/vendor-edit-view.php';
    $editHtml = ob_get_clean();
    restore_error_handler();
    check('vendor-edit-view.php renderuje sie bez warningow', count($warnings) === 0, implode(' | ', $warnings));
    check('vendor-edit-view.php: formularz ma action (B134)', str_contains($editHtml, 'action="'));
    check('vendor-edit-view.php: formularz ma noscript (B134)', str_contains($editHtml, '<noscript>'));
    check('vendor-edit-view.php: brak inline style', !str_contains($editHtml, ' style="'));
    check('vendor-edit-view.php: radio dostawcy i osoby maja rozne nazwy (B173)',
        str_contains($editHtml, 'name="isActive"') && str_contains($editHtml, 'name="supplierIsActive"'));
    check('vendor-edit-view.php: brak data-supplier-json (B174)', !str_contains($editHtml, 'data-supplier-json'));
    check('vendor-edit-view.php: podsumowanie karty nazwa', str_contains($editHtml, 'id="vrBasicSummary"'));
    check('vendor-edit-view.php: modal powiazan jest w renderze', str_contains($editHtml, 'id="vrRelationsModal"'));
    check('vendor-edit-view.php: brak „Lead time" (B177)', !str_contains($editHtml, 'Lead time'));
}

echo "\n" . ($fail === 0 ? 'ALL PASS' : ('FAILURES: ' . $fail)) . PHP_EOL;
exit($fail === 0 ? 0 : 1);

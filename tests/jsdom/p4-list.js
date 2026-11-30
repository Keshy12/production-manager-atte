/**
 * Harness jsdom — strona P4 (lista dostawców) /admin/purchase/vendors.
 *
 * Renderowany HTML (tests/p4-render.php) + prawdziwy jQuery 3.6 + prawdziwe
 * skrypty strony, z podstawionym $.ajax (żeby zobaczyć, co strona
 * wysyła). Kluczowy cel: wykryć pułapkę z P5 — `.bind(this)` w handlerze
 * delegowanym nadpisuje `this` (kliknięty element) obiektem strony i
 * `$(this).attr(...)` zwraca undefined, więc KAŻDY przycisk cicho nic
 * nie robi. Sam `php -l` / `node --check` tego nie wykrywa.
 *
 * Uruchomienie (z katalogu repozytorium):
 *   npm i --no-save jsdom
 *   node tests/jsdom/p4-list.js
 *
 * Wymagania:
 *   - jsdom (npm i --no-save jsdom),
 *   - jQuery 3.6 — plik tests/jsdom/jquery.min.js (ściągnięty z
 *     https://code.jquery.com/jquery-3.6.0.min.js) ALBO ścieżka podana
 *     w zmiennej środowiskowej JQUERY_PATH.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { JSDOM, VirtualConsole } = require('jsdom');

const repoDir = path.resolve(__dirname, '..', '..');
const jqueryPath = process.env.JQUERY_PATH || path.join(__dirname, 'jquery.min.js');

let fails = 0;
function check(label, ok, detail) {
    if (!ok) { fails++; }
    console.log((ok ? 'OK   ' : 'FAIL ') + label + (detail !== undefined ? ' — ' + detail : ''));
}

function loadScript(window, file) {
    const body = fs.readFileSync(file, 'utf8');
    try {
        window.eval(body);
    } catch (e) {
        console.log('EVAL ERROR ' + path.basename(file) + ': ' + e.stack);
        fails++;
    }
}

// --- Renderujemy strony przez PHP (tak samo jak serwer) ---
const htmlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-jsdom-'));
execFileSync('php', [path.join(repoDir, 'tests', 'p4-render.php'), htmlDir], { stdio: 'pipe' });

const html = fs.readFileSync(path.join(htmlDir, 'vendors-list.html'), 'utf8');
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => console.log('JSDOM ERROR:', e.message));

const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    url: 'http://localhost/atte_ms_new/admin/purchase/vendors',
    pretendToBeVisual: true,
    virtualConsole: vc,
});
const { window } = dom;
loadScript(window, jqueryPath);

// Brak bootstrap-collapse/modal w jsdom — podmieniamy na natywne klasy.
window.eval(`
    window.jQuery.fn.collapse = function () { this.addClass('show'); return this; };
    window.jQuery.fn.modal = function () { return this; };
    window.jQuery.fn.tooltip = function () { return this; };
    window.jQuery.fn.selectpicker = function () { return this; };
`);

loadScript(window, path.join(repoDir, 'public_html/components/Admin/Purchase/_shared/purchase-helpers.js'));
loadScript(window, path.join(repoDir, 'public_html/components/Admin/Purchase/Vendors/vendors-view.js'));

const $ = window.jQuery;
// setAlert to globalny helper z assets/layout/header.js — w harnessie go
// nie ma, więc podstawiamy zachowanie identyczne z tym z header.js.
window.setAlert = function (message, kind) {
    const $box = $('#alertContainer');
    if ($box.length === 0) { return; }
    if (!message) { $box.empty(); return; }
    $box.html('<div class="alert alert-' + (kind || 'info') + '">' + message + '</div>');
};

const requests = [];
$.ajax = function (opts) {
    requests.push({ url: opts.url, data: opts.data });
    const d = window.jQuery.Deferred();
    const p = d.promise();
    p.abort = function () {};
    setTimeout(() => d.resolve({
        success: true,
        rows: [{ id: 7, name: 'DOSTAWCA "TEST"', address: 'ul. Testowa 1', comment: 'Komentarz', leadTimeDays: 5, isActive: true, supplierCount: 2, vendorPartCount: 3 }],
        total: 1,
        page: 1,
        itemsPerPage: 10,
        stats: { active: 5, inactive: 1, noArticles: 2, noSuppliers: 3 },
    }), 0);
    return p;
};

function lastRequest() { return requests[requests.length - 1]; }

(async function main() {
    await new Promise((r) => setTimeout(r, 50));
    check('lista wysłała pierwsze zapytanie', requests.length === 1, requests.length ? requests[0].url : 'NONE');
    check('adres endpointu nie zawiera zahardkodowanego prefiksu',
        requests.length === 1 && requests[0].url.indexOf('atte_ms_new') === -1, requests.length ? requests[0].url : '');
    check('adres endpointu kończy się na vendor-list.php',
        requests.length === 1 && /vendor-list\.php$/.test(requests[0].url));

    // --- Kafelek statusu (delegowany handler) ---
    // Kafelki są niezależnymi przełącznikami: domyślnie włączony jest
    // „Aktywni", więc kliknięcie „Nieaktywni" włącza drugi → oba → 'all'.
    requests.length = 0;
    $('#vrStats .rx-stat[data-status-flag="inactive"]').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('kafelek „Nieaktywni" wysyła zapytanie', requests.length === 1, requests.length);
    check('kafelek „Nieaktywni" włącza drugi status (oba → all)',
        requests.length === 1 && lastRequest().data.status === 'all',
        requests.length ? JSON.stringify(lastRequest().data) : '');

    // Wyłączenie „Aktywni" zostawia sam status „nieaktywni".
    requests.length = 0;
    $('#vrStats .rx-stat[data-status-flag="active"]').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('kafelek „Aktywni" wyłączony → status=inactive',
        requests.length === 1 && lastRequest().data.status === 'inactive',
        requests.length ? JSON.stringify(lastRequest().data) : '');

    // --- Segment w pasku filtrów (delegowany handler) ---
    requests.length = 0;
    $('#vrSegArticles [data-dim="hasArticles"][data-value="used"]').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('segment „Używane" wysyła zapytanie', requests.length === 1, requests.length);
    check('segment „Używane" wysyła hasArticles=true',
        requests.length === 1 && lastRequest().data.hasArticles === 'true',
        requests.length ? JSON.stringify(lastRequest().data) : '');

    // --- Pole wyszukiwania ---
    requests.length = 0;
    $('#vrFilterSearch').val('ACME').trigger('input');
    await new Promise((r) => setTimeout(r, 400));
    check('wyszukiwarka wysyła zapytanie po debounce', requests.length === 1, requests.length);
    check('wyszukiwarka wysyła search=ACME',
        requests.length === 1 && lastRequest().data.search === 'ACME',
        requests.length ? JSON.stringify(lastRequest().data) : '');

    // --- Wiersz listy: przycisk edycji (adres z serwera) ---
    const editHref = $('#vrTableBody a').attr('href');
    check('przycisk edycji wiersza ma adres z serwera (nie zahardkodowany)',
        !!editHref && editHref.indexOf('/admin/purchase/vendors/edit?id=7') > -1, editHref);
    check('nazwa z cudzysłowem nie wyrywa się z atrybutu title',
        !!$('#vrTableBody a').attr('title') && $('#vrTableBody a').attr('title').indexOf('"TEST"') > -1,
        $('#vrTableBody a').attr('title'));

    // --- Pager ---
    requests.length = 0;
    window.VendorsPage.totalCount = 25;
    window.VendorsPage.currentPage = 1;
    window.VendorsPage.renderPagination();
    check('pager renderuje przyciski', $('#vrPaginationBottom .prx-page-btn').length > 0);
    check('pager zaznacza bieżącą stronę (aria-current)',
        $('#vrPaginationBottom .prx-page-item[aria-current="page"]').length === 1);
    $('#vrPaginationBottom .prx-page-btn[data-action="next"]').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('przycisk „następna strona" zmienia stronę',
        window.VendorsPage.currentPage === 2, 'currentPage=' + window.VendorsPage.currentPage);

    // --- Odśwież ---
    requests.length = 0;
    $('#vrRefresh').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('przycisk „Odśwież" wysyła zapytanie', requests.length === 1, requests.length);

    // --- Wyczyść filtry ---
    requests.length = 0;
    $('#vrClear').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('„Wyczyść filtry" wraca do domyślnych',
        window.VendorsPage.filterState.status === 'active'
        && window.VendorsPage.filterState.hasArticles === 'all'
        && window.VendorsPage.filterState.hasSuppliers === 'all',
        JSON.stringify(window.VendorsPage.filterState));

    // --- Ostatni status litowy nie da się wyłączyć ---
    window.VendorsPage.filterState.status = 'active';
    window.VendorsPage.syncFilterUi(window.VendorsPage.gatherFilters());
    requests.length = 0;
    $('#vrStats .rx-stat[data-status-flag="active"]').trigger('click');
    await new Promise((r) => setTimeout(r, 20));
    check('kafelek „Aktywni" nie da się wyłączyć (zostaje co najmniej jeden status)',
        requests.length === 0 && window.VendorsPage.filterState.status === 'active',
        'requests=' + requests.length + ' status=' + window.VendorsPage.filterState.status);

    fs.rmSync(htmlDir, { recursive: true, force: true });
    console.log('\n' + (fails === 0 ? 'ALL PASS' : fails + ' FAILURES'));
    process.exit(fails === 0 ? 0 : 1);
})();

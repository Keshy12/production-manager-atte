/**
 * Harness jsdom — strona P4 (karta dostawcy) /admin/purchase/vendors/edit.
 *
 * Renderowany HTML (tests/p4-render.php) + prawdziwy jQuery 3.6 + prawdziwe
 * skrypty strony, z podstawionym $.ajax. Sprawdza:
 *   - podsumowania kart (zgodność formatu PHP<->JS),
 *   - włączanie przycisku zapisu,
 *   - submit formularza (adres endpointu + payload),
 *   - CRUD osób kontaktowych BEZ przeładowania strony (B66),
 *   - listę artykułów u dostawcy (klucz itemsPerPage).
 *
 * Uruchomienie (z katalogu repozytorium):
 *   npm i --no-save jsdom
 *   node tests/jsdom/p4-edit.js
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

const html = fs.readFileSync(path.join(htmlDir, 'vendor-edit.html'), 'utf8');
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => console.log('JSDOM ERROR:', e.message));

const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    url: 'http://localhost/atte_ms_new/admin/purchase/vendors/edit?id=1',
    pretendToBeVisual: true,
    virtualConsole: vc,
});
const { window } = dom;
loadScript(window, jqueryPath);

window.eval(`
    window.jQuery.fn.collapse = function () { this.addClass('show'); return this; };
    window.jQuery.fn.modal = function () { return this; };
    window.jQuery.fn.tooltip = function () { return this; };
    window.jQuery.fn.selectpicker = function () { return this; };
`);

const base = path.join(repoDir, 'public_html/components/Admin/Purchase/Vendors/edit/');
loadScript(window, path.join(repoDir, 'public_html/components/Admin/Purchase/_shared/purchase-helpers.js'));
loadScript(window, path.join(base, 'vendor-edit-view.js'));
loadScript(window, path.join(base, 'vendor-form.js'));
loadScript(window, path.join(base, 'vendor-suppliers.js'));
loadScript(window, path.join(base, 'vendor-parts-list.js'));
loadScript(window, path.join(base, 'vendor-modal.js'));

const $ = window.jQuery;
window.setAlert = function (message, kind) {
    const $box = $('#vrFormAlertHost');
    if ($box.length === 0) { return; }
    if (!message) { $box.empty(); return; }
    $box.html('<div class="alert alert-' + (kind || 'info') + '">' + message + '</div>');
};

const requests = [];
let nextResponse = { success: true, rows: [], total: 0 };
$.ajax = function (opts) {
    requests.push({ url: opts.url, data: opts.data });
    const d = window.jQuery.Deferred();
    const p = d.promise();
    p.abort = function () {};
    setTimeout(() => d.resolve(nextResponse), 0);
    return p;
};
function lastRequest() { return requests[requests.length - 1]; }
// `data` bywa obiektem ($.ajax z obiektem) albo stringiem — sprowadzamy
// do postaci tekstowej.
const asText = (d) => (typeof d === 'string' ? d : JSON.stringify(d || {}));

(async function main() {
    await new Promise((r) => setTimeout(r, 60));

    // --- Podsumowania kart ---
    const basicText = $('#vrBasicSummary').text().trim();
    check('podsumowanie karty podstawowej nie jest puste', basicText.length > 0, basicText);
    check('podsumowanie ma atrybut title', !!$('#vrBasicSummary').attr('title'));
    check('podsumowanie statusu zawiera stan', /Aktywny|Nieaktywny/.test($('#vrStatusSummary').text()), $('#vrStatusSummary').text());

    // --- Przycisk zapisu startuje wyłączony (JS) ---
    check('przycisk zapisu wyłączony po załadowaniu', $('#vrSubmitBtn').prop('disabled') === true);

    // --- Zmiana nazwy odświeża podsumowanie i włącza zapis ---
    $('#vr_edit_name').val('Nowa nazwa "z cudzysłowem"').trigger('input');
    await new Promise((r) => setTimeout(r, 20));
    check('zmiana nazwy włącza przycisk zapisu', $('#vrSubmitBtn').prop('disabled') === false);
    check('podsumowanie karty pokazuje nową nazwę',
        $('#vrBasicSummary').text().indexOf('Nowa nazwa') > -1, $('#vrBasicSummary').text());
    check('nazwa z cudzysłowem nie wyrywa się z atrybutu title',
        $('#vrBasicSummary').attr('title').indexOf('"z cudzysłowem"') > -1, $('#vrBasicSummary').attr('title'));

    // --- Klik w podsumowanie rozwija kartę ---
    let headClicks = 0;
    $('.vxe-card-head--toggle').on('click', function () { headClicks++; });
    $('#vrBasicSummary').trigger('click');
    check('klik w podsumowanie rozwija kartę', headClicks === 1, 'klików=' + headClicks);

    // --- Enter na podsumowaniu ---
    $('#vrMoreSummary').trigger($.Event('keydown', { key: 'Enter' }));
    check('Enter na podsumowaniu rozwija kartę', headClicks === 2, 'klików=' + headClicks);

    // --- Submit formularza ---
    requests.length = 0;
    $('#vrEditForm').trigger('submit');
    await new Promise((r) => setTimeout(r, 50));
    check('submit wysyła zapytanie', requests.length === 1, requests.length);
    check('submit idzie do vendor-edit-save.php',
        requests.length === 1 && /vendor-edit-save\.php$/.test(lastRequest().url),
        requests.length ? lastRequest().url : '');
    check('adres endpointu pochodzi z serwera (data-save-url)',
        requests.length === 1 && lastRequest().url === $('#vendorEditView').attr('data-save-url'),
        requests.length ? lastRequest().url : '');
    check('payload formularza zawiera name i isActive',
        requests.length === 1 && String(lastRequest().data).indexOf('name=') > -1
        && String(lastRequest().data).indexOf('isActive=') > -1,
        requests.length ? String(lastRequest().data).slice(0, 120) : '');

    // --- Błąd z endpointu pokazany w alercie ---
    nextResponse = { success: false, error: 'Nazwa dostawcy jest wymagana.' };
    $('#vrEditForm').trigger('submit');
    await new Promise((r) => setTimeout(r, 50));
    check('błąd z endpointu trafia do alertu',
        $('#vrFormAlert').text().indexOf('Nazwa dostawcy jest wymagana.') > -1,
        $('#vrFormAlert').text().trim());

    // --- Osoby kontaktowe: lista wczytana z endpointu ---
    requests.length = 0;
    nextResponse = {
        success: true,
        total: 1,
        rows: [{ id: 11, name: 'Jan Kowalski', jobTitle: 'Kierownik', phone: '123', email: 'jan@example.test', comment: 'C', isActive: true }],
    };
    window.VendorsEditSuppliers.load();
    await new Promise((r) => setTimeout(r, 50));
    check('lista osób wczytuje się z supplier-list.php',
        requests.length === 1 && /supplier-list\.php$/.test(lastRequest().url),
        requests.length ? lastRequest().url : '');
    check('wiersz osoby jest w tabeli', $('#vrSupplierTBody tr').length === 1, $('#vrSupplierTBody tr').length);
    check('licznik osób w nagłówku zaktualizowany', $('#vrRelSupplierChip strong').text() === '1',
        $('#vrRelSupplierChip strong').text());

    // --- Dodanie osoby: bez przeładowania strony ---
    requests.length = 0;
    nextResponse = { success: true, id: 12, message: 'Osoba kontaktowa dodana pomyślnie' };
    $('#vrSupplierAddBtn').trigger('click');
    $('#vr_supplier_name').val('Nowa Osoba');
    $('#vr_supplier_email').val('nowa@example.test');
    $('#vrSupplierForm').trigger('submit');
    await new Promise((r) => setTimeout(r, 50));
    // Po udanym zapisie lista odświeża się w miejscu, więc ostatnim
    // żądaniem jest supplier-list.php — szukamy zapisu w całej kolejce.
    const addReq = requests.find((r) => /supplier-add\.php$/.test(r.url));
    check('dodanie osoby wysyła POST do supplier-add.php', !!addReq,
        requests.map((r) => r.url).join(' | '));
    check('dodanie osoby wysyła nazwę i vendor_id',
        !!addReq && asText(addReq.data).indexOf('Nowa Osoba') > -1
        && asText(addReq.data).indexOf('vendor_id') > -1,
        addReq ? asText(addReq.data) : '');
    check('dodanie osoby NIE przeładowuje strony (brak location.assign)',
        window.location.href.indexOf('/admin/purchase/vendors/edit?id=1') > -1, window.location.href);

    // --- Zmiana statusu osoby ---
    requests.length = 0;
    nextResponse = { success: true, isActive: false, message: 'Osoba kontaktowa wyłączona' };
    $('#vrSupplierTBody .vr-supplier-toggle-btn').trigger('click');
    $('#vrConfirmToggleSupplier').trigger('click');
    await new Promise((r) => setTimeout(r, 50));
    const toggleReq = requests.find((r) => /supplier-toggle-active\.php$/.test(r.url));
    check('zmiana statusu osoby wysyła POST do supplier-toggle-active.php', !!toggleReq,
        requests.map((r) => r.url).join(' | '));

    // --- Lista artykułów u dostawcy ---
    requests.length = 0;
    nextResponse = {
        success: true,
        rows: [{
            id: 5,
            partName: 'Kondensator 100nF',
            producerName: 'Murata',
            unitName: 'szt.',
            vendorPartNo: 'V-123',
            producerPartNo: 'P-456',
            comment: 'Komentarz artykułu',
            isActive: true,
            packQuantities: [10, 100],
        }],
        total: 1,
        page: 1,
        itemsPerPage: 10,
        pages: 1,
    };
    window.VendorsEditParts.load(1);
    await new Promise((r) => setTimeout(r, 50));
    check('lista artykułów odpytuje vendor-parts-modal-list.php',
        requests.length === 1 && /vendor-parts-modal-list\.php$/.test(lastRequest().url),
        requests.length ? lastRequest().url : '');
    check('lista artykułów wysyła itemsPerPage (B178)',
        requests.length === 1 && asText(lastRequest().data).indexOf('itemsPerPage') > -1,
        requests.length ? asText(lastRequest().data) : '');
    check('lista artykułów NIE wysyła per_page',
        requests.length === 1 && asText(lastRequest().data).indexOf('per_page') === -1);
    // Sama odpowiedź nie wystarczy — wiersze muszą być wyrenderowane.
    // (Bez `seq` na module `++this.seq` dawało NaN, a `NaN !== NaN`
    // odrzucało odpowiedź: lista zostawała na szkielecie.)
    check('lista artykułów renderuje wiersze',
        $('#vrVpTBody tr').length === 1, 'wierszy: ' + $('#vrVpTBody tr').length);
    check('lista artykułów pokazuje nazwę artykułu',
        $('#vrVpTBody').text().indexOf('Kondensator 100nF') > -1, $('#vrVpTBody').text().trim());
    check('lista artykułów pokazuje opakowania',
        $('#vrVpTBody .vr-pack-badge').length === 2, 'plakietki: ' + $('#vrVpTBody .vr-pack-badge').length);
    check('podsumowanie listy artykułów przestaje wczytywać',
        $('#vrVpSummary').text().indexOf('Wczytywanie') === -1, $('#vrVpSummary').text().trim());

    fs.rmSync(htmlDir, { recursive: true, force: true });
    console.log('\n' + (fails === 0 ? 'ALL PASS' : fails + ' FAILURES'));
    process.exit(fails === 0 ? 0 : 1);
})();

/**
 * Harness jsdom — zgodność podsumowania karty PHP ↔ JS.
 *
 * Formularz dostawcy pokazuje jednolinijkowe podsumowanie zwiniętej
 * karty. PHP renderuje je przy pierwszym malowaniu strony, a JS
 * odświeża po każdej zmianie pola — oba wyniki muszą być BAJT W BAJT
 * takie same, inaczej operator zobaczy skok w tekście.
 *
 * Ten harness porównuje `prx_card_summary()` (PHP) z
 * `PurchaseUI.cardSummary()` (JS) dla tej samej listy elementów.
 *
 * Uruchomienie (z katalogu repozytorium):
 *   node tests/jsdom/p4-summary-parity.js
 *
 * Wymagania: jsdom (npm i --no-save jsdom) + jQuery 3.6 — ścieżka
 * w JQUERY_PATH albo tests/jsdom/jquery.min.js.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { JSDOM } = require('jsdom');

const repoDir = path.resolve(__dirname, '..', '..');
const jqueryPath = process.env.JQUERY_PATH || path.join(__dirname, 'jquery.min.js');

let fails = 0;
function check(label, ok, detail) {
    if (!ok) { fails++; }
    console.log((ok ? 'OK   ' : 'FAIL ') + label + (detail !== undefined ? ' — ' + detail : ''));
}

// --- JQuery w pustym dokumencie (sam helper esc potrzebuje DOM) ---
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only',
    url: 'http://localhost/atte_ms_new/',
});
const { window } = dom;
window.eval(fs.readFileSync(jqueryPath, 'utf8'));
window.eval(fs.readFileSync(
    path.join(repoDir, 'public_html/components/Admin/Purchase/_shared/purchase-helpers.js'), 'utf8'));
const PurchaseUI = window.PurchaseUI;

// --- Te same listy elementów dla PHP i JS ---
const cases = [
    { label: 'pusta lista', items: [] },
    { label: 'wartości (basic)', items: [
        { label: 'nazwa', kind: 'strong', value: 'ACME Sp. z o.o.' },
        { label: 'waluta', kind: 'value', value: 'PLN' },
        { label: 'adres', kind: 'value', value: 'ul. Testowa 1' },
    ] },
    { label: 'puste pole (basic)', items: [
        { label: 'nazwa', kind: 'strong', value: 'ACME' },
        { label: 'waluta', kind: 'value', value: '' },
        { label: 'adres', kind: 'value', value: 'ul. Testowa 1' },
    ] },
    { label: 'cudzysłowy i znaki specjalne', items: [
        { label: 'nazwa', kind: 'strong', value: 'Firma "A" & B <Sp.>' },
        { label: 'komentarz', kind: 'label', value: "Cudzysłów apostrof ' i & < >" },
    ] },
    { label: 'status', items: [
        { label: 'Aktywny', labelOff: 'Nieaktywny', kind: 'status', value: '1' },
    ] },
    { label: 'status wyłączony', items: [
        { label: 'Aktywny', labelOff: 'Nieaktywny', kind: 'status', value: '0' },
    ] },
    { label: 'jednostka (1)', items: [
        { label: 'Czas dostawy', kind: 'unit', value: '1', unitOne: 'dzień', unitMany: 'dni' },
    ] },
    { label: 'jednostka (5)', items: [
        { label: 'Czas dostawy', kind: 'unit', value: '5', unitOne: 'dzień', unitMany: 'dni' },
    ] },
    { label: 'etykieta zamiast wartości', items: [
        { label: 'adres sklepu', kind: 'label', value: 'https://sklep.test' },
    ] },
    { label: 'szablon (draft)', items: [
        { label: 'RFQ', abbr: 'RFQ', kind: 'draft', value: 'Domyślny szablon ★' },
        { label: 'PO', abbr: 'PO', kind: 'draft', value: '' },
    ] },
    { label: 'wieloliniowa wartość', items: [
        { label: 'adres', kind: 'value', value: 'ul. Testowa 1\n   mieszkanie 5' },
    ] },
    { label: 'spacje Unicode (NBSP, wąska NBSP, twarda spacja)', items: [
        { label: 'nazwa', kind: 'strong', value: 'Kondensator\u00a0100nF\u202fX' },
        { label: 'adres', kind: 'value', value: 'ul. Testowa\u30001' },
    ] },
    { label: 'U+FEFF (BOM)', items: [
        { label: 'nazwa', kind: 'strong', value: 'ACME\ufeffSp. z o.o.' },
    ] },
];

for (const c of cases) {
    const phpOut = execFileSync('php', [
        path.join(repoDir, 'tests', 'p4-summary.php'),
        JSON.stringify(c.items),
    ], {
        encoding: 'utf8',
        // Xdebug wypisuje ostrzeżenie o debuggerze na stderr — wyłączamy.
        env: Object.assign({}, process.env, { XDEBUG_MODE: 'off' }),
    });
    const php = JSON.parse(phpOut);
    const js = PurchaseUI.cardSummary(c.items, ' · ', 'vxe-sum-missing');

    check('HTML zgodny: ' + c.label, php.html === js[0], php.html === js[0] ? '' : ('PHP: ' + php.html + ' | JS: ' + js[0]));
    check('tooltip zgodny: ' + c.label, php.title === js[1], php.title === js[1] ? '' : ('PHP: ' + php.title + ' | JS: ' + js[1]));
}

console.log('\n' + (fails === 0 ? 'ALL PASS' : fails + ' FAILURES'));
process.exit(fails === 0 ? 0 : 1);

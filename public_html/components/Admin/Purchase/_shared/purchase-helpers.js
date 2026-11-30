/**
 * purchase-helpers.js — wspólne helpery stron administracyjnych modułu
 * zakupowego (/admin/purchase/**).
 *
 * Pierwszy wspólny krok reformatu: strony list (Producenci, Dostawcy,
 * Artykuły u dostawcy) są niemal kopiami siebie, a każda z nich
 * definiowała własną kopię `esc()`. Ten plik jest jedynym miejscem,
 * w którym te helpery żyją — kolejne strony mają go używać zamiast
 * kopiować funkcje.
 *
 * Konwencje:
 *   - `esc()` — do treści HTML (tekst w elementach). ESCAPUJE `& < >`,
 *     ale NIE `"` — do atrybutów używaj `escAttr()`.
 *   - `escAttr()` — do atrybutów (`title="…"`, `aria-label="…"`). ESCAPUJE
 *     również `"` i `'`, więc nazwa producenta z cudzysłowem nie wyrywa
 *     się z atrybutu (B04).
 *   - `fmtQty()` / `fmtMoney()` — liczby w formacie polskim.
 *   - `plural()` — polska liczba mnoga 1 / 2–4 / 5+ (z wyjątkiem
 *     12–14). `pluralGen()` — wersja dopełniacza ("z 1 producenta" /
 *     "z 5 producentów"), używana tam, gdzie po liczebniku stoi
 *     przyimek/akapit wymagający dopełniacza.
 *
 * Moduł nie ma zależności poza jQuery (załadowanym globalnie) i nie
 * tworzy własnych globalnych poza `window.PurchaseUI`.
 */
(function (window) {
    'use strict';

    const $ = window.jQuery;

    // ---------- escaping ----------

    /** Tekst do treści HTML. NIE używaj w atrybutach (patrz escAttr). */
    function esc(str) {
        return $('<div>').text(str == null ? '' : String(str)).html();
    }

    /** Tekst do atrybutu HTML — escapuje też `"` i `'`. */
    function escAttr(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // ---------- liczby ----------

    /** Ilość: maks. 4 miejsca po przecinku, format polski. */
    function fmtQty(n) {
        const v = parseFloat(n);
        if (isNaN(v)) return '—';
        return v.toLocaleString('pl-PL', { maximumFractionDigits: 4 });
    }

    /** Kwota: 2 miejsca po przecinku, format polski. */
    function fmtMoney(n) {
        const v = parseFloat(n);
        if (isNaN(v)) return '—';
        return v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // ---------- polska liczba mnoga ----------

    /** 1 → one, 2–4 (bez 12–14) → few, reszta → many. */
    function plural(n, one, few, many) {
        const count = Math.abs(parseInt(n, 10) || 0);
        if (count === 1) return one;
        const mod10 = count % 10;
        const mod100 = count % 100;
        if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
        return many;
    }

    /** Wersja dopełniacza: 1 → one ("1 producenta"), reszta → many. */
    function pluralGen(n, one, many) {
        return (Math.abs(parseInt(n, 10) || 0) === 1) ? one : many;
    }

    // ---------- filtry ----------

    /**
     * Format wire dla wymiaru trójstanowego:
     * 'used' → 'true', 'unused' → 'false', cokolwiek innego → null
     * (serwer traktuje null jako brak filtra).
     */
    function triBool(raw) {
        if (raw === 'used')   return 'true';
        if (raw === 'unused') return 'false';
        return null;
    }

    // ---------- podsumowania zwiniętych kart ----------

    /**
     * Pole bez wartości: sama nazwa pola w stylu „brak".
     * Klasa CSS jest parametrem — prefiks jest różny na każdej stronie
     * (`pre-`, `vxe-`).
     */
    function summaryMissing(name, cssClass) {
        return '<span class="' + escAttr(cssClass || 'pre-sum-missing') + '">' + esc(name) + '</span>';
    }

    /** Wartość do tooltipu: jedna linia (kolejne białe znaki → jedna spacja). */
    function summaryOneLine(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    /**
     * Linijka podsumowania zwiniętej karty formularza — ta sama
     * reguła co `prx_card_summary()` w ../_shared/purchase-format.php.
     *
     * Każdy element `items` to:
     *   { label: 'nazwa', value: 'ACME', html: '<strong>ACME</strong>' }
     * - `label` — nazwa pola (pokazywana, gdy pole jest puste, i jako
     *   prefiks w tooltipie),
     * - `value` — wartość (pusta = pole puste),
     * - `html` — opcjonalny gotowy fragment HTML zamiast escapowanej
     *   wartości; wywołujący musi go wcześniej escapować.
     *
     * Zwraca parę [html, tooltip].
     */
    function cardSummary(items, sep, cssClass) {
        const separator = sep === undefined ? ' · ' : sep;
        const htmlParts = [];
        const titleParts = [];
        (items || []).forEach(function (item) {
            const label = String(item.label == null ? '' : item.label);
            const value = summaryOneLine(item.value);
            if (value === '') {
                htmlParts.push(summaryMissing(label, cssClass));
                titleParts.push(label + ': —');
                return;
            }
            htmlParts.push(item.html === undefined ? esc(value) : item.html);
            titleParts.push(label + ': ' + value);
        });
        return [htmlParts.join(separator), titleParts.join(separator)];
    }

    // ---------- HTML ----------

    /** Blok pustego stanu / błędu (klasy rx-* z receipts-ui.css). */
    function emptyHtml(icon, tone, title, text, actionsHtml) {
        return '<div class="rx-empty">' +
            '<div class="rx-empty-icon' + (tone ? ' rx-empty-icon--' + tone : '') + '"><i class="bi ' + icon + '"></i></div>' +
            '<div class="rx-empty-title">' + esc(title) + '</div>' +
            '<div class="rx-empty-text">' + esc(text) + '</div>' +
            (actionsHtml ? '<div class="prx-empty-actions">' + actionsHtml + '</div>' : '') +
        '</div>';
    }

    /**
     * Wiersze szkieletu (pierwsze wczytanie listy).
     *
     * `columns` — tablica opisów kolumn:
     *   { td: 'klasa td', spans: ['klasa rx-skel …', …] }
     * Każdy span dostaje klasę `rx-skel` plus własne klasy. Szerokości
     * definiuje CSS (`.prx-skel--…`), nigdy atrybut style.
     */
    function skeletonRows(columns, rowCount, rowClass) {
        let html = '';
        for (let i = 0; i < rowCount; i++) {
            html += '<tr class="' + (rowClass || '') + '">';
            columns.forEach(function(col) {
                html += '<td' + (col.td ? ' class="' + col.td + '"' : '') + '>';
                (col.spans || []).forEach(function(spanClass) {
                    html += '<span class="rx-skel ' + spanClass + '"></span>';
                });
                html += '</td>';
            });
            html += '</tr>';
        }
        return html;
    }

    // ---------- paginacja ----------

    /** Pojedynczy przycisk pagera (klasa .prx-page-btn). */
    function pagerBtn(action, icon, title, disabled) {
        return '<button type="button" class="btn rx-btn-quiet prx-page-btn" data-action="' + action + '"' +
            ' title="' + escAttr(title) + '" aria-label="' + escAttr(title) + '"' + (disabled ? ' disabled' : '') + '>' +
            '<i class="bi ' + icon + '"></i></button>';
    }

    /**
     * Menu wyboru strony. `dir` to 'dropup' albo '' (w dół).
     * Bieżąca strona dostaje aria-current="page".
     */
    function pagerMenu(currentPage, pages, dir) {
        let items = '';
        for (let p = 1; p <= pages; p++) {
            items += '<a class="dropdown-item prx-page-item' + (p === currentPage ? ' active' : '') + '"' +
                (p === currentPage ? ' aria-current="page"' : '') +
                ' href="#" data-page="' + p + '">Strona ' + p + '</a>';
        }
        return '<div class="btn-group btn-group-sm ' + dir + '">' +
            '<button type="button" class="btn rx-btn-quiet dropdown-toggle rx-pager-current" data-toggle="dropdown"' +
            ' aria-label="Strona ' + currentPage + ' z ' + pages + '">' +
            'Strona ' + currentPage + ' z ' + pages + '</button>' +
            '<div class="dropdown-menu dropdown-menu-right rx-pager-menu">' + items + '</div>' +
            '</div>';
    }

    window.PurchaseUI = {
        esc: esc,
        escAttr: escAttr,
        fmtQty: fmtQty,
        fmtMoney: fmtMoney,
        plural: plural,
        pluralGen: pluralGen,
        triBool: triBool,
        summaryMissing: summaryMissing,
        summaryOneLine: summaryOneLine,
        cardSummary: cardSummary,
        emptyHtml: emptyHtml,
        skeletonRows: skeletonRows,
        pagerBtn: pagerBtn,
        pagerMenu: pagerMenu,
    };
})(window);

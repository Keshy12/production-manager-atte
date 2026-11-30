/**
 * vendor-parts-list.js — lista artykułów u dostawcy w modalu powiązań.
 *
 * Moduł w obiekcie `window.VendorsEditParts`. Dostawca może mieć tysiące
 * artykułów, więc lista jest rysowana z AJAX-u
 * (edit/vendor-parts-modal-list.php) — jedna strona wyników plus filtry
 * i pager. PHP zostawia tylko skorupę tabeli.
 *
 * Adres endpointu bierze się z adresu własnego skryptu (katalog edit/) —
 * nigdy na sztywno z prefiksem instalacji (B69).
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w module. Nie wolno
 * używać tam `.bind(this)`.
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    // Katalog, w którym leży ten skrypt (…/Vendors/edit/) — z niego
    // bierzemy adres endpointu. Musi być odczytany w czasie wykonania
    // skryptu, nie w $(document).ready().
    const selfUrl = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.split(/[?#]/)[0]
        : '';
    const editDir = selfUrl ? selfUrl.replace(/[^/]+$/, '') : '';

    const VendorsEditParts = {
        page: null,
        state: { q: '', status: 'all', packs: 'all', page: 1, total: null, pages: 0 },
        PER_PAGE: 10,
        COMMENT_TRUNCATE_AT: 200,
        // Numer bieżącego żądania — każde nowe wywołanie unieważnia
        // odpowiedź poprzedniego (`mySeq !== this.seq`). Bez tego pola
        // `++this.seq` dawałoby NaN, a `NaN !== NaN` zawsze jest prawdą —
        // odpowiedź byłaby odrzucana i lista nigdy by się nie rysowała.
        seq: 0,
        // Żądanie w toku (do przerwania przy nowym wywołaniu).
        xhr: null,
        // Czy lista była już wczytana (pierwsze wczytanie rysuje szkielet).
        loadedOnce: false,
        // Timer debounce wyszukiwarki.
        timer: null,

        init: function (page) {
            this.page = page;
            const $block = $('#vrVpBlock');
            if ($block.length === 0) return;   // tryb tworzenia — brak bloku

            this.vendorId = parseInt($block.attr('data-vendor-id'), 10) || 0;
            this.endpoint = editDir + 'vendor-parts-modal-list.php';

            this.bindEvents();
        },

        // ============================================================
        // Formaty
        // ============================================================

        // Ilość bez zer końcowych (10 zamiast 10.0000; 0.5 zostaje 0.5).
        fmtQty: function (n) {
            const f = parseFloat(n);
            if (isNaN(f)) { return String(n == null ? '—' : n); }
            return String(Math.round(f * 10000) / 10000);
        },

        // Czy filtry są domyślne (nic nie zawężone)?
        isDefault: function () {
            return this.state.q === '' && this.state.status === 'all' && this.state.packs === 'all';
        },

        // Zakres w podsumowaniu: „tylko aktywne · bez opakowania".
        scope: function () {
            const parts = [];
            if (this.state.status === 'active')   { parts.push('tylko aktywne'); }
            if (this.state.status === 'inactive') { parts.push('tylko nieaktywne'); }
            if (this.state.packs === 'with')      { parts.push('z opakowaniem'); }
            if (this.state.packs === 'without')   { parts.push('bez opakowania'); }
            return parts.join(' · ');
        },

        // ============================================================
        // Render
        // ============================================================

        // Wiersz — ten sam markup, co renderował PHP przed AJAX-em
        // (klasy .vr-vp-* mają już style w vendor-edit-ui.css).
        renderRow: function (vp) {
            const isActive = vp.isActive === true || vp.isActive === 1 || vp.isActive === '1';
            const rowClass = isActive ? 'vr-vp-row--active' : 'vr-vp-row--inactive';

            // Artykuł: nazwa z katalogu + numer u dostawcy / producenta.
            let artykulCell = PurchaseUI.esc(vp.partName || '');
            const vn = vp.vendorPartNo || '';
            const pn = vp.producerPartNo || '';
            if (vn !== '' && pn !== '' && vn === pn) {
                artykulCell += '<span class="vr-vp-sub">Nr dost./prod.: <span class="vr-vp-code">'
                            + PurchaseUI.esc(vn) + '</span></span>';
            } else {
                if (vn !== '') {
                    artykulCell += '<span class="vr-vp-sub">Nr dost.: <span class="vr-vp-code">'
                                + PurchaseUI.esc(vn) + '</span></span>';
                }
                if (pn !== '') {
                    artykulCell += '<span class="vr-vp-sub">Nr prod.: <span class="vr-vp-code">'
                                + PurchaseUI.esc(pn) + '</span></span>';
                }
            }

            // Opakowania — po jednej plakietce na wielkość paczki.
            let packsHtml = '<span class="text-muted">—</span>';
            if (Array.isArray(vp.packQuantities) && vp.packQuantities.length > 0) {
                packsHtml = vp.packQuantities.map(function (p) {
                    return '<span class="vr-pack-badge">' + PurchaseUI.esc(this.fmtQty(p)) + '</span>';
                }, this).join('');
            }

            // Komentarz — ikona + treść ucięta; pełna w title.
            const rawCmt = (vp.comment == null ? '' : String(vp.comment)).trim();
            let cmtHtml = '<span class="text-muted">—</span>';
            if (rawCmt !== '') {
                const full = PurchaseUI.escAttr(rawCmt);
                const visible = rawCmt.length > this.COMMENT_TRUNCATE_AT
                    ? PurchaseUI.esc(rawCmt.slice(0, this.COMMENT_TRUNCATE_AT)) + '…'
                    : PurchaseUI.esc(rawCmt);
                cmtHtml = '<small class="vr-vp-comment" title="' + full + '">'
                        + '<i class="bi bi-journal-text"></i> ' + visible + '</small>';
            }

            return '<tr class="' + rowClass + '">' +
                '<td class="vr-vp-col-id text-center">' + PurchaseUI.esc(vp.id) + '</td>' +
                '<td>' + artykulCell + '</td>' +
                '<td>' + (vp.producerName ? PurchaseUI.esc(vp.producerName) : '<span class="text-muted">—</span>') + '</td>' +
                '<td>' + (vp.unitName ? PurchaseUI.esc(vp.unitName) : '<span class="text-muted">—</span>') + '</td>' +
                '<td>' + packsHtml + '</td>' +
                '<td>' + cmtHtml + '</td>' +
            '</tr>';
        },

        // Szkielet pierwszego wczytania (klasy .rx-skel z receipts-ui.css).
        // Szerokości są w CSS (vendor-edit-ui.css), nie w atrybutach style.
        skeletonHtml: function () {
            const columns = [
                { td: 'vr-vp-col-id text-center', spans: ['rx-skel--sm vxe-skel--vp-id'] },
                { td: '',                       spans: ['vxe-skel--vp-name', 'rx-skel--sm vxe-skel--vp-sub'] },
                { td: '',                       spans: ['vxe-skel--vp-producer'] },
                { td: '',                       spans: ['rx-skel--sm vxe-skel--vp-unit'] },
                { td: '',                       spans: ['rx-skel--sm vxe-skel--vp-packs'] },
                { td: '',                       spans: ['vxe-skel--vp-comment'] },
            ];
            return PurchaseUI.skeletonRows(columns, 6, 'rx-skel-row');
        },

        // Pusty stan: „nie ma żadnych" vs „filtry nie pasują".
        emptyHtml: function () {
            if (!this.isDefault()) {
                return '<div class="rx-empty rx-empty--compact">' +
                    '<div class="rx-empty-icon"><i class="bi bi-funnel"></i></div>' +
                    '<div class="rx-empty-title">Brak wyników</div>' +
                    '<div class="rx-empty-text">' +
                        'Żaden artykuł nie pasuje do filtrów. Zmień je albo wyczyść.</div>' +
                    '</div>';
            }
            return '<div class="rx-empty rx-empty--compact">' +
                '<div class="rx-empty-icon"><i class="bi bi-box-seam"></i></div>' +
                '<div class="rx-empty-title">Brak artykułów</div>' +
                '<div class="rx-empty-text">' +
                    'Ten dostawca nie ma jeszcze przypisanych artykułów.</div>' +
                '</div>';
        },

        // Stan kontrolek: segmenty + link „Wyczyść filtry".
        syncUi: function () {
            // `this` w callbacku `.each()` to element DOM, nie moduł —
            // stan bierzemy z domknięcia.
            const state = this.state;
            $('#vrVpBlock .rx-seg [data-vp-dim]').each(function () {
                const on = state[$(this).attr('data-vp-dim')] === $(this).attr('data-vp-value');
                $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
            });
            $('#vrVpClear').toggleClass('d-none', this.isDefault());
        },

        // Licznik w nagłówku bloku: po filtrach liczba przefiltrowanych,
        // a w title zawsze liczba wszystkich — żeby chip w nagłówku modala
        // (serwerowy, bez filtrów) nie wyglądał na sprzeczny.
        updateChip: function () {
            if (this.state.total === null) { return; }
            const $chip = $('#vrVpCountChip');
            const all = $chip.attr('data-vp-all') || '0';
            $chip.text(this.state.total);
            $chip.attr('title', this.isDefault()
                ? 'Wszystkie artykuły tego dostawcy'
                : 'Artykuły po zastosowaniu filtrów (wszystkich: ' + all + ')');
        },

        // Linijka wyników.
        renderSummary: function () {
            const $el = $('#vrVpSummary');
            if (this.state.total === null) {
                $el.text('Wczytywanie artykułów…');
                return;
            }
            if (this.state.total === 0) {
                $el.html((this.isDefault() ? '' : '<i class="bi bi-funnel-fill"></i> ') + 'Brak wyników');
                return;
            }
            const first = (this.state.page - 1) * this.PER_PAGE + 1;
            const last  = Math.min(this.state.page * this.PER_PAGE, this.state.total);
            const scope = this.scope();
            $el.html((this.isDefault() ? '' : '<i class="bi bi-funnel-fill"></i> ') +
                'Wyświetlanie <strong>' + first + '–' + last + '</strong> z <strong>' +
                this.state.total + '</strong> ' + PurchaseUI.plural(this.state.total, 'artykuł', 'artykuły', 'artykułów') +
                (scope ? ' <span class="text-faint">·</span> ' + scope : ''));
        },

        // Pager — wspólne helpery PurchaseUI (klasy .prx-page-btn /
        // .prx-page-item).
        renderPager: function () {
            const $top = $('#vrVpPagerTop');
            if (this.state.total === null || this.state.total === 0 || this.state.pages <= 1) {
                $top.empty();
                return;
            }
            const atStart = this.state.page <= 1;
            const atEnd   = this.state.page >= this.state.pages;

            $top.html('<div class="btn-group btn-group-sm vxe-vp-pager-compact" role="group" aria-label="Strony artykułów">' +
                PurchaseUI.pagerBtn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart) +
                PurchaseUI.pagerMenu(this.state.page, this.state.pages, '') +
                PurchaseUI.pagerBtn('next', 'bi-chevron-right', 'Następna strona', atEnd) +
                '</div>');
        },

        // ============================================================
        // Pobieranie
        // ============================================================

        load: function (page) {
            if (this.vendorId <= 0) { return; }
            const p = Math.max(1, parseInt(page, 10) || 1);
            this.state.page = p;
            this.state.q = ($('#vrVpSearch').val() || '').trim();
            this.syncUi();

            const mySeq = ++this.seq;
            if (this.xhr) { this.xhr.abort(); }

            if (!this.loadedOnce) {
                // Pierwsze wczytanie — szkielet w miejscu wierszy.
                $('#vrVpTBody').html(this.skeletonHtml());
                $('#vrVpTableWrap').prop('hidden', false);
                $('#vrVpEmpty').prop('hidden', true).empty();
            } else {
                // Kolejne wczytanie — poprzednie wiersze zostają widoczne
                // (przygaszone), żeby nie migać pustą tabelą.
                $('#vrVpTableWrap').addClass('is-loading');
            }

            this.xhr = $.ajax({
                url: this.endpoint,
                type: 'POST',
                data: {
                    vendor_id:    this.vendorId,
                    page:         p,
                    itemsPerPage: this.PER_PAGE,
                    q:            this.state.q,
                    status:       this.state.status,
                    packs:        this.state.packs,
                },
                dataType: 'json',
            })
            .done(function (r) {
                if (mySeq !== this.seq) { return; }
                $('#vrVpTableWrap').removeClass('is-loading');

                if (!r || !r.success) {
                    VendorsEdit.flash((r && r.error) ? r.error : 'Błąd ładowania artykułów.', 'danger');
                    return;
                }

                const total = parseInt(r.total, 10) || 0;
                const pages = parseInt(r.pages, 10) || 0;
                const rows  = r.rows || [];

                // Strona poza zakresem (np. filtr zmieniony na dalszej
                // stronie) — wracamy na pierwszą.
                if (total > 0 && p > pages) {
                    this.load(1);
                    return;
                }

                this.state.total = total;
                this.state.pages = pages;
                this.loadedOnce  = true;

                if (total === 0) {
                    $('#vrVpTBody').empty();
                    $('#vrVpTableWrap').prop('hidden', true);
                    $('#vrVpEmpty').html(this.emptyHtml()).prop('hidden', false);
                } else {
                    $('#vrVpEmpty').prop('hidden', true).empty();
                    $('#vrVpTableWrap').prop('hidden', false);
                    $('#vrVpTBody').html(rows.map(this.renderRow.bind(this)).join(''));
                }

                this.updateChip();
                this.renderSummary();
                this.renderPager();
            }.bind(this))
            .fail(function (xhr, status) {
                if (status === 'abort' || mySeq !== this.seq) { return; }
                $('#vrVpTableWrap').removeClass('is-loading');
                let msg = 'Błąd komunikacji z serwerem.';
                // Server zwraca JSON z komunikatem — pokazujemy go, zamiast
                // odrzucać payload (B205).
                try {
                    const r = JSON.parse(xhr.responseText);
                    if (r && r.error) { msg = r.error; }
                } catch (e) { /* zostaw domyślny komunikat */ }
                VendorsEdit.flash(msg, 'danger');
            }.bind(this))
            .always(function () {
                if (mySeq === this.seq) { this.xhr = null; }
            }.bind(this));
        },

        // Zmiana filtra — zawsze wracamy na stronę 1.
        filterChanged: function () {
            this.load(1);
        },

        // ============================================================
        // Zdarzenia
        // ============================================================

        bindEvents: function () {
            const module = this;

            // Wyszukiwarka: krótka zwłoka, żeby nie odpytywać po każdym
            // znaku; Enter od razu.
            $('#vrVpSearch').on('input', function () {
                clearTimeout(module.timer);
                module.timer = setTimeout(function () { module.filterChanged(); }, 300);
            }).on('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    clearTimeout(module.timer);
                    module.filterChanged();
                }
            });

            // Przełączniki filtra.
            $('#vrVpBlock').on('click', '.rx-seg [data-vp-dim]', function () {
                const dim = $(this).attr('data-vp-dim');
                const val = $(this).attr('data-vp-value');
                if (module.state[dim] === val) { return; }
                module.state[dim] = val;
                module.filterChanged();
            });

            // Wyczyść filtry.
            $('#vrVpClear').on('click', function () {
                module.state.q = '';
                module.state.status = 'all';
                module.state.packs = 'all';
                $('#vrVpSearch').val('');
                module.filterChanged();
            });

            // Pager.
            $('#vrVpPagerTop').on('click', '.prx-page-btn', function () {
                const act = $(this).attr('data-action');
                if (act === 'prev')      { module.load(module.state.page - 1); }
                else if (act === 'next') { module.load(module.state.page + 1); }
            });
            $('#vrVpPagerTop').on('click', '.prx-page-item', function (e) {
                e.preventDefault();
                module.load(parseInt($(this).attr('data-page'), 10) || 1);
            });
        },
    };

    window.VendorsEditParts = VendorsEditParts;
})(window, jQuery);

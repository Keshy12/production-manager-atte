/**
 * vendors-view.js
 *
 * Admin view for /admin/purchase/vendors. The page is filter-driven and
 * laid out like /purchase/documents: a row of stat tiles (filter
 * shortcuts), a compact toolbar, a results line with the top pager, and
 * an AJAX-rendered table in a panel with the full pager below. Adding a
 * new vendor is done via a dedicated edit page at
 * /admin/purchase/vendors/edit (the "Dodaj dostawcę" button in the page
 * header navigates there).
 *
 * The edit flow is a dedicated page — see /admin/purchase/vendors/edit
 * (wired in index.php and rendered by edit/vendor-edit-view.php). Each
 * row's "Edytuj" button is a plain anchor that navigates there.
 *
 * Suppliers + vendor-parts are managed inline on the edit page (full
 * supplier CRUD + read-only vendor-parts list); no detail modal.
 *
 * Filter state:
 *   - three "dimensions" live in `filterState` (status, hasArticles,
 *     hasSuppliers) and are shown by BOTH the stat tiles and the toolbar
 *     segmented buttons — syncFilterUi() paints both from that one object,
 *     so they can never disagree;
 *   - search and the date range live in their inputs.
 *   Defaults (isDefault): status = active, everything else off.
 *
 * Tile groups (vendors-view.php), both made of switch-style toggles:
 *   - "Status": Aktywni / Nieaktywni (data-status-flag). Two independent
 *     switches that map onto the endpoint's single `status` value:
 *     only Aktywni -> 'active' (default), only Nieaktywni -> 'inactive',
 *     both -> 'all'. At least one stays on: clicking the only lit one
 *     does nothing (it is marked aria-disabled + titled). There is no
 *     "Wszystkie" tile or button — "all" is simply both switches on.
 *   - "Niekompletne dane": Bez artykułów / Bez osób kontaktowych
 *     (data-dim / data-value). Independent on/off; clicking a lit tile
 *     resets only that dimension to its default.
 *
 * Tile counts come from `stats` in the vendor-list.php response: each is
 * the count under the CURRENT filters with only that tile's dimension
 * overridden (stats.active / stats.inactive for the status switches;
 * stats.noArticles / stats.noSuppliers for the second group).
 *
 * Adresy endpointu i stron bierze się z atrybutów data-* w markupie
 * (vendors-view.php) oraz z adresu własnego skryptu — dzięki temu
 * strona działa niezależnie od prefiksu instalacji i portu (B69/B184).
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w VendorsPage.
 * Nie wolno używać tu `.bind(this)` — nadpisałoby `this` elementu
 * obiektem strony i `$(this).attr(...)` zwracałoby undefined (wszystkie
 * przyciski milczą). Element bierzemy z `$(this)`, logikę z obiektu
 * strony.
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    // Katalog, w którym leży ten skrypt — z niego bierzemy adres
    // endpointu (vendor-list.php), więc nie ma na sztywno wpisanego
    // prefiksu '/atte_ms_new'.
    const selfUrl = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.split(/[?#]/)[0]
        : '';
    const moduleDir = selfUrl ? selfUrl.replace(/[^/]+$/, '') : '';

    const VendorsPage = {
        // ---------- state ----------
        DEFAULTS: { status: 'active', hasArticles: 'all', hasSuppliers: 'all' },
        STATUS_LOCK_TITLE: 'Co najmniej jeden status musi być zaznaczony',
        SEARCH_DEBOUNCE_MS: 300,

        itemsPerPage: 10,
        currentPage: 1,
        totalCount: null,      // null = unknown yet (loading)
        listXhr: null,
        listSeq: 0,
        hasLoadedOnce: false,
        searchTimer: null,
        filterState: null,

        init: function () {
            const $view = $('#vendorsView');
            if ($view.length === 0) { return; }

            this.ajaxBase = moduleDir
                || ((typeof window.COMPONENTS_PATH !== 'undefined' ? window.COMPONENTS_PATH : '') + '/Admin/Purchase/Vendors/');
            // Adresy z serwera (data-*), bez wpisywania prefiksu instalacji.
            this.editBase = $view.attr('data-edit-url') || '';
            this.addUrl = $view.attr('data-add-url') || '';
            this.filterState = $.extend({}, this.DEFAULTS);

            this.bindEvents();
            this.loadList();
        },

        // ---------- helpers ----------

        postAjax: function (endpoint, data) {
            return $.ajax({ url: this.ajaxBase + endpoint, type: 'POST', data: data, dataType: 'json' });
        },

        // "z 1 dostawcy" / "z 5 dostawców" (dopełniacz).
        vendorsGen: function (n) {
            return PurchaseUI.pluralGen(n, 'dostawcy', 'dostawców');
        },

        // ============================================================
        // Filters
        // ============================================================

        // Current filters as the UI sees them ('all' | 'used' | 'unused' for
        // the two tri-state dimensions).
        gatherFilters: function () {
            return {
                status:       this.filterState.status,
                hasArticles:  this.filterState.hasArticles,
                hasSuppliers: this.filterState.hasSuppliers,
                search:       ($('#vrFilterSearch').val() || '').trim(),
                dateFrom:     $('#vrFilterDateFrom').val() || '',
                dateTo:       $('#vrFilterDateTo').val()   || '',
            };
        },

        // True when nothing differs from the page defaults.
        isDefault: function (f) {
            return f.status === this.DEFAULTS.status
                && f.hasArticles === this.DEFAULTS.hasArticles
                && f.hasSuppliers === this.DEFAULTS.hasSuppliers
                && f.search === ''
                && f.dateFrom === ''
                && f.dateTo === '';
        },

        payload: function (f) {
            const data = {
                status:   f.status,
                search:   f.search,
                dateFrom: f.dateFrom,
                dateTo:   f.dateTo,
                page:     this.currentPage,
            };
            const a = PurchaseUI.triBool(f.hasArticles);
            const s = PurchaseUI.triBool(f.hasSuppliers);
            if (a !== null) { data.hasArticles = a; }
            if (s !== null) { data.hasSuppliers = s; }
            return data;
        },

        // Status as two switches. filterState.status stays 'active' |
        // 'inactive' | 'all' (the endpoint's wire format); the switches are
        // derived from it and mapped back.
        statusFlags: function (status) {
            return {
                active:   status === 'active'   || status === 'all',
                inactive: status === 'inactive' || status === 'all',
            };
        },

        statusFromFlags: function (flags) {
            return (flags.active && flags.inactive) ? 'all' : (flags.active ? 'active' : 'inactive');
        },

        // Flips one status switch. The last lit switch cannot be turned off
        // (both off would always be an empty list) — nothing happens, no request.
        toggleStatus: function (which) {
            const flags = this.statusFlags(this.filterState.status);
            flags[which] = !flags[which];
            if (!flags.active && !flags.inactive) { return; }
            this.setDimension('status', this.statusFromFlags(flags));
        },

        // Paint every control that mirrors the filters: toolbar segments,
        // stat tiles, status switches, date range highlight and the
        // "Wyczyść filtry" link.
        syncFilterUi: function (f) {
            $('.vx-toolbar .rx-seg [data-dim]').each(function () {
                const on = f[$(this).attr('data-dim')] === $(this).attr('data-value');
                $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
            });
            $('#vrStats .rx-stat[data-dim]').each(function () {
                const on = f[$(this).attr('data-dim')] === $(this).attr('data-value');
                $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
            });

            // Status switches (tiles + toolbar buttons). The only lit one is
            // "locked": still focusable, but aria-disabled and explained in
            // its tooltip so the dead click is understandable.
            const flags = this.statusFlags(f.status);
            const lockTitle = this.STATUS_LOCK_TITLE;
            $('#vendorsView [data-status-flag]').each(function () {
                const $el = $(this);
                const which = $el.attr('data-status-flag');
                const other = which === 'active' ? 'inactive' : 'active';
                const on = flags[which];
                const locked = on && !flags[other];
                if ($el.attr('data-orig-title') === undefined) {
                    $el.attr('data-orig-title', $el.attr('title') || '');
                }
                const title = locked ? lockTitle : $el.attr('data-orig-title');
                if (title) { $el.attr('title', title); } else { $el.removeAttr('title'); }
                $el.toggleClass('is-active', on)
                   .toggleClass('is-locked', locked)
                   .attr('aria-pressed', on ? 'true' : 'false')
                   .attr('aria-disabled', locked ? 'true' : 'false');
            });

            $('#vrDateRange').toggleClass('is-active', f.dateFrom !== '' || f.dateTo !== '');
            $('#vrClear').toggleClass('d-none', this.isDefault(f));
        },

        // A filter (not page) changed: back to page 1, count unknown again.
        filtersChanged: function () {
            clearTimeout(this.searchTimer);
            this.currentPage = 1;
            this.totalCount = null;
            this.loadList();
        },

        // Sets one dimension; no request when it is already that value.
        setDimension: function (dim, value) {
            if (this.filterState[dim] === value) { return; }
            this.filterState[dim] = value;
            this.filtersChanged();
        },

        // Back to the page defaults (same state as on first load).
        resetFilters: function () {
            $.extend(this.filterState, this.DEFAULTS);
            $('#vrFilterSearch').val('');
            $('#vrFilterDateFrom').val('');
            $('#vrFilterDateTo').val('');
            this.filtersChanged();
        },

        // ============================================================
        // Rendering
        // ============================================================

        dash: function () {
            return '<span class="text-muted">—</span>';
        },

        // Powiązania: osoby kontaktowe + artykuły w jednej komórce. Zero
        // zostaje widoczne (przygaszone), żeby dostawca bez powiązań
        // od razu odstał.
        linkCount: function (icon, count, label) {
            const n = parseInt(count, 10);
            const val = (isNaN(n) || n < 0) ? 0 : n;
            return '<span title="' + PurchaseUI.escAttr(label + ': ' + val) + '">' +
                '<i class="bi ' + icon + '"></i>' +
                (val === 0 ? '<span class="vr-zero">0</span>' : String(val)) +
            '</span>';
        },

        renderRow: function (v) {
            const isActive = v.isActive === true || v.isActive === 1 || v.isActive === '1';
            const rowClass = isActive ? '' : 'vr-row--inactive';

            // Name + muted lines under it: address (second line) and, when
            // present, the comment on its own line — icon (full text in
            // title) followed by the comment text, truncated with an
            // ellipsis by CSS. The comment is always visible so operators
            // can read e.g. the auto-deactivation reason without hovering.
            const rawAddr = (v.address == null ? '' : String(v.address)).trim();
            const rawCmt  = (v.comment == null ? '' : String(v.comment)).trim();
            // W atrybutach title= używamy escAttr() — esc() nie escapuje
            // cudzysłowu, a nazwa dostawcy może go zawierać.
            const addrHtml = rawAddr
                ? '<span class="vr-sub" title="' + PurchaseUI.escAttr(rawAddr) + '">' + PurchaseUI.esc(rawAddr) + '</span>'
                : '';
            const cmtHtml = rawCmt
                ? '<span class="vr-cmt">' +
                    '<i class="bi bi-journal-text vr-note" title="' + PurchaseUI.escAttr(rawCmt) + '"></i>' +
                    '<span class="vr-cmt-text" title="' + PurchaseUI.escAttr(rawCmt) + '">' + PurchaseUI.esc(rawCmt) + '</span>' +
                  '</span>'
                : '';
            const subHtml = addrHtml + cmtHtml;

            const lt = parseInt(v.leadTimeDays, 10);
            const leadTimeCell = isNaN(lt) ? this.dash() : lt + ' dni';

            const linksCell =
                this.linkCount('bi-person', v.supplierCount, 'Osoby kontaktowe') +
                this.linkCount('bi-box-seam', v.vendorPartCount, 'Artykuły u dostawcy');

            const statusBadge = isActive
                ? '<span class="rx-badge rx-badge--green">Aktywny</span>'
                : '<span class="rx-badge">Nieaktywny</span>';

            const name = v.name == null ? '' : String(v.name);
            const label = PurchaseUI.esc(name);
            const id = PurchaseUI.esc(v.id);
            // Etykieta przycisku wiersza wymienia dostawcę — identyczna
            // etykieta na każdym wierszu nic nie mówi czytnikowi
            // ekranu.
            const rowLabel = PurchaseUI.escAttr(name || ('#' + v.id));

            return '<tr class="' + rowClass + '" data-id="' + id + '">' +
                '<td class="vr-col-id">' + id + '</td>' +
                '<td><span class="vr-name">' + (label || '—') + '</span>' + subHtml + '</td>' +
                '<td class="text-center vr-col-num">' + leadTimeCell + '</td>' +
                '<td class="text-center vr-col-num vr-links">' + linksCell + '</td>' +
                '<td class="text-center">' + statusBadge + '</td>' +
                '<td class="text-center">' +
                    '<a class="btn btn-sm rx-btn-quiet" href="' + this.editBase + id + '"' +
                       ' title="Edytuj dostawcę „' + rowLabel + '”"' +
                       ' aria-label="Edytuj dostawcę: ' + rowLabel + '">' +
                    '<i class="bi bi-pencil"></i>' +
                '</a>' +
            '</td>' +
        '</tr>';
        },

        // First load: shimmering placeholder rows instead of an empty panel.
        // Szerokości szkieletów są w CSS (vendors-ui.css), nie w atrybutach
        // style.
        skeletonHtml: function () {
            const columns = [
                { td: 'vr-col-id',             spans: ['rx-skel--sm vx-skel--id'] },
                { td: '',                     spans: ['vx-skel--name', 'rx-skel--sm vx-skel--sub'] },
                { td: 'text-center',          spans: ['rx-skel--sm vx-skel--lead'] },
                { td: 'text-center',          spans: ['rx-skel--sm vx-skel--links'] },
                { td: 'text-center',          spans: ['rx-skel--pill vx-skel--status'] },
                { td: 'text-center',          spans: ['rx-skel--sm vx-skel--actions'] },
            ];
            $('#vrTableBody').html(PurchaseUI.skeletonRows(columns, 6, 'vx-skel-row'));
        },

        // Empty state: with filters on it offers a reset (the catalogue may
        // not be empty); with defaults it offers adding a vendor.
        showEmpty: function (f) {
            if (!this.isDefault(f)) {
                this.showStatus(PurchaseUI.emptyHtml('bi-truck', '', 'Brak wyników',
                    'Żaden dostawca nie spełnia wybranych kryteriów. Zmień lub wyczyść filtry.',
                    '<button type="button" class="btn btn-sm btn-primary js-clear-filters">' +
                        '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>'));
            } else {
                this.showStatus(PurchaseUI.emptyHtml('bi-truck', '', 'Brak aktywnych dostawców',
                    'Dodaj pierwszego dostawcę albo zmień status w filtrach.',
                    '<a href="' + PurchaseUI.escAttr(this.addUrl) + '" class="btn btn-sm btn-primary">' +
                        '<i class="bi bi-plus-circle"></i> Dodaj dostawcę</a>'));
            }
        },

        showError: function (message) {
            this.showStatus(PurchaseUI.emptyHtml('bi-exclamation-octagon', 'danger',
                'Nie udało się wczytać dostawców', message,
                '<button type="button" class="btn btn-sm btn-primary js-list-retry">' +
                    '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'));
        },

        // The status block (empty / error) replaces the table inside the panel.
        showStatus: function (html) {
            $('#vrStatus').html(html).prop('hidden', false);
            $('#vrTableWrap').prop('hidden', true);
        },

        hideStatus: function () {
            $('#vrStatus').empty().prop('hidden', true);
            $('#vrTableWrap').prop('hidden', false);
        },

        // Tile counters from the response; '–' when unknown (error).
        renderStats: function (stats) {
            $('#vrStats .rx-stat').each(function () {
                const n = stats ? parseInt(stats[$(this).attr('data-stat')], 10) : NaN;
                const known = !isNaN(n);
                $(this).find('[data-stat-value]').text(known ? n : '–');
                $(this).toggleClass('is-zero', known && n === 0);
            });
            $('#vrStats').removeClass('is-loading');
        },

        // Results line: range + what the status filter currently shows.
        renderSummary: function (f) {
            const $el = $('#vrSummary');
            if (this.totalCount === null) {
                $el.text('Wczytywanie dostawców…');
                return;
            }
            if (this.totalCount === 0) {
                $el.html((this.isDefault(f) ? '' : '<i class="bi bi-funnel-fill"></i> ') + 'Brak wyników');
                return;
            }
            const start = (this.currentPage - 1) * this.itemsPerPage + 1;
            const end   = Math.min(this.currentPage * this.itemsPerPage, this.totalCount);
            const scope = f.status === 'active'   ? 'tylko aktywni'
                        : f.status === 'inactive' ? 'tylko nieaktywni'
                        : 'aktywni i nieaktywni';
            $el.html((this.isDefault(f) ? '' : '<i class="bi bi-funnel-fill"></i> ') +
                'Wyświetlanie <strong>' + start + '–' + end + '</strong> z <strong>' + this.totalCount +
                '</strong> ' + this.vendorsGen(this.totalCount) +
                ' <span class="text-faint">·</span> ' + scope);
        },

        // Pager: compact one in the results line, full one under the panel.
        renderPagination: function () {
            const $top = $('#vrPaginationTop');
            const $bottom = $('#vrPaginationBottom');
            if (this.totalCount === null || this.totalCount === 0) {
                $top.empty();
                $bottom.empty();
                return;
            }
            const pages = Math.max(1, Math.ceil(this.totalCount / this.itemsPerPage));
            const first = (this.currentPage - 1) * this.itemsPerPage + 1;
            const last  = Math.min(this.currentPage * this.itemsPerPage, this.totalCount);
            const atStart = this.currentPage <= 1;
            const atEnd   = this.currentPage >= pages;

            if (pages > 1) {
                $top.html('<div class="btn-group btn-group-sm vx-pager-compact" role="group" aria-label="Strony (góra)">' +
                    PurchaseUI.pagerBtn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart) +
                    PurchaseUI.pagerMenu(this.currentPage, pages, '') +
                    PurchaseUI.pagerBtn('next', 'bi-chevron-right', 'Następna strona', atEnd) +
                    '</div>');
            } else {
                $top.empty();
            }

            let html = '<div class="rx-pager">' +
                '<div class="rx-pager-info">Wyświetlanie <strong>' + first + '–' + last + '</strong> z <strong>' +
                this.totalCount + '</strong> ' + this.vendorsGen(this.totalCount) + '</div>';
            if (pages > 1) {
                html += '<div class="btn-group btn-group-sm rx-pager-nav" role="group" aria-label="Strony (dół)">' +
                    PurchaseUI.pagerBtn('first', 'bi-chevron-double-left', 'Pierwsza strona', atStart) +
                    PurchaseUI.pagerBtn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart) +
                    PurchaseUI.pagerMenu(this.currentPage, pages, 'dropup') +
                    PurchaseUI.pagerBtn('next', 'bi-chevron-right', 'Następna strona', atEnd) +
                    PurchaseUI.pagerBtn('last', 'bi-chevron-double-right', 'Ostatnia strona', atEnd) +
                    '</div>';
            }
            html += '</div>';
            $bottom.html(html);
        },

        goToPage: function (page, fromBottom) {
            const pages = this.totalCount ? Math.max(1, Math.ceil(this.totalCount / this.itemsPerPage)) : 1;
            const next = Math.min(Math.max(1, page), pages);
            if (next === this.currentPage) { return; }
            this.currentPage = next;
            this.loadList();
            if (fromBottom) {
                const top = $('#vendorsView .vx-toolbar').offset().top - 16;
                if ($(window).scrollTop() > top) { $('html, body').animate({ scrollTop: top }, 200); }
            }
        },

        setBusy: function (on) {
            $('#vrRefresh').prop('disabled', on).toggleClass('is-spinning', on);
            $('#vrPanel').toggleClass('is-loading', on && this.hasLoadedOnce);
        },

        // ============================================================
        // Loading
        // ============================================================
        // Every call supersedes the previous one (abort + sequence number),
        // so fast clicks on tiles / typing never show an older answer.
        loadList: function () {
            const f = this.gatherFilters();
            this.syncFilterUi(f);

            const seq = ++this.listSeq;
            if (this.listXhr) { this.listXhr.abort(); }

            this.setBusy(true);
            // Pusty komunikat czyści alert (dokumentowana forma helpera
            // setAlert z assets/layout/header.js).
            if (this.hasLoadedOnce) { setAlert(''); }
            if (!this.hasLoadedOnce) { this.skeletonHtml(); }
            $('#vrStats').addClass('is-loading');
            this.renderSummary(f);

            this.listXhr = this.postAjax('vendor-list.php', this.payload(f))
                .done(function (r) {
                    if (seq !== this.listSeq) { return; }
                    if (!r || !r.success) {
                        this.handleError((r && r.error) || 'Błąd ładowania listy');
                        return;
                    }
                    this.totalCount = parseInt(r.total, 10) || 0;
                    this.itemsPerPage = parseInt(r.itemsPerPage, 10) || this.itemsPerPage;

                    // Page past the end (e.g. vendors vanished after a refresh).
                    if ((r.rows || []).length === 0 && this.totalCount > 0 && this.currentPage > 1) {
                        this.currentPage = 1;
                        this.loadList();
                        return;
                    }

                    this.hasLoadedOnce = true;
                    this.renderStats(r.stats);
                    if (this.totalCount === 0) {
                        $('#vrTableBody').empty();
                        this.showEmpty(f);
                    } else {
                        this.hideStatus();
                        $('#vrTableBody').html((r.rows || []).map(this.renderRow.bind(this)).join(''));
                    }
                    this.renderPagination();
                    this.renderSummary(f);
                }.bind(this))
                .fail(function (xhr, status) {
                    if (status === 'abort' || seq !== this.listSeq) { return; }
                    this.handleError((xhr && xhr.responseJSON && xhr.responseJSON.error) || 'Błąd komunikacji z serwerem');
                }.bind(this))
                .always(function () {
                    if (seq === this.listSeq) { this.setBusy(false); }
                    // Skasowany XHR nie zostawia referencji — następne
                    // wywołanie nie próbuje abortować zakończonego
                    // żądania (B203).
                    if (seq === this.listSeq) { this.listXhr = null; }
                }.bind(this));
        },

        handleError: function (message) {
            this.hasLoadedOnce = true;   // skeleton is gone either way
            this.totalCount = null;
            setAlert(PurchaseUI.esc(message), 'danger');
            $('#vrTableBody').empty();
            this.showError(message);
            this.renderStats(null);
            $('#vrSummary').text('Lista niedostępna.');
            $('#vrPaginationTop, #vrPaginationBottom').empty();
        },

        // ============================================================
        // Events
        // ============================================================
        bindEvents: function () {
            // UWAGA: w handlerach delegowanych `this` = kliknięty element
            // (jQuery tak ustawia), a logika strony żyje w VendorsPage.
            // Nie wolno używać tu `.bind(this)` — nadpisałoby `this`
            // elementu obiektem strony i `$(this).attr(...)` zwracałoby
            // undefined (wszystkie przyciski poza „Odśwież" milczały).

            // Status switches (tiles and toolbar buttons alike): flip one,
            // keep at least one lit.
            $('#vendorsView').on('click', '[data-status-flag]', function () {
                VendorsPage.toggleStatus($(this).attr('data-status-flag'));
            });

            // "Niekompletne dane" tiles: set one dimension; a second click on
            // the lit tile puts just that dimension back to its default.
            $('#vrStats').on('click', '.rx-stat[data-dim]', function () {
                const dim = $(this).attr('data-dim');
                const value = $(this).attr('data-value');
                VendorsPage.setDimension(dim, VendorsPage.filterState[dim] === value ? VendorsPage.DEFAULTS[dim] : value);
            });

            // Toolbar segments: plain set.
            $('.vx-toolbar').on('click', '.rx-seg [data-dim]', function () {
                VendorsPage.setDimension($(this).attr('data-dim'), $(this).attr('data-value'));
            });

            // Search: short delay so we don't query on every keystroke; Enter
            // sends immediately.
            $('#vrFilterSearch').on('input', function () {
                clearTimeout(VendorsPage.searchTimer);
                VendorsPage.searchTimer = setTimeout(function () { VendorsPage.filtersChanged(); }, VendorsPage.SEARCH_DEBOUNCE_MS);
            }).on('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    VendorsPage.filtersChanged();
                }
            });

            $('#vrFilterDateFrom, #vrFilterDateTo').on('change', function () { VendorsPage.filtersChanged(); });

            // Refresh keeps the current page.
            $('#vrRefresh').on('click', function () { VendorsPage.loadList(); });

            // One reset for the link in the results line and the empty state.
            $('#vrClear').on('click', function () { VendorsPage.resetFilters(); });
            $('#vrStatus').on('click', '.js-clear-filters', function () { VendorsPage.resetFilters(); });
            $('#vrStatus').on('click', '.js-list-retry', function () { VendorsPage.loadList(); });

            // Pagers (top and bottom share the same handlers).
            $('#vrPaginationTop, #vrPaginationBottom').on('click', '.prx-page-btn', function () {
                const pages = VendorsPage.totalCount ? Math.max(1, Math.ceil(VendorsPage.totalCount / VendorsPage.itemsPerPage)) : 1;
                const fromBottom = $(this).closest('#vrPaginationBottom').length > 0;
                const act = $(this).attr('data-action');
                if (act === 'first')     { VendorsPage.goToPage(1, fromBottom); }
                else if (act === 'prev') { VendorsPage.goToPage(VendorsPage.currentPage - 1, fromBottom); }
                else if (act === 'next') { VendorsPage.goToPage(VendorsPage.currentPage + 1, fromBottom); }
                else if (act === 'last') { VendorsPage.goToPage(pages, fromBottom); }
            });
            $('#vrPaginationTop, #vrPaginationBottom').on('click', '.prx-page-item', function (e) {
                e.preventDefault();
                VendorsPage.goToPage(parseInt($(this).attr('data-page'), 10) || 1, $(this).closest('#vrPaginationBottom').length > 0);
            });
        },
    };

    window.VendorsPage = VendorsPage;
    $(document).ready(function () { VendorsPage.init(); });
})(window, jQuery);

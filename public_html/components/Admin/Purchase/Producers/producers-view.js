/**
 * producers-view.js
 *
 * Admin view for /admin/purchase/producers. The page is filter-driven and
 * laid out like /admin/purchase/vendors: a row of stat tiles (filter
 * shortcuts), a compact toolbar, a results line with the top pager, and
 * an AJAX-rendered table in a panel with the full pager below. Adding a
 * new producer is done via a dedicated edit page at
 * /admin/purchase/producers/edit (the "Dodaj producenta" button in the
 * page header navigates there).
 *
 * The edit flow is a dedicated page — see /admin/purchase/producers/edit
 * (wired in index.php and rendered by edit/producer-edit-view.php). Each
 * row's "Edytuj" button is a plain anchor that navigates there.
 *
 * Filter state:
 *   - two "dimensions" live in `filterState` (status, hasArticles) and are
 *     shown by BOTH the stat tiles and the toolbar segmented buttons —
 *     syncFilterUi() paints both from that one object, so they can never
 *     disagree;
 *   - search lives in its input.
 *   Defaults (isDefault): status = active, hasArticles = all, no search.
 *
 * Tile groups (producers-view.php), both made of switch-style toggles:
 *   - "Status": Aktywni / Nieaktywni (data-status-flag). Two independent
 *     switches that map onto the endpoint's single `status` value:
 *     only Aktywni -> 'active' (default), only Nieaktywni -> 'inactive',
 *     both -> 'all'. At least one stays on: clicking the only lit one
 *     does nothing (it is marked aria-disabled + titled). There is no
 *     "Wszyscy" tile or button — "all" is simply both switches on.
 *     The toolbar's Status segment (Aktywni / Nieaktywni) uses the same
 *     data-status-flag buttons, painted from the same filterState.
 *   - Second group ("Bez artykułów"): the single switch
 *     (data-dim / data-value). Clicking it while lit resets only that
 *     dimension to its default.
 *
 * Tile counts come from `stats` in the producer-list.php response: each is
 * the count under the CURRENT filters with only that tile's dimension
 * overridden (stats.active / stats.inactive for the status switches;
 * stats.noArticles for the second group).
 *
 * Adresy endpointu i stron bierze się z atrybutów data-* w markupie
 * (producers-view.php) oraz z adresu własnego skryptu — dzięki temu
 * strona działa niezależnie od prefiksu instalacji i portu (B04/S6).
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    // Katalog, w którym leży ten skrypt — z niego bierzemy adres
    // endpointu (producer-list.php), więc nie ma na sztywno wpisanego
    // prefiksu '/atte_ms_new'.
    const selfUrl = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.split(/[?#]/)[0]
        : '';
    const moduleDir = selfUrl ? selfUrl.replace(/[^/]+$/, '') : '';

    const ProducersPage = {
        // ---------- state ----------
        DEFAULTS: { status: 'active', hasArticles: 'all' },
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
            const $view = $('#producersView');
            if ($view.length === 0) { return; }

            this.ajaxBase = moduleDir
                || ((typeof window.COMPONENTS_PATH !== 'undefined' ? window.COMPONENTS_PATH : '') + '/Admin/Purchase/Producers/');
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

        // "z 1 producenta" / "z 5 producentów" (dopełniacz).
        producersGen: function (n) {
            return PurchaseUI.pluralGen(n, 'producenta', 'producentów');
        },

        // ============================================================
        // Filters
        // ============================================================

        // Current filters as the UI sees them ('all' | 'used' | 'unused' for
        // the tri-state hasArticles dimension).
        gatherFilters: function () {
            return {
                status:      this.filterState.status,
                hasArticles: this.filterState.hasArticles,
                search:      ($('#prFilterSearch').val() || '').trim(),
            };
        },

        // True when nothing differs from the page defaults.
        isDefault: function (f) {
            return f.status === this.DEFAULTS.status
                && f.hasArticles === this.DEFAULTS.hasArticles
                && f.search === '';
        },

        payload: function (f) {
            const data = {
                status: f.status,
                search: f.search,
                page:   this.currentPage,
            };
            const a = PurchaseUI.triBool(f.hasArticles);
            if (a !== null) { data.hasArticles = a; }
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
        // stat tiles, status switches and the "Wyczyść filtry" link.
        syncFilterUi: function (f) {
            $('.prx-toolbar .rx-seg [data-dim]').each(function () {
                const on = f[$(this).attr('data-dim')] === $(this).attr('data-value');
                $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
            });
            $('#prStats .rx-stat[data-dim]').each(function () {
                const on = f[$(this).attr('data-dim')] === $(this).attr('data-value');
                $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
            });

            // Status switches (tiles + toolbar buttons). The only lit one is
            // "locked": still focusable, but aria-disabled and explained in
            // its tooltip so the dead click is understandable.
            const flags = this.statusFlags(f.status);
            const lockTitle = this.STATUS_LOCK_TITLE;
            $('#producersView [data-status-flag]').each(function () {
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

            $('#prClear').toggleClass('d-none', this.isDefault(f));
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
            $('#prFilterSearch').val('');
            this.filtersChanged();
        },

        // ============================================================
        // Rendering
        // ============================================================

        // Artykuły u dostawców: icon + count. Zero stays visible (dimmed) so
        // an unused producer is easy to spot.
        articleCount: function (count) {
            const n = parseInt(count, 10);
            const val = (isNaN(n) || n < 0) ? 0 : n;
            return '<span class="pr-count" title="Artykuły u dostawców: ' + val + '">' +
                '<i class="bi bi-box-seam"></i>' +
                (val === 0 ? '<span class="pr-zero">0</span>' : String(val)) +
            '</span>';
        },

        renderRow: function (p) {
            const isActive = p.isActive === true || p.isActive === 1 || p.isActive === '1';
            const rowClass = isActive ? '' : 'pr-row--inactive';

            // Comment on its own line under the name: icon (full text in
            // title) followed by the comment text, truncated with an ellipsis
            // by CSS. Always visible so operators can read it without hovering.
            const rawCmt = (p.comment == null ? '' : String(p.comment)).trim();
            // W atrybutach title= używamy escAttr() — esc() nie escapuje
            // cudzysłowu, a nazwa producentu może go zawierać (B04).
            const cmtAttr = PurchaseUI.escAttr(rawCmt);
            const cmtHtml = rawCmt
                ? '<span class="pr-cmt">' +
                    '<i class="bi bi-journal-text pr-note" title="' + cmtAttr + '"></i>' +
                    '<span class="pr-cmt-text" title="' + cmtAttr + '">' + PurchaseUI.esc(rawCmt) + '</span>' +
                  '</span>'
                : '';

            const statusBadge = isActive
                ? '<span class="rx-badge rx-badge--green">Aktywny</span>'
                : '<span class="rx-badge">Nieaktywny</span>';

            const name = p.name == null ? '' : String(p.name);
            const label = PurchaseUI.esc(name);
            const id = PurchaseUI.esc(p.id);
            // Etykieta przycisku wiersza wymienia producenta — identyczna
            // etykieta na każdym wierszu nic nie mówi czytnikowi
            // ekranu (B136).
            const rowLabel = PurchaseUI.escAttr(name || ('#' + p.id));

            return '<tr class="' + rowClass + '" data-id="' + id + '">' +
                '<td class="pr-col-id">' + id + '</td>' +
                '<td><span class="pr-name">' + (label || '—') + '</span>' + cmtHtml + '</td>' +
                '<td class="text-center pr-col-count">' + this.articleCount(p.vendorPartCount) + '</td>' +
                '<td class="text-center">' + statusBadge + '</td>' +
                '<td class="text-center">' +
                    '<a class="btn btn-sm rx-btn-quiet" href="' + this.editBase + id + '"' +
                       ' title="Edytuj producenta „' + label + '”"' +
                       ' aria-label="Edytuj producenta: ' + rowLabel + '">' +
                    '<i class="bi bi-pencil"></i>' +
                '</a>' +
            '</td>' +
        '</tr>';
        },

        // First load: shimmering placeholder rows instead of an empty panel.
        // Szerokości szkieletów są w CSS (producers-ui.css), nie w atrybutach
        // style.
        skeletonHtml: function () {
            const columns = [
                { td: '',                 spans: ['rx-skel--sm prx-skel--id'] },
                { td: '',                 spans: ['prx-skel--name', 'rx-skel--sm prx-skel--comment'] },
                { td: 'text-center',      spans: ['rx-skel--sm prx-skel--count'] },
                { td: 'text-center',      spans: ['rx-skel--pill prx-skel--status'] },
                { td: 'text-center',      spans: ['rx-skel--sm prx-skel--actions'] },
            ];
            $('#prTableBody').html(PurchaseUI.skeletonRows(columns, 6, 'prx-skel-row'));
        },

        // Empty state: with filters on it offers a reset (the catalogue may
        // not be empty); with defaults it offers adding a producer.
        showEmpty: function (f) {
            if (!this.isDefault(f)) {
                this.showStatus(PurchaseUI.emptyHtml('bi-building', '', 'Brak wyników',
                    'Żaden producent nie spełnia wybranych kryteriów. Zmień lub wyczyść filtry.',
                    '<button type="button" class="btn btn-sm btn-primary js-clear-filters">' +
                        '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>'));
            } else {
                this.showStatus(PurchaseUI.emptyHtml('bi-building', '', 'Brak aktywnych producentów',
                    'Dodaj pierwszego producenta albo zmień status w filtrach.',
                    '<a href="' + PurchaseUI.escAttr(this.addUrl) + '" class="btn btn-sm btn-primary">' +
                        '<i class="bi bi-plus-circle"></i> Dodaj producenta</a>'));
            }
        },

        showError: function (message) {
            this.showStatus(PurchaseUI.emptyHtml('bi-exclamation-octagon', 'danger',
                'Nie udało się wczytać producentów', message,
                '<button type="button" class="btn btn-sm btn-primary js-list-retry">' +
                    '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'));
        },

        // The status block (empty / error) replaces the table inside the panel.
        showStatus: function (html) {
            $('#prStatus').html(html).prop('hidden', false);
            $('#prTableWrap').prop('hidden', true);
        },

        hideStatus: function () {
            $('#prStatus').empty().prop('hidden', true);
            $('#prTableWrap').prop('hidden', false);
        },

        // Tile counters from the response; '–' when unknown (error).
        renderStats: function (stats) {
            $('#prStats .rx-stat').each(function () {
                const n = stats ? parseInt(stats[$(this).attr('data-stat')], 10) : NaN;
                const known = !isNaN(n);
                $(this).find('[data-stat-value]').text(known ? n : '–');
                $(this).toggleClass('is-zero', known && n === 0);
            });
            $('#prStats').removeClass('is-loading');
        },

        // Results line: range + what the status filter currently shows.
        renderSummary: function (f) {
            const $el = $('#prSummary');
            if (this.totalCount === null) {
                $el.text('Wczytywanie producentów…');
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
                '</strong> ' + this.producersGen(this.totalCount) +
                ' <span class="text-faint">·</span> ' + scope);
        },

        // Pager: compact one in the results line, full one under the panel.
        renderPagination: function () {
            const $top = $('#prPaginationTop');
            const $bottom = $('#prPaginationBottom');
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
                $top.html('<div class="btn-group btn-group-sm prx-pager-compact" role="group" aria-label="Strony (góra)">' +
                    PurchaseUI.pagerBtn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart) +
                    PurchaseUI.pagerMenu(this.currentPage, pages, '') +
                    PurchaseUI.pagerBtn('next', 'bi-chevron-right', 'Następna strona', atEnd) +
                    '</div>');
            } else {
                $top.empty();
            }

            let html = '<div class="rx-pager">' +
                '<div class="rx-pager-info">Wyświetlanie <strong>' + first + '–' + last + '</strong> z <strong>' +
                this.totalCount + '</strong> ' + this.producersGen(this.totalCount) + '</div>';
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
                const top = $('#producersView .prx-toolbar').offset().top - 16;
                if ($(window).scrollTop() > top) { $('html, body').animate({ scrollTop: top }, 200); }
            }
        },

        setBusy: function (on) {
            $('#prRefresh').prop('disabled', on).toggleClass('is-spinning', on);
            $('#prPanel').toggleClass('is-loading', on && this.hasLoadedOnce);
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
            if (this.hasLoadedOnce) { setAlert('', null); }
            if (!this.hasLoadedOnce) { this.skeletonHtml(); }
            $('#prStats').addClass('is-loading');
            this.renderSummary(f);

            this.listXhr = this.postAjax('producer-list.php', this.payload(f))
                .done(function (r) {
                    if (seq !== this.listSeq) { return; }
                    if (!r || !r.success) {
                        this.handleError((r && r.error) || 'Błąd ładowania listy');
                        return;
                    }
                    this.totalCount = parseInt(r.total, 10) || 0;
                    this.itemsPerPage = parseInt(r.itemsPerPage, 10) || this.itemsPerPage;

                    // Page past the end (e.g. producers vanished after a refresh).
                    if ((r.rows || []).length === 0 && this.totalCount > 0 && this.currentPage > 1) {
                        this.currentPage = 1;
                        this.loadList();
                        return;
                    }

                    this.hasLoadedOnce = true;
                    this.renderStats(r.stats);
                    if (this.totalCount === 0) {
                        $('#prTableBody').empty();
                        this.showEmpty(f);
                    } else {
                        this.hideStatus();
                        $('#prTableBody').html((r.rows || []).map(this.renderRow.bind(this)).join(''));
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
                }.bind(this));
        },

        handleError: function (message) {
            this.hasLoadedOnce = true;   // skeleton is gone either way
            this.totalCount = null;
            setAlert(PurchaseUI.esc(message), 'danger');
            $('#prTableBody').empty();
            this.showError(message);
            this.renderStats(null);
            $('#prSummary').text('Lista niedostępna.');
            $('#prPaginationTop, #prPaginationBottom').empty();
        },

        // ============================================================
        // Events
        // ============================================================
        bindEvents: function () {
            // UWAGA: w handlerach delegowanych `this` = kliknięty element
            // (jQuery tak ustawia), a logika strony żyje w ProducersPage.
            // Nie wolno używać tu `.bind(this)` — nadpisałoby `this`
            // elementu obiektem strony i `$(this).attr(...)` zwracałoby
            // undefined (wszystkie przyciski poza „Odśwież" milczały).

            // Status switches (tiles and toolbar buttons alike): flip one, keep
            // at least one lit.
            $('#producersView').on('click', '[data-status-flag]', function () {
                ProducersPage.toggleStatus($(this).attr('data-status-flag'));
            });

            // Second-group tile ("Bez artykułów"): set its dimension; a second
            // click on the lit tile puts just that dimension back to its default.
            $('#prStats').on('click', '.rx-stat[data-dim]', function () {
                const dim = $(this).attr('data-dim');
                const value = $(this).attr('data-value');
                ProducersPage.setDimension(dim, ProducersPage.filterState[dim] === value ? ProducersPage.DEFAULTS[dim] : value);
            });

            // Toolbar segments: plain set.
            $('.prx-toolbar').on('click', '.rx-seg [data-dim]', function () {
                ProducersPage.setDimension($(this).attr('data-dim'), $(this).attr('data-value'));
            });

            // Search: short delay so we don't query on every keystroke; Enter
            // sends immediately.
            $('#prFilterSearch').on('input', function () {
                clearTimeout(ProducersPage.searchTimer);
                ProducersPage.searchTimer = setTimeout(function () { ProducersPage.filtersChanged(); }, ProducersPage.SEARCH_DEBOUNCE_MS);
            }).on('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    ProducersPage.filtersChanged();
                }
            });

            // Refresh keeps the current page.
            $('#prRefresh').on('click', function () { ProducersPage.loadList(); });

            // One reset for the link in the results line and the empty state.
            $('#prClear').on('click', function () { ProducersPage.resetFilters(); });
            $('#prStatus').on('click', '.js-clear-filters', function () { ProducersPage.resetFilters(); });
            $('#prStatus').on('click', '.js-list-retry', function () { ProducersPage.loadList(); });

            // Pagers (top and bottom share the same handlers).
            $('#prPaginationTop, #prPaginationBottom').on('click', '.prx-page-btn', function () {
                const pages = ProducersPage.totalCount ? Math.max(1, Math.ceil(ProducersPage.totalCount / ProducersPage.itemsPerPage)) : 1;
                const fromBottom = $(this).closest('#prPaginationBottom').length > 0;
                const act = $(this).attr('data-action');
                if (act === 'first')     { ProducersPage.goToPage(1, fromBottom); }
                else if (act === 'prev') { ProducersPage.goToPage(ProducersPage.currentPage - 1, fromBottom); }
                else if (act === 'next') { ProducersPage.goToPage(ProducersPage.currentPage + 1, fromBottom); }
                else if (act === 'last') { ProducersPage.goToPage(pages, fromBottom); }
            });
            $('#prPaginationTop, #prPaginationBottom').on('click', '.prx-page-item', function (e) {
                e.preventDefault();
                ProducersPage.goToPage(parseInt($(this).attr('data-page'), 10) || 1, $(this).closest('#prPaginationBottom').length > 0);
            });
        },
    };

    window.ProducersPage = ProducersPage;
    $(document).ready(function () { ProducersPage.init(); });
})(window, jQuery);

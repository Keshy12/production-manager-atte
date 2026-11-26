/**
 * commissions-view-renderer.js
 *
 * Renderer listy zleceń (/commissions) — DWIE ZAKŁADKI.
 *
 * Klasa CommissionsRenderer obsługuje JEDNĄ zakładkę (pane):
 *   • „Do wykonania" → karty zwarte  (szablon commissionCardCompact)
 *   • „Historia"      → wiersze       (szablon commissionRow) + pełna karta
 *                                         w kontenerze .cx-hrow-detail
 *
 * Odpowiada za:
 *   • wywołanie endpointu POST /components/Commissions/get-commissions.php
 *   • budowanie payloadu (każda zakładka wysyła TYLKO swoje filtry)
 *   • renderowanie kart / wierszy z szablonów PHP (script[data-template])
 *   • paginację (#…PaginationTop / #…PaginationBottom)
 *   • liczniki na kafelkach statusów ([data-stat-value]) i odznaczki zakładek
 *   • podsumowanie (#openSummary / #histSummary)
 *   • stany puste / błędne w obrębie swojej zakładki
 *
 * Sterowanie filtrami, przełączanie zakładek, widoczność kontrolek,
 * zestawy statusów (kafelki) i synchronizacja ukrytych inputów
 * (#type, #state, #showCancelled) trzyma commissions-view-main.js.
 *
 * Kontrakt endpointu (form-encoded → JSON):
 *   states[]        string[]  active|completed|returned|cancelled
 *   states_set      1         zawsze — serwer ma wiedzieć, że statusy zarządza klient
 *   priorities[]    string[]  none|standard|urgent|critical
 *   receivers[]     int[]     id userów
 *   warehouse_from  int       0 = brak
 *   warehouse_to    int       0 = brak
 *   device_type     ''|sku|tht|smd
 *   device_id       int       0 = brak
 *   laminate_id     int       0 = brak (tylko SMD)
 *   version         string    '' = brak, 'n/d' = wersja null
 *   search          string
 *   date_from       YYYY-MM-DD ('' = brak)
 *   date_to         YYYY-MM-DD ('' = brak)
 *   group_together  1|0
 *   sort            date|priority
 *   page            int >= 1
 *   items_per_page  int
 *
 * Odpowiedź:
 *   { commissions: [...], totalCount, hasNextPage, currentPage,
 *     counts: {active,completed,returned,cancelled},
 *     scope: {isAdmin, restricted, mode: 'admin'|'normal'} }
 */

// ---- Stałe strony -------------------------------------------------------

// Presety zakresu dat w pasku filtrów (przyciski #rangeSeg).
const COMMISSIONS_RANGE_PRESETS = [30, 90, 365];
const COMMISSIONS_ITEMS_PER_PAGE = 20;
const COMMISSIONS_STATES = ['active', 'completed', 'returned', 'cancelled'];
const COMMISSIONS_STATE_LABELS = {
    active: 'aktywne',
    completed: 'ukończone',
    returned: 'zwrócone',
    cancelled: 'anulowane'
};

// Odznaczki na zakładkach. `counts` w odpowiedzi liczone są BEZ filtra
// statusu, więc zawiera komplet stanów — każda odpowiedź aktualizuje
// obie odznaczki.
const COMMISSIONS_BADGE_GROUPS = [
    { selector: '#openCountBadge', states: ['active', 'completed'] },
    { selector: '#historyCountBadge', states: ['returned', 'cancelled'] }
];

// ---- Pomocnicze (globalne) ---------------------------------------------
// Te same wzorce co w /purchase/documents (documents-view.js) — świadomie
// globalne, bo korzysta z nich także commissions-view-main.js.

function isoDay(d) {
    const m = d.getMonth() + 1;
    const day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

function daysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return isoDay(d);
}

function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? (m[3] + '.' + m[2] + '.' + m[1]) : String(iso || '');
}

function plural(n, one, few, many) {
    const a = Math.abs(n);
    if (a === 1) return one;
    const l = a % 10;
    const l2 = a % 100;
    if (l >= 2 && l <= 4 && (l2 < 12 || l2 > 14)) return few;
    return many;
}

// Który preset zakresu dat jest ustawiony (albo null).
function activeRange(from, to) {
    if (from === '' && to === '') return 'all';
    if (to !== '') return null;
    const presets = COMMISSIONS_RANGE_PRESETS;
    for (let i = 0; i < presets.length; i++) {
        if (from === daysAgo(presets[i])) return String(presets[i]);
    }
    return null;
}

// ---- Stan globalny renderera -------------------------------------------

// Wszystkie instancje (jedna na zakładkę) — potrzebne do stanu przycisku
// „Odśwież" (nie może być aktywny, gdy którakolwiek zakładka się ładuje).
const commissionsRendererInstances = [];

// Aktywna zakładka — window.refreshCommissions() odświeża właśnie ją.
let commissionsActiveRenderer = null;

// Handler „klik poza puchawką zamyka ją" — spięty RAZ, nie na instancję.
let commissionsPopoverHandlerBound = false;

/**
 * Ustawienie aktywnej zakładki (wywoływane przez commissions-view-main.js).
 */
function setActiveCommissionsRenderer(renderer) {
    commissionsActiveRenderer = renderer || null;
}

/**
 * Przycisk „Odśwież" jest zablokowany, gdy którakolwiek zakładka się ładuje.
 */
function updateRefreshButtonState() {
    let busy = false;
    commissionsRendererInstances.forEach((renderer) => {
        if (renderer.isLoading) busy = true;
    });
    $('#refreshCommissions').prop('disabled', busy);
}

// =====================================================================
// Renderer jednej zakładki
// =====================================================================

class CommissionsRenderer {
    /**
     * @param {Object} config Opis zakładki (patrz COMMISSIONS_PANE_CONFIG
     *                         w commissions-view-main.js).
     */
    constructor(config) {
        this.config = config || {};
        this.key = this.config.key || 'default';
        this.currentPage = 1;
        this.totalItems = 0;
        this.itemsPerPage = this.config.itemsPerPage || COMMISSIONS_ITEMS_PER_PAGE;
        this.hasNextPage = false;
        this.isLoading = false;
        this.hasLoadedOnce = false;
        this.pendingReload = false;
        this.requestSeq = 0;
        this.counts = { active: 0, completed: 0, returned: 0, cancelled: 0 };
        this.scope = { isAdmin: false, restricted: false, mode: 'normal' };
        this.endpoint = this.resolveEndpoint();
        this.templates = {};

        commissionsRendererInstances.push(this);
    }

    resolveEndpoint() {
        let base = '';
        try {
            base = COMPONENTS_PATH;
        } catch (err) {
            base = '';
        }
        // Katalog na dysku to `Commissions` (wielka litera) — na Linuksie
        // ścieżka jest rozróżniana, lowercase dałby 404.
        return base + '/Commissions/get-commissions.php';
    }

    // =====================================================================
    // Szablony
    // =====================================================================

    /**
     * Szablon z DOM: script[data-template="NAME"].
     * Treść dzielimy na /\$\{(.+?)\}/g — nazwy tokenów zmieniają się z
     * literąłowymi fragmentami (parzyste = literale, nieparzyste = tokeny).
     */
    templateParts(name) {
        if (this.templates[name]) return this.templates[name];

        const $tpl = $('script[data-template="' + name + '"]');
        this.templates[name] = $tpl.length ? $tpl.text().split(/\$\{(.+?)\}/g) : [];
        return this.templates[name];
    }

    renderTemplate(name, card) {
        if (!card) return '';
        const parts = this.templateParts(name);
        if (!parts.length) return '';

        return parts.map((token, i) => {
            if (i % 2 === 0) return token;
            const value = card[token];
            return (value === null || value === undefined) ? '' : value;
        }).join('');
    }

    // =====================================================================
    // Wczytywanie listy
    // =====================================================================

    /**
     * Stan jałowy (np. „wybierz urządzenie" w zakładce „Do wykonania") —
     * żadnego zapytania o zlecenia, lista i liczniki wyczyszczone.
     */
    showIdle() {
        this.requestSeq++;
        this.isLoading = false;
        this.pendingReload = false;
        this.setBusy(false);

        this.totalItems = 0;
        this.hasNextPage = false;
        this.clearPagination();
        $(this.config.summary).text('');
        this.showStatus(this.emptyHtml(
            'bi-search',
            '',
            this.config.idleTitle || 'Wybierz urządzenie',
            this.config.idleText || '',
            ''
        ));

        if (typeof this.config.onIdle === 'function') {
            this.config.onIdle();
        }
    }

    render() {
        if (typeof this.config.canLoad === 'function' && !this.config.canLoad()) {
            this.showIdle();
            return;
        }

        // Zmiana filtra w trakcie ładowania nie ginie — lista przeładuje
        // się raz, po zakończeniu bieżącego zapytania.
        if (this.isLoading) {
            this.pendingReload = true;
            return;
        }

        this.isLoading = true;
        this.setBusy(true);

        // Szkielet tylko przy pierwszym wczytaniu — później lista zostaje
        // na miejscu i nie miga.
        if (!this.hasLoadedOnce) {
            this.showStatus(this.skeletonHtml());
        }

        const seq = ++this.requestSeq;
        const payload = this.buildPayload();

        $.ajax({
            type: 'POST',
            url: this.endpoint,
            data: payload,
            dataType: 'json'
        })
        .done((res) => {
            if (seq !== this.requestSeq) return;

            const data = this.normalizeResponse(res);
            const commissions = data.commissions;

            // Strona poza zakresem (lista się skurciła) → wracamy na 1.
            if (commissions.length === 0 && this.currentPage > 1) {
                this.currentPage = 1;
                this.pendingReload = true;
                return;
            }

            this.hasLoadedOnce = true;
            this.totalItems = (data.totalCount === null) ? commissions.length : data.totalCount;
            this.hasNextPage = !!data.hasNextPage;
            if (typeof data.currentPage === 'number' && data.currentPage > 0) {
                this.currentPage = data.currentPage;
            }
            if (data.counts) this.counts = data.counts;
            if (data.scope) this.scope = data.scope;

            this.renderList(commissions);
            this.renderPagination();
            this.updateTileCounts(this.counts);
            this.updateBadges(this.counts);
            this.updateSummary();
        })
        .fail((xhr) => {
            if (seq !== this.requestSeq) return;
            const msg = (xhr && xhr.responseJSON && xhr.responseJSON.error)
                || 'Błąd podczas ładowania zleceń.';
            this.showError(msg);
            this.showStatus(this.emptyHtml(
                'bi-exclamation-octagon',
                'danger',
                'Nie udało się wczytać zleceń',
                msg,
                '<button type="button" class="btn btn-sm rx-btn-quiet js-commissions-retry">'
              + '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'
            ));
            $(this.config.summary).text('Lista niedostępna.');
            this.clearPagination();
        })
        .always(() => {
            if (seq !== this.requestSeq) return;
            this.isLoading = false;
            this.setBusy(false);
            if (this.pendingReload) {
                this.pendingReload = false;
                this.render();
            }
        });
    }

    // Odpowiedź zawsze jest obiektem (kontrakt zamrożony). Poniżej
    // gałąź kompatybilności ze starym formatem pozycyjnym
    // [karty, nextPage, totalCount, stats] — na czas wdrożenia.
    normalizeResponse(res) {
        if (res && !Array.isArray(res) && typeof res === 'object') {
            const tc = parseInt(res.totalCount, 10);
            const cp = parseInt(res.currentPage, 10);
            return {
                commissions: Array.isArray(res.commissions) ? res.commissions : [],
                totalCount: isNaN(tc) ? null : tc,
                hasNextPage: !!res.hasNextPage,
                currentPage: isNaN(cp) ? this.currentPage : cp,
                counts: res.counts || {},
                scope: res.scope || {}
            };
        }

        if (Array.isArray(res)) {
            const stats = res[3] || {};
            const tc = parseInt(res[2], 10);
            return {
                commissions: Array.isArray(res[0]) ? res[0] : [],
                totalCount: isNaN(tc) ? null : tc,
                hasNextPage: !!res[1],
                currentPage: this.currentPage,
                counts: {
                    active: parseInt(stats.active_count, 10) || 0,
                    completed: parseInt(stats.completed_count, 10) || 0,
                    returned: parseInt(stats.returned_count, 10) || 0,
                    cancelled: 0
                },
                scope: {}
            };
        }

        return {
            commissions: [],
            totalCount: 0,
            hasNextPage: false,
            currentPage: this.currentPage,
            counts: {},
            scope: {}
        };
    }

    /**
     * Payload wg zamrożonego kontraktu — PER ZAKŁADKA.
     *
     * Każda zakładka wysyła TYLKO te filtry, które są w niej widoczne.
     * Filtry należące do drugiej zakładki są wysyłane jako puste/0, żeby
     * ustawienie z drugiej zakładki nie „przeciekło" do tej.
     */
    buildPayload() {
        const payload = {
            states: this.readStates(),
            states_set: 1,
            sort: this.config.sort === 'priority' ? 'priority' : 'date',
            device_type: this.readDeviceType(),
            device_id: this.readInt('#list__device'),
            laminate_id: this.readInt('#laminate'),
            version: this.readVersion(),
            receivers: this.readReceivers(),
            search: this.config.sendSearch === false ? '' : String($('#search').val() || '').trim(),
            page: this.currentPage,
            items_per_page: this.itemsPerPage
        };

        // Magazyny — tylko zakładka „Do wykonania".
        if (this.config.sendWarehouse) {
            payload.warehouse_from = this.readInt('#transferFrom');
            payload.warehouse_to = this.readInt('#transferTo');
        } else {
            payload.warehouse_from = 0;
            payload.warehouse_to = 0;
        }

        // Priorytet — tylko zakładka „Do wykonania".
        if (this.config.sendPriorities) {
            payload.priorities = this.readMulti('#priority');
        } else {
            payload.priorities = [];
        }

        // Grupowanie — w obu zakładkach (przełącznik jest widoczny w obu).
        if (this.config.sendGroup) {
            payload.group_together = $('#groupTogether').prop('checked') ? 1 : 0;
        } else {
            payload.group_together = 0;
        }

        // Daty — tylko zakładka „Historia".
        if (this.config.sendDates) {
            payload.date_from = String($('#dateFrom').val() || '');
            payload.date_to = String($('#dateTo').val() || '');
        } else {
            payload.date_from = '';
            payload.date_to = '';
        }

        return payload;
    }

    /**
     * Zestaw statusów tej zakładki (źródło prawdy: commissions-view-main.js).
     */
    readStates() {
        const getter = (typeof this.config.getStates === 'function') ? this.config.getStates : null;
        const raw = getter ? getter() : (this.config.states || []);
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        const strings = list.map(String);
        const out = [];
        COMMISSIONS_STATES.forEach((s) => {
            if (strings.indexOf(s) !== -1) out.push(s);
        });
        return out;
    }

    readMulti(selector) {
        const raw = $(selector).val();
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        return list.map(String);
    }

    readIntList(selector) {
        return this.readMulti(selector)
            .map((v) => parseInt(v, 10))
            .filter((v) => !isNaN(v));
    }

    /**
     * Filtr odbiorców ma sens TYLKO w trybie administratora — w trybie
     * normalnym zlecenia są i tak ograniczone do własnych, więc wysyłanie
     * filtru tylko by zawęziło listę o nic.
     */
    readReceivers() {
        if (this.config.sendReceivers === false) return [];
        const mode = window.CommissionsMode;
        if (!mode || typeof mode.isAdmin !== 'function' || !mode.isAdmin()) return [];
        return this.readIntList('#user');
    }

    readInt(selector) {
        const v = parseInt($(selector).val(), 10);
        return isNaN(v) ? 0 : v;
    }

    readDeviceType() {
        const raw = String($('#type').val() || '').toLowerCase();
        if (raw === 'sku' || raw === 'tht' || raw === 'smd') return raw;
        return '';
    }

    readVersion() {
        // Wersja ma znaczenie tylko wtedy, gdy wybrano typ urządzenia.
        if (this.readDeviceType() === '') return '';
        const val = $('#version').val();
        if (val === null || val === undefined || val === '') return '';
        return String(val);
    }

    // =====================================================================
    // Render
    // =====================================================================

    showStatus(html) {
        $(this.config.list).addClass('d-none').empty();
        $(this.config.status).removeClass('d-none').html(html);
    }

    showList() {
        $(this.config.status).addClass('d-none').empty();
        $(this.config.list).removeClass('d-none');
    }

    renderList(commissions) {
        if (!commissions || commissions.length === 0) {
            this.showStatus(this.emptyStateHtml());
            return;
        }

        this.showList();

        if (this.config.mode === 'rows') {
            this.renderRows(commissions);
        } else {
            this.renderCards(commissions);
        }

        this.initializePopovers();
    }

    /**
     * Zakładka „Do wykonania" — karty zwarte.
     */
    renderCards(commissions) {
        const $container = $(this.config.list);
        $container.empty();

        const isAdmin = this.scope.isAdmin === true
            || (typeof this.config.isAdmin === 'function' && this.config.isAdmin() === true);

        // Admin: karty pogrupowane wg zleceniobiorcy (kolejność pierwszego
        // wystąpienia). Nie-admin: karty wprost w kontenerze, bez imion.
        if (this.config.groupByReceiver && isAdmin) {
            const order = [];
            const groups = Object.create(null);

            commissions.forEach((commission) => {
                if (!commission) return;
                const key = String(commission.receivers || '');
                if (!groups[key]) {
                    groups[key] = {
                        name: String(commission.receiversName || '').trim() || 'Bez zleceniobiorcy',
                        cards: [],
                        count: 0
                    };
                    order.push(key);
                }
                groups[key].cards.push(this.renderTemplate(this.config.cardTemplate, commission));
                groups[key].count++;
            });

            const esc = (s) => $('<div>').text(s).html();

            $container.html(order.map((key) => {
                const g = groups[key];
                return '<div class="cx-work-group">'
                     + '<div class="cx-work-group-head">' + esc(g.name)
                     + '<span class="rx-count">' + g.count + '</span></div>'
                     + '<div class="cx-work-group-cards">' + g.cards.join('') + '</div>'
                     + '</div>';
            }).join(''));
            return;
        }

        const html = commissions.map((commission) => {
            return this.renderTemplate(this.config.cardTemplate, commission);
        }).join('');

        $container.html(html);
    }

    /**
     * Zakładka „Historia" — gęste wiersze; po rozwinięciu wiersza
     * w kontenerze .cx-hrow-detail ląduje PEŁNA karta zlecenia.
     */
    renderRows(commissions) {
        const $container = $(this.config.list);
        $container.empty();

        const details = Object.create(null);
        let html = '';

        commissions.forEach((commission) => {
            if (!commission) return;
            html += this.renderTemplate(this.config.rowTemplate, commission);
            details[String(commission.id)] = this.renderTemplate(this.config.detailTemplate, commission);
        });

        $container.html(html);

        // Pełna karta do kontenera #cxHist-<id> w danym wierszu.
        $container.find('.cx-hrow-detail').each(function () {
            const id = String(this.id || '').replace(/^cxHist-/, '');
            const cardHtml = details[id];
            if (cardHtml !== undefined) $(this).html(cardHtml);
        });
    }

    initializePopovers() {
        if (typeof $.fn.popover !== 'function') return;

        const $buttons = $('.commission-info-btn');
        if (!$buttons.length) return;

        $buttons.popover('dispose');
        $buttons.popover({
            trigger: 'click',
            html: true,
            placement: 'bottom',
            container: 'body'
        });

        // Klikanie poza puchawką zamyka ją — handler jest namespaced
        // i spięty RAZ (nie na instancję), żeby się nie mnożył.
        if (!commissionsPopoverHandlerBound) {
            commissionsPopoverHandlerBound = true;

            $(document).off('click.commissionsPopover').on('click.commissionsPopover', function (e) {
                const $target = $(e.target);

                if (!$target.closest('.commission-info-btn').length &&
                    !$target.closest('.popover').length) {
                    $('.commission-info-btn').popover('hide');
                }
            });
        }

        $buttons.off('click.commissionsPopover').on('click.commissionsPopover', function (e) {
            e.stopPropagation();
            $('.commission-info-btn').not(this).popover('hide');
        });
    }

    emptyHtml(icon, tone, title, text, actions) {
        return '<div class="rx-empty">'
             + '<div class="rx-empty-icon' + (tone ? ' rx-empty-icon--' + tone : '') + '">'
             + '<i class="bi ' + icon + '"></i></div>'
             + '<div class="rx-empty-title">' + title + '</div>'
             + (text ? '<div class="rx-empty-text">' + text + '</div>' : '')
             + (actions ? '<div class="dx-empty-actions d-flex justify-content-center">' + actions + '</div>' : '')
             + '</div>';
    }

    emptyStateHtml() {
        return this.emptyHtml(
            'bi-inbox',
            '',
            'Brak zleceń dla wybranych filtrów',
            'Zmień kryteria albo wyczyść filtry.',
            '<button type="button" class="btn btn-sm rx-btn-quiet js-clear-filters">'
          + '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>'
        );
    }

    skeletonHtml() {
        let html = '<span class="sr-only">Ładowanie…</span>';
        for (let i = 0; i < 4; i++) {
            html += '<div class="card m-2" style="min-width: 360px; max-width: 400px;" aria-hidden="true">'
                  + '<div class="card-body">'
                  + '<div><span class="rx-skel" style="width:60%"></span>'
                  + '<span class="rx-skel rx-skel--sm" style="width:40%"></span></div>'
                  + '<div class="mt-3"><span class="rx-skel" style="width:100%"></span></div>'
                  + '<div class="mt-2"><span class="rx-skel rx-skel--pill"></span></div>'
                  + '<div class="mt-3"><span class="rx-skel" style="width:90%"></span>'
                  + '<span class="rx-skel rx-skel--sm" style="width:55%"></span></div>'
                  + '</div></div>';
        }
        return html;
    }

    // =====================================================================
    // Kafelki statusów i odznaczki zakładek
    // =====================================================================

    /**
     * Liczniki kafelków TEJ zakładki (tylko jej statusów).
     */
    updateTileCounts(counts) {
        const c = counts || {};
        const $stats = $(this.config.stats);

        $stats.find('[data-stat]').each(function () {
            const key = $(this).attr('data-stat');
            const raw = (key in c) ? c[key] : null;
            const n = (raw === null || raw === undefined) ? null : parseInt(raw, 10);

            $(this).find('[data-stat-value]').text(
                (n === null || isNaN(n)) ? '–' : n
            );
            // Kafelek bez wyników ma być cichy — commissions-ui.css
            // wycisza liczbę dla .rx-stat.is-zero (jak w /purchase/documents).
            $(this).toggleClass('is-zero', n === 0);
        });
    }

    /**
     * Odznaczki zakładek — aktualizowane z KAŻDEJ odpowiedzi (liczniki
     * w `counts` są policzone bez filtra statusu, więc zawierają komplet).
     */
    updateBadges(counts) {
        const c = counts || {};

        COMMISSIONS_BADGE_GROUPS.forEach((group) => {
            let sum = 0;
            group.states.forEach((state) => {
                const n = parseInt(c[state], 10);
                if (!isNaN(n)) sum += n;
            });
            $(group.selector).text(sum);
        });
    }

    // =====================================================================
    // Podsumowanie
    // =====================================================================

    updateSummary() {
        const $el = $(this.config.summary);
        if (!$el.length) return;

        const n = this.totalItems;
        const parts = [];

        parts.push(n + ' ' + plural(n, 'zlecenie', 'zlecenia', 'zleceń'));

        const labels = this.readStates()
            .map((s) => COMMISSIONS_STATE_LABELS[s] || s);
        if (labels.length) parts.push(labels.join(', '));

        const range = this.rangeText();
        if (range) parts.push(range);

        $el.text(parts.join(' · '));
    }

    rangeText() {
        // Zakładka „Do wykonania" nie ma filtra dat — wszystkie daty.
        if (!this.config.useDateRange) return 'ze wszystkich dat';

        const from = String($('#dateFrom').val() || '');
        const to = String($('#dateTo').val() || '');
        const r = activeRange(from, to);

        if (r === 'all') return 'ze wszystkich dat';
        if (r === '365') return 'z ostatniego roku';
        if (r !== null) return 'z ostatnich ' + r + ' dni';
        if (from && to) return 'utworzone ' + fmtDate(from) + ' – ' + fmtDate(to);
        if (from) return 'utworzone od ' + fmtDate(from);
        if (to) return 'utworzone do ' + fmtDate(to);
        return '';
    }

    // =====================================================================
    // Paginacja
    // =====================================================================

    renderPagination() {
        const html = this.buildPaginationHtml();
        $(this.config.paginationTop).html(html);
        $(this.config.paginationBottom).html(html);

        this.attachPaginationHandlers();
    }

    clearPagination() {
        $(this.config.paginationTop).empty();
        $(this.config.paginationBottom).empty();
    }

    /**
     * Handlery paginacji — przypięte delegacyjnie do kontenerów TEJ
     * zakładki (namespace per zakładka), żeby zakładki się nie kłóciły.
     */
    attachPaginationHandlers() {
        const ns = '.commissionsPagination.' + this.key;
        const top = this.config.paginationTop;
        const bottom = this.config.paginationBottom;

        const btnSelector = top + ' .pagination-btn, ' + bottom + ' .pagination-btn';

        $(document).off('click' + ns, btnSelector)
            .on('click' + ns, btnSelector, (e) => {
                e.preventDefault();
                const action = $(e.currentTarget).data('action');
                if (action === 'first') this.goToPage(1);
                else if (action === 'prev') this.goToPage(this.currentPage - 1);
                else if (action === 'next') this.goToPage(this.currentPage + 1);
            });

        const itemSelector = top + ' .page-dropdown-item, ' + bottom + ' .page-dropdown-item';

        $(document).off('click' + ns + 'Item', itemSelector)
            .on('click' + ns + 'Item', itemSelector, (e) => {
                e.preventDefault();
                const page = parseInt($(e.currentTarget).data('page'), 10);
                if (page && page >= 1) this.goToPage(page);
            });

        const customSelector = top + ' .go-to-custom-page, ' + bottom + ' .go-to-custom-page';

        $(document).off('click' + ns + 'Custom', customSelector)
            .on('click' + ns + 'Custom', customSelector, (e) => {
                e.preventDefault();
                const page = parseInt(
                    $(e.currentTarget).closest('.input-group').find('.custom-page-input').val(),
                    10
                );
                if (page && page >= 1) this.goToPage(page);
            });

        const inputSelector = top + ' .custom-page-input, ' + bottom + ' .custom-page-input';

        $(document).off('keypress' + ns + 'Input', inputSelector)
            .on('keypress' + ns + 'Input', inputSelector, (e) => {
                if (e.which === 13) {
                    e.preventDefault();
                    const page = parseInt($(e.currentTarget).val(), 10);
                    if (page && page >= 1) this.goToPage(page);
                }
            });

        const menuSelector = top + ' .page-dropdown-menu, ' + bottom + ' .page-dropdown-menu';

        $(document).off('click' + ns + 'Menu', menuSelector)
            .on('click' + ns + 'Menu', menuSelector, (e) => {
                if ($(e.target).closest('.input-group').length > 0 ||
                    $(e.target).hasClass('custom-page-input')) {
                    e.stopPropagation();
                }
            });
    }

    buildPaginationHtml() {
        if (this.totalItems <= 0) return '';

        const totalPages = this.getTotalPages();
        const start = Math.min((this.currentPage - 1) * this.itemsPerPage + 1, this.totalItems);
        const end = Math.min(this.currentPage * this.itemsPerPage, this.totalItems);
        const atStart = this.currentPage <= 1;
        const atEnd = totalPages > 0 && this.currentPage >= totalPages;

        return `
            <div class="d-flex flex-column align-items-center mb-3">
                <div class="text-muted small mb-2">
                    Wyświetlanie <strong>${start}-${end}</strong> z <strong>${this.totalItems}</strong> elementów
                    ${totalPages > 0 ? `(Strona ${this.currentPage} z ${totalPages})` : ''}
                </div>

                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn btn-outline-primary pagination-btn"
                            data-action="first"
                            ${atStart ? 'disabled' : ''}>
                        <i class="bi bi-chevron-double-left"></i>
                    </button>
                    <button type="button" class="btn btn-outline-primary pagination-btn"
                            data-action="prev"
                            ${atStart ? 'disabled' : ''}>
                        <i class="bi bi-chevron-left"></i> Poprzednia
                    </button>

                    <div class="btn-group" role="group">
                        <button type="button"
                                class="btn btn-primary dropdown-toggle"
                                data-toggle="dropdown"
                                aria-expanded="false">
                                ${this.currentPage}
                        </button>
                        <div class="dropdown-menu page-dropdown-menu" style="max-height: 300px; overflow-y: auto;">
                            ${this.buildPageDropdownItems(totalPages)}
                        </div>
                    </div>

                    <button type="button" class="btn btn-outline-primary pagination-btn"
                            data-action="next"
                            ${(!this.hasNextPage || atEnd) ? 'disabled' : ''}>
                        Następna <i class="bi bi-chevron-right"></i>
                    </button>
                </div>
            </div>
        `;
    }

    buildPageDropdownItems(totalPages) {
        let items = '';

        if (totalPages > 0) {
            for (let i = 1; i <= totalPages; i++) {
                const isActive = i === this.currentPage ? 'active' : '';
                items += `
                    <a class="dropdown-item page-dropdown-item ${isActive}"
                       href="#"
                       data-page="${i}">
                        ${i}
                    </a>
                `;
            }
        } else {
            const pagesToShow = Math.max(this.currentPage + 10, 20);

            for (let i = 1; i <= pagesToShow; i++) {
                const isActive = i === this.currentPage ? 'active' : '';
                items += `
                    <a class="dropdown-item page-dropdown-item ${isActive}"
                       href="#"
                       data-page="${i}">
                        Strona ${i}
                    </a>
                `;
            }

            items += `
                <div class="dropdown-divider"></div>
                <div class="px-3 py-2">
                    <label class="small mb-1">Przejdź do strony:</label>
                    <div class="input-group input-group-sm">
                        <input type="number"
                               class="form-control custom-page-input"
                               placeholder="Nr"
                               min="1">
                        <div class="input-group-append">
                            <button class="btn btn-primary go-to-custom-page" type="button">
                                <i class="bi bi-arrow-right"></i>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }

        return items;
    }

    getTotalPages() {
        if (this.totalItems <= 0) return 0;
        return Math.ceil(this.totalItems / this.itemsPerPage);
    }

    goToPage(page) {
        const target = parseInt(page, 10);
        if (isNaN(target) || target < 1 || this.isLoading) return;

        const totalPages = this.getTotalPages();
        if (totalPages > 0 && target > totalPages) {
            this.showError(`Strona ${target} nie istnieje. Maksymalna strona: ${totalPages}.`);
            return;
        }

        this.currentPage = target;
        this.render();

        $('html, body').animate({ scrollTop: 0 }, 300);
    }

    resetToFirstPage() {
        this.currentPage = 1;
    }

    // =====================================================================
    // Stan pomocniczy
    // =====================================================================

    setBusy(on) {
        $(this.config.panel).toggleClass('is-loading', on && this.hasLoadedOnce);
        updateRefreshButtonState();
    }

    showError(message) {
        // Globalny setAlert (header.js) pisze do #alertContainer.
        if (typeof setAlert === 'function') {
            setAlert(message, 'danger');
            return;
        }
        if (typeof showErrorMessage === 'function') {
            showErrorMessage(message);
        }
    }
}

// =====================================================================
// Globalne API wymagane przez commissions-view-edit.js / -cancel.js
// =====================================================================

function showSuccessMessage(message) {
    const alertHtml = `
        <div class="alert alert-success alert-dismissible fade show" role="alert">
            ${message}
            <button type="button" class="close" data-dismiss="alert">
                <span aria-hidden="true">&times;</span>
            </button>
        </div>
    `;

    $('#ajaxResult').append(alertHtml);

    setTimeout(function () {
        $('#ajaxResult .alert-success').alert('close');
    }, 3000);
}

function showErrorMessage(message) {
    const alertHtml = `
        <div class="alert alert-danger alert-dismissible fade show" role="alert">
            ${message}
            <button type="button" class="close" data-dismiss="alert">
                <span aria-hidden="true">&times;</span>
            </button>
        </div>
    `;

    $('#ajaxResult').append(alertHtml);

    setTimeout(function () {
        $('#ajaxResult .alert-danger').alert('close');
    }, 5000);
}

// Odświeżenie listy (wywoływane po edycji zlecenia) — odświeżamy AKTYWNĄ
// zakładkę i zostawiamy bieżącą stronę, operator nie traci miejsca.
function refreshCommissions() {
    if (commissionsActiveRenderer) {
        commissionsActiveRenderer.render();
    }
}

window.refreshCommissions = refreshCommissions;
window.showSuccessMessage = showSuccessMessage;
window.showErrorMessage = showErrorMessage;
window.setActiveCommissionsRenderer = setActiveCommissionsRenderer;

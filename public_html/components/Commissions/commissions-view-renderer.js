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
 *                              (pusta lista = brak filtra statusu: wszystkie)
 *   states_set      1         zawsze — serwer ma wiedzieć, że statusy zarządza klient
 *                              (jQuery nie wysyła pustej tablicy, więc to flaga
 *                              odróżnia „pusty wybór" od „parametru brak")
 *   priorities[]    string[]  none|standard|urgent|critical
 *   receivers[]     int[]     id userów
 *   warehouse_from  int       0 = brak
 *   warehouse_to    int       0 = brak
 *   device_types[]  string[]  sku|tht|smd (kafelki typów); brak = wszystkie
 *   devices[]       string[]  "typ:id" (wybór „Wszystkie komponenty"); brak = bez filtra
 *   laminate_id     int       0 = brak (tylko SMD, tylko przy JEDNYM urządzeniu)
 *   version         string    '' = brak, 'n/d' = wersja null (tylko przy JEDNYM urządzeniu)
 *   search          string    (jedna fraza LIKE — używa jej „Historia")
 *   search_words    string[]  (każde słowo musi pasować — używa „Do wykonania")
 *   filter_options  1         prośba o listy opcji filtrów w odpowiedzi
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
 *     type_counts: {sku,tht,smd}   (wszystkie filtry poza device_types),
 *     device_options: ["typ:id", …]         (tylko z filter_options=1;
 *                                           wszystkie filtry poza devices[]),
 *     receiver_options: [{id, name}, …]     (tylko z filter_options=1;
 *                                           wszystkie filtry poza receivers[]),
 *     priority_options: [{key, label}, …]   (tylko z filter_options=1;
 *                                           wszystkie filtry poza priorities[]),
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

// ---- Typy urządzeń i wybór „Wszystkie komponenty" (obie zakładki) -------
// Zlecenia istnieją tylko dla SKU / THT / SMD (bez Parts). Kolory typów:
// header.css (.dt--sku / .dt--tht / .dt--smd).

const COMMISSIONS_DEVICE_TYPES = ['sku', 'tht', 'smd'];
const COMMISSIONS_TYPE_LABELS = { sku: 'SKU', tht: 'THT', smd: 'SMD' };

/**
 * „tht:42" → { type: 'tht', id: 42 } (albo null dla błędnej wartości).
 */
function commissionsParseDevice(value) {
    const m = /^(sku|tht|smd):(\d+)$/.exec(String(value || ''));
    if (!m) return null;
    const id = parseInt(m[2], 10);
    return id > 0 ? { type: m[1], id: id } : null;
}

/**
 * Typy aktywne na kafelkach: pusty wybór = wszystkie trzy.
 */
function commissionsActiveTypes(selected) {
    const list = Array.isArray(selected) ? selected : [];
    return list.length ? list.slice() : COMMISSIONS_DEVICE_TYPES.slice();
}

/**
 * Przebudowa opcji wyboru komponentów: jedna grupa (optgroup) na każdy
 * aktywny typ, opcje sklonowane z ukrytych #list__sku / #list__tht /
 * #list__smd, wartość „typ:id", klasa .dt--typ daje kolorową kropkę.
 *
 * allowed (opcjonalnie): { "tht:42": true, … } — tylko te urządzenia
 * (zakładka „Do wykonania" pokazuje urządzenia, które mają otwarte zlecenia).
 *
 * Zwraca zachowany wybór (wartości z typów, które nadal są na liście).
 */
function commissionsBuildDeviceOptions(selectEl, types, keep, allowed) {
    if (!selectEl) return [];
    const activeTypes = commissionsActiveTypes(types);
    const keepList = Array.isArray(keep) ? keep.map(String) : [];
    const present = Object.create(null);
    const fragment = document.createDocumentFragment();

    activeTypes.forEach(function (type) {
        const source = document.getElementById('list__' + type);
        if (!source) return;

        const group = document.createElement('optgroup');
        group.label = COMMISSIONS_TYPE_LABELS[type];
        group.className = 'dt-optgroup dt--' + type;

        Array.prototype.forEach.call(source.options, function (opt) {
            if (opt.value === '') return;
            const value = type + ':' + opt.value;
            if (allowed && !allowed[value]) return;

            const copy = opt.cloneNode(true);
            copy.value = value;
            copy.text = String(opt.text || '').replace(/\s+/g, ' ').trim();
            copy.className = 'dt-opt dt--' + type;
            copy.removeAttribute('selected');
            copy.selected = false;
            copy.setAttribute('data-device-type', type);
            copy.setAttribute('data-tokens',
                (opt.getAttribute('data-tokens') || '') + ' ' + COMMISSIONS_TYPE_LABELS[type]);
            group.appendChild(copy);
            present[value] = true;
        });

        if (group.children.length) fragment.appendChild(group);
    });

    while (selectEl.firstChild) selectEl.removeChild(selectEl.firstChild);
    selectEl.appendChild(fragment);

    const kept = keepList.filter(function (v) { return present[v] === true; });
    Array.prototype.forEach.call(selectEl.options, function (opt) {
        opt.selected = kept.indexOf(opt.value) !== -1;
    });

    return kept;
}

/**
 * Kafelki typów (SKU / THT / SMD): stan włączenia + stan filtra w nagłówku
 * grupy. Pusty wybór = bez filtra (widać wszystkie typy), więc plakietka
 * mówi „Filtr: brak", a przycisk „Wyczyść filtr" jest wtedy ukryty.
 * Plakietka i przycisk stoją w tej samej grupie (.rx-stat-group) co kafelki,
 * dzięki czemu zakładki „Do wykonania" i „Historia" mają każda własne.
 */
function commissionsSyncTypeCards($cards, selected) {
    const list = Array.isArray(selected) ? selected : [];
    $cards.find('[data-type]').each(function () {
        const on = list.indexOf($(this).attr('data-type')) !== -1;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    const names = COMMISSIONS_DEVICE_TYPES
        .filter(function (t) { return list.indexOf(t) !== -1; })
        .map(function (t) { return COMMISSIONS_TYPE_LABELS[t] || t; });
    const active = names.length > 0;
    const $group = $cards.closest('.rx-stat-group');
    $group.find('[data-type-state]')
        .text(active ? 'Filtr: ' + names.join(' · ') : 'Filtr: brak')
        .toggleClass('is-on', active);
    $group.find('[data-type-clear]').prop('hidden', !active);
}

/**
 * Kafelki typów: liczniki poszczególnych typów (bez sumy — pusty wybór
 * to „bez filtra", a łączną liczbę zleceń pokazują zakładki i podsumowanie).
 */
function commissionsRenderTypeCounts($cards, counts) {
    const c = counts || {};
    COMMISSIONS_DEVICE_TYPES.forEach(function (type) {
        const n = parseInt(c[type], 10) || 0;
        const $card = $cards.find('[data-type="' + type + '"]');
        $card.find('[data-type-count]').text(String(n));
        $card.toggleClass('is-zero', n === 0);
    });
}

/**
 * Klik w kafelek typu → nowy wybór typów. Zaznaczenie wszystkich trzech
 * typów znaczy znowu „wszystkie typy", więc wraca do pustego wyboru
 * (pusty wybór = bez filtra). Zwraca null, gdy nic się nie zmieniło.
 */
function commissionsToggleType(selected, type) {
    const list = Array.isArray(selected) ? selected.slice() : [];
    if (COMMISSIONS_DEVICE_TYPES.indexOf(type) === -1) return null;

    const at = list.indexOf(type);
    if (at === -1) list.push(type);
    else list.splice(at, 1);

    const ordered = COMMISSIONS_DEVICE_TYPES.filter(function (t) { return list.indexOf(t) !== -1; });
    return ordered.length === COMMISSIONS_DEVICE_TYPES.length ? [] : ordered;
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

            // Liczniki kafelków typów i reszta stanu zakładki — po stronie
            // sterownika (commissions-view-main.js).
            if (typeof this.config.onResponse === 'function') {
                this.config.onResponse(data);
            }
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
                typeCounts: (res.type_counts && typeof res.type_counts === 'object') ? res.type_counts : null,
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
            device_types: this.readDeviceTypes(),
            devices: this.readDevices(),
            laminate_id: 0,
            version: '',
            receivers: this.readReceivers(),
            search: this.config.sendSearch === false ? '' : String($('#search').val() || '').trim(),
            page: this.currentPage,
            items_per_page: this.itemsPerPage
        };

        // Laminat i wersja opisują JEDNO urządzenie — wysyłamy je tylko
        // wtedy, gdy w wyborze komponentów jest dokładnie jedno.
        if (payload.devices.length === 1) {
            const single = commissionsParseDevice(payload.devices[0]);
            if (single && single.type === 'smd' && !$('#laminateCell').hasClass('d-none')) {
                payload.laminate_id = this.readInt('#laminate');
            }
            payload.version = this.readVersion();
        }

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

    /**
     * Typy z kafelków (źródło prawdy: sterownik zakładki). Pusta lista =
     * wszystkie typy — wtedy nic nie wysyłamy.
     */
    readDeviceTypes() {
        const getter = (typeof this.config.getDeviceTypes === 'function') ? this.config.getDeviceTypes : null;
        const raw = getter ? getter() : [];
        const list = Array.isArray(raw) ? raw.map(String) : [];
        return COMMISSIONS_DEVICE_TYPES.filter((t) => list.indexOf(t) !== -1);
    }

    /**
     * Urządzenia z wyboru „Wszystkie komponenty" — wartości „typ:id".
     */
    readDevices() {
        const getter = (typeof this.config.getDevices === 'function') ? this.config.getDevices : null;
        const raw = getter ? getter() : [];
        const list = Array.isArray(raw) ? raw.map(String) : [];
        return list.filter((v) => commissionsParseDevice(v) !== null).slice(0, 500);
    }

    readVersion() {
        // Wersja ma znaczenie tylko przy jednym urządzeniu, a jej pole
        // jest widoczne tylko wtedy (ukryte = brak filtra).
        if ($('#versionCell').hasClass('d-none')) return '';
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
    // Paginacja — ten sam wzór co /warehouse (rx-pager):
    //   góra  — kompaktowy pager w linijce podsumowania (tylko gdy stron > 1),
    //   dół   — „Wyświetlanie X–Y z N zleceń" + pełny pager.
    // =====================================================================

    renderPagination() {
        const total = this.totalItems;
        if (total <= 0) {
            this.clearPagination();
            return;
        }

        const pages = Math.max(1, this.getTotalPages());
        const page = Math.min(Math.max(1, this.currentPage), pages);
        const first = ((page - 1) * this.itemsPerPage) + 1;
        const last = Math.min(page * this.itemsPerPage, total);
        const atStart = page <= 1;
        const atEnd = page >= pages;

        const btn = (action, icon, title, disabled) =>
            '<button type="button" class="btn rx-btn-quiet pagination-btn" data-action="' + action + '"'
            + ' title="' + title + '" aria-label="' + title + '"' + (disabled ? ' disabled' : '') + '>'
            + '<i class="bi ' + icon + '"></i></button>';

        let items = '';
        for (let p = 1; p <= pages; p++) {
            items += '<a class="dropdown-item page-dropdown-item' + (p === page ? ' active' : '')
                   + '" href="#" data-page="' + p + '">Strona ' + p + '</a>';
        }

        // Strona z rozwijanym menu — 'dropup' na dole listy.
        const pageMenu = (dir) =>
            '<div class="btn-group btn-group-sm' + (dir ? ' ' + dir : '') + '">'
            + '<button type="button" class="btn rx-btn-quiet dropdown-toggle rx-pager-current" data-toggle="dropdown"'
            + ' aria-haspopup="true" aria-expanded="false">Strona ' + page + ' z ' + pages + '</button>'
            + '<div class="dropdown-menu dropdown-menu-right rx-pager-menu">' + items + '</div>'
            + '</div>';

        if (pages > 1) {
            $(this.config.paginationTop).html(
                '<div class="btn-group btn-group-sm" role="group" aria-label="Strony (góra)">'
                + btn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart)
                + pageMenu('')
                + btn('next', 'bi-chevron-right', 'Następna strona', atEnd)
                + '</div>'
            );
        } else {
            $(this.config.paginationTop).empty();
        }

        // Po „z" dopełniacz: 1 zlecenia / 2 zleceń / 5 zleceń.
        let html = '<div class="rx-pager">'
                 + '<div class="rx-pager-info">Wyświetlanie <strong>' + first + '–' + last + '</strong> z <strong>'
                 + total + '</strong> ' + plural(total, 'zlecenia', 'zleceń', 'zleceń') + '</div>';
        if (pages > 1) {
            html += '<div class="btn-group btn-group-sm rx-pager-nav" role="group" aria-label="Strony (dół)">'
                  + btn('first', 'bi-chevron-double-left', 'Pierwsza strona', atStart)
                  + btn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart)
                  + pageMenu('dropup')
                  + btn('next', 'bi-chevron-right', 'Następna strona', atEnd)
                  + btn('last', 'bi-chevron-double-right', 'Ostatnia strona', atEnd)
                  + '</div>';
        }
        html += '</div>';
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
        const ns = '.commissionsPagination' + this.key;
        const top = this.config.paginationTop;
        const bottom = this.config.paginationBottom;

        const btnSelector = top + ' .pagination-btn, ' + bottom + ' .pagination-btn';

        $(document).off('click' + ns, btnSelector)
            .on('click' + ns, btnSelector, (e) => {
                e.preventDefault();
                const fromBottom = $(e.currentTarget).closest(bottom).length > 0;
                const action = $(e.currentTarget).attr('data-action');
                if (action === 'first') this.goToPage(1, fromBottom);
                else if (action === 'prev') this.goToPage(this.currentPage - 1, fromBottom);
                else if (action === 'next') this.goToPage(this.currentPage + 1, fromBottom);
                else if (action === 'last') this.goToPage(this.getTotalPages(), fromBottom);
            });

        const itemSelector = top + ' .page-dropdown-item, ' + bottom + ' .page-dropdown-item';

        $(document).off('click' + ns + 'Item', itemSelector)
            .on('click' + ns + 'Item', itemSelector, (e) => {
                e.preventDefault();
                const fromBottom = $(e.currentTarget).closest(bottom).length > 0;
                const page = parseInt($(e.currentTarget).attr('data-page'), 10);
                if (page && page >= 1) this.goToPage(page, fromBottom);
            });
    }

    getTotalPages() {
        if (this.totalItems <= 0) return 0;
        return Math.ceil(this.totalItems / this.itemsPerPage);
    }

    goToPage(page, fromBottom) {
        const target = parseInt(page, 10);
        if (isNaN(target) || target < 1 || this.isLoading) return;

        const totalPages = this.getTotalPages();
        if (totalPages > 0 && target > totalPages) return;
        if (target === this.currentPage) return;

        this.currentPage = target;
        this.render();

        // Z dołu listy wracamy do kafelków i paska filtrów, żeby operator
        // od razu widział, co jest ustawione.
        if (fromBottom) {
            const $anchor = $(this.config.scrollAnchor || this.config.pane).first();
            const top = $anchor.length ? Math.max(0, $anchor.offset().top - 12) : 0;
            $('html, body').animate({ scrollTop: top }, 250);
        }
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

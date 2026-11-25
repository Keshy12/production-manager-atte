/**
 * commissions-view-main.js
 *
 * Sterownik listy zleceń (/commissions) — DWIE ZAKŁADKI.
 *
 * Zakładki:
 *   • „Do wykonania" (open)    — zlecenia aktywne + ukończone, karty zwarte
 *   • „Historia"    (history)  — zlecenia zwrócone + anulowane, wiersze
 *
 * Odpowiada za:
 *   • stan filtrów (kafelki statusów, segment typu urządzenia, magazyny,
 *     zleceniobiorcy, priorytet, wyszukiwarka, zakres dat, grupowanie)
 *   • niezależny zestaw statusów dla każdej zakładki (kafelki)
 *   • widoczność kontrolek paska filtrów zależnie od zakładki
 *   • pilnowanie, żeby ukryte inputy (#type, #state, #showCancelled)
 *     trzymały się reszty filtrów — czytają je commissions-view-cancel.js
 *     i commissions-view-edit.js
 *   • zależne listy urządzeń (urządzenie → laminat → wersja)
 *   • przełączanie zakładek i wywoływanie renderera (CommissionsRenderer)
 *
 * Renderowanie list, paginacji, liczników i podsumowania jest w
 * commissions-view-renderer.js (po jednej instancji na zakładkę).
 */

// ---- Stan globalny ------------------------------------------------------

// Aktywna zakładka: 'open' (Do wykonania) | 'history' (Historia).
let commissionsActivePane = 'open';

// Aktualny typ urządzenia: 'all' | 'sku' | 'tht' | 'smd'.
let commissionsDeviceType = 'all';

// Timer zwłoki dla wyszukiwarki — żeby nie odpytywać serwera
// po każdym naciśnięciu klawisza.
let commissionsSearchTimer = null;

// Renderery (po jednym na zakładkę).
let commissionsOpenRenderer = null;
let commissionsHistoryRenderer = null;

// Czy zakładka historii już ustawiła domyślny zakres dat (90 dni)?
let commissionsHistoryRangeReady = false;

// Stan zakładki „Do wykonania": 'landing' (wybór urządzenia, bez kart) |
// 'device' (karty wybranego urządzenia) | 'all' (wszystkie otwarte zlecenia).
let commissionsOpenState = 'landing';

// Wybrane urządzenie: { type, id, name, description, openCount, qtyTotal } | null.
let commissionsOpenDevice = null;

// Urządzenia z otwartymi zleceniami (odpowiedź get-commission-devices.php).
let commissionsDevices = [];
let commissionsDevicesLoaded = false;
let commissionsDevicesLoading = false;
let commissionsDevicesScope = { isAdmin: false, restricted: false };

// Katalog wszystkich urządzeń z ukrytych selectów (budowany leniwie).
let commissionsCatalogue = null;

// Timer zwłoki dla wyszukiwarki urządzeń w chooserze.
let commissionsDeviceSearchTimer = null;

const COMMISSIONS_DEVICE_SEARCH_MIN = 2;
const COMMISSIONS_DEVICE_SEARCH_LIMIT = 60;

// Domyślne zestawy statusów w każdej zakładce.
const COMMISSIONS_PANE_DEFAULT_STATES = {
    open: ['active', 'completed'],
    history: ['returned', 'cancelled']
};

// Bieżące zestawy statusów — niezależne dla każdej zakładki.
const commissionsPaneStates = {
    open: COMMISSIONS_PANE_DEFAULT_STATES.open.slice(),
    history: COMMISSIONS_PANE_DEFAULT_STATES.history.slice()
};

// Które komórki paska filtrów są widoczne w której zakładce.
const COMMISSIONS_PANE_VISIBLE_CELLS = {
    // Typ, wyszukiwarka, urządzenie, laminat i wersja: zastępuje je chooser.
    open: [
        '#fromCell', '#toCell', '#userCell', '#priorityCell', '#groupToggleCell'
    ],
    history: [
        '#typeSegCell', '#searchCell', '#deviceCell', '#laminateCell', '#versionCell',
        '#userCell', '#dateRangeCell', '#rangeSegCell', '#groupToggleCell'
    ]
};

// Awaryjne podmienniki komórek (gdy w markupu nie ma komórki-wrapppera).
const COMMISSIONS_CELL_FALLBACKS = {
    '#dateRangeCell': '#dateRange',
    '#rangeSegCell': '#rangeSeg',
    '#groupToggleCell': '.cx-group-toggle'
};

// Opis zakładek dla renderera (po jednej instancji na zakładkę).
const COMMISSIONS_PANE_CONFIG = {
    open: {
        key: 'open',
        pane: '#openPane',
        list: '#openList',
        status: '#openStatus',
        panel: '#openPanel',
        summary: '#openSummary',
        paginationTop: '#openPaginationTop',
        paginationBottom: '#openPaginationBottom',
        stats: '#openStats',
        sort: 'priority',
        mode: 'cards',
        cardTemplate: 'commissionCardCompact',
        rowTemplate: 'commissionRow',
        detailTemplate: 'commissionCard',
        sendWarehouse: true,
        sendPriorities: true,
        sendGroup: true,
        sendDates: false,
        useDateRange: false,
        // Wyszukiwarka paska filtrów należy do historii; tu szuka chooser.
        sendSearch: false,
        groupByReceiver: true,
        idleTitle: 'Wybierz urządzenie',
        idleText: 'Wskaż, nad czym pracujesz — zobaczysz tylko jego otwarte zlecenia.',
        // Landing: bez zapytania o zlecenia.
        canLoad: function () {
            return commissionsOpenState !== 'landing';
        },
        onIdle: function () {
            loadOpenDevices();
        },
        isAdmin: function () {
            return commissionsDevicesScope.isAdmin === true;
        },
        states: COMMISSIONS_PANE_DEFAULT_STATES.open.slice(),
        getStates: function () {
            return getPaneStates('open');
        }
    },
    history: {
        key: 'history',
        pane: '#historyPane',
        list: '#histList',
        status: '#histStatus',
        panel: '#histPanel',
        summary: '#histSummary',
        paginationTop: '#histPaginationTop',
        paginationBottom: '#histPaginationBottom',
        stats: '#histStats',
        sort: 'date',
        mode: 'rows',
        cardTemplate: 'commissionCardCompact',
        rowTemplate: 'commissionRow',
        detailTemplate: 'commissionCard',
        sendWarehouse: false,
        sendPriorities: false,
        // Grupowanie działa w obu zakładkach: przełącznik jest widoczny
        // w historii, a 259 historycznych zleceń to 105 grup (55 grup ma
        // więcej niż jedno zlecenie) — bez grupowania historia jest nieczytelna.
        sendGroup: true,
        sendDates: true,
        useDateRange: true,
        states: COMMISSIONS_PANE_DEFAULT_STATES.history.slice(),
        getStates: function () {
            return getPaneStates('history');
        }
    }
};

$(document).ready(function () {
    // Najpierw dopełnienie ukrytych inputów (#state musi być multiple),
    // dopiero potem inicjalizacja pickerów.
    ensureLegacyInputs();
    initializeBootstrapComponents();
    applyDefaultFilters();
    attachFilterHandlers();
    createRenderers();
    activatePane('open');
});

/**
 * Utworzenie instancji renderera dla każdej zakładki.
 */
function createRenderers() {
    commissionsOpenRenderer = new CommissionsRenderer(COMMISSIONS_PANE_CONFIG.open);
    commissionsHistoryRenderer = new CommissionsRenderer(COMMISSIONS_PANE_CONFIG.history);

    window.commissionsRenderers = {
        open: commissionsOpenRenderer,
        history: commissionsHistoryRenderer
    };
}

function getRenderer(key) {
    if (key === 'history') return commissionsHistoryRenderer;
    return commissionsOpenRenderer;
}

function getActiveRenderer() {
    return getRenderer(commissionsActivePane);
}

// =====================================================================
// Bootstrap
// =====================================================================

/**
 * Inicjalizacja pickerów bootstrap-select.
 * Elementy, które mają już swojego pickera (sibling .bootstrap-select),
 * pomijamy — inicjalizacja drugi raz tworzyłaby drugi dropdown.
 */
function initializeBootstrapComponents() {
    if (typeof $.fn.selectpicker !== 'function') return;

    $('.selectpicker').each(function () {
        const $t = $(this);
        if ($t.next('.bootstrap-select').length > 0) return;
        try {
            $t.selectpicker();
        } catch (err) {
            // Brak bootstrap-select — zostawiamy natywny <select>.
        }
    });
}

/**
 * Odświeżenie pickera — tylko dla elementów, które faktycznie są pickerami.
 */
function refreshPicker($el) {
    if (!$el || !$el.length) return;
    if (typeof $.fn.selectpicker !== 'function') return;

    $el.each(function () {
        const $t = $(this);
        if (!$t.hasClass('selectpicker') && $t.next('.bootstrap-select').length === 0) return;
        try {
            $t.selectpicker('refresh');
        } catch (err) {
            // Picker nie jest zainicjalizowany — ignorujemy.
        }
    });
}

// =====================================================================
// Ukryte inputy (legacy) — muszą istnieć i być spójne z filtrami
// =====================================================================

/**
 * Dopełnienie ukrytych inputów, których czytają inne pliki:
 *   #type          — ukryty select: ''|sku|tht|smd
 *   #state         — ukryty select multiple: active|completed|returned|cancelled
 *   #showCancelled — ukryty checkbox
 */
function ensureLegacyInputs() {
    const $type = $('#type');
    if ($type.length && $type.find('option[value=""]').length === 0) {
        $type.prepend($('<option>', { value: '', text: '' }));
    }

    const $state = $('#state');
    if ($state.length) {
        if (!$state.prop('multiple')) {
            $state.prop('multiple', true);
        }
        COMMISSIONS_STATES.forEach(function (state) {
            if ($state.find('option[value="' + state + '"]').length === 0) {
                $state.append($('<option>', { value: state, text: state }));
            }
        });
    }
}

function setHiddenType(value) {
    const $type = $('#type');
    if (!$type.length) return;
    $type.val(value);
    if ($type.val() === null) $type.val('');
    refreshPicker($type);
}

/**
 * Synchronizacja ukrytych inputów ze stanem AKTYWNEJ zakładki.
 *
 * #state         — zestaw statusów aktywnej zakładki
 * #showCancelled — zaznaczone ⇔ w zestawie jest 'cancelled'
 * #type          — typ urządzenia (wspólny dla obu zakładek)
 */
function syncLegacyInputs() {
    const states = getPaneStates(commissionsActivePane);

    const $state = $('#state');
    if ($state.length) {
        $state.val(states);
        refreshPicker($state);
    }

    $('#showCancelled').prop('checked', states.indexOf('cancelled') !== -1);

    setHiddenType(commissionsDeviceType === 'all' ? '' : commissionsDeviceType);
}

/**
 * Aktualny zestaw statusów aktywnej zakładki.
 */
function getStates() {
    return getPaneStates(commissionsActivePane);
}

/**
 * Zestaw statusów danej zakładki (kopia — stan trzymamy w commissionsPaneStates).
 */
function getPaneStates(key) {
    const list = commissionsPaneStates[key] || [];
    return list.slice();
}

/**
 * Ustawienie zestawu statusów danej zakładki + odświeżenie kafelków.
 * Ukryte inputy aktualizujemy tylko wtedy, gdy to aktywna zakładka.
 */
function setPaneStates(key, states) {
    commissionsPaneStates[key] = states.slice();
    syncTiles(key, commissionsPaneStates[key]);

    if (key === commissionsActivePane) {
        syncLegacyInputs();
    }
}

// =====================================================================
// Filtry — odczyt / domyślne ustawienia
// =====================================================================

/**
 * Domyślny stan filtrów: puste filtry, oba statusy każdej zakładki
 * włączone, zakładka historii domyślnie liczy ostatnie 90 dni.
 */
function applyDefaultFilters() {
    commissionsPaneStates.open = COMMISSIONS_PANE_DEFAULT_STATES.open.slice();
    commissionsPaneStates.history = COMMISSIONS_PANE_DEFAULT_STATES.history.slice();

    setDeviceType('all');

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#priority').val([]);
    $('#search').val('');
    $('#groupTogether').prop('checked', false);

    applyDefaultDateRange();

    refreshPicker($('#transferFrom, #transferTo, #user, #priority'));
    filterUsersByWarehouse('');

    syncLegacyInputs();
    syncFilterUi();
}

/**
 * Domyślny zakres dat — ostatnie 90 dni (tylko zakładka historii).
 */
function applyDefaultDateRange() {
    $('#dateFrom').val(daysAgo(90));
    $('#dateTo').val('');
}

/**
 * Czy filtry AKTYWNEJ zakładki są w stanie domyślnym? (od tego zależy
 * widoczność przycisku „Wyczyść filtry")
 */
function isDefaultState() {
    return isPaneDefaultState(commissionsActivePane);
}

function isPaneDefaultState(key) {
    const states = getPaneStates(key).slice().sort();
    const defaults = (COMMISSIONS_PANE_DEFAULT_STATES[key] || []).slice().sort();

    if (states.length !== defaults.length) return false;
    for (let i = 0; i < states.length; i++) {
        if (states[i] !== defaults[i]) return false;
    }

    if (commissionsDeviceType !== 'all') return false;
    if (String($('#transferFrom').val() || '') !== '') return false;
    if (String($('#transferTo').val() || '') !== '') return false;
    if (($('#user').val() || []).length > 0) return false;
    if (($('#priority').val() || []).length > 0) return false;
    if (key === 'history' && String($('#search').val() || '').trim() !== '') return false;
    if (String($('#list__device').val() || '') !== '') return false;
    if (String($('#laminate').val() || '') !== '') return false;
    if (String($('#version').val() || '') !== '') return false;
    if ($('#groupTogether').prop('checked')) return false;

    // „Do wykonania": wybrane urządzenie / stan „wszystkie" to nie stan domyślny.
    if (key === 'open' && commissionsOpenState !== 'landing') return false;

    // Zakres dat dotyczy tylko zakładki historii.
    if (key === 'history') {
        if (String($('#dateTo').val() || '') !== '') return false;
        if (String($('#dateFrom').val() || '') !== daysAgo(90)) return false;
    }

    return true;
}

/**
 * Odświeżenie wizualnego stanu filtrów (kafelki, segmenty, przycisk
 * czyszczenia). Wywoływane po każdej zmianie filtra.
 */
function syncFilterUi() {
    syncTiles('open', getPaneStates('open'));
    syncTiles('history', getPaneStates('history'));

    $('#typeSeg [data-type]').each(function () {
        const on = $(this).attr('data-type') === commissionsDeviceType;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    const from = String($('#dateFrom').val() || '');
    const to = String($('#dateTo').val() || '');
    const range = activeRange(from, to);

    $('#rangeSeg [data-range]').each(function () {
        const on = $(this).attr('data-range') === range;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    const $dateRange = $('#dateRange').length ? $('#dateRange') : resolveCell('#dateRangeCell');
    $dateRange.toggleClass('is-active', from !== '' || to !== '');

    $('#clearFilters').toggleClass('d-none', isPaneDefaultState(commissionsActivePane));
}

/**
 * Kafelek jest włączony ⇔ jego status jest w zestawie statusów TEJ zakładki.
 */
function syncTiles(key, states) {
    const config = COMMISSIONS_PANE_CONFIG[key];
    if (!config) return;

    const $stats = $(config.stats);

    $stats.find('[data-stat]').each(function () {
        const tileState = $(this).attr('data-stat');
        const on = states.indexOf(tileState) !== -1;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });
}

/**
 * Do której zakładki należy kafelek? (kafelki są w swoich panelach)
 */
function paneKeyForTile($tile) {
    if ($tile.closest('#openStats').length) return 'open';
    if ($tile.closest('#histStats').length) return 'history';

    const paneId = $tile.closest('.tab-pane').attr('id');
    if (paneId === 'openPane') return 'open';
    if (paneId === 'historyPane') return 'history';

    return commissionsActivePane;
}

/**
 * Przełączenie kafelka statusu W JEDNEJ zakładce.
 *
 * Ostatni włączony kafelek zakładki nie może zgasnąć — pusty zestaw
 * statusów oznaczałby „wszystkie statusy", czyli wciągnąłby statusy
 * drugiej zakładki. Wyłączenie ostatniego włączonego kafelka jest
 * więc ignorowane.
 */
function togglePaneState(key, state) {
    const allowed = COMMISSIONS_PANE_DEFAULT_STATES[key] || [];
    if (allowed.indexOf(state) === -1) return;

    const states = getPaneStates(key);
    const index = states.indexOf(state);

    if (index !== -1) {
        if (states.length <= 1) return;
        states.splice(index, 1);
    } else {
        states.push(state);
    }

    setPaneStates(key, states);

    const renderer = getRenderer(key);
    if (renderer) {
        renderer.resetToFirstPage();
        renderer.render();
    }
}

/**
 * Zmiana filtra → od nowa strona 1 + odświeżenie AKTYWNEJ listy.
 */
function filtersChanged() {
    syncFilterUi();

    const renderer = getActiveRenderer();
    if (!renderer) return;

    renderer.resetToFirstPage();
    renderer.render();
}

// =====================================================================
// Zakładki
// =====================================================================

/**
 * Aktywacja zakładki: widoczność kontrolek, synchronizacja ukrytych
 * inputów, reset strony i wczytanie zawartości zakładki.
 */
function activatePane(key) {
    const previous = commissionsActivePane;
    commissionsActivePane = key;

    // Filtr urządzenia jest wspólny dla obu zakładek: wybór z choosera
    // nie może „przeciec" do historii (i odwrotnie).
    if (key === 'history') {
        if (previous === 'open' && commissionsOpenState === 'device') {
            setDeviceType('all');
        }
    } else if (commissionsOpenState === 'device' && commissionsOpenDevice) {
        applyOpenDeviceFilter(commissionsOpenDevice);
    } else if (commissionsDeviceType !== 'all') {
        setDeviceType('all');
    }

    // Pierwsze wejście w historię → domyślny zakres 90 dni.
    if (key === 'history' && !commissionsHistoryRangeReady) {
        commissionsHistoryRangeReady = true;
        applyDefaultDateRange();
    }

    applyPaneVisibility(key);
    syncLegacyInputs();
    syncFilterUi();

    if (key === 'open') {
        applyOpenStateUi();
    }

    const renderer = getRenderer(key);
    if (!renderer) return;

    setActiveCommissionsRenderer(renderer);
    window.commissionsRenderer = renderer;

    renderer.resetToFirstPage();
    renderer.render();
}

/**
 * Wszystkie komórki paska filtrów (suma list dla obu zakładek).
 */
function allPaneCells() {
    const cells = [];

    Object.keys(COMMISSIONS_PANE_VISIBLE_CELLS).forEach(function (key) {
        COMMISSIONS_PANE_VISIBLE_CELLS[key].forEach(function (cell) {
            if (cells.indexOf(cell) === -1) cells.push(cell);
        });
    });

    return cells;
}

/**
 * Komórka z wrapperem (jeśli go nie ma — podmiennik).
 */
function resolveCell(selector) {
    const $cell = $(selector);
    if ($cell.length) return $cell;

    const fallback = COMMISSIONS_CELL_FALLBACKS[selector];
    return fallback ? $(fallback) : $cell;
}

/**
 * Laminat ma sens tylko dla SMD, wersja tylko dla THT i SKU
 * (w SKU wersja to „n/d" i trafia do zapytania jako wersja NULL).
 */
function cellAllowedForDeviceType(cell) {
    if (cell === '#laminateCell') return commissionsDeviceType === 'smd';
    if (cell === '#versionCell') return commissionsDeviceType === 'tht' || commissionsDeviceType === 'sku';
    return true;
}

/**
 * Widoczność kontrolek paska filtrów dla zakładki.
 *
 * Komórka jest widoczna, gdy:
 *   • należy do tej zakładki, ORAZ
 *   • ma sens dla wybranego typu urządzenia.
 */
function applyPaneVisibility(key) {
    const allowed = COMMISSIONS_PANE_VISIBLE_CELLS[key] || [];

    allPaneCells().forEach(function (cell) {
        const $cell = resolveCell(cell);
        if (!$cell.length) return;

        const visible = allowed.indexOf(cell) !== -1 && cellAllowedForDeviceType(cell);
        $cell.toggleClass('d-none', !visible);
    });
}

// =====================================================================
// Zakładka „Do wykonania" — chooser urządzenia
// =====================================================================

function commissionsEscape(value) {
    return $('<div>').text(value === null || value === undefined ? '' : String(value)).html();
}

// Małe litery, bez znaków diakrytycznych (ł nie rozkłada się w NFD — osobno).
function commissionsNorm(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ł/g, 'l')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Katalog urządzeń z ukrytych selectów #list__sku / #list__tht / #list__smd.
 * Zwraca { list: [{type,id,name,description,hay}], byKey: {'tht:12': item} }.
 */
function getCommissionsCatalogue() {
    if (commissionsCatalogue) return commissionsCatalogue;

    const list = [];
    const byKey = Object.create(null);

    ['sku', 'tht', 'smd'].forEach(function (type) {
        $('#list__' + type + ' option').each(function () {
            const id = parseInt($(this).val(), 10);
            if (isNaN(id) || id <= 0) return;

            const name = String($(this).text() || '').trim();
            const description = String($(this).attr('data-subtext') || '').trim();
            const item = {
                type: type,
                id: id,
                name: name,
                description: description,
                hay: commissionsNorm(name + ' ' + description)
            };

            list.push(item);
            byKey[type + ':' + id] = item;
        });
    });

    commissionsCatalogue = { list: list, byKey: byKey };
    return commissionsCatalogue;
}

function loadOpenDevices() {
    if (commissionsDevicesLoading) return;
    commissionsDevicesLoading = true;

    let base = '';
    try {
        base = COMPONENTS_PATH;
    } catch (err) {
        base = '';
    }

    $.ajax({
        type: 'POST',
        url: base + '/Commissions/get-commission-devices.php',
        dataType: 'json'
    })
    .done(function (res) {
        if (!res || res.error || !Array.isArray(res.devices)) {
            showOpenDevicesError((res && res.error) || 'Nie udało się wczytać urządzeń.');
            return;
        }

        commissionsDevices = res.devices;
        commissionsDevicesLoaded = true;
        if (res.scope) commissionsDevicesScope = res.scope;

        // Odznaczka „Do wykonania" od razu na landingu: suma otwartych zleceń
        // ze wszystkich urządzeń (odpowiedź z get-commissions.php nadpisze ją
        // po wyborze urządzenia).
        let openTotal = 0;
        res.devices.forEach(function (d) {
            openTotal += parseInt(d.openCount, 10) || 0;
        });
        $('#openCountBadge').text(openTotal);

        // Aktualizacja nagłówka wybranego urządzenia (liczby mogły się zmienić).
        if (commissionsOpenDevice) {
            const fresh = findOpenDevice(commissionsOpenDevice.type, commissionsOpenDevice.id);
            commissionsOpenDevice.openCount = fresh ? fresh.openCount : 0;
            commissionsOpenDevice.qtyTotal = fresh ? fresh.qtyTotal : 0;
        }

        renderDeviceTiles();
    })
    .fail(function (xhr) {
        showOpenDevicesError((xhr && xhr.responseJSON && xhr.responseJSON.error)
            || 'Nie udało się wczytać urządzeń.');
    })
    .always(function () {
        commissionsDevicesLoading = false;
    });
}

function showOpenDevicesError(message) {
    const renderer = commissionsOpenRenderer;
    if (!renderer || commissionsOpenState !== 'landing') return;

    renderer.showStatus(renderer.emptyHtml(
        'bi-exclamation-octagon',
        'danger',
        'Nie udało się wczytać urządzeń',
        commissionsEscape(message),
        '<button type="button" class="btn btn-sm rx-btn-quiet js-commissions-devices-retry">'
      + '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'
    ));
}

function findOpenDevice(type, id) {
    for (let i = 0; i < commissionsDevices.length; i++) {
        const d = commissionsDevices[i];
        if (String(d.deviceType) === String(type) && parseInt(d.deviceId, 10) === parseInt(id, 10)) {
            return {
                type: String(d.deviceType),
                id: parseInt(d.deviceId, 10),
                name: String(d.name || ''),
                description: String(d.description || ''),
                openCount: parseInt(d.openCount, 10) || 0,
                qtyTotal: parseInt(d.qtyTotal, 10) || 0
            };
        }
    }
    return null;
}

function openCountLabel(n) {
    return n + ' ' + plural(n, 'otwarte', 'otwarte', 'otwartych');
}

function deviceTileHtml(item) {
    const type = String(item.type);
    const count = item.openCount > 0
        ? '<span class="cx-dev-tile-count">' + openCountLabel(item.openCount) + '</span>'
        : '';

    return '<button type="button" class="cx-dev-tile" data-type="' + commissionsEscape(type)
         + '" data-id="' + item.id + '">'
         + '<span class="cx-dev-tile-type cx-dev-tile-type--' + commissionsEscape(type) + '">'
         + commissionsEscape(type.toUpperCase()) + '</span>'
         + '<span class="cx-dev-tile-name">' + commissionsEscape(item.name) + '</span>'
         + '<span class="cx-dev-tile-desc">' + commissionsEscape(item.description) + '</span>'
         + count
         + '</button>';
}

/**
 * Kafelki urządzeń: bez frazy (albo < 2 znaków) — urządzenia z otwartymi
 * zleceniami; od 2 znaków — przeszukanie całego katalogu (max 60).
 * Nie dotyka listy zleceń.
 */
function renderDeviceTiles() {
    const $list = $('#openDeviceList');
    const $empty = $('#openDeviceEmpty');
    if (!$list.length) return;

    const term = commissionsNorm($('#openDeviceSearch').val()).trim();
    let items = [];

    if (term.length >= COMMISSIONS_DEVICE_SEARCH_MIN) {
        const words = term.split(/\s+/);
        const open = Object.create(null);
        commissionsDevices.forEach(function (d) {
            const found = findOpenDevice(d.deviceType, d.deviceId);
            if (found) open[found.type + ':' + found.id] = found;
        });

        const withOpen = [];
        const others = [];

        getCommissionsCatalogue().list.forEach(function (c) {
            for (let i = 0; i < words.length; i++) {
                if (c.hay.indexOf(words[i]) === -1) return;
            }
            const hit = open[c.type + ':' + c.id];
            if (hit) {
                withOpen.push({
                    type: c.type, id: c.id, name: c.name, description: c.description,
                    openCount: hit.openCount, qtyTotal: hit.qtyTotal
                });
            } else {
                others.push({
                    type: c.type, id: c.id, name: c.name, description: c.description,
                    openCount: 0, qtyTotal: 0
                });
            }
        });

        items = withOpen.concat(others).slice(0, COMMISSIONS_DEVICE_SEARCH_LIMIT);
    } else if (commissionsDevicesLoaded) {
        commissionsDevices.forEach(function (d) {
            const found = findOpenDevice(d.deviceType, d.deviceId);
            if (found) items.push(found);
        });
    } else {
        // Urządzenia jeszcze się ładują — nie pokazujemy „brak wyników".
        $list.empty().removeClass('d-none');
        $empty.addClass('d-none');
        return;
    }

    if (items.length === 0) {
        $list.empty().addClass('d-none');
        $empty.removeClass('d-none');
        return;
    }

    $empty.addClass('d-none');
    $list.removeClass('d-none').html(items.map(deviceTileHtml).join(''));
}

/**
 * Filtr urządzenia przez istniejące mechanizmy: ukryty #type + #list__device.
 * Laminat i wersja zostają puste (w tej zakładce nie ma ich pickerów).
 * Zwraca false, jeśli urządzenia nie ma w #list__device.
 */
function applyOpenDeviceFilter(device) {
    setDeviceType(device.type);

    const $device = $('#list__device');
    $device.val(String(device.id));
    if (String($device.val() || '') !== String(device.id)) {
        // Urządzenie nie ma aktywnego BOM-u, więc nie ma go w liście
        // źródłowej (#list__<typ>) — dodajemy je ręcznie. Bez tego klik
        // w kafelek cicho nic by nie zrobił.
        const $option = $('<option>', {
            value: String(device.id),
            text: device.name || ('#' + device.id)
        });
        $option.attr('data-subtext', device.description || '');
        $device.append($option).val(String(device.id));
    }

    $('#laminate').empty().prop('disabled', true);
    $('#version').empty().prop('disabled', true);
    refreshPicker($('#list__device, #laminate, #version'));
    return true;
}

/**
 * Wygląd zakładki dla bieżącego stanu (landing | device | all).
 */
function applyOpenStateUi() {
    const state = commissionsOpenState;

    $('#openChooser').toggleClass('d-none', state !== 'landing');
    $('#openDeviceHeader').toggleClass('d-none', state !== 'device');
    $('#openList').toggleClass('is-single-device', state === 'device');

    if (state === 'device' && commissionsOpenDevice) {
        const d = commissionsOpenDevice;
        $('#openDeviceName').text(d.name);
        $('#openDeviceDesc').text(d.description).toggleClass('d-none', d.description === '');

        const stats = d.openCount > 0
            ? d.openCount + ' ' + plural(d.openCount, 'otwarte zlecenie', 'otwarte zlecenia', 'otwartych zleceń')
                + ' · ' + d.qtyTotal + ' szt.'
            : 'brak otwartych zleceń';
        $('#openDeviceStats').text(stats);
    }
}

/**
 * Przejście stanu zakładki „Do wykonania". Jedno przeładowanie listy
 * (albo stan jałowy dla landingu — bez zapytania o zlecenia).
 */
function setOpenState(state, device) {
    if (state === 'device') {
        if (!device || !applyOpenDeviceFilter(device)) return;
        commissionsOpenDevice = device;
    } else {
        commissionsOpenDevice = null;
        setDeviceType('all');
    }

    commissionsOpenState = state;
    applyOpenStateUi();

    if (commissionsActivePane === 'open') {
        syncLegacyInputs();
        filtersChanged();
    }
}

function chooseOpenDevice(type, id) {
    const found = findOpenDevice(type, id);
    const cat = getCommissionsCatalogue().byKey[type + ':' + id];

    const device = found || {
        type: String(type),
        id: parseInt(id, 10),
        name: cat ? cat.name : '',
        description: cat ? cat.description : '',
        openCount: 0,
        qtyTotal: 0
    };

    if (!found && cat === undefined) return;
    setOpenState('device', device);
}

// =====================================================================
// Urządzenie / laminat / wersja
// =====================================================================

/**
 * Segment typu urządzenia. 'all' = bez filtra typu.
 * Wybór typu wypełnia #list__device z ukrytej listy źródłowej
 * (#list__sku / #list__tht / #list__smd).
 */
function setDeviceType(type) {
    const t = (type === 'sku' || type === 'tht' || type === 'smd') ? type : 'all';
    commissionsDeviceType = t;

    setHiddenType(t === 'all' ? '' : t);

    const $device = $('#list__device');
    $device.empty();

    if (t === 'all') {
        $device.prop('disabled', true);
    } else {
        $('#list__' + t + ' option').each(function () {
            const $option = $(this).clone();
            $option.removeAttr('selected').prop('selected', false);
            $device.append($option);
        });
        $device.prop('disabled', false);
    }

    // Laminat i wersja zależą od wybranego urządzenia — czyścimy je.
    $('#laminate').empty().prop('disabled', true);
    $('#version').empty().prop('disabled', true);

    applyPaneVisibility(commissionsActivePane);

    refreshPicker($('#list__device, #laminate, #version'));
}

/**
 * Wybór urządzenia → laminat (SMD) albo wersja (THT/SKU).
 */
function handleDeviceSelectionChange() {
    const type = commissionsDeviceType;

    $('#laminate').empty();
    $('#version').empty();

    if (type === 'smd') {
        $('#laminate').prop('disabled', false);
        $('#version').prop('disabled', true);
        generateLaminateSelect($('#list__device option:selected').data('jsonlaminates'));
    } else if (type === 'tht') {
        $('#laminate').prop('disabled', true);
        $('#version').prop('disabled', false);
        generateVersionSelect($('#list__device option:selected').data('jsonversions'));
    } else if (type === 'sku') {
        // SKU nie ma wersji — jedyne sensowne ustawienie to „n/d".
        $('#laminate').prop('disabled', true);
        $('#version').prop('disabled', false);
        setVersionSingle('n/d', 'n/d');
    }

    refreshPicker($('#laminate, #version'));
}

/**
 * Wybór laminatu (SMD) → lista wersji tego laminatu.
 */
function handleLaminateChange() {
    generateVersionSelect($('#laminate option:selected').data('jsonversions'));
}

/**
 * Wersje z payloadu BOM-u. Format zależy od źródła:
 *   { "0": "v1.0" }        — lista wersji (JSON_FORCE_OBJECT)
 *   { "12": ["v1.0"] }     — mapa id → [nazwa]
 * Wartość null oznacza wersję „n/d".
 */
function versionEntries(possibleVersions) {
    const entries = [];
    if (!possibleVersions) return entries;

    if (Array.isArray(possibleVersions)) {
        possibleVersions.forEach(function (v) { entries.push(v); });
        return entries;
    }

    Object.keys(possibleVersions).forEach(function (key) {
        entries.push(possibleVersions[key]);
    });

    return entries;
}

function versionLabel(value) {
    if (value === null || value === undefined) return 'n/d';
    if (Array.isArray(value)) {
        const first = value[0];
        return (first === null || first === undefined) ? 'n/d' : String(first);
    }
    return String(value);
}

function versionValue(value) {
    return versionLabel(value);
}

/**
 * Wypełnienie listy wersji. Przy jednej możliwej wersji wybieramy ją
 * automatycznie (tak jak dotychczas).
 */
function generateVersionSelect(possibleVersions) {
    const $version = $('#version');
    $version.empty();

    const entries = versionEntries(possibleVersions);
    if (entries.length === 0) return;

    if (entries.length === 1) {
        setVersionSingle(versionValue(entries[0]), versionLabel(entries[0]));
        return;
    }

    entries.forEach(function (entry) {
        $version.append($('<option>', {
            value: versionValue(entry),
            text: versionLabel(entry)
        }));
    });
}

/**
 * Pojedyncza opcja wersji (zaznaczona).
 */
function setVersionSingle(value, label) {
    const $version = $('#version');
    $version.empty();
    $version.append($('<option>', { value: value, text: label }).prop('selected', true));
}

/**
 * Wypełnienie listy laminatów (SMD). Przy jednym możliwym laminacie
 * wybieramy go automatycznie i od razu wypełniamy wersje.
 */
function generateLaminateSelect(possibleLaminates) {
    const $laminate = $('#laminate');
    $laminate.empty();

    if (!possibleLaminates) return;

    const keys = Object.keys(possibleLaminates);
    if (keys.length === 0) return;

    keys.forEach(function (laminateId) {
        const entry = possibleLaminates[laminateId];
        const name = Array.isArray(entry) ? entry[0] : entry;
        const versions = (entry && entry.versions) ? entry.versions : {};

        $laminate.append($('<option>', {
            value: laminateId,
            text: name,
            'data-jsonversions': JSON.stringify(versions)
        }));
    });

    if (keys.length === 1) {
        $('#laminate option').prop('selected', true);
        generateVersionSelect($('#laminate option:selected').data('jsonversions'));
    }
}

/**
 * Użytkownicy z innego magazynu niż „Zlecenie do" są niedostępni.
 */
function filterUsersByWarehouse(warehouseId) {
    const id = (warehouseId === null || warehouseId === undefined) ? '' : String(warehouseId);

    $('#user option').each(function () {
        const userWarehouseId = String($(this).attr('data-submag-id'));
        const shouldDisable = id !== '' && userWarehouseId !== id;

        $(this).prop('disabled', shouldDisable);
        if (shouldDisable) {
            $(this).prop('selected', false);
        }
    });

    refreshPicker($('#user'));
}

// =====================================================================
// Zdarzenia
// =====================================================================

function attachFilterHandlers() {
    // --- Zakładki --------------------------------------------------------
    $('#commissionsTabs').on('shown.bs.tab', 'a[data-toggle="tab"]', function (e) {
        const key = (e.target.id === 'historyTabLink') ? 'history' : 'open';
        activatePane(key);
    });

    // --- Kafelki statusów = filtr statusów (per zakładka) ---------------
    $(document).on('click', '.rx-stat[data-stat]', function (e) {
        e.preventDefault();
        const state = $(this).attr('data-stat');
        const key = paneKeyForTile($(this));
        if (!key) return;
        togglePaneState(key, state);
    });

    // --- Chooser urządzenia („Do wykonania") ----------------------------
    // Wyszukiwarka zmienia tylko kafelki — nie przeładowuje listy zleceń.
    $('#openDeviceSearch').on('input', function () {
        clearTimeout(commissionsDeviceSearchTimer);
        commissionsDeviceSearchTimer = setTimeout(renderDeviceTiles, 200);
    });

    $('#openDeviceSearch').on('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            clearTimeout(commissionsDeviceSearchTimer);
            renderDeviceTiles();
        }
    });

    $('#openDeviceList').on('click', '[data-id]', function (e) {
        e.preventDefault();
        chooseOpenDevice(String($(this).attr('data-type')), parseInt($(this).attr('data-id'), 10));
    });

    $('#openChangeDevice').on('click', function (e) {
        e.preventDefault();
        setOpenState('landing');
    });

    $('#openShowAllLink').on('click', function (e) {
        e.preventDefault();
        setOpenState('all');
    });

    $(document).on('click', '.js-commissions-devices-retry', function () {
        loadOpenDevices();
    });

    // --- Segment typu urządzenia ----------------------------------------
    $('#typeSeg').on('click', '[data-type]', function () {
        const type = $(this).attr('data-type');
        if (type === commissionsDeviceType) return;
        setDeviceType(type);
        filtersChanged();
    });

    // --- Zależne listy ---------------------------------------------------
    $('#list__device').on('change', function () {
        handleDeviceSelectionChange();
        filtersChanged();
    });

    $('#laminate').on('change', function () {
        handleLaminateChange();
        filtersChanged();
    });

    $('#version').on('change', function () {
        filtersChanged();
    });

    // --- Magazyny --------------------------------------------------------
    $('#transferFrom').on('change', function () {
        filtersChanged();
    });

    $('#transferTo').on('change', function () {
        filterUsersByWarehouse($(this).val());
        filtersChanged();
    });

    // --- Zleceniobiorcy i priorytet -------------------------------------
    $('#user, #priority').on('change', function () {
        filtersChanged();
    });

    // --- Grupowanie ------------------------------------------------------
    $('#groupTogether').on('change', function () {
        filtersChanged();
    });

    // --- Wyszukiwarka (z krótką zwłoką) ----------------------------------
    $('#search').attr('placeholder', 'Urządzenie lub nr zlecenia');

    $('#search').on('input', function () {
        clearTimeout(commissionsSearchTimer);
        commissionsSearchTimer = setTimeout(function () {
            filtersChanged();
        }, 300);
    });

    $('#search').on('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            clearTimeout(commissionsSearchTimer);
            filtersChanged();
        }
    });

    // --- Zakres dat ------------------------------------------------------
    $('#dateFrom, #dateTo').on('change', function () {
        filtersChanged();
    });

    // Presety z #rangeSeg — dokładnie jak w documents-view.js: klik na
    // aktywny preset albo „Wszystkie daty" czyści oba wejścia.
    $('#rangeSeg').on('click', '[data-range]', function () {
        const range = $(this).attr('data-range');
        const days = parseInt(range, 10);

        if (range === 'all' || isNaN(days) || $(this).hasClass('is-active')) {
            $('#dateFrom').val('');
        } else {
            $('#dateFrom').val(daysAgo(days));
        }
        $('#dateTo').val('');

        filtersChanged();
    });

    // --- Wyczyść filtry / odświeżenie -----------------------------------
    $('#clearFilters').on('click', function () {
        clearFilters();
    });

    // Przycisk w stanie pustym (i w pasku wyników) — ten sam reset.
    // Pomijamy #clearFilters, żeby nie odpalić resetu dwa razy.
    $(document).on('click', '.js-clear-filters', function () {
        if ($(this).is('#clearFilters')) return;
        clearFilters();
    });

    $(document).on('click', '.js-commissions-retry', function () {
        filtersChanged();
    });

    $('#refreshCommissions').on('click', function () {
        syncFilterUi();

        // Odświeżenie zachowuje bieżącą stronę aktywnej zakładki.
        const renderer = getActiveRenderer();
        if (renderer) {
            renderer.render();
        }
    });
}

/**
 * Reset filtrów do domyślnych dla AKTYWNEJ zakładki.
 */
function clearFilters() {
    const key = commissionsActivePane;

    setDeviceType('all');

    // „Do wykonania": wyczyszczenie filtrów = powrót do wyboru urządzenia.
    if (key === 'open') {
        commissionsOpenState = 'landing';
        commissionsOpenDevice = null;
        applyOpenStateUi();
    }

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#priority').val([]);
    $('#search').val('');
    $('#groupTogether').prop('checked', false);

    refreshPicker($('#transferFrom, #transferTo, #user, #priority'));
    filterUsersByWarehouse('');

    // Statusy wracają do domyślnego zestawu aktywnej zakładki.
    setPaneStates(key, COMMISSIONS_PANE_DEFAULT_STATES[key]);

    // Zakładka historii wraca do domyślnego zakresu 90 dni.
    if (key === 'history') {
        applyDefaultDateRange();
    }

    syncLegacyInputs();
    filtersChanged();
}

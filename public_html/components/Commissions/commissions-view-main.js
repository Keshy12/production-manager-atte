/**
 * commissions-view-main.js
 *
 * Sterownik listy zleceń (/commissions) — DWIE ZAKŁADKI.
 *
 * Zakładki:
 *   • „Do wykonania" (open)    — cała logika w commissions-work.js
 *                                (CommissionsWork; filtry po stronie serwera,
 *                                w przeglądarce tylko wersja)
 *   • „Historia"    (history)  — zlecenia zwrócone + anulowane; filtry
 *                                po stronie serwera, wszystko w #historyPane
 *
 * Odpowiada za (Historia):
 *   • kafelki typów (#histTypeCards: SKU / THT / SMD — kilka naraz, pusty
 *     wybór = bez filtra, „Wyczyść filtr" w nagłówku grupy) i kafelki
 *     statusu (#histStats: Cała historia / Zwrócone / Anulowane),
 *   • wybór „Wszystkie komponenty" (#histComponents, wartości „typ:id",
 *     tylko typy wybrane na kafelkach),
 *   • laminat / wersja (#laminate, #version) — widoczne TYLKO przy jednym
 *     wybranym urządzeniu i tylko wtedy, gdy jest z czego wybierać,
 *   • odbiorcy, wyszukiwarka, zakres dat, grupowanie,
 *   • ukryte inputy (#type, #list__device, #state, #showCancelled) —
 *     czytają je commissions-view-cancel.js i commissions-view-edit.js,
 *   • przełączanie zakładek (open → CommissionsWork, history → renderer).
 *
 * Renderowanie historii, paginacji, liczników i podsumowania jest w
 * commissions-view-renderer.js (tam też wspólne pomocnicze dla kafelków
 * typów i wyboru komponentów: commissionsBuildDeviceOptions itd.).
 */

// ---- Stan globalny ------------------------------------------------------

// Aktywna zakładka: 'open' (Do wykonania) | 'history' (Historia).
let commissionsActivePane = 'open';

// Historia: typy wybrane na kafelkach ([] = wszystkie).
let commissionsHistoryTypes = [];

// Historia: statusy wybrane na kafelkach ([] = brak filtra statusu).
let commissionsHistoryStatus = [];

// Historia: klucz „typ:id" urządzenia, dla którego zbudowano laminat/wersję.
let commissionsSingleDeviceKey = '';

// Timer zwłoki dla wyszukiwarki historii.
let commissionsSearchTimer = null;

// Renderer historii.
let commissionsHistoryRenderer = null;

// Tryb widoku zleceń: 'admin' (wszystkie zlecenia) | 'normal' (tylko własne).
// Ustawia go WSPÓLNY komponent (assets/layout/view-mode.js) — ten sam dla
// wszystkich stron. Strona słucha zdarzenia 'viewmode:change'.
let commissionsMode = (window.ViewMode && typeof window.ViewMode.get === 'function')
    ? window.ViewMode.get()
    : 'normal';

// Czy zakładka historii już ustawiła domyślny zakres dat (90 dni)?
let commissionsHistoryRangeReady = false;

// Domyślne zestawy statusów w każdej zakładce.
const COMMISSIONS_PANE_DEFAULT_STATES = {
    open: ['active', 'completed'],
    history: ['returned', 'cancelled']
};

// Bieżące zestawy statusów wysyłane do serwera — niezależne dla każdej zakładki.
const commissionsPaneStates = {
    open: COMMISSIONS_PANE_DEFAULT_STATES.open.slice(),
    history: COMMISSIONS_PANE_DEFAULT_STATES.history.slice()
};

// Opis zakładki historii dla renderera.
const COMMISSIONS_PANE_CONFIG = {
    history: {
        key: 'history',
        pane: '#historyPane',
        scrollAnchor: '#histHeader',
        list: '#histList',
        status: '#histStatus',
        panel: '#histPanel',
        summary: '#histSummary',
        paginationTop: '#histPaginationTop',
        paginationBottom: '#histPaginationBottom',
        stats: '#histStats',
        sort: 'date',
        mode: 'rows',
        rowTemplate: 'commissionRow',
        detailTemplate: 'commissionCard',
        sendWarehouse: false,
        sendPriorities: false,
        // Grupowanie: 259 historycznych zleceń to 105 grup — bez grupowania
        // historia jest nieczytelna.
        sendGroup: true,
        sendDates: true,
        useDateRange: true,
        states: COMMISSIONS_PANE_DEFAULT_STATES.history.slice(),
        getStates: function () {
            return getPaneStates('history');
        },
        getDeviceTypes: function () {
            return commissionsHistoryTypes.slice();
        },
        getDevices: function () {
            return readHistoryDevices();
        },
        onResponse: function (data) {
            renderHistoryCounts(data);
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
    applyModeToUi(commissionsMode);
    activatePane('open');
    loadHistoryBadge();
});

// =====================================================================
// Tryb widoku (admin / normalny)
// =====================================================================

/**
 * Naniesienie trybu na UI strony:
 *   • filtr odbiorcy — widoczny TYLKO w trybie administratora,
 *   • w trybie normalnym filtr jest czyszczony (i tak nic by nie zawęził).
 *
 * Sam pasek trybu renderuje wspólny komponent w layoutzie.
 */
function applyModeToUi(mode) {
    commissionsMode = (mode === 'admin') ? 'admin' : 'normal';

    const adminMode = commissionsMode === 'admin';

    $('#workReceiverCell').toggleClass('d-none', !adminMode);
    $('#userCell').toggleClass('d-none', !adminMode);

    if (!adminMode) {
        $('#workReceiver').val([]);
        $('#user').val([]);
        refreshPicker($('#workReceiver, #user'));
    }
}

/**
 * Zmiana trybu (wspólny komponent) → przebudowa obu list: zakres danych
 * zmienił się po stronie serwera, a w „Do wykonania" zmienia się też
 * grupowanie (z nagłówkami odbiorców na płaską listę).
 */
$(document).on('viewmode:change', function (e) {
    const mode = (e.detail && e.detail.mode) || 'normal';
    applyModeToUi(mode);
    syncFilterUi();

    if (window.CommissionsWork) {
        window.CommissionsWork.reload();
    }
    if (commissionsHistoryRenderer) {
        commissionsHistoryRenderer.resetToFirstPage();
        commissionsHistoryRenderer.render();
    }
});

// Publiczne API trybu — czyta je commissions-view-renderer.js (filtr
// odbiorcy w historii).
window.CommissionsMode = {
    get: function () { return commissionsMode; },
    isAdmin: function () { return commissionsMode === 'admin'; }
};

/**
 * Utworzenie renderera historii.
 */
function createRenderers() {
    commissionsHistoryRenderer = new CommissionsRenderer(COMMISSIONS_PANE_CONFIG.history);

    window.commissionsRenderers = {
        history: commissionsHistoryRenderer
    };
}

/**
 * Odznaczka historii od razu po wejściu na stronę (bez czekania na
 * pierwsze otwarcie zakładki): lekkie zapytanie z domyślnymi filtrami
 * historii i items_per_page = 1.
 */
function loadHistoryBadge() {
    const renderer = commissionsHistoryRenderer;
    if (!renderer) return;

    const payload = renderer.buildPayload();
    payload.page = 1;
    payload.items_per_page = 1;

    $.ajax({
        type: 'POST',
        url: renderer.endpoint,
        data: payload,
        dataType: 'json'
    })
    .done(function (res) {
        if (renderer.hasLoadedOnce) return;
        if (!res || !res.counts) return;
        const n = (parseInt(res.counts.returned, 10) || 0) + (parseInt(res.counts.cancelled, 10) || 0);
        $('#historyCountBadge').text(n);
    })
    .fail(function () {
        // Odznaczka to tylko podpowiedź — błąd pokaże pełne wczytanie historii.
    });
}

/**
 * Liczniki po odpowiedzi serwera: kafelki typów (type_counts) i kafelek
 * „Cała historia".
 *
 * Kafelek „Cała historia" = brak filtra statusu, więc pokazuje sumę WSZYSTKICH
 * statusów (`counts` liczone są bez filtra statusu, więc komplet jest zawsze
 * w odpowiedzi). Kafelki „Zwrócone" / „Anulowane" dostają swoje liczniki
 * z renderera (updateTileCounts).
 */
function renderHistoryCounts(data) {
    if (data && data.typeCounts) {
        commissionsRenderTypeCounts($('#histTypeCards'), data.typeCounts);
    }

    const counts = (data && data.counts) || {};
    const all = COMMISSIONS_STATES.reduce(function (sum, state) {
        return sum + (parseInt(counts[state], 10) || 0);
    }, 0);
    const $all = $('#histStats [data-stat="all"]');
    $all.find('[data-stat-value]').text(String(all));
    $all.toggleClass('is-zero', all === 0);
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
        if ($t.parent().hasClass('bootstrap-select')) return;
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
        if (!$t.hasClass('selectpicker') && !$t.parent().hasClass('bootstrap-select')) return;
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
 *   #list__device  — ukryty select: id urządzenia (tylko przy jednym urządzeniu)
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

/**
 * Synchronizacja ukrytych inputów ze stanem AKTYWNEJ zakładki.
 *
 * #state         — zestaw statusów aktywnej zakładki
 * #showCancelled — zaznaczone ⇔ w zestawie jest 'cancelled'
 * #type          — w historii: typ jednego urządzenia albo jedyny wybrany
 *                  typ; w „Do wykonania" pusty (tam filtruje klient)
 * #list__device  — w historii: id jedynego wybranego urządzenia
 */
function syncLegacyInputs() {
    const states = getPaneStates(commissionsActivePane);

    const $state = $('#state');
    if ($state.length) {
        $state.val(states);
    }

    $('#showCancelled').prop('checked', states.indexOf('cancelled') !== -1);

    let type = '';
    let deviceId = '';

    if (commissionsActivePane === 'history') {
        const single = singleHistoryDevice();
        if (single) {
            type = single.type;
            deviceId = String(single.id);
        } else if (commissionsHistoryTypes.length === 1) {
            type = commissionsHistoryTypes[0];
        }
    }

    $('#type').val(type);
    if ($('#type').val() === null) $('#type').val('');

    const $device = $('#list__device');
    $device.empty();
    if (deviceId !== '') {
        $device.append($('<option>', { value: deviceId, text: deviceId }).prop('selected', true));
    }
}

/**
 * Zestaw statusów danej zakładki (kopia — stan trzymamy w commissionsPaneStates).
 */
function getPaneStates(key) {
    const list = commissionsPaneStates[key] || [];
    return list.slice();
}

/**
 * Ustawienie zestawu statusów danej zakładki. Ukryte inputy aktualizujemy
 * tylko wtedy, gdy to aktywna zakładka.
 */
function setPaneStates(key, states) {
    commissionsPaneStates[key] = states.slice();

    if (key === commissionsActivePane) {
        syncLegacyInputs();
    }
}

/**
 * Wybór statusów z kafelków → zestaw wysyłany do serwera.
 *
 * Pusty wybór (żaden kafelek statusu nie zaznaczony, kafelek „Cała historia")
 * = BRAK filtra statusu: wysyłamy pustą listę razem z `states_set=1`, a serwer
 * pokazuje wtedy WSZYSTKIE statusy (także aktywne i ukończone).
 * Zaznaczone kafelki = dokładnie ta lista (zaznaczenie obu NIE jest
 * równoznaczne z brakiem filtra).
 */
function applyHistoryStatus(selection) {
    const allowed = COMMISSIONS_PANE_DEFAULT_STATES.history;
    const list = allowed.filter(function (s) { return selection.indexOf(s) !== -1; });

    commissionsHistoryStatus = list;
    setPaneStates('history', list);
}

// =====================================================================
// Historia — urządzenia (wybór komponentów, laminat, wersja)
// =====================================================================

function readHistoryDevices() {
    const raw = $('#histComponents').val();
    const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    return list.map(String).filter(function (v) { return commissionsParseDevice(v) !== null; });
}

function singleHistoryDevice() {
    const devices = readHistoryDevices();
    return devices.length === 1 ? commissionsParseDevice(devices[0]) : null;
}

/**
 * Opcje wyboru komponentów historii — tylko typy wybrane na kafelkach.
 * Wybór z typów, które zniknęły z listy, wypada.
 */
function rebuildHistoryComponents() {
    const select = document.getElementById('histComponents');
    if (!select) return;

    commissionsBuildDeviceOptions(select, commissionsHistoryTypes, readHistoryDevices());
    refreshPicker($('#histComponents'));
    applySingleDeviceCells();
}

/**
 * Wersje z payloadu BOM-u. Format zależy od źródła:
 *   { "0": "v1.0" }        — lista wersji (JSON_FORCE_OBJECT)
 *   { "12": ["v1.0"] }     — mapa id → [nazwa]
 * Wartość null oznacza wersję „n/d".
 */
function versionEntries(possibleVersions) {
    const entries = [];
    if (!possibleVersions || typeof possibleVersions !== 'object') return entries;

    const seen = Object.create(null);
    const values = Array.isArray(possibleVersions)
        ? possibleVersions
        : Object.keys(possibleVersions).map(function (key) { return possibleVersions[key]; });

    values.forEach(function (v) {
        const label = versionLabel(v);
        if (seen[label]) return;
        seen[label] = true;
        entries.push(label);
    });

    return entries;
}

function versionLabel(value) {
    if (value === null || value === undefined || value === '') return 'n/d';
    if (Array.isArray(value)) {
        const first = value[0];
        return (first === null || first === undefined || first === '') ? 'n/d' : String(first);
    }
    return String(value);
}

function parseJsonData(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(String(raw));
    } catch (err) {
        return null;
    }
}

/**
 * Pole wersji: pierwsza opcja „Wszystkie wersje" (brak filtra). Widoczne
 * tylko, gdy są co najmniej dwie wersje — przy jednej nie ma wyboru.
 */
function fillVersionCell(possibleVersions) {
    const $version = $('#version');
    const previous = String($version.val() || '');
    const entries = versionEntries(possibleVersions);

    $version.empty();
    $version.append($('<option>', { value: '', text: 'Wszystkie wersje' }));
    entries.forEach(function (label) {
        $version.append($('<option>', { value: label, text: label }));
    });

    const show = entries.length >= 2;
    $version.val(show && entries.indexOf(previous) !== -1 ? previous : '');
    $('#versionCell').toggleClass('d-none', !show);
    refreshPicker($version);
}

function hideVersionCell() {
    $('#version').empty().val('');
    $('#versionCell').addClass('d-none');
    refreshPicker($('#version'));
}

/**
 * Pole laminatu (SMD): „Wszystkie laminaty" + laminaty urządzenia.
 * Widoczne przy co najmniej dwóch laminatach.
 */
function fillLaminateCell(possibleLaminates) {
    const $laminate = $('#laminate');
    $laminate.empty();
    $laminate.append($('<option>', { value: '', text: 'Wszystkie laminaty' }));

    const map = (possibleLaminates && typeof possibleLaminates === 'object') ? possibleLaminates : {};
    const ids = Object.keys(map);

    ids.forEach(function (laminateId) {
        const entry = map[laminateId] || {};
        // JSON_FORCE_OBJECT: { "0": nazwa, "versions": {...}, "bomIds": {...} }
        const name = (Array.isArray(entry) ? entry[0] : (entry['0'] !== undefined ? entry['0'] : entry))
            || ('Laminat #' + laminateId);
        const versions = (entry && entry.versions) ? entry.versions : {};

        $laminate.append($('<option>', {
            value: laminateId,
            text: String(name),
            'data-jsonversions': JSON.stringify(versions)
        }));
    });

    $laminate.val(ids.length === 1 ? ids[0] : '');
    $('#laminateCell').toggleClass('d-none', ids.length < 2);
    refreshPicker($laminate);
}

function hideLaminateCell() {
    $('#laminate').empty().val('');
    $('#laminateCell').addClass('d-none');
    refreshPicker($('#laminate'));
}

/**
 * Wersje dla bieżącego stanu SMD: wybrany (albo jedyny) laminat → jego
 * wersje; bez laminatu wersji nie pokazujemy.
 */
function fillSmdVersions() {
    const $opt = $('#laminate option:selected');
    if (!$opt.length || $opt.val() === '') {
        hideVersionCell();
        return;
    }
    fillVersionCell(parseJsonData($opt.attr('data-jsonversions')));
}

/**
 * Laminat / wersja — tylko przy JEDNYM wybranym urządzeniu (inaczej
 * ukryte, nigdy puste i zablokowane). Przebudowa tylko, gdy zmieniło się
 * samo urządzenie — wybór laminatu/wersji tego samego urządzenia zostaje.
 */
function applySingleDeviceCells() {
    const single = singleHistoryDevice();
    const key = single ? single.type + ':' + single.id : '';

    if (key === commissionsSingleDeviceKey) return;
    commissionsSingleDeviceKey = key;

    if (!single) {
        hideLaminateCell();
        hideVersionCell();
        return;
    }

    const $opt = $('#histComponents option').filter(function () { return this.value === key; }).first();

    // Nowe urządzenie — wybór wersji poprzedniego nie ma znaczenia.
    $('#version').empty();

    if (single.type === 'smd') {
        fillLaminateCell(parseJsonData($opt.attr('data-jsonlaminates')));
        fillSmdVersions();
    } else {
        hideLaminateCell();
        fillVersionCell(parseJsonData($opt.attr('data-jsonversions')));
    }
}

// =====================================================================
// Filtry historii — odczyt / domyślne ustawienia
// =====================================================================

/**
 * Domyślny stan filtrów historii: puste filtry, brak filtra statusu
 * (wszystkie statusy), zakres ostatnich 90 dni.
 */
function applyDefaultFilters() {
    commissionsPaneStates.open = COMMISSIONS_PANE_DEFAULT_STATES.open.slice();
    commissionsHistoryTypes = [];
    applyHistoryStatus([]);

    $('#histComponents').val([]);
    rebuildHistoryComponents();

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#search').val('');
    $('#groupTogether').prop('checked', false);

    applyDefaultDateRange();

    refreshPicker($('#transferFrom, #transferTo, #user'));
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
 * Czy filtry HISTORII są w stanie domyślnym? (od tego zależy widoczność
 * przycisku „Wyczyść filtry")
 */
function isHistoryDefaultState() {
    if (commissionsHistoryStatus.length > 0) return false;
    if (commissionsHistoryTypes.length > 0) return false;
    if (readHistoryDevices().length > 0) return false;
    if (String($('#transferFrom').val() || '') !== '') return false;
    if (String($('#transferTo').val() || '') !== '') return false;
    if (window.CommissionsMode.isAdmin() && ($('#user').val() || []).length > 0) return false;
    if (String($('#search').val() || '').trim() !== '') return false;
    if ($('#groupTogether').prop('checked')) return false;

    if (String($('#dateTo').val() || '') !== '') return false;
    if (String($('#dateFrom').val() || '') !== daysAgo(90)) return false;

    return true;
}

/**
 * Odświeżenie wizualnego stanu filtrów historii (kafelki, segmenty,
 * przycisk czyszczenia). Wywoływane po każdej zmianie filtra.
 */
function syncFilterUi() {
    syncHistoryTiles();
    commissionsSyncTypeCards($('#histTypeCards'), commissionsHistoryTypes);

    $('#histComponentCell').toggleClass('is-active', readHistoryDevices().length > 0);
    $('#laminateCell').toggleClass('is-active', String($('#laminate').val() || '') !== '');
    $('#versionCell').toggleClass('is-active', String($('#version').val() || '') !== '');
    $('#userCell').toggleClass('is-active', ($('#user').val() || []).length > 0);

    const from = String($('#dateFrom').val() || '');
    const to = String($('#dateTo').val() || '');
    const range = activeRange(from, to);

    $('#rangeSeg [data-range]').each(function () {
        const on = $(this).attr('data-range') === range;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    $('#dateRange').toggleClass('is-active', from !== '' || to !== '');

    $('#clearFilters').toggleClass('d-none', isHistoryDefaultState());
}

/**
 * Kafelki statusu: „Cała historia" włączona ⇔ nie wybrano żadnego statusu
 * (= brak filtra statusu, widać wszystkie statusy); pozostałe ⇔ ich status
 * jest w wyborze.
 */
function syncHistoryTiles() {
    $('#histStats [data-stat]').each(function () {
        const stat = $(this).attr('data-stat');
        const on = (stat === 'all')
            ? commissionsHistoryStatus.length === 0
            : commissionsHistoryStatus.indexOf(stat) !== -1;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });
}

/**
 * Klik w kafelek statusu. „Cała historia" czyści wybór (brak filtra statusu);
 * zaznaczenie obu statusów to jawna lista zwróconych i anulowanych.
 */
function toggleHistoryStatus(stat) {
    if (stat === 'all') {
        if (!commissionsHistoryStatus.length) return;
        applyHistoryStatus([]);
    } else {
        if (COMMISSIONS_PANE_DEFAULT_STATES.history.indexOf(stat) === -1) return;
        const list = commissionsHistoryStatus.slice();
        const at = list.indexOf(stat);
        if (at === -1) list.push(stat);
        else list.splice(at, 1);
        applyHistoryStatus(list);
    }

    filtersChanged();
}

/**
 * Zmiana filtra historii → od nowa strona 1 + odświeżenie listy.
 */
function filtersChanged() {
    syncLegacyInputs();
    syncFilterUi();

    if (!commissionsHistoryRenderer) return;
    commissionsHistoryRenderer.resetToFirstPage();
    commissionsHistoryRenderer.render();
}

// =====================================================================
// Zakładki
// =====================================================================

/**
 * Aktywacja zakładki. „Do wykonania" → CommissionsWork (jednorazowe
 * wczytanie, potem tylko render). Historia → synchronizacja ukrytych
 * inputów, reset strony i wczytanie.
 */
function activatePane(key) {
    commissionsActivePane = key;

    if (key === 'open') {
        syncLegacyInputs();
        if (window.CommissionsWork) {
            window.CommissionsWork.activate();
        }
        return;
    }

    // Pierwsze wejście w historię → domyślny zakres 90 dni.
    if (!commissionsHistoryRangeReady) {
        commissionsHistoryRangeReady = true;
        applyDefaultDateRange();
    }

    syncLegacyInputs();
    syncFilterUi();

    const renderer = commissionsHistoryRenderer;
    if (!renderer) return;

    setActiveCommissionsRenderer(renderer);
    window.commissionsRenderer = renderer;

    renderer.resetToFirstPage();
    renderer.render();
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

    // --- Kafelki statusów historii ---------------------------------------
    $('#histStats').on('click', '[data-stat]', function (e) {
        e.preventDefault();
        toggleHistoryStatus($(this).attr('data-stat'));
    });

    // --- Kafelki typów historii ------------------------------------------
    // Wybór komponentów z ukrytych typów wypada z listy.
    $('#histTypeCards').on('click', '[data-type]', function () {
        const next = commissionsToggleType(commissionsHistoryTypes, $(this).attr('data-type'));
        if (next === null) return;
        commissionsHistoryTypes = next;
        rebuildHistoryComponents();
        filtersChanged();
    });

    // „Wyczyść filtr" w nagłówku grupy typów — wraca do stanu bez filtra typu.
    $('#histTypeCards').closest('.rx-stat-group').on('click', '[data-type-clear]', function () {
        if (!commissionsHistoryTypes.length) return;
        commissionsHistoryTypes = [];
        rebuildHistoryComponents();
        filtersChanged();
    });

    // --- Wybór komponentów / laminat / wersja ----------------------------
    $('#histComponents').on('change', function () {
        applySingleDeviceCells();
        filtersChanged();
    });

    $('#laminate').on('change', function () {
        fillSmdVersions();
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

    // --- Zleceniobiorcy --------------------------------------------------
    $('#user').on('change', function () {
        filtersChanged();
    });

    // --- Grupowanie ------------------------------------------------------
    $('#groupTogether').on('change', function () {
        filtersChanged();
    });

    // --- Wyszukiwarka (z krótką zwłoką) ----------------------------------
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

    // --- Wyczyść filtry / odświeżenie historii ---------------------------
    $('#clearFilters').on('click', function () {
        clearFilters();
    });

    // Przycisk w stanie pustym historii — ten sam reset.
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

        // Odświeżenie zachowuje bieżącą stronę historii.
        if (commissionsHistoryRenderer) {
            commissionsHistoryRenderer.render();
        }
    });
}

/**
 * Reset filtrów historii do domyślnych.
 */
function clearFilters() {
    clearTimeout(commissionsSearchTimer);

    commissionsHistoryTypes = [];
    applyHistoryStatus([]);

    $('#histComponents').val([]);
    rebuildHistoryComponents();

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#search').val('');
    $('#groupTogether').prop('checked', false);

    refreshPicker($('#transferFrom, #transferTo, #user'));
    filterUsersByWarehouse('');

    applyDefaultDateRange();

    filtersChanged();
}

// =====================================================================
// Globalne API wymagane przez commissions-view-edit.js / -cancel.js
// =====================================================================

// Odświeżenie AKTYWNEJ zakładki (po edycji / anulowaniu zlecenia).
// Nadpisuje wersję z commissions-view-renderer.js.
function refreshCommissions() {
    if (commissionsActivePane === 'open') {
        if (window.CommissionsWork) window.CommissionsWork.reload();
        return;
    }
    if (commissionsHistoryRenderer) {
        commissionsHistoryRenderer.render();
    }
}

window.refreshCommissions = refreshCommissions;

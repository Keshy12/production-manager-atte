/**
 * commissions-view-main.js
 *
 * Sterownik listy zleceń (/commissions) — DWIE ZAKŁADKI.
 *
 * Zakładki:
 *   • „Do wykonania" (open)    — cała logika w commissions-work.js
 *                                (CommissionsWork; filtry po stronie klienta)
 *   • „Historia"    (history)  — zlecenia zwrócone + anulowane; pasek filtrów
 *                                z serwerem jest wewnątrz #historyPane
 *
 * Odpowiada za:
 *   • stan filtrów historii (kafelki statusów, segment typu urządzenia,
 *     magazyny, zleceniobiorcy, wyszukiwarka, zakres dat, grupowanie)
 *   • pilnowanie, żeby ukryte inputy (#type, #state, #showCancelled)
 *     trzymały się reszty filtrów — czytają je commissions-view-cancel.js
 *     i commissions-view-edit.js
 *   • zależne listy urządzeń (urządzenie → laminat → wersja)
 *   • przełączanie zakładek (open → CommissionsWork, history → renderer)
 *
 * Renderowanie historii, paginacji, liczników i podsumowania jest w
 * commissions-view-renderer.js.
 */

// ---- Stan globalny ------------------------------------------------------

// Aktywna zakładka: 'open' (Do wykonania) | 'history' (Historia).
let commissionsActivePane = 'open';

// Aktualny typ urządzenia w historii: 'all' | 'sku' | 'tht' | 'smd'.
let commissionsDeviceType = 'all';

// Timer zwłoki dla wyszukiwarki historii.
let commissionsSearchTimer = null;

// Renderer historii.
let commissionsHistoryRenderer = null;

// Tryb widoku zleceń: 'admin' (wszystkie zlecenia) | 'normal' (tylko własne).
// Startuje z markupu (serdec zna sesję), zmienia go przełącznik #modeSeg.
// Zwykły użytkownik ZAWSZE ma tryb normalny — przełącznika nie ma.
let commissionsMode = 'normal';

// Czy zakładka historii już ustawiła domyślny zakres dat (90 dni)?
let commissionsHistoryRangeReady = false;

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

// Awaryjne podmienniki komórek (gdy w markupie nie ma wrappera).
const COMMISSIONS_CELL_FALLBACKS = {
    '#dateRangeCell': '#dateRange',
    '#rangeSegCell': '#rangeSeg',
    '#groupToggleCell': '.cx-group-toggle'
};

// Opis zakładki historii dla renderera.
const COMMISSIONS_PANE_CONFIG = {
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
    initMode();
    activatePane('open');
    loadHistoryBadge();
});

// =====================================================================
// Tryb widoku (admin / normalny)
// =====================================================================

/**
 * Odczyt trybu z paska #modeBar (serdec renderuje tu aktywny tryb sesji)
 * i naniesienie go na UI.
 */
function initMode() {
    const $bar = $('#modeBar');
    const mode = $bar.length && $bar.attr('data-mode') === 'admin' ? 'admin' : 'normal';
    applyModeToUi(mode);
}

/**
 * Naniesienie trybu na UI:
 *   • plakietka + tekst (stan wizualny: „wiesz, na co patrzysz"),
 *   • przełącznik (stan aktywnego przycisku),
 *   • filtry odbiorcy — widoczne TYLKO w trybie administratora.
 */
function applyModeToUi(mode) {
    commissionsMode = (mode === 'admin') ? 'admin' : 'normal';

    const $bar = $('#modeBar');
    if (!$bar.length) return;

    $bar.attr('data-mode', commissionsMode);

    const adminMode = commissionsMode === 'admin';

    // Nagłówek zmienia się TYLKO u administratora (on przełącza tryb).
    // Zwykły użytkownik zawsze widzi „Twoje zlecenia" — bez słowa „tryb".
    const isAdminUser = $bar.attr('data-is-admin') !== '0';
    $('#modeBadgeText').text(isAdminUser
        ? (adminMode
            ? ($bar.attr('data-label-admin') || '')
            : ($bar.attr('data-label-normal') || ''))
        : ($bar.attr('data-label-user') || ''));
    $('#modeText').text(adminMode
        ? ($bar.attr('data-text-admin') || '')
        : ($bar.attr('data-text-normal') || ''));
    $('#modeBadge .bi').attr('class', 'bi ' + (adminMode ? 'bi-shield-lock' : 'bi-person-check'));

    $('#modeSeg [data-mode]').each(function () {
        const on = $(this).attr('data-mode') === commissionsMode;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    // Filtr odbiorcy ma sens tylko w trybie administratora.
    $('#workReceiverCell').toggleClass('d-none', !adminMode);
    $('#userCell').toggleClass('d-none', !adminMode);

    if (!adminMode) {
        $('#workReceiver').val([]);
        $('#user').val([]);
        refreshPicker($('#workReceiver, #user'));
    }
}

/**
 * Zmiana trybu: najpierw zapis w sesji (serdec jest źródłem prawdy o
 * zakresie danych), potem przeładowanie list — zakres zmienił się
 * po stronie serwera.
 */
function setCommissionsMode(mode) {
    const target = (mode === 'admin') ? 'admin' : 'normal';
    if (target === commissionsMode) return;

    let url = '';
    try { url = COMPONENTS_PATH + '/Commissions/set-commissions-mode.php'; } catch (err) { url = ''; }
    if (!url) return;

    const $buttons = $('#modeSeg [data-mode]');
    $buttons.prop('disabled', true);

    $.ajax({
        type: 'POST',
        url: url,
        dataType: 'json',
        data: { mode: target }
    })
    .done(function (res) {
        if (!res || !res.success) {
            if (typeof setAlert === 'function') {
                setAlert((res && res.error) || 'Nie udało się zmienić trybu widoku.', 'danger');
            }
            return;
        }
        applyModeToUi(res.mode);
        reloadAfterModeChange();
    })
    .fail(function (xhr) {
        if (typeof setAlert === 'function') {
            const msg = (xhr && xhr.responseJSON && xhr.responseJSON.error)
                || 'Nie udało się zmienić trybu widoku.';
            setAlert(msg, 'danger');
        }
    })
    .always(function () {
        $buttons.prop('disabled', false);
    });
}

/**
 * Po zmianie trybu ładujemy obie zakładki (w „Do wykonania" zmienia się
 * też grupowanie: z nagłówkami odbiorców na płaską listę).
 */
function reloadAfterModeChange() {
    if (window.CommissionsWork) {
        window.CommissionsWork.reload();
    }
    if (commissionsHistoryRenderer) {
        commissionsHistoryRenderer.resetToFirstPage();
        commissionsHistoryRenderer.render();
    }
}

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
    });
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
 *                  (open: active+completed; history: zestaw historii)
 * #showCancelled — zaznaczone ⇔ w zestawie jest 'cancelled'
 * #type          — typ urządzenia historii (w „Do wykonania" pusty:
 *                  tam typ filtruje klient)
 */
function syncLegacyInputs() {
    const states = getPaneStates(commissionsActivePane);

    const $state = $('#state');
    if ($state.length) {
        $state.val(states);
        refreshPicker($state);
    }

    $('#showCancelled').prop('checked', states.indexOf('cancelled') !== -1);

    if (commissionsActivePane === 'history') {
        setHiddenType(commissionsDeviceType === 'all' ? '' : commissionsDeviceType);
    } else {
        setHiddenType('');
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
// Filtry historii — odczyt / domyślne ustawienia
// =====================================================================

/**
 * Domyślny stan filtrów historii: puste filtry, oba statusy włączone,
 * zakres ostatnich 90 dni.
 */
function applyDefaultFilters() {
    commissionsPaneStates.open = COMMISSIONS_PANE_DEFAULT_STATES.open.slice();
    commissionsPaneStates.history = COMMISSIONS_PANE_DEFAULT_STATES.history.slice();

    setDeviceType('all');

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
    const states = getPaneStates('history').slice().sort();
    const defaults = COMMISSIONS_PANE_DEFAULT_STATES.history.slice().sort();

    if (states.length !== defaults.length) return false;
    for (let i = 0; i < states.length; i++) {
        if (states[i] !== defaults[i]) return false;
    }

    if (commissionsDeviceType !== 'all') return false;
    if (String($('#transferFrom').val() || '') !== '') return false;
    if (String($('#transferTo').val() || '') !== '') return false;
    if (($('#user').val() || []).length > 0) return false;
    if (String($('#search').val() || '').trim() !== '') return false;
    if (String($('#list__device').val() || '') !== '') return false;
    if (String($('#laminate').val() || '') !== '') return false;
    if (String($('#version').val() || '') !== '') return false;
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

    $('#clearFilters').toggleClass('d-none', isHistoryDefaultState());
}

/**
 * Kafelek jest włączony ⇔ jego status jest w zestawie statusów zakładki.
 */
function syncTiles(key, states) {
    const config = COMMISSIONS_PANE_CONFIG[key];
    if (!config) return;

    $(config.stats).find('[data-stat]').each(function () {
        const tileState = $(this).attr('data-stat');
        const on = states.indexOf(tileState) !== -1;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });
}

/**
 * Przełączenie kafelka statusu historii.
 *
 * Ostatni włączony kafelek nie może zgasnąć — pusty zestaw statusów
 * oznaczałby „wszystkie statusy". Wyłączenie ostatniego jest ignorowane.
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

    if (key === 'history' && commissionsHistoryRenderer) {
        commissionsHistoryRenderer.resetToFirstPage();
        commissionsHistoryRenderer.render();
    }
}

/**
 * Zmiana filtra historii → od nowa strona 1 + odświeżenie listy.
 */
function filtersChanged() {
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

    applyDeviceDependentCells();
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
function applyDeviceDependentCells() {
    $('#laminateCell').toggleClass('d-none', commissionsDeviceType !== 'smd');
    $('#versionCell').toggleClass('d-none',
        !(commissionsDeviceType === 'tht' || commissionsDeviceType === 'sku'));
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

    applyDeviceDependentCells();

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

    // --- Przełącznik trybu widoku ---------------------------------------
    $('#modeSeg').on('click', '[data-mode]', function () {
        setCommissionsMode($(this).attr('data-mode'));
    });

    // --- Kafelki statusów historii = filtr statusów ---------------------
    $('#historyPane').on('click', '.rx-stat[data-stat]', function (e) {
        e.preventDefault();
        togglePaneState('history', $(this).attr('data-stat'));
    });

    // --- Segment typu urządzenia ----------------------------------------
    $('#typeSeg').on('click', '[data-type]', function () {
        const type = $(this).attr('data-type');
        if (type === commissionsDeviceType) return;
        setDeviceType(type);
        syncLegacyInputs();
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

    // --- Zleceniobiorcy --------------------------------------------------
    $('#user').on('change', function () {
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
    setDeviceType('all');

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#search').val('');
    $('#groupTogether').prop('checked', false);

    refreshPicker($('#transferFrom, #transferTo, #user'));
    filterUsersByWarehouse('');

    // Statusy wracają do domyślnego zestawu historii.
    setPaneStates('history', COMMISSIONS_PANE_DEFAULT_STATES.history);

    applyDefaultDateRange();

    syncLegacyInputs();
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

/**
 * commissions-view-main.js
 *
 * Sterownik filtrów listy zleceń (/commissions).
 *
 * Odpowiada za:
 *   • stan filtrów (kafelki statusów, segment typu urządzenia, magazyny,
 *     zleceniobiorcy, priorytet, wyszukiwarka, zakres dat, grupowanie)
 *   • pilnowanie, żeby ukryte inputy (#type, #state, #showCancelled)
 *     trzymały się reszty filtrów — czytają je commissions-view-cancel.js
 *     i commissions-view-edit.js
 *   • zależne listy urządzeń (urządzenie → laminat → wersja)
 *   • wywoływanie renderera (CommissionsRenderer)
 *
 * Renderowanie listy, paginacji, liczników i podsumowania jest w
 * commissions-view-renderer.js.
 */

// Globalna instancja renderera (commissions-view-edit.js używa
// window.refreshCommissions(), które zamyka właśnie tę instancję).
let commissionsRenderer = null;

// Aktualny typ urządzenia: 'all' | 'sku' | 'tht' | 'smd'.
let commissionsDeviceType = 'all';

// Timer zwłoki dla wyszukiwarki — żeby nie odpytywać serwera
// po każdym naciśnięciu klawisza.
let commissionsSearchTimer = null;

$(document).ready(function () {
    commissionsRenderer = new CommissionsRenderer();
    window.commissionsRenderer = commissionsRenderer;

    // Najpierw dopełnienie ukrytych inputów (#state musi być multiple),
    // dopiero potem inicjalizacja pickerów.
    ensureLegacyInputs();
    initializeBootstrapComponents();
    applyDefaultFilters();
    attachFilterHandlers();
    commissionsRenderer.render();
});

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
 * Aktualny zestaw statusów (źródło prawdy: ukryty #state).
 */
function getStates() {
    const raw = $('#state').val();
    const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    const strings = list.map(String);
    return COMMISSIONS_STATES.filter(function (state) {
        return strings.indexOf(state) !== -1;
    });
}

/**
 * Ustawienie zestawu statusów + synchronizacja #showCancelled
 * (zaznaczone ⇔ w zestawie jest 'cancelled') + odświeżenie kafelków.
 */
function setStates(states) {
    const $state = $('#state');
    if ($state.length) {
        $state.val(states);
        refreshPicker($state);
    }

    $('#showCancelled').prop('checked', states.indexOf('cancelled') !== -1);
    syncTiles(states);
}

// =====================================================================
// Filtry — odczyt / domyślne ustawienia
// =====================================================================

/**
 * Domyślny stan filtrów: tylko status „aktywne" i brak ograniczenia
 * dat (wszystkie daty) — okno 90 dni ukrywałoby starsze aktywne zlecenia.
 */
function applyDefaultFilters() {
    setStates(['active']);

    setDeviceType('all');

    $('#transferFrom').val('');
    $('#transferTo').val('');
    $('#user').val([]);
    $('#priority').val([]);
    $('#search').val('');
    $('#dateFrom').val('');
    $('#dateTo').val('');
    $('#groupTogether').prop('checked', false);

    refreshPicker($('#transferFrom, #transferTo, #user, #priority'));
    filterUsersByWarehouse('');

    syncFilterUi();
}

/**
 * Czy filtry są w stanie domyślnym? (od tego zależy widoczność
 * przycisku „Wyczyść filtry")
 */
function isDefaultState() {
    const states = getStates();
    if (states.length !== 1 || states[0] !== 'active') return false;
    if (commissionsDeviceType !== 'all') return false;
    if (String($('#transferFrom').val() || '') !== '') return false;
    if (String($('#transferTo').val() || '') !== '') return false;
    if (($('#user').val() || []).length > 0) return false;
    if (($('#priority').val() || []).length > 0) return false;
    if (String($('#search').val() || '').trim() !== '') return false;
    // Domyślnie: wszystkie daty (brak ograniczenia).
    if (String($('#dateFrom').val() || '') !== '') return false;
    if (String($('#dateTo').val() || '') !== '') return false;
    if ($('#groupTogether').prop('checked')) return false;
    return true;
}

/**
 * Odświeżenie wizualnego stanu filtrów (kafelki, segmenty, przycisk
 * czyszczenia). Wywoływane po każdej zmianie filtra.
 */
function syncFilterUi() {
    const states = getStates();
    syncTiles(states);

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

    $('#dateRange').toggleClass('is-active', from !== '' || to !== '');
    $('#clearFilters').toggleClass('d-none', isDefaultState());
}

/**
 * Kafelek jest włączony ⇔ jego status jest w zestawie statusów.
 */
function syncTiles(states) {
    $('.rx-stat[data-stat]').each(function () {
        const key = $(this).attr('data-stat');
        const on = states.indexOf(key) !== -1;
        $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });
}

/**
 * Przełączenie kafelka statusu. Jeden kafelek nie może być jedynym
 * włączonym — pusty filtr oznaczałby „wszystkie statusy", co kłóci się
 * z domyślnym widokiem (tylko aktywne). Wyłączenie ostatniego włączonego
 * kafelka jest więc ignorowane.
 */
function toggleState(state) {
    const states = getStates();
    const index = states.indexOf(state);

    if (index !== -1) {
        if (states.length <= 1) return;
        states.splice(index, 1);
    } else {
        states.push(state);
    }

    setStates(states);
    filtersChanged();
}

/**
 * Zmiana filtra → od nowa strona 1 + odświeżenie listy.
 */
function filtersChanged() {
    syncFilterUi();
    if (commissionsRenderer) {
        commissionsRenderer.resetToFirstPage();
        commissionsRenderer.render();
    }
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

    setDeviceFilterCellsVisible(t);

    refreshPicker($('#list__device, #laminate, #version'));
}

/**
 * Widoczność komórek filtra urządzenia.
 *
 * Laminat ma sens tylko dla SMD, wersja tylko dla THT i SKU (w SKU wersja
 * to „n/d" i trafia do zapytania jako wersja NULL — patrz setVersionSingle).
 * Typ „all" oznacza brak wyboru urządzenia, więc chowa obie komórki.
 *
 * Uwaga: samo ukrycie komórki nie usuwa wartości z #laminate / #version —
 * payload nadal je wysyła, więc filtr BOM-u działa tak samo.
 */
function setDeviceFilterCellsVisible(type) {
    const $laminateCell = $('#laminateCell');
    const $versionCell = $('#versionCell');

    if ($laminateCell.length) {
        $laminateCell.toggle(type === 'smd');
    }
    if ($versionCell.length) {
        $versionCell.toggle(type === 'tht' || type === 'sku');
    }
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
    // --- Kafelki statusów = filtr statusów -------------------------------
    $(document).on('click', '.rx-stat[data-stat]', function (e) {
        e.preventDefault();
        toggleState($(this).attr('data-stat'));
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
        applyDefaultFilters();
        filtersChanged();
    });

    // Przycisk w stanie pustym (i w pasku wyników) — ten sam reset.
    // Pomijamy #clearFilters, żeby nie odpalić resetu dwa razy.
    $(document).on('click', '.js-clear-filters', function () {
        if ($(this).is('#clearFilters')) return;
        applyDefaultFilters();
        filtersChanged();
    });

    $(document).on('click', '.js-commissions-retry', function () {
        filtersChanged();
    });

    $('#refreshCommissions').on('click', function () {
        syncFilterUi();
        if (commissionsRenderer) {
            commissionsRenderer.render();
        }
    });
}

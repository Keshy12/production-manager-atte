<?php
/**
 * Zlecenia produkcyjne — /commissions.
 *
 * Wygląd: ten sam język co /purchase/documents i /warehouse. receipts-ui.css
 * to baza (tylko do odczytu), commissions-ui.css dokłada to, co jest tylko
 * tutaj. Kolory typów urządzeń (SKU / THT / SMD): header.css (.dt--*).
 *
 * Ten plik renderuje szkielet obu zakładek. W obu ten sam układ:
 *
 *   1. kafelki typów (Wszystkie / SKU / THT / SMD — kilka naraz, liczniki),
 *   2. pasek filtrów: „Wszystkie komponenty" (główny wybór, „typ:id",
 *      tylko typy z kafelków) + wyszukiwarka obok + reszta filtrów;
 *      wersja / laminat tylko przy jednym wybranym urządzeniu,
 *   3. linijka podsumowania, 4. lista.
 *
 *   „Do wykonania" (#openPane) — JS (commissions-work.js) pobiera z serwera
 *   otwarte zlecenia dla WSZYSTKICH filtrów naraz (`device_types[]`,
 *   `devices[]`, `receivers[]`, `priorities[]`, `search_words[]`; liczniki
 *   kafelków z `type_counts`, a listy opcji pickerów z `device_options` /
 *   `receiver_options` / `priority_options`). Po stronie przeglądarki
 *   zostaje wyłącznie filtr wersji. Lista = wiersze urządzeń (szablony w
 *   commissions-work-templates.php); admin widzi je pogrupowane wg odbiorcy,
 *   zwykły użytkownik — bez odbiorcy.
 *
 *   „Historia" (#historyPane) — filtry po stronie serwera, kafelki statusu
 *   (Cała historia / Zwrócone / Anulowane) obok kafelków typów, podsumowanie
 *   z górnym pagerem w jednej linii, pełny pager na dole (rx-pager),
 *   wiersze z commissions-row-template.php. Identyfikatory czytane przez
 *   commissions-view-cancel.js i -edit.js zostają (#type, #list__device,
 *   #laminate, #version, #user, #state, #showCancelled, #transferFrom,
 *   #transferTo, #priority, #groupTogether).
 *
 * Zakres widoczności dla użytkownika niebędącego adminem ustala backend
 * (get-commissions.php).
 */
use Atte\DB\MsaDB;
use Atte\Utils\ComponentRenderer\SelectRenderer;

$list__state = [
    'active' => 'Aktywne',
    'completed' => 'Ukończone',
    'returned' => 'Zwrócone',
    'cancelled' => 'Anulowane'
];

$list__priority = [
    'critical' => 'Krytyczny',
    'urgent' => 'Pilny',
    'standard' => 'Standardowy',
    'none' => 'Brak'
];

include('modals.php');
include('commissions-card-template.php');
include('commissions-row-template.php');
include('commissions-work-templates.php');

$MsaDB = MsaDB::getInstance();

$selectRenderer = new SelectRenderer($MsaDB);

$users_name = $MsaDB -> readIdName('user', 'user_id', 'name');
$users_surname = $MsaDB -> readIdName('user', 'user_id', 'surname');
$users_submag = $MsaDB -> readIdName('user', 'user_id', 'sub_magazine_id');
$currentUser = isset($_SESSION['user_id']) ? $_SESSION['user_id'] : "";
$isAdmin = isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;

// Tryb widoku zleceń: 'admin' (wszystkie zlecenia) | 'normal' (tylko własne).
// Tryb trzyma sesja (Atte\Utils\ViewMode) i dotyczy CAŁEJ aplikacji —
// wspólny pasek trybu renderuje layout, a przełącznik jest w nim.
$viewMode = \Atte\Utils\ViewMode::effectiveMode();

$submagazine_list = $MsaDB -> readIdName("magazine__list", "sub_magazine_id", "sub_magazine_name", "ORDER BY type_id ASC");

$baseUrl = 'http://' . BASEURL;

// Typy urządzeń w zleceniach (bez Parts — zleceń na Parts nie ma).
$deviceTypeLabels = ['sku' => 'SKU', 'tht' => 'THT', 'smd' => 'SMD'];

/**
 * Grupa „Typ urządzenia": podpis, plakietka stanu filtra, przycisk
 * „Wyczyść filtr" i kafelki (SKU / THT / SMD — bez kafelka „Wszystkie").
 * Pusty wybór = bez filtra (widać wszystkie typy). Liczniki, plakietkę
 * i przycisk wypełnia JS (commissionsSyncTypeCards).
 * Kolor kafelka: klasa .dt--<typ> z header.css.
 */
$renderTypeCards = static function (string $id) use ($deviceTypeLabels): void {
    ?>
    <div class="rx-stat-group-head">
        <span class="rx-stat-group-label">Typ urządzenia</span>
        <span class="rx-stat-group-hint" id="<?= $id ?>Hint">Zaznacz typ, aby przefiltrować listę. Bez zaznaczenia widać wszystkie typy.</span>
        <span class="cx-type-state-wrap">
            <span class="cx-type-state" data-type-state role="status">Filtr: brak</span>
            <button type="button" class="cx-type-clear" data-type-clear title="Wyczyść filtr typu urządzenia" hidden>
                <i class="bi bi-x-lg" aria-hidden="true"></i>Wyczyść filtr
            </button>
        </span>
    </div>
    <div class="rx-stats cx-filter-cards cx-type-cards" id="<?= $id ?>" role="group" aria-label="Filtr typu urządzenia" aria-describedby="<?= $id ?>Hint">
        <?php foreach ($deviceTypeLabels as $typeKey => $typeLabel): ?>
            <button type="button" class="rx-stat cx-filter-card cx-type-card dt--<?= $typeKey ?>" data-type="<?= $typeKey ?>" aria-pressed="false"
                    title="Pokaż lub ukryj zlecenia <?= $typeLabel ?>">
                <span class="rx-stat-value" data-type-count>–</span>
                <span class="rx-stat-label"><span class="dt-dot" aria-hidden="true"></span><?= $typeLabel ?></span>
            </button>
        <?php endforeach; ?>
    </div>
    <?php
};
?>

<link rel="stylesheet" href="<?= asset('public_html/components/purchases/receipts/receipts-ui.css') ?>">
<link rel="stylesheet" href="<?= asset('public_html/components/Commissions/commissions-ui.css') ?>">

<!-- Źródła danych dla wyboru komponentów (czyta je JS: opcje wybranych
     typów trafiają do #workComponents / #histComponents jako „typ:id"). -->
<select id="list__sku" hidden>
    <?= $selectRenderer -> renderSKUBomSelect() ?>
</select>
<select id="list__tht" hidden>
    <?= $selectRenderer -> renderTHTBomSelect() ?>
</select>
<select id="list__smd" hidden>
    <?= $selectRenderer -> renderSMDBomSelect() ?>
</select>

<div class="rx-page cx-page" id="commissionsView">

    <!-- ===== Nagłówek strony ===== -->
    <header class="rx-head">
        <div class="rx-head-main">
            <div class="rx-eyebrow"><i class="bi bi-clipboard-check"></i> Zlecenia produkcyjne</div>
            <h1 class="rx-title">Zlecenia</h1>
            <p class="rx-lead">
                Zlecenia produkcyjne SKU, THT i SMD — domyślnie tylko aktywne.
            </p>
        </div>
        <div class="cx-head-links">
            <a class="btn btn-sm rx-btn-quiet" href="<?= htmlspecialchars($baseUrl . '/production/tht', ENT_QUOTES) ?>">
                <i class="bi bi-cpu"></i> Produkcja THT
            </a>
            <a class="btn btn-sm rx-btn-quiet" href="<?= htmlspecialchars($baseUrl . '/production/smd', ENT_QUOTES) ?>">
                <i class="bi bi-motherboard"></i> Produkcja SMD
            </a>
            <a class="btn btn-sm rx-btn-quiet" href="<?= htmlspecialchars($baseUrl . '/transfer', ENT_QUOTES) ?>">
                <i class="bi bi-arrow-left-right"></i> Transfer
            </a>
        </div>
    </header>

    <!-- Alerty: #ajaxResult pisze JS stron, #alertContainer — globalne setAlert() -->
    <div id="ajaxResult" class="cx-ajax-result" aria-live="polite"></div>
    <div id="alertContainer" class="rx-alerts"></div>

    <!-- ===== Zakładki ===== -->
    <ul class="nav rx-tabs" id="commissionsTabs" role="tablist">
        <li class="nav-item">
            <a class="nav-link active" id="openTabLink" data-toggle="tab" href="#openPane"
               role="tab" aria-controls="openPane" aria-selected="true">
                <i class="bi bi-inbox"></i> Do wykonania
                <span class="rx-count" id="openCountBadge">…</span>
            </a>
        </li>
        <li class="nav-item">
            <a class="nav-link" id="historyTabLink" data-toggle="tab" href="#historyPane"
               role="tab" aria-controls="historyPane" aria-selected="false">
                <i class="bi bi-clock-history"></i> Historia
                <span class="rx-count" id="historyCountBadge">…</span>
            </a>
        </li>
    </ul>

    <!-- Pola zgodności wstecznej (czytane przez commissions-view-cancel.js
         i -edit.js) — NIE są widocznym UI. Ustawia je commissions-view-main.js
         na podstawie kafelków i wyboru komponentów. -->
    <div class="d-none" aria-hidden="true">
        <select id="type" hidden>
            <option value=""></option>
            <option value="sku">SKU</option>
            <option value="tht">THT</option>
            <option value="smd">SMD</option>
        </select>
        <!-- Id jedynego wybranego urządzenia w historii (pusty przy 0 lub >1). -->
        <select id="list__device" hidden></select>
        <select id="state" multiple hidden>
            <?= $selectRenderer -> renderArraySelect($list__state) ?>
        </select>
        <input type="checkbox" id="showCancelled" hidden>

        <!-- #transferFrom / #transferTo / #priority czytają inne skrypty
             (cancel/edit) — zostają w DOM, ale nie są filtrami historii. -->
        <div class="rx-tool" id="fromCell">
            <select id="transferFrom" class="selectpicker" data-live-search="true"
                    data-title="Z magazynu" data-style="rx-picker-btn" aria-label="Z magazynu"
                    data-width="100%" data-container="#fromCell">
                <?= $selectRenderer -> renderArraySelect($submagazine_list) ?>
            </select>
        </div>
        <div class="rx-tool" id="toCell">
            <select id="transferTo" class="selectpicker" data-live-search="true"
                    data-title="Do magazynu" data-style="rx-picker-btn" aria-label="Do magazynu"
                    data-width="100%" data-container="#toCell">
                <?= $selectRenderer -> renderArraySelect($submagazine_list) ?>
            </select>
        </div>
        <div class="rx-tool" id="priorityCell">
            <select id="priority" class="selectpicker" multiple
                    data-actions-box="true" data-selected-text-format="count > 1"
                    data-title="Priorytet" data-style="rx-picker-btn" aria-label="Priorytet"
                    data-width="100%" data-container="#priorityCell">
                <?= $selectRenderer -> renderArraySelect($list__priority) ?>
            </select>
        </div>
    </div>

    <div class="tab-content">

        <!-- ===== Zakładka: Do wykonania ===== -->
        <!-- Wszystkie filtry poza wersją są po stronie serwera — każda zmiana
             to nowe zapytanie (commissions-work.js). Bez paginacji i zakresu
             dat. Wiersze urządzeń: commissions-work-templates.php. -->
        <div class="tab-pane fade show active" id="openPane" role="tabpanel" aria-labelledby="openTabLink">

            <div class="rx-stat-groups cx-stat-groups" id="workHeader">
                <div class="rx-stat-group cx-stat-group--types">
                    <?php $renderTypeCards('workTypeCards'); ?>
                </div>
            </div>

            <!-- AGENTS.md: data-width="100%" + data-container na komórce + min-width: 0 (.rx-tool) -->
            <div class="rx-toolbar cx-toolbar cx-work-toolbar" role="search" aria-label="Filtry zleceń do wykonania">
                <div class="rx-tool cx-tool--components" id="workComponentCell">
                    <select id="workComponents" class="selectpicker" multiple
                            data-live-search="true" data-live-search-placeholder="Szukaj urządzenia"
                            data-none-results-text="Brak urządzeń dla „{0}”"
                            data-actions-box="true" data-selected-text-format="count > 2"
                            data-title="Wszystkie komponenty" data-style="rx-picker-btn"
                            aria-label="Komponenty (urządzenia)"
                            data-width="100%" data-container="#workComponentCell"></select>
                </div>

                <div class="rx-search cx-search--secondary">
                    <i class="bi bi-search" aria-hidden="true"></i>
                    <input type="search" id="workSearch" class="form-control form-control-sm"
                           placeholder="Szukaj w nazwie i opisie"
                           aria-label="Szukaj urządzenia po nazwie lub opisie" autocomplete="off">
                </div>

                <!-- Wersja — tylko przy jednym wybranym urządzeniu z co najmniej dwiema wersjami. -->
                <div class="rx-tool cx-tool--small d-none" id="workVersionCell">
                    <select id="workVersion" class="selectpicker" data-title="Wersja" data-style="rx-picker-btn"
                            aria-label="Wersja" data-width="100%" data-container="#workVersionCell"></select>
                </div>

                <?php if ($isAdmin): ?>
                    <!-- Filtr odbiorcy — tylko w trybie administratora. -->
                    <div class="rx-tool cx-tool--receiver<?= $viewMode === 'admin' ? '' : ' d-none' ?>" id="workReceiverCell">
                        <select id="workReceiver" class="selectpicker" multiple data-live-search="true"
                                data-none-results-text="Brak wyników dla „{0}”"
                                data-actions-box="true" data-selected-text-format="count > 1"
                                data-title="Odbiorca" data-style="rx-picker-btn" aria-label="Odbiorca"
                                data-width="100%" data-container="#workReceiverCell"></select>
                    </div>
                <?php endif; ?>

                <div class="rx-tool cx-tool--priority" id="workPriorityCell">
                    <select id="workPriority" class="selectpicker" multiple
                            data-actions-box="true" data-selected-text-format="count > 1"
                            data-title="Priorytet" data-style="rx-picker-btn" aria-label="Priorytet"
                            data-width="100%" data-container="#workPriorityCell">
                        <?= $selectRenderer -> renderArraySelect($list__priority) ?>
                    </select>
                </div>

                <div class="rx-toolbar-end">
                    <button type="button" id="workExpandAll" class="btn btn-sm rx-btn-quiet"
                            title="Rozwija lub zwija zlecenia wszystkich urządzeń">Rozwiń wszystkie</button>
                    <button type="button" id="workRefresh" class="btn btn-sm rx-btn-quiet" title="Wczytaj listę ponownie">
                        <i class="bi bi-arrow-clockwise rx-spin-icon"></i>
                        <span class="d-none d-sm-inline">Odśwież</span>
                    </button>
                </div>
            </div>

            <div class="rx-filterbar cx-filterbar cx-work-summary">
                <div class="cx-summary">
                    <span id="workSummary" aria-live="polite">Wczytywanie zleceń…</span>
                    <button type="button" class="rx-link-btn d-none" id="workClear">
                        <i class="bi bi-x-circle"></i> Wyczyść filtry
                    </button>
                </div>
            </div>

            <div class="rx-panel cx-panel cx-work-panel" id="workPanel">
                <div id="workStatus" aria-live="polite"></div>
                <div id="workList" class="cx-list cx-work-list"></div>
            </div>
        </div>

        <!-- ===== Zakładka: Historia ===== -->
        <div class="tab-pane fade" id="historyPane" role="tabpanel" aria-labelledby="historyTabLink">

            <!-- Kafelki: typ urządzenia | status. Typy: kilka naraz, pusty wybór
                 = bez filtra, „Wyczyść filtr" w nagłówku grupy. Statusy: kilka
                 naraz, pusty wybór = bez filtra statusu (wszystkie statusy),
                 kafelek „Cała historia" czyści wybór. -->
            <div class="rx-stat-groups cx-stat-groups" id="histHeader">
                <div class="rx-stat-group cx-stat-group--types">
                    <?php $renderTypeCards('histTypeCards'); ?>
                </div>

                <div class="rx-stat-group cx-stat-group--status">
                    <div class="rx-stat-group-head">
                        <span class="rx-stat-group-label">Status</span>
                        <span class="rx-stat-group-hint">Kliknij status, aby zawęzić listę.</span>
                    </div>
                    <div class="rx-stats cx-filter-cards cx-status-cards" id="histStats" role="group" aria-label="Historia zleceń według statusu">
                        <button type="button" class="rx-stat cx-filter-card cx-status-card cx-status-card--all is-active" data-stat="all" aria-pressed="true"
                                title="Wszystkie statusy">
                            <span class="rx-stat-value" data-stat-value>–</span>
                            <span class="rx-stat-label">Cała historia</span>
                        </button>
                        <button type="button" class="rx-stat cx-filter-card cx-status-card cx-status-card--returned" data-stat="returned" aria-pressed="false"
                                title="Zlecenia zwrócone zleceniodawcy">
                            <span class="rx-stat-value" data-stat-value>–</span>
                            <span class="rx-stat-label"><span class="cx-status-dot" aria-hidden="true"></span>Zwrócone</span>
                        </button>
                        <button type="button" class="rx-stat cx-filter-card cx-status-card cx-status-card--cancelled" data-stat="cancelled" aria-pressed="false"
                                title="Zlecenia anulowane">
                            <span class="rx-stat-value" data-stat-value>–</span>
                            <span class="rx-stat-label"><span class="cx-status-dot" aria-hidden="true"></span>Anulowane</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Pasek filtrów historii (po stronie serwera).
                 Wiersz 1: co — komponenty (główny wybór), wyszukiwarka,
                 laminat / wersja (tylko przy jednym urządzeniu), odbiorca.
                 Wiersz 2: kiedy — zakres dat, szybkie zakresy, grupowanie. -->
            <div class="rx-toolbar cx-toolbar cx-toolbar--main" role="search" aria-label="Filtry historii zleceń">
                <!-- AGENTS.md: data-width="100%" + data-container na komórce + min-width: 0 -->
                <div class="rx-tool cx-tool--components" id="histComponentCell">
                    <select id="histComponents" class="selectpicker" multiple
                            data-live-search="true" data-live-search-placeholder="Szukaj urządzenia"
                            data-none-results-text="Brak urządzeń dla „{0}”"
                            data-actions-box="true" data-selected-text-format="count > 2"
                            data-title="Wszystkie komponenty" data-style="rx-picker-btn"
                            aria-label="Komponenty (urządzenia)"
                            data-width="100%" data-container="#histComponentCell"></select>
                </div>

                <div class="rx-search cx-search--secondary" id="searchCell">
                    <i class="bi bi-search" aria-hidden="true"></i>
                    <input type="search" id="search" class="form-control form-control-sm"
                           placeholder="Urządzenie lub nr zlecenia"
                           aria-label="Urządzenie lub numer zlecenia" autocomplete="off">
                </div>

                <!-- Laminat (SMD) i wersja — tylko przy jednym wybranym urządzeniu
                     i tylko, gdy jest z czego wybierać. -->
                <div class="rx-tool cx-tool--small d-none" id="laminateCell">
                    <select id="laminate" class="selectpicker" data-title="Laminat" data-style="rx-picker-btn"
                            aria-label="Laminat" data-width="100%" data-container="#laminateCell"></select>
                </div>

                <div class="rx-tool cx-tool--small d-none" id="versionCell">
                    <select id="version" class="selectpicker" data-title="Wersja" data-style="rx-picker-btn"
                            aria-label="Wersja" data-width="100%" data-container="#versionCell"></select>
                </div>

                <!-- Odbiorca — widoczny TYLKO w trybie administratora
                     (JS przełącza #userCell przy zmianie trybu). Element zostaje
                     w DOM, bo czytają go commissions-view-cancel.js i -edit.js. -->
                <div class="rx-tool cx-tool--receiver<?= $viewMode === 'admin' ? '' : ' d-none' ?>" id="userCell">
                    <select id="user" class="selectpicker" multiple data-live-search="true"
                            data-none-results-text="Brak wyników dla „{0}”"
                            data-actions-box="true" data-selected-text-format="count > 1"
                            data-title="Zlecono dla" data-style="rx-picker-btn" aria-label="Zlecono dla"
                            data-hide-disabled="true" data-width="100%" data-container="#userCell">
                        <?php foreach($users_name as $id => $name) {
                            $surname = $users_surname[$id];
                            $submag = $users_submag[$id];
                            echo "<option data-submag-id=\"$submag\" value=\"$id\">".$name." ".$surname."</option>";
                        }  ?>
                    </select>
                </div>

                <div class="rx-toolbar-end">
                    <button type="button" id="refreshCommissions" class="btn btn-sm rx-btn-quiet" title="Wczytaj listę ponownie">
                        <i class="bi bi-arrow-clockwise rx-spin-icon"></i>
                        <span class="d-none d-sm-inline">Odśwież</span>
                    </button>
                </div>
            </div>

            <div class="rx-toolbar cx-toolbar cx-toolbar--sub" aria-label="Okres i grupowanie">
                <span class="cx-toolbar-label">Utworzone</span>

                <div class="cx-cell" id="dateRangeCell">
                    <div class="rx-daterange" id="dateRange" title="Data utworzenia zlecenia">
                        <i class="bi bi-calendar3" aria-hidden="true"></i>
                        <input type="date" id="dateFrom" aria-label="Utworzone od">
                        <span class="rx-daterange-sep">–</span>
                        <input type="date" id="dateTo" aria-label="Utworzone do">
                    </div>
                </div>

                <div class="cx-cell" id="rangeSegCell">
                    <div class="rx-seg" role="group" aria-label="Szybki zakres dat" id="rangeSeg">
                        <button type="button" data-range="30" aria-pressed="false">30 dni</button>
                        <button type="button" data-range="90" aria-pressed="false">90 dni</button>
                        <button type="button" data-range="365" aria-pressed="false">Rok</button>
                        <button type="button" data-range="all" class="is-active" aria-pressed="true">Wszystkie daty</button>
                    </div>
                </div>

                <div class="rx-toolbar-end">
                    <div class="cx-cell" id="groupToggleCell">
                        <div class="custom-control custom-switch cx-group-toggle"
                             title="Łączy identyczne zlecenia w jeden wiersz">
                            <input type="checkbox" class="custom-control-input" id="groupTogether">
                            <label class="custom-control-label" for="groupTogether">Grupuj identyczne</label>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Podsumowanie + „Wyczyść filtry" po lewej, kompaktowy pager po prawej. -->
            <div class="rx-filterbar cx-filterbar cx-hist-filterbar">
                <div class="cx-summary">
                    <span id="histSummary" aria-live="polite">Wczytywanie historii…</span>
                    <button type="button" class="rx-link-btn d-none" id="clearFilters">
                        <i class="bi bi-x-circle"></i> Wyczyść filtry
                    </button>
                </div>
                <div id="histPaginationTop" class="cx-pager-top"></div>
            </div>

            <div class="rx-panel cx-panel" id="histPanel">
                <div id="histStatus" aria-live="polite"></div>
                <div id="histList" class="cx-list cx-list--rows"></div>
            </div>

            <div id="histPaginationBottom" class="cx-pager-bottom"></div>
        </div>
    </div>
</div>

<script src="<?= asset('public_html/components/Commissions/commissions-view-renderer.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-work.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-main.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-cancel.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-edit.js') ?>"></script>

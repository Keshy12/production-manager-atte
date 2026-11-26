<?php
/**
 * Zlecenia produkcyjne — /commissions.
 *
 * Wygląd: ten sam język co /purchase/documents. receipts-ui.css to baza
 * (tylko do odczytu), commissions-ui.css dokłada to, co jest tylko tutaj
 * (grupa kafelków statusu, siatka kart, uwaga o zakresie widoczności).
 *
 * Ten plik renderuje szkielet obu zakładek:
 *
 *   „Do wykonania" (#openPane) — własny, lekki pasek filtrów (#work*),
 *   linijka podsumowania i panel #workList. JS (commissions-work.js)
 *   wczytuje wszystkie otwarte zlecenia raz i filtruje je po stronie
 *   przeglądarki. Lista = wiersze urządzeń (szablony w
 *   commissions-work-templates.php); admin widzi je pogrupowane wg
 *   odbiorcy, zwykły użytkownik — bez odbiorcy.
 *
 *   „Historia" (#historyPane) — pełny pasek filtrów po stronie serwera
 *   (ids bez zmian: czytają je też commissions-view-cancel.js i
 *   commissions-view-edit.js), kafelki statusu, paginacja, wiersze
 *   z commissions-row-template.php.
 *
 * Zakres widoczności dla użytkownika niebędącego adminem ustala backend
 * (get-commissions.php).
 */
use Atte\DB\MsaDB;
use Atte\Utils\ComponentRenderer\SelectRenderer;
use Atte\Utils\ComponentRenderer\PaginationRenderer;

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
// Admin przełącza tryb przełącznikiem w pasku trybu poniżej; zwykły
// użytkownik ZAWSZE ma tryb normalny. Tryb trzyma sesja (patrz
// set-commissions-mode.php), więc to serdec decyduje o zakresie danych.
$viewMode = ($isAdmin && (($_SESSION['commissions_mode'] ?? 'admin') === 'admin'))
    ? 'admin'
    : 'normal';

$submagazine_list = $MsaDB -> readIdName("magazine__list", "sub_magazine_id", "sub_magazine_name", "ORDER BY type_id ASC");

$baseUrl = 'http://' . BASEURL;

$currentPage = 1;
$totalItems = 0;
$itemsPerPage = 20;

$paginationRenderer = new PaginationRenderer($currentPage, $totalItems, $itemsPerPage, [
    'useAjax' => true,
    'size' => 'sm',
    'maxVisiblePages' => 5,
    'showFirstLast' => true,
    'showItemsInfo' => true,
    'showPageSelect' => true,
    'buttonClass' => 'btn-outline-primary',
    'activeButtonClass' => 'btn-primary'
]);

?>

<link rel="stylesheet" href="<?= asset('public_html/components/purchases/receipts/receipts-ui.css') ?>">
<link rel="stylesheet" href="<?= asset('public_html/components/Commissions/commissions-ui.css') ?>">

<!-- Źródła danych dla wyboru urządzenia (czyta je JS) -->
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

    <!-- ===== Tryb widoku — dotyczy OBU zakładek =====
         Wspólny pasek nad zakładkami: widać, czy patrzysz na zlecenia
         wszystkich osób, czy tylko na własne. Admin przełącza tryb
         (przełącznik po prawej); zwykły użytkownik zawsze ma tryb
         normalny i nie widzi przełącznika. -->
    <div class="cx-mode" id="modeBar" data-mode="<?= $viewMode ?>"
         data-is-admin="<?= $isAdmin ? '1' : '0' ?>"
         data-label-admin="Tryb administratora"
         data-text-admin="Widzisz zlecenia wszystkich osób — w obu zakładkach."
         data-label-normal="Tryb normalny"
         data-text-normal="Widzisz tylko zlecenia utworzone przez siebie lub zlecone dla Ciebie."
         data-label-user="Twoje zlecenia">
        <span class="cx-mode-badge">
            <i class="bi <?= $viewMode === 'admin' ? 'bi-shield-lock' : 'bi-person-check' ?>" aria-hidden="true"></i>
            <span id="modeBadgeText">
                <?= $viewMode === 'admin' ? 'Tryb administratora' : ($isAdmin ? 'Tryb normalny' : 'Twoje zlecenia') ?>
            </span>
        </span>
        <span class="cx-mode-text" id="modeText">
            <?= $viewMode === 'admin'
                ? 'Widzisz zlecenia wszystkich osób — w obu zakładkach.'
                : 'Widzisz tylko zlecenia utworzone przez siebie lub zlecone dla Ciebie.' ?>
        </span>
        <?php if ($isAdmin): ?>
            <div class="rx-seg cx-mode-seg" role="group" aria-label="Tryb widoku zleceń" id="modeSeg">
                <button type="button" data-mode="admin"
                        class="<?= $viewMode === 'admin' ? 'is-active' : '' ?>"
                        aria-pressed="<?= $viewMode === 'admin' ? 'true' : 'false' ?>">Administrator</button>
                <button type="button" data-mode="normal"
                        class="<?= $viewMode === 'normal' ? 'is-active' : '' ?>"
                        aria-pressed="<?= $viewMode === 'normal' ? 'true' : 'false' ?>">Normalny</button>
            </div>
        <?php endif; ?>
    </div>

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

    <!-- Pola zgodności wstecznej (czytane przez inne skrypty) — NIE są widocznym UI.
         Typ i status ustawiają teraz segment typu i kafelki statusu. -->
    <div class="d-none" aria-hidden="true">
        <select id="type" hidden>
            <option value=""></option>
            <option value="sku">SKU</option>
            <option value="tht">THT</option>
            <option value="smd">SMD</option>
        </select>
        <select id="state" multiple hidden>
            <?= $selectRenderer -> renderArraySelect($list__state) ?>
        </select>
        <input type="checkbox" id="showCancelled" hidden>
    </div>

    <div class="tab-content">

        <!-- ===== Zakładka: Do wykonania ===== -->
        <!-- Wszystkie otwarte zlecenia wczytane raz; filtry działają od razu
             w przeglądarce (commissions-work.js). Bez kafelków, paginacji
             i zakresu dat. Wiersze urządzeń: commissions-work-templates.php. -->
        <div class="tab-pane fade show active" id="openPane" role="tabpanel" aria-labelledby="openTabLink">

            <div class="rx-toolbar cx-work-toolbar" role="search" aria-label="Filtry zleceń do wykonania">
                <div class="rx-search cx-work-search">
                    <i class="bi bi-search" aria-hidden="true"></i>
                    <input type="search" id="workSearch" class="form-control form-control-sm"
                           placeholder="Wpisz urządzenie, które wyprodukowałeś…"
                           aria-label="Szukaj urządzenia po nazwie lub opisie" autocomplete="off">
                </div>

                <div class="rx-seg" role="group" aria-label="Typ urządzenia" id="workTypeSeg">
                    <button type="button" data-type="all" class="is-active" aria-pressed="true">Wszystkie</button>
                    <button type="button" data-type="sku" aria-pressed="false">SKU</button>
                    <button type="button" data-type="tht" aria-pressed="false">THT</button>
                    <button type="button" data-type="smd" aria-pressed="false">SMD</button>
                </div>

                <!-- AGENTS.md: data-width="100%" + data-container na komórce + min-width: 0 (.rx-tool) -->
                <?php if ($isAdmin): ?>
                    <!-- Filtr odbiorcy — tylko w trybie administratora. -->
                    <div class="rx-tool<?= $viewMode === 'admin' ? '' : ' d-none' ?>" id="workReceiverCell">
                        <select id="workReceiver" class="selectpicker" multiple data-live-search="true"
                                data-actions-box="true" data-selected-text-format="count > 1"
                                data-title="Odbiorca" data-style="rx-picker-btn" aria-label="Odbiorca"
                                data-width="100%" data-container="#workReceiverCell"></select>
                    </div>
                <?php endif; ?>

                <div class="rx-tool" id="workPriorityCell">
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

            <div class="rx-filterbar cx-work-summary">
                <span id="workSummary" aria-live="polite">Wczytywanie zleceń…</span>
                <button type="button" class="rx-link-btn d-none" id="workClear">
                    <i class="bi bi-x-circle"></i> Wyczyść filtry
                </button>
            </div>

            <div class="rx-panel cx-panel cx-work-panel" id="workPanel">
                <div id="workStatus" aria-live="polite"></div>
                <div id="workList" class="cx-list cx-work-list"></div>
            </div>
        </div>

        <!-- ===== Zakładka: Historia ===== -->
        <div class="tab-pane fade" id="historyPane" role="tabpanel" aria-labelledby="historyTabLink">

            <!-- Pasek filtrów historii — DWA POZIOMY (po stronie serwera).
                 Poziom 1: to, czego używa się na co dzień — wyszukiwarka,
                 typ urządzenia, zakres dat.
                 Poziom 2: filtry precyzyjne — urządzenie, laminat/wersja,
                 odbiorca (tylko w trybie administratora).
                 Identyfikatory bez zmian — czytają je commissions-view-main.js,
                 -cancel.js i -edit.js. -->
            <div class="rx-toolbar cx-toolbar cx-toolbar--main" role="search" aria-label="Filtry historii zleceń">
                <div class="cx-cell cx-cell--search" id="searchCell">
                    <div class="rx-search">
                        <i class="bi bi-search" aria-hidden="true"></i>
                        <input type="search" id="search" class="form-control form-control-sm"
                               placeholder="Urządzenie lub nr zlecenia"
                               aria-label="Urządzenie lub numer zlecenia" autocomplete="off">
                    </div>
                </div>

                <div class="cx-cell" id="typeSegCell">
                    <div class="rx-seg" role="group" aria-label="Typ zlecenia" id="typeSeg">
                        <button type="button" data-type="all" class="is-active" aria-pressed="true">Wszystkie</button>
                        <button type="button" data-type="sku" aria-pressed="false">SKU</button>
                        <button type="button" data-type="tht" aria-pressed="false">THT</button>
                        <button type="button" data-type="smd" aria-pressed="false">SMD</button>
                    </div>
                </div>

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
                    <button type="button" id="refreshCommissions" class="btn btn-sm rx-btn-quiet" title="Wczytaj listę ponownie">
                        <i class="bi bi-arrow-clockwise rx-spin-icon"></i>
                        <span class="d-none d-sm-inline">Odśwież</span>
                    </button>
                </div>
            </div>

            <!-- Poziom 2: filtry precyzyjne. -->
            <div class="rx-toolbar cx-toolbar cx-toolbar--sub" role="search" aria-label="Filtry szczegółowe historii">
                <span class="cx-toolbar-label">Precyzyjne filtry</span>

                <!-- AGENTS.md: data-width="100%" + data-container na komórce + min-width: 0 -->
                <div class="rx-tool cx-tool--device" id="deviceCell">
                    <select id="list__device" class="selectpicker" data-live-search="true"
                            data-title="Urządzenie" data-style="rx-picker-btn" aria-label="Urządzenie"
                            data-width="100%" data-container="#deviceCell" disabled></select>
                </div>

                <div class="rx-tool cx-tool--small" id="laminateCell">
                    <select id="laminate" class="selectpicker" data-title="Laminat" data-style="rx-picker-btn"
                            aria-label="Laminat" data-width="100%" data-container="#laminateCell" disabled></select>
                </div>

                <div class="rx-tool cx-tool--small" id="versionCell">
                    <select id="version" class="selectpicker" data-title="Wersja" data-style="rx-picker-btn"
                            aria-label="Wersja" data-width="100%" data-container="#versionCell" disabled></select>
                </div>

                <!-- Odbiorca — widoczny TYLKO w trybie administratora
                     (JS przełącza #userCell przy zmianie trybu). W trybie
                     normalnym zlecenia i tak są ograniczone do własnych, więc
                     filtr odbiorcy niczego by nie zawęził. Element zostaje
                     w DOM, bo czytają go commissions-view-cancel.js
                     i -edit.js. -->
                <div class="rx-tool cx-tool--receiver<?= $viewMode === 'admin' ? '' : ' d-none' ?>" id="userCell">
                    <select id="user" class="selectpicker" multiple data-live-search="true"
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

                <!-- Powierzchnia zgodności: #transferFrom / #transferTo / #priority czytają inne
                     skrypty (cancel/edit), więc zostają w DOM — ale są zawsze ukryte. -->
                <div class="rx-tool d-none" id="fromCell">
                    <select id="transferFrom" class="selectpicker" data-live-search="true"
                            data-title="Z magazynu" data-style="rx-picker-btn" aria-label="Z magazynu"
                            data-width="100%" data-container="#fromCell">
                        <?= $selectRenderer -> renderArraySelect($submagazine_list) ?>
                    </select>
                </div>

                <div class="rx-tool d-none" id="toCell">
                    <select id="transferTo" class="selectpicker" data-live-search="true"
                            data-title="Do magazynu" data-style="rx-picker-btn" aria-label="Do magazynu"
                            data-width="100%" data-container="#toCell">
                        <?= $selectRenderer -> renderArraySelect($submagazine_list) ?>
                    </select>
                </div>

                <div class="rx-tool d-none" id="priorityCell">
                    <select id="priority" class="selectpicker" multiple
                            data-actions-box="true" data-selected-text-format="count > 1"
                            data-title="Priorytet" data-style="rx-picker-btn" aria-label="Priorytet"
                            data-width="100%" data-container="#priorityCell">
                        <?= $selectRenderer -> renderArraySelect($list__priority) ?>
                    </select>
                </div>
            </div>

            <div class="cx-clear-row">
                <button type="button" class="rx-link-btn d-none" id="clearFilters">
                    <i class="bi bi-x-circle"></i> Wyczyść filtry
                </button>
            </div>

            <div class="rx-stats cx-stats" id="histStats" role="group" aria-label="Historia zleceń według statusu">
                <button type="button" class="rx-stat cx-stat--returned" data-stat="returned" aria-pressed="false"
                        title="Zwrócone — zlecenia zwrócone zleceniodawcy">
                    <span class="rx-stat-value" data-stat-value>–</span>
                    <span class="cx-stat-foot"><span class="rx-stat-label">Zwrócone</span></span>
                </button>
                <button type="button" class="rx-stat cx-stat--cancelled" data-stat="cancelled" aria-pressed="false"
                        title="Anulowane — zlecenia anulowane">
                    <span class="rx-stat-value" data-stat-value>–</span>
                    <span class="cx-stat-foot"><span class="rx-stat-label">Anulowane</span></span>
                </button>
            </div>

            <div class="rx-filterbar cx-filterbar">
                <div class="cx-summary"><span id="histSummary">Wczytywanie historii…</span></div>
                <div id="histPaginationTop"></div>
            </div>

            <div class="rx-panel cx-panel" id="histPanel">
                <div id="histStatus" aria-live="polite"></div>
                <div id="histList" class="cx-list cx-list--rows"></div>
            </div>

            <div id="histPaginationBottom"></div>
        </div>
    </div>
</div>

<script>
    const PAGINATION_CONFIG = {
        itemsPerPage: <?= $itemsPerPage ?>,
        currentPage: 1,
        totalItems: 0
    };
</script>

<script src="<?= asset('public_html/components/Commissions/commissions-view-renderer.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-work.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-main.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-cancel.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-edit.js') ?>"></script>

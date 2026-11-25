<?php
/**
 * Zlecenia produkcyjne — /commissions.
 *
 * Wygląd: ten sam język co /purchase/documents. receipts-ui.css to baza
 * (tylko do odczytu), commissions-ui.css dokłada to, co jest tylko tutaj
 * (grupa kafelków statusu, siatka kart, uwaga o zakresie widoczności).
 *
 * Ten plik renderuje szkielet: nagłówek, kafelki statusu, pasek filtrów,
 * linijkę podsumowania i pusty panel. Karty zleceń wstawia JS z szablonu
 * commissions-card-template.php do #container.
 *
 * Domyślnie lista pokazuje tylko zlecenia AKTYWNE, a zakres dat to
 * „Wszystkie daty" (bez okna czasowego). Zakres widoczności dla
 * użytkownika niebędącego adminem ustala backend (get-commissions.php).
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

$MsaDB = MsaDB::getInstance();

$selectRenderer = new SelectRenderer($MsaDB);

$users_name = $MsaDB -> readIdName('user', 'user_id', 'name');
$users_surname = $MsaDB -> readIdName('user', 'user_id', 'surname');
$users_submag = $MsaDB -> readIdName('user', 'user_id', 'sub_magazine_id');
$currentUser = isset($_SESSION['user_id']) ? $_SESSION['user_id'] : "";
$isAdmin = isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;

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

    <?php if (!$isAdmin): ?>
        <div class="cx-scope-note" role="note">
            <i class="bi bi-person-check" aria-hidden="true"></i>
            <span>Widzisz tylko zlecenia utworzone przez siebie lub zlecone dla Ciebie.</span>
        </div>
    <?php endif; ?>

    <!-- Alerty: #ajaxResult pisze JS stron, #alertContainer — globalne setAlert() -->
    <div id="ajaxResult" class="cx-ajax-result" aria-live="polite"></div>
    <div id="alertContainer" class="rx-alerts"></div>

    <!-- ===== Liczniki = skróty do filtra statusu =====
         Wartości wypełnia JS. Każdy kafelek to niezależny przełącznik. -->
    <div class="cx-stat-group">
        <div class="cx-stat-group-head">
            <span class="cx-stat-group-label">Status</span>
            <span class="cx-stat-group-hint">włącz, aby filtrować</span>
        </div>

        <div class="rx-stats cx-stats" role="group" aria-label="Zlecenia według statusu">
            <button type="button" class="rx-stat cx-stat--active" data-stat="active" aria-pressed="false"
                    title="Aktywne — zlecenia w trakcie realizacji">
                <span class="rx-stat-value" data-stat-value>–</span>
                <span class="cx-stat-foot"><span class="rx-stat-label">Aktywne</span></span>
            </button>
            <button type="button" class="rx-stat cx-stat--completed" data-stat="completed" aria-pressed="false"
                    title="Ukończone — zlecenia zrealizowane w całości">
                <span class="rx-stat-value" data-stat-value>–</span>
                <span class="cx-stat-foot"><span class="rx-stat-label">Ukończone</span></span>
            </button>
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
    </div>

    <!-- ===== Pasek filtrów ===== -->
    <div class="rx-toolbar cx-toolbar" role="search">
        <div class="rx-seg" role="group" aria-label="Typ zlecenia" id="typeSeg">
            <button type="button" data-type="all" class="is-active" aria-pressed="true">Wszystkie</button>
            <button type="button" data-type="sku" aria-pressed="false">SKU</button>
            <button type="button" data-type="tht" aria-pressed="false">THT</button>
            <button type="button" data-type="smd" aria-pressed="false">SMD</button>
        </div>

        <div class="rx-search">
            <i class="bi bi-search" aria-hidden="true"></i>
            <input type="search" id="search" class="form-control form-control-sm"
                   placeholder="Urządzenie lub nr zlecenia"
                   aria-label="Urządzenie lub numer zlecenia" autocomplete="off">
        </div>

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

        <div class="rx-tool" id="userCell">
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

        <div class="rx-tool" id="priorityCell">
            <select id="priority" class="selectpicker" multiple
                    data-actions-box="true" data-selected-text-format="count > 1"
                    data-title="Priorytet" data-style="rx-picker-btn" aria-label="Priorytet"
                    data-width="100%" data-container="#priorityCell">
                <?= $selectRenderer -> renderArraySelect($list__priority) ?>
            </select>
        </div>

        <div class="rx-daterange" id="dateRange" title="Data utworzenia zlecenia">
            <i class="bi bi-calendar3" aria-hidden="true"></i>
            <input type="date" id="dateFrom" aria-label="Utworzone od">
            <span class="rx-daterange-sep">–</span>
            <input type="date" id="dateTo" aria-label="Utworzone do">
        </div>

        <div class="rx-seg" role="group" aria-label="Szybki zakres dat" id="rangeSeg">
            <button type="button" data-range="30" aria-pressed="false">30 dni</button>
            <button type="button" data-range="90" aria-pressed="false">90 dni</button>
            <button type="button" data-range="365" aria-pressed="false">Rok</button>
            <button type="button" data-range="all" class="is-active" aria-pressed="true">Wszystkie daty</button>
        </div>

        <div class="rx-toolbar-end">
            <div class="custom-control custom-switch cx-group-toggle"
                 title="Łączy identyczne zlecenia w jedną kartę">
                <input type="checkbox" class="custom-control-input" id="groupTogether">
                <label class="custom-control-label" for="groupTogether">Grupuj identyczne</label>
            </div>
            <button type="button" id="refreshCommissions" class="btn btn-sm rx-btn-quiet" title="Wczytaj listę ponownie">
                <i class="bi bi-arrow-clockwise rx-spin-icon"></i>
                <span class="d-none d-sm-inline">Odśwież</span>
            </button>
        </div>
    </div>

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

    <!-- Linijka wyników + paginacja górna -->
    <div class="rx-filterbar cx-filterbar">
        <div class="cx-summary">
            <span id="commissionsSummary">Wczytywanie zleceń…</span>
            <button type="button" class="rx-link-btn d-none" id="clearFilters">
                <i class="bi bi-x-circle"></i> Wyczyść filtry
            </button>
        </div>
        <div id="paginationTop"></div>
    </div>

    <div class="rx-panel cx-panel" id="commissionsPanel">
        <div id="commissionsStatus" aria-live="polite"></div>
        <div class="d-flex flex-wrap justify-content-center" id="container"></div>
    </div>

    <div id="paginationBottom"></div>
</div>

<script>
    const PAGINATION_CONFIG = {
        itemsPerPage: <?= $itemsPerPage ?>,
        currentPage: 1,
        totalItems: 0
    };
</script>

<script src="<?= asset('public_html/components/Commissions/commissions-view-renderer.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-main.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-cancel.js') ?>"></script>
<script src="<?= asset('public_html/components/Commissions/commissions-view-edit.js') ?>"></script>

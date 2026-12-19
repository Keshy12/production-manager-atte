<?php
/**
 * Stan magazynów — /warehouse.
 *
 * Ten plik renderuje tylko szkielet strony: nagłówek, liczniki, pasek
 * narzędzi, linijkę wyników i pusty panel listy. Dane pobiera
 * warehouse-view.js z warehouse-table.php, korekty zapisuje
 * correct-warehouse.php (kontrakt: docs/design/warehouse-redesign-contract.md).
 *
 * Dwa zakresy bez przeładowania strony:
 *   - tryb administratora  → wszystkie magazyny,
 *   - tryb normalny        → tylko magazyn zalogowanego użytkownika.
 * Serwer zna tryb z ViewMode::effectiveMode() i używa go wyłącznie do
 * wartości domyślnych (tytuł, opis, opcje selecta magazynu). Po zmianie
 * trybu (zdarzenie viewmode:change) wszystko przebudowuje JS.
 *
 * Wygląd: receipts-ui.css jako baza (bez zmian), warehouse-ui.css dokłada
 * tylko to, co jest specyficzne dla tej strony (wiersze listy, magazyny).
 */
use Atte\DB\MsaDB;
use Atte\Utils\ComponentRenderer\SelectRenderer;
use Atte\Utils\ViewMode;

$MsaDB = MsaDB::getInstance();
$selectRenderer = new SelectRenderer($MsaDB);

$isAdminScope = ViewMode::isAdminUser() && ViewMode::effectiveMode() === ViewMode::MODE_ADMIN;

// Magazyny do selecta (§5.1a): w zakresie admina wszystkie, pogrupowane wg
// typu; w zakresie własnym jedna opcja — magazyn użytkownika.
$magazineTypes = $MsaDB->query(
    "SELECT id, name FROM `magazine__type` ORDER BY id ASC",
    PDO::FETCH_ASSOC
);
$magazines = $MsaDB->query(
    "SELECT sub_magazine_id, sub_magazine_name, type_id, isActive
       FROM `magazine__list`
      ORDER BY type_id ASC, sub_magazine_name ASC",
    PDO::FETCH_ASSOC
);

$ownMagazine = null;
if (!$isAdminScope) {
    $ownUserId = (int)($_SESSION['user_id'] ?? 0);
    $ownRows = $MsaDB->query(
        "SELECT m.sub_magazine_id, m.sub_magazine_name, m.isActive
           FROM `user` u
           JOIN `magazine__list` m ON m.sub_magazine_id = u.sub_magazine_id
          WHERE u.user_id = " . $ownUserId . "
          LIMIT 1",
        PDO::FETCH_ASSOC
    );
    if (!empty($ownRows)) {
        $ownMagazine = [
            'id'        => (int)$ownRows[0]['sub_magazine_id'],
            'name'      => (string)$ownRows[0]['sub_magazine_name'],
            'is_active' => (int)$ownRows[0]['isActive'],
        ];
    }
}

// Domyślnie zaznaczony: pierwszy aktywny magazyn typu 1.
$defaultMagazineId = null;
foreach ($magazines as $m) {
    if ((int)$m['type_id'] === 1 && (int)$m['isActive'] === 1) {
        $defaultMagazineId = (int)$m['sub_magazine_id'];
        break;
    }
}

$pageTitle = $isAdminScope ? 'Magazyn' : 'Mój magazyn';
?>

<link rel="stylesheet" href="<?= htmlspecialchars(asset('public_html/components/purchases/receipts/receipts-ui.css'), ENT_QUOTES) ?>">
<link rel="stylesheet" href="<?= htmlspecialchars(asset('public_html/components/Warehouse/warehouse-ui.css'), ENT_QUOTES) ?>">

<!-- Ukryte listy komponentów (po jednej na typ). JS klonuje opcje
     wybranych typów do #whComponents (grupa na typ, wartość „typ:id"). -->
<select id="list__sku" hidden><!--sku list-->
    <?= $selectRenderer->renderSKUSelect() ?>
</select>
<select id="list__tht" hidden><!--tht list-->
    <?= $selectRenderer->renderTHTSelect() ?>
</select>
<select id="list__smd" hidden><!--smd list-->
    <?= $selectRenderer->renderSMDSelect() ?>
</select>
<select id="list__parts" hidden><!--parts list-->
    <?= $selectRenderer->renderPartsSelect() ?>
</select>

<div class="rx-page wh-page w-75" id="warehouseView">

    <!-- ===== Nagłówek strony ===== -->
    <header class="rx-head">
        <div class="rx-head-main">
            <div class="rx-eyebrow"><i class="bi bi-box-seam"></i> Stan magazynów</div>
            <h1 class="rx-title" id="whTitle"><?= htmlspecialchars($pageTitle, ENT_QUOTES) ?></h1>
            <p class="rx-lead" id="whLead">
                <?php if ($isAdminScope): ?>
                    Tryb administratora: widzisz stan wszystkich magazynów i możesz poprawić ilość w dowolnym z nich.
                    W trybie normalnym zobaczysz tylko swój magazyn.
                <?php else: ?>
                    Tryb normalny: widzisz stan swojego magazynu i tylko w nim możesz poprawić ilość.
                    Administrator w trybie administratora widzi wszystkie magazyny.
                <?php endif; ?>
            </p>
        </div>
        <div class="wh-head-links">
            <span class="wh-scope-chip" id="whScopeChip"></span>
        </div>
    </header>

    <div id="alertContainer" class="rx-alerts"></div>

    <!-- ===== Typy komponentów (filtr, kilka naraz) + liczniki magazynów =====
         Kolory typów: header.css (.dt--sku / .dt--tht / .dt--smd / .dt--parts).

         Kafelków typu jest cztery — bez kafelka „Wszystkie". Pusty wybór
         znaczy „bez filtra" (widać wszystkie typy) i mówi o tym plakietka
         #whTypeState obok podpisu grupy; przy aktywnym filcu pojawia się
         przycisk „Wyczyść filtr". -->
    <div class="wh-stat-group">
        <div class="wh-stat-group-head">
            <span class="wh-stat-group-label" id="whStatLabel">Typy komponentów</span>
            <span class="wh-stat-group-hint" id="whStatHint">Zaznacz typ, aby przefiltrować listę. Bez zaznaczenia widać wszystkie typy.</span>
            <span class="wh-type-state-wrap">
                <span class="wh-type-state" id="whTypeState" role="status">Filtr: brak</span>
                <button type="button" class="wh-type-clear" id="whTypeClear" title="Wyczyść filtr typu" hidden>
                    <i class="bi bi-x-lg" aria-hidden="true"></i>Wyczyść filtr
                </button>
            </span>
        </div>
        <div class="wh-stats" id="whStats">
            <div class="wh-type-cards" id="whTypeCards" role="group" aria-label="Filtr typu komponentu" aria-describedby="whStatHint">
                <?php foreach (['sku' => 'SKU', 'tht' => 'THT', 'smd' => 'SMD', 'parts' => 'Parts'] as $typeKey => $typeLabel): ?>
                    <button type="button" class="rx-stat wh-type-card dt--<?= $typeKey ?>" data-type="<?= $typeKey ?>" aria-pressed="false">
                        <span class="rx-stat-value" data-type-count>–</span>
                        <span class="rx-stat-label"><span class="dt-dot" aria-hidden="true"></span><?= $typeLabel ?></span>
                    </button>
                <?php endforeach; ?>
            </div>
            <div class="wh-mag-stats" role="group" aria-label="Magazyny">
                <div class="rx-stat wh-stat wh-stat--magazines" data-stat="magazines">
                    <span class="rx-stat-value" data-stat-value>–</span>
                    <span class="rx-stat-label">Magazyny</span>
                </div>
                <div class="rx-stat wh-stat wh-stat--magazines_active" data-stat="magazines_active">
                    <span class="rx-stat-value" data-stat-value>–</span>
                    <span class="rx-stat-label">Aktywne magazyny</span>
                </div>
                <div class="rx-stat wh-stat wh-stat--total_qty d-none" data-stat="total_qty">
                    <span class="rx-stat-value" data-stat-value>–</span>
                    <span class="rx-stat-label">Łączna ilość</span>
                </div>
            </div>
        </div>
    </div>

    <!-- ===== Pasek narzędzi ===== -->
    <div class="rx-toolbar wh-toolbar" role="search">
        <div class="rx-seg wh-seg" id="whViewSeg" role="group" aria-label="Widok">
            <button type="button" class="is-active" data-view="components" aria-pressed="true">Wg komponentów</button>
            <button type="button" data-view="magazines" aria-pressed="false">Wg magazynów</button>
        </div>

        <!-- AGENTS.md: data-width="100%" + data-container + min-width: 0 na komórce. -->
        <div class="rx-tool" id="whMagazineCell">
            <select id="whMagazine"
                    class="selectpicker"
                    data-live-search="true"
                    data-style="rx-picker-btn"
                    data-title="Wybierz magazyn"
                    aria-label="Magazyn"
                    data-width="100%"
                    data-container="#whMagazineCell">
                <?php if ($isAdminScope): ?>
                    <?php foreach ($magazineTypes as $type): ?>
                        <?php
                        $typeMagazines = array_values(array_filter(
                            $magazines,
                            static function ($m) use ($type) {
                                return (int)$m['type_id'] === (int)$type['id'];
                            }
                        ));
                        if (empty($typeMagazines)) { continue; }
                        ?>
                        <optgroup label="<?= htmlspecialchars((string)$type['name'], ENT_QUOTES) ?>">
                            <?php foreach ($typeMagazines as $m): ?>
                                <?php
                                $isInactive = (int)$m['isActive'] === 0;
                                $label = (string)$m['sub_magazine_name'] . ($isInactive ? ' (wyłączony)' : '');
                                ?>
                                <option value="<?= (int)$m['sub_magazine_id'] ?>"
                                        <?= $isInactive ? 'class="wh-mag--inactive"' : '' ?>
                                        <?= ((int)$m['sub_magazine_id'] === $defaultMagazineId) ? 'selected' : '' ?>><?= htmlspecialchars($label, ENT_QUOTES) ?></option>
                            <?php endforeach; ?>
                        </optgroup>
                    <?php endforeach; ?>
                <?php elseif ($ownMagazine !== null): ?>
                    <option value="<?= (int)$ownMagazine['id'] ?>" selected><?= htmlspecialchars($ownMagazine['name'], ENT_QUOTES) ?></option>
                <?php endif; ?>
            </select>
        </div>

        <div class="rx-tool" id="whComponentCell">
            <select id="whComponents"
                    class="selectpicker"
                    data-live-search="true"
                    data-actions-box="true"
                    data-selected-text-format="count > 3"
                    data-style="rx-picker-btn"
                    data-title="Wszystkie komponenty"
                    aria-label="Komponenty"
                    data-width="100%"
                    data-container="#whComponentCell"
                    multiple></select>
        </div>

        <div class="rx-search wh-search">
            <i class="bi bi-search" aria-hidden="true"></i>
            <input type="search" id="whSearch" class="form-control form-control-sm"
                   placeholder="Szukaj w nazwie i opisie"
                   aria-label="Szukaj komponentu" autocomplete="off">
        </div>

        <div class="rx-toolbar-end">
            <select id="whItemsPerPage" class="form-control form-control-sm" aria-label="Wierszy na stronie" title="Wierszy na stronie">
                <option value="25">25 / str.</option>
                <option value="50" selected>50 / str.</option>
                <option value="100">100 / str.</option>
                <option value="200">200 / str.</option>
            </select>
            <button type="button" id="whRefresh" class="btn btn-sm rx-btn-quiet" title="Wczytaj listę ponownie">
                <i class="bi bi-arrow-clockwise rx-spin-icon"></i>
                <span class="d-none d-sm-inline">Odśwież</span>
            </button>
        </div>
    </div>

    <!-- ===== Linijka wyników + sortowanie + paginacja górna ===== -->
    <div class="rx-filterbar wh-filterbar">
        <div class="wh-summary"><span id="whSummary">Wczytywanie stanów…</span></div>
        <div class="wh-sort">
            <label for="whSort">Sortuj:</label>
            <select id="whSort" class="form-control form-control-sm">
                <option value="name:asc" selected>Nazwa (A–Z)</option>
                <option value="name:desc">Nazwa (Z–A)</option>
                <option value="quantity:asc">Ilość rosnąco</option>
                <option value="quantity:desc">Ilość malejąco</option>
            </select>
        </div>
        <div id="whPaginationTop"></div>
    </div>

    <!-- ===== Lista ===== -->
    <div class="rx-panel wh-panel" id="whPanel">
        <div id="whStatus" aria-live="polite"></div>

        <div id="whListWrap" class="d-none">
            <div class="wh-head" id="whListHead"></div>
            <div id="whListBody" class="wh-list"></div>
        </div>

        <!-- Magazyn użytkownika nieaktywny / brak magazynu (§1.1, §5.6) -->
        <div class="rx-empty d-none" id="whEmpty">
            <div class="rx-empty-icon bi bi-box"></div>
            <div class="rx-empty-title">Magazyn nieaktywny</div>
            <div class="rx-empty-text">Twój magazyn jest nieaktywny albo nie masz przypisanego magazynu. Skontaktuj się z administratorem.</div>
        </div>
    </div>

    <div id="whPaginationBottom"></div>

    <!-- ===== Modal korekty (jeden, współdzielony) ===== -->
    <div class="modal fade" id="whCorrectModal" tabindex="-1" role="dialog" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
                <div class="modal-header">
                    <h5 class="modal-title" id="whCorrectTitle">Korekta magazynu</h5>
                    <button type="button" class="close" data-dismiss="modal" aria-label="Zamknij"><span aria-hidden="true">&times;</span></button>
                </div>
                <div class="modal-body" id="whCorrectBody"></div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-outline-secondary" data-dismiss="modal">Anuluj</button>
                    <button type="button" class="btn btn-primary" id="whCorrectSave">Zapisz</button>
                </div>
            </div>
        </div>
    </div>
</div>

<script>
    // Wartości początkowe z serwera; resztę robi warehouse-view.js.
    window.WarehouseBootstrap = <?= json_encode([
        'isAdminScope'    => $isAdminScope,
        'ownMagazine'     => $ownMagazine,
        'defaultMagazine' => $defaultMagazineId,
    ], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) ?>;
</script>
<script src="<?= htmlspecialchars(asset('public_html/components/Warehouse/warehouse-view.js'), ENT_QUOTES) ?>"></script>

<?php
/**
 * Dane dla strony /warehouse — stany magazynowe (endpoint AJAX).
 *
 * Kontrakt (zamrożony — docs/design/warehouse-redesign-contract.md):
 *   Metoda:    POST, form-encoded (jQuery $.ajax({data: {...}})).
 *   Odpowiedź: application/json; charset=utf-8.
 *
 * Zakres danych liczy SERWER na podstawie SESJI (nie requestu), więc klient
 * nie może poszerzyć swojego widoku jednym żądaniem:
 *   - administrator w trybie administratora → wszystkie magazyny,
 *   - wszyscy inni (i administrator w trybie normalnym) → wyłącznie magazyn
 *     zalogowanego użytkownika (user.sub_magazine_id).
 *
 * Ilości liczone WYŁĄCZNIE w SQL (SUM(qty) po is_cancelled = 0) — stanów nie
 * przeliczamy w PHP. Ilości bywają ujemne: nie obcinamy do zera i nie
 * odrzucamy (kontrakt §0.1).
 *
 * Baza to MariaDB 10.4 — `LIMIT` wewnątrz `IN (subquery)` nie jest obsługiwane
 * (błąd 1235), więc listy id przekazujemy jako literały (inty), a agregat
 * wpinamy tabelą pochodną + JOIN.
 *
 * Zapytania (3 sztuki, bez N+1):
 *   1) strona + licznik — jedno zapytanie z funkcjami okna
 *      (COUNT(*) OVER () i SUM(...) OVER () dają `total` i `summary.quantity`),
 *   2) szczegóły — agregat per (komponent, magazyn) tylko dla wierszy strony,
 *   3) lista magazynów — filtr + nazwy w wierszach.
 */
use Atte\DB\MsaDB;
use Atte\Utils\UserRepository;
use Atte\Utils\ViewMode;

// config.php jest dorzucany przez .htaccess (auto_prepend_file); wymagamy go
// tylko wtedy, gdy plik jest wywoływany w sposób, który tego nie robi.
if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . '/../../../config/config.php';
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// ------------------------------------------------------------------ metoda
if (!isset($_SERVER['REQUEST_METHOD']) || $_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'error' => 'Niedozwolona metoda — endpoint przyjmuje tylko POST.',
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// ------------------------------------------------------------------ sesja
$userId = isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : 0;
if ($userId <= 0) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'error' => 'Brak uwierzytelnienia — zaloguj się, aby zobaczyć stany magazynowe.',
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$MsaDB = MsaDB::getInstance();

// ------------------------------------------------------------------ typy komponentów
// Lista łączy wszystkie cztery katalogi. `types[]` zawęża listę do wybranych
// typów (brak / pusta = wszystkie). Liczniki per typ (`type_counts`) liczymy
// zawsze dla wszystkich typów — to one zasilają kafelki filtra.
// Nazwy tabel/kolumn budujemy WYŁĄCZNIE z tej allow-listy (bezpieczne).
$allowedTypes = ['sku', 'tht', 'smd', 'parts'];
$rawTypes = $_POST['types'] ?? ($_POST['type'] ?? []);
if (is_string($rawTypes)) {
    $rawTypes = explode(',', $rawTypes);
}
$types = [];
if (is_array($rawTypes)) {
    foreach ($rawTypes as $rawType) {
        $rawType = trim((string)$rawType);
        if (in_array($rawType, $allowedTypes, true) && !in_array($rawType, $types, true)) {
            $types[] = $rawType;
        }
    }
}
if (empty($types)) {
    $types = $allowedTypes;
}

// ------------------------------------------------------------------ zakres (z sesji!)
$isAdminScope = ViewMode::isAdminUser()
    && ViewMode::storedMode() === ViewMode::MODE_ADMIN;

$scopeMagazine = null;
$ownMagazineId = null;
$ownMagazineTypeId = 0;

if (!$isAdminScope) {
    // Zakres własny: magazyn zalogowanego użytkownika.
    $user = null;
    $userInfo = null;
    try {
        $userRepository = new UserRepository($MsaDB);
        $user = $userRepository->getUserById($userId);
        $userInfo = $user->getUserInfo();
    } catch (\Throwable $e) {
        $user = null;
        $userInfo = null;
    }

    $ownMagazineId = ($user !== null && $user->subMagazineId !== null)
        ? (int)$user->subMagazineId
        : null;
    if ($ownMagazineId === null && is_array($userInfo) && isset($userInfo['sub_magazine_id'])) {
        $ownMagazineId = (int)$userInfo['sub_magazine_id'];
    }

    if ($ownMagazineId === null) {
        // Brak magazynu — pusty stan po stronie frontu (§1.1), nie lista.
        echo json_encode([
            'success' => false,
            'state' => 'no_magazine',
            'error' => 'Nie masz przypisanego magazynu. Skontaktuj się z administratorem.',
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    // Dane magazynu: getUserInfo() (user + magazine__list), a w razie
    // rozbieżności pytamy magazyny wprost.
    $magazineName = trim((string)($userInfo['sub_magazine_name'] ?? ''));
    $magazineActive = isset($userInfo['magazine_isActive']) ? (int)$userInfo['magazine_isActive'] : null;

    $magazineRows = $MsaDB->query(
        "SELECT sub_magazine_id, sub_magazine_name, type_id, isActive
           FROM `magazine__list`
          WHERE sub_magazine_id = " . $ownMagazineId,
        PDO::FETCH_ASSOC
    );

    if (empty($magazineRows)) {
        echo json_encode([
            'success' => false,
            'state' => 'no_magazine',
            'error' => 'Twój magazyn nie istnieje w bazie. Skontaktuj się z administratorem.',
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    $magazineName = (string)$magazineRows[0]['sub_magazine_name'];
    $magazineActive = (int)$magazineRows[0]['isActive'];
    $ownMagazineTypeId = (int)$magazineRows[0]['type_id'];

    if ($magazineActive !== 1) {
        // Magazyn wyłączony — strona ma pokazać pusty stan, nie tabelę.
        echo json_encode([
            'success' => false,
            'state' => 'inactive_magazine',
            'error' => 'Twój magazyn (' . $magazineName . ') jest nieaktywny. Skontaktuj się z administratorem.',
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    $scopeMagazine = [
        'id' => $ownMagazineId,
        'name' => $magazineName,
        'is_active' => $magazineActive,
    ];
}

// ------------------------------------------------------------------ pozostałe parametry
$view = (trim((string)($_POST['view'] ?? '')) === 'magazines') ? 'magazines' : 'components';
if (!$isAdminScope) {
    // W zakresie własnym widok „wg magazynów” nie istnieje — jest jeden magazyn.
    $view = 'components';
}

$mode = (trim((string)($_POST['mode'] ?? '')) === 'count') ? 'count' : 'data';

$sort = trim((string)($_POST['sort'] ?? ''));
if (!in_array($sort, ['name', 'quantity'], true)) {
    $sort = 'name';
}
$dir = (trim((string)($_POST['dir'] ?? '')) === 'desc') ? 'desc' : 'asc';

$page = max(1, (int)($_POST['page'] ?? 1));
$itemsPerPage = (int)($_POST['items_per_page'] ?? 50);
if ($itemsPerPage < 10) {
    $itemsPerPage = 10;
}
if ($itemsPerPage > 200) {
    $itemsPerPage = 200;
}
$offset = ($page - 1) * $itemsPerPage;

// Wyszukiwarka: obcinamy wildcards LIKE i długość.
$search = trim((string)($_POST['search'] ?? ''));
$search = str_replace(['%', '_', '\\'], '', $search);
if (mb_strlen($search) > 100) {
    $search = mb_substr($search, 0, 100);
}

// Jawny wybór komponentów (multiselect) — wartości „typ:id", max 500.
// Id są unikalne tylko w obrębie katalogu, więc typ jest częścią klucza.
$componentIdsByType = array_fill_keys($allowedTypes, []);
$componentCount = 0;
$rawComponents = $_POST['components'] ?? [];
if (is_string($rawComponents)) {
    $rawComponents = explode(',', $rawComponents);
}
if (is_array($rawComponents)) {
    foreach ($rawComponents as $rawComponent) {
        if ($componentCount >= 500) {
            break;
        }
        $pair = explode(':', (string)$rawComponent, 2);
        if (count($pair) !== 2 || !in_array($pair[0], $allowedTypes, true)) {
            continue;
        }
        $rawComponentId = (int)$pair[1];
        if ($rawComponentId > 0 && !in_array($rawComponentId, $componentIdsByType[$pair[0]], true)) {
            $componentIdsByType[$pair[0]][] = $rawComponentId;
            $componentCount++;
        }
    }
}

$magazineId = (int)($_POST['magazine_id'] ?? 0);
// Uwaga: id 0 to poprawny magazyn („Produkcja - Cegielskiego”) — brak pola
// rozróżniamy po obecności klucza, nie po wartości.
$magazineIdGiven = array_key_exists('magazine_id', $_POST)
    && trim((string)$_POST['magazine_id']) !== '';
if ($isAdminScope && $view === 'magazines') {
    // Widok „wg magazynów” wymaga wybranego magazynu.
    if (!$magazineIdGiven) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'error' => 'Wybierz magazyn (wymagane w widoku „Wg magazynów”).',
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
    $selectedMagazine = $MsaDB->query(
        "SELECT sub_magazine_id FROM `magazine__list` WHERE sub_magazine_id = " . $magazineId,
        PDO::FETCH_ASSOC
    );
    if (empty($selectedMagazine)) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'error' => 'Nie ma magazynu o id ' . $magazineId . '.',
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}

// ------------------------------------------------------------------ SQL: agregaty
try {
    // Wskazanie indeksu na kolumnę komponentu.
    //
    // MariaDB sama wybiera `idx_cancelled_timestamp` (is_cancelled, timestamp)
    // i wtedy skanuje ~200 tys. wierszy + „Using temporary; Using filesort".
    // Przy GROUP BY po kolumnie komponentu dużo szybszy jest indeks na
    // tej kolumnie: agregat spada z ~2,1 s do ~0,45 s (zmierzone na
    // inventory__parts, 416 tys. wierszy). Nazwy indeksów są różne
    // dla każdej tabeli (`mag_parts_archive_all.parts_id=…`,
    // `sku_id`, `mag_tht_archive_all.tht_id=…`), więc bierzemy ją
    // z information_schema — a gdyby indeksu nie było, zapytanie
    // działa dalej, tylko wolniej.
    $deviceIndexRows = $MsaDB->query(
        "SELECT TABLE_NAME, INDEX_NAME
           FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME IN ('inventory__sku', 'inventory__tht', 'inventory__smd', 'inventory__parts')
            AND COLUMN_NAME = CONCAT(SUBSTRING(TABLE_NAME, 12), '_id')
            AND SEQ_IN_INDEX = 1
          ORDER BY TABLE_NAME,
                   -- Najpierw indeks pokrywający `idx_wh_stock`
                   -- (public_html/migrations/2026_11_27_warehouse_stock_index.sql),
                   -- a gdy go nie ma — dowolny indeks na kolumnie komponentu.
                   (INDEX_NAME = 'idx_wh_stock') DESC,
                   INDEX_NAME",
        PDO::FETCH_ASSOC
    );
    $deviceIndexByTable = [];
    foreach ($deviceIndexRows as $deviceIndexRow) {
        $deviceIndexByTable[$deviceIndexRow['TABLE_NAME']] ??= (string)$deviceIndexRow['INDEX_NAME'];
    }

    // Warunek doboru wierszy (§2.5.2):
    //   • bez jawnego filtra — podstawa: komponent z NIEZEROWYM netto,
    //   • z filtrem (search / components[]) — cały katalog pasujący do filtra
    //     (admin musi móc dodać stan komponentowi, którego nie ma).
    $hasExplicitFilter = ($search !== '' || $componentCount > 0);
    $like = ($search !== '') ? $MsaDB->db->quote('%' . $search . '%') : null;

    // Jedna gałąź UNION na typ — każdy katalog ma własny agregat.
    $unionParts = [];
    foreach ($allowedTypes as $branchType) {
        $inventoryTable = 'inventory__' . $branchType;
        $listTable = 'list__' . $branchType;
        $componentColumn = $branchType . '_id';
        $deviceIndex = isset($deviceIndexByTable[$inventoryTable])
            ? ' FORCE INDEX (`' . str_replace('`', '', $deviceIndexByTable[$inventoryTable]) . '`)'
            : '';

        // Agregat komponentowy (jedno skanowanie inwentarza):
        //   qty_total — netto po AKTYWNYCH magazynach (to jest „total" wiersza),
        //   qty_sel   — netto w wybranym magazynie (widok „wg magazynów").
        $aggregateSql = "SELECT i.`$componentColumn` AS cid,
                                 SUM(CASE WHEN ml.isActive = 1 THEN i.qty ELSE 0 END) AS qty_total";
        if ($view === 'magazines') {
            $aggregateSql .= ", SUM(CASE WHEN i.sub_magazine_id = " . $magazineId . " THEN i.qty ELSE 0 END) AS qty_sel";
        }
        $aggregateSql .= "
                           FROM `$inventoryTable` i" . $deviceIndex . "
                           INNER JOIN `magazine__list` ml ON ml.sub_magazine_id = i.sub_magazine_id
                          WHERE i.is_cancelled = 0";
        if (!$isAdminScope) {
            // Zakres własny — tylko magazyn użytkownika.
            $aggregateSql .= " AND i.sub_magazine_id = " . $ownMagazineId;
        }
        $aggregateSql .= "
                          GROUP BY i.`$componentColumn`";

        $matchConds = [];
        if ($hasExplicitFilter) {
            if ($like !== null) {
                $matchConds[] = "(l.name LIKE $like OR l.description LIKE $like)";
            }
            if (!empty($componentIdsByType[$branchType])) {
                $matchConds[] = 'l.id IN (' . implode(', ', $componentIdsByType[$branchType]) . ')';
            }
            if (empty($matchConds)) {
                // Wybrano komponenty tylko z innych katalogów.
                $matchConds[] = '0';
            }
        } elseif ($view === 'magazines') {
            $matchConds[] = 'a.qty_sel <> 0';
        } else {
            $matchConds[] = 'a.qty_total <> 0';
        }
        $matchExpr = '(' . implode(' OR ', $matchConds) . ')';

        $qtySelSql = ($view === 'magazines') ? 'COALESCE(a.qty_sel, 0)' : '0';
        $unionParts[] = "SELECT '$branchType' AS dtype,
                                l.id AS id,
                                l.name AS name,
                                l.description AS description,
                                COALESCE(a.qty_total, 0) AS qty_total,
                                $qtySelSql AS qty_sel
                           FROM `$listTable` l
                           LEFT JOIN ($aggregateSql) a ON a.cid = l.id
                          WHERE $matchExpr";
    }
    $unionSql = implode("\n UNION ALL \n", $unionParts);

    // --- 1) strona + licznik w jednym zapytaniu (funkcje okna) ---------------
    // Sortowanie po ilości idzie po tej samej wartości, którą widać w kolumnie:
    //   • widok komponentów — netto po aktywnych magazynach (qty_total),
    //   • widok magazynów   — netto WYBRANEGO magazynu (qty_sel), bo widoczna
    //     kolumna „Ilość w magazynie" to właśnie qty_sel.
    // Sortowanie po sumie wszystkich magazynów wyglądałoby na błąd, gdy
    // kolejność nie zgadza się z liczbami na ekranie.
    //
    // Liczniki per typ (kafelki) i licznik listy liczymy w JEDNYM zapytaniu:
    // wiersze wybranych typów sortujemy na początek (`is_sel DESC`), więc
    // LIMIT/OFFSET tnie wyłącznie ich zakres, a funkcje okna widzą całą unię.
    // Wiersze niewybranych typów, które trafią na koniec strony, PHP odrzuca.
    $sortQtyExpr = ($view === 'magazines') ? 'u.qty_sel' : 'u.qty_total';
    $orderBy = ($sort === 'quantity')
        ? $sortQtyExpr . ' ' . strtoupper($dir) . ', u.name ASC, u.dtype ASC, u.id ASC'
        : 'u.name ' . strtoupper($dir) . ', u.dtype ASC, u.id ASC';

    $selectedTypesSql = "'" . implode("', '", $types) . "'";

    $rowLimit = ($mode === 'count') ? 1 : $itemsPerPage;
    $rowOffset = ($mode === 'count') ? 0 : $offset;

    // summary.quantity (pole API) sumuje:
    //   • widok komponentów  — netto po aktywnych magazynach (qty_total),
    //   • widok magazynów    — netto WYBRANEGO magazynu (qty_sel), bo zakresem
    //     jest ten magazyn, a nie wszystkie magazyny.
    // Kafelek „Łączna ilość" pokazuje tę wartość wyłącznie w widoku magazynów;
    // w widoku komponentów suma różnych komponentów nic nie mówi.
    $summaryQtyCol = ($view === 'magazines') ? 'u.qty_sel' : 'u.qty_total';

    $buildRowsSql = static function (int $limit, int $rowsOffset) use ($unionSql, $selectedTypesSql, $summaryQtyCol, $orderBy): string {
        return "SELECT u.dtype, u.id, u.name, u.description, u.qty_total,
                       (u.dtype IN ($selectedTypesSql)) AS is_sel,
                       SUM(u.dtype IN ($selectedTypesSql)) OVER () AS total_count,
                       COALESCE(SUM(CASE WHEN u.dtype IN ($selectedTypesSql) THEN $summaryQtyCol ELSE 0 END) OVER (), 0) AS total_qty,
                       SUM(u.dtype = 'sku') OVER () AS c_sku,
                       SUM(u.dtype = 'tht') OVER () AS c_tht,
                       SUM(u.dtype = 'smd') OVER () AS c_smd,
                       SUM(u.dtype = 'parts') OVER () AS c_parts
                  FROM ($unionSql) u
                 ORDER BY is_sel DESC, $orderBy
                 LIMIT $limit OFFSET $rowsOffset";
    };
    $rowsResult = $MsaDB->query($buildRowsSql($rowLimit, $rowOffset), PDO::FETCH_ASSOC);
    if (empty($rowsResult) && $rowOffset > 0) {
        // Strona poza unią — liczniki bierzemy z pierwszego wiersza.
        $rowsResult = $MsaDB->query($buildRowsSql(1, 0), PDO::FETCH_ASSOC);
        $countOnly = true;
    }

    $typeCounts = array_fill_keys($allowedTypes, 0);
    if (empty($rowsResult)) {
        // Brak dopasowanych wierszy — licznik = 0.
        $total = 0;
        $totalQuantity = 0.0;
        $pageRows = [];
    } else {
        $total = (int)$rowsResult[0]['total_count'];
        $totalQuantity = round((float)$rowsResult[0]['total_qty'], 3);
        foreach ($allowedTypes as $countType) {
            $typeCounts[$countType] = (int)$rowsResult[0]['c_' . $countType];
        }
        $pageRows = ($mode === 'count' || !empty($countOnly))
            ? []
            : array_values(array_filter($rowsResult, static fn($row) => (int)$row['is_sel'] === 1));
    }

    // --- magazyny (filtr + nazwy w wierszach) --------------------------------
    $magazineRows = $MsaDB->query(
        "SELECT ml.sub_magazine_id AS id,
                ml.sub_magazine_name AS name,
                ml.type_id AS type_id,
                ml.isActive AS is_active,
                mt.name AS type_name
           FROM `magazine__list` ml
           LEFT JOIN `magazine__type` mt ON mt.id = ml.type_id
          ORDER BY ml.type_id ASC, ml.sub_magazine_name ASC",
        PDO::FETCH_ASSOC
    );

    $magazinesById = [];
    $magazineFilter = [];
    $magazinesCount = 0;
    $magazinesActiveCount = 0;
    foreach ($magazineRows as $magazine) {
        $magazineIdKey = (int)$magazine['id'];
        $magazineData = [
            'id' => $magazineIdKey,
            'name' => (string)$magazine['name'],
            'type_id' => (int)$magazine['type_id'],
            'type_name' => (string)($magazine['type_name'] ?? ''),
            'is_active' => (int)$magazine['is_active'],
        ];
        $magazinesById[$magazineIdKey] = $magazineData;
        $magazinesCount++;
        if ($magazineData['is_active'] === 1) {
            $magazinesActiveCount++;
        }
        if ($isAdminScope) {
            $magazineFilter[] = $magazineData;
        }
    }

    if (!$isAdminScope) {
        // W zakresie własnym widoczny jest jeden magazyn — użytkownika.
        $magazinesCount = 1;
        $magazinesActiveCount = $scopeMagazine !== null && $scopeMagazine['is_active'] === 1 ? 1 : 0;
    }

    $rows = [];
    if ($mode === 'data' && !empty($pageRows)) {
        // --- 2) szczegóły: agregat per (komponent, magazyn) dla strony --------
        // Klucz szczegółu: typ + id (id są unikalne tylko w obrębie katalogu).
        $detailByComponent = [];
        $pageIdsByType = [];
        foreach ($pageRows as $pageRow) {
            $pageIdsByType[(string)$pageRow['dtype']][] = (int)$pageRow['id'];
        }

        foreach ($pageIdsByType as $detailType => $pageComponentIds) {
            if (!in_array($detailType, $allowedTypes, true)) {
                continue;
            }
            $inventoryTable = 'inventory__' . $detailType;
            $listTable = 'list__' . $detailType;
            $componentColumn = $detailType . '_id';
            // Bez wskazania indeksu szczegół SKU/THT trwa 0,3–0,5 s
            // (MariaDB wybiera `idx_cancelled_timestamp`).
            $detailIndex = isset($deviceIndexByTable[$inventoryTable])
                ? ' FORCE INDEX (`' . str_replace('`', '', $deviceIndexByTable[$inventoryTable]) . '`)'
                : '';
            // Id przekazujemy literałami — MariaDB 10.4 nie obsługuje
            // `LIMIT` wewnątrz `IN (subquery)` (błąd 1235).
            //
            // Katalog (`list__*`) prowadzi zapytanie, a nie tabela
            // inwentarza: inaczej MariaDB wybiera indeks
            // `idx_cancelled_timestamp` i skanuje ~200 tys. wierszy
            // zamiast użyć indeksu na `parts_id` (1,4 s → 30 ms).
            $detailSql = "SELECT l.id AS component_id,
                                  i.sub_magazine_id AS magazine_id,
                                  ml.type_id AS magazine_type_id,
                                  ml.isActive AS magazine_is_active,
                                  SUM(i.qty) AS qty
                             FROM `$listTable` l
                             INNER JOIN `$inventoryTable` i" . $detailIndex . "
                                     ON i.`$componentColumn` = l.id
                                    AND i.is_cancelled = 0
                             INNER JOIN `magazine__list` ml ON ml.sub_magazine_id = i.sub_magazine_id
                            WHERE l.id IN (" . implode(', ', $pageComponentIds) . ")";
            if (!$isAdminScope) {
                $detailSql .= " AND i.sub_magazine_id = " . $ownMagazineId;
            }
            $detailSql .= " GROUP BY l.id, i.sub_magazine_id";
            $detailRows = $MsaDB->query($detailSql, PDO::FETCH_ASSOC);

            foreach ($detailRows as $detailRow) {
                $detailByComponent[$detailType . ':' . (int)$detailRow['component_id']][(int)$detailRow['magazine_id']] = [
                    'type_id' => (int)$detailRow['magazine_type_id'],
                    'is_active' => (int)$detailRow['magazine_is_active'],
                    'qty' => (float)$detailRow['qty'],
                ];
            }
        }

        // --- składanie wierszy -------------------------------------------------
        foreach ($pageRows as $pageRow) {
            $componentId = (int)$pageRow['id'];
            $componentType = (string)$pageRow['dtype'];
            $detail = $detailByComponent[$componentType . ':' . $componentId] ?? [];

            $quantity = 0.0;
            $rowTotal = 0.0;
            $byType = [];
            $rowMagazines = [];

            if ($isAdminScope) {
                // total = netto po aktywnych magazynach (wyłączone nie wliczamy).
                foreach ($detail as $detailData) {
                    if ($detailData['is_active'] !== 1) {
                        continue;
                    }
                    $rowTotal += $detailData['qty'];
                    $typeKey = (string)$detailData['type_id'];
                    $byType[$typeKey] = ($byType[$typeKey] ?? 0.0) + $detailData['qty'];
                }
                // Puste kubełki (suma 0) pomijamy — nie wnoszą informacji.
                $byType = array_filter($byType, static fn($typeSum) => $typeSum != 0.0);

                if ($view === 'magazines') {
                    // Ilość w wybranym magazynie; suma to „total".
                    $quantity = $detail[$magazineId]['qty'] ?? 0.0;
                    $selected = $magazinesById[$magazineId] ?? [
                        'id' => $magazineId,
                        'name' => '',
                        'type_id' => 0,
                        'type_name' => '',
                        'is_active' => 0,
                    ];
                    $rowMagazines[] = [
                        'id' => (int)$selected['id'],
                        'name' => (string)$selected['name'],
                        'type_id' => (int)$selected['type_id'],
                        'is_active' => (int)$selected['is_active'],
                        'quantity' => round($quantity, 3),
                    ];
                } else {
                    // Suma = netto po aktywnych magazynach.
                    $quantity = $rowTotal;
                    // Lista magazynów: tylko te z niezerowym netto.
                    foreach ($detail as $detailMagazineId => $detailData) {
                        if ($detailData['qty'] == 0.0) {
                            continue;
                        }
                        $magazine = $magazinesById[$detailMagazineId] ?? [
                            'id' => $detailMagazineId,
                            'name' => '',
                            'type_id' => 0,
                            'type_name' => '',
                            'is_active' => 0,
                        ];
                        $rowMagazines[] = [
                            'id' => (int)$magazine['id'],
                            'name' => (string)$magazine['name'],
                            'type_id' => (int)$magazine['type_id'],
                            'is_active' => (int)$magazine['is_active'],
                            'quantity' => round($detailData['qty'], 3),
                        ];
                    }
                }
            } else {
                // Zakres własny: tylko magazyn użytkownika; total == ilość.
                foreach ($detail as $detailData) {
                    $quantity += $detailData['qty'];
                }
                $rowTotal = $quantity;
                // Klient potrzebuje magazynu użytkownika z jego stanem —
                // inaczej korekta liczyłaby różnicę od zera (§2.5.1).
                $rowMagazines[] = [
                    'id' => (int)$ownMagazineId,
                    'name' => (string)($scopeMagazine['name'] ?? ''),
                    'type_id' => $ownMagazineTypeId,
                    'is_active' => 1,
                    'quantity' => round($quantity, 3),
                ];
            }

            $rows[] = [
                'id' => $componentId,
                'type' => $componentType,
                'name' => (string)($pageRow['name'] ?? ''),
                'description' => (string)($pageRow['description'] ?? ''),
                'quantity' => round($quantity, 3),
                'total' => round($rowTotal, 3),
                'by_type' => (object)array_map(
                    static fn($value) => round((float)$value, 3),
                    $byType
                ),
                'magazines' => $rowMagazines,
            ];
        }
    }

    $response = [
        'success' => true,
        'scope' => $isAdminScope ? 'all' : 'own',
        'view' => $view,
        'types' => $types,
        'type_counts' => $typeCounts,
        'total' => $total,
        'page' => $page,
        'items_per_page' => $itemsPerPage,
        'total_pages' => (int)ceil($total / $itemsPerPage),
        'summary' => [
            'components' => $total,
            'quantity' => $totalQuantity,
            'magazines' => $magazinesCount,
            'magazines_active' => $magazinesActiveCount,
        ],
        'scope_magazine' => $scopeMagazine,
    ];

    if ($mode === 'data') {
        $response['rows'] = $rows;
        $response['magazines'] = $magazineFilter;
    }

    echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'error' => 'Błąd pobierania stanów magazynowych: ' . $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

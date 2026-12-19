<?php
/**
 * AJAX endpoint dla strony /commissions — lista zleceń.
 *
 * Kontrakt (zamrożony — frontend pisany równolegle):
 *   Metoda:  POST, form-encoded (jQuery $.ajax({data: {...}})).
 *   Odpowiedź: application/json; charset=utf-8 — obiekt:
 *     {
 *       commissions : [ ...karty zleceń... ],
 *       totalCount  : int,   // liczba pozycji PRZED stronicowaniem
 *       hasNextPage : bool,
 *       currentPage : int,
 *       counts      : {active, completed, returned, cancelled},
 *       scope       : {isAdmin, restricted}
 *     }
 *
 * Zasady:
 *   - brak `states_set` w POST  => domyślnie tylko status `active`
 *     (działa też dla "gołego" curl-a — nie tylko dla naszego frontu).
 *   - `states_set` obecne + `states[]` puste => BRAK filtra statusu: widać
 *     WSZYSTKIE statusy (active, completed, returned, cancelled), więc nic
 *     nie zawęża `cl.state` i NIE dokładamy `cl.is_cancelled = 0`.
 *     To jest jedyny sposób odróżnienia "pusty wybór" od "parametru brak":
 *     jQuery NIE wysyła pustej tablicy, więc `states[]` znika z POST-a —
 *     o tym, że klient zarządza statusem, mówi wyłącznie flaga `states_set`.
 *     Front zawsze wysyła `states_set=1`, więc pusty wybór kafelków statusu
 *     = brak filtra (a nie domyślny zestaw).
 *   - `states_set` obecne + `states[]` niepuste => dokładnie ta lista statusów.
 *   - `is_cancelled = 0` tylko wtedy, gdy filtr statusu istnieje i `cancelled`
 *     NIE jest wśród wybranych statusów (inaczej kafelek "Anulowane" zawsze
 *     pokazywałby 0).
 *   - BEZ JOIN commission__receivers — join gubił zlecenia bez odbiorcy
 *     i duplikował wiersze. Używamy EXISTS (owner scope + filtr odbiorców).
 *   - non-admin widzi TYLKO swoje zlecenia: created_by = uid LUB jest
 *     odbiorcą.
 *   - admin ma DWA TRYBY (przełącznik w nagłówku strony):
 *       • „admin"   — widzi wszystkie zlecenia wszystkich osób;
 *       • „normalny" — widzi tylko własne (jak zwykły użytkownik).
 *     Tryb trzymamy w SESJI (`$_SESSION['commissions_mode']`), a NIE
 *     w requescie — to serdec decyduje o zakresie, więc klient nie może
 *     poszerzyć swojego widoku. Zwykły użytkownik ZAWSZE widzi tylko
 *     własne, niezależnie od trybu.
 *   - `counts` liczy zlecenia wg statusu z WSZYSTKIMI filtrami poza filtrem
 *     statusu (kafelki statusów).
 *   - `type_counts` liczy zlecenia wg typu urządzenia z WSZYSTKIMI filtrami
 *     poza `device_types` (kafelki typów) — tak samo jak `counts` dla statusu.
 *   - `search_words[]` — wyszukiwarka słowna: KAŻDE słowo musi pasować (AND)
 *     w nazwie / opisie urządzenia, wersji BOM albo nazwie laminatu; numer
 *     zlecenia tylko jako całe słowo („292", „#292"). Niezależna od `search`
 *     (jedna fraza LIKE), którego używa zakładka „Historia".
 *   - `filter_options=1` — na żądanie do odpowiedzi dochodzą listy opcji
 *     filtrów: `device_options` (tablica kluczy „typ:id"), `receiver_options`
 *     ([{id, name}]) i `priority_options` ([{key, label}]). Każda z nich jest
 *     liczona ze WSZYSTKIMI filtrami poza własnym wymiarem (ten sam wzorzec,
 *     co `type_counts`), plus — wyłącznie w pełnym zakresie — aktualnie
 *     wybrane wartości, dzięki temu wybór jednej pozycji nie usuwa pozostałych
 *     z pickera. W zakresie własnym nic spoza zakresu nie jest doklejane.
 *     Zakładka „Historia" tego nie wysyła i nie ponosi kosztu zapytań.
 *
 * Wszystkie wejście z $_POST są sanityzowane (intval / whitelist / quote())
 * — nigdy nie interpolujemy surowych wartości do SQL.
 */
use Atte\DB\MsaDB;
use Atte\Utils\BomRepository;
use Atte\Utils\CommissionRepository;

// config.php jest dorzucany przez .htaccess (auto_prepend_file); wymagamy go
// tylko wtedy, gdy plik jest wywoływany w sposób, który tego nie robi.
if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . "/../../../config/config.php";
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// ------------------------------------------------------------------ autoryzacja
$isAdmin = isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;
$currentUserId = isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : 0;

if (!$isAdmin && $currentUserId <= 0) {
    http_response_code(403);
    echo json_encode(['error' => 'Brak uprawnień.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// --- tryb widoku ------------------------------------------------------------
// Tryb jest stanem SESJI (Atte\Utils\ViewMode), nie requestu: klient nie
// może poszerzyć swojego widoku jednym żądaniem. Zmienia go
// components/Shared/set-view-mode.php (tylko admin). Endpoint nie patrzy na
// trasę — liczy się tryb zapisany w sesji.
$mode = (\Atte\Utils\ViewMode::isAdminUser()
    && \Atte\Utils\ViewMode::storedMode() === \Atte\Utils\ViewMode::MODE_ADMIN)
    ? \Atte\Utils\ViewMode::MODE_ADMIN
    : \Atte\Utils\ViewMode::MODE_NORMAL;
// restricted = zakres własny (created_by = ja LUB jestem odbiorcą).
$restricted = ($mode === \Atte\Utils\ViewMode::MODE_NORMAL);

$MsaDB = MsaDB::getInstance();

try {
    // ================================================================ wejście
    $validStates      = ['active', 'completed', 'returned', 'cancelled'];
    $validPriorities  = ['none', 'standard', 'urgent', 'critical'];
    $validDeviceTypes = ['sku', 'tht', 'smd'];

    $post = $_POST;

    // POST może przysłać parametr jako skalar albo tablicę — normalizujemy.
    $asList = static function ($value): array {
        if ($value === null) {
            return [];
        }
        if (is_array($value)) {
            return $value;
        }
        if (is_string($value) && trim($value) === '') {
            return [];
        }
        return [$value];
    };

    // --- statusy -------------------------------------------------------
    $statesSet = array_key_exists('states_set', $post)
        && $post['states_set'] !== false
        && $post['states_set'] !== ''
        && (string)$post['states_set'] !== '0';

    $states = [];
    if ($statesSet) {
        foreach ($asList($post['states'] ?? []) as $state) {
            $state = (string)$state;
            if (in_array($state, $validStates, true) && !in_array($state, $states, true)) {
                $states[] = $state;
            }
        }
    } else {
        // Klient nie zarządza filtrem statusu => domyślnie tylko aktywne.
        $states = ['active'];
    }

    // Pusty wybór statusów (przy `states_set`) = BRAK filtra statusu: lista
    // obejmuje wszystkie statusy, w tym anulowane.
    $noStateFilter = ($statesSet && empty($states));

    // `is_cancelled = 0` dokładamy tylko przy istniejącym filtrze statusu,
    // w którym nie ma `cancelled`. Bez filtra statusu anulowane mają być
    // widoczne, więc warunku nie dodajemy wcale.
    $includeCancelledState = $noStateFilter || in_array('cancelled', $states, true);

    // --- priorytety -----------------------------------------------------
    $priorities = [];
    foreach ($asList($post['priorities'] ?? []) as $priority) {
        $priority = (string)$priority;
        if (in_array($priority, $validPriorities, true) && !in_array($priority, $priorities, true)) {
            $priorities[] = $priority;
        }
    }

    // --- odbiorcy ("Zlecono dla") ---------------------------------------
    $receiverIds = [];
    foreach ($asList($post['receivers'] ?? []) as $receiver) {
        $receiver = (int)$receiver;
        if ($receiver > 0 && !in_array($receiver, $receiverIds, true)) {
            $receiverIds[] = $receiver;
        }
    }

    // --- magazyny -------------------------------------------------------
    $warehouseFrom = (int)($post['warehouse_from'] ?? 0);
    $warehouseTo   = (int)($post['warehouse_to'] ?? 0);

    // --- urządzenie / BOM ------------------------------------------------
    // device_types[] — podzbiór sku|tht|smd; puste = wszystkie typy.
    $deviceTypes = [];
    foreach ($asList($post['device_types'] ?? []) as $dt) {
        $dt = is_scalar($dt) ? strtolower(trim((string)$dt)) : '';
        if (in_array($dt, $validDeviceTypes, true) && !in_array($dt, $deviceTypes, true)) {
            $deviceTypes[] = $dt;
        }
    }
    // devices[] — "typ:id" (np. "tht:42"); niepoprawne ignorujemy, max 500.
    $devicesByType = [];
    $deviceCount = 0;
    $singleDevice = null; // [typ, id] gdy dokładnie jedno urządzenie
    $addDevice = static function (string $type, int $id) use (&$devicesByType, &$deviceCount, &$singleDevice): void {
        if ($id <= 0 || $deviceCount >= 500) {
            return;
        }
        if (isset($devicesByType[$type][$id])) {
            return;
        }
        $devicesByType[$type][$id] = true;
        $deviceCount++;
        $singleDevice = ($deviceCount === 1) ? [$type, $id] : null;
    };
    foreach ($asList($post['devices'] ?? []) as $dev) {
        if (!is_scalar($dev) || !preg_match('/^(sku|tht|smd):(\d+)$/i', trim((string)$dev), $m)) {
            continue;
        }
        $addDevice(strtolower($m[1]), (int)$m[2]);
    }
    // Legacy: device_type (+ device_id) mapowane na nowe parametry.
    $legacyType = strtolower(trim((string)($post['device_type'] ?? '')));
    if (in_array($legacyType, $validDeviceTypes, true)) {
        if (!in_array($legacyType, $deviceTypes, true)) {
            $deviceTypes[] = $legacyType;
        }
        $legacyId = (int)($post['device_id'] ?? 0);
        if ($legacyId > 0) {
            $addDevice($legacyType, $legacyId);
        }
    }
    $laminateId = (int)($post['laminate_id'] ?? 0);

    // '' = nie ustawiona, 'n/d' = wersja NULL, cokolwiek innego = tekst.
    $versionRaw = trim((string)($post['version'] ?? ''));
    $versionSet = ($versionRaw !== '');
    $versionValue = $versionSet ? ($versionRaw === 'n/d' ? null : $versionRaw) : null;

    // --- wyszukiwarka -----------------------------------------------------
    $search = trim((string)($post['search'] ?? ''));
    // LIKE-wildcards są wycinane, żeby użytkownik nie mógł "napisać" zapytania.
    $search = str_replace(['%', '_', '\\'], '', $search);

    // --- wyszukiwarka słowna (search_words[]) -----------------------------
    // Każde słowo musi pasować (AND) w nazwie / opisie urządzenia, wersji BOM
    // albo nazwie laminatu; numer zlecenia pasuje tylko jako całe słowo
    // („292" albo „#292"). Używa jej zakładka „Do wykonania" — `search`
    // (jedna fraza LIKE) zostaje bez zmian dla zakładki „Historia".
    $searchWords = [];
    foreach ($asList($post['search_words'] ?? []) as $word) {
        if (!is_scalar($word)) {
            continue;
        }
        $word = str_replace(['%', '_', '\\'], '', trim((string)$word));
        if ($word === '' || in_array($word, $searchWords, true)) {
            continue;
        }
        $searchWords[] = $word;
        if (count($searchWords) >= 8) {
            break;
        }
    }

    // --- listy opcji filtrów ----------------------------------------------
    // `filter_options=1` => do odpowiedzi dochodzą `device_options`,
    // `receiver_options` i `priority_options`. Zakładka „Historia" tego nie
    // wysyła, więc nie płaci za dodatkowe zapytania.
    $wantFilterOptions = is_scalar($post['filter_options'] ?? null)
        && (string)$post['filter_options'] === '1';

    // --- daty --------------------------------------------------------------
    $dateFrom = trim((string)($post['date_from'] ?? ''));
    $dateTo   = trim((string)($post['date_to'] ?? ''));
    $isDate   = static function (string $value): bool {
        return (bool)preg_match('/^\d{4}-\d{2}-\d{2}$/', $value);
    };
    if (!$isDate($dateFrom)) {
        $dateFrom = '';
    }
    if (!$isDate($dateTo)) {
        $dateTo = '';
    }

    // --- stronicowanie -----------------------------------------------------
    $groupTogether  = (string)($post['group_together'] ?? '0') === '1';
    $page           = max(1, (int)($post['page'] ?? 1));
    $itemsPerPage   = array_key_exists('items_per_page', $post) ? (int)$post['items_per_page'] : 20;
    // Do 500: zakładka „Do wykonania" pobiera wszystkie otwarte zlecenia
    // jednym zapytaniem i filtruje/grupuje je po stronie klienta (zbiór
    // otwartych zleceń jest mały). Historia stronicuje po 20.
    $itemsPerPage   = max(1, min(500, $itemsPerPage));
    $offset = ($page - 1) * $itemsPerPage;

    // --- sortowanie ---------------------------------------------------------
    // 'priority' => Krytyczny, Pilny, Standardowy, Brak (w grupie: najnowsze)
    // 'date'     => najnowsze najpierw (domyślne dla pozostałych wartości)
    $sort = trim((string)($post['sort'] ?? ''));
    if (!in_array($sort, ['priority', 'date'], true)) {
        $sort = 'date';
    }

    // ================================================================ warunki SQL
    // $buildConds($skip) — wszystkie filtry POZA filtrem statusu (i poza
    // is_cancelled, który zależy od tego, czy `cancelled` jest wybranym
    // statusem). $skip to lista wymiarów, które pomijamy — potrzebna do list
    // opcji filtrów: każda z nich jest liczona ze WSZYSTKIMI filtrami poza
    // własnym wymiarem (dokładnie tak, jak `type_counts` liczy bez
    // `device_types`). Dzięki temu wybór jednej pozycji nie usuwa pozostałych
    // z listy i operator może z powrotem poszerzyć wybór.
    $buildConds = static function (array $skip = []) use (
        $restricted,
        $currentUserId,
        $priorities,
        $warehouseFrom,
        $warehouseTo,
        $receiverIds,
        $devicesByType,
        $deviceCount,
        $singleDevice,
        $laminateId,
        $versionSet,
        $versionValue,
        $search,
        $searchWords,
        $validDeviceTypes,
        $dateFrom,
        $dateTo,
        $MsaDB
    ): array {
        $conds = [];

        // --- owner scope -----------------------------------------------------
        // Zakres zależy od trybu widoku (patrz nagłówek pliku). Zwykły
        // użytkownik zawsze ma zakres własny; admin w trybie „normalny" też.
        // Tego NIE da się pominąć przez $skip — to uprawnienia, nie filtr.
        if ($restricted) {
            $uid = (int)$currentUserId;
            $conds[] = "(cl.created_by = $uid"
                . " OR EXISTS (SELECT 1 FROM commission__receivers cr_scope"
                . " WHERE cr_scope.commission_id = cl.id AND cr_scope.user_id = $uid))";
        }

        // --- priorytet ---------------------------------------------------------
        if (!in_array('priorities', $skip, true) && !empty($priorities)) {
            $quoted = array_map(fn($p) => $MsaDB->db->quote($p), $priorities);
            $conds[] = "cl.priority IN (" . implode(', ', $quoted) . ")";
        }

        // --- magazyny ----------------------------------------------------------
        if ($warehouseFrom > 0) {
            $conds[] = "cl.warehouse_from_id = $warehouseFrom";
        }
        if ($warehouseTo > 0) {
            $conds[] = "cl.warehouse_to_id = $warehouseTo";
        }

        // --- odbiorcy (zawsze EXISTS, nigdy JOIN) -----------------------------
        if (!in_array('receivers', $skip, true) && !empty($receiverIds)) {
            $conds[] = "EXISTS (SELECT 1 FROM commission__receivers cr"
                . " WHERE cr.commission_id = cl.id AND cr.user_id IN (" . implode(', ', $receiverIds) . "))";
        }

        // --- urządzenie / BOM ----------------------------------------------------
        // devices[] — (typ, id urządzenia) przez BOM. version/laminate tylko
        // gdy wybrano dokładnie jedno urządzenie.
        if (!in_array('devices', $skip, true) && $deviceCount > 0) {
            $devParts = [];
            foreach ($devicesByType as $type => $idSet) {
                $idList = implode(', ', array_map('intval', array_keys($idSet)));
                $bomConds = ["b.{$type}_id IN ($idList)"];
                if ($singleDevice !== null) {
                    if ($type === 'smd' && $laminateId > 0) {
                        $bomConds[] = "b.laminate_id = $laminateId";
                    }
                    if ($versionSet) {
                        $bomConds[] = ($versionValue === null)
                            ? "b.version <=> NULL"
                            : "b.version <=> " . $MsaDB->db->quote($versionValue);
                    }
                }
                $devParts[] = "(cl.device_type = " . $MsaDB->db->quote($type)
                    . " AND cl.bom_id IN (SELECT b.id FROM `bom__$type` b WHERE "
                    . implode(' AND ', $bomConds) . "))";
            }
            $conds[] = '(' . implode(' OR ', $devParts) . ')';
        }

        // --- wyszukiwarka --------------------------------------------------------
        if ($search !== '') {
            $like = $MsaDB->db->quote('%' . $search . '%');
            $searchParts = [];
            if (ctype_digit($search)) {
                // Numer zlecenia (cl.id) — tylko gdy termin to same cyfry.
                $searchParts[] = "cl.id = " . (int)$search;
            }
            foreach ($validDeviceTypes as $type) {
                $searchParts[] = "EXISTS (SELECT 1 FROM bom__$type b"
                    . " JOIN list__$type l ON l.id = b.{$type}_id"
                    . " WHERE b.id = cl.bom_id"
                    . " AND (l.name LIKE $like OR l.description LIKE $like))";
            }
            $conds[] = "(" . implode(' OR ', $searchParts) . ")";
        }

        // --- wyszukiwarka słowna (search_words[]) --------------------------------
        if (!empty($searchWords)) {
            foreach ($searchWords as $word) {
                $like = $MsaDB->db->quote('%' . $word . '%');
                $wordParts = [];
                $idDigits = ltrim($word, '#');
                if ($idDigits !== '' && ctype_digit($idDigits)) {
                    // Numer zlecenia — tylko jako całe słowo („292", „#292").
                    $wordParts[] = "cl.id = " . (int)$idDigits;
                }
                foreach ($validDeviceTypes as $type) {
                    $nameParts = [
                        "l.name LIKE $like",
                        "l.description LIKE $like",
                        "b.version LIKE $like"
                    ];
                    $laminateJoin = '';
                    if ($type === 'smd') {
                        // Laminat ma tylko BOM SMD (bom__smd.laminate_id).
                        $nameParts[] = "lam.name LIKE $like";
                        $laminateJoin = " LEFT JOIN `list__laminate` lam ON lam.id = b.laminate_id";
                    }
                    $wordParts[] = "EXISTS (SELECT 1 FROM `bom__$type` b"
                        . " JOIN `list__$type` l ON l.id = b.{$type}_id"
                        . $laminateJoin
                        . " WHERE b.id = cl.bom_id"
                        . " AND (" . implode(' OR ', $nameParts) . "))";
                }
                $conds[] = "(" . implode(' OR ', $wordParts) . ")";
            }
        }

        // --- daty ----------------------------------------------------------------
        if ($dateFrom !== '') {
            $conds[] = "cl.created_at >= " . $MsaDB->db->quote($dateFrom . ' 00:00:00');
        }
        if ($dateTo !== '') {
            $conds[] = "cl.created_at <= " . $MsaDB->db->quote($dateTo . ' 23:59:59');
        }

        return $conds;
    };

    // Domknięcie listy warunków o filtr statusu + is_cancelled — dokładnie to,
    // co robi $listConds poniżej. Używają go listy opcji filtrów.
    $withStateConds = static function (array $conds) use ($includeCancelledState, $states, $MsaDB): array {
        if (!$includeCancelledState) {
            $conds[] = "cl.is_cancelled = 0";
        }
        if (!empty($states)) {
            $quotedStates = array_map(fn($s) => $MsaDB->db->quote($s), $states);
            $conds[] = "cl.state IN (" . implode(', ', $quotedStates) . ")";
        }
        return $conds;
    };

    $commonConds = $buildConds();

    // --- typ urządzenia (osobno — NIE wchodzi do liczników type_counts) -------
    $typeCond = '';
    if (!empty($deviceTypes)) {
        $typeCond = "cl.device_type IN ("
            . implode(', ', array_map(fn($t) => $MsaDB->db->quote($t), $deviceTypes)) . ")";
    }

    // ================================================================ zapytania
    // --- lista zleceń -------------------------------------------------------
    // $typeFreeConds — wszystkie filtry poza device_types (do type_counts).
    $typeFreeConds = $commonConds;
    if ($typeCond !== '') {
        $commonConds[] = $typeCond;
    }
    $listConds = $commonConds;
    // Bez filtra statusu i bez żadnego innego filtra (admin, tryb „admin")
    // lista warunków bywa pusta — zapytanie dostaje wtedy `1=1`.
    if (!$includeCancelledState) {
        $listConds[] = "cl.is_cancelled = 0";
    }
    if (!empty($states)) {
        $quotedStates = array_map(fn($s) => $MsaDB->db->quote($s), $states);
        $listConds[] = "cl.state IN (" . implode(', ', $quotedStates) . ")";
    }

    // --- kolejność wierszy (whitelist — nigdy surowa wartość w SQL) -----------
    if ($sort === 'priority') {
        $orderBy = "CASE cl.priority WHEN 'critical' THEN 3 WHEN 'urgent' THEN 2"
            . " WHEN 'standard' THEN 1 ELSE 0 END DESC, cl.created_at DESC, cl.id DESC";
    } else {
        $orderBy = "cl.created_at DESC, cl.id DESC";
    }

    $rows = $MsaDB->query(
        "SELECT cl.id, cl.created_by, cl.warehouse_from_id, cl.warehouse_to_id,
                cl.device_type, cl.bom_id, cl.qty, cl.qty_produced, cl.qty_returned,
                cl.state, cl.priority, cl.is_cancelled, cl.created_at
           FROM `commission__list` cl
          WHERE " . (empty($listConds) ? '1=1' : implode(' AND ', $listConds)) . "
          ORDER BY " . $orderBy,
        \PDO::FETCH_ASSOC
    );

    $totalCountRows = count($rows);

    // Indeks id => wiersz (potrzebny przy grupowaniu: stan i is_cancelled
    // liczymy dla KAŻDEGO zlecenia w grupie).
    $rowsById = [];
    foreach ($rows as $row) {
        $rowsById[(int)$row['id']] = $row;
    }

    // Cache BOM-ów (jedno zapytanie na unikalną parę typ+id, nie na zlecenie).
    $bomCache = [];

    // --- kafelki statusów (bez filtra statusu) --------------------------------
    $countConds = $commonConds;
    // Anulowane zliczamy zawsze (inaczej kafelek "Anulowane" = 0),
    // ale nie chcemy zliczać anulowanych w pozostałych statusach.
    $countConds[] = "(cl.is_cancelled = 0 OR cl.state = 'cancelled')";

    $counts = ['active' => 0, 'completed' => 0, 'returned' => 0, 'cancelled' => 0];
    $countsRows = $MsaDB->query(
        "SELECT cl.state AS state, COUNT(*) AS c
           FROM `commission__list` cl
          WHERE " . implode(' AND ', $countConds) . "
          GROUP BY cl.state",
        \PDO::FETCH_ASSOC
    );
    foreach ($countsRows as $countRow) {
        $stateName = (string)$countRow['state'];
        if (isset($counts[$stateName])) {
            $counts[$stateName] = (int)$countRow['c'];
        }
    }

    // --- liczniki typów (wszystkie filtry, w tym status; bez device_types) ----
    $typeConds = $typeFreeConds;
    if (!$includeCancelledState) {
        $typeConds[] = "cl.is_cancelled = 0";
    }
    if (!empty($states)) {
        $typeConds[] = "cl.state IN ("
            . implode(', ', array_map(fn($s) => $MsaDB->db->quote($s), $states)) . ")";
    }
    $typeCounts = ['sku' => 0, 'tht' => 0, 'smd' => 0];
    $typeCountRows = $MsaDB->query(
        "SELECT cl.device_type AS t, COUNT(*) AS c
           FROM `commission__list` cl
          WHERE " . (empty($typeConds) ? '1=1' : implode(' AND ', $typeConds)) . "
          GROUP BY cl.device_type",
        \PDO::FETCH_ASSOC
    );
    foreach ($typeCountRows as $typeCountRow) {
        $t = (string)$typeCountRow['t'];
        if (isset($typeCounts[$t])) {
            $typeCounts[$t] = (int)$typeCountRow['c'];
        }
    }

    // ================================================================ słowniki
    $usersName    = $MsaDB->readIdName("user", "user_id", "name");
    $usersSurname = $MsaDB->readIdName("user", "user_id", "surname");
    $users = [];
    foreach ($usersName as $key => $name) {
        $users[$key] = $name . " " . ($usersSurname[$key] ?? '');
    }

    $magazines      = $MsaDB->readIdName("magazine__list", "sub_magazine_id", "sub_magazine_name", "ORDER BY type_id ASC");
    $list__laminate = $MsaDB->readIdName("list__laminate");
    $list__sku      = $MsaDB->readIdName("list__sku");
    $list__sku_desc = $MsaDB->readIdName("list__sku", "id", "description");
    $list__tht      = $MsaDB->readIdName("list__tht");
    $list__tht_desc = $MsaDB->readIdName("list__tht", "id", "description");
    $list__smd      = $MsaDB->readIdName("list__smd");
    $list__smd_desc = $MsaDB->readIdName("list__smd", "id", "description");

    // Nazwa / opis urządzenia wg typu (bez zmiennej-zmiennej).
    $deviceNameMap = [
        'sku' => $list__sku,
        'tht' => $list__tht,
        'smd' => $list__smd
    ];
    $deviceDescMap = [
        'sku' => $list__sku_desc,
        'tht' => $list__tht_desc,
        'smd' => $list__smd_desc
    ];

    $commissionRepository = new CommissionRepository($MsaDB);
    $bomRepository        = new BomRepository($MsaDB);

    // ================================================================ odbiorcy
    $allIds = array_map('intval', array_column($rows, 'id'));
    $receiversByCommission = [];
    if (!empty($allIds)) {
        // Jedno zapytanie na paczkę id (zamiast zapytania per zlecenie).
        foreach (array_chunk($allIds, 500) as $idChunk) {
            foreach ($commissionRepository->getReceiversForCommissions($idChunk) as $commissionId => $receiverList) {
                $receiversByCommission[(int)$commissionId] = $receiverList;
            }
        }
    }

    // ================================================================ grupowanie
    $priorityMap = [
        'none'     => 0,
        'standard' => 1,
        'urgent'   => 2,
        'critical' => 3
    ];
    // Etykiety priorytetu (PL) — token `none` w mapie priorytetów to "Brak".
    $priorityLabels = [
        'none'     => 'Brak',
        'standard' => 'Standardowy',
        'urgent'   => 'Pilny',
        'critical' => 'Krytyczny'
    ];
    $stateMap = [
        'active'    => 1,
        'completed' => 2,
        'returned'  => 3,
        'cancelled' => 4
    ];
    // Etykieta + token CSS dla stanu (PL).
    $stateLabels = [
        'active'    => 'Aktywne',
        'completed' => 'Ukończone',
        'returned'  => 'Zwrócone',
        'cancelled' => 'Anulowane'
    ];
    $stateTones = [
        'active'    => 'active',
        'completed' => 'completed',
        'returned'  => 'returned',
        'cancelled' => 'cancelled'
    ];

    // Odbiornicy w kolejności rosnącej (jak dotychczas) + klucz grupy.
    $receiversOf = static function (int $commissionId) use ($receiversByCommission): array {
        $receivers = $receiversByCommission[$commissionId] ?? [];
        sort($receivers);
        return $receivers;
    };

    $groupKeyOf = static function (array $row, array $receivers): string {
        return $row['device_type'] . '_'
            . $row['bom_id'] . '_'
            . $row['warehouse_from_id'] . '_'
            . $row['warehouse_to_id'] . '_'
            . implode(',', $receivers) . '_'
            . $row['state'];
    };

    // Ile zleceń w grupie (do kafelka "Możliwe do zgrupowania").
    $potentialGroupsMap = [];
    foreach ($rows as $row) {
        $rowId = (int)$row['id'];
        $groupKey = $groupKeyOf($row, $receiversOf($rowId));
        if (!isset($potentialGroupsMap[$groupKey])) {
            $potentialGroupsMap[$groupKey] = 1;
        } else {
            $potentialGroupsMap[$groupKey]++;
        }
    }

    $nextPageAvailable = false;

    if ($groupTogether) {
        $groupedCommissionsMap = [];
        foreach ($rows as $row) {
            $rowId = (int)$row['id'];
            $groupKey = $groupKeyOf($row, $receiversOf($rowId));

            if (!isset($groupedCommissionsMap[$groupKey])) {
                $groupedCommissionsMap[$groupKey] = [
                    'row'           => $row,
                    'ids'           => [$rowId],
                    'totalQuantity' => (int)($row['qty'] ?? 0),
                    'totalProduced' => (int)($row['qty_produced'] ?? 0),
                    'totalReturned' => (int)($row['qty_returned'] ?? 0),
                    'maxPriority'   => $row['priority']
                ];
            } else {
                $groupedCommissionsMap[$groupKey]['ids'][] = $rowId;
                $groupedCommissionsMap[$groupKey]['totalQuantity'] += (int)($row['qty'] ?? 0);
                $groupedCommissionsMap[$groupKey]['totalProduced'] += (int)($row['qty_produced'] ?? 0);
                $groupedCommissionsMap[$groupKey]['totalReturned'] += (int)($row['qty_returned'] ?? 0);

                $currentMaxPriority = $groupedCommissionsMap[$groupKey]['maxPriority'];
                $newPriorityVal = $priorityMap[$row['priority']] ?? 0;
                $maxPriorityVal = $priorityMap[$currentMaxPriority] ?? 0;
                if ($newPriorityVal > $maxPriorityVal) {
                    $groupedCommissionsMap[$groupKey]['maxPriority'] = $row['priority'];
                }
            }
        }

        $totalCount = count($groupedCommissionsMap);
        $groupedKeys = array_keys($groupedCommissionsMap);
        $paginatedKeys = array_slice($groupedKeys, $offset, $itemsPerPage);
        $nextPageAvailable = count($groupedKeys) > ($offset + $itemsPerPage);

        $commissions = [];
        foreach ($paginatedKeys as $key) {
            $commissions[] = $groupedCommissionsMap[$key];
        }
    } else {
        $totalCount = $totalCountRows;
        $paginatedRows = array_slice($rows, $offset, $itemsPerPage);
        $nextPageAvailable = $totalCountRows > ($offset + $itemsPerPage);

        $commissions = [];
        foreach ($paginatedRows as $row) {
            $commissions[] = [
                'row'           => $row,
                'ids'           => [(int)$row['id']],
                'totalQuantity' => (int)($row['qty'] ?? 0),
                'totalProduced' => (int)($row['qty_produced'] ?? 0),
                'totalReturned' => (int)($row['qty_returned'] ?? 0),
                'maxPriority'   => $row['priority']
            ];
        }
    }

    // ================================================================ karty
    $result = [];
    foreach ($commissions as $commissionData) {
        $row = $commissionData['row'];
        $rowId = (int)$row['id'];
        $type = (string)$row['device_type'];
        $groupIds = $commissionData['ids'];
        $isGrouped = count($groupIds) > 1;

        // --- status ---------------------------------------------------------
        if ($isGrouped) {
            $states = [];
            foreach ($groupIds as $groupedId) {
                $states[] = $stateMap[$groupedId === $rowId ? $row['state'] : ($rowsById[$groupedId]['state'] ?? 'active')] ?? 1;
            }
            $stateNumeric = min($states);
            $state = array_search($stateNumeric, $stateMap);
        } else {
            $state = $row['state'];
            $stateNumeric = $stateMap[$state] ?? 1;
        }
        $stateNumeric = $stateMap[$state] ?? 1;

        // --- priorytet -------------------------------------------------------
        $priority = $commissionData['maxPriority'];
        $priorityNumeric = $priorityMap[$priority] ?? 0;
        if ($isGrouped && $state === 'returned') {
            $priorityNumeric = 0;
        }

        // Prawdziwe kolory CSS — nie kolidują z kolorami pilla statusu
        // (0 = brak, 1 = standardowy, 2 = pilny, 3 = krytyczny).
        $colors = ["transparent", "#adb5bd", "#f0ad00", "#dc3545"];

        // --- urządzenie (BOM) -------------------------------------------------
        $bomId = $row['bom_id'];
        $deviceBom = null;
        $bomCacheKey = $type . ':' . $bomId;
        if (!array_key_exists($bomCacheKey, $bomCache)) {
            try {
                $bomCache[$bomCacheKey] = $bomRepository->getBomById($type, (int)$bomId);
            } catch (\Throwable $e) {
                $bomCache[$bomCacheKey] = null;
            }
        }
        $deviceBom = $bomCache[$bomCacheKey];

        $deviceId = $deviceBom ? $deviceBom->deviceId : 0;
        $deviceVersion = $deviceBom ? $deviceBom->version : null;
        $deviceLaminateId = $deviceBom ? $deviceBom->laminateId : null;
        $deviceLaminate = ($deviceLaminateId !== null)
            ? "Laminat: <b>" . ($list__laminate[$deviceLaminateId] ?? '') . "</b>"
            : "";
        $deviceLaminateAndVersion = $deviceLaminate . " Wersja: <b>" . ($deviceVersion ?? '') . "</b>";

        // --- anulowanie -------------------------------------------------------
        $isCancelled = (int)($row['is_cancelled'] ?? 0);
        $cancelledCount = 0;
        $totalInGroup = count($groupIds);

        if ($isGrouped) {
            foreach ($groupIds as $groupedId) {
                $groupedRow = ($groupedId === $rowId) ? $row : ($rowsById[$groupedId] ?? null);
                if ($groupedRow !== null && (int)($groupedRow['is_cancelled'] ?? 0) == 1) {
                    $cancelledCount++;
                }
            }
            // Grupa jest anulowana tylko wtedy, gdy anulowane są WSZYSTkie zlecenia.
            $isCancelled = ($cancelledCount === $totalInGroup) ? 1 : 0;
        }

        // --- odbiorcy ----------------------------------------------------------
        $receivers = $receiversOf($rowId);
        $classes = ['list-group-item-primary', '', 'alert-secondary', 'list-group-item-dark border-secondary', 'list-group-item-danger'];
        $class = $classes[$stateNumeric];
        if ($isCancelled == 1) {
            $class = 'list-group-item-danger';
        }
        $receiversName = [];
        foreach ($receivers as $receiver) {
            $receiversName[] = $users[$receiver] ?? '';
        }

        $groupKey = $groupKeyOf($row, $receivers);
        $canBeGrouped = !$groupTogether && isset($potentialGroupsMap[$groupKey]) && $potentialGroupsMap[$groupKey] > 1;

        $isPartiallyCancelled = $isGrouped && $cancelledCount > 0 && $cancelledCount < $totalInGroup;

        $showCancelAction = ($state !== 'returned' && $state !== 'cancelled' && $isCancelled != 1);
        $showDetailsAction = ($state === 'returned' || $state === 'cancelled' || $isCancelled == 1);

        $createdBy = (int)($row['created_by'] ?? 0);

        // --- pola pochodne karty (kontrakt frontu) --------------------------
        // totalQuantity/totalProduced są już policzone dla grupy i dla
        // pojedynczego zlecenia (ten sam kod ścieżki).
        $cardQuantity = (int)$commissionData['totalQuantity'];
        $cardProduced = (int)$commissionData['totalProduced'];

        // ile zostało do wyprodukowania
        $qtyOutstanding = $cardQuantity - $cardProduced;
        if ($qtyOutstanding < 0) {
            $qtyOutstanding = 0;
        }

        // procent realizacji
        $progressPct = 0;
        if ($cardQuantity > 0) {
            $progressPct = (int)round(($cardProduced / $cardQuantity) * 100);
            if ($progressPct < 0) {
                $progressPct = 0;
            } elseif ($progressPct > 100) {
                $progressPct = 100;
            }
        }

        // stan efektywny karty (dla grupy już min-state) -> etykieta + ton CSS
        $effectiveState = is_string($state) && isset($stateMap[$state]) ? $state : 'active';
        $stateLabel = $stateLabels[$effectiveState];
        $stateTone  = $stateTones[$effectiveState];

        // etykieta priorytetu (dla grupy = maxPriority)
        $priorityLabel = $priorityLabels[$priority] ?? 'Brak';

        // czas utworzenia jako ISO-8601 czasu lokalnego (bez strefy).
        // Wartość z bazy to już lokalny czas serwera — nie konwertujemy stref.
        $createdAtIso = '';
        $createdAtLabel = '';
        $createdAtFull  = '';
        $timestampCreated = (string)($row['created_at'] ?? '');
        if ($timestampCreated !== '') {
            $createdAt = \DateTime::createFromFormat('Y-m-d H:i:s', $timestampCreated);
            if ($createdAt === false) {
                $createdTs = strtotime($timestampCreated);
                if ($createdTs !== false) {
                    $createdAt = (new \DateTime())->setTimestamp($createdTs);
                }
            }
            if ($createdAt instanceof \DateTime) {
                $createdAtIso = $createdAt->format('Y-m-d\TH:i:s');
                // Etykiety daty dla frontu (PL) — ten sam obiekt DateTime,
                // bez konwersji strefy czasowej (baza trzyma czas serwera).
                $createdAtLabel = $createdAt->format('d.m.Y');
                $createdAtFull  = $createdAt->format('d.m.Y, H:i');
            }
        }

        $result[] = [
            "class" => $class,
            "class2" => ($stateNumeric != 3) ? 'text-muted' : '',
            "class3" => ($stateNumeric != 1 || $isCancelled == 1) ? 'table-light' : '',
            "isHidden" => $isCancelled == 1 ? "hidden" : "",
            "showCancelAction" => $showCancelAction ? "" : "d-none",
            "showDetailsAction" => $showDetailsAction ? "" : "d-none",
            "showGroupBadge" => $isGrouped ? "" : "hidden",
            "showPotentialGroupBadge" => $canBeGrouped ? "" : "hidden",
            "potentialGroupCount" => $canBeGrouped ? $potentialGroupsMap[$groupKey] : 0,
            "showPartialCancellationBadge" => $isPartiallyCancelled ? "" : "hidden",
            "cancelledInGroup" => $cancelledCount,
            "totalInGroup" => $totalInGroup,
            "color" => $colors[$priorityNumeric],
            "warehouseFromId" => $row["warehouse_from_id"],
            "warehouseFrom" => $magazines[$row["warehouse_from_id"]] ?? '',
            "warehouseToId" => $row["warehouse_to_id"],
            "warehouseTo" => $magazines[$row["warehouse_to_id"]] ?? '',
            "isCancelled" => $isCancelled,
            "id" => $row["id"],
            "receivers" => implode(", ", $receivers),
            "priority" => $priority,
            "deviceDescription" => $deviceDescMap[$type][$deviceId] ?? '',
            "deviceName" => $deviceNameMap[$type][$deviceId] ?? '',
            "deviceType" => $type,
            "deviceBomId" => (int)$bomId,
            // Id urządzenia w list__<typ> (nie BOM) — grupowanie po urządzeniu.
            "deviceId" => (int)$deviceId,
            "deviceLaminateAndVersion" => $deviceLaminateAndVersion,
            "state" => $state,
            "stateId" => $stateNumeric,
            "receiversName" => implode(", ", $receiversName),
            "quantity" => $commissionData['totalQuantity'],
            "quantityProduced" => $commissionData['totalProduced'],
            "quantityReturned" => $commissionData['totalReturned'],
            "qtyOutstanding" => $qtyOutstanding,
            "progressPct" => $progressPct,
            "stateLabel" => $stateLabel,
            "stateTone" => $stateTone,
            "priorityLabel" => $priorityLabel,
            "timestampCreated" => $row["created_at"],
            "createdAtIso" => $createdAtIso,
            "createdAtLabel" => $createdAtLabel,
            "createdAtFull" => $createdAtFull,
            "groupedCount" => count($commissionData['ids']),
            "groupedIds" => implode(',', $commissionData['ids']),
            "cancelledClass" => $isCancelled == 1 ? "commission-cancelled" : "",
            "cancelledStyle" => $isCancelled == 1 ? "opacity: 0.7; filter: grayscale(50%);" : "",
            "createdById" => $createdBy,
            "createdByName" => $users[$createdBy] ?? ''
        ];
    }

    // ================================================================ listy opcji filtrów
    // Zwracane TYLKO na żądanie (`filter_options=1`) — zakładka „Historia" ich
    // nie potrzebuje i nie ponosi kosztu dodatkowych zapytań.
    //
    // Każda lista jest liczona ze WSZYSTKIMI filtrami poza własnym wymiarem
    // (ten sam wzorzec, co `type_counts` bez `device_types`). Dzięki temu
    // wybór jednej pozycji nie usuwa pozostałych z pickera i operator może
    // z powrotem poszerzyć wybór. Aktualnie wybrane wartości doklejamy tylko
    // w pełnym zakresie (nawet gdyby wypadły z kontekstu), żeby wybór nigdy
    // nie zniknął; w zakresie własnym nie doklejamy nic spoza zakresu.
    if ($wantFilterOptions) {
        $optionConds = static function (array $skip) use ($buildConds, $withStateConds, $typeCond): array {
            $conds = $withStateConds($buildConds($skip));
            if ($typeCond !== '') {
                $conds[] = $typeCond;
            }
            return $conds;
        };
        $whereOf = static function (array $conds): string {
            return empty($conds) ? '1=1' : implode(' AND ', $conds);
        };

        // --- urządzenia (devices[]) ------------------------------------------
        $deviceOptionKeys = [];
        $deviceOptionConds = $optionConds(['devices']);
        foreach ($validDeviceTypes as $type) {
            $optionRows = $MsaDB->query(
                "SELECT DISTINCT b.{$type}_id AS device_id
                   FROM `commission__list` cl
                   JOIN `bom__$type` b ON b.id = cl.bom_id
                  WHERE cl.device_type = " . $MsaDB->db->quote($type)
                    . " AND " . $whereOf($deviceOptionConds),
                \PDO::FETCH_ASSOC
            );
            foreach ($optionRows as $optionRow) {
                $deviceId = (int)$optionRow['device_id'];
                if ($deviceId > 0) {
                    $deviceOptionKeys[$type . ':' . $deviceId] = true;
                }
            }
        }
        // Wybrane wartości doklejamy tylko w pełnym zakresie (admin). W zakresie
        // własnym klient NIE może poszerzyć widoku jednym żądaniem — inaczej
        // ręcznie podane `devices[]` / `receivers[]` zwróciłyby w liście opcji
        // id urządzenia albo imię i nazwisko użytkownika spoza zakresu.
        if (!$restricted) {
            foreach ($devicesByType as $type => $idSet) {
                foreach (array_keys($idSet) as $deviceId) {
                    $deviceOptionKeys[$type . ':' . (int)$deviceId] = true;
                }
            }
        }

        // --- odbiorcy (receivers[]) ------------------------------------------
        $receiverOptionIds = [];
        $optionRows = $MsaDB->query(
            "SELECT DISTINCT cr.user_id AS user_id
               FROM `commission__list` cl
               JOIN `commission__receivers` cr ON cr.commission_id = cl.id
              WHERE " . $whereOf($optionConds(['receivers'])),
            \PDO::FETCH_ASSOC
        );
        foreach ($optionRows as $optionRow) {
            $receiverId = (int)$optionRow['user_id'];
            if ($receiverId > 0) {
                $receiverOptionIds[$receiverId] = true;
            }
        }
        if (!$restricted) {
            foreach ($receiverIds as $receiverId) {
                $receiverOptionIds[$receiverId] = true;
            }
        }
        $receiverOptions = [];
        foreach (array_keys($receiverOptionIds) as $receiverId) {
            $receiverName = trim((string)($users[$receiverId] ?? ''));
            $receiverOptions[] = [
                'id'   => (int)$receiverId,
                'name' => $receiverName !== '' ? $receiverName : ('#' . $receiverId)
            ];
        }

        // --- priorytety (priorities[]) ----------------------------------------
        $priorityOptionKeys = [];
        $optionRows = $MsaDB->query(
            "SELECT DISTINCT cl.priority AS priority
               FROM `commission__list` cl
              WHERE " . $whereOf($optionConds(['priorities'])),
            \PDO::FETCH_ASSOC
        );
        foreach ($optionRows as $optionRow) {
            $priorityKey = (string)$optionRow['priority'];
            if (isset($priorityLabels[$priorityKey])) {
                $priorityOptionKeys[$priorityKey] = true;
            }
        }
        foreach ($priorities as $priorityKey) {
            $priorityOptionKeys[$priorityKey] = true;
        }
        $priorityOptions = [];
        // Kolejność jak w widoku: Krytyczny, Pilny, Standardowy, Brak.
        foreach (['critical', 'urgent', 'standard', 'none'] as $priorityKey) {
            if (isset($priorityOptionKeys[$priorityKey])) {
                $priorityOptions[] = [
                    'key'   => $priorityKey,
                    'label' => $priorityLabels[$priorityKey]
                ];
            }
        }
    }

    $payload = [
        'commissions' => $result,
        'totalCount'  => (int)$totalCount,
        'hasNextPage' => (bool)$nextPageAvailable,
        'currentPage' => (int)$page,
        'counts'      => $counts,
        'type_counts' => $typeCounts,
        'scope'       => [
            'isAdmin'    => (bool)$isAdmin,
            'restricted' => $restricted,
            // Tryb widoku: 'admin' = wszystkie zlecenia, 'normal' = tylko własne.
            'mode'       => $mode
        ]
    ];

    if ($wantFilterOptions) {
        $payload['device_options']   = array_keys($deviceOptionKeys);
        $payload['receiver_options'] = $receiverOptions;
        $payload['priority_options'] = $priorityOptions;
    }

    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
} catch (\Throwable $e) {
    echo json_encode(['error' => 'Błąd: ' . $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
exit;

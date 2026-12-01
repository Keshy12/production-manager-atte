<?php
/**
 * Korekta stanu magazynu — endpoint AJAX dla strony /warehouse.
 *
 * Kontrakt (zamrożony — docs/design/warehouse-redesign-contract.md):
 *   Metoda:    POST, form-encoded (jQuery $.ajax({data: {...}})).
 *   Odpowiedź: application/json; charset=utf-8.
 *
 * Formy przyjmowane:
 *   • pojedyncza korekta — `magazine_id` + `difference`,
 *   • wsadowa             — `result[]` = [magazine_id, difference][…].
 *
 * Zasady (serwer):
 *   1) brak `$_SESSION['user_id']` → 401,
 *   2) w zakresie własnym `magazine_id` MUSI być magazynem zalogowanego
 *      użytkownika — inaczej 403 i ZERO zapisów do bazy,
 *   3) w zakresie administratora dowolny magazyn,
 *   4) `type` z allow-listy, `device_id` i `magazine_id` > 0,
 *   5) różnica 0 → brak zapisu (success, items = 0),
 *   6) zapis w transakcji (rollback przy błędzie),
 *   7) historia: TransferGroupManager + input_type_id = 3 + comment zależny
 *      od zakresu,
 *   8) kolumna `verifiedBy` — tylko dla administratora.
 *
 * Błąd zawsze w polu `error` (nie `message`) — konwencja repozytorium.
 */
use Atte\DB\MsaDB;
use Atte\Utils\TransferGroupManager;
use Atte\Utils\UserRepository;
use Atte\Utils\ViewMode;

// config.php jest dorzucany przez .htaccess (auto_prepend_file); wymagamy go
// tylko wtedy, gdy plik jest wywoływany w sposób, który tego nie robi.
if (!defined('ROOT_DIRECTORY')) {
    require_once __DIR__ . '/../../../config/config.php';
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

/**
 * Odpowiedź błędu walidacji (HTTP 200 — komunikat obsługuje JS przez setAlert).
 */
$respondError = static function (string $message, int $status = 200): void {
    if ($status !== 200) {
        http_response_code($status);
    }
    echo json_encode([
        'success' => false,
        'error' => $message,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
};

// ------------------------------------------------------------------ metoda
if (!isset($_SERVER['REQUEST_METHOD']) || $_SERVER['REQUEST_METHOD'] !== 'POST') {
    $respondError('Niedozwolona metoda — endpoint przyjmuje tylko POST.', 405);
}

// ------------------------------------------------------------------ sesja
$userId = isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : 0;
if ($userId <= 0) {
    $respondError('Brak uwierzytelnienia — zaloguj się, aby poprawić stan magazynu.', 401);
}

$MsaDB = MsaDB::getInstance();

// ------------------------------------------------------------------ zakres (z sesji!)
$isAdminScope = ViewMode::isAdminUser()
    && ViewMode::storedMode() === ViewMode::MODE_ADMIN;

$ownMagazineId = null;
if (!$isAdminScope) {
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
        $respondError('Nie masz przypisanego magazynu — skontaktuj się z administratorem.', 403);
    }
}

// ------------------------------------------------------------------ dane wejściowe
$allowedTypes = ['sku', 'tht', 'smd', 'parts'];
$type = trim((string)($_POST['type'] ?? ''));

$deviceId = (int)($_POST['device_id'] ?? 0);

// Korekty: wsadowa (`result[]`) albo pojedyncza (`magazine_id` + `difference`).
$corrections = [];
$rawResult = $_POST['result'] ?? null;
if (is_array($rawResult) && !empty($rawResult)) {
    foreach ($rawResult as $entry) {
        if (is_array($entry)) {
            $entryMagazineId = (int)($entry[0] ?? ($entry['magazine_id'] ?? 0));
            $entryDifference = $entry[1] ?? ($entry['difference'] ?? null);
        } else {
            $entryMagazineId = 0;
            $entryDifference = null;
        }
        $corrections[] = [
            'magazine_id' => $entryMagazineId,
            'difference' => ($entryDifference === null || $entryDifference === '') ? null : (float)$entryDifference,
        ];
    }
} elseif (isset($_POST['magazine_id']) && array_key_exists('difference', $_POST)) {
    $rawDifference = $_POST['difference'];
    $corrections[] = [
        'magazine_id' => (int)$_POST['magazine_id'],
        'difference' => ($rawDifference === '' || $rawDifference === null) ? null : (float)$rawDifference,
    ];
}

if (empty($corrections)) {
    $respondError('Brak danych do korekty magazynu.');
}

// ------------------------------------------------------------------ reguły zakresu
// W zakresie własnym wolno poprawiać WYŁĄCZNIE własny magazyn.
// Brak zapisu do bazy — pilnujemy tego przed transakcją.
if (!$isAdminScope) {
    foreach ($corrections as $correction) {
        if ($correction['magazine_id'] !== $ownMagazineId) {
            $respondError(
                'Brak uprawnień — w trybie normalnym możesz poprawiać tylko stan swojego magazynu.',
                403
            );
        }
    }
}

// ------------------------------------------------------------------ walidacja
if (!in_array($type, $allowedTypes, true)) {
    $respondError('Nieprawidłowy typ komponentu. Dozwolone typy: sku, tht, smd, parts.');
}
if ($deviceId <= 0) {
    $respondError('Nieprawidłowy komponent — brak identyfikatora.');
}

$existingMagazines = [];
foreach ($MsaDB->query(
    "SELECT sub_magazine_id FROM `magazine__list`",
    PDO::FETCH_COLUMN
) as $existingMagazineId) {
    $existingMagazines[(int)$existingMagazineId] = true;
}

$rows = [];
foreach ($corrections as $correction) {
    // Uwaga: id 0 to poprawny magazyn („Produkcja - Cegielskiego”).
    if ($correction['magazine_id'] < 0) {
        $respondError('Nieprawidłowy magazyn — brak identyfikatora.');
    }
    if (!isset($existingMagazines[$correction['magazine_id']])) {
        $respondError('Nie ma magazynu o id ' . $correction['magazine_id'] . '.');
    }
    if ($correction['difference'] === null || !is_finite((float)$correction['difference'])) {
        $respondError('Nieprawidłowa różnica ilości.');
    }
    // Różnica 0 → brak zapisu (kontrakt §4.2 pkt 5).
    if ((float)$correction['difference'] == 0.0) {
        continue;
    }
    $rows[] = $correction;
}

if (empty($rows)) {
    // Nic do zapisania — różnica 0.
    echo json_encode([
        'success' => true,
        'message' => 'Korekta zapisana.',
        'transferGroupId' => 0,
        'items' => 0,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// ------------------------------------------------------------------ zapis (transakcja)
$inputTypeId = 3;
$comment = $isAdminScope
    ? 'Korekta magazynu przez stronę Magazyn (admin)'
    : 'Korekta magazynu przez magazyn użytkownika';

try {
    $MsaDB->db->beginTransaction();

    // Nazwy magazynów do notatki grupy transferów.
    $magazineNames = [];
    foreach ($rows as $row) {
        $magazineRow = $MsaDB->query(
            "SELECT sub_magazine_name FROM `magazine__list` WHERE sub_magazine_id = " . (int)$row['magazine_id'],
            PDO::FETCH_ASSOC
        );
        if (!empty($magazineRow)) {
            $magazineNames[] = (string)$magazineRow[0]['sub_magazine_name'];
        }
    }
    $magazineNameString = implode(', ', array_unique($magazineNames));

    // Jedna grupa transferów dla wszystkich korekt.
    $transferGroupManager = new TransferGroupManager($MsaDB);
    $transferGroupId = $transferGroupManager->createTransferGroup(
        $userId,
        'warehouse_correct',
        ['magazine_name' => $magazineNameString]
    );

    if (!$transferGroupId || (int)$transferGroupId <= 0) {
        throw new \Exception('Nie udało się utworzyć grupy transferów.');
    }

    // Kolumny: verifiedBy tylko dla administratora (jak w poprzedniej wersji).
    $insertColumns = [
        "{$type}_id",
        'sub_magazine_id',
        'qty',
        'input_type_id',
        'comment',
        'transfer_group_id',
    ];
    if ($isAdminScope) {
        $insertColumns[] = 'verifiedBy';
    }

    foreach ($rows as $row) {
        $insertValues = [
            $deviceId,
            (int)$row['magazine_id'],
            (float)$row['difference'],
            $inputTypeId,
            $comment,
            (int)$transferGroupId,
        ];
        if ($isAdminScope) {
            $insertValues[] = $userId;
        }

        $MsaDB->insert('inventory__' . $type, $insertColumns, $insertValues);
    }

    $MsaDB->db->commit();

    echo json_encode([
        'success' => true,
        'message' => 'Korekta zapisana.',
        'transferGroupId' => (int)$transferGroupId,
        'items' => count($rows),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
} catch (\Throwable $e) {
    if ($MsaDB->isInTransaction()) {
        $MsaDB->db->rollback();
    }

    $respondError('Błąd podczas korekty magazynu: ' . $e->getMessage());
}

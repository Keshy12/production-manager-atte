<?php
/**
 * POST handler for the dedicated vendor edit page.
 *
 * Wired at /public_html/components/Admin/Purchase/Vendors/edit/vendor-edit-save.php
 * — a real .php file under public_html/components so the .htaccess
 * POST rule (lines 7-9) stops further rewriting and Apache serves
 * it directly. Returns JSON (Content-Type: application/json) so the
 * client-side AJAX handler on vendor-edit-view.js can show
 * inline errors without a page reload. See AGENTS.md "AJAX endpoints
 * (component-side)".
 *
 * One endpoint handles both create and update:
 *   - `id` absent or <= 0 → CREATE (returns the new id in `new_id`)
 *   - `id` > 0            → UPDATE
 *
 * On a successful CREATE the client receives `edit_url` so it can
 * navigate to the dedicated edit page for the freshly-created
 * vendor (mirrors the cart-view.js / producer-edit-save pattern).
 *
 * Bez JavaScriptu formularz wysyła się zwykłym POST-em (formularz ma
 * `action`), a endpoint odpowiada przekierowaniem 303 z powrotem na
 * kartę dostawcy — komunikat widać wtedy jako baner na stronie.
 *
 * Komunikaty dla użytkownika są po polsku i nigdy nie zawierają
 * treści błędów PDO ani SQLSTATE — te trafiają wyłącznie do logu
 * serwera (B05).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorRepository;
use Atte\Utils\Purchase\Master\EmailDraftRepository;

require_once __DIR__ . '/../../_shared/purchase-format.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// --- Auth gate ----------------------------------------------------------
if (!isset($_SESSION['isAdmin']) || $_SESSION['isAdmin'] !== true) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Brak uprawnień.']);
    exit();
}

// --- Method gate --------------------------------------------------------
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Metoda nieobsługiwana.']);
    exit();
}

/**
 * Zwykły formularz (bez JS) dostaje odpowiedź HTTP 303 zamiast JSON —
 * przeglądarka wraca na kartę dostawcy, gdzie wynik jest widać.
 */
$isAjax = isset($_SERVER['HTTP_X_REQUESTED_WITH'])
    && strtolower((string)$_SERVER['HTTP_X_REQUESTED_WITH']) === 'xmlhttprequest';

$redirectBack = static function (string $id, string $message = '', bool $isError = false): void {
    $target = prx_url('admin/purchase/vendors/edit');
    $target .= '?id=' . rawurlencode($id);
    $target .= $isError ? '&vr_error=' . rawurlencode($message) : '&vr_saved=1';
    header('Location: ' . $target, true, 303);
    exit();
};

/** Odpowiedź JSON albo przekierowanie 303 (formularz bez JS). */
$respond = static function (array $payload, string $id, bool $isError = false): void {
    global $isAjax, $redirectBack;
    if (!$isAjax) {
        $redirectBack($id, (string)($payload['error'] ?? ''), $isError);
    }
    echo json_encode($payload);
    exit();
};

// --- Read & sanitise inputs --------------------------------------------
$id = isset($_POST['id']) && is_scalar($_POST['id']) ? (int)$_POST['id'] : 0;

$readString = static function (string $key): ?string {
    if (!isset($_POST[$key]) || !is_scalar($_POST[$key])) {
        return null;
    }
    $v = trim((string)$_POST[$key]);
    return $v === '' ? null : $v;
};

$name           = $readString('name') ?? '';
$address        = $readString('address');
$additionalData = $readString('additional_data');
$comment        = $readString('comment');
$leadTimeDays   = $_POST['lead_time_days'] ?? null;
$defaultCurrency = $_POST['default_currency'] ?? null;
$preferredRfqDraft = $_POST['preferred_email_draft_rfq_id'] ?? null;
$preferredPoDraft  = $_POST['preferred_email_draft_po_id']  ?? null;

// Radio „Status" wysyła '0' albo '1' — zawsze jako tekst. Porównanie
// ze ścisłą równością z 0 nigdy nie mogło się wykonać (ta sama pułapka
// co B50 po stronie producentów).
$isActiveRaw = $_POST['isActive'] ?? '1';
$isActive = !is_scalar($isActiveRaw) || (string)$isActiveRaw !== '0';

// shop_url: optional; scheme-less input gets https://, only http/https allowed.
try {
    $shopUrl = VendorRepository::normalizeShopUrl($_POST['shop_url'] ?? null);
} catch (\InvalidArgumentException $e) {
    $respond(['success' => false, 'error' => $e->getMessage()], (string)$id, true);
}

// lead_time_days: optional, must be a non-negative integer when present.
if ($leadTimeDays !== null && $leadTimeDays !== '') {
    if (!is_scalar($leadTimeDays) || !is_numeric($leadTimeDays) || (int)$leadTimeDays < 0) {
        $respond(['success' => false, 'error' => 'Czas dostawy musi być nieujemną liczbą.'], (string)$id, true);
    }
    $leadTimeDays = (int)$leadTimeDays;
} else {
    $leadTimeDays = null;
}

// default_currency: wymagane przez schemat (NOT NULL), ale kolumna ma
// po stronie bazy DEFAULT 'PLN' — przyjmujemy pustą wartość i pozwalamy
// repozytorium znormalizować. Trim + limit 8 znaków (szerokość kolumny)
// i fallback 'PLN', żeby wartość zawsze nadawała się do zapisu.
$defaultCurrency = $defaultCurrency === null || !is_scalar($defaultCurrency)
    ? ''
    : trim((string)$defaultCurrency);
if ($defaultCurrency === '') {
    $defaultCurrency = 'PLN';
}
if (mb_strlen($defaultCurrency) > 8) {
    $respond(['success' => false, 'error' => 'Waluta może mieć maksymalnie 8 znaków.'], (string)$id, true);
}
$defaultCurrency = strtoupper($defaultCurrency);

// Preferowane szablony e-mail (RFQ + PO) — wskaźniki FK do globalnego
// katalogu `email_draft`. Picker wysyła id szablonu albo '' (brak
// preferencji). '' / null / 0 → NULL, żeby repozytorium mogło
// zastosować domyślny systemowy szablon kreatora wysyłki.
foreach ([
    'preferred_email_draft_rfq_id' => &$preferredRfqDraft,
    'preferred_email_draft_po_id'  => &$preferredPoDraft,
] as $fieldKey => &$fk) {
    if ($fk === null || !is_scalar($fk) || (int)$fk <= 0) {
        $fk = null;
    } else {
        $fk = (int)$fk;
    }
}
unset($fk);

// --- Validation --------------------------------------------------------
if ($name === '') {
    $respond(['success' => false, 'error' => 'Nazwa dostawcy jest wymagana.'], (string)$id, true);
}

// --- Persist ------------------------------------------------------------
try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorRepository($MsaDB);

    // Wybór w pickerze a preferencja dostawcy to nie to samo.
    // Globalny domyślny dla danego typu dokumentu NIE jest zapisywany
    // jako preferencja — pozostawienie go w pickerze oznacza „dostawca
    // podąża za globalnym domyślnym" (w bazie zostaje NULL). Dzięki
    // temu zmiana domyślnego w module szablonów obejmuje tego
    // dostawcę, a licznik „N dostawców" na liście szablonów nie liczy
    // go jako własnego wyboru. Identyczna reguła żyje w kreatorze
    // wysyłki (documents-send.js → initSelectedDraftFromDoc).
    $edRepo       = new EmailDraftRepository($MsaDB);
    $vrCatalogue  = $edRepo->getActiveIdNameList();
    $vrDefaultIds = $edRepo->getDefaultDraftIds();

    if ($preferredRfqDraft !== null) {
        $vrState = EmailDraftRepository::resolvePickerState('rfq', 0, $vrCatalogue, $vrDefaultIds);
        if ((int)$preferredRfqDraft === (int)$vrState['defaultId']) {
            $preferredRfqDraft = null;   // wybór = globalny domyślny → brak preferencji
        }
    }
    if ($preferredPoDraft !== null) {
        $vrState = EmailDraftRepository::resolvePickerState('po', 0, $vrCatalogue, $vrDefaultIds);
        if ((int)$preferredPoDraft === (int)$vrState['defaultId']) {
            $preferredPoDraft = null;    // wybór = globalny domyślny → brak preferencji
        }
    }

    if ($id <= 0) {
        // CREATE — nazwa nie ma UNIQUE w schemacie, więc duplikaty
        // przyjmujemy (operator deduplikuje na liście). Status idzie
        // RAZEM z nazwą — flaga z formularza nie może być zignorowana
        // (B10).
        $newId = $repo->create(
            $name,
            $address,
            $additionalData,
            $leadTimeDays,
            $comment,
            $defaultCurrency,
            $preferredRfqDraft,
            $preferredPoDraft,
            $shopUrl,
            $isActive
        );
        if (!$isAjax) {
            $redirectBack((string)$newId);
        }
        echo json_encode([
            'success'  => true,
            'message'  => 'Dostawca dodany pomyślnie.',
            'new_id'   => $newId,
            'edit_url' => prx_url('admin/purchase/vendors/edit') . '?id=' . $newId,
        ]);
        exit();
    }

    // UPDATE — wszystkie pola (także `isActive`) w JEDNYM UPDATE'ie,
    // więc nie ma okna, w którym status zostaje nieaktualny (B67).
    $ok = $repo->update(
        $id,
        $name,
        $address,
        $additionalData,
        $leadTimeDays,
        $comment,
        $defaultCurrency,
        $preferredRfqDraft,
        $preferredPoDraft,
        $shopUrl,
        $isActive
    );

    if (!$ok) {
        $respond(
            ['success' => false, 'error' => 'Nie znaleziono dostawcy #' . $id . '.'],
            (string)$id,
            true
        );
    }

    if (!$isAjax) {
        $redirectBack((string)$id);
    }
    echo json_encode([
        'success' => true,
        'message' => 'Zapisano zmiany.',
    ]);
    exit();
} catch (\InvalidArgumentException $e) {
    // Walidacja po stronie repozytorium (pusta nazwa, nieznana waluta) —
    // komunikat jest po polsku i bez szczegółów SQL.
    $respond(['success' => false, 'error' => $e->getMessage()], (string)$id, true);
} catch (\PDOException $e) {
    // Surowy komunikat PDO i SQLSTATE zostają w logu serwera — do
    // przeglądarki nie trafiają (B05).
    error_log('vendor-edit-save PDO error: ' . $e->getMessage() . ' SQLSTATE=' . $e->getCode());
    $respond(
        ['success' => false, 'error' => 'Błąd zapisu w bazie danych. Spróbuj ponownie.'],
        (string)$id,
        true
    );
} catch (\Throwable $e) {
    error_log('vendor-edit-save error: ' . $e->getMessage());
    $respond(
        ['success' => false, 'error' => 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.'],
        (string)$id,
        true
    );
}

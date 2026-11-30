<?php
/**
 * POST handler for the dedicated producer edit page.
 *
 * Wired at /public_html/components/Admin/Purchase/Producers/edit/producer-edit-save.php
 * — a real .php file under public_html/components so the .htaccess
 * POST rule (lines 7-9) stops further rewriting and Apache serves
 * it directly. Returns JSON (Content-Type: application/json) so the
 * client-side AJAX handler on producer-edit-view.js can show
 * inline errors without a page reload. See AGENTS.md "AJAX endpoints
 * (component-side)".
 *
 * One endpoint handles both create and update:
 *   - `id` absent or <= 0 → CREATE (returns the new id in `new_id`
 *     and the `edit_url` of the fresh card)
 *   - `id` > 0            → UPDATE
 *
 * Without JavaScript the form posts here directly (the form carries an
 * `action`), so a plain browser submit must not return a JSON blob —
 * in that case the endpoint redirects back to the edit page (303) and
 * the result is shown as a server-rendered banner.
 *
 * Komunikaty dla użytkownika są po polsku i nigdy nie zawierają
 * treści błędów PDO ani SQLSTATE — te trafiają wyłącznie do logu
 * serwera (B06).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\ProducerRepository;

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
 * przeglądarka wraca na kartę producenta, gdzie wynik jest widać.
 */
$isAjax = isset($_SERVER['HTTP_X_REQUESTED_WITH'])
    && strtolower((string)$_SERVER['HTTP_X_REQUESTED_WITH']) === 'xmlhttprequest';

$redirectBack = static function (string $id, string $message = '', bool $isError = false): void {
    $target = prx_url('admin/purchase/producers/edit');
    $target .= '?id=' . rawurlencode($id);
    $target .= $isError ? '&pr_error=' . rawurlencode($message) : '&pr_saved=1';
    header('Location: ' . $target, true, 303);
    exit();
};

// --- Read & sanitise inputs --------------------------------------------
$id = isset($_POST['id']) && is_scalar($_POST['id']) ? (int)$_POST['id'] : 0;

$name = isset($_POST['name']) && is_scalar($_POST['name'])
    ? trim((string)$_POST['name'])
    : '';

$comment = null;
if (isset($_POST['comment']) && is_scalar($_POST['comment'])) {
    $comment = trim((string)$_POST['comment']);
    if ($comment === '') {
        $comment = null;
    }
}

// Radio „Status" wysyła '0' albo '1' — zawsze jako tekst. Porównanie
// ze ścisłą równością z 0 nigdy nie mogło się wykonać (B50).
$isActiveRaw = $_POST['isActive'] ?? '1';
$isActive = !is_scalar($isActiveRaw) || (string)$isActiveRaw !== '0';

// --- Validation --------------------------------------------------------
if ($name === '') {
    if ($isAjax) {
        echo json_encode(['success' => false, 'error' => 'Nazwa producenta jest wymagana.']);
        exit();
    }
    $redirectBack((string)$id, 'Nazwa producenta jest wymagana.', true);
}

// --- Persist ------------------------------------------------------------
try {
    $MsaDB = MsaDB::getInstance();
    $repo  = new ProducerRepository($MsaDB);

    if ($id <= 0) {
        // CREATE — nazwa musi być unikalna (repo zgłasza duplikat jako
        // InvalidArgumentException) i status idzie razem z nazwą.
        $newId = $repo->create($name, $comment, $isActive);
        if (!$isAjax) {
            $redirectBack((string)$newId);
        }
        echo json_encode([
            'success'  => true,
            'message'  => 'Producent dodany pomyślnie.',
            'new_id'   => $newId,
            'edit_url' => prx_url('admin/purchase/producers/edit') . '?id=' . $newId,
        ]);
        exit();
    }

    // UPDATE — nazwa, komentarz i status w jednym UPDATE'ie, więc
    // nie ma okna, w którym `isActive` zostaje nieaktualny.
    $updated = $repo->update($id, $name, $comment, $isActive);
    if (!$updated) {
        if ($isAjax) {
            echo json_encode(['success' => false, 'error' => 'Nie znaleziono producenta #' . $id . '.']);
            exit();
        }
        $redirectBack((string)$id, 'Nie znaleziono producenta #' . $id . '.', true);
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
    // Walidacja po stronie repozytorium (pusta nazwa, duplikat nazwy) —
    // komunikat jest po polsku i bez szczegółów SQL.
    if ($isAjax) {
        echo json_encode(['success' => false, 'error' => $e->getMessage()]);
        exit();
    }
    $redirectBack((string)$id, $e->getMessage(), true);
} catch (\PDOException $e) {
    // Surowy komunikat PDO i SQLSTATE zostają w logu serwera — do
    // przeglądarki nie trafiają (B06).
    error_log('producer-edit-save PDO error: ' . $e->getMessage() . ' SQLSTATE=' . $e->getCode());
    // MySQL duplicate-entry: SQLSTATE 23000, error code 1062.
    if ($e->getCode() === '23000' || (isset($e->errorInfo[1]) && (int)$e->errorInfo[1] === 1062)) {
        if ($isAjax) {
            echo json_encode(['success' => false, 'error' => 'Producent o tej nazwie już istnieje.']);
            exit();
        }
        $redirectBack((string)$id, 'Producent o tej nazwie już istnieje.', true);
    }
    if ($isAjax) {
        echo json_encode(['success' => false, 'error' => 'Błąd zapisu w bazie danych. Spróbuj ponownie.']);
        exit();
    }
    $redirectBack((string)$id, 'Błąd zapisu w bazie danych. Spróbuj ponownie.', true);
} catch (\Throwable $e) {
    error_log('producer-edit-save error: ' . $e->getMessage());
    if ($isAjax) {
        echo json_encode(['success' => false, 'error' => 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.']);
        exit();
    }
    $redirectBack((string)$id, 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.', true);
}

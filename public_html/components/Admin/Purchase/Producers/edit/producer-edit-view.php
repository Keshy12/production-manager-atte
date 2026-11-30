<?php
/**
 * Dedicated edit/create page for a single producer.
 *
 * Wired at /admin/purchase/producers/edit?id=N (mirrors the
 * vendor-parts/edit convention). Renders the form on GET and lets
 * producer-edit-save.php handle the POST submission.
 *
 * Modes:
 *   - `?id=N` (N > 0) → EDIT existing producer (pre-populated fields)
 *   - absent / id<=0  → CREATE new producer (empty form)
 *
 * Form fields mirror list__producer:
 *   - name (text, required)
 *   - comment (textarea, optional)
 *   - isActive (radio: Aktywny / Nieaktywny, default Aktywny on create)
 *
 * Formularz to trzy osobne karty (każda z ikoną, tytułem i jednym zdaniem
 * opisu): Dane podstawowe (nazwa), Status oraz „Więcej" (komentarz).
 * WSZYSTKIE startują zwinięte i pokazują jednolinijkowe podsumowanie
 * bieżących wartości (tylko do odczytu); kliknięcie nagłówka rozwija
 * edytowalne pola. Podsumowanie leży POZA przyciskiem nagłówka, a odświeża
 * je producer-edit-view.js przy każdej zmianie pola — format musi być
 * identyczny po obu stronach. Wszystkie karty leżą w jednym #prEditForm:
 * zwinięcie karty chowa pola tylko CSS-em, więc serialize() nadal je wysyła.
 *
 * In EDIT mode the header carries an „Artykuły" button with the parts
 * count; it opens a modal (#prVpModal) holding the read-only list of
 * vendor parts using this producer. The list stays server-rendered
 * (no AJAX endpoint, no pagination).
 *
 * On a successful CREATE the JS redirects to ?id=N so the operator
 * lands on the edit page for the freshly-created producer. On a
 * successful UPDATE the JS stays on the page and shows an inline
 * success alert. On validation errors the save endpoint returns
 * JSON and the JS shows an inline alert in #prFormAlertHost.
 *
 * Bez JavaScriptu formularz wysyła się zwykłym POST-em (ma `action`),
 * a endpoint odpowiada przekierowaniem 303 z powrotem na tę stronę
 * z komunikatem (parametry `pr_saved` / `pr_error`).
 *
 * Wygląd: ten sam język co edycja dostawcy (/admin/purchase/vendors/edit) —
 * receipts-ui.css jako baza (tylko do odczytu) + producer-edit-ui.css
 * (świadoma kopia systemu kart dostawcy, prefiks `pre-`). Cała strona
 * stoi w jednej kolumnie o szerokości 75%.
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\ProducerRepository;
use Atte\Utils\Purchase\Master\VendorPartRepository;

require_once __DIR__ . '/../../_shared/purchase-format.php';

$id = (int)($_GET['id'] ?? 0);
$isEditMode = $id > 0;
$producer = null;
$notFound = false;
$producerName = '';
$producerComment = '';
$producerIsActive = true;   // default: Aktywny (only meaningful in create mode)
$vendorParts = [];           // read-only display: vendor parts using this producer

if ($isEditMode) {
    $MsaDB = MsaDB::getInstance();
    $repo  = new ProducerRepository($MsaDB);
    $producer = $repo->getById($id);
    if ($producer === null) {
        // Nie ma takiego producenta — strona pokazuje pusty stan zamiast
        // formularza (który i tak nie miałby czego zapisywać).
        $notFound = true;
    } else {
        $producerName     = $producer->name;
        $producerComment  = $producer->comment ?? '';
        $producerIsActive = $producer->isActive;

        // Jedno zapytanie zamiast dwóch: lista artykułów u dostawców
        // (bez paginacji) i liczba elementów tej listy. Repo zwraca
        // wszystkie wiersze (aktywne i nieaktywne), więc operator widzi
        // pełny obraz — tak jak na liście artykułów u dostawców.
        $vpRepo      = new VendorPartRepository($MsaDB);
        $vendorParts = $vpRepo->getByProducer($id, false);
    }
}

$backUrl = prx_url('admin/purchase/producers');
// Adres endpointu zapisu — używany jako `action` formularza (fallback
// bez JavaScriptu) i jako adres w JS.
$saveUrl = prx_url('public_html/components/Admin/Purchase/Producers/edit/producer-edit-save.php');

// Komunikat z fallbacku bez JS (przekierowanie 303 z endpointu).
$prSaved = isset($_GET['pr_saved']) && $_GET['pr_saved'] === '1';
$prError = isset($_GET['pr_error']) && is_scalar($_GET['pr_error'])
    ? trim((string)$_GET['pr_error'])
    : '';

// Przycisk „Artykuły" w nagłówku: liczba artykułów u dostawców.
$prPartCount = count($vendorParts);
$prPartsFull = $prPartCount . ' ' . prx_count_label($prPartCount, 'artykuł', 'artykuły', 'artykułów');

// ---- Linijki podsumowania zwiniętych kart --------------------------
// Wszystkie karty startują zwinięte, więc podsumowanie musi być gotowe
// przy pierwszym malowaniu strony (bez czekania na JS). producer-edit-view.js
// odświeża te same teksty przy każdej zmianie pola — format musi być
// identyczny po obu stronach.
// Każde podsumowanie to para [html, tekst]: html idzie do strony (z
// <strong> przy nazwie), tekst do atrybutu title (jawna lista „pole: wartość").
$prName = trim($producerName);
$prCom  = prx_summary_one_line(trim($producerComment));

// Dane podstawowe: nazwa.
$prSumBasic = [
    $prName !== '' ? '<strong>' . prx_esc($prName) . '</strong>' : prx_summary_missing('nazwa'),
    'nazwa: ' . ($prName !== '' ? prx_summary_one_line($prName) : '—'),
];

// Status.
$prSumStatusLabel = $producerIsActive ? 'Aktywny' : 'Nieaktywny';
$prSumStatus = [
    '<span class="pre-sum-dot ' . ($producerIsActive ? 'is-on' : 'is-off') . '" aria-hidden="true"></span>'
        . $prSumStatusLabel,
    $prSumStatusLabel,
];

// Więcej: komentarz.
$prSumMore = [
    $prCom !== '' ? prx_esc($prCom) : prx_summary_missing('komentarz'),
    'komentarz: ' . ($prCom !== '' ? $prCom : '—'),
];

?>
<link rel="stylesheet" href="<?= asset('public_html/components/purchases/receipts/receipts-ui.css') ?>">
<link rel="stylesheet" href="<?= asset('public_html/components/Admin/Purchase/Producers/edit/producer-edit-ui.css') ?>">

<div class="rx-page pre-page" id="producerEditView" data-save-url="<?= prx_esc($saveUrl) ?>">

  <!-- Cała strona w jednej kolumnie (75%) — okruszki, nagłówek i
       formularz mają tę samą szerokość. -->
  <div class="pre-column">

    <!-- ===== Ścieżka nawigacji ===== -->
    <nav aria-label="Ścieżka">
        <ol class="rx-crumbs">
            <li><a href="<?= prx_esc($backUrl) ?>">Producenci</a></li>
            <li aria-hidden="true"><i class="bi bi-chevron-right"></i></li>
            <li aria-current="page">
                <?php if ($notFound): ?>
                    Producent #<?= (int)$id ?>
                <?php elseif ($isEditMode): ?>
                    <?= prx_esc($producerName) ?>
                <?php else: ?>
                    Nowy producent
                <?php endif; ?>
            </li>
        </ol>
    </nav>

    <!-- ===== Nagłówek strony ===== -->
    <header class="rx-head">
        <div class="rx-head-main">
            <div class="rx-eyebrow"><i class="bi bi-building"></i> Zamówienia komponentów</div>
            <h1 class="rx-title">
                <?= !$notFound && !$isEditMode ? 'Dodaj producenta' : 'Edytuj producenta' ?>
            </h1>
            <p class="rx-lead">
                <?php if ($notFound): ?>
                    Nie znaleziono producenta #<?= (int)$id ?>.
                <?php elseif ($isEditMode): ?>
                    Nazwa, status i&nbsp;komentarz producenta oraz lista powiązanych artykułów.
                    Zmiany zapisujesz przyciskiem na&nbsp;dole formularza.
                <?php else: ?>
                    Wpisz dane nowego producenta — przypisanie go do&nbsp;artykułów robisz
                    później, w&nbsp;module „Artykuły u&nbsp;dostawców".
                <?php endif; ?>
            </p>
        </div>
        <?php if ($isEditMode && !$notFound): ?>
            <!-- Id producenta + przycisk „Artykuły". Liczba artykułów jest
                 na samym przycisku — widać ją bez otwierania modala.
                 „Wróć do listy" jest w pasku zapisu pod formularzem oraz
                 w okruszkach, więc w nagłówku go nie dublujemy. -->
            <div class="pre-head-links">
                <span class="rx-count pre-head-id" title="Identyfikator producenta">#<?= (int)$producer->id ?></span>
                <button type="button" class="btn pre-rel-btn"
                        data-toggle="modal" data-target="#prVpModal"
                        aria-haspopup="dialog"
                        aria-label="Artykuły producenta: <?= prx_esc($prPartsFull) ?>"
                        title="<?= prx_esc($prPartsFull) ?> — kliknij, aby zobaczyć">
                    <span class="pre-rel-main"><i class="bi bi-box-seam"></i> Artykuły</span>
                    <span class="pre-rel-counts">
                        <span class="pre-rel-chip<?= $prPartCount === 0 ? ' is-zero' : '' ?>">
                            <strong><?= $prPartCount ?></strong>
                            <?= prx_count_label($prPartCount, 'artykuł', 'artykuły', 'artykułów') ?>
                        </span>
                    </span>
                </button>
            </div>
        <?php endif; ?>
    </header>

    <!-- Host na komunikaty AJAX (wynik zapisu). Pusty, dopiero JS wstawia
         tu alert — dlatego osobny, stały punkt zaczepienia. aria-live
         sprawia, że czytnik ekranu ogłasza wynik zapisu. -->
    <div id="prFormAlertHost" class="rx-alerts" role="status" aria-live="polite"></div>

    <!-- Wynik zapisu bez JavaScriptu (przekierowanie 303 z endpointu). -->
    <?php if ($prSaved): ?>
        <div class="alert alert-success" role="status">
            <i class="bi bi-check2-circle"></i> Zapisano zmiany.
        </div>
    <?php endif; ?>
    <?php if ($prError !== ''): ?>
        <div class="alert alert-danger" role="alert">
            <i class="bi bi-exclamation-triangle"></i> <?= prx_esc($prError) ?>
        </div>
    <?php endif; ?>

<?php if ($notFound): ?>

    <!-- ===== Nie ma takiego producenta ===== -->
    <section class="rx-panel pre-panel">
        <div class="rx-empty rx-empty--page">
            <div class="rx-empty-icon rx-empty-icon--danger"><i class="bi bi-exclamation-triangle"></i></div>
            <div class="rx-empty-title">Nie znaleziono producenta</div>
            <div class="rx-empty-text">
                Producent #<?= prx_esc((string)$id) ?> nie istnieje — został usunięty
                albo podano zły identyfikator.
            </div>
            <a href="<?= prx_esc($backUrl) ?>" class="btn btn-sm btn-primary">
                <i class="bi bi-arrow-left"></i> Wróć do listy
            </a>
        </div>
    </section>

<?php else: ?>

    <!-- ================================================================
         Formularz producenta. Wszystkie pola leżą WEWNĄTRZ #prEditForm,
         więc $form.serialize() widzi komplet (id, name, comment, isActive)
         także wtedy, gdy wszystkie karty są zwinięte.
         `action` + `method` sprawiają, że formularz działa też bez
         JavaScriptu — wtedy endpoint przekierowuje z powrotem na tę stronę.
         ================================================================ -->
    <form method="post" id="prEditForm" autocomplete="off" action="<?= prx_esc($saveUrl) ?>">
        <input type="hidden" name="id" value="<?= $isEditMode ? (int)$producer->id : 0 ?>">

        <noscript>
            <div class="alert alert-info">
                JavaScript jest wyłączony — formularz zostanie zapisany zwykłym wysłaniem,
                a po zapisie wrócimy na tę stronę.
            </div>
        </noscript>

        <!-- Wszystkie trzy karty mają ten sam wzór (zwijanie Bootstrap 4):
             <h2> NA ZEWNĄTRZ przycisku (przycisk przyjmuje tylko treść
             frazową), w nim ikona + tytuł + opis + strzałka; pod nagłówkiem
             linijka podsumowania (też poza przyciskiem — długi tekst nie
             ma być nazwą przycisku dla czytnika ekranu); potem ciało
             .collapse. Karty startują ZWINIĘTE (klasa `collapsed` na
             przycisku, brak `show` na ciele). Podsumowanie widać tylko
             przy zwiniętej karcie, opis tylko przy rozwiniętej — patrz
             producer-edit-ui.css. -->

        <!-- Przełącznik wszystkich kart naraz. -->
        <div class="pre-form-tools">
            <button type="button" class="btn rx-link-btn" id="prToggleAllCards">
                <i class="bi bi-arrows-expand" aria-hidden="true"></i>
                <span class="pre-tools-label">Rozwiń wszystko</span>
            </button>
        </div>

<?php
        // Karty formularza — osobne pliki, żeby widok strony nie był
        // plikiem z trzema ekranami treści. Zmienne ($prName, $prSumBasic
        // itd.) są dziedziczone z tego pliku.
        include __DIR__ . '/partials/producer-card-basic.php';
        include __DIR__ . '/partials/producer-card-status.php';
        include __DIR__ . '/partials/producer-card-more.php';
?>

        <!-- ===== Pasek zapisu ===== -->
        <div class="pre-panel-foot">
            <span class="pre-foot-hint">
                <?= $isEditMode
                    ? 'Zmiany zapisujesz przyciskiem po prawej.'
                    : 'Po zapisaniu otworzy się karta nowego producenta.' ?>
            </span>
            <div class="pre-foot-actions">
                <a href="<?= prx_esc($backUrl) ?>" class="btn rx-btn-quiet">
                    <i class="bi bi-arrow-left"></i> Wróć do listy
                </a>
                <button type="submit" class="btn btn-primary pre-save-btn" id="prSubmitBtn">
                    <?php if ($isEditMode): ?>
                        <i class="bi bi-check2-circle"></i> Zapisz zmiany
                    <?php else: ?>
                        <i class="bi bi-plus-circle"></i> Dodaj producenta
                    <?php endif; ?>
                </button>
            </div>
        </div>
    </form>

<?php endif; ?>

  </div><!-- /.pre-column -->

<?php if ($isEditMode && !$notFound): ?>
    <?php include __DIR__ . '/partials/producer-vp-modal.php'; ?>
<?php endif; ?>

</div>

<script src="<?= asset('public_html/components/Admin/Purchase/_shared/purchase-helpers.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Producers/edit/producer-edit-view.js') ?>"></script>

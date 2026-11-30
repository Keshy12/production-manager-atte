<?php
/**
 * Dedicated edit/create page for a single vendor.
 *
 * Wired at /admin/purchase/vendors/edit?id=N (mirrors the
 * producer-edit / vendor-parts/edit convention). Renders the form
 * on GET and lets vendor-edit-save.php handle the POST submission.
 *
 * Modes:
 *   - `?id=N` (N > 0) → EDIT existing vendor (pre-populated fields)
 *   - absent / id<=0  → CREATE new vendor (empty form)
 *
 * Vendor form fields (mirror list__vendor):
 *   - name (required), address, additional_data, lead_time_days,
 *     default_currency (FK → list__currency.id; the form sends the
 *     3-letter ISO code which the repository resolves to the id),
 *     comment, isActive radio,
 *   - preferred_email_draft_rfq_id / preferred_email_draft_po_id
 *     (FK → email_draft.id; NULL = dostawca podąża za globalnym
 *     domyślnym). Sam szablon edytuje się w osobnym module
 *     /admin/purchase/email-drafts — tutaj wskazuje się tylko,
 *     którego użyć.
 *
 * In EDIT mode the page also renders:
 *   - Inline supplier CRUD (form + list) — replaces the old
 *     "Szczegóły" modal. "Dodaj osobę kontaktową" + per-row
 *     "Edytuj" repurpose a single shared form. Zmiany osoby
 *     kontaktowej NIE przeładowują strony (inaczej gubiłyby
 *     niezapisane zmiany w formularzu dostawcy) — lista osób
 *     odświeża się w miejscu (B66).
 *   - Read-only list of vendor parts using this vendor (mirrors
 *     the producer edit page's read-only VPs).
 *   Oba zestawy mieszkają w JEDNYM modalu (#vrRelationsModal)
 *   otwieranym przyciskiem „Powiązania" w nagłówku strony. Liczby
 *   (osoby, artykuły) widać na samym przycisku, bez otwierania
 *   modala.
 *
 * Formularz to cztery osobne karty (każda z ikoną, tytułem i jednym
 * zdaniem opisu): Dane podstawowe, Status, Preferowane szablony
 * wiadomości oraz „Więcej" (rzadkie pola). WSZYSTKIE startują zwinięte
 * i pokazują jednolinijkowe podsumowanie bieżących wartości (tylko do
 * odczytu); kliknięcie nagłówka rozwija edytowalne pola. Podsumowanie
 * leży POZA przyciskiem nagłówka (nie wchodzi do jego nazwy dla
 * czytników ekranu), a odświeża je vendor-edit-view.js przy każdej
 * zmianie pola. Wszystkie karty leżą w jednym #vrEditForm — zwinięcie
 * karty chowa pola tylko CSS-em, więc serialize() nadal je wysyła.
 *
 * Podsumowania kart buduje prx_card_summary() ze wspólnego modułu
 * _shared/purchase-format.php; JS odświeża je przez
 * PurchaseUI.cardSummary() — oba wypisy są bajt w bajt takie same.
 *
 * On a successful CREATE the JS redirects to ?id=N so the operator
 * lands on the edit page for the freshly-created vendor. On a
 * successful UPDATE the JS stays on the page and shows an inline
 * success alert. On validation errors the save endpoint returns
 * JSON and the JS shows an inline alert at the top of the page.
 *
 * Bez JavaScriptu formularz wysyła się zwykłym POST-em (ma `action`),
 * a endpoint odpowiada przekierowaniem 303 z powrotem na tę stronę
 * z komunikatem (parametry `vr_saved` / `vr_error`).
 *
 * Wygląd: ten sam język co lista dostawców (/admin/purchase/vendors) —
 * receipts-ui.css jako baza (tylko do odczytu) + vendor-edit-ui.css.
 * Cała strona stoi w jednej kolumnie o szerokości 75%.
 *
 * Bramka admina jest w index.php (requireAdmin()) — powtórzona tutaj
 * bramka stała się po nagłówku i nigdy się nie wykonywała (B58).
 */
use Atte\DB\MsaDB;
use Atte\Utils\Purchase\Master\VendorRepository;
use Atte\Utils\Purchase\Master\VendorSupplierRepository;
use Atte\Utils\Purchase\Master\CurrencyRepository;
use Atte\Utils\Purchase\Master\EmailDraftRepository;

require_once __DIR__ . '/../../_shared/purchase-format.php';

$id = (int)($_GET['id'] ?? 0);
$isEditMode = $id > 0;
$vendor = null;
$notFound = false;
$vendorName             = '';
$vendorAddress          = '';
$vendorAdditionalData   = '';
$vendorShopUrl          = '';
$vendorLeadTimeDays     = '';
$vendorDefaultCurrency  = 'PLN';
$vendorComment          = '';
$vendorIsActive         = true;   // default: Aktywny (only meaningful in create mode)
$suppliers              = [];     // osoby kontaktowe (licznik w nagłówku)
$vendorPartCount        = 0;      // liczba wszystkich artykułów (przycisk „Powiązania")
$vendorPreferredRfqId   = 0;      // FK → email_draft.id (RFQ); 0 = brak
$vendorPreferredPoId    = 0;      // FK → email_draft.id (PO);  0 = brak

if ($isEditMode) {
    $MsaDB = MsaDB::getInstance();
    $repo  = new VendorRepository($MsaDB);
    $vendor = $repo->getById($id);
    if ($vendor === null) {
        // Nie ma takiego dostawcy — strona pokazuje pusty stan zamiast
        // formularza (który i tak nie miałby czego zapisywać).
        $notFound = true;
    } else {
        $vendorName             = $vendor->name;
        $vendorAddress          = $vendor->address          ?? '';
        $vendorAdditionalData   = $vendor->additionalData   ?? '';
        $vendorShopUrl          = $vendor->shopUrl          ?? '';
        $vendorLeadTimeDays     = $vendor->leadTimeDays     ?? '';
        // Prefer the joined code (string); fall back to 'PLN' if the JOIN
        // somehow missed (e.g. the FK points at an inactive currency row).
        $vendorDefaultCurrency  = $vendor->defaultCurrencyCode ?: 'PLN';
        $vendorComment          = $vendor->comment          ?? '';
        $vendorIsActive         = $vendor->isActive;
        $vendorPartCount        = $repo->countVendorParts($id);

        // Preferowane szablony wiadomości — same wskaźniki (FK), nie treść.
        // Treść żyje w globalnym katalogu /admin/purchase/email-drafts.
        $vendorPreferredRfqId   = (int)($vendor->preferredEmailDraftRfqId ?? 0);
        $vendorPreferredPoId    = (int)($vendor->preferredEmailDraftPoId  ?? 0);

        // Osoby kontaktowe — tylko do licznika w nagłówku. Same wiersze
        // rysuje JS z supplier-list.php (lista musi odświeżać się w
        // miejscu, bez przeładowania strony — B66).
        $vsRepo    = new VendorSupplierRepository($MsaDB);
        $suppliers = $vsRepo->getByVendor($id, false);

        // Lista artykułów u dostawcy NIE jest tu ładowana — dostawca może
        // mieć ich tysiące. Blok „Artykuły u dostawców" w modalu
        // powiązań renderuje się z AJAX-u (edit/vendor-parts-modal-list.php)
        // razem z filtrowaniem i stronicowaniem. W PHP zostaje tylko
        // $vendorPartCount na licznik na przycisku „Powiązania" i w nagłówku modala.
    }
}

// Currency dropdown — always loaded so CREATE mode also offers the
// canonical list. getActiveEnsuring() brings back a stale/inactive
// vendor currency into view rather than rendering a blank select.
// $MsaDB must exist; in edit mode it's set above; in create mode we
// instantiate it now (cheap singleton).
if (!isset($MsaDB)) {
    $MsaDB = MsaDB::getInstance();
}
$currencies = [];
$emailDrafts = [];
$defaultDraftIds = ['rfq' => 0, 'po' => 0];
$vrDraftPickers = [];
$vrCustomDraftCount = 0;
if (!$notFound) {
    $currencies = (new CurrencyRepository($MsaDB))->getActiveEnsuring($vendorDefaultCurrency);

    // Preferowane szablony wiadomości — lekka projekcja {id, name} dla
    // pickerów. Ładowana także w trybie tworzenia, bo preferencję da się
    // ustawić od razu przy zakładaniu dostawcy (create() w repozytorium
    // przyjmuje oba FK). Lista zawiera wyłącznie aktywne szablony; jeśli
    // dostawca wskazuje szablon, który ktoś w międzyczasie wyłączył, jego
    // id nie ma w opcjach i picker pokaże „— brak —". To jest zgodne
    // z zachowaniem kreatora wysyłki, który dla nieaktywnego szablonu i
    // tak wraca do domyślnego systemowego.
    if (!isset($repo)) {
        $repo = new VendorRepository($MsaDB);
    }
    $emailDrafts = $repo->getActiveEmailDrafts();

    // Identyfikatory GLOBALNYCH domyślnych (`email_draft_default`,
    // PK = doc_type → po jednym wskaźniku na typ dokumentu).
    $defaultDraftIds = (new EmailDraftRepository($MsaDB))->getDefaultDraftIds();

    // Dwa niezależne pickery — po jednym na typ dokumentu. Każdy dostaje
    // swój katalog (filtrowany po applies_to tak samo jak katalog
    // kreatora wysyłki) i swoją pozycję: preferencja dostawcy, jeśli
    // nadal jest w katalogu, w przeciwnym razie globalny domyślny.
    // Dzięki temu picker NIGDY nie stoi na „— brak —" — pokazuje szablon,
    // który realnie zostanie użyty przy wysyłce.
    $vrDraftPickers = [
        [
            'id'    => 'vr_pref_draft_rfq',
            'cell'  => 'vrDraftRfqCell',
            'name'  => 'preferred_email_draft_rfq_id',
            'main'  => 'zapytań ofertowych',
            'abbr'  => 'RFQ',
            'type'  => 'rfq',
            'prefId' => $vendorPreferredRfqId,
        ],
        [
            'id'    => 'vr_pref_draft_po',
            'cell'  => 'vrDraftPoCell',
            'name'  => 'preferred_email_draft_po_id',
            'main'  => 'zamówień',
            'abbr'  => 'PO',
            'type'  => 'po',
            'prefId' => $vendorPreferredPoId,
        ],
    ];
    foreach ($vrDraftPickers as &$vrPicker) {
        $vrState = EmailDraftRepository::resolvePickerState(
            $vrPicker['type'],
            (int)$vrPicker['prefId'],
            $emailDrafts,
            $defaultDraftIds
        );
        $vrPicker['options']    = $vrState['options'];
        $vrPicker['selectedId'] = $vrState['selectedId'];
        $vrPicker['defaultId']  = $vrState['defaultId'];

        // „Własny" = wybór dostawcy RÓŻNIĄCY się od domyślnego. Tylko
        // taki liczy chip w nagłówku sekcji: szablon równy domyślnemu
        // to wciąż „podążanie za domyślnym", a nie własny wybór.
        if ($vrPicker['selectedId'] > 0 && $vrPicker['selectedId'] !== $vrPicker['defaultId']) {
            $vrCustomDraftCount++;
        }
    }
    unset($vrPicker);
}

$backUrl = prx_url('admin/purchase/vendors');
// Adres endpointu zapisu — `action` formularza (fallback bez JS) i
// adres w JS.
$saveUrl = prx_url('public_html/components/Admin/Purchase/Vendors/edit/vendor-edit-save.php');

// Komunikat po powrocie z przeładowania (fallback bez JS — przekierowanie
// 303 z endpointu zapisu). Przekazujemy kod, nie dowolny tekst — treść
// siedzi tu, w jednym miejscu.
$vrSaved = isset($_GET['vr_saved']) && $_GET['vr_saved'] === '1';
$vrError = isset($_GET['vr_error']) && is_scalar($_GET['vr_error'])
    ? trim((string)$_GET['vr_error'])
    : '';

// Przycisk „Powiązania" w nagłówku: liczby osób i artykułów.
$vrSupplierCount = count($suppliers);
$vrPartCount     = (int)$vendorPartCount;
$vrRelFull = $vrSupplierCount . ' '
    . prx_count_label($vrSupplierCount, 'osoba kontaktowa', 'osoby kontaktowe', 'osób kontaktowych')
    . ', ' . $vrPartCount . ' '
    . prx_count_label($vrPartCount, 'artykuł', 'artykuły', 'artykułów');

// Karta „Więcej": rzadko używane pola. Licznik w nagłówku mówi, ile z
// nich ma wartość; to, które to są, mówi linijka podsumowania.
$vrMoreValues = [$vendorLeadTimeDays, $vendorShopUrl, $vendorAdditionalData, $vendorComment];
$vrMoreTotal  = count($vrMoreValues);
$vrMoreFilled = 0;
foreach ($vrMoreValues as $vrMoreValue) {
    if (trim((string)$vrMoreValue) !== '') {
        $vrMoreFilled++;
    }
}

// ---- Linijki podsumowania zwiniętych kart --------------------------
// Wszystkie karty startują zwinięte, więc podsumowanie musi być gotowe
// przy pierwszym malowaniu strony (bez czekania na JS). vendor-edit-view.js
// odświeża te same teksty przy każdej zmianie pola — format musi być
// identyczny po obu stronach, dlatego obie strony używają wspólnego
// helpera (prx_card_summary() / PurchaseUI.cardSummary()).
$vrEsc = static function ($s): string {
    return prx_esc($s);
};

// Dane podstawowe: nazwa · waluta · adres.
$vrName = trim($vendorName);
$vrCur  = trim($vendorDefaultCurrency);
$vrAddr = trim($vendorAddress);
$vrSumBasic = prx_card_summary([
    ['label' => 'nazwa',  'kind' => 'strong', 'value' => $vrName],
    ['label' => 'waluta', 'kind' => 'value',  'value' => $vrCur],
    ['label' => 'adres',  'kind' => 'value',  'value' => $vrAddr],
], ' · ', 'vxe-sum-missing');

// Status.
$vrSumStatus = prx_card_summary([
    [
        'label'    => 'Aktywny',
        'labelOff' => 'Nieaktywny',
        'kind'     => 'status',
        'value'    => $vendorIsActive ? '1' : '0',
    ],
], ' · ', 'vxe-sum-missing');

// Preferowane szablony: „RFQ: Nazwa ★ · PO: Nazwa ★" — nazwa szablonu,
// który realnie zostanie użyty, ★ przy globalnym domyślnym. Dane z już
// wczytanego $vrDraftPickers (options / selectedId), bez nowego zapytania.
$vrDraftItems = [];
foreach ($vrDraftPickers as $vrP) {
    $vrLabel = '';
    foreach ($vrP['options'] as $vrO) {
        if ((int)$vrO['id'] === (int)$vrP['selectedId']) {
            $vrLabel = (string)$vrO['name'] . ($vrO['isGlobalDefault'] ? ' ★' : '');
            break;
        }
    }
    $vrDraftItems[] = [
        'label' => $vrP['abbr'],
        'abbr'  => $vrP['abbr'],
        'kind'  => 'draft',
        'value' => $vrLabel,
    ];
}
$vrSumDraft = prx_card_summary($vrDraftItems, ' · ', 'vxe-sum-missing');

// Więcej: czas dostawy · adres sklepu · dane dodatkowe · komentarz. Trzy
// długie pola w linijce to tylko nazwa (wartość jest w tooltipie), więc
// to styl „brak" odróżnia puste od wypełnionego.
$vrLt   = trim((string)$vendorLeadTimeDays);
$vrShop = trim($vendorShopUrl);
$vrAdd  = trim($vendorAdditionalData);
$vrCom  = trim($vendorComment);
$vrSumMore = prx_card_summary([
    ['label' => 'Czas dostawy',  'kind' => 'unit',  'value' => $vrLt,   'unitOne' => 'dzień', 'unitMany' => 'dni'],
    ['label' => 'adres sklepu',  'kind' => 'label', 'value' => $vrShop],
    ['label' => 'dane dodatkowe','kind' => 'label', 'value' => $vrAdd],
    ['label' => 'komentarz',     'kind' => 'label', 'value' => $vrCom],
], ' · ', 'vxe-sum-missing');

?>
<link rel="stylesheet" href="<?= asset('public_html/components/purchases/receipts/receipts-ui.css') ?>">
<link rel="stylesheet" href="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-edit-ui.css') ?>">

<div class="rx-page vxe-page" id="vendorEditView"
     data-save-url="<?= prx_esc($saveUrl) ?>"
     data-vendor-id="<?= $isEditMode && !$notFound ? (int)$vendor->id : 0 ?>">

  <!-- Cała strona w jednej kolumnie (75%) — okruszki, nagłówek,
       formularz i pasek powiązań mają tę samą szerokość. -->
  <div class="vxe-column">

    <!-- ===== Ścieżka nawigacji ===== -->
    <nav aria-label="Ścieżka">
        <ol class="rx-crumbs">
            <li><a href="<?= prx_esc($backUrl) ?>">Dostawcy</a></li>
            <li aria-hidden="true"><i class="bi bi-chevron-right"></i></li>
            <li aria-current="page">
                <?= $isEditMode && !$notFound
                    ? prx_esc($vendorName)
                    : 'Nowy dostawca' ?>
            </li>
        </ol>
    </nav>

    <!-- ===== Nagłówek strony ===== -->
    <header class="rx-head">
        <div class="rx-head-main">
            <div class="rx-eyebrow"><i class="bi bi-truck"></i> Zamówienia komponentów</div>
            <h1 class="rx-title">
                <?= $isEditMode && !$notFound ? 'Edytuj dostawcę' : 'Dodaj dostawcę' ?>
            </h1>
            <p class="rx-lead">
                <?php if ($isEditMode && !$notFound): ?>
                    Dane dostawcy, osoby kontaktowe i&nbsp;powiązane artykuły.
                    Zmiany zapisujesz przyciskiem na&nbsp;dole formularza.
                <?php else: ?>
                    Wpisz dane nowego dostawcy — osoby kontaktowe i&nbsp;artykuły dodasz
                    później, w&nbsp;kartach tego samego dostawcy.
                <?php endif; ?>
            </p>
        </div>
        <?php if ($isEditMode && !$notFound): ?>
            <!-- Id dostawcy + przycisk „Powiązania". Liczby osób i artykułów
                 są na samym przycisku — widać je bez otwierania modala.
                 „Wróć do listy" jest w pasku zapisu pod formularzem oraz
                 w okruszkach, więc w nagłówku go nie dublujemy. -->
            <div class="vxe-head-links">
                <span class="rx-count vxe-head-id" title="Identyfikator dostawcy">#<?= (int)$vendor->id ?></span>
                <button type="button" class="btn vxe-rel-btn"
                        data-toggle="modal" data-target="#vrRelationsModal"
                        aria-haspopup="dialog"
                        aria-label="Powiązania dostawcy: <?= prx_esc($vrRelFull) ?>"
                        title="<?= prx_esc($vrRelFull) ?> — kliknij, aby zobaczyć i edytować">
                    <span class="vxe-rel-main"><i class="bi bi-diagram-3"></i> Powiązania</span>
                    <span class="vxe-rel-counts">
                        <span class="vxe-rel-chip<?= $vrSupplierCount === 0 ? ' is-zero' : '' ?>"
                              id="vrRelSupplierChip">
                            <strong><?= $vrSupplierCount ?></strong>
                            <span class="vxe-rel-chip-label"><?= prx_count_label($vrSupplierCount, 'osoba', 'osoby', 'osób') ?></span>
                        </span>
                        <span class="vxe-rel-chip<?= $vrPartCount === 0 ? ' is-zero' : '' ?>"
                              id="vrRelPartChip">
                            <strong><?= $vrPartCount ?></strong>
                            <span class="vxe-rel-chip-label"><?= prx_count_label($vrPartCount, 'artykuł', 'artykuły', 'artykułów') ?></span>
                        </span>
                    </span>
                </button>
            </div>
        <?php endif; ?>
    </header>

    <!-- Host na komunikaty AJAX (błąd zapisu dostawcy). Pusty,
         dopiero JS wstawia tu alert — dlatego osobny, stały punkt
         zaczepienia zamiast dopisywania do kontenera strony.
         Komunikaty pooperacyjne trafiają do modala — patrz
         #vrModalAlertHost. -->
    <div id="vrFormAlertHost" class="rx-alerts" role="status" aria-live="polite"></div>

    <!-- Wynik zapisu bez JavaScriptu (przekierowanie 303 z endpointu). -->
    <?php if ($vrSaved): ?>
        <div class="alert alert-success" role="status">
            <i class="bi bi-check2-circle"></i> Zapisano zmiany.
        </div>
    <?php endif; ?>
    <?php if ($vrError !== ''): ?>
        <div class="alert alert-danger" role="alert">
            <i class="bi bi-exclamation-triangle"></i> <?= prx_esc($vrError) ?>
        </div>
    <?php endif; ?>

<?php if ($notFound): ?>

    <!-- ===== Nie ma takiego dostawcy ===== -->
    <section class="rx-panel vxe-panel">
        <div class="rx-empty rx-empty--page">
            <div class="rx-empty-icon rx-empty-icon--danger"><i class="bi bi-exclamation-triangle"></i></div>
            <div class="rx-empty-title">Dostawca nie istnieje</div>
            <div class="rx-empty-text">
                Dostawca #<?= prx_esc((string)$id) ?> nie został znaleziony
                albo został usunięty.
            </div>
            <a href="<?= prx_esc($backUrl) ?>" class="btn btn-sm btn-primary">
                <i class="bi bi-arrow-left"></i> Wróć do listy
            </a>
        </div>
    </section>

<?php else: ?>

    <!-- ================================================================
         Formularz dostawcy. Wszystkie pola (także pickery preferowanych
         szablonów) leżą WEWNĄTRZ #vrEditForm, więc $form.serialize()
         widzi komplet — nic nie trzeba doklejać ręcznie do POST-a.
         `action` + `method` sprawiają, że formularz działa też bez
         JavaScriptu — wtedy endpoint przekierowuje z powrotem na tę stronę.
         ================================================================ -->
    <form method="post" id="vrEditForm" autocomplete="off" action="<?= prx_esc($saveUrl) ?>">
        <input type="hidden" name="id" value="<?= $isEditMode ? (int)$vendor->id : 0 ?>">

        <noscript>
            <div class="alert alert-info">
                JavaScript jest wyłączony — formularz zostanie zapisany zwykłym wysłaniem,
                a po zapisie wrócimy na tę stronę.
            </div>
        </noscript>

        <!-- Wszystkie cztery karty mają ten sam wzór (zwijanie Bootstrap 4):
             <h2> NA ZEWNĄTRZ przycisku (przycisk przyjmuje tylko treść
             frazową), w nim ikona + tytuł + opis + strzałka; pod nagłówkiem
             linijka podsumowania (też poza przyciskiem — długi tekst nie
             ma być nazwą przycisku dla czytnika ekranu); potem ciało
             .collapse. Karty startują ZWINIĘTE (klasa `collapsed` na
             przycisku, brak `show` na ciele). Podsumowanie widać tylko
             przy zwiniętej karcie, opis tylko przy rozwiniętej — patrz
             vendor-edit-ui.css. -->

        <!-- Przełącznik wszystkich kart naraz. -->
        <div class="vxe-form-tools">
            <button type="button" class="btn rx-link-btn" id="vrToggleAllCards">
                <i class="bi bi-arrows-expand" aria-hidden="true"></i>
                <span class="vxe-tools-label">Rozwiń wszystko</span>
            </button>
        </div>

<?php
        // Karty formularza — osobne pliki, żeby widok strony nie był
        // plikiem z czterema ekranami treści. Zmienne ($vrName,
        // $vrSumBasic itd.) są dziedziczone z tego pliku.
        include __DIR__ . '/partials/vendor-card-basic.php';
        include __DIR__ . '/partials/vendor-card-status.php';
        include __DIR__ . '/partials/vendor-card-drafts.php';
        include __DIR__ . '/partials/vendor-card-more.php';
?>

        <!-- ===== Pasek zapisu ===== -->
        <div class="vxe-panel-foot">
            <span class="vxe-foot-hint">
                <?= $isEditMode
                    ? 'Zmiany zapisujesz przyciskiem po prawej.'
                    : 'Po zapisaniu otworzy się karta nowego dostawcy.' ?>
            </span>
            <div class="vxe-foot-actions">
                <a href="<?= prx_esc($backUrl) ?>" class="btn rx-btn-quiet">
                    <i class="bi bi-arrow-left"></i> Wróć do listy
                </a>
                <button type="submit" class="btn btn-primary vxe-save-btn" id="vrSubmitBtn">
                    <?php if ($isEditMode): ?>
                        <i class="bi bi-check2-circle"></i> Zapisz zmiany
                    <?php else: ?>
                        <i class="bi bi-plus-circle"></i> Dodaj dostawcę
                    <?php endif; ?>
                </button>
            </div>
        </div>
    </form>

<?php endif; ?>

  </div><!-- /.vxe-column -->

<?php if ($isEditMode && !$notFound): ?>
    <?php include __DIR__ . '/partials/vendor-relations-modal.php'; ?>
<?php endif; ?>

</div>

<script src="<?= asset('public_html/components/Admin/Purchase/_shared/purchase-helpers.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-edit-view.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-form.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-suppliers.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-parts-list.js') ?>"></script>
<script src="<?= asset('public_html/components/Admin/Purchase/Vendors/edit/vendor-modal.js') ?>"></script>

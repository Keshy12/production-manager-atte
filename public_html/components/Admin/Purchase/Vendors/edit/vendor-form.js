/**
 * vendor-form.js — formularz dostawcy na stronie /admin/purchase/vendors/edit.
 *
 * Moduł w obiekcie `window.VendorsEditForm`. Zajmuje się:
 *   1. włączaniem przycisku zapisu (formularz „brudny"),
 *   2. zapisem przez AJAX (vendor-edit-save.php) — z alertem wyniku,
 *   3. zwiniętymi kartami formularza: podsumowanie odświeża się przy
 *      każdej zmianie pola, karta z błędnym polem rozwija się sama,
 *      działa „Rozwiń/Zwiń wszystko",
 *   4. pickerami preferowanych szablonów (RFQ + PO) i chipem liczącym
 *      własne szablony dostawcy.
 *
 * Podsumowania kart buduje PurchaseUI.cardSummary() — ten sam helper,
 * którego PHP-owy odpowiednik (prx_card_summary()) renderuje przy
 * pierwszym malowaniu strony. Oba wypisy muszą być bajt w bajt takie
 * same, stąd jeden wspólny helper zamiast dwóch kopii reguły.
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w module. Nie wolno
 * używać tam `.bind(this)`.
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    const VendorsEditForm = {
        // Odwołanie do obiektu strony (VendorsEdit) — ustawiane w init().
        page: null,

        init: function (page) {
            this.page = page;
            const $form = $('#vrEditForm');
            if ($form.length === 0) { return; }   // „Dostawca nie istnieje"

            this.initDirtyForm($form);
            this.initCards($form);
            this.initDraftPickers($form);
        },

        // ============================================================
        // 1. Przycisk zapisu
        // ============================================================
        initDirtyForm: function ($form) {
            const $submitBtn = $('#vrSubmitBtn');

            // Przycisk startuje wyłączony (HTML renderuje go aktywnego,
            // żeby formularz działał bez JavaScriptu) — włączamy go
            // dopiero po pierwszej zmianie pola.
            $submitBtn.prop('disabled', true);

            $form.on('input change', 'input, select, textarea', function () {
                $submitBtn.prop('disabled', false);
            });

            const saveUrl = $('#vendorEditView').attr('data-save-url')
                || this.page.editUrl('vendor-edit-save.php');

            $form.on('submit', function (e) {
                e.preventDefault();
                const $this = $(this);
                const $submit = $this.find('button[type="submit"]');
                $submit.prop('disabled', true);

                // Wszystkie pola (łącznie z pickerami preferowanych
                // szablonów) leżą wewnątrz #vrEditForm, więc serialize()
                // wystarcza — nic nie trzeba doklejać ręcznie.
                $.ajax({
                    url: saveUrl,
                    type: 'POST',
                    data: $this.serialize(),
                    dataType: 'json',
                })
                .done(function (r) {
                    if (r && r.success) {
                        if (r.edit_url) {
                            // CREATE — przejdź na kartę nowo utworzonego
                            // dostawcy, żeby operator mógł od razu dodać
                            // osoby kontaktowe.
                            window.location.href = r.edit_url;
                            return;
                        }
                        // UPDATE — zostań na stronie, pokaż potwierdzenie.
                        VendorsEdit.flash(r.message || 'Zapisano zmiany.', 'success');
                        $this.trigger('vr:saved');
                        $(window).scrollTop(0);
                    } else {
                        const msg = (r && r.error) ? r.error : 'Nieznany błąd.';
                        VendorsEdit.flash(msg, 'danger');
                        $submit.prop('disabled', false);
                        $(window).scrollTop(0);
                    }
                })
                .fail(function (xhr) {
                    let msg = 'Błąd komunikacji z serwerem.';
                    // Endpoint zawsze odpowiada JSON-em z {success, error}
                    // — próbujemy pokazać jego komunikat także przy błędzie
                    // poziomu HTTP (np. 500 z twardego crasha).
                    try {
                        const r = JSON.parse(xhr.responseText);
                        if (r && r.error) { msg = r.error; }
                    } catch (e) { /* zostaw domyślny komunikat */ }
                    VendorsEdit.flash(msg, 'danger');
                    $submit.prop('disabled', false);
                    $(window).scrollTop(0);
                });
            });
        },

        // ============================================================
        // 2. Zwinięte karty formularza
        // ============================================================
        initCards: function ($form) {
            const $bodies = $form.find('.vxe-card > .collapse');

            // Tekst z pola, bez białych znaków na brzegach.
            function val(selector) {
                return String($(selector).val() == null ? '' : $(selector).val()).trim();
            }

            // ---- Dane podstawowe: nazwa · waluta · adres ----
            function refreshBasicSummary() {
                VendorsEdit.summary('vrBasicSummary', [
                    { label: 'nazwa',  kind: 'strong', value: val('#vr_edit_name') },
                    { label: 'waluta', kind: 'value',  value: val('#vr_edit_currency') },
                    { label: 'adres',  kind: 'value',  value: val('#vr_edit_address') },
                ]);
            }

            // ---- Status ----
            function refreshStatusSummary() {
                VendorsEdit.summary('vrStatusSummary', [
                    {
                        label:    'Aktywny',
                        labelOff: 'Nieaktywny',
                        kind:     'status',
                        value:    $form.find('input[name="isActive"]:checked').val() === '1' ? '1' : '0',
                    },
                ]);
            }

            // ---- Preferowane szablony: „RFQ: Nazwa ★ · PO: Nazwa ★" ----
            // Nazwy z wybranych <option> (★ jest już w ich tekście), nic nie
            // odpytujemy ponownie.
            function refreshDraftSummary() {
                const items = [];
                $form.find('select[name="preferred_email_draft_rfq_id"], select[name="preferred_email_draft_po_id"]')
                    .each(function () {
                        const $sel = $(this);
                        const abbr = $sel.attr('data-abbr') || '';
                        const id = parseInt($sel.val(), 10) || 0;
                        const label = id > 0
                            ? $sel.find('option:selected').text().replace(/\s+/g, ' ').trim()
                            : '';
                        items.push({ label: abbr, abbr: abbr, kind: 'draft', value: label });
                    });
                VendorsEdit.summary('vrDraftSummary', items);
            }

            // ---- Więcej: licznik + które pola są wypełnione ----
            const $moreChip = $('#vrMoreCount');
            const moreTotal = parseInt($moreChip.attr('data-total'), 10) || 0;

            function refreshMoreSummary() {
                const lead = val('#vr_edit_lead_time');
                const shop = val('#vr_edit_shop_url');
                const extra = val('#vr_edit_additional_data');
                const comment = val('#vr_edit_comment');
                VendorsEdit.summary('vrMoreSummary', [
                    { label: 'Czas dostawy',   kind: 'unit',  value: lead,    unitOne: 'dzień', unitMany: 'dni' },
                    { label: 'adres sklepu',   kind: 'label', value: shop },
                    { label: 'dane dodatkowe', kind: 'label', value: extra },
                    { label: 'komentarz',      kind: 'label', value: comment },
                ]);

                // Licznik w nagłówku: liczba wypełnionych z czterech pól.
                const filled = [lead, shop, extra, comment].filter(function (v) { return v !== ''; }).length;
                $moreChip
                    .toggleClass('is-on', filled > 0)
                    .text(filled === 0 ? 'puste' : filled + ' z ' + moreTotal + ' wypełnione');
            }

            function refreshSummaries() {
                refreshBasicSummary();
                refreshStatusSummary();
                refreshDraftSummary();
                refreshMoreSummary();
            }
            $form.on('input change', 'input, select, textarea', refreshSummaries);
            // Po udanym zapisie podsumowania odzwierciedlają to, co zapisano.
            $form.on('vr:saved', refreshSummaries);

            // ---- Walidacja pola w zwiniętej karcie ----
            // `invalid` nie bąbelkuje — nasłuch w fazie przechwytywania.
            // Przeglądarka wysyła `invalid` dla KAŻDEGO błędnego pola, więc
            // licznik czeka, aż otworzą się wszystkie potrzebne karty, i
            // dopiero wtedy raz wywołuje reportValidity() (dymek ląduje na
            // pierwszym błędnym, już widocznym polu).
            let opening = 0;
            $form[0].addEventListener('invalid', function (e) {
                const $body = $(e.target).closest('.vxe-card > .collapse');
                if ($body.length === 0) return;
                if ($body.hasClass('show') || $body.hasClass('collapsing')) return;
                opening++;
                $body.one('shown.bs.collapse', function () {
                    opening--;
                    if (opening === 0) { $form[0].reportValidity(); }
                });
                $body.collapse('show');
            }, true);

            // ---- Picker w świeżo rozwiniętej karcie ----
            // Szerokość to 100% z CSS-a, ale odświeżenie po rozwinięciu to
            // tania siatka bezpieczeństwa (picker był inicjalizowany w
            // ukrytym kontenerze).
            $bodies.on('shown.bs.collapse', function () {
                $(this).find('.selectpicker').selectpicker('refresh');
            });

            // ---- Klik w podsumowanie rozwija kartę ----
            // Cała zwinięta karta jest jednym celem. Podsumowanie jest też
            // dostępne z klawiatury (role="button" + tabindex w PHP), więc
            // Enter i Spacja rozwijają kartę tak samo jak klik (B135).
            // Klawiaturą i czytnikiem ekranu służy też przycisk nagłówka.
            // Zaznaczanie tekstu nie rozwija.
            function toggleCardFromSummary($summary) {
                const sel = window.getSelection ? String(window.getSelection()) : '';
                if (sel !== '') return;
                $summary.closest('.vxe-card').find('> .vxe-card-toggle-h > .vxe-card-head--toggle')[0].click();
            }
            $form.on('click', '.vxe-card-summary', function () {
                toggleCardFromSummary($(this));
            });
            $form.on('keydown', '.vxe-card-summary', function (e) {
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                    e.preventDefault();
                    toggleCardFromSummary($(this));
                }
            });

            // ---- Rozwiń wszystko / Zwiń wszystko ----
            const $toggleAll = $('#vrToggleAllCards');

            function syncToggleAll() {
                const anyClosed = $bodies.not('.show').length > 0;
                $toggleAll.find('.vxe-tools-label').text(anyClosed ? 'Rozwiń wszystko' : 'Zwiń wszystko');
                $toggleAll.find('.bi')
                    .toggleClass('bi-arrows-expand', anyClosed)
                    .toggleClass('bi-arrows-collapse', !anyClosed);
            }
            $bodies.on('shown.bs.collapse hidden.bs.collapse', syncToggleAll);

            $toggleAll.on('click', function () {
                const anyClosed = $bodies.not('.show').length > 0;
                // Tylko karty, które nie są w trakcie animacji.
                $bodies.not('.collapsing').collapse(anyClosed ? 'show' : 'hide');
            });
            syncToggleAll();
        },

        // ============================================================
        // 3. Picker'y preferowanych szablonów
        // ============================================================
        initDraftPickers: function ($form) {
            const $card = $('#vrDraftCard');
            if ($card.length === 0) return;   // tryb bez karty preferencji

            // Tooltip przy tytule sekcji. Popper jest już w headerze, więc
            // wystarczy inicjalizacja zakresowa — globalnego initu projekt
            // nie ma (patrz transfer-view.js, ten sam wzorzec).
            $card.find('[data-toggle="tooltip"]').tooltip();

            const $pickers = $('select[name="preferred_email_draft_rfq_id"], '
                             + 'select[name="preferred_email_draft_po_id"]');
            if ($pickers.length === 0) return;

            // data-width="100%" + data-container="#vrDraft*Cell" + styl
            // rx-picker-btn siedzą już w HTML-u (patrz AGENTS.md — sekcja o
            // bootstrap-select); tutaj dokładamy tylko to, czego nie da się
            // wyrazić atrybutem.
            // size: 8 — lista szablonów rośnie, a picker bez limitu potrafi
            // zasłonić resztę formularza zamiast się przewijać.
            $pickers.selectpicker({
                size: 8,
                noneResultsText: 'Brak szablonu pasującego do {0}',
            });

            // Karta startuje zwinięta, więc pickery inicjalizują się w ukrytym
            // kontenerze. Szerokość (100%) liczy CSS, nie JS, więc to działa;
            // odświeżenie po załadowaniu strony i po każdym rozwinięciu karty
            // (patrz „Zwinięte karty”) jest siatką bezpieczeństwa.
            $(window).on('load', function () {
                $pickers.selectpicker('refresh');
            });

            // Chip w nagłówku sekcji: liczy typy dokumentów, dla których
            // dostawca ma WŁASNY szablon (różny od globalnego domyślnego).
            // `data-default-id` to id globalnego domyślnego dla danego
            // typu — wybór równy domyślnemu to wciąż „podążanie za
            // domyślnym", więc nie liczy się jako własny wybór. Ta sama
            // reguła po stronie serwera (vendor-edit-save.php) zamienia
            // taki wybór na NULL w `list__vendor`.
            function refreshDraftChip() {
                let custom = 0;
                $pickers.each(function () {
                    const def = parseInt($(this).attr('data-default-id'), 10) || 0;
                    const val = parseInt($(this).val(), 10) || 0;
                    if (val > 0 && val !== def) { custom++; }
                });
                $('#vrDraftCount')
                    .toggleClass('is-on', custom > 0)
                    .text(custom === 0 ? 'domyślne' : (custom === 1 ? '1 własny' : custom + ' własne'));
            }

            // Po udanym zapisie licznik w nagłówku sekcji przestaje kłamać
            // o tym, ile własnych szablonów dostawca ma ustawionych.
            $form.on('vr:saved', refreshDraftChip);
        },
    };

    window.VendorsEditForm = VendorsEditForm;
})(window, jQuery);

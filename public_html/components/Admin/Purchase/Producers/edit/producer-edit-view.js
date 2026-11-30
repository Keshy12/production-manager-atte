/**
 * producer-edit-view.js
 *
 * UX helpers for the dedicated producer edit/create page.
 *
 * Three responsibilities:
 *   1. Dirty-form enable — the submit button starts disabled (JS turns
 *      it off on load, so the form still works without JavaScript) and
 *      any user input — typing in a text field, toggling a radio —
 *      enables it. Once enabled, it stays enabled: the AJAX submit
 *      handler re-disables it on click and re-enables it on failure, so
 *      the operator can tweak the form further after an error.
 *   2. AJAX form submit — intercept the form's submit event, POST to
 *      producer-edit-save.php, show the response as an inline alert
 *      (success or error) in #prFormAlertHost. On a successful CREATE,
 *      the response includes `edit_url`; the JS navigates there so the
 *      operator lands on the edit page for the freshly-created
 *      producer. On a successful UPDATE, the JS stays on the page and
 *      shows the success alert (matching the vendor-parts edit flow).
 *   3. Collapsible form cards (all three, collapsed by default)
 *      - PHP renders them collapsed with a one-line read-only summary;
 *        JS keeps each summary live (the markup must stay identical to
 *        the one producer-edit-view.php renders on first paint),
 *        re-opens the card that holds a field the browser rejects, and
 *        drives the "Rozwiń/Zwiń wszystko" link.
 *
 * Podsumowania kart muszą być bajt w bajt takie same, jak te, które
 * renderuje PHP (producer-edit-view.php) — PHP używa htmlspecialchars
 * z ENT_QUOTES, więc JS też używa escAttr() (esc() nie escapuje
 * cudzysłowu).
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    // Katalog, w którym leży ten skrypt — z niego bierzemy adres
    // endpointu zapisu, więc nie ma na sztywno wpisanego prefiksu
    // '/atte_ms_new'.
    const selfUrl = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.split(/[?#]/)[0]
        : '';
    const moduleDir = selfUrl ? selfUrl.replace(/[^/]+$/, '') : '';

    // Timer auto-zamykania alertu — zmienna w domknięciu (nie na
    // obiekcie funkcji).
    let dismissTimer = null;

    // ============================================================
    // Inline alert helper
    // ============================================================
    // Shows the server response message in #prFormAlertHost. Used
    // for both error (red) and success (green) replies. Idempotent:
    // if the alert already exists we just swap its body + kind.
    // Success / info / warning alerts auto-dismiss after a few seconds
    // so the operator can keep working without an extra click. Error
    // alerts stay until the operator dismisses them — the message is
    // action-required.
    function prFlash(message, kind) {
        kind = kind || 'danger';
        let $alert = $('#prFormAlert');
        if ($alert.length === 0) {
            $alert = $(
                '<div id="prFormAlert" class="alert alert-dismissible fade show pre-form-alert is-hidden" role="alert">'
                + '<i class="bi bi-exclamation-triangle"></i> '
                + '<span class="pr-form-alert-text"></span>'
                + '<button type="button" class="close" data-dismiss="alert" aria-label="Zamknij">'
                +   '<span aria-hidden="true">&times;</span>'
                + '</button>'
                + '</div>'
            );
        }
        // .prepend() przenosi istniejący element, więc alert zawsze
        // ląduje w hoście (nawet jeśli Bootstrap go wcześniej odpiął).
        $('#prFormAlertHost').prepend($alert);

        $alert.removeClass('alert-danger alert-success alert-warning alert-info')
              .addClass('alert-' + kind)
              .removeClass('is-hidden');
        $alert.find('.pr-form-alert-text').text(message);

        if (dismissTimer) {
            clearTimeout(dismissTimer);
            dismissTimer = null;
        }
        if (kind === 'success' || kind === 'info' || kind === 'warning') {
            dismissTimer = setTimeout(function() {
                $alert.fadeOut(200, function() { $(this).remove(); });
            }, 3000);
        }
    }

    // ============================================================
    // Zwijane karty formularza (wszystkie trzy)
    // ============================================================
    // Karty startują zwinięte (PHP: `collapsed` na przycisku, bez `show`
    // na ciele) i pokazują jednolinijkowe podsumowanie wartości. Zwinięcie
    // to tylko CSS (Bootstrap collapse, display:none) — pola zostają w DOM
    // i w #prEditForm, więc $form.serialize() wysyła je także ze zwiniętej
    // karty. Tutaj trzy rzeczy:
    //   1. podsumowania żyją razem z polami (i po zapisie, `pr:saved`) —
    //      format musi być identyczny z tym z producer-edit-view.php,
    //   2. jeśli przeglądarka odrzuca pole w zwiniętej karcie (wymagana
    //      nazwa), karta się rozwija i walidacja jest pokazana ponownie —
    //      bez tego submit po cichu nic nie robi, bo przeglądarka nie
    //      może ustawić fokusu na ukrytym polu,
    //   3. „Rozwiń wszystko" / „Zwiń wszystko" + klik w podsumowanie.
    function initCards() {
        const form = document.getElementById('prEditForm');
        if (!form) return;   // „Producent nie istnieje" — brak formularza

        const $form = $(form);
        const $bodies = $form.find('.pre-card > .collapse');

        // Tekst z pola, bez białych znaków na brzegach.
        function val(selector) {
            return String($(selector).val() == null ? '' : $(selector).val()).trim();
        }

        // Wartość do jednej linii (kolejne białe znaki → jedna spacja).
        function oneLine(s) {
            return String(s).replace(/\s+/g, ' ').trim();
        }

        // Ustawia linijkę podsumowania: html (już zabezpieczony przez
        // escAttr()) + title. Bez podanego `title` jest nim sam tekst
        // linijki.
        function setSummary(id, html, title) {
            const $el = $('#' + id);
            $el.html(html);
            $el.attr('title', title === undefined ? $el.text() : title);
        }

        // Pole bez wartości: sama nazwa pola w stylu „brak".
        function missing(name) {
            return '<span class="pre-sum-missing">' + PurchaseUI.escAttr(name) + '</span>';
        }

        // ---- Dane podstawowe: nazwa ----
        function refreshBasicSummary() {
            const name = val('#pr_edit_name');
            setSummary('prBasicSummary',
                name !== '' ? '<strong>' + PurchaseUI.escAttr(name) + '</strong>' : missing('nazwa'),
                'nazwa: ' + (name !== '' ? oneLine(name) : '—'));
        }

        // ---- Status ----
        function refreshStatusSummary() {
            const active = $form.find('input[name="isActive"]:checked').val() === '1';
            setSummary('prStatusSummary',
                '<span class="pre-sum-dot ' + (active ? 'is-on' : 'is-off') + '" aria-hidden="true"></span>'
                + (active ? 'Aktywny' : 'Nieaktywny'));
        }

        // ---- Więcej: komentarz ----
        function refreshMoreSummary() {
            const comment = oneLine(val('#pr_edit_comment'));
            setSummary('prMoreSummary',
                comment !== '' ? PurchaseUI.escAttr(comment) : missing('komentarz'),
                'komentarz: ' + (comment !== '' ? comment : '—'));
        }

        function refreshSummaries() {
            refreshBasicSummary();
            refreshStatusSummary();
            refreshMoreSummary();
        }
        $form.on('input change', 'input, select, textarea', refreshSummaries);
        // Po udanym zapisie podsumowania odzwierciedlają to, co zapisano.
        $form.on('pr:saved', refreshSummaries);

        // ---- Walidacja pola w zwiniętej karcie ----
        // `invalid` nie bąbelkuje — nasłuch w fazie przechwytywania.
        // Przeglądarka wysyła `invalid` dla KAŻDEGO błędnego pola, więc
        // licznik czeka, aż otworzą się wszystkie potrzebne karty, i
        // dopiero potem raz wywołuje reportValidity() (dymek ląduje na
        // pierwszym błędnym, już widocznym polu).
        let opening = 0;
        form.addEventListener('invalid', function(e) {
            const $body = $(e.target).closest('.pre-card > .collapse');
            if ($body.length === 0) return;
            if ($body.hasClass('show') || $body.hasClass('collapsing')) return;
            opening++;
            $body.one('shown.bs.collapse', function() {
                opening--;
                if (opening === 0) { form.reportValidity(); }
            });
            $body.collapse('show');
        }, true);

        // ---- Klik w podsumowanie rozwija kartę ----
        // Cała zwinięta karta jest jednym celem. Podsumowanie jest też
        // dostępne z klawiatury (role="button" + tabindex w PHP), więc
        // Enter i Spacja rozwijają kartę tak samo jak klik (B135).
        // Klawiaturą i czytnikiem ekranu służy też przycisk nagłówka.
        // Zaznaczanie tekstu nie rozwija.
        function toggleCardFromSummary($summary) {
            const sel = window.getSelection ? String(window.getSelection()) : '';
            if (sel !== '') return;
            $summary.closest('.pre-card').find('> .pre-card-toggle-h > .pre-card-head--toggle')[0].click();
        }
        $form.on('click', '.pre-card-summary', function() {
            toggleCardFromSummary($(this));
        });
        $form.on('keydown', '.pre-card-summary', function(e) {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                toggleCardFromSummary($(this));
            }
        });

        // ---- Rozwiń wszystko / Zwiń wszystko ----
        const $toggleAll = $('#prToggleAllCards');

        function syncToggleAll() {
            const anyClosed = $bodies.not('.show').length > 0;
            $toggleAll.find('.pre-tools-label').text(anyClosed ? 'Rozwiń wszystko' : 'Zwiń wszystko');
            $toggleAll.find('.bi')
                .toggleClass('bi-arrows-expand', anyClosed)
                .toggleClass('bi-arrows-collapse', !anyClosed);
        }
        $bodies.on('shown.bs.collapse hidden.bs.collapse', syncToggleAll);

        $toggleAll.on('click', function() {
            const anyClosed = $bodies.not('.show').length > 0;
            // Tylko karty, które nie są w trakcie animacji.
            $bodies.not('.collapsing').collapse(anyClosed ? 'show' : 'hide');
        });
        syncToggleAll();
    }

    // ============================================================
    // Dirty-form enable + AJAX submit
    // ============================================================
    function initForm() {
        const $form = $('#prEditForm');
        if ($form.length === 0) return;   // „Producent nie istnieje"

        const $submitBtn = $('#prSubmitBtn');

        // Przycisk startuje wyłączony (HTML renderuje go aktywnego, żeby
        // formularz działał bez JavaScriptu) — włączamy go dopiero po
        // pierwszej zmianie pola.
        $submitBtn.prop('disabled', true);

        function enableSubmit() { $submitBtn.prop('disabled', false); }
        $form.on('input change', 'input, select, textarea', enableSubmit);

        // Ścieżka do endpointu z katalogu, w którym leży ten skrypt —
        // bez wpisywania prefiksu instalacji na sztywno.
        const saveUrl = $('#producerEditView').attr('data-save-url')
            || (moduleDir + 'producer-edit-save.php');

        $form.on('submit', function(e) {
            e.preventDefault();
            const $this = $(this);
            const $submit = $this.find('button[type="submit"]');
            $submit.prop('disabled', true);

            // Wszystkie pola leżą wewnątrz #prEditForm (także w
            // zwiniętych kartach), więc serialize() wystarcza.
            $.ajax({
                url: saveUrl,
                type: 'POST',
                data: $this.serialize(),
                dataType: 'json',
            })
            .done(function(r) {
                if (r && r.success) {
                    // On CREATE the save endpoint returns edit_url — navigate
                    // there so the operator lands on the edit page for the
                    // freshly-created producer (mirrors the cart-view.js
                    // "open in new tab" pattern, just in same-tab).
                    if (r.edit_url) {
                        window.location.href = r.edit_url;
                        return;
                    }
                    // On UPDATE — stay on the page, show success alert.
                    prFlash(r.message || 'Zapisano zmiany.', 'success');
                    // Podsumowania zwiniętych kart odzwierciedlają zapis.
                    $this.trigger('pr:saved');
                    // Keep the submit button disabled — the form is now
                    // clean against the DB. Any further input re-enables
                    // it via the dirty-form handlers above.
                    $(window).scrollTop(0);
                } else {
                    const msg = (r && r.error) ? r.error : 'Nieznany błąd.';
                    prFlash(msg, 'danger');
                    $submit.prop('disabled', false);
                    $(window).scrollTop(0);
                }
            })
            .fail(function(xhr) {
                let msg = 'Błąd komunikacji z serwerem.';
                // The endpoint always returns JSON with {success, error}
                // — try to surface its message even on HTTP-level failures
                // (e.g. 500 from a hard crash that bypassed the catch).
                try {
                    const r = JSON.parse(xhr.responseText);
                    if (r && r.error) { msg = r.error; }
                } catch (e) { /* leave default */ }
                prFlash(msg, 'danger');
                $submit.prop('disabled', false);
                $(window).scrollTop(0);
            });
        });
    }

    $(document).ready(function () {
        initForm();
        initCards();
    });
})(window, jQuery);

/**
 * vendor-edit-view.js — bootstrap strony edycji dostawcy.
 *
 * Wspólna przestrzeń nazw dla czterech modułów tej strony:
 *   vendor-form.js       — formularz dostawcy (zapis, karty, podsumowania),
 *   vendor-suppliers.js  — osoby kontaktowe w modalu powiązań,
 *   vendor-parts-list.js — lista artykułów u dostawcy w tym samym modalu,
 *   vendor-modal.js      — zachowanie modalu powiązań.
 *
 * Moduły dołączają się do `window.VendorsEdit` i NIE mają własnych
 * globalnych. Bootstrap wywołuje ich init() po załadowaniu dokumentu
 * (skrypty są wstrzykiwane na końcu body, więc wszystkie moduły są już
 * zdefiniowane).
 *
 * Adresy endpointów bierze się z adresu własnego skryptu (document.currentScript.src)
 * — nigdy na sztywno z prefiksem '/atte_ms_new' (B69).
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w module. Nie wolno
 * używać tam `.bind(this)` — nadpisałoby `this` elementu obiektem
 * modułu i `$(this).attr(...)` zwracałoby undefined.
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    // Katalog, w którym leży ten skrypt — z niego bierzemy adresy
    // endpointów z katalogu edit/ (…/Vendors/edit/…). Adres musi być
    // odczytany TU, w czasie wykonania skryptu: w `$(document).ready()`
    // `document.currentScript` jest już null.
    const selfUrl = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.split(/[?#]/)[0]
        : '';
    const editDir = selfUrl ? selfUrl.replace(/[^/]+$/, '') : '';
    // Katalog nadrzędny: …/Admin/Purchase/Vendors/
    const moduleDir = editDir ? editDir.replace(/edit\/$/, '') : '';

    const VendorsEdit = {
        // ---------- state ----------
        vendorId: 0,
        // Katalog endpointów z katalogu edit/ (…/Vendors/edit/…).
        editDir: editDir,
        // Katalog endpointów supplier-*.php (…/Vendors/).
        moduleDir: moduleDir,

        // Timer auto-zamykania alertu — zmienna w domknięciu.
        dismissTimer: null,

        // ============================================================
        // Bootstrap
        // ============================================================
        init: function () {
            const $view = $('#vendorEditView');
            if ($view.length === 0) { return; }

            this.vendorId = parseInt($view.attr('data-vendor-id'), 10) || 0;

            if (window.VendorsEditForm && window.VendorsEditForm.init) {
                window.VendorsEditForm.init(this);
            }
            if (window.VendorsEditSuppliers && window.VendorsEditSuppliers.init) {
                window.VendorsEditSuppliers.init(this);
            }
            if (window.VendorsEditParts && window.VendorsEditParts.init) {
                window.VendorsEditParts.init(this);
            }
            if (window.VendorsEditModal && window.VendorsEditModal.init) {
                window.VendorsEditModal.init(this);
            }
        },

        // ============================================================
        // Pomocniki
        // ============================================================

        /** Adres endpointu w katalogu edit/ (np. vendor-edit-save.php). */
        editUrl: function (file) {
            return this.editDir + file;
        },

        /** Adres endpointu w katalogu Vendors/ (np. supplier-add.php). */
        moduleUrl: function (file) {
            return this.moduleDir + file;
        },

        /**
         * Komunikat na stronie (błąd zapisu, potwierdzenie).
         * Idempotentny: jeśli alert już istnieje, podmieniamy tylko
         * treść i rodzaj. Alerty success / info / warning znikają same
         * po kilku sekundach; błędy zostają, bo wymagają reakcji.
         *
         * Gdzie wstawić alert: wewnątrz modala powiązań (gdy jest
         * otwarty) albo na górze strony — inaczej zasłona modala
         * zakryłaby komunikat.
         */
        flash: function (message, kind) {
            const alertKind = kind || 'danger';
            let $alert = $('#vrFormAlert');
            if ($alert.length === 0) {
                $alert = $(
                    '<div id="vrFormAlert" class="alert alert-dismissible fade show vxe-form-alert is-hidden" role="alert">'
                    + '<i class="bi bi-exclamation-triangle"></i> '
                    + '<span class="vr-form-alert-text"></span>'
                    + '<button type="button" class="close" data-dismiss="alert" aria-label="Zamknij">'
                    +   '<span aria-hidden="true">&times;</span>'
                    + '</button>'
                    + '</div>'
                );
            }
            // .prepend() przenosi istniejący element, więc alert zawsze
            // ląduje w hoście (nawet jeśli Bootstrap go wcześniej odpiął).
            const $modal = $('#vrRelationsModal');
            const $host = ($modal.length && $modal.hasClass('show'))
                ? $('#vrModalAlertHost')
                : $('#vrFormAlertHost');
            $host.prepend($alert);

            $alert.removeClass('alert-danger alert-success alert-warning alert-info')
                  .addClass('alert-' + alertKind)
                  .removeClass('is-hidden');
            $alert.find('.vr-form-alert-text').text(message);

            if (this.dismissTimer) {
                clearTimeout(this.dismissTimer);
                this.dismissTimer = null;
            }
            if (alertKind === 'success' || alertKind === 'info' || alertKind === 'warning') {
                this.dismissTimer = setTimeout(function () {
                    $alert.fadeOut(200, function () { $(this).remove(); });
                }, 3000);
            }
        },

        /**
         * Ustawia linijkę podsumowania zwiniętej karty.
         * `html` idzie do .html(), `title` do atrybutu title.
         */
        setSummary: function (id, html, title) {
            const $el = $('#' + id);
            $el.html(html);
            $el.attr('title', title === undefined ? $el.text() : title);
        },

        /**
         * Buduje podsumowanie karty ze wspólnego helpera — ten sam
         * format co po stronie serwera (prx_card_summary()).
         */
        summary: function (id, items) {
            const pair = PurchaseUI.cardSummary(items, ' · ', 'vxe-sum-missing');
            this.setSummary(id, pair[0], pair[1]);
        },
    };

    window.VendorsEdit = VendorsEdit;
    $(document).ready(function () { VendorsEdit.init(); });
})(window, jQuery);

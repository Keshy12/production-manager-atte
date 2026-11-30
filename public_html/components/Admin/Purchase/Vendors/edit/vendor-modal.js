/**
 * vendor-modal.js — modal powiązań na stronie /admin/purchase/vendors/edit.
 *
 * Moduł w obiekcie `window.VendorsEditModal`. Zajmuje się:
 *   1. otwieraniem modalu po powrocie z przeładowania (#vrRelations),
 *   2. ładowaniem listy artykułów u dostawcy przy pierwszym otwarciu
 *      (potem lista jest już w pamięci modułu VendorParts),
 *   3. zwracaniem fokusu do przycisku, który otworzył modal, po jego
 *      zamknięciu (a11y).
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w module. Nie wolno
 * używać tam `.bind(this)`.
 */
(function (window, $) {
    'use strict';

    const VendorsEditModal = {
        page: null,
        partsLoaded: false,

        init: function (page) {
            this.page = page;
            const $modal = $('#vrRelationsModal');
            if ($modal.length === 0) return;   // tryb tworzenia: brak modala

            // Powrót po zmianie osoby kontaktowej (kiedyś pełne
            // przeładowanie): modal ma być znowu otwarty.
            if (window.location.hash === '#vrRelations') {
                $modal.modal('show');
            }

            // Pierwsze otwarcie ładuje listę artykułów — później modal
            // jest już wczytany, więc nie odpytujemy drugi raz.
            $modal.on('shown.bs.modal', function () {
                if (VendorsEditModal.partsLoaded) { return; }
                VendorsEditModal.partsLoaded = true;
                if (window.VendorsEditParts) {
                    window.VendorsEditParts.load(1);
                }
            });

            // Fokus wraca do przycisku, który otworzył modal.
            $modal.on('hidden.bs.modal', function () {
                const $opener = $(this).data('vr-opener');
                if ($opener && $opener.length) {
                    $opener.trigger('focus');
                }
            });

            // Zapamiętujemy przycisk otwierający — powrót fokusu po
            // zamknięciu modalu (a11y).
            $(document).on('click', '[data-target="#vrRelationsModal"]', function () {
                $modal.data('vr-opener', $(this));
            });
        },
    };

    window.VendorsEditModal = VendorsEditModal;
})(window, jQuery);

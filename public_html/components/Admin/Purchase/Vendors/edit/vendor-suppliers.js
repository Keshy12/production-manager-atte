/**
 * vendor-suppliers.js — osoby kontaktowe dostawcy (modal powiązań).
 *
 * Moduł w obiekcie `window.VendorsEditSuppliers`. Zajmuje się:
 *   1. wczytaniem listy osób (supplier-list.php) i rysowaniem wierszy,
 *   2. dodaniem / edycją osoby jednym formularzem (formularz jest
 *      POZA #vrEditForm, więc serialize() dostawcy go nie obejmuje),
 *   3. zmianą statusu osoby (potwierdzenie paskiem w modalu, nie drugim
 *      modem — Bootstrap 4 daje wtedy dwie zasłony i wygląda to zepsute).
 *
 * KLUCZOWA ZMIANA: po każdej mutacji lista odświeża się W MIEJSCU.
 * Wcześniej strona się przeładowywała, co gubiło niezapisane zmiany w
 * formularzu dostawcy (B66). Wierszy nie ma już w HTML — renderer jest
 * tutaj, więc w atrybutach wiersza nie ma kopii danych (B174).
 *
 * Liczniki (osoby w nagłówku modala, chip w bloku, chip na przycisku
 * „Powiązania") aktualizują się po każdej zmianie.
 *
 * UWAGA (pułapka z P5): w handlerach delegowanych `this` = kliknięty
 * element (jQuery tak ustawia), a logika strony żyje w module. Nie wolno
 * używać tam `.bind(this)`.
 */
(function (window, $) {
    'use strict';

    const PurchaseUI = window.PurchaseUI;

    const VendorsEditSuppliers = {
        // Odwołanie do obiektu strony (VendorsEdit) — ustawiane w init().
        page: null,
        // Ostatnio wczytane osoby — trzymane w JS, żeby przycisk
        // „Edytuj" mógł wypełnić formularz bez dodatkowego zapytania.
        rows: [],

        init: function (page) {
            this.page = page;
            const $form = $('#vrSupplierForm');
            if ($form.length === 0) return;   // tryb tworzenia: brak osób

            this.bindEvents();
            this.load();
        },

        // ============================================================
        // Dane
        // ============================================================

        load: function () {
            const page = this.page;
            $.ajax({
                url: page.moduleUrl('supplier-list.php'),
                type: 'POST',
                data: { vendor_id: page.vendorId },
                dataType: 'json',
            })
            .done(function (r) {
                if (!r || !r.success) {
                    VendorsEdit.flash((r && r.error) || 'Nie udało się wczytać osób kontaktowych.', 'danger');
                    return;
                }
                VendorsEditSuppliers.rows = r.rows || [];
                VendorsEditSuppliers.render();
            })
            .fail(function (xhr) {
                let msg = 'Błąd komunikacji z serwerem.';
                try {
                    const r = JSON.parse(xhr.responseText);
                    if (r && r.error) { msg = r.error; }
                } catch (e) { /* zostaw domyślny komunikat */ }
                VendorsEdit.flash(msg, 'danger');
            });
        },

        // ============================================================
        // Render
        // ============================================================

        render: function () {
            const rows = this.rows;
            const $tbody = $('#vrSupplierTBody');

            if (rows.length === 0) {
                $tbody.empty();
                $('#vrSupplierEmpty')
                    .html('<div class="rx-empty rx-empty--compact">' +
                        '<div class="rx-empty-icon"><i class="bi bi-person-lines-fill"></i></div>' +
                        '<div class="rx-empty-title">Brak osób kontaktowych</div>' +
                        '<div class="rx-empty-text">' +
                        'Ten dostawca nie ma jeszcze przypisanych osób kontaktowych.</div>' +
                        '</div>')
                    .prop('hidden', false);
            } else {
                $('#vrSupplierEmpty').prop('hidden', true).empty();
                $tbody.html(rows.map(this.renderRow).join(''));
            }

            this.updateCounts(rows.length);
        },

        renderRow: function (s) {
            const isActive = s.isActive === true || s.isActive === 1 || s.isActive === '1';
            const rowClass = isActive ? 'vr-supplier-row--active' : 'vr-supplier-row--inactive';
            // Status: tak samo jak na liście dostawców — neutralny
            // szary, nigdy czerwony (czerwień w tej tabeli oznaczałaby
            // „błąd"). Ten sam kolor na liście i w modalu (B175).
            const statusBadge = isActive
                ? '<span class="rx-badge rx-badge--green">Aktywna</span>'
                : '<span class="rx-badge">Wyłączona</span>';

            const name = s.name == null ? '' : String(s.name);
            const comment = (s.comment == null ? '' : String(s.comment)).trim();
            const commentCell = comment !== ''
                ? '<small class="vr-vp-comment" title="' + PurchaseUI.escAttr(comment) + '">' +
                    '<i class="bi bi-journal-text"></i> ' + PurchaseUI.esc(comment) + '</small>'
                : '<span class="text-muted">—</span>';

            return '<tr class="' + rowClass + '" data-id="' + PurchaseUI.esc(s.id) + '">' +
                '<td>' + PurchaseUI.esc(name) + '</td>' +
                '<td>' + PurchaseUI.esc(s.jobTitle || '') + '</td>' +
                '<td>' + PurchaseUI.esc(s.phone || '') + '</td>' +
                '<td>' + PurchaseUI.esc(s.email || '') + '</td>' +
                '<td>' + commentCell + '</td>' +
                '<td class="text-center">' + statusBadge + '</td>' +
                '<td>' +
                    '<div class="btn-group btn-group-sm" role="group">' +
                        '<button type="button" class="btn rx-btn-quiet vr-supplier-edit-btn"' +
                            ' data-id="' + PurchaseUI.esc(s.id) + '"' +
                            ' title="Edytuj" aria-label="Edytuj osobę kontaktową ' + PurchaseUI.escAttr(name) + '">' +
                            '<i class="bi bi-pencil"></i>' +
                        '</button>' +
                        '<button type="button" class="btn rx-btn-quiet vr-supplier-toggle-btn"' +
                            ' data-id="' + PurchaseUI.esc(s.id) + '"' +
                            ' data-is-active="' + (isActive ? '1' : '0') + '"' +
                            ' data-name="' + PurchaseUI.escAttr(name) + '"' +
                            ' title="' + (isActive ? 'Wyłącz' : 'Włącz') + '"' +
                            ' aria-label="' + (isActive ? 'Wyłącz' : 'Włącz') + ' osobę kontaktową ' + PurchaseUI.escAttr(name) + '">' +
                            '<i class="bi bi-' + (isActive ? 'x-circle' : 'check-circle') + '"></i>' +
                        '</button>' +
                    '</div>' +
                '</td>' +
            '</tr>';
        },

        // Liczniki osób: chip w bloku, chip w nagłówku modala i chip na
        // przycisku „Powiązania" w nagłówku strony.
        updateCounts: function (total) {
            const label = PurchaseUI.plural(total, 'osoba', 'osoby', 'osób');
            $('#vrSupplierCountChip').text(total);
            $('#vrModalSupplierChip').text(total + ' ' + label);
            $('#vrRelSupplierChip strong').text(total);
            $('#vrRelSupplierChip .vxe-rel-chip-label').text(label);
            $('#vrRelSupplierChip').toggleClass('is-zero', total === 0);
        },

        // ============================================================
        // Formularz osoby kontaktowej
        // ============================================================

        resetForm: function () {
            const $form = $('#vrSupplierForm');
            $form[0].reset();
            $('#vrSupplierId').val('');
            // Nowa osoba domyślnie aktywna.
            $form.find('input[name="supplierIsActive"][value="1"]').prop('checked', true);
            $('#vrSupplierSubmitBtn').prop('disabled', true);
            $('#vrSupplierFormTitle').text('Dodaj osobę kontaktową');
            $('#vrSupplierTBody tr.vr-supplier-row--editing').removeClass('vr-supplier-row--editing');
        },

        showForm: function () {
            $('#vrSupplierForm').removeClass('d-none');
            $('#vrSupplierCancelBtn').removeClass('d-none');
            // Formularz mieszka w modalu powiązań — jeśli modal jest
            // zamknięty, trzeba go otworzyć.
            const $modal = $('#vrRelationsModal');
            if ($modal.length && !$modal.hasClass('show')) {
                $modal.modal('show');
            }
        },

        hideForm: function () {
            $('#vrSupplierForm').addClass('d-none');
            $('#vrSupplierCancelBtn').addClass('d-none');
        },

        // Przewinięcie formularza osoby kontaktowej na widok. Formularz
        // siedzi w przewijanym .modal-body, więc przewijamy właśnie
        // jego, a nie okno strony (które przy otwartym modalu stoi).
        scrollFormIntoView: function () {
            const $body = $('#vrRelationsModal .modal-body');
            if ($body.length === 0) {
                $('html, body').animate({ scrollTop: $('#vrSupplierForm').offset().top - 80 }, 200);
                return;
            }
            const top = $('#vrSupplierForm').offset().top - $body.offset().top + $body.scrollTop() - 12;
            $body.animate({ scrollTop: top }, 200);
        },

        // ============================================================
        // Zdarzenia
        // ============================================================

        bindEvents: function () {
            const $supplierForm = $('#vrSupplierForm');

            // Dirty-form enable dla formularza osoby — niezależny od
            // przycisku zapisu dostawcy, żeby się nie graliły.
            $supplierForm.on('input change', 'input, select, textarea', function () {
                $('#vrSupplierSubmitBtn').prop('disabled', false);
            });

            // ---- Edytuj wiersz ----
            // Wypełniamy formularz danymi z pamięci (rows), bez
            // atrybutu data-supplier-json w HTML (B174).
            $(document).on('click', '.vr-supplier-edit-btn', function () {
                const id = parseInt($(this).attr('data-id'), 10) || 0;
                const data = VendorsEditSuppliers.findById(id);
                if (!data) {
                    VendorsEdit.flash('Nie udało się wczytać danych osoby kontaktowej.', 'danger');
                    return;
                }

                $('#vrSupplierId').val(data.id);
                $('#vr_supplier_name').val(data.name || '');
                $('#vr_supplier_job_title').val(data.jobTitle || '');
                $('#vr_supplier_phone').val(data.phone || '');
                $('#vr_supplier_email').val(data.email || '');
                $('#vr_supplier_comment').val(data.comment || '');

                const activeVal = data.isActive ? '1' : '0';
                $supplierForm.find('input[name="supplierIsActive"]').each(function () {
                    $(this).prop('checked', $(this).val() === activeVal);
                });

                // Wyróżnij edytowany wiersz; usuń poprzednie wyróżnienie.
                $('#vrSupplierTBody tr.vr-supplier-row--editing').removeClass('vr-supplier-row--editing');
                $('#vrSupplierTBody tr[data-id="' + data.id + '"]').addClass('vr-supplier-row--editing');

                $('#vrSupplierSubmitBtn').prop('disabled', false);
                $('#vrSupplierFormTitle').text('Edytuj osobę kontaktową #' + data.id);

                // Formularz jest domyślnie ukryty — odsłaniamy go, żeby
                // operator mógł od razu poprawić dane.
                VendorsEditSuppliers.showForm();
                VendorsEditSuppliers.scrollFormIntoView();
                $('#vr_supplier_name').trigger('focus');
            });

            $('#vrSupplierCancelBtn').on('click', function () {
                VendorsEditSuppliers.resetForm();
                VendorsEditSuppliers.hideForm();
            });

            // ---- Dodaj osobę kontaktową ----
            $('#vrSupplierAddBtn').on('click', function () {
                VendorsEditSuppliers.resetForm();
                VendorsEditSuppliers.showForm();
                $('#vr_supplier_name').trigger('focus');
            });

            // ---- Zapis formularza osoby ----
            $supplierForm.on('submit', function (e) {
                e.preventDefault();
                const id = $('#vrSupplierId').val();
                const data = {
                    vendor_id: $('#vrSupplierVendorId').val(),
                    name:      $('#vr_supplier_name').val().trim(),
                    job_title: $('#vr_supplier_job_title').val().trim(),
                    phone:     $('#vr_supplier_phone').val().trim(),
                    email:     $('#vr_supplier_email').val().trim(),
                    comment:   $('#vr_supplier_comment').val().trim(),
                    isActive:  $supplierForm.find('input[name="supplierIsActive"]:checked').val(),
                };
                if (!data.name) {
                    VendorsEdit.flash('Imię i nazwisko jest wymagane.', 'warning');
                    return;
                }
                if (id) { data.id = id; }

                const endpoint = id ? 'supplier-update.php' : 'supplier-add.php';
                $('#vrSupplierSubmitBtn').prop('disabled', true);

                $.ajax({
                    url: VendorsEdit.moduleUrl(endpoint),
                    type: 'POST',
                    data: data,
                    dataType: 'json',
                })
                .done(function (r) {
                    if (r && r.success) {
                        // Lista odświeża się w miejscu — strona NIE
                        // przeładowuje się, więc niezapisane zmiany w
                        // formularzu dostawcy zostają (B66).
                        VendorsEditSuppliers.resetForm();
                        VendorsEditSuppliers.hideForm();
                        VendorsEdit.flash(id ? 'Zapisano osobę kontaktową.' : 'Dodano osobę kontaktową.', 'success');
                        VendorsEditSuppliers.load();
                    } else {
                        VendorsEdit.flash((r && r.error) ? r.error : 'Nieznany błąd.', 'danger');
                        $('#vrSupplierSubmitBtn').prop('disabled', false);
                    }
                })
                .fail(function (xhr) {
                    let msg = 'Błąd komunikacji z serwerem.';
                    try {
                        const r = JSON.parse(xhr.responseText);
                        if (r && r.error) { msg = r.error; }
                    } catch (e) { /* zostaw domyślny komunikat */ }
                    VendorsEdit.flash(msg, 'danger');
                    $('#vrSupplierSubmitBtn').prop('disabled', false);
                });
            });

            // ---- Zmiana statusu osoby ----
            $(document).on('click', '.vr-supplier-toggle-btn', function () {
                const id       = $(this).attr('data-id');
                const isActive = $(this).attr('data-is-active') === '1';
                const name     = $(this).attr('data-name') || '';
                const verb     = isActive ? 'wyłączyć' : 'włączyć';
                $('#vrToggleSupplierId').val(id);
                $('#vrToggleSupplierIsActive').val(isActive ? '0' : '1');
                $('#vrToggleSupplierBody').html(
                    'Czy na pewno chcesz <b>' + verb + '</b> osobę <b>'
                    + PurchaseUI.esc(name) + '</b>?'
                );
                $('#vrToggleConfirm').removeClass('d-none');
                $('#vrConfirmToggleSupplier').trigger('focus');
            });

            $('#vrCancelToggleSupplier').on('click', function () {
                $('#vrToggleConfirm').addClass('d-none');
            });

            $('#vrConfirmToggleSupplier').on('click', function () {
                const id       = parseInt($('#vrToggleSupplierId').val(), 10);
                const isActive = $('#vrToggleSupplierIsActive').val() === '1';
                $('#vrToggleConfirm').addClass('d-none');
                $.ajax({
                    url: VendorsEdit.moduleUrl('supplier-toggle-active.php'),
                    type: 'POST',
                    data: { id: id, isActive: isActive ? 1 : 0 },
                    dataType: 'json',
                })
                .done(function (r) {
                    if (r && r.success) {
                        VendorsEdit.flash('Zmieniono status osoby kontaktowej.', 'success');
                        VendorsEditSuppliers.load();
                    } else {
                        VendorsEdit.flash((r && r.error) ? r.error : 'Błąd.', 'danger');
                    }
                })
                .fail(function (xhr) {
                    let msg = 'Błąd komunikacji z serwerem.';
                    try {
                        const r = JSON.parse(xhr.responseText);
                        if (r && r.error) { msg = r.error; }
                    } catch (e) { /* zostaw domyślny komunikat */ }
                    VendorsEdit.flash(msg, 'danger');
                });
            });
        },

        findById: function (id) {
            for (let i = 0; i < this.rows.length; i++) {
                if (parseInt(this.rows[i].id, 10) === id) {
                    return this.rows[i];
                }
            }
            return null;
        },
    };

    window.VendorsEditSuppliers = VendorsEditSuppliers;
})(window, jQuery);

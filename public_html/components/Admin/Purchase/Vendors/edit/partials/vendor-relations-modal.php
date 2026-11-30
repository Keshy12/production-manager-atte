<?php
/**
 * Modal „Powiązania" na stronie /admin/purchase/vendors/edit.
 *
 * Część widoku vendor-edit-view.php — osobny plik, bo modal to
 * kilkaset linii markupu (formularz osoby kontaktowej, tabela osób,
 * blok artykułów u dostawcy).
 *
 * Modal stoi w .rx-page, więc dziedziczy zmienne --rx-*; jest poza
 * #vrEditForm, więc serialize() nie widzi pól osoby kontaktowej.
 *
 * Lista osób kontaktowych rysuje JS z AJAX-u (supplier-list.php) —
 * dzięki temu po zmianie operatora strona NIE przeładowuje się i nie
 * gubi niezapisanych zmian w formularzu dostawcy (B66). Wierszy nie ma
 * w HTML, więc nie ma też kopii danych w atrybucie data-supplier-json
 * (B174) — renderer jest w JS.
 *
 * Liczniki (osoby / artykuły) w nagłówku modala i na przycisku
 * „Powiązania" aktualizuje JS po każdej zmianie.
 */
$vrSupplierTotal = count($suppliers);
$vrPartTotal     = (int)$vendorPartCount;
?>
<div class="modal fade vxe-modal" id="vrRelationsModal" tabindex="-1" role="dialog"
     aria-labelledby="vrRelationsTitle">
    <div class="modal-dialog modal-xl" role="document">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="vrRelationsTitle">
                    <i class="bi bi-diagram-3"></i> Powiązania dostawcy
                </h5>
                <div class="vxe-modal-head-right">
                    <span class="vxe-modal-chip" id="vrModalSupplierChip">
                        <?= $vrSupplierTotal ?>
                        <?= prx_count_label($vrSupplierTotal, 'osoba', 'osoby', 'osób') ?>
                    </span>
                    <span class="vxe-modal-chip" id="vrModalPartChip">
                        <?= $vrPartTotal ?>
                        <?= prx_count_label($vrPartTotal, 'artykuł', 'artykuły', 'artykułów') ?>
                    </span>
                    <button type="button" class="close" data-dismiss="modal" aria-label="Zamknij">
                        <span aria-hidden="true">&times;</span>
                    </button>
                </div>
            </div>

            <div class="modal-body">
                <!-- Komunikaty wewnątrz modala: błędy zapisu osoby oraz
                     potwierdzenie udanej zmiany. Trafiają tutaj, bo
                     modal po powrocie otwiera się sam (#vrRelations), a
                     zasłona zakryłaby komunikat z góry strony. -->
                <div id="vrModalAlertHost" class="rx-alerts" role="status" aria-live="polite"></div>

                <!-- ===== Osoby kontaktowe ===== -->
                <section class="vxe-modal-block">
                    <div class="vxe-modal-block-head">
                        <h3 class="vxe-modal-block-title">
                            <i class="bi bi-person-lines-fill"></i> Osoby kontaktowe
                        </h3>
                        <span class="vxe-count-chip" id="vrSupplierCountChip"><?= $vrSupplierTotal ?></span>
                    </div>

                    <div class="vxe-toolbar-row">
                        <button type="button" id="vrSupplierAddBtn" class="btn btn-sm btn-primary">
                            <i class="bi bi-plus-circle"></i> Dodaj osobę kontaktową
                        </button>
                        <span class="vxe-help vxe-toolbar-hint">
                            Osobny formularz — zapis dostawcy go nie obejmuje.
                        </span>
                    </div>

                    <!-- Potwierdzenie zmiany statusu osoby. Pasek w modalu,
                         zamiast drugiego modalu w modalu (Bootstrap 4
                         daje wtedy dwie zasłony i wygląda to zepsute). -->
                    <div class="vxe-confirm d-none" id="vrToggleConfirm" role="alert">
                        <input type="hidden" id="vrToggleSupplierId">
                        <input type="hidden" id="vrToggleSupplierIsActive">
                        <span class="vxe-confirm-text" id="vrToggleSupplierBody">
                            Czy na pewno chcesz zmienić status tej osoby kontaktowej?
                        </span>
                        <button type="button" id="vrCancelToggleSupplier" class="btn btn-sm rx-btn-quiet">
                            Anuluj
                        </button>
                        <button type="button" id="vrConfirmToggleSupplier" class="btn btn-sm btn-primary">
                            Potwierdź
                        </button>
                    </div>

                    <form id="vrSupplierForm" autocomplete="off" class="vxe-subform d-none">
                        <input type="hidden" name="id"        id="vrSupplierId"        value="">
                        <input type="hidden" name="vendor_id" id="vrSupplierVendorId" value="<?= (int)$vendor->id ?>">
                        <div class="vxe-subform-title" id="vrSupplierFormTitle">Dodaj osobę kontaktową</div>
                        <div class="vxe-grid">
                            <div class="vxe-field vxe-field--6">
                                <label class="vxe-label" for="vr_supplier_name">
                                    Imię i nazwisko <span class="vxe-required">*</span>
                                </label>
                                <input type="text" id="vr_supplier_name" name="name"
                                       class="form-control" required maxlength="255">
                            </div>
                            <div class="vxe-field vxe-field--6">
                                <label class="vxe-label" for="vr_supplier_job_title">Stanowisko</label>
                                <input type="text" id="vr_supplier_job_title" name="job_title"
                                       class="form-control" maxlength="255">
                            </div>
                            <div class="vxe-field vxe-field--6">
                                <label class="vxe-label" for="vr_supplier_phone">Telefon</label>
                                <input type="text" id="vr_supplier_phone" name="phone"
                                       class="form-control" maxlength="64">
                            </div>
                            <div class="vxe-field vxe-field--6">
                                <label class="vxe-label" for="vr_supplier_email">Email</label>
                                <input type="email" id="vr_supplier_email" name="email"
                                       class="form-control" maxlength="255">
                            </div>
                            <div class="vxe-field vxe-field--12">
                                <label class="vxe-label" for="vr_supplier_comment">Komentarz</label>
                                <textarea id="vr_supplier_comment" name="comment" class="form-control" rows="2"></textarea>
                            </div>
                            <div class="vxe-field vxe-field--12">
                                <fieldset class="vxe-fieldset">
                                    <legend class="vxe-label">Status</legend>
                                    <div class="vxe-seg">
                                        <!-- Osobna nazwa radio niż w formularzu
                                             dostawcy (który ma `isActive`) —
                                             dwa zestawy radio o tej samej
                                             nazwie w jednym dokumencie to
                                             pułapka (B173). -->
                                        <label class="vxe-seg-item">
                                            <input type="radio" name="supplierIsActive" value="1" checked>
                                            <span class="vxe-seg-face vxe-seg-face--active">
                                                <span class="vxe-seg-dot"></span>Aktywna
                                            </span>
                                        </label>
                                        <label class="vxe-seg-item">
                                            <input type="radio" name="supplierIsActive" value="0">
                                            <span class="vxe-seg-face vxe-seg-face--inactive">
                                                <span class="vxe-seg-dot"></span>Wyłączona
                                            </span>
                                        </label>
                                    </div>
                                </fieldset>
                            </div>
                        </div>
                        <div class="vxe-subform-actions">
                            <button type="button" id="vrSupplierCancelBtn" class="btn btn-sm rx-btn-quiet d-none">
                                <i class="bi bi-x-circle"></i> Anuluj
                            </button>
                            <button type="submit" class="btn btn-sm btn-primary" id="vrSupplierSubmitBtn" disabled>
                                <i class="bi bi-check2-circle"></i> Zapisz osobę
                            </button>
                        </div>
                    </form>

                    <!-- Lista osób rysowana przez JS z supplier-list.php. -->
                    <div id="vrSupplierEmpty" hidden></div>
                    <div class="table-responsive">
                        <table class="table rx-table mb-0" id="vrSupplierTable">
                            <caption class="sr-only">Osoby kontaktowe dostawcy</caption>
                            <thead>
                                <tr>
                                    <th scope="col">Nazwa</th>
                                    <th scope="col">Stanowisko</th>
                                    <th scope="col">Telefon</th>
                                    <th scope="col">Email</th>
                                    <th scope="col" class="vxe-col-comment">Komentarz</th>
                                    <th scope="col" class="text-center vxe-col-status">Status</th>
                                    <th scope="col" class="vxe-col-actions">Akcje</th>
                                </tr>
                            </thead>
                            <tbody id="vrSupplierTBody"></tbody>
                        </table>
                    </div>
                </section>

                <!-- ===== Artykuły u dostawców =====
                     Lista jest rysowana przez JS z AJAX-u
                     (edit/vendor-parts-modal-list.php) — dostawca może
                     mieć tysiące artykułów, więc strona ładuje tylko
                     jedną stronę wyników. PHP zostawia skorupę tabeli
                     i nagłówek kolumn. -->
                <section class="vxe-modal-block" id="vrVpBlock" data-vendor-id="<?= (int)$vendor->id ?>">
                    <div class="vxe-modal-block-head">
                        <h3 class="vxe-modal-block-title">
                            <i class="bi bi-box-seam"></i> Artykuły u dostawców
                        </h3>
                        <span class="vxe-count-chip" id="vrVpCountChip"
                              data-vp-all="<?= (int)$vendorPartCount ?>"
                              title="Wszystkie artykuły tego dostawcy"><?= (int)$vendorPartCount ?></span>
                    </div>
                    <p class="vxe-table-note">
                        Tylko podgląd — edycja artykułów odbywa się w&nbsp;module „Artykuły u&nbsp;dostawców”.
                    </p>

                    <!-- Filtry bloku: wyszukiwarka + dwa przełączniki. -->
                    <div class="rx-toolbar vxe-vp-toolbar" role="search">
                        <div class="rx-search">
                            <i class="bi bi-search" aria-hidden="true"></i>
                            <input type="search" id="vrVpSearch" class="form-control form-control-sm"
                                   placeholder="Szukaj: nazwa, numer artykułu, producent"
                                   title="Szuka w nazwie części, numerze artykułu u dostawcy, numerze producenta i nazwie producenta"
                                   aria-label="Szukaj artykułu" autocomplete="off">
                        </div>

                        <div class="vxe-vp-group">
                            <span class="vxe-vp-group-label" aria-hidden="true">Status</span>
                            <div class="rx-seg" role="group" aria-label="Status artykułu" id="vrVpSegStatus">
                                <button type="button" data-vp-dim="status" data-vp-value="all" class="is-active" aria-pressed="true">Wszystkie</button>
                                <button type="button" data-vp-dim="status" data-vp-value="active" aria-pressed="false">Aktywne</button>
                                <button type="button" data-vp-dim="status" data-vp-value="inactive" aria-pressed="false">Nieaktywne</button>
                            </div>
                        </div>

                        <div class="vxe-vp-group">
                            <span class="vxe-vp-group-label" aria-hidden="true">Opakowanie</span>
                            <div class="rx-seg" role="group" aria-label="Opakowanie artykułu" id="vrVpSegPacks">
                                <button type="button" data-vp-dim="packs" data-vp-value="all" class="is-active" aria-pressed="true">Wszystkie</button>
                                <button type="button" data-vp-dim="packs" data-vp-value="with" aria-pressed="false">Z opakowaniem</button>
                                <button type="button" data-vp-dim="packs" data-vp-value="without" aria-pressed="false">Bez opakowania</button>
                            </div>
                        </div>
                    </div>

                    <!-- Linijka wyników + pager. -->
                    <div class="rx-filterbar vxe-vp-filterbar">
                        <div class="vxe-vp-summary">
                            <span id="vrVpSummary" aria-live="polite">Wczytywanie artykułów…</span>
                            <button type="button" class="rx-link-btn d-none" id="vrVpClear"
                                    title="Wyczyść filtry listy artykułów">
                                <i class="bi bi-x-circle"></i> Wyczyść filtry
                            </button>
                        </div>
                        <div id="vrVpPagerTop"></div>
                    </div>

                    <div id="vrVpEmpty" hidden></div>

                    <div class="table-responsive vxe-vp-table-wrap" id="vrVpTableWrap">
                        <table class="table rx-table mb-0" id="vrVpTable">
                            <caption class="sr-only">Artykuły u dostawcy</caption>
                            <thead>
                                <tr>
                                    <th scope="col" class="vr-vp-col-id text-center">ID</th>
                                    <th scope="col">Artykuł</th>
                                    <th scope="col">Producent</th>
                                    <th scope="col">JM</th>
                                    <th scope="col">Opak.</th>
                                    <th scope="col" class="vxe-col-comment">Komentarz</th>
                                </tr>
                            </thead>
                            <tbody id="vrVpTBody"></tbody>
                        </table>
                    </div>
                </section>
            </div>

            <div class="modal-footer">
                <a href="<?= prx_esc($backUrl) ?>" class="btn rx-btn-quiet">
                    <i class="bi bi-arrow-left"></i> Wróć do listy
                </a>
                <button type="button" class="btn btn-primary" data-dismiss="modal">Zamknij</button>
            </div>
        </div>
    </div>
</div>

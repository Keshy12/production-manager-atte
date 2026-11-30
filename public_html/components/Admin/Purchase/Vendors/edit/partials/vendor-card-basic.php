<?php
/**
 * Karta „Dane podstawowe" formularza dostawcy.
 *
 * Część widoku vendor-edit-view.php — plik w osobnym katalogu, bo
 * strona ma cztery karty + modal, a w jednym pliku robiło się
 * nieczytelnie. Zmienne pochodzą z widoku głównego.
 *
 * Podsumowanie karty buduje prx_card_summary() ze wspólnego modułu
 * _shared/purchase-format.php — ten sam format buduje JS po stronie
 * klienta (PurchaseUI.cardSummary), więc oba wypisy są bajt w bajt
 * takie same.
 */
?>
<section class="rx-panel vxe-panel vxe-card" id="vrBasicCard">
    <h2 class="vxe-card-toggle-h">
        <button type="button" class="vxe-card-head vxe-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#vrBasicBody"
                aria-expanded="false" aria-controls="vrBasicBody">
            <span class="vxe-card-icon" aria-hidden="true"><i class="bi bi-building"></i></span>
            <span class="vxe-card-text">
                <span class="vxe-section-label">Dane podstawowe</span>
                <span class="vxe-card-desc">Nazwa, adres i&nbsp;waluta, w&nbsp;której rozliczasz się z&nbsp;dostawcą.</span>
            </span>
            <span class="vxe-card-aside">
                <i class="bi bi-chevron-down vxe-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="vxe-card-summary" id="vrBasicSummary" role="button" tabindex="0"
       title="<?= prx_esc($vrSumBasic[1]) ?>"><?= $vrSumBasic[0] ?></p>
    <div class="collapse" id="vrBasicBody">
      <div class="vxe-card-body">
        <div class="vxe-grid">

            <div class="vxe-field vxe-field--8">
                <label class="vxe-label" for="vr_edit_name">
                    Nazwa <span class="vxe-required">*</span>
                </label>
                <input type="text" id="vr_edit_name" name="name"
                       class="form-control" required maxlength="255"
                       value="<?= prx_esc($vendorName) ?>">
            </div>

            <div class="vxe-field vxe-field--4">
                <label class="vxe-label" for="vr_edit_currency">Domyślna waluta</label>
                <!-- AGENTS.md: data-width="100%" + data-container na
                     komórce + min-width: 0 na komórce. -->
                <div class="vxe-picker" id="vrCurrencyCell">
                    <select id="vr_edit_currency" name="default_currency"
                            class="selectpicker"
                            data-width="100%"
                            data-container="#vrCurrencyCell"
                            data-live-search="true"
                            data-style="rx-picker-btn"
                            title="Wybierz walutę…">
                        <?php foreach ($currencies as $cur):
                            $code = (string)$cur['code'];
                            $name = (string)$cur['name'];
                            $isSelected = ($code === $vendorDefaultCurrency);
                        ?>
                            <option value="<?= prx_esc($code) ?>"
                                    <?= $isSelected ? 'selected' : '' ?>>
                                <?= prx_esc($code) ?> — <?= prx_esc($name) ?>
                            </option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <p class="vxe-help">Domyślna waluta dla nowych zamówień u&nbsp;tego dostawcy.</p>
            </div>

            <div class="vxe-field vxe-field--12">
                <label class="vxe-label" for="vr_edit_address">Adres</label>
                <input type="text" id="vr_edit_address" name="address"
                       class="form-control"
                       value="<?= prx_esc($vendorAddress) ?>">
            </div>

        </div>
        <p class="vxe-help vxe-required-note">Pola oznaczone <span class="vxe-required">*</span> są wymagane.</p>
      </div>
    </div>
</section>

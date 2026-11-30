<?php
/**
 * Karta „Więcej" formularza dostawcy — rzadkie pola.
 *
 * Część widoku vendor-edit-view.php. Zmienne pochodzą z widoku głównego.
 *
 * Zwinięcie to tylko CSS (Bootstrap collapse) — pola zostają w DOM i w
 * #vrEditForm, więc serialize() wysyła je także z zamkniętej karty.
 * Karta zawsze startuje zwinięta; to, co jest wypełnione, mówi linijka
 * podsumowania i chip #vrMoreCount.
 */
?>
<section class="rx-panel vxe-panel vxe-card vxe-card--more" id="vrMoreCard">
    <h2 class="vxe-card-toggle-h">
        <button type="button"
                class="vxe-card-head vxe-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#vrMoreBody"
                aria-expanded="false"
                aria-controls="vrMoreBody">
            <span class="vxe-card-icon" aria-hidden="true"><i class="bi bi-sliders"></i></span>
            <span class="vxe-card-text">
                <span class="vxe-section-label">Więcej</span>
                <span class="vxe-card-desc">Czas dostawy, sklep internetowy, dane dodatkowe i&nbsp;komentarz.</span>
            </span>
            <span class="vxe-card-aside">
                <span class="vxe-count-chip<?= $vrMoreFilled > 0 ? ' is-on' : '' ?>"
                      id="vrMoreCount"
                      data-total="<?= (int)$vrMoreTotal ?>"
                      title="Ile z&nbsp;czterech rzadkich pól ma już wartość.">
                    <?= $vrMoreFilled > 0 ? $vrMoreFilled . ' z ' . $vrMoreTotal . ' wypełnione' : 'puste' ?>
                </span>
                <i class="bi bi-chevron-down vxe-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="vxe-card-summary" id="vrMoreSummary" role="button" tabindex="0"
       title="<?= prx_esc($vrSumMore[1]) ?>"><?= $vrSumMore[0] ?></p>
    <div class="collapse" id="vrMoreBody">
      <div class="vxe-card-body">
        <div class="vxe-grid">

            <div class="vxe-field vxe-field--4">
                <label class="vxe-label" for="vr_edit_lead_time">Czas dostawy (dni)</label>
                <input type="number" id="vr_edit_lead_time" name="lead_time_days"
                       class="form-control" min="0" step="1"
                       value="<?= prx_esc((string)$vendorLeadTimeDays) ?>">
                <p class="vxe-help">Przewidywany czas dostawy w dniach roboczych.</p>
            </div>

            <div class="vxe-field vxe-field--8">
                <label class="vxe-label" for="vr_edit_shop_url">Adres sklepu (URL)</label>
                <div class="input-group">
                    <input type="url" id="vr_edit_shop_url" name="shop_url"
                           class="form-control" maxlength="500"
                           placeholder="https://www.sklep-dostawcy.pl"
                           value="<?= prx_esc($vendorShopUrl) ?>">
                    <?php if ($vendorShopUrl !== ''): ?>
                        <div class="input-group-append">
                            <a class="btn btn-sm rx-btn-quiet" target="_blank" rel="noopener"
                               href="<?= prx_esc($vendorShopUrl) ?>"
                               title="Otwórz sklep w nowej karcie">
                                <i class="bi bi-box-arrow-up-right"></i> Otwórz
                            </a>
                        </div>
                    <?php endif; ?>
                </div>
                <p class="vxe-help">
                    Link do sklepu dostawcy. W&nbsp;koszyku (wiersz wariantu części)
                    przycisk „Sklep” otwiera go w&nbsp;nowej karcie.
                </p>
            </div>

            <div class="vxe-field vxe-field--12">
                <label class="vxe-label" for="vr_edit_additional_data">Dodatkowe dane</label>
                <input type="text" id="vr_edit_additional_data" name="additional_data"
                       class="form-control"
                       value="<?= prx_esc($vendorAdditionalData) ?>">
            </div>

            <div class="vxe-field vxe-field--12">
                <label class="vxe-label" for="vr_edit_comment">Komentarz</label>
                <textarea id="vr_edit_comment" name="comment" class="form-control" rows="3"
                          placeholder="Opcjonalne uwagi wewnętrzne"><?= prx_esc($vendorComment) ?></textarea>
                <p class="vxe-help">
                    Uwagi wewnętrzne — widoczne też na liście dostawców, pod nazwą.
                </p>
            </div>

        </div>
      </div>
    </div>
</section>

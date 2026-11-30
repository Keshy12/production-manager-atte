<?php
/**
 * Karta „Status" formularza dostawcy.
 *
 * Część widoku vendor-edit-view.php. Zmienne pochodzą z widoku głównego.
 *
 * Radio ma nazwę `isActive` — to kontrakt z endpointem zapisu
 * (vendor-edit-save.php). Formularz osoby kontaktowej w modalu ma
 * ODRĘBNĄ nazwę (`supplierIsActive`), żeby oba zestawy nie kolidowały
 * (B173).
 */
?>
<section class="rx-panel vxe-panel vxe-card" id="vrStatusCard">
    <h2 class="vxe-card-toggle-h">
        <button type="button" class="vxe-card-head vxe-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#vrStatusBody"
                aria-expanded="false" aria-controls="vrStatusBody">
            <span class="vxe-card-icon" aria-hidden="true"><i class="bi bi-toggle-on"></i></span>
            <span class="vxe-card-text">
                <span class="vxe-section-label">Status</span>
                <span class="vxe-card-desc">Czy dostawca jest dostępny w&nbsp;codziennej pracy.</span>
            </span>
            <span class="vxe-card-aside">
                <i class="bi bi-chevron-down vxe-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="vxe-card-summary" id="vrStatusSummary" role="button" tabindex="0"
       title="<?= prx_esc($vrSumStatus[1]) ?>"><?= $vrSumStatus[0] ?></p>
    <div class="collapse" id="vrStatusBody">
      <div class="vxe-card-body">
        <fieldset class="vxe-fieldset vxe-status-row">
            <legend class="sr-only">Status dostawcy</legend>
            <div class="vxe-seg">
                <label class="vxe-seg-item">
                    <input type="radio" name="isActive" value="1" <?= $vendorIsActive ? 'checked' : '' ?>>
                    <span class="vxe-seg-face vxe-seg-face--active">
                        <span class="vxe-seg-dot"></span>Aktywny
                    </span>
                </label>
                <label class="vxe-seg-item">
                    <input type="radio" name="isActive" value="0" <?= !$vendorIsActive ? 'checked' : '' ?>>
                    <span class="vxe-seg-face vxe-seg-face--inactive">
                        <span class="vxe-seg-dot"></span>Nieaktywny
                    </span>
                </label>
            </div>
            <p class="vxe-help">
                Nieaktywni dostawcy nie pojawiają się w&nbsp;domyślnym widoku listy
                ani w&nbsp;wyszukiwarkach artykułów u&nbsp;dostawców.
            </p>
        </fieldset>
      </div>
    </div>
</section>

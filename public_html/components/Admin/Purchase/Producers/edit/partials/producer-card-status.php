<?php
/**
 * Karta „Status" formularza producenta.
 *
 * Część widoku producer-edit-view.php (patrz producer-card-basic.php).
 * Zmienne ($producerIsActive, $prSumStatus) pochodzą z widoku głównego.
 */
?>
<section class="rx-panel pre-panel pre-card" id="prStatusCard">
    <h2 class="pre-card-toggle-h">
        <button type="button" class="pre-card-head pre-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#prStatusBody"
                aria-expanded="false" aria-controls="prStatusBody">
            <span class="pre-card-icon" aria-hidden="true"><i class="bi bi-toggle-on"></i></span>
            <span class="pre-card-text">
                <span class="pre-section-label">Status</span>
                <span class="pre-card-desc">Czy producent jest dostępny w&nbsp;codziennej pracy.</span>
            </span>
            <span class="pre-card-aside">
                <i class="bi bi-chevron-down pre-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="pre-card-summary" id="prStatusSummary" role="button" tabindex="0"
       title="<?= prx_esc($prSumStatus[1]) ?>"><?= $prSumStatus[0] ?></p>
    <div class="collapse" id="prStatusBody">
      <div class="pre-card-body">
        <fieldset class="pre-fieldset pre-status-row">
            <legend class="sr-only">Status producenta</legend>
            <div class="pre-seg">
                <label class="pre-seg-item">
                    <input type="radio" name="isActive" value="1" <?= $producerIsActive ? 'checked' : '' ?>>
                    <span class="pre-seg-face pre-seg-face--active">
                        <span class="pre-seg-dot"></span>Aktywny
                    </span>
                </label>
                <label class="pre-seg-item">
                    <input type="radio" name="isActive" value="0" <?= !$producerIsActive ? 'checked' : '' ?>>
                    <span class="pre-seg-face pre-seg-face--inactive">
                        <span class="pre-seg-dot"></span>Nieaktywny
                    </span>
                </label>
            </div>
            <p class="pre-help">
                Nieaktywni producenci nie pojawiają się w&nbsp;domyślnym widoku listy
                ani w&nbsp;wyszukiwarkach artykułów u&nbsp;dostawców.
            </p>
        </fieldset>
      </div>
    </div>
</section>

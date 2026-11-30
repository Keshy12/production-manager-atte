<?php
/**
 * Karta „Dane podstawowe" formularza producenta.
 *
 * Część widoku producer-edit-view.php — plik w osobnym katalogu, bo
 * strona ma trzy karty + modal, a w jednym pliku robiło się nieczytelnie.
 * Zmienne ($prName, $prSumBasic, $producerName) pochodzą z widoku głównego.
 */
?>
<section class="rx-panel pre-panel pre-card" id="prBasicCard">
    <h2 class="pre-card-toggle-h">
        <button type="button" class="pre-card-head pre-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#prBasicBody"
                aria-expanded="false" aria-controls="prBasicBody">
            <span class="pre-card-icon" aria-hidden="true"><i class="bi bi-building"></i></span>
            <span class="pre-card-text">
                <span class="pre-section-label">Dane podstawowe</span>
                <span class="pre-card-desc">Nazwa, pod którą producent występuje na liście i&nbsp;w&nbsp;artykułach.</span>
            </span>
            <span class="pre-card-aside">
                <i class="bi bi-chevron-down pre-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="pre-card-summary" id="prBasicSummary" role="button" tabindex="0"
       title="<?= prx_esc($prSumBasic[1]) ?>"><?= $prSumBasic[0] ?></p>
    <div class="collapse" id="prBasicBody">
      <div class="pre-card-body">
        <div class="pre-grid">
            <div class="pre-field">
                <label class="pre-label" for="pr_edit_name">
                    Nazwa <span class="pre-required">*</span>
                </label>
                <input type="text" id="pr_edit_name" name="name"
                       class="form-control" required maxlength="255"
                       value="<?= prx_esc($producerName) ?>">
            </div>
        </div>
        <p class="pre-help pre-required-note">Pola oznaczone <span class="pre-required">*</span> są wymagane.</p>
      </div>
    </div>
</section>

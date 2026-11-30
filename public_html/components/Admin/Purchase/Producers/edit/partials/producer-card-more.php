<?php
/**
 * Karta „Więcej" formularza producenta (komentarz).
 *
 * Część widoku producer-edit-view.php (patrz producer-card-basic.php).
 * Zmienne ($producerComment, $prSumMore) pochodzą z widoku głównego.
 */
?>
<section class="rx-panel pre-panel pre-card" id="prMoreCard">
    <h2 class="pre-card-toggle-h">
        <button type="button" class="pre-card-head pre-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#prMoreBody"
                aria-expanded="false" aria-controls="prMoreBody">
            <span class="pre-card-icon" aria-hidden="true"><i class="bi bi-sliders"></i></span>
            <span class="pre-card-text">
                <span class="pre-section-label">Więcej</span>
                <span class="pre-card-desc">Komentarz — uwagi wewnętrzne o&nbsp;producencie.</span>
            </span>
            <span class="pre-card-aside">
                <i class="bi bi-chevron-down pre-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="pre-card-summary" id="prMoreSummary" role="button" tabindex="0"
       title="<?= prx_esc($prSumMore[1]) ?>"><?= $prSumMore[0] ?></p>
    <div class="collapse" id="prMoreBody">
      <div class="pre-card-body">
        <div class="pre-grid">
            <div class="pre-field">
                <label class="pre-label" for="pr_edit_comment">Komentarz</label>
                <textarea id="pr_edit_comment" name="comment" class="form-control" rows="3"
                          placeholder="Opcjonalne uwagi wewnętrzne"><?= prx_esc($producerComment) ?></textarea>
                <p class="pre-help">
                    Uwagi wewnętrzne — widoczne też na liście producentów.
                </p>
            </div>
        </div>
      </div>
    </div>
</section>

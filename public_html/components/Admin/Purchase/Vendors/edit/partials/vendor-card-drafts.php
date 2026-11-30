<?php
/**
 * Karta „Preferowane szablony wiadomości" formularza dostawcy.
 *
 * Część widoku vendor-edit-view.php. Zmienne pochodzą z widoku głównego.
 *
 * Dostawca tylko WSKAZUJE szablon z globalnego katalogu
 * (/admin/purchase/email-drafts) — treści nie edytuje się tutaj. Krok 4
 * kreatora wysyłki rozwiązuje ten FK i podstawia zmienne.
 *
 * Picker NIE stoi na „— brak —". Pokazuje szablon, który realnie
 * zostanie użyty: preferencję dostawcy, a gdy jej nie ma — globalny
 * domyślny dla danego typu dokumentu. Pozostawienie globalnego domyślnego
 * w pickerze znaczy „dostawca podąża za domyślnym" (w bazie zostaje
 * NULL), więc zmiana domyślnego w module szablonów obejmuje wtedy
 * również tego dostawcę.
 *
 * Karta jest zwijana jak pozostałe, ale oba selecty leżą WEWNĄTRZ
 * #vrEditForm — zwinięcie to tylko CSS, więc serialize() nadal je
 * widzi. Chip #vrDraftCount siedzi w nagłówku i jest widoczny w obu
 * stanach.
 */
?>
<section class="rx-panel vxe-panel vxe-card" id="vrDraftCard">
    <h2 class="vxe-card-toggle-h">
        <button type="button" class="vxe-card-head vxe-card-head--toggle collapsed"
                data-toggle="collapse" data-target="#vrDraftBody"
                aria-expanded="false" aria-controls="vrDraftBody">
            <span class="vxe-card-icon" aria-hidden="true"><i class="bi bi-envelope-paper"></i></span>
            <span class="vxe-card-text">
                <span class="vxe-card-titlerow">
                    <span class="vxe-section-label">Preferowane szablony wiadomości</span>
                    <i class="bi bi-info-circle vxe-section-info"
                       data-toggle="tooltip"
                       data-placement="top"
                       title="Szablon używany w kroku 4 wysyłki zapytania. Szablon oznaczony gwiazdką ★ to globalny domyślny — dostawca podąża za nim, dopóki nie wybierzesz innego."></i>
                </span>
                <span class="vxe-card-desc">Jakiego szablonu użyje kreator wysyłki dla tego dostawcy.</span>
            </span>
            <span class="vxe-card-aside">
                <span class="vxe-count-chip<?= $vrCustomDraftCount > 0 ? ' is-on' : '' ?>"
                      id="vrDraftCount"
                      title="Liczba typów dokumentów, dla których dostawca ma własny szablon (różny od globalnego domyślnego).">
                    <?php if ($vrCustomDraftCount === 0): ?>
                        domyślne
                    <?php elseif ($vrCustomDraftCount === 1): ?>
                        1 własny
                    <?php else: ?>
                        <?= (int)$vrCustomDraftCount ?> własne
                    <?php endif; ?>
                </span>
                <i class="bi bi-chevron-down vxe-card-chevron" aria-hidden="true"></i>
            </span>
        </button>
    </h2>
    <p class="vxe-card-summary" id="vrDraftSummary" role="button" tabindex="0"
       title="<?= prx_esc($vrSumDraft[1]) ?>"><?= $vrSumDraft[0] ?></p>

    <div class="collapse" id="vrDraftBody">
      <div class="vxe-card-body">
        <p class="vxe-table-note">
            Szablon oznaczony gwiazdką ★ to globalny domyślny — pozostawienie
            go oznacza, że dostawca podąża za zmianami domyślnego.
            Treść szablonów edytuje się w&nbsp;module
            <a href="<?= prx_esc(prx_url('admin/purchase/email-drafts')) ?>">Szablony wiadomości</a>.
        </p>

        <?php
        // Pickery renderują się ZAWSZE — także przy pustym
        // katalogu. Pusty katalog sygnalizuje niewybieralna
        // opcja w środku, a nie osobny blok alertu: operator
        // widzi wtedy, gdzie ta wartość ma trafić, zamiast
        // patrzeć na dziurę w formularzu.
        //
        // $vrDraftPickers (z rozszerzonym stanem: options /
        // selectedId / defaultId) jest budowany wyżej, przy
        // wczytywaniu danych — tam, gdzie znamy już katalog
        // szablonów i globalne domyślne.
        ?>
        <div class="vxe-grid">
            <?php foreach ($vrDraftPickers as $p):
                $pOptions = $p['options'];
                $pDefaultName = '';
                foreach ($pOptions as $o) {
                    if ((int)$o['id'] === (int)$p['defaultId']) {
                        $pDefaultName = (string)$o['name'];
                        break;
                    }
                }
            ?>
                <div class="vxe-field vxe-field--6">
                    <label class="vxe-label" for="<?= prx_esc($p['id']) ?>">
                        Preferowany szablon dla <?= prx_esc($p['main']) ?>
                        <span class="vxe-abbr">(<?= prx_esc($p['abbr']) ?>)</span>
                    </label>
                    <div class="vxe-picker" id="<?= prx_esc($p['cell']) ?>">
                        <select id="<?= prx_esc($p['id']) ?>"
                                name="<?= prx_esc($p['name']) ?>"
                                class="selectpicker"
                                data-width="100%"
                                data-container="#<?= prx_esc($p['cell']) ?>"
                                data-live-search="true"
                                data-style="rx-picker-btn"
                                data-default-id="<?= (int)$p['defaultId'] ?>"
                                data-abbr="<?= prx_esc($p['abbr']) ?>">
                            <?php if ($pOptions === []): ?>
                                <option value="0" selected disabled>
                                    — brak aktywnych szablonów dla <?= prx_esc($p['abbr']) ?> —
                                </option>
                            <?php else: ?>
                                <?php foreach ($pOptions as $o): ?>
                                    <option value="<?= (int)$o['id'] ?>"
                                            <?= ((int)$o['id'] === (int)$p['selectedId']) ? 'selected' : '' ?>>
                                        <?= prx_esc($o['name']) ?><?= $o['isGlobalDefault'] ? ' ★' : '' ?>
                                    </option>
                                <?php endforeach; ?>
                            <?php endif; ?>
                        </select>
                    </div>
                    <p class="vxe-help">
                        <?php if ($pOptions === []): ?>
                            Dodaj szablon w&nbsp;module
                            <a href="<?= prx_esc(prx_url('admin/purchase/email-drafts/edit')) ?>">Szablony wiadomości</a>,
                            aby móc go tu wskazać.
                        <?php elseif ((int)$p['selectedId'] === (int)$p['defaultId']): ?>
                            Podąża za globalnym domyślnym.
                        <?php else: ?>
                            Własny wybór dostawcy — globalny domyślny to „<?= prx_esc($pDefaultName) ?>".
                        <?php endif; ?>
                    </p>
                </div>
            <?php endforeach; ?>
        </div>
      </div>
    </div>
</section>

<?php
/**
 * Modal „Artykuły" — podgląd listy artykułów u dostawców, które używają
 * tego producenta.
 *
 * Część widoku producer-edit-view.php (patrz producer-card-basic.php).
 * Tabela jest renderowana po stronie serwera (bez AJAX-u i stronicowania).
 * Zmienne ($vendorParts, $prPartsFull, $prPartCount) pochodzą z widoku
 * głównego.
 */
?>
<!-- ================================================================
     Modal artykułów: tylko podgląd listy artykułów u dostawców, które
     używają tego producenta. Stoi w .rx-page, więc dziedziczy zmienne
     --rx-*; jest poza #prEditForm. Tabela jest renderowana po stronie
     serwera (bez AJAX-u i stronicowania). Modal otwiera przycisk
     „Artykuły" w nagłówku (id #prVpCard zostaje na treści modala).
     ================================================================ -->
<div class="modal fade pre-modal" id="prVpModal" tabindex="-1" role="dialog"
     aria-labelledby="prVpTitle">
    <div class="modal-dialog modal-xl" role="document">
        <div class="modal-content" id="prVpCard">
            <div class="modal-header">
                <h5 class="modal-title" id="prVpTitle">
                    <i class="bi bi-box-seam"></i> Artykuły producenta
                </h5>
                <div class="pre-modal-head-right">
                    <span class="pre-modal-chip"><?= prx_esc($prPartsFull) ?></span>
                    <button type="button" class="close" data-dismiss="modal" aria-label="Zamknij">
                        <span aria-hidden="true">&times;</span>
                    </button>
                </div>
            </div>

            <div class="modal-body">
                <p class="pre-table-note">
                    Tylko podgląd — edycja artykułów odbywa się w&nbsp;module „Artykuły u&nbsp;dostawców".
                </p>

                <?php if ($vendorParts === []): ?>
                    <div class="rx-empty rx-empty--compact">
                        <div class="rx-empty-icon"><i class="bi bi-box-seam"></i></div>
                        <div class="rx-empty-title">Brak artykułów</div>
                        <div class="rx-empty-text">
                            Ten producent nie jest jeszcze przypisany do żadnego artykułu u&nbsp;dostawców.
                        </div>
                    </div>
                <?php else: ?>
                    <div class="table-responsive">
                        <table class="table rx-table mb-0" id="prVpTable">
                            <thead>
                                <tr>
                                    <th class="pr-vp-col-id text-center">ID</th>
                                    <th>Artykuł</th>
                                    <th>Dostawca</th>
                                    <th>JM</th>
                                    <th>Opak.</th>
                                    <th class="pr-vp-col-comment">Komentarz</th>
                                </tr>
                            </thead>
                            <tbody>
                            <?php foreach ($vendorParts as $vp):
                                $isActive = $vp->isActive === true || $vp->isActive === 1 || $vp->isActive === '1';
                                $rowClass = $isActive ? '' : 'pr-vp-row--inactive';

                                // Artykuł cell — part name + merged-or-separate
                                // vendor/producer part numbers. Same shape as
                                // vendor-parts-view.js renderRow().
                                $artykulCell = prx_esc($vp->partName ?? '');
                                $vn = $vp->vendorPartNo ?? '';
                                $pn = $vp->producerPartNo ?? '';
                                if ($vn !== '' && $pn !== '' && $vn === $pn) {
                                    $artykulCell .= '<span class="pr-vp-sub">Nr dost./prod.: <span class="pr-vp-code">'
                                                  . prx_esc($vn) . '</span></span>';
                                } else {
                                    if ($vn !== '') {
                                        $artykulCell .= '<span class="pr-vp-sub">Nr dost.: <span class="pr-vp-code">'
                                                      . prx_esc($vn) . '</span></span>';
                                    }
                                    if ($pn !== '') {
                                        $artykulCell .= '<span class="pr-vp-sub">Nr prod.: <span class="pr-vp-code">'
                                                      . prx_esc($pn) . '</span></span>';
                                    }
                                }

                                // Dostawca cell — vendor name only. Sub-line
                                // "Producent" is suppressed because we're
                                // already on this producer's page (no point
                                // repeating it on every row).
                                $dostawcaCell = prx_esc($vp->vendorName ?? '—');

                                // Komentarz cell — same truncate-at-200 + title
                                // tooltip as the listing.
                                $COMMENT_TRUNCATE_AT = 200;
                                $rawCmt = trim((string)($vp->comment ?? ''));
                                if ($rawCmt === '') {
                                    $komentarzCell = '<span class="text-muted">—</span>';
                                } elseif (mb_strlen($rawCmt) > $COMMENT_TRUNCATE_AT) {
                                    $visible = prx_esc(mb_substr($rawCmt, 0, $COMMENT_TRUNCATE_AT)) . '…';
                                    $komentarzCell = '<small class="pr-vp-comment" title="'
                                                   . prx_esc($rawCmt) . '">'
                                                   . '<i class="bi bi-journal-text"></i> ' . $visible . '</small>';
                                } else {
                                    $komentarzCell = '<small class="pr-vp-comment">'
                                                   . '<i class="bi bi-journal-text"></i> '
                                                   . prx_esc($rawCmt) . '</small>';
                                }
                            ?>
                                <tr class="<?= $rowClass ?>">
                                    <td class="pr-vp-col-id text-center"><?= (int)$vp->id ?></td>
                                    <td><?= $artykulCell ?></td>
                                    <td><?= $dostawcaCell ?></td>
                                    <td><?= prx_esc($vp->unitName ?? '—') ?></td>
                                    <td><?= prx_render_packs($vp->packQuantities) ?></td>
                                    <td><?= $komentarzCell ?></td>
                                </tr>
                            <?php endforeach; ?>
                            </tbody>
                        </table>
                    </div>
                <?php endif; ?>
            </div>

            <div class="modal-footer">
                <button type="button" class="btn btn-primary" data-dismiss="modal">Zamknij</button>
            </div>
        </div>
    </div>
</div>

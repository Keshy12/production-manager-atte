<?php
/**
 * Karta zlecenia w zakładce „Do wykonania" (szablon commissionCardCompact).
 *
 * Ładunek karty to trzy liczby: zlecone / wyprodukowane / do wykonania.
 * Bez paska postępu, daty, wersji, chipa priorytetu i rozwijanego opisu.
 *
 * Blok urządzenia (.cx-work-device) jest zawsze w markupie; gdy lista
 * pokazuje jedno urządzenie, JS dodaje #openList.is-single-device i CSS
 * go chowa (nazwa i opis są wtedy w nagłówku #openDeviceHeader).
 *
 * Odbiorca nie jest pokazywany na karcie: dla admina karty są grupowane
 * po odbiorcy (nagłówek .cx-work-group-head), a nie-admin widzi tylko
 * swoje zlecenia.
 *
 * „Raportuj produkcję" to zwykły formularz POST (działa bez JS), otwiera
 * formularz produkcji w nowej karcie z wybranym urządzeniem. CSS chowa go
 * dla SKU (brak raportowania produkcji SKU) i dla zleceń nieaktywnych.
 */
?>
<script type="text/template" data-template="commissionCardCompact">
    <div class="card cx-commission cx-work-card cx-tone--${stateTone} ${cancelledClass}"
         style="--cx-prio: ${color};"
         data-grouped-ids="${groupedIds}">

        <div class="cx-work-device">
            <div class="cx-work-device-top">
                <span class="cx-type-badge" data-type="${deviceType}">${deviceType}</span>
                <h3 class="cx-work-device-name">${deviceName}</h3>
            </div>
            <p class="cx-work-device-desc">${deviceDescription}</p>
        </div>

        <div class="cx-work-context">
            <span class="cx-work-wh" title="Magazyn docelowy">
                <i class="bi bi-box-arrow-in-right" aria-hidden="true"></i> ${warehouseTo}
            </span>
            <span class="cx-state" title="Status zlecenia"><span class="cx-state-dot"></span>${stateLabel}</span>
        </div>

        <div class="cx-work-figures">
            <div class="cx-work-fig">
                <span class="cx-work-num">${quantity}</span>
                <span class="cx-label">zlecone</span>
            </div>
            <div class="cx-work-fig">
                <span class="cx-work-num">${quantityProduced}</span>
                <span class="cx-label">wyprodukowane</span>
            </div>
            <div class="cx-work-fig cx-work-fig--due">
                <span class="cx-work-num">${qtyOutstanding}</span>
                <span class="cx-label">do wykonania</span>
            </div>
        </div>

        <div class="cx-work-foot">
            <form class="cx-work-launch" method="POST" target="_blank"
                  data-device-type="${deviceType}"
                  action="http://<?= BASEURL ?>/public_html/components/Production/production-view.php?redirect=true">
                <input type="hidden" name="device_type" value="${deviceType}">
                <input type="hidden" name="device_id" value="${deviceBomId}">
                <button type="submit" class="btn btn-sm btn-primary" title="Otwiera formularz produkcji w nowej karcie">
                    <i class="bi bi-cpu" aria-hidden="true"></i> Raportuj produkcję
                </button>
            </form>

            <div class="dropdown cx-work-menu">
                <button type="button"
                        class="cx-icon-btn"
                        data-toggle="dropdown"
                        aria-haspopup="true"
                        aria-expanded="false"
                        aria-label="Akcje zlecenia">
                    <i class="bi bi-three-dots-vertical"></i>
                </button>
                <div class="dropdown-menu dropdown-menu-right">
                    <a class="dropdown-item editCommission ${showCancelAction}"
                       data-id="${id}"
                       data-submag-id="${warehouseToId}"
                       data-receivers="${receivers}"
                       data-priority="${priority}"
                       data-quantity="${quantity}"
                       data-qty-produced="${quantityProduced}"
                       data-potential-count="${potentialGroupCount}">
                        <i class="bi bi-pencil"></i> Edytuj zlecenie
                    </a>
                    <div class="dropdown-divider ${showCancelAction}"></div>
                    <a class="dropdown-item text-danger cancelCommission ${showCancelAction}"
                       data-id="${id}"
                       data-state="${state}"
                       data-potential-count="${potentialGroupCount}">
                        <i class="bi bi-x-circle"></i> Anuluj zlecenie
                    </a>
                    <a class="dropdown-item viewDetails ${showDetailsAction}"
                       data-id="${id}">
                        <i class="bi bi-search"></i> Zobacz szczegóły
                    </a>
                </div>
            </div>
        </div>
    </div>
</script>

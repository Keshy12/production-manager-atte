<?php
/**
 * Szablony zakładki „Do wykonania" (lista urządzeń z otwartymi zleceniami).
 *
 * Wzorzec jak w commissions-card-template.php: <script type="text/template">
 * z tokenami ${nazwa}; JS (commissions-work.js) podstawia wartości z obiektów,
 * które sam buduje. Trzy szablony:
 *
 *   workGroupHead     — nagłówek odbiorcy (tylko admin; nie-admin widzi
 *                       tylko swoje zlecenia, więc odbiorcy nie pokazujemy).
 *   workDeviceRow     — wiersz urządzenia (urządzenie + wersja BOM): nazwa,
 *                       opis, liczba zleceń, suma „do wykonania" i jeden
 *                       przycisk „Raportuj produkcję". JS przełącza klasę
 *                       is-open na .cx-wd (bez Bootstrap collapse) i
 *                       aria-expanded na .cx-wd-row.
 *   workCommissionRow — wiersz zlecenia wewnątrz rozwiniętego urządzenia
 *                       (JS wstawia go do .cx-wd-items). Bez odbiorcy.
 *
 * „Raportuj produkcję" to zwykły formularz POST (działa bez JS) — otwiera
 * formularz produkcji w nowej karcie z wybranym urządzeniem. CSS chowa go
 * dla SKU (brak raportowania produkcji SKU).
 */
?>
<script type="text/template" data-template="workGroupHead">
    <div class="cx-wg-head">
        <span class="cx-wg-avatar" aria-hidden="true"><i class="bi bi-person"></i></span>
        <span class="cx-wg-name">${receiverName}</span>
        <span class="cx-wg-meta">
            <span>${commissionCountLabel}</span>
            <span class="cx-wg-sep" aria-hidden="true">·</span>
            <span><b>${qtyOutstandingTotal}</b> szt. do wykonania</span>
        </span>
    </div>
</script>

<script type="text/template" data-template="workDeviceRow">
    <div class="cx-wd" data-group-key="${groupKey}" data-device-type="${deviceType}" style="--cx-prio: ${color};">
        <div class="cx-wd-row" role="button" tabindex="0" aria-expanded="false"
             title="Pokaż / ukryj zlecenia tego urządzenia">
            <span class="cx-wd-chevron" aria-hidden="true"><i class="bi bi-chevron-right"></i></span>

            <span class="cx-type-badge cx-wd-type" data-type="${deviceType}">${deviceTypeLabel}</span>

            <div class="cx-wd-main">
                <div class="cx-wd-name">${deviceName}</div>
                <div class="cx-wd-sub">
                    <span class="cx-wd-desc" title="${deviceDescription}">${deviceDescription}</span><span class="cx-wd-variant">${deviceVariant}</span>
                </div>
            </div>

            <div class="cx-wd-count">
                <span class="cx-wd-count-main">${commissionCountLabel}</span>
                <span class="cx-wd-count-sub">zlec. ${qtyOrderedTotal} · wyprod. ${qtyProducedTotal}</span>
            </div>

            <div class="cx-wd-qty">
                <span class="cx-wd-qty-num">${qtyOutstandingTotal}</span>
                <span class="cx-wd-qty-label">do wykonania</span>
            </div>

            <form class="cx-wd-launch" method="POST" target="_blank" data-device-type="${deviceType}"
                  action="http://<?= BASEURL ?>/public_html/components/Production/production-view.php?redirect=true">
                <input type="hidden" name="device_type" value="${deviceType}">
                <input type="hidden" name="device_id" value="${deviceBomId}">
                <button type="submit" class="btn btn-sm btn-outline-primary"
                        title="Otwiera formularz produkcji w nowej karcie">
                    <i class="bi bi-cpu" aria-hidden="true"></i> Raportuj produkcję
                </button>
            </form>
        </div>

        <div class="cx-wd-items"></div>
    </div>
</script>

<script type="text/template" data-template="workCommissionRow">
    <div class="cx-wc cx-commission cx-tone--${stateTone} ${cancelledClass}"
         data-commission-id="${id}"
         data-grouped-ids="${groupedIds}"
         style="--cx-prio: ${color};">

        <span class="cx-wc-id">#${id}</span>

        <span class="cx-wc-wh" title="Magazyn docelowy">
            <i class="bi bi-arrow-right-short" aria-hidden="true"></i>${warehouseTo}
        </span>

        <span class="cx-wc-qty">
            <span>zlecono <b>${quantity}</b></span>
            <span>wyprod. <b>${quantityProduced}</b></span>
            <span class="cx-wc-due">do wyk. <b>${qtyOutstanding}</b></span>
        </span>

        <span class="cx-wc-state">
            <span class="cx-state" title="Status zlecenia"><span class="cx-state-dot"></span>${stateLabel}</span>
        </span>

        <span class="cx-wc-date" title="${createdAtFull}">${createdAtLabel}</span>

        <div class="cx-wc-actions dropdown">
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
</script>

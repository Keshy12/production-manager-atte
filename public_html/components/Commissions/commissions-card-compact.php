<script type="text/template" data-template="commissionCardCompact">
    <div class="card cx-commission cx-compact cx-tone--${stateTone} ${cancelledClass}"
         style="--cx-prio: ${color};"
         data-grouped-ids="${groupedIds}">

        <div class="cx-cmp-top">
            <h3 class="cx-title">${deviceName}</h3>
            <span class="cx-state" title="Status zlecenia"><span class="cx-state-dot"></span>${stateLabel}</span>

            <div class="dropdown">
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

        <div class="cx-cmp-meta">
            <span class="cx-recv"><i class="bi bi-person"></i> ${receiversName}</span>
            <span class="cx-wh"><i class="bi bi-arrow-right-short"></i> ${warehouseTo}</span>
        </div>

        <div class="cx-hero">
            <div class="cx-hero-num">${qtyOutstanding}</div>
            <div class="cx-label">do wykonania</div>
        </div>

        <div class="cx-progress" role="progressbar" aria-label="Postęp produkcji"
             aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPct}">
            <div class="cx-progress-fill" style="width: ${progressPct}%;"></div>
        </div>

        <div class="cx-cmp-qty">
            <span>Zlecono <b>${quantity}</b></span>
            <span>Wyprodukowano <b>${quantityProduced}</b></span>
        </div>
    </div>
</script>

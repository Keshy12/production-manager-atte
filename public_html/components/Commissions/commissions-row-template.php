<script type="text/template" data-template="commissionRow">
    <div class="cx-hrow-wrap">
        <div class="cx-hrow cx-commission cx-tone--${stateTone} ${cancelledClass}"
             style="--cx-prio: ${color};"
             data-commission-id="${id}"
             data-grouped-ids="${groupedIds}">

            <button type="button"
                    class="cx-icon-btn cx-hrow-toggle collapsed"
                    data-toggle="collapse"
                    data-target="#cxHist-${id}"
                    aria-expanded="false"
                    aria-controls="cxHist-${id}"
                    aria-label="Pokaż szczegóły zlecenia">
                <i class="bi bi-chevron-down"></i>
            </button>

            <div class="cx-hrow-cell cx-hrow-device">
                <div class="cx-hrow-name"><span class="dt-badge dt--${deviceType}">${deviceType}</span>${deviceName}</div>
                <div class="cx-hrow-sub cx-ver">${deviceLaminateAndVersion}</div>
                <div ${showGroupBadge} class="cx-hrow-group">
                    <span class="badge badge-warning"><i class="bi bi-layers"></i> Zgrupowane: ${groupedCount}</span>
                </div>
            </div>

            <div class="cx-hrow-cell cx-hrow-recv"><i class="bi bi-person"></i> ${receiversName}</div>

            <div class="cx-hrow-cell cx-hrow-qty">
                <span><b>${quantity}</b> zlecone</span>
                <span><b>${quantityProduced}</b> wyprod.</span>
                <span><b>${quantityReturned}</b> dostarcz.</span>
            </div>

            <div class="cx-hrow-cell cx-hrow-state">
                <span class="cx-state"><span class="cx-state-dot"></span>${stateLabel}</span>
            </div>

            <div class="cx-hrow-cell cx-hrow-date">
                <i class="bi bi-calendar"></i> ${createdAtLabel}
            </div>

            <div class="cx-hrow-cell cx-hrow-actions dropdown">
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

        <div class="collapse cx-hrow-detail" id="cxHist-${id}"></div>
    </div>
</script>

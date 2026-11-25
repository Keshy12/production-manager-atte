<script type="text/template" data-template="commissionCard">
    <div class="card cx-commission cx-tone--${stateTone} ${cancelledClass}"
         style="--cx-prio: ${color}; min-width: 360px; max-width: 400px; box-shadow: -5px 0px 0px 0px ${color};"
         data-grouped-ids="${groupedIds}">

        <div class="cx-head">
            <div class="cx-head-top">
                <h3 class="cx-title">${deviceName}</h3>
                <span class="cx-state" title="Status zlecenia"><span class="cx-state-dot"></span>${stateLabel}</span>
            </div>

            <div class="cx-meta">
                <span class="cx-ver">${deviceLaminateAndVersion}</span>
                <span class="cx-recv"><i class="bi bi-person"></i> ${receiversName}</span>
            </div>

            <div class="cx-head-sub">
                <button class="cx-desc-toggle collapsed"
                        type="button"
                        data-toggle="collapse"
                        data-target="#deviceDesc-${id}"
                        aria-expanded="false"
                        aria-controls="deviceDesc-${id}">
                    Opis <i class="bi bi-chevron-down"></i>
                </button>
                <span class="cx-prio-chip" data-prio="${priorityLabel}"><span class="cx-prio-dot"></span>${priorityLabel}</span>
            </div>

            <div class="collapse" id="deviceDesc-${id}">
                <div class="cx-desc">${deviceDescription}</div>
            </div>
        </div>

        <div class="cx-body">
            <div ${showGroupBadge} class="cx-badge-row">
                <span class="badge badge-warning">
                    <i class="bi bi-layers"></i> Zgrupowane: ${groupedCount} zleceń
                </span>
            </div>

            <div ${showPartialCancellationBadge} class="cx-badge-row">
                <span class="badge badge-danger">
                    <i class="bi bi-exclamation-circle"></i> ${cancelledInGroup}/${totalInGroup} anulowane
                </span>
            </div>

            <div ${showPotentialGroupBadge} class="cx-badge-row">
                <span class="badge badge-secondary">
                    <i class="bi bi-stack"></i> Możliwe do zgrupowania: ${potentialGroupCount} zleceń
                </span>
            </div>

            <div class="cx-hero">
                <div class="cx-hero-num">${qtyOutstanding}</div>
                <div class="cx-label">do wykonania</div>
            </div>

            <div class="cx-progress" role="progressbar" aria-label="Postęp produkcji"
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPct}">
                <div class="cx-progress-fill" style="width: ${progressPct}%;"></div>
            </div>

            <div class="cx-figures">
                <div class="cx-fig quantity">
                    <div class="cx-fig-num">${quantity}</div>
                    <div class="cx-label">Zlecono</div>
                </div>
                <div class="cx-fig quantityProduced">
                    <div class="cx-fig-num">${quantityProduced}</div>
                    <div class="cx-label">Wyprodukowano</div>
                </div>
                <div class="cx-fig quantityReturned">
                    <div class="cx-fig-num">${quantityReturned}</div>
                    <div class="cx-label">Dostarczono</div>
                </div>
            </div>
        </div>

        <div class="cx-foot">
            <time class="cx-date" datetime="${createdAtIso}" title="${createdAtFull}">
                <i class="bi bi-calendar"></i> ${createdAtLabel}
            </time>

            <div class="cx-foot-actions">
                <button type="button"
                        class="cx-icon-btn commission-info-btn"
                        tabindex="0"
                        role="button"
                        data-toggle="popover"
                        data-trigger="click"
                        data-placement="bottom"
                        title="Informacje o zleceniu"
                        data-html="true"
                        data-content="<strong>Z magazynu:</strong> ${warehouseFrom}<br><strong>Do magazynu:</strong> ${warehouseTo}">
                    <i class="bi bi-info-circle"></i>
                </button>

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
        </div>
    </div>
</script>

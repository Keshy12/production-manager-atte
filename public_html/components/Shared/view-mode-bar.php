<?php
/**
 * WSPÓLNY pasek trybu widoku (administrator / normalny).
 *
 * Wstawiany przez layout (public_html/assets/layout/header.php) — ten sam
 * komponent na każdej stronie, która ma tryby (patrz config/view-modes.php).
 * Widoczny TYLKO dla administratora — zwykły użytkownik nie ma czego
 * przełączać, więc nie widzi paska.
 *
 * Zmienna $viewMode* (wstrzykiwane przez includeWithVariables) są
 * dostępne, ale wszystko czytamy z klasy — jedno źródło prawdy.
 */
use Atte\Utils\ViewMode;

$vmRoute = ViewMode::route();
$vmCapability = ViewMode::capability($vmRoute);

// Strona bez trybów albo zwykły użytkownik — nie renderujemy nic.
if ($vmCapability === null || !ViewMode::isAdminUser()) {
    return;
}

$vmMode = ViewMode::effectiveMode($vmRoute);
$vmCanSwitch = ($vmCapability === ViewMode::CAP_BOTH);
$vmLabels = ViewMode::labels();
$vmLabel = $vmLabels[$vmMode] ?? $vmLabels[ViewMode::MODE_ADMIN];
?>
    <div class="vm-wrap">
        <div class="vm-bar" id="viewModeBar"
             data-mode="<?= htmlspecialchars($vmMode, ENT_QUOTES) ?>"
             data-label-admin="<?= htmlspecialchars($vmLabels[ViewMode::MODE_ADMIN]['label'], ENT_QUOTES) ?>"
             data-text-admin="<?= htmlspecialchars($vmLabels[ViewMode::MODE_ADMIN]['text'], ENT_QUOTES) ?>"
             data-label-normal="<?= htmlspecialchars($vmLabels[ViewMode::MODE_NORMAL]['label'], ENT_QUOTES) ?>"
             data-text-normal="<?= htmlspecialchars($vmLabels[ViewMode::MODE_NORMAL]['text'], ENT_QUOTES) ?>">
            <span class="vm-badge">
                <i class="bi <?= htmlspecialchars($vmLabel['icon'], ENT_QUOTES) ?>" aria-hidden="true"></i>
                <span id="viewModeBadgeText"><?= htmlspecialchars($vmLabel['label'], ENT_QUOTES) ?></span>
            </span>
            <span class="vm-text" id="viewModeText"><?= htmlspecialchars($vmLabel['text'], ENT_QUOTES) ?></span>
            <?php if ($vmCanSwitch): ?>
                <div class="vm-seg" role="group" aria-label="Tryb widoku" id="viewModeSeg">
                    <button type="button" data-mode="admin"
                            class="<?= $vmMode === ViewMode::MODE_ADMIN ? 'is-active' : '' ?>"
                            aria-pressed="<?= $vmMode === ViewMode::MODE_ADMIN ? 'true' : 'false' ?>">Administrator</button>
                    <button type="button" data-mode="normal"
                            class="<?= $vmMode === ViewMode::MODE_NORMAL ? 'is-active' : '' ?>"
                            aria-pressed="<?= $vmMode === ViewMode::MODE_NORMAL ? 'true' : 'false' ?>">Normalny</button>
                </div>
            <?php endif; ?>
        </div>
    </div>

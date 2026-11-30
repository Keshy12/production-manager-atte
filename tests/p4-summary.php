<?php
/**
 * CLI helper — liczy podsumowanie karty po stronie PHP.
 *
 *   php tests/p4-summary.php '<json lista elementów>'
 *
 * Wypisuje JSON: {"html": "...", "title": "..."}. Używany przez
 * tests/jsdom/p4-summary-parity.js, żeby sprawdzić, że
 * prx_card_summary() (PHP) i PurchaseUI.cardSummary() (JS) dają
 * BAJT W BAJT taki sam wynik dla tej samej listy elementów.
 */
require_once __DIR__ . '/../public_html/components/Admin/Purchase/_shared/purchase-format.php';

$raw = $argv[1] ?? '[]';
$items = json_decode($raw, true);
if (!is_array($items)) {
    fwrite(STDERR, "Zly JSON\n");
    exit(1);
}

[$html, $title] = prx_card_summary($items, ' · ', 'vxe-sum-missing');
echo json_encode(['html' => $html, 'title' => $title], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

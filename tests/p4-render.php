<?php
/**
 * CLI renderer stron P4 — zapisuje HTML do plików dla harnessu jsdom.
 *
 *   php tests/p4-render.php <katalog_wyjsciowy>
 *
 * Renderuje dwie strony (lista dostawców + karta dostawcy) z sesją
 * admina, bez JS — dokładnie tak, jak je widzi przeglądarka.
 */
require_once __DIR__ . '/../config/config.php';

$outDir = $argv[1] ?? (sys_get_temp_dir() . '/p4-render');
if (!is_dir($outDir)) { mkdir($outDir, 0777, true); }

$_SESSION['isAdmin'] = true;
$_SESSION['user_id'] = 1;

$vendorsDir = __DIR__ . '/../public_html/components/Admin/Purchase/Vendors/';

// --- Lista dostawców ---
$_GET = [];
$_SERVER['REQUEST_URI'] = '/admin/purchase/vendors';
ob_start();
include $vendorsDir . 'vendors-view.php';
$listHtml = ob_get_clean();
file_put_contents($outDir . '/vendors-list.html', $listHtml);
echo "vendors-list.html: " . strlen($listHtml) . " B\n";

// --- Karta dostawcy (pierwszy dostawca z bazy) ---
$MsaDB = Atte\DB\MsaDB::getInstance();
$id = (int)$MsaDB->db->query('SELECT MIN(id) FROM `list__vendor`')->fetchColumn();
$_GET = ['id' => (string)$id];
$_SERVER['REQUEST_URI'] = '/admin/purchase/vendors/edit?id=' . $id;
ob_start();
include $vendorsDir . 'edit/vendor-edit-view.php';
$editHtml = ob_get_clean();
file_put_contents($outDir . '/vendor-edit.html', $editHtml);
echo "vendor-edit.html: " . strlen($editHtml) . " B (vendor #$id)\n";

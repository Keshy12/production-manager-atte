-- Migration: dodaje nullable pole `shop_url` ("Adres sklepu") do tabeli
-- `list__vendor`. Edytowane na /admin/purchase/vendors/edit; w koszyku
-- (/purchase/cart) tabela wariantów części otwiera ten adres w nowej
-- karcie, żeby operator mógł sprawdzić cenę u każdego dostawcy.
--
-- Operacje:
--   1. ADD COLUMN `shop_url` VARCHAR(500) NULL AFTER `additional_data` (idempotent)
--
-- Idempotent: DDL bramkowany zapytaniem do INFORMATION_SCHEMA.COLUMNS,
-- więc ponowne uruchomienie na bazie z już dodaną kolumną jest no-opem
-- (ten sam wzorzec co 2026_10_04_purchase_rfq_vendor_reference.sql).

-- ── 1. ADD COLUMN shop_url ────────────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'list__vendor'
       AND COLUMN_NAME  = 'shop_url'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `list__vendor`
        ADD COLUMN `shop_url` varchar(500) DEFAULT NULL
            AFTER `additional_data`',
    'SELECT ''shop_url already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

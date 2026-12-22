-- Migration: dodaje kolumnę `currency` do `purchase__delivery_line` —
-- waluta pozycji faktury / WZ.
--
-- Kontekst: dokument dostawcy ma jedną walutę (nagłówek `purchase__delivery`),
-- ale jedna faktura może mieć pozycje w różnych walutach (np. większość w PLN,
-- jedna pozycja w USD). Kolumna trzyma walutę pozycji:
--   NULL  → pozycja dziedziczy walutę dokumentu dostawcy (stare wiersze),
--   'USD' → pozycja ma własną walutę.
--
-- Użycie kolumny:
--   1. dopasowanie pozycji do zamówienia — tylko pozycje PO w tej samej
--      walucie (DeliveryMatcher),
--   2. walidacja przy zatwierdzeniu — „waluta pozycji różni się od waluty
--      zamówienia" (blokada przed zatwierdzeniem),
--   3. zapis ceny z dokumentu do zamówienia — tylko gdy waluty się zgadzają
--      (PurchaseActionHandler::postDelivery).
--
-- Operacje:
--   1. ADD COLUMN `currency` VARCHAR(3) NULL AFTER `unit_price` (idempotent)
--
-- Idempotent: DDL bramkowany zapytaniem do INFORMATION_SCHEMA.COLUMNS,
-- więc ponowne uruchomienie na bazie z już dodaną kolumną jest no-opem
-- (ten sam wzorzec co 2026_10_04_purchase_rfq_vendor_reference.sql).

-- ── 1. ADD COLUMN currency ───────────────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__delivery_line'
       AND COLUMN_NAME  = 'currency'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `purchase__delivery_line`
        ADD COLUMN `currency` varchar(3) DEFAULT NULL
            AFTER `unit_price`',
    'SELECT ''currency already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Migration: dodaje nullable pole `vendor_reference` ("Numer u dostawcy")
-- do tabeli `purchase__rfq`. Pole ustawiane przez operatora przy oznaczaniu
-- odpowiedzi na zapytanie (markRfqRespondedWithPrices), żeby można było
-- się później odwołać do tego numeru w korespondencji z dostawcą.
--
-- Operacje:
--   1. ADD COLUMN `vendor_reference` VARCHAR(128) NULL  (idempotent)
--      Pozycja po `rfq_number` — zgodnie z aktualnym kształtem tabeli
--      (CREATE TABLE w atte_ms_struct_new.sql).
--
-- Idempotent: DDL bramkowany zapytaniem do INFORMATION_SCHEMA.COLUMNS,
-- więc ponowne uruchomienie na bazie z już dodaną kolumną jest no-opem
-- (ten sam wzorzec co 2026_09_28_create_email_drafts.sql).
--
-- Uruchomienie przez standardowy runner migracji (nie uruchamiaj ręcznie
-- w trakcie normalnej sesji DB).

-- ── 1. ADD COLUMN vendor_reference ────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__rfq'
       AND COLUMN_NAME  = 'vendor_reference'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `purchase__rfq`
        ADD COLUMN `vendor_reference` varchar(128) DEFAULT NULL
            AFTER `rfq_number`',
    'SELECT ''vendor_reference already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
-- =====================================================================
-- 2026-11-27 — Indeks pod stronę /warehouse (stany magazynowe)
-- =====================================================================
--
-- Po co:
--   Endpoint public_html/components/Warehouse/warehouse-table.php liczy
--   netto per komponent (i per magazyn) dla czterech tabel inwentarza:
--     SUM(qty) ... WHERE is_cancelled = 0 GROUP BY <typ>_id[, sub_magazine_id]
--   Bez tego indeksu MariaDB wybiera idx_cancelled_timestamp i skanuje
--   ~200 tys. wierszy z „Using temporary; Using filesort".
--   Indeks pokrywający (wszystkie potrzebne kolumny w indeksie) pozwala
--   policzyć agregat bez czytania wierszy tabeli.
--
-- Co:
--   Jeden indeks `idx_wh_stock` na każdej tabeli inventory__*:
--     (<typ>_id, is_cancelled, sub_magazine_id, qty)
--   Endpoint sam wykrywa ten indeks (information_schema) i go używa;
--   bez indeksu działa dalej, tylko wolniej.
--
-- Bezpieczeństwo:
--   - Zmiana tylko schematu indeksów — ŻADNE dane nie są modyfikowane.
--   - Idempotentne: IF NOT EXISTS (MariaDB 10.4+) — ponowne uruchomienie
--     nic nie robi.
--   - ALGORITHM=INPLACE, LOCK=NONE — tabela pozostaje dostępna do odczytu
--     i zapisu w trakcie budowy indeksu (online DDL InnoDB).
--   - Czas: kilka–kilkanaście sekund na tabelę (inventory__sku ~656 tys.
--     wierszy). Najlepiej uruchomić poza godzinami pracy produkcji.
--
-- Uruchomienie (prod):
--   mysql -u <user> -p atte_ms < public_html/migrations/2026_11_27_warehouse_stock_index.sql
--
-- Wycofanie (rollback):
--   ALTER TABLE `inventory__parts` DROP INDEX `idx_wh_stock`;
--   ALTER TABLE `inventory__sku`   DROP INDEX `idx_wh_stock`;
--   ALTER TABLE `inventory__tht`   DROP INDEX `idx_wh_stock`;
--   ALTER TABLE `inventory__smd`   DROP INDEX `idx_wh_stock`;
-- =====================================================================

ALTER TABLE `inventory__parts`
    ADD INDEX IF NOT EXISTS `idx_wh_stock` (`parts_id`, `is_cancelled`, `sub_magazine_id`, `qty`),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE `inventory__sku`
    ADD INDEX IF NOT EXISTS `idx_wh_stock` (`sku_id`, `is_cancelled`, `sub_magazine_id`, `qty`),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE `inventory__tht`
    ADD INDEX IF NOT EXISTS `idx_wh_stock` (`tht_id`, `is_cancelled`, `sub_magazine_id`, `qty`),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE `inventory__smd`
    ADD INDEX IF NOT EXISTS `idx_wh_stock` (`smd_id`, `is_cancelled`, `sub_magazine_id`, `qty`),
    ALGORITHM=INPLACE, LOCK=NONE;

-- Weryfikacja: powinny być 4 wiersze (po jednym na tabelę).
SELECT TABLE_NAME, INDEX_NAME
  FROM information_schema.STATISTICS
 WHERE TABLE_SCHEMA = DATABASE()
   AND INDEX_NAME = 'idx_wh_stock'
   AND SEQ_IN_INDEX = 1
 ORDER BY TABLE_NAME;

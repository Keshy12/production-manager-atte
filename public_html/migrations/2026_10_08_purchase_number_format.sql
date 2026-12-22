-- Migration: reshape purchase__number_counter to support the per-vendor
-- document-numbering scheme.
--
--   New numbering:
--     RFQ →  RFQ/{vendor_id:05}/{seq:05}       e.g. RFQ/00021/00001
--     PO  →  PO/{vendor_id:05}/{seq:05}        e.g. PO/00021/00001
--     GRN →  GRN/{seq:06}                      e.g. GRN/000001
--
-- vendor_id=0 is the sentinel for the global GRN sequence. PZ is renamed
-- to GRN; the year segment is dropped from every format.
--
-- Target shape:
--   CREATE TABLE purchase__number_counter (
--       type       ENUM('rfq','po','grn') NOT NULL,
--       vendor_id  INT(11)                NOT NULL DEFAULT 0,
--       last_value INT(11)                NOT NULL DEFAULT 0,
--       PRIMARY KEY (type, vendor_id)
--   )
--
-- Idempotent: each step is gated by an INFORMATION_SCHEMA probe; re-runs
-- on a fully-reshaped database are silent no-ops. Same style as
-- 2026_10_04_purchase_rfq_vendor_reference.sql.
--
-- Steps:
--   1. Create the target table fresh (only when the table is missing).
--   2. DROP the legacy PRIMARY KEY if it isn't already (type,vendor_id).
--      MUST precede the column drop: on MariaDB (the local server is
--      10.4.32) dropping a PK column does NOT auto-drop the PK index —
--      the index keeps a dangling reference to the dropped column and
--      the subsequent DROP COLUMN fails with error 1072 ("Key column
--      'year' doesn't exist in table"). Dropping the PK first avoids
--      that deadlock.
--   3. Drop the `year` column (safe now — the PK no longer references it).
--   4. Add `vendor_id` column with DEFAULT 0 (existing rows survive).
--   5. Collapse legacy rows that now share (type, vendor_id=0) by
--      aggregating MAX(last_value) — old shape was (year, type), so
--      several years of the same type would collide on the new PK.
--   6. ADD PRIMARY KEY (type, vendor_id) (no DROP needed — step 2 handled
--      any stale PK).
--   7. Convert any `type='pz'` rows to `type='grn'` (must run BEFORE
--      the enum MODIFY — MariaDB refuses to drop an enum value still
--      in use).
--   8. MODIFY type ENUM('rfq','po','grn').
--
-- Run via the standard migration runner; don't paste into a live DB
-- session.

-- ── 1. Create the target table from scratch when missing ──────────────
SET @table_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
);

SET @ddl := IF(@table_exists = 0,
    'CREATE TABLE `purchase__number_counter` (
        `type`       enum(''rfq'',''po'',''grn'') NOT NULL,
        `vendor_id`  int(11) NOT NULL DEFAULT 0,
        `last_value` int(11) NOT NULL DEFAULT 0,
        PRIMARY KEY (`type`,`vendor_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci',
    'SELECT ''purchase__number_counter already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 2. Drop the legacy PRIMARY KEY (must precede the column drop) ─────
-- On MariaDB, dropping a PK column does NOT auto-drop the PK index;
-- dropping the PK first avoids the error 1072 deadlock.
SET @pk_cols := (
    SELECT IFNULL(GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ','), '')
      FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
       AND INDEX_NAME   = 'PRIMARY'
);

SET @ddl := IF(@pk_cols <> '' AND @pk_cols <> 'type,vendor_id',
    'ALTER TABLE `purchase__number_counter` DROP PRIMARY KEY',
    'SELECT ''no legacy PRIMARY KEY to drop'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 3. Drop `year` column if present ────────────────────────────────
-- Safe now — the PK no longer references it.
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
       AND COLUMN_NAME  = 'year'
);

SET @ddl := IF(@col_exists > 0,
    'ALTER TABLE `purchase__number_counter` DROP COLUMN `year`',
    'SELECT ''year already absent'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 4. Add `vendor_id` column if absent ─────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
       AND COLUMN_NAME  = 'vendor_id'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `purchase__number_counter`
        ADD COLUMN `vendor_id` INT(11) NOT NULL DEFAULT 0 AFTER `type`',
    'SELECT ''vendor_id already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 5. Collapse legacy duplicate (type, vendor_id) rows ─────────────
-- Old shape keyed on (year, type); after dropping `year`, multiple years
-- of the same type collide on (type, vendor_id=0). Aggregate MAX and
-- de-dupe via a temporary table so the upcoming PK change succeeds.
SET @dup_count := (
    SELECT COUNT(*) - COUNT(DISTINCT type, vendor_id)
      FROM `purchase__number_counter`
);

SET @ddl := IF(@dup_count > 0,
    'CREATE TEMPORARY TABLE `_tmp_counter_reshape` (
        `type`       ENUM(''rfq'',''po'',''grn'') NOT NULL,
        `vendor_id`  INT(11) NOT NULL DEFAULT 0,
        `last_value` INT(11) NOT NULL DEFAULT 0
     ) ENGINE=Memory',
    'SELECT ''no duplicate (type,vendor_id) keys'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Re-probe — only re-aggregate when duplicates still exist.
SET @dup_count := (
    SELECT COUNT(*) - COUNT(DISTINCT type, vendor_id)
      FROM `purchase__number_counter`
);

SET @ddl := IF(@dup_count > 0,
    'INSERT INTO `_tmp_counter_reshape` (`type`, `vendor_id`, `last_value`)
        SELECT `type`, `vendor_id`, MAX(`last_value`)
          FROM `purchase__number_counter`
         GROUP BY `type`, `vendor_id`',
    'SELECT ''skip insert into _tmp_counter_reshape'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @dup_count := (
    SELECT COUNT(*) - COUNT(DISTINCT type, vendor_id)
      FROM `purchase__number_counter`
);

SET @ddl := IF(@dup_count > 0,
    'TRUNCATE TABLE `purchase__number_counter`',
    'SELECT ''skip truncate'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- After truncate, the table should be empty (no dups possible).
SET @dup_count := (
    SELECT COUNT(*) - COUNT(DISTINCT type, vendor_id)
      FROM `purchase__number_counter`
);

SET @ddl := IF(@dup_count > 0,
    'INSERT INTO `purchase__number_counter` (`type`, `vendor_id`, `last_value`)
        SELECT `type`, `vendor_id`, `last_value` FROM `_tmp_counter_reshape`',
    'SELECT ''no rows to re-insert'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Temp table is dropped unconditionally; safe to re-create on next run.
DROP TEMPORARY TABLE IF EXISTS `_tmp_counter_reshape`;

-- ── 6. ADD PRIMARY KEY (type, vendor_id) ────────────────────────────
-- No DROP needed — step 2 already removed any stale PK.
SET @pk_cols := (
    SELECT IFNULL(GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ','), '')
      FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
       AND INDEX_NAME   = 'PRIMARY'
);

SET @ddl := IF(@pk_cols <> 'type,vendor_id',
    'ALTER TABLE `purchase__number_counter`
        ADD PRIMARY KEY (`type`, `vendor_id`)',
    'SELECT ''PRIMARY KEY (type,vendor_id) already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 7. Convert legacy `type='pz'` rows to `'grn'` ───────────────────
-- UPDATE always runs but is a no-op when no rows match.
UPDATE `purchase__number_counter`
   SET `type` = 'grn'
 WHERE `type` = 'pz';

-- ── 8. MODIFY type ENUM('rfq','po','grn') ───────────────────────────
SET @col_type := (
    SELECT COLUMN_TYPE
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'purchase__number_counter'
       AND COLUMN_NAME  = 'type'
);

SET @ddl := IF(
    @col_type IS NULL
    OR LOCATE(''grn'', @col_type) = 0
    OR LOCATE(''pz'',  @col_type) > 0,
    'ALTER TABLE `purchase__number_counter`
        MODIFY `type` ENUM(''rfq'',''po'',''grn'') NOT NULL',
    'SELECT ''type already ENUM(''rfq'',''po'',''grn'')'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
-- Migration: global email templates table `email_draft` +
-- two FK columns on `list__vendor` (preferred_email_draft_rfq_id,
-- preferred_email_draft_po_id).
--
-- Replaces the per-vendor `email_subject_template` /
-- `email_body_template` columns that the previous iteration added
-- directly to `list__vendor`. The new architecture separates concerns:
--   - `email_draft`  — global catalogue of reusable email templates,
--                       edited on /admin/purchase/email-drafts
--   - `list__vendor` — FK pointers only (one for RFQ, one for PO)
--
-- The /admin/purchase/documents/send wizard's step 4 resolves the
-- vendor's preferred draft (NULL → system default fallback) and runs
-- the same `applyTemplate()` parser that the JS preview uses.
--
-- Operations in order:
--   1. DROP email_subject_template       (if present)
--   2. DROP email_body_template          (if present)
--   3. CREATE TABLE email_draft          (idempotent via IF NOT EXISTS)
--   4. ADD COLUMN preferred_email_draft_rfq_id INT(11) NULL  (idempotent)
--   5. ADD COLUMN preferred_email_draft_po_id  INT(11) NULL  (idempotent)
--   6. ADD FK fk_vendor_rfq_draft        (idempotent via TABLE_CONSTRAINTS)
--   7. ADD FK fk_vendor_po_draft         (idempotent via TABLE_CONSTRAINTS)
--   8. Seed one example draft 'Domyślny' (idempotent — skipped on re-run)
--   9. ADD COLUMN applies_to ENUM('rfq','po','both') (idempotent)
--  10. Backfill applies_to = 'both' for any rows missing it (defensive)
--
-- Idempotent: every DDL is gated on an INFORMATION_SCHEMA lookup, so
-- re-running this script is a no-op. Re-runs of the previous
-- `2026_09_28_add_vendor_email_templates.sql` migration are also
-- safe — that runner only runs the old ALTERs, but the column
-- existence checks here treat them as "already present" and DROP
-- them so we end up with the same end state regardless of order.
--
-- Run via:
--   php src/cron/migrate-email-drafts.php

-- ── 1. DROP email_subject_template ────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'list__vendor'
       AND COLUMN_NAME  = 'email_subject_template'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''email_subject_template already absent'' AS status',
    'ALTER TABLE `list__vendor` DROP COLUMN `email_subject_template`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 2. DROP email_body_template ───────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'list__vendor'
       AND COLUMN_NAME  = 'email_body_template'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''email_body_template already absent'' AS status',
    'ALTER TABLE `list__vendor` DROP COLUMN `email_body_template`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 3. CREATE TABLE email_draft ──────────────────────────────────────
--
-- `IF NOT EXISTS` makes this a no-op on re-run (MySQL ≥ 5.6). We do
-- NOT gate this on an INFORMATION_SCHEMA.TABLES lookup because the
-- `IF NOT EXISTS` clause is the canonical pattern for CREATE TABLE
-- idempotency and is portable across MySQL/MariaDB versions in use.
--
-- Column `is_active` uses snake_case to follow the conventional
-- MySQL naming. The PHP repository aliases it to `isActive` in SELECTs
-- so the entity layer stays camelCase like every other DTO in the
-- project.
CREATE TABLE IF NOT EXISTS `email_draft` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(255) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `body` MEDIUMTEXT NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_active_name` (`is_active`, `name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ── 4. ADD COLUMN preferred_email_draft_rfq_id ───────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'list__vendor'
       AND COLUMN_NAME  = 'preferred_email_draft_rfq_id'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `list__vendor`
        ADD COLUMN `preferred_email_draft_rfq_id` INT(11) NULL
            AFTER `comment`',
    'SELECT ''preferred_email_draft_rfq_id already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 5. ADD COLUMN preferred_email_draft_po_id ────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'list__vendor'
       AND COLUMN_NAME  = 'preferred_email_draft_po_id'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `list__vendor`
        ADD COLUMN `preferred_email_draft_po_id` INT(11) NULL
            AFTER `preferred_email_draft_rfq_id`',
    'SELECT ''preferred_email_draft_po_id already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 6. ADD FK fk_vendor_rfq_draft ────────────────────────────────────
--
-- Gated on INFORMATION_SCHEMA.TABLE_CONSTRAINTS so re-running the
-- migration is a no-op. We use CONSTRAINT_TYPE = 'FOREIGN KEY' to
-- disambiguate from indexes (which the same CONSTRAINT_NAME schema
-- can also surface in KEY_COLUMN_USAGE rows for FK indexes).
SET @fk_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA   = DATABASE()
       AND TABLE_NAME     = 'list__vendor'
       AND CONSTRAINT_NAME = 'fk_vendor_rfq_draft'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);

SET @ddl := IF(@fk_exists = 0,
    'ALTER TABLE `list__vendor`
        ADD CONSTRAINT `fk_vendor_rfq_draft`
            FOREIGN KEY (`preferred_email_draft_rfq_id`)
            REFERENCES `email_draft`(`id`) ON DELETE SET NULL',
    'SELECT ''fk_vendor_rfq_draft already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 7. ADD FK fk_vendor_po_draft ─────────────────────────────────────
SET @fk_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA   = DATABASE()
       AND TABLE_NAME     = 'list__vendor'
       AND CONSTRAINT_NAME = 'fk_vendor_po_draft'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);

SET @ddl := IF(@fk_exists = 0,
    'ALTER TABLE `list__vendor`
        ADD CONSTRAINT `fk_vendor_po_draft`
            FOREIGN KEY (`preferred_email_draft_po_id`)
            REFERENCES `email_draft`(`id`) ON DELETE SET NULL',
    'SELECT ''fk_vendor_po_draft already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 8. Seed one example draft 'Domyślny' ─────────────────────────────
--
-- Mirrors the Polish default template produced by
-- documents-send.js :: buildEmailBodyDefault() so the wizard has a
-- usable starting point out of the box. Re-runs of the migration
-- skip the INSERT (the existence check returns 1 on a populated DB).
SET @seed_exists := (
    SELECT COUNT(*) FROM `email_draft` WHERE `name` = 'Domyślny'
);

SET @ddl := IF(@seed_exists = 0,
    'INSERT INTO `email_draft`
        (`name`, `subject`, `body`, `is_active`, `created_at`, `updated_at`)
     VALUES (
        ''Domyślny'',
        ''Zapytanie ofertowe {document_number}'',
        ''Dotyczy: zapytanie ofertowe {document_number} — {vendor_name}\n\nSzanowni Państwo,\n\nZwracamy się z prośbą o ofertę na następujące części:\n\n{items}\n\nOczekiwany termin odpowiedzi: {expected_reply_date}.\n\nZ poważaniem,\n{created_by_name}'',
        1,
        NOW(),
        NOW()
     )',
    'SELECT ''default draft already seeded'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 9. ADD COLUMN applies_to ─────────────────────────────────────────
--
-- ENUM('rfq','po','both') controls whether a draft appears in the
-- Step 4 picker for a given document type. Default 'both' so every
-- existing draft keeps showing up for both RFQ and PO send wizards
-- — the previous behaviour was implicit, this just makes it explicit
-- and lets us carve out rfq-only / po-only templates later.
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'applies_to'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `email_draft`
        ADD COLUMN `applies_to` ENUM(''rfq'',''po'',''both'') NOT NULL DEFAULT ''both''
            AFTER `body`',
    'SELECT ''applies_to already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 10. Defensive backfill of applies_to ─────────────────────────────
--
-- The NOT NULL DEFAULT 'both' clause in step 9 already populates every
-- existing row on ADD COLUMN, so on a fresh install this UPDATE matches
-- zero rows. We keep it as a belt-and-braces guard for the unlikely
-- case where someone re-seeds rows with an explicit NULL/empty value
-- between step 9 and the first re-run of this migration. Gated on
-- column existence so re-runs against an old DB without the column
-- short-circuit cleanly.
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'applies_to'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''applies_to column absent — skipping backfill'' AS status',
    'UPDATE `email_draft`
        SET `applies_to` = ''both''
      WHERE `applies_to` IS NULL OR `applies_to` ='''''
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
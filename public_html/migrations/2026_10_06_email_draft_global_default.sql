-- Migration: global default draft for the /admin/purchase/documents/send
-- wizard. A draft can be marked as the global fallback for RFQ, for PO,
-- or for both. Vendor-level preference (list__vendor.preferred_email_draft_rfq_id
-- / _po_id, added in the previous migration) keeps priority over this
-- global default — this migration only adds the lower-priority fallback
-- layer the wizard consults when no vendor-level pointer is set.
--
-- Operations in order:
--   1. ADD COLUMN is_default_rfq TINYINT(1) (idempotent)
--   2. ADD COLUMN is_default_po  TINYINT(1) (idempotent)
--
-- Idempotent: every DDL is gated on an INFORMATION_SCHEMA lookup, so
-- re-running this script is a no-op against an already-migrated DB.
--
-- Why two boolean columns instead of a single ENUM('none','rfq','po','both')
-- (or a single is_default flag with a side type column)? Two reasons:
--   1. A single draft can be the default for BOTH RFQ and PO at the same
--      time. With two booleans the four states (none / rfq / po / both)
--      are independent, trivially composable in WHERE clauses
--      (`is_default_rfq = 1` is exact, no `IN ('rfq','both')` workaround),
--      and there's no need for a special 'both' enum value that would
--      compete with sibling rows trying to express the same idea.
--   2. There is NO uniqueness constraint on either column, which means
--      this migration does not have to clear any existing rows on ALTER
--      (the columns DEFAULT 0, so every pre-existing row ends up
--      "not default" with zero work). The application layer promotes a
--      draft via two simple UPDATEs in a transaction; with an enum +
--      uniqueness constraint the schema would have to invent a singleton
--      for "default for RFQ XOR PO" and ALTER TABLE would have to
--      touch every existing row to satisfy the new unique key, which
--      buys nothing here and complicates seed-and-rotate.
--
-- No data backfill is needed: a fresh install gets the columns with
-- DEFAULT 0, so no row is silently promoted to "default" by this
-- migration. The /admin/purchase/email-drafts edit form lets the
-- operator mark a draft as the global default explicitly, and the
-- wizard falls back to it only when the vendor-level pointer is NULL.
--
-- Run via:
--   php src/cron/migrate-email-draft-global-default.php

-- ── 1. ADD COLUMN is_default_rfq ──────────────────────────────────────
--
-- Lower-priority (after list__vendor.preferred_email_draft_rfq_id)
-- fallback for the RFQ step-4 picker. `AFTER is_active` keeps the
-- boolean cluster together in the SHOW CREATE TABLE output.
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_rfq'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `email_draft`
        ADD COLUMN `is_default_rfq` TINYINT(1) NOT NULL DEFAULT 0
            AFTER `is_active`',
    'SELECT ''is_default_rfq already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 2. ADD COLUMN is_default_po ───────────────────────────────────────
--
-- Mirrors step 1 for the PO side. Independent of is_default_rfq — the
-- same row may legitimately carry both flags, and that's the whole
-- point of using two booleans rather than an enum (see header).
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_po'
);

SET @ddl := IF(@col_exists = 0,
    'ALTER TABLE `email_draft`
        ADD COLUMN `is_default_po` TINYINT(1) NOT NULL DEFAULT 0
            AFTER `is_default_rfq`',
    'SELECT ''is_default_po already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
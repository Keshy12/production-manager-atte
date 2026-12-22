-- Migration: zastąpienie dwóch boolean kolumn `is_default_*` na
-- `email_draft` (dodanych w 2026_10_06) pojedynczą tabelą wskaźników
-- `email_draft_default`, w której `doc_type` jest kluczem głównym.
-- Vendor-level preference (`list__vendor.preferred_email_draft_rfq_id`
-- / `_po_id`) zachowuje swój priorytet — ta migracja jedynie
-- przenosi warstwę domyślnej wartości globalnej na niższy priorytet,
-- który kreator /admin/purchase/documents/send odpytuje, gdy brak
-- wskaźnika na poziomie vendora.
--
-- Dlaczego tabela wskaźników zamiast kolejnej kolumny boolean,
-- indeksu UNIQUE albo kolumny generowanej? Bo PRIMARY KEY na
-- `doc_type` czyni "co najwyżej jeden globalny domyślny szablon na
-- typ dokumentu" INWARIANTEM STRUKTURALNYM: fizycznie nie mogą
-- istnieć dwa wiersze dla 'rfq' (ani dla 'po'). Poprzedni projekt
-- (dwie kolumny `is_default_*` boolean na katalogu) zostawiał
-- unikalność jako konwencję warstwy aplikacji wymuszaną przez
-- taniec UPDATE-then-INSERT (lub INSERT-then-UPDATE) w repozytorium,
-- co czyniło re-entrancy niebanalnym (przerwane żądanie mogło
-- na krótko zostawić zero domyślnych, a repozytorium musiało
-- komentować kolejność, żeby uzasadnić, dlaczego to okno jest
-- akceptowalne). Tabela wskaźników eliminuje cały ten problem —
-- `INSERT … ON DUPLICATE KEY UPDATE` na jednym PK to jeden atomiczny
-- krok, jedyną "niespodzianką" jest trailing write na istniejącym
-- wierszu. Brak tricku z kolumną generowaną: osobna tabela jest
-- łatwiejsza do odpytywania, łatwiejsza do rozszerzania (np. dodanie
-- `created_by_user_id` w przyszłości) i nie wiąże silnika pamięci
-- masowej / collationu katalogu z hardkodowanym wyrażeniem.
--
-- Operacje w kolejności:
--   1. CREATE TABLE `email_draft_default` (idempotentne IF NOT EXISTS)
--   2. ADD FK `fk_ed_default_draft` (idempotentne przez TABLE_CONSTRAINTS)
--   3. Migracja danych: skopiowanie istniejącego wskaźnika RFQ ze
--      starej kolumny `is_default_rfq`. Krok jest bramkowany
--      sprawdzeniem istnienia kolumny, więc jest no-op na DB, na
--      której 10_06 nigdy nie zostało uruchomione.
--   4. Analogicznie dla `is_default_po`.
--   5. DROP COLUMN `is_default_po`  (bramkowany na obecność kolumny)
--   6. DROP COLUMN `is_default_rfq` (bramkowany na obecność kolumny)
--
-- Idempotentne: każdy DDL jest bramkowany przez lookup w INFORMATION_SCHEMA,
-- więc ponowne uruchomienie jest bezpieczne. `INSERT … ON DUPLICATE KEY
-- UPDATE` zwija historyczny bałagan wielu oflagowanych wierszy do
-- jednego wskaźnika na typ bez errorów.
--
-- Run via:
--   php src/cron/migrate-email-draft-default-pointer.php

-- ── 1. CREATE TABLE email_draft_default ────────────────────────────────
--
-- `IF NOT EXISTS` czyni ten krok no-op na ponownym uruchomieniu
-- (MySQL ≥ 5.6, wszystkie buildy MariaDB 10.x). FK jest tworzony
-- osobno w kroku 2, aby częściowy stan z wcześniejszego, przerwanego
-- uruchomienia (tabela utworzona, ale FK brak) mógł być uleczony
-- przez re-run tej migracji. Indeks pomocniczy na `draft_id`
-- wspiera odwrotne lookup'y ("który szablon jest bieżącym domyślnym?")
-- gdyby wizard chciał renderować odznakę "Domyślny" przy pozycjach
-- listy /admin/purchase/email-drafts.
CREATE TABLE IF NOT EXISTS `email_draft_default` (
  `doc_type`   ENUM('rfq','po') NOT NULL,
  `draft_id`   INT(11) NOT NULL,
  `updated_at` DATETIME NOT NULL,
  PRIMARY KEY (`doc_type`),
  KEY `idx_draft_id` (`draft_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ── 2. ADD FK fk_ed_default_draft ──────────────────────────────────────
--
-- Bramkowany na INFORMATION_SCHEMA.TABLE_CONSTRAINTS, więc re-run jest
-- no-op. CONSTRAINT_TYPE = 'FOREIGN KEY' disambiguuje od indeksów
-- (które również powierzchnią w wierszach KEY_COLUMN_USAGE dla
-- indeksów FK).
SET @fk_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA    = DATABASE()
       AND TABLE_NAME      = 'email_draft_default'
       AND CONSTRAINT_NAME = 'fk_ed_default_draft'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);

SET @ddl := IF(@fk_exists = 0,
    'ALTER TABLE `email_draft_default`
        ADD CONSTRAINT `fk_ed_default_draft`
            FOREIGN KEY (`draft_id`)
            REFERENCES `email_draft`(`id`) ON DELETE CASCADE',
    'SELECT ''fk_ed_default_draft already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 3. Migracja danych: skopiowanie wskaźnika RFQ ze starej kolumny ──
--
-- SELECT wybiera pierwszy wiersz (porządek storage, bez ORDER BY —
-- arbitralny ale deterministyczny przy jednoelementowym wyniku)
-- oflagowany jako domyślny RFQ w legacy kolumnie boolean, następnie
-- upsertuje go do tabeli wskaźników. Klauzula `ON DUPLICATE KEY UPDATE`
-- zwraca historyczny bałagan wielu oflagowanych wierszy do jednego
-- wskaźnika na typ bez errorów — wiele wierszy SELECT próbowałoby
-- INSERT z doc_type='rfq'; drugi i dalsze uruchamiają gałąź no-op
-- UPDATE (`draft_id = email_draft_default.draft_id` zachowuje wartość
-- pierwszego wiersza, `updated_at` zostaje nietknięte).
--
-- Bramkowany na istnienie kolumny w INFORMATION_SCHEMA.COLUMNS,
-- więc krok jest no-op na DB, na której 10_06 nigdy nie zostało
-- uruchomione (np. bezpośrednia świeża instalacja pliku 10_07).
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_rfq'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''is_default_rfq column absent — skipping rfq data migration'' AS status',
    'INSERT INTO `email_draft_default` (`doc_type`, `draft_id`, `updated_at`)
        SELECT ''rfq'', `id`, NOW() FROM `email_draft` WHERE `is_default_rfq` = 1
        LIMIT 1
        ON DUPLICATE KEY UPDATE `draft_id` = `email_draft_default`.`draft_id`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 4. Migracja danych: skopiowanie wskaźnika PO ze starej kolumny ───
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_po'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''is_default_po column absent — skipping po data migration'' AS status',
    'INSERT INTO `email_draft_default` (`doc_type`, `draft_id`, `updated_at`)
        SELECT ''po'', `id`, NOW() FROM `email_draft` WHERE `is_default_po` = 1
        LIMIT 1
        ON DUPLICATE KEY UPDATE `draft_id` = `email_draft_default`.`draft_id`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 5. DROP COLUMN is_default_po ───────────────────────────────────────
--
-- Bramkowany na obecność kolumny: jeśli kolumna już została
-- usunięta (przez wcześniejszy re-run lub przez ręczny cleanup),
-- emituje harmless `SELECT '... already absent'` zamiast próbować
-- ALTER, który by wyrzucił "Unknown column 'is_default_po' in 'email_draft'".
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_po'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''is_default_po already absent'' AS status',
    'ALTER TABLE `email_draft` DROP COLUMN `is_default_po`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 6. DROP COLUMN is_default_rfq ──────────────────────────────────────
SET @col_exists := (
    SELECT COUNT(*)
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME   = 'email_draft'
       AND COLUMN_NAME  = 'is_default_rfq'
);

SET @ddl := IF(@col_exists = 0,
    'SELECT ''is_default_rfq already absent'' AS status',
    'ALTER TABLE `email_draft` DROP COLUMN `is_default_rfq`'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
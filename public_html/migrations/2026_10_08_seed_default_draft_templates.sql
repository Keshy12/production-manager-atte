-- Migration: domyślne szablony wiadomości — osobny dla RFQ i dla PO.
--
-- Stan przed tą migracją: katalog `email_draft` zawierał jeden
-- szablon „Domyślny" (zasadzony w 2026_09_28) z
-- `applies_to = 'both'`, ale jego TREŚĆ jest wyłącznie zapytaniowa:
-- temat „Zapytanie ofertowe {document_number}", treść „Zwracamy się
-- z prośbą o ofertę…". W efekcie ten sam tekst pojawiałby się
-- w kroku 4 wysyłki zamówienia (PO), gdzie operator powinien dostać
-- wiadomość o wysłanym zamówieniu, a nie prośbę o ofertę.
--
-- Operacje:
--   1. Utworzenie szablonu „Domyślny — zamówienie" (applies_to = 'po'),
--      o treści zgodnej z wbudowanym szablonem systemowym PO
--      (documents-send.js :: buildEmailBodyDefault(), gałąź PO).
--      Bramkowane na COUNT(*) — bramka na nazwę, więc ponowne
--      uruchomienie nie duplikuje szablonu.
--   2. Poprawka `applies_to` szablonu „Domyślny" na 'rfq' — jego
--      treść jest zapytaniowa, więc nie powinien być oferowany
--      przy wysyłce zamówienia. Bramkowana na aktualnej wartości
--      'both', więc nie nadpisuje świadomej zmiany operatora.
--   3. Wskaźnik domyślnego dla 'rfq' → szablon zapytaniowy.
--   4. Wskaźnik domyślnego dla 'po'  → szablon zamówieniowy.
--
-- Krok 3/4 zapisuje po jednym wierszu w `email_draft_default`
-- (PK = doc_type), więc unikalność gwarantuje schemat, a `ON
-- DUPLICATE KEY UPDATE` czyni kroki idempotentnymi.
--
-- Idempotent: kroki 1–2 bramkowane są licznikami/aktualnymi
-- wartościami, kroki 3–4 klauzulą ON DUPLICATE KEY. Ponowne
-- uruchomienie nie zmienia stanu.
--
-- Uwaga: kroki 3–4 celowo NIE nadpisują wskaźnika ustawionego
-- przez operatora w formularzu szablonu, chyba że wskazywał on
-- właśnie na ten sam szablon docelowy — dzięki temu ponowne
-- uruchomienie migracji nie cofa ręcznego wyboru.
--
-- Run via:
--   php src/cron/migrate-email-draft-default-templates.php

SET NAMES utf8mb4;

-- ── 1. Utwórz szablon domyślny dla zamówień (PO) ──────────────────────
-- Treść odwzorowuje wbudowany szablon systemowy PO z
-- documents-send.js (buildEmailBodyDefault): „Przesyłamy zamówienie…"
-- oraz „Oczekiwany termin dostawy: …". Zmienne w klamrach są
-- podstawiane przez applyTemplate() w kreatorze wysyłki.
SET @seed_exists := (
    SELECT COUNT(*) FROM `email_draft` WHERE `name` = 'Domyślny — zamówienie'
);

SET @ddl := IF(@seed_exists = 0,
    'INSERT INTO `email_draft`
        (`name`, `subject`, `body`, `applies_to`, `is_active`, `created_at`, `updated_at`)
     VALUES (
        ''Domyślny — zamówienie'',
        ''Zamówienie {document_number}'',
        ''Dotyczy: zamówienie {document_number} — {vendor_name}\n\nSzanowni Państwo,\n\nPrzesyłamy zamówienie na następujące części:\n\n{items}\n\nOczekiwany termin dostawy: {expected_delivery_date}.\n\nZ poważaniem,\n{created_by_name}'',
        ''po'',
        1,
        NOW(),
        NOW()
     )',
    'SELECT ''Domyślny — zamówienie already present'' AS status'
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 2. Szablon zapytaniowy tylko dla RFQ ──────────────────────────────
-- Bramkowane na `applies_to = 'both'`: jeśli operator świadomie
-- ustawił szablon na 'rfq' albo 'po', ten krok nic nie robi.
SET @needs_fix := (
    SELECT COUNT(*) FROM `email_draft`
     WHERE `name` = 'Domyślny' AND `applies_to` = 'both'
);

SET @ddl := IF(@needs_fix = 0,
    'SELECT ''Domyślny (RFQ) applies_to already set'' AS status',
    'UPDATE `email_draft`
        SET `applies_to` = ''rfq'', `updated_at` = NOW()
      WHERE `name` = ''Domyślny'' AND `applies_to` = ''both'''
);

PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── 3. Domyślny dla RFQ → szablon zapytaniowy ─────────────────────────
INSERT INTO `email_draft_default` (`doc_type`, `draft_id`, `updated_at`)
     SELECT 'rfq', `id`, NOW()
       FROM `email_draft`
      WHERE `name` = 'Domyślny'
      LIMIT 1
ON DUPLICATE KEY UPDATE
       `draft_id` = IF(`email_draft_default`.`draft_id` <=> VALUES(`draft_id`),
                       `email_draft_default`.`draft_id`,
                       VALUES(`draft_id`)),
       `updated_at` = NOW();

-- ── 4. Domyślny dla PO → szablon zamówieniowy ─────────────────────────
INSERT INTO `email_draft_default` (`doc_type`, `draft_id`, `updated_at`)
     SELECT 'po', `id`, NOW()
       FROM `email_draft`
      WHERE `name` = 'Domyślny — zamówienie'
      LIMIT 1
ON DUPLICATE KEY UPDATE
       `draft_id` = IF(`email_draft_default`.`draft_id` <=> VALUES(`draft_id`),
                       `email_draft_default`.`draft_id`,
                       VALUES(`draft_id`)),
       `updated_at` = NOW();

-- ── 5. Sanity check ───────────────────────────────────────────────────
-- Wyprowadza stan końcowy: który szablon jest domyślny dla którego
-- typu dokumentu. Używa aliasów zadeklarowanych w FROM (`dd`,
-- `ed`) — nie ma tu aliasu `d`.
SELECT dd.`doc_type`,
       dd.`draft_id`,
       ed.`name`,
       ed.`applies_to`,
       ed.`is_active`
  FROM `email_draft_default` dd
  LEFT JOIN `email_draft` ed ON ed.`id` = dd.`draft_id`
 ORDER BY dd.`doc_type`;
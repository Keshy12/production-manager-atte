-- Migration: zmiana etykiety `inventory__input_type` id = 1
-- z "Aktualizacja z Google Sheets" na "Przyjecie z zamowienia PO".
--
-- Dlaczego id = 1:
--   PurchaseActionHandler (src/classes/Utils/Purchase/Order/
--   class-purchaseactionhandler.php, sekcja 5.1 "Resolve input_type_id")
--   szuka wiersza `name LIKE 'purchase%' OR id = 1`. Żadna istniejąca
--   etykieta w tabeli nie zaczyna się od "purchase" (wszystkie są
--   polskie), więc zapytanie zawsze trafia na gałąź `id = 1` — to ten
--   wiersz opisuje przyjęcia magazynowe z zamówień PO. Etykieta
--   "Aktualizacja z Google Sheets" jest myląca i nie opisuje
--   faktycznego użycia wiersza.
--
--   Sama zmiana nazwy NIE zmienia rozwiązywania input_type_id —
--   gałąź `id = 1` jest warunkiem w zapytaniu, nie zależy od nazwy.
--   `inventory__input_type.id` jest kluczem obcym w: inventory__parts,
--   inventory__sku, mag_*_archive_all — zmiana nazwy nie dotyka id,
--   więc istniejące wiersze magazynowe zachowują powiązanie.
--
-- Operacje:
--   1. UPDATE name dla id = 1 (idempotentny — warunek na starą nazwę)
--
-- Uwaga o kodowaniu: plik zapisany w UTF-8; sesja mysql musi mieć
-- charset ustawiony na utf8mb4 (domyślne ustawienie serwera XAMPP),
-- inaczej polskie znaki w etykiecie zapiszą się błędnie.
--
-- Uruchomienie przez standardowy runner migracji (nie uruchamiaj ręcznie
-- w trakcie normalnej sesji DB).

SET NAMES utf8mb4;

-- ── 1. Przemianuj id = 1 na etykietę przyjęcia z zamówienia PO ──────────
UPDATE `inventory__input_type`
   SET `name` = 'Przyjecie z zamowienia PO'
 WHERE `id` = 1
   AND `name` = 'Aktualizacja z Google Sheets';

-- ── 2. Sanity check: pokaż stan po migracji ───────────────────────────
SELECT `id`, `name`
  FROM `inventory__input_type`
 ORDER BY `id`;
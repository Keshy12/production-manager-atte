# Runbook — indeks `idx_wh_stock` na tabelach inwentarza

**Cel:** indeks pokrywający `idx_wh_stock` na czterech tabelach
`inventory__*`, używany przez endpoint `/warehouse`
(`public_html/components/Warehouse/warehouse-table.php`).

**Skrypt:** `public_html/migrations/2026_11_27_warehouse_stock_index.sql`

**Status:** zweryfikowany i zmierzony lokalnie. **Nie uruchomiony na
produkcji** — brak poświadczeń do bazy prod. Wymaga człowieka z dostępem.

---

## 1. Co zmienia indeks

| Tabela | Kolumny indeksu | Wiersze (lokalnie) |
|---|---|---|
| `inventory__parts` | `parts_id, is_cancelled, sub_magazine_id, qty` | 416 599 |
| `inventory__sku` | `sku_id, is_cancelled, sub_magazine_id, qty` | 655 946 |
| `inventory__tht` | `tht_id, is_cancelled, sub_magazine_id, qty` | 342 961 |
| `inventory__smd` | `smd_id, is_cancelled, sub_magazine_id, qty` | 3 177 |

Endpoint liczy netto przez `SUM(qty) ... WHERE is_cancelled = 0 GROUP BY
<typ>_id`. Bez indeksu MariaDB wybiera `idx_cancelled_timestamp` i skanuje
całą tabelę z `Using temporary; Using filesort`. Indeks pokrywający pozwala
policzyć agregat z samego indeksu (`Using index`), bez czytania wierszy
tabeli.

**Zmiana tylko schematu indeksów — żadne dane nie są modyfikowane.**

---

## 2. Uruchomienie na produkcji

```bash
mysql -u <uzytkownik> -p atte_ms < public_html/migrations/2026_11_27_warehouse_stock_index.sql
```

Skrypt wykonuje cztery `ALTER TABLE ... ADD INDEX IF NOT EXISTS` (po jednym
na tabelę) i na końcu `SELECT` weryfikacyjny.

**Uwagi praktyczne:**

- **Baza prod musi być wskazana jawnie** (`atte_ms` powyżej). Bez niej
  `ALTER TABLE` nie znajdzie tabel, a końcowy `SELECT` używa `DATABASE()`.
- Skrypt jest **idempotentny** — `IF NOT EXISTS` sprawia, że ponowne
  uruchomienie nic nie robi (potwierdzone lokalnie, patrz §5).
- **Nie uruchamiaj skryptu wiele razy „na zapas”** — kolejne przebiegi są
  bezpieczne, ale niepotrzebne.
- Jeśli wolisz wykonać kroki pojedynczo (łatwiej ograniczyć okno serwisowe),
  użyj sekcji z wycofania (§6) w drugą stronę, czyli:
  ```sql
  ALTER TABLE `inventory__parts` ADD INDEX IF NOT EXISTS `idx_wh_stock`
      (`parts_id`, `is_cancelled`, `sub_magazine_id`, `qty`),
      ALGORITHM=INPLACE, LOCK=NONE;
  ```
  i analogicznie dla `inventory__sku` (`sku_id`), `inventory__tht`
  (`tht_id`), `inventory__smd` (`smd_id`).
- **Kolejność nie ma znaczenia** — endpoint sam wykrywa indeks w
  `information_schema` i używa go dopiero, gdy istnieje. Nie ma okna, w
  którym dane byłyby niespójne.

---

## 3. Oczekiwany wynik

Po uruchomieniu skrypt powinien wypisać **4 wiersze** (końcowy `SELECT`):

```
TABLE_NAME	INDEX_NAME
inventory__parts	idx_wh_stock
inventory__sku	idx_wh_stock
inventory__smd	idx_wh_stock
inventory__tht	idx_wh_stock
```

oraz **zero błędów**. Kod wyjścia `0`.

Jeśli indeks już istnieje, MariaDB wypisze dodatkowo cztery ostrzeżenia
i nic nie zmieni:

```
Note (Code 1061): Duplicate key name 'idx_wh_stock'
```

To jest poprawna, oczekiwana sytuacja — skrypt jest idempotentny.

**Nieoczekiwane komunikaty, na które trzeba zwrócić uwagę:**

| Komunikat | Znaczenie |
|---|---|
| `ERROR 1061 Duplicate key name` **bez** „Note" | Skrypt nie uruchomił się z `IF NOT EXISTS` — sprawdź, czy plik jest aktualny. |
| `ERROR 1846 (0A000) ALGORITHM=INPLACE is not supported` | Tabela nie jest InnoDB albo wersja MariaDB nie wspiera online DDL dla tej operacji. **Nie ignoruj** — indeks trzeba dodać ręcznie z `ALGORITHM=NONE` (blokada tabeli) w oknie serwisowym. |
| `ERROR 1846 ... LOCK=NONE is not supported` | Jak wyżej. |
| `ERROR 1051 Unknown table` | Zła nazwa bazy albo plik uruchomiony bez `atte_ms`. |

---

## 4. Weryfikacja po uruchomieniu

**a) Indeks istnieje na wszystkich czterech tabelach:**

```sql
SELECT TABLE_NAME, INDEX_NAME,
       GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
  FROM information_schema.STATISTICS
 WHERE TABLE_SCHEMA = DATABASE()
   AND INDEX_NAME = 'idx_wh_stock'
 GROUP BY TABLE_NAME, INDEX_NAME
 ORDER BY TABLE_NAME;
```

Oczekiwane 4 wiersze, kolumny w kolejności
`<typ>_id, is_cancelled, sub_magazine_id, qty`.

**b) Plan zapytania używa indeksu (bez `Using temporary; Using filesort`):**

```sql
EXPLAIN SELECT i.parts_id AS cid,
               SUM(CASE WHEN ml.isActive = 1 THEN i.qty ELSE 0 END) AS qty_total
          FROM inventory__parts i FORCE INDEX (`idx_wh_stock`)
          INNER JOIN magazine__list ml ON ml.sub_magazine_id = i.sub_magazine_id
         WHERE i.is_cancelled = 0
         GROUP BY i.parts_id;
```

Oczekiwane w kolumnie `Extra`: **`Using where; Using index`** (a nie
`Using temporary; Using filesort`).

**c) Endpoint wybiera indeks sam** — po prostu otwórz `/warehouse` i
sprawdź, czy lista się ładuje. Endpoint szuka indeksu w
`information_schema` przy każdym żądaniu i używa `idx_wh_stock`, jeśli
istnieje; bez niego działa dalej, tylko wolniej. Nie trzeba nic
przełączać ani restartować.

---

## 5. Co zmierzono lokalnie (MariaDB 10.4.32, dane lokalne)

Indeks **już istniał** w bazie lokalnej, więc dla pomiaru usunięto go
ręcznie (`DROP INDEX`), odtworzono stan „przed migracją”, zmierzono, a
potem uruchomiono skrypt i zmierzono ponownie.

**Czas budowy indeksu (lokalnie):**

| Tabela | Wiersze | Czas `ADD INDEX` |
|---|---|---|
| `inventory__sku` | 655 946 | ~0,81 s |
| `inventory__parts` | 416 599 | ~0,5 s |
| `inventory__tht` | 342 961 | ~0,4 s |
| `inventory__smd` | 3 177 | ~0,04 s |
| **cały skrypt** | | **~1,8 s** |

Na produkcji czasy będą **dłuższe** (więcej wierszy, wolniejszy dysk,
brak cache w RAM po restarcie). Zakładane **kilkanaście sekund na tabelę**,
łącznie **1–3 minuty**. Jeśli na prod trwa to wyraźnie dłużej niż kilka
minut, przerwij i sprawdź dysk.

**Wzrost rozmiaru indeksów** (lokalnie): `inventory__parts` +15,6 MB,
`inventory__sku` +23,6 MB, `inventory__tht` +12,6 MB, `inventory__smd`
+0,1 MB — łącznie **~52 MB**. Na prod proporcjonalnie do liczby wierszy.

**Wpływ na czas odpowiedzi endpointu `/warehouse`** (7 pomiarów, CLI probe
na pełnym zakresie admina, widok „wg komponentów", typ `parts`):

| | min | mediana | maks |
|---|---|---|---|
| przed indeksem | 824 ms | **844 ms** | 863 ms |
| po indeksie | 674 ms | **687 ms** | 710 ms |

**~1,23× szybciej** (mediana), ~150 ms zysku na żądanie. Plan zapytania
zmienia się z `Using temporary; Using filesort` na `Using where; Using
index`. Liczba wierszy w odpowiedzi identyczna przed i po (1426) — indeks
nie zmienia wyników.

Uwaga: na prod część czasu odpowiedzi to nie samo zapytanie, a aplikacja
PHP i sieć, więc **procentowy zysk będzie mniejszy** niż 23%. Realny efekt
to odpowiedź „niemal natychmiastowa" zamiast „lekko mulista".

**Idempotencja potwierdzona:** drugie uruchomienie skryptu zakończyło się
kodem `0`, bez zmian w schemacie.

---

## 6. Wycofanie (rollback)

Indeks można usunąć w każdej chwili — endpoint natychmiast wraca do
poprzedniego planu zapytania (działa, tylko wolniej). **Żadne dane nie
są tracone**, bo indeks to tylko struktura porządkująca.

```sql
ALTER TABLE `inventory__parts` DROP INDEX `idx_wh_stock`;
ALTER TABLE `inventory__sku`   DROP INDEX `idx_wh_stock`;
ALTER TABLE `inventory__tht`   DROP INDEX `idx_wh_stock`;
ALTER TABLE `inventory__smd`   DROP INDEX `idx_wh_stock`;
```

Weryfikacja po wycofaniu:

```sql
SELECT COUNT(*) AS pozostalo
  FROM information_schema.STATISTICS
 WHERE TABLE_SCHEMA = DATABASE()
   AND INDEX_NAME = 'idx_wh_stock';
```

Wynik `0` = indeks usunięty. Czas wycofania: ułamek sekundy na tabelę
(lokalnie `DROP INDEX` trwał ~30 ms na największej tabeli).

**Wycofanie jest natychmiastowe** — nie trzeba czekać na konsystencję
indeksu, bo `DROP INDEX` nie przebuduje niczego.

---

## 7. Co nadal wymaga człowieka z dostępem do prod

1. **Uruchomienie migracji na bazie prod** — ktoś z loginem do bazy
   produkcyjnej wykonuje polecenie z §2 i sprawdza wynik z §3.
2. **Okno serwisowe** — decyzja, kiedy. Technicznie `LOCK=NONE` oznacza, że
   tabela pozostaje dostępna do odczytu i zapisu w trakcie budowy indeksu,
   więc przerwa serwisowa nie jest konieczna. Ale budowa indeksu na
   produkcyjnej tabeli to I/O — przy dużym ruchu warto wybrać okno
   mniejszego ruchu.
3. **Sprawdzenie rozmiaru dysku** — potrzebne ~52 MB na prod (proporcjonalnie
   do wierszy). Przed uruchomieniem:
   ```sql
   SELECT TABLE_NAME,
          ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024) AS mb
     FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME LIKE 'inventory__%';
   ```
4. **Pomiar czasu odpowiedzi na prod** — lokalnie zysk to ~23 %, ale na
   prod aplikacja i sieć to większa część czasu odpowiedzi. Zmierz
   `/warehouse` przed i po (w przeglądarce: DevTools → Network → czas
   odpowiedzi zapytania `warehouse-table.php`).
5. **Decyzja o wycofaniu, gdyby coś poszło nie tak** — plan jest w §6 i nie
   wymaga przygotowania.

---

## 8. Powiązane pliki

- `public_html/migrations/2026_11_27_warehouse_stock_index.sql` — sam skrypt
- `public_html/components/Warehouse/warehouse-table.php` — endpoint, który
  wykrywa indeks (`information_schema`, ok. linia 267) i używa `FORCE INDEX`
- `docs/TODO.md` — pozycja „Uruchomić indeks na produkcji" (priorytet 1)
- `docs/design/warehouse-redesign-contract.md` — zamrożony kontrakt strony

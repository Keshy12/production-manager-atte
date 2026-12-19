# TODO — stan prac i co zostało do zrobienia

Aktualizacja: 2026-12-19. Dokument pozwala ogarnąć stan bez czytania całej
historii branchy. Sekcje: **Zrobione** / **Do zrobienia** (priorytet 1 = 2
do zrobienia przed wypuszczeniem na produkcję).

---

## Zrobione

### `/warehouse` (branch `feature/warehouse-redesign`)

- Nowy szkielet strony (`warehouse-view.php` + `warehouse-ui.css`) w języku
  wizualnym `rx-*`, lista renderowana w JS jako siatka CSS (nie `<table>`).
- **Tryb administratora:** wszystkie magazyny, dwa widoki („Wg komponentów" /
  „Wg magazynów"), kafelki typów z licznikami, rozwijany wiersz z podziałem
  na magazyny wyrównanym do kolumn, korekta per magazyn oraz
  „+ Korekta w innym magazynie" dla magazynów bez stanu tego komponentu.
- **Tryb normalny:** wyłącznie magazyn zalogowanego użytkownika; pusty stan
  („Brak przypisanego magazynu" / „Magazyn nieaktywny"), gdy magazynu nie ma
  albo jest wyłączony.
- **Bezpieczeństwo:** `warehouse-table.php` i `correct-warehouse.php` wymagają
  sesji i sami wyznaczają zakres z `ViewMode`; użytkownik w trybie normalnym
  dostaje **403** przy próbie korekty cudzego magazynu i **nic nie zapisuje**.
- Dane: netto liczone wyłącznie w SQL (ujemne stany nie są obcinane), jedno
  zapytanie z funkcjami okna na żądanie, zestaw wierszy = komponenty z
  niezerowym netto (chyba że użytkownik filtruje jawnie).
- `/profile/warehouse` wycofany (302 → `/warehouse`), moduł
  `public_html/components/Profile/Warehouse/` usunięty.
- Wydajność: indeks pokrywający `idx_wh_stock` na `inventory__*`
  (`public_html/migrations/2026_11_27_warehouse_stock_index.sql`).
  List admina: ~1,35 s → ~0,69 s (lokalnie, po indeksie).

### `/commissions` (branch `feature/commissions-scoped-filters`)

- Kafelki typów **SKU / THT / SMD** z licznikami, wielokrotny wybór,
  „Wszystkie" czyści wybór; kolory z palety `dt-*` wspólnej dla całej
  aplikacji.
- **„Wszystkie komponenty" jako główny filtr** (wielokrotny wybór, opcje
  pogrupowane wg typu z kolorowym znacznikiem), wyszukiwarka obok jako filtr
  pomocniczy.
- Backend `get-commissions.php` przyjmuje `device_types[]` i `devices[]`
  (`"type:id"`), zwraca `type_counts`; stare `device_type`/`device_id`
  działają dalej.
- **Historia** naprawiona: kafelki typu i statusu w jednym rzędzie, czytelny
  stan włączony/wyłączony, podsumowanie i górny pager w jednej linii,
  styl paginacji jak na `/warehouse`, zniknęły puste i wyłączone pickery
  „Urządzenie / Wersja / Laminat" (wersja i laminat tylko przy jednym
  wybranym urządzeniu).

---

## Do zrobienia

### Priorytet 1 — przed produkcją

1. **Uruchomić indeks na produkcji.** Bez tego `/warehouse` ładuje się
   ok. 2× wolniej (agregat skanuje ~200 tys. wierszy zamiast użyć indeksu
   na kolumnie komponentu).

   ```bash
   mysql -u <uzytkownik> -p atte_ms < public_html/migrations/2026_11_27_warehouse_stock_index.sql
   ```

   Skrypt jest idempotentny (drugie uruchomienie nic nie robi), nie zmienia
   danych i buduje indeks online (`LOCK=NONE`). Instrukcja wycofania
   (`DROP INDEX`) jest w nagłówku pliku. Na produkcji warto w oknie
   serwisowym — `inventory__sku` ma ~656 tys. wierszy.

2. **Scalenie do `main`.** Obie przebudowy są już razem na
   `feature/warehouse-redesign` (commissions + jeden commit palety kolorów +
   warehouse). Zostało: przejść testy ręczne (pkt 6) i scalić tę gałąź
   do `main`.

### Priorytet 2 — dopracowanie

3. ~~**Kafelek „Łączna ilość" na `/warehouse`**~~ — **załatwione (2026-12-19)**,
   commit `fda983b`: kafelek wrócił, ale wyłącznie w widoku „Wg magazynów"
   (tam `summary.quantity` sumuje stan wybranego magazynu, więc liczba ma
   sens). W widoku komponentów pozostaje ukryty.

4. ~~**Pliki nieśledzone w repo**~~ — **załatwione (2026-12-01)**, commit
   na `feature/warehouse-redesign`:
   - kontrakty → `docs/design/warehouse-redesign-contract.md`,
     `docs/design/commissions-contract.md`;
   - plan testów ręcznych → `docs/testing/warehouse-redesign-manual-test.md`
     (konta testowe jako placeholdery, bez nazwisk pracowników);
   - raport audytu → `audits/2026-11-26-design-audit.md`;
   - `PRODUCT.md` zostaje w katalogu głównym — opis produktu dla narzędzi
     projektowych;
   - instalacja narzędzia (`.opencode/skills/`, `.opencode/commands/`) i jego
     stan (`.impeccable/`) zostają lokalnie, dopisane do `.gitignore`;
   - `RECEIPT_FLOW_SUMMARY.md` usunięty z katalogu głównego (treść jest w
     `docs/procurement/RECEIPT_INVOICE_FLOW_PLAN.md`), ten plik przeniesiony
     z katalogu głównego do `docs/TODO.md`.

5. **`/commissions` — dwie rzeczy do potwierdzenia:**
   - ~~podsumowanie pokazuje „22 urządzenia", a w pickerze jest 20 pozycji~~
     — **potwierdzone (2026-12-19)**: różnica to urządzenia z anulowanymi
     zleceniami. Reguła potwierdzona, kod bez zmian;
   - ~~zakładka „Do wykonania" filtruje typ po stronie klienta, a „Historia"
     wysyła `device_types[]` do serwera~~ — **załatwione (2026-12-19)**, commit
     `209325b`: typ, wyszukiwarka, urządzenia, odbiorcy i priorytety lecą do
     serwera, a liczniki kafelków typów biorą się z `type_counts`. Wersja i
     laminat zostają po stronie klienta (`bom__sku` / `bom__tht` nie mają
     `laminate_id`).

6. **Testy ręczne** — plan krok po kroku: `docs/testing/warehouse-redesign-manual-test.md`
   (25 punktów). **Test 403 przeszedł lokalnie (2026-12-19)**: zwykły użytkownik
   nie skoryguje cudzego magazynu ani pojedynczo, ani wsadowo (`result[]`) —
   dostaje 403, brak sesji daje 401, a liczba wierszy w `inventory__tht` nie
   zmienia się. Pozostałe punkty planu nadal do przejścia w przeglądarce na
   produkcyjnym koncie admina.

### Priorytet 3 — jakość całej aplikacji (z audytu)

7. ~~**Trzy rzeczy P1 z audytu**~~ — **załatwione (2026-12-01)**, commit
   `d83c3e1` na `feature/warehouse-redesign` (`fix(a11y): trzy P1 z audytu UI —
   nawigacja klawiaturą, kontrast, nazwy dostępne`). Raport:
   `audits/2026-11-26-design-audit.md`. Zakres:
   - menu „Admin", „Profil" i dzwonek powiadomień w `header.php` dostały `href`
     (dostęp klawiaturą), usunięty zbędny znacznik `</a>`;
   - `--rx-faint` zmieniony z `#9aa5b1` (2,5:1) na `#626f7e` (≥ 4,5:1 na bieli,
     na `--rx-canvas` i na tintach modułów `rx`);
   - dodane `aria-label` przy ikonicznych przyciskach (paginacja Archiwum,
     zamknięcie modali) i `alt` przy obrazach (m.in. oznaczenia THT).

8. ~~**Brak `DESIGN.md`**~~ — **załatwione (2026-12-01)**: `DESIGN.md` w
   katalogu głównym opisuje istniejący system wizualny (paleta `dt-*`,
   warstwa `rx-*`, warstwy modułowe `cx-*`/`wh-*`/`bom-*`, typografia,
   układ, cienie, kształty, komponenty) — każda wartość z cytatem
   `plik:linia`. Dokument świadomie **nie** rozstrzyga, która z dwóch
   er wizualnych (tokenizowana vs. stockowy Bootstrap) ma być wzorcem —
   opisuje obie i wypisuje niespójności (m.in. trzy różne „faint",
   zduplikowane namespace'y tokenów, `--rx-faint` naprawiony w audycie,
   ale `--vm-faint`/`--bom-faint` już nie).

---

## Uwagi techniczne

- **Baza to MariaDB 10.4**, nie MySQL. `LIMIT` wewnątrz `IN (subquery)` nie
  działa (błąd 1235) — używaj tabeli pochodnej + `JOIN`.
- **Indeks ma znaczenie:** `GROUP BY` po kolumnie komponentu musi iść po
  indeksie na tej kolumnie; inaczej MariaDB skanuje ~200 tys. wierszy
  z `Using temporary; Using filesort`. Endpoint wykrywa indeks przez
  `information_schema` i używa go automatycznie (`FORCE INDEX`).
- **Zakres danych liczy serwer**, z sesji (`ViewMode`), nigdy z requestu —
  klient nie może poszerzyć swojego widoku jednym żądaniem.
- **Negatywne stany są poprawne** — 271 par (komponent, magazyn) ma stan
  poniżej zera. Nie obcinaj i nie odfiltrowuj.
- **UI po polsku.** W JS tylko `let`/`const`, nigdy `var`.

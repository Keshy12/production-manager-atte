# Contract — redesign strony `/warehouse`

Wersja: 1.0 (zamrożona). Wszystkie poniższe identyfikatory, nazwy klas i
kształt JSON-a są **zgodne** — lane implementują do tego kontraktu, nie
wymyślają własnych.

Katalog docelowy: `public_html/components/Warehouse/`

| Plik | Właściciel |
|---|---|
| `warehouse-view.php` | Lane A (designer) |
| `warehouse-ui.css` | Lane A (designer) |
| `warehouse-view.js` | Lane C (fixer) |
| `warehouse-table.php` | Lane B (fixer) |
| `correct-warehouse.php` | Lane B (fixer) |
| `warehouse-table-item-template.php` | **do usunięcia** (Lane B) |

---

## 0. Kontekst danych (ustalone, nie przegadywać)

* `magazine__list` — `sub_magazine_id`, `sub_magazine_name`, `type_id`, `isActive`.
* `magazine__type` — `id`, `name`. W bazie: `1 = Magazyn główny ATTE`,
  `2 = Magazyn u kontrahenta`.
* **31 magazynów**: 7 typu 1, 24 typu 2. Aktywnych 22, wyłączonych 9.
  W `inventory__parts` ruch ma 18 magazynów.
* Katalogi: `list__parts` 2835 poz., `list__sku` 980, `list__tht` 421, `list__smd` 203.
* `inventory__parts` — 416 595 wierszy, `qty decimal(30,10)`, `is_cancelled`,
  `timestamp`, indeks na `parts_id` i `sub_magazine_id`.
* `user.sub_magazine_id` → `magazine__list.sub_magazine_id` (jedno magazyn na
  użytkownika; `0` = „Produkcja - Cegielskiego", `NULL` = brak magazynu).
* Ilości liczone **wyłącznie** w SQL (`SUM(qty)` po `is_cancelled = 0`).
  Nigdy nie przeliczaj stanu w PHP — stany liczą triggery i agregaty.

---

## 0.1 Fakty o bazie (zweryfikowane na żywej bazie `atte_ms`)

**Baza to MariaDB 10.4.32, nie MySQL.** `LIMIT` wewnątrz `IN (subquery)`
**nie jest obsługiwane** — błąd `ERROR 1235 (42000): This version of
MariaDB doesn't yet support 'LIMIT & IN/ALL/ANY/SOME subquery'`. Używaj
tabeli pochodnej + JOIN. Tak działa:

```sql
SELECT l.id, l.name, ml.sub_magazine_id, ml.type_id, ml.isActive, SUM(i.qty) AS qty
FROM (
  SELECT DISTINCT parts_id FROM inventory__parts WHERE is_cancelled = 0 ORDER BY parts_id LIMIT 50
) d
JOIN list__parts l ON l.id = d.parts_id
JOIN inventory__parts i ON i.parts_id = l.id AND i.is_cancelled = 0
JOIN magazine__list ml ON ml.sub_magazine_id = i.sub_magazine_id
GROUP BY l.id, ml.sub_magazine_id
ORDER BY l.id, ml.sub_magazine_id;
```

**Ilości bywają ujemne.** 271 par (komponent, magazyn) w aktywnych
magazynach ma ujemny stan netto (np. CAP00081 w magazynie 1 = −95).
**Nie obcinaj do zera i nie odrzucaj** — raportuj tak, jak jest.

**Istnieją pary o netto zero.** Magazyn może mieć wiersze dla komponentu,
którego `SUM(qty)` = 0 (magazyn 21 „Kompletacja" ma tak 182 komponenty
i netto 0). „Ma wiersz" i „ma niezerowe netto" to różne zbiory.

### Reguła doboru wierszy (obowiązkowa)

* admin + `view=components` → komponenty, których **netto po aktywnych
  magazynach != 0** → **1426** komponentów (liczba referencyjna);
* admin + `view=magazines` → komponenty wybranego magazynu z netto != 0 tam;
  pełny katalog przez `search` / `components[]`;
* zakres własny → komponenty z netto != 0 we **własnym** magazynie;
  dla magazynu 3 to **9** komponentów (liczba referencyjna);
* `magazines[]` w wierszu → tylko magazyny z netto != 0 dla tego komponentu.

### Liczby referencyjne (`type=parts`, zakres admina)

| Co | Wartość |
|---|---|
| komponenty z wierszem w aktywnym magazynie | 1453 |
| komponenty z netto != 0 po aktywnych magazynach | 1426 |
| pary (komponent, magazyn) z netto != 0 | 2316 |
| suma ilości po aktywnych magazynach | 24644494.3905 |
| magazyn 0 „Produkcja - Cegielskiego" | 1066 komponentów, 10259500.7061 |
| magazyn `<MAG_ACTIVE>` (podmagazyn użytkownika) | 9 komponentów, 1970.0000 |
| magazyn 21 „Kompletacja" | 182 komponenty, netto 0 |

---

## 1. Tryb widoku (view mode)

`config/view-modes.php` już ma `'warehouse' => 'both'` — **nie zmieniaj**.

Zakres danych liczy **serwer**, na podstawie sesji. Klient nigdy nie
poszerza zakresu:

```php
$isAdminScope = \Atte\Utils\ViewMode::isAdminUser()
    && \Atte\Utils\ViewMode::storedMode() === \Atte\Utils\ViewMode::MODE_ADMIN;
```

* `isAdminScope === true` → widok administratora: wszystkie magazyny.
* `isAdminScope === false` → widok użytkownika: **tylko** magazyn z
  `user.sub_magazine_id` zalogowanego użytkownika.

W normalnym trybie zwykły użytkownik zawsze ma `MODE_NORMAL`
(`ViewMode::effectiveMode()`).

### 1.1 Tryb użytkownika — zakres własny

* Dane: wyłącznie `sub_magazine_id` zalogowanego użytkownika.
* Użytkownik **nie może** korygować żadnego innego magazynu — serwer
  odrzuca taką próbę (patrz §4).
* Jeśli magazyn użytkownika jest nieaktywny (`magazine__list.isActive = 0`)
  albo użytkownik nie ma magazynu (`sub_magazine_id IS NULL`) → strona
  pokazuje **pusty stan** (nie listę), nie listę. Treść: „Twój magazyn
  (nazwa) jest nieaktywny" + informacja, żeby skontaktować się
  z administratorem. Bez tabeli, bez wysyłania zapytań o dane.

---

## 2. Endpoint `warehouse-table.php`

### 2.1 Żądanie (POST, `application/x-www-form-urlencoded`)

| Pole | Typ | Opis |
|---|---|---|
| `type` | `sku`\|`tht`\|`smd`\|`parts` | **wymagane** — typ komponentu |
| `view` | `components`\|`magazines` | domyślnie `components` |
| `mode` | `data`\|`count` | domyślnie `data` |
| `page` | int ≥ 1 | domyślne 1 |
| `items_per_page` | int 10–200 | domyślne 50 |
| `search` | string | szukaj w `name` + `description` komponentu |
| `components` | int[] | jawne id komponentów (z multiselect) |
| `magazine_id` | int | wymagane dla `view=magazines` w zakresie admina |
| `sort` | `name`\|`quantity` | domyślnie `name` |
| `dir` | `asc`\|`desc` | domyślnie `asc` |

Wszystkie wartości muszą być **walidowane** (`intval`, allow-listy). Brak
`type` → `400` + `{success:false, error:'…'}`.

### 2.2 Odpowiedź (JSON, `dataType: 'json'`)

```json
{
  "success": true,
  "scope": "all",
  "view": "components",
  "type": "parts",
  "total": 1453,
  "page": 1,
  "items_per_page": 50,
  "total_pages": 30,
  "summary": {
    "components": 1453,
    "quantity": 12345.67,
    "magazines": 32,
    "magazines_active": 22
  },
  "scope_magazine": { "id": 3, "name": "SUB MAG 03: <nazwa>", "is_active": 1 },
  "rows": [ … ],
  "magazines": [ … ]
}
```

* `total` — liczba wierszy po filtrach (nie liczba stron).
* `summary.components` — liczba komponentów w zakresie (bez paginacji).
* `summary.quantity` — suma ilości w zakresie (bez paginacji).
* `summary.magazines` / `magazines_active` — liczba magazynów widocznych
  w zakresie / z `isActive = 1`. W zakresie własnym = 1 (albo 0).
* `scope_magazine` — w zakresie własnym: magazyn użytkownika
  (`id`, `name`, `is_active`). W zakresie admina: `null`.
* `magazines` — lista magazynów do wyboru w filtrze (admin). W zakresie
  własnym: `[]`.
* `mode=count` → zwraca **tylko** `summary` i `total` (bez `rows`).

### 2.3 Wiersz (`rows[]`)

Kształt **jednolity** we wszystkich kombinacjach zakresu i widoku:

```json
{
  "id": 12,
  "name": "Kondensator 100nF",
  "description": "…",
  "quantity": 100,
  "total": 150,
  "by_type": { "1": 100, "2": 50 },
  "magazines": [ { "id": 0, "name": "Produkcja - Cegielskiego", "type_id": 1, "is_active": 1, "quantity": 100 } ]
}
```

| Pole | Znaczenie w zakresie admina | Znaczenie w zakresie własnym |
|---|---|---|
| `quantity` | suma w wybranym magazynie (widok `magazines`) albo suma we wszystkich aktywnych magazynach (widok `components`) | ilość w własnym magazynie |
| `total` | suma we wszystkich aktywnych magazynach | = `quantity` |
| `by_type` | `{type_id: suma}` — suma w aktywnych magazynach danego typu | `{}` |
| `magazines` | magazyny z niez zerowym stanem tego komponentu; w widoku `magazines` tylko wybrany magazyn | **magazyn użytkownika** (jeden element, z jego stanem) — klient potrzebuje go, żeby korekta liczyła różnicę od faktycznego stanu, a nie od zera |

Ilości: liczba (`float`), formatowanie po stronie klienta. `total` **nie**
uwzględnia magazynów wyłączonych (`isActive = 0`) — to istniejące
zachowanie strony i musi zostać zachowane.

### 2.4 Zasady doboru wierszy

* **Zakres admin, `view=components`** — komponenty, które mają stan w
  **którymkolwiek** magazynie. `search` / `components[]` rozszerzają to o
  cały katalog (dzięki temu admin może dodać stan komponentowi, którego nie ma).
* **Zakres admin, `view=magazines`** — komponenty wybranego magazynu
  (`magazine_id`). Pełny katalog dostępny przez `search` / `components[]`.
* **Zakres własny** — komponenty z niez zerowym stanem we **własnym**
  magazynie. `search` / `components[]` rozszerzają o cały katalog.
* `sort=name` → `ORDER BY l.name ASC|DESC`; `sort=quantity` → sortowanie po
  agregacie ilości (rosnąco/malejąco), a przy remisie `name ASC`.
* Katalog komponentów: `list__{type}` (nie `inventory__{type}`), dołączany
  do agregatu ilości. `list__parts`/`list__sku`/`list__tht`/`list__smd` mają
  `id`, `name`, `description`.
* Agregat licz **jednym zapytaniem** na stronę (nie N zapytań po komponencie).

---

## 2.5 Korekty do `warehouse-table.php` (po przeglądzie kodu)

### 2.5.1 Zakres własny musi zwracać magazyn w `magazines[]`

Wiersz w zakresie własnym musi nieść **własny magazyn** z jego stanem —
inaczej klient nie ma ilości, od której liczy różnicę, i korekta wychodzi
od zera:

```php
$rowMagazines[] = [
    'id' => $ownMagazineId,
    'name' => $magazineName,
    'type_id' => $ownMagazineTypeId,
    'is_active' => 1,
    'quantity' => round($quantity, 3),
];
```

### 2.5.2 Zestaw wierszy = niezerowe netto, nie „ma wiersz”

Warunek bazowy (gdy użytkownik niczego nie wskazał):

| Zakres / widok | Warunek |
|---|---|
| admin + `components` | `a.qty_total <> 0` |
| admin + `magazines` | `a.qty_sel <> 0` — potrzebna **suma** wybranego magazynu, więc w agregacie zmień `COUNT(CASE WHEN i.sub_magazine_id = X THEN 1 END) AS cnt_sel` na `SUM(CASE WHEN i.sub_magazine_id = X THEN i.qty ELSE 0 END) AS qty_sel` |
| zakres własny | `a.qty_total <> 0` (agregat jest już ograniczony do własnego magazynu) |

**Podstawa jest zdejmowana**, gdy użytkownik filtrował jawnie
(`search !== ''` albo `components[]` niepuste) — wtedy pokazujemy cały
katalog pasujący do filtra, żeby administrator mógł dodać stan komponentowi,
którego nie ma. Warunek bazowy buduj tylko wtedy, gdy nie ma filtra
jawnego.

### 2.5.3 Licznik i strona w jednym zapytaniu

Obecnie agregat jest materializowany dwa razy (~1,6 s na żądanie). MariaDB
10.4 ma funkcje okna — użyj ich:

```sql
SELECT l.id, l.name, l.description,
       COALESCE(a.qty_total, 0) AS qty_total,
       COUNT(*) OVER () AS total_count,
       SUM(COALESCE(a.qty_total, 0)) OVER () AS total_qty
FROM `list__{type}` l
LEFT JOIN ( …agregat… ) a ON a.cid = l.id
WHERE <matchExpr>
ORDER BY <orderBy>
LIMIT $itemsPerPage OFFSET $offset;
```

* `total_count` → `total`,
* `total_qty` → `summary.quantity`,
* osobne zapytanie liczące **usuwasz**,
* `mode=count` → to samo zapytanie z `LIMIT 1`, bez zapytania o szczegóły.

Po zmianie (sprawdzone na żywej bazie): `total_count` = **1426**,
`total_qty` = **24644494.3905**.

---

## 3. Tryby widoku strony

### 3.1 Widok `components` (domyślny)

| Zakres | Kolumny |
|---|---|
| admin | Komponent · Magazyny główne · Magazyny zewnętrzne · Suma · Akcje |
| własny | Komponent · Ilość · Akcje |

Wiersz ma rozwijany szczegół: lista magazynów tego komponentu
(`magazines[]`) — nazwa, typ, stan aktywności, ilość. Wiersz szczegółowy ma
przycisk `Korekta` per magazyn.

### 3.2 Widok `magazines` (tylko zakres admina)

Wybór magazynu z selecta w pasku narzędzi (`#whMagazine`).

| Zakres | Kolumny |
|---|---|
| admin | Komponent · Ilość w magazynie · Suma (wszystkie aktywne) · Akcje |

### 3.3 Zakres własny

Kolumny: Komponent (nazwa + opis) · Ilość · Akcje (`Korekta`).

---

## 4. Endpoint `correct-warehouse.php`

### 4.1 Żądanie (POST)

* `type` — `sku|tht|smd|parts`
* `device_id` — int
* `magazine_id` — int (jeden magazyn)
* `difference` — float (różnica, nie wartość bezwzględna)

Lub (forma wsadowa):

* `result[]` — tablice `[magazine_id, difference]`

### 4.2 Reguły (obowiązkowe, serwer)

1. `$_SESSION['user_id']` pusty → `401` `{success:false, error:'…'}`.
2. **Zakres własny** (`!$isAdminScope`): `magazine_id` **musi** być równy
   `user.sub_magazine_id` zalogowanego użytkownika. Inaczej `403`
   `{success:false, error:'…'}` — **żadnego zapisu do bazy**.
3. **Zakres admina**: dowolny `magazine_id` jest dozwolony.
4. `type` z allow-listy, `device_id` i `magazine_id` > 0.
5. `difference` != 0 (różnica 0 → brak zapisu, `success:true`, `items:0`).
6. Zapis w **transakcji** (`beginTransaction` / `commit` / `rollback`),
   zgodnie z obecnym `Warehouse/correct-warehouse.php`.
7. Zachować obecny zapis historii: `TransferGroupManager::createTransferGroup(...)`
   + `input_type_id = 3` + `comment` z rozróżnieniem administratora i użytkownika.
   Właściwy `comment`:
   * admin: `Korekta magazynu przez stronę Magazyn (admin)`
   * użytkownik: `Korekta magazynu przez magazyn użytkownika`
8. Zachować kolumnę `verifiedBy` (admin) — jak w obecnym pliku.

### 4.3 Odpowiedź

```json
{ "success": true, "message": "Korekta zapisana.", "transferGroupId": 123, "items": 2 }
```

Błąd:

```json
{ "success": false, "error": "…" }
```

**Błąd zawsze w polu `error`** (nie `message`) — kontrakt AGENTS.md.
HTTP 200 dla błędów walidacji (obsługa po stronie JS przez `setAlert`),
`401`/`403` dla braku uprawnień.

---

## 5. Kontrakt DOM (strona `warehouse-view.php`)

Kontener strony:

```html
<div class="rx-page wh-page w-75" id="warehouseView">
```

Struktura (kolejność w DOM ma znaczenie):

```html
<header class="rx-head">
  <div class="rx-head-main">
    <div class="rx-eyebrow"><i class="bi bi-box-seam"></i> Stan magazynów</div>
    <h1 class="rx-title" id="whTitle">Magazyn</h1>
    <p class="rx-lead" id="whLead">…</p>
  </div>
  <div class="wh-head-links">
    <span class="wh-scope-chip" id="whScopeChip"></span>
  </div>
</header>

<div id="alertContainer" class="rx-alerts"></div>

<div class="wh-stat-group">
  <div class="wh-stat-group-head">
    <span class="wh-stat-group-label" id="whStatLabel">Podsumowanie</span>
    <span class="wh-stat-group-hint" id="whStatHint"></span>
  </div>
  <div class="wh-stats" id="whStats">…kafelki…</div>
</div>

<div class="rx-toolbar wh-toolbar">
  <div class="rx-seg wh-seg" id="whViewSeg" role="group" aria-label="Widok"></div>
  <div class="rx-seg wh-seg" id="whTypeSeg" role="group" aria-label="Typ komponentu"></div>
  <div class="rx-search">
    <i class="bi bi-search" aria-hidden="true"></i>
    <input type="search" id="whSearch" class="form-control form-control-sm"
           placeholder="Nazwa lub opis komponentu" autocomplete="off">
  </div>
  <div class="rx-tool" id="whMagazineCell"><select id="whMagazine" …></select></div>
  <div class="rx-tool" id="whComponentCell"><select id="whComponents" multiple …></select></div>  <div class="rx-toolbar-end">
    <select id="whItemsPerPage" class="form-control form-control-sm">…</select>
    <button type="button" id="whRefresh" class="btn btn-sm rx-btn-quiet">…</button>
  </div>
</div>

<div class="rx-filterbar wh-filterbar">
  <div class="dx-summary"><span id="whSummary"></span></div>
  <div class="wh-sort">
    <label for="whSort">Sortuj:</label>
    <select id="whSort" class="form-control form-control-sm">…</select>
  </div>
  <div id="whPaginationTop"></div>
</div>

<div class="rx-panel wh-panel" id="whPanel">
  <div id="whStatus" aria-live="polite"></div>
  <div id="whListWrap" class="d-none">
    <div class="wh-head" id="whListHead"></div>
    <div id="whListBody" class="wh-list"></div>
  </div>
</div>

<div id="whPaginationBottom"></div>
```

### 5.1 Segmenty przełączników

`#whViewSeg` — tylko w zakresie admina. Przyciski:

```html
<button type="button" class="is-active" data-view="components" aria-pressed="true">Wg komponentów</button>
<button type="button" data-view="magazines" aria-pressed="false">Wg magazynów</button>
```

`#whTypeSeg` — zawsze:

```html
<button type="button" class="is-active" data-type="parts" aria-pressed="true">Parts</button>
<button type="button" data-type="sku" aria-pressed="false">SKU</button>
<button type="button" data-type="tht" aria-pressed="false">THT</button>
<button type="button" data-type="smd" aria-pressed="false">SMD</button>
```

### 5.1a Select magazynu — renderowany po stronie serwera

`#whMagazine` ma **opcje wyrenderowane przez PHP** (z `magazine__list`),
żeby pierwsze żądanie w widoku `magazines` znało `magazine_id`:

* w zakresie admina: wszystkie magazyny, pogrupowane w `<optgroup>` wg
  `magazine__type.name` (typ 1 = „Magazyn główny ATTE", typ 2 = „Magazyn
  u kontrahenta"); magazyny wyłączone (`isActive = 0`) mają w etykiecie
  dopisek „(wyłączony)" i klasę `wh-mag--inactive` na `<option>`;
* domyślnie zaznaczony pierwszy aktywny magazyn typu 1;
* w zakresie własnym: **jedna** opcja — magazyn użytkownika.

Select ma `data-live-search="true"`, `data-width="100%"`,
`data-container="#whMagazineCell"`, a jego komórka `.rx-tool` dostaje
`min-width: 0` (reguła AGENTS.md o bootstrap-select).

**Stan początkowy vs. runtime.** PHP renderuje opcje, żeby select nie był
pusty przy pierwszym renderze, ale **JS przebudowuje opcje po każdym
wczytaniu** na podstawie odpowiedzi (`magazines` dla zakresu admina,
`scope_magazine` dla zakresu własnego) — bo tryb widoku może się zmienić
bez przeładowania strony. W zakresie własnym select pokazuje wyłącznie
magazyn użytkownika i nie jest edytowalny przez operatora.

### 5.1b Select komponentów

`#whComponents` — multiselect, opcje zależą od typu. PHP renderuje cztery
ukryte `<select>` (po jednym na typ: `list__sku`, `list__tht`, `list__smd`,
`list__parts`) — tak jak dziś w `Warehouse/warehouse-view.php` przez
`Atte\Utils\ComponentRenderer\SelectRenderer`. JS klonuje opcje wybranego
typu do `#whComponents` po zmianie typu (jak dziś) i odświeża
`selectpicker`.

`#whComponents`: `data-live-search="true"`, `data-actions-box="true"`,
`data-selected-text-format="count > 3"`, `data-width="100%"`,
`data-container="#whComponentCell"`, `multiple`.

### 5.1c Chip zakresu

`#whScopeChip` — JS wypełnia go po pierwszym wczytaniu:

* zakres admina → „Wszystkie magazyny (32)";
* zakres własny → „Twój magazyn: SUB MAG 03: <nazwa>".

Przy zmianie trybu widoku chip się przebudowuje.

### 5.2 Kafelki (`#whStats`)

Kafelek to `<button class="rx-stat wh-stat" data-stat="…" aria-pressed="false">`
z `<span class="rx-stat-value" data-stat-value>` i
`<span class="rx-stat-label">`. Zestaw kafelków:

* admin: `components` (Komponenty), `quantity` (Łączna ilość),
  `magazines` (Magazyny), `magazines_active` (Aktywne magazyny).
* własny: `components` (Komponenty), `quantity` (Łączna ilość).

Kafelki **nie są** filtrami — są licznikami (aria-pressed tylko jako
odnośnik stylistyczny, bez kliknięcia zmieniającego dane).

### 5.3 Wiersz listy

Budowany przez JS w `#whListBody`. Klasy `wh-row`, `wh-cell`, `wh-qty`.

**Wiersz główny — zakres admina, widok `components`:**

```html
<div class="wh-row" data-id="12">
  <div class="wh-cell wh-cell--name">
    <div class="wh-name">Kondensator 100nF</div>
    <div class="wh-desc">Opis komponentu</div>
  </div>
  <div class="wh-cell wh-cell--main"><span class="wh-qty">100</span></div>
  <div class="wh-cell wh-cell--ext"><span class="wh-qty">50</span></div>
  <div class="wh-cell wh-cell--total"><span class="wh-qty wh-qty--total">150</span></div>
  <div class="wh-cell wh-cell--actions">
    <button type="button" class="btn btn-sm rx-btn-quiet wh-expand" data-id="12"
            aria-expanded="false" aria-label="Rozwiń magazyny"><i class="bi bi-chevron-down"></i></button>
  </div>
</div>
```

**Wiersz szczegółowy (po rozwinięciu):**

```html
<div class="wh-row wh-row--detail" data-id="12" hidden>
  <div class="wh-detail">
    <div class="wh-mag-list">
      <div class="wh-mag" data-mag="0">
        <span class="wh-mag-name">Produkcja - Cegielskiego</span>
        <span class="wh-mag-type">Magazyn główny ATTE</span>
        <span class="wh-mag-qty">100</span>
        <button type="button" class="btn btn-sm rx-btn-quiet wh-correct"
                data-id="12" data-mag="0">Korekta</button>
      </div>
    </div>
  </div>
</div>
```

**Wiersz główny — zakres admina, widok `magazines`:**

```html
<div class="wh-row" data-id="12">
  <div class="wh-cell wh-cell--name">…</div>
  <div class="wh-cell wh-cell--magqty"><span class="wh-qty">100</span></div>
  <div class="wh-cell wh-cell--total"><span class="wh-qty wh-qty--total">150</span></div>
  <div class="wh-cell wh-cell--actions">
    <button type="button" class="btn btn-sm rx-btn-quiet wh-correct" data-id="12" data-mag="0">Korekta</button>
  </div>
</div>
```

**Wiersz — zakres własny:**

```html
<div class="wh-row" data-id="12">
  <div class="wh-cell wh-cell--name">…</div>
  <div class="wh-cell wh-cell--qty"><span class="wh-qty">100</span></div>
  <div class="wh-cell wh-cell--actions">
    <button type="button" class="btn btn-sm rx-btn-quiet wh-correct" data-id="12" data-mag="0">Korekta</button>
  </div>
</div>
```

### 5.4 Nagłówek listy

`#whListHead` zawiera **te same** komórki co wiersz (te same klasy
`wh-cell--*`), żeby kolumny się zgadzały. JS przebudowuje go przy zmianie
zakresu/widoku.

### 5.5 Modal korekty

Jeden modal, współdzielony przez wszystkie widoki:

```html
<div class="modal fade" id="whCorrectModal" tabindex="-1" role="dialog" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="whCorrectTitle">Korekta magazynu</h5>
        <button type="button" class="close" data-dismiss="modal" aria-label="Zamknij"><span aria-hidden="true">&times;</span></button>
      </div>
      <div class="modal-body" id="whCorrectBody"></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-secondary" data-dismiss="modal">Anuluj</button>
        <button type="button" class="btn btn-primary" id="whCorrectSave">Zapisz</button>
      </div>
    </div>
  </div>
</div>
```

Treść `#whCorrectBody` (buduje JS):

```html
<p class="wh-correct-hint">Podaj nową ilość — zapisujemy różnicę.</p>
<div class="wh-correct-row">
  <span class="wh-correct-name">Produkcja - Cegielskiego</span>
  <input type="number" class="form-control form-control-sm wh-correct-input"
         data-mag="0" data-previous="100" value="100" step="any">
</div>
```

`data-mag` = id magazynu, `data-previous` = obecna ilość (do wyliczenia
różnicy). W polu `data-previous` może być liczba zmiennoprzecinkowa.

### 5.6 Pusta strona (magazyn nieaktywny)

```html
<div class="rx-empty" id="whEmpty">
  <div class="rx-empty-icon bi bi-box"></div>
  <div class="rx-empty-title">Magazyn nieaktywny</div>
  <div class="rx-empty-text">…</div>
</div>
```

---

## 6. Kontrakt `warehouse-view.js`

### 6.1 Zasady

* jQuery 3 + Bootstrap 4 API, bez frameworka, bez builda.
* **Bez `var`** — tylko `let` / `const`.
* Całość w `$(document).ready(function () { … })` z guardem:
  `const $view = $('#warehouseView'); if ($view.length === 0) return;`
* Nazewnictwo: `$` dla obiektów jQuery, `const`/`let` dla wartości,
  `snake_case` dla funkcji helperów, `SCREAMING_SNAKE` dla stałych.
* Błędy: **nigdy** `alert()` ani `console.log` — `window.setAlert(msg, 'danger')`.
* Renderowanie wierszy: template stringi + lokalne `esc()`.
* Delegacja zdarzeń (`$(document).on('click', '.wh-expand', …)`) — lista jest
  przebudowywana przy każdym wczytaniu.
* Każde żądanie: `abort()` poprzedniego + licznik sekwencji (ignorowanie
  nieaktualnych odpowiedzi).

### 6.2 Stałe

```js
const ENDPOINT = COMPONENTS_PATH + '/warehouse/warehouse-table.php';
const CORRECT_ENDPOINT = COMPONENTS_PATH + '/warehouse/correct-warehouse.php';
const ITEMS_PER_PAGE_DEFAULT = 50;
const DEBOUNCE_MS = 300;
```

### 6.3 Stan

```js
let currentView   = 'components';   // 'components' | 'magazines'
let currentType   = 'parts';        // 'sku' | 'tht' | 'smd' | 'parts'
let currentPage   = 1;
let itemsPerPage  = ITEMS_PER_PAGE_DEFAULT;
let currentMagazine = null;         // id wybranego magazynu (widok magazines)
let selectedComponents = [];        // id z multiselect
let searchTerm    = '';
let sortKey       = 'name';         // 'name' | 'quantity'
let sortDir       = 'asc';
let isAdminScope  = false;          // z odpowiedzi serwera
let totalRows     = 0;
```

### 6.4 Zachowanie

1. **Start** — odczytaj zakres z `window.ViewMode.get()` (gdy istnieje),
   pobierz dane, zbuduj UI.
2. **Zmiana trybu widoku** — nasłuchuj zdarzenia:

```js
$(document).on('viewmode:change', function (e) {
    const mode = (e.detail && e.detail.mode) || 'normal';
    applyModeToUi(mode);
    reload({ resetPage: true });
});
```

`applyModeToUi(mode)`:
* `mode === 'admin'` → pokaż `#whViewSeg` i `#whMagazineCell`, przywróć
  kolumny główne / zewnętrzne / suma;
* `mode === 'normal'` → **ukryj** `#whViewSeg` i `#whMagazineCell`, pokaż
  kolumnę „Ilość" zamiast kolumn głównych/zewnętrznych, wymuś
  `currentView = 'components'` (widok „Wg magazynów" nie istnieje w zakresie
  własnym).

Zakres danych i tak liczy serwer — UI tylko dopasowuje widok.

3. **Typ komponentu** (`#whTypeSeg`) → zmiana `currentType`, reset strony,
   przebudowa multiselect (opcje zależą od typu — pobierane z serwera
   w nagłówku osadzonym przez PHP, tak jak dziś: ukryte `<select>` per typ).
4. **Widok** (`#whViewSeg`) → zmiana `currentView`, reset strony.
5. **Wyszukiwanie** (`#whSearch`) → debounce 300 ms + Enter przerywa
   oczekiwanie.
6. **Multiselect komponentów** → zmiana → reset strony, przebudowa
   nagłówka (wybrane komponenty spoza bieżącej strony muszą być widoczne —
   jak w obecnym kodzie: `components` trafia do zapytania).
7. **Magazyn** (`#whMagazine`) → zmiana → reset strony.
8. **Sortowanie** (`#whSort`) → zmiana → reset strony.
9. **Odśwież** (`#whRefresh`) → przeładowanie bez resetu strony.
10. **Paginacja** — górna (kompaktowa) i dolna (pełna), obie w `#whPaginationTop`
    / `#whPaginationBottom`. Przy zmianie strony przewiń do paska narzędzi.
11. **Rozwinięcie wiersza** (`.wh-expand`) → pokazuje `.wh-row--detail` tego
    `data-id`, przełącza `aria-expanded` i klasę `is-open`.
12. **Korekta** (`.wh-correct`) → otwiera modal `#whCorrectModal`:
    * `data-id` = komponent, `data-mag` = magazyn;
    * w treści modału **jedno** pole input dla tego magazynu, z `data-previous`
      = aktualna ilość;
    * `data-mag` w zakresie własnym musi zawsze być magazynem użytkownika.
13. **Zapis korekty** (`#whCorrectSave`) → wylicz `difference = nowe - poprzednie`,
    POST do `correct-warehouse.php`, `dataType: 'json'`, `.done()`:
    * `success` → zamknij modal, `setAlert('Korekta zapisana.', 'success')`,
      przeładuj listę;
    * `!success` → `setAlert(r.error, 'danger')`, modal zostaje otwarty;
    * `.fail()` → `setAlert(xhr.responseJSON?.error ?? status, 'danger')`.
    Po błędzie **nie** zamykaj modala.
14. **Stany wczytywania** — szkielet przy pierwszym wczytaniu, przygaszona
    lista + pasek postępu przy odświeżaniu (jak `.dx-panel.is-loading`).
15. **Pusty stan** — gdy `rows` jest puste: komunikat z CTA
    („Wyczyść filtry" / „Zmień magazyn").
16. **Błąd** — `setAlert(...)` + pusty stan z przyciskiem „Spróbuj ponownie".
17. **Zakres własny, magazyn nieaktywny** — strona pokazuje `#whEmpty`
    i **nie wykonuje** zapytań o dane. Endpoint zwraca wtedy
    `success:false, error:'…'` z komunikatem o nieaktywnym magazynie —
    JS pokazuje pusty stan zamiast tabeli.

---

## 6.5 Paginacja — dokładna struktura

Struktura 1:1 z `documents-view.js` → `renderPagination()` (linie 1158–1216).

Klasy dostępne w `receipts-ui.css`: `.rx-pager`, `.rx-pager strong`,
`.rx-pager-current`, `.rx-pager-menu`, `.rx-pager-menu .dropdown-item.active`.
`pagination-btn`, `page-dropdown-item`, `rx-pager-nav`, `rx-pager-info` to
klasy-uchwyt bez własnych reguł — zgodne z implementacją referencyjną.

**NIE używaj klas `dx-*`** — `documents-ui.css` nie jest wczytywany na tej
stronie, więc `dx-pager-compact` i podobne byłyby martwymi klasami.

Górna (kompaktowa) — do `#whPaginationTop`, tylko gdy stron > 1:

```html
<div class="btn-group btn-group-sm" role="group" aria-label="Strony (góra)">
  <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="prev"
          title="Poprzednia strona" aria-label="Poprzednia strona"><i class="bi bi-chevron-left"></i></button>
  <div class="btn-group btn-group-sm">
    <button type="button" class="btn rx-btn-quiet dropdown-toggle rx-pager-current" data-toggle="dropdown">Strona N z M</button>
    <div class="dropdown-menu dropdown-menu-right rx-pager-menu">
      <a class="dropdown-item page-dropdown-item active" href="#" data-page="1">Strona 1</a>
      …
    </div>
  </div>
  <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="next"
          title="Następna strona" aria-label="Następna strona"><i class="bi bi-chevron-right"></i></button>
</div>
```

Dolna (pełna) — do `#whPaginationBottom`:

```html
<div class="rx-pager">
  <div class="rx-pager-info">Wyświetlanie <strong>1–50</strong> z <strong>1453</strong> komponentów</div>
  <div class="btn-group btn-group-sm rx-pager-nav" role="group" aria-label="Strony (dół)">
    <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="first"
            title="Pierwsza strona" aria-label="Pierwsza strona"><i class="bi bi-chevron-double-left"></i></button>
    <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="prev"
            title="Poprzednia strona" aria-label="Poprzednia strona"><i class="bi bi-chevron-left"></i></button>
    <div class="btn-group btn-group-sm dropup">
      <button type="button" class="btn rx-btn-quiet dropdown-toggle rx-pager-current" data-toggle="dropdown">Strona N z M</button>
      <div class="dropdown-menu dropdown-menu-right rx-pager-menu">…</div>
    </div>
    <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="next"
            title="Następna strona" aria-label="Następna strona"><i class="bi bi-chevron-right"></i></button>
    <button type="button" class="btn rx-btn-quiet pagination-btn" data-action="last"
            title="Ostatnia strona" aria-label="Ostatnia strona"><i class="bi bi-chevron-double-right"></i></button>
  </div>
</div>
```

* Delegacja kliknięć na `.page-dropdown-item` + `e.preventDefault()` (to `href="#"`).
* Helper odmiany liczebnika: odpowiednik `plural(n, 'dokumentu', 'dokumentów',
  'dokumentów')` z referencji — dla `komponent` / `komponenty` / `komponentów`.

---

## 7. Wycofanie `/profile/warehouse`

* `index.php` — przypadek `'profile/warehouse'` ma **przekierować** na
  `/warehouse` (302, `header('Location: http://'.BASEURL.'/warehouse'); exit;`).
  Uwaga: `requireAdmin()`-opodobne przekierowanie musi być **przed**
  `includeWithVariables()` (reguła AGENTS.md o „headers already sent").
* `public_html/assets/layout/header.php:193` — link „Mój Magazyn" w menu
  „Profil" ma prowadzić do `http://<?=BASEURL?>/warehouse`.
* Usunąć katalog `public_html/components/Profile/Warehouse/` (5 plików).
  Nie zostawiać martwego kodu.
* Zaktualizować dokumentację:
  * `docs/system/ROUTING.md` — wiersz `profile/warehouse` → przekierowanie.
  * `docs/code/MODULES.md` — sekcja 12 (Warehouse) + sekcja Profile.
  * `docs/system/CODEBASE_MAP.md` — pozycja `Profile/Warehouse/`.

---

## 8. Zasady ogólne

* Język interfejsu: **polski** (jak dziś). Nie tłumacz na angielski.
* Styl JS: `let`/`const`, nigdy `var`. Nazwy w j. angielskim, komentarze
  w j. polskim (styl repozytorium).
* `htmlspecialchars(..., ENT_QUOTES)` przy wypisywaniu danych w PHP.
* `asset('public_html/components/warehouse/…')` do URL-i zasobów
  (cache-busting).
* `COMPONENTS_PATH` do endpointów AJAX.
* Brak testów automatycznych w repo — walidacja to `php -l` na plikach PHP
  + ręczna zmiana w przeglądarce.

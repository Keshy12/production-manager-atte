# Plan weryfikacji — redesign strony `/warehouse`

Repozytorium nie ma testów automatycznych ani CI. Poniżej kompletna
lista sprawdzeń ręcznych. Każdy punkt ma **oczekiwany wynik**, żeby
od razu było widać, co jest zepsute.

Warunki: XAMPP (Apache + MySQL/MariaDB) działa, baza `atte_ms` ma dane
(31 magazynów — 22 aktywne, 2835 pozycji w `list__parts`,
416 595 wierszy w `inventory__parts`).

Konta testowe — przed testem wybierz z bazy po jednym koncie na każdą rolę
i wpisz je lokalnie (nie commituj danych osobowych). Najlepiej używać kont
testowych, nie kont pracowników.

| Placeholder | Rola | Warunek |
|---|---|---|
| `<ADMIN>` | Admin | `isAdmin = 1`, `sub_magazine_id = 0` → „Produkcja - Cegielskiego" (aktywny) |
| `<USER_ACTIVE>` | Użytkownik | `isAdmin = 0`, przypisany **aktywny** magazyn `<MAG_ACTIVE>` |
| `<USER_INACTIVE>` | Użytkownik | `isAdmin = 0`, przypisany **nieaktywny** magazyn |
| `<USER_NO_MAG>` | Użytkownik | `isAdmin = 0`, `sub_magazine_id = NULL` → brak magazynu |

Zapytanie pomocnicze (kolumna `ml.isActive` mówi, do którego placeholdera
pasuje konto):

```sql
SELECT u.user_id, u.isAdmin, u.sub_magazine_id, ml.isActive
FROM user u
LEFT JOIN magazine__list ml ON ml.sub_magazine_id = u.sub_magazine_id;
```

---

## A. Administrator — widok „Wg komponentów"

1. Zaloguj się jako admin → `/atte_ms_new/warehouse`.
   **Oczekiwane:** nagłówek strony, chip zakresu „Wszystkie magazyny (31)",
   cztery kafelki (Komponenty / Łączna ilość / Magazyny / Aktywne magazyny),
   pasek narzędzi z segmentami „Wg komponentów | Wg magazynów" oraz
   „Parts | SKU | THT | SMD", wyszukiwarka, select magazynu, multiselect
   komponentów.
2. Tabela ma kolumny: **Komponent · Magazyny główne · Magazyny zewnętrzne ·
   Suma · Akcje**. Kafelek „Komponenty" pokazuje **1426**, a „Łączna ilość"
   **24 644 494,391**.
   **Oczekiwane:** wiersze się nie łamią, ilości są wyrównane do prawej,
   opis komponentu jest mniejszy i jaśniejszy niż nazwa.
3. Kliknij „Wg magazynów".
   **Oczekiwane:** kolumny zmieniają się na **Komponent · Ilość w magazynie ·
   Suma · Akcje**, select magazynu staje się aktywny, lista przeładowuje się.
4. Wpisz w wyszukiwarkę np. `kondensator`.
   **Oczekiwane:** po ~300 ms lista się filtruje, kafelki i podsumowanie
   przeliczają się, nagłówek pokazuje liczbę po filtrze.
5. Sortuj po „Ilość malejąco".
   **Oczekiwane:** największe stany na górze; przy remisie sortowanie po nazwie.
6. Przejdź na stronę 2 i z powrotem.
   **Oczekiwane:** paginacja górna i dolna pokazują „Strona N z M";
   przewinięcie do paska narzędzi przy zmianie strony z dołu.
7. Rozwiń wiersz (chevron).
   **Oczekiwane:** pojawia się lista magazynów tego komponentu — nazwa, typ,
   ilość, przycisk „Korekta". Magazyn wyłączony jest wyróżniony (czerwony
   znacznik), a **nie wchodzi** do sumy.
8. Kliknij „Korekta" przy magazynie, zmień 100 → 105, zapisz.
   **Oczekiwane:** toast „Korekta zapisana", modal się zamyka, tabela
   przeładowuje, wartość 105 jest widoczna. W bazie:

   ```sql
   SELECT id, parts_id, sub_magazine_id, qty, input_type_id, comment, transfer_group_id, verifiedBy
   FROM inventory__parts WHERE input_type_id = 3 ORDER BY id DESC LIMIT 3;
   ```

   `qty` = 5 (różnica), `comment` = `Korekta magazynu przez stronę Magazyn (admin)`,
   `transfer_group_id` ≠ 0, `verifiedBy` = id admina.
9. Spróbuj zapisać korektę dla magazynu, którego nie ma na liście (wyłączonego).
   **Oczekiwane:** korekta przechodzi (korekta może dotyczyć dowolnego
   magazynu w trybie admina), ale wartość **nie wchodzi** do sumy w tabeli.

## B. Administrator — widok „Wg magazynów"

10. Wybierz magazyn „Kompletacja" (id 21).
    **Oczekiwane:** ten magazyn ma netto **0** (ma wiersze, które się
    znoszą), więc lista jest **pusta** — i to jest poprawne. Kafelek
    „Łączna ilość" pokazuje **0**, a nie sumę wszystkich magazynów.
    Pusty stan powinien wyjaśniać, że wybrany magazyn nie ma towaru.
11. Wybierz magazyn „Produkcja - Cegielskiego" (id 0).
    **Oczekiwane:** **1028** komponentów, „Łączna ilość" = **10 259 500,706**
    (stan tego magazynu, nie wszystkich).
11. Wyszukaj komponent, którego ten magazyn nie ma.
    **Oczekiwane:** wiersz pojawia się z ilością 0 — admin może dodać stan.
12. „Korekta" w tym widoku.
    **Oczekiwane:** modal zawiera **wyłącznie** wybrany magazyn.

## C. Zwykły użytkownik

13. Zaloguj się jako `<USER_ACTIVE>` → `/atte_ms_new/warehouse`.
    **Oczekiwane:** **brak** przełącznika trybu widoku, **brak** segmentu
    „Wg komponentów | Wg magazynów", **brak** selectu magazynu.
    Kolumny: **Komponent · Ilość · Akcje**. Chip: „Twój magazyn:
    <nazwa magazynu MAG_ACTIVE>".
14. Wiersz pozycji oraz „Korekta".
    **Oczekiwane:** modal zawiera tylko magazyn użytkownika; po zapisie
    zmienia się **tylko** jego ilość.
15. **Test bezpieczeństwa (krytyczny).** Otwórz konsolę przeglądarki i wyślij
    ręczne żądanie korekty dla **obcego** magazynu:

    ```js
    $.post(COMPONENTS_PATH + '/warehouse/correct-warehouse.php', {
        type: 'parts', device_id: <id komponentu>, magazine_id: 0, difference: 999
    }, function (r) { console.log(r); });
    ```

    **Oczekiwane:** HTTP **403** i `{"success":false,"error":"…"}`.
    W bazie **nie powstał** żaden nowy wiersz:

    ```sql
    SELECT COUNT(*) FROM inventory__parts WHERE qty = 999;
    -- → 0
    ```
16. Ten sam test dla odczytu — ręczne żądanie `warehouse-table.php` z
    parametrem `magazine_id=0` w trybie normalnym.
    **Oczekiwane:** serwer ignoruje `magazine_id` i zwraca wyłącznie dane
    własnego magazynu; w odpowiedzi `scope` = `"own"`.
17. `/atte_ms_new/profile/warehouse`.
    **Oczekiwane:** przekierowanie 302 na `/atte_ms_new/warehouse`.

## D. Przypadki brzegowe

18. Zaloguj się jako `<USER_INACTIVE>` (magazyn **nieaktywny**).
    **Oczekiwane:** pusty stan „Magazyn nieaktywny" + informacja, żeby
    skontaktować się z administratorem. **Brak tabeli**, brak żądania o
    dane komponentów.
19. Zaloguj się jako `<USER_NO_MAG>` (`sub_magazine_id = NULL`).
    **Oczekiwane:** ten sam pusty stan.
20. Wyszukaj ciąg, którego nie ma (`zzzzqqq`).
    **Oczekiwane:** pusty stan z akcją („Wyczyść filtry" / „Zmień magazyn"),
    nie surowy błąd.
21. Wyłącz sieć / zatrzymaj Apache i odśwież.
    **Oczekiwane:** czerwony alert + pusty stan z przyciskiem „Spróbuj
    ponownie"; **bez** `alert()` w konsoli.
22. Zmień typ na SKU / THT / SMD.
    **Oczekiwane:** multiselect komponentów zmienia opcje, tabela się
    przeładowuje, pozycje są właściwe dla danego typu.

## E. Przełącznik trybu widoku (admin)

23. Jako admin przełącz pasek „Tryb administratora / Tryb normalny" na
    **Tryb normalny**.
    **Oczekiwane:** **bez przeładowania strony** — segment „Wg magazynów"
    znika, kolumny zmieniają się na Komponent · Ilość · Akcje, chip
    zmienia się na „Twój magazyn: …", dane przeładowują się.
24. Przełącz z powrotem na **Tryb administratora**.
    **Oczekiwane:** segment i select magazynu wracają, dane wracają do
    widoku wszystkich magazynów, stan filtra (typ, wyszukiwarka) jest
    zachowany.

## F. Dane — kontrola spójności

25. Porównaj sumę z panelu z kontrolką SQL (dla `type=parts`, widok
    komponentów, zakres admina):

    ```sql
    SELECT SUM(s.q) AS suma
    FROM (
      SELECT ml.sub_magazine_id, SUM(i.qty) AS q
      FROM inventory__parts i
      JOIN magazine__list ml ON ml.sub_magazine_id = i.sub_magazine_id
      WHERE i.is_cancelled = 0 AND ml.isActive = 1
      GROUP BY ml.sub_magazine_id
    ) s;
    ```

    **Oczekiwane:** kafelek „Łączna ilość" ≈ ta suma (dokładnie = suma
    `SUM(SUM(qty))` po komponentach).

---

## G. Checklisty techniczne (po stronie kodu)

- [ ] `php -l` na każdym zmienionym pliku PHP — bez błędów.
- [ ] `node --check public_html/components/Warehouse/warehouse-view.js` — bez błędów.
- [ ] `grep -n "\bvar\b" public_html/components/Warehouse/warehouse-view.js` → pusto.
- [ ] `grep -rn "Profile/Warehouse" --include=*.php .` → tylko w `docs/` i w
      przekierowaniu w `index.php`.
- [ ] `grep -rn "warehouse-table-item-template" .` → pusto.
- [ ] Endpointy odpowiadają `401` bez sesji, `403` przy braku zakresu.
- [ ] `receipts-ui.css` i `documents-ui.css` **niezmienione** (`git diff` pusty).

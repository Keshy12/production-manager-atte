# Harnessy P4 (strona dostawców)

Trzy skrypty, które pozwalają sprawdzić stronę `/admin/purchase/vendors`
i `/admin/purchase/vendors/edit` bez przeglądarki.

## `tests/p4-smoke.php` — test PHP

```bash
php tests/p4-smoke.php
```

Sprawdza (wymaga działającej bazy z `config/config.php` + `.env`):

1. bramki 403 endpointów P4 (bez sesji admina),
2. repozytorium: `create()` z `isActive=false`, `update()` na nieistniejącym
   id, `update()` zapisujące `isActive`, osoby kontaktowe — `create()` z
   `isActive=false` i `update()` na nieistniejącym id,
3. JSON z `vendor-list.php`, `supplier-list.php` i
   `vendor-parts-modal-list.php` (brak `stats["all"]`, brak `createdAt`,
   `itemsPerPage` zamiast `per_page`),
4. render listy i karty dostawcy — brak warningów PHP, brak inline
   `style=`, poprawne `aria-pressed`, formularz z `action` i `<noscript>`.

Wszystkie zmiany w bazie idą w transakcji z `ROLLBACK` — stan bazy po
teście jest niezmieniony.

## `tests/p4-render.php` — render HTML do harnessu jsdom

```bash
php tests/p4-render.php /tmp/p4-render
```

Renderuje (z sesją admina, bez JS) listę dostawców i kartę dostawcy do
katalogu podanego argumentem.

## `tests/jsdom/p4-list.js` i `tests/jsdom/p4-edit.js` — testy JS

```bash
npm i --no-save jsdom
node tests/jsdom/p4-list.js
node tests/jsdom/p4-edit.js
node tests/jsdom/p4-summary-parity.js
```

`p4-summary-parity.js` porównuje podsumowanie zwiniętej karty liczone
po stronie PHP (`prx_card_summary()`) z tym samym liczonym w JS
(`PurchaseUI.cardSummary()`) — oba wyniki muszą być bajt w bajt takie
same, bo PHP rysuje kartę przy pierwszym malowaniu, a JS odświeża ją
po każdej zmianie pola.

Wymagają jQuery 3.6 — umieść `jquery.min.js` w `tests/jsdom/` (ściągnij
z <https://code.jquery.com/jquery-3.6.0.min.js>) albo podaj ścieżkę w
zmiennej środowiskowej `JQUERY_PATH`.

Skrypty ładują prawdziwy jQuery, prawdziwe skrypty strony i HTML
wygenerowany przez `tests/p4-render.php`, a `$.ajax` podstawiają
odpowiedzi testowe. Sprawdzają, czy każdy przycisk faktycznie coś
robi — to jedyna kontrola, która wyłapała pułapkę z P5 (`.bind(this)` w
handlerze delegowanym nadpisuje `this` klikniętego elementu obiektem
strony, przez co `$(this).attr(...)` zwraca `undefined` i wszystkie
przyciski cicho nic nie robią). `php -l`, `node --check` i grep tego nie
wykrywają.

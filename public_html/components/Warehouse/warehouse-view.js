// Magazyn — /warehouse (przebudowany widok).
//
// Dane: warehouse-table.php (POST, JSON) — kontrakt §2:
//   żądanie: types[] (brak = wszystkie), view, mode, page, items_per_page,
//             search, components[] („typ:id"), magazine_id, sort, dir
//   odpowiedź: success, scope, view, types, type_counts{sku,tht,smd,parts},
//             total, page, items_per_page, total_pages,
//             summary{components,quantity,magazines,magazines_active},
//             scope_magazine{id,name,is_active}, rows[] (z polem type), magazines[]
//
// Korekta: correct-warehouse.php (POST, JSON) — kontrakt §4:
//   type, device_id, magazine_id, difference (różnica, nie wartość bezwzględna)
//
// ZAKRES DANYCH LICZY SERWER (sesja) — klient nigdy go nie poszerza.
// Styl: jQuery 3 + Bootstrap 4, bez frameworka i bez builda.
// Zmienne: tylko `let` i `const`. Nazwy wartości bez przedrostków,
// helpery w snake_case, stałe w SCREAMING_SNAKE, obiekty jQuery z `$`.

$(document).ready(function () {
    const $view = $('#warehouseView');
    if ($view.length === 0) return;

    // Endpointy (kontrakt §2 i §4).
    const ENDPOINT = COMPONENTS_PATH + '/warehouse/warehouse-table.php';
    const CORRECT_ENDPOINT = COMPONENTS_PATH + '/warehouse/correct-warehouse.php';

    // Domyślna liczba wierszy na stronie.
    const ITEMS_PER_PAGE_DEFAULT = 50;
    // Zwłoka wyszukiwarki (ms) — nie odpytujemy serwera po każdym znaku.
    const DEBOUNCE_MS = 300;

    // Typy komponentów w kolejności wyświetlania. Kolory: header.css (.dt--*).
    const DEVICE_TYPES = ['sku', 'tht', 'smd', 'parts'];
    const DEVICE_TYPE_LABELS = { sku: 'SKU', tht: 'THT', smd: 'SMD', parts: 'Parts' };

    // Nazwy typów magazynów (magazine__type). Zakres własny nie ma prawa do
    // kolumny typu, więc etykiety trzymamy po stronie klienta.
    const MAGAZINE_TYPE_LABELS = {
        1: 'Magazyn główny ATTE',
        2: 'Magazyn u kontrahenta'
    };

    // Mapowanie opcji #whSort na parę sort/dir. Endpoint przyjmuje wyłącznie
    // sort=name|quantity oraz dir=asc|desc (kontrakt §2.1) — nazwy opcji
    // ustala warstwa PHP, więc rozpoznajemy kilka wariantów zapisu.
    const SORT_PRESETS = {
        'name': { sort: 'name', dir: 'asc' },
        'name_asc': { sort: 'name', dir: 'asc' },
        'name_desc': { sort: 'name', dir: 'desc' },
        'name_ascending': { sort: 'name', dir: 'asc' },
        'name_descending': { sort: 'name', dir: 'desc' },
        'quantity': { sort: 'quantity', dir: 'asc' },
        'qty': { sort: 'quantity', dir: 'asc' },
        'quantity_asc': { sort: 'quantity', dir: 'asc' },
        'quantity_desc': { sort: 'quantity', dir: 'desc' },
        'quantity_ascending': { sort: 'quantity', dir: 'asc' },
        'quantity_descending': { sort: 'quantity', dir: 'desc' },
        'qty_asc': { sort: 'quantity', dir: 'asc' },
        'qty_desc': { sort: 'quantity', dir: 'desc' }
    };

    // =====================================================================
    // Stan
    // =====================================================================

    // Pochodna wyboru magazynu (sync_view): 'components' | 'magazines'.
    // Nie ustawiamy jej ręcznie — nie ma osobnego przełącznika widoku.
    let currentView = 'components';
    // Wybrane typy (kafelki). Pusta lista = wszystkie typy.
    let selectedTypes = [];
    let currentPage = 1;
    let itemsPerPage = ITEMS_PER_PAGE_DEFAULT;
    let currentMagazine = null;       // id wybranego magazynu; null = wszystkie
    let selectedComponents = [];      // id z multiselect (pełny wybór)
    let searchTerm = '';
    let sortKey = 'name';             // 'name' | 'quantity'
    let sortDir = 'asc';              // 'asc' | 'desc'
    let isAdminScope = false;         // z odpowiedzi serwera (res.scope)
    let totalRows = 0;

    // Żądanie w locie + licznik sekwencji: odpowiedź starsza niż nowsza
    // nie może nadpisać świeższych danych.
    let tableXhr = null;
    let requestSeq = 0;
    let searchTimer = null;

    // Bezpiecznik: ponowne wczytanie po niezgodności trybu tylko raz z rzędu.
    let viewReloadPending = false;

    // Czy lista już się kiedykolwiek wczytała (szkielet vs. przygaszona lista).
    let hasLoadedOnce = false;
    // Ostatnie wczytane wiersze — potrzebne do korekty (nazwa komponentu
    // i stan magazynu, którego nie ma w DOM przycisku).
    let currentRows = [];
    // Magazyn użytkownika z ostatniej odpowiedzi (zakres własny).
    let scopeMagazine = null;
    // Kontekst otwartej korekty: {deviceId, magazineId, type, pickMagazine}.
    // pickMagazine = true → magazyn wybiera operator w modalu (korekta
    // w magazynie, w którym komponent nie ma jeszcze stanu).
    let correctionContext = null;
    // Pełna lista magazynów z ostatniej odpowiedzi (tylko zakres admina) —
    // źródło opcji dla „Korekta w innym magazynie".
    let allMagazines = [];

    // =====================================================================
    // Elementy DOM
    // =====================================================================

    const $panel = $('#whPanel');
    const $status = $('#whStatus');
    const $listWrap = $('#whListWrap');
    const $listHead = $('#whListHead');
    const $listBody = $('#whListBody');
    const $scopeChip = $('#whScopeChip');
    const $stats = $('#whStats');
    const $typeState = $('#whTypeState');
    const $typeClear = $('#whTypeClear');
    const $search = $('#whSearch');
    const $magazine = $('#whMagazine');
    const $components = $('#whComponents');
    const $itemsPerPageSel = $('#whItemsPerPage');
    const $sort = $('#whSort');
    const $summary = $('#whSummary');
    const $empty = $('#whEmpty');
    const $paginationTop = $('#whPaginationTop');
    const $paginationBottom = $('#whPaginationBottom');
    const $refresh = $('#whRefresh');
    const $correctModal = $('#whCorrectModal');
    const $correctTitle = $('#whCorrectTitle');
    const $correctBody = $('#whCorrectBody');

    // =====================================================================
    // Drobiazgi
    // =====================================================================

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // Odmiana liczebnika — 1: one, 2–4: few (bez 12–14), reszta: many.
    // Dla liczebnika „komponent" mamy dwie formy gramatyczne:
    //   mianownik (linijka podsumowania): komponent / komponenty / komponentów
    //   dopełniacz (opis zakresu po „z"):  komponentu / komponentów / komponentów
    function plural(n, one, few, many) {
        const a = Math.abs(n);
        if (a === 1) return one;
        const l = a % 10;
        const l2 = a % 100;
        if (l >= 2 && l <= 4 && (l2 < 12 || l2 > 14)) return few;
        return many;
    }

    // Ilości bywają zmiennoprzecinkowe (decimal(30,10)) — zostawiamy cztery
    // miejsca po przecinku, separator tysięcy polski.
    function fmt_qty(value) {
        const n = parseFloat(value);
        if (!isFinite(n)) return '—';
        return n.toLocaleString('pl-PL', { maximumFractionDigits: 4 });
    }

    function has_selectpicker() {
        return typeof $.fn.selectpicker === 'function';
    }

    // Picker bootstrap-selecta inicjuje globalnie header.js. Gdyby element
    // nie był jeszcze zainicjalizowany, robimy to sami — ale tylko raz.
    function ensure_picker($el) {
        if (!has_selectpicker() || !$el.length) return;
        if ($el.data('selectpicker')) return;
        // Obok jest już wygenerowany dropdown — nie dublujemy go.
        if ($el.next().hasClass('bootstrap-select')) return;
        try { $el.selectpicker(); } catch (e) { /* zostaje natywny select */ }
    }

    // Odświeżenie widoku pickera po zmianie listy opcji.
    function refresh_picker($el) {
        if (!has_selectpicker() || !$el.length) return;
        try { $el.selectpicker('refresh'); } catch (e) { /* picker nieaktywny */ }
    }

    // Programowe ustawienie wartości (bez odpalania zdarzenia change).
    function set_picker($el, values) {
        if (has_selectpicker()) {
            try { $el.selectpicker('val', values); } catch (e) { $el.val(values); }
            refresh_picker($el);
            return;
        }
        $el.val(values);
    }

    // Rodzaj ostatniego komunikatu — przy kolejnym wczytaniu kasujemy
    // tylko stary BŁĄD (komunikat o sukcesie korekty musi zostać widoczny).
    let lastAlertKind = null;

    function set_alert(message, kind) {
        lastAlertKind = kind || null;
        if (typeof window.setAlert === 'function') {
            window.setAlert(message, kind);
        }
    }

    // Nazwa typu magazynu — z serwera, a jak nie ma, z lokalnej mapy.
    function magazine_type_label(mag) {
        if (mag && mag.type_name) return String(mag.type_name);
        const id = mag ? parseInt(mag.type_id, 10) : 0;
        return MAGAZINE_TYPE_LABELS[id] || ('Typ ' + id);
    }

    // Rozpoznanie opcji sortowania (kontrakt §2.1): sort=name|quantity,
    // dir=asc|desc. Warstwa PHP zapisuje parę jako „nazwa:kierunek"
    // (name:asc, quantity:desc) — rozdzielamy po dwukropku.
    function parse_sort(value) {
        const v = String(value == null ? '' : value).toLowerCase().trim();
        if (SORT_PRESETS[v]) return SORT_PRESETS[v];

        // Bez dwukropka przyjmujemy też zapis „nazwa_kierunek".
        const parts = v.split(/[:_]/);
        const key = (parts[0] || '').trim();
        const dirRaw = (parts[1] || '').trim();

        const isQty = (key === 'quantity' || key === 'qty' || key === 'ilosc');
        const isDesc = (dirRaw === 'desc' || dirRaw === 'descending' || dirRaw === 'malejaco'
            || v.indexOf('desc') !== -1);
        return { sort: isQty ? 'quantity' : 'name', dir: isDesc ? 'desc' : 'asc' };
    }

    // Pełny wybór komponentów z multiselect (także spoza bieżącej strony).
    // Wartości to „typ:id" — id są unikalne tylko w obrębie katalogu.
    function read_selection() {
        const raw = $components.val();
        if (!raw) return [];
        const list = Array.isArray(raw) ? raw : [raw];
        return list.filter(function (v) { return /^(sku|tht|smd|parts):\d+$/.test(String(v)); });
    }

    // Klucz wiersza w DOM i w currentRows: „typ:id".
    function row_key(row) {
        return String(row.type) + ':' + String(row.id);
    }

    function type_badge(type) {
        const label = DEVICE_TYPE_LABELS[type];
        if (!label) return '';
        return '<span class="dt-badge dt--' + type + '">' + label + '</span>';
    }

    // =====================================================================
    // Tryb widoku i zakres
    // =====================================================================

    // Pasek trybu renderuje się TYLKO dla administratora — zwykły użytkownik
    // nie ma go w DOM, więc `ViewMode.get()` traktujemy u niego jako 'normal'.
    function initial_mode() {
        if (!document.getElementById('viewModeBar')) return 'normal';
        if (window.ViewMode && typeof window.ViewMode.get === 'function') {
            return (window.ViewMode.get() === 'admin') ? 'admin' : 'normal';
        }
        return 'normal';
    }

    // Wartości startowe z serwera (warehouse-view.php → window.WarehouseBootstrap).
    // Serwer zna zakres jeszcze przed pierwszym żądaniem — ufamy mu, a nie
    // trybowi z paska (zwykły użytkownik paska nie ma w DOM).
    function bootstrap_data() {
        return window.WarehouseBootstrap || {};
    }

    function initial_scope() {
        const boot = bootstrap_data();
        if (typeof boot.isAdminScope === 'boolean') return boot.isAdminScope;
        return initial_mode() === 'admin';
    }

    // Naniesienie zakresu na UI: w zakresie własnym chowamy filtr magazynu —
    // użytkownik operuje na JEDNYM magazynie.
    function apply_scope_ui(adminScope) {
        isAdminScope = !!adminScope;
        $('#whMagazineCell').toggleClass('d-none', !isAdminScope);
        sync_view();
        sync_stat_visibility();
    }

    // Tryb listy wynika WYŁĄCZNIE z wyboru w pickerze magazynu:
    //   brak wyboru            → 'components' (wszystkie magazyny),
    //   wybrany magazyn (admin) → 'magazines' (ilości z tego magazynu).
    // Zakres własny nigdy nie ma trybu 'magazines'.
    function sync_view() {
        currentView = (isAdminScope && has_magazine()) ? 'magazines' : 'components';
        sync_list_modifier();
        // Przycisk „Wyczyść wybór magazynu" tylko przy wybranym magazynie.
        $('#whMagazineClear').prop('hidden', currentView !== 'magazines');
    }

    // Zmiana trybu (wspólny pasek) → UI dopasowujemy natychmiast, dane
    // przeładowujemy (zakres i tak liczy serwer).
    function apply_mode_to_ui(mode) {
        apply_scope_ui(mode === 'admin');
    }

    // Kafelki typów: zaznaczone = typ w filtrze. Pusty wybór to „bez
    // filtra" (widać wszystkie typy) — mówi o tym plakietka #whTypeState.
    function sync_type_cards() {
        $('#whTypeCards [data-type]').each(function () {
            const type = $(this).attr('data-type');
            const on = selectedTypes.indexOf(type) !== -1;
            $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
        });
        sync_type_state();
    }

    // Stan filtra typu: „Filtr: brak", gdy nic nie zaznaczono (wtedy nic
    // nie jest filtrowane), inaczej lista zaznaczonych typów. Przy aktywnym
    // filcu pojawia się też przycisk „Wyczyść filtr".
    function sync_type_state() {
        const names = selectedTypes.map(function (t) { return DEVICE_TYPE_LABELS[t] || t; });
        const on = names.length > 0;
        $typeState
            .text(on ? 'Filtr: ' + names.join(' · ') : 'Filtr: brak')
            .toggleClass('is-on', on);
        $typeClear.prop('hidden', !on);
    }

    function active_types() {
        return selectedTypes.length ? selectedTypes.slice() : DEVICE_TYPES.slice();
    }

    function render_type_counts(counts) {
        DEVICE_TYPES.forEach(function (type) {
            const n = parseInt(counts && counts[type], 10) || 0;
            const $card = $('#whTypeCards [data-type="' + type + '"]');
            $card.find('[data-type-count]').text(String(n));
            $card.toggleClass('is-zero', n === 0);
        });
    }

    // Kafelek statystyki: <button data-stat="components"> … <span data-stat-value>.
    // Klucz trzymamy w data-stat kafelka; data-stat-value="…" traktujemy
    // jako wariant zapasowy.
    function stat_tile(key) {
        const $byStat = $stats.find('[data-stat="' + key + '"]');
        if ($byStat.length) return $byStat.first();
        const $byValue = $stats.find('[data-stat-value="' + key + '"]');
        if (!$byValue.length) return $();
        return $byValue.first().closest('.rx-stat, .wh-stat');
    }

    function stat_value_el(key) {
        const $tile = stat_tile(key);
        if ($tile.length) {
            const $value = $tile.find('[data-stat-value]').first();
            if ($value.length) return $value;
        }
        return $stats.find('[data-stat-value="' + key + '"]').first();
    }

    // Kafelki magazynów są tylko w zakresie administratora (kontrakt §5.2).
    function sync_stat_visibility() {
        ['magazines', 'magazines_active'].forEach(function (key) {
            const $tile = stat_tile(key);
            if ($tile.length) $tile.toggleClass('d-none', !isAdminScope);
        });
        $stats.find('.wh-mag-stats').toggleClass('d-none', !isAdminScope);
        // „Łączna ilość" ma sens tylko w widoku wg magazynów — tam sumujemy
        // ilości w wybranych magazynach; w widoku komponentów byłaby to suma
        // różnych rzeczy.
        const $qtyTile = stat_tile('total_qty');
        if ($qtyTile.length) {
            const show = isAdminScope && currentView === 'magazines';
            $qtyTile.toggleClass('d-none', !show);
            if (!show) stat_value_el('total_qty').text('–');
            const $ctx = $qtyTile.find('[data-stat-context]');
            const name = selected_magazine_name();
            $ctx.toggleClass('is-none', show && name === null)
                .text(!show ? '' : (name !== null ? name : 'nie wybrano magazynu'));
        }
    }

    // Nazwa magazynu wybranego w pickerze (opcje budowane z odpowiedzi serwera
    // w rebuild_magazine_options). null, gdy nic nie wybrano albo wybranego
    // id nie ma już w opcjach — nigdy nie zgadujemy nazwy.
    function selected_magazine_name() {
        if (!has_magazine()) return null;
        const $opt = $magazine.find('option').filter(function () {
            return this.value === String(currentMagazine);
        });
        if (!$opt.length) return null;
        const name = $opt.first().text().trim();
        return name !== '' ? name : null;
    }

    // =====================================================================
    // Payload i wczytywanie
    // =====================================================================

    function build_payload() {
        // Selekcja zawsze idzie z UI — inaczej wybór zniknąłby przy
        // przebudowie listy (endpoint sam wycina zakres stron).
        selectedComponents = read_selection();

        const data = {
            view: currentView,
            mode: 'data',
            page: currentPage,
            items_per_page: itemsPerPage,
            search: searchTerm,
            sort: sortKey,
            dir: sortDir
        };
        if (selectedTypes.length) data.types = selectedTypes;
        if (selectedComponents.length) data.components = selectedComponents;
        // Magazyn idzie tylko w trybie „magazines" (wybrany w pickerze).
        if (currentView === 'magazines' && has_magazine()) {
            data.magazine_id = currentMagazine;
        }
        return data;
    }

    function set_busy(on) {
        $refresh.prop('disabled', on).toggleClass('is-spinning', on);
        // Przy odświeżeniu lista zostaje na ekranie, ale przygaszona
        // (pasek postępu rysuje warstwa CSS panelu).
        $panel.toggleClass('is-loading', on && hasLoadedOnce);
        // Liczniki też przygaszamy, dopóki ich nie odświeżymy.
        $stats.toggleClass('is-loading', on);
    }

    function load_table() {
        const seq = ++requestSeq;
        if (tableXhr) {
            tableXhr.abort();
            tableXhr = null;
        }

        // Tryb zawsze z aktualnego wyboru magazynu — dzięki temu żądanie
        // „magazines" nigdy nie wyjdzie bez magazine_id (endpoint zwraca 400).
        sync_view();

        set_busy(true);
        // Szkielet tylko przy pierwszym wczytaniu — później lista zostaje
        // na ekranie przygaszona (nie mruga).
        if (!hasLoadedOnce) show_status(skeleton_html());
        // Stary komunikat o błędzie kasujemy przy kolejnym wczytaniu —
        // komunikat o udanej korekcie zostaje.
        if (hasLoadedOnce && lastAlertKind === 'danger') set_alert('', null);

        tableXhr = $.ajax({
            type: 'POST',
            url: ENDPOINT,
            data: build_payload(),
            dataType: 'json'
        })
        .done(function (res) {
            if (seq !== requestSeq) return;
            if (!res || !res.success) {
                handle_failure((res && res.error) || 'Błąd ładowania danych.', res);
                return;
            }
            apply_response(res);
        })
        .fail(function (xhr, status) {
            if (status === 'abort' || seq !== requestSeq) return;
            const msg = (xhr && xhr.responseJSON && xhr.responseJSON.error)
                || 'Błąd komunikacji z serwerem.';
            handle_failure(msg, null);
        })
        .always(function () {
            if (seq === requestSeq) set_busy(false);
        });
    }

    // Magazyn użytkownika nieaktywny albo nieprzypisany to NIE błąd, tylko
    // stan strony: pokazujemy #whEmpty zamiast listy (kontrakt §1.1 i §6.4 pkt 17).
    // Serwer oznacza ten stan jawnie polem `state` — rozpoznawanie go po
    // tekście komunikatu jest kruche („nieaktywny" i „nie masz przypisanego
    // magazynu" to dwa różne zdania).
    function is_inactive_magazine(res, message) {
        if (res && (res.state === 'inactive_magazine' || res.state === 'no_magazine')) return true;
        if (res && res.scope_magazine && parseInt(res.scope_magazine.is_active, 10) === 0) return true;
        return /nieaktyw/i.test(String(message || ''));
    }

    function handle_failure(message, res) {
        viewReloadPending = false;
        if (res && res.scope_magazine) scopeMagazine = res.scope_magazine;

        if (res && is_inactive_magazine(res, message)) {
            show_inactive_magazine(message, res ? res.state : null);
            return;
        }

        set_alert(message, 'danger');
        $listBody.empty();
        show_status(empty_html('bi-exclamation-octagon', 'danger',
            'Nie udało się wczytać danych', message,
            '<button type="button" class="btn btn-sm btn-primary js-retry">'
          + '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'));
        $paginationTop.empty();
        $paginationBottom.empty();
        $summary.text('Lista niedostępna.');
    }

    function apply_response(res) {
        const rows = Array.isArray(res.rows) ? res.rows : [];
        const total = parseInt(res.total, 10);
        totalRows = isFinite(total) ? Math.max(0, total) : rows.length;
        scopeMagazine = res.scope_magazine || null;

        // Zakres liczy serwer — to jedyne źródło prawdy o tym, czy widzimy
        // wszystkie magazyny, czy tylko własny.
        if (typeof res.scope === 'string' && res.scope) {
            apply_scope_ui(res.scope === 'all');
        }

        allMagazines = (isAdminScope && Array.isArray(res.magazines)) ? res.magazines : [];

        // Opcje filtra magazynu przebudowujemy po KAŻDYM wczytaniu — tryb
        // widoku może się zmienić bez przeładowania strony (kontrakt §5.1a).
        const selectionReset = rebuild_magazine_options(res);

        // Tryb listy wynika z wyboru magazynu. Jeśli wybór lub zakres zmienił
        // się w trakcie żądania (odpowiedź ma inny „view" niż teraz wynika
        // z pickera) albo wybrany magazyn zniknął — wczytujemy jeszcze raz,
        // żeby nie pokazać wierszy w złym układzie. Tylko raz z rzędu.
        sync_view();
        if ((selectionReset || (typeof res.view === 'string' && res.view !== currentView))
            && !viewReloadPending) {
            viewReloadPending = true;
            currentPage = 1;
            load_table();
            return;
        }
        viewReloadPending = false;

        // Strona poza zakresem (np. po odświeżeniu ubyło pozycji).
        if (rows.length === 0 && totalRows > 0 && currentPage > 1) {
            currentPage = 1;
            load_table();
            return;
        }

        hasLoadedOnce = true;
        currentRows = rows;

        render_scope_chip(res);
        render_stats(res.summary || {});
        render_type_counts(res.type_counts || {});
        render_list_head();
        render_rows(rows);
        render_pagination(res);
        render_summary();
    }

    // Opcje filtra magazynu: w zakresie admina lista magazynów, w zakresie
    // własnym wyłącznie magazyn użytkownika (nieedytowalny).
    function rebuild_magazine_options(res) {
        let list = [];
        if (isAdminScope) {
            list = Array.isArray(res.magazines) ? res.magazines : [];
        } else if (res.scope_magazine) {
            list = [res.scope_magazine];
        }

        // Zwraca true, gdy wcześniej wybrany magazyn przestał istnieć i wybór
        // wrócił do „wszystkie magazyny".
        let reset = false;

        $magazine.empty();

        if (!list.length) {
            if (has_magazine()) reset = true;
            currentMagazine = null;
            $magazine.prop('disabled', true);
            sync_magazine_picker('');
            return reset;
        }

        // Grupujemy wg typu magazynu (tak jak renderuje warstwa PHP).
        const order = [];
        const groups = {};
        list.forEach(function (m) {
            const label = magazine_type_label(m);
            if (!groups[label]) {
                groups[label] = [];
                order.push(label);
            }
            groups[label].push(m);
        });

        order.forEach(function (label) {
            const $group = $('<optgroup></optgroup>').attr('label', label);
            groups[label].forEach(function (m) {
                const inactive = (parseInt(m.is_active, 10) === 0);
                const $opt = $('<option></option>')
                    .attr('value', String(m.id))
                    .text((m.name || '—') + (inactive ? ' (wyłączony)' : ''));
                if (inactive) $opt.addClass('wh-mag--inactive');
                $group.append($opt);
            });
            $magazine.append($group);
        });

        // Magazyn zostaje tylko wtedy, gdy użytkownik wybrał go sam i nadal
        // istnieje. Niczego nie dobieramy domyślnie — bez wyboru picker
        // pokazuje podpis zastępczy „Wszystkie magazyny"
        // (data-none-selected-text; select bez zaznaczonej opcji).
        // Id 0 to prawidłowy magazyn, więc „brak wyboru" to wyłącznie null.
        let value;
        if (isAdminScope) {
            const ids = list.map(function (m) { return String(m.id); });
            if (has_magazine() && ids.indexOf(String(currentMagazine)) === -1) {
                currentMagazine = null;
                reset = true;
            }
            value = has_magazine() ? String(currentMagazine) : '';
        } else {
            // Zakres własny: jedyna opcja to magazyn użytkownika. Wybór
            // administratora (currentMagazine) zostaje nietknięty.
            value = String(list[0].id);
        }

        $magazine.prop('disabled', !isAdminScope);
        sync_magazine_picker(value);
        return reset;
    }

    // Czy użytkownik wybrał magazyn. Nie używamy „falsy" — id 0 jest poprawne.
    function has_magazine() {
        return currentMagazine !== null && currentMagazine !== undefined && currentMagazine !== '';
    }

    // value === '' → nie ma opcji o pustej wartości, więc select zostaje
    // BEZ zaznaczenia (selectedIndex -1) i przycisk pokazuje podpis
    // data-none-selected-text („Wszystkie magazyny"), a nie starą nazwę.
    // Przycisk pickera ma ZAWSZE pokazywać magazyn z currentMagazine.
    // Przyczyna dawnego „starego" napisu: w bootstrap-select 1.13.14 metoda
    // refresh() wywołuje render() PRZED buildData(). Opcje budujemy od nowa
    // po każdym wczytaniu, więc render() czytał jeszcze stare dane
    // (selectpicker.main.data[option.liIndex]) i nie znajdował tekstu opcji —
    // przycisk zostawał ze starym napisem albo z podpowiedzią. Dlatego po
    // refresh() ustawiamy wartość przez API pickera (render po buildData).
    function sync_magazine_picker(value) {
        $magazine.val(value);
        if (!has_selectpicker() || !$magazine.data('selectpicker')) return;
        try {
            $magazine.selectpicker('refresh');
            $magazine.selectpicker('val', value);
            $magazine.selectpicker('render');
        } catch (e) { /* picker nieaktywny — zostaje natywny select */ }
    }

    // Opcje multiselect: grupa na każdy wybrany typ (wszystkie, gdy nie
    // wybrano żadnego). Katalogi są osobne, więc wartość to „typ:id",
    // a klasa .dt--typ daje opcji kolorową kropkę. Wybór z typów, które
    // nadal są na liście, zostaje.
    function rebuild_component_options() {
        const keep = read_selection();
        const fragment = document.createDocumentFragment();
        active_types().forEach(function (type) {
            const source = document.getElementById('list__' + type);
            if (!source) return;
            const group = document.createElement('optgroup');
            group.label = DEVICE_TYPE_LABELS[type];
            group.className = 'dt-optgroup dt--' + type;
            Array.prototype.forEach.call(source.options, function (opt) {
                const copy = opt.cloneNode(true);
                copy.value = type + ':' + opt.value;
                copy.className = 'dt-opt dt--' + type;
                copy.setAttribute('data-tokens', (opt.getAttribute('data-tokens') || '') + ' ' + DEVICE_TYPE_LABELS[type]);
                group.appendChild(copy);
            });
            fragment.appendChild(group);
        });
        $components.empty();
        $components[0].appendChild(fragment);

        const values = keep.filter(function (v) {
            return active_types().indexOf(v.split(':')[0]) !== -1;
        });
        refresh_picker($components);
        set_picker($components, values);
        selectedComponents = values;
    }

    // =====================================================================
    // Render
    // =====================================================================

    // Klasa stanu liczby: zero — ciche, ujemne — anomalia (czerwień).
    function qty_state_class(value) {
        const n = parseFloat(value);
        if (!isFinite(n)) return '';
        if (n === 0) return ' is-zero';
        return (n < 0) ? ' is-negative' : '';
    }

    function qty_html(value, extraClass) {
        return '<span class="wh-qty' + (extraClass ? ' ' + extraClass : '') + qty_state_class(value) + '">'
             + esc(fmt_qty(value)) + '</span>';
    }

    // Modyfikator siatki listy — kolumny zależą od zakresu i widoku
    // (wh-list--components / wh-list--magazines / wh-list--own).
    // Modyfikator siedzi TYLKO na #whListWrap — CSS traktuje go jako
    // przodka #whListHead i wierszy, więc nigdzie indziej go nie duplikujemy.
    function list_modifier() {
        if (!isAdminScope) return 'wh-list--own';
        return (currentView === 'magazines') ? 'wh-list--magazines' : 'wh-list--components';
    }

    function sync_list_modifier() {
        $listWrap.removeClass('wh-list--components wh-list--magazines wh-list--own')
            .addClass(list_modifier());
    }

    function show_status(html) {
        $listWrap.addClass('d-none');
        // Stan pusty budujemy w #whStatus — #whEmpty (magazyn nieaktywny)
        // chowamy, żeby nie było dwóch pustych stanów naraz.
        $empty.addClass('d-none');
        $status.removeClass('d-none').html(html);
    }

    function show_list() {
        $status.addClass('d-none').empty();
        $listWrap.removeClass('d-none');
        $empty.addClass('d-none');
    }

    function empty_html(icon, tone, title, text, actions) {
        return '<div class="rx-empty">'
             + '<div class="rx-empty-icon' + (tone ? ' rx-empty-icon--' + tone : '') + '">'
             + '<i class="bi ' + icon + '"></i></div>'
             + '<div class="rx-empty-title">' + esc(title) + '</div>'
             + (text ? '<div class="rx-empty-text">' + esc(text) + '</div>' : '')
             + (actions ? '<div class="wh-empty-actions">' + actions + '</div>' : '')
             + '</div>';
    }

    function skeleton_html() {
        // Szkielet ma tyle samo kolumn co lista w danym zakresie/widoku.
        let cells = '';
        if (isAdminScope && currentView === 'components') {
            cells = '<div class="wh-cell wh-cell--name"><span class="rx-skel" style="width:70%"></span></div>'
                  + '<div class="wh-cell wh-cell--main"><span class="rx-skel rx-skel--pill"></span></div>'
                  + '<div class="wh-cell wh-cell--ext"><span class="rx-skel rx-skel--pill"></span></div>'
                  + '<div class="wh-cell wh-cell--total"><span class="rx-skel" style="width:60%"></span></div>'
                  + '<div class="wh-cell wh-cell--actions"><span class="rx-skel rx-skel--btn"></span></div>';
        } else if (isAdminScope && currentView === 'magazines') {
            cells = '<div class="wh-cell wh-cell--name"><span class="rx-skel" style="width:70%"></span></div>'
                  + '<div class="wh-cell wh-cell--magqty"><span class="rx-skel rx-skel--pill"></span></div>'
                  + '<div class="wh-cell wh-cell--total"><span class="rx-skel" style="width:60%"></span></div>'
                  + '<div class="wh-cell wh-cell--actions"><span class="rx-skel rx-skel--btn"></span></div>';
        } else {
            cells = '<div class="wh-cell wh-cell--name"><span class="rx-skel" style="width:70%"></span></div>'
                  + '<div class="wh-cell wh-cell--qty"><span class="rx-skel rx-skel--pill"></span></div>'
                  + '<div class="wh-cell wh-cell--actions"><span class="rx-skel rx-skel--btn"></span></div>';
        }

        // rx-skel-row to wiersz szkieletu używany w całej aplikacji
        // (receipts-ui.css) — ten sam wygląd co na innych stronach.
        let html = '<span class="sr-only">Ładowanie…</span>';
        for (let i = 0; i < 8; i++) {
            html += '<div class="wh-row rx-skel-row" aria-hidden="true">' + cells + '</div>';
        }
        return html;
    }

    // Zakres własny bez aktywnego magazynu — strona pokazuje #whEmpty,
    // a nie tabelę (kontrakt §5.6).
    function show_inactive_magazine(message, state) {
        $listWrap.addClass('d-none');
        $status.addClass('d-none').empty();
        $empty.removeClass('d-none');
        const name = (scopeMagazine && scopeMagazine.name) ? scopeMagazine.name : null;
        if (state === 'no_magazine') {
            // Użytkownik nie ma magazynu w ogóle — nie ma czego włączać.
            $empty.find('.rx-empty-title').text('Brak przypisanego magazynu');
            $empty.find('.rx-empty-text').text(message
                || 'Nie masz przypisanego magazynu. Skontaktuj się z administratorem.');
        } else {
            $empty.find('.rx-empty-title').text('Magazyn nieaktywny');
            $empty.find('.rx-empty-text').text(name
                ? 'Twój magazyn (' + name + ') jest nieaktywny. Skontaktuj się z administratorem, aby go włączyć.'
                : (message || 'Twój magazyn jest nieaktywny. Skontaktuj się z administratorem.'));
        }
        $paginationTop.empty();
        $paginationBottom.empty();
        $summary.text('Brak danych.');
    }

    // Pusty stan listy z konkretnym CTA (kontrakt §6.4 pkt 15).
    function empty_state() {
        const filtered = (searchTerm !== '') || (selectedComponents.length > 0) || (selectedTypes.length > 0);
        const actions = [];

        if (isAdminScope && currentView === 'magazines') {
            actions.push('<button type="button" class="btn btn-sm btn-primary js-change-magazine">'
                       + '<i class="bi bi-building"></i> Zmień magazyn</button>');
        }
        if (filtered) {
            actions.push('<button type="button" class="btn btn-sm rx-btn-quiet js-clear-filters">'
                       + '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>');
        }

        if (filtered) {
            return empty_html('bi-funnel', '',
                'Brak komponentów dla wybranych filtrów',
                'Zmień kryteria albo wyczyść filtry.',
                actions.join(' '));
        }
        return empty_html('bi-inbox', '',
            'Brak komponentów w tym magazynie',
            'W tym magazynie nie ma jeszcze żadnego komponentu.',
            actions.join(' '));
    }

    function render_scope_chip(res) {
        if (isAdminScope) {
            if (currentView === 'magazines') {
                const name = selected_magazine_name();
                $scopeChip.text(name !== null ? 'Magazyn: ' + name : 'Nie wybrano magazynu');
                return;
            }
            const n = parseInt((res.summary || {}).magazines, 10) || 0;
            $scopeChip.text('Wszystkie magazyny (' + n + ')');
            return;
        }
        const mag = res.scope_magazine || scopeMagazine || {};
        $scopeChip.text('Twój magazyn: ' + (mag.name || '—'));
    }

    function render_stats(summary) {
        const values = {
            magazines: parseInt(summary.magazines, 10) || 0,
            magazines_active: parseInt(summary.magazines_active, 10) || 0
        };
        if (isAdminScope && currentView === 'magazines') {
            // Wartość z serwera (summary.quantity) — bez liczenia po stronie klienta.
            const $qty = stat_value_el('total_qty');
            if ($qty.length) $qty.text(fmt_qty(summary.quantity));
        }
        Object.keys(values).forEach(function (key) {
            const $el = stat_value_el(key);
            if (!$el.length) return;
            const $tile = stat_tile(key);
            $el.text(String(values[key]));
            // Zero na kafelku to informacja, nie alarm — przygaszamy liczbę.
            if ($tile.length) $tile.toggleClass('is-zero', values[key] === 0);
        });
        sync_stat_visibility();
    }

    // Nagłówek listy musi mieć te same klasy komórek co wiersze (kontrakt §5.4),
    // inaczej kolumny się rozjadą.
    function render_list_head() {
        let cells = '';
        if (isAdminScope && currentView === 'components') {
            cells = '<div class="wh-cell wh-cell--name">Komponent</div>'
                  + '<div class="wh-cell wh-cell--main">Magazyny główne</div>'
                  + '<div class="wh-cell wh-cell--ext">Magazyny zewnętrzne</div>'
                  + '<div class="wh-cell wh-cell--total">Suma</div>'
                  + '<div class="wh-cell wh-cell--actions">Akcje</div>';
        } else if (isAdminScope && currentView === 'magazines') {
            const magName = selected_magazine_name();
            const magSub = magName !== null
                ? '<span class="wh-head-mag" title="' + esc(magName) + '">' + esc(magName) + '</span>'
                : '<span class="wh-head-mag is-none">nie wybrano magazynu</span>';
            cells = '<div class="wh-cell wh-cell--name">Komponent</div>'
                  + '<div class="wh-cell wh-cell--magqty">Ilość w magazynie' + magSub + '</div>'
                  + '<div class="wh-cell wh-cell--total">Suma</div>'
                  + '<div class="wh-cell wh-cell--actions">Akcje</div>';
        } else {
            cells = '<div class="wh-cell wh-cell--name">Komponent</div>'
                  + '<div class="wh-cell wh-cell--qty">Ilość</div>'
                  + '<div class="wh-cell wh-cell--actions">Akcje</div>';
        }
        $listHead.html(cells);
        sync_list_modifier();
    }

    function render_rows(rows) {
        if (!rows.length) {
            $listBody.empty();
            show_status(empty_state());
            return;
        }
        $listBody.html(rows.map(row_html).join(''));
        show_list();
    }

    function row_html(row, index) {
        const id = esc(row_key(row));
        const alt = (index % 2 === 1) ? ' wh-row--alt' : '';
        const name = '<div class="wh-name">' + type_badge(row.type) + esc(row.name || '—') + '</div>';
        const desc = '<div class="wh-desc">' + esc(row.description || '') + '</div>';
        let cells = '';

        if (isAdminScope && currentView === 'components') {
            const byType = row.by_type || {};
            const main = (byType['1'] !== undefined) ? byType['1'] : 0;
            const ext = (byType['2'] !== undefined) ? byType['2'] : 0;
            cells = '<div class="wh-cell wh-cell--name">' + name + desc + '</div>'
                  + '<div class="wh-cell wh-cell--main">' + qty_html(main) + '</div>'
                  + '<div class="wh-cell wh-cell--ext">' + qty_html(ext) + '</div>'
                  + '<div class="wh-cell wh-cell--total">' + qty_html(row.total, 'wh-qty--total') + '</div>'
                  + '<div class="wh-cell wh-cell--actions">' + expand_button(row) + '</div>';
        } else if (isAdminScope && currentView === 'magazines') {
            cells = '<div class="wh-cell wh-cell--name">' + name + desc + '</div>'
                  + '<div class="wh-cell wh-cell--magqty">' + qty_html(row.quantity) + '</div>'
                  + '<div class="wh-cell wh-cell--total">' + qty_html(row.total, 'wh-qty--total') + '</div>'
                  + '<div class="wh-cell wh-cell--actions">' + correct_button(row) + '</div>';
        } else {
            cells = '<div class="wh-cell wh-cell--name">' + name + desc + '</div>'
                  + '<div class="wh-cell wh-cell--qty">' + qty_html(row.quantity) + '</div>'
                  + '<div class="wh-cell wh-cell--actions">' + correct_button(row) + '</div>';
        }

        return '<div class="wh-row' + alt + '" data-id="' + id + '">' + cells + '</div>' + detail_row_html(row);
    }

    // Rozwinąć da się każdy wiersz — także komponent bez stanu w żadnym
    // magazynie (w szczególe jest przycisk korekty w dowolnym magazynie).
    function expand_button(row) {
        return '<button type="button" class="btn btn-sm rx-btn-quiet wh-expand" data-id="' + esc(row_key(row)) + '"'
             + ' aria-expanded="false" aria-label="Rozwiń magazyny">'
             + '<i class="bi bi-chevron-down"></i></button>';
    }

    // Wiersz szczegółowy (rozwijany) — lista magazynów danego komponentu
    // z przyciskiem korekty dla każdego z nich (kontrakt §5.3).
    //
    // Każdy magazyn to podwiersz w TEJ SAMEJ siatce co wiersz komponentu:
    // ilość stoi w kolumnie swojego typu (główne / zewnętrzne), więc
    // podwiersze widocznie składają się na liczby wiersza nadrzędnego.
    // Typ magazynu niesie kolumna — osobna plakietka typu jest zbędna.
    function detail_row_html(row) {
        const mags = Array.isArray(row.magazines) ? row.magazines : [];
        if (!isAdminScope || currentView !== 'components') return '';

        const branch = '<i class="bi bi-arrow-return-right wh-mag-branch" aria-hidden="true"></i>';
        const qtyCell = function (area, label, value) {
            if (value === null) return '<div class="wh-mag-cell wh-mag-cell--' + area + '"></div>';
            return '<div class="wh-mag-cell wh-mag-cell--' + area + '">'
                 + '<span class="wh-mag-qlabel">' + esc(label) + ' </span>'
                 + '<span class="wh-mag-qty' + qty_state_class(value) + '">' + esc(fmt_qty(value)) + '</span>'
                 + '</div>';
        };
        const sub = function (cls, magId, nameHtml, main, ext, other, otherLabel, action) {
            const attr = (magId === null) ? '' : ' data-mag="' + esc(magId) + '"';
            return '<div class="wh-mag' + cls + '"' + attr + '>'
                 + '<div class="wh-mag-cell wh-mag-cell--name">' + nameHtml + '</div>'
                 + qtyCell('main', 'Magazyn główny:', main)
                 + qtyCell('ext', 'Magazyn zewnętrzny:', ext)
                 + qtyCell('total', otherLabel, other)
                 + '<div class="wh-mag-cell wh-mag-cell--actions">' + action + '</div>'
                 + '</div>';
        };

        const items = mags.map(function (m) {
            const inactive = (parseInt(m.is_active, 10) === 0);
            const typeId = parseInt(m.type_id, 10);
            const known = (typeId === 1 || typeId === 2);
            // Plakietka „wyłączony" przy nazwie — sygnał, że ten magazyn
            // nie wlicza się do sumy (jest wyłączony w magazine__list).
            const badge = inactive ? '<span class="wh-mag-badge">wyłączony</span>' : '';
            // Typ spoza dwóch kolumn: ilość w kolumnie sumy, typ słownie przy nazwie.
            const typeTag = known ? '' : '<span class="wh-mag-type">' + esc(magazine_type_label(m)) + '</span>';
            const name = branch + '<span class="wh-mag-name">' + esc(m.name || '—') + '</span>' + badge + typeTag;
            const action = '<button type="button" class="btn btn-sm rx-btn-quiet wh-correct" data-id="' + esc(row_key(row)) + '"'
                         + ' data-mag="' + esc(m.id) + '">Korekta</button>';
            return sub(
                inactive ? ' wh-mag--inactive is-inactive' : '',
                m.id,
                name,
                typeId === 1 ? m.quantity : null,
                typeId === 2 ? m.quantity : null,
                known ? null : m.quantity,
                magazine_type_label(m) + ':',
                action
            );
        }).join('');

        const empty = mags.length
            ? ''
            : sub(' wh-mag--note', null, branch + '<span class="wh-mag-empty">Komponent nie ma stanu w żadnym magazynie.</span>',
                null, null, null, '', '');

        // Magazyny spoza listy — tam stan wynosi 0, więc korekta liczy od zera.
        const add = free_magazines(row).length
            ? sub(' wh-mag--add', null,
                '<button type="button" class="btn btn-sm rx-btn-quiet wh-add-mag" data-id="' + esc(row_key(row)) + '">'
                + '<i class="bi bi-plus-lg" aria-hidden="true"></i> Korekta w innym magazynie</button>',
                null, null, null, '', '')
            : '';

        return '<div class="wh-row wh-row--detail" data-id="' + esc(row_key(row)) + '" hidden>'
             + '<div class="wh-detail">' + items + empty + add + '</div>'
             + '</div>';
    }

    // Magazyny, których nie ma w szczególe wiersza (brak stanu albo netto 0).
    function free_magazines(row) {
        const taken = {};
        (Array.isArray(row && row.magazines) ? row.magazines : []).forEach(function (m) {
            taken[String(m.id)] = true;
        });
        return allMagazines.filter(function (m) { return !taken[String(m.id)]; });
    }

    // Przycisk korekty: data-id = komponent, data-mag = magazyn.
    function correct_button(row) {
        const magId = correction_magazine_id(row);
        if (magId === null || magId === undefined || magId === '') return '';
        return '<button type="button" class="btn btn-sm rx-btn-quiet wh-correct" data-id="' + esc(row_key(row)) + '"'
             + ' data-mag="' + esc(magId) + '">Korekta</button>';
    }

    // W zakresie własnym korygować można TYLKO własny magazyn — serwer i tak
    // odrzuci cudzy, ale nie pokazujemy przycisku dla obcego magazynu.
    function correction_magazine_id(row) {
        const mags = Array.isArray(row.magazines) ? row.magazines : [];
        if (!isAdminScope) {
            return scopeMagazine ? scopeMagazine.id : null;
        }
        if (currentView === 'magazines') {
            for (let i = 0; i < mags.length; i++) {
                if (String(mags[i].id) === String(currentMagazine)) return mags[i].id;
            }
            return currentMagazine;
        }
        return mags.length ? mags[0].id : null;
    }

    // =====================================================================
    // Paginacja
    // =====================================================================

    function page_count() {
        return Math.max(1, Math.ceil(totalRows / itemsPerPage));
    }

    function render_pagination(res) {
        if (!totalRows) {
            $paginationTop.empty();
            $paginationBottom.empty();
            return;
        }

        let pages = page_count();
        const serverPages = parseInt(res && res.total_pages, 10);
        if (serverPages > 0) pages = serverPages;

        const first = ((currentPage - 1) * itemsPerPage) + 1;
        const last = Math.min(currentPage * itemsPerPage, totalRows);
        const atStart = (currentPage <= 1);
        const atEnd = (currentPage >= pages);

        function btn(action, icon, title, disabled) {
            return '<button type="button" class="btn rx-btn-quiet pagination-btn" data-action="' + action + '"'
                 + ' title="' + title + '" aria-label="' + title + '"' + (disabled ? ' disabled' : '') + '>'
                 + '<i class="bi ' + icon + '"></i></button>';
        }

        let items = '';
        for (let p = 1; p <= pages; p++) {
            items += '<a class="dropdown-item page-dropdown-item' + (p === currentPage ? ' active' : '')
                   + '" href="#" data-page="' + p + '">Strona ' + p + '</a>';
        }

        // Strona z rozwijanym menu — `dir` to kierunek menu ('dropup' na dole).
        function page_menu(dir) {
            return '<div class="btn-group btn-group-sm' + (dir ? ' ' + dir : '') + '">'
                 + '<button type="button" class="btn rx-btn-quiet dropdown-toggle rx-pager-current" data-toggle="dropdown">'
                 + 'Strona ' + currentPage + ' z ' + pages + '</button>'
                 + '<div class="dropdown-menu dropdown-menu-right rx-pager-menu">' + items + '</div>'
                 + '</div>';
        }

        // Kompaktowy pager u góry (w linijce filtrów) — tylko gdy stron > 1.
        // Wyłącznie klasy rx-* i uchwyty z kontraktu §6.5 (bez klas dx-*).
        if (pages > 1) {
            $paginationTop.html('<div class="btn-group btn-group-sm" role="group" aria-label="Strony (góra)">'
                + btn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart)
                + page_menu('')
                + btn('next', 'bi-chevron-right', 'Następna strona', atEnd)
                + '</div>');
        } else {
            $paginationTop.empty();
        }

        // Pełny pager na dole + opis zakresu.
        // Po „z" liczebnik odmienia się jak w referencji (dopełniacz):
        // 1 komponentu / 2 komponentów / 5 komponentów.
        let html = '<div class="rx-pager">'
                 + '<div class="rx-pager-info">Wyświetlanie <strong>' + first + '–' + last + '</strong> z <strong>'
                 + totalRows + '</strong> ' + plural(totalRows, 'komponentu', 'komponentów', 'komponentów') + '</div>';
        if (pages > 1) {
            html += '<div class="btn-group btn-group-sm rx-pager-nav" role="group" aria-label="Strony (dół)">'
                  + btn('first', 'bi-chevron-double-left', 'Pierwsza strona', atStart)
                  + btn('prev', 'bi-chevron-left', 'Poprzednia strona', atStart)
                  + page_menu('dropup')
                  + btn('next', 'bi-chevron-right', 'Następna strona', atEnd)
                  + btn('last', 'bi-chevron-double-right', 'Ostatnia strona', atEnd)
                  + '</div>';
        }
        html += '</div>';
        $paginationBottom.html(html);
    }

    function go_to_page(page, fromBottom) {
        const pages = page_count();
        const next = Math.min(Math.max(1, page), pages);
        if (next === currentPage) return;
        currentPage = next;
        load_table();
        if (fromBottom) {
            // Z dołu listy wracamy do paska narzędzi, żeby operator
            // od razu widział filtry i pasek wyników.
            const $toolbar = $('#warehouseView .wh-toolbar, #warehouseView .rx-toolbar').first();
            if (!$toolbar.length) return;
            const top = $toolbar.offset().top - 16;
            if ($(window).scrollTop() > top) $('html, body').animate({ scrollTop: top }, 200);
        }
    }

    // =====================================================================
    // Korekta
    // =====================================================================

    function find_row(key) {
        const wanted = String(key);
        for (let i = 0; i < currentRows.length; i++) {
            if (row_key(currentRows[i]) === wanted) return currentRows[i];
        }
        return null;
    }

    function find_magazine(row, magId) {
        if (!row) return null;
        const list = Array.isArray(row.magazines) ? row.magazines : [];
        const key = String(magId);
        for (let i = 0; i < list.length; i++) {
            if (String(list[i].id) === key) return list[i];
        }
        return null;
    }

    function open_correct_modal($btn) {
        const magId = $btn.attr('data-mag');
        const row = find_row($btn.attr('data-id'));
        if (!row) return;
        const mag = find_magazine(row, magId);

        $correctTitle.html('Korekta: ' + type_badge(row.type) + esc(row.name || 'komponent'));

        // Wartość poprzednia to obecny stan magazynu — różnica liczona
        // jest dopiero przy zapisie.
        //
        // W zakresie własnym wiersz nie musi nieść listy magazynów: jedynym
        // magazynem jest magazyn użytkownika, a jego stan to `row.quantity`.
        // Bez tego fallbacku korekta otworzyłaby się z zerem i zapisałaby
        // różnicę liczoną od zera zamiast od faktycznego stanu.
        const magList = row && Array.isArray(row.magazines) ? row.magazines : [];
        const hasMagList = magList.length > 0;
        const previous = (mag && mag.quantity !== undefined && mag.quantity !== null)
            ? mag.quantity
            : (hasMagList
                ? 0
                : (row && row.quantity !== undefined && row.quantity !== null ? row.quantity : 0));
        const magName = (mag && mag.name)
            ? mag.name
            : (scopeMagazine && scopeMagazine.name ? scopeMagazine.name : 'Magazyn');

        $correctBody.html(
            '<p class="wh-correct-hint">Podaj nową ilość — zapisujemy różnicę.</p>'
          + '<div class="wh-correct-row">'
          + '<span class="wh-correct-name">' + esc(magName) + '</span>'
          + '<input type="number" class="form-control form-control-sm wh-correct-input"'
          + ' data-mag="' + esc(magId) + '"'
          + ' data-previous="' + esc(previous) + '"'
          + ' value="' + esc(previous) + '" step="any">'
          + '</div>');

        correctionContext = {
            deviceId: row.id,
            magazineId: magId,
            type: row.type,
            pickMagazine: false
        };
        $correctModal.modal('show');
    }

    // Korekta w magazynie, w którym komponent nie ma stanu: operator wybiera
    // magazyn i wpisuje ilość. Stan wyjściowy to 0, więc różnica = ilość.
    function open_add_modal($btn) {
        const row = find_row($btn.attr('data-id'));
        if (!row) return;
        const free = free_magazines(row);
        if (!free.length) return;

        $correctTitle.html('Korekta: ' + type_badge(row.type) + esc(row.name || 'komponent'));

        const order = [];
        const groups = {};
        free.forEach(function (m) {
            const label = magazine_type_label(m);
            if (!groups[label]) {
                groups[label] = [];
                order.push(label);
            }
            groups[label].push(m);
        });
        const options = order.map(function (label) {
            return '<optgroup label="' + esc(label) + '">'
                 + groups[label].map(function (m) {
                       const inactive = (parseInt(m.is_active, 10) === 0);
                       return '<option value="' + esc(m.id) + '"' + (inactive ? ' class="wh-mag--inactive"' : '') + '>'
                            + esc((m.name || '—') + (inactive ? ' (wyłączony)' : '')) + '</option>';
                   }).join('')
                 + '</optgroup>';
        }).join('');

        $correctBody.html(
            '<p class="wh-correct-hint">Na liście są magazyny, w których komponent ma obecnie stan 0. Wybierz magazyn i podaj ilość.</p>'
          + '<div class="wh-correct-field" id="whAddMagCell">'
          + '<label class="wh-correct-label" for="whAddMag">Magazyn</label>'
          + '<select id="whAddMag" class="form-control form-control-sm wh-add-mag-select"'
          + ' data-live-search="true" data-style="rx-picker-btn" data-title="Wybierz magazyn"'
          + ' data-width="100%" data-container="#whAddMagCell">'
          + options + '</select>'
          + '</div>'
          + '<div class="wh-correct-field">'
          + '<label class="wh-correct-label" for="whAddQty">Nowa ilość</label>'
          + '<input type="number" id="whAddQty" class="form-control form-control-sm wh-correct-input"'
          + ' data-previous="0" value="" step="any" placeholder="0">'
          + '</div>');

        const $select = $('#whAddMag');
        $select.val('');
        if (has_selectpicker()) {
            try { $select.selectpicker(); } catch (e) { /* zostaje natywny select */ }
        }

        correctionContext = {
            deviceId: row.id,
            magazineId: null,
            type: row.type,
            pickMagazine: true
        };
        $correctModal.modal('show');
    }

    function save_correction() {
        const ctx = correctionContext;
        if (!ctx) return;

        const $input = $correctBody.find('.wh-correct-input').first();
        if (!$input.length) return;

        const previous = parseFloat($input.attr('data-previous'));
        const value = parseFloat(String($input.val() || '').replace(',', '.'));
        if (!isFinite(value)) {
            set_alert('Podaj poprawną ilość (liczbę).', 'danger');
            return;
        }
        const base = isFinite(previous) ? previous : 0;
        const difference = value - base;

        let magazineId = ctx.magazineId;
        if (ctx.pickMagazine) {
            magazineId = $correctBody.find('#whAddMag').val();
            if (magazineId === null || magazineId === undefined || magazineId === '') {
                set_alert('Wybierz magazyn.', 'danger');
                return;
            }
            if (difference === 0) {
                set_alert('Podaj ilość różną od zera.', 'danger');
                return;
            }
        }

        const $btn = $('#whCorrectSave');
        $btn.prop('disabled', true);

        $.ajax({
            type: 'POST',
            url: CORRECT_ENDPOINT,
            dataType: 'json',
            data: {
                type: ctx.type,
                device_id: ctx.deviceId,
                magazine_id: magazineId,
                difference: difference
            }
        })
        .done(function (r) {
            if (r && r.success) {
                $correctModal.modal('hide');
                correctionContext = null;
                set_alert('Korekta zapisana.', 'success');
                load_table();
                return;
            }
            // Błąd walidacji — modal ZOSTAJE otwarty, żeby operator
            // poprawił dane bez wpisywania ich od nowa.
            set_alert((r && r.error) || 'Nie udało się zapisać korekty.', 'danger');
        })
        .fail(function (xhr, status) {
            set_alert(xhr.responseJSON?.error ?? status, 'danger');
        })
        .always(function () {
            $btn.prop('disabled', false);
        });
    }

    // =====================================================================
    // Podsumowanie listy
    // =====================================================================

    function render_summary() {
        const parts = [];
        parts.push('<strong>' + totalRows + '</strong> '
                 + plural(totalRows, 'komponent', 'komponenty', 'komponentów'));
        if (searchTerm !== '') parts.push('szukano: „' + esc(searchTerm) + '”');
        if (selectedComponents.length) {
            parts.push('wybranych komponentów: <strong>' + selectedComponents.length + '</strong>');
        }
        const magName = selected_magazine_name();
        if (isAdminScope && currentView === 'magazines' && magName !== null) {
            parts.push('magazyn: ' + esc(magName));
        }
        $summary.html(parts.join(' · '));
    }

    // =====================================================================
    // Zdarzenia
    // =====================================================================

    // Kafelki typów — każdy przełącza swój typ (kilka naraz). Zaznaczenie
    // wszystkich czterech znaczy znowu „wszystkie typy", więc wracamy do
    // pustego wyboru (pusty wybór = brak filtra). Wybór komponentów
    // z ukrytych typów wypada z multiselecta.
    $('#whTypeCards').on('click', '[data-type]', function () {
        const type = $(this).attr('data-type');
        if (DEVICE_TYPES.indexOf(type) === -1) return;
        const at = selectedTypes.indexOf(type);
        if (at === -1) selectedTypes.push(type);
        else selectedTypes.splice(at, 1);
        selectedTypes = DEVICE_TYPES.filter(function (t) { return selectedTypes.indexOf(t) !== -1; });
        if (selectedTypes.length === DEVICE_TYPES.length) selectedTypes = [];
        currentPage = 1;
        sync_type_cards();
        rebuild_component_options();
        load_table();
    });

    // „Wyczyść filtr" — wraca do stanu bez filtra typu (widać wszystkie typy).
    $typeClear.on('click', function () {
        if (!selectedTypes.length) return;
        selectedTypes = [];
        currentPage = 1;
        sync_type_cards();
        rebuild_component_options();
        load_table();
    });

    // Wyszukiwarka — zwłoka, żeby nie odpytywać serwera po każdym znaku.
    $search.on('input', function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
            searchTerm = String($search.val() || '').trim();
            currentPage = 1;
            load_table();
        }, DEBOUNCE_MS);
    });

    // Enter przerywa oczekiwanie i wczytuje od razu.
    $search.on('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        clearTimeout(searchTimer);
        searchTerm = String($search.val() || '').trim();
        currentPage = 1;
        load_table();
    });

    // Wybór komponentów — pełna selekcja leci do endpointu (także
    // komponenty spoza bieżącej strony — endpoint sam wycina zakres).
    $components.on('change', function () {
        selectedComponents = read_selection();
        currentPage = 1;
        load_table();
    });

    $magazine.on('change', function () {
        // Picker jest jedynym przełącznikiem trybu: wybrany magazyn → lista
        // ilości z tego magazynu, „Wszystkie magazyny" (pusta wartość) →
        // wszystkie magazyny. Zmiana zawsze wraca na stronę 1.
        const picked = $(this).val();
        currentMagazine = (picked === null || picked === undefined || picked === '') ? null : picked;
        sync_view();
        sync_stat_visibility();
        currentPage = 1;
        load_table();
    });

    // Przycisk obok pickera: czyści wybór → wszystkie magazyny.
    $('#whMagazineClear').on('click', function () {
        if (!has_magazine()) return;
        currentMagazine = null;
        sync_magazine_picker('');
        sync_view();
        sync_stat_visibility();
        currentPage = 1;
        load_table();
        // Przycisk właśnie się ukrył — fokus wraca na picker.
        $magazine.next('.bootstrap-select').find('.dropdown-toggle').trigger('focus');
    });

    $sort.on('change', function () {
        const parsed = parse_sort($(this).val());
        sortKey = parsed.sort;
        sortDir = parsed.dir;
        currentPage = 1;
        load_table();
    });

    $itemsPerPageSel.on('change', function () {
        const n = parseInt($(this).val(), 10);
        itemsPerPage = (n > 0) ? n : ITEMS_PER_PAGE_DEFAULT;
        currentPage = 1;
        load_table();
    });

    // Odświeżenie — bez resetu strony.
    $refresh.on('click', function () {
        load_table();
    });

    // Paginacja (oba pagerki mają te same klasy przycisków).
    $(document).on('click', '#warehouseView .pagination-btn', function () {
        const action = $(this).attr('data-action');
        const fromBottom = ($(this).closest('#whPaginationBottom').length > 0);
        if (action === 'first') go_to_page(1, fromBottom);
        else if (action === 'prev') go_to_page(currentPage - 1, fromBottom);
        else if (action === 'next') go_to_page(currentPage + 1, fromBottom);
        else if (action === 'last') go_to_page(page_count(), fromBottom);
    });

    $(document).on('click', '#warehouseView .page-dropdown-item', function (e) {
        e.preventDefault();
        go_to_page(parseInt($(this).attr('data-page'), 10) || 1,
            ($(this).closest('#whPaginationBottom').length > 0));
    });

    // Rozwinięcie wiersza — pokazujemy wiersz szczegółowy o tym samym data-id.
    $(document).on('click', '#warehouseView .wh-expand', function () {
        const $btn = $(this);
        const id = String($btn.attr('data-id'));
        const $detail = $listBody.find('.wh-row--detail').filter(function () {
            return String($(this).attr('data-id')) === id;
        });
        if (!$detail.length) return;
        const open = ($btn.attr('aria-expanded') === 'true');
        $btn.attr('aria-expanded', open ? 'false' : 'true').toggleClass('is-open', !open);
        $detail.prop('hidden', open).toggleClass('is-open', !open);
        // Wiersz główny też dostaje is-open — podświetlenie otwartego wiersza.
        $btn.closest('.wh-row').toggleClass('is-open', !open);
    });

    // Korekta — otwiera modal z jednym polem na magazyn.
    $(document).on('click', '#warehouseView .wh-correct', function () {
        open_correct_modal($(this));
    });

    $(document).on('click', '#warehouseView .wh-add-mag', function () {
        open_add_modal($(this));
    });

    // Fokus od razu na pierwszym polu — magazyn w trybie wyboru, ilość w zwykłej korekcie.
    $correctModal.on('shown.bs.modal', function () {
        const $picker = $correctBody.find('#whAddMag').next('.dropdown-toggle');
        if ($picker.length) { $picker.trigger('focus'); return; }
        $correctBody.find('#whAddMag, .wh-correct-input').first().trigger('focus');
    });

    $('#whCorrectSave').on('click', function () {
        save_correction();
    });

    // Akcje stanów pustych.
    $(document).on('click', '#warehouseView .js-clear-filters', function () {
        clear_filters();
    });

    $(document).on('click', '#warehouseView .js-change-magazine', function () {
        const $picker = $magazine.next('.bootstrap-select');
        if ($picker.length) {
            $picker.find('.dropdown-toggle').trigger('click');
            return;
        }
        $magazine.trigger('focus');
    });

    $(document).on('click', '#warehouseView .js-retry', function () {
        load_table();
    });

    // Zmiana trybu widoku (wspólny pasek) — zakres liczy serwer, ale UI
    // dopasowujemy natychmiast, żeby zwykły użytkownik nie widział
    // kontrolek administratora.
    $(document).on('viewmode:change', function (e) {
        const mode = (e.detail && e.detail.mode) || 'normal';
        apply_mode_to_ui(mode);
        currentPage = 1;
        load_table();
    });

    function clear_filters() {
        searchTerm = '';
        $search.val('');
        selectedComponents = [];
        set_picker($components, []);
        if (selectedTypes.length) {
            selectedTypes = [];
            sync_type_cards();
            rebuild_component_options();
        }
        currentPage = 1;
        load_table();
    }

    // =====================================================================
    // Start
    // =====================================================================

    // Stan początkowy bierzemy z DOM (warstwa PHP renderuje pierwsze
    // wartości filtrów).
    function init_from_dom() {
        const perPage = parseInt($itemsPerPageSel.val(), 10);
        if (perPage > 0) itemsPerPage = perPage;

        const sort = parse_sort($sort.val());
        sortKey = sort.sort;
        sortDir = sort.dir;

        // Magazyn NIE jest brany z selecta ani z domyślnego z serwera:
        // dopóki użytkownik sam go nie wybierze, currentMagazine = null
        // i lista pokazuje wszystkie magazyny.
        currentMagazine = null;

        searchTerm = String($search.val() || '').trim();
    }

    init_from_dom();
    sync_type_cards();
    ensure_picker($components);
    ensure_picker($magazine);
    rebuild_component_options();
    // Magazyn użytkownika z bootstrapu — znamy go, zanim przyjdzie
    // pierwsza odpowiedź (potrzebny do przycisku korekty).
    const boot = bootstrap_data();
    if (boot.ownMagazine) scopeMagazine = boot.ownMagazine;
    apply_scope_ui(initial_scope());
    // Przeglądarka sama zaznacza pierwszą opcję selecta bez `selected` —
    // zdejmujemy to od razu, żeby picker nie błysnął pierwszym magazynem
    // (brak wyboru = podpis „Wszystkie magazyny").
    if (isAdminScope) sync_magazine_picker('');
    $empty.addClass('d-none');
    load_table();
});

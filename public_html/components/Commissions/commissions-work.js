/**
 * commissions-work.js
 *
 * Zakładka „Do wykonania" (/commissions) — wszystkie otwarte zlecenia
 * (aktywne + ukończone) jako wiersze URZĄDZEŃ (urządzenie + wersja BOM),
 * rozwijane do wierszy zleceń. W trybie administratora wiersze urządzeń
 * leżą pod nagłówkami zleceniobiorców; w trybie normalnym — płaska lista,
 * bez nazwisk.
 *
 * WSZYSTKIE filtry (poza wersją) są po stronie SERWERA: każda ich zmiana to
 * nowe zapytanie do get-commissions.php z `device_types[]`, `devices[]`,
 * `receivers[]`, `priorities[]` i `search_words[]`, a liczniki kafelków typów
 * biorą się z `type_counts` z odpowiedzi (wszystkie filtry poza device_types)
 * — dokładnie tak samo jak w zakładce „Historia".
 *
 * Listy opcji pickerów (urządzenia / odbiorcy / priorytety) NIE powstają z
 * przefiltrowanych kart, tylko z `device_options` / `receiver_options` /
 * `priority_options` z odpowiedzi — serwer liczy je ze wszystkimi filtrami
 * poza własnym wymiarem. Inaczej wybór jednej pozycji wykasowałby z listy
 * wszystkie pozostałe i operator nie mógłby poszerzyć wyboru.
 *
 * Wersja (wariant BOM) zostaje po stronie klienta: łączy laminat i wersję w
 * jedną etykietę („Laminat FR4 · Wersja B"), a endpoint filtruje `version`
 * i `laminate_id` osobno — nie ma tu czystego odpowiednika.
 *
 * Wspólne pomocnicze kafelków i wyboru komponentów
 * (commissionsBuildDeviceOptions, commissionsToggleType, …) są w
 * commissions-view-renderer.js, wczytywanym wcześniej.
 *
 * Publiczne API: window.CommissionsWork = { activate, reload, isLoaded }
 *
 * Zależności: jQuery, bootstrap-select, COMPONENTS_PATH, setAlert (header.js).
 * Funkcje czyste (grupowanie, filtry, plural, wariant) są w CommissionsWork._pure
 * — bez dostępu do DOM.
 */
(function (root) {
    'use strict';

    // =====================================================================
    // Funkcje czyste
    // =====================================================================

    function plural(n, one, few, many) {
        const a = Math.abs(n);
        if (a === 1) return one;
        const l = a % 10;
        const l2 = a % 100;
        if (l >= 2 && l <= 4 && (l2 < 12 || l2 > 14)) return few;
        return many;
    }

    function escapeHtml(value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // Małe litery, bez znaków diakrytycznych (ł nie rozkłada się w NFD).
    function norm(value) {
        return String(value === null || value === undefined ? '' : value)
            .toLowerCase()
            .replace(/ł/g, 'l')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    }

    function num(value) {
        const n = parseFloat(value);
        return isNaN(n) ? 0 : n;
    }

    // 19494 → „19 494" (spacja nierozdzielająca; pl-PL nie grupuje 4 cyfr).
    function formatNumber(value) {
        const n = Math.round(num(value) * 100) / 100;
        const neg = n < 0;
        const parts = String(Math.abs(n)).split('.');
        const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
        return (neg ? '-' : '') + int + (parts[1] ? ',' + parts[1] : '');
    }

    function commissionCountLabel(n) {
        return n + ' ' + plural(n, 'zlecenie', 'zlecenia', 'zleceń');
    }

    function deviceCountLabel(n) {
        return n + ' ' + plural(n, 'urządzenie', 'urządzenia', 'urządzeń');
    }

    function stripTags(html) {
        const s = String(html === null || html === undefined ? '' : html);
        if (typeof root.$ === 'function' && root.document) {
            return root.$('<div>').html(s.replace(/<br\s*\/?>/gi, ' ')).text();
        }
        return s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
    }

    /**
     * „ Wersja: <b>A</b>" → „Wersja A";
     * „Laminat: FR4 Wersja: <b>B</b>" → „Laminat FR4 · Wersja B".
     */
    function variantText(html) {
        let s = stripTags(html).replace(/\s+/g, ' ').trim();
        if (s === '') return '';
        s = s.replace(/(Laminat|Wersja)\s*:\s*/gi, '$1 ');
        s = s.replace(/\s+(?=Wersja\b)/g, ' · ').replace(/^\s*·\s*/, '');
        return s.replace(/\s+/g, ' ').trim();
    }

    function splitIds(value) {
        return String(value === null || value === undefined ? '' : value)
            .split(',').map(function (v) { return v.trim(); })
            .filter(function (v) { return v !== ''; });
    }

    /**
     * Dodaje do karty pola pomocnicze: _variant, _hay, _id, _recv (tablica id).
     *
     * Numer zlecenia NIE jest w _hay: inaczej pojedyncza cyfra z wyszukiwania
     * („4 portowy") trafiałaby w każde zlecenie, którego numer ją zawiera
     * (#284, #254…). Numer pasuje tylko jako całe słowo: „292" albo „#292".
     */
    function prepareCard(card) {
        const variant = variantText(card.deviceLaminateAndVersion);
        card._variant = variant;
        card._recv = splitIds(card.receivers);
        card._id = card.id === undefined || card.id === null ? '' : String(card.id);
        card._hay = norm(
            (card.deviceName || '') + ' ' + (card.deviceDescription || '') + ' ' + variant
        );
        return card;
    }

    function wordMatches(card, word) {
        if (card._hay.indexOf(word) !== -1) return true;
        return card._id !== '' && (word === card._id || word === '#' + card._id);
    }

    // Klucz urządzenia „typ:id" — ten sam format co wartości wyboru komponentów.
    function deviceKey(card) {
        return String(card.deviceType) + ':' + String(card.deviceId === undefined ? '' : card.deviceId);
    }

    /**
     * filters: { words: [norm...], types: ['sku',...] ([] = wszystkie),
     *            devices: ['tht:42',...], variant: '' | 'Wersja A',
     *            receivers: ['12',...], priorities: ['critical',...] }
     */
    function matchCard(card, filters) {
        if (filters.types && filters.types.length
            && filters.types.indexOf(String(card.deviceType)) === -1) {
            return false;
        }
        if (filters.devices && filters.devices.length
            && filters.devices.indexOf(deviceKey(card)) === -1) {
            return false;
        }
        if (filters.variant && String(card._variant || '') !== filters.variant) {
            return false;
        }
        if (filters.priorities && filters.priorities.length
            && filters.priorities.indexOf(String(card.priority)) === -1) {
            return false;
        }
        if (filters.receivers && filters.receivers.length) {
            const ids = card._recv || splitIds(card.receivers);
            let hit = false;
            for (let i = 0; i < ids.length; i++) {
                if (filters.receivers.indexOf(ids[i]) !== -1) { hit = true; break; }
            }
            if (!hit) return false;
        }
        if (filters.words && filters.words.length) {
            for (let j = 0; j < filters.words.length; j++) {
                if (!wordMatches(card, filters.words[j])) return false;
            }
        }
        return true;
    }

    function filterCards(cards, filters) {
        return cards.filter(function (card) { return matchCard(card, filters); });
    }

    /**
     * Liczniki kafelków typów liczone po stronie klienta (zlecenia pasujące do
     * WSZYSTKICH filtrów poza typem). Zostaje jako pomocnicza dla testów —
     * lista i liczniki kafelków pochodzą teraz z serwera (`type_counts`).
     */
    function countTypes(cards, filters) {
        const loose = Object.assign({}, filters, { types: [] });
        const counts = { sku: 0, tht: 0, smd: 0 };
        cards.forEach(function (card) {
            const t = String(card.deviceType);
            if (counts[t] === undefined) return;
            if (matchCard(card, loose)) counts[t]++;
        });
        return counts;
    }

    function searchWords(text) {
        const t = norm(text).trim();
        return t === '' ? [] : t.split(/\s+/);
    }

    /**
     * Surowe słowa wyszukiwarki (bez normalizacji) — te wysyłamy do serwera
     * jako `search_words[]`. Serwer robi LIKE na nazwie / opisie urządzenia,
     * wersji BOM i nazwie laminatu, więc normalizacja (obcinanie znaków
     * diakrytycznych) tylko by przeszkadzała.
     */
    function searchWordsRaw(text) {
        const t = String(text === null || text === undefined ? '' : text).trim();
        return t === '' ? [] : t.split(/\s+/);
    }

    /**
     * Grupuje karty w wiersze urządzeń (urządzenie + BOM), w kolejności
     * pierwszego wystąpienia.
     */
    function groupDevices(cards, prefix) {
        const order = [];
        const map = Object.create(null);

        cards.forEach(function (card) {
            const base = String(card.deviceType) + ':' + String(card.deviceBomId);
            const key = (prefix ? prefix + '|' : '') + base;
            let g = map[key];
            if (!g) {
                g = {
                    groupKey: key,
                    deviceType: String(card.deviceType),
                    deviceBomId: card.deviceBomId,
                    deviceName: card.deviceName,
                    deviceDescription: card.deviceDescription,
                    deviceVariant: card._variant || '',
                    color: card.color,
                    count: 0,
                    qtyOutstanding: 0,
                    qtyOrdered: 0,
                    qtyProduced: 0,
                    items: []
                };
                map[key] = g;
                order.push(g);
            }
            g.count++;
            g.qtyOutstanding += num(card.qtyOutstanding);
            g.qtyOrdered += num(card.quantity);
            g.qtyProduced += num(card.quantityProduced);
            g.items.push(card);
        });

        return order;
    }

    /**
     * Zwraca [{ key, name, count, qtyOutstanding, devices: [...] }].
     * Nie-admin: jeden blok bez nazwy (key '', name '').
     */
    function groupAll(cards, isAdmin) {
        if (!isAdmin) {
            return [{
                key: '', name: '', count: cards.length,
                qtyOutstanding: cards.reduce(function (s, c) { return s + num(c.qtyOutstanding); }, 0),
                devices: groupDevices(cards, '')
            }];
        }

        const order = [];
        const map = Object.create(null);

        cards.forEach(function (card) {
            const key = String(card.receivers === null || card.receivers === undefined ? '' : card.receivers);
            if (!map[key]) {
                const name = String(card.receiversName || '').trim() || 'Bez odbiorcy';
                map[key] = { key: key, name: name, cards: [] };
                order.push(map[key]);
            }
            map[key].cards.push(card);
        });

        return order.map(function (r) {
            return {
                key: r.key,
                name: r.name,
                count: r.cards.length,
                qtyOutstanding: r.cards.reduce(function (s, c) { return s + num(c.qtyOutstanding); }, 0),
                devices: groupDevices(r.cards, r.key)
            };
        });
    }

    function buildSummary(shown, total, deviceRows, qty, filtered, truncated, limit) {
        const tail = deviceCountLabel(deviceRows) + ' · ' + formatNumber(qty) + ' szt. do wykonania';
        let text;
        if (filtered) {
            text = 'Pokazano ' + shown + ' z ' + total + ' ' + plural(total, 'zlecenia', 'zleceń', 'zleceń')
                + ' · ' + tail;
        } else {
            text = commissionCountLabel(total) + ' · ' + tail;
        }
        if (truncated) text += ' · pokazano pierwsze ' + limit;
        return text;
    }

    const pure = {
        plural: plural, escapeHtml: escapeHtml, norm: norm, formatNumber: formatNumber,
        variantText: variantText, prepareCard: prepareCard, matchCard: matchCard,
        filterCards: filterCards, countTypes: countTypes, deviceKey: deviceKey,
        searchWords: searchWords, searchWordsRaw: searchWordsRaw,
        groupDevices: groupDevices,
        groupAll: groupAll, buildSummary: buildSummary,
        commissionCountLabel: commissionCountLabel, deviceCountLabel: deviceCountLabel
    };

    // Node (harness testowy) — bez DOM.
    if (typeof module !== 'undefined' && module.exports && typeof root.$ !== 'function') {
        module.exports = { _pure: pure };
        return;
    }

    // =====================================================================
    // Warstwa DOM
    // =====================================================================

    const $ = root.$;
    const LIMIT = 500;
    const TYPE_LABELS = { sku: 'SKU', tht: 'THT', smd: 'SMD' };

    const state = {
        cards: [],
        loaded: false,
        loading: false,
        failed: false,
        seq: 0,
        // Zmiana filtra w trakcie ładowania — dociągniemy listę po
        // zakończeniu bieżącego zapytania (nic nie ginie).
        pending: false,
        // Tryb widoku: 'admin' (wiersze pod nagłówkami odbiorców) |
        // 'normal' (płaska lista, bez nazwisk odbiorców).
        mode: 'normal',
        hasNextPage: false,
        // Liczba zleceń pasujących do WSZYSTKICH filtrów serwerowych (przed
        // filtrem wersji, który jest po stronie klienta) — z `totalCount`.
        totalCount: 0,
        // Typy wybrane na kafelkach ([] = wszystkie) — wysyłane do serwera.
        types: [],
        // type_counts z ostatniej odpowiedzi (liczniki kafelków typów).
        typeCounts: null,
        // Listy opcji z ostatniej odpowiedzi (null = jeszcze nic nie wczytano).
        // Liczy je SERWER ze wszystkimi filtrami poza własnym wymiarem.
        deviceOptions: null,
        receiverOptions: null,
        priorityOptions: null,
        // Urządzenie, dla którego zbudowano wybór wersji („typ:id" albo '').
        variantDevice: '',
        openKeys: Object.create(null),
        searchTimer: null,
        templates: Object.create(null),
        bound: false
    };

    function templateParts(name) {
        if (state.templates[name]) return state.templates[name];
        const $tpl = $('script[data-template="' + name + '"]');
        state.templates[name] = $tpl.length ? $tpl.text().split(/\$\{(.+?)\}/g) : [];
        return state.templates[name];
    }

    function renderTemplate(name, data) {
        const parts = templateParts(name);
        if (!parts.length) return '';
        return parts.map(function (token, i) {
            if (i % 2 === 0) return token;
            return escapeHtml(data[token.trim()]);
        }).join('');
    }

    function readDevices() {
        const raw = $('#workComponents').val();
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        return list.map(String).filter(function (v) { return /^(sku|tht|smd):\d+$/.test(v); });
    }

    function readReceivers() {
        const $sel = $('#workReceiver');
        if (!$sel.length) return [];
        const raw = $sel.val();
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        return list.map(String).filter(function (v) { return /^\d+$/.test(v); });
    }

    function readPriorities() {
        const raw = $('#workPriority').val();
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        return list.map(String);
    }

    function readVariant() {
        if ($('#workVersionCell').hasClass('d-none')) return '';
        return String($('#workVersion').val() || '');
    }

    function readSearch() {
        return String($('#workSearch').val() || '');
    }

    /**
     * Czy operator ustawił jakikolwiek filtr? (od tego zależy widoczność
     * przycisku „Wyczyść filtry" i treść podsumowania)
     */
    function isFiltered() {
        return readSearch().trim() !== ''
            || state.types.length > 0
            || readDevices().length > 0
            || readVariant() !== ''
            || readReceivers().length > 0
            || readPriorities().length > 0;
    }

    function refreshPicker($el) {
        if (!$el.length || typeof $.fn.selectpicker !== 'function') return;
        try { $el.selectpicker('refresh'); } catch (err) { /* brak pickera */ }
    }

    // ---- Kafelki typów, wybór komponentów, wersja -------------------------

    /**
     * Wybór komponentów: tylko typy z kafelków i tylko urządzenia, które
     * mają otwarte zlecenia w BIEŻĄCYM kontekście filtrów.
     *
     * Listę dopuszczonych urządzeń (`allowed`) bierzemy z `device_options`
     * z odpowiedzi serwera — liczonej ze wszystkimi filtrami POZA `devices[]`.
     * Gdybyśmy brali ją z przefiltrowanych kart, wybór jednego urządzenia
     * wykasowałby z listy wszystkie pozostałe i operator nie mógłby już
     * poszerzyć wyboru.
     * Budowa opcji: commissionsBuildDeviceOptions (commissions-view-renderer.js).
     */
    function rebuildComponents() {
        const select = root.document.getElementById('workComponents');
        if (!select || typeof root.commissionsBuildDeviceOptions !== 'function') return;

        let allowed = null;
        if (Array.isArray(state.deviceOptions)) {
            allowed = Object.create(null);
            state.deviceOptions.forEach(function (key) { allowed[String(key)] = true; });
        }

        root.commissionsBuildDeviceOptions(select, state.types, readDevices(), allowed);
        refreshPicker($('#workComponents'));
        rebuildVariantCell();
    }

    /**
     * Wersja (wariant BOM) — tylko przy JEDNYM wybranym urządzeniu i tylko,
     * gdy jego otwarte zlecenia mają co najmniej dwa warianty. Inaczej pole
     * jest ukryte (nigdy puste i zablokowane).
     *
     * Wersja jest jedynym filtrem po stronie klienta, więc karty w `state.cards`
     * NIGDY nie są przefiltrowane wersją — lista wariantów zawsze obejmuje
     * cały kontekst. Wybrany wariant zachowujemy, o ile nadal istnieje.
     */
    function rebuildVariantCell() {
        const devices = readDevices();
        const key = devices.length === 1 ? devices[0] : '';
        const previous = String($('#workVersion').val() || '');
        if (key === state.variantDevice) return;
        state.variantDevice = key;

        const $sel = $('#workVersion');
        $sel.empty();

        const variants = [];
        if (key !== '') {
            state.cards.forEach(function (card) {
                if (deviceKey(card) !== key) return;
                const v = String(card._variant || '');
                if (v !== '' && variants.indexOf(v) === -1) variants.push(v);
            });
        }

        const show = variants.length >= 2;
        if (show) {
            $sel.append($('<option>', { value: '', text: 'Wszystkie wersje' }));
            variants.sort(function (a, b) { return a.localeCompare(b, 'pl'); }).forEach(function (v) {
                $sel.append($('<option>', { value: v, text: v }));
            });
        }
        $sel.val(show && variants.indexOf(previous) !== -1 ? previous : '');
        $('#workVersionCell').toggleClass('d-none', !show);
        refreshPicker($sel);
    }

    function renderTypeCards() {
        const $cards = $('#workTypeCards');
        if (typeof root.commissionsSyncTypeCards === 'function') {
            root.commissionsSyncTypeCards($cards, state.types);
        }
        if (typeof root.commissionsRenderTypeCounts === 'function') {
            // Liczniki liczy SERWER (type_counts = wszystkie filtry poza
            // device_types), tak samo jak w zakładce „Historia".
            root.commissionsRenderTypeCounts($cards, state.loaded ? state.typeCounts : null);
        }
    }

    function emptyHtml(icon, tone, title, text, actions) {
        return '<div class="rx-empty">'
            + '<div class="rx-empty-icon' + (tone ? ' rx-empty-icon--' + tone : '') + '">'
            + '<i class="bi ' + icon + '"></i></div>'
            + '<div class="rx-empty-title">' + title + '</div>'
            + (text ? '<div class="rx-empty-text">' + text + '</div>' : '')
            + (actions ? '<div class="d-flex justify-content-center mt-2">' + actions + '</div>' : '')
            + '</div>';
    }

    function showStatus(html) {
        $('#workList').addClass('d-none').empty();
        $('#workStatus').removeClass('d-none').html(html);
    }

    function showList() {
        $('#workStatus').addClass('d-none').empty();
        $('#workList').removeClass('d-none');
    }

    /**
     * Lista odbiorców z `receiver_options` (serwer liczy ją ze wszystkimi
     * filtrami poza `receivers[]`), a NIE z przefiltrowanych kart — inaczej
     * wybór jednego odbiorcy wykasowałby pozostałych z listy.
     */
    function populateReceivers() {
        const $sel = $('#workReceiver');
        if (!$sel.length) return;

        // Filtr odbiorcy istnieje tylko w trybie administratora.
        if (state.mode !== 'admin') {
            $sel.html('');
            $sel.val([]);
            refreshPicker($sel);
            return;
        }

        const selected = ($sel.val() || []).map(String);
        const seen = Object.create(null);
        const list = [];

        (Array.isArray(state.receiverOptions) ? state.receiverOptions : []).forEach(function (r) {
            const id = String(r.id);
            if (seen[id]) return;
            seen[id] = true;
            list.push({ id: id, name: String(r.name || ('#' + id)) });
        });

        list.sort(function (a, b) { return a.name.localeCompare(b.name, 'pl'); });

        $sel.html(list.map(function (r) {
            return '<option value="' + escapeHtml(r.id) + '">' + escapeHtml(r.name) + '</option>';
        }).join(''));
        $sel.val(selected.filter(function (id) { return seen[id]; }));
        refreshPicker($sel);
    }

    /**
     * Lista priorytetów z `priority_options` (serwer liczy ją ze wszystkimi
     * filtrami poza `priorities[]`). Przed pierwszą odpowiedzią zostaje
     * statyczna lista wyrenderowana przez PHP.
     */
    function populatePriorities() {
        const $sel = $('#workPriority');
        if (!$sel.length || !Array.isArray(state.priorityOptions)) return;

        const selected = ($sel.val() || []).map(String);
        const seen = Object.create(null);

        $sel.html(state.priorityOptions.map(function (p) {
            const key = String(p.key);
            seen[key] = true;
            return '<option value="' + escapeHtml(key) + '">' + escapeHtml(p.label) + '</option>';
        }).join(''));
        $sel.val(selected.filter(function (key) { return seen[key]; }));
        refreshPicker($sel);
    }

    // ---- Render -----------------------------------------------------------

    function deviceRowHtml(g) {
        return renderTemplate('workDeviceRow', {
            groupKey: g.groupKey,
            deviceType: g.deviceType,
            deviceTypeLabel: TYPE_LABELS[g.deviceType] || String(g.deviceType).toUpperCase(),
            deviceName: g.deviceName,
            deviceDescription: g.deviceDescription,
            deviceVariant: g.deviceVariant,
            commissionCountLabel: commissionCountLabel(g.count),
            qtyOutstandingTotal: formatNumber(g.qtyOutstanding),
            qtyOrderedTotal: formatNumber(g.qtyOrdered),
            qtyProducedTotal: formatNumber(g.qtyProduced),
            deviceBomId: g.deviceBomId,
            color: g.color
        });
    }

    function render() {
        if (!state.loaded) return;

        // Wszystkie filtry poza wersją są po stronie serwera — `totalCount`
        // to liczba zleceń pasujących do nich wszystkich.
        const total = state.totalCount;
        const variant = readVariant();
        const filtered = isFiltered();
        const searching = readSearch().trim() !== '';

        $('#workClear').toggleClass('d-none', !filtered);
        renderTypeCards();
        $('#workComponentCell').toggleClass('is-active', readDevices().length > 0);
        $('#workVersionCell').toggleClass('is-active', variant !== '');
        $('#workReceiverCell').toggleClass('is-active', readReceivers().length > 0);
        $('#workPriorityCell').toggleClass('is-active', readPriorities().length > 0);

        if (total === 0) {
            $('#workSummary').text('');
            $('#workExpandAll').addClass('d-none');
            // Pusta lista po ustawieniu filtrów to „brak wyników dla filtra",
            // a nie „brak otwartych zleceń" w ogóle.
            if (filtered) {
                showStatus(emptyHtml('bi-search', '', 'Nic nie pasuje do wyszukiwania',
                    'Zmień kryteria albo wyczyść filtry.',
                    '<button type="button" class="btn btn-sm rx-btn-quiet js-work-clear">'
                    + '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>'));
                return;
            }
            showStatus(emptyHtml('bi-inbox', '', 'Brak otwartych zleceń',
                'Gdy ktoś zleci Ci produkcję, pojawi się tutaj.', ''));
            return;
        }

        // Jedyny filtr po stronie klienta: wersja (wariant BOM).
        const shownCards = variant === ''
            ? state.cards
            : filterCards(state.cards, { variant: variant });
        const blocks = groupAll(shownCards, state.mode === 'admin');

        let deviceRows = 0;
        let qty = 0;
        blocks.forEach(function (b) {
            deviceRows += b.devices.length;
            b.devices.forEach(function (d) { qty += d.qtyOutstanding; });
        });

        $('#workSummary').text(buildSummary(
            shownCards.length, total, deviceRows, qty, filtered, state.hasNextPage, LIMIT
        ));

        if (shownCards.length === 0) {
            $('#workExpandAll').addClass('d-none');
            showStatus(emptyHtml('bi-search', '', 'Nic nie pasuje do wyszukiwania',
                'Zmień kryteria albo wyczyść filtry.',
                '<button type="button" class="btn btn-sm rx-btn-quiet js-work-clear">'
                + '<i class="bi bi-x-circle"></i> Wyczyść filtry</button>'));
            return;
        }

        const autoExpand = searching || deviceRows <= 3;
        const $list = $('#workList');
        $list.empty();

        blocks.forEach(function (block) {
            if (state.mode === 'admin') {
                $list.append(renderTemplate('workGroupHead', {
                    receiverName: block.name,
                    commissionCountLabel: commissionCountLabel(block.count),
                    qtyOutstandingTotal: formatNumber(block.qtyOutstanding)
                }));
            }

            block.devices.forEach(function (g) {
                const $target = $($.parseHTML($.trim(deviceRowHtml(g)))).filter('.cx-wd').first();
                $target.find('.cx-wd-items').first().html(g.items.map(function (card) {
                    return renderTemplate('workCommissionRow', card);
                }).join(''));

                const open = autoExpand || state.openKeys[g.groupKey] === true;
                $target.toggleClass('is-open', open);
                $target.find('.cx-wd-row').first().attr('aria-expanded', open ? 'true' : 'false');
                $list.append($target);
            });
        });

        showList();
        updateExpandAllLabel();
    }

    function updateExpandAllLabel() {
        const $all = $('#workList .cx-wd');
        const $btn = $('#workExpandAll');
        if (!$all.length) {
            $btn.addClass('d-none');
            return;
        }
        const allOpen = $all.filter('.is-open').length === $all.length;
        $btn.removeClass('d-none').text(allOpen ? 'Zwiń wszystkie' : 'Rozwiń wszystkie')
            .data('allOpen', allOpen);
    }

    function setRowOpen($wd, open) {
        $wd.toggleClass('is-open', open);
        $wd.find('.cx-wd-row').first().attr('aria-expanded', open ? 'true' : 'false');
        const key = String($wd.attr('data-group-key') || '');
        if (open) state.openKeys[key] = true;
        else delete state.openKeys[key];
    }

    function toggleRow($wd) {
        setRowOpen($wd, !$wd.hasClass('is-open'));
        updateExpandAllLabel();
    }

    function toggleAll() {
        const $all = $('#workList .cx-wd');
        if (!$all.length) return;
        const allOpen = $all.filter('.is-open').length === $all.length;
        $all.each(function () { setRowOpen($(this), !allOpen); });
        updateExpandAllLabel();
    }

    // ---- Wczytywanie ----------------------------------------------------

    function endpoint() {
        let base = '';
        try { base = COMPONENTS_PATH; } catch (err) { base = ''; }
        return base + '/Commissions/get-commissions.php';
    }

    function alertError(msg) {
        if (typeof root.setAlert === 'function') root.setAlert(msg, 'danger');
    }

    function load() {
        // Zmiana filtra typu w trakcie ładowania nie ginie — po zakończeniu
        // bieżącego zapytania lista wczyta się jeszcze raz.
        if (state.loading) {
            state.pending = true;
            return;
        }
        state.loading = true;
        const seq = ++state.seq;

        $('#workPanel').addClass('is-loading');
        $('#workRefresh').prop('disabled', true);

        if (!state.loaded) {
            showStatus(emptyHtml('bi-hourglass-split', '', 'Ładowanie…', '', ''));
        }

        $.ajax({
            type: 'POST',
            url: endpoint(),
            dataType: 'json',
            // Wszystkie filtry poza wersją są po stronie serwera — ten sam
            // kontrakt co w zakładce „Historia". `filter_options=1` prosi o
            // listy opcji pickerów (liczone bez własnego wymiaru), żeby wybór
            // jednej pozycji nie wykasował pozostałych z listy.
            data: {
                states: ['active', 'completed'],
                states_set: 1,
                sort: 'priority',
                items_per_page: LIMIT,
                page: 1,
                group_together: 0,
                device_types: state.types.slice(),
                devices: readDevices(),
                receivers: readReceivers(),
                priorities: readPriorities(),
                filter_options: 1,
                laminate_id: 0,
                version: '',
                warehouse_from: 0,
                warehouse_to: 0,
                search: '',
                search_words: searchWordsRaw(readSearch()),
                date_from: '',
                date_to: ''
            }
        })
        .done(function (res) {
            if (seq !== state.seq) return;
            if (!res || !Array.isArray(res.commissions)) {
                fail((res && res.error) || 'Błąd podczas ładowania zleceń.');
                return;
            }

            state.cards = res.commissions.map(prepareCard);
            state.mode = (res.scope && res.scope.mode === 'admin') ? 'admin' : 'normal';
            state.hasNextPage = !!res.hasNextPage;
            state.typeCounts = (res.type_counts && typeof res.type_counts === 'object') ? res.type_counts : null;
            const tc = parseInt(res.totalCount, 10);
            state.totalCount = isNaN(tc) ? state.cards.length : tc;
            state.deviceOptions = Array.isArray(res.device_options) ? res.device_options : [];
            state.receiverOptions = Array.isArray(res.receiver_options) ? res.receiver_options : [];
            state.priorityOptions = Array.isArray(res.priority_options) ? res.priority_options : [];
            state.loaded = true;
            state.failed = false;

            // Odznaczka zakładki z `counts` (liczone bez filtra statusu, ale
            // Z filtrem typu) — spójnie z rendererem historii.
            const counts = res.counts || {};
            const open = (parseInt(counts.active, 10) || 0) + (parseInt(counts.completed, 10) || 0);
            $('#openCountBadge').text(String(res.counts ? open : state.cards.length));

            populateReceivers();
            populatePriorities();
            // Dane się zmieniły — wybór wersji budujemy od nowa.
            state.variantDevice = null;
            rebuildComponents();
            render();
        })
        .fail(function (xhr) {
            if (seq !== state.seq) return;
            fail((xhr && xhr.responseJSON && xhr.responseJSON.error) || 'Błąd podczas ładowania zleceń.');
        })
        .always(function () {
            if (seq !== state.seq) return;
            state.loading = false;
            $('#workPanel').removeClass('is-loading');
            $('#workRefresh').prop('disabled', false);
            if (state.pending) {
                state.pending = false;
                load();
            }
        });
    }

    function fail(msg) {
        state.failed = true;
        alertError(msg);
        $('#workSummary').text('Lista niedostępna.');
        $('#workExpandAll').addClass('d-none');
        showStatus(emptyHtml('bi-exclamation-octagon', 'danger', 'Nie udało się wczytać zleceń',
            escapeHtml(msg),
            '<button type="button" class="btn btn-sm rx-btn-quiet js-work-retry">'
            + '<i class="bi bi-arrow-clockwise"></i> Spróbuj ponownie</button>'));
    }

    // ---- Zdarzenia ------------------------------------------------------

    function clearFilters() {
        clearTimeout(state.searchTimer);
        $('#workSearch').val('');
        state.types = [];
        $('#workComponents').val([]);
        if ($('#workReceiver').length) {
            $('#workReceiver').val([]);
            refreshPicker($('#workReceiver'));
        }
        $('#workPriority').val([]);
        refreshPicker($('#workPriority'));

        // Wszystkie filtry są po stronie serwera — lista musi się pobrać
        // od nowa. Wybór wersji też znika (nie ma już urządzenia).
        state.variantDevice = null;
        renderTypeCards();
        rebuildComponents();
        load();
    }

    function bind() {
        if (state.bound) return;
        state.bound = true;

        // Wyszukiwarka jest po stronie serwera, ale z krótką zwłoką — bez
        // zapytania na każde naciśnięcie klawisza.
        $('#workSearch').on('input', function () {
            clearTimeout(state.searchTimer);
            state.searchTimer = setTimeout(load, 150);
        }).on('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(state.searchTimer);
                load();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                clearTimeout(state.searchTimer);
                $(this).val('');
                load();
            }
        });

        // Kafelki typów — kilka naraz; pusty wybór = bez filtra. Filtr typu
        // liczy SERWER, więc zmiana wyboru = nowe zapytanie. Wybór komponentów
        // z ukrytych typów wypada z listy.
        $('#workTypeCards').on('click', '[data-type]', function () {
            if (typeof root.commissionsToggleType !== 'function') return;
            const next = root.commissionsToggleType(state.types, $(this).attr('data-type'));
            if (next === null) return;
            state.types = next;
            renderTypeCards();
            rebuildComponents();
            load();
        });

        // „Wyczyść filtr" w nagłówku grupy typów — wraca do stanu bez filtra typu.
        $('#workTypeCards').closest('.rx-stat-group').on('click', '[data-type-clear]', function () {
            if (!state.types.length) return;
            state.types = [];
            renderTypeCards();
            rebuildComponents();
            load();
        });

        $('#workComponents').on('change', function () {
            rebuildVariantCell();
            load();
        });

        // Odbiorca i priorytet — po stronie serwera; wersja — po stronie klienta.
        $('#workReceiver, #workPriority').on('change', load);
        $('#workVersion').on('change', render);

        $('#workExpandAll').on('click', toggleAll);
        $('#workRefresh').on('click', load);
        $('#workClear').on('click', clearFilters);

        $(document).on('click', '.js-work-clear', clearFilters);
        $(document).on('click', '.js-work-retry', load);

        $('#workList').on('click', '.cx-wd-row', function (e) {
            if ($(e.target).closest('.cx-wd-launch, .dropdown').length) return;
            toggleRow($(this).closest('.cx-wd'));
        }).on('keydown', '.cx-wd-row', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
            if ($(e.target).closest('.cx-wd-launch, .dropdown').length) return;
            e.preventDefault();
            toggleRow($(this).closest('.cx-wd'));
        });
    }

    $(function () { bind(); });

    root.CommissionsWork = {
        // Wejście w zakładkę: pierwszy raz wczytuje, potem tylko renderuje.
        activate: function () {
            bind();
            if (!state.loaded && !state.loading) load();
            else render();
        },
        // Ponowne pobranie danych z serwera.
        reload: function () { load(); },
        isLoaded: function () { return state.loaded; },
        _pure: pure
    };
})(typeof window !== 'undefined' ? window : globalThis);

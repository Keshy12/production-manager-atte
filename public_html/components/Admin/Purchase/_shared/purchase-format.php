<?php
/**
 * purchase-format.php — wspólne helpery PHP stron administracyjnych modułu
 * zakupowego (/admin/purchase/**).
 *
 * Pierwszy wspólny krok reformatu: strony administracyjne (Producenci,
 * Dostawcy, Artykuły u dostawcy) kopiowały te same drobne funkcje
 * (format liczby, polska liczba mnoga, renderowanie opakowań, budowanie
 * adresów). Ten plik jest jedynym miejscem, w którym one żyją.
 *
 * Funkcje są prefiksowane `prx_`, żeby nie kolidowały z globalnymi
 * helperami aplikacji (config/config.php: includeWithVariables, asset).
 *
 * Uwaga: `prx_count_label()` i `prx_summary_*()` muszą dawać taki sam
 * wynik jak ich odpowiedniki w `../_shared/purchase-helpers.js`
 * (plural / summary) — formularz pokazuje te same podsumowania przed
 * załadowaniem JS i po zmianie pola.
 */

if (!function_exists('prx_url')) {
    /**
     * Adres absolutny w obrębie aplikacji, zbudowany z BASEURL (jednego
     * źródła prawdy dla prefiksu instalacji) i schematu z bieżącego
     * żądania. Nie zakłada na stałe `http://` — instalacja za HTTPS-em
     * musi dostać linki https.
     */
    function prx_url(string $path = ''): string {
        $https = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== '' && strtolower($_SERVER['HTTPS']) !== 'off';
        $scheme = $https ? 'https' : 'http';
        $base = defined('BASEURL') ? BASEURL : '';
        $base = rtrim((string)$base, '/');
        return $scheme . '://' . $base . '/' . ltrim($path, '/');
    }
}

if (!function_exists('prx_esc')) {
    /** Tekst do atrybutu HTML (escapuje też cudzysłowy). */
    function prx_esc($value): string {
        return htmlspecialchars((string)($value ?? ''), ENT_QUOTES);
    }
}

if (!function_exists('prx_esc_text')) {
    /**
     * Tekst do treści HTML (bez atrybutów).
     *
     * Escape'uje tylko `& < >` — dokładnie tak, jak `esc()` w
     * ../_shared/purchase-helpers.js. Podsumowania kart muszą być
     * bajt w bajt takie same po obu stronach, a `htmlspecialchars` z
     * ENT_QUOTES zamieniałoby `"` na `&quot;` (JS tego nie robi).
     */
    function prx_esc_text($value): string {
        return htmlspecialchars((string)($value ?? ''), ENT_NOQUOTES | ENT_SUBSTITUTE);
    }
}

if (!function_exists('prx_fmt_qty')) {
    /**
     * Format a float without trailing zeros (e.g. 10.000 -> "10").
     * Mirrors fmtQty() in the shared JS helper module so server- and
     * client-rendered pack badges read identically.
     */
    function prx_fmt_qty($n): string {
        $f = is_numeric($n) ? (float)$n : null;
        if ($f === null) {
            return htmlspecialchars((string)($n ?? '—'), ENT_QUOTES);
        }
        return (float)number_format($f, 4, '.', '') == (float)(int)$f
            ? (string)(int)$f
            : rtrim(rtrim(number_format($f, 4, '.', ''), '0'), '.');
    }
}

if (!function_exists('prx_count_label')) {
    /**
     * Polska liczba mnoga: 1 artykuł / 2 artykuły / 5 artykułów.
     * Reguła 2–4 z wyjątkiem 12–14 — identyczna z `plural()` w
     * ../_shared/purchase-helpers.js.
     */
    function prx_count_label(int $n, string $one, string $few, string $many): string {
        if ($n === 1) {
            return $one;
        }
        $mod10  = abs($n) % 10;
        $mod100 = abs($n) % 100;
        if ($mod10 >= 2 && $mod10 <= 4 && !($mod100 >= 12 && $mod100 <= 14)) {
            return $few;
        }
        return $many;
    }
}

if (!function_exists('prx_render_packs')) {
    /**
     * Render the packs cell — small inline badges, comma-separated. Empty
     * state shows a muted em-dash so the column doesn't collapse.
     */
    function prx_render_packs(array $packs): string {
        if ($packs === []) {
            return '<span class="text-muted">—</span>';
        }
        $badges = '';
        foreach ($packs as $p) {
            $badges .= '<span class="pr-pack-badge">' . htmlspecialchars(prx_fmt_qty($p), ENT_QUOTES) . '</span>';
        }
        return $badges;
    }
}

if (!function_exists('prx_summary_missing')) {
    /**
     * Pole bez wartości: sama krótka nazwa w stylu „brak" (kursywa +
     * wyblakły kolor). Wypełnione = jego wartość.
     *
     * `$cssClass` pozwala każdej stronie użyć własnej klasy znacznika
     * (prefiks CSS jest różny na każdej stronie: `pre-`, `vxe-`).
     */
    function prx_summary_missing(string $name, string $cssClass = 'pre-sum-missing'): string {
        return '<span class="' . htmlspecialchars($cssClass, ENT_QUOTES) . '">' . prx_esc_text($name) . '</span>';
    }
}

if (!function_exists('prx_card_summary')) {
    /**
     * Linijka podsumowania zwiniętej karty formularza — jedno źródło
     * prawdy dla formatu (HTML + tooltip).
     *
     * Każdy element `$items` to opis pola:
     *   [
     *     'label'    => 'nazwa',       // nazwa pola
     *     'kind'     => 'value',       // value | strong | label | unit | status | draft
     *     'value'    => 'ACME',        // wartość (pusta = pole puste)
     *     'unitOne'  => 'dzień',       // tylko dla kind = 'unit'
     *     'unitMany' => 'dni',         // tylko dla kind = 'unit'
     *     'labelOff' => 'Nieaktywny',  // tylko dla kind = 'status'
     *     'abbr'     => 'RFQ',         // tylko dla kind = 'draft'
     *   ]
     *
     * Znaczenie `kind`:
     *   value  — wypełnione pole pokazuje swoją wartość,
     *   strong — jak value, ale wyróżnione pogrubieniem,
     *   label  — wypełnione pole pokazuje TYLKO swoją nazwę (długie
     *            wartości są w tooltipie),
     *   unit   — wypełnione pole pokazuje „nazwa wartość jednostka"
     *            (np. „Czas dostawy 5 dni"),
     *   status — kropka statusu + etykieta (label = stan włączony,
     *            labelOff = stan wyłączony),
     *   draft  — „RFQ: Nazwa szablonu ★" (abbr = skrót typu dokumentu).
     *
     * Zwraca parę [html, tooltip] — html idzie do strony, tooltip do
     * atrybutu `title`. Format jest bajt w bajt taki sam jak
     * `PurchaseUI.cardSummary()` w ../_shared/purchase-helpers.js.
     *
     * @return array{0: string, 1: string}
     */
    function prx_card_summary(array $items, string $sep = ' · ', string $cssClass = 'pre-sum-missing'): array {
        $htmlParts  = [];
        $titleParts = [];
        foreach ($items as $item) {
            $label = (string)($item['label'] ?? '');
            $kind  = (string)($item['kind'] ?? 'value');
            // Wartość trafia do jednej linijki — spięcie białych znaków
            // jest tu identyczne jak w `summaryOneLine()` po stronie JS
            // (oba wyniki mają być bajt w bajt takie same).
            $value = prx_summary_one_line($item['value'] ?? '');

            if ($kind === 'status') {
                $on = ($value === '1' || $value === 'true');
                $htmlParts[]  = '<span class="vxe-sum-dot ' . ($on ? 'is-on' : 'is-off') . '" aria-hidden="true"></span>'
                              . ($on ? $label : (string)($item['labelOff'] ?? $label));
                $titleParts[] = $on ? $label : (string)($item['labelOff'] ?? $label);
                continue;
            }

            if ($kind === 'draft') {
                $abbr = (string)($item['abbr'] ?? '');
                $text = $value === '' ? $abbr . ': brak szablonu' : $abbr . ': ' . $value;
                $htmlParts[]  = prx_esc_text($text);
                $titleParts[] = $text;
                continue;
            }

            if ($value === '') {
                $htmlParts[]  = prx_summary_missing($label, $cssClass);
                $titleParts[] = $label . ': —';
                continue;
            }

            switch ($kind) {
                case 'strong':
                    $htmlParts[] = '<strong>' . prx_esc_text($value) . '</strong>';
                    break;
                case 'label':
                    $htmlParts[] = prx_esc_text($label);
                    break;
                case 'unit':
                    $unit = ($value === '1')
                        ? (string)($item['unitOne'] ?? '')
                        : (string)($item['unitMany'] ?? '');
                    $htmlParts[] = prx_esc_text($label . ' ' . $value . ' ' . $unit);
                    break;
                default:
                    $htmlParts[] = prx_esc_text($value);
                    break;
            }

            if ($kind === 'unit') {
                $unit = ($value === '1')
                    ? (string)($item['unitOne'] ?? '')
                    : (string)($item['unitMany'] ?? '');
                $titleParts[] = $label . ': ' . prx_summary_one_line($value . ' ' . $unit);
            } else {
                $titleParts[] = $label . ': ' . prx_summary_one_line($value);
            }
        }
        return [implode($sep, $htmlParts), implode($sep, $titleParts)];
    }
}

if (!function_exists('prx_summary_one_line')) {
    /**
     * Spacje/nowe linie w wartości sprowadzone do jednej linii.
     *
     * Musi dawać taki sam wynik jak `summaryOneLine()` w
     * ../_shared/purchase-helpers.js — oba wyniki składają podsumowanie
     * karty, które ma być bajt w bajt takie samo po obu stronach.
     *
     * PCRE z modyfikatorem `/u` traktuje `\s` jako spacje Unicode, ale
     * nie obejmuje U+FEFF (BOM / zero-width no-break space), a JS `/\s/`
     * obejmuje — dlatego dokładamy go jawnie.
     */
    function prx_summary_one_line($value): string {
        return trim((string)preg_replace('/[\s\x{FEFF}]+/u', ' ', (string)$value));
    }
}

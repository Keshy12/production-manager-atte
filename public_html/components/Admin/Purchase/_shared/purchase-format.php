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
     */
    function prx_summary_missing(string $name): string {
        return '<span class="pre-sum-missing">' . prx_esc($name) . '</span>';
    }
}

if (!function_exists('prx_summary_one_line')) {
    /** Spacje/nowe linie w wartości sprowadzone do jednej linii. */
    function prx_summary_one_line($value): string {
        return trim((string)preg_replace('/\s+/u', ' ', (string)$value));
    }
}

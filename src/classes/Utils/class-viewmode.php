<?php
namespace Atte\Utils;

/**
 * Tryb widoku (administrator / normalny) — WSPÓLNY dla całej aplikacji.
 *
 * Każdy widok (strona) deklaruje, jakie ma tryby:
 *   • CAP_BOTH       — ma widok administratora i widok użytkownika;
 *                      administrator przełącza paskiem trybu.
 *   • CAP_ADMIN      — strona tylko dla administratora (brak przełącznika).
 *   • CAP_PLACEHOLDER— przełącznik jest, ale widok użytkownika jeszcze
 *                      nie istnieje: tryb zmienia stan paska i sesji,
 *                      dane strony pozostają bez zmian.
 *   • brak wpisu      — strona bez trybów (pasek się nie pokazuje).
 *
 * Tryb trzymany jest w SESJI (`$_SESSION['view_mode']`) — to serdec
 * decyduje o zakresie danych, więc klient nie może poszerzyć swojego
 * widoku jednym żądaniem. Zwykły użytkownik ZAWSZE ma tryb normalny.
 *
 * Rejestr stron: config/view-modes.php.
 */
class ViewMode
{
    public const MODE_ADMIN  = 'admin';
    public const MODE_NORMAL = 'normal';

    /** Strona ma oba tryby — administrator przełącza paskiem. */
    public const CAP_BOTH = 'both';
    /** Strona tylko dla administratora — bez przełącznika. */
    public const CAP_ADMIN = 'admin';
    /** Przełącznik bez widoku użytkownika — dane strony nie reagują. */
    public const CAP_PLACEHOLDER = 'placeholder';

    /** Trasę ustawia router (index.php) PRZED wyrenderowaniem layoutu. */
    private static ?string $route = null;

    /** @var array<string,mixed>|null */
    private static ?array $registry = null;

    // =====================================================================
    // Trasa
    // =====================================================================

    /**
     * Ustawienie trasy bieżącego żądania (wołane z index.php, zanim
     * wyrenderujemy layout — patrz config/config.php: includeWithVariables).
     */
    public static function bootstrap(?string $route = null): void
    {
        self::$route = $route === null ? self::currentRoute() : trim($route, '/');
    }

    /**
     * Trasa bieżącego żądania (bez prefiksu aplikacji i bez query).
     *
     * BASEURL bywa „localhost/atte_ms_new" — ścieżka aplikacji to część
     * po ostatnim '/'. Router (index.php) obcina '/atte_ms_new/' na stałe,
     * więc robimy to samo (plus wariant z BASEURL).
     */
    public static function currentRoute(): string
    {
        $uri = isset($_SERVER['REQUEST_URI']) ? (string)$_SERVER['REQUEST_URI'] : '';

        $base = defined('BASEURL') ? trim((string)BASEURL, '/') : 'atte_ms_new';
        $slash = strpos($base, '/');
        if ($slash !== false) {
            $base = substr($base, $slash + 1);
        }
        $base = trim($base, '/');

        if ($base !== '') {
            $uri = str_replace('/' . $base . '/', '', $uri);
        }
        $uri = str_replace('/atte_ms_new/', '', $uri);

        $uri = (string)strtok($uri, '?');

        return trim($uri, '/');
    }

    /**
     * Trasa ustawiona przez router (bootstrap) — spójna z tym, co
     * przekazał router, nie liczymy jej drugi raz.
     */
    public static function route(): string
    {
        if (self::$route === null) {
            self::$route = self::currentRoute();
        }
        return self::$route;
    }

    // =====================================================================
    // Rejestr stron
    // =====================================================================

    /**
     * Rejestr: trasa => zdolność ('both' | 'admin' | 'placeholder').
     */
    public static function registry(): array
    {
        if (self::$registry === null) {
            $file = self::registryFile();
            $registry = [];
            if ($file !== '' && is_file($file)) {
                $loaded = require $file;
                if (is_array($loaded)) {
                    $registry = $loaded;
                }
            }
            self::$registry = $registry;
        }
        return self::$registry;
    }

    private static function registryFile(): string
    {
        if (defined('ROOT_DIRECTORY')) {
            return ROOT_DIRECTORY . '/config/view-modes.php';
        }
        return dirname(__DIR__, 3) . '/config/view-modes.php';
    }

    /**
     * Zdolność strony: 'both' | 'admin' | 'placeholder' | null (brak trybów).
     *
     * Dopasowanie: najpierw dokładne, potem najdłuższy prefiks ze
     * slashem ('purchase/receipts/new' ma pierwszeństwo przed
     * 'purchase/receipts').
     */
    public static function capability(?string $route = null): ?string
    {
        $route = $route === null ? self::route() : trim($route, '/');
        $registry = self::registry();

        if (array_key_exists($route, $registry)) {
            return self::normalizeCapability($registry[$route]);
        }

        $best = null;
        $bestLength = -1;
        foreach ($registry as $key => $value) {
            $key = trim((string)$key, '/');
            if ($key === '') {
                continue;
            }
            if (strpos($route, $key . '/') === 0 && strlen($key) > $bestLength) {
                $best = $value;
                $bestLength = strlen($key);
            }
        }

        return $best === null ? null : self::normalizeCapability($best);
    }

    private static function normalizeCapability($value): ?string
    {
        if (is_array($value)) {
            $value = $value['capability'] ?? null;
        }
        if (!is_string($value)) {
            return null;
        }
        $value = strtolower(trim($value));
        if (in_array($value, [self::CAP_BOTH, self::CAP_ADMIN, self::CAP_PLACEHOLDER], true)) {
            return $value;
        }
        return null;
    }

    // =====================================================================
    // Tryb
    // =====================================================================

    public static function isAdminUser(): bool
    {
        return isset($_SESSION['isAdmin']) && $_SESSION['isAdmin'] === true;
    }

    /**
     * Tryb zapisany w sesji (bez uwzględnienia uprawnień i strony).
     */
    public static function storedMode(): string
    {
        $mode = isset($_SESSION['view_mode']) ? (string)$_SESSION['view_mode'] : '';
        if ($mode === '') {
            // Przejście ze starego, stronicowego przełącznika zleceń.
            $legacy = isset($_SESSION['commissions_mode']) ? (string)$_SESSION['commissions_mode'] : '';
            $mode = ($legacy === self::MODE_NORMAL) ? self::MODE_NORMAL : self::MODE_ADMIN;
        }
        return ($mode === self::MODE_NORMAL) ? self::MODE_NORMAL : self::MODE_ADMIN;
    }

    /**
     * Zmiana trybu (tylko administrator — sprawdza caller).
     */
    public static function setMode(string $mode): string
    {
        $mode = ($mode === self::MODE_NORMAL) ? self::MODE_NORMAL : self::MODE_ADMIN;
        $_SESSION['view_mode'] = $mode;
        return $mode;
    }

    /**
     * Tryb OBOWIĄZUJĄCY na danej stronie:
     *   • zwykły użytkownik → zawsze 'normal',
     *   • strona tylko-admin → zawsze 'admin',
     *   • pozostałe → tryb z sesji.
     */
    public static function effectiveMode(?string $route = null): string
    {
        if (!self::isAdminUser()) {
            return self::MODE_NORMAL;
        }
        $capability = self::capability($route);
        if ($capability === self::CAP_ADMIN) {
            return self::MODE_ADMIN;
        }
        return self::storedMode();
    }

    /**
     * Zakres danych dla warstwy danych: 'all' (wszystkie) | 'own' (własne).
     */
    public static function scope(?string $route = null): string
    {
        return (self::effectiveMode($route) === self::MODE_ADMIN) ? 'all' : 'own';
    }

    /**
     * Czy administrator może PRZEŁĄCZYĆ tryb na tej stronie.
     *
     * Strona 'both' ma prawdziwy widok użytkownika; 'placeholder' ma
     * przełącznik, ale dane strony nie reagują na tryb (zmienia się
     * tylko stan paska i sesji).
     */
    public static function canSwitch(?string $route = null): bool
    {
        if (!self::isAdminUser()) {
            return false;
        }
        return in_array(
            self::capability($route),
            [self::CAP_BOTH, self::CAP_PLACEHOLDER],
            true
        );
    }

    /**
     * Etykiety trybu (PL) — wspólne dla wszystkich stron.
     */
    public static function labels(): array
    {
        return [
            self::MODE_ADMIN  => [
                'label' => 'Tryb administratora',
                'text'  => 'Widzisz dane wszystkich osób.',
                'icon'  => 'bi-shield-lock',
            ],
            self::MODE_NORMAL => [
                'label' => 'Tryb normalny',
                'text'  => 'Widzisz tylko własne dane.',
                'icon'  => 'bi-person-check',
            ],
        ];
    }

    // =====================================================================
    // Wstrzykiwanie kontekstu do widoków
    // =====================================================================

    /**
     * Zmienne wstrzykiwane do KAŻDEGO widoku (config/config.php:
     * includeWithVariables). Dzięki temu layout zna tryb bez wiedzy
     * o poszczególnych stronach.
     */
    public static function viewVariables(): array
    {
        $route = self::route();
        $capability = self::capability($route);
        $labels = self::labels();
        $mode = self::effectiveMode($route);

        return [
            'viewMode'           => $mode,
            'viewModeCapability' => $capability,
            'viewModeCanSwitch'  => self::canSwitch($route),
            'viewModeLabels'     => $labels,
            'viewModeRoute'      => $route,
        ];
    }
}

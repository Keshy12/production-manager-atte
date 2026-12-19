/**
 * view-mode.js — WSPÓLNY przełącznik trybu widoku (administrator / normalny).
 *
 * Obsługuje pasek #viewModeBar renderowany przez layout
 * (public_html/assets/layout/header.php → components/Shared/view-mode-bar.php).
 * Ten sam komponent na każdej stronie, która ma tryby.
 *
 * Po zmianie trybu:
 *   • przemalowuje pasek (plakietka, opis, ikona, stan przełącznika),
 *   • ustawia <body data-view-mode="...">,
 *   • rzuca zdarzenie `viewmode:change` na document — strona może
 *     na nie zareagować (przeładować listy, pokazać/ukryć filtry).
 *
 * Publiczne API: window.ViewMode = { get(), set(mode) }
 */
(function () {
    'use strict';

    const ENDPOINT = (function () {
        try {
            return COMPONENTS_PATH + '/Shared/set-view-mode.php';
        } catch (err) {
            return '';
        }
    })();

    function bar() {
        return document.getElementById('viewModeBar');
    }

    /**
     * Bieżący tryb ('admin' | 'normal').
     */
    function current() {
        const b = bar();
        return (b && b.getAttribute('data-mode') === 'normal') ? 'normal' : 'admin';
    }

    /**
     * Przemalowanie paska po zmianie trybu.
     */
    function paint(mode) {
        const b = bar();
        if (!b) return;

        const admin = mode === 'admin';
        b.setAttribute('data-mode', admin ? 'admin' : 'normal');

        const badge = document.getElementById('viewModeBadgeText');
        if (badge) {
            badge.textContent = admin
                ? (b.getAttribute('data-label-admin') || '')
                : (b.getAttribute('data-label-normal') || '');
        }

        const text = document.getElementById('viewModeText');
        if (text) {
            text.textContent = admin
                ? (b.getAttribute('data-text-admin') || '')
                : (b.getAttribute('data-text-normal') || '');
        }

        const icon = b.querySelector('.vm-badge .bi');
        if (icon) {
            icon.className = 'bi ' + (admin ? 'bi-shield-lock' : 'bi-person-check');
        }

        const buttons = b.querySelectorAll('#viewModeSeg [data-mode]');
        Array.prototype.forEach.call(buttons, function (btn) {
            const on = btn.getAttribute('data-mode') === (admin ? 'admin' : 'normal');
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    /**
     * Powiadomienie strony o zmianie trybu.
     */
    function notify(mode) {
        if (document.body) {
            document.body.setAttribute('data-view-mode', mode);
        }
        document.dispatchEvent(new CustomEvent('viewmode:change', { detail: { mode: mode } }));
    }

    function fail(message) {
        if (typeof window.setAlert === 'function') {
            window.setAlert(message, 'danger');
            return;
        }
        window.alert(message);
    }

    /**
     * Zmiana trybu (zapis w sesji po stronie serwera).
     */
    function setMode(mode) {
        const target = (mode === 'normal') ? 'normal' : 'admin';
        if (target === current()) return;
        if (!ENDPOINT) return;

        const buttons = document.querySelectorAll('#viewModeSeg [data-mode]');
        Array.prototype.forEach.call(buttons, function (btn) { btn.disabled = true; });

        $.ajax({
            type: 'POST',
            url: ENDPOINT,
            dataType: 'json',
            data: { mode: target }
        })
        .done(function (res) {
            if (!res || !res.success) {
                fail((res && res.error) || 'Nie udało się zmienić trybu widoku.');
                return;
            }
            paint(res.mode);
            notify(res.mode);
        })
        .fail(function (xhr) {
            const msg = (xhr && xhr.responseJSON && xhr.responseJSON.error)
                || 'Nie udało się zmienić trybu widoku.';
            fail(msg);
        })
        .always(function () {
            Array.prototype.forEach.call(buttons, function (btn) { btn.disabled = false; });
        });
    }

    // --- kliknięcie w przełącznik ---------------------------------------
    document.addEventListener('click', function (e) {
        const btn = e.target.closest ? e.target.closest('#viewModeSeg [data-mode]') : null;
        if (!btn) return;
        e.preventDefault();
        setMode(btn.getAttribute('data-mode'));
    });

    window.ViewMode = {
        get: current,
        set: setMode,
        onChange: function (callback) {
            document.addEventListener('viewmode:change', function (e) {
                callback((e.detail && e.detail.mode) || current());
            });
        }
    };
})();

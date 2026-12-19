<?php
/**
 * Rejestr trybów widoku — trasa (URL) => zdolność strony.
 *
 *   'both'        — strona ma widok administratora i widok użytkownika;
 *                   administrator przełącza paskiem trybu (nad treścią).
 *   'admin'       — strona tylko dla administratora (brak przełącznika);
 *                   pasek pokazuje tylko tryb.
 *   'placeholder' — strona ma przełącznik, ale widok użytkownika jeszcze
 *                   nie istnieje: przełącznik zmienia stan (pasek + sesja),
 *                   dane strony pozostają bez zmian.
 *
 * Dopasowanie: dokładne, a gdy brak — najdłuższy prefiks ze slashem
 * ('purchase/receipts/new' ma pierwszeństwo przed 'purchase/receipts').
 *
 * Uwaga: klasa Atte\Utils\ViewMode czyta ten plik (config/view-modes.php).
 */
return [
    // Strona główna — przełącznik bez widoku użytkownika (placeholder).
    '' => 'placeholder',

    // Zlecenia — jedyne miejsce z pełnym trybem administrator/normalny.
    'commissions' => 'both',

    // Widok administratora i widok użytkownika (przełącznik).
    'production' => 'both',
    'transfer'   => 'both',
    'warehouse'  => 'both',
    'archive'    => 'both',
    'profile'    => 'both',

    // Do potwierdzenia — przełącznik bez widoku użytkownika.
    'notification' => 'placeholder',

    // Tylko dla administratora (requireAdmin w index.php).
    'purchase' => 'admin',
    'admin'    => 'admin',
];

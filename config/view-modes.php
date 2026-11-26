<?php
/**
 * Rejestr trybów widoku — trasa (URL) => zdolność strony.
 *
 *   'both'        — strona ma widok administratora i widok użytkownika;
 *                   administrator przełącza paskiem trybu (nad treścią).
 *   'admin'       — strona tylko dla administratora (brak przełącznika);
 *                   pasek pokazuje tylko tryb.
 *   'placeholder' — wpis jeszcze NIEpotwierdzony: pasek się pokazuje,
 *                   ale strona nie ma jeszcze osobnego widoku użytkownika.
 *
 * Dopasowanie: dokładne, a gdy brak — najdłuższy prefiks ze slashem
 * ('purchase/receipts/new' ma pierwszeństwo przed 'purchase/receipts').
 *
 * Uwaga: klasa Atte\Utils\ViewMode czyta ten plik (config/view-modes.php).
 */
return [
    // Strona główna — placeholder (do potwierdzenia).
    '' => 'placeholder',

    // Zlecenia — jedyne miejsce z pełnym trybem administrator/normalny.
    'commissions' => 'both',

    // Do potwierdzenia: widok administratora vs. widok użytkownika.
    'production'  => 'placeholder',
    'transfer'    => 'placeholder',
    'warehouse'   => 'placeholder',
    'archive'     => 'placeholder',
    'notification' => 'placeholder',
    'profile'     => 'placeholder',

    // Tylko dla administratora (requireAdmin w index.php).
    'purchase' => 'admin',
    'admin'    => 'admin',
];

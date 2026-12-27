// Chargé dans <head>, avant le rendu : l'appli Android et la PWA installée n'affichent pas
// le bandeau du playground, et n'ont pas à le voir clignoter.
(function () {
    'use strict';
    var root = document.documentElement;
    if (window.AndroidBridge) root.classList.add('is-native');
    if (window.matchMedia('(display-mode: standalone)').matches) root.classList.add('is-installed');

    // Les polices : leur feuille de style est demandée sans bloquer l'affichage (media="print"), on
    // l'active dès qu'elle est arrivée.
    var fonts = document.querySelector('link[data-fonts]');
    if (fonts) {
        var on = function () { fonts.media = 'all'; };
        if (fonts.sheet) on(); else fonts.addEventListener('load', on);
    }
})();

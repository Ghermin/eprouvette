// Chargé dans <head>, avant le rendu : l'appli Android et la PWA installée n'affichent pas
// le bandeau du playground, et n'ont pas à le voir clignoter.
(function () {
    'use strict';
    var root = document.documentElement;
    if (window.AndroidBridge) root.classList.add('is-native');
    if (window.matchMedia('(display-mode: standalone)').matches) root.classList.add('is-installed');
})();

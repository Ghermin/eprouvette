// Cache hors ligne de la PWA. Augmenter CACHE à chaque changement des fichiers ci-dessous.
var CACHE = 'eprouvette-v6';
var ASSETS = [
    './',
    './index.html',
    './css/playground.css',
    './css/app.css',
    './js/boot.js',
    './js/color.js',
    './js/tests.js',
    './js/native.js',
    './js/app.js',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE)
            // (cache: 'reload' : les fichiers viennent du serveur, pas du cache du navigateur)
            .then(function (cache) { return cache.addAll(ASSETS.map(function (url) { return new Request(url, { cache: 'reload' }); })); })
            .then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys()
            .then(function (keys) {
                return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
            })
            .then(function () { return self.clients.claim(); })
    );
});

// Le cache d'abord, sans rien retélécharger : une ouverture ne réveille pas le réseau. Les fichiers changent
// avec CACHE (le navigateur revérifie sw.js tout seul et réinstalle alors tout le cache). Hors cache : le réseau.
// L'APK et version.json (dist/) ne passent jamais par le cache.
self.addEventListener('fetch', function (event) {
    var req = event.request;
    var url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/dist/') >= 0) return;
    event.respondWith(
        caches.open(CACHE).then(function (cache) {
            return cache.match(req, { ignoreSearch: true }).then(function (cached) {
                if (cached) return cached;
                return fetch(req).catch(function () {
                    if (req.mode === 'navigate') return cache.match('./index.html');
                    return Response.error();
                });
            });
        })
    );
});

// Cache hors ligne de la PWA. Augmenter CACHE à chaque changement des fichiers ci-dessous.
var CACHE = 'eprouvette-v2';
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
            .then(function (cache) { return cache.addAll(ASSETS); })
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

// Sert le cache tout de suite et le rafraîchit en arrière-plan : la mise à jour se voit à l'ouverture suivante.
// L'APK et version.json (dist/) ne passent jamais par le cache.
self.addEventListener('fetch', function (event) {
    var req = event.request;
    var url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/dist/') >= 0) return;
    event.respondWith(
        caches.open(CACHE).then(function (cache) {
            return cache.match(req, { ignoreSearch: true }).then(function (cached) {
                var network = fetch(req).then(function (res) {
                    if (res && res.ok) cache.put(req, res.clone());
                    return res;
                }).catch(function () {
                    if (cached) return cached;
                    if (req.mode === 'navigate') return cache.match('./index.html');
                    return Response.error();
                });
                return cached || network;
            });
        })
    );
});

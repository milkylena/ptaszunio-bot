const CACHE_VERSION = 'ptaszunio-v1';

const PRECACHE_ASSETS = [
    '/',
    '/catalog',
    '/offline',
    '/web/site.css',
    '/responsive-global.css',
    '/banner.png',
    '/Ptak.png',
    '/manifest.json'
];

const OFFLINE_PAGE = '/offline';

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION).then((cache) => {
            return Promise.allSettled(
                PRECACHE_ASSETS.map((url) =>
                    cache.add(url).catch(() => {
                    })
                )
            );
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key !== CACHE_VERSION)
                    .map((key) => caches.delete(key))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;

    if (request.method !== 'GET') return;
    if (!request.url.startsWith(self.location.origin)) return;

    const url = new URL(request.url);

    const isStaticAsset =
        url.pathname.startsWith('/web/') ||
        url.pathname.startsWith('/uploads/') ||
        url.pathname.match(/\.(css|js|png|jpg|jpeg|ico|svg|woff|woff2|ttf)$/);

    if (isStaticAsset) {
        event.respondWith(
            caches.match(request).then((cached) => {
                if (cached) return cached;
                return fetch(request).then((response) => {
                    if (response && response.status === 200) {
                        const clone = response.clone();
                        caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
                    }
                    return response;
                }).catch(() => new Response('', { status: 204 }));
            })
        );
        return;
    }

    event.respondWith(
        fetch(request)
            .then((response) => {
                if (response && response.status === 200 && response.type === 'basic') {
                    const clone = response.clone();
                    caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
                }
                return response;
            })
            .catch(() => {
                return caches.match(request).then((cached) => {
                    if (cached) return cached;
                    return caches.match(OFFLINE_PAGE) || new Response(
                        '<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8"><title>Brak połączenia — Ptaszunio</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#0f0f1a;color:#f3f4f6;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;margin:0}h1{font-size:1.8rem;font-weight:900;margin-bottom:.5rem}p{color:#9ca3af}</style></head><body><div><h1>Brak połączenia</h1><p>Sprawdź połączenie z internetem i spróbuj ponownie.</p></div></body></html>',
                        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
                    );
                });
            })
    );
});

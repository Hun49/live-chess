// Live Chess service worker: app-shell offline support for the production build.
const CACHE = 'livechess-shell-v3';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/logo.svg',
  '/coach/idle.webp',
  '/coach/thinking.webp',
  '/coach/happy.webp',
  '/coach/brilliant.webp',
  '/coach/mistake.webp',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/pieces/wK.svg',
  '/pieces/wQ.svg',
  '/pieces/wR.svg',
  '/pieces/wB.svg',
  '/pieces/wN.svg',
  '/pieces/wP.svg',
  '/pieces/bK.svg',
  '/pieces/bQ.svg',
  '/pieces/bR.svg',
  '/pieces/bB.svg',
  '/pieces/bN.svg',
  '/pieces/bP.svg',
  '/sounds/move.mp3',
  '/sounds/capture.mp3',
  '/sounds/castle.mp3',
  '/sounds/check.mp3',
  '/sounds/promote.mp3',
  '/sounds/end.mp3',
  '/sounds/illegal.mp3',
  '/sounds/start.mp3',
  '/sounds/brilliant.mp3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // API, engine binaries (huge, handled by the HTTP cache) and range requests go straight to the network.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/engine/') || req.headers.has('range')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match('/index.html').then((hit) => hit || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/coach/') || url.pathname.startsWith('/pieces/') || url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        });
      }),
    );
  }
});

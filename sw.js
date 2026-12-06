/* SNEAK – offline support. Network first, never cache first; the cache is only for offline.
 * bump.sh rewrites CACHE on every commit, so the browser sees a new worker. */
const CACHE = 'sneak-1796577858';
const PREFIX = 'sneak-'; // never touch caches of other sites on the same origin
const FILES = [
  './', 'index.html', 'update.js', 'css/style.css', 'manifest.webmanifest',
  'js/engine.js', 'js/levels.js', 'js/render.js', 'js/audio.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];
// revalidate with the server, so the browser's own HTTP cache cannot hand back an old file
const fresh = (request) => fetch(request, { cache: 'no-cache' });

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(
      FILES.map((file) => fresh(file).then((r) => (r.ok ? cache.put(file, r) : null)).catch(() => null)),
    )),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.endsWith('/version.json')) return;
  event.respondWith(
    fresh(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});

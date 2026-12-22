const SHELL_CACHE = 'replay-shell-v3';
const ARTWORK_CACHE = 'replay-media-artwork-cache';
const MAX_ARTWORK_ENTRIES = 350;

const ARTWORK_HOSTS = new Set([
  'cdn.myanimelist.net',
  's4.anilist.co',
  'media.kitsu.app',
  'shared.fastly.steamstatic.com',
  'store-images.s-microsoft.com',
  'images.gog-statics.com',
  'w.wallhaven.cc',
  'm.media-amazon.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(['/favicon.svg', '/apple-touch-icon.png']))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== ARTWORK_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept API calls, Vite dev modules, hashed JS/CSS chunks, or installer page
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/@') ||
      url.pathname.startsWith('/node_modules/') ||
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/installer.html'))
  ) {
    return;
  }

  // CacheFirst for external media artwork CDNs
  if (ARTWORK_HOSTS.has(url.hostname.toLowerCase())) {
    event.respondWith(
      caches.open(ARTWORK_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && (response.status === 200 || response.type === 'opaque')) {
          cache.put(request, response.clone()).then(() => {
            void trimCache(ARTWORK_CACHE, MAX_ARTWORK_ENTRIES);
          });
        }
        return response;
      })
    );
    return;
  }

  // Same-origin SPA navigation: always fetch fresh HTML with no-store;
  // only use cached shell when genuinely offline so stale asset hashes never white-screen.
  if (url.origin === self.location.origin && request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          return cached || Response.error();
        })
    );
    return;
  }

  // Same-origin icons/fonts/images only (never JS/CSS bundles)
  if (
    url.origin === self.location.origin &&
    /\.(?:svg|png|woff2|webp|jpg|jpeg)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached || Response.error());
        return cached || networkPromise;
      })
    );
  }
});

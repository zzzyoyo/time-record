const CACHE_VERSION = 'tr-app-shell-v20260401-2';
const APP_SHELL_CACHE = CACHE_VERSION;

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/js/app.js',
  '/js/ai.js',
  '/js/calendar.js',
  '/js/categories.js',
  '/js/chart.js',
  '/js/data.js',
  '/js/day.js',
  '/js/home.js',
  '/js/io.js',
  '/js/metrics.js',
  '/js/router.js',
  '/js/settings.js',
  '/js/stats.js',
  '/js/storage.js',
  '/js/timer.js',
  '/js/utils.js',
  '/apple-touch-icon.png',
  '/personality/deep-worker.png',
  '/personality/explorer.png',
  '/personality/driven.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('tr-app-shell-') && key !== APP_SHELL_CACHE)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isSameOriginStaticAsset(requestUrl) {
  if (requestUrl.origin !== self.location.origin) return false;
  return /\.(?:css|js|png|jpg|jpeg|gif|svg|webp|ico)$/.test(requestUrl.pathname);
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);

  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(event.request);
        const cache = await caches.open(APP_SHELL_CACHE);
        cache.put('/index.html', fresh.clone());
        return fresh;
      } catch (_err) {
        const cached = await caches.match('/index.html');
        return cached || Response.error();
      }
    })());
    return;
  }

  if (isSameOriginStaticAsset(requestUrl)) {
    event.respondWith((async () => {
      const cached = await caches.match(event.request);
      const revalidate = fetch(event.request)
        .then(async (fresh) => {
          const cache = await caches.open(APP_SHELL_CACHE);
          cache.put(event.request, fresh.clone());
          return fresh;
        })
        .catch(() => null);

      if (cached) {
        // Return fast from cache, then refresh cache in background.
        event.waitUntil(revalidate);
        return cached;
      }

      const fresh = await revalidate;
      return fresh || Response.error();
    })());
  }
});

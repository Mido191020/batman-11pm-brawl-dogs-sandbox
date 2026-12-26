const CACHE_NAME = 'batman-11pm-v4';
const ROOT = self.registration.scope;
const INDEX = new URL('index.html', ROOT).href;
const MANIFEST = new URL('manifest.json', ROOT).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => cache.addAll([INDEX, MANIFEST].map(url => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (typeof caches.keys === 'function'
      ? caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('batman-11pm-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      : caches.delete('batman-11pm-v1')
    ).then(() => self.clients.claim())
  );
});

// The lobby and invite URLs share one offline shell. Keep query strings
// on live requests, but never store individual invitation links as keys.
async function loadAsset(request, key) {
  let response;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller && typeof setTimeout === 'function'
    ? setTimeout(() => controller.abort(), 3500)
    : null;
  try {
    response = await fetch(request, controller
      ? { cache: 'no-cache', signal: controller.signal }
      : { cache: 'no-cache' });
  } catch {
    // A failed or timed-out connection can still use the last successful response.
  } finally {
    if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
  }
  if (!response || response.status >= 500) {
    const cached = await caches.open(CACHE_NAME).then(cache => cache.match(key)).catch(() => null);
    return cached || response || new Response('Offline', { status: 503 });
  }
  if (response.status === 200 && !response.redirected && response.type !== 'opaque' && response.type !== 'error') {
    const copy = response.clone();
    await caches.open(CACHE_NAME).then(cache => cache.put(key, copy)).catch(() => {
      // A full or disabled cache must not prevent the live game from loading.
    });
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = url.hash = '';
  const key = url.href === ROOT ? INDEX : url.href;
  if (key === INDEX || key === MANIFEST) event.respondWith(loadAsset(event.request, key));
});

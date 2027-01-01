const CACHE = 'text-diff-viewer-v2';
const PREFIX = 'text-diff-viewer-';
const PAGE = '/';
const STATIC = '/_next/static/';

const assetsOf = (html) =>
  [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>?]+\.(?:js|css|woff2)(?=["'\\\s)<>?]|$)/g) || [])];

async function storeAsset(cache, url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    await cache.put(url, res);
    return true;
  } catch {
    return false;
  }
}

// Old assets go away only after every new one is stored, or the page would break offline.
async function syncAssets(cache, html) {
  const wanted = assetsOf(html);
  const stored = (await cache.keys())
    .map((req) => new URL(req.url).pathname)
    .filter((path) => path.startsWith(STATIC));
  const results = await Promise.all(
    wanted.filter((path) => !stored.includes(path)).map((path) => storeAsset(cache, path))
  );
  if (results.includes(false)) return;
  await Promise.all(
    stored.filter((path) => !wanted.includes(path)).map((path) => cache.delete(path))
  );
}

async function navigate(event) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(event.request);
    if (!res.ok || new URL(event.request.url).pathname !== PAGE) return res;
    const html = await res.clone().text();
    await cache.put(PAGE, res.clone());
    event.waitUntil(syncAssets(cache, html));
    return res;
  } catch (error) {
    const cached = await cache.match(PAGE);
    if (cached) return cached;
    throw error;
  }
}

async function staticAsset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // 'reload' skips the browser HTTP cache, which may still hold the old HTML
      const res = await fetch(PAGE, { cache: 'reload' });
      if (!res.ok) throw new Error(`GET ${PAGE} ${res.status}`);
      const html = await res.clone().text();
      await cache.put(PAGE, res);
      await Promise.all([syncAssets(cache, html), storeAsset(cache, '/manifest.json')]);
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigate(event));
  } else if (url.pathname.startsWith(STATIC)) {
    event.respondWith(staticAsset(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});

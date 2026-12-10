const assetPaths = new Set(ASSETS);

async function loadAppPage(request, path) {
  const response = await fetch(request).catch(() => undefined);
  if (response?.ok) return response;
  return (await caches.match(path, { cacheName: CACHE })) ?? response ?? Response.error();
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('eden-shell-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_eden_models/')) {
    event.respondWith(Promise.resolve(new Response(null, { status: 404 })));
    return;
  }
  const path = event.request.mode === 'navigate' && url.pathname === '/' ? '/index.html' : url.pathname;
  if (!assetPaths.has(path)) return;
  if (event.request.mode === 'navigate' && path === '/index.html') {
    event.respondWith(loadAppPage(event.request, path));
    return;
  }
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(path)) || fetch(event.request)));
});

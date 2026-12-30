const CACHE_NAME = "coursalog-v2";
const ASSET_MATCH = /\.(css|js|mjs|woff2?|ttf|otf)$/i;

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Stale-while-revalidate for CSS/JS/fonts
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin && event.request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(fetch(event.request).then(async response => {
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put("/", response.clone());
      }
      return response;
    }).catch(() => caches.match("/")));
    return;
  }

  const isAsset = ASSET_MATCH.test(url.pathname);

  if (!isAsset) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(event.request);
      const fetchPromise = fetch(event.request)
        .then((res) => {
          if (res.ok) cache.put(event.request, res.clone());
          return res;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});

// The initial page can load before the service worker controls it.
self.addEventListener("message", event => {
  if (event.data?.type !== "cache-library-shell") return;
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    if (await cache.match("/")) return;
    const page = await fetch("/");
    if (!page.ok) return;
    const assets = event.data.assets.filter(url => url.startsWith(self.location.origin + "/static/") && ASSET_MATCH.test(url));
    await cache.addAll(assets);
    await cache.put("/", page);
  }));
});

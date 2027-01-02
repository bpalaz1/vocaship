const CACHE_NAME = "vocaship-pwa-v3";
const STATIC_ASSETS = [
  "/manifest.json",
  "/icon-192.png?v=2",
  "/icon-512.png?v=2",
  "/apple-touch-icon.png?v=2",
  "/favicon.svg?v=2",
];

const BYPASS_PREFIXES = [
  "/api/",
  "/decks/",
  "/folders/",
  "/avatar/",
  "/tts/",
  "/_next/webpack",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (BYPASS_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;

  // Network-first: API çağrıları asla önbelleğe alınmaz, sadece kurulum kriteri karşılanır
  event.respondWith(
    fetch(req).catch(async () => {
      const cached = await caches.match(req);
      return cached || Response.error();
    })
  );
});

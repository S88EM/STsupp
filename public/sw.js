const CACHE_NAME = "stsup-static-v1";
const PRECACHE_URLS = [
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];
const STATIC_ALLOWLIST =
  /^\/(icons\/|manifest\.json$|favicon\.ico$|icon\.png$|logo\.png$|_next\/static\/)/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Never intercept non-GET (HEAD, POST, PATCH, DELETE) or page navigations
  if (req.method !== "GET" || req.mode === "navigate") {
    return;
  }

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept HTTP Range (206) or ?download=1 requests
  if (req.headers.has("range") || url.searchParams.has("download")) {
    return;
  }

  // Never cache authenticated API endpoints or attachment delivery routes
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/uploads/") ||
    url.pathname === "/uploads"
  ) {
    return;
  }

  // Only cache explicitly allowlisted static public assets
  if (!STATIC_ALLOWLIST.test(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(req).then((response) => {
        if (response && response.ok && response.status === 200 && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return response;
      });
    })
  );
});

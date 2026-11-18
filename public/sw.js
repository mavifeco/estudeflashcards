// ── Service Worker — Estude Flashcards (cache-first for assets, network-first for navigation) ──

const CACHE_NAME = "efc-v5";

// Shell assets cached on install (hashed JS/CSS bundles are cached dynamically on fetch)
const PRECACHE = ["/", "/favicon.svg", "/icons.svg"];

// ── Install: precache shell ──────────────────────────────────────────────────
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE))
  );
  self.skipWaiting();
});

// ── Message: trigger skip waiting on demand ──────────────────────────────────
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// ── Activate: purge old caches ───────────────────────────────────────────────
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// ── Fetch strategy ───────────────────────────────────────────────────────────
self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cross-origin requests (Google Fonts, GSI, etc.) — let browser handle directly under style-src/font-src/script-src
  if (url.origin !== self.location.origin) return;

  // API calls & auth — always network, never cache
  if (url.pathname.startsWith("/api/")) return;

  // Navigation (HTML) — network first, only cache successful responses, fallback to cached shell
  if (request.mode === "navigate") {
    e.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match("/").then((cached) => cached || Response.error()))
    );
    return;
  }

  // Static assets (JS, CSS, fonts, images) — cache first, then network with safe offline fallback
  e.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((res) => {
          // Only cache same-origin successful responses
          if (res && res.ok && url.origin === self.location.origin) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request).then((fallback) => fallback || Response.error()));
    })
  );
});

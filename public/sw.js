// Service Worker pour utiliser Coinch'Eirb en mode avion (compteur BAR + regles + settings)
const CACHE_NAME = "coincheirb-offline-shell-v4";
const PRECACHE_PAGES = ["/", "/jouer", "/ma-table", "/badges", "/regles", "/settings"];
const PRECACHE_STATIC = [
  "/manifest.webmanifest",
  "/assets/media/logo-abeilles.jpg",
];

function extractNextStaticUrls(htmlText) {
  const matches = htmlText.match(/\/_next\/static\/[^"'\\)\s<>]+/g);
  if (!matches) {
    return [];
  }
  return Array.from(new Set(matches));
}

async function precacheOfflineShell() {
  const cache = await caches.open(CACHE_NAME);
  const discoveredAssets = new Set(PRECACHE_STATIC);

  // 1. Precache les 5 pages clefs et recupere tous leurs chunks JS/CSS Next.js
  await Promise.allSettled(
    PRECACHE_PAGES.map(async (pageUrl) => {
      const res = await fetch(new Request(pageUrl, { cache: "reload" }));
      if (!res || !res.ok) {
        return;
      }
      await cache.put(pageUrl, res.clone());
      const html = await res.text();
      for (const assetUrl of extractNextStaticUrls(html)) {
        discoveredAssets.add(assetUrl);
      }
    }),
  );

  // 2. Precache tous les bundles JS/CSS decouverts -> fonctionne en mode avion meme sans avoir visite chaque onglet avant
  await Promise.allSettled(
    Array.from(discoveredAssets).map(async (assetUrl) => {
      const existing = await cache.match(assetUrl);
      if (existing) {
        return;
      }
      const res = await fetch(new Request(assetUrl, { cache: "reload" }));
      if (res && res.ok) {
        await cache.put(assetUrl, res);
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheOfflineShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") {
    return;
  }

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Jamais de cache sur les routes API ni le SW lui-meme
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") {
    return;
  }

  // Bundles Next.js immutables -> cache first
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        });
      }),
    );
    return;
  }

  // Medias locaux (/assets/ et /live/clips/) -> stale-while-revalidate pr tjs avoir les nouvelles photos/badges
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      }),
    );
    return;
  }

  // Navigations & pages HTML -> reseau d'abord, repli cache instantane en mode avion
  if (
    req.mode === "navigate" ||
    (req.headers.get("accept") && req.headers.get("accept").includes("text/html"))
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, clone));
          }
          return res;
        })
        .catch(async () => {
          const exact = await caches.match(url.pathname, { ignoreSearch: true });
          if (exact) {
            return exact;
          }
          const jouerCached = await caches.match("/jouer");
          if (jouerCached) {
            return jouerCached;
          }
          return caches.match("/");
        }),
    );
  }
});

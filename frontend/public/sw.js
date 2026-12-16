"use strict";

const SHELL_CACHE = "kasora-offline-shell-v1";
const ASSET_CACHE = "kasora-offline-assets-v1";
const SHELL_ROUTES = new Set(["/login", "/dashboard"]);
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      cache.addAll([...SHELL_ROUTES, OFFLINE_PAGE]),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) =>
            key.startsWith("kasora-offline-") &&
            key !== SHELL_CACHE &&
            key !== ASSET_CACHE,
          )
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic, authentication responses or dynamic Next data.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/data/") ||
    url.pathname.startsWith("/_next/image")
  ) {
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:css|js|png|jpg|jpeg|gif|svg|ico|woff2?)$/i.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          try {
            await cache.put(request, response.clone());
          } catch {
            // Storage can be unavailable or full; use the network response.
          }
        }
        return response;
      }),
    );
    return;
  }

  if (request.mode !== "navigate") return;

  event.respondWith((async () => {
    const cacheableShellRoute =
      SHELL_ROUTES.has(url.pathname) && url.search.length === 0;

    try {
      const response = await fetch(request);
      if (
        cacheableShellRoute &&
        response.ok &&
        (response.headers.get("content-type") || "").includes("text/html")
      ) {
        try {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(new Request(url.origin + url.pathname), response.clone());
        } catch {
          // A cache write failure must not block a successful online page load.
        }
      }
      return response;
    } catch {
      if (cacheableShellRoute) {
        const cached = await caches.match(url.origin + url.pathname);
        if (cached) return cached;
      }
      return (await caches.match(OFFLINE_PAGE)) || new Response(
        "Kasora is offline. Reconnect to continue.",
        { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
  })());
});

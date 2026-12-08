const entry = new URL(self.location.href).searchParams.get("entry");
const cacheName = `gwanak-shell:${entry}`;
// Basemap tiles and fonts outlive app deployments, so they have their own cache.
const mapCacheName = "gwanak-map";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const [page, manifest] = await Promise.all([
        fetch("/", { cache: "reload" }),
        fetch("/offline-assets.json", { cache: "reload" }),
      ]);
      if (!page.ok || !manifest.ok) throw new Error("The app shell could not be loaded.");

      const html = await page.text();
      const assets = await manifest.json();
      // A deployment may happen between page load and service worker installation.
      if (!entry || !html.includes(entry) || !assets.includes(entry)) {
        throw new Error("The app shell changed during install.");
      }

      const cache = await caches.open(cacheName);
      await cache.addAll(assets);
      await cache.put(
        "/",
        new Response(html.replace("<html ", "<html data-offline-shell "), {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("gwanak-shell:") && key !== cacheName)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  if (request.mode === "navigate" && !url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match("/")) ?? Response.error();
      }),
    );
  } else if (url.pathname.startsWith("/tiles/") || url.pathname.startsWith("/fonts/")) {
    // Stale-while-revalidate: answer from the cache at once, and refresh it in the background.
    event.respondWith(
      (async () => {
        const cache = await caches.open(mapCacheName);
        const cached = await cache.match(request);
        const network = fetch(request).then(async (response) => {
          if (response.ok) await cache.put(request, response.clone());
          return response;
        });
        if (!cached) return network;
        event.waitUntil(network.catch(() => {}));
        return cached;
      })(),
    );
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
      })(),
    );
  }
});

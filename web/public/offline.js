const assets = new URL(self.location.href).searchParams.getAll("asset");
const cacheName = `gwanak-shell:${assets.join(",")}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch("/", { cache: "reload" });
      // A deployment can replace the HTML while an older page registers this worker.
      if (!response.ok || !(await response.clone().text()).includes(assets[0])) {
        throw new Error("The app shell changed during install.");
      }
      const cache = await caches.open(cacheName);
      await cache.addAll(assets);
      await cache.put("/", response);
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
  // Every page is the same app shell: "/", "/b/63", "/p/<id>".
  if (request.mode === "navigate" && !url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match("/")) ?? Response.error();
      }),
    );
  } else if (assets.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(url.pathname)) ?? fetch(request);
      })(),
    );
  }
});

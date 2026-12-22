const CACHE = "harbor-shell-beta2-2";
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll([
        "/offline.html",
        "/icon.svg",
        "/icon-192.png",
        "/icon-512.png",
      ]);
      const response = await fetch("/capture", { credentials: "omit" });
      if (!response.ok) throw new Error("Capture shell unavailable");
      const html = await response.clone().text();
      const assets = [
        ...html.matchAll(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/g),
      ]
        .map(
          (m) => new URL(m[1].replaceAll("&amp;", "&"), self.location.origin),
        )
        .filter((u) => u.origin === self.location.origin);
      await cache.addAll([
        ...new Set(assets.map((u) => u.pathname + u.search)),
      ]);
      await cache.put("/capture", response);
    })(),
  );
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("harbor-shell-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/")
  )
    return;
  if (
    url.pathname.startsWith("/_next/static/") ||
    ["/icon.svg", "/offline.html"].includes(url.pathname)
  ) {
    event.respondWith(
      // Let HTTP caching handle immutable production files and revalidate
      // development chunks. Only the precached capture shell works offline.
      fetch(req).catch(async () => {
        const cache = await caches.open(CACHE);
        return (await cache.match(req)) || Response.error();
      }),
    );
    return;
  }
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(CACHE);
        return (
          (await cache.match(
            url.pathname === "/capture" ? "/capture" : "/offline.html",
          )) || Response.error()
        );
      }),
    );
  }
});

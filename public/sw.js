/* MelaMemo offline helper (service worker).
 * Keeps a copy of the app's pages, code, fonts and icons on the phone so MelaMemo opens without internet.
 * Leads themselves are kept offline by Firebase (on the phone), not here.
 * Pages: try the internet first (so updates arrive), fall back to the saved copy when offline.
 * Code files (/_next/static): they never change once published, so the saved copy is used directly.
 */
const VERSION = "mm-v5";
const SHELL = ["/", "/dashboard", "/settings", "/card", "/feedback", "/privacy", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("mm-") && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
  // The page lists the code files it already loaded, so they're saved for offline use straight away.
  if (e.data && Array.isArray(e.data.save)) {
    e.waitUntil(caches.open(VERSION).then((c) => Promise.all(e.data.save
      .filter((u) => typeof u === "string" && new URL(u, self.location.origin).origin === self.location.origin)
      .map((u) => c.match(u).then((hit) => hit || c.add(u)).catch(() => {})))));
  }
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, Gemini, file storage: never touched
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;

  // Published code, fonts and images: saved copy first.
  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|woff2?|ico)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  // Pages and page data: internet first, saved copy when offline.
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    try {
      const res = await fetch(req);
      if (res.ok && (req.mode === "navigate" || url.searchParams.has("_rsc"))) c.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = (await c.match(req)) || (req.mode === "navigate" ? (await c.match(url.pathname, { ignoreSearch: true })) || (await c.match("/")) : undefined);
      if (hit) return hit;
      throw err;
    }
  })());
});

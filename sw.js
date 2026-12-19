/* Italiano 6000 — service worker
   - shell + data: stale-while-revalidate (instant repeat loads, fresh next load)
   - audio clips: cache-first (never re-download a pronunciation)
   Bump VERSION whenever the shell files change. */
const VERSION = "v2-perf";
const CACHE = "itvocab-" + VERSION;
const CORE = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "data/meta.js",
  "data/levels/A1.js",
];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {}))))
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/audio/") !== -1) {
    e.respondWith(cacheFirst(req));
  } else if (req.mode === "navigate" || /\.(js|css|json|html)$/.test(url.pathname) || /\/$/.test(url.pathname)) {
    const bg = staleWhileRevalidate(req);
    e.respondWith(bg.response);
    e.waitUntil(bg.done);
  }
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.status === 200 && res.type === "basic") {
    const copy = res.clone();
    cache.put(req, copy).catch(() => {});
  }
  return res;
}

function staleWhileRevalidate(req) {
  const cacheP = caches.open(CACHE);
  const hitP = cacheP.then((cache) => cache.match(req, { ignoreSearch: true }));
  const done = (async () => {
    const cache = await cacheP;
    const hit = await hitP;
    try {
      const res = await fetch(req);
      if (res && res.status === 200 && res.type === "basic") {
        await cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      return hit || Response.error();
    }
  })();
  const response = hitP.then((hit) => hit || done);
  return { response, done: done.then(() => {}, () => {}) };
}

/* Offline support.
 *   shell : the app's own files plus Leaflet (stale-while-revalidate)
 *   imgs  : reference photos from iNaturalist / Wikimedia (cache-first)
 *   tiles : map tiles you've viewed (cache-first)
 * The photo and tile caches drop the least recently used entries when full.
 * Bump SHELL when changing the file list so phones pick up the new version.
 */
"use strict";

const SHELL = "mendro-shell-v6";
const IMGS = "mendro-imgs-v1";
const TILES = "mendro-tiles-v1";
const LIMITS = { [IMGS]: 1200, [TILES]: 1500 };
const KEEP = [SHELL, IMGS, TILES];

const ASSETS = [
  "./", "./index.html", "./app.css", "./data.js", "./manifest.webmanifest", "./icon.svg",
  "./js/app.js", "./js/util.js", "./js/store.js", "./js/refs.js", "./js/game.js",
  "./js/maps.js", "./js/ui.js", "./js/species.js", "./js/views.js"
];
const CDN = [
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png"
];

const IMG_HOSTS = ["inaturalist-open-data.s3.amazonaws.com", "static.inaturalist.org", "upload.wikimedia.org"];
const TILE_HOSTS = /(^|\.)(tile\.opentopomap\.org|tile\.openstreetmap\.org|server\.arcgisonline\.com)$/;

const abs = p => new URL(p, self.location).href;

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.all(ASSETS.map(p => c.add(new Request(abs(p), { cache: "reload" })).catch(() => {})));
    await Promise.all(CDN.map(u => c.add(new Request(u, { mode: "cors" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* Cache-first with least-recently-used trimming: a hit is re-inserted so it
   moves to the end of the key list, and trimming removes from the front. */
async function cacheFirst(name, req) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) {
    c.delete(req).then(() => c.put(req, hit.clone())).catch(() => {});
    return hit;
  }
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === "opaque")) {
      await c.put(req, res.clone()).catch(() => {});
      trim(c, LIMITS[name]);
    }
    return res;
  } catch (err) {
    return Response.error();
  }
}

let trimming = false;
async function trim(c, max) {
  if (trimming || !max) return;
  trimming = true;
  try {
    const keys = await c.keys();
    for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
  } finally { trimming = false; }
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (IMG_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(IMGS, req)); return; }
  if (TILE_HOSTS.test(url.hostname)) { e.respondWith(cacheFirst(TILES, req)); return; }

  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      try {
        const res = await fetch(req);
        if (res && res.ok) c.put(abs("./index.html"), res.clone()).catch(() => {});
        return res;
      } catch (err) {
        return (await c.match(abs("./index.html"))) || (await c.match(abs("./"))) || Response.error();
      }
    })());
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin || url.hostname === "unpkg.com") {
    const clean = new URL(url.href);
    if (sameOrigin) clean.search = "";
    const key = new Request(clean.href);
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      const hit = await c.match(key);
      const net = fetch(req).then(res => {
        if (res && res.ok) c.put(key, res.clone()).catch(() => {});
        return res;
      }).catch(() => hit || Response.error());
      return hit || net;
    })());
  }
});

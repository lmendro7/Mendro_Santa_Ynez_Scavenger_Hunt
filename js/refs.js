/* Reference photos and facts.
 *
 * Primary source: iNaturalist taxon photos (several curated, credited photos per
 * species, at 75 / 500 / 1024 px). Each species has its iNaturalist taxon id in
 * data.js, so up to 30 species load in one request. Fallback: the Wikipedia
 * page image. Results are kept in IndexedDB ("refs") so they work offline; the
 * service worker keeps the image files.
 */
import { get, put, SPECIES, BY_SCI } from "./store.js";

const INAT = "https://api.inaturalist.org/v1";
const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WIKI_REST = "https://en.wikipedia.org/api/rest_v1/page/summary/";
const MAX_PHOTOS = 8;
const STALE_MS = 45 * 24 * 3600 * 1000;

const mem = new Map();        // sci -> ref record
const waiting = new Map();    // sci -> [resolve, ...]

/* A ref record: { photos: [{ s, m, l, a, lic, src }], wiki, inat, about, ts } */

function timeoutFetch(url, ms = 12000, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, Object.assign({ signal: ctl.signal }, opts)).finally(() => clearTimeout(t));
}

async function getJSON(url, tries = 2) {
  for (let n = 1; ; n++) {
    try {
      const r = await timeoutFetch(url);
      if (r.status === 429 && n < 3) { await sleep(2500 * n); continue; }
      if (!r.ok) throw new Error("http " + r.status);
      return await r.json();
    } catch (e) {
      if (n >= tries) throw e;
      await sleep(800 * n);
    }
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function inatPhoto(p) {
  if (!p || !p.url) return null;
  const base = p.url.replace(/\/(square|thumb|small|medium|large|original)\.(jpe?g|png|gif)/i, "/SIZE.$2");
  const at = s => base.replace("SIZE", s);
  return { s: p.square_url || at("square"), m: p.medium_url || at("medium"), l: p.large_url || at("large"),
           a: p.attribution || "iNaturalist", lic: p.license_code || "", src: "inat" };
}

function fromTaxon(t) {
  const photos = [];
  const seen = new Set();
  const add = ph => { const x = inatPhoto(ph); if (x && !seen.has(x.m)) { seen.add(x.m); photos.push(x); } };
  if (t.default_photo) add(t.default_photo);
  (t.taxon_photos || []).forEach(tp => add(tp.photo));
  return {
    photos: photos.slice(0, MAX_PHOTOS),
    wiki: t.wikipedia_url || "",
    inat: t.id,
    obsCount: t.observations_count || 0,
    ts: Date.now()
  };
}

/* ---------- batching: one iNaturalist request per ~30 species, ~1 req/sec ---------- */
let queue = [], timer = null, busy = false, lastCall = 0;

function enqueue(sci) {
  if (!queue.includes(sci)) queue.push(sci);
  if (!timer) timer = setTimeout(flush, 200);
}

async function flush() {
  timer = null;
  if (busy) { timer = setTimeout(flush, 300); return; }
  if (!queue.length) return;
  busy = true;
  const batch = queue.splice(0, 30);
  const wait = Math.max(0, lastCall + 1000 - Date.now());
  if (wait) await sleep(wait);
  lastCall = Date.now();

  const withId = batch.filter(s => BY_SCI.get(s) && BY_SCI.get(s).inat);
  const results = new Map();
  if (withId.length) {
    try {
      const ids = withId.map(s => BY_SCI.get(s).inat).join(",");
      const j = await getJSON(`${INAT}/taxa/${ids}?locale=en`);
      for (const t of j.results || []) {
        const sp = withId.find(s => BY_SCI.get(s).inat === t.id);
        if (sp) results.set(sp, fromTaxon(t));
      }
    } catch (e) { /* offline or blocked: fall through to Wikipedia / retry later */ }
  }
  for (const sci of batch) {
    let rec = results.get(sci);
    if (!rec || !rec.photos.length) rec = await wikiFallback(sci, rec);
    if (rec) {
      const old = mem.get(sci);
      if (old && old.about) rec.about = old.about;
      mem.set(sci, rec);
      put("refs", sci, rec).catch(() => {});
    }
    (waiting.get(sci) || []).forEach(r => r(rec || mem.get(sci) || null));
    waiting.delete(sci);
  }
  busy = false;
  if (queue.length) timer = setTimeout(flush, 50);
}

async function wikiFallback(sci, rec) {
  const sp = BY_SCI.get(sci);
  if (!sp) return rec || null;
  for (const title of [sp.wiki, sp.alt].filter(Boolean)) {
    try {
      const u = `${WIKI_API}?action=query&format=json&formatversion=2&origin=*&redirects=1` +
                `&prop=pageimages&piprop=thumbnail|original&pithumbsize=500&titles=${encodeURIComponent(title)}`;
      const j = await getJSON(u, 1);
      const p = j.query && j.query.pages && j.query.pages[0];
      if (p && p.thumbnail) {
        const l = (p.original && p.original.source) || p.thumbnail.source;
        return Object.assign(rec || { inat: sp.inat || 0, ts: Date.now() }, {
          photos: [{ s: p.thumbnail.source, m: p.thumbnail.source, l, a: "Wikipedia / Wikimedia Commons", lic: "", src: "wiki" }],
          wiki: "https://en.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_"))
        });
      }
    } catch (e) { /* keep trying */ }
  }
  return rec || null;
}

/* Get the reference record for a species (memory -> IndexedDB -> network). */
export async function getRef(sci, { refresh = false } = {}) {
  if (!refresh && mem.has(sci)) return mem.get(sci);
  let rec = null;
  try { rec = await get("refs", sci); } catch (e) { rec = null; }
  if (rec && rec.photos && rec.photos.length && !refresh) {
    mem.set(sci, rec);
    if (Date.now() - (rec.ts || 0) > STALE_MS && navigator.onLine) enqueue(sci); // refresh quietly
    return rec;
  }
  if (!navigator.onLine) return rec;
  return new Promise(res => {
    if (!waiting.has(sci)) waiting.set(sci, []);
    waiting.get(sci).push(res);
    enqueue(sci);
  });
}

export function cachedRef(sci) { return mem.get(sci) || null; }

/* Short Wikipedia summary for the species sheet. */
export async function getAbout(sci) {
  const rec = (await getRef(sci)) || {};
  if (rec.about) return rec.about;
  const sp = BY_SCI.get(sci);
  for (const title of [sp.wiki, sp.alt, sp.sci].filter(Boolean)) {
    try {
      const j = await getJSON(WIKI_REST + encodeURIComponent(title.replace(/ /g, "_")), 1);
      if (j && j.extract && j.type !== "disambiguation") {
        const about = { text: j.extract, url: (j.content_urls && j.content_urls.mobile && j.content_urls.mobile.page) || "" };
        rec.about = about;
        mem.set(sci, rec);
        put("refs", sci, rec).catch(() => {});
        return about;
      }
    } catch (e) { /* next */ }
  }
  return null;
}

/* Load an image element, preferring CORS (so the service worker can store it
   without the padding opaque responses get), falling back to a plain load. */
export function setImg(img, url, onok) {
  if (!url) return;
  img.onerror = () => {
    if (img.crossOrigin) { img.removeAttribute("crossorigin"); img.src = url; }
  };
  img.onload = () => { img.classList.add("on"); if (onok) onok(); };
  // static.inaturalist.org sends no CORS headers; load those plainly.
  if (!/^https:\/\/static\.inaturalist\.org\//.test(url)) img.crossOrigin = "anonymous";
  else img.removeAttribute("crossorigin");
  img.src = url;
}

/* Save every reference photo for offline use. progress(done, total, phase). */
export async function downloadAll(progress, { perSpecies = 3 } = {}) {
  const all = SPECIES.map(s => s.sci);
  let done = 0;
  progress(0, all.length, "info");
  await Promise.all(all.map(sci => getRef(sci).then(() => progress(++done, all.length, "info"))));

  const urls = [];
  for (const sci of all) {
    const rec = mem.get(sci);
    if (!rec || !rec.photos) continue;
    rec.photos.slice(0, perSpecies).forEach((p, n) => { urls.push(p.m); if (n === 0) urls.push(p.s); });
  }
  let i = 0, ok = 0;
  progress(0, urls.length, "photos");
  async function worker() {
    while (i < urls.length) {
      const u = urls[i++];
      try { const r = await timeoutFetch(u, 20000, { mode: "cors" }); if (r.ok) ok++; }
      catch (e) {
        try { await timeoutFetch(u, 20000, { mode: "no-cors" }); ok++; } catch (e2) { /* skip */ }
      }
      progress(ok, urls.length, "photos");
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { species: all.length, photos: ok, total: urls.length };
}

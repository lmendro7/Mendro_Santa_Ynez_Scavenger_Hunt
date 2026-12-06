/* IndexedDB storage and the in-memory list of finds.
 *
 * Stores (DB version 2):
 *   obs    : find id -> { id, sp, ts, lat, lng, acc, note, kind, who, photo, src }
 *   photos : find id -> Blob   (only for finds that have a photo)
 *   refs   : scientific name -> reference photo info (see refs.js)
 *
 * Version 1 kept one photo per species, keyed by scientific name. Upgrading
 * turns each of those into a find so nobody loses what they already logged.
 */
import { uid, emit, prefs } from "./util.js";

const DB_NAME = "mendro-hunt";
const DB_VERSION = 2;
let db = null;

/* ---------- species ---------- */
export const SPECIES = (() => {
  const src = Array.isArray(window.SPECIES) ? window.SPECIES : [];
  const seen = new Set(), out = [];
  for (const r of src) {
    if (!r || !r.sci || !r.name || seen.has(r.sci)) continue;
    seen.add(r.sci);
    out.push(Object.assign({ months: [], habitat: [], pts: 1, hazard: "", protected: "", look: "" }, r));
  }
  out.skipped = src.length - out.length;
  return out;
})();
export const BY_SCI = new Map(SPECIES.map((s, i) => [s.sci, Object.assign(s, { i })]));
export const CHALLENGES = Array.isArray(window.CHALLENGES) ? window.CHALLENGES : [];
export const AREA = window.AREA || { lat: 34.6, lng: -120.05, radiusKm: 40, name: "Santa Ynez" };

/* ---------- finds in memory ---------- */
export const OBS = new Map();          // id -> find

export function findsFor(sci, viewer = prefs.viewer) {
  const out = [];
  for (const o of OBS.values()) if (o.sp === sci && (viewer === "*" || o.who === viewer)) out.push(o);
  return out.sort((a, b) => b.ts - a.ts);
}
export function visibleFinds(viewer = prefs.viewer) {
  const out = [];
  for (const o of OBS.values()) if (BY_SCI.has(o.sp) && (viewer === "*" || o.who === viewer)) out.push(o);
  return out;
}
export function foundSet(viewer = prefs.viewer) {
  const s = new Set();
  for (const o of OBS.values()) if (BY_SCI.has(o.sp) && (viewer === "*" || o.who === viewer)) s.add(o.sp);
  return s;
}

/* ---------- low level ---------- */
function req(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
function tx(stores, mode = "readonly") {
  if (!db) throw new Error("no-db");
  return db.transaction(stores, mode);
}
export const get = (store, k) => req(tx(store).objectStore(store).get(k));
export const put = (store, k, v) => req(tx(store, "readwrite").objectStore(store).put(v, k));
export const del = (store, k) => req(tx(store, "readwrite").objectStore(store).delete(k));
export const getAll = store => req(tx(store).objectStore(store).getAll());
export const getAllKeys = store => req(tx(store).objectStore(store).getAllKeys());

export function openDB() {
  return new Promise((resolve, reject) => {
    let r;
    try { r = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
    r.onupgradeneeded = e => {
      const d = r.result, t = r.transaction, old = e.oldVersion;
      if (!d.objectStoreNames.contains("photos")) d.createObjectStore("photos");
      if (!d.objectStoreNames.contains("obs")) d.createObjectStore("obs");
      // v1 refs held bare Wikipedia URLs keyed by page title; start fresh.
      if (old < 2 && d.objectStoreNames.contains("refs")) d.deleteObjectStore("refs");
      if (!d.objectStoreNames.contains("refs")) d.createObjectStore("refs");
      if (old === 1) migrateV1(t);
    };
    r.onsuccess = () => {
      db = r.result;
      db.onversionchange = () => { try { db.close(); } catch (e) { /* ignore */ } };
      resolve(db);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("blocked"));
  });
}

/* v1 photos are keyed by scientific name. Read them all first, then rewrite,
   so the new keys are never visited by a cursor mid-move. */
function migrateV1(t) {
  const ps = t.objectStore("photos"), os = t.objectStore("obs");
  const kr = ps.getAllKeys();
  kr.onsuccess = () => {
    const keys = kr.result;
    const vr = ps.getAll();
    vr.onsuccess = () => {
      const vals = vr.result, now = Date.now();
      keys.forEach((k, n) => {
        if (typeof k !== "string" || k.startsWith("o_")) return;
        const id = uid() + n;
        os.put({ id, sp: k, ts: now, lat: null, lng: null, acc: null, note: "", kind: "seen",
                 who: (prefs.players && prefs.players[0]) || "Me", photo: true, src: "me", migrated: true }, id);
        ps.put(vals[n], id);
        ps.delete(k);
      });
    };
  };
}

export async function loadFinds() {
  const all = await getAll("obs");
  OBS.clear();
  const renamed = window.RENAMED || {};
  for (const o of all) {
    if (!o || !o.id || !o.sp) continue;
    // A species was swapped for its correct local name: move the find over.
    if (renamed[o.sp] && BY_SCI.has(renamed[o.sp])) {
      o.sp = renamed[o.sp];
      put("obs", o.id, o).catch(() => {});
    }
    OBS.set(o.id, o);
  }
}

/* Finds saved for species that are no longer on the list (kept, not shown). */
export function orphanFinds() {
  return [...OBS.values()].filter(o => !BY_SCI.has(o.sp));
}

/* ---------- find operations ---------- */
export async function saveFind(o, photoBlob) {
  if (photoBlob) { await put("photos", o.id, photoBlob); o.photo = true; }
  await put("obs", o.id, o);
  OBS.set(o.id, o);
  emit("finds", { type: "save", find: o });
  return o;
}

export async function removePhoto(o) {
  await del("photos", o.id).catch(() => {});
  o.photo = false;
  await put("obs", o.id, o);
  emit("finds", { type: "save", find: o });
}

export async function deleteFind(o) {
  const t = tx(["obs", "photos"], "readwrite");
  t.objectStore("obs").delete(o.id);
  t.objectStore("photos").delete(o.id);
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  OBS.delete(o.id);
  emit("finds", { type: "delete", find: o });
}

/* Cache object URLs for find photos so lists don't leak memory. */
const photoURLs = new Map();
export async function photoURL(id) {
  if (photoURLs.has(id)) return photoURLs.get(id);
  const b = await get("photos", id).catch(() => null);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  photoURLs.set(id, u);
  return u;
}
export function dropPhotoURL(id) {
  const u = photoURLs.get(id);
  if (u) { URL.revokeObjectURL(u); photoURLs.delete(id); }
}

/* Small shared helpers. */

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export const GROUPS = {
  P: { icon: "\u{1F33F}", label: "Plants", color: "#5a8a2a" },
  I: { icon: "\u{1F98B}", label: "Insects", color: "#c9932a" },
  A: { icon: "\u{1F577}️", label: "Spiders & kin", color: "#7d5bb5" },
  M: { icon: "\u{1F98C}", label: "Mammals", color: "#a8592c" },
  B: { icon: "\u{1F426}", label: "Birds", color: "#2f7fb0" },
  H: { icon: "\u{1F98E}", label: "Herps", color: "#b0405f" }
};

export const KINDS = {
  seen: { icon: "\u{1F440}", label: "Seen" },
  heard: { icon: "\u{1F442}", label: "Heard" },
  sign: { icon: "\u{1F43E}", label: "Sign" }
};

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(ts, withTime = true) {
  const d = new Date(ts);
  const opts = { month: "short", day: "numeric", year: "numeric" };
  if (withTime) { opts.hour = "numeric"; opts.minute = "2-digit"; }
  return d.toLocaleString(undefined, opts);
}

export function uid() {
  return "o_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

let toastTimer = null;
export function toast(msg, ms = 2400) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), ms);
}

/* Persistent settings in localStorage, with defaults. */
const PREFS_KEY = "mendro-prefs";
const DEFAULTS = {
  players: ["Me"], player: "Me", viewer: "*",
  big: false, dark: false,
  backupCount: 0, backupAt: 0, installTipAt: 0, badges: [], offline: 0, saveLoc: true
};
export const prefs = (() => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"); } catch (e) { p = {}; }
  return Object.assign({}, DEFAULTS, p);
})();
export function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* private mode */ }
}

/* Tiny event bus so views can refresh when finds change. */
const handlers = {};
export function on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); return () => off(ev, fn); }
export function off(ev, fn) { handlers[ev] = (handlers[ev] || []).filter(f => f !== fn); }
export function emit(ev, data) { (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }

/* iPhone / iPad, including iPads that report themselves as a Mac. */
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/* Running from the home screen rather than a browser tab. */
export const isInstalled = () => navigator.standalone === true ||
  (window.matchMedia && matchMedia("(display-mode: standalone)").matches);

/* Save a file. On phones, offer the share sheet first (Save to Files, Drive,
   AirDrop, email...) because a plain download is easy to lose there.
   Returns "shared", "downloaded" or "cancelled". */
export async function saveFile(blob, name) {
  const touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return "shared"; }
      catch (e) { if (e.name === "AbortError") return "cancelled"; }
    }
  }
  downloadBlob(blob, name);
  return "downloaded";
}

/* Download a Blob as a file. */
export function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function blobToDataURL(b) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(b);
  });
}

/* Shrink a camera photo to max px on the long side, as JPEG. */
export async function shrinkImage(file, max = 1280) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) {
    src = await new Promise((res, rej) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
      im.src = u;
    });
  }
  const r = Math.min(1, max / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * r);
  c.height = Math.round(src.height * r);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close();
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.85));
}

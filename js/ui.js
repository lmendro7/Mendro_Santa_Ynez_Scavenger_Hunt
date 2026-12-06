/* Stacked bottom sheets (with Back-button support) and the photo viewer. */
import { $, esc } from "./util.js";

/* ---------- sheets ---------- */
const stack = [];
/* History entries are tagged with this page load's id. A reload keeps the old
   entries' state, and without the tag those would look like open sheets. */
const PAGE = Math.random().toString(36).slice(2);
const depthOf = st => (st && st.page === PAGE ? st.sheet || 0 : 0);
if (history.state && (history.state.sheet || history.state.lb)) history.replaceState(null, "");

export function openSheet({ title = "", body = "", cls = "", onMount, onClose } = {}) {
  const layer = document.createElement("div");
  layer.className = "sheet-layer " + cls;
  layer.innerHTML =
    `<div class="sheet-back"></div>` +
    `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
    `<div class="sheet-head"><div class="grip"></div><h2>${esc(title)}</h2>` +
    `<button class="sheet-x" aria-label="Close">✕</button></div>` +
    `<div class="sheet-body">${body}</div></div>`;
  document.body.appendChild(layer);
  document.body.classList.add("sheet-open");
  const entry = { layer, onClose };
  stack.push(entry);
  history.pushState({ sheet: stack.length, page: PAGE }, "");
  requestAnimationFrame(() => layer.classList.add("on"));
  const close = () => closeTop();
  layer.querySelector(".sheet-back").addEventListener("click", close);
  layer.querySelector(".sheet-x").addEventListener("click", close);
  const api = { el: layer.querySelector(".sheet-body"), layer, close };
  if (onMount) onMount(api);
  return api;
}

/* Close the top sheet. Goes through history so the phone's Back button and the
   close button behave the same. */
export function closeTop() {
  if (!stack.length) return;
  if (depthOf(history.state) === stack.length) history.back();
  else removeTop();
}

function removeTop() {
  const e = stack.pop();
  if (!e) return;
  e.layer.classList.remove("on");
  setTimeout(() => e.layer.remove(), 220);
  if (!stack.length) document.body.classList.remove("sheet-open");
  if (e.onClose) try { e.onClose(); } catch (err) { console.error(err); }
}

window.addEventListener("popstate", () => {
  if (!lb.hidden && lbFromHistory) { lbFromHistory = false; hideLB(); return; }
  const want = depthOf(history.state);
  while (stack.length > want) removeTop();
});

export const sheetDepth = () => stack.length;

/* ---------- photo viewer: swipe between photos, pinch / double-tap to zoom ---------- */
const lb = $("#lb"), lbImg = $("#lbImg"), capEl = $("#cap"), stage = $("#stage"), countEl = $("#lbCount");
let items = [], idx = 0, lbFromHistory = false;
let pz = { s: 1, x: 0, y: 0 };
const pts = new Map();
let p0 = 0, ps = 1, drag = null, moved = false, tap = 0, tapPos = null;

export function openGallery(list, start = 0) {
  items = list.filter(x => x && x.url);
  if (!items.length) return;
  idx = Math.max(0, Math.min(start, items.length - 1));
  show();
  lb.hidden = false;
  document.body.classList.add("lb-open");
  history.pushState({ lb: 1, sheet: stack.length, page: PAGE }, "");
  lbFromHistory = true;
}

function show() {
  const it = items[idx];
  pz = { s: 1, x: 0, y: 0 };
  apply(false);
  lbImg.classList.remove("on");
  lbImg.onload = () => lbImg.classList.add("on");
  lbImg.onerror = () => { if (it.fallback && lbImg.src !== it.fallback) lbImg.src = it.fallback; };
  lbImg.src = it.url;
  capEl.innerHTML = it.cap || "";
  countEl.textContent = items.length > 1 ? `${idx + 1} / ${items.length}` : "";
  $("#lbPrev").hidden = $("#lbNext").hidden = items.length < 2;
}

function go(d) {
  if (items.length < 2) return;
  idx = (idx + d + items.length) % items.length;
  show();
}

function hideLB() {
  lb.hidden = true;
  lbImg.removeAttribute("src");
  document.body.classList.remove("lb-open");
}
function closeLB() {
  if (lbFromHistory && history.state && history.state.lb && history.state.page === PAGE) history.back();
  else hideLB();
}

function apply(anim) {
  lbImg.classList.toggle("grab", !anim);
  lbImg.style.transform = `translate(${pz.x}px,${pz.y}px) scale(${pz.s})`;
}
function dist() {
  const a = Array.from(pts.values());
  return a.length < 2 ? 0 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
}
stage.addEventListener("pointerdown", e => {
  stage.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) { drag = { x: e.clientX, y: e.clientY, tx: pz.x, ty: pz.y }; moved = false; }
  if (pts.size === 2) { p0 = dist(); ps = pz.s; }
});
stage.addEventListener("pointermove", e => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1 && drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
    if (pz.s > 1) { pz.x = drag.tx + dx; pz.y = drag.ty + dy; apply(false); }
    else { pz.x = dx; apply(false); }   // follow the finger for a swipe
  } else if (pts.size === 2 && p0) {
    moved = true;
    pz.s = Math.min(6, Math.max(1, (ps * dist()) / p0));
    apply(false);
  }
});
stage.addEventListener("pointerup", e => {
  pts.delete(e.pointerId);
  if (pts.size < 2) p0 = 0;
  if (pts.size > 0) return;
  const dx = drag ? e.clientX - drag.x : 0;
  drag = null;
  if (pz.s <= 1.02) {
    if (moved && Math.abs(dx) > 60) { go(dx < 0 ? 1 : -1); return; }
    pz = { s: 1, x: 0, y: 0 }; apply(true);
  }
  if (moved) return;
  const now = Date.now();
  if (now - tap < 300 && tapPos && Math.hypot(e.clientX - tapPos.x, e.clientY - tapPos.y) < 30) {
    tap = 0;
    pz = pz.s > 1.05 ? { s: 1, x: 0, y: 0 } : { s: 2.6, x: 0, y: 0 };
    apply(true);
  } else { tap = now; tapPos = { x: e.clientX, y: e.clientY }; }
});
stage.addEventListener("pointercancel", e => { pts.delete(e.pointerId); p0 = 0; drag = null; });
$("#lbx").addEventListener("click", closeLB);
$("#lbPrev").addEventListener("click", () => go(-1));
$("#lbNext").addEventListener("click", () => go(1));
document.addEventListener("keydown", e => {
  if (lb.hidden) { if (e.key === "Escape" && stack.length) closeTop(); return; }
  if (e.key === "Escape") closeLB();
  if (e.key === "ArrowLeft") go(-1);
  if (e.key === "ArrowRight") go(1);
});

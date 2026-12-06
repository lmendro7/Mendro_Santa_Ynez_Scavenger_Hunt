/* PROTOTYPE, throwaway. Camera-first logging.
 *
 * Question: should the camera be the main way to log a find, with the "how did
 * you find it?" question asked after the photo, and the folder (photo library)
 * as the next button?
 *
 * Three versions of the list page, switched with ?variant=A|B|C and the bar at
 * the top of the screen (or the ← → keys). #variant-B in the address works too.
 * Without either, nothing here runs.
 *
 *   A  Camera on every card: big camera button, folder next to it. After the
 *      photo, one sheet asks how you found it, then shows the details.
 *   B  One big camera button for the whole page: take the photo first, then
 *      pick which species it is, then how you found it.
 *   C  Camera screen: tapping a card's camera opens a full-screen camera page
 *      (folder left, shutter middle, "no photo" right). After the photo, one
 *      tap on Saw / Heard / Sign logs it.
 *
 * Nothing is saved: Save shows what would have been stored, so real finds
 * aren't mixed with test ones.
 */
import { $, $$, esc, GROUPS, KINDS, toast, prefs, shrinkImage } from "./util.js";
import { SPECIES, BY_SCI, findsFor } from "./store.js";
import { cachedRef, getRef, setImg } from "./refs.js";
import { locate } from "./maps.js";
import { openSheet } from "./ui.js";
import { openSpecies, pick } from "./species.js";
import { inSeason } from "./game.js";
import { openIdentify } from "./identify.js";

const VARIANTS = {
  A: "Camera on each card",
  B: "One big camera button",
  C: "Camera screen"
};
const KIND_TEXT = {
  seen: { big: "I saw it", small: "Saw the plant or animal itself" },
  heard: { big: "I heard it", small: "Its call or song" },
  sign: { big: "I found a sign", small: "Tracks, scat, a nest, feathers" }
};
const listEl = $("#list");
let variant = "A";

/* ---------- start ---------- */
export function start() {
  const h = location.hash.match(/variant-([a-z])/i);
  const v = ((h && h[1]) || new URLSearchParams(location.search).get("variant") || "A").toUpperCase();
  variant = VARIANTS[v] ? v : "A";
  document.body.dataset.proto = variant;
  injectCSS();
  switcher();
  decorateCards();
  // Cards get re-rendered when finds change: keep our buttons on them.
  new MutationObserver(decorateCards).observe(listEl, { childList: true });
  listEl.addEventListener("click", onListClick, true);
  if (variant === "B") bigCameraBar();
}

/* ---------- switcher bar (not part of the design) ---------- */
function switcher() {
  const keys = Object.keys(VARIANTS);
  const bar = document.createElement("div");
  bar.className = "proto-switch";
  bar.innerHTML = `<button data-d="-1" aria-label="Previous version">&larr;</button>
    <span><b>PROTOTYPE ${variant}</b> &middot; ${esc(VARIANTS[variant])}</span>
    <button data-d="1" aria-label="Next version">&rarr;</button>`;
  document.body.appendChild(bar);
  const go = d => {
    const i = (keys.indexOf(variant) + d + keys.length) % keys.length;
    if (new URLSearchParams(location.search).has("variant")) {
      const u = new URL(location.href);
      u.searchParams.set("variant", keys[i]);
      location.replace(u);
    } else { location.hash = "variant-" + keys[i]; location.reload(); }
  };
  bar.addEventListener("click", e => { const b = e.target.closest("[data-d]"); if (b) go(+b.dataset.d); });
  document.addEventListener("keydown", e => {
    if (e.target.closest("input,textarea,select,[contenteditable]")) return;
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  });
}

/* ---------- card buttons ---------- */
function decorateCards() {
  $$("li", listEl).forEach(li => {
    const acts = li.querySelector(".acts");
    if (!acts || acts.querySelector(".pc")) return;
    $$(":scope > button", acts).forEach(b => { b.hidden = true; });
    const sp = SPECIES[+li.dataset.i];
    const n = findsFor(sp.sci).length;
    const box = document.createElement("div");
    box.className = "pc";
    if (variant === "A") {
      box.innerHTML = `<button class="pc-cam" data-pact="cam" aria-label="Take a photo of ${esc(sp.name)}">\u{1F4F7}</button>
        <button class="pc-folder" data-pact="folder" aria-label="Choose a photo you already took">\u{1F4C1}</button>`;
    } else if (variant === "B") {
      box.innerHTML = n ? `<span class="pc-got">✓${n > 1 ? " ×" + n : ""}</span>` : "";
    } else {
      box.innerHTML = `<button class="pc-cam" data-pact="screen" aria-label="Open the camera for ${esc(sp.name)}">\u{1F4F7}</button>`;
    }
    if (variant !== "B" && n) box.insertAdjacentHTML("afterbegin", `<span class="pc-got">✓${n > 1 ? " ×" + n : ""}</span>`);
    acts.appendChild(box);
  });
}

function onListClick(e) {
  const t = e.target.closest("[data-pact],[data-act='log'],[data-act='cam']");
  if (!t) return;
  e.stopPropagation();
  const li = t.closest("li");
  const sp = SPECIES[+li.dataset.i];
  const act = t.dataset.pact;
  if (act === "cam") photoThenAsk(sp, true);
  else if (act === "folder") photoThenAsk(sp, false);
  else if (act === "screen") cameraScreen(sp);
}

/* ---------- shared: take or choose a photo ---------- */
async function getPhoto(fromCamera) {
  const f = await pick(fromCamera);
  if (!f) return null;
  try { return await shrinkImage(f); }
  catch (e) { toast("Couldn't read that photo"); return null; }
}

function fakeSave(sp, kind, photo, extra = {}) {
  const o = { species: sp.name, kind, photo: photo ? `yes (${Math.round(photo.size / 1024)} KB)` : "no", who: prefs.player || "me", when: new Date().toLocaleString(), ...extra };
  console.log("PROTOTYPE would save:", o);
  toast(`Prototype, not saved: ${sp.name} · ${KINDS[kind].label}${photo ? " · with photo" : ""}`, 3500);
}

/* The "how did you find it?" tiles, used by A and B. */
const kindTiles = () => `<div class="pk">${Object.entries(KINDS).map(([k, v]) =>
  `<button data-kind="${k}"><span class="pk-i">${v.icon}</span><b>${KIND_TEXT[k].big}</b><small>${KIND_TEXT[k].small}</small></button>`).join("")}</div>`;

const photoBox = (url, sp) => url
  ? `<div class="pp"><img src="${url}" alt="Your photo"></div>`
  : `<div class="pp none"><span>${(GROUPS[sp.g] || {}).icon || ""}</span><small>No photo</small></div>`;

/* ---------- A: camera on each card ---------- */
async function photoThenAsk(sp, fromCamera) {
  // Cancelling the camera still opens the sheet, so you can log a sound
  // or something you couldn't photograph.
  const photo = await getPhoto(fromCamera);
  askHow(sp, photo);
}

function askHow(sp, photo, { title = "How did you find it?", onBack = null } = {}) {
  const url = photo ? URL.createObjectURL(photo) : null;
  let kind = null, loc = null;
  openSheet({
    title, cls: "log proto",
    body: `${photoBox(url, sp)}
      <div class="pname"><b>${esc(sp.name)}</b> <i>${esc(sp.sci)}</i>${onBack ? ' <button class="mini txt" data-back>Change</button>' : ""}</div>
      ${kindTiles()}
      <div class="pd" hidden>
        <div class="pl">\u{1F4CD} <span data-loc>Finding your location…</span></div>
        <div class="pl">\u{1F552} <span>${new Date().toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</span></div>
        <textarea rows="2" placeholder="Notes (optional): trail, what it was doing…"></textarea>
        <button class="btn pri big wide" data-save>✓ Save find</button>
        <button class="btn ghost wide" data-more>More details (date, map, player)…</button>
      </div>`,
    onClose() { if (url) URL.revokeObjectURL(url); },
    onMount({ el, close }) {
      const back = el.querySelector("[data-back]");
      if (back) back.onclick = () => { close(); onBack(); };
      el.querySelector(".pk").onclick = e => {
        const b = e.target.closest("[data-kind]"); if (!b) return;
        kind = b.dataset.kind;
        $$("[data-kind]", el).forEach(x => x.classList.toggle("on", x === b));
        el.querySelector(".pk").classList.add("chosen");
        const d = el.querySelector(".pd");
        if (d.hidden) {
          d.hidden = false;
          d.scrollIntoView({ behavior: "smooth", block: "nearest" });
          locate().then(p => {
            loc = p;
            el.querySelector("[data-loc]").textContent = p ? `Here (±${p.acc} m)` : "No location: you can place it on the map";
          });
        }
      };
      el.querySelector("[data-save]").onclick = () => {
        fakeSave(sp, kind, photo, { note: el.querySelector("textarea").value, location: loc ? `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}` : "none" });
        close();
      };
      el.querySelector("[data-more]").onclick = () => toast("Prototype: this would open the full form you have today");
    }
  });
}

/* ---------- B: one big camera button for the page ---------- */
function bigCameraBar() {
  const bar = document.createElement("div");
  bar.className = "pbig";
  bar.innerHTML = `<button class="pbig-folder" aria-label="Choose a photo you already took">\u{1F4C1}</button>
    <button class="pbig-cam" aria-label="Take a photo of a find">\u{1F4F7}</button>
    <button class="pbig-none" aria-label="Log without a photo">\u{270F}\u{FE0F}</button>`;
  document.body.appendChild(bar);
  bar.querySelector(".pbig-cam").onclick = async () => whichSpecies(await getPhoto(true));
  bar.querySelector(".pbig-folder").onclick = async () => { const p = await getPhoto(false); if (p) whichSpecies(p); };
  bar.querySelector(".pbig-none").onclick = () => whichSpecies(null);
}

function whichSpecies(photo) {
  const url = photo ? URL.createObjectURL(photo) : null;
  const m = new Date().getMonth() + 1;
  const sorted = SPECIES.slice().sort((a, b) => (inSeason(b, m) - inSeason(a, m)) || a.name.localeCompare(b.name));
  openSheet({
    title: "What did you find?", cls: "log proto",
    body: `${url ? `<div class="pp sm"><img src="${url}" alt="Your photo"></div>` : ""}
      <button class="idbtn pid"><span aria-hidden="true">&#128269;</span><span><b>Not sure?</b><small>Answer a few questions to narrow it down</small></span><span aria-hidden="true">&rsaquo;</span></button>
      <input class="psearch" type="search" placeholder="Type a name…" autocomplete="off">
      <div class="plist">${sorted.map(sp => `<button data-sci="${esc(sp.sci)}"><span>${(GROUPS[sp.g] || {}).icon || ""}</span><span><b>${esc(sp.name)}</b><small>${inSeason(sp, m) ? "in season" : "out of season"}${findsFor(sp.sci).length ? " · ✓ found" : ""}</small></span></button>`).join("")}</div>`,
    onClose() { if (url) URL.revokeObjectURL(url); },
    onMount({ el, close }) {
      const q = el.querySelector(".psearch");
      q.oninput = () => {
        const s = q.value.trim().toLowerCase();
        $$(".plist button", el).forEach(b => { b.hidden = s && !b.textContent.toLowerCase().includes(s); });
      };
      el.querySelector(".pid").onclick = () => openIdentify();
      el.querySelector(".plist").onclick = e => {
        const b = e.target.closest("[data-sci]"); if (!b) return;
        const sp = BY_SCI.get(b.dataset.sci);
        close();
        setTimeout(() => askHow(sp, photo, { onBack: () => setTimeout(() => whichSpecies(photo), 250) }), 250);
      };
    }
  });
}

/* ---------- C: full-screen camera page ---------- */
function cameraScreen(sp) {
  let photo = null, url = null;
  const layer = document.createElement("div");
  layer.className = "pcs";
  layer.innerHTML = `
    <div class="pcs-top"><button class="pcs-x" aria-label="Close">✕</button>
      <div><b>${esc(sp.name)}</b><small>${esc(sp.sci)}</small></div><span></span></div>
    <div class="pcs-view"><img class="pcs-ref" alt=""><div class="pcs-hint">Look for this. Tap the big button to take its picture.</div></div>
    <div class="pcs-bottom">
      <div class="pcs-ask" hidden><p>How did you find it?</p>
        <div class="pcs-kinds">${Object.entries(KINDS).map(([k, v]) => `<button data-kind="${k}">${v.icon}<span>${v.label}</span></button>`).join("")}</div>
        <button class="pcs-retake">Retake</button></div>
      <div class="pcs-row">
        <button class="pcs-side" data-c="folder" aria-label="Choose a photo you already took">\u{1F4C1}<span>Photos</span></button>
        <button class="pcs-shutter" data-c="shoot" aria-label="Take the picture"><i></i></button>
        <button class="pcs-side" data-c="none" aria-label="Log without a photo">\u{270F}\u{FE0F}<span>No photo</span></button>
      </div>
    </div>`;
  document.body.appendChild(layer);
  document.body.classList.add("sheet-open");
  const ref = layer.querySelector(".pcs-ref");
  const useRef = rec => { if (!photo && rec && rec.photos && rec.photos[0]) setImg(ref, rec.photos[0].m); };
  const c = cachedRef(sp.sci); if (c) useRef(c); else getRef(sp.sci).then(useRef).catch(() => {});

  const shut = () => { if (url) URL.revokeObjectURL(url); layer.remove(); document.body.classList.remove("sheet-open"); };
  const showAsk = (p) => {
    photo = p;
    if (url) URL.revokeObjectURL(url);
    url = p ? URL.createObjectURL(p) : null;
    ref.removeAttribute("src");
    layer.querySelector(".pcs-view").innerHTML = url
      ? `<img class="pcs-mine" src="${url}" alt="Your photo">`
      : `<div class="pcs-nophoto">${(GROUPS[sp.g] || {}).icon || ""}<span>No photo: that's fine for something you heard or a track.</span></div>`;
    layer.querySelector(".pcs-ask").hidden = false;
    layer.querySelector(".pcs-row").hidden = true;
  };
  layer.querySelector(".pcs-x").onclick = shut;
  layer.querySelector(".pcs-row").onclick = async e => {
    const b = e.target.closest("[data-c]"); if (!b) return;
    if (b.dataset.c === "none") { showAsk(null); return; }
    const p = await getPhoto(b.dataset.c === "shoot");
    if (p) showAsk(p);
  };
  layer.querySelector(".pcs-retake").onclick = async () => { const p = await getPhoto(true); if (p) showAsk(p); };
  layer.querySelector(".pcs-kinds").onclick = e => {
    const b = e.target.closest("[data-kind]"); if (!b) return;
    fakeSave(sp, b.dataset.kind, photo);
    shut();
  };
}

/* ---------- styles for the prototype only ---------- */
function injectCSS() {
  const s = document.createElement("style");
  s.textContent = `
  .proto-switch{position:fixed;top:calc(4px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:400;display:flex;align-items:center;gap:8px;
    background:#1b1b1b;color:#fff;border-radius:999px;padding:4px 6px;font:12px/1.2 -apple-system,system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.35);white-space:nowrap}
  .proto-switch button{color:#fff;width:28px;height:28px;border-radius:50%;background:#333;font-size:15px}
  .proto-switch b{color:#ffd54a}
  body[data-proto] header{padding-top:calc(40px + env(safe-area-inset-top))}

  .pc{display:flex;align-items:center;gap:6px}
  .pc-got{font-size:12px;font-weight:700;color:var(--ink);margin-right:2px}
  .pc-cam{width:46px;height:46px;border-radius:50%;background:var(--acc);color:#fff;font-size:21px;box-shadow:0 2px 6px rgba(60,45,10,.3);display:flex;align-items:center;justify-content:center}
  body.dark .pc-cam{color:#14200c}
  .pc-folder{width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:var(--bg2);font-size:16px;display:flex;align-items:center;justify-content:center}

  .proto .pp{border-radius:14px;overflow:hidden;background:var(--card2);margin-bottom:10px;max-height:38vh;display:flex;align-items:center;justify-content:center}
  .proto .pp img{width:100%;max-height:38vh;object-fit:cover;display:block}
  .proto .pp.sm,.proto .pp.sm img{max-height:22vh}
  .proto .pp.none{height:90px;flex-direction:column;color:var(--dim2);font-size:28px}
  .proto .pp.none small{font-size:12px}
  .proto .pname{margin-bottom:12px;color:var(--dim)}
  .proto .pname i{color:var(--dim2)}
  .pk{display:grid;gap:8px}
  .pk button{display:grid;grid-template-columns:44px 1fr;grid-template-rows:auto auto;text-align:left;align-items:center;padding:12px 14px;border:1.5px solid var(--line);border-radius:14px;background:var(--bg2)}
  .pk .pk-i{grid-row:1/3;font-size:26px}
  .pk b{font-size:calc(16px*var(--fs))}
  .pk small{color:var(--dim2)}
  .pk button.on{border-color:var(--line2);background:var(--accd);color:var(--acct)}
  .pk.chosen{grid-template-columns:1fr 1fr 1fr}
  .pk.chosen button{grid-template-columns:1fr;justify-items:center;text-align:center;padding:8px 4px}
  .pk.chosen .pk-i{grid-row:auto;font-size:20px}
  .pk.chosen small{display:none}
  .pk.chosen b{font-size:13px}
  .pd{margin-top:14px;display:flex;flex-direction:column;gap:8px}
  .pl{color:var(--dim);font-size:14px}
  .pd textarea{width:100%;border:1px solid var(--line);border-radius:10px;padding:9px;background:var(--bg2);color:var(--txt);font:inherit}

  .pbig{position:fixed;left:0;right:0;bottom:calc(var(--tabh) + 12px + env(safe-area-inset-bottom));z-index:70;display:flex;justify-content:center;align-items:center;gap:22px;pointer-events:none}
  .pbig button{pointer-events:auto;display:flex;align-items:center;justify-content:center;border-radius:50%;box-shadow:0 3px 12px rgba(60,45,10,.35)}
  .pbig-cam{width:72px;height:72px;background:var(--acc);color:#fff;font-size:32px;border:4px solid var(--bg)}
  .pbig-folder,.pbig-none{width:46px;height:46px;background:var(--bg2);border:1px solid var(--line);font-size:20px}
  body[data-proto="B"]{padding-bottom:calc(var(--tabh) + 110px + env(safe-area-inset-bottom))}
  body[data-proto="B"]:not([data-tab="list"]) .pbig{display:none}
  .pid{margin:0 0 10px}
  .psearch{width:100%;padding:10px 12px;border-radius:999px;border:1px solid var(--line);background:var(--bg2);color:var(--txt);font:inherit;margin-bottom:8px}
  .plist{display:flex;flex-direction:column}
  .plist button{display:flex;gap:12px;align-items:center;text-align:left;padding:9px 4px;border-bottom:1px dashed var(--line)}
  .plist button>span:first-child{font-size:22px;width:30px;text-align:center}
  .plist small{display:block;color:var(--dim2);font-size:12px}

  .pcs{position:fixed;inset:0;z-index:300;background:#0b0f0c;color:#eef3ee;display:flex;flex-direction:column;padding:calc(44px + env(safe-area-inset-top)) 0 calc(16px + env(safe-area-inset-bottom))}
  .pcs-top{display:flex;align-items:center;justify-content:space-between;padding:0 14px 10px;text-align:center}
  .pcs-top b{display:block;font-family:var(--serif);font-weight:400;font-size:19px}
  .pcs-top small{font-style:italic;color:#9fb0a2}
  .pcs-top>span{width:38px}
  .pcs-x{width:38px;height:38px;border-radius:50%;background:#1d2a21;color:#fff;font-size:16px}
  .pcs-view{flex:1;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#121a14}
  .pcs-ref{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.35}
  .pcs-ref:not([src]){display:none}
  .pcs-hint{position:relative;max-width:80%;text-align:center;background:rgba(0,0,0,.45);padding:8px 12px;border-radius:10px;font-size:14px}
  .pcs-mine{width:100%;height:100%;object-fit:contain}
  .pcs-nophoto{display:flex;flex-direction:column;align-items:center;gap:10px;font-size:54px;text-align:center}
  .pcs-nophoto span{font-size:14px;max-width:240px;color:#c9d6cb}
  .pcs-bottom{padding:16px 18px 0}
  .pcs-row{display:flex;align-items:center;justify-content:space-around}
  .pcs-side{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:24px;color:#fff;width:70px}
  .pcs-side span{font-size:11px;color:#c9d6cb}
  .pcs-shutter{width:78px;height:78px;border-radius:50%;border:4px solid #fff;display:flex;align-items:center;justify-content:center}
  .pcs-shutter i{width:62px;height:62px;border-radius:50%;background:#fff}
  .pcs-shutter:active i{transform:scale(.9)}
  .pcs-ask p{margin:0 0 10px;text-align:center;font-family:var(--serif);font-size:19px}
  .pcs-kinds{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
  .pcs-kinds button{display:flex;flex-direction:column;align-items:center;gap:4px;padding:14px 4px;border-radius:16px;background:#1d2a21;border:1px solid #33463a;font-size:28px;color:#fff}
  .pcs-kinds span{font-size:15px;font-weight:600}
  .pcs-retake{display:block;margin:12px auto 0;color:#c9d6cb;font-size:13px;text-decoration:underline}
  `;
  document.head.appendChild(s);
}

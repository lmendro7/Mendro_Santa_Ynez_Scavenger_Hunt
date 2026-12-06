/* Entry point: header, filters, the species list, tabs and startup. */
import { $, $$, esc, GROUPS, toast, prefs, savePrefs, on, emit, isIOS, isInstalled } from "./util.js";
import { SPECIES, BY_SCI, CHALLENGES, OBS, openDB, loadFinds, findsFor, photoURL } from "./store.js";
import { getRef, cachedRef, setImg } from "./refs.js";
import { stats, inSeason, badgeStatus } from "./game.js";
import { openSpecies, openLog, quickPhoto } from "./species.js";
import { showMapTab, showBadgesTab, showMoreTab, importFile } from "./views.js";
import { openIdentify } from "./identify.js";

const listEl = $("#list");
let filter = "all", query = "", tab = "list";

/* ---------- display prefs ---------- */
function applyDisplay() {
  document.body.classList.toggle("big", !!prefs.big);
  document.body.classList.toggle("dark", !!prefs.dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = prefs.dark ? "#141a14" : "#f6f1e4";
}
on("display", applyDisplay);

/* ---------- header ---------- */
function updateHeader() {
  const s = stats();
  const pct = s.total ? Math.round((s.found.size / s.total) * 100) : 0;
  $("#counts").textContent = `${s.found.size} of ${s.total} species · ★ ${s.points} pts`;
  $("#pct").textContent = pct + "%";
  $("#fill").style.width = pct + "%";
  const vw = $("#viewer");
  if (prefs.players.length > 1) {
    vw.hidden = false;
    vw.innerHTML = `<option value="*">Everyone</option>` +
      prefs.players.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    vw.value = prefs.players.includes(prefs.viewer) ? prefs.viewer : "*";
  } else { vw.hidden = true; }
  updateBanner();
}
$("#viewer").addEventListener("change", e => {
  prefs.viewer = e.target.value; savePrefs();
  emit("viewer");
});
on("viewer", () => { refreshCards(); updateHeader(); refreshTab(); });
on("players", updateHeader);

/* Keep finds safe. Phones can clear site data, and photos can't be recovered,
   so nudge for a backup after 10 new finds or when unsaved finds are 2 weeks old.
   On iPhone in Safari, also suggest adding the app to the Home Screen. */
const DAY = 864e5;
function backupDue() {
  const n = OBS.size - (prefs.backupCount || 0);
  if (n <= 0) return 0;
  if (n >= 10) return n;
  const since = prefs.backupAt || Math.min(...[...OBS.values()].map(o => o.ts || Date.now()));
  return Date.now() - since > 14 * DAY ? n : 0;
}
function updateBanner() {
  const b = $("#banner");
  const n = backupDue();
  if (n && !(prefs.backupSnooze > Date.now())) {
    b.hidden = false;
    b.innerHTML = `<span>\u{1F4BE} ${n} find${n > 1 ? "s" : ""} not backed up yet${prefs.backupAt ? "" : " (they're only on this device)"}.</span><button class="btn tiny" id="bkNow">Back up</button><button class="mini" id="bkLater" aria-label="Remind me later">✕</button>`;
    $("#bkNow").onclick = () => { emit("tab", "more"); setTimeout(() => $("#exp") && $("#exp").click(), 50); };
    $("#bkLater").onclick = () => { prefs.backupSnooze = Date.now() + 3 * DAY; savePrefs(); updateBanner(); };
  } else if (isIOS() && !isInstalled() && Date.now() - (prefs.installTipAt || 0) > 14 * DAY) {
    b.hidden = false;
    b.innerHTML = `<span>\u{1F4F2} Add this app to your Home Screen so Safari doesn't clear your finds: tap Share <span aria-hidden="true">⬆</span>, then "Add to Home Screen".</span><button class="mini" id="tipX" aria-label="Dismiss">✕</button>`;
    $("#tipX").onclick = () => { prefs.installTipAt = Date.now(); savePrefs(); updateBanner(); };
  } else b.hidden = true;
}
on("backup", updateBanner);

/* ---------- species list ---------- */
const io = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
  entries.forEach(e => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    loadThumb(+e.target.dataset.i);
  });
}, { rootMargin: "400px" }) : null;

function loadThumb(i) {
  const sp = SPECIES[i];
  const img = listEl.querySelector(`li[data-i="${i}"] img.r`);
  if (!img || img.src) return;
  const use = rec => { if (rec && rec.photos && rec.photos[0]) setImg(img, rec.photos[0].m); };
  const c = cachedRef(sp.sci);
  if (c) use(c); else getRef(sp.sci).then(use).catch(() => {});
}

function cardHTML(sp, i) {
  const g = GROUPS[sp.g] || {};
  return `
    <button class="thumb" data-act="open" aria-label="Open ${esc(sp.name)}">
      <span class="ph">${g.icon || "?"}</span><img class="r" alt="">
      <span class="mine" hidden><img alt=""></span>
    </button>
    <div class="b" data-act="open">
      <h3>${esc(sp.name)}</h3>
      <div class="sub">${esc(sp.sci)}</div>
      <p>${esc(sp.note)}</p>
      <div class="meta">
        ${sp.hazard ? '<span title="Can hurt you">⚠️ careful</span>' : ""}
        ${sp.protected ? '<span title="Protected">\u{1F6E1}️ protected</span>' : ""}
        ${inSeason(sp) ? '<span class="ins">in season</span>' : '<span class="oos">out of season</span>'}
      </div>
    </div>
    <div class="side">
      <span class="stamp" title="${sp.pts} point${sp.pts > 1 ? "s" : ""}">${"★".repeat(sp.pts)}</span>
      <div class="acts">
        <button class="btn log" data-act="log"></button>
        <button class="mini cam" data-act="cam" aria-label="Photo find">\u{1F4F7}</button>
      </div>
    </div>`;
}

function render() {
  const f = document.createDocumentFragment();
  SPECIES.forEach((sp, i) => {
    const li = document.createElement("li");
    li.dataset.i = i;
    li.innerHTML = cardHTML(sp, i);
    f.appendChild(li);
  });
  listEl.innerHTML = "";
  listEl.appendChild(f);
  $$("li", listEl).forEach(li => {
    if (io) io.observe(li); else loadThumb(+li.dataset.i);
  });
  refreshCards();
}

function refreshCard(li) {
  const sp = SPECIES[+li.dataset.i];
  const finds = findsFor(sp.sci);
  const n = finds.length;
  li.dataset.found = n ? "1" : "0";
  const log = li.querySelector(".log");
  log.textContent = n ? `✓${n > 1 ? " ×" + n : ""}` : "＋ Log";
  log.setAttribute("aria-label", n ? `Found ${n} time${n > 1 ? "s" : ""}, log another` : "Log a find");
  log.classList.toggle("on", !!n);
  const sub = li.querySelector(".sub");
  sub.textContent = n ? `Found ${new Date(finds[0].ts).toLocaleDateString(undefined, { month: "short", day: "numeric" })}${n > 1 ? ` · ${n} finds` : ""}` : sp.sci;
  sub.classList.toggle("fd", !!n);
  const withPhoto = finds.find(o => o.photo);
  const box = li.querySelector(".mine");
  if (withPhoto) {
    photoURL(withPhoto.id).then(u => { if (u) { box.querySelector("img").src = u; box.hidden = false; } });
  } else box.hidden = true;
}

function refreshCards() {
  $$("li", listEl).forEach(refreshCard);
  applyFilter();
}

function applyFilter() {
  const s = query.trim().toLowerCase();
  const m = new Date().getMonth() + 1;
  const ch = filter.startsWith("ch:") ? CHALLENGES.find(c => "ch:" + c.id === filter) : null;
  let shown = 0;
  $$("li", listEl).forEach(li => {
    const sp = SPECIES[+li.dataset.i];
    const found = li.dataset.found === "1";
    let ok = true;
    if (ch) ok = ch.species.includes(sp.sci);
    else if (filter === "found") ok = found;
    else if (filter === "todo") ok = !found;
    else if (filter === "season") ok = inSeason(sp, m);
    else if (filter === "hazard") ok = !!sp.hazard;
    else if (filter !== "all") ok = sp.g === filter;
    if (ok && s) ok = [sp.name, sp.sci, sp.note, sp.habitat.join(" "), sp.look].join(" ").toLowerCase().includes(s);
    li.classList.toggle("hide", !ok);
    if (ok) shown++;
  });
  $("#empty").hidden = shown > 0;
  const cc = $("#chchip");
  if (ch) { cc.hidden = false; cc.innerHTML = `${ch.emoji || "\u{1F3AF}"} ${esc(ch.name)} ✕`; }
  else cc.hidden = true;
}

function setFilter(f) {
  filter = f;
  $$("#chips .chip").forEach(c => c.classList.toggle("on", c.dataset.f === f));
  $("#chchip").classList.toggle("on", f.startsWith("ch:"));
  applyFilter();
  window.scrollTo({ top: 0 });
}
on("setfilter", setFilter);

function buildChips() {
  const groups = Object.entries(GROUPS).map(([k, g]) => `<button class="chip" data-f="${k}">${g.icon} ${g.label}</button>`).join("");
  $("#chips").innerHTML =
    `<button class="chip" id="chchip" hidden></button>` +
    `<button class="chip on" data-f="all">All</button>` +
    `<button class="chip" data-f="season">\u{1F4C5} In season</button>` +
    `<button class="chip" data-f="todo">To find</button>` +
    `<button class="chip" data-f="found">✓ Found</button>` + groups +
    `<button class="chip" data-f="hazard">⚠️ Dangers</button>`;
  $("#chips").addEventListener("click", e => {
    const c = e.target.closest(".chip"); if (!c) return;
    if (c.id === "chchip") { setFilter("all"); return; }
    setFilter(c.dataset.f);
  });
}

listEl.addEventListener("click", e => {
  const li = e.target.closest("li"); if (!li) return;
  const sp = SPECIES[+li.dataset.i];
  const t = e.target.closest("[data-act]");
  const act = t ? t.dataset.act : "open";
  if (act === "log") openLog(sp.sci);
  else if (act === "cam") quickPhoto(sp.sci);
  else openSpecies(sp.sci);
});

$("#q").addEventListener("input", e => { query = e.target.value; applyFilter(); });
$("#idBtn").addEventListener("click", openIdentify);

/* ---------- tabs ---------- */
function refreshTab() {
  if (tab === "badges") showBadgesTab();
  if (tab === "more") showMoreTab();
}
function showTab(t) {
  tab = t;
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + t));
  $$("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  document.body.dataset.tab = t;
  if (t === "map") showMapTab();
  refreshTab();
  window.scrollTo({ top: 0 });
}
on("tab", showTab);
$("#tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });

/* ---------- finds changed anywhere ---------- */
on("finds", ev => {
  if (ev && ev.find) {
    const sp = BY_SCI.get(ev.find.sp);
    const li = sp && listEl.querySelector(`li[data-i="${sp.i}"]`);
    if (li) refreshCard(li); else refreshCards();
    applyFilter();
  } else refreshCards();
  updateHeader();
  refreshTab();
});

$("#impFile").addEventListener("change", e => {
  const f = e.target.files && e.target.files[0];
  if (f) importFile(f);
});

window.addEventListener("online", () => toast("Back online"));
window.addEventListener("offline", () => toast("Offline: your finds still save"));

/* ---------- start ---------- */
async function boot() {
  applyDisplay();
  buildChips();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  try {
    await openDB();
    await loadFinds();
  } catch (e) {
    console.error(e);
    toast("Storage unavailable: finds won't be saved", 5000);
  }
  if (!SPECIES.length) { $("#counts").textContent = "No species data"; toast("data.js didn't load"); }
  // First run of this version: record badges already earned without announcing them.
  if (!prefs.badgesInit) {
    prefs.badges = badgeStatus(stats("*")).filter(b => b.done).map(b => b.id);
    prefs.badgesInit = true; savePrefs();
  }
  render();
  updateHeader();
  // PROTOTYPE, throwaway: camera-first logging, only with ?variant= in the URL.
  if (new URLSearchParams(location.search).has("variant") || /variant-/.test(location.hash)) import("./prototype-camera.js").then(m => m.start());
}
boot();

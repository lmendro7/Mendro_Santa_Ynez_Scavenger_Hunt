/* The Map, Badges and More tabs, plus backup / sharing. */
import { $, esc, GROUPS, KINDS, fmtDate, toast, prefs, savePrefs, emit, on, downloadBlob, blobToDataURL, saveFile, isIOS, isInstalled } from "./util.js";
import { SPECIES, BY_SCI, OBS, visibleFinds, get, put, saveFind, photoURL, AREA } from "./store.js";
import { makeMap, findMarker, findPopup, playerColor } from "./maps.js";
import { stats, badgeStatus, checkNewBadges } from "./game.js";
import { downloadAll } from "./refs.js";
import { openSpecies } from "./species.js";

/* ====================== Map tab ====================== */
let bigMap = null, bigLayer = null, mapBy = "group", mapGroup = "all", mapReady = null;

export async function showMapTab() {
  const host = $("#v-map");
  if (!mapReady) {
    host.innerHTML = `
      <div class="mapbar">
        <select id="mapGroup" aria-label="Group">
          <option value="all">All groups</option>
          ${Object.entries(GROUPS).map(([k, g]) => `<option value="${k}">${g.icon} ${g.label}</option>`).join("")}
        </select>
        <div class="seg small" id="mapBy">
          <button data-b="group" class="on">By group</button><button data-b="player">By player</button>
        </div>
        <span id="mapCount" class="dim"></span>
      </div>
      <div id="bigmap"></div>
      <div id="mapLegend" class="legend"></div>`;
    $("#mapGroup").onchange = e => { mapGroup = e.target.value; drawBig(); };
    $("#mapBy").onclick = e => {
      const b = e.target.closest("[data-b]"); if (!b) return;
      mapBy = b.dataset.b;
      host.querySelectorAll("#mapBy button").forEach(x => x.classList.toggle("on", x === b));
      drawBig();
    };
    mapReady = makeMap($("#bigmap"), { zoom: 10 }).then(m => { bigMap = m; drawBig(true); });
    on("finds", () => { if (bigMap) drawBig(); });
    on("viewer", () => { if (bigMap) drawBig(); });
  }
  await mapReady;
  if (bigMap) setTimeout(() => bigMap.invalidateSize(), 50);
}

function drawBig(fit) {
  if (!bigMap || !window.L) return;
  const L = window.L;
  if (bigLayer) bigLayer.remove();
  bigLayer = L.layerGroup();
  const list = visibleFinds().filter(o => o.lat != null && (mapGroup === "all" || (BY_SCI.get(o.sp) || {}).g === mapGroup));
  const pts = [];
  list.forEach(o => {
    const sp = BY_SCI.get(o.sp); if (!sp) return;
    const m = findMarker(L, o, { by: mapBy });
    m.bindPopup(() => findPopup(o, sp, () => openSpecies(o.sp)));
    if (m._accuracy) bigLayer.addLayer(m._accuracy);
    bigLayer.addLayer(m);
    pts.push([o.lat, o.lng]);
  });
  bigLayer.addTo(bigMap);
  const noLoc = visibleFinds().filter(o => o.lat == null).length;
  $("#mapCount").textContent = `${list.length} on map` + (noLoc ? ` · ${noLoc} without location` : "");
  if (fit) bigMap.invalidateSize();
  if (fit && pts.length) bigMap.fitBounds(pts, { maxZoom: 14, padding: [30, 30] });
  if (fit && !pts.length) bigMap.setView([AREA.lat, AREA.lng], 10);

  const leg = $("#mapLegend");
  if (mapBy === "group") leg.innerHTML = Object.values(GROUPS).map(g => `<span><i style="background:${g.color}"></i>${g.label}</span>`).join("");
  else leg.innerHTML = [...new Set(visibleFinds().map(o => o.who))].map(w => `<span><i style="background:${playerColor(w)}"></i>${esc(w)}</span>`).join("") || '<span class="dim">No finds yet</span>';
  if (!list.length && !pts.length) leg.innerHTML += '<div class="dim maphint">Your map of finds: everything you log with a location shows up here, with photo pins for finds you photographed.</div>';
}

/* ====================== Badges tab ====================== */
export function showBadgesTab() {
  const s = stats();
  const bs = badgeStatus(s);
  const earned = bs.filter(b => b.done && !b.challenge).length;
  const regular = bs.filter(b => !b.challenge);
  const chs = bs.filter(b => b.challenge);
  $("#v-badges").innerHTML = `
    <div class="score">
      <div><b>${s.points}</b><span>points</span></div>
      <div><b>${s.found.size}</b><span>of ${s.total} species</span></div>
      <div><b>${earned}</b><span>of ${regular.length} badges</span></div>
    </div>
    <div class="groups">
      ${Object.entries(s.byGroup).map(([k, g]) => `
        <div class="grp"><span>${GROUPS[k].icon} ${GROUPS[k].label}</span>
          <div class="bar sm"><i style="width:${Math.round((g.found / g.total) * 100)}%;background:${GROUPS[k].color}"></i></div>
          <b>${g.found}/${g.total}</b></div>`).join("")}
    </div>
    <h3 class="sec">Challenges</h3>
    <div class="chs">
      ${chs.map(b => `
        <button class="ch ${b.done ? "done" : ""}" data-ch="${esc(b.challenge.id)}">
          <span class="ce">${b.e}</span>
          <span class="cb"><b>${esc(b.name)}</b><small>${esc(b.challenge.desc)}</small>
            <span class="bar sm"><i style="width:${Math.round((b.have / b.need) * 100)}%"></i></span></span>
          <span class="cn">${b.have}/${b.need}</span>
        </button>`).join("")}
    </div>
    <h3 class="sec">Badges</h3>
    <div class="badges">
      ${regular.map(b => `
        <div class="badge ${b.done ? "done" : ""}" title="${esc(b.desc)}">
          <div class="be">${b.e}</div><b>${esc(b.name)}</b><small>${esc(b.desc)}</small>
          ${b.done ? "" : `<span class="bp">${b.have}/${b.need}</span>`}
        </div>`).join("")}
    </div>`;
  $("#v-badges").querySelector(".chs").onclick = e => {
    const c = e.target.closest("[data-ch]"); if (!c) return;
    emit("setfilter", "ch:" + c.dataset.ch);
    emit("tab", "list");
  };
}

/* ====================== More tab ====================== */
/* The public address, used for sharing even when the app runs from a copy elsewhere.
   icons/app-qr.svg encodes this same link. */
const APP_URL = "https://lmendro7.github.io/Mendro_Santa_Ynez_Scavenger_Hunt/";
export function showMoreTab() {
  const s = stats("*");
  const unsaved = OBS.size - (prefs.backupCount || 0);
  $("#v-more").innerHTML = `
    <section class="card appshare">
      <h3>Share this app</h3>
      <p class="dim">Send the link to family and friends, or let them scan the code from your screen.</p>
      <div class="applink">
        <img src="icons/app-qr.svg" alt="QR code for the app's link" width="132" height="132">
        <div>
          <a href="${APP_URL}" target="_blank" rel="noopener" id="appUrl">${APP_URL.replace(/^https:\/\//, "").replace(/\/$/, "")}</a>
          <div class="applinkbtns">
            <button class="btn" id="copyApp">\u{1F4CB} Copy link</button>
            ${navigator.share ? `<button class="btn" id="shareApp">\u{1F4E4} Share</button>` : ""}
          </div>
        </div>
      </div>
    </section>

    <section class="card">
      <h3>Players</h3>
      <p class="dim">Hunting as a family or team on one phone? Add each person. New finds are logged as the selected player.</p>
      <div class="players">
        ${prefs.players.map(p => `
          <div class="player"><span class="dot" style="background:${playerColor(p)}"></span>
            <button class="pname ${p === prefs.player ? "on" : ""}" data-pick="${esc(p)}">${esc(p)}${p === prefs.player ? " ✓" : ""}</button>
            <button class="mini" data-ren="${esc(p)}" aria-label="Rename">✎</button>
            ${prefs.players.length > 1 ? `<button class="mini" data-rm="${esc(p)}" aria-label="Remove">✕</button>` : ""}
          </div>`).join("")}
      </div>
      <button class="btn" id="addPlayer">＋ Add player</button>
    </section>

    <section class="card">
      <h3>Share &amp; back up</h3>
      <ul class="safe" id="safe">
        <li class="${prefs.backupAt && unsaved < 1 ? "ok" : unsaved >= 1 ? "warn" : ""}">${prefs.backupAt
          ? `Last backup ${fmtDate(prefs.backupAt, false)}${unsaved >= 1 ? ` · ${unsaved} new find${unsaved > 1 ? "s" : ""} since` : " · up to date"}.`
          : OBS.size ? `Not backed up yet. ${OBS.size} find${OBS.size > 1 ? "s are" : " is"} only on this device.` : "Nothing to back up yet."}</li>
        <li id="persist">Checking storage…</li>
        ${isIOS() && !isInstalled() ? `<li class="warn">On iPhone, Safari can clear a website's saved data if it isn't opened for a few weeks. <b>Add this app to your Home Screen</b> (tap Share <span aria-hidden="true">⬆</span>, then "Add to Home Screen") to keep your finds safe.</li>` : ""}
      </ul>
      <div class="grid2">
        <button class="btn" id="exp">⬇ Full backup<small>finds + photos${matchMedia("(pointer: coarse)").matches ? ", save to Files or Drive" : ""}</small></button>
        <button class="btn" id="imp">⬆ Restore / import<small>backup or shared finds</small></button>
        <button class="btn" id="shareFinds">\u{1F4E4} Share finds<small>small file, no photos</small></button>
        <button class="btn" id="card">\u{1F5BC}️ Summary card<small>image to send family</small></button>
      </div>
      <p class="dim small">To see everyone's finds on one map: each person taps <b>Share finds</b> and sends the file; the others tap <b>Restore / import</b>. Photos and finds are otherwise stored only on this device.</p>
    </section>

    <section class="card">
      <h3>Offline</h3>
      <p class="dim">Save reference photos for every species before you head out of signal range. Maps also work offline for areas you've already viewed.</p>
      <button class="btn" id="dlAll">⬇ Save reference photos for offline</button>
      <div class="bar sm" id="dlBar" hidden><i></i></div>
      <p class="dim small" id="dlStat">${prefs.offline ? "Last saved " + fmtDate(prefs.offline, false) + "." : ""}</p>
      <p class="dim small" id="storage"></p>
    </section>

    <section class="card">
      <h3>Display</h3>
      <label class="sw2"><input type="checkbox" id="optBig" ${prefs.big ? "checked" : ""}> Larger text</label>
      <label class="sw2"><input type="checkbox" id="optDark" ${prefs.dark ? "checked" : ""}> Dark mode (for dusk and night walks)</label>
      <label class="sw2"><input type="checkbox" id="optLoc" ${prefs.saveLoc ? "checked" : ""}> Add my location to new finds automatically</label>
    </section>

    <section class="card">
      <h3>⚠️ Learn these first</h3>
      <p class="dim">Things on the list that can hurt you. Look, photograph from a distance, don't touch.</p>
      <div class="hz">
        ${SPECIES.filter(x => x.hazard).map(x => `<button class="hzi" data-sp="${esc(x.sci)}"><b>${esc(x.name)}</b><small>${esc(x.hazard)}</small></button>`).join("")}
      </div>
    </section>

    <section class="card">
      <h3>About</h3>
      <p class="dim small">${SPECIES.length} species${SPECIES.skipped ? ` (${SPECIES.skipped} bad rows skipped)` : ""} · ${s.finds.length} finds on this device.
      Reference photos from <a href="https://www.inaturalist.org" target="_blank" rel="noopener">iNaturalist</a> (each photo credited to its photographer);
      summaries from <a href="https://en.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a>;
      maps &copy; OpenStreetMap contributors, OpenTopoMap, Esri.</p>
    </section>`;

  const root = $("#v-more");
  root.querySelector(".players").onclick = e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.pick) { prefs.player = t.dataset.pick; savePrefs(); showMoreTab(); toast(`Logging as ${prefs.player}`); }
    if (t.dataset.ren) renamePlayer(t.dataset.ren);
    if (t.dataset.rm) removePlayer(t.dataset.rm);
  };
  $("#addPlayer").onclick = () => {
    const n = (prompt("Player name") || "").trim().slice(0, 24);
    if (!n) return;
    if (prefs.players.includes(n)) { toast("That name is taken"); return; }
    prefs.players.push(n); savePrefs(); emit("players"); showMoreTab();
  };
  $("#exp").onclick = exportBackup;
  $("#imp").onclick = () => { $("#impFile").value = ""; $("#impFile").click(); };
  $("#shareFinds").onclick = shareFinds;
  $("#card").onclick = summaryCard;
  $("#copyApp").onclick = async () => {
    try { await navigator.clipboard.writeText(APP_URL); toast("Link copied"); }
    catch (e) { prompt("Copy this link:", APP_URL); }
  };
  if ($("#shareApp")) $("#shareApp").onclick = () =>
    navigator.share({ title: "Mendro Scavenger Hunt", text: "A nature scavenger hunt for the Santa Ynez area", url: APP_URL }).catch(() => {});
  $("#dlAll").onclick = runOffline;
  $("#optBig").onchange = e => { prefs.big = e.target.checked; savePrefs(); emit("display"); };
  $("#optDark").onchange = e => { prefs.dark = e.target.checked; savePrefs(); emit("display"); };
  $("#optLoc").onchange = e => { prefs.saveLoc = e.target.checked; savePrefs(); };
  root.querySelector(".hz").onclick = e => { const b = e.target.closest("[data-sp]"); if (b) openSpecies(b.dataset.sp); };
  const ps = $("#persist");
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then(async ok => {
      if (!ok && navigator.storage.persist) ok = await navigator.storage.persist().catch(() => false);
      ps.className = ok ? "ok" : "";
      ps.textContent = ok ? "This browser has agreed not to clear your finds."
        : "This browser may clear saved data if the device runs low on space. Regular backups keep your finds safe.";
    }).catch(() => ps.remove());
  } else ps.remove();
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(est => {
      $("#storage").textContent = `Using ${((est.usage || 0) / 1048576).toFixed(1)} MB on this device.`;
    }).catch(() => {});
  }
}

async function renamePlayer(old) {
  const n = (prompt("Rename player", old) || "").trim().slice(0, 24);
  if (!n || n === old) return;
  if (prefs.players.includes(n)) { toast("That name is taken"); return; }
  prefs.players = prefs.players.map(p => (p === old ? n : p));
  if (prefs.player === old) prefs.player = n;
  if (prefs.viewer === old) prefs.viewer = n;
  savePrefs();
  for (const o of OBS.values()) if (o.who === old) { o.who = n; await put("obs", o.id, o); }
  emit("players"); emit("finds", { type: "rename" });
  showMoreTab();
}

function removePlayer(p) {
  const count = [...OBS.values()].filter(o => o.who === p).length;
  if (!confirm(`Remove ${p} from the player list?` + (count ? ` Their ${count} find${count > 1 ? "s" : ""} stay on this device.` : ""))) return;
  prefs.players = prefs.players.filter(x => x !== p);
  if (prefs.player === p) prefs.player = prefs.players[0];
  if (prefs.viewer === p) prefs.viewer = "*";
  savePrefs(); emit("players"); emit("viewer");
  showMoreTab();
}

/* ---------- backup / restore / share ---------- */
const stamp = () => new Date().toISOString().slice(0, 10);

async function exportBackup() {
  try {
    toast("Preparing backup…");
    const obs = [...OBS.values()];
    const photos = {};
    for (const o of obs) {
      if (!o.photo) continue;
      const b = await get("photos", o.id);
      if (b) photos[o.id] = await blobToDataURL(b);
    }
    const out = { app: "mendro-hunt", v: 2, kind: "backup", exported: new Date().toISOString(), players: prefs.players, obs, photos };
    const how = await saveFile(new Blob([JSON.stringify(out)], { type: "application/json" }), `mendro-hunt-backup-${stamp()}.json`);
    if (how === "cancelled") { toast("Backup not saved"); return; }
    prefs.backupCount = OBS.size; prefs.backupAt = Date.now(); savePrefs();
    emit("backup");
    toast(`Backup saved: ${obs.length} finds, ${Object.keys(photos).length} photos`);
  } catch (e) { console.error(e); toast("Backup failed"); }
}

async function shareFinds() {
  const mine = [...OBS.values()].filter(o => o.src !== "import").map(o => Object.assign({}, o, { photo: false }));
  if (!mine.length) { toast("No finds to share yet"); return; }
  const out = { app: "mendro-hunt", v: 2, kind: "finds", exported: new Date().toISOString(), obs: mine };
  const name = `mendro-finds-${(prefs.player || "me").replace(/\W+/g, "-").toLowerCase()}-${stamp()}.json`;
  const file = new File([JSON.stringify(out)], name, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Mendro Hunt finds" }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  downloadBlob(file, name);
  toast("Saved the finds file. Send it to your team.");
}

export async function importFile(f) {
  let j;
  try { j = JSON.parse(await f.text()); } catch (e) { toast("That isn't a Mendro Hunt file"); return; }
  if (!j || (j.app && j.app !== "mendro-hunt")) { toast("That isn't a Mendro Hunt file"); return; }
  let added = 0, skipped = 0, photos = 0;
  try {
    if (j.v === 2 && Array.isArray(j.obs)) {
      const isShare = j.kind === "finds";
      for (const raw of j.obs) {
        if (!raw || !raw.id || !BY_SCI.has(raw.sp)) { skipped++; continue; }
        if (OBS.has(raw.id)) { skipped++; continue; }
        const o = Object.assign({}, raw, { src: isShare ? "import" : raw.src || "me" });
        let blob = null;
        if (!isShare && j.photos && j.photos[o.id]) {
          blob = await (await fetch(j.photos[o.id])).blob(); photos++;
        } else o.photo = false;
        await saveFind(o, blob);
        if (o.who && !prefs.players.includes(o.who)) prefs.players.push(o.who);
        added++;
      }
    } else if (j.photos && typeof j.photos === "object") {
      // Version 1 backup: one photo per species, keyed by scientific name.
      for (const [sci, data] of Object.entries(j.photos)) {
        if (!BY_SCI.has(sci)) { skipped++; continue; }
        const blob = await (await fetch(data)).blob();
        const ts = j.exported ? Date.parse(j.exported) || Date.now() : Date.now();
        await saveFind({ id: "o_" + ts.toString(36) + "_" + Math.random().toString(36).slice(2, 8), sp: sci, ts,
          lat: null, lng: null, acc: null, note: "", kind: "seen", who: prefs.player, photo: true, src: "me" }, blob);
        added++; photos++;
      }
    } else { toast("Nothing to import in that file"); return; }
  } catch (e) {
    console.error(e);
    toast(`Import stopped after ${added} finds`);
  }
  savePrefs(); emit("players");
  checkNewBadges();
  toast(`Imported ${added} find${added === 1 ? "" : "s"}` + (photos ? `, ${photos} photos` : "") + (skipped ? ` (${skipped} already here or unknown)` : ""), 3500);
  if ($("#v-more").classList.contains("on")) showMoreTab();
}

/* ---------- summary card ---------- */
async function summaryCard() {
  const s = stats();
  const W = 1080, H = 1350, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#14301f"); grad.addColorStop(1, "#0b140f");
  x.fillStyle = grad; x.fillRect(0, 0, W, H);
  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", Roboto, sans-serif`;
  x.fillStyle = "#7ed08a"; x.font = font(700, 44); x.fillText("MENDRO SCAVENGER HUNT", 80, 130);
  x.fillStyle = "#93ab9d"; x.font = font(500, 36);
  const who = prefs.viewer === "*" ? (prefs.players.length > 1 ? "Team: " + prefs.players.join(", ") : prefs.player) : prefs.viewer;
  x.fillText(`${who} · ${new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`, 80, 185);
  x.fillStyle = "#e9f1eb"; x.font = font(800, 220); x.fillText(String(s.found.size), 72, 430);
  const w1 = x.measureText(String(s.found.size)).width;
  x.font = font(600, 60); x.fillStyle = "#93ab9d"; x.fillText(`/ ${s.total} species`, 92 + w1, 430);
  x.fillStyle = "#f2c14e"; x.font = font(700, 64); x.fillText(`★ ${s.points} points`, 80, 530);
  const earned = badgeStatus(s).filter(b => b.done && !b.challenge);
  x.fillStyle = "#e9f1eb"; x.font = font(600, 48); x.fillText(`${earned.length} badges`, 560, 530);
  let y = 640;
  for (const [k, g] of Object.entries(s.byGroup)) {
    const G = GROUPS[k];
    x.font = font(500, 46); x.fillStyle = "#e9f1eb"; x.fillText(`${G.icon}  ${G.label}`, 80, y);
    x.textAlign = "right"; x.fillText(`${g.found}/${g.total}`, W - 80, y); x.textAlign = "left";
    x.fillStyle = "#22322a"; x.fillRect(80, y + 22, W - 160, 16);
    x.fillStyle = G.color; x.fillRect(80, y + 22, (W - 160) * (g.found / g.total), 16);
    y += 100;
  }
  x.font = font(400, 64);
  x.fillText(earned.slice(-12).map(b => b.e).join(" "), 80, H - 90);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  const file = new File([blob], `mendro-hunt-${stamp()}.png`, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Our scavenger hunt" }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  downloadBlob(file, file.name);
}

/* ---------- offline download ---------- */
async function runOffline() {
  if (!navigator.onLine) { toast("Connect to the internet first"); return; }
  const btn = $("#dlAll"), bar = $("#dlBar"), stat = $("#dlStat");
  btn.disabled = true; bar.hidden = false;
  try {
    const r = await downloadAll((done, total, phase) => {
      bar.firstElementChild.style.width = Math.round((done / Math.max(1, total)) * 100) + "%";
      stat.textContent = phase === "info" ? `Looking up species ${done}/${total}…` : `Saving photos ${done}/${total}…`;
    });
    prefs.offline = Date.now(); savePrefs();
    stat.textContent = `Done: ${r.photos} of ${r.total} photos saved for ${r.species} species.`;
  } catch (e) {
    stat.textContent = "Stopped. Check your connection and try again.";
  } finally { btn.disabled = false; }
}

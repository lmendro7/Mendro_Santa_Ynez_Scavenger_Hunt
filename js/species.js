/* Species detail sheet and the "log a find" sheet. */
import { $, $$, esc, GROUPS, KINDS, MONTHS, fmtDate, uid, toast, prefs, savePrefs, on, shrinkImage } from "./util.js";
import { BY_SCI, findsFor, saveFind, deleteFind, removePhoto, photoURL, dropPhotoURL } from "./store.js";
import { getRef, getAbout, setImg } from "./refs.js";
import { makeMap, findMarker, findPopup, locate, playerColor } from "./maps.js";
import { openSheet, openGallery } from "./ui.js";
import { inSeason, checkNewBadges } from "./game.js";

/* ---------- photo picking (camera or library) ---------- */
const camInput = $("#file"), libInput = $("#pickFile");
let pickResolve = null;
export function pick(fromCamera) {
  const input = fromCamera ? camInput : libInput;
  return new Promise(res => {
    pickResolve = res;
    input.value = "";
    input.click();
  });
}
[camInput, libInput].forEach(input => input.addEventListener("change", () => {
  const f = input.files && input.files[0];
  const r = pickResolve; pickResolve = null;
  if (r) r(f || null);
}));

/* Card shortcut: open the camera right away, then the log sheet with the photo. */
export async function quickPhoto(sci) {
  const f = await pick(true);
  if (!f) return;
  try { openLog(sci, null, await shrinkImage(f)); }
  catch (e) { toast("Couldn't read that photo"); }
}

/* ---------- species sheet ---------- */
export function seasonBar(sp) {
  const now = new Date().getMonth() + 1;
  return '<div class="season" aria-label="Season">' + MONTHS.map((m, i) =>
    `<span class="${sp.months.includes(i + 1) ? "in" : ""}${i + 1 === now ? " now" : ""}">${m[0]}</span>`).join("") + "</div>";
}

export function openSpecies(sci) {
  const sp = BY_SCI.get(sci);
  if (!sp) return;
  const g = GROUPS[sp.g] || {};
  const body = `
    <div class="gal" data-gal><div class="gal-ph">${g.icon || ""}</div></div>
    <div class="sp-head">
      <div class="sp-name">${esc(sp.name)}</div>
      <div class="sp-sci">${esc(sp.sci)}</div>
      <div class="tags">
        <span class="tag">${g.icon} ${esc(g.label)}</span>
        <span class="tag pts">★ ${sp.pts} pt${sp.pts > 1 ? "s" : ""}</span>
        ${sp.habitat.map(h => `<span class="tag">${esc(h)}</span>`).join("")}
        ${inSeason(sp) ? '<span class="tag ins">In season now</span>' : ""}
      </div>
      ${seasonBar(sp)}
    </div>
    ${sp.hazard ? `<div class="box warn"><b>⚠️ Careful</b>${esc(sp.hazard)}</div>` : ""}
    ${sp.protected ? `<div class="box prot"><b>\u{1F6E1}️ Protected</b>${esc(sp.protected)}</div>` : ""}
    ${sp.look ? `<div class="box look"><b>\u{1F441}️ Look-alike</b>${esc(sp.look)}</div>` : ""}
    <p class="sp-note">${esc(sp.note)}</p>
    <div class="actions">
      <button class="btn pri" data-act="log">＋ Log a find</button>
      <button class="btn" data-act="photo">\u{1F4F7} Photo find</button>
    </div>
    <h3 class="sec">Finds <span data-count></span></h3>
    <div class="finds" data-finds></div>
    <h3 class="sec">Where you found it</h3>
    <p class="mapnote dim" data-mapnote></p>
    <div class="minimap" data-map></div>
    <h3 class="sec">About</h3>
    <div class="about" data-about><span class="dim">Loading…</span></div>
    <div class="links">
      ${sp.inat ? `<a class="btn" target="_blank" rel="noopener" href="https://www.inaturalist.org/taxa/${sp.inat}">iNaturalist page</a>` : ""}
      <a class="btn" target="_blank" rel="noopener" href="https://en.wikipedia.org/wiki/${encodeURIComponent((sp.wiki || sp.sci).replace(/ /g, "_"))}">Wikipedia</a>
      <a class="btn" target="_blank" rel="noopener" href="https://www.inaturalist.org/observations/upload">Share a find on iNaturalist</a>
    </div>`;

  let map = null, mineLayer = null, unsub = false, stopListening = null;

  openSheet({
    title: sp.name, body, cls: "sp",
    onClose() { unsub = true; if (stopListening) stopListening(); if (map) map.remove(); },
    onMount({ el }) {
      el.querySelector('[data-act="log"]').onclick = () => openLog(sci);
      el.querySelector('[data-act="photo"]').onclick = () => quickPhoto(sci);

      // Reference gallery.
      getRef(sci).then(rec => {
        const gal = el.querySelector("[data-gal]");
        if (!rec || !rec.photos || !rec.photos.length) {
          gal.innerHTML = `<div class="gal-ph">${g.icon || ""}<small>No reference photo yet${navigator.onLine ? "" : " (offline)"}</small></div>`;
          return;
        }
        gal.innerHTML = rec.photos.map((p, i) => `<button class="gal-i" data-i="${i}"><img alt=""></button>`).join("");
        $$(".gal-i img", gal).forEach((img, i) => setImg(img, rec.photos[i].m));
        gal.onclick = e => {
          const b = e.target.closest(".gal-i");
          if (!b) return;
          openGallery(rec.photos.map(p => ({
            url: p.l, fallback: p.m,
            cap: `<b>${esc(sp.name)}</b> · <i>${esc(sp.sci)}</i><br><small>${esc(p.a)}</small>`
          })), +b.dataset.i);
        };
      });

      getAbout(sci).then(a => {
        const box = el.querySelector("[data-about]");
        box.innerHTML = a ? `<p>${esc(a.text)}</p>${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">Read more on Wikipedia</a>` : ""}`
                          : `<span class="dim">${navigator.onLine ? "No summary found." : "Summary needs a connection."}</span>`;
      }).catch(() => { el.querySelector("[data-about]").innerHTML = '<span class="dim">Couldn\'t load the summary.</span>'; });

      const renderFinds = () => {
        if (unsub) return;
        const list = findsFor(sci);
        el.querySelector("[data-count]").textContent = list.length ? `(${list.length})` : "";
        const box = el.querySelector("[data-finds]");
        if (!list.length) {
          box.innerHTML = '<p class="dim">Not found yet. Photos are optional: tap Log a find when you spot it, hear it, or find its tracks.</p>';
        } else {
          box.innerHTML = list.map(o => `
            <div class="find" data-id="${esc(o.id)}">
              <button class="fthumb" data-act="view">${o.photo ? '<img alt="">' : `<span>${KINDS[o.kind] ? KINDS[o.kind].icon : "✓"}</span>`}</button>
              <div class="fb">
                <div class="fl1">${KINDS[o.kind] ? KINDS[o.kind].label : "Seen"} · ${esc(fmtDate(o.ts))}</div>
                <div class="fl2"><span class="who" style="--c:${playerColor(o.who)}">${esc(o.who || "")}</span>
                  ${o.lat != null ? `· \u{1F4CD} ${o.lat.toFixed(4)}, ${o.lng.toFixed(4)}` : "· no location"}
                  ${o.src === "import" ? "· shared" : ""}</div>
                ${o.note ? `<div class="fnote">${esc(o.note)}</div>` : ""}
              </div>
              <div class="fact">
                <button class="mini" data-act="edit" aria-label="Edit">✎</button>
                <button class="mini" data-act="del" aria-label="Delete">\u{1F5D1}</button>
              </div>
            </div>`).join("");
          list.forEach(o => {
            if (!o.photo) return;
            photoURL(o.id).then(u => { const im = box.querySelector(`[data-id="${CSS.escape(o.id)}"] img`); if (u && im) im.src = u; });
          });
        }
        drawMine();
      };

      el.querySelector("[data-finds]").addEventListener("click", async e => {
        const row = e.target.closest(".find"); if (!row) return;
        const act = e.target.closest("[data-act]") && e.target.closest("[data-act]").dataset.act;
        const list = findsFor(sci);
        const o = list.find(x => x.id === row.dataset.id); if (!o) return;
        if (act === "edit") openLog(sci, o);
        if (act === "del") {
          if (!confirm(`Delete this find of ${sp.name}${o.photo ? " and its photo" : ""}? This can't be undone.`)) return;
          try { await deleteFind(o); dropPhotoURL(o.id); toast("Find deleted"); }
          catch (err) { toast("Couldn't delete that find"); }
        }
        if (act === "view") {
          const withPhotos = list.filter(x => x.photo);
          const urls = await Promise.all(withPhotos.map(x => photoURL(x.id)));
          const n = withPhotos.indexOf(o);
          if (n < 0) { openLog(sci, o); return; }
          openGallery(withPhotos.map((x, i) => ({ url: urls[i], cap: `<b>${esc(sp.name)}</b> · ${esc(x.who)} · ${esc(fmtDate(x.ts))}${x.note ? "<br>" + esc(x.note) : ""}` })), n);
        }
      });

      // Map: only this player's / team's own finds, as an index of where it was found.
      const mapEl = el.querySelector("[data-map]");
      function drawMine() {
        if (!map || !window.L) return;
        if (mineLayer) mineLayer.remove();
        mineLayer = window.L.layerGroup();
        const pts = [];
        findsFor(sci).filter(o => o.lat != null).forEach(o => {
          const m = findMarker(window.L, o, { by: "player" });
          m.bindPopup(() => findPopup(o, sp));
          if (m._accuracy) mineLayer.addLayer(m._accuracy);
          mineLayer.addLayer(m);
          pts.push([o.lat, o.lng]);
        });
        mineLayer.addTo(map);
        const note = el.querySelector("[data-mapnote]");
        const noLoc = findsFor(sci).filter(o => o.lat == null).length;
        note.textContent = pts.length
          ? `${pts.length} spot${pts.length > 1 ? "s" : ""} on the map` + (noLoc ? ` · ${noLoc} find${noLoc > 1 ? "s" : ""} without a location` : "")
          : "Finds you log with a location appear here.";
        if (pts.length) { map.invalidateSize(); map.fitBounds(pts, { maxZoom: 15, padding: [30, 30] }); }
      }
      makeMap(mapEl, { zoom: 10 }).then(m => {
        if (unsub) { if (m) m.remove(); return; }
        map = m;
        drawMine();
      });

      renderFinds();
      stopListening = on("finds", renderFinds);
    }
  });
}

/* ---------- log / edit a find ---------- */
function localInput(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function openLog(sci, existing = null, photoBlob = null) {
  const sp = BY_SCI.get(sci);
  if (!sp) return;
  const o = existing ? Object.assign({}, existing) : {
    id: uid(), sp: sci, ts: Date.now(), lat: null, lng: null, acc: null, note: "",
    kind: sp.g === "M" ? "seen" : "seen", who: prefs.player, photo: false, src: "me"
  };
  let newPhoto = photoBlob, dropPhoto = false, previewURL = null;
  let map = null, marker = null, accCircle = null, closed = false;

  const players = prefs.players.includes(o.who) ? prefs.players : prefs.players.concat(o.who ? [o.who] : []);
  const body = `
    <div class="logsp"><b>${esc(sp.name)}</b> <i>${esc(sp.sci)}</i></div>
    <div class="seg" data-kind>
      ${Object.entries(KINDS).map(([k, v]) => `<button data-k="${k}" class="${o.kind === k ? "on" : ""}">${v.icon} ${v.label}</button>`).join("")}
    </div>
    <p class="hint2" data-kindhint></p>
    <div class="photo-row">
      <div class="pprev" data-prev></div>
      <div class="pbtns">
        <button class="btn" data-act="cam">\u{1F4F7} Camera</button>
        <button class="btn" data-act="lib">\u{1F5BC}️ Library</button>
        <button class="btn ghost" data-act="rmphoto" hidden>Remove photo</button>
        <small class="dim">A photo is optional.</small>
      </div>
    </div>
    <label class="fld"><span>When</span><input type="datetime-local" data-when value="${localInput(o.ts)}"></label>
    <div class="fld"><span>Where</span>
      <div class="locline"><span data-locstat class="dim"></span>
        <button class="mini txt" data-act="locate">\u{1F4CD} Use my location</button>
        <button class="mini txt" data-act="noloc">Clear</button></div>
      <div class="minimap small" data-map></div>
      <small class="dim">Tap the map or drag the pin to fix the spot.</small>
    </div>
    ${players.length > 1 ? `<label class="fld"><span>Who</span><select data-who>${players.map(p => `<option ${p === o.who ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>` : ""}
    <label class="fld"><span>Notes</span><textarea data-note rows="3" placeholder="What was it doing? Trail name? Anything special?">${esc(o.note)}</textarea></label>
    <div class="savebar">
      ${existing ? '<button class="btn danger" data-act="delete">Delete</button>' : ""}
      <button class="btn pri big" data-act="save">${existing ? "Save changes" : "✓ Save find"}</button>
    </div>`;

  const sheet = openSheet({
    title: existing ? "Edit find" : "Log a find", body, cls: "log",
    onClose() { closed = true; if (map) map.remove(); if (previewURL) URL.revokeObjectURL(previewURL); },
    onMount({ el }) {
      const q = s => el.querySelector(s);
      const kindHint = { seen: "You saw it yourself.", heard: "You heard its call or song.", sign: "Tracks, scat, a nest, burrow, shed skin or feathers." };
      const setKind = k => {
        o.kind = k;
        $$("[data-k]", el).forEach(b => b.classList.toggle("on", b.dataset.k === k));
        q("[data-kindhint]").textContent = kindHint[k];
      };
      q("[data-kind]").onclick = e => { const b = e.target.closest("[data-k]"); if (b) setKind(b.dataset.k); };
      setKind(o.kind);

      // Photo preview.
      const showPreview = async () => {
        const box = q("[data-prev]");
        let u = null;
        if (newPhoto) { if (previewURL) URL.revokeObjectURL(previewURL); previewURL = u = URL.createObjectURL(newPhoto); }
        else if (o.photo && !dropPhoto) u = await photoURL(o.id);
        box.innerHTML = u ? `<img src="${u}" alt="">` : `<span>${(GROUPS[sp.g] || {}).icon || ""}</span>`;
        box.classList.toggle("has", !!u);
        q('[data-act="rmphoto"]').hidden = !u;
      };
      const takePhoto = async cam => {
        const f = await pick(cam);
        if (!f) return;
        try { newPhoto = await shrinkImage(f); dropPhoto = false; showPreview(); }
        catch (e) { toast("Couldn't read that photo"); }
      };
      q('[data-act="cam"]').onclick = () => takePhoto(true);
      q('[data-act="lib"]').onclick = () => takePhoto(false);
      q('[data-act="rmphoto"]').onclick = () => { newPhoto = null; dropPhoto = true; showPreview(); };
      showPreview();

      // Location.
      const stat = q("[data-locstat]");
      const showLoc = () => {
        if (o.lat == null) stat.textContent = "No location saved";
        else stat.textContent = `${o.lat.toFixed(5)}, ${o.lng.toFixed(5)}` + (o.acc ? ` (±${o.acc} m)` : " (placed by hand)");
        if (!map || !window.L) return;
        if (o.lat == null) { if (marker) { marker.remove(); marker = null; } if (accCircle) { accCircle.remove(); accCircle = null; } return; }
        const ll = [o.lat, o.lng];
        if (!marker) {
          marker = window.L.marker(ll, { draggable: true }).addTo(map);
          marker.on("dragend", () => { const p = marker.getLatLng(); o.lat = p.lat; o.lng = p.lng; o.acc = null; showLoc(); });
        } else marker.setLatLng(ll);
        if (accCircle) { accCircle.remove(); accCircle = null; }
        if (o.acc && o.acc < 5000) accCircle = window.L.circle(ll, { radius: o.acc, weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
        map.setView(ll, Math.max(map.getZoom(), 15));
      };
      const getLoc = async () => {
        stat.textContent = "Finding your location…";
        const p = await locate();
        if (closed) return;
        if (p) { o.lat = p.lat; o.lng = p.lng; o.acc = p.acc; }
        else toast("Couldn't get your location. Tap the map to place it.");
        showLoc();
      };
      q('[data-act="locate"]').onclick = getLoc;
      q('[data-act="noloc"]').onclick = () => { o.lat = o.lng = o.acc = null; showLoc(); };
      makeMap(q("[data-map]"), { zoom: o.lat != null ? 15 : 10, center: o.lat != null ? [o.lat, o.lng] : null }).then(m => {
        if (closed) { if (m) m.remove(); return; }
        map = m;
        if (map) map.on("click", e => { o.lat = e.latlng.lat; o.lng = e.latlng.lng; o.acc = null; showLoc(); });
        showLoc();
      });
      showLoc();
      if (!existing && prefs.saveLoc) getLoc();

      // Save / delete.
      q('[data-act="save"]').onclick = async () => {
        const w = q("[data-when]").value;
        if (w) { const t = new Date(w).getTime(); if (!isNaN(t)) o.ts = t; }
        o.note = q("[data-note]").value.trim();
        const who = q("[data-who]");
        if (who) o.who = who.value;
        if (who) { prefs.player = o.who; savePrefs(); }
        try {
          if (dropPhoto && o.photo && !newPhoto) { await removePhoto(o); dropPhotoURL(o.id); }
          if (newPhoto) dropPhotoURL(o.id);
          await saveFind(o, newPhoto);
          toast(existing ? "Find updated" : `✓ ${sp.name} logged`);
          sheet.close();
          checkNewBadges();
        } catch (e) {
          console.error(e);
          toast("Couldn't save. Storage may be full or blocked.");
        }
      };
      const delBtn = q('[data-act="delete"]');
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm(`Delete this find of ${sp.name}${o.photo ? " and its photo" : ""}? This can't be undone.`)) return;
        try { await deleteFind(existing); dropPhotoURL(o.id); toast("Find deleted"); sheet.close(); }
        catch (e) { toast("Couldn't delete that find"); }
      };
    }
  });
}

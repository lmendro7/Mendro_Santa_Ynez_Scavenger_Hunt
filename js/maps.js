/* Map helpers built on Leaflet, which loads only when a map is first opened. */
import { AREA, BY_SCI, photoURL } from "./store.js";
import { GROUPS, KINDS, esc, fmtDate, prefs } from "./util.js";

const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const CSS_SRI = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
const JS_SRI = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";

let loading = null;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise(res => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = LEAFLET_CSS; css.integrity = CSS_SRI; css.crossOrigin = "";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = LEAFLET_JS; s.integrity = JS_SRI; s.crossOrigin = "";
    s.onload = () => res(window.L || null);
    s.onerror = () => { loading = null; res(null); };
    document.head.appendChild(s);
  });
  return loading;
}

function layers(L) {
  return {
    "Trails": L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      maxZoom: 17, subdomains: "abc",
      attribution: 'Map: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA), data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }),
    "Satellite": L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics"
    }),
    "Streets": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    })
  };
}

/* Create a map in el. Returns null (and shows a note) if Leaflet can't load. */
export async function makeMap(el, { zoom = 11, center, controls = true } = {}) {
  const L = await loadLeaflet();
  if (!L) {
    el.innerHTML = '<div class="mapoff">The map needs a connection the first time it opens.</div>';
    return null;
  }
  el.innerHTML = "";
  const map = L.map(el, { zoomControl: controls, attributionControl: true, tap: true })
    .setView(center || [AREA.lat, AREA.lng], zoom);
  const ls = layers(L);
  const pick = ls[prefs.mapLayer] ? prefs.mapLayer : "Trails";
  ls[pick].addTo(map);
  if (controls) {
    L.control.layers(ls, null, { position: "topright" }).addTo(map);
    L.control.scale({ imperial: true, metric: true }).addTo(map);
    map.on("baselayerchange", e => { prefs.mapLayer = e.name; });
  }
  // Leaflet measures its box when created; sheets animate in, so re-measure.
  setTimeout(() => map.invalidateSize(), 250);
  return map;
}

/* Colors for players, so a team can tell whose finds are whose. */
const PLAYER_COLORS = ["#4d6a24", "#2f6f9f", "#b5651d", "#a33b5c", "#6b4fa0", "#8a6d1d", "#2a8a7a", "#555555"];
export function playerColor(who) {
  const i = (prefs.players || []).indexOf(who);
  return PLAYER_COLORS[(i < 0 ? 7 : i) % PLAYER_COLORS.length];
}

/* A find on the map. Finds with a photo show as a round photo pin, so the map
   reads like an index of what you photographed; others are a colored dot. */
export function findMarker(L, o, { by = "group" } = {}) {
  const sp = BY_SCI.get(o.sp) || {};
  const color = by === "player" ? playerColor(o.who) : (GROUPS[sp.g] || {}).color || "#fff";
  let m;
  if (o.photo) {
    const icon = L.divIcon({
      className: "pin", iconSize: [44, 44], iconAnchor: [22, 22], popupAnchor: [0, -20],
      html: `<span class="pinimg" style="--c:${color}"><img alt=""></span>`
    });
    m = L.marker([o.lat, o.lng], { icon });
    m.on("add", () => photoURL(o.id).then(u => {
      const el = m.getElement();
      const img = el && el.querySelector("img");
      if (u && img) img.src = u;
    }));
  } else {
    m = L.circleMarker([o.lat, o.lng], { radius: 8, color: "#0e1712", weight: 2, fillColor: color, fillOpacity: 0.95 });
  }
  if (o.acc && o.acc > 30 && o.acc < 2000) {
    m._accuracy = L.circle([o.lat, o.lng], { radius: o.acc, color, weight: 1, opacity: 0.4, fillOpacity: 0.06, interactive: false });
  }
  return m;
}

/* Popup content for a find: photo, species, who, when, note. */
export function findPopup(o, sp, onOpen) {
  const d = document.createElement("div");
  d.className = "pop";
  d.innerHTML = `<div class="popimg-wrap"></div><b>${esc(sp.name)}</b><br>` +
    `${esc(KINDS[o.kind] ? KINDS[o.kind].label : "Seen")} by ${esc(o.who)}<br>${esc(fmtDate(o.ts))}` +
    (o.note ? `<br><i>${esc(o.note)}</i>` : "") +
    (onOpen ? `<br><button class="btn tiny">Open species</button>` : "");
  if (onOpen) d.querySelector("button").onclick = onOpen;
  if (o.photo) photoURL(o.id).then(u => { if (u) d.querySelector(".popimg-wrap").innerHTML = `<img class="popimg" src="${u}" alt="">`; });
  return d;
}

/* Current position as { lat, lng, acc }, or null. */
export function locate({ timeout = 15000 } = {}) {
  return new Promise(res => {
    if (!navigator.geolocation) { res(null); return; }
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      () => res(null),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 }
    );
  });
}

/* Points, seasons, badges and challenges. Everything is computed from the finds,
   so deleting a find or switching player always gives the right answer. */
import { SPECIES, BY_SCI, CHALLENGES, visibleFinds, foundSet } from "./store.js";
import { prefs, savePrefs, toast } from "./util.js";

export const inSeason = (sp, month = new Date().getMonth() + 1) =>
  !sp.months || !sp.months.length || sp.months.includes(month);

export function stats(viewer = prefs.viewer) {
  const found = foundSet(viewer);
  const finds = visibleFinds(viewer);
  let points = 0;
  const byGroup = {};
  for (const sp of SPECIES) {
    const g = (byGroup[sp.g] = byGroup[sp.g] || { total: 0, found: 0 });
    g.total++;
    if (found.has(sp.sci)) { g.found++; points += sp.pts || 1; }
  }
  const maxPoints = SPECIES.reduce((n, s) => n + (s.pts || 1), 0);
  return { found, finds, points, maxPoints, byGroup, total: SPECIES.length };
}

function season(ts) {
  const m = new Date(ts).getMonth();
  return m < 2 || m === 11 ? "winter" : m < 5 ? "spring" : m < 8 ? "summer" : "fall";
}

function km(a, b) {
  const R = 6371, r = x => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const countG = (found, g) => SPECIES.filter(s => s.g === g && found.has(s.sci)).length;

/* Each badge: id, emoji, name, desc, and a progress function -> [have, need]. */
export const BADGES = [
  { id: "first", e: "\u{1F331}", name: "First Find", desc: "Log your first species.", p: s => [s.found.size, 1] },
  { id: "f10", e: "\u{1F50E}", name: "Sharp Eyes", desc: "Find 10 species.", p: s => [s.found.size, 10] },
  { id: "f25", e: "\u{1F9ED}", name: "Trail Tracker", desc: "Find 25 species.", p: s => [s.found.size, 25] },
  { id: "f50", e: "\u{1F3D5}️", name: "Field Naturalist", desc: "Find 50 species.", p: s => [s.found.size, 50] },
  { id: "f100", e: "\u{1F3C6}", name: "Valley Expert", desc: "Find 100 species.", p: s => [s.found.size, 100] },
  { id: "all", e: "\u{1F451}", name: "Completionist", desc: "Find every species on the list.", p: s => [s.found.size, s.total] },
  { id: "groups", e: "\u{1F308}", name: "Biodiversity", desc: "Find at least one of every group.", p: s => [Object.values(s.byGroup).filter(g => g.found).length, Object.keys(s.byGroup).length] },
  { id: "plants20", e: "\u{1F33F}", name: "Botanist", desc: "Find 20 plants.", p: s => [countG(s.found, "P"), 20] },
  { id: "bugs10", e: "\u{1F98B}", name: "Bug Hunter", desc: "Find 10 insects.", p: s => [countG(s.found, "I"), 10] },
  { id: "spiders3", e: "\u{1F578}️", name: "Web Watcher", desc: "Find 3 spiders.", p: s => [countG(s.found, "A"), 3] },
  { id: "birds10", e: "\u{1FAB6}", name: "Birder", desc: "Find 10 birds.", p: s => [countG(s.found, "B"), 10] },
  { id: "mammals5", e: "\u{1F43E}", name: "Mammal Scout", desc: "Find 5 mammals.", p: s => [countG(s.found, "M"), 5] },
  { id: "herps5", e: "\u{1F40D}", name: "Herpetologist", desc: "Find 5 reptiles or amphibians.", p: s => [countG(s.found, "H"), 5] },
  { id: "sign", e: "\u{1F463}", name: "Tracker", desc: "Log a mammal from its tracks, scat or other sign.",
    p: s => [s.finds.some(o => o.kind === "sign" && BY_SCI.get(o.sp) && BY_SCI.get(o.sp).g === "M") ? 1 : 0, 1] },
  { id: "heard", e: "\u{1F3B5}", name: "Good Ears", desc: "Log 5 species by sound.",
    p: s => [new Set(s.finds.filter(o => o.kind === "heard").map(o => o.sp)).size, 5] },
  { id: "rare", e: "\u{1F48E}", name: "Rare Find", desc: "Find a 5-point species.",
    p: s => [[...s.found].some(x => (BY_SCI.get(x) || {}).pts >= 5) ? 1 : 0, 1] },
  { id: "protected", e: "\u{1F6E1}️", name: "Gentle Observer", desc: "Find a protected species (and leave it be).",
    p: s => [[...s.found].some(x => (BY_SCI.get(x) || {}).protected) ? 1 : 0, 1] },
  { id: "danger", e: "⚠️", name: "Respect the Wild", desc: "Find 5 hazardous species, from a safe distance.",
    p: s => [[...s.found].filter(x => (BY_SCI.get(x) || {}).hazard).length, 5] },
  { id: "night", e: "\u{1F989}", name: "Night Owl", desc: "Log a find between 8 pm and 5 am.",
    p: s => [s.finds.some(o => { const h = new Date(o.ts).getHours(); return h >= 20 || h < 5; }) ? 1 : 0, 1] },
  { id: "seasons", e: "\u{1F342}", name: "Four Seasons", desc: "Log finds in winter, spring, summer and fall.",
    p: s => [new Set(s.finds.map(o => season(o.ts))).size, 4] },
  { id: "photo20", e: "\u{1F4F7}", name: "Photographer", desc: "Take 20 photos of finds.",
    p: s => [s.finds.filter(o => o.photo).length, 20] },
  { id: "explorer", e: "\u{1F5FA}️", name: "Explorer", desc: "Log finds at least 5 km apart.",
    p: s => {
      const pts = s.finds.filter(o => o.lat != null);
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (km(pts[i], pts[j]) >= 5) return [1, 1];
      return [0, 1];
    } },
  ...CHALLENGES.map(c => ({
    id: "ch:" + c.id, e: c.emoji || "\u{1F3AF}", name: c.name, desc: "Challenge: " + c.desc, challenge: c,
    p: s => [c.species.filter(x => s.found.has(x)).length, c.species.length]
  }))
];

export function badgeStatus(s = stats()) {
  return BADGES.map(b => {
    const [have, need] = b.p(s);
    return Object.assign({}, b, { have: Math.min(have, need), need, done: have >= need });
  });
}

/* Call after a find changes: toasts any newly earned badges. */
export function checkNewBadges() {
  const earned = badgeStatus(stats("*")).filter(b => b.done).map(b => b.id);
  const known = new Set(prefs.badges || []);
  const fresh = earned.filter(id => !known.has(id));
  prefs.badges = earned;
  savePrefs();
  if (fresh.length) {
    const b = BADGES.find(x => x.id === fresh[0]);
    toast(`${b.e} Badge earned: ${b.name}` + (fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""), 3500);
  }
  return fresh;
}

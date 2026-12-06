/* "What is it?": narrow the list down from what you noticed.
   Pick a kind, where you saw it and anything that stood out; the list is
   ranked by those, by season and by how common each species is. An optional
   photo stays at the top for comparing, and "That's it" logs the find with it. */
import { $, $$, esc, GROUPS, on, shrinkImage, toast } from "./util.js";
import { SPECIES, findsFor } from "./store.js";
import { cachedRef, getRef, setImg } from "./refs.js";
import { inSeason } from "./game.js";
import { openSheet, sheetDepth, closeTop } from "./ui.js";
import { pick, openSpecies, openLog } from "./species.js";

const HABITATS = {
  oak: "\u{1F333} Oak woodland", grassland: "\u{1F33E} Grassland", chaparral: "\u{1F335} Chaparral",
  sage: "\u{1F33F} Sage scrub", creek: "\u{1F4A7} Creek", pond: "\u{1F986} Pond or lake",
  disturbed: "\u{1F3E1} Yard, roadside or trail edge", night: "\u{1F319} At night"
};

/* Things people notice, matched against each species' name, notes and look-alike tips. */
const COLORS = {
  white: /\bwhite|cream/, yellow: /yellow|gold/, orange: /orange/, red: /\bred\b|scarlet|crimson|rust/,
  pink: /pink|rose\b|magenta/, purple: /purple|violet|lavender/, blue: /\bblue/, black: /black/,
  brown: /brown|tan\b|tawny/, gray: /gr[ae]y|silver/, green: /green/
};
const TRAITS = {
  P: { flowers: /flower|bloom|petal/, berries: /berr|fruit|acorn|seed|pod/, spines: /spin|thorn|prick|cactus/,
       tree: /\btree|trunk|bark/, vine: /vine|climb|twin/, smell: /smell|scent|aroma|fragran/, "sticky / hairy": /stick|hair|fuzz/ },
  I: { "butterfly / moth": /butterfl|moth|caterpillar/, beetle: /beetle/, "bee / wasp": /\bbee|wasp|hornet/,
       dragonfly: /dragonfl|damself/, ant: /\bant\b|ants\b/, spots: /spot|dot/, stripes: /strip|band/ },
  A: { web: /web/, hairy: /hair|fuzz/, "big / chunky": /big|large|chunky|tarantula/, "scorpion / tick": /scorpion|tick|claw/ },
  M: { tracks: /track|print/, droppings: /scat|dropping|pellet/, "burrow / mound": /burrow|mound|hole|tunnel/,
       "bushy tail": /tail/, stripes: /strip/, "in a tree": /tree|climb/ },
  B: { "on the ground": /ground|hop|walk|scratch/, "soaring": /soar|glide|circl|hover/, "on water": /water|swim|duck|wade|pond|lake/,
       "at a feeder / yard": /feeder|yard|garden|backyard/, "crest": /crest|tuft/, "loud call": /call|song|sing|loud|whistl|chatter/, "long tail": /tail/ },
  H: { "snake": /snake|rattle/, "lizard": /lizard|skink|whiptail/, "frog / toad": /frog|toad|tadpole/,
       "salamander / newt": /salamander|newt/, "turtle": /turtle/, stripes: /strip/, spots: /spot|blotch/ }
};

const textOf = sp => (sp._idtext ||= [sp.name, sp.note, sp.look, sp.alt].join(" ").toLowerCase());
const matches = (sp, re) => re.test(textOf(sp));

export function openIdentify() {
  const st = { g: "", hab: new Set(), traits: new Set(), colors: new Set(), now: true, words: "", photo: null, limit: 12 };
  let photoURL = null, offFinds = null, depth = 0;

  const chips = (obj, set, key) => Object.entries(obj).map(([k, label]) =>
    `<button class="chip2 ${set.has(k) ? "on" : ""}" data-${key}="${esc(k)}">${esc(label)}</button>`).join("");

  const body = `
    <div class="idphoto" data-photo>
      <button class="btn" data-act="cam">\u{1F4F7} Take a photo</button>
      <button class="btn" data-act="lib">\u{1F5BC}️ From library</button>
      <small class="dim">Optional. It stays here so you can compare.</small>
    </div>
    <h4 class="idq">What kind of thing?</h4>
    <div class="chiprow" data-groups>
      ${Object.entries(GROUPS).map(([k, g]) => `<button class="chip2" data-g="${k}">${g.icon} ${esc(g.label)}</button>`).join("")}
    </div>
    <h4 class="idq">Where was it? <small class="dim">pick any</small></h4>
    <div class="chiprow" data-habs>${chips(HABITATS, st.hab, "hab")}</div>
    <h4 class="idq">What stood out? <small class="dim">pick any</small></h4>
    <div class="chiprow" data-traits></div>
    <div class="chiprow colors" data-colors>
      ${Object.keys(COLORS).map(c => `<button class="chip2 sw-${c}" data-color="${c}"><i></i>${c}</button>`).join("")}
    </div>
    <input class="idwords" type="search" data-words placeholder="Other clues, e.g. &quot;taco leaves&quot; or &quot;red shoulders&quot;" autocomplete="off">
    <label class="sw2"><input type="checkbox" data-now checked> Only things around this time of year</label>
    <div class="idhead"><b data-count></b><button class="mini txt" data-act="reset">Start over</button></div>
    <ul class="idres" data-res></ul>
    <button class="btn ghost wide" data-act="more" hidden>Show more</button>`;

  const api = openSheet({
    title: "What is it?", body, cls: "idsheet",
    onClose: () => { if (photoURL) URL.revokeObjectURL(photoURL); if (offFinds) offFinds(); }
  });
  depth = sheetDepth();
  const el = api.el;

  function setPhoto(blob) {
    st.photo = blob;
    if (photoURL) URL.revokeObjectURL(photoURL);
    photoURL = blob ? URL.createObjectURL(blob) : null;
    const box = $("[data-photo]", el);
    box.innerHTML = blob
      ? `<img src="${photoURL}" alt="Your photo"><div><b>Your photo</b><small class="dim">Compare it with the matches below.</small>
         <button class="mini txt" data-act="rmphoto">Remove</button></div>`
      : `<button class="btn" data-act="cam">\u{1F4F7} Take a photo</button>
         <button class="btn" data-act="lib">\u{1F5BC}️ From library</button>
         <small class="dim">Optional. It stays here so you can compare.</small>`;
    box.classList.toggle("has", !!blob);
  }

  function drawTraits() {
    const t = st.g ? TRAITS[st.g] : {};
    const pool = SPECIES.filter(sp => !st.g || sp.g === st.g);
    // Only offer clues that actually tell something apart in this group.
    const useful = Object.entries(t).filter(([, re]) => pool.some(sp => matches(sp, re)));
    for (const k of [...st.traits]) if (!t[k]) st.traits.delete(k);
    $("[data-traits]", el).innerHTML = useful.map(([k]) =>
      `<button class="chip2 ${st.traits.has(k) ? "on" : ""}" data-trait="${esc(k)}">${esc(k)}</button>`).join("");
    $("[data-traits]", el).hidden = !useful.length;
    $$("[data-color]", el).forEach(b => { b.hidden = !pool.some(sp => matches(sp, COLORS[b.dataset.color])); });
  }

  function score(sp) {
    let s = 0;
    const why = [];
    if (st.hab.size) {
      const hit = sp.habitat.filter(h => st.hab.has(h));
      if (hit.length) { s += 3; why.push(HABITATS[hit[0]].replace(/^\S+\s/, "").toLowerCase()); }
      else s -= 2;
    }
    const t = st.g ? TRAITS[st.g] : {};
    for (const k of st.traits) if (t[k] && matches(sp, t[k])) { s += 4; why.push(k); }
    for (const c of st.colors) if (matches(sp, COLORS[c])) { s += 3; why.push(c); }
    for (const w of st.words.toLowerCase().split(/\s+/).filter(w => w.length > 2)) {
      if (textOf(sp).includes(w) || sp.sci.toLowerCase().includes(w)) { s += 3; why.push(`"${w}"`); }
    }
    s += (4 - Math.min(3, sp.pts || 1)) * 0.5; // common things are more likely
    return { s, why };
  }

  function rank() {
    const pool = SPECIES.filter(sp => (!st.g || sp.g === st.g) && (!st.now || inSeason(sp)));
    const clues = st.hab.size + st.traits.size + st.colors.size + (st.words.trim() ? 1 : 0);
    const out = pool.map(sp => ({ sp, ...score(sp) }));
    out.sort((a, b) => b.s - a.s || a.sp.name.localeCompare(b.sp.name));
    // With clues, drop candidates that matched none of them, unless that leaves nothing.
    const strong = clues ? out.filter(r => r.why.length) : out;
    return { list: strong.length ? strong : out, clues };
  }

  function draw() {
    drawTraits();
    $$("[data-g]", el).forEach(b => b.classList.toggle("on", b.dataset.g === st.g));
    $$("[data-hab]", el).forEach(b => b.classList.toggle("on", st.hab.has(b.dataset.hab)));
    $$("[data-color]", el).forEach(b => b.classList.toggle("on", st.colors.has(b.dataset.color)));
    const { list, clues } = rank();
    const shown = list.slice(0, st.limit);
    $("[data-count]", el).textContent = !st.g && !clues
      ? "Pick a kind or a clue to narrow it down"
      : `${list.length} possible match${list.length === 1 ? "" : "es"}${clues ? ", best first" : ""}`;
    $("[data-res]", el).innerHTML = shown.map(({ sp, why }) => {
      const g = GROUPS[sp.g] || {};
      const found = findsFor(sp.sci).length;
      return `<li data-sp="${esc(sp.sci)}">
        <button class="thumb sm" data-act="open" aria-label="Open ${esc(sp.name)}"><span class="ph">${g.icon || "?"}</span><img class="r" alt=""></button>
        <div class="idb">
          <h3>${esc(sp.name)}${found ? ' <span class="fd">✓ found</span>' : ""}</h3>
          <p>${esc(sp.note)}</p>
          ${sp.hazard ? `<p class="hz2">⚠️ ${esc(sp.hazard)}</p>` : ""}
          ${sp.look ? `<p class="lk"><b>Look-alike:</b> ${esc(sp.look)}</p>` : ""}
          ${why.length ? `<p class="why">Matches ${esc([...new Set(why)].slice(0, 4).join(", "))}</p>` : ""}
          <div class="idacts">
            <button class="btn pri tiny" data-act="pick">✓ That's it</button>
            <button class="btn tiny" data-act="open">Details</button>
          </div>
        </div></li>`;
    }).join("");
    $$("[data-res] li", el).forEach(li => {
      const img = $("img.r", li), sci = li.dataset.sp;
      const use = rec => { if (rec && rec.photos && rec.photos[0]) setImg(img, rec.photos[0].m); };
      const c = cachedRef(sci); if (c) use(c); else getRef(sci).then(use).catch(() => {});
    });
    $("[data-act=more]", el).hidden = list.length <= st.limit;
  }

  async function addPhoto(fromCamera) {
    const f = await pick(fromCamera);
    if (!f) return;
    try { setPhoto(await shrinkImage(f)); } catch (e) { toast("Couldn't read that photo"); }
  }

  el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset;
    if (d.g) { st.g = st.g === d.g ? "" : d.g; st.limit = 12; draw(); return; }
    if (d.hab) { st.hab.has(d.hab) ? st.hab.delete(d.hab) : st.hab.add(d.hab); draw(); return; }
    if (d.trait) { st.traits.has(d.trait) ? st.traits.delete(d.trait) : st.traits.add(d.trait); draw(); return; }
    if (d.color) { st.colors.has(d.color) ? st.colors.delete(d.color) : st.colors.add(d.color); draw(); return; }
    const sci = b.closest("[data-sp]") && b.closest("[data-sp]").dataset.sp;
    switch (d.act) {
      case "cam": addPhoto(true); break;
      case "lib": addPhoto(false); break;
      case "rmphoto": setPhoto(null); break;
      case "more": st.limit += 12; draw(); break;
      case "reset":
        st.g = ""; st.hab.clear(); st.traits.clear(); st.colors.clear(); st.words = ""; st.limit = 12;
        $("[data-words]", el).value = ""; draw(); break;
      case "open": if (sci) openSpecies(sci); break;
      case "pick":
        if (!sci) break;
        // Once the find is saved, close this sheet too.
        if (offFinds) offFinds();
        offFinds = on("finds", ev => {
          if (!ev || !ev.find || ev.find.sp !== sci) return;
          offFinds(); offFinds = null;
          setTimeout(() => { if (sheetDepth() === depth) closeTop(); }, 350);
        });
        openLog(sci, null, st.photo);
        break;
    }
  });
  $("[data-words]", el).addEventListener("input", e => { st.words = e.target.value; draw(); });
  $("[data-now]", el).addEventListener("change", e => { st.now = e.target.checked; draw(); });
  draw();
}

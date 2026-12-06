# Mendro Santa Ynez Scavenger Hunt

A nature scavenger hunt for the Santa Ynez Valley and the Santa Ynez Mountains. It's a phone web app: find local plants and animals, log them (with or without a photo), and build a map of everywhere you found things. Works offline on the trail.

## Using it

- **Install on a phone:** open the site, then *Share → Add to Home Screen* (iPhone) or *menu → Install app* (Android).
- **Log a find:** tap **＋ Log** on a species. Pick whether you saw it, heard it, or found a sign (tracks, scat, a nest). A photo is optional. Your location is added automatically and you can drag the pin to fix it.
- **📷** opens the camera straight away and logs the find with the photo.
- **Species page:** tap a species for reference photos (swipe, pinch to zoom), when it's in season, safety warnings, look-alikes, your finds, and a map of where you found it.
- **Map tab:** every find with a location. Photo finds show as round photo pins. Color them by group or by player.
- **Badges tab:** points (rarer species score more), badges and themed challenges. Tap a challenge to filter the list to it.
- **More tab:** players for families and teams, backup and restore, sharing finds, a summary image to send, saving reference photos for offline use, larger text, dark mode, and a "learn these first" list of species that can hurt you.

## Data and privacy

Finds and photos are stored **only on the device**, in the browser's storage. Nothing is uploaded.

- **Full backup** downloads a file with all finds and photos. **Restore** brings it back on any device.
- **Share finds** makes a small file (finds and locations, no photos). When someone imports it, those finds appear on their map under that person's name.
- The app reminds you to back up after every 10 new finds, because phones can clear website storage.

## Editing the species list

Everything lives in `data.js`. Each species is one line. The header comment explains every field:

| Field | Meaning |
|---|---|
| `name`, `sci` | Common and scientific name. `sci` is also the key finds are saved under, so don't change it for a species people have already logged. If you do, add `"old": "new"` to `window.RENAMED` so saved finds move over. |
| `g` | Group: `P` plants, `I` insects, `A` spiders and scorpions, `M` mammals, `B` birds, `H` reptiles and amphibians |
| `inat` | iNaturalist taxon id (the number in the species' inaturalist.org URL). Used for reference photos. |
| `months`, `habitat`, `pts` | When it's findable (1–12), where to look, and points (1 = easy, 5 = rare) |
| `hazard`, `protected`, `look` | Safety warning, conservation note, look-alike tip (or `""`) |

`window.CHALLENGES` holds the themed mini-hunts. `window.AREA` is the map's default center.

## How it's built

Plain HTML, CSS and JavaScript modules: no build step and no dependencies to install.

| File | Role |
|---|---|
| `index.html`, `app.css` | Page and styles. Nature journal theme, with dark mode. |
| `data.js` | Species, challenges, renamed species |
| `js/app.js` | Header, filters, list, tabs, startup |
| `js/store.js` | IndexedDB storage of finds and photos, and migration from the old one-photo-per-species format |
| `js/refs.js` | Reference photos from iNaturalist (Wikipedia as fallback) and Wikipedia summaries |
| `js/species.js` | Species page and the find form |
| `js/maps.js` | Maps (Leaflet, loaded the first time a map opens) |
| `js/game.js` | Points, seasons, badges, challenges |
| `js/views.js` | Map, Badges and More tabs; backup, restore and sharing |
| `js/ui.js` | Bottom sheets and the photo viewer |
| `icons/`, `icon.svg` | App icons: PNGs for phone home screens (iPhone needs `apple-touch-icon.png`), SVG for browser tabs |
| `vendor/leaflet/` | Leaflet 1.9.4 map library, bundled so maps don't depend on a CDN (BSD-2 license in the folder) |
| `js/identify.js` | "What is it?" helper: narrows the list from kind, place, season and clues |
| `sw.js` | Offline support. Bump `SHELL` when you change the list of files. |

To run it locally, serve the folder with any static server, for example `python -m http.server`, and open `http://localhost:8000`. The camera and location need `https://` or `localhost`.

## Credits

Reference photos come from [iNaturalist](https://www.inaturalist.org), and each one is credited to its photographer in the photo viewer. Summaries come from [Wikipedia](https://en.wikipedia.org). Maps are © OpenStreetMap contributors, OpenTopoMap and Esri. Maps use [Leaflet](https://leafletjs.com), included under its BSD-2 license.

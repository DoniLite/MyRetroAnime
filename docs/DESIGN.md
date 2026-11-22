# MyRetroAnime: design

A yearly, personal look back at the anime I watched. Each year is a **giga season**, split into the four MAL anime seasons (winter, spring, summer, fall). Static site, no backend, hosted on GitHub Pages at `myretroanime.donilite.me`.

## Principles

- **Static only.** Astro builds plain HTML; 3D is layered on top as one React Three Fiber island. No server, no database.
- **Years never mix.** Each giga season has its own content folder and its own visual identity. Shared code knows nothing about a specific year.
- **Readable first.** Every page is complete, readable HTML. The 3D experience enhances it and never replaces it.
- **Bilingual.** Site in English and French. Code, comments and docs in English.

## Repository layout

```
src/
  content/<year>/<slug>/   one folder per anime (see "Content model")
  years/<year>/index.ts    the year's identity: line name, tagline, theme tokens
  years/<year>/Scene.tsx   the year's 3D layer (see "The 2026 experience")
  years/index.ts           registry of giga seasons, read through import.meta.glob
  lib/                     shared logic: seasons, i18n, Jikan, anime loading
  components/              shared UI (header, entry, trailer facade, spoilers)
  pages/                   routes
scripts/                   new.ts (scaffold anime), sync-jikan.ts (refresh cache), trees.ts (generate 2026 tree models)
assets/                         sources of the 3D assets; `bun run assets` writes the compressed copies to public/
public/models|textures/<year>/   the year's 3D assets as served (WebP, meshopt), each folder with its LICENSE.md
```

Adding a year = adding `src/years/<year>/index.ts`. Content in a year folder without a matching year module fails the build.

## Routes

| URL                      | Page                                                                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                      | Picks the saved language, then the browser language, then English, and redirects (client-side, Pages has no server redirects).                  |
| `/{lang}/`               | The hall: a departures board listing every giga season. The current year is "at platform".                                                      |
| `/{lang}/{year}/`        | The year's line: one scroll-snapped screen per stop (intro, season titles, stations).                                                           |
| `/{lang}/{year}/{slug}/` | One anime. Pre-rendered so links get real previews and SEO. Renders the same line, scrolled to that station, with its entry open in the dialog. |

## Content model

```
src/content/2026/sousou-no-frieren-2nd-season/
  meta.json    shared data (both languages)
  jikan.json   cached MAL metadata, written by the scripts, committed
  notes.md     raw notes, never rendered (still public on GitHub)
  en.mdx       English text   (optional, frontmatter: pitch)
  fr.mdx       French text    (optional, frontmatter: pitch)
  *.webp       images, optimized by Astro
```

`meta.json`:

| Field             | Meaning                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `malId`           | MyAnimeList id.                                                                                                                            |
| `status`          | `finished`, `watching` or `planned`. Planned anime are not shown.                                                                          |
| `season`          | Where the anime sits on the line: the season **I finished it in** (required unless planned). Defaults to the season it finished airing in. |
| `episodesWatched` | Progress badge for `watching`.                                                                                                             |
| `score`           | Global score out of 10, or `null` ("score coming"; excluded from stats). Not an average of the criteria.                                   |
| `criteria`        | Free, per-anime criteria: `{ "label": { "en", "fr" }, "score" }`.                                                                          |
| `overrides`       | Any `jikan.json` field to correct by hand (e.g. a missing trailer id).                                                                     |

Rules:

- **Aired elsewhere.** If an anime started airing in another season than where it sits, it gets an "aired Fall 2025" badge.
- **Text fallback.** If a language file is missing, the other one is shown with a "not yet translated" notice.
- **Pitch.** Short hand-written pitch per language. Without one, English pages fall back to the Jikan synopsis; French pages show nothing rather than English text.
- **Titles.** Romaji as the main title, Japanese title below.

## Daily workflow

1. `bun run new <mal-url>...` scaffolds folders (`--status watching --ep 3`, `--season fall`, `--year 2026`).
2. Dump raw thoughts in `notes.md`; turn them into `en.mdx` and `fr.mdx`.
3. Push to `main`. The workflow lints, tests, builds and deploys.
4. `bun run sync` refreshes every `jikan.json` (episodes and trailers change while a show airs). A failed fetch keeps the old cache.

Metadata comes from the official MAL API when `MAL_CLIENT_ID` is set in `.env` (git-ignored; the newest MAL video becomes the trailer), and from Jikan otherwise. Both produce the same `jikan.json`. The build never calls either API, so an outage never blocks a deploy.

## MDX components

Available now: `<Spoiler>` (hidden until clicked; a global "show all spoilers" switch is remembered per browser).

Planned: `<Moment>` (key scene: image, episode, timestamp), `<Gallery>`, `<Clip>` (short MP4/WebM, ~3 MB max; longer goes to YouTube), `<Explain>` ("the detail you may have missed").

## One world, no reloads (`src/layouts/Base.astro`, `src/components/World.tsx`)

- **Router.** Astro's `<ClientRouter fallback="swap" />` swaps pages in place; every URL is still a full pre-rendered page. The browser's own view transitions are switched off: they snapshot the full-screen canvas on every navigation and time out on slow devices.
- **The world.** `Base` renders one `<World client:only="react" transition:persist="world">`, fed by each page's `world` prop (the hall, or a year's line). Its single WebGL canvas survives navigations; only the scene inside changes, when the page's world id (`hall-fr`, `line-2026-en`…, also on `<html data-world>`) does. A scene it leaves has its GPU memory freed; three's `Cache` keeps the downloaded files, so coming back rebuilds without the network.
- **3D or 2D.** An inline script in `Base` decides once per visit, before first paint: WebGL 2 and no `prefers-reduced-motion` adds `has-3d` and `scene-loading` to `<html>`. The router replaces `<html>`'s attributes on every swap, so `Base` carries `has-3d` (and the spoilers choice) over, and adds `scene-loading` when the world id changes.
- **Loading.** While `scene-loading` is set, scrolling is locked (wheel via `overflow: hidden`, keys and touch via listeners) and the canvas is invisible. Each scene calls `startLoading()` as it mounts and reveals itself once three's `DefaultLoadingManager` has drained and two frames have rendered; the canvas then fades in. `LoadingTrain` shows the progress and falls back to 2D only on silence.
- **Tree cards** (`src/components/cards.ts`). A detailed tree is ~8k triangles; phones hold well under a million per frame. Each tree model is photographed once at load (its colours, its leaves' glow and its normals) and drawn far away on two crossed cards, lit by the scene's own lights like the real trees; the gaps between the leaves are filled with the tree's measured average colour, so far cards never darken. The line switches by depth behind the track; the hall by distance to the camera, updated as it moves (`lodTrees`).
- **Fewer draw calls.** The line's terrain is cut into 240 m stretches that share their vertices, so only those in view are drawn. Static decor (shrines, lanterns, platform lamps) goes through `<Batched>` (`src/components/Batched.tsx`), which merges it by material; the hidden pieces still take pointer events. Measured on a phone viewport: the hall went from 4.6 M triangles and up to 390 draw calls per frame to 0.1–0.8 M and 140–200; the line sits at 0.4–0.6 M and under 75.
- **Page scripts.** Bundled scripts run once per visit: anything that touches the page runs on `astro:page-load` and cleans up on `astro:before-swap`.

## The year line (shared, `src/components/YearLine.astro`)

- **Stops.** Intro, then for each season a season stop followed by its stations. Stop _i_ is scroll screen _i_, both in the HTML and in the 3D scene (`lineStops()` in `src/lib/line.ts`, passed to `SceneProps`).
- **The scene.** `YearScene.tsx` lazy-loads `src/years/<year>/Scene.tsx` (one chunk per year) inside the world's canvas, and falls back to 2D only if that fails.
- **3D mode.** Every stop is one viewport with scroll snapping; only the active stop's HTML is shown, fixed over the scene: the intro title, the station card bottom-left. Season headings are visually hidden: the scene writes the season into the landscape.
- **Entries.** All entries are pre-rendered inside one `<dialog>`. "Get off here" is a router navigation to the anime page, but the router is handed the current page with the dialog switched (no download), so it opens at once and Back closes it. From the hall, an anime opens over its line: hall, line, entry are three history steps.

Type: Shippori Mincho B1 for titles, Zen Kaku Gothic New for the UI (Google Fonts).

## The 2026 experience: the Seasons Line

The visitor sits in a train; scrolling moves it along the line, one stop per screen, through a realistic matte-painting landscape. Code in `src/years/2026/`:

| File             | Role                                                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Scene.tsx`      | Canvas, camera (follows the scroll, eases like a train, widens its FOV on portrait screens), sky, light and fog, river, station platforms, season titles, telegraph poles, particles.                                                                   |
| `terrain.ts`     | Pure, tested landscape maths: `heightAt` (meadow and river along the track; in front of every stop a valley opening straight ahead, walled by cliffs, closed by a hazy far range), `riverAt`, season blending along the line, and the terrain geometry. |
| `scatter.ts`     | Where every tree and bush goes, by zone (far-bank tree curtain, woods on the slopes, bushes on the banks and the meadow, framing trees by the track between stops only). Deterministic.                                                                 |
| `Vegetation.tsx` | Instances the ez-tree models from `public/models/2026/trees.glb`, with grayscale leaves tinted per season (bare deciduous trees in winter); trees deep behind the track are cards; wind-blown grass.                                                    |
| `shaders.ts`     | Sky, terrain (triplanar Poly Haven rock, grass and snow with normal maps, aerial haze), water, grass, poles, particles. All custom shaders end with three's tone mapping and color space chunks.                                                        |
| `palette.ts`     | Per-season colors and particle settings, blended in place every frame.                                                                                                                                                                                  |

Layout rules that the tests guard: the river is the only water (ground never dips below `WATER_Y` elsewhere); a valley opens in front of every stop; no framing tree stands right in front of a resting stop. Stops are `SPACING` = 220 apart so valleys never overlap.

Each station is a small Japanese platform on the neighbouring track (tiled deck with tactile strip, canopy, 駅名標 board, clock, bench, fence, vending machine, wooden station house). Season stops show a tall kanji and the season's name on the far bank, just in front of the tree curtain; the name shrinks to fit the canvas so long French names are never cut.

Contract for any year: `src/years/<year>/Scene.tsx` default-exports a component taking `SceneProps` (`src/years/types.ts`) and calls `onReady` once its first complete frame is on screen.

**On board.** The line is seen from inside the KiHa 32: the page's `.window` frames the view (wall, sill with a lit edge, the top of a seat back on wide screens). `Line` rolls the camera gently, hums it with speed, knocks it at every rail joint (25 m) and leans it forward when the train brakes into a stop; `Cabin.tsx` smears the ballast and neighbouring track under the window into streaks while running (`uSpeed`), sharp again at rest.

## The hall (`/{lang}/`, `src/components/hall/`)

A country terminus at blue hour, one scroll-snapped screen per stop: the platform, then one per pair of groves.

1. **Platform.** Title, the split-flap departures board (every giga season; tiles spin on arrival) and the KiHa 32 (CC-BY, credited on the page) waiting at a short platform. The track runs on through a forest corridor toward a gap in the mountains.
2. **Gorge and basin.** The valley (`valleyWidth`, `hallHeight`) narrows from the station's plateau into a wooded gorge, then opens into a wide basin ringed with forested slopes; `Woods.tsx` clothes every slope with thousands of pines drawn as cards; the corridor and grove trees switch between their full model and a card as the camera comes and goes (`lodTrees`). Scrolling dives the camera along the track behind the train through the gorge, ending on the basin opening up, then on from pair to pair of season groves, one on each side of the track (`layout.ts`: `cameraStage`, `trainRun`, `grovePlacement`; tested). The platform itself runs on beside the track into the valley, same width, strip and lamps all the way; a fumikiri joins the two torii of each pair across the track (`crossingZ`, `Crossing.tsx`): the platform ramps down to it, its lamps flash and its barriers lower while the train passes; far ranges stand behind a low ridge closing the valley, each plane paler, snow on the high peaks (`Horizon.tsx`); each season is a sandō: a vermilion torii by the track (its season's kanji and name above it) opens a long stone avenue running outward and away into the mountain side, seen in perspective; its hokora stands far up at the end (`sando`, `sandoLength` in `layout.ts`); the season's trees line the avenue on both sides, the ground around is dressed in its season (snow, greens, fallen leaves). Each grove has its season's trees, particles, and one prop per anime lining the sandō, facing the visitor and carrying its poster: stone lanterns (winter), nobori banners (spring), paper lanterns (summer), ema plaques (fall). Clicking a grove opens the line at that season (`/{lang}/{year}/#winter`, handled in `YearLine`), clicking a prop opens that anime's station. Props are decoration first (still clickable where reachable). The way in is HTML: at each stop an editorial block beside each of its two seasons (sliding in from that side, no box, a soft shade on the screen's edges): kanji, year and count, the season's name large, its line from `YearConfig.seasons`, its first five anime as chips (same featured order as the scene: best score, else most recently aired) and a link to ride to the season; the same blocks serve keyboard, phones and 2D. Hovering the scene shows a dark glass card with the poster and name. The pine corridor keeps clear of the platform and opens out into the clearing instead of stopping; away from the avenues the season trees give way to the valley's dark pines. Up to 10 featured props alternate sides near each torii; more anime continue up the avenue as smaller votive props, all drawn as a few instanced meshes with one poster atlas (`propSlots`, `Props.tsx`).

Every destination plays the departure (`hall:go` / `[data-depart]`): the train pulls away, then the page navigates. The hall reuses the 2026 terrain shader, textures, noise and tree models (see the `shortcut:` note in `layout.ts`).

## Out of scope for now

Visitor comments, analytics, CMS, OST excerpts, importing from my MAL account (planned once the account has history).

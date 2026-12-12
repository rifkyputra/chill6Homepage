# chill6homepage

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines React, TanStack Router, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Router** - File-based routing with full type safety
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **shadcn/ui** - Reusable UI components
- **Biome** - Linting and formatting
- **PWA** - Progressive Web App support
- **Tauri** - Build native desktop applications

## Getting Started

First, install the dependencies:

```bash
bun install
```


Then, run the development server:

```bash
bun dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application.

## Lounge

`/lounge` is the customizable 3D island, built from `apps/web/lounge.html` and
`apps/web/src/lounge/` as a native Vite page alongside the React application.
Use click/tap or WASD/arrow keys to walk, drag to orbit, and click the avatar for its
action menu: Journal opens the existing private Journal, and Pose picks a pose that lasts
until the avatar walks. A small yellow dot marks the swing; click it (or the swing) and
choose Berayun to sit and swing. The island has two moods, Senja and Malam; clouds drift
around it. With a Jurnal login, Pengaturan → Teman invites friends by username to visit your
island (up to 5 people) and lists the islands you may visit; the chat button under
Pengaturan opens the island chat. Interactables and actions are listed once in
`shared/lounge-rules.json` and implemented as plugins in `apps/web/src/lounge/actions/`. The in-game settings include gender, appearance,
island atmosphere, and full-scene JSON import/export.
The enlarged default island follows a shared elevation map: a northwest ridge,
a level cabin shelf, a lower meadow, and an eastern spring–pond–outlet watershed.
The uphill trail winds around the slope; furnishings leave the walking routes clear.
Terrain uses bounded JSON mesh patches so walking can reject distant geometry before raycasting.

The **Momen** button opens a Lounge sheet, separate from the 3D objects. Save a
sentence (up to 140 Unicode code points) with the existing Jurnal session; an
unexpired own moment opens the window to the visited island's sentences.
Without one, the composer stays available with “Taruh momen dulu”.
Pending saves survive closing/reopening the sheet: the composer stays editable,
newer drafts are preserved, and another save waits until the current one completes.
**Nyalakan bunyi** alone requests notification permission and registers web push;
the first visit never prompts. A ring opens `https://chill6.space/lounge`.
The push handlers ship as `push-sw.js`, imported by the existing Workbox worker.
Run `bun test src/lounge/moments.test.js` from `apps/web` for the sheet's DOM tests.

Author terrain heights, outline, waterways, paths and placements in
`apps/web/src/lounge/island-map.json`; reusable models, materials and default
settings live in `lounge.assets.json` beside it. Run `bun run build:lounge` from
`apps/web` to regenerate the complete `lounge.config.json` and
`public/lounge-elevation-map.svg`. Development and build commands run this automatically.
The map contours and 3D terrain use the same grid triangles; labels read the source heights.
Do not hand-edit generated defaults: edit the source JSON and regenerate.

Environmental parameters are under `effects` in `lounge.assets.json`: directional
spring-damped wind, gravity-derived water travel times, and atmospheric haze.
The generator stores motion anchors and water flow coordinates in the scene JSON;
`wind.js` and `water.js` animate them without baking transient poses into exports.
“Gerakan alam” pauses the environment, and system reduced-motion disables it.
Older saves keep their scene until explicitly upgraded, including pre-effects version-2 JSON.

Configuration and the last avatar position are saved only in the current browser
(`chill6-lounge-config-v2`); there is no account synchronization. The default scene
and movement parameters live in `src/lounge/lounge.config.json`.
Existing saved/imported islands are never overwritten automatically. Settings →
“Gunakan layout terbaru” applies the new layout and camera while preserving avatar,
atmosphere, and decoration preferences; it resets the avatar to the new starting point.

Run `bun test` from `apps/web` for the web suite, including wind stability and water
transport checks. Run `bun run build` and `bun run check-types` from the repository root. The build
includes both HTML entries; `scripts/pages.mjs` preserves the Lounge entry while
adding its canonical metadata and sitemap entry. Deployment remains `bun run deploy`
to the existing `gh-pages` branch. Journal API deployment is separate and unchanged.

## Interactive stories

`/cerita` lists Kembalian, Narik Malam and Nomor Tak Dikenal. Each
`/cerita/<slug>` mounts its local engine directly inside the React page.
Shadow DOM isolates the original story styles; there is no iframe, remote story
server, separate build, or per-story service worker.

- Content, images and asset-generation tools: `apps/web/src/stories/content/<slug>/`.
- Engines, validators, playable templates and authoring guides:
  `apps/web/src/stories/engines/{chat,driver,kasir}/`.
- Route lifecycle cancels timers/animation frames/listeners and closes story audio.
- `bun run validate:stories` from `apps/web` checks every branch and ending;
  append an output directory to generate choice paths for each engine's
  `tests/play.mjs` browser test. `bun run build` validates before building.
- Story pages, images, and scripts ship through the existing chill6 `gh-pages`
  deployment and PWA. `scripts/pages.mjs` emits deep-link HTML and sitemap entries.

The import preserves the complete original working tree's story data, assets,
IDs, versions and save keys, including the previously uncommitted Kembalian and
52/58/66 BPM audio themes. Browser saves remain origin-local: saves on
`story.chill6.space` are not transferred to `chill6.space` or erased by this change.
The old repository is retained only as an archive after the live cutover.



## Environment Configuration

This project supports multiple environments (development, staging, production) with different configurations. See [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) for detailed setup instructions.

Quick environment setup:
- Development: `bun run dev:env`
- Build for staging: `bun run build:staging`
- Build for production: `bun run build:production`







## Project Structure

```
chill6homepage/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Router)
```

## Available Scripts

- `bun dev`: Start all applications in development mode
- `bun build`: Build all applications
- `bun dev:web`: Start only the web application
- `bun check-types`: Check TypeScript types across all apps
- `bun check`: Run Biome formatting and linting
- `cd apps/web && bun generate-pwa-assets`: Generate PWA assets
- `cd apps/web && bun desktop:dev`: Start Tauri desktop app in development
- `cd apps/web && bun desktop:build`: Build Tauri desktop app

## Features

- [ ] Offline Ready
- [x] Shopping cart
- [x] Shareable cart
- [x] Send order to WhatsApp admin
- [ ] Order e2e via web
- [ ] Check order status from website (require login)
- [ ] QRIS payment via web
- [ ] Bank payment via web
- [x] Dedicated 3rd party order page (PremPage)
- [x] 3rd party shopping cart
- [x] Order T&C
- [ ] Payment history (require login)
- [ ] Membership discount (require login)
- [x] Event calendar
- [ ] Blog platform
- [ ] Update product availability via telegram bot

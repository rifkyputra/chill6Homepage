# Lounge on worldkit (MVP)

Status: approved by Rifky on 2026-12-15 (WIB), PERS-39. Decisions below were made by Rifky on 2026-12-15 (WIB).

## Problem

The Lounge (`/lounge`) is a hand-built, client-only Three.js scene (`apps/web/src/lounge/`, a 1.4 MB
ObjectScene JSON plus about 6,300 lines of walking, interaction and multiplayer code) with its own
Durable Object rooms inside journal-api. Every new feature (multiplayer, chat, seats, emotes) had to be
built by hand. worldkit, Rifky's hardened Hyperfy v2 fork, already provides VRM avatars, walking,
physics, WebSocket multiplayer, chat, nametags and scripted apps.

## Goal

Rebuild the Lounge as a worldkit world served from sumo, with a new anime cel-shaded island and
avatars made in Blender, and make `chill6.space/lounge` open it.

## Decisions (Rifky, 2026-12-15)

| Topic | Decision |
|---|---|
| Scope | MVP first: island, avatars, walking, built-in multiplayer and chat, sit on bench and swing, dusk/night |
| World | One shared island (one worldkit world), not per-owner private islands |
| Login | Guests with a free name (worldkit default); admin with `ADMIN_CODE` |
| Style | Anime cel-shaded: island and VRM avatars |
| Release | Replace `/lounge` directly |
| Content | `worlds/lounge/` in chill6Homepage; worldkit stays generic |

### Later decisions (Rifky, 2026-12-15)

- **Style B** after the step-1 spike: unlit materials with three toon bands baked into vertex colours,
  inverted-hull outlines on props, baked blob shadows on the ground.
- **"Bikin dunia lebih luas":** a ~90 x 70 m main island (about five times the old Lounge across) with a hill
  lookout, a house shelf, a pond and a spawn plaza, plus two islets joined by arched bridges (a torii islet
  and a lantern islet). Visual budget raised to <= 90k triangles for island + props.

## Non-goals (MVP)

Photobooth, Story Pulau, friend lists and private visits, island customization and import/export, the
Journal action on your own avatar, account login, voice chat. Each can be ported later as a worldkit app.

## Current behaviour that changes

- `/lounge` stops rendering the Three.js scene. Browser-local island configs (localStorage) are no longer
  read. They are not deleted.
- Story Pulau, Momen, friends and the journal-api Lounge room have no UI until ported. Their data and API
  stay untouched in journal-api; nothing is migrated or deleted.
- `/jurnal` stays reachable: the in-world house door has a **Buka Jurnal** action
  (`world.open('https://chill6.space/jurnal')`), and the redirect page links to it.

## Proposed design

```mermaid
flowchart LR
  U[Browser] -->|chill6.space/lounge| P[GitHub Pages: redirect page]
  P -->|302-style JS redirect| L[lounge.chill6.space]
  L -->|Cloudflare Tunnel| S[sumo 127.0.0.1:3110 worldkit]
  S --> DB[(SQLite world db)]
  S --> A[world/assets: GLB, VRM, scripts]
  B[MacBook Blender] -->|GLB / VRM| R[chill6Homepage worlds/lounge]
  R -->|pack .hyp + deploy| S
```

### Content layout (`worlds/lounge/`)

- `blender/` — Python build scripts that generate each model in Blender (`blender -b -P`), so models are
  reproducible and reviewable. `.blend` working files are not committed.
- `models/` — exported `island.glb`, `props-*.glb`; `avatars/` — `cowok.vrm`, `cewek.vrm`.
- `apps/scene/` — the scene app: `blueprint.json` + `script.js` (seats, swing, house door, sky by WIB time).
- `scripts/pack.mjs` — builds `.hyp` files from `apps/*` + models (format: worldkit
  `docs/supported-files/hyp-format.md`). `deploy/` — `bundle.sh` (build the bundle), `deploy.sh` (run on sumo),
  `lounge.service`. Spawn and settings are written with worldkit's `npm run world:config`.
- `qa/` — asset QA reports (tris, materials, texture memory, size) produced by the Blender QA scripts.

### worldkit change (separate small PR, generic)

worldkit seeds the scene app from its own `src/world/scene.hyp` only on first boot. PERS-40 adds a generic
`SCENE_HYP=<path>`: on boot, if the file's sha256 changed, its assets are uploaded and `$scene` is
replaced (version bumped). An unchanged file is a no-op. The planned CLI was dropped; deploying a new scene
is "copy the .hyp, restart". No chill6 names enter worldkit.

### Scene app behaviour

- **Seats:** named empties in `island.glb` (`seat_bench_*`, `seat_swing`) get an `anchor` and an `action`
  ("Duduk"). The client asks the server (`sit`); the server script owns occupancy (one player per seat, freed on
  `stand` and on `leave`) and broadcasts the seat map. The seated client calls
  `player.applyEffect({anchor, emote: sit, cancellable: true, exit: [0, -0.3, -0.8]})`; moving cancels it and
  worldkit's `exit` steps the player 0.8 m in front of the seat (the anchor sits inside the seat collider). The swing anchor rides on `swing_seat`, which
  swings while occupied, phased by network time so every client agrees.
- **Sit emote:** worldkit has no built-in sit, so `blender/emote_build.py` authors one: a Mixamo-named rig of
  empties with identity rest rotations (no retarget error), a seated pose and a 4 s breathing loop, written as
  `apps/scene/emotes/sit.glb`.
- **Sky:** a `sky` node switches between dusk (06:00–17:59 WIB) and night (18:00–05:59 WIB),
  re-checked every minute; `?jam=0..23` overrides the hour for testing. Night tints the `Toon` material, brightens
  `Glow` (tagged with base factor 0.5 by `island_build.py`, since worldkit's material proxy has no name) and keeps
  the ink outline at 0.3 × the surface colour.
- **Avatars:** the world default avatar is `cowok.vrm` (world setting, set at deploy). The wardrobe mirror by the
  house toggles "Jadi Cowok / Jadi Cewek" through `player.setSessionAvatar(url)`.
- **Spawn:** the world's `spawn` config, written at deploy from `models/spawn.json` (generated by
  `island_build.py` from the `spawn` empty). A server-side teleport on `enter` races the client's capsule, so the
  script does not move players itself.
- **House door:** "Masuk ke Jurnal" opens `https://chill6.space/jurnal` in the same tab.
- **Chat and names:** worldkit built-ins. Guests pick a name on entry.
- **Limits:** world setting `playerLimit = 20`; worldkit rate limits stay on.

### 3D assets (Blender on the MacBook, skills required)

| Asset | Skills | Budget |
|---|---|---|
| Island: ~90 x 70 m terrain with hill, shelf, pond, plaza, two islets and bridges; sea | blender-core, blender-environment-kits, blender-stylized-npr, blender-game-optimization | ≤ 90k tris with props, 3 materials |
| Props: house, bench ×2, swing, trees, flowers, lamps, wardrobe mirror | blender-hardsurface-modeling, blender-environment-kits, blender-stylized-npr, roblox-blender-export (pivot/scale/collision habits) | ≤ 20k tris total |
| Avatars: cowok and cewek, anime style, VRM humanoid, MToon | roblox-character-design (silhouette/shape language), blender-character-rigging, blender-clothing, blender-hair-grooming, blender-facial-shapekeys, blender-stylized-npr | ≤ 18k tris, ≤ 2×1024² textures each |
| Export and QA for all | blender-export-pipelines, blender-asset-qa, blender-interchange-qa | island GLB ≤ 6 MB, each VRM ≤ 6 MB |

Cel-shaded look (as built in step 3): `Toon` and `Glow` unlit materials read baked corner colours
(`COLOR_0`); outlines are inverted hulls baked into the shared mesh data (material `Outline`), so
instanced props keep one glTF mesh each. The world setting `toneMapping` is `none`, so the palette (sRGB) is
stored as its linear value and shows as authored (`blender/lounge_colors.py`). The world setting `ao` is turned
off (N8AO greys flat toon colours). Night: the script finds the materials by `material.name` and tints `Toon`
(lamps and windows use `Glow` and stay bright).

Before worldkit had `toneMapping`, `material.name` and `exit` (worldkit PRs #3–#7, merged 2026-12-15),
the Lounge worked around them: colours went through inverse ACES with a ×2 headroom, the Glow material was
tagged with base colour 0.5, a custom `world-config.mjs` wrote the database, and standing up was a scripted
teleport. All four were removed after the merge. Day looks identical (ground pixels match exactly); the
outline factor was refitted to the old look (0.3 -> 0.05). Night cannot match the old ACES night with one
multiplier per channel, so Rifky chose (2026-12-15) the original moonlit multiplier shown as-is: bluer and calmer
than before. The day sky is slightly paler: it now shows its palette, which ACES used to clip. Skies are
generated equirect PNGs (`blender/sky_build.py`). Avatars use MToon. worldkit keeps a loaded
GLB's own material (`Stage.createMaterial` clones `raw`), and VRMs load through `@pixiv/three-vrm`; a spike
(step 1) confirms both render as intended under worldkit's shadows before any full asset work.

### Hosting on sumo

- Node 22.11.0, worldkit `main`. `.env`: strong `JWT_SECRET`, `ADMIN_CODE`, `PORT=3110`,
  `PHYSICS=off` (server), low `TICK_HZ`/`NETWORK_HZ`, `SCENE_HYP` pointing at the lounge scene. Secrets stay
  in the sumo `.env` (mode 600), never in git.
- Runs as a systemd user service with lingering, memory cap (`MemoryMax=600M`) so it cannot starve BB and
  the broker.
- Exposed only through a separate Cloudflare Tunnel `lounge` (user unit `lounge-cloudflared.service`),
  hostname `lounge.chill6.space` → `127.0.0.1:3110`. Created on sumo with its existing `cloudflared` cert for
  `chill6.space` (zone checked through the API first), so kyy-acer was not needed.
- Assets stay on local disk (`AssetsLocal`), served by worldkit with long cache headers.

### `/lounge` replacement

`apps/web/lounge.html` becomes a small static page: immediate `location.replace('https://lounge.chill6.space')`,
a visible fallback link, and a link to `/jurnal`. The old `src/lounge/` code stays in git until Rifky accepts
the new Lounge; a follow-up task removes it.

## Alternatives considered

- **Port the existing Three.js code to worldkit apps one-to-one:** most of it duplicates what worldkit
  already does (walking, multiplayer, chat). Rejected.
- **Proxy `chill6.space/lounge*` through a Worker to sumo:** keeps the URL, but worldkit uses root paths
  (`/ws`, `/api`, `/assets`) and would need path rewriting. Rejected for MVP.
- **Reuse the current island geometry:** it is untextured low-poly built for the old renderer and does not
  match the anime style. Its layout (`island-map.json`) is reused as the reference.

## Risks and rollback

- **sumo capacity** (2 cores, 7.4 GiB, also runs BB and MQTT): the memory cap, `PHYSICS=off`, `playerLimit`.
  Measure RSS and CPU with 5 bots before release.
- **Cloudflare access:** resolved. sumo's `cloudflared` cert covers `chill6.space`; the tunnel and DNS route were
  created there on 2026-12-15.
- **Cel shading under worldkit lighting** may look wrong; the step-1 spike decides before modelling.
- **Feature loss** on `/lounge` (Story Pulau, friends, photobooth) is accepted by Rifky for the MVP.
- **Rollback:** revert the `lounge.html` commit and redeploy the site; the old Lounge returns unchanged.
  Stopping the sumo service removes the new world.

## Acceptance criteria

1. `https://chill6.space/lounge` lands in the worldkit Lounge at `lounge.chill6.space`, served from sumo.
2. Three browsers at once see each other walk, with nametags and chat.
3. Bench and swing seat one player each; leaving the seat works on desktop and phone.
4. Sky shows dusk or night according to WIB time.
5. Island, props and two anime VRM avatars were built with the Blender scripts in `worlds/lounge/blender/`,
   and the QA reports show they are within budget.
6. Avatar switch Cowok/Cewek works; the house door opens `/jurnal`.
7. sumo idle RSS for worldkit stays below 300 MB and service memory below the cap with 5 bots.
8. Reverting the redirect commit restores the old Lounge.

## Test plan

- worldkit: `npm test`, plus a unit test for `SCENE_HYP` seeding and the set-scene CLI.
- Content: `pack.mjs` unit test (round-trip a `.hyp`), Blender QA scripts (tris, materials, scale, origin),
  re-import check of every GLB/VRM.
- Local stack on the MacBook: worldkit with the packed scene, agent-browser with 3 contexts (walk, chat,
  sit, avatar switch, door), desktop and phone viewport screenshots.
- sumo: smoke through the tunnel URL, 5-bot load (`agent.mjs`), RSS/CPU readings.
- Site: `bun run build` and a check that `/lounge` redirects.

## Implementation steps

1. Spike: one cel-shaded test prop GLB and a minimal VRM, loaded in local worldkit; screenshot review with Rifky.
2. worldkit PR: `SCENE_HYP` + `world:set-scene` (own task).
3. Blender: island and props scripts, export, QA.
4. Blender: cowok and cewek VRM avatars, export, QA.
5. Scene app script + `pack.mjs`; local multi-browser test.
6. sumo: install Node 22.11.0 + worldkit, systemd unit, `.env`, tunnel and DNS (needs Cloudflare access).
7. Site: replace `lounge.html`; build; deploy only on Rifky's request.

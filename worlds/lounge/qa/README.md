# Lounge asset QA

`island-qa.json` is `blender-asset-qa` `qa_check --profile game --no-uv` on the unique island meshes.

Known, accepted results:
- "closed parts with normals pointing inward": the inverted-hull outline shells (by design).
- z-fighting House (3) / Mirror (7): bottom faces resting on their base boxes, never visible.
- Unused `Glow` slots: every prop mesh carries the three shared materials; glTF exports only used primitives.

Budgets (design doc): island + props 73,264 visual tris (≤ 90k), island.glb 2.6 MB (≤ 6 MB), colliders 12,912 tris.

## Avatars (step 4)

Blocky-chibi restyle (Rifky approved 2026-12-15). `cowok_rig_check.json`, `cewek_rig_check.json`:
`blender-character-rigging` `rig_check --profile game` on the exported Avatar mesh, both pass with no errors or
warnings: 0 unweighted vertices, none over 4 influences (every block is rigid on one bone; finger bones carry no
weights, as the hands are single blocks). Triangles: cowok 3,332, cewek 3,628 (budget 18k); 9 MToon materials each;
VRM files 0.4 MB. Exported as VRM 0.0: worldkit animates it correctly (VRM 1.0 exports from Blender stayed in
T-pose with twisted bones). Checked in a local Lounge (worldkit main, 667x375 viewport, `?jam=12` and night) from
the same camera as the previous anime avatars: walk and idle animations play, faces read at play distance.

## Scene script (step 5)

Local worldkit (feat/scene-hyp build, port 3102), two browser players plus a 390×844 portrait viewport, 2026-12-15:
- Bench: "Duduk" shows within 2.2 m; seated pose sits on the seat facing away from the backrest (side view);
  moving stands the player up on the ground in front; the other player then sees "Duduk" again (seat freed).
- Swing: the seated player rides the board; the board swings while occupied (two frames 0.8 s apart differ).
- Mirror: "Jadi Cowok" switches to `cowok.vrm`, then the label reads "Jadi Cewek".
- Door: "Masuk ke Jurnal" navigated to https://chill6.space/jurnal.
- Night (`?jam=21`): starry sky, toon tint, glowing lamps and windows, darker avatars.
Not tested: real touch controls on a phone (headless browser has no touch), more than two players, seat races.

## Workarounds removed (2026-12-15, worldkit main @ 0ddbb13)

Local worldkit `main` build, port 3130, `toneMapping: none`:
- Day vs the old ACES build, same camera: ground pixels identical (linear ratio 1.0 per channel). The sky is
  slightly paler: it now shows its palette.
- Night: Rifky picked option B, the original moonlit multiplier `[0.3, 0.34, 0.56]` shown as-is.
- Avatar moonlight (2026-12-16, Rifky picked 0.9): the night sun lights only the avatars; `#c2cdff` at 0.9 keeps the island's hue (0.35 at `#8fa2ff` left them near-black next to the island).
- Materials found by `material.name` (Toon, Glow, Outline); island.glb no longer tags Glow.
- Standing up uses `exit: [0, -0.3, -0.8]`. Bench 1: from the anchor at (4.51, 1.74, 6.55) to the ground in
  front, facing the seat's forward. Swing, while swinging: from (-12.32, 3.42, 1.91) to the ground at
  (-11.88, 2.48, 2.71). Both grounded.
- `deploy.sh`'s `world:config` lines, run against a copy of the world DB: spawn and settings written,
  `toneMapping: none`.
- No browser or server errors (only the usual SES lockdown warnings).

## 5-bot load test on sumo (2026-12-15, 19:51–20:01 WIB)

worldkit `main` @ 0ddbb13, `lounge.service` (MemoryMax 600M). Five headless Chromium players joined
https://lounge.chill6.space through the tunnel, walked at random and each sent one chat line, 19:52:23–19:57:25 WIB.
A sampler on sumo read the service every 5 s (`lounge-load-sampler.sh`; CSV in the PERS-39 thread).

| Phase | Service memory (median / max) | Node RSS (median / max) | CPU median | WebSockets |
|---|---|---|---|---|
| idle | 184 / 192 MB | 218 / 226 MB | 0.4 % | 0 |
| 5 bots | 209 / 210 MB | 243 / 244 MB | 1.4 % | 5 |
| after | 223 MB | 258 MB | 0.4 % | 0 |

Acceptance 7 holds: idle RSS is under 300 MB, and service memory stays far under the 600 MB cap with 5 bots.
Memory rises in steps when clients first load (+24 MB for the 5 bots; +14 MB when one more visitor loaded at 19:58)
and V8 does not hand it back after they leave. That is not a leak, but worth watching across a few days.
worldkit's own node client (`agent.mjs`) could not be used: its bundle needs browser globals and a viewport.

## New Year 2027 party island (2026-12-31)

`island.glb`: 110,760 visual tris (budget 115k), 19,400 collider tris, 5.0 MB (budget 6 MB); audio 1.06 MB; `.hyp` 7.0 MB.
Existing objects: none moved; `tree_16`, `flowers_119` and `flowers_126` were cleared for the dock path.

Local worldkit `main` @ ebb7307, headless Chromium, real key presses (camera aimed by script):
- Spawn to boat on foot, "Naik ke Pesta 2027", arrival, "Pulang ke Lounge" back to the main dock.
- Two players at the party: same countdown (to the second), the dance emote is seen by the other player, bench seats.
- Sitting right after dancing gives the "Joget" action back afterwards. The stage and floor can be walked onto.
- `?nye=`: last-ten-seconds countdown, greeting, finale and confetti. 60 fps before, 59 fps in the finale
  (Intel Iris Xe, 1100x620, two pages open).
- The finale is visible from the main dock (390x780 viewport, `?jam=23`).
- Music plays only at the party. Both boundaries hold: the party ring at 48 m, and the main ring at 88 m,
  which players could walk through before this release.
- Main island: benches 1 and 4, swing, mirror and journal door still work.
Not tested: a real phone, more than two players at the party, how the music sounds on speakers.

`qa_check --profile game --no-uv` on the party meshes: no degenerate or non-manifold geometry. Accepted results: inward
normals (outline shells, by design), coplanar faces between same-coloured digit bars on the sail and gate balloons,
small detached parts (coconuts, one speaker light) and the hanging disco ball, unapplied palm scale (instances).

### Private, romantic revision (2026-12-31, evening)

126,892 visual tris (budget 130k), 17,644 collider tris, `island.glb` 5.9 MB, audio 1.3 MB, `.hyp` 8.1 MB. Main-island
objects: none moved. Same local setup as above, real key presses:
- Invitation: the guest crosses; a player without a code and one with a wrong code are refused; a player moved onto the
  island by script without an invitation is back at the main dock within 3 s.
- Two guests: slow dance facing each other (0.72 m apart), table for two, sea bench, standing up again, trip home. Music
  plays only on the island.
- Midnight: greeting, heart, willows, lanterns; 59 fps before and 60 fps in the finale.
- Party ring holds at 42 m and the main ring at 88 m. Main benches, swing, mirror and journal door still work.
Not tested: a real phone, how the music sounds.

### More ornaments (2026-12-31, night)

184,608 visual tris (budget raised to 190k), 17,908 collider tris, `island.glb` 2.7 MB (normals are no longer exported,
every material is unlit), `.hyp` 4.9 MB. Same local setup, all the checks above repeated and passed, plus:
- On foot from the gate through the light tunnel, over the deck and out the back; the railing and the pond stop you.
- Two guests on the campfire log and on a sea bench.
- 60 fps before midnight and in the finale on the development PC. Main island by day looks the same without normals.
Not tested: a real phone (the island now has more geometry), how the music sounds.

### Lighter for phones (2026-12-31, night)

Rifky's phone stuttered. Cause: worldkit draws all instanced meshes every frame, on screen or not, and again for the shadow
map, so each frame drew 383k triangles in about 270 calls on either island. Fixes: `castShadow: false` on every mesh (all
unlit), details of the island you are not on are hidden, only the sign on your island ticks, and fewer ornaments (arches,
candles, lotus candles, topiary, balloons, fireflies). Set `castShadow` in the GLB, not in the script: changing it at
runtime gives the mesh a new material and the night tint is lost.
- Now 118k (main) to 132k (party) triangles in 118 to 150 calls; GLB 172,504 visual tris, `.hyp` 4.9 MB.
- Software GPU, phone viewport: 7-9 fps before, 10-11 fps after. What remains there is mostly worldkit's own post-processing.
- All checks above repeated on this build and passed; day, night and the far island look the same as before.
Not tested: a real phone.

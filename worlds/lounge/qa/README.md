# Lounge asset QA

`island-qa.json` is `blender-asset-qa` `qa_check --profile game --no-uv` on the unique island meshes.

Known, accepted results:
- "closed parts with normals pointing inward": the inverted-hull outline shells (by design).
- z-fighting House (3) / Mirror (7): bottom faces resting on their base boxes, never visible.
- Unused `Glow` slots: every prop mesh carries the three shared materials; glTF exports only used primitives.

Budgets (design doc): island + props 73,264 visual tris (≤ 90k), island.glb 2.6 MB (≤ 6 MB), colliders 12,912 tris.

## Avatars (step 4)

`cowok_rig_check.json`, `cewek_rig_check.json`: `blender-character-rigging` `rig_check --profile game` on Body + Parts,
both pass with no errors. `bind_mesh` (bone heat, auto) left 0 unweighted vertices, max 4 influences. Triangles:
cowok 4,462, cewek 4,894 (budget 18k); 9 MToon materials each; VRM files 0.2 MB. Exported as VRM 0.0: worldkit
animates it correctly (VRM 1.0 exports from Blender stayed in T-pose with twisted bones).

## Scene script (step 5)

Local worldkit (feat/scene-hyp build, port 3102), two browser players plus a 390×844 portrait viewport, 2026-12-15:
- Bench: "Duduk" shows within 2.2 m; seated pose sits on the seat facing away from the backrest (side view);
  moving stands the player up on the ground in front; the other player then sees "Duduk" again (seat freed).
- Swing: the seated player rides the board; the board swings while occupied (two frames 0.8 s apart differ).
- Mirror: "Jadi Cowok" switches to `cowok.vrm`, then the label reads "Jadi Cewek".
- Door: "Masuk ke Jurnal" navigated to https://chill6.space/jurnal.
- Night (`?jam=21`): starry sky, toon tint, glowing lamps and windows, darker avatars.
Not tested: real touch controls on a phone (headless browser has no touch), more than two players, seat races.

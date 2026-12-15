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

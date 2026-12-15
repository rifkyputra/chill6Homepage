# Lounge asset QA

`island-qa.json` is `blender-asset-qa` `qa_check --profile game --no-uv` on the unique island meshes.

Known, accepted results:
- "closed parts with normals pointing inward": the inverted-hull outline shells (by design).
- z-fighting House (3) / Mirror (7): bottom faces resting on their base boxes, never visible.
- Unused `Glow` slots: every prop mesh carries the three shared materials; glTF exports only used primitives.

Budgets (design doc): island + props 73,264 visual tris (≤ 90k), island.glb 2.6 MB (≤ 6 MB), colliders 12,912 tris.

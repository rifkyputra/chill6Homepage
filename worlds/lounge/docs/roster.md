# Lounge avatar roster and style sheet (PERS-39 step 4)

Camera: worldkit third-person, about 3-6 m behind the player, vertical FOV about 70. On a 390x844 phone at 5 m a
1.6 m avatar is roughly 270 px tall; at 20 m (other players across the plaza) roughly 70 px. At 70 px only the
outline, the hair mass, the outfit split and the eyes survive.

| id | role | height | shape idea | key feature at play distance |
|----|------|--------|-----------|-------------------------------|
| cowok | default guest avatar | 1.62 m | hoodie, straight trousers, big sneakers | spiky dark-brown hair, orange hoodie |
| cewek | alternative guest avatar | 1.55 m | sailor top, flared pleated skirt, knee socks | long dark-plum hair to the waist, red ribbon |

Style (shared): anime, about 5.5 heads tall (big head, short neck), round friendly shapes (cute end of the menace
dial: big eyes with highlights, no sharp edges), MToon with one hard shade band and a thin dark outline, flat
colours (no textures), 3-5 colours per avatar plus skin. Eyes are geometry (iris, pupil, highlight, lash line).
Same eye style, head shape and outline on both, so they read as one cast. Faces -Y in Blender, T-pose rest,
exported as VRM 0.0 (worldkit animates VRM 1.0 exports from Blender with twisted bones; see PERS-39 log).

Budget: <= 18k triangles, <= 8 materials each, no textures (file well under 6 MB).

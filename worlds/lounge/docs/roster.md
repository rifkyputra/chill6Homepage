# Lounge avatar roster and style sheet (PERS-39 step 4)

Camera: worldkit third-person, about 3-6 m behind the player, vertical FOV about 70. On a 390x844 phone at 5 m a
1.6 m avatar is roughly 270 px tall; at 20 m (other players across the plaza) roughly 70 px. At 70 px only the
outline, the hair mass, the outfit split and the eyes survive.

| id | role | height | shape idea | key feature at play distance |
|----|------|--------|-----------|-------------------------------|
| cowok | default guest avatar | 1.55 m | orange T-shirt with a crescent moon, blue trousers, white sneakers | chunky dark-brown fringe and cowlick |
| cewek | alternative guest avatar | 1.50 m | pink T-shirt with a heart, flared navy skirt, white socks | long dark-plum hair block, pink bow on top |

Style (shared, Rifky 2026-12-15): blocky-chibi in a Roblox-like spirit, about 3.5 heads tall: a big bevelled box
head, box torso split into shirt and trousers/skirt waist, box arms with short sleeves and block hands, box legs
and shoes. Hair is a chunky accessory (cap, back panel, side panels, fringe or bangs). Simple face: two tall dark
oval eyes with white highlights, short brows, a smile arc; cewek adds lash arcs and blush. Own designs only: no
Roblox faces, items or default colours. MToon with one hard shade band and a thin dark outline, flat colours (no
textures). Same face, head box and bevels on both, so they read as one cast. Faces -Y in Blender, T-pose rest,
exported as VRM 0.0 (worldkit animates VRM 1.0 exports from Blender with twisted bones; see PERS-39 log).

Rig: every block is rigid on one bone (weight 1.0, R15-like); only cewek's long back hair blends head to chest.

Budget: <= 18k triangles, <= 9 materials each, no textures (file well under 6 MB). Built 2026-12-15: cowok 3,332
triangles, cewek 3,628; 9 materials each; rig_check (game profile) passes with 0 unweighted vertices.

The earlier anime avatars (hoodie / sailor top) are in git history before this change.

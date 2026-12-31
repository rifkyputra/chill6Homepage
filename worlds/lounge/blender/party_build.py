"""2027 New Year party island, its two docks and the boat (called by island_build.py).

Everything is laid out in a local frame: +V points back to the main island's dock (arrival side), the stage
closes the far end (-V). `kit` is island_build's namespace (Builder, place, colliders, palette, ...).
Extra materials next to Toon/Glow/Outline, animated by the scene script: `Neon` (the big 2027) and
`Disco1..4` (dance-floor tiles). Their vertex colours are white or pale: the script tints them.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

CENTER = (95.0, -220.0)
R = 31.0               # shoreline radius
TOP = 1.3              # plateau height
CELL = 1.25
DOCK_LEN = 13.0
DECK_Z = 0.85          # dock deck height above the sea

PALETTE = {
    "boat": (0.93, 0.27, 0.42), "boat_low": (1.0, 0.95, 0.88), "gold": (1.0, 0.78, 0.28), "sail": (1.0, 0.97, 0.90),
    "stage": (0.36, 0.26, 0.56), "stage_dark": (0.20, 0.15, 0.34), "led": (0.13, 0.10, 0.26),
    "palm": (0.24, 0.68, 0.44), "corn": (1.0, 0.82, 0.25), "awning_r": (0.95, 0.35, 0.40), "awning_w": (1.0, 0.96, 0.88),
    "g_pink": (1.0, 0.45, 0.72), "g_cyan": (0.42, 0.92, 1.0), "g_lime": (0.72, 1.0, 0.45), "g_gold": (1.0, 0.84, 0.36),
    "g_white": (1.0, 1.0, 1.0), "g_ember": (1.0, 0.45, 0.18),
}
GLOWS = {"g_pink", "g_cyan", "g_lime", "g_gold", "g_white", "g_ember"}
BULBS = ["g_gold", "g_pink", "g_cyan", "g_lime"]


def frame(origin, toward):
    """Local (u, v) -> world xy with +v pointing at `toward`; also returns the z rotation."""
    ang = math.atan2(toward[1] - origin[1], toward[0] - origin[0]) - math.pi / 2
    c, s = math.cos(ang), math.sin(ang)
    return (lambda u, v: (origin[0] + u * c - v * s, origin[1] + u * s + v * c)), ang


# ---------------------------------------------------------------- terrain
def radius_at(th):
    return R * (1 + 0.09 * noise.noise(Vector((math.cos(th) * 1.5, math.sin(th) * 1.5, 11.3))))


def height(x, y):
    dx, dy = x - CENTER[0], y - CENTER[1]
    t = math.hypot(dx, dy) / radius_at(math.atan2(dy, dx))
    if t <= 1.0:
        s = max(0.0, min(1.0, (1 - t) / 0.24))
        return 0.3 + (TOP - 0.3) * s * s * (3 - 2 * s)
    return max(0.3 - 7.0 * (t - 1.0), -3.0)


def terrain(kit, blobs, local):
    bm = bmesh.new()
    n = int((R + 8) * 2 / CELL)
    x0, y0 = CENTER[0] - n * CELL / 2, CENTER[1] - n * CELL / 2
    pts = {(i, j): (x0 + i * CELL, y0 + j * CELL, height(x0 + i * CELL, y0 + j * CELL))
           for i in range(n + 1) for j in range(n + 1)}
    verts = {}
    for i in range(n):
        for j in range(n):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if max(pts[k][2] for k in q) < -1.2:
                continue
            for k in q:
                if k not in verts:
                    verts[k] = bm.verts.new(pts[k])
            tris = [(q[0], q[1], q[2]), (q[0], q[2], q[3])] if (i + j) % 2 else [(q[0], q[1], q[3]), (q[1], q[2], q[3])]
            for t in tris:
                bm.faces.new([verts[k] for k in t])
    me = bpy.data.meshes.new("PartyTerrain")
    bm.to_mesh(me)
    bm.free()
    gate, floor = local(0, R), local(0, 8)

    def key(p):
        x, y, z = p.center
        if z < 0.12:
            return "sand" if z < -0.3 else "foam"
        if z < 0.75:
            return "sand"
        ax, ay = gate[0] - floor[0], gate[1] - floor[1]
        t = max(0, min(1, ((x - floor[0]) * ax + (y - floor[1]) * ay) / (ax * ax + ay * ay)))
        if math.hypot(x - floor[0] - ax * t, y - floor[1] - ay * t) < 2.0:
            return "path"
        c = local(0, 1)
        if math.hypot(x - c[0], y - c[1]) < 11.5:
            return "path"
        return "grass2" if noise.noise(Vector((x / 7, y / 7, 5.0))) > 0.1 else "grass"

    def shadow(c):
        k = 1.0
        for bx, by, r in blobs:
            d = math.hypot(c.x - bx, c.y - by)
            if d < r:
                k = min(k, 0.84 if d > r * 0.55 else 0.74)
        return k

    kit.bake_mesh(me, [key(p) for p in me.polygons], shadow_fn=shadow)
    return me


# ---------------------------------------------------------------- meshes
SEGMENTS = {"2": "abged", "0": "abcdef", "7": "abc"}


def digits(add, text, h, t, d, cx, cz, gap=0.55):
    """Seven-segment text facing -Y (blocky, like the avatars). add(center, size)."""
    w = h * 0.56
    total = len(text) * w + (len(text) - 1) * gap * w
    v = (h - 3 * t) / 2
    for i, ch in enumerate(text):
        x = cx - total / 2 + w / 2 + i * w * (1 + gap)
        for s in SEGMENTS[ch]:
            if s in "agd":
                z = {"a": h / 2 - t / 2, "g": 0, "d": -h / 2 + t / 2}[s]
                add((x, 0, cz + z), (w, d, t))
            else:
                side = 1 if s in "bc" else -1
                z = (v + t) / 2 * (1 if s in "bf" else -1)
                add((x + side * (w - t) / 2, 0, cz + z), (t, d, v))
        if "g" not in SEGMENTS[ch]:                                        # no middle bar: join the uprights
            for side, pair in ((1, "bc"), (-1, "ef")):
                if all(q in SEGMENTS[ch] for q in pair):
                    add((x + side * (w - t) / 2, 0, cz), (t, d, t))


def flat_mesh(name, boxes, rgb=(1, 1, 1)):
    """Boxes in one flat vertex colour, for the script-tinted materials."""
    bm = bmesh.new()
    for c, s in boxes:
        v = bmesh.ops.create_cube(bm, size=1)["verts"]
        bmesh.ops.scale(bm, verts=v, vec=s)
        bmesh.ops.translate(bm, verts=v, vec=c)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for d in col.data:
        d.color = (*rgb, 1)
    return me


def garland(b, p0, p1, sag, n, r=0.11):
    """A sagging string of bulbs with a thin wire."""
    pts = []
    for i in range(n + 1):
        t = i / n
        p = Vector(p0).lerp(Vector(p1), t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(p)
    for a, c in zip(pts, pts[1:]):
        d = c - a
        b.box((a + c) / 2, (d.length, 0.03, 0.03), "ink", rz=math.atan2(d.y, d.x), ry=-math.atan2(d.z, math.hypot(d.x, d.y)))
    for i, p in enumerate(pts[1:-1]):
        b.ball((p.x, p.y, p.z - 0.1), r, BULBS[i % 4], sub=0)


def mesh_boat(kit):
    """Pesta boat, bow at +Y, waterline at z = 0, 8.4 m long."""
    b = kit.Builder()
    # y, half beam, keel z, gunwale z
    st = [(-4.0, 0.95, -0.30, 1.15), (-2.6, 1.30, -0.50, 0.95), (-0.6, 1.45, -0.55, 0.85), (1.4, 1.25, -0.50, 0.95),
          (3.0, 0.75, -0.30, 1.25), (4.2, 0.22, 0.20, 1.75)]
    secs = []
    for y, w, k, g in st:
        i = max(w - 0.14, 0.06)
        deck = max(0.35, k + (g - k) * 0.42 + 0.1)                         # above the chine, so it stays inside
        # gunwale L, chine L, keel, chine R, gunwale R, inner gunwale R, deck R, deck L, inner gunwale L
        secs.append([(-w, y, g), (-w * 0.82, y, k + (g - k) * 0.42), (0, y, k), (w * 0.82, y, k + (g - k) * 0.42), (w, y, g),
                     (i, y, g), (i * 0.9, y, deck), (-i * 0.9, y, deck), (-i, y, g)])
    rings = [[b.bm.verts.new(p) for p in s] for s in secs]
    keys = ["boat", "boat_low", "boat_low", "boat", "gold", "wood_dark", "wood", "wood_dark", "gold"]
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(9):
            j = (i + 1) % 9
            b._take([b.bm.faces.new((r0[i], r0[j], r1[j], r1[i]))], keys[i])
    for r in (rings[0], rings[-1]):
        for a in ((0, 1, 7, 8), (1, 2, 7), (2, 6, 7), (2, 3, 6), (3, 4, 5, 6)):
            b._take([b.bm.faces.new([r[i] for i in a])], "boat")
    for y in (-2.3, 1.5):                                                # thwarts
        b.box((0, y, 0.72), (2.0, 0.42, 0.08), "wood")
    b.cyl((0, -0.3, 0.3), 0.10, 0.07, 5.2, "wood_dark", 6)                # mast
    b.box((0, -0.3, 4.95), (3.0, 0.10, 0.10), "wood_dark")
    b.box((0, -0.3, 2.55), (3.0, 0.10, 0.10), "wood_dark")
    b.box((0, -0.22, 3.75), (2.8, 0.05, 2.25), "sail")
    digits(lambda c, s: b.box((c[0], -0.27, c[2]), s, "boat"), "2027", 0.86, 0.16, 0.08, 0, 3.75, gap=0.3)
    digits(lambda c, s: b.box((-c[0], -0.17, c[2]), s, "boat"), "2027", 0.86, 0.16, 0.08, 0, 3.75, gap=0.3)
    b.box((0, -0.3, 5.68), (0.34, 0.34, 0.34), "g_gold")                  # masthead lantern
    b.box((0, 4.05, 2.0), (0.26, 0.26, 0.34), "g_pink")                   # bow lantern
    b.box((0, -3.9, 1.65), (0.08, 0.08, 1.0), "wood_dark")
    b.box((0, -3.9, 2.25), (0.26, 0.26, 0.34), "g_cyan")                  # stern lantern
    garland(b, (0, -0.3, 5.4), (0, 4.05, 2.25), 0.35, 9, 0.09)
    garland(b, (0, -0.3, 5.4), (0, -3.9, 2.5), 0.35, 9, 0.09)
    return b.mesh("Boat")


def mesh_palm(kit):
    b = kit.Builder()
    x = 0.0
    for i in range(6):                                                    # leaning trunk
        b.cyl((x, 0, i * 0.75), 0.22 - i * 0.015, 0.17 - i * 0.012, 0.8, "wood_dark" if i % 2 else "trunk", 6)
        x += 0.05 + i * 0.03
    for i in range(8):
        a = i / 8 * 2 * math.pi
        for k, (r, dz, l, tilt) in enumerate([(0.65, 0.18, 1.3, -0.15), (1.72, -0.22, 1.1, 0.75)]):
            b.box((x + math.cos(a) * r, math.sin(a) * r, 4.6 + dz), (l, 0.5 - k * 0.14, 0.07), "palm", rz=a, ry=tilt)
    for a in (0.4, 2.5, 4.4):
        b.ball((x + math.cos(a) * 0.25, math.sin(a) * 0.25, 4.35), 0.17, "trunk", sub=0)
    return b.mesh("Palm")


def mesh_stage(kit):
    """Origin on the ground under the deck centre; the audience is at +Y (toward the dance floor)."""
    b = kit.Builder()
    b.box((0, 0, 0.55), (17.0, 7.0, 1.1), "stage")
    b.box((0, 0, 1.14), (17.3, 7.3, 0.10), "gold")
    for i in range(18):
        b.box((-7.9 + i * 0.93, 3.56, 0.62), (0.34, 0.08, 0.34), BULBS[i % 4])
    for i in range(5):                                                     # steps on both sides
        for s in (-1, 1):
            b.box((s * (8.8 + i * 0.5), 0.8, 0.5 - i * 0.1), (0.5, 2.4, 1.0 - i * 0.2), "wood")
    b.box((0, -3.1, 4.6), (15.4, 0.35, 6.8), "led")                        # LED wall
    for x in (-8.1, 8.1):                                                  # truss towers
        for dx in (-0.25, 0.25):
            b.box((x + dx, -2.8, 5.0), (0.10, 0.5, 7.6), "metal")
        for i in range(8):
            b.box((x, -2.8, 1.8 + i * 0.95), (0.5, 0.40, 0.08), "metal")
        b.box((x, -2.8, 8.95), (0.8, 0.8, 0.3), "metal")
    b.box((0, -2.8, 8.6), (16.0, 0.45, 0.35), "metal")
    for i in range(7):                                                     # lamps on the truss
        b.box((-6.6 + i * 2.2, -2.45, 8.2), (0.42, 0.42, 0.42), BULBS[i % 4])
    for x in (-6.6, 6.6):                                                  # speaker stacks
        for k in range(3):
            b.box((x, 1.9, 1.75 + k * 1.12), (1.5, 1.1, 1.06), "stage_dark")
            b.box((x, 2.47, 1.75 + k * 1.12), (0.86, 0.06, 0.70), "metal")
            b.box((x, 2.52, 1.75 + k * 1.12), (0.34, 0.06, 0.28), "g_pink" if k % 2 else "g_cyan")
    b.box((0, 1.4, 1.75), (3.6, 1.1, 1.1), "stage_dark")                   # DJ booth
    b.box((0, 1.98, 1.75), (3.2, 0.06, 0.7), "g_pink")
    for x in (-0.95, 0.95):
        b.cyl((x, 1.4, 2.31), 0.42, 0.42, 0.08, "ink", 10)
        b.cyl((x, 1.4, 2.40), 0.14, 0.14, 0.03, "g_gold", 8)
    b.box((0, 1.4, 2.38), (0.6, 0.7, 0.12), "metal")
    return b.mesh("Stage")


def mesh_gate(kit):
    """Arrival arch with balloons, across the path."""
    b = kit.Builder()
    for x in (-2.6, 2.6):
        b.cyl((x, 0, 0), 0.22, 0.18, 4.2, "stage", 8)
        b.box((x, 0, 0.15), (0.8, 0.8, 0.3), "gold")
    b.box((0, 0, 4.25), (6.2, 0.4, 0.35), "gold")
    keys = ["g_pink", "g_gold", "g_cyan"]
    for i in range(15):
        a = math.pi * i / 14
        b.ball((-3.0 * math.cos(a), 0.12 * (-1) ** i, 4.0 + 1.25 * math.sin(a)), 0.36 + 0.07 * (i % 3), keys[i % 3], sub=1)
    return b.mesh("Gate")


def mesh_stall(kit):
    """Jagung bakar stall, counter toward +Y."""
    b = kit.Builder()
    b.box((0, 0, 0.55), (3.4, 1.3, 1.1), "wood")
    b.box((0, 0, 1.13), (3.7, 1.6, 0.08), "wood_dark")
    for x in (-1.65, 1.65):
        for y in (-0.6, 0.6):
            b.box((x, y, 1.75), (0.1, 0.1, 1.3), "wood_dark")
    for i in range(8):
        b.box((-1.75 + i * 0.5, 0, 2.55), (0.5, 2.2, 0.12), "awning_r" if i % 2 else "awning_w", rx=0.16)
    b.box((-0.7, 0.1, 1.29), (1.4, 0.8, 0.24), "metal")
    b.box((-0.7, 0.1, 1.42), (1.24, 0.66, 0.05), "g_ember")
    for i in range(4):
        b.box((-1.15 + i * 0.3, 0.1, 1.52), (0.14, 0.52, 0.14), "corn")
    for i in range(3):
        b.box((0.75 + i * 0.32, 0.15, 1.27), (0.16, 0.5, 0.2), "corn")
        b.box((0.75 + i * 0.32, -0.18, 1.27), (0.12, 0.24, 0.16), "palm")
    return b.mesh("Stall")


def mesh_discoball(kit):
    b = kit.Builder()
    b.ball((0, 0, 0), 0.85, "g_white", sub=2)
    me = b.mesh("DiscoBall")
    col = me.color_attributes["Col"]
    rnd = random.Random(27)
    for p in me.polygons:                                                  # mirror facets
        rgb = kit.screen(rnd.choice([(1, 1, 1), (0.72, 0.88, 1), (1, 0.78, 0.92), (0.55, 0.62, 0.9), (1, 0.92, 0.65)]))
        for li in p.loop_indices:
            col.data[li].color = (*rgb, 1)
    return me


def mesh_dock(kit):
    """Dock along +Y from the shore (y = 0), deck top at DECK_Z when placed at z = 0."""
    b = kit.Builder()
    n = 26
    step = DOCK_LEN / n
    for i in range(n):
        b.box((0, (i + 0.5) * step, DECK_Z - 0.06), (2.6, step * 0.9, 0.12), "wood")
    for y in (1.0, 5.0, 9.0, DOCK_LEN - 0.3):
        for x in (-1.25, 1.25):
            b.box((x, y, -0.2), (0.2, 0.2, 2.5), "wood_dark")
            if x < 0 or y < 2:
                b.box((x, y, 1.2), (0.26, 0.26, 0.30), "glow")
    for x in (-2.1, 2.1):                                                  # signboard over the entrance (text: scene script)
        b.box((x, 0.3, 2.0), (0.18, 0.18, 4.6), "wood_dark")
        b.box((x, 0.3, 4.45), (0.32, 0.32, 0.32), "g_pink" if x < 0 else "g_cyan")
    b.box((0, 0.3, 3.6), (4.5, 0.12, 1.25), "led")
    b.box((0, 0.3, 4.26), (4.7, 0.2, 0.1), "gold")
    b.box((0, 0.3, 2.94), (4.7, 0.2, 0.1), "gold")
    return b.mesh("Dock")


# ---------------------------------------------------------------- build
def build(kit, root, mats, dock_xy, dock_dir):
    """dock_xy: shore point of the main dock; dock_dir: unit vector out to sea. Returns (props, anchors)."""
    toon, glow, outline = mats
    props, anchors, blobs = [], [], []
    rnd = random.Random(2027)
    local, ang = frame(CENTER, dock_xy)

    def with_mats(me):
        for m in mats:
            me.materials.append(m)
        return me

    def put(me, name, u, v, rz=0.0, z=None, s=1.0, outlined=True):
        x, y = local(u, v)
        ob = kit.place(me, name, x, y, rz=ang + rz, s=s, parent=root, z=height(x, y) - 0.05 if z is None else z)
        if outlined:
            props.append(ob)
        return ob

    def solid(name, u, v, z, size, rz=0.0):
        x, y = local(u, v)
        kit.box_collider(name, (x, y, z), size, rz=ang + rz, parent=root)

    def ramp(name, u, v, z, size, inset, rz=0.0):
        """Convex collider whose top is `inset` (dx, dy) smaller per side: worldkit's capsule cannot climb a step."""
        x, y = local(u, v)
        ob = kit.box_collider(name, (x, y, z), size, rz=ang + rz, parent=root)
        for vert in ob.data.vertices:
            if vert.co.z > 0:
                vert.co.x *= 1 - 2 * inset[0] / size[0]
                vert.co.y *= 1 - 2 * inset[1] / size[1]

    boat, dock = with_mats(mesh_boat(kit)), with_mats(mesh_dock(kit))

    # docks: the main one points out to sea, the party one points back at it; boats lie on the right-hand side
    sx, sy = local(0, radius_at(ang + math.pi / 2) - 2.0)
    out = Vector((dock_xy[0] - CENTER[0], dock_xy[1] - CENTER[1])).normalized()
    for tag, (ox, oy), d in (("main", dock_xy, Vector(dock_dir)), ("party", (sx, sy), out)):
        rz = math.atan2(d.y, d.x) - math.pi / 2
        rot = Matrix.Rotation(rz, 3, "Z")
        at = lambda x, y, z: Vector((ox, oy, 0)) + rot @ Vector((x, y, z))
        props.append(kit.place(dock, f"Dock_{tag}", ox, oy, rz=rz, parent=root, z=0.0))
        kit.box_collider(f"Dock_{tag}_collider", at(0, DOCK_LEN / 2, DECK_Z - 0.2), (2.6, DOCK_LEN, 0.4), rz=rz, parent=root)
        # ramp: the beach end of the dock is a step above the sand
        beach = kit.box_collider(f"Dock_{tag}_ramp", at(0, -0.9, DECK_Z - 0.38), (2.6, 2.4, 0.2), rz=rz, parent=root)
        beach.rotation_euler = (0.27, 0, rz)
        p = at(3.0, DOCK_LEN - 4.2, 0)
        props.append(kit.place(boat, f"boat_{tag}", p.x, p.y, rz=rz, parent=root, z=0.0))
        kit.box_collider(f"Boat_{tag}_collider", at(3.0, DOCK_LEN - 4.2, 0.4), (2.6, 7.6, 1.4), rz=rz, parent=root)
        for sgn in (-1, 1):
            kit.box_collider(f"Dock_{tag}_sign_{sgn > 0}", at(sgn * 2.1, 0.3, 2.0), (0.3, 0.3, 4.6), rz=rz, parent=root)
        anchors.append(kit.empty(f"board_{tag}", at(1.2, DOCK_LEN - 4.2, DECK_Z + 1.0), rz=rz, parent=root))
        anchors.append(kit.empty(f"sign_{tag}", at(0, 0.18, 3.6), rz=rz, parent=root))
        anchors.append(kit.empty(f"arrive_{tag}", at(0, DOCK_LEN - 6.5, DECK_Z + 0.1), rz=rz + math.pi, parent=root))

    # stage at the far end, audience side toward the floor
    zs = TOP - 0.05
    put(with_mats(mesh_stage(kit)), "Stage", 0, -17.5, z=zs)
    solid("Stage_col", 0, -17.5, zs + 0.6, (17.2, 7.2, 1.2))
    ramp("Stage_steps", 0, -16.7, zs + 0.6, (22.8, 2.4, 1.2), (2.8, 0))
    solid("Stage_wall", 0, -20.6, zs + 4.6, (16.8, 0.6, 7.0))
    solid("Stage_booth", 0, -16.1, zs + 1.75, (3.6, 1.1, 1.3))
    for s in (-1, 1):
        solid(f"Stage_speaker_{s > 0}", s * 6.6, -15.6, zs + 2.8, (1.5, 1.1, 3.4))
    blobs.append((*local(0, -17.5), 9.5))
    # the big 2027 on top of the LED wall, readable from the dance floor (+V side)
    neon = kit.unlit("Neon")
    boxes = []
    digits(lambda c, s: boxes.append((c, s)), "2027", 5.4, 0.95, 0.7, 0, 0, gap=0.42)
    big = flat_mesh("Big2027", boxes)
    big.materials.append(neon)
    put(big, "Big2027", 0, -20.4, rz=math.pi, z=zs + 11.9, outlined=False)
    x, y = local(0, -20.36)
    anchors.append(kit.empty("party_board", (x, y, zs + 4.9), rz=ang + math.pi, parent=root))

    # dance floor: 8 x 8 tiles in four tinted groups
    tile, half = 1.75, 4
    groups = [[], [], [], []]
    for i in range(2 * half):
        for j in range(2 * half):
            groups[(i + 2 * j) % 4].append((((i - half + 0.5) * tile, (j - half + 0.5) * tile, 0.13), (tile * 0.94, tile * 0.94, 0.08)))
    b = kit.Builder()
    b.box((0, 0, 0.04), (tile * 8 + 0.5, tile * 8 + 0.5, 0.16), "stage_dark")
    put(with_mats(b.mesh("FloorBase")), "FloorBase", 0, 0, z=TOP)
    for n, g in enumerate(groups, 1):
        me = flat_mesh(f"Disco{n}", g)
        me.materials.append(kit.unlit(f"Disco{n}"))
        put(me, f"DiscoTiles{n}", 0, 0, z=TOP, outlined=False)
    ramp("Floor_col", 0, 0, TOP + 0.035, (tile * 8 + 1.6, tile * 8 + 1.6, 0.27), (0.75, 0.75))
    x, y = local(0, 0)
    anchors.append(kit.empty("party_floor", (x, y, TOP + 1.2), rz=ang, parent=root))

    # poles with string lights to the disco ball
    b = kit.Builder()
    tips = []
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        px, py = math.cos(a) * 11.0, math.sin(a) * 10.5
        b.cyl((px, py, 0), 0.13, 0.09, 5.6, "wood_dark", 6)
        b.box((px, py, 5.75), (0.34, 0.34, 0.34), "g_gold")
        tips.append((px, py, 5.5))
        solid(f"Pole_{i}", px, py, TOP + 2.5, (0.3, 0.3, 5.0))
    for i, t in enumerate(tips):
        nxt = tips[(i + 1) % 8]
        garland(b, t, nxt, 0.7, 9)
        garland(b, t, (0, 0, 7.4), 0.5, 11)
    put(with_mats(b.mesh("StringLights")), "StringLights", 0, 0, z=TOP, outlined=False)
    put(with_mats(mesh_discoball(kit)), "disco_ball", 0, 0, z=TOP + 6.5, outlined=False)

    # gate, stall, benches
    put(with_mats(mesh_gate(kit)), "Gate", 0, 20.5)
    for s in (-1, 1):
        solid(f"Gate_post_{s > 0}", s * 2.6, 20.5, TOP + 2.0, (0.6, 0.6, 4.2))
    put(with_mats(mesh_stall(kit)), "Stall", 16.5, 5.0, rz=math.pi / 2)
    solid("Stall_col", 16.5, 5.0, TOP + 0.6, (3.7, 1.6, 1.3), rz=math.pi / 2)
    blobs.append((*local(16.5, 5.0), 2.6))
    bench = bpy.data.meshes["Bench"]
    for n, (u, v, rz) in enumerate([(-14.5, 5.5, 1), (-14.5, 0.5, 1), (-9.0, 13.0, 0), (9.0, 13.0, 0)], 1):
        # the bench's front is -Y: turn it to face the floor
        turn = math.pi / 2 if rz else 0.0
        ob = put(bench, f"PartyBench_{n}", u, v, rz=turn)
        x, y = ob.location.x, ob.location.y
        z = height(x, y)
        seat = Vector((x, y, z)) + Matrix.Rotation(ang + turn, 3, "Z") @ Vector((0, -0.05, 0.5))
        anchors.append(kit.empty(f"seat_party_{n}", seat, rz=ang + turn + math.pi, parent=root))
        kit.box_collider(f"PartyBench_{n}_col", (x, y, z + 0.45), (1.6, 0.5, 0.9), rz=ang + turn, parent=root)
        blobs.append((x, y, 1.3))

    # palms, lanterns, flowers, bushes around the rim
    palm = with_mats(mesh_palm(kit))
    taken = [(0, -17.5, 11.5), (0, 0, 12.0), (16.5, 5, 3.2), (-14.5, 3, 4.0), (-9, 13, 2.2), (9, 13, 2.2)]

    def scatter(me, name, n, rmin, rmax, clear, trunk=None, smin=0.9, smax=1.2):
        done = 0
        for _ in range(n * 60):
            if done >= n:
                return
            a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(rmin, rmax)
            u, v = math.cos(a) * r, math.sin(a) * r
            if abs(u) < 3.4 + clear and v > 0:
                continue                                                   # keep the arrival path open
            if any(math.hypot(u - tu, v - tv) < tr + clear for tu, tv, tr in taken):
                continue
            s = rnd.uniform(smin, smax)
            ob = put(me, f"{name}_{done}", u, v, rz=rnd.uniform(0, 2 * math.pi), s=s)
            taken.append((u, v, clear))
            if trunk:
                blobs.append((ob.location.x, ob.location.y, 1.9 * s))
                solid(f"{name}_{done}_trunk", u, v, TOP + 1.0, (0.45 * s, 0.45 * s, 2.0))
            done += 1

    scatter(palm, "Palm", 10, 16, 26.5, 1.7, trunk=True)
    scatter(bpy.data.meshes["StoneLantern"], "PartyLantern", 8, 15, 25, 1.0, smin=1.0, smax=1.0)
    scatter(bpy.data.meshes["Bush"], "PartyBush", 12, 15, 25, 0.9)
    scatter(bpy.data.meshes["Flowers"], "PartyFlowers", 18, 13, 25, 0.35)

    ground = kit.link(bpy.data.objects.new("PartyTerrain", with_mats(terrain(kit, blobs, local))), root)
    kit.mesh_collider("PartyTerrain_collider", ground.data, parent=root)
    kit.box_collider("Party_sea_floor", (CENTER[0], CENTER[1], -0.45), (130, 130, 0.2), parent=root)
    ring = bmesh.new()
    bmesh.ops.create_cone(ring, cap_ends=False, segments=40, radius1=R + 17, radius2=R + 17, depth=10)
    bmesh.ops.translate(ring, verts=ring.verts, vec=(CENTER[0], CENTER[1], 3))
    bmesh.ops.reverse_faces(ring, faces=ring.faces)                         # collision is one-sided: face the players
    ring_me = bpy.data.meshes.new("PartyBoundary")
    ring.to_mesh(ring_me)
    ring.free()
    ring_ob = bpy.data.objects.new("PartyBoundary_collider", ring_me)
    ring_ob["node"], ring_ob["convex"] = "collider", False
    kit.link(ring_ob, root)
    anchors.append(kit.empty("party_center", (CENTER[0], CENTER[1], TOP), rz=ang, parent=root))
    return props, anchors

"""2027 New Year island for two, its two docks and the boat (called by island_build.py).

A small candle-lit garden: rose gate, dance pavilion, tables for two behind hedges, benches facing the sea.
Everything is laid out in a local frame: +V points back to the main island's dock (arrival side), the open sea
and the fireworks are at the far end (-V). `kit` is island_build's namespace (Builder, place, colliders, palette, ...).
Extra materials next to Toon/Glow/Outline, tinted by the scene script (their vertex colours are white):
`Neon` (the 2027 letters and the gate heart) and `HeartFx` (the heart firework).
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

CENTER = (95.0, -220.0)
R = 25.0               # shoreline radius
TOP = 1.3              # plateau height
CELL = 1.25
DOCK_LEN = 13.0
DECK_Z = 0.85          # dock deck height above the sea

PALETTE = {
    "boat": (0.93, 0.27, 0.42), "boat_low": (1.0, 0.95, 0.88), "gold": (1.0, 0.78, 0.28), "sail": (1.0, 0.97, 0.90),
    "cream": (1.0, 0.95, 0.89), "linen": (1.0, 0.90, 0.90), "led": (0.22, 0.09, 0.17),
    "rose": (0.88, 0.16, 0.30), "blush": (1.0, 0.62, 0.70), "hedge": (0.22, 0.50, 0.34), "wine": (0.62, 0.10, 0.22),
    "palm": (0.24, 0.68, 0.44),
    "g_pink": (1.0, 0.62, 0.72), "g_gold": (1.0, 0.82, 0.48), "g_white": (1.0, 0.93, 0.80), "g_flame": (1.0, 0.70, 0.30),
}
GLOWS = {"g_pink", "g_gold", "g_white", "g_flame"}
BULBS = ["g_gold", "g_white", "g_gold", "g_pink"]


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
    gate, floor = local(0, R), local(0, 4)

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
        c = local(0, 0)
        if math.hypot(x - c[0], y - c[1]) < 7.0:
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
    b.box((0, -3.9, 2.25), (0.26, 0.26, 0.34), "g_white")                 # stern lantern
    rnd = random.Random(9)
    for y, w, k, g in st[1:-1]:                                           # roses on the gunwale, cushions on the thwarts
        for s in (-1, 1):
            roses(b, (s * w, y, g + 0.06), 0.26, 4, rnd, 0.13)
    for y in (-2.3, 1.5):
        for x in (-0.45, 0.45):
            b.box((x, y, 0.80), (0.72, 0.40, 0.10), "blush")
    heart_prism(b, (0, -4.02, 0.62), 0.021, 0.08, "gold", n=14)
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


def heart(n, k):
    """n points (x, z) on a heart outline; k scales it (about 32 k wide)."""
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        pts.append((16 * math.sin(t) ** 3 * k,
                    (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) * k))
    return pts


def balls_mesh(name, centers, r):
    """White balls for the script-tinted materials."""
    bm = bmesh.new()
    for c in centers:
        v = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)["verts"]
        bmesh.ops.translate(bm, verts=v, vec=c)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for d in col.data:
        d.color = (1, 1, 1, 1)
    return me


def roses(b, c, r, n, rnd, size=0.17):
    """A loose bunch of roses with a few leaves."""
    for i in range(n):
        a, d = rnd.uniform(0, 2 * math.pi), r * math.sqrt(rnd.random())
        p = (c[0] + math.cos(a) * d, c[1] + math.sin(a) * d * 0.7, c[2] + rnd.uniform(-0.5, 0.5) * r)
        b.ball(p, size * rnd.uniform(0.8, 1.25), rnd.choice(["rose", "blush", "rose", "cream"]) if i % 4 else "palm", sub=0)


def heart_prism(b, c, k, depth, key, rz=0.0, n=18):
    """Solid heart standing in the XZ plane, about 32 k wide."""
    rot = Matrix.Rotation(rz, 3, "Z")
    pts = heart(n, k)
    rings = [[b.bm.verts.new(Vector(c) + rot @ Vector((x, y, z))) for x, z in pts] for y in (-depth / 2, depth / 2)]
    b._take([b.bm.faces.new(r) for r in rings] +
            [b.bm.faces.new((rings[0][i], rings[0][(i + 1) % n], rings[1][(i + 1) % n], rings[1][i])) for i in range(n)], key)


def chain(b, pts, w, d, key):
    """Boxes along a polyline (w: thickness up/down, d: thickness sideways)."""
    for p, q in zip(pts, pts[1:]):
        p, q = Vector(p), Vector(q)
        v = q - p
        b.box((p + q) / 2, (v.length * 1.12, d, w), key, rz=math.atan2(v.y, v.x), ry=-math.atan2(v.z, math.hypot(v.x, v.y)))


def mesh_pavilion(kit):
    """Round dance deck, r = 5.6, with eight posts, linen drapes and roses; and its string lights (no outline)."""
    b, lights, rnd = kit.Builder(), kit.Builder(), random.Random(14)
    b.cyl((0, 0, -0.10), 5.7, 5.6, 0.24, "wood", 32)
    b.cyl((0, 0, 0.13), 3.65, 3.65, 0.022, "gold", 32)
    b.cyl((0, 0, 0.13), 3.45, 3.45, 0.03, "cream", 32)
    b._take([b.bm.faces.new([b.bm.verts.new((x, -z - 0.25, 0.168)) for x, z in reversed(heart(40, 0.125))])], "blush")   # inlaid heart
    tops = []
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        x, y = math.cos(a) * 5.0, math.sin(a) * 5.0
        b.cyl((x, y, 0.1), 0.14, 0.11, 3.5, "cream", 8)
        if abs(math.cos(a)) > 0.5:                                         # drapes on the sides; the front and back stay open
            b.box((x * 0.985, y * 0.985, 2.3), (0.16, 0.62, 2.3), "linen", rz=a)
            b.box((x * 0.98, y * 0.98, 1.35), (0.22, 0.34, 0.14), "g_gold", rz=a)
        roses(b, (x, y, 3.65), 0.42, 9, rnd)
        tops.append((x, y, 3.6))
    for i, t in enumerate(tops):
        n = tops[(i + 1) % 8]
        m = ((t[0] + n[0]) / 2, (t[1] + n[1]) / 2, 3.62)
        b.box(m, (math.dist(t, n), 0.14, 0.16), "cream", rz=math.atan2(n[1] - t[1], n[0] - t[0]))
        garland(lights, t, (0, 0, 5.3), 0.28, 9, 0.085)
        rib = [(t[0] * r, t[1] * r, 3.6 + 2.9 * math.sin(math.acos(r)) ** 1.1) for r in (1.0, 0.86, 0.66, 0.42, 0.18, 0.0)]
        chain(b, rib, 0.11, 0.13, "cream")                                               # open dome
        swag = [(t[0] + (n[0] - t[0]) * f, t[1] + (n[1] - t[1]) * f, 3.5 - 0.55 * 4 * f * (1 - f)) for f in (0, 0.2, 0.4, 0.6, 0.8, 1)]
        chain(b, swag, 0.30, 0.07, "linen")
        if abs(m[1]) < 4.0:                                                              # railings; front and back stay open
            a = math.atan2(n[1] - t[1], n[0] - t[0])
            for z in (0.42, 0.95):
                b.box((m[0], m[1], z), (math.dist(t, n) - 0.2, 0.08, 0.08), "cream", rz=a)
            for f in (-0.36, -0.18, 0, 0.18, 0.36):
                b.box((m[0] + (n[0] - t[0]) * f, m[1] + (n[1] - t[1]) * f, 0.56), (0.07, 0.07, 0.78), "cream", rz=a)
            heart_prism(b, (m[0], m[1], 0.72), 0.013, 0.10, "rose", rz=a, n=12)
        else:                                                                            # rose tubs beside the entrances
            for q in (t, n):
                b.cyl((q[0] * 0.98 + (0.42 if q[0] < 0 else -0.42) * -1, q[1], 0.12), 0.24, 0.32, 0.42, "gold", 8)
                roses(b, (q[0] * 0.98 + (0.42 if q[0] < 0 else -0.42) * -1, q[1], 0.72), 0.32, 9, rnd, 0.15)
        garland(lights, t, n, 0.35, 6, 0.075)
    b.cyl((0, 0, 4.55), 0.04, 0.04, 1.9, "gold", 5)                                      # chandelier
    for z, r, n in ((4.55, 1.05, 10), (4.95, 0.62, 6)):
        for i in range(n):
            a0, a1 = i / n * 2 * math.pi, (i + 1) / n * 2 * math.pi
            x, y = math.cos(a0) * r, math.sin(a0) * r
            chain(b, [(x, y, z), (math.cos(a1) * r, math.sin(a1) * r, z)], 0.06, 0.06, "gold")
            b.cyl((x, y, z), 0.035, 0.035, 0.18, "cream", 5)
            b.ball((x, y, z + 0.25), 0.07, "g_flame", sub=0, squash=(0.7, 0.7, 1.5))
            b.ball((x, y, z - 0.16), 0.06, "mirror", sub=0, squash=(0.7, 0.7, 1.7))
    b.ball((0, 0, 4.42), 0.16, "g_white", sub=0)
    heart_prism(b, (0, 0, 7.0), 0.032, 0.22, "g_pink")                                    # on top of the dome
    return b.mesh("Pavilion"), lights.mesh("PavilionLights")


def mesh_gate(kit):
    """Rose arch across the path; the glowing heart on top is a separate Neon mesh."""
    b, rnd = kit.Builder(), random.Random(7)
    for x in (-1.9, 1.9):
        b.cyl((x, 0, 0), 0.13, 0.11, 3.0, "cream", 8)
        for i in range(5):
            roses(b, (x, 0, 0.35 + i * 0.6), 0.24, 3, rnd, 0.15)
    for i in range(17):
        a = math.pi * i / 16
        c = (-1.9 * math.cos(a), 0, 3.0 + 0.95 * math.sin(a))
        b.ball(c, 0.15, "palm", sub=0)
        roses(b, c, 0.24, 3, rnd, 0.17)
    return b.mesh("Gate")


def mesh_table(kit):
    """Candle-lit table for two (chairs are separate)."""
    b, rnd = kit.Builder(), random.Random(3)
    b.cyl((0, 0, 0), 0.30, 0.10, 0.10, "wood_dark", 8)
    b.cyl((0, 0, 0.05), 0.07, 0.07, 0.62, "wood_dark", 6)
    b.cyl((0, 0, 0.44), 0.70, 0.58, 0.26, "linen", 14)
    b.cyl((0, 0, 0.70), 0.56, 0.56, 0.03, "cream", 14)
    for x, y, h in ((0, 0.16, 0.24), (0.11, 0.24, 0.16), (-0.11, 0.24, 0.13)):
        b.cyl((x, y, 0.73), 0.035, 0.035, h, "cream", 6)
        b.ball((x, y, 0.73 + h + 0.05), 0.05, "g_flame", sub=0, squash=(0.7, 0.7, 1.5))
    roses(b, (0, -0.14, 0.82), 0.10, 7, rnd, 0.06)
    for x in (-0.33, 0.33):
        b.cyl((x, 0.02, 0.73), 0.11, 0.11, 0.015, "g_white", 10)
        b.cyl((x * 0.8, 0.22, 0.73), 0.012, 0.012, 0.10, "mirror", 4)
        b.cyl((x * 0.8, 0.22, 0.83), 0.025, 0.05, 0.10, "wine", 6)
    b.cyl((0, 0, 0), 2.0, 2.0, 0.10, "wine", 20)                          # round rug
    b.cyl((0, 0, 0.10), 1.75, 1.75, 0.012, "linen", 20)
    b.cyl((1.35, 0.95, 0), 0.05, 0.04, 0.85, "gold", 6)                    # champagne bucket on a stand
    b.cyl((1.35, 0.95, 0.85), 0.15, 0.20, 0.28, "mirror", 8)
    b.cyl((1.38, 0.95, 1.0), 0.055, 0.03, 0.36, "hedge", 6)
    b.cyl((-1.4, 0.95, 0), 0.16, 0.04, 0.10, "gold", 8)                    # standing candelabra
    b.cyl((-1.4, 0.95, 0.05), 0.03, 0.03, 1.45, "gold", 5)
    for dx in (-0.26, 0, 0.26):
        b.box((-1.4 + dx / 2, 0.95, 1.38), (abs(dx) + 0.05, 0.04, 0.04), "gold")
        b.cyl((-1.4 + dx, 0.95, 1.40), 0.035, 0.035, 0.20 + (0.08 if dx == 0 else 0), "cream", 5)
        b.ball((-1.4 + dx, 0.95, 1.68 + (0.08 if dx == 0 else 0)), 0.065, "g_flame", sub=0, squash=(0.7, 0.7, 1.5))
    return b.mesh("Table")


def mesh_chair(kit):
    """Front is -Y, seat top at 0.49 like the benches."""
    b = kit.Builder()
    b.box((0, 0, 0.45), (0.50, 0.46, 0.08), "cream")
    b.box((0, 0.21, 0.82), (0.50, 0.07, 0.62), "cream")
    b.box((0, 0.165, 0.88), (0.34, 0.03, 0.34), "blush")
    for x in (-0.2, 0.2):
        for y in (-0.17, 0.17):
            b.box((x, y, 0.21), (0.06, 0.06, 0.42), "gold")
    return b.mesh("Chair")


def mesh_hedge(kit):
    """U-shaped hedge, 5 m wide, open toward -Y."""
    b, rnd = kit.Builder(), random.Random(21)
    b.box((0, 1.6, 0.8), (5.0, 0.7, 1.6), "hedge")
    for s in (-1, 1):
        b.box((s * 2.2, 0.35, 0.65), (0.6, 2.0, 1.3), "hedge")
    for i in range(16):
        b.ball((-2.2 + i * 0.295, 1.24, rnd.uniform(0.35, 1.5)), 0.12, rnd.choice(["rose", "blush", "cream"]), sub=0)
    for s in (-1, 1):
        b.cyl((s * 2.2, 1.6, 1.5), 0.06, 0.05, 1.5, "wood_dark", 6)
        b.ball((s * 2.2, -0.35, 1.62), 0.42, "hedge", sub=1)               # clipped ball with roses
        roses(b, (s * 2.2, -0.45, 1.72), 0.40, 7, rnd, 0.11)
    heart_prism(b, (0, 1.6, 2.02), 0.032, 0.34, "hedge")
    heart_prism(b, (0, 1.40, 2.02), 0.019, 0.08, "g_pink", n=14)
    for s in (-1, 1):
        for i in range(3):                                                 # paper hearts on the light string
            heart_prism(b, (s * (0.55 + i * 0.62), 1.6, 2.42 + i * 0.09), 0.007, 0.03, "blush", n=10)
    garland(b, (-2.2, 1.6, 2.95), (2.2, 1.6, 2.95), 0.45, 11, 0.085)
    return b.mesh("Hedge")


def mesh_candle(kit):
    b = kit.Builder()
    b.cyl((0, 0, 0), 0.15, 0.15, 0.05, "gold", 8)
    b.cyl((0, 0, 0.05), 0.08, 0.08, 0.20, "cream", 6)
    b.ball((0, 0, 0.33), 0.085, "g_flame", sub=0, squash=(0.7, 0.7, 1.6))
    return b.mesh("Candle")


def mesh_sky_lantern(kit):
    b = kit.Builder()
    b.cyl((0, 0, 0), 0.34, 0.52, 0.9, "g_gold", 8)
    b.cyl((0, 0, 0.9), 0.52, 0.22, 0.22, "g_white", 8)
    b.cyl((0, 0, -0.05), 0.35, 0.35, 0.06, "wood_dark", 8)
    return b.mesh("SkyLantern")


def mesh_light_arch(kit):
    """One hoop of the light tunnel over the path."""
    b = kit.Builder()
    pts = [(-2.0, 0, 0), (-2.0, 0, 1.1), (-2.0, 0, 2.1)]
    pts += [(-2.0 * math.cos(a), 0, 2.1 + 1.25 * math.sin(a)) for a in [math.pi * i / 10 for i in range(1, 10)]]
    pts += [(2.0, 0, 2.1), (2.0, 0, 1.1), (2.0, 0, 0)]
    chain(b, pts, 0.08, 0.08, "cream")
    for i, (p, q) in enumerate(zip(pts, pts[1:])):
        for f in (0.25, 0.75):
            c = Vector(p).lerp(Vector(q), f)
            b.ball((c.x * 0.965, 0.0, c.z - 0.02), 0.085, BULBS[i % 4], sub=0)
    heart_prism(b, (0, 0, 2.92), 0.012, 0.06, "g_pink", n=12)
    return b.mesh("LightArch")


def mesh_swan_pond(kit):
    """Round pond with a stone rim, lilies and two swans whose necks draw a heart."""
    b, rnd = kit.Builder(), random.Random(4)
    b.cyl((0, 0, 0.02), 2.75, 2.75, 0.10, "pond", 24)
    for i in range(20):
        a = i / 20 * 2 * math.pi
        b.box((math.cos(a) * 2.9, math.sin(a) * 2.9, 0.13), (0.42, 0.86, 0.30), "stone", rz=a)
    k = 0.055
    for s in (-1, 1):
        neck = []
        for i in range(9):
            t = math.pi * (1 - i / 8 * 0.93)
            neck.append((s * 16 * math.sin(t) ** 3 * k + s * 0.05, 0,
                         1.32 + (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) * k))
        chain(b, neck, 0.17, 0.17, "cream")
        head = neck[-1]
        b.ball((head[0], 0, head[2]), 0.15, "cream", sub=1)
        b.box((head[0] - s * 0.13, 0, head[2] - 0.09), (0.16, 0.08, 0.07), "g_flame", ry=s * -0.7)
        b.ball((s * 0.95, 0, 0.36), 0.52, "cream", sub=1, squash=(1.45, 0.85, 0.72))
        for d in (-1, 1):
            b.ball((s * 1.15, d * 0.33, 0.50), 0.36, "linen", sub=1, squash=(1.5, 0.35, 0.75))
        b.box((s * 1.78, 0, 0.60), (0.42, 0.30, 0.14), "cream", ry=s * -0.6)
    for i in range(7):
        a, r = i / 7 * 2 * math.pi + 0.3, rnd.uniform(1.9, 2.35)
        x, y = math.cos(a) * r, math.sin(a) * r * 1.0
        b.cyl((x, y, 0.12), 0.27, 0.27, 0.025, "palm", 8)
        if i % 2:
            for q in range(5):
                w = q / 5 * 2 * math.pi
                b.ball((x + math.cos(w) * 0.10, y + math.sin(w) * 0.10, 0.21), 0.10, "blush", sub=0, squash=(0.8, 0.8, 1.2))
            b.ball((x, y, 0.27), 0.055, "g_gold", sub=0)
    return b.mesh("SwanPond")


def mesh_float(kit):
    """Floating lotus candle."""
    b = kit.Builder()
    b.cyl((0, 0, 0.0), 0.36, 0.36, 0.05, "palm", 8)
    for i in range(6):
        a = i / 6 * 2 * math.pi
        b.ball((math.cos(a) * 0.17, math.sin(a) * 0.17, 0.12), 0.15, "blush" if i % 2 else "cream", sub=0, squash=(0.8, 0.8, 1.1))
    b.ball((0, 0, 0.30), 0.10, "g_flame", sub=0, squash=(0.7, 0.7, 1.6))
    return b.mesh("LotusCandle")


def mesh_balloons(kit):
    """Five heart balloons on strings tied to a gift box."""
    b = kit.Builder()
    b.box((0, 0, 0.2), (0.5, 0.5, 0.4), "cream")
    b.box((0, 0, 0.2), (0.52, 0.12, 0.42), "rose")
    b.box((0, 0, 0.2), (0.12, 0.52, 0.42), "rose")
    for x, y, z, k, key in ((0, 0, 3.0, 0.028, "g_pink"), (-0.55, 0.12, 2.5, 0.024, "rose"), (0.55, -0.1, 2.55, 0.024, "blush"),
                            (-0.28, -0.2, 2.0, 0.020, "cream"), (0.32, 0.2, 1.95, 0.020, "rose")):
        chain(b, [(0, 0, 0.4), (x, y, z - 17 * k)], 0.018, 0.018, "cream")
        heart_prism(b, (x, y, z), k, 0.24, key, n=14)
    return b.mesh("HeartBalloons")


def mesh_topiary(kit):
    """Tall clipped heart in a gold pot."""
    b, rnd = kit.Builder(), random.Random(8)
    b.cyl((0, 0, 0), 0.34, 0.46, 0.55, "gold", 8)
    b.cyl((0, 0, 0.5), 0.08, 0.08, 0.7, "trunk", 6)
    heart_prism(b, (0, 0, 2.0), 0.052, 0.55, "hedge", n=22)
    for i, (x, z) in enumerate(heart(16, 0.052)):
        for s in (-1, 1):
            b.ball((x * 0.88, s * 0.29, 2.0 + z * 0.88), 0.10, "rose" if i % 2 else "blush", sub=0)
    roses(b, (0, 0, 0.6), 0.36, 8, rnd, 0.12)
    return b.mesh("Topiary")


def mesh_campfire(kit):
    """Fire pit with a picnic blanket and a log seat for two; the sitters on the log (y = 1.5) look toward -Y."""
    b, rnd = kit.Builder(), random.Random(6)
    for i in range(10):
        a = i / 10 * 2 * math.pi
        b.ball((math.cos(a) * 0.62, math.sin(a) * 0.62, 0.10), 0.17, "stone", sub=0, squash=(1.1, 0.9, 0.8))
    for i in range(4):
        b.box((0, 0, 0.16 + i * 0.03), (0.95, 0.13, 0.13), "trunk", rz=i * 0.8, ry=0.12)
    for x, y, h in ((0, 0, 0.6), (0.14, 0.07, 0.4), (-0.13, -0.05, 0.42)):
        b.cyl((x, y, 0.2), 0.17, 0.01, h, "g_flame", 6)
    b.box((0, 1.55, 0.24), (2.1, 0.46, 0.46), "trunk")                     # log with a flat seat
    b.box((0, 1.55, 0.475), (1.9, 0.44, 0.05), "blush")
    b.box((0, 3.0, 0.03), (2.4, 1.7, 0.05), "rose", rz=0.06)               # blanket
    for i in range(3):
        b.box((-0.7 + i * 0.7, 3.0, 0.06), (0.16, 1.6, 0.02), "cream", rz=0.06)
    b.box((-0.6, 3.1, 0.2), (0.56, 0.38, 0.3), "wood")                     # basket
    b.box((-0.6, 3.1, 0.37), (0.6, 0.42, 0.05), "wood_dark")
    for x, y, key in ((0.55, 3.35, "blush"), (0.75, 2.75, "cream")):
        b.box((x, y, 0.16), (0.5, 0.42, 0.18), key, rz=0.4)
    heart_prism(b, (0.1, 2.85, 0.24), 0.012, 0.12, "g_pink", n=12)
    for s in (-1, 1):
        b.cyl((s * 1.6, 2.2, 0), 0.05, 0.04, 2.3, "wood_dark", 5)
        roses(b, (s * 1.6, 2.2, 2.35), 0.24, 6, rnd, 0.13)
    garland(b, (-1.6, 2.2, 2.3), (1.6, 2.2, 2.3), 0.35, 9, 0.08)
    return b.mesh("Campfire")


def mesh_tree_lights(kit):
    """Jar lights hanging under a sakura crown."""
    b = kit.Builder()
    for i in range(7):
        a = i * 2.4
        r, z = 0.75 + 0.13 * i, 1.35 + (i * 3 % 4) * 0.16
        x, y = math.cos(a) * r, math.sin(a) * r
        b.box((x, y, (z + 2.9) / 2), (0.02, 0.02, 2.9 - z), "ink")
        b.box((x, y, z), (0.15, 0.15, 0.22), BULBS[i % 4])
    return b.mesh("TreeLights")


def mesh_sign(kit):
    """Countdown sign under the 2027 letters, front +Y."""
    b, rnd = kit.Builder(), random.Random(5)
    b.box((0, 0, 1.35), (5.6, 0.24, 2.1), "led")
    b.box((0, 0, 2.45), (5.9, 0.36, 0.14), "gold")
    b.box((0, 0, 0.26), (5.9, 0.36, 0.14), "gold")
    for s in (-1, 1):
        b.box((s * 2.87, 0, 1.25), (0.16, 0.30, 2.5), "gold")
        roses(b, (s * 2.9, 0.1, 2.4), 0.42, 12, rnd, 0.2)
        roses(b, (s * 2.9, 0.15, 0.3), 0.50, 12, rnd, 0.2)
    return b.mesh("CountdownSign")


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
    rnd = random.Random(12)
    tall = (1.0, 5.0, 9.0, DOCK_LEN - 0.3)
    for y in tall:                                                         # string lights along the open side
        b.cyl((-1.25, y, 1.3), 0.06, 0.05, 1.5, "wood_dark", 5)
        roses(b, (-1.25, y, 2.75), 0.20, 4, rnd, 0.12)
    for y0, y1 in zip(tall, tall[1:]):
        garland(b, (-1.25, y0, 2.7), (-1.25, y1, 2.7), 0.4, 8, 0.08)
    for x in (-2.1, 2.1):
        roses(b, (x, 0.15, 2.85), 0.36, 8, rnd, 0.16)
        roses(b, (x, 0.15, 4.2), 0.30, 6, rnd, 0.15)
    for x in (-2.1, 2.1):                                                  # signboard over the entrance (text: scene script)
        b.box((x, 0.3, 2.0), (0.18, 0.18, 4.6), "wood_dark")
        b.box((x, 0.3, 4.45), (0.32, 0.32, 0.32), "g_pink")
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

    zs = TOP - 0.05
    neon = kit.unlit("Neon")

    # rose gate with a glowing heart
    put(with_mats(mesh_gate(kit)), "Gate", 0, 17.0)
    for s in (-1, 1):
        solid(f"Gate_post_{s > 0}", s * 1.9, 17.0, TOP + 1.5, (0.5, 0.5, 3.2))
    me = balls_mesh("GateHeart", [(x, 0, z) for x, z in heart(30, 0.052)], 0.085)
    me.materials.append(neon)
    put(me, "GateHeart", 0, 17.0, z=height(*local(0, 17.0)) + 4.85, outlined=False)

    # dance pavilion in the middle; two dance spots turn slowly around `dance_pivot`
    pavilion, lights = mesh_pavilion(kit)
    put(with_mats(pavilion), "Pavilion", 0, 0, z=TOP)
    put(with_mats(lights), "PavilionLights", 0, 0, z=TOP, outlined=False)
    bm = bmesh.new()                                                       # sloped edge: the capsule cannot climb a step
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=6.6, radius2=5.6, depth=0.34)
    deck_me = bpy.data.meshes.new("Pavilion_deck")
    bm.to_mesh(deck_me)
    bm.free()
    x, y = local(0, 0)
    kit.mesh_collider("Pavilion_deck_collider", deck_me, parent=root, loc=(x, y, TOP - 0.03))["convex"] = True
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * math.pi
        solid(f"Pavilion_post_{i}", math.cos(a) * 5.0, math.sin(a) * 5.0, TOP + 1.8, (0.32, 0.32, 3.6))
    pivot = kit.empty("dance_pivot", (x, y, TOP + 0.16), rz=ang, parent=root)
    for n, s in ((1, 1), (2, -1)):                                         # an empty's +Y is where the player faces
        kit.empty(f"seat_dance_{n}", (s * 0.36, 0, 0), rz=s * math.pi / 2, parent=pivot)
    anchors.append(pivot)

    # tables for two, each behind its own hedge
    table, chair, hedge = with_mats(mesh_table(kit)), with_mats(mesh_chair(kit)), with_mats(mesh_hedge(kit))
    seat_n = 0

    def seat(u, v, facing, z):
        """facing: rotation whose -Y is the sitter's front, like the bench mesh."""
        nonlocal seat_n
        seat_n += 1
        x, y = local(u, v)
        off = Matrix.Rotation(ang + facing, 3, "Z") @ Vector((0, -0.05, 0.5))
        anchors.append(kit.empty(f"seat_party_{seat_n}", Vector((x, y, z)) + off, rz=ang + facing + math.pi, parent=root))

    for n, (u, v, rz) in enumerate([(-12.5, 4.0, math.pi / 2), (12.5, 4.0, -math.pi / 2), (11.5, -8.0, -2.1)], 1):
        c, s = math.cos(rz), math.sin(rz)
        at = lambda a, b: (u + a * c - b * s, v + a * s + b * c)
        put(table, f"Table_{n}", u, v, rz=rz)
        solid(f"Table_{n}_col", u, v, TOP + 0.4, (1.1, 1.1, 0.8), rz=rz)
        put(hedge, f"Hedge_{n}", *at(0, 0.5), rz=rz)
        solid(f"Hedge_{n}_back", *at(0, 2.1), TOP + 0.8, (5.0, 0.7, 1.7), rz=rz)
        for sd in (-1, 1):
            solid(f"Hedge_{n}_{sd > 0}", *at(sd * 2.2, 0.85), TOP + 0.7, (0.6, 2.0, 1.5), rz=rz)
            turn = rz - sd * math.pi / 2                                   # chairs face each other over the table
            cu, cv = at(sd * 1.0, 0)
            put(chair, f"Chair_{n}_{sd > 0}", cu, cv, rz=turn)
            solid(f"Chair_{n}_{sd > 0}_col", cu, cv, TOP + 0.45, (0.5, 0.5, 0.9), rz=turn)
            seat(cu, cv, turn, TOP)
        blobs.append((*local(u, v), 2.4))

    # light tunnel from the gate to the pavilion
    arch = with_mats(mesh_light_arch(kit))
    for i, v in enumerate((9.3, 11.5, 13.7, 15.5)):
        put(arch, f"LightArch_{i}", 0, v)
        for s in (-1, 1):
            solid(f"LightArch_{i}_{s > 0}", s * 2.0, v, TOP + 1.0, (0.16, 0.16, 2.0))
    for i in (0, 1, 3, 4, 5, 7):                                           # pavilion railings (spans at 0, 45, 135, ... degrees)
        a = i / 8 * 2 * math.pi
        if abs(math.sin(a)) < 0.9:
            solid(f"Pavilion_rail_{i}", math.cos(a) * 4.62, math.sin(a) * 4.62, TOP + 0.6, (3.6, 0.14, 0.9), rz=a + math.pi / 2)

    # swan pond on one side of the path, a heart of candles and petals on the other
    put(with_mats(mesh_swan_pond(kit)), "SwanPond", 8.0, 12.0)
    solid("SwanPond_col", 8.0, 12.0, TOP + 0.3, (4.4, 4.4, 0.8))
    solid("SwanPond_col2", 8.0, 12.0, TOP + 0.3, (4.4, 4.4, 0.8), rz=math.pi / 4)

    # campfire with a log for two and a picnic blanket
    cu, cv, crz = -10.5, -8.5, 0.75
    put(with_mats(mesh_campfire(kit)), "Campfire", cu, cv, rz=crz)
    solid("Campfire_col", cu, cv, TOP + 0.3, (1.3, 1.3, 0.8), rz=crz)
    c, s = math.cos(crz), math.sin(crz)
    lu, lv = cu - 1.55 * s, cv + 1.55 * c
    solid("Campfire_log_col", lu, lv, TOP + 0.3, (2.1, 0.5, 0.6), rz=crz)
    for d in (-0.45, 0.45):
        seat(lu + d * c, lv + d * s, crz, TOP)
    x, y = local(cu, cv)
    anchors.append(kit.empty("campfire", (x, y, TOP + 0.35), rz=ang, parent=root))

    # topiary hearts beside the sign, balloons at the gate and the benches
    topiary, balloons = with_mats(mesh_topiary(kit)), with_mats(mesh_balloons(kit))
    for s in (-1, 1):
        put(topiary, f"Topiary_{s > 0}", s * 4.3, -11.8)
        solid(f"Topiary_{s > 0}_col", s * 4.3, -11.8, TOP + 1.3, (0.9, 0.7, 2.6))
        put(topiary, f"TopiaryGate_{s > 0}", s * 3.4, 17.2, s=0.85)
        solid(f"TopiaryGate_{s > 0}_col", s * 3.4, 17.2, TOP + 1.1, (0.8, 0.6, 2.2))
        put(balloons, f"Balloons_{s > 0}", s * 3.2, -16.6)
        put(balloons, f"BalloonsDeck_{s > 0}", s * 4.0, 7.2)

    # ring of lights around the garden; the arrival side and the sea view stay open
    b = kit.Builder()
    last = None
    for i in range(22):
        a = math.pi / 2 + (i + 0.5) / 22 * 2 * math.pi
        u, v = math.cos(a) * 19.6, math.sin(a) * 19.6
        if v < -14.5 or v > 17.8:
            last = None
            continue
        z = height(*local(u, v))
        b.cyl((u, v, z - 0.1), 0.08, 0.06, 2.9, "wood_dark", 5)
        b.box((u, v, z + 2.95), (0.26, 0.26, 0.30), "g_gold")
        if last:
            garland(b, last, (u, v, z + 2.75), 0.55, 9, 0.09)
        last = (u, v, z + 2.75)
    put(with_mats(b.mesh("RimLights")), "RimLights", 0, 0, z=0.0, outlined=False)

    # countdown sign with the 2027 letters, facing the pavilion
    put(with_mats(mesh_sign(kit)), "CountdownSign", 0, -12.0, z=zs)
    solid("CountdownSign_col", 0, -12.0, zs + 1.3, (6.0, 0.5, 2.6))
    boxes = []
    digits(lambda c, s: boxes.append((c, s)), "2027", 1.9, 0.32, 0.26, 0, 0, gap=0.42)
    big = flat_mesh("Big2027", boxes)
    big.materials.append(neon)
    put(big, "Big2027", 0, -12.0, rz=math.pi, z=zs + 3.55, outlined=False)
    x, y = local(0, -11.85)
    anchors.append(kit.empty("party_board", (x, y, zs + 1.35), rz=ang + math.pi, parent=root))

    # two benches on the far shore, facing the open sea and the fireworks; two seats each
    bench = bpy.data.meshes["Bench"]
    for n, u in enumerate((-6.0, 6.0), 1):
        v = -17.0
        ob = put(bench, f"PartyBench_{n}", u, v)
        z = height(ob.location.x, ob.location.y)
        kit.box_collider(f"PartyBench_{n}_col", (ob.location.x, ob.location.y, z + 0.45), (1.6, 0.5, 0.9), rz=ang, parent=root)
        for side in (-0.4, 0.4):
            seat(u + side, v, 0.0, z)
        blobs.append((ob.location.x, ob.location.y, 1.3))

    # candles: pairs along the path, a ring around the deck, and by the benches
    candle = with_mats(mesh_candle(kit))
    spots = [(s * 1.75, 8.2 + i * 2.2) for i in range(6) for s in (-1, 1) if abs(8.2 + i * 2.2 - 17.0) > 0.9]
    for i in range(18):
        a = (i + 0.5) / 18 * 2 * math.pi
        if abs(math.cos(a)) > 0.3:                                         # leave the front and the back open
            spots.append((math.cos(a) * 7.1, math.sin(a) * 7.1))
    spots += [(s * (6.0 + d), -17.1) for s in (-1, 1) for d in (-1.25, 1.25)]
    spots += [(-8.0 + x, 12.2 - z) for x, z in heart(20, 0.15)]
    for i, (u, v) in enumerate(spots):
        put(candle, f"Candle_{i}", u, v)
    lotus = with_mats(mesh_float(kit))                                     # lotus candles on the sea by the dock and beyond the benches
    edge = radius_at(ang + math.pi / 2)
    for i in range(16):
        s = 1 if i % 2 else -1
        if i < 10:
            u, v = s * (3.6 + (i * 7 % 5) * 0.9) + (2.2 if s > 0 else 0), edge + 2.5 + (i // 2) * 2.2
        else:
            u, v = (i - 12.5) * 3.4, -28.5 - (i * 3 % 4) * 1.1
        put(lotus, f"Lotus_{i}", u, v, z=0.03)

    # rose petals on the path and the deck: single upward faces
    bm = bmesh.new()
    for i in range(330):
        if i >= 230:                                                       # inside the candle heart
            x0, z0 = heart(25, 0.13)[i % 25]
            f = math.sqrt(rnd.random())
            u, v = -8.0 + x0 * f, 12.2 - z0 * f
        elif i % 3:
            u, v = rnd.gauss(0, 0.85), rnd.uniform(6.8, 20.0)
        else:
            a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(1.4, 5.2)
            u, v = math.cos(a) * r, math.sin(a) * r
        x, y = local(u, v)
        z = TOP + 0.19 if math.hypot(u, v) < 5.5 else height(x, y) + 0.05
        a, k = rnd.uniform(0, 2 * math.pi), rnd.uniform(0.06, 0.11)
        bm.faces.new([bm.verts.new((x + math.cos(a + q * math.pi / 2) * k * (1 if q % 2 else 0.6),
                                    y + math.sin(a + q * math.pi / 2) * k * (1 if q % 2 else 0.6), z)) for q in range(4)])
    petals = bpy.data.meshes.new("Petals")
    bm.to_mesh(petals)
    bm.free()
    kit.bake_mesh(petals, [rnd.choice(["rose", "blush", "blush"]) for _ in petals.polygons])
    kit.link(bpy.data.objects.new("Petals", with_mats(petals)), root)

    # animated by the scene script: sky lanterns and the heart firework
    lantern = with_mats(mesh_sky_lantern(kit))
    for i in range(12):
        put(lantern, f"sky_lantern_{i + 1}", -17 + (i * 5 % 12) * 3.1, -28 - (i * 7 % 5) * 3, z=-6.0, outlined=False)
    fx = balls_mesh("HeartFx", [(x, 0, z) for x, z in heart(44, 1.0)] + [(x, 0, z) for x, z in heart(26, 0.6)], 1.0)
    fx.materials.append(kit.unlit("HeartFx"))
    put(fx, "heart_fx", 0, -62, z=38.0, s=0.5, outlined=False)

    # trees and flowers around the rim
    palm, tree_lights = with_mats(mesh_palm(kit)), with_mats(mesh_tree_lights(kit))
    taken = [(0, 0, 8.0), (-13.3, 4, 3.6), (13.3, 4, 3.6), (12.3, -9.0, 3.6), (0, -12, 4.2), (-6, -17, 2.6), (6, -17, 2.6),
             (8, 12, 3.8), (-8, 12.2, 3.6), (-10.5, -7.5, 3.8), (-4.2, -11.8, 1.4), (4.2, -11.8, 1.4)]

    def scatter(me, name, n, rmin, rmax, clear, trunk=None, smin=0.9, smax=1.2):
        done = 0
        for _ in range(n * 60):
            if done >= n:
                return
            a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(rmin, rmax)
            u, v = math.cos(a) * r, math.sin(a) * r
            if abs(u) < 2.6 + clear and v > 0 or v < -15 and trunk:
                continue                                                   # the arrival path and the sea view stay open
            if any(math.hypot(u - tu, v - tv) < tr + clear for tu, tv, tr in taken):
                continue
            s = rnd.uniform(smin, smax)
            ob = put(me, f"{name}_{done}", u, v, rz=rnd.uniform(0, 2 * math.pi), s=s)
            taken.append((u, v, clear))
            if me.name == "Sakura":
                put(tree_lights, f"TreeLights_{done}", u, v, rz=rnd.uniform(0, 6), s=s, outlined=False)
            if trunk:
                blobs.append((ob.location.x, ob.location.y, 1.9 * s))
                solid(f"{name}_{done}_trunk", u, v, TOP + 1.0, (0.45 * s, 0.45 * s, 2.0))
            done += 1

    scatter(bpy.data.meshes["Sakura"], "PartySakura", 9, 11, 20, 1.6, trunk=True, smin=0.85, smax=1.05)
    scatter(palm, "Palm", 6, 16, 21.5, 1.4, trunk=True)
    scatter(bpy.data.meshes["StoneLantern"], "PartyLantern", 6, 10, 20, 0.8, smin=0.8, smax=0.9)
    scatter(bpy.data.meshes["Bush"], "PartyBush", 10, 10, 20, 0.8)
    scatter(bpy.data.meshes["Flowers"], "PartyFlowers", 14, 8.5, 20.5, 0.3)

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

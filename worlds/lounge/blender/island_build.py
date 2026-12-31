"""Build the Lounge island for worldkit (PERS-39 step 3).

Anime cel-shaded, style B (Rifky 2026-12-15): unlit materials, three toon bands baked into vertex
colours, inverted-hull outlines on props, baked blob shadows on the ground. A larger world than the
old Lounge (Rifky: "bikin dunia lebih luas"): a ~90 x 70 m main island with a hill lookout, a house
shelf, a pond and a spawn plaza, plus two islets joined by bridges.

worldkit contract (glTF extras): a static `rigidbody` root; material-less `collider` meshes; named
empties for script anchors (spawn, seat_*, door_house, mirror). Materials: `Toon` (dimmed at night by
the scene script), `Glow` (lamps/windows, never dimmed), `Outline`; the script finds them by name.

Run: blender -b --factory-startup -P island_build.py -- <out_dir>
Writes <out_dir>/island.glb and <out_dir>/island.blend, prints a JSON summary line "SUMMARY {...}".
"""
import sys
import json
import math
import random
import os
import bpy
import bmesh
from types import SimpleNamespace
from mathutils import Vector, Matrix, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lounge_colors import screen  # noqa: E402
import party_build  # noqa: E402

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp"
random.seed(6)

# ---------------------------------------------------------------- palette (sRGB, shown as-is: the world uses toneMapping none)
C = {
    "grass": (0.42, 0.76, 0.40), "grass2": (0.52, 0.82, 0.42), "meadow": (0.64, 0.86, 0.46),
    "sand": (1.00, 0.88, 0.62), "foam": (1.0, 1.0, 1.0), "rock": (0.62, 0.62, 0.74),
    "path": (0.90, 0.72, 0.50), "cliff": (0.74, 0.56, 0.44),
    "sea": (0.18, 0.62, 0.92), "pond": (0.30, 0.80, 0.95),
    "trunk": (0.52, 0.32, 0.24), "sakura": (1.00, 0.62, 0.78), "leaf": (0.30, 0.70, 0.42),
    "pine": (0.16, 0.52, 0.42), "bush": (0.38, 0.76, 0.40),
    "wood": (0.88, 0.60, 0.36), "wood_dark": (0.55, 0.34, 0.24), "wall": (1.00, 0.93, 0.78),
    "roof": (0.92, 0.36, 0.36), "stone": (0.78, 0.78, 0.84), "torii": (0.95, 0.24, 0.20),
    "ink": (0.12, 0.10, 0.14), "metal": (0.30, 0.30, 0.38),
    "flower_p": (1.0, 0.55, 0.75), "flower_y": (1.0, 0.88, 0.30), "flower_w": (1.0, 1.0, 1.0),
    "glow": (1.0, 0.86, 0.50), "mirror": (0.70, 0.90, 1.00),
}
C.update(party_build.PALETTE)
GLOW = {"glow", "mirror"} | party_build.GLOWS
LIGHT = Vector((-0.45, 0.55, 0.70)).normalized()
BANDS = [(0.40, 1.0), (-0.05, 0.84), (-2.0, 0.66)]
SHADOW_TINT = Vector((0.82, 0.86, 1.0))
OUTLINE = 0.03

# ---------------------------------------------------------------- terrain shape
MAIN = dict(c=(0.0, 0.0), rx=45.0, ry=35.0, seed=1.7)
ISLETS = [dict(c=(62.0, 6.0), rx=11.0, ry=10.0, seed=4.2, top=1.1),
          dict(c=(-16.0, -50.0), rx=10.0, ry=9.0, seed=7.9, top=0.9)]
HILL = (-22.0, 13.0)
LOOKOUT_H = 8.5
SHELF = (-4.0, 4.0)
SHELF_H = 2.2
PLAZA = (9.0, -8.0)
PLAZA_H = 1.2
POND = (15.0, 11.0)
POND_R = 5.5
POND_LEVEL = 0.95
CELL = 1.25
BOUNDS = (-62.0, 82.0, -70.0, 50.0)


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def norm_dist(x, y, isl):
    dx, dy = x - isl["c"][0], y - isl["c"][1]
    th = math.atan2(dy, dx)
    wobble = 1 + 0.10 * noise.noise(Vector((math.cos(th) * 1.6, math.sin(th) * 1.6, isl["seed"])))
    return math.hypot(dx / isl["rx"], dy / isl["ry"]) / wobble


def gauss(x, y, c, s):
    return math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2) / (2 * s * s))


def flatten(h, x, y, c, r, level):
    w = 1 - smoothstep(r * 0.6, r, math.hypot(x - c[0], y - c[1]))
    return h * (1 - w) + level * w


def height(x, y):
    # main island
    t = norm_dist(x, y, MAIN)
    if t <= 1.0:
        h = 0.35 + 1.4 * (1 - t * t) * smoothstep(1.0, 0.82, t)
    else:
        h = 0.35 - 7.0 * (t - 1.0)
    detail = 0.35 * noise.noise(Vector((x / 9, y / 9, 0.3)))
    h += detail * smoothstep(1.0, 0.85, t)
    h += 7.5 * gauss(x, y, HILL, 8.5) + 2.2 * gauss(x, y, (-30, -6), 7) + 2.6 * gauss(x, y, (22, -14), 6)
    h = flatten(h, x, y, (HILL[0] + 1.0, HILL[1] - 0.5), 4.5, LOOKOUT_H)
    h = flatten(h, x, y, SHELF, 9.0, SHELF_H)
    h = flatten(h, x, y, PLAZA, 7.0, PLAZA_H)
    # pond bowl
    pd = math.hypot(x - POND[0], y - POND[1]) / POND_R
    if pd < 1.6:
        bank = POND_LEVEL + 0.45
        h = flatten(h, x, y, POND, POND_R * 1.6, bank)
        if pd < 1.0:
            h = min(h, POND_LEVEL - 0.6 * (1 - pd * pd) + 0.15 * pd)
    # islets
    for isl in ISLETS:
        ti = norm_dist(x, y, isl)
        hi = (0.35 + isl["top"] * (1 - ti * ti)) if ti <= 1 else 0.35 - 6.0 * (ti - 1)
        h = max(h, hi)
    return max(h, -3.0)


# ---------------------------------------------------------------- paths (xy polylines)
def shore_point(a, b):
    """Walk from a toward b; return the last land point (h >= 0.45) before water."""
    ax, ay = a
    bx, by = b
    last = a
    n = 400
    for i in range(n + 1):
        x = ax + (bx - ax) * i / n
        y = ay + (by - ay) * i / n
        if height(x, y) >= 0.45:
            last = (x, y)
        elif i > 5:
            break
    return last


BRIDGES = []
for isl in ISLETS:
    a = shore_point(MAIN["c"], isl["c"])
    b = shore_point(isl["c"], MAIN["c"])
    BRIDGES.append((a, b))

PATHS = [
    [PLAZA, (4, -3), (0, 1), SHELF],
    [SHELF, (-10, 6), (-14, 2), (-19, 4), (-20, 9), HILL],
    [PLAZA, (12, -1), (14, 4.5)],
    [PLAZA, (24, -4), BRIDGES[0][0]],
    [PLAZA, (2, -18), BRIDGES[1][0]],
    [SHELF, (-12, -6), (-22, -12)],
]


# boat dock for the party island; kept out of PATHS so the scatter below draws the same island as before
DOCK_SHORE = shore_point(PLAZA, (28.0, -60.0))
_d = math.hypot(DOCK_SHORE[0] - PLAZA[0], DOCK_SHORE[1] - PLAZA[1])
DOCK_DIR = ((DOCK_SHORE[0] - PLAZA[0]) / _d, (DOCK_SHORE[1] - PLAZA[1]) / _d)
DOCK_PATH = [PLAZA, DOCK_SHORE]


def dist_to_paths(x, y, paths=None):
    best = 1e9
    for pl in paths or PATHS:
        for (ax, ay), (bx, by) in zip(pl, pl[1:]):
            vx, vy = bx - ax, by - ay
            L = vx * vx + vy * vy
            t = 0 if L == 0 else max(0, min(1, ((x - ax) * vx + (y - ay) * vy) / L))
            best = min(best, math.hypot(x - (ax + t * vx), y - (ay + t * vy)))
    return best


# ---------------------------------------------------------------- helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def unlit(name, rgb=None, vcol=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bg = nt.nodes.new("ShaderNodeBackground")
    if vcol:
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        nt.links.new(attr.outputs["Color"], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (*screen(rgb), 1)
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return m


def link(ob, parent=None):
    bpy.context.scene.collection.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def bake_mesh(me, face_colors, shadow_fn=None, rot=Matrix.Identity(3)):
    """face_colors: list of palette keys per polygon. Writes banded corner colours + material index."""
    if "Col" not in me.color_attributes:
        me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    col = me.color_attributes["Col"]
    for p, key in zip(me.polygons, face_colors):
        base = Vector(C[key])
        if key in GLOW:
            c, mi = base, 1
        else:
            d = (rot @ p.normal).normalized().dot(LIGHT)
            k = next(b for t, b in BANDS if d >= t)
            if shadow_fn:
                k = min(k, shadow_fn(p.center))
            c = base * k
            if k < 1.0:
                c = Vector((c.x * SHADOW_TINT.x, c.y * SHADOW_TINT.y, c.z * SHADOW_TINT.z))
            mi = 0
        p.material_index = mi
        out = screen((min(c.x, 1), min(c.y, 1), min(c.z, 1)))
        for li in p.loop_indices:
            col.data[li].color = (*out, 1.0)


class Builder:
    """Accumulates boxes/cylinders/spheres with a palette key per face, then makes one mesh."""

    def __init__(self):
        self.bm = bmesh.new()
        self.keys = []

    def _take(self, geom_faces, key):
        for f in geom_faces:
            f.smooth = False
        self.keys_pending = getattr(self, "keys_pending", []) + [(f, key) for f in geom_faces]

    def box(self, c, s, key, rz=0.0, rx=0.0, ry=0.0):
        r = bmesh.ops.create_cube(self.bm, size=1)
        v = r["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=s)
        m = Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X")
        bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=m)
        bmesh.ops.translate(self.bm, verts=v, vec=c)
        self._take(list({f for vv in v for f in vv.link_faces}), key)

    def cyl(self, c, r1, r2, depth, key, seg=8):
        r = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=depth)
        v = r["verts"]
        bmesh.ops.translate(self.bm, verts=v, vec=(c[0], c[1], c[2] + depth / 2))
        self._take(list({f for vv in v for f in vv.link_faces}), key)

    def ball(self, c, r, key, sub=1, squash=(1, 1, 1)):
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=r)
        v = res["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=squash)
        bmesh.ops.translate(self.bm, verts=v, vec=c)
        self._take(list({f for vv in v for f in vv.link_faces}), key)

    def prism_roof(self, c, w, d, h, over, key):
        """Gable roof along X: ridge at height h above c."""
        x0, x1 = c[0] - w / 2 - over, c[0] + w / 2 + over
        y0, y1 = c[1] - d / 2 - over, c[1] + d / 2 + over
        z0, z1 = c[2], c[2] + h
        t = 0.18
        pts = [(x0, y0, z0), (x1, y0, z0), (x1, c[1], z1), (x0, c[1], z1), (x0, y1, z0), (x1, y1, z0)]
        vs = [self.bm.verts.new(p) for p in pts]
        vt = [self.bm.verts.new((p[0], p[1], p[2] + t)) for p in pts]
        faces = [
            (vt[0], vt[1], vt[2], vt[3]), (vt[3], vt[2], vt[5], vt[4]),
            (vs[3], vs[2], vs[1], vs[0]), (vs[4], vs[5], vs[2], vs[3]),
            (vs[0], vs[1], vt[1], vt[0]), (vs[5], vs[4], vt[4], vt[5]),
            (vs[1], vs[2], vs[5], vt[5], vt[2], vt[1]), (vs[0], vt[0], vt[3], vt[4], vs[4], vs[3]),
        ]
        made = [self.bm.faces.new(f) for f in faces]
        self._take(made, key)

    def mesh(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        for f in self.bm.faces:
            f.material_index = 0
        lookup = {f: k for f, k in getattr(self, "keys_pending", [])}
        self.bm.faces.ensure_lookup_table()
        keys = [lookup.get(f, "ink") for f in self.bm.faces]
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        bake_mesh(me, keys)
        return me


# ---------------------------------------------------------------- prop meshes (built once, instanced)
def mesh_sakura():
    b = Builder()
    b.cyl((0, 0, 0), 0.28, 0.18, 2.6, "trunk", 7)
    b.box((0.45, 0, 2.3), (0.9, 0.16, 0.16), "trunk", rz=0.0, ry=-0.6)
    for c, r in [((0, 0, 3.6), 1.7), ((1.1, 0.3, 3.2), 1.2), ((-1.0, -0.3, 3.3), 1.25), ((0.2, 0.9, 4.3), 1.0), ((-0.3, -0.8, 4.4), 0.95)]:
        b.ball(c, r, "sakura", sub=1)
    return b.mesh("Sakura")


def mesh_tree():
    b = Builder()
    b.cyl((0, 0, 0), 0.25, 0.18, 2.2, "trunk", 7)
    for c, r in [((0, 0, 3.0), 1.5), ((0.8, 0.2, 2.6), 1.0), ((-0.7, -0.3, 2.7), 1.05), ((0.1, 0.1, 3.9), 0.9)]:
        b.ball(c, r, "leaf", sub=1)
    return b.mesh("Tree")


def mesh_pine():
    b = Builder()
    b.cyl((0, 0, 0), 0.2, 0.15, 1.2, "trunk", 6)
    for i, (z, r) in enumerate([(1.0, 1.6), (2.2, 1.25), (3.3, 0.9)]):
        b.cyl((0, 0, z), r, 0.05, 1.8, "pine", 8)
    return b.mesh("Pine")


def mesh_bush():
    b = Builder()
    for c, r in [((0, 0, 0.45), 0.7), ((0.55, 0.2, 0.35), 0.5), ((-0.5, -0.1, 0.35), 0.55)]:
        b.ball(c, r, "bush", sub=1, squash=(1, 1, 0.8))
    return b.mesh("Bush")


def mesh_rock():
    b = Builder()
    b.ball((0, 0, 0.25), 0.8, "rock", sub=1, squash=(1.3, 1.0, 0.65))
    b.ball((0.8, 0.3, 0.1), 0.45, "rock", sub=0, squash=(1.0, 1.0, 0.7))
    return b.mesh("Rock")


def mesh_flowers():
    b = Builder()
    for (x, y), k in [((0, 0), "flower_p"), ((0.35, 0.2), "flower_y"), ((-0.25, 0.3), "flower_w"), ((0.1, -0.35), "flower_p")]:
        b.cyl((x, y, 0), 0.02, 0.02, 0.28, "leaf", 4)
        b.ball((x, y, 0.32), 0.09, k, sub=0)
    return b.mesh("Flowers")


def mesh_bench():
    b = Builder()
    b.box((0, 0, 0.45), (1.6, 0.46, 0.08), "wood")
    b.box((0, 0.21, 0.80), (1.6, 0.07, 0.42), "wood")
    for x in (-0.68, 0.68):
        for y in (-0.17, 0.17):
            b.box((x, y, 0.22), (0.08, 0.08, 0.44), "wood_dark")
    return b.mesh("Bench")


def mesh_lamp():
    b = Builder()
    b.cyl((0, 0, 0), 0.12, 0.09, 2.4, "metal", 6)
    b.box((0, 0, 2.55), (0.36, 0.36, 0.36), "glow")
    b.cyl((0, 0, 2.73), 0.3, 0.02, 0.25, "metal", 4)
    return b.mesh("Lamp")


def mesh_stone_lantern():
    b = Builder()
    b.box((0, 0, 0.15), (0.6, 0.6, 0.3), "stone")
    b.box((0, 0, 0.65), (0.28, 0.28, 0.7), "stone")
    b.box((0, 0, 1.15), (0.5, 0.5, 0.32), "glow")
    b.cyl((0, 0, 1.31), 0.5, 0.05, 0.35, "stone", 4)
    return b.mesh("StoneLantern")


def mesh_house():
    b = Builder()
    W, D, H = 6.5, 5.0, 3.0
    b.box((0, 0, 0.2), (W + 1.4, D + 1.4, 0.4), "wood_dark")           # porch / base
    b.box((0, 0, 0.4 + H / 2), (W, D, H), "wall")
    b.prism_roof((0, 0, 0.4 + H), W, D, 2.0, 0.6, "roof")
    b.box((1.8, 1.2, 0.4 + H + 1.6), (0.6, 0.6, 1.6), "stone")           # chimney
    b.box((0, -D / 2 - 0.02, 0.4 + 1.05), (1.1, 0.08, 2.1), "wood")     # door (front = -Y)
    for x in (-2.0, 2.0):
        b.box((x, -D / 2 - 0.02, 0.4 + 1.7), (1.0, 0.07, 0.9), "glow")  # windows
        b.box((x, -D / 2 - 0.05, 0.4 + 1.7), (1.2, 0.05, 0.12), "wood_dark")
    for y in (-1.0, 1.0):
        b.box((W / 2 + 0.02, y, 0.4 + 1.7), (0.07, 0.9, 0.9), "glow")
        b.box((-W / 2 - 0.02, y, 0.4 + 1.7), (0.07, 0.9, 0.9), "glow")
    for x in (-W / 2 - 0.55, W / 2 + 0.55):                               # porch posts
        b.box((x, -D / 2 - 0.55, 0.4 + 1.3), (0.16, 0.16, 2.6), "wood")
    b.box((0, -D / 2 - 1.1, 0.12), (1.6, 0.5, 0.24), "wood_dark")        # step
    return b.mesh("House")


def mesh_swing_frame():
    b = Builder()
    for x in (-1.2, 1.2):
        b.box((x, -0.6, 1.4), (0.14, 0.14, 2.95), "wood", rx=0.4)
        b.box((x, 0.6, 1.4), (0.14, 0.14, 2.95), "wood", rx=-0.4)
    b.cyl((-1.5, 0, 2.75), 0.1, 0.1, 0.01, "wood", 6)
    b.box((0, 0, 2.78), (2.9, 0.16, 0.16), "wood_dark")
    return b.mesh("SwingFrame")


def mesh_swing_seat():
    """Origin at the pivot (top bar). The scene script rotates this object about X."""
    b = Builder()
    for x in (-0.42, 0.42):
        b.box((x, 0, -1.0), (0.04, 0.04, 2.0), "ink")
    b.box((0, 0, -2.0), (1.0, 0.42, 0.07), "wood")
    return b.mesh("SwingSeat")


def mesh_torii():
    b = Builder()
    for x in (-1.6, 1.6):
        b.cyl((x, 0, 0), 0.2, 0.17, 3.8, "torii", 8)
    b.box((0, 0, 3.0), (4.0, 0.22, 0.24), "torii")
    b.box((0, 0, 3.95), (4.9, 0.4, 0.26), "ink")
    b.box((0, 0, 3.72), (4.4, 0.34, 0.22), "torii")
    b.box((0, 0, 3.4), (0.22, 0.2, 0.6), "torii")
    return b.mesh("Torii")


def mesh_mirror():
    b = Builder()
    b.box((0, 0, 1.0), (1.0, 0.12, 2.0), "wood")
    b.box((0, -0.085, 1.05), (0.8, 0.03, 1.7), "mirror")
    b.box((0, 0.15, 0.06), (0.9, 0.6, 0.12), "wood_dark")
    return b.mesh("Mirror")


def mesh_sign():
    b = Builder()
    b.box((0, 0, 0.8), (0.12, 0.12, 1.6), "wood_dark")
    b.box((0, -0.08, 1.45), (1.3, 0.08, 0.5), "wood", rz=0.0)
    b.box((0.2, -0.08, 1.0), (1.0, 0.08, 0.32), "wood", rz=0.25)
    return b.mesh("Sign")


def mesh_lookout():
    b = Builder()
    b.box((0, 0, 0.1), (5.0, 5.0, 0.2), "wood")
    for x in (-2.45, 2.45):
        for y in (-2.45, 2.45):
            b.box((x, y, 0.55), (0.16, 0.16, 0.9), "wood_dark")
    b.box((0, 2.45, 0.85), (4.74, 0.09, 0.09), "wood_dark")     # rail along X (north)
    for x in (-2.45, 2.45):                                       # rails along Y; the south side (path) stays open
        b.box((x, 0, 0.78), (0.09, 4.74, 0.09), "wood_dark")
    return b.mesh("Lookout")


# ---------------------------------------------------------------- terrain mesh
def build_terrain(blobs):
    x0, x1, y0, y1 = BOUNDS
    nx = int((x1 - x0) / CELL) + 1
    ny = int((y1 - y0) / CELL) + 1
    bm = bmesh.new()
    grid = {}
    for j in range(ny):
        for i in range(nx):
            x, y = x0 + i * CELL, y0 + j * CELL
            grid[i, j] = (x, y, height(x, y))
    verts = {}
    keys = []
    for j in range(ny - 1):
        for i in range(nx - 1):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if max(grid[k][2] for k in q) < -1.2:
                continue  # deep sea: hidden by the sea plane
            for k in q:
                if k not in verts:
                    verts[k] = bm.verts.new(grid[k])
            # alternate diagonal for a less regular look
            tris = [(q[0], q[1], q[2]), (q[0], q[2], q[3])] if (i + j) % 2 else [(q[0], q[1], q[3]), (q[1], q[2], q[3])]
            for t in tris:
                bm.faces.new([verts[k] for k in t])
    me = bpy.data.meshes.new("Terrain")
    bm.to_mesh(me)
    bm.free()

    def face_key(p):
        cx, cy, cz = p.center
        slope = math.degrees(math.acos(max(-1, min(1, p.normal.z))))
        if cz < 0.12:
            return "sand" if cz < -0.3 else "foam"
        if math.hypot(cx - POND[0], cy - POND[1]) < POND_R * 1.15 and cz < POND_LEVEL + 0.1:
            return "sand"
        if cz < 0.6:
            return "sand"
        if slope > 34:
            return "cliff"
        if dist_to_paths(cx, cy) < 1.3 or dist_to_paths(cx, cy, [DOCK_PATH]) < 1.3:
            return "path"
        n = noise.noise(Vector((cx / 7, cy / 7, 5.0)))
        if math.hypot(cx - POND[0], cy - POND[1]) < POND_R * 2.6 and n > -0.1:
            return "meadow"
        return "grass2" if n > 0.25 else "grass"

    keys = [face_key(p) for p in me.polygons]

    off = Vector((-LIGHT.x, -LIGHT.y)).normalized() * 0.8

    def shadow(center):
        k = 1.0
        for (bx, by, r) in blobs:
            d = math.hypot(center.x - (bx + off.x * r * 0.5), center.y - (by + off.y * r * 0.5))
            if d < r:
                k = min(k, 0.84 if d > r * 0.55 else 0.74)
        return k

    bake_mesh(me, keys, shadow_fn=shadow)
    return me


def water_disc(name, center, radius, z, key, seg=48):
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=seg, radius=radius)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(center[0], center[1], z))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        if p.normal.z < 0:
            p.flip()
    bake_mesh(me, [key] * len(me.polygons))
    for p in me.polygons:
        for li in p.loop_indices:
            me.color_attributes["Col"].data[li].color = (*screen(C[key]), 1)  # water stays flat, no bands
    return me


# ---------------------------------------------------------------- placement
def ground_z(x, y):
    return height(x, y)


def place(me, name, x, y, rz=0.0, s=1.0, parent=None, z=None):
    ob = bpy.data.objects.new(name, me)
    ob.location = (x, y, ground_z(x, y) - 0.05 if z is None else z)
    ob.rotation_euler.z = rz
    ob.scale = (s, s, s)
    return link(ob, parent)


def empty(name, loc, rz=0.0, parent=None):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    e.rotation_euler.z = rz
    e.empty_display_size = 0.4
    return link(e, parent)


COLLIDERS = []


def box_collider(name, c, s, rz=0.0, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.location = c
    ob.scale = s
    ob.rotation_euler.z = rz
    ob["node"] = "collider"
    ob["convex"] = True
    COLLIDERS.append(ob)
    return link(ob, parent)


def mesh_collider(name, me_src, parent=None, loc=(0, 0, 0), rz=0.0, s=1.0):
    me = me_src.copy()
    me.materials.clear()
    if "Col" in me.color_attributes:
        me.color_attributes.remove(me.color_attributes["Col"])
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    ob.rotation_euler.z = rz
    ob.scale = (s, s, s)
    ob["node"] = "collider"
    ob["convex"] = False
    COLLIDERS.append(ob)
    return link(ob, parent)


def bridge_mesh(a, b, name):
    ax, ay = a
    bx, by = b
    za, zb = height(ax, ay) + 0.15, height(bx, by) + 0.15
    L = math.hypot(bx - ax, by - ay) + 3.0
    ang = math.atan2(by - ay, bx - ax)
    ux, uy = math.cos(ang), math.sin(ang)
    sx, sy = ax - ux * 1.5, ay - uy * 1.5
    deck = Builder()
    rails = Builder()
    n = max(6, int(L / 0.5))
    for i in range(n):
        t = (i + 0.5) / n
        z = za + (zb - za) * t + 0.6 * math.sin(math.pi * t)
        px, py = sx + ux * L * t, sy + uy * L * t
        deck.box((px, py, z), (L / n * 0.9, 2.0, 0.14), "wood", rz=ang)
        if i % 3 == 0:
            for side in (-1, 1):
                ox, oy = -uy * 1.0 * side, ux * 1.0 * side
                rails.box((px + ox, py + oy, z + 0.5), (0.1, 0.1, 1.0), "wood_dark")
    for side in (-1, 1):
        ox, oy = -uy * 1.0 * side, ux * 1.0 * side
        segs = 8
        for i in range(segs):
            t0, t1 = i / segs, (i + 1) / segs
            z0 = za + (zb - za) * t0 + 0.6 * math.sin(math.pi * t0) + 1.0
            z1 = za + (zb - za) * t1 + 0.6 * math.sin(math.pi * t1) + 1.0
            mx, my = sx + ux * L * (t0 + t1) / 2 + ox, sy + uy * L * (t0 + t1) / 2 + oy
            pitch = math.atan2(z1 - z0, L / segs)
            rails.box((mx, my, (z0 + z1) / 2), (L / segs, 0.1, 0.1), "wood", rz=ang, ry=-pitch)
    return deck.mesh(name + "_Deck"), rails.mesh(name + "_Rails")


# ---------------------------------------------------------------- outline
def bake_outline(me):
    """Add an inverted hull (offset along vertex normals, flipped, material slot 2) to the mesh data
    itself, so instances keep sharing one glTF mesh (a per-object modifier would break sharing)."""
    if me.get("outlined"):
        return
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    src = list(bm.faces)
    dup = bmesh.ops.duplicate(bm, geom=src + list(bm.verts) + list(bm.edges))
    new_faces = [g for g in dup["geom"] if isinstance(g, bmesh.types.BMFace)]
    new_verts = [g for g in dup["geom"] if isinstance(g, bmesh.types.BMVert)]
    vmap = dup["vert_map"]
    for v in new_verts:
        orig = vmap.get(v)
        n = orig.normal if orig is not None else v.normal
        v.co += n * OUTLINE
    bmesh.ops.reverse_faces(bm, faces=new_faces)
    for f in new_faces:
        f.material_index = 2
    bm.to_mesh(me)
    bm.free()
    me["outlined"] = True


# ---------------------------------------------------------------- build
def main():
    reset()
    toon, glow, outline = unlit("Toon"), unlit("Glow"), unlit("Outline", rgb=(0.16, 0.10, 0.14), vcol=False)
    root = bpy.data.objects.new("Island", None)
    root["node"] = "rigidbody"
    root["type"] = "static"
    link(root)

    meshes = {f.__name__[5:]: f() for f in [mesh_sakura, mesh_tree, mesh_pine, mesh_bush, mesh_rock, mesh_flowers,
                                             mesh_bench, mesh_lamp, mesh_stone_lantern, mesh_house, mesh_swing_frame,
                                             mesh_swing_seat, mesh_torii, mesh_mirror, mesh_sign, mesh_lookout]}
    for me in meshes.values():
        for m in (toon, glow, outline):
            me.materials.append(m)

    props = []        # (object, outline?)
    blobs = []        # (x, y, radius) for baked ground shadows
    anchors = []

    # house on the shelf, door facing the plaza (-Y rotated toward plaza)
    hx, hy = SHELF
    face = math.atan2(PLAZA[1] - hy, PLAZA[0] - hx) + math.pi / 2
    house = place(meshes["house"], "House", hx, hy, rz=face, parent=root, z=SHELF_H - 0.05)
    props.append(house)
    blobs.append((hx, hy, 6.0))
    rot = Matrix.Rotation(face, 3, "Z")
    door = Vector((hx, hy, SHELF_H)) + rot @ Vector((0, -2.5 - 1.6, 0))
    anchors.append(empty("door_house", door, rz=face, parent=root))
    box_collider("House_collider", (hx, hy, SHELF_H + 2.0), (6.6, 5.1, 4.0), rz=face, parent=root)
    porch = Vector((hx, hy, SHELF_H)) + rot @ Vector((0, -0.2, 0.2))
    box_collider("Porch_collider", porch, (7.9, 6.4, 0.4), rz=face, parent=root)
    mpos = Vector((hx, hy, SHELF_H)) + rot @ Vector((4.6, -2.6, 0))
    mirror = place(meshes["mirror"], "Mirror", mpos.x, mpos.y, rz=face, parent=root)
    props.append(mirror)
    anchors.append(empty("mirror", (mpos.x, mpos.y, ground_z(mpos.x, mpos.y)) , rz=face, parent=root))
    box_collider("Mirror_collider", (mpos.x, mpos.y, ground_z(mpos.x, mpos.y) + 1.0), (1.0, 0.7, 2.0), rz=face, parent=root)

    # benches: plaza (2), pond (1), lookout (1)
    bench_spots = [(PLAZA[0] - 4.5, PLAZA[1] + 1.5, 0.3), (PLAZA[0] + 4.0, PLAZA[1] - 3.0, 2.4),
                   (POND[0] - 6.0, POND[1] - 3.0, -0.7), (HILL[0] + 2.5, HILL[1] - 3.5, 2.6)]
    for n, (x, y, rz) in enumerate(bench_spots, 1):
        z = ground_z(x, y)
        props.append(place(meshes["bench"], f"Bench_{n}", x, y, rz=rz, parent=root))
        seat = Vector((x, y, z)) + Matrix.Rotation(rz, 3, "Z") @ Vector((0, -0.05, 0.5))
        anchors.append(empty(f"seat_bench_{n}", seat, rz=rz + math.pi, parent=root))
        box_collider(f"Bench_{n}_collider", (x, y, z + 0.45), (1.6, 0.5, 0.9), rz=rz, parent=root)
        blobs.append((x, y, 1.3))

    # swing near the house shelf edge
    sx, sy, srz = SHELF[0] - 8.0, SHELF[1] - 6.5, 0.5
    sz = ground_z(sx, sy)
    props.append(place(meshes["swing_frame"], "SwingFrame", sx, sy, rz=srz, parent=root))
    seat_obj = bpy.data.objects.new("swing_seat", meshes["swing_seat"])
    seat_obj.location = (sx, sy, sz + 2.75)
    seat_obj.rotation_euler.z = srz
    link(seat_obj, root)
    props.append(seat_obj)
    anchors.append(empty("seat_swing", Vector((sx, sy, sz + 0.78)), rz=srz + math.pi, parent=root))
    for side in (-1.2, 1.2):
        p = Vector((sx, sy, sz)) + Matrix.Rotation(srz, 3, "Z") @ Vector((side, 0, 1.4))
        box_collider(f"Swing_post_{'L' if side < 0 else 'R'}", p, (0.2, 1.4, 2.8), rz=srz, parent=root)
    blobs.append((sx, sy, 1.8))

    # lookout deck on the hill
    lx, ly = HILL[0] + 1.0, HILL[1] - 0.5
    props.append(place(meshes["lookout"], "Lookout", lx, ly, parent=root, z=LOOKOUT_H - 0.05))
    box_collider("Lookout_floor", (lx, ly, LOOKOUT_H + 0.05), (5.0, 5.0, 0.2), parent=root)
    for i in range(4):
        a = i * math.pi / 2
        if i == 3:
            continue  # open side toward the path
        box_collider(f"Lookout_rail_{i}", (lx + math.cos(a) * 2.45, ly + math.sin(a) * 2.45, LOOKOUT_H + 0.6),
                     (0.15, 5.0, 1.0) if i % 2 == 0 else (5.0, 0.15, 1.0), parent=root)

    # sign at the plaza
    props.append(place(meshes["sign"], "Sign", PLAZA[0] + 1.5, PLAZA[1] + 3.5, rz=0.4, parent=root))

    # islet A: torii + stone lanterns; islet B: lantern ring + sakura
    ia, ib = ISLETS
    ta = math.atan2(MAIN["c"][1] - ia["c"][1], MAIN["c"][0] - ia["c"][0]) + math.pi / 2
    props.append(place(meshes["torii"], "Torii", ia["c"][0] + 1.0, ia["c"][1], rz=ta, parent=root))
    for side in (-1.6, 1.6):
        p = Vector((ia["c"][0] + 1.0, ia["c"][1], 0)) + Matrix.Rotation(ta, 3, "Z") @ Vector((side, 0, 0))
        box_collider(f"Torii_post_{side > 0}", (p.x, p.y, ground_z(p.x, p.y) + 1.9), (0.4, 0.4, 3.8), parent=root)
    for k, (dx, dy) in enumerate([(-3.5, 3.0), (-3.5, -3.0), (4.0, 2.5)]):
        props.append(place(meshes["stone_lantern"], f"StoneLantern_A{k}", ia["c"][0] + dx, ia["c"][1] + dy, parent=root))
    for k in range(5):
        a = k / 5 * 2 * math.pi
        x, y = ib["c"][0] + math.cos(a) * 5.0, ib["c"][1] + math.sin(a) * 4.5
        props.append(place(meshes["stone_lantern"], f"StoneLantern_B{k}", x, y, parent=root))
    props.append(place(meshes["sakura"], "Sakura_islet", ib["c"][0], ib["c"][1], s=1.4, parent=root))
    blobs.append((ib["c"][0], ib["c"][1], 4.0))

    # bridges
    for n, (a, b) in enumerate(BRIDGES, 1):
        deck_me, rail_me = bridge_mesh(a, b, f"Bridge_{n}")
        for me in (deck_me, rail_me):
            for m in (toon, glow, outline):
                me.materials.append(m)
        deck = link(bpy.data.objects.new(f"Bridge_{n}_Deck", deck_me), root)
        rails = link(bpy.data.objects.new(f"Bridge_{n}_Rails", rail_me), root)
        props += [deck, rails]
        mesh_collider(f"Bridge_{n}_collider", deck_me, parent=root)

    # lamps along paths
    lamp_n = 0
    for pl in PATHS:
        for (ax, ay), (bx, by) in zip(pl, pl[1:]):
            L = math.hypot(bx - ax, by - ay)
            k = int(L / 11)
            for t in [i / (k + 1) for i in range(1, k + 1)] or ([0.5] if L > 6 else []):
                x, y = ax + (bx - ax) * t - (by - ay) / L * 1.8, ay + (by - ay) * t + (bx - ax) / L * 1.8
                if height(x, y) < 0.7:
                    continue
                lamp_n += 1
                props.append(place(meshes["lamp"], f"Lamp_{lamp_n}", x, y, parent=root))

    # lamps along the dock path (added to `props` after the scatter, which must not see them)
    dock_lamps = []
    for k, t in enumerate((0.3, 0.55, 0.8)):
        side = 1.9 if k % 2 else -1.9
        x = PLAZA[0] + (DOCK_SHORE[0] - PLAZA[0]) * t - DOCK_DIR[1] * side
        y = PLAZA[1] + (DOCK_SHORE[1] - PLAZA[1]) * t + DOCK_DIR[0] * side
        dock_lamps.append(place(meshes["lamp"], f"DockLamp_{k + 1}", x, y, parent=root))

    # scatter vegetation (Poisson-ish, filtered)
    taken = [(o.location.x, o.location.y, 3.0) for o in props] + [(PLAZA[0], PLAZA[1], 7.0), (SHELF[0], SHELF[1], 8.0),
                                                                   (POND[0], POND[1], POND_R + 1.0), (lx, ly, 4.0)]

    def free(x, y, r):
        if dist_to_paths(x, y) < 2.2:
            return False
        return all(math.hypot(x - tx, y - ty) > r + tr for tx, ty, tr in taken)

    def slope_ok(x, y, lim):
        dz = max(abs(height(x + 0.7, y) - height(x - 0.7, y)), abs(height(x, y + 0.7) - height(x, y - 0.7))) / 1.4
        return math.degrees(math.atan(dz)) < lim

    counts, cleared = {}, []

    def scatter(kind, n, r, hmin, hmax, rmin, slope=28, smin=0.85, smax=1.2, region=None):
        placed = 0
        for _ in range(n * 40):
            if placed >= n:
                break
            if region:
                cx, cy, rr = region
                a, d = random.uniform(0, 2 * math.pi), math.sqrt(random.random()) * rr
                x, y = cx + math.cos(a) * d, cy + math.sin(a) * d
            else:
                x, y = random.uniform(BOUNDS[0], BOUNDS[1]), random.uniform(BOUNDS[2], BOUNDS[3])
            z = height(x, y)
            if not (hmin <= z <= hmax) or not free(x, y, rmin) or not slope_ok(x, y, slope):
                continue
            s = random.uniform(smin, smax)
            rz = random.uniform(0, 2 * math.pi)
            if dist_to_paths(x, y, [DOCK_PATH]) < 1.6 + r / 2 or math.hypot(x - DOCK_SHORE[0], y - DOCK_SHORE[1]) < 5:
                taken.append((x, y, rmin))  # drawn, but not planted on the dock path
                cleared.append(f"{kind}_{counts.get(kind, 0) + placed}")
                placed += 1
                continue
            ob = place(meshes[kind], f"{kind}_{counts.get(kind, 0) + placed}", x, y, rz=rz, s=s, parent=root)
            props.append(ob)
            taken.append((x, y, rmin))
            if kind in ("sakura", "tree", "pine"):
                blobs.append((x, y, 1.9 * s))
                box_collider(f"{kind}_{counts.get(kind, 0) + placed}_trunk", (x, y, z + 1.0), (0.45 * s, 0.45 * s, 2.0), parent=root)
            elif kind == "rock":
                box_collider(f"{kind}_{counts.get(kind, 0) + placed}_col", (x, y, z + 0.3), (2.0 * s, 1.6 * s, 0.7 * s), rz=ob.rotation_euler.z, parent=root)
            placed += 1
        counts[kind] = counts.get(kind, 0) + placed

    scatter("pine", 26, 2.2, 3.0, 9.0, 2.0, slope=40, region=(HILL[0], HILL[1], 16))
    scatter("sakura", 14, 2.6, 0.9, 4.0, 3.0, region=(SHELF[0] + 4, SHELF[1], 26))
    scatter("tree", 22, 2.4, 0.8, 5.0, 2.6)
    scatter("bush", 40, 1.0, 0.7, 6.0, 1.0, slope=35)
    scatter("rock", 14, 1.2, 0.2, 9.0, 1.4, slope=45)
    scatter("flowers", 90, 0.5, 0.8, 4.0, 0.45, region=(POND[0], POND[1], 16))
    scatter("flowers", 50, 0.5, 0.8, 4.0, 0.45, smin=0.9, smax=1.1)

    props += dock_lamps
    party_props, party_anchors = party_build.build(SimpleNamespace(**globals()), root, (toon, glow, outline), DOCK_SHORE, DOCK_DIR)
    props += party_props
    anchors += party_anchors

    # terrain + water (built after placement so shadows include everything)
    terrain = link(bpy.data.objects.new("Terrain", build_terrain(blobs)), root)
    for m in (toon, glow, outline):
        terrain.data.materials.append(m)
    sea = link(bpy.data.objects.new("Sea", water_disc("Sea", (55, -110), 540, 0.0, "sea", seg=64)), root)
    pond = link(bpy.data.objects.new("Pond", water_disc("Pond", POND, POND_R * 1.05, POND_LEVEL, "pond", seg=32)), root)
    for ob in (sea, pond):
        ob.data.materials.append(toon)

    # colliders: terrain, a sea floor just under the surface (wading), and a boundary ring
    mesh_collider("Terrain_collider", terrain.data, parent=root)
    box_collider("Sea_floor", (10, -5, -0.45), (260, 260, 0.2), parent=root)
    ring = bmesh.new()
    bmesh.ops.create_cone(ring, cap_ends=False, segments=48, radius1=88, radius2=88, depth=8)
    bmesh.ops.translate(ring, verts=ring.verts, vec=(10, -5, 2))
    bmesh.ops.reverse_faces(ring, faces=ring.faces)  # collision is one-sided: face the players
    ring_me = bpy.data.meshes.new("Boundary")
    ring.to_mesh(ring_me)
    ring.free()
    ring_ob = bpy.data.objects.new("Boundary_collider", ring_me)
    ring_ob["node"] = "collider"
    ring_ob["convex"] = False
    link(ring_ob, root)

    # spawn on the plaza facing the house
    anchors.append(empty("spawn", (PLAZA[0], PLAZA[1], PLAZA_H + 0.1),
                         rz=math.atan2(SHELF[1] - PLAZA[1], SHELF[0] - PLAZA[0]) - math.pi / 2, parent=root))

    for me in {ob.data for ob in props}:
        bake_outline(me)

    bpy.ops.wm.save_as_mainfile(filepath=f"{OUT}/island.blend")
    for me in bpy.data.meshes:
        me["castShadow"] = False  # everything is unlit: shadows would only draw it all a second time (glbToNodes reads this)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/island.glb", export_format="GLB", export_apply=True,
                              export_extras=True, export_yup=True, export_vertex_color="ACTIVE",
                              export_normals=False)  # every material is unlit, so normals are dead weight
    sp = bpy.data.objects["spawn"].matrix_world
    yaw = sp.to_euler().z
    with open(f"{OUT}/spawn.json", "w") as fh:  # worldkit config `spawn`, three.js (Y up) coordinates
        json.dump({"position": [round(sp.translation.x, 3), round(sp.translation.z, 3), round(-sp.translation.y, 3)],
                   "quaternion": [0, round(math.sin(yaw / 2), 6), 0, round(math.cos(yaw / 2), 6)]}, fh)

    dg = bpy.context.evaluated_depsgraph_get()
    tris = 0
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.get("node") != "collider":
            ev = ob.evaluated_get(dg)
            tris += sum(len(p.vertices) - 2 for p in ev.data.polygons)
    col_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects
                   if o.type == "MESH" and o.get("node") == "collider")
    print("SUMMARY " + json.dumps({
        "visual_tris": tris, "collider_tris": col_tris, "objects": len(bpy.context.scene.objects),
        "lamps": lamp_n, "scatter": counts, "cleared_for_dock": cleared, "bridges": [[list(map(lambda v: round(v, 1), a)), list(map(lambda v: round(v, 1), b))] for a, b in BRIDGES],
        "anchors": [a.name for a in anchors],
    }))


main()

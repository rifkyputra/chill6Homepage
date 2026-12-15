"""Lounge anime avatars (PERS-39 step 4): cowok and cewek, VRM 0.0 with MToon.

Stages (style sheet: worlds/lounge/docs/roster.md):
  build  <id> <out_dir>                -> <out_dir>/<id>_build.blend   (armature, Body for heat binding, rigid parts)
  (then blender-character-rigging bind_mesh on Body -> <id>_bound.blend, and rig_check)
  export <id> <bound.blend> <out_dir>  -> <out_dir>/<id>.vrm, <id>.blend
  render <id> <blend> <out_dir>        -> <out_dir>/<id>_{front,three_quarter,side,back}.png (EEVEE review shots)

Run: blender -b -P avatar_build.py -- <stage> ...   (needs the VRM extension, so no --factory-startup)
"""
import sys
import math
import json
import addon_utils
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:]
addon_utils.enable("bl_ext.user_default.vrm", default_set=True)

MATS = ["skin", "hair", "clothA", "clothB", "accent", "shoe", "eye", "white", "ink"]
NO_OUTLINE = {"eye", "white", "ink"}

CHARS = {
    "cowok": dict(
        height=1.62, title="chill6 Cowok",
        colors=dict(skin="#ffd9bf", hair="#4a3128", clothA="#ff9a3c", clothB="#3c4a78", accent="#ffffff",
                    shoe="#f4f4f4", eye="#6b4a2e", white="#ffffff", ink="#2a1d22"),
        hair="spiky", outfit="hoodie",
    ),
    "cewek": dict(
        height=1.55, title="chill6 Cewek",
        colors=dict(skin="#ffe0cc", hair="#5a3050", clothA="#ffffff", clothB="#2f3f7a", accent="#ff7a8a",
                    shoe="#7a3a2e", eye="#8a4cc0", white="#ffffff", ink="#2a1d22"),
        hair="long", outfit="sailor",
    ),
}


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


# ---------------------------------------------------------------------------------------------- build helpers
class Part:
    """A bmesh with a material index and a single vertex group per created element."""

    def __init__(self):
        self.bm = bmesh.new()
        self.deform = self.bm.verts.layers.deform.verify()
        self.groups = []

    def gi(self, group):
        if group not in self.groups:
            self.groups.append(group)
        return self.groups.index(group)

    def _finish(self, verts, mat, group, smooth=True):
        g = self.gi(group) if group else None
        for v in verts:
            if g is not None:
                v[self.deform][g] = 1.0
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = MATS.index(mat)
            f.smooth = smooth
        return verts

    def ball(self, c, r, mat, group, squash=(1, 1, 1), seg=(16, 10), rot=None):
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=seg[0], v_segments=seg[1], radius=r)
        v = res["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=squash)
        if rot is not None:
            bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=rot)
        bmesh.ops.translate(self.bm, verts=v, vec=c)
        return self._finish(v, mat, group)

    def cone(self, base, tip, r1, r2, mat, group, seg=8, squash=1.0):
        d = Vector(tip) - Vector(base)
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=d.length)
        v = res["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=(1, squash, 1))
        bmesh.ops.translate(self.bm, verts=v, vec=(0, 0, d.length / 2))
        rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix()
        bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=rot)
        bmesh.ops.translate(self.bm, verts=v, vec=base)
        return self._finish(v, mat, group)

    def box(self, c, s, mat, group, rot=None):
        res = bmesh.ops.create_cube(self.bm, size=1)
        v = res["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=s)
        if rot is not None:
            bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=rot)
        bmesh.ops.translate(self.bm, verts=v, vec=c)
        return self._finish(v, mat, group, smooth=False)

    def disc(self, at, normal, w, h, mat, group, seg=20, tilt=0.0):
        res = bmesh.ops.create_circle(self.bm, cap_ends=True, segments=seg, radius=1.0)
        v = res["verts"]
        bmesh.ops.scale(self.bm, verts=v, vec=(w / 2, h / 2, 1))
        bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=Matrix.Rotation(tilt, 3, "Z"))
        # circle lies in XY facing +Z; build a basis on the surface: z = normal, x = world X made tangent,
        # y = up the face, so `tilt` (applied above) is a true in-plane rotation (+ raises the +X end)
        z = Vector(normal).normalized()
        x = (Vector((1, 0, 0)) - z * z.x).normalized()
        y = z.cross(x)
        bmesh.ops.rotate(self.bm, verts=v, cent=(0, 0, 0), matrix=Matrix((x, y, z)).transposed())
        bmesh.ops.translate(self.bm, verts=v, vec=at)
        return self._finish(v, mat, group, smooth=False)

    def to_object(self, name, arm):
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        for g in self.groups:
            ob.vertex_groups.new(name=g)
        return ob


def bone_name(arm, human):
    return getattr(arm.data.vrm_addon_extension.vrm1.humanoid.human_bones, human).node.bone_name


# ---------------------------------------------------------------------------------------------- build stage
def build(cid, out_dir):
    ch = CHARS[cid]
    H = ch["height"]
    S = H / 1.6
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.icyp.make_basic_armature(tall=H, head_ratio=6.0)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    arm.name = "Armature"
    B = lambda h: bone_name(arm, h)  # noqa: E731

    # anime proportions: short neck, big head (the generated rig has a long neck and a small head)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    shoulder_z = eb[B("chest")].tail.z
    neck_top = shoulder_z + 0.07 * S
    eb[B("neck")].head.z = shoulder_z
    eb[B("neck")].tail.z = neck_top
    eb[B("head")].head.z = neck_top
    eb[B("head")].tail.z = H
    R = 0.155 * S                       # head radius
    hc = Vector((0, 0.005, neck_top + R * 0.92))
    for side in ("left", "right"):
        e = eb[B(f"{side}_eye")]
        sx = 0.058 * S * (1 if side == "left" else -1)
        e.head = (sx, -R * 0.6, hc.z - 0.015 * S)
        e.tail = (sx, -R * 0.6 - 0.03, hc.z - 0.015 * S)
    pos = {k: (eb[B(k)].head.copy(), eb[B(k)].tail.copy()) for k in [
        "hips", "spine", "chest", "neck", "head", "left_upper_arm", "left_lower_arm", "left_hand",
        "right_upper_arm", "right_lower_arm", "right_hand", "left_upper_leg", "left_lower_leg", "left_foot",
        "right_upper_leg", "right_lower_leg", "right_foot", "left_toes"]}
    bpy.ops.object.mode_set(mode="OBJECT")

    # -------------------------------------------------- Body (heat-bound): torso, neck, arms, legs via Skin
    bm = bmesh.new()
    radii = []

    def vert(p, rx, ry=None):
        v = bm.verts.new(p)
        radii.append((rx, ry if ry is not None else rx))
        return v

    def chain(points):
        vs = [vert(p, *r) for p, r in points]
        for a, b in zip(vs, vs[1:]):
            bm.edges.new((a, b))
        return vs

    hip_z = pos["hips"][0].z
    girl = cid == "cewek"
    torso = chain([
        ((0, 0, hip_z - 0.05 * S), (0.125 * S, 0.095 * S)),
        ((0, 0, hip_z + 0.06 * S), (0.13 * S if girl else 0.125 * S, 0.095 * S)),
        ((0, 0, hip_z + 0.22 * S), (0.10 * S if girl else 0.11 * S, 0.08 * S)),
        ((0, 0, shoulder_z - 0.12 * S), (0.125 * S if girl else 0.14 * S, 0.095 * S)),
        ((0, 0, shoulder_z - 0.02 * S), (0.12 * S if girl else 0.135 * S, 0.085 * S)),
        ((0, 0, shoulder_z + 0.02 * S), (0.05 * S, 0.05 * S)),
        ((0, 0, neck_top + 0.02 * S), (0.042 * S, 0.042 * S)),
    ])
    for side in ("left", "right"):
        sgn = 1 if side == "left" else -1
        ua, la, hd = pos[f"{side}_upper_arm"], pos[f"{side}_lower_arm"], pos[f"{side}_hand"]
        sh = vert((sgn * 0.12 * S, 0, shoulder_z - 0.02 * S), 0.055 * S)
        bm.edges.new((torso[4], sh))
        el = vert(la[0], 0.038 * S)
        wr = vert(hd[0] - Vector((sgn * 0.01, 0, 0)), 0.03 * S)
        bm.edges.new((sh, el))
        bm.edges.new((el, wr))
        ul, ll, ft = pos[f"{side}_upper_leg"], pos[f"{side}_lower_leg"], pos[f"{side}_foot"]
        hp = vert((ul[0].x, 0, hip_z - 0.07 * S), 0.082 * S, 0.085 * S)
        kn = vert(ll[0], 0.055 * S)
        an = vert(ft[0] + Vector((0, 0, 0.02 * S)), 0.04 * S)
        bm.edges.new((torso[0], hp))
        bm.edges.new((hp, kn))
        bm.edges.new((kn, an))
    me = bpy.data.meshes.new("Body")
    bm.to_mesh(me)
    bm.free()
    body = bpy.data.objects.new("Body", me)
    bpy.context.scene.collection.objects.link(body)
    skin_mod = body.modifiers.new("Skin", "SKIN")
    skin_mod.use_smooth_shade = True
    for i, r in enumerate(radii):
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[0].use_root = True
    sub = body.modifiers.new("Sub", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    bpy.ops.object.modifier_apply(modifier="Skin")
    bpy.ops.object.modifier_apply(modifier="Sub")
    body.select_set(False)

    # outfit colours on the body by region
    def body_mat(c):
        ax, az = abs(c.x), c.z
        on_arm = ax > 0.13 * S and az > shoulder_z - 0.12 * S
        if on_arm:
            sleeve_end = 0.22 * S if girl else pos["left_hand"][0].x - 0.03 * S  # short sleeves / long hoodie sleeves
            return "clothA" if ax < sleeve_end else "skin"
        if az > shoulder_z + 0.005 * S:
            return "skin"  # neck
        if girl:
            if az > hip_z - 0.02 * S:
                return "clothA"
            knee = pos["left_lower_leg"][0].z
            return "clothB" if az < knee + 0.01 * S else "skin"
        return "clothA" if az > hip_z + 0.01 * S else "clothB"

    for p in me.polygons:
        p.material_index = MATS.index(body_mat(p.center))
        p.use_smooth = True

    # -------------------------------------------------- rigid parts
    P = Part()
    head = B("head")
    head_verts = P.ball(hc, R, "skin", head, squash=(1.0, 0.98, 1.02), seg=(28, 18))
    for v in head_verts:   # anime jaw: taper the lower half to a soft point, pull the chin a touch forward
        d = v.co - hc
        if d.z < 0:
            t = min(1.0, -d.z / R)
            v.co.x = hc.x + d.x * (1 - 0.38 * t ** 1.4)
            v.co.y = hc.y + d.y * (1 - 0.22 * t) - 0.012 * S * t * t
            v.co.z = hc.z + d.z * 1.08
    for sgn in (1, -1):    # ears
        P.ball(hc + Vector((sgn * R * 0.95, 0.01 * S, -0.02 * S)), 0.03 * S, "skin", head, squash=(0.5, 0.8, 1.2), seg=(10, 6))

    # face features: project onto the head surface
    head_bm = bmesh.new()
    vmap = {}
    for v in head_verts:
        vmap[v] = head_bm.verts.new(v.co)
    for f in {f for v in head_verts for f in v.link_faces}:
        head_bm.faces.new([vmap[v] for v in f.verts])
    head_bm.normal_update()
    tree = BVHTree.FromBMesh(head_bm)

    def on_face(x, z, lift):
        hit, n, _, _ = tree.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)))
        return hit + n * lift, n

    c = ch["colors"]
    ez = hc.z - 0.024 * S
    for sgn in (1, -1):
        ex = sgn * 0.058 * S
        p, n = on_face(ex, ez, 0.0012)
        P.disc(p, n, 0.050 * S, 0.060 * S, "white", head)
        p, n = on_face(ex - sgn * 0.002 * S, ez - 0.004 * S, 0.0024)
        P.disc(p, n, 0.040 * S, 0.054 * S, "eye", head)
        p, n = on_face(ex - sgn * 0.002 * S, ez - 0.006 * S, 0.0034)
        P.disc(p, n, 0.019 * S, 0.028 * S, "ink", head)
        p, n = on_face(ex + sgn * 0.008 * S, ez + 0.011 * S, 0.0044)
        P.disc(p, n, 0.014 * S, 0.015 * S, "white", head)
        p, n = on_face(ex - sgn * 0.009 * S, ez - 0.017 * S, 0.0044)
        P.disc(p, n, 0.006 * S, 0.006 * S, "white", head)                         # small lower highlight
        p, n = on_face(ex, ez + 0.03 * S, 0.0040)
        P.disc(p, n, 0.058 * S, 0.010 * S, "ink", head, tilt=sgn * 0.10)           # upper lash line, outer end up
        if girl:
            p, n = on_face(ex + sgn * 0.03 * S, ez + 0.032 * S, 0.0042)
            P.disc(p, n, 0.016 * S, 0.007 * S, "ink", head, tilt=sgn * 0.55)       # lash flick at the outer corner
        p, n = on_face(ex, ez + 0.058 * S, 0.0015)
        P.disc(p, n, 0.036 * S, 0.0065 * S, "hair", head, tilt=sgn * 0.06)         # brow, relaxed
        if girl:
            p, n = on_face(sgn * 0.083 * S, ez - 0.045 * S, 0.0010)
            P.disc(p, n, 0.034 * S, 0.014 * S, "accent", head)                     # blush
    p, n = on_face(0, hc.z - 0.092 * S, 0.0012)
    P.disc(p, n, 0.022 * S, 0.0065 * S, "ink", head)                               # mouth

    # hair cap
    cap = P.ball(hc + Vector((0, 0.012 * S, 0.014 * S)), R * 1.075, "hair", head, seg=(28, 18))
    kill = []
    for v in cap:
        d = v.co - hc
        if (d.y < -R * 0.15 and d.z < R * 0.42) or (d.z < -R * (0.15 if not girl else 0.55) and d.y > -R * 0.1) or (d.z < -R * 0.5):
            kill.append(v)
    bmesh.ops.delete(P.bm, geom=kill, context="VERTS")

    def strand(base_dir, tip, r1, group=head, seg=7, squash=0.6):
        base = hc + Vector(base_dir).normalized() * R * 1.02
        P.cone(base, tip, r1, 0.004 * S, "hair", group, seg=seg, squash=squash)

    # bangs over the forehead (both), stopping above the brows
    for i, bx in enumerate([-0.7, -0.38, -0.08, 0.2, 0.5, 0.78]):
        x = bx * R * 0.9
        tip = Vector((x * 1.05 + (0.012 * S if i % 2 else -0.01 * S), -R * 1.02, ez + (0.07 if girl else 0.065) * S - (0.01 * S if i % 2 else 0)))
        strand((bx * 0.7, -0.55, 0.65), tip, 0.05 * S if not girl else 0.055 * S)
    if ch["hair"] == "spiky":
        spikes = [((0.0, 0.2, 1.0), (0, 0.05, 0.62)), ((0.6, 0.1, 0.8), (0.55, 0.12, 0.45)), ((-0.6, 0.1, 0.8), (-0.55, 0.12, 0.45)),
                  ((0.3, 0.7, 0.6), (0.3, 0.75, 0.15)), ((-0.3, 0.7, 0.6), (-0.3, 0.75, 0.15)), ((0.0, 0.9, 0.3), (0.0, 0.85, -0.25)),
                  ((0.85, 0.3, 0.2), (0.92, 0.25, -0.35)), ((-0.85, 0.3, 0.2), (-0.92, 0.25, -0.35)),
                  ((0.55, 0.65, -0.2), (0.5, 0.6, -0.62)), ((-0.55, 0.65, -0.2), (-0.5, 0.6, -0.62))]
        for d, t in spikes:
            tip = hc + Vector(t) * R * 1.55
            strand(d, tip, 0.075 * S, seg=8, squash=0.75)
    else:
        chest = B("chest")
        # side locks in front of the ears
        for sgn in (1, -1):
            strand((sgn * 0.8, -0.25, 0.2), hc + Vector((sgn * R * 0.92, -R * 0.35, -R * 1.45)), 0.055 * S, seg=8)
        # long back hair: strands from the crown to the waist, lower half follows the chest
        waist_z = hip_z + 0.2 * S
        for i in range(7):
            u = (i - 3) / 3
            base_dir = (u * 0.75, 0.75, 0.35 - abs(u) * 0.25)
            tip = Vector((u * 0.16 * S, R * 0.95 + 0.04 * S, waist_z - abs(u) * 0.04 * S))
            base = hc + Vector(base_dir).normalized() * R * 1.0
            vs = P.cone(base, tip, 0.085 * S, 0.012 * S, "hair", head, seg=8, squash=0.55)
            gc = P.gi(chest)
            gh = P.gi(head)
            for v in vs:   # blend: top on the head, bottom on the chest
                t = min(1.0, max(0.0, (hc.z - R * 0.6 - v.co.z) / (R * 1.6)))
                v[P.deform][gh] = 1 - t
                v[P.deform][gc] = t
        # ribbon on the back of the head
        P.ball(hc + Vector((0.05 * S, R * 0.95, R * 0.45)), 0.035 * S, "accent", head, squash=(1.2, 0.6, 0.9), seg=(10, 6))
        P.ball(hc + Vector((-0.05 * S, R * 0.95, R * 0.45)), 0.035 * S, "accent", head, squash=(1.2, 0.6, 0.9), seg=(10, 6))

    # hands (mittens + thumb), rigid
    for side, sgn in (("left", 1), ("right", -1)):
        h0, h1 = pos[f"{side}_hand"]
        hb = B(f"{side}_hand")
        P.ball((h0 + h1) / 2 + Vector((0, 0, -0.005 * S)), 0.05 * S, "skin", hb, squash=(1.15, 0.55, 0.85), seg=(12, 8))
        P.ball(h0 + Vector((sgn * 0.035 * S, -0.03 * S, -0.005 * S)), 0.02 * S, "skin", hb, squash=(1.3, 0.8, 0.8), seg=(8, 6))
    # shoes, rigid
    for side, sgn in (("left", 1), ("right", -1)):
        f0 = pos[f"{side}_foot"][0]
        fb = B(f"{side}_foot")
        P.ball((f0.x, -0.075 * S, 0.05 * S), 0.07 * S, "shoe", fb, squash=(0.85, 1.85, 0.75), seg=(14, 8))
        P.box((f0.x, -0.075 * S, 0.012 * S), (0.105 * S, 0.27 * S, 0.024 * S), "clothB" if not girl else "ink", fb)

    chest = B("chest")
    hips = B("hips")
    if ch["outfit"] == "hoodie":
        P.ball((0, 0.075 * S, shoulder_z + 0.0 * S), 0.1 * S, "clothA", chest, squash=(1.15, 0.7, 0.55), seg=(14, 8))   # hood on the back
        for sgn in (1, -1):   # drawstrings
            P.cone((sgn * 0.03 * S, -0.09 * S, shoulder_z - 0.03 * S), (sgn * 0.035 * S, -0.1 * S, shoulder_z - 0.15 * S), 0.006 * S, 0.006 * S, "accent", chest, seg=5)
    else:
        # sailor collar: a flat square on the back, two bands to a V in front, red ribbon
        P.box((0, 0.085 * S, shoulder_z - 0.06 * S), (0.24 * S, 0.02 * S, 0.14 * S), "clothB", chest, rot=Matrix.Rotation(-0.25, 3, "X"))
        for sgn in (1, -1):
            P.box((sgn * 0.055 * S, -0.075 * S, shoulder_z - 0.06 * S), (0.045 * S, 0.02 * S, 0.15 * S), "clothB", chest,
                  rot=Matrix.Rotation(sgn * 0.45, 3, "Y") @ Matrix.Rotation(0.2, 3, "X"))
        P.ball((0, -0.105 * S, shoulder_z - 0.13 * S), 0.022 * S, "accent", chest, squash=(1, 0.7, 1), seg=(8, 6))
        for sgn in (1, -1):
            P.ball((sgn * 0.035 * S, -0.1 * S, shoulder_z - 0.13 * S), 0.03 * S, "accent", chest, squash=(1.3, 0.5, 0.8), seg=(8, 6))
            P.cone((sgn * 0.012 * S, -0.1 * S, shoulder_z - 0.14 * S), (sgn * 0.03 * S, -0.105 * S, shoulder_z - 0.24 * S), 0.012 * S, 0.016 * S, "accent", chest, seg=5, squash=0.4)
        # pleated skirt, rigid on the hips, flared so walking legs stay inside
        top_z, bot_z = hip_z + 0.07 * S, hip_z - 0.24 * S
        sk = bmesh.ops.create_cone(P.bm, cap_ends=False, segments=24, radius1=0.25 * S, radius2=0.135 * S, depth=top_z - bot_z)
        for i, v in enumerate(sk["verts"]):
            v.co.z += (top_z + bot_z) / 2
            if v.co.z < (top_z + bot_z) / 2:   # pleats: alternate radius on the hem
                ang = math.atan2(v.co.y, v.co.x)
                k = 1.0 + 0.06 * math.cos(ang * 12)
                v.co.x *= k
                v.co.y *= k
        P._finish(sk["verts"], "clothB", hips)

    parts = P.to_object("Parts", arm)
    for ob in (body, parts):
        for m in MATS:
            ob.data.materials.append(mtoon(f"{cid}_{m}", c[m], m))
        ob.parent = arm
    parts.modifiers.new("Armature", "ARMATURE").object = arm

    arm.data.vrm_addon_extension.spec_version = "0.0"
    m0 = arm.data.vrm_addon_extension.vrm0.meta
    m0.title = ch["title"]
    m0.author = "chill6"
    m0.version = "1.0"
    bpy.ops.wm.save_as_mainfile(filepath=f"{out_dir}/{cid}_build.blend")
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (body, parts))
    print("BUILD " + json.dumps({"id": cid, "tris": tris, "body_verts": len(body.data.vertices), "parts_verts": len(parts.data.vertices)}))


def mtoon(name, hexcol, key):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    bpy.ops.vrm.convert_material_to_mtoon1(material_name=name)
    ext = m.vrm_addon_extension.mtoon1
    ext.enabled = True
    rgb = tuple(srgb_to_linear(x) for x in hexrgb(hexcol))
    ext.pbr_metallic_roughness.base_color_factor = (*rgb, 1)
    mt = ext.extensions.vrmc_materials_mtoon
    if key in NO_OUTLINE:
        mt.shade_color_factor = rgb
        mt.outline_width_mode = "none"
    else:
        mt.shade_color_factor = tuple(x * f for x, f in zip(rgb, (0.62, 0.62, 0.78)))
        mt.outline_width_mode = "worldCoordinates"
        mt.outline_width_factor = 0.0035
        mt.outline_color_factor = (0.06, 0.035, 0.05)
    mt.shading_toony_factor = 0.95
    mt.shading_shift_factor = -0.05
    if key in ("hair", "clothB"):
        ext.double_sided = True
    return m


# ---------------------------------------------------------------------------------------------- export stage
def export(cid, blend, out_dir):
    bpy.ops.wm.open_mainfile(filepath=blend)
    arm = bpy.data.objects["Armature"]
    body, parts = bpy.data.objects["Body"], bpy.data.objects["Parts"]
    for m in body.modifiers:
        if m.type == "ARMATURE":
            m.object = arm
    bpy.ops.object.select_all(action="DESELECT")
    parts.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "Avatar"
    body.data.name = "Avatar"
    # drop duplicate material slots created by the join (same materials in the same order)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    res = bpy.ops.export_scene.vrm(filepath=f"{out_dir}/{cid}.vrm", ignore_warning=True)
    bpy.ops.wm.save_as_mainfile(filepath=f"{out_dir}/{cid}.blend")
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print("EXPORT " + json.dumps({"id": cid, "result": list(res), "tris": tris, "materials": len(body.data.materials)}))


# ---------------------------------------------------------------------------------------------- render stage
def render(cid, blend, out_dir):
    bpy.ops.wm.open_mainfile(filepath=blend)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 640, 800
    sc.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("W")
    world.color = (0.75, 0.85, 1.0)
    sc.world = world
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.type = "ORTHO"
    sc.collection.objects.link(cam)
    sc.camera = cam
    H = CHARS[cid]["height"]
    cam.data.ortho_scale = H * 1.1
    for tag, ang in (("front", 0), ("three_quarter", 35), ("side", 90), ("back", 180)):
        a = math.radians(ang)
        cam.location = (math.sin(a) * 4, -math.cos(a) * 4, H * 0.52)
        cam.rotation_euler = (math.radians(90), 0, a)
        sc.render.filepath = f"{out_dir}/{cid}_{tag}.png"
        bpy.ops.render.render(write_still=True)
    # face close-up
    cam.data.ortho_scale = 0.42 * H / 1.6
    cam.location = (0, -4, H - 0.17 * H / 1.6)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.render.filepath = f"{out_dir}/{cid}_face.png"
    bpy.ops.render.render(write_still=True)
    print("RENDERED", cid)


stage = ARGS[0]
if stage == "build":
    build(ARGS[1], ARGS[2])
elif stage == "export":
    export(ARGS[1], ARGS[2], ARGS[3])
elif stage == "render":
    render(ARGS[1], ARGS[2], ARGS[3])

"""Lounge blocky-chibi avatars: cowok and cewek, VRM 0.0 with MToon.

Every block is rigid on its bone (weight 1.0, R15-like), so there is no heat binding or weight painting.

Stages (style sheet: worlds/lounge/docs/roster.md):
  build  <id> <out_dir>                -> <out_dir>/<id>_build.blend   (armature + Parts)
  export <id> <build.blend> <out_dir>  -> <out_dir>/<id>.vrm, <id>.blend   (then rig_check on <id>.blend)
  render <id> <blend> <out_dir>        -> <out_dir>/<id>_{front,three_quarter,side,back,face}.png (EEVEE review shots)

Run: blender -b -P avatar_build.py -- <stage> ...   (needs the VRM extension)
"""
import sys
import math
import json
import addon_utils
import bpy
import bmesh
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index("--") + 1:]
addon_utils.enable("bl_ext.user_default.vrm", default_set=True)

MATS = ["skin", "hair", "clothA", "clothB", "accent", "shoe", "eye", "white", "ink"]
NO_OUTLINE = {"eye", "white", "ink"}

# Blocky-chibi (Rifky 2026-12-15): Roblox-like blocky bodies, about 3.5 heads tall, simple faces, T-shirt and
# trousers/skirt, chunky accessory hair. Own designs: no Roblox faces, items or default colours.
CHARS = {
    "cowok": dict(
        height=1.55, title="chill6 Cowok",
        colors=dict(skin="#ffd2b0", hair="#4a3128", clothA="#ff9a3c", clothB="#3c5a9a", accent="#fff6d6",
                    shoe="#f4f4f4", eye="#2a1d22", white="#ffffff", ink="#2a1d22"),
    ),
    "cewek": dict(
        height=1.50, title="chill6 Cewek",
        colors=dict(skin="#ffdcc6", hair="#5a3050", clothA="#ffb8cf", clothB="#2f3f7a", accent="#ff5a7a",
                    shoe="#ffffff", eye="#2a1d22", white="#ffffff", ink="#2a1d22"),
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

    def _merge(self, tmp, mat, group, smooth=False):
        """Copy a temporary bmesh into this part with one material and one bone."""
        g = self.gi(group) if group else None
        vmap = {}
        for v in tmp.verts:
            nv = self.bm.verts.new(v.co)
            if g is not None:
                nv[self.deform][g] = 1.0
            vmap[v] = nv
        out = []
        for f in tmp.faces:
            nf = self.bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = MATS.index(mat)
            nf.smooth = smooth
            out.append(nf)
        tmp.free()
        return list(vmap.values())

    def rbox(self, c, s, mat, group, bevel=0.03, rot=None):
        """Box with rounded (bevelled) edges: the blocky-chibi building block."""
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1)
        bmesh.ops.scale(tmp, verts=tmp.verts, vec=s)
        if bevel > 0:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=min(bevel, min(s) * 0.45), segments=2, profile=0.5, affect="EDGES")
        if rot is not None:
            bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=rot)
        bmesh.ops.translate(tmp, verts=tmp.verts, vec=c)
        return self._merge(tmp, mat, group)

    def arc(self, c, r, a0, a1, width, mat, group, seg=10):
        """A flat curved stroke facing -Y (a smile, a lash), centred on c in the XZ plane."""
        tmp = bmesh.new()
        inner, outer = [], []
        for i in range(seg + 1):
            a = a0 + (a1 - a0) * i / seg
            d = Vector((math.cos(a), 0, math.sin(a)))
            inner.append(tmp.verts.new(Vector(c) + d * (r - width / 2)))
            outer.append(tmp.verts.new(Vector(c) + d * (r + width / 2)))
        for i in range(seg):
            tmp.faces.new((inner[i], inner[i + 1], outer[i + 1], outer[i]))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        for f in tmp.faces:
            if f.normal.y > 0:
                f.normal_flip()
        return self._merge(tmp, mat, group)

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
    S = H / 1.55
    girl = cid == "cewek"
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.icyp.make_basic_armature(tall=H, head_ratio=6.0)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    arm.name = "Armature"
    B = lambda h: bone_name(arm, h)  # noqa: E731

    # layout (metres at S = 1), Blender Z up, facing -Y, T-pose
    hip_z, knee_z, ankle_z = 0.56 * S, 0.30 * S, 0.11 * S
    waist_z, torso_top = 0.70 * S, 1.09 * S
    head_bot = torso_top + 0.03 * S
    HH, HW, HD = H - head_bot, 0.47 * S, 0.43 * S          # head box
    hcz = head_bot + HH / 2
    TW, TD = 0.50 * S, 0.27 * S                             # torso
    LX, LW = 0.125 * S, 0.235 * S                           # leg centre x, leg width
    sh_z, AW = torso_top - 0.125 * S, 0.22 * S              # shoulder line, arm thickness
    ax0, elb, wri, hnd = TW / 2, TW / 2 + 0.27 * S, TW / 2 + 0.49 * S, TW / 2 + 0.58 * S

    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones

    def place(h, head, tail):
        name = B(h)
        if not name or name not in eb:
            return
        e = eb[name]
        old = e.head.copy()
        e.head, e.tail = Vector(head), Vector(tail)
        return old

    place("hips", (0, 0, hip_z), (0, 0, waist_z))
    place("spine", (0, 0, waist_z), (0, 0, 0.86 * S))
    place("chest", (0, 0, 0.86 * S), (0, 0, torso_top - 0.03 * S))
    try:
        place("upper_chest", (0, 0, torso_top - 0.03 * S), (0, 0, torso_top))
    except AttributeError:
        pass
    place("neck", (0, 0, torso_top - 0.02 * S), (0, 0, head_bot + 0.02 * S))
    place("head", (0, 0, head_bot + 0.02 * S), (0, 0, H))
    for side, sg in (("left", 1), ("right", -1)):
        try:
            place(f"{side}_shoulder", (sg * 0.06 * S, 0, sh_z), (sg * ax0, 0, sh_z))
        except AttributeError:
            pass
        place(f"{side}_upper_arm", (sg * ax0, 0, sh_z), (sg * elb, 0, sh_z))
        place(f"{side}_lower_arm", (sg * elb, 0, sh_z), (sg * wri, 0, sh_z))
        old = place(f"{side}_hand", (sg * wri, 0, sh_z), (sg * hnd, 0, sh_z))
        # fingers ride along with the hand (unweighted, kept tidy inside the hand block)
        hb = eb[B(f"{side}_hand")]
        for child in hb.children_recursive:
            off = hb.head - old
            child.head += off
            child.tail += off
        place(f"{side}_upper_leg", (sg * LX, 0, hip_z), (sg * LX, 0, knee_z))
        place(f"{side}_lower_leg", (sg * LX, 0, knee_z), (sg * LX, 0, ankle_z))
        place(f"{side}_foot", (sg * LX, 0, ankle_z), (sg * LX, -0.13 * S, 0.03 * S))
        try:
            place(f"{side}_toes", (sg * LX, -0.13 * S, 0.03 * S), (sg * LX, -0.19 * S, 0.03 * S))
        except AttributeError:
            pass
        e = eb[B(f"{side}_eye")]
        e.head = (sg * 0.09 * S, -HD / 2 + 0.02, hcz)
        e.tail = (sg * 0.09 * S, -HD / 2 - 0.01, hcz)
    bpy.ops.object.mode_set(mode="OBJECT")

    P = Part()
    head, neck, chest, hips = B("head"), B("neck"), B("chest"), B("hips")
    c = ch["colors"]
    fy = -HD / 2 - 0.0015            # face plane, just in front of the head box

    # head, neck
    P.rbox((0, 0, hcz), (HW, HD, HH), "skin", head, bevel=0.085 * S)
    P.rbox((0, 0, torso_top + 0.01 * S), (0.16 * S, 0.14 * S, 0.08 * S), "skin", neck, bevel=0.02 * S)

    # face (simple): two tall eyes with a highlight, brows, a smile; cewek: lashes and blush
    ez = hcz - 0.01 * S
    for sg in (1, -1):
        ex = sg * 0.095 * S
        P.disc((ex, fy, ez), (0, -1, 0), 0.062 * S, 0.092 * S, "eye", head)
        P.disc((ex + sg * 0.012 * S, fy - 0.0012, ez + 0.022 * S), (0, -1, 0), 0.022 * S, 0.026 * S, "white", head)
        P.disc((ex - sg * 0.012 * S, fy - 0.0012, ez - 0.026 * S), (0, -1, 0), 0.010 * S, 0.010 * S, "white", head)
        P.disc((ex, fy, ez + 0.08 * S), (0, -1, 0), 0.06 * S, 0.012 * S, "hair", head, tilt=sg * 0.12)
        if girl:
            P.arc((ex - sg * 0.004 * S, fy - 0.0008, ez + 0.005 * S), 0.048 * S, math.radians(40 if sg > 0 else 95), math.radians(85 if sg > 0 else 140), 0.012 * S, "ink", head, seg=6)
            P.disc((sg * 0.16 * S, fy, ez - 0.065 * S), (0, -1, 0), 0.05 * S, 0.022 * S, "accent", head)
    P.arc((0, fy, ez - 0.045 * S), 0.045 * S, math.radians(205), math.radians(335), 0.013 * S, "ink", head)

    # torso: upper (shirt) on chest, lower (trousers or skirt waist) on hips
    P.rbox((0, 0, (waist_z + torso_top) / 2), (TW, TD, torso_top - waist_z), "clothA", chest, bevel=0.035 * S)
    P.rbox((0, 0, (hip_z + waist_z) / 2 + 0.005 * S), (TW - 0.01 * S, TD - 0.01 * S, waist_z - hip_z + 0.03 * S), "clothB", hips, bevel=0.03 * S)
    gz = (waist_z + torso_top) / 2 + 0.03 * S
    if girl:   # heart
        for sg in (1, -1):
            P.disc((sg * 0.028 * S, -TD / 2 - 0.002, gz + 0.012 * S), (0, -1, 0), 0.062 * S, 0.062 * S, "accent", chest)
        P.box((0, -TD / 2 - 0.002, gz - 0.018 * S), (0.062 * S, 0.003, 0.062 * S), "accent", chest, rot=Matrix.Rotation(math.radians(45), 3, "Y"))
    else:      # crescent moon: a pale disc with a shirt-coloured disc biting into it
        P.disc((0, -TD / 2 - 0.002, gz), (0, -1, 0), 0.13 * S, 0.13 * S, "accent", chest)
        P.disc((0.035 * S, -TD / 2 - 0.0035, gz + 0.025 * S), (0, -1, 0), 0.11 * S, 0.11 * S, "clothA", chest)

    # arms: short sleeve over the shoulder, skin below, block hands
    for side, sg in (("left", 1), ("right", -1)):
        ua, la, hb = B(f"{side}_upper_arm"), B(f"{side}_lower_arm"), B(f"{side}_hand")
        P.rbox((sg * (ax0 + elb) / 2, 0, sh_z), (elb - ax0, AW, AW), "skin", ua, bevel=0.03 * S)
        P.rbox((sg * (ax0 + 0.075 * S), 0, sh_z), (0.16 * S, AW + 0.02 * S, AW + 0.02 * S), "clothA", ua, bevel=0.035 * S)
        P.rbox((sg * (elb + wri) / 2, 0, sh_z), (wri - elb + 0.01 * S, AW - 0.01 * S, AW - 0.01 * S), "skin", la, bevel=0.03 * S)
        P.rbox((sg * (wri + hnd) / 2 + sg * 0.005 * S, 0, sh_z), (hnd - wri, AW - 0.03 * S, AW - 0.02 * S), "skin", hb, bevel=0.035 * S)

    # legs and shoes
    for side, sg in (("left", 1), ("right", -1)):
        ul, ll, fb = B(f"{side}_upper_leg"), B(f"{side}_lower_leg"), B(f"{side}_foot")
        x = sg * LX
        P.rbox((x, 0, (knee_z + hip_z) / 2 + 0.01 * S), (LW, TD - 0.02 * S, hip_z - knee_z + 0.02 * S), "skin" if girl else "clothB", ul, bevel=0.03 * S)
        P.rbox((x, 0, (ankle_z + knee_z) / 2 + 0.01 * S), (LW - 0.01 * S, TD - 0.03 * S, knee_z - ankle_z + 0.02 * S), "white" if girl else "clothB", ll, bevel=0.03 * S)
        P.rbox((x, -0.025 * S, 0.075 * S), (LW + 0.01 * S, 0.31 * S, 0.15 * S), "shoe", fb, bevel=0.045 * S)
        P.rbox((x, -0.025 * S, 0.012 * S), (LW + 0.015 * S, 0.315 * S, 0.024 * S), "ink" if not girl else "accent", fb, bevel=0.008 * S)

    if girl:   # flared skirt on the hips, wide enough for walking legs
        tmp = bmesh.new()
        bmesh.ops.create_cone(tmp, cap_ends=False, segments=4, radius1=0.43 * S, radius2=0.36 * S, depth=0.24 * S)
        bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(45), 3, "Z"))
        bmesh.ops.scale(tmp, verts=tmp.verts, vec=(1.0, 0.62, 1.0))
        bmesh.ops.translate(tmp, verts=tmp.verts, vec=(0, 0, waist_z - 0.11 * S))
        P._merge(tmp, "clothB", hips)

    # hair as a chunky accessory: cap over top/back, fringe blocks
    top = H
    P.rbox((0, 0.015 * S, top - 0.075 * S), (HW + 0.04 * S, HD + 0.05 * S, 0.17 * S), "hair", head, bevel=0.07 * S)
    P.rbox((0, HD / 2 - 0.02 * S, hcz + 0.02 * S), (HW + 0.04 * S, 0.1 * S, HH * 0.75), "hair", head, bevel=0.04 * S)
    for sg in (1, -1):   # side panels above the ears
        P.rbox((sg * (HW / 2 + 0.01 * S), 0.04 * S, hcz + 0.06 * S), (0.05 * S, HD * 0.75, HH * 0.55), "hair", head, bevel=0.02 * S)
    if girl:
        # straight bangs, side locks to the shoulders, long back panel, bow on top
        P.rbox((0, -HD / 2 - 0.005 * S, top - 0.12 * S), (HW + 0.02 * S, 0.06 * S, 0.14 * S), "hair", head, bevel=0.025 * S)
        for sg in (1, -1):
            P.rbox((sg * (HW / 2 + 0.005 * S), -0.08 * S, hcz - 0.06 * S), (0.07 * S, 0.12 * S, HH * 0.9), "hair", head, bevel=0.03 * S)
        gh, gc = P.gi(head), P.gi(chest)
        vs = P.rbox((0, HD / 2 + 0.035 * S, hcz - 0.25 * S), (HW + 0.02 * S, 0.08 * S, 0.62 * S), "hair", head, bevel=0.035 * S)
        for v in vs:   # upper part follows the head, the tips follow the chest
            t = min(1.0, max(0.0, (head_bot - v.co.z) / (0.3 * S)))
            v[P.deform][gh] = 1 - t
            v[P.deform][gc] = t
        for sg in (1, -1):
            P.rbox((sg * 0.07 * S, -0.02 * S, top + 0.025 * S), (0.12 * S, 0.05 * S, 0.08 * S), "accent", head, bevel=0.02 * S, rot=Matrix.Rotation(sg * 0.3, 3, "Y"))
        P.rbox((0, -0.02 * S, top + 0.02 * S), (0.045 * S, 0.055 * S, 0.05 * S), "accent", head, bevel=0.012 * S)
    else:
        # fringe: four chunky tilted blocks, a cowlick on top
        for i, bx in enumerate((-0.15, -0.05, 0.05, 0.15)):
            P.rbox((bx * S, -HD / 2 - 0.01 * S, top - 0.10 * S - (0.02 * S if i % 2 else 0)), (0.11 * S, 0.07 * S, 0.11 * S), "hair", head,
                   bevel=0.025 * S, rot=Matrix.Rotation((0.25 if bx > 0 else -0.25), 3, "Y"))
        P.rbox((0.02 * S, 0.02 * S, top + 0.03 * S), (0.09 * S, 0.12 * S, 0.1 * S), "hair", head, bevel=0.03 * S, rot=Matrix.Rotation(0.35, 3, "Y"))

    parts = P.to_object("Parts", arm)
    for m in MATS:
        parts.data.materials.append(mtoon(f"{cid}_{m}", c[m], m))
    parts.parent = arm
    parts.modifiers.new("Armature", "ARMATURE").object = arm
    arm["face_z"] = hcz
    arm["height"] = H

    arm.data.vrm_addon_extension.spec_version = "0.0"
    m0 = arm.data.vrm_addon_extension.vrm0.meta
    m0.title = ch["title"]
    m0.author = "chill6"
    m0.version = "2.0"
    bpy.ops.wm.save_as_mainfile(filepath=f"{out_dir}/{cid}_build.blend")
    tris = sum(len(p.vertices) - 2 for p in parts.data.polygons)
    print("BUILD " + json.dumps({"id": cid, "style": "blocky", "tris": tris, "verts": len(parts.data.vertices)}))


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
    body = bpy.data.objects["Parts"]
    body.name = "Avatar"
    body.data.name = "Avatar"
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
    arm = bpy.data.objects["Armature"]
    H = arm["height"]
    cam.data.ortho_scale = H * 1.1
    for tag, ang in (("front", 0), ("three_quarter", 35), ("side", 90), ("back", 180)):
        a = math.radians(ang)
        cam.location = (math.sin(a) * 4, -math.cos(a) * 4, H * 0.52)
        cam.rotation_euler = (math.radians(90), 0, a)
        sc.render.filepath = f"{out_dir}/{cid}_{tag}.png"
        bpy.ops.render.render(write_still=True)
    # face close-up
    cam.data.ortho_scale = 0.62 * H / 1.55
    cam.location = (0, -4, arm["face_z"])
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

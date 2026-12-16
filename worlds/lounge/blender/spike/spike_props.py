"""Spike (PERS-39 step 1): one small cel-shaded island patch, exported in two variants.

A = lit:  flat Principled colours (worldkit lights them) + inverted-hull outline.
B = toon: unlit (KHR_materials_unlit) with 3 toon bands baked into vertex colours + inverted-hull outline.

Run: blender -b --factory-startup -P spike_props.py -- <out_dir>
"""
import sys
import math
import bpy
import bmesh
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp"

PALETTE = {
    "grass": (0.55, 0.78, 0.45),
    "dirt": (0.62, 0.45, 0.34),
    "trunk": (0.45, 0.30, 0.24),
    "leaf": (0.98, 0.70, 0.78),   # sakura pink
    "wood": (0.86, 0.62, 0.40),
    "rock": (0.70, 0.72, 0.80),
}
LIGHT = Vector((-0.4, 0.5, 0.75)).normalized()   # Blender Z-up; sun from front-left, high
BANDS = [(0.35, 1.0), (-0.1, 0.80), (-2.0, 0.62)]  # (N.L threshold, brightness)
SHADOW_TINT = Vector((0.86, 0.88, 1.0))
OUTLINE = 0.025  # metres; island props are viewed from 3-10 m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat_lit(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_backface_culling = True
    bsdf = m.node_tree.nodes["Principled BSDF"] if m.node_tree else None
    if bsdf is None:
        m.use_nodes = True
        bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


def mat_unlit_vcol(name):
    """Background shader fed by the colour attribute -> glTF KHR_materials_unlit + COLOR_0."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bg = nt.nodes.new("ShaderNodeBackground")
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return m


def mat_outline():
    m = bpy.data.materials.new("Outline")
    m.use_nodes = True
    m.use_backface_culling = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.16, 0.11, 0.14, 1)  # warm dark ink, not pure black
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return m


def add_obj(name, mesh_fn, colour, smooth=False, loc=(0, 0, 0)):
    bm = bmesh.new()
    mesh_fn(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    ob["palette"] = colour
    bpy.context.scene.collection.objects.link(ob)
    return ob


def build_scene():
    # ground: a low, slightly irregular disc with a dirt side
    def ground(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=4.2, radius2=4.0, depth=0.7)
        for v in bm.verts:
            v.co.z -= 0.35
            if v.co.z > -0.1:
                r = math.hypot(v.co.x, v.co.y)
                v.co.z += 0.08 * math.sin(v.co.x * 1.3) * math.cos(v.co.y * 1.1) * (r / 4)
    g = add_obj("Ground", ground, "grass")

    def trunk(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.18, radius2=0.12, depth=1.6)
        for v in bm.verts:
            v.co.z += 0.8
    add_obj("Tree_Trunk", trunk, "trunk", loc=(1.6, 1.2, 0))

    def foliage(bm):
        for c, r in [((0, 0, 2.1), 0.95), ((0.55, 0.2, 1.8), 0.65), ((-0.5, -0.2, 1.85), 0.7), ((0.1, 0.1, 2.65), 0.6)]:
            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
            bmesh.ops.translate(bm, verts=res["verts"], vec=c)
    add_obj("Tree_Leaves", foliage, "leaf", smooth=True, loc=(1.6, 1.2, 0))

    def bench(bm):
        def box(c, s):
            res = bmesh.ops.create_cube(bm, size=1)
            bmesh.ops.scale(bm, verts=res["verts"], vec=s)
            bmesh.ops.translate(bm, verts=res["verts"], vec=c)
        box((0, 0, 0.45), (1.4, 0.42, 0.07))           # seat
        box((0, 0.19, 0.78), (1.4, 0.06, 0.38))        # back
        for x in (-0.6, 0.6):
            for y in (-0.15, 0.15):
                box((x, y, 0.22), (0.07, 0.07, 0.44))  # legs
    b = add_obj("Bench", bench, "wood", loc=(-1.2, -0.6, 0))
    b.rotation_euler.z = math.radians(20)

    def rock(bm):
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.4)
        for v in bm.verts:
            v.co.z *= 0.6
            v.co.x *= 1.3
    add_obj("Rock", rock, "rock", loc=(2.4, -1.6, 0.1))


def bake_bands(ob):
    """Write toon bands (from face normal vs LIGHT, in world space) into a corner colour attribute."""
    me = ob.data
    if "Col" not in me.color_attributes:
        me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    col = me.color_attributes["Col"]
    base = Vector(PALETTE[ob["palette"]])
    side = Vector(PALETTE["dirt"])
    rot = ob.matrix_world.to_3x3()
    for p in me.polygons:
        for li in p.loop_indices:
            n = (rot @ (me.vertices[me.loops[li].vertex_index].normal if p.use_smooth else p.normal)).normalized()
            d = n.dot(LIGHT)
            k = next(b for t, b in BANDS if d >= t)
            c = base
            if ob.name == "Ground" and n.z < 0.6:
                c = side
            c = c * k
            if k < 1.0:
                c = Vector((c.x * SHADOW_TINT.x, c.y * SHADOW_TINT.y, c.z * SHADOW_TINT.z))
            col.data[li].color = (*c, 1.0)


def add_outline(ob, outline_mat):
    ob.data.materials.append(outline_mat)
    mod = ob.modifiers.new("Outline", "SOLIDIFY")
    mod.thickness = OUTLINE
    mod.offset = 1.0
    mod.use_flip_normals = True
    mod.use_rim = False
    mod.material_offset = len(ob.data.materials) - 1


def add_physics():
    """worldkit reads glTF extras: a static `rigidbody` parent with material-less `collider` meshes."""
    root = bpy.data.objects.new("Island", None)
    root["node"] = "rigidbody"
    root["type"] = "static"
    bpy.context.scene.collection.objects.link(root)
    visuals = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for ob in visuals:
        ob.parent = root
    for name, convex in [("Ground", False), ("Bench", True), ("Tree_Trunk", True), ("Rock", True)]:
        src = bpy.data.objects[name]
        me = src.data.copy()
        me.materials.clear()
        if "Col" in me.color_attributes:
            me.color_attributes.remove(me.color_attributes["Col"])
        col = bpy.data.objects.new(f"{name}_collider", me)
        col.matrix_world = src.matrix_world.copy()
        col["node"] = "collider"
        col["convex"] = convex
        bpy.context.scene.collection.objects.link(col)
        col.parent = root
        col.matrix_parent_inverse = root.matrix_world.inverted()


def export(path):
    add_physics()
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_extras=True,
                              export_yup=True, export_vertex_color="ACTIVE")
    print("EXPORTED", path)


def variant(kind):
    reset()
    build_scene()
    outline = mat_outline()
    unlit = mat_unlit_vcol("Toon") if kind == "toon" else None
    for ob in list(bpy.context.scene.objects):
        if kind == "toon":
            bake_bands(ob)
            ob.data.materials.append(unlit)
        else:
            rgb = PALETTE[ob["palette"]]
            ob.data.materials.append(mat_lit(f"{ob['palette']}_{ob.name}", rgb))
            if ob.name == "Ground":  # dirt sides
                ob.data.materials.append(mat_lit("dirt_side", PALETTE["dirt"]))
                for p in ob.data.polygons:
                    p.material_index = 1 if p.normal.z < 0.6 else 0
        add_outline(ob, outline)
    export(f"{OUT}/spike_{'B_toon' if kind == 'toon' else 'A_lit'}.glb")
    bpy.ops.wm.save_as_mainfile(filepath=f"{OUT}/spike_{kind}.blend")


variant("lit")
variant("toon")

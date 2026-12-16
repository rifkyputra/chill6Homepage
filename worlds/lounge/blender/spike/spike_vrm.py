"""Spike (PERS-39 step 1): a minimal MToon VRM to check worldkit's avatar rendering.

Rigid-skinned primitive body on the VRM add-on's basic humanoid armature. Not the final avatar.
Run: blender -b -P spike_vrm.py -- <out_dir>     (needs the VRM extension, so no --factory-startup)
"""
import os
import sys
import addon_utils
import bpy
import bmesh
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp"
addon_utils.enable("bl_ext.user_default.vrm", default_set=True)
bpy.ops.wm.read_homefile(use_empty=True)

bpy.ops.icyp.make_basic_armature(tall=1.6, head_ratio=6.5)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")

SKIN = (1.0, 0.86, 0.78)
CLOTH = (0.55, 0.75, 0.95)
HAIR = (0.28, 0.22, 0.30)
RADIUS = {"hips": 0.13, "spine": 0.12, "chest": 0.13, "upper_chest": 0.13, "neck": 0.04,
          "upper_arm": 0.045, "lower_arm": 0.04, "hand": 0.035,
          "upper_leg": 0.07, "lower_leg": 0.055, "foot": 0.045}


def mtoon(name, rgb, shade):
    m = bpy.data.materials.new(name)
    bpy.ops.vrm.convert_material_to_mtoon1(material_name=name)
    ext = m.vrm_addon_extension.mtoon1
    ext.enabled = True
    ext.pbr_metallic_roughness.base_color_factor = (*rgb, 1)
    ext.extensions.vrmc_materials_mtoon.shade_color_factor = shade
    ext.extensions.vrmc_materials_mtoon.outline_width_mode = "worldCoordinates"
    ext.extensions.vrmc_materials_mtoon.outline_width_factor = 0.004
    ext.extensions.vrmc_materials_mtoon.outline_color_factor = (0.18, 0.12, 0.15)
    return m


mats = [mtoon("Skin", SKIN, (0.92, 0.68, 0.66)), mtoon("Cloth", CLOTH, (0.42, 0.52, 0.80)),
        mtoon("Hair", HAIR, (0.16, 0.12, 0.22))]

bm = bmesh.new()
deform = bm.verts.layers.deform.verify()
bone_names = []
humanoid = arm.data.vrm_addon_extension.vrm1.humanoid.human_bones


def bone_of(human):
    return getattr(humanoid, human).node.bone_name


def piece(bone_name, verts, faces, mat):
    gi = bone_names.index(bone_name) if bone_name in bone_names else (bone_names.append(bone_name) or len(bone_names) - 1)
    new = [bm.verts.new(v) for v in verts]
    for v in new:
        v[deform][gi] = 1.0
    for f in faces:
        face = bm.faces.new([new[i] for i in f])
        face.material_index = mat
        face.smooth = True


def capsule(human, radius, mat=1):
    name = bone_of(human)
    b = arm.data.bones[name]
    h, t = arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local
    tmp = bmesh.new()
    bmesh.ops.create_cone(tmp, cap_ends=True, segments=10, radius1=radius, radius2=radius * 0.9,
                          depth=(t - h).length)
    axis = (t - h).normalized()
    rot = Vector((0, 0, 1)).rotation_difference(axis)
    for v in tmp.verts:
        v.co = rot @ v.co + (h + t) / 2
    piece(name, [v.co.copy() for v in tmp.verts], [[v.index for v in f.verts] for f in tmp.faces], mat)
    tmp.free()


def sphere(human, radius, offset, mat, squash=(1, 1, 1)):
    name = bone_of(human)
    b = arm.data.bones[name]
    c = arm.matrix_world @ b.head_local + Vector(offset)
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=3, radius=radius)
    for v in tmp.verts:
        v.co = Vector((v.co.x * squash[0], v.co.y * squash[1], v.co.z * squash[2])) + c
    piece(name, [v.co.copy() for v in tmp.verts], [[v.index for v in f.verts] for f in tmp.faces], mat)
    tmp.free()


for human, r in [("hips", 0.14), ("spine", 0.12), ("chest", 0.13), ("neck", 0.04)]:
    capsule(human, r, 0 if human == "neck" else 1)
for side in ("left", "right"):
    capsule(f"{side}_upper_arm", 0.045, 1)
    capsule(f"{side}_lower_arm", 0.038, 0)
    capsule(f"{side}_upper_leg", 0.07, 1)
    capsule(f"{side}_lower_leg", 0.055, 0)
    capsule(f"{side}_foot", 0.045, 2)
sphere("head", 0.15, (0, 0, 0.12), 0, squash=(0.95, 0.95, 1.05))
sphere("head", 0.165, (0, 0.02, 0.15), 2, squash=(1.0, 1.0, 1.0))  # hair cap (behind / above face)

me = bpy.data.meshes.new("Body")
bm.to_mesh(me)
bm.free()
for m in mats:
    me.materials.append(m)
body = bpy.data.objects.new("Body", me)
bpy.context.scene.collection.objects.link(body)
for n in bone_names:
    body.vertex_groups.new(name=n)
body.parent = arm
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = arm

meta = arm.data.vrm_addon_extension.vrm1.meta
meta.vrm_name = "Lounge spike"
meta.authors.add().value = "chill6"
SPEC = os.environ.get("VRM_SPEC", "1.0")
arm.data.vrm_addon_extension.spec_version = SPEC
if SPEC == "0.0":
    m0 = arm.data.vrm_addon_extension.vrm0.meta
    m0.title = "Lounge spike"
    m0.author = "chill6"

bpy.ops.object.select_all(action="DESELECT")
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
res = bpy.ops.export_scene.vrm(filepath=f"{OUT}/spike_avatar{os.environ.get('VRM_SPEC', '')}.vrm", ignore_warning=True)
print("EXPORTED", res, f"{OUT}/spike_avatar{os.environ.get('VRM_SPEC', '')}.vrm")
bpy.ops.wm.save_as_mainfile(filepath=f"{OUT}/spike_avatar.blend")

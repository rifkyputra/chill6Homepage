"""Build the Lounge emotes: apps/scene/emotes/{sit,dance}.glb.

Run: blender --background --factory-startup --python emote_build.py -- <out.glb> [sit|dance]

worldkit retargets an emote GLB by node name (mixamorig*) and compensates each node's rest world
rotation (src/core/extras/createEmoteFactory.js). This rig is a tree of empties with identity rest
rotations, so every keyed quaternion is the bone's rotation in the humanoid's T-pose frame.
Frame: Blender Z up, the character faces -Y (glTF +Z, Mixamo convention), +X is its left.
Units: the hips position is in "root to hips" units (standing hips = 1.0) with armature scale 1;
worldkit adds -0.05 to Y and scales by the avatar's root-to-hips height.

The pose sits on an anchor placed at the seat's top surface: hips a little above and behind it,
thighs forward, shins down, hands on the thighs. Spine and head breathe on a 4 s loop.

The dance is a slow dance for two: a four-beat loop at 72 BPM (the party music). The arms reach forward around
the partner, the weight rolls from one foot to the other, and the head leans in.
"""
import json
import math
import struct
import sys

import bpy
from mathutils import Euler, Quaternion

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT = ARGS[0]
CLIP = ARGS[1] if len(ARGS) > 1 else "sit"
FPS, LOOP = 30, 120  # 4 s

# name, parent, rest offset (root-to-hips units)
BONES = [
    ("mixamorigHips", None, (0, 0, 1.0)),
    ("mixamorigSpine", "mixamorigHips", (0, 0, 0.12)),
    ("mixamorigSpine1", "mixamorigSpine", (0, 0, 0.14)),
    ("mixamorigSpine2", "mixamorigSpine1", (0, 0, 0.14)),
    ("mixamorigNeck", "mixamorigSpine2", (0, 0, 0.16)),
    ("mixamorigHead", "mixamorigNeck", (0, 0, 0.1)),
]
for side, s in (("Left", 1), ("Right", -1)):
    BONES += [
        (f"mixamorig{side}Shoulder", "mixamorigSpine2", (s * 0.06, 0, 0.12)),
        (f"mixamorig{side}Arm", f"mixamorig{side}Shoulder", (s * 0.12, 0, 0)),
        (f"mixamorig{side}ForeArm", f"mixamorig{side}Arm", (s * 0.28, 0, 0)),
        (f"mixamorig{side}Hand", f"mixamorig{side}ForeArm", (s * 0.26, 0, 0)),
        (f"mixamorig{side}UpLeg", "mixamorigHips", (s * 0.1, 0, -0.06)),
        (f"mixamorig{side}Leg", f"mixamorig{side}UpLeg", (0, 0, -0.45)),
        (f"mixamorig{side}Foot", f"mixamorig{side}Leg", (0, 0, -0.45)),
        (f"mixamorig{side}ToeBase", f"mixamorig{side}Foot", (0, -0.12, -0.06)),
    ]


def q(x=0.0, y=0.0, z=0.0):
    return Euler((math.radians(x), math.radians(y), math.radians(z)), "XYZ").to_quaternion()


# hips: 0.07 m above the seat and 0.06 m behind its centre for a ~0.78 m root-to-hips avatar
HIPS = (0.0, 0.08, 0.05 + 0.09)
POSE = {
    "mixamorigSpine": q(x=-4),
    "mixamorigSpine1": q(x=-3),
    "mixamorigNeck": q(x=4),
    "mixamorigHead": q(x=2),
    "mixamorigLeftUpLeg": q(x=-88, z=-4),
    "mixamorigRightUpLeg": q(x=-88, z=4),
    "mixamorigLeftLeg": q(x=86),
    "mixamorigRightLeg": q(x=86),
    "mixamorigLeftFoot": q(x=4),
    "mixamorigRightFoot": q(x=4),
    "mixamorigLeftArm": q(y=72, z=-8),
    "mixamorigRightArm": q(y=-72, z=8),
    "mixamorigLeftForeArm": q(z=-62),
    "mixamorigRightForeArm": q(z=62),
}
BREATH = {"mixamorigSpine1": q(x=-2.0), "mixamorigNeck": q(x=-1.5)}


def sit_keys():
    """(times, {bone: [quaternion per key]}, [hips position per key])"""
    rot = {}
    for name, _, _ in BONES:
        base = POSE.get(name, Quaternion())
        mid = base @ BREATH[name] if name in BREATH else base
        rot[name] = [base, mid, base]
    x, y, z = HIPS
    return [0.0, LOOP / FPS / 2, LOOP / FPS], rot, [(x, y, z), (x, y, z + 0.004), (x, y, z)]


def dance_keys():
    keys, dur = 32, 4 * 60 / 72
    times, rot, hips = [], {name: [] for name, _, _ in BONES}, []
    for i in range(keys + 1):
        sway = math.sin(2 * math.pi * i / keys)              # left, right over four beats
        lift = math.sin(2 * math.pi * i / keys + math.pi / 2) ** 2
        lean = 5 * sway
        times.append(dur * i / keys)
        pose = {
            "mixamorigHips": q(y=lean * 0.6, z=4 * sway),
            "mixamorigSpine": q(x=3, y=-lean * 0.5),
            "mixamorigSpine1": q(y=lean * 0.4),
            "mixamorigNeck": q(x=4),
            "mixamorigHead": q(x=5, y=-9 + 3 * sway),
            "mixamorigLeftArm": q(y=16, z=-74),
            "mixamorigRightArm": q(y=-16, z=74),
            "mixamorigLeftForeArm": q(z=-22, y=-10),
            "mixamorigRightForeArm": q(z=22, y=10),
        }
        # the free leg bends a little while the weight is on the other one
        for side, load in (("Left", max(0, -sway)), ("Right", max(0, sway))):
            k = 4 + 16 * load
            pose[f"mixamorig{side}UpLeg"] = q(x=-k, y=-lean * 0.6)
            pose[f"mixamorig{side}Leg"] = q(x=2 * k)
            pose[f"mixamorig{side}Foot"] = q(x=-k)
        for name in rot:
            rot[name].append(pose.get(name, Quaternion()))
        hips.append((0.045 * sway, 0.0, 0.992 - 0.008 * (1 - lift)))
    return times, rot, hips


def gl_q(r):
    """Blender Z-up quaternion -> glTF Y-up xyzw (the exporter's axis conversion)."""
    return [r.x, r.z, -r.y, r.w]


def add_clip(path):
    """Append one animation (CLIP) with a rotation channel per bone and the hips translation.

    Blender's exporter splits object actions into one animation per object and drops constant
    channels, while worldkit reads only glb.animations[0], so the clip is written here.
    """
    data = open(path, "rb").read()
    jlen = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen
    blob = bytearray()
    if len(data) > bin_off:  # an empties-only export has no BIN chunk
        blen = struct.unpack("<I", data[bin_off:bin_off + 4])[0]
        blob = bytearray(data[bin_off + 8:bin_off + 8 + blen])
    gltf.setdefault("buffers", [{"byteLength": 0}])
    gltf.setdefault("bufferViews", [])
    gltf.setdefault("accessors", [])
    node = {n["name"]: i for i, n in enumerate(gltf["nodes"])}
    for n in gltf["nodes"]:
        n.pop("rotation", None)

    def accessor(values, typ, comps, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        blob.extend(struct.pack(f"<{len(values)}f", *values))
        gltf["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": 4 * len(values)})
        acc = {"bufferView": len(gltf["bufferViews"]) - 1, "componentType": 5126,
               "count": len(values) // comps, "type": typ}
        if minmax:
            acc["min"], acc["max"] = [min(values)], [max(values)]
        gltf["accessors"].append(acc)
        return len(gltf["accessors"]) - 1

    times, rot, hips = {"sit": sit_keys, "dance": dance_keys}[CLIP]()
    t_acc = accessor(times, "SCALAR", 1, minmax=True)
    samplers, channels = [], []
    for name, _, _ in BONES:
        vals = [c for r in rot[name] for c in gl_q(r)]
        samplers.append({"input": t_acc, "output": accessor(vals, "VEC4", 4), "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": node[name], "path": "rotation"}})
    pos = [c for x, y, z in hips for c in (x, z, -y)]
    samplers.append({"input": t_acc, "output": accessor(pos, "VEC3", 3), "interpolation": "LINEAR"})
    channels.append({"sampler": len(samplers) - 1, "target": {"node": node["mixamorigHips"], "path": "translation"}})
    gltf["animations"] = [{"name": CLIP, "samplers": samplers, "channels": channels}]
    gltf["buffers"][0]["byteLength"] = len(blob)

    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    blob.extend(b"\0" * (-len(blob) % 4))
    out = struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob))
    out += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    open(path, "wb").write(out)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 0, LOOP

    root = bpy.data.objects.new("Armature", None)
    scene.collection.objects.link(root)
    obs = {}
    for name, parent, off in BONES:
        ob = bpy.data.objects.new(name, None)
        ob.empty_display_size = 0.05
        ob.rotation_mode = "QUATERNION"
        ob.parent = obs[parent] if parent else root
        ob.location = off
        scene.collection.objects.link(ob)
        obs[name] = ob

    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_animations=False)
    add_clip(OUT)
    print("EMOTE", OUT)


main()

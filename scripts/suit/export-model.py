# Export Nathan's supplied rigged suit model (out/suit-src) to JSON for
# build-suit.mjs: decimated geometry, UVs, skin weights by Mixamo bone
# name, material per mesh, and bone head positions. Run with Blender:
#   blender -b --python scripts/suit/export-model.py
import bpy, json, os
from collections import Counter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
FBX = os.path.join(ROOT, "out/suit-src/Spider-Man No Way Home- Visiion/Spider-Man.fbx")
OUT = os.path.join(ROOT, "out/suit-src/model.json")
# Decimation ratios per material: keep the head and lenses denser.
RATIO = {"Material.009": 0.32, "Material.010": 0.5, "Material.002": 0.4,
         "Material.003": 0.4, "Material.008": 0.3,
         "24_eyelineup_0_0_0": 0.4, "24_eyelinelow_0_0_0": 0.4,
         "24_eye_0_0_0": 1.0}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)

meshes = []
for obj in list(bpy.data.objects):
    if obj.type != 'MESH':
        continue
    mat = obj.data.materials[0].name if obj.data.materials else "none"
    ratio = RATIO.get(mat, 0.4)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if ratio < 1.0:
        mod = obj.modifiers.new("decimate", 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    me = obj.data
    me.calc_loop_triangles()
    uv_layer = me.uv_layers.active
    # Split vertices per loop so UV/normal seams survive.
    verts, seen, indices = [], {}, []
    groups = [g.name for g in obj.vertex_groups]
    for tri in me.loop_triangles:
        for loop_index in tri.loops:
            loop = me.loops[loop_index]
            vi = loop.vertex_index
            uv = uv_layer.data[loop_index].uv if uv_layer else (0.0, 0.0)
            key = (vi, round(uv[0], 5), round(uv[1], 5))
            if key not in seen:
                v = me.vertices[vi]
                weights = sorted(
                    ((groups[g.group], g.weight) for g in v.groups if g.weight > 0.001),
                    key=lambda w: -w[1])[:4]
                seen[key] = len(verts)
                verts.append({
                    "p": [round(c, 5) for c in v.co],
                    "n": [round(c, 4) for c in v.normal],
                    "uv": [round(uv[0], 5), round(uv[1], 5)],
                    "w": [[name, round(w, 4)] for name, w in weights],
                })
            indices.append(seen[key])
    meshes.append({"name": obj.name, "material": mat, "verts": verts,
                   "indices": indices})
    print(obj.name, mat, "verts", len(verts), "tris", len(indices) // 3)

arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
bones = {}
for b in arm.data.bones:
    bones[b.name] = {
        "head": [round(c, 5) for c in b.head_local],
        "parent": b.parent.name if b.parent else None,
        "children": [c.name for c in b.children],
    }
with open(OUT, "w") as f:
    json.dump({"meshes": meshes, "bones": bones}, f)
print("wrote", OUT, os.path.getsize(OUT))

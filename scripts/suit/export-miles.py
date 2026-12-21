# Export Nathan's supplied Miles model (out/suit-src/miles) to JSON for
# build-suit.mjs miles: rest-pose geometry (armature modifiers off),
# UVs, DEF- skin weights (Rigify deform bones), DEF joint positions.
#   blender -b out/suit-src/miles/.../spmiles.blend --python scripts/suit/export-miles.py
import bpy, json, os, mathutils

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "out/suit-src/miles/model.json")
NAMES = ['mesh7.dat.desirefx.me_.obj', 'mesh0.dat.desirefx.me_.obj']

meshes = []
for name in NAMES:
    obj = bpy.data.objects[name]
    for mod in obj.modifiers:
        mod.show_viewport = False
    # One linear subdivision: the source is ~7k tris, and the extra
    # vertices smooth the silhouette and joint deformation.
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    sub = obj.modifiers.new("subdivide", 'SUBSURF')
    sub.subdivision_type = 'SIMPLE'
    sub.levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)
    dec = obj.modifiers.new("decimate", 'DECIMATE')
    dec.ratio = 0.55
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)
    obj.select_set(False)
    bpy.context.view_layer.update()
    me = obj.data
    me.calc_loop_triangles()
    uv_layer = me.uv_layers.active
    normal_matrix = obj.matrix_world.to_3x3().inverted().transposed()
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
                p = obj.matrix_world @ v.co
                n = (normal_matrix @ v.normal).normalized()
                weights = sorted(
                    ((groups[g.group], g.weight) for g in v.groups
                     if g.weight > 0.001 and groups[g.group].startswith('DEF-')),
                    key=lambda w: -w[1])[:6]
                seen[key] = len(verts)
                verts.append({
                    "p": [round(c, 5) for c in p],
                    "n": [round(c, 4) for c in n],
                    "uv": [round(uv[0], 5), round(uv[1], 5)],
                    "w": [[nm, round(w, 4)] for nm, w in weights],
                })
            indices.append(seen[key])
    meshes.append({"name": name,
                   "material": "lenses" if name.startswith('mesh0') else "suit",
                   "verts": verts, "indices": indices})
    print(name, "verts", len(verts), "tris", len(indices) // 3)

rig = bpy.data.objects['rig']
bones = {}
for b in rig.data.bones:
    if b.name.startswith('DEF-'):
        bones[b.name] = {
            "head": [round(c, 5) for c in (rig.matrix_world @ b.head_local)],
            "parent": b.parent.name if b.parent else None,
            "children": [c.name for c in b.children],
        }
with open(OUT, "w") as f:
    json.dump({"meshes": meshes, "bones": bones}, f)
print("wrote", OUT, os.path.getsize(OUT))

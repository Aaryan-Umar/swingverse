#!/usr/bin/env python3
"""Method D Blender bake: high-poly sculpt -> low shell, Cycles.

  ~/workspace/tools/bin/blender --background --python \
      scripts/suit-bake/method-d-blender.py -- peter

Loads out/methods/d/<person>.npz (low shell, paint kinds 35-40) and
out/methods/d/highpoly-<person>.obj (subdivided, sculpt-displaced),
assigns the low shell the anatomical ffhUV chart layout as loop UVs
(per-triangle majority kind, matching layers.js), and bakes
tangent-space normal + AO selected-to-active into
out/methods/d/blender-normal.png / blender-ao.png. This is the
cross-check bake for method-d.py's analytic atlas bake; the analytic
atlas stays primary because it is chart-exact at seams.
"""
import os
import sys

import bpy
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
person = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'peter'
OUT = os.path.join(ROOT, 'out', 'methods', 'd')


def ffh_uv(kind, x, y, z):
    """layers.js ffhUV, mm in, (u, v) out."""
    k = kind - 6 if kind >= 35 else kind
    if k == 29:
        arc = np.arctan2(x, z) * 185
        b = ((arc - 290 + 581) % 1162) - 581
        return (b + 581) / 1162, 1 - (1520 - y) / 690 * .390625
    if k == 31:
        cx = -92 if x < 0 else 92
        ang = np.arctan2(x - cx, z)
        side = 0 if x < 0 else 1
        return (side * 256 + (ang + np.pi) / (2 * np.pi) * 256) / 1024, \
            1 - (400 + (980 - y) / 860 * 400) / 1024
    if k == 30:
        ax = min(650, max(130, abs(x)))
        axis_y = 1438 - 430 * min(1, max(0, (ax - 190) / 348))
        ang = np.arctan2(y - axis_y, z - 14)
        return (512 + (ax - 130) / 520 * 512) / 1024, \
            1 - (400 + (np.pi - ang) / (2 * np.pi) * 400) / 1024
    if k == 32:
        return (512 + (min(660, max(430, abs(x))) - 430) / 230 * 256) / 1024, \
            1 - (800 + (1120 - min(1120, max(840, y))) / 280 * 224) / 1024
    if k == 33:
        return (min(210, max(-210, x)) + 210) / 420 * .5, \
            1 - (800 + (180 - min(180, max(-180, z))) / 360 * 224) / 1024
    arc = min(283, max(-283, np.arctan2(x, z) * 90))
    return (768 + (arc + 283) / 566 * 256) / 1024, \
        1 - (800 + (1760 - min(1760, max(1480, y))) / 280 * 224) / 1024


bpy.ops.wm.read_factory_settings(use_empty=True)
data = np.load(os.path.join(OUT, f'{person}.npz'))
Pts, tris, kind = data['Pts'], data['tris'], data['kind']

low_mesh = bpy.data.meshes.new('low')
low_mesh.from_pydata([tuple(v) for v in Pts], [],
                     [tuple(t) for t in tris])
low_mesh.update()
uv = low_mesh.uv_layers.new(name='ffh')
mm = Pts * 1000
for poly in low_mesh.polygons:
    ks = [kind[i] for i in poly.vertices]
    tk = ks[0] if ks[0] == ks[1] or ks[0] == ks[2] else ks[1]
    for loop in poly.loop_indices:
        vi = low_mesh.loops[loop].vertex_index
        uv.data[loop].uv = ffh_uv(int(tk), *mm[vi])
    poly.use_smooth = True
low = bpy.data.objects.new('low', low_mesh)
bpy.context.collection.objects.link(low)

bpy.ops.wm.obj_import(filepath=os.path.join(OUT, f'highpoly-{person}.obj'))
high = bpy.context.selected_objects[0]
high.name = 'high'
for poly in high.data.polygons:
    poly.use_smooth = True
print('low', len(Pts), 'verts', len(tris), 'tris; high',
      len(high.data.vertices), 'verts', len(high.data.polygons), 'tris')

mat = bpy.data.materials.new('bake')
mat.use_nodes = True
low.data.materials.append(mat)
img = bpy.data.images.new('bake-target', 1024, 1024, alpha=False)
node = mat.node_tree.nodes.new('ShaderNodeTexImage')
node.image = img
mat.node_tree.nodes.active = node

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.device = 'CPU'
bake = scene.render.bake
bake.use_selected_to_active = True
bake.cage_extrusion = 0.004
bake.max_ray_distance = 0.012
bake.margin = 4

for obj in bpy.context.view_layer.objects:
    obj.select_set(obj in (low, high))
bpy.context.view_layer.objects.active = low

for bake_type, fname in [('NORMAL', 'blender-normal.png'),
                         ('AO', 'blender-ao.png')]:
    scene.cycles.bake_type = bake_type
    bpy.ops.object.bake(type=bake_type)
    img.filepath_raw = os.path.join(OUT, fname)
    img.file_format = 'PNG'
    img.save()
    print('baked', bake_type, '->', img.filepath_raw)

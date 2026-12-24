# Train-interior asset pipeline (Blender half).
#
# Builds out/train-interior-assets/interior.glb from the Sketchfab
# "Subway Train Interior" FBX (source under out/subway-src/
# train-interior/, extracted by scripts/train-interior-assets.mjs,
# which also prepares the downscaled PBR textures this script reads
# from out/train-interior-assets/tex/manifest.json).
#
# The source car is 1.30M tris in a 12.0 x 4.06 x 3.0 m shell — far
# wider than the game's Dekogon car (15.1 x 2.9 m, floor to roof
# ~2.6 m) and mostly wasted: one ceiling air vent alone is 956k
# tris. So: the vent and the window glass are dropped (the Dekogon
# glazing sits 9 cm outside the interior seals; double glass only
# double-tints the platform), every other part is collapse-decimated
# to a per-part cap, and the shell is remapped into the Dekogon
# envelope (length x1.24, width x0.62, height x0.84) so the
# shell sits inside the Dekogon walls instead of z-fighting them. The result is
# ONE detailed car interior (~30k tris) that subway.js shows only in
# the car the player is boarding/riding, not all eight cars.
#
# Side doors are separated into four named leaves (intDoor_*) so the
# game can slide them with the Dekogon door animation; everything
# else joins into a single multi-material 'interior' mesh.
#
# Run via: node scripts/train-interior-assets.mjs
import bpy, os, json, math
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'out', 'subway-src', 'train-interior')
OUT = os.path.join(ROOT, 'out', 'train-interior-assets')
TEX = os.path.join(OUT, 'tex')
os.makedirs(OUT, exist_ok=True)

def tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)

# ---- materials (manifest prepared by the .mjs half) -----------------
_manifest = {}
_mpath = os.path.join(TEX, 'manifest.json')
if os.path.exists(_mpath):
    _manifest = json.load(open(_mpath))

_made = {}
def material(name):
    if name in _made:
        return _made[name]
    spec = _manifest.get(name, {})
    m = bpy.data.materials.new('TI_' + name)
    _made[name] = m
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = spec.get('roughness', .6)
    bsdf.inputs['Metallic'].default_value = spec.get('metallic', 0)
    if 'color' in spec:
        bsdf.inputs['Base Color'].default_value = (*spec['color'], 1)
    def tex(key, colorspace, link):
        fn = spec.get(key)
        if not fn:
            return
        path = os.path.join(TEX, fn)
        if not os.path.exists(path):
            print('MISSING TEX', path)
            return
        node = m.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(path)
        node.image.colorspace_settings.name = colorspace
        m.node_tree.links.new(node.outputs['Color'], bsdf.inputs[link])
    tex('base', 'sRGB', 'Base Color')
    tex('rough', 'Non-Color', 'Roughness')
    tex('metal', 'Non-Color', 'Metallic')
    tex('emission', 'sRGB', 'Emission Color')
    if spec.get('emissionStrength'):
        bsdf.inputs['Emission Strength'].default_value = \
            spec['emissionStrength']
    return m

# Source material name -> our material. The FBX ships no linked
# textures, only flat colours; the benches/walls PBR atlases in the
# download dress the two big surfaces, the rest is graded flat.
MAT_MAP = {
    'walls': 'walls', 'bench': 'bench', 'floor': 'floor',
    'Bars': 'metal', 'metal': 'metal', 'metal_dark': 'metalDark',
    'rubber': 'rubber', 'lights': 'lights',
    'billboards': 'billboard', 'roof': 'roof', 'divider': 'divider',
    'benchinside': 'benchSide', 'bench_under': 'benchUnder',
}

def assign(obj, fallback='wallsFlat'):
    if not obj.data.materials:
        obj.data.materials.append(material(fallback))
        return
    for slot in obj.material_slots:
        name = slot.material.name if slot.material else fallback
        slot.material = material(MAT_MAP.get(name, fallback))

# ---- helpers ----------------------------------------------------------
def decimate_to(obj, target):
    before = tris(obj)
    if before <= target:
        return
    mod = obj.modifiers.new('dec', 'DECIMATE')
    mod.ratio = target / before
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

def cap_for(name):
    # Per-part triangle caps (see header). Prefix rules, longest first.
    rules = [
        ('Bench_top', 3600), ('Bench_Sides', 1600),
        ('Bench_underneath', 600),
        ('Walls_Main', 2400), ('Back_Wall', 1000),
        ('Lamps_holder', 1600), ('Lights', 900),
        ('Billboards', 1100),
        ('Sweep_1_4', 1200), ('Sweep_1_5', 900),
        ('Sweep_1_2', 600), ('Sweep_1_3', 600),
        ('Sweep_1', 850), ('Sweep_2', 700), ('Sweep_6', 700),
        ('Sweep_7', 700), ('Sweep', 240),
        ('Cylinder', 240),
        ('Hard_Surface_Mesh_153', 220),
        ('Hard_Surface_Mesh_250', 420),
        ('Hard_Surface_Mesh_311', 480),
        ('Hard_Surface_Mesh_197', 160),
        ('Windows_Rubber', 700),
        ('back_door_Rubber', 800), ('back_door_1', 360),
        ('door_holder', 320), ('button', 140),
        ('Cart_divider', 260),
    ]
    for prefix, cap in rules:
        if name.startswith(prefix):
            return cap
    return 900

def join_objects(objects, name):
    objects = [o for o in objects if o]
    if not objects:
        return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    return joined

def bake(obj):
    # Joining keeps the active object's transform (some FBX parts
    # carry scale 0.01 / huge offsets); fold it into the mesh so
    # the envelope remap below works in world coords.
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    return obj

def separate_loose(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return list(bpy.context.selected_objects)

def split_by_y(obj, y):
    # Split a mesh into two by polygon centroid (the side-door mesh
    # is one connected piece per side, both leaves + frame; the
    # leaves must slide apart, so cut at the door centre plane).
    # Polygons crossing the plane go to one leaf whole — the rubber
    # window seals hide the seam.
    src = obj.data
    uv = src.uv_layers.active.data if src.uv_layers else None
    halves = []
    for keep_low in (True, False):
        verts, remap, polys, loops_uv = [], {}, [], []
        for poly in src.polygons:
            cy = sum(src.vertices[i].co.y for i in poly.vertices) / \
                len(poly.vertices)
            if (cy < y) != keep_low:
                continue
            idx = []
            for li in poly.loop_indices:
                vi = src.loops[li].vertex_index
                if vi not in remap:
                    remap[vi] = len(verts)
                    verts.append(src.vertices[vi].co[:])
                idx.append(remap[vi])
                if uv:
                    loops_uv.append(uv[li].uv[:])
            polys.append(idx)
        mesh = bpy.data.meshes.new(obj.name + '_half')
        mesh.from_pydata(verts, [], polys)
        mesh.update()
        for m in src.materials:
            mesh.materials.append(m)
        # Material index per polygon, in source order.
        kept = [p for p in src.polygons
                if (sum(src.vertices[i].co.y for i in p.vertices) /
                    len(p.vertices) < y) == keep_low]
        for poly, sp in zip(mesh.polygons, kept):
            poly.material_index = sp.material_index
            poly.use_smooth = sp.use_smooth
        if uv:
            layer = mesh.uv_layers.new(name='UVMap')
            for i, co in enumerate(loops_uv):
                layer.data[i].uv = co
        half = bpy.data.objects.new(obj.name + '_half', mesh)
        bpy.context.scene.collection.objects.link(half)
        halves.append(half)
    bpy.data.objects.remove(obj, do_unlink=True)
    return halves

def centroid(obj):
    vs = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return sum(vs, Vector()) / max(1, len(vs))

# ---- build ------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
fbx = os.path.join(SRC, 'source', 'Train_FINAL_SKETCHFAB_tex.fbx')
bpy.ops.import_scene.fbx(filepath=fbx)
# Parts are parented to empties carrying the FBX node offsets;
# unparent keeping world transforms before baking/deleting, or
# deleting a parent silently re-bases its children.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')

DROP = {'Air_ventL', 'Glass_window_Door', 'Windows_Glass',
        'glass_backdoor', 'Glass_Main_back_door'}
meshes = []
for o in list(bpy.data.objects):
    if o.type != 'MESH' or o.name in DROP:
        bpy.data.objects.remove(o, do_unlink=True)
        continue
    # Bake the world transform (several parts carry huge FBX node
    # offsets) so decimation and the envelope remap see real coords:
    # x = width (+-2.03), y = length (0..12), z = height (floor 0).
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    # One UV layer, one name, so parts can join.
    while len(o.data.uv_layers) > 1:
        o.data.uv_layers.remove(o.data.uv_layers[-1])
    if o.data.uv_layers:
        o.data.uv_layers[0].name = 'UVMap'
    meshes.append(o)
print(f'imported {len(meshes)} meshes, '
      f'{sum(tris(o) for o in meshes)} tris after drops')

# Side doors: separate the merged door + window-seal meshes into
# loose leaves and regroup by side / leaf so the game can slide
# each leaf along the car. Door centre is y ~= 6.02 in source space.
door_parts = [o for o in meshes
              if o.name in ('Door', 'Rubber_window_door')]
meshes = [o for o in meshes if o not in door_parts]
leaves = {}
for part in door_parts:
    assign(part, 'door')
    pieces = []
    for half in split_by_y(part, 6.02):
        pieces.extend(separate_loose(half))
    for piece in pieces:
        if tris(piece) < 12:  # hinge scraps, not leaves
            bpy.data.objects.remove(piece, do_unlink=True)
            continue
        c = centroid(piece)
        key = (1 if c.x > 0 else -1, 1 if c.y > 6.02 else -1)
        leaves.setdefault(key, []).append(piece)
        decimate_to(piece, 300)
door_objs = []
for (side, leaf), pieces in sorted(leaves.items()):
    name = f"intDoor_{'p' if side > 0 else 'm'}{'p' if leaf > 0 else 'm'}"
    door_objs.append(bake(join_objects(pieces, name)))
print('door leaves:', [(o.name, tris(o)) for o in door_objs])

for o in meshes:
    assign(o)
    decimate_to(o, cap_for(o.name))
    print(f'  part {o.name}: {tris(o)} tris')
interior = bake(join_objects(meshes, 'interior'))
print(f'interior: {tris(interior)} tris, '
      f'doors: {sum(tris(o) for o in door_objs)} tris')

# Remap into the Dekogon envelope: source (width x, length y,
# height z) -> Blender (length, width, height) centred on the car,
# floor at z=0. Length 12 -> 14.88 m, width 4.06 -> 2.52 m,
# height 3.0 -> 2.52 m. Cyclic axis permutation, so winding holds.
REMAP = Matrix((
    (0, 1.24, 0, -6 * 1.24),
    (0.62, 0, 0, 0),
    (0, 0, 0.84, 0),
    (0, 0, 0, 1),
))
for o in [interior, *door_objs]:
    o.data.transform(REMAP)
    o.data.update()

total = sum(tris(o) for o in bpy.data.objects if o.type == 'MESH')
path = os.path.join(OUT, 'interior.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB',
                          export_apply=True, export_yup=True)
print(f'EXPORT interior.glb: {total} tris, '
      f'{os.path.getsize(path) // 1024} KB raw')

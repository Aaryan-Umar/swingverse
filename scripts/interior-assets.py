# Interior slice extraction (Blender half of interior-assets.mjs).
#
#   blender -b --python scripts/interior-assets.py -- <slice>
#
# Each slice is one sourced prop/set-piece cut out of a general
# interior download (browser_downloads/sess-1681983835 files 12-18,
# extracted under out/interior-src/), decimated to its tri cap,
# material-simplified to base-colour only, normalised to floor
# origin / centred footprint, and exported as
# out/interior-assets/parts/<slice>.glb for the Node half to merge,
# texture-compress, meshopt and embed in the lazy chunk.
# Provenance/licences: ASSET-LICENCES.md.
import bpy, os, sys, math
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SRC = os.path.join(ROOT, 'out/interior-src')
OUT = os.path.join(ROOT, 'out/interior-assets/parts')
os.makedirs(OUT, exist_ok=True)

# slice -> (source file, kept object names or 'ALL'/'VINTAGE',
#           {object: tri cap}, uniform scale)
SLICES = {
    # One Blackfriars lobby (file 12): furniture + glass railing
    # arrangement, the lobby shell itself, and one concrete pillar.
    'londonFurniture': (
        '12/source/London, One Blackfriars Skyscraper/SOURCE/'
        'One_Blackfairs_Skyscraper.blend',
        ['Lobby_Furniture', 'Glass_Railing'], {}, 1.0),
    'londonShell': (
        '12/source/London, One Blackfriars Skyscraper/SOURCE/'
        'One_Blackfairs_Skyscraper.blend',
        ['Lobby_Interior_1', 'Lobby_Curtains', 'Lobby_Floor'],
        {'Lobby_Interior_1': 2600}, 1.0),
    'londonPillar': (
        '12/source/London, One Blackfriars Skyscraper/SOURCE/'
        'One_Blackfairs_Skyscraper.blend',
        ['Concrete_Pillar.002'], {}, 1.0),
    # Building Lobby After Hours (file 17): the whole 3.3k-tri
    # lobby, authored in inches.
    'afterHours': ('17/lobby.glb', 'ALL', {}, 0.0254),
    # Library Hall (file 18): one bookcase bay, one arched end
    # wall, one window bay.
    'libraryBay': ('18/[MySimsWorld]LibraryHall.blend',
                   ['prim74.010'], {'prim74.010': 1100}, 1.0),
    'libraryEnd': ('18/[MySimsWorld]LibraryHall.blend',
                   ['prim68.001'], {'prim68.001': 1000}, 1.0),
    'libraryArch': ('18/[MySimsWorld]LibraryHall.blend',
                    ['prim77.011'], {}, 1.0),
    # Vintage living room (file 14): furniture only (shell pieces
    # dropped), joined and collapse-decimated as one lounge set.
    'vintageLounge': ('14/inner/vintage_living_room.blend',
                      'VINTAGE', {'JOINED': 7500}, 1.0),
    # Metro station interior (file 16): dustbin prop, mosaic tile
    # wall panel, hanging sign frame (airport-sign texture NOT
    # shipped - flat material), platform column. The movie/Paris
    # poster planes and the 34k-tri sign lettering are not shipped.
    'metroBin': ('16/source/station.blend', ['Plane.022'], {}, 0.33),
    'metroTile': ('16/source/station.blend', ['Plane.002'], {}, 1.0),
    'metroSign': ('16/source/station.blend',
                  ['Plane.018', 'Cylinder.008'], {}, 0.8),
    'metroColumn': ('16/source/station.blend', ['Cylinder'],
                    {'Cylinder': 420}, 1.0),
}
FLAT = {'metroSign'}  # strip textures entirely


def tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def bbox(objs):
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            for i in range(3):
                mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
    return mn, mx


def simplify_material(mat, flat=False):
    """Rebuild as Principled + base-colour image only (or flat)."""
    if mat is None:
        return
    image = None; base = (0.8, 0.8, 0.8, 1.0); rough = 0.82
    metal = 0.0; alpha = 1.0; emissive = 0.0
    if mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type != 'BSDF_PRINCIPLED':
                continue
            base = tuple(n.inputs['Base Color'].default_value)
            rough = n.inputs['Roughness'].default_value
            metal = min(n.inputs['Metallic'].default_value, 0.35)
            for link in n.inputs['Base Color'].links:
                if link.from_node.type == 'TEX_IMAGE':
                    image = link.from_node.image
            # Emissive is never kept: the packs' emission is a
            # baked map (dropped here) at strength 1 with a white
            # colour, which blows the slice out to flat white.
            # Light-panel materials are re-lit by name below.
        if image is None and not flat:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image and not any(
                        k in n.image.name.lower() for k in
                        ('normal', 'rough', 'metal', '_met', 'opacity',
                         'emmisive', 'emissive', '_ao', 'translucency')):
                    image = n.image; break
    if 'glass' in mat.name.lower():
        alpha = 0.32; rough = 0.12; metal = 0.1
        base = (0.62, 0.74, 0.82, 1.0); image = None
    if 'plexi_on' in mat.name.lower():
        emissive = 1.0
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = base
    bsdf.inputs['Roughness'].default_value = max(0.05, min(1.0, rough))
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Alpha'].default_value = alpha
    if emissive > 0:
        bsdf.inputs['Emission Color'].default_value = (1, 0.95, 0.85, 1)
        bsdf.inputs['Emission Strength'].default_value = min(emissive, 1.2)
    if image is not None and not flat:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = image
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha < 1:
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    if alpha < 1:
        try:
            mat.surface_render_method = 'BLENDED'
        except Exception:
            pass
    if not mat.name.startswith('IA_'):
        mat.name = 'IA_' + mat.name


def decimate(obj, cap):
    # Collapse ratio is over faces, not tris, and bottoms out on
    # dense merged meshes - iterate until under the cap.
    for _ in range(4):
        n = tris(obj)
        if n <= cap:
            return
        mod = obj.modifiers.new('dec', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = max(0.01, cap / n)
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        print(f'  decimated {obj.name}: {n} -> {tris(obj)} (cap {cap})')


def build(name):
    rel, keep, caps, scale = SLICES[name]
    path = os.path.join(SRC, rel)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(path)[1].lower()
    if ext == '.blend':
        bpy.ops.wm.open_mainfile(filepath=path)
    elif ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        raise ValueError(path)

    if keep == 'VINTAGE':
        o = max((x for x in bpy.context.scene.objects if x.type == 'MESH'),
                key=lambda x: len(x.data.polygons))
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.separate(type='LOOSE')
        bpy.ops.object.mode_set(mode='OBJECT')
        objs = []
        for x in list(bpy.context.scene.objects):
            if x.type != 'MESH':
                continue
            mn, mx = bbox([x])
            dim = mx - mn
            # Drop the room shell: floor/ceiling slabs and walls are
            # the pieces spanning most of the 5.7 x 6.2 m room, plus
            # the ceiling plane at z=2.45.
            if dim.x > 4.0 or dim.y > 4.0 or mn.z > 2.3 or max(dim) < 0.25:
                # ^ shell, plus sub-25cm clutter (keys, book spines,
                # chair castors) - 4,100 of the 4,375 loose pieces
                bpy.data.objects.remove(x, do_unlink=True)
            else:
                objs.append(x)
        # Decimate per piece, not joined: one global collapse of
        # 67k tris to 7k shreds the furniture into shards, while
        # per-piece caps keep every sofa/chair/table readable.
        total = sum(tris(x) for x in objs)
        budget = caps['JOINED']
        for x in objs:
            cap = max(20, int(tris(x) * budget / total))
            if tris(x) > cap:
                decimate(x, cap)
        bpy.ops.object.select_all(action='DESELECT')
        for x in objs:
            x.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        objs = [bpy.context.view_layer.objects.active]
        objs[0].name = name
    else:
        objs = [x for x in bpy.context.scene.objects
                if x.type == 'MESH' and (keep == 'ALL' or x.name in keep)]
        # Bake world transforms BEFORE removing parents (the GLB
        # root carries the Y-up rotation; deleting it first would
        # leave the lobby lying on its side).
        for x in objs:
            world = x.matrix_world.copy()
            x.parent = None
            x.matrix_world = world
        for x in list(bpy.context.scene.objects):
            if x not in objs:
                bpy.data.objects.remove(x, do_unlink=True)
        missing = [k for k in (keep if keep != 'ALL' else [])
                   if k not in {o.name for o in objs}]
        if missing:
            raise RuntimeError(f'{name}: objects missing {missing}')
        for x in objs:
            if x.name in caps:
                decimate(x, caps[x.name])

    # Materials, then bake world transforms, normalise footprint
    # centre to origin and floor to z=0, apply uniform scale.
    mats = {m for o in objs for m in o.data.materials if m}
    for m in mats:
        simplify_material(m, flat=name in FLAT)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = world
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    mn, mx = bbox(objs)
    centre = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for o in objs:
        o.location = (o.location - centre) * scale
        o.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mn, mx = bbox(objs)
    total = sum(tris(o) for o in objs)
    print(f'SLICE {name}: {len(objs)} objs, {total} tris, '
          f'dim {(mx - mn).x:.2f} x {(mx - mn).y:.2f} x {(mx - mn).z:.2f}')
    if len(objs) == 1:
        objs[0].name = name
    else:
        for i, o in enumerate(objs):
            o.name = f'{name}.{i}'
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, name + '.glb'),
        export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True)


names = (sys.argv[sys.argv.index('--') + 1:]
         if '--' in sys.argv else []) or list(SLICES)
for n in names:
    build(n)

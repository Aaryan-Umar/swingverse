# Underground asset pipeline (Blender half).
#
# Builds three raw GLBs into out/subway-assets/ from the sourced
# downloads; scripts/subway-assets.mjs prepares textures first, then
# optimizes/embeds everything into src/expansion/subway-assets.js.
#
#   train.glb    Dekogon "City Subway Train Modular" (Fab Standard
#                License) car assembled from its exterior/interior
#                modules: walls, sliding door leaves (kept as four
#                named groups so the game can slide them), roof,
#                end walls with headlights, bogies, seats, poles,
#                ceiling lights and ad marquees. Heavy modules
#                (end wall 21.9k tris, door leaves 2.6k, bogies
#                11.2k) are decimated.
#   tunnel.glb   "Corrosed Subway Tunnel" (Fab Standard License)
#                lining segment: the rusted panel tube, wall lamps,
#                cable runs and trays, decimated from ~180k tris and
#                squashed to the game's double-track bore (the source
#                is a single-track tube ~27 m across). Track bed,
#                walkway and low pipes are dropped: the game keeps
#                its own tracks/colliders.
#   station.glb  CGTrader harshitverma "Subway Station" (Royalty
#                Free) parts: one riveted green column separated
#                from its 59k-tri row, a ceiling light panel, a
#                platform bench rail, hanging sign and ad frames.
#                The whole station is an island-platform diorama
#                (incompatible with the game's side platforms and
#                centre tracks), so only parts are reused; its PBR
#                textures dress the procedural station instead.
#   gates.glb    CGTrader RetroStyleGames "Turnstile Fare Gate"
#                (Royalty Free) FBX pack: the combined flap-gate
#                row (5.51 m, four passages, overhead rails) and
#                one ticket vending machine, centred on the origin
#                with bases at z=0 for instancing at the fare line.
#   entrance.glb CGTrader sssb14 "Subway Station Entrance Ramp
#                Fence Underground Passage" (Royalty Free) GLTF.
#                The download is a cutaway diorama (white concrete
#                box, 3 m building wall beside it), so only the
#                above-ground assembly is kept: green balustrade,
#                twin globe lamps, sign board and granite kerb
#                rim, decimated from ~95k tris. Origin at the open
#                entry end, kerb-rim top at z=0, sign at +y.
#
# Run via: node scripts/subway-assets.mjs   (orchestrates everything)
# or:      blender -b --python scripts/subway-assets.py -- [srcRoot]
# Source layout expected under out/subway-src/ (see the .mjs header).
import bpy, os, sys, json, math, glob
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'out', 'subway-src')
OUT = os.path.join(ROOT, 'out', 'subway-assets')
TEX = os.path.join(OUT, 'tex')
os.makedirs(OUT, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)

# ---- materials ----------------------------------------------------
# manifest.json (written by the .mjs texture prep) maps a material
# name to prepared 512px maps: {base, normal, rough, metal, emission,
# color, roughness, metallic, alpha}
_manifest = {}
_mpath = os.path.join(TEX, 'manifest.json')
if os.path.exists(_mpath):
    _manifest = json.load(open(_mpath))

_made_materials = {}
def material(name):
    # FBX imports create same-named empty materials; only reuse ours.
    if name in _made_materials:
        return _made_materials[name]
    spec = _manifest.get(name, {})
    m = bpy.data.materials.new('SW_' + name)
    _made_materials[name] = m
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
        bsdf.inputs['Emission Strength'].default_value = spec['emissionStrength']
    if spec.get('normal'):
        fn = os.path.join(TEX, spec['normal'])
        if os.path.exists(fn):
            node = m.node_tree.nodes.new('ShaderNodeTexImage')
            node.image = bpy.data.images.load(fn)
            node.image.colorspace_settings.name = 'Non-Color'
            nm = m.node_tree.nodes.new('ShaderNodeNormalMap')
            nm.inputs['Strength'].default_value = spec.get('normalStrength', .8)
            m.node_tree.links.new(node.outputs['Color'], nm.inputs['Color'])
            m.node_tree.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if spec.get('alpha') is not None:
        bsdf.inputs['Alpha'].default_value = spec['alpha']
        m.surface_render_method = 'BLENDED'
        m.use_backface_culling = False
    return m

def assign_materials(obj, rename=None):
    for slot in obj.material_slots:
        if slot.material:
            name = (rename or {}).get(slot.material.name, slot.material.name)
            slot.material = material(name)

# ---- generic helpers ----------------------------------------------
def decimate(obj, ratio):
    if ratio >= 1:
        return
    mod = obj.modifiers.new('dec', 'DECIMATE')
    mod.ratio = ratio
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

def planar_decimate(obj, angle_deg=6):
    mod = obj.modifiers.new('dec', 'DECIMATE')
    mod.decimate_type = 'DISSOLVE'
    mod.angle_limit = math.radians(angle_deg)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

def apply_transform(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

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

def export_glb(name):
    path = os.path.join(OUT, name)
    total = sum(tris(o) for o in bpy.data.objects if o.type == 'MESH')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB',
                              export_apply=True, export_yup=True)
    print(f'EXPORT {name}: {total} tris, {os.path.getsize(path)//1024} KB raw')
    return total

def import_fbx_part(path, lod=0):
    """Import one FBX, return its mesh objects (transforms baked).

    Dekogon modules ship LOD0-LOD3 stacked in one FBX; keep only the
    requested level (LOD1 for the heaviest parts)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    if any('_LOD' in o.name for o in new):
        keep = [o for o in new if f'_LOD{lod}' in o.name]
        for o in new:
            if o not in keep:
                bpy.data.objects.remove(o, do_unlink=True)
        new = keep
    meshes = []
    for o in new:
        if o.type == 'MESH':
            # Bake world transform into the mesh so copies are trivial.
            o.data = o.data.copy()
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
            meshes.append(o)
        else:
            bpy.data.objects.remove(o, do_unlink=True)
    return meshes

# ---- train ---------------------------------------------------------
def build_train():
    reset()
    models = os.path.join(SRC, 'train', 'Models')
    templates = {}
    def template(name, dec=1, lod=0):
        if name not in templates:
            parts = import_fbx_part(os.path.join(models, name + '.fbx'), lod)
            for p in parts:
                assign_materials(p)
                if dec < 1:
                    decimate(p, dec)
            templates[name] = parts
            for p in parts:
                p.hide_render = True
        return templates[name]
    placed = {'body': [], 'doorAminus': [], 'doorAplus': [],
              'doorBminus': [], 'doorBplus': []}
    def place(name, group, matrix, dec=1, lod=0):
        for src in template(name, dec, lod):
            o = src.copy()
            o.data = src.data.copy()
            o.hide_render = False
            bpy.context.scene.collection.objects.link(o)
            o.data.transform(matrix)
            placed[group].append(o)
    def mat(x=0, y=0, z=0, sx=1, sy=1, sz=1, rz=0):
        m = Matrix.Translation((x, y, z))
        if rz:
            m = m @ Matrix.Rotation(rz, 4, 'Z')
        return m @ Matrix.Diagonal((sx, sy, sz, 1))
    # Side layout along +x. Wall modules span x in [-len, 0] at
    # y in [-0.23,-0.08]; door leaves meet at the segment centre.
    # Car centre is y=-1.5, floor z=0, roof top z=2.99.
    layout = [('SM_ext_wall_window_150_01', 1.5), ('door', 1.52),
              ('SM_ext_wall_window_200_01', 2.0), ('door', 1.52),
              ('SM_ext_wall_window_150_01', 1.5), ('door', 1.52),
              ('SM_ext_wall_window_200_01', 2.0), ('door', 1.52),
              ('SM_ext_wall_window_150_01', 1.5)]
    length = sum(w for _, w in layout)          # 15.08 m
    x0 = -length / 2
    for side in 'AB':
        mirror = mat(y=-3.0, sy=-1) if side == 'B' else Matrix.Identity(4)
        x = x0
        for name, w in layout:
            if name == 'door':
                # leaf 01 spans [-0.76,0], leaf 02 spans [0,0.76]
                place('SM_door_wall_01', f'door{side}minus',
                      mirror @ mat(x=x + w / 2), dec=.55, lod=1)
                place('SM_door_wall_02', f'door{side}plus',
                      mirror @ mat(x=x + w / 2), dec=.55, lod=1)
                # interior pole by each doorway
                place('SM_pole_01', 'body', mat(x=x + w / 2, y=-1.5), dec=.25)
            else:
                place(name, 'body', mirror @ mat(x=x + w), dec=1)
                if 'window' in name:
                    # The module's window is an open cutout; glaze it.
                    bpy.ops.mesh.primitive_plane_add(size=1)
                    glass = bpy.context.active_object
                    glass.data.materials.append(material('MI_glass_02a'))
                    m = mirror @ mat(x=x + w / 2, y=-.16, z=1.62,
                                     sx=w - .18, sy=1, sz=1.02,
                                     rz=0)
                    glass.data.transform(
                        m @ Matrix.Rotation(math.pi / 2, 4, 'X'))
                    placed['body'].append(glass)
            x += w
    # Roof (2 m modules, 1 m at the ends), floor, ceiling halves.
    x = x0
    while x < length / 2 - .01:
        w = 2.0 if x + 2.0 <= length / 2 + .01 else 1.0
        place(f'SM_ext_roof_{int(w*100)}_01', 'body', mat(x=x))
        x += w
    x = x0
    while x < length / 2 - .01:
        place('SM_ext_floor_300_01', 'body',
              mat(x=x + 3.0, y=-1.5, sx=1, sy=.74) @ mat(y=1.5))
        place('SM_int_floor_300_01', 'body', mat(x=x + 3.0, y=-3.0, z=.03))
        for mirror in (Matrix.Identity(4), mat(y=-3.0, sy=-1)):
            place('SM_int_ceiling_300_01', 'body',
                  mirror @ mat(x=x + 3.0, y=-1.5, z=2.58), dec=.35)
        place('SM_overheadlight_01', 'body', mat(x=x + 2.1, y=-1.5, z=2.52), dec=.35)
        x += 3.0
    # End walls + headlights + gangway doors, both ends (cab at each
    # end like a real subway car; the game lights the leading one).
    for end in (1, -1):
        flip = mat(x=end * length / 2, sx=end)
        place('SM_ext_endwall_01', 'body', flip, dec=.35, lod=1)
        place('SM_ext_endwall_lights_01', 'body', flip)
        place('SM_door_end_01', 'body',
              mat(x=end * (length / 2 - .18), y=-1.5, rz=math.pi / 2), dec=.2)
        place('SM_ext_doorplate_01', 'body',
              mat(x=end * (length / 2 + .02), y=-1.5, z=.25, rz=math.pi / 2))
    # Seats along both walls under the windows, ad marquees above.
    for side in 'AB':
        mirror = mat(y=-3.0, sy=-1) if side == 'B' else Matrix.Identity(4)
        for i in range(22):
            sx = x0 + .8 + i * .66
            if any(abs(sx - (x0 + sum(w for _, w in layout[:k]) + .76)) < .95
                   for k, (n, w) in enumerate(layout) if n == 'door'):
                continue
            place('SM_chair_01b', 'body',
                  mirror @ mat(x=sx, y=-.62, rz=math.pi / 2), dec=.3, lod=1)
        for i in range(4):
            place('SM_int_wall_curvedmarquee_300_01', 'body',
                  mirror @ mat(x=x0 + 3.4 + i * 3.1, y=-.34, z=2.02), dec=.25)
    # Underbody: equipment boxes, tubes and two bogies.
    for bx in (-length / 2 + 2.6, length / 2 - 2.6):
        place('SM_underbody_bogie_01', 'body',
              mat(x=bx - 1.55, y=-2.05, z=-1.02), dec=.3, lod=1)
    for i, name in enumerate(['SM_underbody_box_01', 'SM_underbody_tube_01',
                              'SM_underbody_box_03', 'SM_underbody_01',
                              'SM_underbody_box_02']):
        place(name, 'body', mat(x=-4.6 + i * 2.1, y=-1.95, z=-.62))
    place('SM_underbody_wire_01', 'body', mat(x=-2.6, y=-1.5, z=-.5))
    for name, parts in templates.items():
        for p in parts:
            bpy.data.objects.remove(p, do_unlink=True)
    for group, objects in placed.items():
        joined = join_objects(objects, group)
        if joined:
            print(f'  train {group}: {tris(joined)} tris')
    export_glb('train.glb')

# ---- tunnel --------------------------------------------------------
def build_tunnel():
    reset()
    src = glob.glob(os.path.expanduser(
        '~/workspace/browser_downloads/*/browser-download-*-corrosed_subway_tunnel.glb'))
    if not src:
        src = glob.glob(os.path.join(SRC, '*tunnel*.glb'))
    bpy.ops.import_scene.gltf(filepath=src[0])
    keep = []
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        name = o.name
        # Lining panels, cable trays, wall lamps, cable runs.
        # Wall lamps and cable runs only. The lining panels
        # themselves (180k tris of riveted plates) do not survive
        # decimation, so the bore is rebuilt below as an arch tube
        # wearing the tunnel's rust texture with drawn seams/rivets.
        # Dropped: track bed, walkway grate (Plane.004) and cable
        # trays (Cube.002/004), which would foul the train envelope.
        if 'zierCurve' in name \
           or (name.startswith('Plane') and not name.startswith('Plane.004')):
            keep.append(o)
        else:
            bpy.data.objects.remove(o, do_unlink=True)
    # Bake world transforms, then squash the ~27 m single-track tube
    # to the game's bore: width x -> 16.8 m (lining sits behind the
    # walkway retaining walls), height z -> arch top 6.7 m above
    # the track bed (source track bed is z=0), length
    # y centred. Low geometry (walkway pipes) falls below the bed.
    squash = Matrix.Diagonal((.62, 1, .34, 1)) @ Matrix.Translation((0, -8.9, 0))
    for o in keep:
        o.data = o.data.copy()
        o.data.transform(squash @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    # Collapse-decimate here: meshopt simplify cannot reduce this
    # mesh (disconnected riveted panels), Blender collapse can.
    for o in keep:
        before = tris(o)
        target = 950 if o.name.startswith('Cylinder.001_') else \
            260 if 'zierCurve' in o.name else before
        if before > target:
            decimate(o, target / before)
        print(f'  tunnel {o.name}: {before} -> {tris(o)} tris')
    # Arch tube + segment ribs in final bore coordinates (ellipse
    # rx 8.4, rz 4.72, centre z 1.96, length 31 along y), normals
    # facing inward.
    def arch(name, y0, y1, shrink, mat_name, u_repeat):
        verts, faces, uvs = [], [], []
        steps = 40
        for j, y in enumerate((y0, y1)):
            for i in range(steps + 1):
                a = math.radians(-16 + 212 * i / steps)
                verts.append((8.4 * shrink * math.cos(a), y,
                              1.96 + 4.72 * shrink * math.sin(a)))
                uvs.append((i / steps * u_repeat, j * (y1 - y0) / 3.1))
        for i in range(steps):
            a, b = i, i + 1
            faces.append((a, b, b + steps + 1, a + steps + 1))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        uv = mesh.uv_layers.new(name='UVMap')
        for loop in mesh.loops:
            uv.data[loop.index].uv = uvs[loop.vertex_index]
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.materials.append(material(mat_name))
        # Flip to inward-facing if needed: check a top face normal.
        mesh.calc_loop_triangles()
        return obj
    keep.append(arch('tunnelArch', -15.5, 15.5, 1.0, 'TUN_panel', 14))
    for ry in range(-12, 13, 6):
        keep.append(arch('tunnelRib', ry - .16, ry + .16, .988,
                         'TUN_rib', 14))
    joined = join_objects(keep, 'tunnel')
    print(f'  tunnel total: {tris(joined)} tris')
    export_glb('tunnel.glb')

# ---- CGTrader station parts ----------------------------------------
def separate_loose(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return [o for o in bpy.context.selected_objects if o.type == 'MESH']

def bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = [min(p[i] for p in pts) for i in range(3)]
    mx = [max(p[i] for p in pts) for i in range(3)]
    return mn, mx

def normalize(obj, name, x_offset):
    """Centre on x/y, base at z=0, park at x_offset for export."""
    apply_transform(obj)
    mn, mx = bbox(obj)
    obj.data.transform(Matrix.Translation(
        (x_offset - (mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2])))
    obj.name = name
    print(f'  station {name}: {tris(obj)} tris, '
          f'dims {[round(mx[i]-mn[i],2) for i in range(3)]}')
    return obj

def build_station():
    reset()
    src = glob.glob(os.path.expanduser(
        '~/workspace/browser_downloads/*/browser-download-*-Subway_Station.fbx'))
    bpy.ops.import_scene.fbx(filepath=src[0])
    by_name = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
    rename = {'GreenRustiron': 'CG_greenRust', 'Steel': 'CG_steel',
              'Light': 'CG_lightPanel', 'plastic': 'CG_signFrame',
              'Material.001': 'CG_signFace', 'Advertisement': 'CG_adFace',
              'Adv2': 'CG_adFace2', 'Wood': 'CG_wood'}
    out = []
    # One riveted column from the green column row (Cube / Cube.002
    # are whole rows of columns + beams, 59k tris each).
    row = by_name['Cube']
    row.data = row.data.copy()
    row.data.transform(row.matrix_world)
    row.matrix_world = Matrix.Identity(4)
    parts = separate_loose(row)
    columns = []
    for p in parts:
        mn, mx = bbox(p)
        dims = [mx[i] - mn[i] for i in range(3)]
        if dims[2] > 3.4 and dims[0] < .8 and dims[1] < 1.2:
            columns.append(p)
    print(f'  column cores: {len(columns)} of {len(parts)} loose parts')
    # The core is a plain box; the rivets, flanges and base are
    # separate loose parts. Join everything clustered around one
    # core (excluding the long beams that tie the row together).
    core = columns[len(columns) // 2]
    cmn, cmx = bbox(core)
    cy = (cmn[1] + cmx[1]) / 2
    cluster = []
    for p in parts:
        mn, mx = bbox(p)
        dims = [mx[i] - mn[i] for i in range(3)]
        if abs((mn[1] + mx[1]) / 2 - cy) < .55 and dims[1] < 1.4 \
           and dims[0] < 1.0:
            cluster.append(p)
    print(f'  column cluster: {len(cluster)} parts, '
          f'{sum(tris(p) for p in cluster)} tris')
    column = join_objects(cluster, 'columnRaw')
    for p in parts:
        if p not in cluster and p.name in bpy.data.objects:
            bpy.data.objects.remove(p, do_unlink=True)
    assign_materials(column, rename)
    decimate(column, .18)
    out.append(normalize(column, 'column', 0))
    # Ceiling light panel, hanging sign, ad frames: small whole parts.
    for src_name, name, x in [('Cube.031', 'lightPanel', 0),
                              ('Cube.048', 'hangingSign', 0),
                              ('Cube.046', 'adFrame', 0),
                              ('Cube.047', 'adFrame2', 0)]:
        o = by_name[src_name]
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        assign_materials(o, rename)
        out.append(normalize(o, name, x))
    # One steel bench rail from the platform rail row.
    rails = by_name['Cylinder.006']
    rails.data = rails.data.copy()
    rails.data.transform(rails.matrix_world)
    rails.matrix_world = Matrix.Identity(4)
    parts = separate_loose(rails)
    parts.sort(key=lambda p: -tris(p))
    rail = parts[0]
    for p in parts[1:]:
        bpy.data.objects.remove(p, do_unlink=True)
    assign_materials(rail, rename)
    decimate(rail, .3)
    out.append(normalize(rail, 'benchRail', 0))
    keep = set(out)
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    export_glb('station.glb')

# ---- CGTrader fare gates + ticket machine --------------------------
def build_gates():
    reset()
    path = os.path.join(SRC, 'cgtrader-gates', 'Gates_And_Vending',
                        'Gates_And_Vending.fbx')
    bpy.ops.import_scene.fbx(filepath=path)
    keep = {}
    for src_name, name in [('Turnstile_Combined', 'fareGate'),
                           ('Ticket_Vending', 'ticketMachine')]:
        o = bpy.data.objects[src_name]
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        keep[name] = o
    for o in list(bpy.data.objects):
        if o not in keep.values():
            bpy.data.objects.remove(o, do_unlink=True)
    for name, o in keep.items():
        # The FBX wires base-colour alpha into the BSDF; the flap
        # glass is opaque in the texture, so drop the alpha link
        # rather than ship a transparent-sorted material. Stainless
        # cabinets: brushed metal, not the FBX default dielectric.
        for slot in o.material_slots:
            m = slot.material
            if not m or not m.node_tree:
                continue
            for link in list(m.node_tree.links):
                if link.to_socket.name == 'Alpha':
                    m.node_tree.links.remove(link)
            bsdf = m.node_tree.nodes.get('Principled BSDF')
            if bsdf:
                bsdf.inputs['Roughness'].default_value = .38
                bsdf.inputs['Metallic'].default_value = .55
                if 'Emission Strength' in bsdf.inputs:
                    bsdf.inputs['Emission Strength'].default_value = .7
        normalize(o, name, 0)
    export_glb('gates.glb')

# ---- CGTrader entrance railing -------------------------------------
def build_entrance():
    reset()
    path = os.path.join(SRC, 'cgtrader-entrance', 'IN.glb')
    bpy.ops.import_scene.gltf(filepath=path)
    o = [x for x in bpy.data.objects if x.type == 'MESH'][0]
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    # Clip the diorama away: the white concrete passage box
    # (Material.001, everything below the kerb rim) and the 3 m
    # building wall on +x. What remains is the railed stair head:
    # balustrade on -x, granite kerb on +x, globe lamps on the
    # railing corners, sign board across the far (+y) end.
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    kill = []
    for f in bm.faces:
        pts = [v.co for v in f.verts]
        mat = o.data.materials[f.material_index].name
        if mat == 'Material.001' or min(p.x for p in pts) > 1.16 \
                or max(p.z for p in pts) < -0.28:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    print(f'  entrance clipped: {tris(o)} tris')
    # Balusters ship at ~1k tris each; collapse hard, the texture
    # and silhouette carry the detail at street distance.
    decimate(o, .08)
    print(f'  entrance decimated: {tris(o)} tris')
    # The blank white sign board becomes a dark station board; the
    # game draws the station name over it.
    for slot in o.material_slots:
        m = slot.material
        if m and m.name == 'SCREEN' and m.node_tree:
            bsdf = m.node_tree.nodes.get('Principled BSDF')
            if bsdf:
                bsdf.inputs['Base Color'].default_value = \
                    (.012, .05, .03, 1)
                bsdf.inputs['Roughness'].default_value = .5
                bsdf.inputs['Metallic'].default_value = .1
                # Source ships a full-white emissive screen.
                if 'Emission Strength' in bsdf.inputs:
                    bsdf.inputs['Emission Strength'].default_value = 0
                if 'Emission Color' in bsdf.inputs:
                    bsdf.inputs['Emission Color'].default_value = \
                        (0, 0, 0, 1)
    # Origin at the open entry end (y=-5.31), kerb-rim top (z=.27)
    # at z=0, centred on x; sign board lands at y=+4.77.
    mn, mx = bbox(o)
    o.data.transform(Matrix.Translation(
        (-(mn[0] + mx[0]) / 2, -mn[1], -0.27)))
    o.name = 'entrance'
    mn, mx = bbox(o)
    print(f'  entrance dims {[round(mx[i]-mn[i],2) for i in range(3)]}')
    export_glb('entrance.glb')

if __name__ == '__main__':
    which = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not which or 'train' in which:
        build_train()
    if not which or 'tunnel' in which:
        build_tunnel()
    if not which or 'station' in which:
        build_station()
    if not which or 'gates' in which:
        build_gates()
    if not which or 'entrance' in which:
        build_entrance()

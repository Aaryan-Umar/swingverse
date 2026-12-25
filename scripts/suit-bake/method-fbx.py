#!/usr/bin/env python3
"""Method FBX: actual FBX import (No Way Home / Miles) retargeted to FFH.

  python3 scripts/suit-bake/method-fbx.py [--variant V] [--model nwh|miles]
          [--people a,b] [--render TAG] [--force-extract]

Diagnosis of the rejected naive import (see out/methods/fbx/DESIGN.md):
neither supplied model IS the Far From Home suit. No Way Home is the
red/blue classic suit split into colour shells (red body/head, blue
torso-side + leg panels, black underbody, separate white lens and black
eyeline meshes) on a Mixamo rig, 1.807 m, arms down, torso depth centre
~60 mm behind the game rig's, glossy (roughness .46-.74, flat blue).
Miles is a black/red suit at ~6.48 units, Rigify DEF+control duplicate
weights (up to 12/vert), WGT widget meshes + ground plane included,
embedded textures missing (0x0), very slim teen proportions, huge
lenses. Importing either verbatim gives the wrong suit, wrong pose,
wrong joint alignment and plastic shading.

Proper import here:
 1. Blender headless imports the FBX, keeps only the suit meshes
    (Miles: drops WGT-*/Plane, DEF- bones only), decimates each shell
    (collapse, weights/UV preserved) to game density (~11-12k verts).
 2. Retarget onto the game bind pose by skin-weight-blended per-bone
    affine maps (person.py bone_matrix), with ONE shared anatomical
    torso transform (hips->neck, method A's lesson: per-bone spine
    mapping kills the neck) and a lens-anchored head similarity.
    Limb girth is tuned leaner than the source sculpt.
 3. Repaint anatomically in bind space to the FFH reference (red front
    torso/mask/boots/deltoid/forearm band/red fingers, BLACK back with
    red yoke + white spider + red waist band, black arms/legs, grey
    side insets), modulated per-vertex by the source texture's own
    luminance detail (its webbing grooves survive the repaint).
    Lens/eyeline geometry keeps its white/black material tag.
 4. Output matches suit-data format: <person>.npz Pts/N/tris/JI/JW/kind
    (35 torso 36 arm 37 leg 38 glove 39 boot 40 mask, metres, +x left,
    +y up, +z front) plus UV/mat/detail extras, and atlas-albedo.png /
    atlas-normal.png splatted in the shader's ffhUV chart layout.
    Encoded .bin size is computed (not written to src/) for the report.

Fan-IP flag: geometry/textures derive from user-supplied fan models of
a Marvel character; not for public redistribution as-is.
"""
import argparse, io, json, os, struct, subprocess, sys, zlib
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import person as P

PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
OUT = os.path.join(ROOT, 'out/methods/fbx')
BLENDER = os.path.expanduser('~/workspace/tools/bin/blender')

# Canonical bones shared by the Blender extractor and the retargeter.
CANON = ['hips', 'spine', 'spine1', 'spine2', 'neck', 'head']
for s in 'lr':
    CANON += [f'shoulder_{s}', f'upperarm_{s}', f'forearm_{s}', f'hand_{s}']
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        CANON += [f'{f}0{k}_{s}' for k in '123']
    CANON += [f'upleg_{s}', f'leg_{s}', f'foot_{s}', f'toe_{s}']
# Canonical -> game rig bone.
GAME = {'hips': 'hip', 'spine': 'spine_01', 'spine1': 'spine_02',
        'spine2': 'spine_03', 'neck': 'neck', 'head': 'head'}
for s in 'lr':
    GAME.update({f'shoulder_{s}': f'shoulder_{s}',
                 f'upperarm_{s}': f'upperarm_{s}',
                 f'forearm_{s}': f'lowerarm_{s}', f'hand_{s}': f'hand_{s}',
                 f'upleg_{s}': f'upperleg_{s}', f'leg_{s}': f'lowerleg_{s}',
                 f'foot_{s}': f'foot_{s}', f'toe_{s}': f'ball_{s}'})
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for k in '123':
            GAME[f'{f}0{k}_{s}'] = f'{f}_0{k}_{s}'

MODELS = {
    'nwh': os.path.join(ROOT, 'out/suit-src/Spider-Man No Way Home- '
                        'Visiion/Spider-Man.fbx'),
    'miles': os.path.join(ROOT, 'out/suit-src/miles/miles-blender-'
                          'cycles-2.90-with-rig/miles-blender-cycles-'
                          '2.90-with-rig/source/spmiles.fbx'),
}
# mat tag -> albedo texture (relative to ROOT) for detail sampling
MAT_TEX = {0: 'out/suit-src/textures/Material.009_baseColor.png',
           1: 'out/suit-src/textures/Material.010_baseColor.png',
           2: 'out/suit-src/textures/Material.003_baseColor Fixed.png',
           3: 'out/suit-src/textures/Material.002_baseColor.png',
           7: 'out/suit-src/miles/textures/mat0_c.jpeg'}

VARIANTS = {
    # iter1: retarget only, source colours (diagnosis render)
    'iter1': dict(repaint=False, torso_girth=(1.0, 1.0), limb_girth=1.0,
                  leg_girth=1.0, zshift=0.0, head_scale=1.0, head_dy=0.0,
                  head_dz=0.0, neck_lift=0.0),
    # iter2: FFH repaint + depth-centre shift + leaner limbs
    'iter2': dict(repaint=True, torso_girth=(0.99, 0.96), limb_girth=0.94,
                  leg_girth=0.95, zshift=0.012, head_scale=0.99,
                  head_dy=0.006, head_dz=0.010, neck_lift=0.0),
    # iter3: head/neck sizing to reference + waist taper via torso girth
    'iter3': dict(repaint=True, torso_girth=(0.965, 0.93), limb_girth=0.93,
                  leg_girth=0.94, zshift=0.014, head_scale=0.985,
                  head_dy=0.012, head_dz=0.010, neck_lift=0.0),
}
VARIANTS['final'] = dict(VARIANTS['iter3'])

# Per-person build: (torso x, limb girth, leg girth) multipliers.
# Peter adult-broader, Spidermiles teen-leaner; others scaled from
# method A chest/waist/hip widths relative to spidermiles.
PERSON_BUILD = {
    'spidermiles': (0.985, 0.97, 0.985),
    'peter': (1.025, 1.02, 1.01),
    'rook': (0.985, 1.0, 1.03),
    'tam': (1.005, 0.99, 1.0),
    'nia': (1.02, 0.96, 1.06),
    'kai': (1.03, 1.01, 1.0),
}

EXTRACT = r'''
import bpy, sys, os, re
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
model, fbx, out = argv
CANON = __CANON__
cidx = {c: i for i, c in enumerate(CANON)}

def canon_nwh(name):
    n = re.sub(r'_\d+$', '', name.replace('mixamorig:', ''))
    base = {'Hips':'hips','Spine':'spine','Spine1':'spine1',
            'Spine2':'spine2','Neck':'neck','Head':'head'}
    if n in base: return base[n]
    m = re.match(r'(Left|Right)(.+)', n)
    if not m: return None
    s = 'l' if m.group(1) == 'Left' else 'r'; rest = m.group(2)
    simple = {'Shoulder':'shoulder','Arm':'upperarm','ForeArm':'forearm',
              'Hand':'hand','UpLeg':'upleg','Leg':'leg','Foot':'foot',
              'ToeBase':'toe'}
    if rest in simple: return simple[rest] + '_' + s
    m2 = re.match(r'Hand(Thumb|Index|Middle|Ring|Pinky)(\d)', rest)
    if m2:
        k = min(3, int(m2.group(2)))
        return '%s0%d_%s' % (m2.group(1).lower(), k, s)
    return None

def canon_miles(name):
    if not name.startswith('DEF-'): return None
    n = name[4:]
    base = {'spine':'hips','spine.001':'spine','spine.002':'spine',
            'spine.003':'spine1','spine.004':'spine2','spine.005':'neck',
            'head':'head'}
    if n in base: return base[n]
    m = re.match(r'(.+)\.([LR])(\.001)?$', n)
    if not m: return None
    s = m.group(2).lower(); rest = m.group(1)
    simple = {'shoulder':'shoulder','upper_arm':'upperarm',
              'forearm':'forearm','hand':'hand','thigh':'upleg',
              'shin':'leg','foot':'foot','toe':'toe','heel.02':'foot'}
    if rest in simple: return simple[rest] + '_' + s
    m2 = re.match(r'(?:f_)?(thumb|index|middle|ring|pinky)\.0(\d)', rest)
    if m2: return '%s0%s_%s' % (m2.group(1), m2.group(2), s)
    return None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
# Decimation ratios per object (collapse; keeps weights + UV).
if model == 'nwh':
    keep = {'Object_9': (0.155, 0), 'Object_7': (0.30, 1),
            'Object_13': (0.30, 2), 'Object_15': (0.30, 3),
            'Object_11': (0.15, 4), 'Object_18': (0.55, 5),
            'Object_17': (0.20, 6), 'Object_19': (0.20, 6)}
else:
    keep = {}
    for o in bpy.context.scene.objects:
        if o.name.startswith('mesh7'): keep[o.name] = (1.0, 7)
        if o.name.startswith('mesh0'): keep[o.name] = (0.6, 5)

# Canonical joint head/tail in game axes (x, z_bl, -y_bl).
def game(v): return (v.x, v.z, -v.y)
heads = {}; tails = {}
for o in bpy.context.scene.objects:
    if o.type != 'ARMATURE': continue
    for b in o.data.bones:
        c = canon_nwh(b.name) if model == 'nwh' else canon_miles(b.name)
        if c and c not in heads:
            heads[c] = game(o.matrix_world @ b.head_local)
            tails[c] = game(o.matrix_world @ b.tail_local)

Pts, tris, UV, mat, W = [], [], [], [], []
for o in bpy.context.scene.objects:
    if o.type != 'MESH' or o.name not in keep: continue
    ratio, tag = keep[o.name]
    if ratio < 1.0:
        # Drop the armature modifier first: evaluated verts otherwise
        # come out pose-deformed in armature space (Miles' lens mesh
        # landed metres from the head). Rest-pose local verts +
        # matrix_world is the bind geometry we want.
        for mod in list(o.modifiers):
            if mod.type == 'ARMATURE':
                o.modifiers.remove(mod)
        mod = o.modifiers.new('dec', 'DECIMATE'); mod.ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    else:
        me = o.data
    xform = lambda v: o.matrix_world @ v
    me.calc_loop_triangles()
    base = len(Pts)
    uv_layer = me.uv_layers.active
    uv_acc = np.zeros((len(me.vertices), 2)); uv_cnt = np.zeros(len(me.vertices))
    if uv_layer:
        for loop in me.loops:
            uv_acc[loop.vertex_index] += uv_layer.data[loop.index].uv
            uv_cnt[loop.vertex_index] += 1
    uv_cnt[uv_cnt == 0] = 1
    gname = [g.name for g in o.vertex_groups]
    for v in me.vertices:
        Pts.append(game(xform(v.co)))
        w = np.zeros(len(CANON))
        for g in v.groups:
            c = canon_nwh(gname[g.group]) if model == 'nwh' \
                else canon_miles(gname[g.group])
            if c: w[cidx[c]] += g.weight
        W.append(w); mat.append(tag)
    UV.extend((uv_acc / uv_cnt[:, None]).tolist())
    for t in me.loop_triangles:
        tris.append([base + i for i in t.vertices])
    print('EXTRACT', o.name, 'tag', tag, 'verts', len(me.vertices),
          'tris', len(me.loop_triangles))
Pts = np.array(Pts); tris = np.array(tris); UV = np.array(UV)
mat = np.array(mat); W = np.array(W)
used = np.unique(tris); remap = -np.ones(len(Pts), int)
remap[used] = np.arange(len(used))
Pts, UV, mat, W, tris = Pts[used], UV[used], mat[used], W[used], remap[tris]
s = W.sum(1, keepdims=True)
W[s[:, 0] == 0, cidx['hips']] = 1.0; s = W.sum(1, keepdims=True)
np.savez_compressed(out, Pts=Pts.astype(np.float32),
    tris=tris.astype(np.int32), UV=UV.astype(np.float32),
    mat=mat.astype(np.uint8), W=(W / s).astype(np.float32),
    canon=np.array(CANON),
    heads=np.array([heads.get(c, (0, 0, 0)) for c in CANON], np.float32),
    tails=np.array([tails.get(c, (0, 0, 0)) for c in CANON], np.float32))
print('EXTRACT total', len(Pts), 'verts', len(tris), 'tris ->', out)
'''


def extract(model, force=False):
    raw = os.path.join(OUT, f'raw-{model}.npz')
    if os.path.exists(raw) and not force:
        return raw
    os.makedirs(OUT, exist_ok=True)
    script = '/tmp/method-fbx-extract.py'
    with open(script, 'w') as f:
        f.write(EXTRACT.replace('__CANON__', repr(CANON)))
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '-noaudio',
                        '--python', script, '--', model, MODELS[model],
                        raw], capture_output=True, text=True)
    print('\n'.join(l for l in r.stdout.splitlines()
                    if 'EXTRACT' in l or 'Error' in l))
    if r.returncode or not os.path.exists(raw):
        print(r.stdout[-3000:], r.stderr[-3000:])
        raise SystemExit('blender extract failed')
    return raw


def normals(Pts, tris):
    N = np.zeros_like(Pts)
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(N, tris[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def detail_of(raw):
    """Per-vertex luminance detail from the source albedo (webbing)."""
    UV, mat = raw['UV'], raw['mat']
    det = np.ones(len(UV), np.float32)
    for tag, rel in MAT_TEX.items():
        sel = mat == tag
        if not sel.any():
            continue
        img = np.asarray(Image.open(os.path.join(ROOT, rel))
                         .convert('RGB'), float)
        h, w = img.shape[:2]
        u = np.clip(UV[sel, 0] % 1.0, 0, 0.999)
        v = np.clip(UV[sel, 1] % 1.0, 0.001, 0.999)
        px = img[((1 - v) * h).astype(int), (u * w).astype(int)]
        lum = px @ [0.3, 0.55, 0.15]
        # Normalise by the material's median so flat panels stay 1.0
        # and webbing grooves / shading detail modulate around it.
        med = np.median(lum[lum > 8]) if (lum > 8).any() else 1
        det[sel] = 1 + (np.clip(lum / max(med, 1), 0.4, 1.3) - 1) * 0.30
    return det


def build(raw, rig, names, par, person):
    Pts, tris, W, mat = raw['Pts'].astype(float), raw['tris'], \
        raw['W'].astype(float), raw['mat']
    heads = {c: raw['heads'][i].astype(float) for i, c in enumerate(CANON)}
    tails = {c: raw['tails'][i].astype(float) for i, c in enumerate(CANON)}
    # Non-metre source units (Miles ~6.48 tall): normalise to metres
    # first, or absolute girth/head scales explode.
    src_h = Pts[:, 1].max() - Pts[:, 1].min()
    if src_h > 2.5:
        unit = 1.736 / src_h
        Pts = Pts * unit
        heads = {c: v * unit for c, v in heads.items()}
        tails = {c: v * unit for c, v in tails.items()}
    build_x, build_limb, build_leg = PERSON_BUILD[person]

    # Shared anatomical torso transform: source hips->neck onto rig
    # hip->neck, one vertical scale, girth across, depth-centre shift.
    src_a, src_b = heads['hips'], heads['neck']
    dst_a, dst_b = rig['hip'], rig['neck']
    sy = (dst_b[1] - dst_a[1]) / (src_b[1] - src_a[1])
    gx = par['torso_girth'][0] * build_x
    gz = par['torso_girth'][1]
    torso_M = np.eye(4)
    torso_M[:3, :3] = np.diag([gx, sy, gz])
    torso_M[:3, 3] = dst_a - torso_M[:3, :3] @ src_a
    torso_M[2, 3] += par['zshift']

    # Head similarity anchored on the lens centroid -> rig eye midpoint.
    lens = Pts[mat == 5]
    src_eye = lens.mean(0) if len(lens) else heads['head']
    dst_eye = (rig['eye_l'] + rig['eye_r']) / 2 + \
        np.array([0, par['head_dy'], par['head_dz']])
    head_M = P.similarity(src_eye, dst_eye,
                          (np.array([1., 0, 0]), np.array([0, 1., 0])),
                          (np.array([1., 0, 0]), np.array([0, 1., 0])),
                          par['head_scale'])

    Ms = []
    for c in CANON:
        if c in ('hips', 'spine', 'spine1', 'spine2', 'neck',
                 'shoulder_l', 'shoulder_r'):
            Ms.append(torso_M.copy()); continue
        if c == 'head':
            Ms.append(head_M); continue
        rb = GAME[c]
        h = rig[rb]
        t = rig[P.TAIL[rb]] if rb in P.TAIL else h + (tails[c] - heads[c])
        # Source tail: next joint head where the chain is known, else
        # the bone tail (fingers/toe).
        girth = par['limb_girth'] * build_limb
        if c.startswith(('upleg', 'leg')):
            girth = par['leg_girth'] * build_leg
        if c.startswith(('hand', 'thumb', 'index', 'middle', 'ring',
                         'pinky', 'foot', 'toe')):
            girth = 1.0
        sec = None
        if c.startswith(('hand', 'thumb', 'index', 'middle', 'ring',
                         'pinky')):
            s = c[-1]
            sec = (heads[f'index01_{s}'] - heads[f'pinky01_{s}'],
                   rig[f'index_01_{s}'] - rig[f'pinky_01_{s}'])
        Ms.append(P.bone_matrix(heads[c], tails[c], h, t,
                                *(sec or (None, None)), girth=girth))
    Ms = np.array(Ms)
    out = np.einsum('vb,bij,vj->vi', W, Ms,
                    np.c_[Pts, np.ones(len(Pts))])[:, :3]
    out[:, 1] = np.maximum(out[:, 1], 0.002)

    dominant = np.array([CANON[k] for k in np.argmax(W, 1)])
    kind = np.full(len(out), TORSO, np.uint8)
    for i, d in enumerate(dominant):
        if d in ('head', 'neck'):
            kind[i] = MASK
        elif d.startswith(('hand', 'thumb', 'index', 'middle', 'ring',
                           'pinky')):
            kind[i] = GLOVE
        elif d.startswith(('shoulder', 'upperarm', 'forearm')):
            kind[i] = ARM
        elif d.startswith(('foot', 'toe')) or \
                (d.startswith(('upleg', 'leg')) and out[i, 1] < 0.272):
            kind[i] = BOOT
        elif d.startswith(('upleg', 'leg')):
            kind[i] = LEG
    kind[np.isin(mat, [5, 6])] = MASK

    # Skinning weights onto game joints, smoothed over edges.
    rig_index = {n: i for i, n in enumerate(names)}
    Wg = np.zeros((len(out), len(names)))
    for k, c in enumerate(CANON):
        Wg[:, rig_index[GAME[c]]] += W[:, k]
    for _ in range(2):
        acc = np.zeros_like(Wg); cnt = np.zeros(len(out))
        edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]],
                           tris[:, [2, 0]]])
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], Wg[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        Wg = 0.65 * Wg + 0.35 * acc / np.maximum(cnt, 1)[:, None]
        Wg /= Wg.sum(1, keepdims=True)
    order = np.argsort(-Wg, 1)[:, :4]
    JW = np.take_along_axis(Wg, order, 1)
    JW /= JW.sum(1, keepdims=True)
    return (out.astype(np.float32), normals(out, tris).astype(np.float32),
            tris.astype(np.int32), order.astype(np.uint8),
            JW.astype(np.float32), kind)


def measure(Pts, kind):
    mm = Pts * 1000
    out = {'height': round(float(mm[:, 1].max() - mm[:, 1].min())),
           'y_min': round(float(mm[:, 1].min())),
           'y_max': round(float(mm[:, 1].max()))}

    def width(y, kinds=None, xmax=1e9, dy=25):
        sel = np.abs(mm[:, 1] - y) < dy
        if kinds is not None:
            sel &= np.isin(kind, kinds)
        sel &= np.abs(mm[:, 0]) < xmax
        if sel.sum() < 3:
            return None
        return {'w': round(float(mm[sel, 0].max() - mm[sel, 0].min())),
                'z': [round(float(mm[sel, 2].min())),
                      round(float(mm[sel, 2].max()))],
                'depth': round(float(mm[sel, 2].max() -
                                     mm[sel, 2].min()))}
    out['head_y1620'] = width(1620, [MASK])
    out['neck_y1475'] = width(1475, [MASK, TORSO], xmax=95, dy=10)
    out['neck_y1450'] = width(1450, [MASK, TORSO], xmax=110)
    out['traps_y1420'] = width(1420, [MASK, TORSO, ARM])
    out['shoulders_y1389'] = width(1389, [TORSO, ARM, MASK])
    out['chest_y1300'] = width(1300, [TORSO], xmax=260)
    out['chest_y1250'] = width(1250, [TORSO], xmax=260)
    out['waist_y1100'] = width(1100, [TORSO], xmax=260)
    out['hips_y960'] = width(960, [TORSO, LEG], xmax=260)
    out['thigh_y750'] = width(750, [LEG])
    out['boot_top_y260'] = width(260, [BOOT, LEG])
    sel = (np.abs(mm[:, 0]) > 75) & (np.abs(mm[:, 0]) < 105) & \
        (mm[:, 1] < 1520) & np.isin(kind, [MASK, TORSO])
    out['trap_line_y_at_x90'] = round(float(mm[sel, 1].max())) \
        if sel.any() else None
    sel = (kind == MASK) & (np.abs(mm[:, 0]) < 25) & (mm[:, 2] > 20) & \
        (mm[:, 1] > 1450) & (mm[:, 1] < 1560)
    out['jaw_front_y'] = round(float(mm[sel, 1].min())) if sel.any() \
        else None
    if out['trap_line_y_at_x90'] and out['jaw_front_y']:
        out['visible_neck_mm'] = out['jaw_front_y'] - \
            out['trap_line_y_at_x90']
    return out


# --- FFH panel paint (bind mm), following the turnaround reference ---
RED = np.array([176., 28, 34]); DARKRED = np.array([104., 14, 20])
BLACK = np.array([26., 27, 33]); GREY = np.array([44., 47, 55])
WHITE = np.array([242., 246, 252]); SILVER = np.array([168., 172, 180])


def interp(v, pts):
    return np.interp(v, [p[0] for p in pts], [p[1] for p in pts])


def seg_dist(x, y, a, b):
    ax, ay = a; bx, by = b
    t = np.clip(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
                ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1)
    return np.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)))


def panel(x, y, z, kind, mat, detail, repaint=True):
    ax = np.abs(x)
    if not repaint:
        col = np.tile(BLACK, (len(x), 1))
        col[np.isin(mat, [0, 1])] = RED
        col[np.isin(mat, [2, 3])] = [30., 95, 150]
        col[mat == 7] = [30., 30, 36]
        col[mat == 5] = WHITE
        return col * detail[:, None]
    col = np.tile(BLACK, (len(x), 1))
    rib = (np.mod(y, 5) < 0.9) & np.isin(kind, [35, 36, 37, 38])
    col[rib] += 3.5
    hw_f = interp(y, [(900, 138), (1000, 132), (1100, 110), (1200, 114),
                      (1300, 130), (1380, 148), (1450, 162), (1550, 118)])
    hem_f = 962 + 52 * (ax / 140) ** 2
    front_red = np.isin(kind, [35, 37]) & (z > 22) & (ax < hw_f) & \
        (y > hem_f) & (y > 955)
    # Back per turnaround: red yoke over traps/shoulders only, black
    # back below, red waist band. (Shader ffhPanel paints the whole
    # back red; the atlas path carries this corrected design.)
    yoke = (kind == 35) & (z < -10) & \
        (y > 1362 - 0.38 * np.maximum(0, ax - 55)) & (ax < 220)
    top_red = np.isin(kind, [35, 36, 40]) & (ax < 205) & \
        (y > 1422 - 0.26 * np.maximum(0, ax - 55)) & (y < 1560)
    side_grey = (kind == 35) & (z > 0) & (ax >= hw_f) & \
        (ax < hw_f + 58) & (y > 1040) & (y < 1390)
    col[side_grey] = GREY
    waist_band = np.isin(kind, [35, 37]) & (y > 1000) & (y < 1034) & \
        ((z < -20) | (ax > 128))
    s = interp(ax, [(120, -40), (158, 0), (329, 242), (513, 528),
                    (620, 640)])
    axis_y = interp(ax, [(158, 1389), (329, 1218), (513, 1035)])
    deltoid = (kind == 36) & (s < 98) & (y > axis_y + 10)
    band = (kind == 36) & (s > 318) & (s < 362)
    red = front_red | yoke | top_red | deltoid | band | waist_band
    red |= (kind == 40) | (kind == 39)
    red |= (kind == 38) & ((ax > 548) | ((z > 205) & (ax > 455)))
    col[red] = RED
    col[band & (s > 336) & (s < 345)] = BLACK
    col[waist_band & (y > 1012) & (y < 1022) & (z < -20)] = RED
    col[(kind == 38) & (s > 488) & (s < 522)] = GREY      # shooter band
    col[(kind == 38) & (s > 502) & (s < 512)] = RED
    # Boot by height, not kind boundary (dominant-bone edge is jagged):
    col[(kind == 39) & (y >= 264)] = BLACK
    boot_zone = np.isin(kind, [37, 39]) & (y < 280)
    col[boot_zone & (y >= 264)] = BLACK                    # cuff trim
    col[boot_zone & (y < 264)] = RED
    col[boot_zone & (y < 16)] = BLACK * 0.6                # sole
    # Emblems: small dark chest spider, large white back spider.
    for (front, cy, brx, bry, legx) in ((True, 1336, 11, 17, 31),
                                        (False, 1285, 24, 38, 70)):
        sel = (kind == 35) & ((z > 60) if front else (z < -60))
        if not sel.any():
            continue
        body = sel & ((x / brx) ** 2 + ((y - cy) / bry) ** 2 < 1)
        head = sel & (np.hypot(x, y - (cy + bry + 9)) < brx * 0.62)
        legs = np.zeros(len(x), bool); outline = np.zeros(len(x), bool)
        for sgn in (1, -1):
            for a, b in (((0.55, 0.8), (1.0, 1.9)),
                         ((0.7, 0.25), (1.05, 0.8)),
                         ((0.7, -0.4), (1.05, -1.0)),
                         ((0.55, -1.05), (0.85, -2.35))):
                d = seg_dist(x, y,
                             (sgn * a[0] * legx * 0.62, cy + a[1] * bry),
                             (sgn * legx, cy + b[1] * bry))
                legs |= sel & (d < 3.0)
                outline |= sel & (d < 3.9)
        if front:
            col[outline & ~legs & ~body] = SILVER
            col[body | head | legs] = np.array([16., 16, 20])
        else:
            col[body | head | legs] = WHITE
    col = col * np.clip(detail, 0.5, 1.2)[:, None]
    col[mat == 5] = WHITE       # imported lens geometry
    col[mat == 6] = [10., 10, 14]  # imported eyeline geometry
    return col


def ffh_uv(Pts, kind):
    """Shader ffhUV() chart addressing from bind metres."""
    mm = Pts * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    k = np.where(kind >= 35, kind - 6, kind)
    uv = np.zeros((len(mm), 2))
    arc = np.arctan2(x, z) * 185
    sel = k == 29
    b = np.mod(arc - 290 + 581, 1162) - 581
    uv[sel] = np.c_[(b[sel] + 581) / 1162,
                    1 - (1520 - y[sel]) / 690 * 0.390625]
    sel = k == 31
    side = (x >= 0).astype(float); cx = np.where(x < 0, -92, 92)
    ang = np.arctan2(x - cx, z)
    uv[sel] = np.c_[(side[sel] * 256 + (ang[sel] + np.pi) / (2 * np.pi)
                     * 256) / 1024,
                    1 - (400 + (980 - y[sel]) / 860 * 400) / 1024]
    sel = k == 30
    ax = np.clip(np.abs(x), 130, 650)
    axis_y = np.interp(ax, [190, 538], [1438, 1008])
    ang = np.arctan2(y - axis_y, z - 14)
    uv[sel] = np.c_[(512 + (ax[sel] - 130) / 520 * 512) / 1024,
                    1 - (400 + (np.pi - ang[sel]) / (2 * np.pi) * 400)
                    / 1024]
    sel = k == 32
    uv[sel] = np.c_[(512 + (np.clip(np.abs(x[sel]), 430, 660) - 430)
                     / 230 * 256) / 1024,
                    1 - (800 + (1120 - np.clip(y[sel], 840, 1120))
                         / 280 * 224) / 1024]
    sel = k == 33
    uv[sel] = np.c_[(np.clip(x[sel], -210, 210) + 210) / 420 * 0.5,
                    1 - (800 + (180 - np.clip(z[sel], -180, 180))
                         / 360 * 224) / 1024]
    sel = k == 34
    head_arc = np.clip(np.arctan2(x, z) * 90, -283, 283)
    uv[sel] = np.c_[(768 + (head_arc[sel] + 283) / 566 * 256) / 1024,
                    1 - (800 + (1760 - np.clip(y[sel], 1480, 1760))
                         / 280 * 224) / 1024]
    return np.clip(uv, 0.001, 0.999)


def splat_atlas(Pts, kind, col, rough):
    """Splat per-vertex colour into the 1024 ffhUV atlas, fill holes."""
    uv = ffh_uv(Pts, kind)
    S = 1024
    acc = np.zeros((S, S, 4)); cnt = np.zeros((S, S))
    px = (uv[:, 0] * (S - 1)).astype(int)
    py = ((1 - uv[:, 1]) * (S - 1)).astype(int)
    rgba = np.c_[col, rough]
    for dx in range(-2, 3):
        for dy in range(-2, 3):
            wgt = 1.0 / (1 + dx * dx + dy * dy)
            xx = np.clip(px + dx, 0, S - 1); yy = np.clip(py + dy, 0, S - 1)
            np.add.at(acc, (yy, xx), rgba * wgt)
            np.add.at(cnt, (yy, xx), wgt)
    filled = cnt > 0
    img = np.zeros((S, S, 4))
    img[filled] = acc[filled] / cnt[filled][:, None]
    # Hole fill by repeated neighbour averaging (charts only matter
    # where geometry addresses them; margins just need no black seams).
    for _ in range(60):
        if filled.all():
            break
        nb = np.zeros_like(img); nc = np.zeros((S, S))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(img, (dy, dx), (0, 1))
            sf = np.roll(filled, (dy, dx), (0, 1))
            nb += sh * sf[:, :, None]; nc += sf
        new = ~filled & (nc > 0)
        img[new] = nb[new] / nc[new][:, None]
        filled |= new
    return img


def analytic_atlas(Pts, kind, col, rough):
    """Paint the ffhUV charts analytically (inverse chart mapping ->
    bind coords -> panel()), with the vertex splat kept only as a
    detail-luminance overlay so source webbing survives without
    blobby panel boundaries."""
    S = 1024
    uu, vv = np.meshgrid((np.arange(S) + 0.5) / S,
                         1 - (np.arange(S) + 0.5) / S)
    row = (1 - vv) * S
    x = np.zeros((S, S)); y = np.full((S, S), 1200.)
    z = np.zeros((S, S)); k = np.full((S, S), TORSO, np.uint8)
    # Torso chart rows 0-400
    sel = row < 400
    b_arc = uu * 1162 - 581
    arc = np.mod(b_arc + 290 + 581, 1162) - 581
    ang = arc / 185
    y[sel] = 1520 - (1 - vv[sel]) / 0.390625 * 690
    rx = interp(y, [(850, 150), (1000, 140), (1150, 128), (1300, 155),
                    (1450, 190), (1550, 110)])
    x[sel] = np.sin(ang[sel]) * rx[sel]
    z[sel] = np.cos(ang[sel]) * 112
    # Leg chart rows 400-800, cols 0-512
    sel = (row >= 400) & (row < 800) & (uu < 0.5)
    side = (uu * S >= 256).astype(float)
    ang = (uu * S - side * 256) / 256 * 2 * np.pi - np.pi
    y[sel] = 980 - (row[sel] - 400) / 400 * 860
    x[sel] = np.where(side[sel] > 0, 92, -92) + np.sin(ang[sel]) * 78
    z[sel] = np.cos(ang[sel]) * 88
    k[sel] = LEG
    # Arm chart rows 400-800, cols 512-1024
    sel = (row >= 400) & (row < 800) & (uu >= 0.5)
    ax = 130 + (uu * S - 512) / 512 * 520
    ang = np.pi - (row - 400) / 400 * 2 * np.pi
    axis_y = interp(ax, [(190, 1438), (538, 1008)])
    x[sel] = ax[sel]
    y[sel] = axis_y[sel] + np.sin(ang[sel]) * 56
    z[sel] = 14 + np.cos(ang[sel]) * 56
    k[sel] = ARM
    # Boot chart rows 800-1024, cols 0-512
    sel = (row >= 800) & (uu < 0.5)
    x[sel] = uu[sel] / 0.5 * 420 - 210
    z[sel] = 180 - (row[sel] - 800) / 224 * 360
    y[sel] = 120
    k[sel] = BOOT
    # Glove chart rows 800-1024, cols 512-768
    sel = (row >= 800) & (uu >= 0.5) & (uu < 0.75)
    x[sel] = 430 + (uu[sel] * S - 512) / 256 * 230
    y[sel] = 1120 - (row[sel] - 800) / 224 * 280
    z[sel] = 120
    k[sel] = GLOVE
    # Mask chart rows 800-1024, cols 768-1024
    sel = (row >= 800) & (uu >= 0.75)
    head_arc = (uu * S - 768) / 256 * 566 - 283
    ang = head_arc / 90
    x[sel] = np.sin(ang[sel]) * 86
    z[sel] = np.cos(ang[sel]) * 96
    y[sel] = 1760 - (row[sel] - 800) / 224 * 280
    k[sel] = MASK
    img = panel(x.ravel(), y.ravel(), z.ravel(), k.ravel(),
                np.zeros(S * S, np.uint8), np.ones(S * S), True)
    img = img.reshape(S, S, 3)
    # Detail overlay from the vertex splat (luminance ratio, blurred).
    splat = splat_atlas(Pts, kind, col, rough)[:, :, :3]
    lum = lambda a: a @ [0.3, 0.55, 0.15]
    ratio = np.clip(lum(splat) / np.maximum(lum(img), 12), 0.82, 1.12)
    ratio = np.asarray(Image.fromarray(
        (ratio * 128).astype(np.uint8)).resize((256, 256))
        .resize((S, S), Image.BILINEAR), float) / 128
    out = np.zeros((S, S, 4))
    out[:, :, :3] = img * ratio[:, :, None]
    out[:, :, 3] = np.where(np.isin(k, [MASK, BOOT]), 110., 150.)
    return out


def encoded_size(Pts, N, tris, JI, JW, kind):
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(JW * 255), 0, 255).astype(np.uint8)
    blob = b''.join(a.tobytes() for a in
                    (pos, nor, JI.astype(np.uint8), wgt,
                     kind.astype(np.uint8), tris.astype('<u2')))
    return 8 + len(zlib.compress(blob, 9))


def posed(bind, JI, JW):
    out = bind.copy()
    for lo, hi, clav, pivot, total in ((23, 47, 22, (158, 1389), -0.62),
                                       (49, 73, 48, (-158, 1389), 0.62)):
        share = np.zeros(len(bind))
        for k in range(4):
            share += np.where((JI[:, k] >= lo) & (JI[:, k] <= hi),
                              JW[:, k], 0)
            share += np.where(JI[:, k] == clav, JW[:, k] * 0.25, 0)
        a = total * share
        c, sn = np.cos(a), np.sin(a)
        dx, dy = out[:, 0] - pivot[0], out[:, 1] - pivot[1]
        out[:, 0] = pivot[0] + dx * c - dy * sn
        out[:, 1] = pivot[1] + dx * sn + dy * c
    return out


def render(Pts, N, tris, JI, JW, kind, mat, detail, tag, repaint,
           views=('front', 'back', 'side', 'neck', 'chest')):
    bind = Pts * 1000
    pos = posed(bind, JI, JW)
    W, H = 560, 800
    for view in views:
        scale = H / 1920
        cy = 880
        if view == 'neck':
            scale *= 2.55; cy = 1485
        elif view == 'chest':
            scale *= 2.15; cy = 1290
        if view == 'side':
            sx = W / 2 + (pos[:, 2] - 10) * scale; depth_v = pos[:, 0]
            light = np.array([0.9, 0.5, 0.35])
        elif view == 'back':
            sx = W / 2 - pos[:, 0] * scale; depth_v = -pos[:, 2]
            light = np.array([-0.35, 0.55, -0.85])
        else:
            sx = W / 2 + pos[:, 0] * scale; depth_v = pos[:, 2]
            light = np.array([0.35, 0.55, 0.85])
        light = light / np.linalg.norm(light)
        sy = H / 2 - (pos[:, 1] - cy) * scale
        buf = np.zeros((H, W, 3), np.float32)
        kbuf = np.zeros((H, W), np.uint8)
        mbuf = np.zeros((H, W), np.uint8)
        dbuf = np.ones((H, W), np.float32)
        sbuf = np.zeros((H, W), np.float32)
        zbuf = np.full((H, W), -1e9, np.float32)
        shade_v = 0.40 + 0.80 * np.maximum(0, N @ light)
        for t in tris:
            px, py, pd = sx[t], sy[t], depth_v[t]
            x0, x1 = int(max(0, px.min())), int(min(W - 1, px.max()) + 1)
            y0, y1 = int(max(0, py.min())), int(min(H - 1, py.max()) + 1)
            if x1 <= x0 or y1 <= y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
            area = (px[1] - px[0]) * (py[2] - py[0]) - \
                (py[1] - py[0]) * (px[2] - px[0])
            if area == 0:
                continue
            w0 = ((px[1] - gx) * (py[2] - gy) -
                  (py[1] - gy) * (px[2] - gx)) / area
            w1 = ((px[2] - gx) * (py[0] - gy) -
                  (py[2] - gy) * (px[0] - gx)) / area
            w2 = 1 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not inside.any():
                continue
            dep = w0 * pd[0] + w1 * pd[1] + w2 * pd[2]
            sub_z = zbuf[y0:y1, x0:x1]
            hit = inside & (dep > sub_z)
            if not hit.any():
                continue
            sub_z[hit] = dep[hit]
            for ch in range(3):
                sub = buf[y0:y1, x0:x1, ch]
                sub[hit] = (w0 * bind[t[0], ch] + w1 * bind[t[1], ch] +
                            w2 * bind[t[2], ch])[hit]
            for name, arr, src in (('k', kbuf, kind), ('m', mbuf, mat)):
                sub = arr[y0:y1, x0:x1]
                sub[hit] = src[t[0]] if src[t[0]] == src[t[1]] or \
                    src[t[0]] == src[t[2]] else src[t[1]]
            for arr, src in ((dbuf, detail), (sbuf, shade_v)):
                sub = arr[y0:y1, x0:x1]
                sub[hit] = (w0 * src[t[0]] + w1 * src[t[1]] +
                            w2 * src[t[2]])[hit]
        img = np.full((H, W, 3), 34, np.uint8)
        hit = zbuf > -1e8
        if hit.any():
            col = panel(buf[hit, 0], buf[hit, 1], buf[hit, 2],
                        kbuf[hit], mbuf[hit], dbuf[hit], repaint)
            col = np.clip(np.power(col / 255, 0.72) * 255 *
                          sbuf[hit][:, None] + 8, 0, 255)
            img[hit] = col.astype(np.uint8)
        path = os.path.join(ROOT, 'out/shots-suits', f'{tag}-{view}.png')
        Image.fromarray(img).save(path)
        print(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--variant', default='final', choices=VARIANTS)
    ap.add_argument('--model', default='nwh', choices=MODELS)
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--render', default='')
    ap.add_argument('--force-extract', action='store_true')
    args = ap.parse_args()
    par = VARIANTS[args.variant]
    raw = np.load(extract(args.model, args.force_extract))
    detail = detail_of(raw)
    j, bin_ = P.read_glb(os.path.join(ROOT, 'out/scans/Carla.glb'))
    names, world, rig = P.rig_joints(j, bin_)
    os.makedirs(OUT, exist_ok=True)
    report = {}
    for person in args.people.split(','):
        Pts, N, tris, JI, JW, kind = build(raw, rig, names, par, person)
        suffix = '' if args.model == 'nwh' else '-milesgeo'
        if args.variant == 'final':
            path = os.path.join(OUT, person + suffix + '.npz')
            np.savez_compressed(path, Pts=Pts, N=N, tris=tris, JI=JI,
                                JW=JW, kind=kind, UV=raw['UV'],
                                mat=raw['mat'], detail=detail,
                                joint_names=np.array(names))
            if person == 'spidermiles' and not suffix:
                mm = Pts * 1000
                col = panel(mm[:, 0], mm[:, 1], mm[:, 2], kind,
                            raw['mat'], detail, True)
                rough = np.where(np.isin(kind, [MASK, BOOT]), 110., 150.)
                atlas = analytic_atlas(Pts, kind, col, rough)
                Image.fromarray(np.clip(atlas[:, :, :3], 0, 255)
                                .astype(np.uint8)).save(
                    os.path.join(OUT, 'atlas-albedo.png'))
                normal = np.zeros((1024, 1024, 4), np.uint8)
                normal[:, :, 0] = 128; normal[:, :, 1] = 128
                normal[:, :, 2] = 255
                normal[:, :, 3] = np.clip(atlas[:, :, 3], 0, 255)
                Image.fromarray(normal).save(
                    os.path.join(OUT, 'atlas-normal.png'))
                print('atlas-albedo.png atlas-normal.png')
        m = measure(Pts, kind)
        m['verts'] = len(Pts); m['tris'] = len(tris)
        m['encoded_bin_bytes'] = encoded_size(Pts, N, tris, JI, JW, kind)
        m['kinds'] = {int(k): int((kind == k).sum())
                      for k in np.unique(kind)}
        report[person] = m
        print(person, len(Pts), 'verts', len(tris), 'tris',
              m['encoded_bin_bytes'], 'bin bytes')
        print(' ', json.dumps(m))
        if args.render:
            render(Pts, N, tris, JI, JW, kind, raw['mat'], detail,
                   f"{args.render}-{person}", par['repaint'])
    if args.variant == 'final' and args.model == 'nwh':
        with open(os.path.join(OUT, 'measurements.json'), 'w') as f:
            json.dump({'variant': args.variant, 'model': args.model,
                       'people': report}, f, indent=1)


if __name__ == '__main__':
    main()

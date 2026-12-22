#!/usr/bin/env python3
"""Method track 3B: photogrammetry/scanned-body FFH suit shell.

  python3 scripts/suit-bake/method-scan.py [--iter N | --final]
      [--people spidermiles,peter] [--bake] [--renders]

Pipeline (isolation: writes only out/methods/scan/ and
out/shots-suits/method-scan-*.png; never src/*):

1. Source scans are the Renderpeople FBX files already in
   out/scans-src/: Carla (rigged, A-pose, blazer/trousers/heels) and
   Nathan (animated walking; rest pose is a T-pose, tee/jeans/
   trainers). Both carry the same 88-bone rig the game uses, so skin
   weights map bone-for-bone. Spidermiles is built from Nathan's scan,
   Peter from Carla's (whose proportions are the game rig's own).
   FBX extraction + mesh/bone dump happens in headless Blender
   (re-invoking this file with --blender-stage dump).
2. Retarget: each scan bone segment is mapped onto the matching game
   rig segment (person.bone_matrix: length scale along the bone,
   girth preserved), blended by the scan's own skin weights. Face
   bones fold into head, twist bones into their parent limb.
3. Form correction: a clothed scan is not a stretch suit (blazer
   skirt, heels, jeans bulk, hair), so the retargeted surface is
   shrink-wrapped part-way toward the person's fitted shell
   (nearest-point blend, strength per body region), while the scan's
   high-frequency detail -- real cloth folds from the photogrammetry
   -- is extracted as a displacement field (scan minus its Laplacian
   smoothing) and added back amplified. Silhouette becomes the suit;
   fold detail stays scanned, not sculpted.
4. Mask/boot finishing (ellipsoid blend, sole flatten), raised lens
   rims and web-shooter bands appended; kind 35-40 classification by
   dominant bone. Output format matches encode-methods.py exactly
   (Pts/N/tris/JI/JW/kind, plus UV/joint_names like method C).
5. Bake (final): shared with method-cloth.py -- Blender Cycles
   selected-to-active albedo/normal/AO onto the ffhUV atlas, the
   normal source displaced by design height plus the scanned fold
   displacement, so photogrammetry folds survive into the atlas.
"""
import argparse, importlib.util, json, os, subprocess, sys, zipfile
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/scan')
SHOTS = os.path.join(ROOT, 'out/shots-suits')
EXTRACT = os.path.join(OUT, 'extract')
BLENDER = os.path.expanduser('~/workspace/tools/bin/blender')

# Shared design/atlas/render/bake utilities from track 3A.
_spec = importlib.util.spec_from_file_location(
    'method_cloth', os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                 'method-cloth.py'))
MC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(MC)
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40

SOURCES = {
    'spidermiles': dict(zip='rp_nathan_animated_003_walking_FBX.zip',
                        fbx='rp_nathan_animated_003_walking.fbx',
                        prefix='rp_nathan_animated_003_walking_',
                        label='Nathan'),
    'peter': dict(zip='rp_carla_rigged_001_FBX.zip',
                  fbx='rp_carla_rigged_001_yup_a.fbx', prefix='',
                  label='Carla'),
}
# Iteration sets: shrinkwrap strength per kind, scan-detail gain,
# girth scale in retarget, mask ellipsoid blend.
PARAMS = {
    1: dict(wrap={35: 0.45, 36: 0.35, 37: 0.45, 38: 0.30, 39: 0.80, 40: 0.85},
            detail=1.15, girth=1.0, mask_blend=0.55, smooth=0.10,
            fold_bake=0.8, wrap_boost=1.0, detail_passes=10,
            detail_lam=0.5, detail_clip_mm=99.0),
}
# iter2: iter1 detail field was form (RMS 9.5mm), not folds; extract
# gentler + clip, wrap harder (traps/waist stayed clothed-scan wide).
PARAMS[2] = dict(PARAMS[1],
                 wrap={35: 0.62, 36: 0.50, 37: 0.55, 38: 0.40, 39: 0.85, 40: 0.90},
                 detail=1.0, detail_passes=4, detail_lam=0.4,
                 detail_clip_mm=5.0, mask_blend=0.65)
# iter3: shoulder spike + collar ring + face survived iter2; wrap
# harder, clip detail tighter, despike, blend mask more.
PARAMS[3] = dict(PARAMS[2],
                 wrap={35: 0.72, 36: 0.60, 37: 0.62, 38: 0.50, 39: 0.88, 40: 0.94},
                 detail=0.8, detail_clip_mm=3.5, mask_blend=0.80,
                 smooth=0.18, despike_mm=11.0)
# final: iter3 + near-total wrap for far outliers (sleeve-seam fin).
PARAMS['final'] = dict(PARAMS[3], outlier_wrap=0.97, despike_mm=14.0)

TAIL = {'root': 'hip', 'hip': 'spine_01', 'spine_01': 'spine_02',
        'spine_02': 'spine_03', 'spine_03': 'neck', 'neck': 'head',
        'head': 'head_end'}
for _s in 'lr':
    TAIL.update({f'shoulder_{_s}': f'upperarm_{_s}',
                 f'upperarm_{_s}': f'lowerarm_{_s}',
                 f'lowerarm_{_s}': f'hand_{_s}',
                 f'hand_{_s}': f'middle_01_{_s}',
                 f'upperleg_{_s}': f'lowerleg_{_s}',
                 f'lowerleg_{_s}': f'foot_{_s}', f'foot_{_s}': f'ball_{_s}',
                 f'ball_{_s}': f'foot_end_{_s}',
                 f'upperarm_twist_{_s}': f'lowerarm_{_s}',
                 f'lowerarm_twist_{_s}': f'hand_{_s}',
                 f'upperleg_twist_{_s}': f'lowerleg_{_s}',
                 f'lowerleg_twist_{_s}': f'foot_{_s}'})
    for _f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        TAIL.update({f'{_f}_01_{_s}': f'{_f}_02_{_s}',
                     f'{_f}_02_{_s}': f'{_f}_03_{_s}',
                     f'{_f}_03_{_s}': f'{_f}_end_{_s}'})
# Bones folded into another for skinning (face -> head, twist -> limb).
FOLD = {}
for _b in ('jaw', 'jaw_end', 'eye_l', 'eye_r', 'eye_end_l', 'eye_end_r',
           'mouth_l', 'mouth_r', 'eyelid_l', 'eyelid_r', 'eyelid_end_l',
           'eyelid_end_r', 'eyebrow_l', 'eyebrow_r', 'head_end'):
    FOLD[_b] = 'head'
for _s in 'lr':
    FOLD[f'upperarm_twist_{_s}'] = f'upperarm_{_s}'
    FOLD[f'lowerarm_twist_{_s}'] = f'lowerarm_{_s}'
    FOLD[f'upperleg_twist_{_s}'] = f'upperleg_{_s}'
    FOLD[f'lowerleg_twist_{_s}'] = f'lowerleg_{_s}'
    FOLD[f'foot_end_{_s}'] = f'ball_{_s}'
    for _f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        FOLD[f'{_f}_end_{_s}'] = f'{_f}_03_{_s}'

def blender_dump(fbx_path, prefix, out_path):
    cmd = [BLENDER, '-b', '--factory-startup', '-noaudio', '--python',
           os.path.abspath(__file__), '--', '--blender-stage', 'dump',
           fbx_path, prefix, out_path]
    print(' ', ' '.join(cmd), flush=True)
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    keep = [ln for ln in (r.stdout + r.stderr).splitlines()
            if any(k in ln for k in ('DUMP', 'Error', 'Traceback'))]
    print('\n'.join(keep[-10:]))
    if r.returncode != 0:
        raise SystemExit(f'fbx dump failed rc={r.returncode}')

def run_blender_stage(args):
    """Inside Blender: dump FBX mesh + bones to npz (game coords)."""
    import bpy
    assert args[0] == 'dump'
    fbx_path, prefix, out_path = args[1:4]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=fbx_path)
    mesh_obj = max((o for o in bpy.context.scene.objects if o.type == 'MESH'),
                   key=lambda o: len(o.data.vertices))
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    me = mesh_obj.data
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    mw = np.array(mesh_obj.matrix_world)
    world = co @ mw[:3, :3].T + mw[:3, 3]     # Blender (x, -front, up)
    verts = np.stack([world[:, 0], world[:, 2], -world[:, 1]], 1)
    tris = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', tris)
    tris = tris.reshape(-1, 3)
    # Skin weights per vertex group.
    group_names = [g.name[len(prefix):] if g.name.startswith(prefix) else g.name
                   for g in mesh_obj.vertex_groups]
    W = np.zeros((len(verts), len(group_names)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] += g.weight
    # Bone heads in world/game coords.
    bone_names, bone_heads = [], []
    for b in arm.data.bones:
        name = b.name[len(prefix):] if b.name.startswith(prefix) else b.name
        head = np.array(arm.matrix_world @ b.head_local)
        bone_names.append(name)
        bone_heads.append([head[0], head[2], -head[1]])
    np.savez(out_path, verts=verts.astype(np.float32), tris=tris,
             W=W, group_names=np.array(group_names),
             bone_names=np.array(bone_names),
             bone_heads=np.array(bone_heads, np.float32))
    print(f'DUMP {fbx_path} verts {len(verts)} tris {len(tris)} '
          f'bones {len(bone_names)} y[{verts[:,1].min():.3f},'
          f'{verts[:,1].max():.3f}] x[{verts[:,0].min():.3f},'
          f'{verts[:,0].max():.3f}]')

def load_scan(person):
    src = SOURCES[person]
    os.makedirs(EXTRACT, exist_ok=True)
    fbx_path = os.path.join(EXTRACT, src['fbx'])
    if not os.path.exists(fbx_path):
        with zipfile.ZipFile(os.path.join(ROOT, 'out/scans-src', src['zip'])) as z:
            z.extract(src['fbx'], EXTRACT)
    dump = os.path.join(OUT, f'scan-{src["label"].lower()}.npz')
    if not os.path.exists(dump):
        blender_dump(fbx_path, src['prefix'], dump)
    d = np.load(dump, allow_pickle=False)
    return {k: d[k] for k in d.files}, src

def retarget(scan, rig, names, girth):
    """Scan surface onto game bind pose, blended by scan skin weights.
    Returns Pts, tris, W over game bones (columns = names order)."""
    sys.path.insert(0, os.path.join(ROOT, 'scripts'))
    import person as P
    joints = {n: h for n, h in zip(scan['bone_names'], scan['bone_heads'])}
    verts = scan['verts'].astype(np.float64)
    group_names = list(scan['group_names'])
    # Weight matrix over game bones (folded).
    W = np.zeros((len(verts), len(names)))
    for gi, gname in enumerate(group_names):
        target = FOLD.get(gname, gname)
        if target in names:
            W[:, names.index(target)] += scan['W'][:, gi]
    tot = W.sum(1, keepdims=True)
    W = W / np.maximum(tot, 1e-9)
    # Per-bone segment matrices (only bones that carry weight).
    Ms = np.tile(np.eye(4), (len(names), 1, 1))
    front = np.array([0, 0, 1.0]); up = np.array([0, 1.0, 0])
    for bi, bname in enumerate(names):
        if W[:, bi].max() < 1e-4 or bname not in joints:
            continue
        tail = TAIL.get(bname)
        if tail is None or tail not in joints or tail not in rig:
            # End/face bone: ride with its folded parent.
            parent = FOLD.get(bname, 'head')
            Ms[bi] = Ms[names.index(parent)] if parent != bname else np.eye(4)
            continue
        H, T = joints[bname], joints[tail]
        h, t = rig[bname], rig[tail]
        if np.linalg.norm(T - H) < 1e-5 or np.linalg.norm(t - h) < 1e-5:
            Ms[bi] = np.eye(4); Ms[bi][:3, 3] = h - H
            continue
        if bname in ('root', 'hip', 'spine_01', 'spine_02', 'spine_03',
                     'neck', 'shoulder_l', 'shoulder_r'):
            sec = (joints['upperleg_l'] - joints['upperleg_r'],
                   rig['upperleg_l'] - rig['upperleg_r'])
        elif bname == 'head':
            sec = (joints['eye_l'] - joints['eye_r'],
                   rig['eye_l'] - rig['eye_r'])
        elif bname.startswith(('foot', 'ball')):
            sec = (up, up)
        else:
            sec = (front, front)
        g = girth if bname.startswith(('upperarm', 'lowerarm', 'upperleg',
                                       'lowerleg', 'hip', 'spine')) else 1.0
        Ms[bi] = P.bone_matrix(H, T, h, t, sec[0], sec[1], girth=g)
    out = np.einsum('vb,bij,vj->vi', W, Ms,
                    np.c_[verts, np.ones(len(verts))])[:, :3]
    return out, scan['tris'].astype(np.int32), W

def classify(Pts, W, names):
    dominant = np.array([names[k] for k in np.argmax(W, 1)])
    kind = np.full(len(Pts), TORSO, np.uint8)
    y = Pts[:, 1] * 1000
    for i, d in enumerate(dominant):
        if d == 'head' or (d == 'neck' and y[i] > 1465):
            kind[i] = MASK
        elif d.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')):
            kind[i] = GLOVE
        elif d.startswith(('shoulder', 'upperarm', 'lowerarm')):
            kind[i] = ARM
        elif y[i] < 205 and d.startswith(('foot', 'ball', 'lowerleg')):
            kind[i] = BOOT
        elif d.startswith(('upperleg', 'lowerleg', 'foot', 'ball')):
            kind[i] = LEG
    return kind, dominant

def build(person, rig, names, prm):
    scan, src = load_scan(person)
    Pts, tris, W = retarget(scan, rig, names, prm['girth'])
    # Drop degenerate tris, keep all verts (scan res ~ game res).
    keep = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & \
           (tris[:, 0] != tris[:, 2])
    tris = tris[keep]
    kind, dominant = classify(Pts, W, names)
    raw = Pts.copy()
    # Scanned fold detail: high-frequency displacement field.
    smooth = MC.laplacian(Pts, tris, passes=prm.get('detail_passes', 10),
                          lam=prm.get('detail_lam', 0.5))
    detail = Pts - smooth
    clip = prm.get('detail_clip_mm', 99.0) / 1000
    dn = np.linalg.norm(detail, axis=1, keepdims=True)
    detail = detail * np.minimum(1.0, clip / np.maximum(dn, 1e-9))
    # Shrinkwrap toward the person's fitted shell (form correction).
    body = MC.load_body(person, rig, names, cache_dir=OUT)
    from scipy.spatial import cKDTree
    tree = cKDTree(body['Pts'])
    dist, idx = tree.query(Pts)
    wrap = np.array([prm['wrap'][int(k)] for k in kind]) * prm['wrap_boost']
    wrap = np.clip(wrap, 0, 0.95)
    # Far outliers (blazer skirt, heels, hair) wrap harder.
    wrap = np.clip(wrap + 0.35 * MC.ss(0.035, 0.09, dist), 0, 0.96)
    if prm.get('outlier_wrap'):
        wrap = np.where(dist > 0.045, np.maximum(wrap, prm['outlier_wrap']), wrap)
    target = body['Pts'][idx]
    Pts = Pts * (1 - wrap[:, None]) + target * wrap[:, None]
    Pts = Pts + detail * prm['detail']
    # Mask: blend head toward ellipsoid (hair/face under cloth);
    # boots: toe box + flat sole.
    N = MC.normals(Pts, tris)
    head_sel = kind == MASK
    centre = np.array([0, 1.628, 0.012]); radii = np.array([0.080, 0.116, 0.100])
    q = (Pts[head_sel] - centre) / radii
    surf = centre + q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6) * radii
    Pts[head_sel] = Pts[head_sel] * (1 - prm['mask_blend']) + surf * prm['mask_blend']
    for side in (1, -1):
        sel = (kind == BOOT) & (Pts[:, 1] < 0.10) & (np.sign(Pts[:, 0]) == side)
        c = np.array([side * 0.092, 0.042, 0.052]); r = np.array([0.050, 0.050, 0.128])
        q = (Pts[sel] - c) / r
        surf = c + q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6) * r
        Pts[sel] = Pts[sel] * 0.45 + surf * 0.55
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    if prm.get('despike_mm'):
        avg = MC.laplacian(Pts, tris, 1, 1.0)
        dev = np.linalg.norm(Pts - avg, axis=1) * 1000
        spike = dev > prm['despike_mm']
        Pts[spike] = Pts[spike] * 0.3 + avg[spike] * 0.7
        stats_spikes = int(spike.sum())
    else:
        stats_spikes = 0
    if prm.get('smooth'):
        Pts = MC.laplacian(Pts, tris, 1, prm['smooth'])
        Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    # Fold displacement for the normal bake: detail along normals.
    N = MC.normals(Pts, tris)
    fold_mm = np.einsum('ij,ij->i', detail, N) * 1000 * prm['detail']
    cols = {n: i for i, n in enumerate(names)}
    Pts, tris, W, kind = MC.lens_rims(Pts, tris, W, kind, cols['head'])
    Pts, tris, W, kind = MC.shooter_bands(Pts, tris, W, kind, cols, rig)
    fold_mm = np.concatenate([fold_mm, np.zeros(len(Pts) - len(fold_mm))])
    JI, JW = MC.weights_to_ji(W, list(range(len(names))))
    stats = {
        'source': f"{src['label']} FBX ({src['fbx']})",
        'scan_verts': int(len(raw)), 'scan_tris': int(len(scan['tris'])),
        'retarget_y_mm': [round(float(raw[:, 1].min() * 1000)),
                          round(float(raw[:, 1].max() * 1000))],
        'wrap_dist_rms_mm': round(float(np.sqrt((dist ** 2).mean()) * 1000), 1),
        'wrap_dist_p95_mm': round(float(np.percentile(dist, 95) * 1000), 1),
        'detail_rms_mm': round(float(np.sqrt((detail ** 2).sum(1).mean()) * 1000), 2),
        'despiked_verts': stats_spikes,
        'detail_p95_mm': round(float(np.percentile(
            np.linalg.norm(detail, axis=1), 95) * 1000), 2),
    }
    return Pts, tris, JI, JW, kind, fold_mm, stats

def main():
    if '--blender-stage' in sys.argv:
        run_blender_stage(sys.argv[sys.argv.index('--blender-stage') + 1:])
        return
    ap = argparse.ArgumentParser()
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--people', default=None)
    ap.add_argument('--bake', action='store_true')
    ap.add_argument('--renders', action='store_true')
    args = ap.parse_args()
    tag = 'final' if args.final else f'iter{args.iter or 1}'
    prm = PARAMS['final' if args.final else (args.iter or 1)]
    # json round-trip: wrap keys are ints in PARAMS, keep as-is.
    people = args.people.split(',') if args.people else \
        (['spidermiles', 'peter'] if args.final else ['spidermiles'])
    os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
    sys.path.insert(0, os.path.join(ROOT, 'scripts'))
    import person as P
    P.DATA = os.path.expanduser('~/workspace/tools/mpfb2/src/mpfb/data')
    j, bin_ = P.read_glb(os.path.join(ROOT, 'out/scans/Carla.glb'))
    names, world, rig = P.rig_joints(j, bin_)
    # Carla's blazer/bow/heels need a harder wrap than Nathan's tee/jeans.
    overrides = {'peter': dict(wrap_boost=1.28, detail=0.5)} if args.final else {}
    results = {}
    for person in people:
        prm_p = dict(prm, **overrides.get(person, {}))
        Pts, tris, JI, JW, kind, fold_mm, stats = build(person, rig, names, prm_p)
        N = MC.normals(Pts, tris)
        m = MC.measure(Pts, tris, kind)
        m.update(stats)
        m['encoded_bytes'] = MC.encoded_size(Pts, N, tris, JI, JW, kind)
        m['params'] = {k: ( {str(kk): vv for kk, vv in v.items()}
                            if isinstance(v, dict) else v)
                       for k, v in prm_p.items()}
        results[person] = m
        print(person, json.dumps(m), flush=True)
        out_name = f'{person}.npz' if args.final else f'{person}-{tag}.npz'
        np.savez(os.path.join(OUT, out_name),
                 Pts=Pts.astype(np.float32), N=N.astype(np.float32),
                 tris=tris.astype(np.int32), JI=JI, JW=JW, kind=kind,
                 UV=MC.ffh_uv(Pts * 1000, kind).astype(np.float32),
                 joint_names=np.array(names),
                 fold_mm=fold_mm.astype(np.float32))
        if args.renders or args.bake:
            bake = args.bake and person == people[0]
            wpath = os.path.join(OUT, f'work-{tag}-{person}.npz')
            MC.export_work(wpath, Pts, tris, JI, JW, kind, bake=bake,
                           fold_mm=fold_mm * prm_p.get('fold_bake', 0.8)
                           if bake else None)
            MC.blender_call(['renderbake', wpath, f'{tag}-{person}', SHOTS, OUT,
                             'renders' if args.renders else '-',
                             'bake' if bake else '-', 'method-scan'])
    if args.bake:
        results['_atlas_coverage'] = MC.composite_atlas(OUT)
    mpath = os.path.join(OUT, f'measurements-{tag}.json')
    if os.path.exists(mpath):
        prev = json.load(open(mpath))
        prev.update(results); results = prev
    json.dump(results, open(mpath, 'w'), indent=1)
    print('wrote', mpath)

if __name__ == '__main__':
    main()

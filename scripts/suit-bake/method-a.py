#!/usr/bin/env python3
"""Method A (sajiiid-style) FFH suit geometry: untouched MakeHuman mesh.

  python3 scripts/suit-bake/method-a.py [MPFB_DATA] [RIG_GLB] [--variant V]
                                        [--people a,b] [--outdir DIR]

Idea, implemented from scratch on our own CC0 MPFB2 data (no other
project's code or assets read, run, or copied): keep the MakeHuman base
body exactly as the macro morphs shape it -- no reshape, deltoid, pec,
trap-cap or neck sculpting of any kind -- and do all the work in the
retarget transform onto the game skeleton plus appended ellipsoid
mask / lens / boot geometry. Panels are not baked here at all; the
parent shader paints them in bind space per out/methods/a/DESIGN.md.

Why the transfer differs from scripts/person.py: person.py maps each
MakeHuman bone segment onto the matching rig segment. For limbs that is
right, but the MakeHuman spine joints sit far lower than the rig's
(spine_03 head is mid-torso, its tail is still below the clavicles),
so chest/trap vertices weighted to spine_03 land at chin height and
the neck disappears -- that, not the mesh, was the rejected shell's
"no neck / weird pecs". Here the whole torso chain (pelvis, spine,
neck, clavicles) shares ONE anatomical similarity transform: source
pelvis joint -> rig hip, source neck-base joint -> rig neck, one
vertical scale, one girth scale, no per-bone distortion, so traps,
pecs and neck keep their natural MakeHuman shape and slope. Limbs keep
person.py-style per-bone length retargeting (rig arms/legs have very
different segment proportions), girth preserved. The head bone keeps
person.py's eye-anchored similarity; the visible mask is an appended
ellipsoid replacing the head surface (nose/ears under cloth), lenses
are flattened ellipsoid caps, boots are a tapered tube + ellipsoid toe
replacing foot/lower-shin surface below the cuff.

Variants (iteration history, renders in out/shots-suits/method-a-*):
  iter1  person.py per-bone transfer verbatim (baseline: no neck)
  iter2  shared anatomical torso transform, athletic macros
  iter3  iter2 + head_scale/girth/mask/boot tuning (== final)
  final  same parameters as iter3, all six people

Output per person: <outdir>/<person>.npz with Pts float32 metres,
N float32, tris int32, JI uint8 (n,4) rig joint indices, JW float32
(n,4), kind uint8 (35 torso, 36 arm, 37 leg, 38 glove, 39 boot,
40 mask). Bind pose is the game rig's A-pose; +x = character's left,
+y up, +z front, floor y=0.
"""
import argparse, json, os, sys
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import person as P

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
ROOK = {'macro': {'gender': 0, 'age': 0.42, 'muscle': 0.62, 'weight': 0.4,
                  'height': 0.5, 'proportions': 0.62, 'african': 0.7,
                  'asian': 0.05, 'caucasian': 0.25}, 'targets': {}}

VARIANTS = {
    # torso: 'person' = per-bone person.py, 'shared' = one anatomical
    # transform. girth = torso x/z scale in shared mode. head_scale
    # multiplies the eye-spacing head scale. mask/boot ellipsoid sizes
    # in mm (radii / cuff height).
    'iter1': dict(torso='person', athletic=False, girth=1.0, limb_girth=1.0,
                  head_scale=1.0, mask_r=(84, 112, 98), mask_dy=8,
                  boot_top=250, mask_tilt=0.0),
    'iter2': dict(torso='shared', athletic=True, girth=1.0, limb_girth=1.0,
                  head_scale=1.0, mask_r=(84, 112, 98), mask_dy=8,
                  boot_top=250, mask_tilt=0.0),
    'iter3': dict(torso='shared', athletic=True, girth=1.04, limb_girth=1.07,
                  head_scale=0.95, mask_r=(86, 118, 100), mask_dy=2,
                  boot_top=272, mask_tilt=0.0),
}
VARIANTS['final'] = dict(VARIANTS['iter3'], mask_tilt=-0.16)


def config(person_id, athletic):
    cfg = ROOK if person_id == 'rook' else json.load(
        open(os.path.join(ROOT, 'scripts/people', person_id + '.json')))
    macro = dict(cfg['macro'])
    if athletic:
        # Athletic build by macro morphs only; identity (gender, age,
        # ancestry mix, height, proportions) stays the person's own.
        if macro['gender'] >= 0.5:
            macro.update(muscle=0.88, weight=0.44)
        else:
            macro.update(muscle=0.72, weight=0.38)
    return macro


def transfer(macro, rig, par):
    """Shaped MakeHuman body retargeted onto the game bind pose.

    Returns Pts (m), tris, Wn (weights over MAP bones), bones, dominant
    rig-bone name per vertex. No vertex is sculpted: every transform
    below is a per-bone (or shared-torso) affine map, blended by the
    MakeHuman skin weights exactly as person.py blends them.
    """
    V, VT, F, FT, G = P.build(macro, [])
    J = P.joints(V)
    tris = []
    for f, g in zip(F, G):
        if g != 'body':
            continue
        tris += [[f[0], f[1], f[2]]] if len(f) == 3 else \
            [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]
    W = P.skin()
    bones = list(P.MAP)
    Wm = np.zeros((len(V), len(bones)))
    for k, bname in enumerate(bones):
        for vi, w in W.get(bname, []):
            Wm[vi, k] += w
    eyeL = V[P.members('helper-l-eye')].mean(0)
    eyeR = V[P.members('helper-r-eye')].mean(0)

    # Shared anatomical torso transform: source pelvis->neck-base joint
    # line onto rig hip->neck, vertical scale from those two landmarks,
    # girth scale across. One matrix for pelvis/spine/neck/clavicles,
    # so the torso surface is the untouched macro-shaped mesh, scaled.
    src_a, src_b = J['pelvis'][0], J['neck_01'][0]
    dst_a, dst_b = rig['hip'], rig['neck']
    sy = (dst_b[1] - dst_a[1]) / (src_b[1] - src_a[1])
    torso_M = np.eye(4)
    torso_M[:3, :3] = np.diag([par['girth'], sy, par['girth']])
    torso_M[:3, 3] = dst_a - torso_M[:3, :3] @ src_a
    # Keep the chest centred on the rig spine line (z=0): the source
    # joint line already sits near the torso's depth centre, matching
    # the rig's own body, so no extra z shift is applied.

    Ms = []
    for bname in bones:
        rb = P.MAP[bname]
        H, T = J[bname][0], J[P.MH_TAIL[bname]][0] if bname in P.MH_TAIL \
            else J[bname][1]
        h = rig[rb]
        t = rig[P.TAIL[rb]] if rb in P.TAIL else h + (T - H)
        if bname == 'Root':
            M = np.eye(4); M[:3, 3] = h - H; Ms.append(M); continue
        if bname == 'head':
            src_mid, dst_mid = (eyeL + eyeR) / 2, \
                (rig['eye_l'] + rig['eye_r']) / 2
            k = np.linalg.norm(rig['eye_l'] - rig['eye_r']) / \
                np.linalg.norm(eyeL - eyeR) * par['head_scale']
            Ms.append(P.similarity(src_mid, dst_mid,
                                   (eyeL - eyeR, T - H),
                                   (rig['eye_l'] - rig['eye_r'], t - h), k))
            continue
        if par['torso'] == 'shared' and bname in (
                'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01',
                'clavicle_l', 'clavicle_r'):
            Ms.append(torso_M.copy()); continue
        sec = None
        if bname.startswith(('hand', 'thumb', 'index', 'middle', 'ring',
                             'pinky')):
            s = bname[-1]
            sec = (J[f'index_01_{s}'][0] - J[f'pinky_01_{s}'][0],
                   rig[f'index_01_{s}'] - rig[f'pinky_01_{s}'])
        elif bname in ('pelvis', 'spine_01', 'spine_02', 'spine_03',
                       'neck_01'):
            sec = (J['thigh_l'][0] - J['thigh_r'][0],
                   rig['upperleg_l'] - rig['upperleg_r'])
        g = par['limb_girth'] if bname.startswith(
            ('upperarm', 'lowerarm', 'thigh', 'calf')) else 1.0
        Ms.append(P.bone_matrix(H, T, h, t, *(sec or (None, None)),
                                girth=g))
    Ms = np.array(Ms)
    tot = Wm.sum(1, keepdims=True); tot[tot == 0] = 1
    Wn = Wm / tot
    out = np.einsum('vb,bij,vj->vi', Wn, Ms,
                    np.c_[V, np.ones(len(V))])[:, :3]
    dominant = np.array([P.MAP[bones[k]] for k in np.argmax(Wn, 1)])
    return out, np.array(tris), Wn, bones, dominant


def normals(Pts, tris):
    N = np.zeros_like(Pts)
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(N, tris[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def smooth_weights(Wn, tris, passes=2, keep=0.6):
    """Blur skin weights over mesh edges so joints bend, not pinch.
    Skinning only; bind positions are untouched."""
    W = Wn.copy()
    edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    for _ in range(passes):
        acc = np.zeros_like(W); cnt = np.zeros(len(W))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], W[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        W = keep * W + (1 - keep) * acc / np.maximum(cnt, 1)[:, None]
        W /= W.sum(1, keepdims=True)
    return W


def classify(Pts, dominant, boot_top):
    kind = np.full(len(Pts), TORSO, np.uint8)
    y = Pts[:, 1] * 1000
    for i, d in enumerate(dominant):
        if d in ('head', 'neck'):
            kind[i] = MASK
        elif d.startswith(('hand', 'thumb', 'index', 'middle', 'ring',
                           'pinky')):
            kind[i] = GLOVE
        elif d.startswith(('shoulder', 'upperarm', 'lowerarm')):
            kind[i] = ARM
        elif y[i] < boot_top and d.startswith(('foot', 'ball',
                                               'lowerleg')):
            kind[i] = BOOT
        elif d.startswith(('upperleg', 'lowerleg')):
            kind[i] = LEG
    return kind


def ellipsoid(centre, radii, nu=36, nv=24, rot_z=0.0, rot_x=0.0):
    """Closed UV ellipsoid (mm in, metres out), poles along y."""
    pts, tris = [], []
    for j in range(nv + 1):
        phi = np.pi * j / nv
        for i in range(nu):
            th = 2 * np.pi * i / nu
            p = np.array([np.sin(phi) * np.cos(th), np.cos(phi),
                          np.sin(phi) * np.sin(th)]) * np.array(radii)
            if rot_z:
                c, s = np.cos(rot_z), np.sin(rot_z)
                p = np.array([p[0] * c - p[1] * s, p[0] * s + p[1] * c,
                              p[2]])
            if rot_x:
                c, s = np.cos(rot_x), np.sin(rot_x)
                p = np.array([p[0], p[1] * c - p[2] * s,
                              p[1] * s + p[2] * c])
            pts.append((np.array(centre) + p) / 1000)
    for j in range(nv):
        for i in range(nu):
            a = j * nu + i; b = j * nu + (i + 1) % nu
            tris += [[a, b, b + nu], [a, b + nu, a + nu]]
    return np.array(pts), tris


def append(Pts, tris, Wn, kind, pts, new_tris, weights, new_kind):
    """Append a piece skinned by per-vertex weights over MAP bones.
    weights: (len(pts), len(bones)) array or {bone_index: weight}."""
    base = len(Pts)
    if isinstance(weights, dict):
        W = np.zeros((len(pts), Wn.shape[1]))
        for col, w in weights.items():
            W[:, col] = w
    else:
        W = weights
    W = W / W.sum(1, keepdims=True)
    return (np.vstack([Pts, pts]),
            np.vstack([tris, np.array(new_tris) + base]),
            np.vstack([Wn, W]),
            np.concatenate([kind, np.full(len(pts), new_kind, np.uint8)]))


def mask_and_lenses(Pts, tris, Wn, kind, bones, rig, par):
    """Ellipsoid mask over the (removed) head surface + lens caps.

    Centre/radii are anchored to the rig eyes, not the person, so the
    shader's bind-space lens/emblem coordinates in DESIGN.md hold for
    every person. Bottom of the ellipsoid is the jaw line; the natural
    neck below it stays visible.
    """
    head, neck = bones.index('head'), bones.index('neck_01')
    eye_mid = (rig['eye_l'] + rig['eye_r']) / 2 * 1000
    centre = np.array([0, eye_mid[1] + par['mask_dy'], 14])
    radii = np.array(par['mask_r'], float)
    pts, t = ellipsoid(centre, radii, nu=40, nv=28,
                       rot_x=par['mask_tilt'])
    # Lower rows blend toward the neck bone so the jaw follows a turn
    # without dragging the trap line.
    f = np.clip((centre[1] - 55 - pts[:, 1] * 1000) / 70, 0, 1)
    W = np.zeros((len(pts), Wn.shape[1]))
    W[:, head] = 1 - 0.45 * f
    W[:, neck] = 0.45 * f
    Pts, tris, Wn, kind = append(Pts, tris, Wn, kind, pts, t, W, MASK)
    # Lens rim (larger, flatter) + lens cap, tilted like the reference.
    for side in (1, -1):
        for (rx, ry, rz, dz) in ((27, 36, 9, -4), (22, 30, 11, 0)):
            lx, ly = side * 38, centre[1] + 10
            q = (lx / radii[0]) ** 2 + ((ly - centre[1]) / radii[1]) ** 2
            lz = centre[2] + radii[2] * np.sqrt(max(0.05, 1 - q)) + dz
            pts, t = ellipsoid((lx, ly, lz), (rx, ry, rz), nu=28, nv=18,
                               rot_z=-0.42 * side)
            Pts, tris, Wn, kind = append(Pts, tris, Wn, kind, pts, t,
                                         {head: 1.0}, MASK)
    return Pts, tris, Wn, kind


def boots(Pts, tris, Wn, kind, bones, rig, par):
    """Boot per leg: tapered shin tube + ellipsoid toe, replacing the
    foot/lower-shin surface below the cuff (removed in build())."""
    top = par['boot_top']
    for s in 'lr':
        cx = rig[f'foot_{s}'][0] * 1000
        calf, foot, ball = (bones.index(f'calf_{s}'),
                            bones.index(f'foot_{s}'),
                            bones.index(f'ball_{s}'))
        # (y, centre_z, radius_x, radius_z) cuff -> ankle.
        rings = [(top, -6, 50, 54), (top - 55, -8, 48, 52),
                 (150, -12, 43, 48), (95, -16, 38, 43),
                 (55, -14, 40, 46)]
        seg, pts, W = 28, [], []
        for y, cz, rx, rz in rings:
            for i in range(seg):
                a = 2 * np.pi * i / seg
                pts.append([cx + rx * np.cos(a), y,
                            cz + rz * np.sin(a)])
                w = np.zeros(Wn.shape[1])
                f = np.clip((170 - y) / 120, 0, 1)
                w[calf], w[foot] = 1 - f, f
                W.append(w)
        pts = np.array(pts) / 1000
        t = []
        for r in range(len(rings) - 1):
            for i in range(seg):
                j = (i + 1) % seg
                a, b = r * seg + i, r * seg + j
                t += [[a, b, b + seg], [a, b + seg, a + seg]]
        Pts, tris, Wn, kind = append(Pts, tris, Wn, kind, pts, t,
                                     np.array(W), BOOT)
        # Toe box ellipsoid, sole flattened at y=2.
        pts, t = ellipsoid((cx, 38, 48), (43, 38, 108), nu=32, nv=20)
        pts[:, 1] = np.maximum(pts[:, 1], 0.002)
        W = np.zeros((len(pts), Wn.shape[1]))
        f = np.clip((pts[:, 2] * 1000 - 20) / 110, 0, 1)
        W[:, foot] = 1 - 0.7 * f
        W[:, ball] = 0.7 * f
        Pts, tris, Wn, kind = append(Pts, tris, Wn, kind, pts, t, W, BOOT)
    return Pts, tris, Wn, kind


def shooter_bands(Pts, tris, Wn, kind, bones, rig):
    """Small web-shooter band at each wrist (kind glove; shader paints
    it dark with a red stripe, DESIGN.md)."""
    for s in 'lr':
        hand, fore = bones.index(f'hand_{s}'), bones.index(f'lowerarm_{s}')
        wrist, elbow = rig[f'hand_{s}'], rig[f'lowerarm_{s}']
        axis = wrist - elbow; axis /= np.linalg.norm(axis)
        centre = wrist - axis * 0.030
        u = np.cross(axis, [0, 1, 0]); u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        seg, pts = 20, []
        for along, r in ((-0.013, 0.034), (0.0, 0.039), (0.013, 0.034)):
            for i in range(seg):
                a = 2 * np.pi * i / seg
                pts.append(centre + axis * along +
                           (u * np.cos(a) + v * np.sin(a)) * r)
        t = []
        for row in range(2):
            for i in range(seg):
                j = (i + 1) % seg
                a, b = row * seg + i, row * seg + j
                t += [[a, b, b + seg], [a, b + seg, a + seg]]
        Pts, tris, Wn, kind = append(Pts, tris, Wn, kind,
                                     np.array(pts), t,
                                     {hand: 0.65, fore: 0.35}, GLOVE)
    return Pts, tris, Wn, kind


def build(person_id, rig, names, par):
    macro = config(person_id, par['athletic'])
    Pts, tris, Wn, bones, dominant = transfer(macro, rig, par)
    kind = classify(Pts, dominant, par['boot_top'])
    # Remove surface the appended geometry replaces: head (mask
    # ellipsoid covers it; ears/nose would poke through) and the
    # foot/lower shin below the boot cuff (boot tube covers it; the
    # jagged cut sits hidden inside the tube).
    y = Pts[:, 1] * 1000
    drop_vert = (dominant == 'head') | \
        ((kind == BOOT) & (y < par['boot_top'] - 8))
    keep_tri = ~drop_vert[tris].any(1)
    tris = tris[keep_tri]
    used = sorted({i for t in tris for i in t})
    remap = -np.ones(len(Pts), int); remap[used] = np.arange(len(used))
    Pts, Wn, kind = Pts[used], Wn[used], kind[used]
    tris = remap[tris]
    Wn = smooth_weights(Wn, tris)
    # Fitted cloth: uniform normal offset, sole on the floor. This is
    # the only displacement of body vertices, and it is uniform.
    N = normals(Pts, tris)
    Pts = Pts + N * 0.0025
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    Pts, tris, Wn, kind = mask_and_lenses(Pts, tris, Wn, kind, bones,
                                          rig, par)
    Pts, tris, Wn, kind = boots(Pts, tris, Wn, kind, bones, rig, par)
    Pts, tris, Wn, kind = shooter_bands(Pts, tris, Wn, kind, bones, rig)
    N = normals(Pts, tris)
    rig_index = {n: i for i, n in enumerate(names)}
    order = np.argsort(-Wn, 1)[:, :4]
    JW = np.take_along_axis(Wn, order, 1)
    JW /= JW.sum(1, keepdims=True)
    JI = np.vectorize(lambda k: rig_index[P.MAP[bones[k]]])(order)
    return (Pts.astype(np.float32), N.astype(np.float32),
            tris.astype(np.int32), JI.astype(np.uint8),
            JW.astype(np.float32), kind.astype(np.uint8))


def measure(Pts, kind):
    """Bind-space measurements (mm) for the report / DESIGN.md."""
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
    # Head/mask, neck (mask kind below jaw), traps/shoulders, torso.
    out['mask_y1500'] = width(1500, [MASK])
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
    # Visible neck: mask-ellipsoid bottom (jaw) minus trap line at
    # |x|~90 (top of torso/mask surface there, head ellipsoid excluded
    # by requiring |x| in 75..105 and y < 1520).
    sel = (np.abs(mm[:, 0]) > 75) & (np.abs(mm[:, 0]) < 105) & \
        (mm[:, 1] < 1520) & np.isin(kind, [MASK, TORSO])
    out['trap_line_y_at_x90'] = round(float(mm[sel, 1].max())) \
        if sel.any() else None
    # Jaw = bottom pole of the mask ellipsoid (x~0, z~14), not the
    # natural neck surface below it.
    sel = (kind == MASK) & (np.abs(mm[:, 0]) < 20) & \
        (np.abs(mm[:, 2] - 14) < 25) & (mm[:, 1] > 1450)
    out['jaw_bottom_y'] = round(float(mm[sel, 1].min())) if sel.any() \
        else None
    if out['trap_line_y_at_x90'] and out['jaw_bottom_y']:
        out['visible_neck_mm'] = out['jaw_bottom_y'] - \
            out['trap_line_y_at_x90']
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', nargs='?',
                    default=os.path.expanduser(
                        '~/workspace/tools/mpfb2/src/mpfb/data'))
    ap.add_argument('rig_glb', nargs='?',
                    default=os.path.join(ROOT, 'out/scans/Carla.glb'))
    ap.add_argument('--variant', default='final', choices=VARIANTS)
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--outdir', default=os.path.join(ROOT, 'out',
                                                     'methods', 'a'))
    args = ap.parse_args()
    P.DATA = args.data
    j, bin_ = P.read_glb(args.rig_glb)
    names, world, rig = P.rig_joints(j, bin_)
    par = VARIANTS[args.variant]
    os.makedirs(args.outdir, exist_ok=True)
    report = {}
    for person_id in args.people.split(','):
        Pts, N, tris, JI, JW, kind = build(person_id, rig, names, par)
        path = os.path.join(args.outdir, person_id + '.npz')
        np.savez_compressed(path, Pts=Pts, N=N, tris=tris, JI=JI, JW=JW,
                            kind=kind)
        kinds = {int(k): int((kind == k).sum()) for k in np.unique(kind)}
        m = measure(Pts, kind)
        report[person_id] = m
        print(person_id, len(Pts), 'verts', len(tris), 'tris', kinds)
        print(' ', json.dumps(m))
    with open(os.path.join(args.outdir, 'measurements.json'), 'w') as f:
        json.dump({'variant': args.variant, 'people': report}, f, indent=1)


if __name__ == '__main__':
    main()

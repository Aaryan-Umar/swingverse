#!/usr/bin/env python3
"""Method B: fresh anatomical FFH suit shell + baked atlas.

  python3 scripts/suit-bake/method-b.py [--variant final|iter1|iter2|iter3]
      [--people spidermiles,peter,...] [--mpfb DIR] [--rig GLB] [--out DIR]

Why a rebuild, not another tweak of shell.py: Nathan rejected the current
shell for having no visible neck and weird pecs. Probing the raw transfer
shows why -- bone-by-bone transfer onto the game rig (person.py) puts the
chest front ~178mm ahead of the skeleton line while the face front is at
~128mm and the back at only ~-40mm, the torso top rises to y1562 (above
the chin), and the torso-kind chest is only ~250mm wide with the armpit
gap filled by stretched triangles. No local smoothing fixes proportions
that wrong; the surface has to be re-proportioned against an explicit
anatomy spec.

Method B therefore keeps only the transfer *approach* (MPFB2 CC0 base body
shaped by scripts/people/<id>.json, moved bone by bone onto the game
skeleton with person.py's primitives, so skinning/animation still fit)
and then rebuilds the proportions from scratch:

  1. Section normalisation. The transferred trunk's half-width and
     front/back depth are measured per height bin, then remapped onto a
     target section table (below) taken from Nathan's reference
     (~/workspace/user/media_library/image/image-8c26748f.jpeg, measured
     by silhouette: head 159mm, jaw/neck ~115mm, deltoid outer ~465mm,
     trap line through (x,y) = (55,1535) (102,1505) (140,1485)
     (190,1466) in bind mm at ~1760mm figure height). Chest front ends
     ~108mm, back ~-104mm: the chest no longer protrudes past the face.
  2. Neck/head columns remapped onto target ellipses: head 160mm wide,
     neck ~108mm (0.68x head), throat front ~58mm, chin ~80mm.
  3. An explicit trap/clavicle top line caps the trunk surface: front
     (clavicle) line from the suprasternal notch y1478 sloping to the
     shoulder points, back (trapezius) line higher, following the
     reference silhouette. Jaw bottom ~1545 minus notch 1478 leaves
     ~65mm of visible neck, as in the reference.
  4. Deltoid caps as ellipsoid blends over the shoulder joints (outer
     point x232, top y1460), arms/legs thickened radially around their
     bind axes, then subtle muscle relief only: pecs +6mm with a sternum
     groove and under-pec shadow, abs +3mm, clavicle ridge +3.5mm,
     lats/spine groove at the back. Relief is deliberately small; the
     reference reads as muscle under cloth, not armour plate.
  5. Fitted offset along normals (2.5-4mm by region), vertex clustering
     (finer at mask/gloves/boots), raised lens rims and web-shooter
     bands appended, weights smoothed over edges and reweighted
     anatomically (traps stay with spine/clavicle, neck blends
     spine->neck->head, deltoid shares clavicle/upperarm).

Outputs (parent integrates; this script edits nothing under src/):
  out/methods/b/<person>.npz   Pts,N,tris,JI,JW,kind (kind 35-40, the
                               SHELLTORSO..SHELLMASK paint groups)
  out/methods/b/atlas-albedo.png, atlas-normal.png
                               1024px, same anatomical chart layout as
                               ffh.py / layers.js ffhUV, repainted from
                               the reference: narrower red torso with
                               black side wedges, pale fine webbing
                               grid, small gunmetal chest emblem, white
                               back emblem, diagonal forearm band, red
                               fingers, high red boots. Normal map has
                               roughness in alpha, as ffh.py's does.
  out/methods/b/measurements.json

Only MPFB2 data files and this repo's own person configs are read. No
code or assets from any other swingverse fork.
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import person as P

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
# Rook has no person.py config (she is the scan); athletic build in her
# proportions, as shell.py also assumes.
ROOK = {'macro': {'gender': 0, 'age': 0.42, 'muscle': 0.62, 'weight': 0.4,
                  'height': 0.5, 'proportions': 0.62, 'african': 0.7,
                  'asian': 0.05, 'caucasian': 0.25}, 'targets': {}}
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40

# Iteration presets. iter1..3 are the recorded render iterations; final
# is the shipped parameter set (see out/shots-suits/method-b-iter*).
VARIANTS = {
    'iter1': dict(neck_hw=1.00, trap_drop=0.0, pec=1.00, deltoid=1.00,
                  chest_hw=1.00, head_hw=1.00, arm=1.00),
    'iter2': dict(neck_hw=0.96, trap_drop=6.0, pec=0.80, deltoid=1.04,
                  chest_hw=1.00, head_hw=0.99, arm=1.02),
    'iter3': dict(neck_hw=0.98, trap_drop=10.0, pec=0.65, deltoid=1.02,
                  chest_hw=1.01, head_hw=0.99, arm=1.01),
    'final': dict(neck_hw=0.98, trap_drop=10.0, pec=0.50, deltoid=1.02,
                  chest_hw=1.01, head_hw=0.99, arm=1.01),
}

# ------------------------------------------------------------- anatomy spec
# Trunk target sections, bind mm: (y, torso half-width, front z, back z).
# Male values; gender/muscle adjustments applied in section_targets().
TRUNK_SECTIONS = [
    (1460, 162, 88, -96), (1440, 168, 96, -100), (1400, 174, 104, -104),
    (1360, 172, 108, -106), (1320, 168, 110, -104), (1280, 162, 104, -102),
    (1240, 156, 98, -98), (1200, 150, 94, -94), (1160, 142, 92, -92),
    (1120, 139, 90, -90), (1080, 143, 90, -92), (1040, 148, 94, -96),
    (1000, 148, 100, -102), (960, 150, 102, -104), (920, 146, 98, -100),
    (880, 140, 90, -92),
]
# Head/neck target ellipses: (y, half-width, front z, back z). Jaw at
# 1545, neck column 1490-1530, crown taper above 1700.
HEAD_SECTIONS = [
    (1740, 52, 62, -58), (1720, 66, 80, -76), (1700, 74, 92, -88),
    (1680, 79, 100, -96), (1660, 80, 104, -100), (1640, 80, 106, -100),
    (1620, 79, 107, -98), (1600, 78, 108, -96), (1580, 76, 106, -92),
    (1560, 70, 98, -84), (1545, 60, 82, -68), (1530, 55, 68, -58),
    (1510, 54, 60, -54), (1490, 55, 58, -54), (1470, 58, 60, -56),
    (1450, 66, 66, -62),
]

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def interp_profile(y, pts):
    xs = np.array([q[0] for q in pts], float)
    return np.interp(y, xs, np.array([q[1] for q in pts], float))

# ------------------------------------------------------------------ transfer
def transfer(cfg, rig):
    """Shaped MakeHuman body on the player's bind pose (person.py approach)."""
    V, VT, F, FT, G = P.build(cfg['macro'], cfg.get('targets', {}).items())
    J = P.joints(V)
    tris = []
    for f, g in zip(F, G):
        if g != 'body':
            continue
        tris += [[f[0], f[1], f[2]]] if len(f) == 3 else [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]
    W = P.skin()
    bones = list(P.MAP)
    Wm = np.zeros((len(V), len(bones)))
    for k, bname in enumerate(bones):
        for vi, w in W.get(bname, []):
            Wm[vi, k] += w
    girth = cfg.get('girth', {})
    eyeL = V[P.members('helper-l-eye')].mean(0)
    eyeR = V[P.members('helper-r-eye')].mean(0)
    Ms = []
    for bname in bones:
        rb = P.MAP[bname]
        H, T = J[bname][0], J[P.MH_TAIL[bname]][0] if bname in P.MH_TAIL else J[bname][1]
        h = rig[rb]
        t = rig[P.TAIL[rb]] if rb in P.TAIL else h + (T - H)
        if bname == 'Root':
            M = np.eye(4); M[:3, 3] = h - H; Ms.append(M); continue
        if bname == 'head':
            src_mid, dst_mid = (eyeL + eyeR) / 2, (rig['eye_l'] + rig['eye_r']) / 2
            k = np.linalg.norm(rig['eye_l'] - rig['eye_r']) / np.linalg.norm(eyeL - eyeR) \
                * cfg.get('head_scale', 1)
            Ms.append(P.similarity(src_mid, dst_mid, (eyeL - eyeR, T - H),
                                   (rig['eye_l'] - rig['eye_r'], t - h), k))
            continue
        sec = None
        if bname.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')):
            s = bname[-1]
            sec = (J[f'index_01_{s}'][0] - J[f'pinky_01_{s}'][0],
                   rig[f'index_01_{s}'] - rig[f'pinky_01_{s}'])
        elif bname in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01'):
            sec = (J['thigh_l'][0] - J['thigh_r'][0], rig['upperleg_l'] - rig['upperleg_r'])
        g = girth.get(bname, girth.get(bname.rsplit('_', 1)[0] if bname[-2] == '_' else bname, 1.0))
        Ms.append(P.bone_matrix(H, T, h, t, *(sec or (None, None)), girth=g))
    Ms = np.array(Ms)
    tot = Wm.sum(1, keepdims=True); tot[tot == 0] = 1
    Wn = Wm / tot
    out = np.einsum('vb,bij,vj->vi', Wn, Ms, np.c_[V, np.ones(len(V))])[:, :3]
    dominant = np.array([P.MAP[bones[k]] for k in np.argmax(Wn, 1)])
    tris = np.array(tris)
    used = sorted({i for t in tris for i in t})
    remap = -np.ones(len(out), int); remap[used] = np.arange(len(used))
    return out[used], remap[tris], Wn[used], bones, dominant[used]

def classify(Pts, dominant):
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
        elif d.startswith(('upperleg', 'lowerleg')):
            kind[i] = LEG
    return kind

def normals(Pts, tris):
    N = np.zeros_like(Pts)
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(N, tris[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)

def laplacian(Pts, tris, sel, passes, lam):
    P_ = Pts.copy()
    edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    for _ in range(passes):
        acc = np.zeros_like(P_); cnt = np.zeros(len(P_))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], P_[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        avg = acc / np.maximum(cnt, 1)[:, None]
        P_[sel] += lam * (avg[sel] - P_[sel])
    return P_

# ------------------------------------------------------- section normalising
def measured_profile(mm, sel, ys):
    """Raw (half-width, front, back) of the selected surface per height."""
    hw, fr, bk = [], [], []
    for y in ys:
        s = sel & (np.abs(mm[:, 1] - y) < 18)
        if s.sum() < 8:
            hw.append(np.nan); fr.append(np.nan); bk.append(np.nan); continue
        # Extremes, not percentiles: face/chest topology is dense, the
        # back surface sparse, so percentiles badly under-read depth.
        hw.append(np.abs(mm[s, 0]).max())
        fr.append(mm[s, 2].max())
        bk.append(mm[s, 2].min())
    out = []
    ys_arr = np.array(ys, float)
    order = np.argsort(ys_arr)          # tables are descending; interp
    for arr in (hw, fr, bk):            # needs ascending xp
        a = np.array(arr, float)
        ok = ~np.isnan(a)
        a = np.interp(ys_arr, ys_arr[ok][np.argsort(ys_arr[ok])],
                      a[ok][np.argsort(ys_arr[ok])])
        a = np.convolve(np.pad(a, 1, mode='edge'), [0.25, 0.5, 0.25], 'valid')
        out.append(a)
    return out  # hw, front, back at ys

def section_targets(cfg, var):
    g = cfg['macro'].get('gender', 1.0)          # 1 male, 0 female
    f = 1 - g
    mus = cfg['macro'].get('muscle', 0.55) - 0.55
    rows = []
    for y, hw, fr, bk in TRUNK_SECTIONS:
        chest = ss(1500, 1380, y) * ss(1080, 1200, y)     # chest band
        waist = ss(1240, 1140, y) * ss(1000, 1080, y)
        hips = ss(1040, 960, y)
        hw *= (1 - 0.08 * f * chest - 0.10 * f * waist + 0.00 * f * hips)
        hw *= 1 + 0.06 * mus * chest
        hw *= var['chest_hw'] if y >= 1240 else 1.0
        fr *= 1 - 0.06 * f
        bk *= 1 - 0.04 * f
        rows.append((y, hw, fr, bk))
    return rows

def remap_sections(Pts, kind, cfg, var):
    """Trunk surface onto the target sections; neighbouring shoulder /
    pelvis surface follows with a fade so the armpit and hip joins do
    not tear."""
    mm = Pts * 1000
    ys = [r[0] for r in TRUNK_SECTIONS]
    raw_hw, raw_fr, raw_bk = measured_profile(mm, kind == TORSO, ys)
    tgt = section_targets(cfg, var)
    t_hw = np.array([r[1] for r in tgt]); t_fr = np.array([r[2] for r in tgt])
    t_bk = np.array([r[3] for r in tgt])
    y = mm[:, 1]
    # Per-vertex scale/shift interpolated over height (sections sorted
    # descending in the table; np.interp needs ascending).
    def prof(vals):
        return np.interp(y, ys[::-1], vals[::-1])
    sx = np.clip(prof(t_hw) / np.maximum(prof(raw_hw), 40), 0.82, 1.48)
    # z: affine map raw front/back -> target front/back.
    rf, rb, tf, tb = prof(raw_fr), prof(raw_bk), prof(t_fr), prof(t_bk)
    az = (tf - tb) / np.maximum(rf - rb, 60)
    bz = tf - az * rf
    # Who moves, and how much.
    w = np.zeros(len(Pts))
    w[kind == TORSO] = ss(850, 940, y[kind == TORSO])          # fade at crotch
    prox_arm = (kind == ARM) & (np.abs(mm[:, 0]) < 270) & (y > 1240)
    w[prox_arm] = 0.75 * ss(270, 190, np.abs(mm[prox_arm, 0]))
    pelvis = (kind == LEG) & (y > 855)
    w[pelvis] = 0.18 * ss(855, 960, y[pelvis])
    out = Pts.copy()
    out[:, 0] = Pts[:, 0] * (1 + w * (sx - 1))
    z_new = (az * mm[:, 2] + bz) / 1000
    out[:, 2] = Pts[:, 2] * (1 - w) + z_new * w
    return out

def remap_head_neck(Pts, kind, cfg, var):
    """Mask surface onto target head/neck ellipses. Trap flare vertices
    (|x| large, low y) are left for the top-line cap."""
    mm = Pts * 1000
    ys = [r[0] for r in HEAD_SECTIONS]
    raw_hw, raw_fr, raw_bk = measured_profile(mm, kind == MASK, ys)
    g = cfg['macro'].get('gender', 1.0); f = 1 - g
    t_hw, t_fr, t_bk = [], [], []
    for yy, hw, fr, bk in HEAD_SECTIONS:
        neck = ss(1580, 1520, yy)
        hw *= (1 - 0.04 * f) * (var['head_hw'] if yy > 1560 else var['neck_hw'] * (1 - 0.08 * f * neck))
        t_hw.append(hw); t_fr.append(fr * (1 - 0.03 * f)); t_bk.append(bk)
    y = mm[:, 1]
    def prof(vals):
        return np.interp(y, ys[::-1], np.array(vals, float)[::-1])
    sx = np.clip(prof(t_hw) / np.maximum(prof(raw_hw), 30), 0.60, 1.25)
    rf, rb, tf, tb = prof(raw_fr), prof(raw_bk), prof(t_fr), prof(t_bk)
    az = (tf - tb) / np.maximum(rf - rb, 50)
    bz = tf - az * rf
    w = np.zeros(len(Pts))
    m = kind == MASK
    # Full strength on the column/head, fading on the trap flare.
    w[m] = 0.92 * ss(110, 78, np.abs(mm[m, 0])) + 0.08
    w[m] *= ss(1435, 1470, y[m])
    out = Pts.copy()
    out[:, 0] = Pts[:, 0] * (1 + w * (sx - 1))
    z_new = (az * mm[:, 2] + bz) / 1000
    out[:, 2] = Pts[:, 2] * (1 - w) + z_new * w
    return out

def trap_top_line(Pts, kind, var):
    """Cap trunk/shoulder surface on the reference trap/clavicle line.

    Front line (clavicle): notch y1478 at centre, sloping down-out.
    Back line (trapezius silhouette): y1538 at the neck, through the
    measured reference points. Blended by frontness; soft cap so the
    surface rounds over the line instead of creasing."""
    mm = Pts * 1000
    ax = np.abs(mm[:, 0]); y = mm[:, 1]
    front_line = 1478 - var['trap_drop'] - 0.34 * np.maximum(0, ax - 42)
    back_line = 1538 - var['trap_drop'] - 0.52 * np.maximum(0, ax - 52) \
        + 0.10 * np.maximum(0, ax - 150)          # flatten toward deltoid
    frontness = np.clip((mm[:, 2] + 10) / 45, 0, 1)
    limit = back_line * (1 - frontness) + front_line * frontness
    # Mask-kind surface is head/neck column only (trap flare was
    # reclassified to TORSO); capping it would drag the jaw down.
    sel = ((kind == TORSO) | ((kind == ARM) & (ax < 255))) & (y > 1330)
    out = Pts.copy()
    over = sel & (y > limit)
    out[over, 1] = (limit[over] + 11 * np.tanh((y[over] - limit[over]) / 11)) / 1000
    return out

# ------------------------------------------------------------ limb shaping
def thicken_arms(Pts, kind, cfg, var):
    """Radial thickening around the bind arm axis (shoulder-elbow-wrist)."""
    mus = cfg['macro'].get('muscle', 0.55) - 0.55
    out = Pts.copy()
    for sgn in (1, -1):
        axis = np.array([[sgn * 0.185, 1.400, 0.000],
                         [sgn * 0.332, 1.218, 0.010],
                         [sgn * 0.513, 1.035, 0.110]])
        sel = np.isin(kind, [ARM, GLOVE]) & (np.sign(Pts[:, 0]) == sgn)
        for i in np.where(sel)[0]:
            d = [np.linalg.norm(Pts[i] - axis[0]), np.linalg.norm(Pts[i] - axis[1])]
            a, b = (axis[0], axis[1]) if d[0] < d[1] else (axis[1], axis[2])
            t = np.clip(np.dot(Pts[i] - a, b - a) / np.dot(b - a, b - a), 0, 1)
            c = a + (b - a) * t
            ax = abs(Pts[i, 0]) * 1000
            if kind[i] == GLOVE:
                f = 1.02
            elif ax < 330:
                f = 1.10 + 0.10 * mus
            else:
                f = 1.07 + 0.08 * mus
            f = 1 + (f - 1) * var['arm']
            out[i] = c + (Pts[i] - c) * f
    return out

def thicken_legs(Pts, kind):
    out = Pts.copy()
    mm = Pts * 1000
    for sgn in (1, -1):
        sel = np.isin(kind, [LEG, BOOT]) & (np.sign(Pts[:, 0]) == sgn) & (mm[:, 1] > 120)
        cx = sgn * 0.098
        f = interp_profile(mm[sel, 1], [(120, 1.00), (300, 1.07), (420, 1.08),
                                         (520, 1.01), (700, 1.03), (900, 1.01), (990, 1.00)])
        out[sel, 0] = cx + (Pts[sel, 0] - cx) * f
        out[sel, 2] = Pts[sel, 2] * (1 + (f - 1) * 0.8)
    return out

def deltoid_caps(Pts, tris, kind, cfg, var):
    """Rounded deltoid mass over each shoulder joint: ellipsoid blend,
    centre (±188,1402), outer x232, top y1460, teardrop taper into the
    upper arm. Reference deltoid outer width 465mm."""
    g = cfg['macro'].get('gender', 1.0); f = 1 - g
    mus = cfg['macro'].get('muscle', 0.55) - 0.55
    out = Pts.copy()
    for side in (1, -1):
        centre = np.array([side * (0.188 - 0.014 * f), 1.406, 0.0])
        radii = np.array([0.045, 0.060, 0.057]) * var['deltoid'] \
            * (1 - 0.07 * f) * (1 + 0.05 * mus)
        sel = (((kind == ARM) & (np.abs(out[:, 0]) < 0.30)) |
               ((kind == TORSO) & (np.abs(out[:, 0]) > 0.135))) \
            & (np.sign(out[:, 0]) == side) & (out[:, 1] > 1.27)
        q = (out[sel] - centre) / radii
        d = np.linalg.norm(q, axis=1)
        surf = centre + q / np.maximum(d, 1e-6)[:, None] * radii
        low = np.clip(-q[:, 1], 0, 1)                    # teardrop taper
        surf[:, 0] -= side * 0.016 * low
        surf[:, 2] *= 1 - 0.26 * low
        amount = 0.62 * np.exp(-1.15 * np.maximum(0, d - 0.55) ** 2)
        amount = np.where(d < 1.8, amount, 0)
        out[sel] = out[sel] * (1 - amount[:, None]) + surf * amount[:, None]
    cap_sel = np.isin(kind, [TORSO, ARM]) & (out[:, 1] > 1.30) & (out[:, 1] < 1.54) \
        & (np.abs(out[:, 0]) > 0.10)
    return laplacian(out, tris, cap_sel, 3, 0.22)

def muscle_relief(Pts, kind, cfg, var):
    """Subtle pecs/abs/clavicles/lats. Amplitudes in mm, deliberately
    small: cloth over muscle, not a shelf (the rejected shell's pec
    bulge + groove was ~21mm of relief; this is ~9mm peak-to-groove)."""
    g = cfg['macro'].get('gender', 1.0); f = 1 - g
    mm = Pts * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    out = Pts.copy()
    front = (kind == TORSO) & (z > 25)
    pec_amp = 6.0 * var['pec'] * (1 - 0.55 * f)
    pec = np.exp(-((np.abs(x) - 78) / 96) ** 2) * np.exp(-((y - 1330) / 122) ** 2)
    sternum = np.exp(-(x / 24) ** 2) * np.exp(-((y - 1325) / 130) ** 2)
    under_pec = np.exp(-((y - 1246) / 30) ** 2) * ss(175, 120, np.abs(x))
    abs1 = np.exp(-((np.abs(x) - 50) / 56) ** 2) * np.exp(-((y - 1152) / 52) ** 2)
    abs2 = np.exp(-((np.abs(x) - 48) / 54) ** 2) * np.exp(-((y - 1078) / 48) ** 2)
    linea = np.exp(-(x / 16) ** 2) * np.exp(-((y - 1115) / 95) ** 2)
    # Clavicle ridge: distance to the segment (16,1464)-(138,1444).
    px, py = np.abs(x), y
    vx, vy = 122.0, -20.0
    t = np.clip(((px - 16) * vx + (py - 1464) * vy) / (vx * vx + vy * vy), 0, 1)
    clav_d = np.hypot(px - 16 - vx * t, py - 1464 - vy * t)
    clav = np.exp(-(clav_d / 15) ** 2)
    notch = np.exp(-(x / 30) ** 2) * np.exp(-((y - 1468) / 26) ** 2)
    dz = (pec_amp * pec - 3.0 * sternum - 0.6 * under_pec
          + 2.4 * abs1 + 2.1 * abs2 - 2.0 * linea
          + 2.4 * clav - 1.5 * notch)
    out[front, 2] += dz[front] / 1000
    back = (kind == TORSO) & (z < -25)
    lat = np.exp(-((np.abs(x) - 122) / 62) ** 2) * np.exp(-((y - 1272) / 150) ** 2)
    trap_diamond = np.exp(-((np.abs(x) - 62) / 66) ** 2) * np.exp(-((y - 1395) / 95) ** 2)
    spine = np.exp(-(x / 18) ** 2) * np.exp(-((y - 1260) / 230) ** 2)
    out[back, 2] -= (5.0 * lat + 3.0 * trap_diamond - 3.0 * spine)[back] / 1000
    return out

def mask_and_boots(Pts, tris, kind):
    """Soften face features under the mask cloth; boot toe box + sole."""
    out = Pts.copy()
    mm = Pts * 1000
    out = laplacian(out, tris, (kind == MASK) & (mm[:, 1] > 1540), 8, 0.35)
    mm = out * 1000
    head = (kind == MASK) & (mm[:, 1] > 1555)
    centre = np.array([0, 1.642, 0.002]); radii = np.array([0.080, 0.104, 0.103])
    q = (out[head] - centre) / radii
    surf = centre + q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6) * radii
    blend = np.where(out[head, 2] > 0.03, 0.74, 0.55)[:, None]
    out[head] = out[head] * (1 - blend) + surf * blend
    for side in (1, -1):
        sel = (kind == BOOT) & (mm[:, 1] < 105) & (np.sign(mm[:, 0]) == side)
        c = np.array([side * 0.094, 0.044, 0.050]); r = np.array([0.049, 0.050, 0.126])
        q = (out[sel] - c) / r
        surf = c + q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6) * r
        out[sel] = out[sel] * 0.40 + surf * 0.60
    sole = (kind == BOOT) & (out[:, 1] < 0.02)
    out[sole, 1] = np.maximum(out[sole, 1], 0.002)
    out[:, 1] = np.maximum(out[:, 1], 0.002)
    return out

# ------------------------------------------------------------------- weights
def smooth_weights(Wn, tris, passes=3, keep=0.55):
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

def anatomical_weights(Pts, Wn, kind, bones):
    """Traps stay with spine/clavicle when an arm raises; the neck blends
    spine->neck->head up its column; deltoid shares clavicle/upperarm so
    the shoulder joint does not pinch or drag the trap line."""
    W = Wn.copy(); mm = Pts * 1000
    col = {b: i for i, b in enumerate(bones)}
    for side, s in ((1, 'l'), (-1, 'r')):
        clav, arm = col[f'clavicle_{s}'], col[f'upperarm_{s}']
        spine, neck, head = col['spine_03'], col['neck_01'], col['head']
        trap = (kind == TORSO) & (np.sign(mm[:, 0]) == side) & (mm[:, 1] > 1330) \
            & (mm[:, 1] < 1560) & (np.abs(mm[:, 0]) > 32) & (np.abs(mm[:, 0]) < 235)
        target = np.zeros_like(W); target[:, spine] = 0.42; target[:, clav] = 0.58
        W[trap] = W[trap] * 0.35 + target[trap] * 0.65
        delt = (kind == ARM) & (np.sign(mm[:, 0]) == side) & (mm[:, 1] > 1270) \
            & (mm[:, 1] < 1510) & (np.abs(mm[:, 0]) < 265)
        target = np.zeros_like(W); target[:, arm] = 0.66; target[:, clav] = 0.34
        W[delt] = W[delt] * 0.4 + target[delt] * 0.6
    neckv = (kind == MASK) & (mm[:, 1] < 1565) & (np.abs(mm[:, 0]) < 85)
    target = np.zeros_like(W)
    t = np.clip((mm[neckv, 1] - 1445) / 125, 0, 1)
    target[neckv, col['spine_03']] = 0.28 * (1 - t)
    target[neckv, col['neck_01']] = 0.54
    target[neckv, col['head']] = 0.18 + 0.28 * t
    W[neckv] = W[neckv] * 0.3 + target[neckv] * 0.7
    return W / W.sum(1, keepdims=True)

# ----------------------------------------------------------------- finishing
def cluster(Pts, tris, Wn, kind):
    """Vertex-cluster to a web-sized mesh, finer at mask/gloves/boots.
    Winding of the first triangle with each corner set is preserved."""
    fine = np.isin(kind, [MASK, GLOVE, BOOT])
    cell = np.where(fine, 0.0055, 0.0085)
    keys = {}; remap = np.empty(len(Pts), int); reps = []
    for i, p in enumerate(Pts):
        key = (int(kind[i]),) + tuple(np.floor(p / cell[i]).astype(int))
        if key not in keys:
            keys[key] = len(reps); reps.append([])
        remap[i] = keys[key]; reps[keys[key]].append(i)
    n = len(reps)
    P2 = np.zeros((n, 3)); W2 = np.zeros((n, Wn.shape[1])); K2 = np.zeros(n, np.uint8)
    for r, members in enumerate(reps):
        P2[r] = Pts[members].mean(0)
        W2[r] = Wn[members].mean(0)
        K2[r] = kind[members[0]]
    seen = {}; kept = []
    for t in remap[tris]:
        if t[0] == t[1] or t[1] == t[2] or t[0] == t[2]:
            continue
        key = frozenset(t.tolist())
        if key not in seen:
            seen[key] = 1; kept.append(t)
    return P2, np.array(kept), W2 / W2.sum(1, keepdims=True), K2

def append_piece(Pts, tris, Wn, kind, pts, piece_tris, bone_weights, piece_kind):
    base = len(Pts)
    W = np.zeros((len(pts), Wn.shape[1]))
    for c, w in bone_weights:
        W[:, c] = w
    return (np.vstack([Pts, pts]), np.vstack([tris, np.array(piece_tris) + base]),
            np.vstack([Wn, W]), np.concatenate([kind, np.full(len(pts), piece_kind, np.uint8)]))

def lens_rims(Pts, tris, Wn, kind, bones):
    """Raised lens rims, reference-sized: 38x54mm lenses centred
    (±34,1624), tilted, sitting on the mask surface."""
    head = bones.index('head')
    for side in (1, -1):
        ring, seg = [], 30
        for i in range(seg):
            a = i / seg * 2 * np.pi
            lx, ly = np.cos(a) * 19, np.sin(a) * 27
            tilt = -0.40 * side
            x = side * 34 + lx * np.cos(tilt) - ly * np.sin(tilt) * side
            y = 1624 + lx * np.sin(tilt) * side + ly * np.cos(tilt)
            d = np.hypot(Pts[:, 0] * 1000 - x, Pts[:, 1] * 1000 - y)
            near = (d < 42) & (kind == MASK)
            z = (Pts[near, 2].max() * 1000 + 3.0) if near.any() else 100
            ring.append([x / 1000, y / 1000, z / 1000])
        ring = np.array(ring)
        centre = np.array([side * 34 / 1000, 1624 / 1000, ring[:, 2].mean()])
        inner = centre + (ring - centre) * np.array([0.80, 0.86, 1.0])
        inner[:, 2] += 0.0016
        skirt = ring.copy(); skirt[:, 2] -= 0.013
        pts = np.vstack([ring, inner, skirt])
        t = []
        for i in range(seg):
            j = (i + 1) % seg
            t += [[i, j, seg + j], [i, seg + j, seg + i]]
            t += [[2 * seg + i, 2 * seg + j, j], [2 * seg + i, j, i]]
        Pts, tris, Wn, kind = append_piece(Pts, tris, Wn, kind, pts, t,
                                           [(head, 1.0)], MASK)
    return Pts, tris, Wn, kind

def shooter_bands(Pts, tris, Wn, kind, bones, rig):
    for s in 'lr':
        hand = bones.index(f'hand_{s}'); fore = bones.index(f'lowerarm_{s}')
        wrist, elbow = rig[f'hand_{s}'], rig[f'lowerarm_{s}']
        axis = wrist - elbow; axis /= np.linalg.norm(axis)
        centre = wrist - axis * 0.035
        u = np.cross(axis, [0, 1, 0]); u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        seg, pts = 20, []
        for along, r in ((-0.012, 0.031), (0.0, 0.034), (0.012, 0.031)):
            for i in range(seg):
                a = i / seg * 2 * np.pi
                pts.append(centre + axis * along + (u * np.cos(a) + v * np.sin(a)) * r)
        t = []
        for row in range(2):
            for i in range(seg):
                j = (i + 1) % seg
                a, b = row * seg + i, row * seg + j
                t += [[a, b, b + seg], [a, b + seg, a + seg]]
        Pts, tris, Wn, kind = append_piece(Pts, tris, Wn, kind, np.array(pts), t,
                                           [(hand, 0.65), (fore, 0.35)], GLOVE)
    return Pts, tris, Wn, kind

def build_shell(person_id, rig, names, var):
    cfg = ROOK if person_id == 'rook' else json.load(
        open(os.path.join(ROOT, 'scripts/people', person_id + '.json')))
    Pts, tris, Wn, bones, dominant = transfer(cfg, rig)
    kind = classify(Pts, dominant)
    # Head-bone weights spill into the trapezius; that surface is trap,
    # not mask, and paints from the torso chart's red caps.
    mm0 = Pts * 1000
    kind[(kind == MASK) & (mm0[:, 1] < 1535) & (np.abs(mm0[:, 0]) > 60)] = TORSO
    # Shoulder-girdle surface classified ARM sits inside the arm chart's
    # |x|>=130 clamp and would sample the neighbouring chart; it is
    # trap/deltoid-root and paints from the torso caps.
    kind[(kind == ARM) & (np.abs(mm0[:, 0]) < 155) & (mm0[:, 1] > 1320)] = TORSO
    Wn = smooth_weights(Wn, tris)
    Pts = remap_sections(Pts, kind, cfg, var)
    Pts = remap_head_neck(Pts, kind, cfg, var)
    Pts = trap_top_line(Pts, kind, var)
    Pts = thicken_arms(Pts, kind, cfg, var)
    Pts = thicken_legs(Pts, kind)
    Pts = deltoid_caps(Pts, tris, kind, cfg, var)
    Pts = muscle_relief(Pts, kind, cfg, var)
    Pts = mask_and_boots(Pts, tris, kind)
    # Light overall smoothing, then re-assert the trap line (smoothing
    # lifts the surface back toward the chin if left alone).
    Pts = laplacian(Pts, tris, kind != GLOVE, 2, 0.16)
    Pts = trap_top_line(Pts, kind, var)
    Wn = anatomical_weights(Pts, Wn, kind, bones)
    # Fitted-clothing offset along normals.
    N = normals(Pts, tris)
    offset = np.where(kind == MASK, 0.0035,
              np.where(kind == BOOT, 0.004,
              np.where(kind == GLOVE, 0.003, 0.0025)))
    Pts = Pts + N * offset[:, None]
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    Pts, tris, Wn, kind = cluster(Pts, tris, Wn, kind)
    Pts, tris, Wn, kind = lens_rims(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = shooter_bands(Pts, tris, Wn, kind, bones, rig)
    used = sorted({i for t in tris for i in t})   # drop isolated verts
    remap = -np.ones(len(Pts), int); remap[used] = np.arange(len(used))
    Pts, Wn, kind, tris = Pts[used], Wn[used], kind[used], remap[tris]
    N = normals(Pts, tris)
    rig_index = {n: i for i, n in enumerate(names)}
    order = np.argsort(-Wn, 1)[:, :4]
    JW = np.take_along_axis(Wn, order, 1); JW /= JW.sum(1, keepdims=True)
    JI = np.vectorize(lambda k: rig_index[P.MAP[bones[k]]])(order).astype(np.uint8)
    return Pts, N, tris, JI, JW, kind

def measure(Pts, kind):
    mm = Pts * 1000
    def width(sel):
        return round(float(mm[sel, 0].max() - mm[sel, 0].min()), 1) if sel.sum() > 3 else None
    def depth(sel):
        return [round(float(mm[sel, 2].min()), 1), round(float(mm[sel, 2].max()), 1)] \
            if sel.sum() > 3 else None
    chin = mm[(kind == MASK) & (np.abs(mm[:, 0]) < 35) & (mm[:, 2] > 68)
              & (mm[:, 1] > 1500) & (mm[:, 1] < 1600), 1]
    notch = mm[(kind == TORSO) & (np.abs(mm[:, 0]) < 26) & (mm[:, 2] > 30), 1]
    trap_top = {}
    for lo, hi in [(40, 70), (85, 115), (125, 155), (175, 205)]:
        sel = (np.abs(mm[:, 0]) >= lo) & (np.abs(mm[:, 0]) < hi) & (mm[:, 1] < 1560) \
            & np.isin(kind, [TORSO, ARM])
        trap_top[f'x{lo}-{hi}'] = round(float(mm[sel, 1].max()), 1) if sel.sum() else None
    return {
        'height_mm': round(float(mm[:, 1].max()), 1),
        'head_width_mm': width((kind == MASK) & (mm[:, 1] > 1590) & (mm[:, 1] < 1690)),
        'jaw_width_mm': width((kind == MASK) & (np.abs(mm[:, 1] - 1545) < 14)),
        'neck_width_mm': width((kind == MASK) & (mm[:, 1] > 1495) & (mm[:, 1] < 1525)
                               & (np.abs(mm[:, 0]) < 85)),
        'neck_depth_mm': depth((kind == MASK) & (mm[:, 1] > 1495) & (mm[:, 1] < 1525)
                               & (np.abs(mm[:, 0]) < 85)),
        'chin_y_mm': round(float(chin.min()), 1) if len(chin) else None,
        'notch_y_mm': round(float(notch.max()), 1) if len(notch) else None,
        'visible_neck_front_mm': round(float(chin.min() - notch.max()), 1)
            if len(chin) and len(notch) else None,
        'trap_top_y_mm': trap_top,
        'deltoid_outer_width_mm': width(np.isin(kind, [TORSO, ARM])
                                        & (mm[:, 1] > 1390) & (mm[:, 1] < 1475)),
        'chest_width_mm': width((kind == TORSO) & (mm[:, 1] > 1295) & (mm[:, 1] < 1345)),
        'chest_depth_mm': depth((kind == TORSO) & (mm[:, 1] > 1295) & (mm[:, 1] < 1345)),
        'waist_width_mm': width((kind == TORSO) & (mm[:, 1] > 1095) & (mm[:, 1] < 1145)),
        'waist_depth_mm': depth((kind == TORSO) & (mm[:, 1] > 1095) & (mm[:, 1] < 1145)),
        'hips_width_mm': width(np.isin(kind, [TORSO, LEG])
                               & (mm[:, 1] > 925) & (mm[:, 1] < 995)),
        'hips_depth_mm': depth(np.isin(kind, [TORSO, LEG])
                               & (mm[:, 1] > 925) & (mm[:, 1] < 995)),
    }

# --------------------------------------------------------------------- atlas
# Same chart layout as ffh.py / layers.js ffhUV (1024x1024):
#   torso  (0,0,1024,400)    bArc -581..581, front centre -290, back +291,
#                            body y 1520..830
#   legs   (0,400,512,400)   two 256px halves, angle around leg, y 980..120
#   arms   (512,400,512,400) |x| 130..650, angle around arm axis
#   boots  (0,800,512,224)   x -210..210, z 180..-180
#   gloves (512,800,256,224) |x| 430..660, y 1120..840
#   mask   (768,800,256,224) head arc -283..283, y 1760..1480
# Repainted from the reference: the red torso is narrower than ffh.py's,
# black side wedges bite in under the pecs, webbing is a fine pale grid
# (the reference lines read light on red, not black), the chest emblem
# is small gunmetal with a silver edge, forearm band is diagonal, boots
# rise to just below the knee with a diagonal top edge.
W = H = 1024
RED = np.array([.545, .030, .042], np.float32)
RED_HI = np.array([.72, .075, .085], np.float32)
BLACK = np.array([.040, .042, .052], np.float32)
BLACK_HI = np.array([.125, .13, .155], np.float32)
PALE = np.array([.88, .52, .48], np.float32)      # webbing line on red
WHITE = np.array([.93, .94, .96], np.float32)
_rng = np.random.default_rng(11)

def mix(a, b, t):
    return a + (b - a) * t[..., None]

def value_noise(shape, scale):
    small = _rng.random((max(2, shape[0] // scale), max(2, shape[1] // scale))).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8)).resize(
        (shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255

def weave(shape, period=6.0):
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    return 0.5 + 0.5 * np.sin(xx * 2 * np.pi / period) * np.sin(yy * 2 * np.pi / period)

def red_cloth(shape):
    tone = 0.88 + 0.16 * value_noise(shape, 34) + 0.08 * weave(shape, 7)
    col = mix(RED[None, None, :] * np.ones(shape + (1,), np.float32),
              RED_HI[None, None, :], np.clip(value_noise(shape, 110) * 0.75, 0, 1))
    return (col * tone[..., None]).astype(np.float32), (weave(shape, 7) * 0.5).astype(np.float32)

def black_cloth(shape, rib_period=9.0):
    """Blue-black panels: fine horizontal ribs + faint honeycomb, as the
    reference's black cloth (much subtler than ffh.py's checker)."""
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    rib = 0.5 + 0.5 * np.sin(yy * 2 * np.pi / rib_period)
    cell = np.abs(np.sin(xx * 0.30) * np.sin((yy + xx * 0.5) * 0.26))
    tone = 0.94 + 0.05 * rib + 0.035 * cell
    tone *= 0.90 + 0.20 * value_noise(shape, 30)
    col = BLACK[None, None, :] * tone[..., None] \
        + BLACK_HI[None, None, :] * (rib[..., None] * 0.16 + cell[..., None] * 0.10)
    hgt = rib * 0.34 + cell * 0.14 + weave(shape, 6) * 0.42
    return col.astype(np.float32), hgt.astype(np.float32)

def web_grid(u, v, spacing_u=34.0, spacing_v=37.0, curve=14.0):
    """Fine anatomical web grid: verticals bow outward, horizontals sag.
    Returns line coverage in [0,1] (distance in mm)."""
    uu = u + curve * np.sin(v / 210.0)
    du = np.abs((uu / spacing_u) % 1 - 0.5) * spacing_u
    vv = v + 10.0 * np.cos(u / 260.0)
    dv = np.abs((vv / spacing_v) % 1 - 0.5) * spacing_v
    d = np.minimum(du, dv)
    return ss(1.5, 0.5, d), d

def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)

def spider(bx, by, cx, cy, scale):
    """Spider emblem SDF (mm). Thinner, longer legs than ffh.py's, closer
    to the reference's small chest emblem."""
    px, py = (bx - cx) / scale, (by - cy) / scale
    qx = np.abs(px)
    d = np.minimum((np.hypot(px / 15, (py + 4) / 40) - 1) * 15,
                   (np.hypot(px / 11, (py - 46) / 15) - 1) * 11)
    for ax, ay, bx2, by2, w in [(10, 32, 50, 64, 5.6), (50, 64, 86, 56, 3.4),
                                (12, 18, 58, 38, 5.6), (58, 38, 88, 16, 3.4),
                                (12, 0, 60, -2, 5.6), (60, -2, 90, -30, 3.4),
                                (9, -22, 44, -54, 5.2), (44, -54, 68, -94, 3.2)]:
        d = np.minimum(d, seg_d(qx, py, ax, ay, bx2, by2) - w)
    return d * scale

def wrap_x(col, hgt, rgh, n=10):
    for arr in (col, hgt, rgh):
        left = arr[:, :n].copy(); right = arr[:, -n:].copy()
        t = np.linspace(0, 1, n, dtype=np.float32)
        tt = t[None, :, None] if arr.ndim == 3 else t[None, :]
        arr[:, :n] = left * (1 - tt * 0.5) + right[:, ::-1] * (tt * 0.5)
        arr[:, -n:] = right * (1 - tt[:, ::-1] * 0.5) + left[:, ::-1] * (tt[:, ::-1] * 0.5)
    return col, hgt, rgh

def bake_atlas():
    albedo = np.zeros((H, W, 3), np.float32)
    height = np.zeros((H, W), np.float32)
    rough = np.full((H, W), 0.62, np.float32)
    charts = []   # (rect, wrap_axis) for per-chart normal computation

    def put(rect, col, hgt, rgh, wrap='x'):
        x, y, w, h = rect
        albedo[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh
        charts.append((rect, wrap))

    # ---- torso
    b = np.linspace(-581, 581, 1024, dtype=np.float32)[None, :].repeat(400, 0)
    y = np.linspace(1520, 830, 400, dtype=np.float32)[:, None].repeat(1024, 1)
    front, back = -290.0, 291.0
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt = black_cloth((400, 1024))
    rgh = np.full((400, 1024), 0.68, np.float32)
    # Red front panel: boundary (arc mm from front centre) by height --
    # wide over the pecs, black wedge bites in below, narrow at waist.
    bound = np.interp(y, [830, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520],
                      [120, 128, 136, 140, 150, 164, 188, 214, 226]).astype(np.float32)
    bottom = 958 + 0.42 * df                       # V point at the belt
    panel = ss(bound + 6, bound - 6, df) * ss(bottom - 8, bottom + 10, y)
    caps = ss(1338, 1388, y) * ss(478, 362, df)    # red over traps/deltoid root
    yoke = ss(1352, 1400, y) * ss(478, 368, db)    # red back yoke
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt = red_cloth((400, 1024))
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + 0.50 * red_mask
    # Pale fine webbing over the red (front grid centred on the emblem,
    # back grid on the yoke), groove in the height map.
    for cx, cy in [(front, 1352), (back, 1420)]:
        line, _ = web_grid(b - cx, y - cy, 38, 42)
        near = ss(430, 300, np.abs(b - cx))
        g = line * red_mask * near
        col = mix(col, PALE, g * 0.17)
        col = mix(col, np.array([.16, .025, .03], np.float32), g * 0.16)
        hgt -= g * 0.30
    # Panel seam + thin red piping where red meets black.
    edge = ss(0.14, 0.02, np.abs(red_mask - 0.5)) * ss(1520, 1492, y)
    col *= 1 - edge[..., None] * 0.42
    hgt -= edge * 0.65
    pipe = ss(0.30, 0.16, np.abs(red_mask - 0.5)) * ss(0.02, 0.10, np.abs(red_mask - 0.5))
    col = mix(col, RED_HI, pipe * ss(1400, 1300, y) * 0.5)
    # Belt: black band sides/back with a red stripe; red point over front.
    belt = ss(1006, 1018, y) * ss(1062, 1050, y) * ss(104, 150, df)
    col = mix(col, np.array([.035, .037, .048], np.float32), belt * 0.92)
    stripe = ss(7, 3, np.abs(y - 1034)) * belt
    col = mix(col, RED, stripe * 0.9)
    hgt += belt * 0.22 - stripe * 0.1
    rgh = rgh * (1 - belt) + 0.44 * belt
    brief = ss(6, 2.5, np.abs(y - (966 - 40 * ss(0, 180, np.minimum(df, db))))) * ss(1006, 986, y)
    col *= 1 - brief[..., None] * 0.40
    hgt -= brief * 0.5
    # Baked AO: under-pec, ab lines, side falloff (geometry relief is
    # subtle, so the atlas carries the muscle read like the reference).
    ao = 1 - 0.03 * ss(30, 10, np.abs(y - 1246)) * ss(180, 70, df)
    ao *= 1 - 0.09 * ss(13, 4, np.abs(y - 1150)) * ss(130, 45, df)
    ao *= 1 - 0.10 * ss(13, 4, np.abs(y - 1078)) * ss(120, 45, df)
    ao *= 1 - 0.08 * ss(15, 5, df) * ss(1420, 1300, y)          # sternum
    ao *= 0.84 + 0.16 * np.cos(np.clip((b - front) / 581, -1, 1) * np.pi / 2) ** 2
    col *= ao[..., None]
    # Emblems: small gunmetal chest spider, silver edge; big white back.
    sd = spider(b, y, front, 1360, 0.32)
    col = mix(col, np.array([.46, .48, .52], np.float32), ss(1.8, 0.4, sd))
    col = mix(col, np.array([.08, .08, .11], np.float32), ss(0.9, -0.9, sd))
    hgt += ss(2.2, -2.2, sd) * 0.55
    rgh = rgh * (1 - ss(2.2, -2.2, sd)) + 0.30 * ss(2.2, -2.2, sd)
    sd = spider((b - back) * 0.55 + back, (y - 1300) * 1.05 + 1300, back, 1300, 0.80)
    cover = ss(2.6, -2.6, sd)
    col = mix(col, WHITE, cover)
    hgt += cover * 0.6
    rgh = rgh * (1 - cover) + 0.32 * cover
    col, hgt, rgh = wrap_x(col, hgt, rgh)
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---- legs (two halves)
    for side_i in range(2):
        ang = np.linspace(-np.pi, np.pi, 256, dtype=np.float32)[None, :].repeat(400, 0)
        ly = np.linspace(980, 120, 400, dtype=np.float32)[:, None].repeat(256, 1)
        col, hgt = black_cloth((400, 256), rib_period=7.0)
        rgh = np.full((400, 256), 0.70, np.float32)
        col *= (0.82 + 0.30 * np.cos(ang) ** 2)[..., None]
        # Thigh/knee seams, diagonal hip seam.
        for seam_y in (512, 762):
            seam = ss(8, 3, np.abs(ly - seam_y)) * ss(-0.4, 0.5, np.cos(ang))
            col *= 1 - seam[..., None] * 0.38; hgt -= seam * 0.55
        hip = ss(7, 3, np.abs(ly - (905 - 55 * np.cos(ang)))) * ss(0.2, 0.8, np.cos(ang))
        col *= 1 - hip[..., None] * 0.35; hgt -= hip * 0.5
        # Red boot shaft, diagonal top edge (higher at front), black band.
        top = 392 + 16 * np.cos(ang)
        boot = ss(top + 8, top - 8, ly)
        rcol, rhgt = red_cloth((400, 256))
        line, _ = web_grid(ang * 62, ly - 300, 30, 34)
        rcol = mix(rcol, PALE, line * 0.26)
        col = mix(col, rcol * 0.88, boot)
        hgt = hgt * (1 - boot) + rhgt * boot
        rgh = rgh * (1 - boot) + 0.44 * boot
        band = ss(15, 6, np.abs(ly - (top + 4)))
        col = mix(col, np.array([.035, .037, .048], np.float32), band * 0.88)
        hgt += band * 0.28
        col, hgt, rgh = wrap_x(col, hgt, rgh, 8)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---- arms
    ax = np.linspace(130, 650, 512, dtype=np.float32)[None, :].repeat(400, 0)
    az = np.linspace(np.pi, -np.pi, 400, dtype=np.float32)[:, None].repeat(512, 1)
    col, hgt = black_cloth((400, 512), rib_period=8.0)
    rgh = np.full((400, 512), 0.68, np.float32)
    col *= (0.82 + 0.30 * np.cos(az) ** 2)[..., None]
    rcol, rhgt = red_cloth((400, 512))
    cap = ss(270, 240, ax)                                   # red deltoid cap
    band_c = 440 + 26 * np.sin(az)                           # diagonal forearm band
    band = ss(24, 15, np.abs(ax - band_c))
    stripe = ss(8, 3.5, np.abs(ax - band_c))
    red_mask = np.clip(cap + band, 0, 1)
    line, _ = web_grid(ax - 150, az * 48, 30, 34)
    rcol = mix(rcol, PALE, line * 0.28)
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + 0.50 * red_mask
    col = mix(col, np.array([.03, .03, .04], np.float32), stripe * band * 0.9)
    seam = ss(7, 3, np.abs(ax - 256))
    col *= 1 - seam[..., None] * 0.4; hgt -= seam * 0.55
    shooter = ss(488, 500, ax) * ss(530, 518, ax)            # web-shooter band
    col = mix(col, np.array([.085, .085, .105], np.float32), shooter * 0.92)
    col = mix(col, RED_HI, ss(9, 4, np.abs(ax - 509)) * ss(0.7, 0.25, np.abs(az)) * 0.9)
    hgt += shooter * 0.75
    rgh = rgh * (1 - shooter) + 0.35 * shooter
    put((512, 400, 512, 400), col, hgt, rgh, wrap='y')

    # ---- boots (foot chart)
    bx = np.linspace(-210, 210, 512, dtype=np.float32)[None, :].repeat(224, 0)
    bz = np.linspace(180, -180, 224, dtype=np.float32)[:, None].repeat(512, 1)
    col, hgt = red_cloth((224, 512))
    rgh = np.full((224, 512), 0.44, np.float32)
    line, _ = web_grid(bx, bz, 30, 34)
    col = mix(col, PALE, line * 0.13)
    col *= (0.80 + 0.28 * ss(-140, 140, bz))[..., None]
    toe = ss(92, 148, bz)
    col = mix(col, RED * 0.74, toe * 0.65)
    seam = ss(8, 3, np.abs(bz - 86)) * ss(55, 125, np.abs(bx))
    col *= 1 - seam[..., None] * 0.38; hgt -= seam * 0.55
    put((0, 800, 512, 224), col, hgt, rgh, wrap=None)

    # ---- gloves: black palm/back, red fingers (reference)
    gx = np.linspace(430, 660, 256, dtype=np.float32)[None, :].repeat(224, 0)
    gy = np.linspace(1120, 840, 224, dtype=np.float32)[:, None].repeat(256, 1)
    col, hgt = black_cloth((224, 256))
    rgh = np.full((224, 256), 0.60, np.float32)
    rcol, rhgt = red_cloth((224, 256))
    fingers = ss(548, 578, gx + 14 * np.sin((gy - 980) / 60.0))
    line, _ = web_grid(gx - 560, gy - 980, 26, 30)
    rcol = mix(rcol, PALE, line * 0.24)
    col = mix(col, rcol, fingers)
    hgt = hgt * (1 - fingers) + rhgt * fingers
    rgh = rgh * (1 - fingers) + 0.48 * fingers
    knuckle = ss(8, 2.5, np.abs(gx - 560)) + 0.6 * ss(7, 2.5, np.abs(gx - 596))
    col *= 1 - knuckle[..., None] * 0.33; hgt -= knuckle * 0.45
    put((512, 800, 256, 224), col, hgt, rgh, wrap=None)

    # ---- mask (head + neck column; bottom rows are the red neck)
    mx = np.linspace(-283, 283, 256, dtype=np.float32)[None, :].repeat(224, 0)
    my = np.linspace(1760, 1480, 224, dtype=np.float32)[:, None].repeat(256, 1)
    col, hgt = red_cloth((224, 256))
    rgh = np.full((224, 256), 0.50, np.float32)
    line, _ = web_grid(mx, my - 1624, 30, 33, curve=8.0)
    col = mix(col, PALE, line * 0.16)
    col = mix(col, np.array([.16, .025, .03], np.float32), line * 0.14)
    hgt -= line * 0.28
    col, hgt, rgh = wrap_x(col, hgt, rgh, 8)
    put((768, 800, 256, 224), col, hgt, rgh)

    # ---- normal map, per chart (no gradient bleed across chart edges),
    # roughness in alpha.
    normal_img = np.zeros((H, W, 4), np.float32)
    normal_img[..., 2] = 1.0
    for (x, y, w, h), wrap in charts:
        tile = height[y:y + h, x:x + w]
        blurred = np.asarray(Image.fromarray(
            ((tile - tile.min()) / (np.ptp(tile) + 1e-6) * 255).astype(np.uint8)
        ).filter(ImageFilter.GaussianBlur(0.7)), np.float32) / 255
        if wrap == 'x':
            gx_ = (np.roll(blurred, -1, 1) - np.roll(blurred, 1, 1)) / 2
            gy_ = np.gradient(blurred, axis=0)
        elif wrap == 'y':
            gx_ = np.gradient(blurred, axis=1)
            gy_ = (np.roll(blurred, -1, 0) - np.roll(blurred, 1, 0)) / 2
        else:
            gy_, gx_ = np.gradient(blurred)
        strength = 2.4
        n = np.dstack([-gx_ * strength, gy_ * strength, np.ones_like(gx_)]).astype(np.float32)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal_img[y:y + h, x:x + w, :3] = n * 0.5 + 0.5
    normal_img[..., 3] = rough
    return albedo, normal_img

# ---------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--variant', default='final', choices=sorted(VARIANTS))
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--mpfb', default=os.path.expanduser(
        '~/workspace/tools/mpfb2/src/mpfb/data'))
    ap.add_argument('--rig', default=os.path.join(ROOT, 'out/scans/Carla.glb'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'out/methods/b'))
    ap.add_argument('--no-atlas', action='store_true')
    args = ap.parse_args()
    var = VARIANTS[args.variant]
    P.DATA = args.mpfb
    j, bin_ = P.read_glb(args.rig)
    names, world, rig = P.rig_joints(j, bin_)
    os.makedirs(args.out, exist_ok=True)
    suffix = '' if args.variant == 'final' else '-' + args.variant
    measurements = {}
    for person_id in args.people.split(','):
        Pts, N, tris, JI, JW, kind = build_shell(person_id, rig, names, var)
        path = os.path.join(args.out, person_id + suffix + '.npz')
        np.savez_compressed(path, Pts=Pts.astype(np.float32), N=N.astype(np.float32),
                            tris=tris.astype(np.int32), JI=JI, JW=JW.astype(np.float32),
                            kind=kind)
        measurements[person_id] = measure(Pts, kind)
        kinds = {int(k): int((kind == k).sum()) for k in np.unique(kind)}
        print(person_id, len(Pts), 'verts', len(tris), 'tris', 'kinds', kinds, '->', path)
        print(' ', json.dumps(measurements[person_id]))
    if args.variant == 'final':
        with open(os.path.join(args.out, 'measurements.json'), 'w') as fh:
            json.dump(measurements, fh, indent=1)
    if not args.no_atlas:
        albedo, normal_img = bake_atlas()
        for name, img in [('atlas-albedo.png', albedo), ('atlas-normal.png', normal_img)]:
            path = os.path.join(args.out, name)
            Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
            print('atlas', path, os.path.getsize(path), 'bytes')

if __name__ == '__main__':
    main()

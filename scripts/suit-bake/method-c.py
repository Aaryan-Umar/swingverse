#!/usr/bin/env python3
"""Method C: Blender projection/bake Far From Home suit variant.

  python3 scripts/suit-bake/method-c.py [--iter N] [--final]
      [--people spidermiles,peter,...] [--bake] [--renders]

Pipeline (parent integrates; this script writes only out/methods/c/ and
out/shots-suits/method-c-*.png, never src/player/*):

1. Geometry: person.py / shell.py transfer of the CC0 MPFB2 base body
   onto the game skeleton, fitted garment offset along normals, then a
   Method-C reshape whose whole point is fixing Nathan's rejection of
   the current shell ("no neck, weird pecs"):
   - trap line capped on a slope that starts LOW at the neck base
     (front y~1468mm, back ~1492) and falls to the shoulder points,
     instead of rising to the jaw;
   - neck enforced to a measured half-width profile (~46mm, vs head
     half-width ~76mm and jaw ~55mm) with the throat pulled back;
   - head narrowed/depth-compressed and jaw tapered so mask -> neck
     reads as a transition, not a ball on a trapezoid;
   - NO pec/abs bulge or centre groove (that made the shelf); the
     MPFB2 muscle chest is kept, only recentred in z (the spine
     transfer shifts the torso ~65mm forward and protrudes the
     clavicle front to the chin) and capped to a side-profile
     front-z curve measured from the reference.
   Reference proportions measured from Nathan's image (design source
   only; no reference pixels are read by this script): head width
   .090 of height, shoulder outer .263, chest ~.168, waist .143,
   neck ~.050, emblem centre .20 down from crown, belt .44, boot
   top .82. At game height 1737mm: head 157, shoulders 456,
   chest 292, waist 248, neck 87mm.

2. Design: the FFH panel design as an analytic function of bind-space
   anatomical coordinates (panel splits, emblem, belt, forearm band,
   boots, webbing), returning albedo + height + roughness. Evaluated
   per corner on a twice-subdivided copy (~3mm spacing).

3. Blender bake (method-c-blender.py, headless Cycles): the subdivided
   design-painted mesh is projection-baked (selected-to-active EMIT)
   onto the low shell's anatomical UVs -- the exact ffhUV chart layout
   of src/player/layers.js / ffh.py (1024x1024: torso 0,0,1024,400;
   legs 0,400,512,400; arms 512,400,512,400; boots 0,800,512,224;
   gloves 512,800,256,224; mask 768,800,256,224). A displaced copy
   (height function along normals: webbing grooves, seams, emblem
   relief, black-panel ribbing) is normal-baked the same way, plus an
   AO bake multiplied in mildly and a roughness bake into the normal
   map's alpha (matching ffh.py). Faces crossing a chart wrap seam are
   dropped from the bake target and filled by the bake margin +
   dilation; each target face takes its majority kind's chart for all
   corners so kind boundaries cannot streak across charts.
   Lenses are NOT baked (layers.js maskPaint draws them, blinking);
   they are painted only into the render vertex colours.

Outputs: out/methods/c/<person>.npz (Pts,N,tris,JI,JW,kind 35-40,
plus UV and joint_names), atlas-albedo.png, atlas-normal.png,
measurements.json; renders out/shots-suits/method-c-iter<N>-*.png and
method-c-final-*.png.
"""
import argparse, json, os, subprocess, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
import person as P
import shell as S

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/c')
SHOTS = os.path.join(ROOT, 'out/shots-suits')
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']

# Iteration parameter sets. iter1: first C reshape (conservative).
# iter2/3/final filled in as renders are judged; final = best set.
PARAMS = {
    1: dict(trap_front=1482, trap_back=1504, trap_slope=0.30,
            neck_half=50, head_sx=0.95, head_sz=0.88, jaw_half=60,
            chest_fx=1.16, deltoid_amt=0.60, deltoid_y=1412,
            arm_f=1.22, leg_f=1.10, zcap=1.0),
    2: dict(trap_front=1468, trap_back=1492, trap_slope=0.38,
            neck_half=46, head_sx=0.92, head_sz=0.84, jaw_half=55,
            chest_fx=1.18, deltoid_amt=0.55, deltoid_y=1402,
            arm_f=1.20, leg_f=1.09, zcap=1.0),
    3: dict(trap_front=1460, trap_back=1486, trap_slope=0.30,
            neck_half=45, head_sx=0.98, head_sz=0.85, jaw_half=57,
            chest_fx=1.17, deltoid_amt=0.52, deltoid_y=1392,
            arm_f=1.19, leg_f=1.08, zcap=0.97),
}
PARAMS['final'] = dict(PARAMS[3], trap_front=1456, trap_back=1482,
                       neck_half=43)

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def interp(y, pts):
    return np.interp(y, [q[0] for q in pts], [q[1] for q in pts])

# ------------------------------------------------------------- geometry
def reshape_c(Pts, kind, gender, prm):
    """Method-C proportions. All mm logic on a copy, returned metres."""
    P_ = Pts.copy(); mm = P_ * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    torso, mask = kind == TORSO, kind == MASK
    male = gender  # 1 male .. 0 female in MPFB2 macros
    # Torso width: chest/hips up a little, waist kept. Depth recentred:
    # raw transfer chest front z~165, back z~-34 (shifted +65 forward).
    fx = interp(y, [(800, 1.04), (950, 1.02), (1050, 0.94), (1150, 1.02),
                    (1250, prm['chest_fx']), (1350, prm['chest_fx']),
                    (1420, 1.10), (1500, 1.02)])
    fx = 1 + (fx - 1) * (0.72 + 0.28 * male)
    P_[torso, 0] *= fx[torso]
    shift = interp(y, [(850, 34), (980, 42), (1100, 47), (1250, 50),
                       (1400, 54), (1520, 52)])
    dscale = interp(y, [(850, 0.98), (1100, 0.97), (1350, 0.98), (1520, 0.94)])
    P_[torso, 2] = (z[torso] - shift[torso]) * dscale[torso] / 1000
    # Side-profile cap on the chest/clavicle front: no shelf reaching
    # the chin. Smooth (tanh) compression above the profile curve.
    mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    zmax = interp(y, [(950, 96), (1050, 90), (1150, 92), (1250, 102),
                      (1330, 106), (1400, 96), (1450, 82), (1500, 62),
                      (1540, 52)]) * prm['zcap']
    over = torso & (z > zmax)
    P_[over, 2] = (zmax[over] + 14 * np.tanh((z[over] - zmax[over]) / 14)) / 1000
    # Back: keep a lat sweep, cap the trapezius hump behind the neck.
    zmin = interp(y, [(1100, -88), (1300, -96), (1420, -92), (1500, -70)])
    under = torso & (z < zmin) & (y > 1050)
    P_[under, 2] = (zmin[under] - 12 * np.tanh((zmin[under] - z[under]) / 12)) / 1000
    # Trap slope cap: top line falls from a low neck base to the
    # shoulder points. This is the neck fix -- the previous shell's
    # cap sat ~20mm higher and flatter, meeting the jaw.
    mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    ax = np.abs(x)
    front = np.clip((z + 20) / 90, 0, 1)
    base = prm['trap_back'] * (1 - front) + prm['trap_front'] * front
    limit = base - prm['trap_slope'] * np.maximum(0, ax - 42)
    over = torso & (y > limit)
    P_[over, 1] = (limit[over] + 15 * np.tanh((y[over] - limit[over]) / 15)) / 1000
    # Head + neck: narrow/depth-compress the mask, taper the jaw, then
    # enforce the neck half-width profile bin by bin.
    mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    head = mask & (y >= 1565)
    P_[head, 0] *= prm['head_sx']
    P_[mask, 2] = ((z[mask] - 16) * prm['head_sz'] + 4) / 1000
    # Jaw taper: half-width eases from head to jaw_half at y1560.
    jaw = mask & (y > 1500) & (y < 1600)
    target = interp(y, [(1500, prm['neck_half'] + 4), (1545, prm['jaw_half']),
                        (1580, prm['jaw_half'] + 16), (1600, 78)])
    cur = np.zeros(len(y))
    for lo in range(1490, 1610, 10):
        sel = jaw & (y >= lo) & (y < lo + 10)
        if sel.any():
            cur[sel] = np.abs(x[sel]).max()
    scale = np.where(cur > 0, np.minimum(1.0, target / np.maximum(cur, 1)), 1.0)
    P_[jaw, 0] *= scale[jaw]
    # Neck proper (below jaw): enforce half-width, pull throat back.
    mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    neck = mask & (y < 1545)
    nh = interp(y, [(1430, prm['neck_half'] + 7), (1470, prm['neck_half'] + 2),
                    (1500, prm['neck_half']), (1530, prm['neck_half'] + 2),
                    (1545, prm['jaw_half'] - 4)]) * (0.92 + 0.08 * male)
    cur = np.zeros(len(y))
    for lo in range(1420, 1550, 10):
        sel = neck & (y >= lo) & (y < lo + 10)
        if sel.any():
            cur[sel] = np.abs(x[sel]).max()
    scale = np.where(cur > 0, np.minimum(1.0, nh / np.maximum(cur, 1)), 1.0)
    P_[neck, 0] *= scale[neck]
    throat = neck & (z > 30)
    zcap_n = interp(y, [(1430, 58), (1480, 46), (1520, 44), (1545, 58)])
    over = throat & (z > zcap_n)
    P_[over, 2] = (zcap_n[over] + 10 * np.tanh((z[over] - zcap_n[over]) / 10)) / 1000
    # Arms/gloves and legs/boots: mild thickening around their axes.
    mm = P_ * 1000
    for sgn in (1, -1):
        axis = np.array([[sgn * 0.190, 1.438, 0.0], [sgn * 0.365, 1.210, 0.015],
                         [sgn * 0.538, 1.008, 0.028]])
        sel = np.isin(kind, [ARM, GLOVE]) & (np.sign(P_[:, 0]) == sgn)
        for i in np.where(sel)[0]:
            a, b = (axis[0], axis[1]) if np.linalg.norm(P_[i] - axis[0]) < \
                np.linalg.norm(P_[i] - axis[1]) else (axis[1], axis[2])
            t = np.clip(np.dot(P_[i] - a, b - a) / np.dot(b - a, b - a), 0, 1)
            c = a + (b - a) * t
            f = prm['arm_f'] if kind[i] == ARM else 1.10
            P_[i] = c + (P_[i] - c) * f
            P_[i, 0] += sgn * 0.010 * np.clip((abs(P_[i, 0]) - 0.19) / 0.35, 0, 1)
        sel = np.isin(kind, [LEG, BOOT]) & (np.sign(P_[:, 0]) == sgn)
        cx = sgn * 0.092
        f = np.where(mm[:, 1] > 600, prm['leg_f'], prm['leg_f'] - 0.02)
        P_[sel, 0] = cx + (P_[sel, 0] - cx) * f[sel] + sgn * 0.005
        P_[sel, 2] *= 1.08
    P_[:, 1] = np.maximum(P_[:, 1], 0.002)
    return P_

def deltoid_c(Pts, tris, kind, prm):
    """Rounded deltoid caps, lower and softer than shell.py's."""
    P_ = Pts.copy()
    for side in (1, -1):
        centre = np.array([side * 0.176, prm['deltoid_y'] / 1000, 0.0])
        radii = np.array([0.050, 0.052, 0.056])
        sel = ((kind == ARM) | ((kind == TORSO) & (np.abs(P_[:, 0]) > 0.145))) & \
              (np.sign(P_[:, 0]) == side)
        q = (P_[sel] - centre) / radii
        d = np.linalg.norm(q, axis=1)
        surf = centre + q / np.maximum(d, 1e-6)[:, None] * radii
        low = np.clip(-q[:, 1], 0, 1)
        surf[:, 0] -= side * 0.018 * low
        surf[:, 2] *= 1 - 0.28 * low
        amount = prm['deltoid_amt'] * np.exp(-1.25 * np.maximum(0, d - 0.55) ** 2)
        amount = np.where(d < 1.7, amount, 0)
        P_[sel] = P_[sel] * (1 - amount[:, None]) + surf * amount[:, None]
    cap = np.isin(kind, [TORSO, ARM]) & (P_[:, 1] > 1.30) & (P_[:, 1] < 1.54) & \
          (np.abs(P_[:, 0]) > 0.10)
    return S.smooth_positions(P_, tris, cap, 4, 0.26)

def final_sculpt(Pts, kind, gender, prm):
    """Trap cap + jaw/neck profiles re-applied AFTER all smoothing and
    deltoid work (Laplacian passes otherwise pull the trap line back
    up to the jaw and re-widen the neck -- measured on iter1)."""
    P_ = Pts.copy()
    torso, mask = kind == TORSO, kind == MASK
    male = gender
    for _ in range(2):
        mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
        ax = np.abs(x)
        front = np.clip((z + 20) / 90, 0, 1)
        base = prm['trap_back'] * (1 - front) + prm['trap_front'] * front
        limit = base - prm['trap_slope'] * np.maximum(0, ax - 42)
        over = torso & (y > limit)
        P_[over, 1] = (limit[over] + 12 * np.tanh((y[over] - limit[over]) / 12)) / 1000
        # Shoulder/deltoid humps (ARM kind) must obey the same slope
        # or they rise beside the jaw and fill the neck (iter1 front).
        arm_limit = prm['trap_front'] + 16 - prm['trap_slope'] * np.maximum(0, ax - 42)
        over = (kind == ARM) & (y > arm_limit) & (ax < 250)
        P_[over, 1] = (arm_limit[over] + 12 * np.tanh((y[over] - arm_limit[over]) / 12)) / 1000
        mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
        # Jaw + neck half-width profile, enforced bin by bin.
        sel_all = mask & (y > 1420) & (y < 1600)
        target = interp(y, [(1430, prm['neck_half'] + 7), (1470, prm['neck_half'] + 2),
                            (1500, prm['neck_half']), (1530, prm['neck_half'] + 2),
                            (1545, prm['jaw_half'] - 4), (1560, prm['jaw_half']),
                            (1580, prm['jaw_half'] + 14), (1600, 78)])
        target = target * (0.94 + 0.06 * male)
        cur = np.zeros(len(y))
        for lo in range(1420, 1600, 10):
            sel = sel_all & (y >= lo) & (y < lo + 10)
            if sel.any():
                cur[sel] = np.abs(x[sel]).max()
        scale = np.where(cur > 0, np.minimum(1.0, target / np.maximum(cur, 1)), 1.0)
        P_[sel_all, 0] *= scale[sel_all]
        mm = P_ * 1000; y, z = mm[:, 1], mm[:, 2]
        throat = mask & (y < 1545) & (z > 30)
        zcap_n = interp(y, [(1430, 58), (1480, 46), (1520, 44), (1545, 58)])
        over = throat & (z > zcap_n)
        P_[over, 2] = (zcap_n[over] + 10 * np.tanh((z[over] - zcap_n[over]) / 10)) / 1000
    mm = P_ * 1000; x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    front_t = torso & (z > 25)
    pec = np.exp(-((np.abs(x) - 82) / 78) ** 2) * np.exp(-((y - 1322) / 88) ** 2)
    groove = np.exp(-(x / 22) ** 2) * np.exp(-((y - 1318) / 130) ** 2)
    absb = np.exp(-((np.abs(x) - 50) / 56) ** 2) * np.exp(-((y - 1152) / 100) ** 2)
    P_[front_t, 2] += (0.005 * pec[front_t] - 0.0035 * groove[front_t] +
                        0.003 * absb[front_t])
    return P_

def build_c(person_id, rig, names, prm):
    cfg = S.ROOK if person_id == 'rook' else json.load(
        open(os.path.join(ROOT, 'scripts/people', person_id + '.json')))
    Pts, tris, Wn, bones, dominant = S.transfer(cfg, rig, names)
    used = sorted({i for t in tris for i in t})
    remap = -np.ones(len(Pts), int); remap[used] = np.arange(len(used))
    Pts, Wn, dominant = Pts[used], Wn[used], dominant[used]
    tris = remap[tris]
    Wn = S.smooth_weights(Wn, tris)
    kind = S.classify(Pts, dominant)
    N = S.normals(Pts, tris)
    offset = np.where(kind == MASK, 0.004, np.where(kind == BOOT, 0.005, 0.0028))
    Pts = Pts + N * offset[:, None]
    sole = (kind == BOOT) & (Pts[:, 1] < 0.02)
    Pts[sole, 1] = np.maximum(Pts[sole, 1], 0.002)
    Pts = S.smooth_positions(Pts, tris, kind == MASK, 5, 0.34)
    Pts = S.ellipsoid_blend(Pts, kind == MASK, np.array([0, 1.632, 0.006]),
                            np.array([0.077, 0.113, 0.093]), 0.60)
    for side in (1, -1):
        sel = (kind == BOOT) & (Pts[:, 1] < 0.10) & (np.sign(Pts[:, 0]) == side)
        Pts = S.ellipsoid_blend(Pts, sel, np.array([side * 0.092, 0.042, 0.052]),
                                np.array([0.050, 0.050, 0.128]), 0.45)
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    trap_sel = (Pts[:, 1] > 1.32) & (Pts[:, 1] < 1.58) & (np.abs(Pts[:, 0]) < 0.30)
    Pts = S.smooth_positions(Pts, tris, trap_sel, 5, 0.30)
    Pts = reshape_c(Pts, kind, cfg['macro'].get('gender', 1.0), prm)
    Pts = S.smooth_positions(Pts, tris, trap_sel, 3, 0.20)
    # Light chest smoothing only -- heavy passes flattened the pecs
    # into the rejected shelf.
    chest_sel = (kind == TORSO) & (Pts[:, 1] > 1.16) & (Pts[:, 1] < 1.50)
    Pts = S.smooth_positions(Pts, tris, chest_sel, 3, 0.18)
    Pts = deltoid_c(Pts, tris, kind, prm)
    Pts = S.smooth_positions(Pts, tris, np.ones(len(Pts), bool), 2, 0.12)
    Pts = final_sculpt(Pts, kind, cfg['macro'].get('gender', 1.0), prm)
    Wn = S.shoulder_weights(Pts, Wn, kind, bones)
    Pts, tris, Wn, kind = S.lens_rims(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = S.shooter_bands(Pts, tris, Wn, kind, bones, rig)
    Pts, tris, Wn, kind = S.cluster(Pts, tris, Wn, kind)
    tris = S.fix_winding(Pts, tris)
    N = S.normals(Pts, tris)
    rig_index = {n: i for i, n in enumerate(names)}
    order = np.argsort(-Wn, 1)[:, :4]
    JW = np.take_along_axis(Wn, order, 1); JW /= JW.sum(1, keepdims=True)
    JI = np.vectorize(lambda k: rig_index[P.MAP[bones[k]]])(order).astype(np.uint8)
    return Pts, N, tris, JI, JW.astype(np.float32), kind

def measure(Pts, kind):
    mm = Pts * 1000
    def width(y, kinds=None, band=16):
        sel = np.abs(mm[:, 1] - y) < band
        if kinds is not None:
            sel &= np.isin(kind, kinds)
        return round(float(mm[sel, 0].max() - mm[sel, 0].min())) if sel.any() else None
    def zrange(y, kinds, band=16):
        sel = (np.abs(mm[:, 1] - y) < band) & np.isin(kind, kinds)
        return [round(float(mm[sel, 2].min())), round(float(mm[sel, 2].max()))]
    # Trap top height in x bins (front half), neck/head widths.
    trap = {}
    for lo, hi in [(40, 70), (90, 130), (150, 200)]:
        sel = np.isin(kind, [TORSO, ARM]) & (np.abs(mm[:, 0]) >= lo) & \
              (np.abs(mm[:, 0]) < hi) & (mm[:, 2] > 0) & (mm[:, 1] > 1300)
        trap[f'x{lo}-{hi}'] = round(float(mm[sel, 1].max())) if sel.any() else None
    head = kind == MASK
    return {
        'height_mm': round(float(mm[:, 1].max())),
        'head_width_mm': width(1630, [MASK], 40),
        'head_depth_mm': int(zrange(1630, [MASK], 40)[1] - zrange(1630, [MASK], 40)[0]),
        'jaw_width_1560_mm': width(1560, [MASK], 12),
        'neck_width_1500_mm': width(1500, [MASK], 12),
        'neck_width_1470_mm': width(1470, [MASK], 12),
        'shoulder_outer_mm': width(1440, None, 30),
        'chest_torso_1310_mm': width(1310, [TORSO]),
        'waist_torso_1080_mm': width(1080, [TORSO]),
        'hips_torso_980_mm': width(980, [TORSO]),
        'chest_z_1310_mm': zrange(1310, [TORSO]),
        'clavicle_z_1450_mm': zrange(1450, [TORSO]),
        'trap_top_front_y_mm': trap,
        'verts': int(len(Pts)), 'tris': int(len(tris_global[0])) if tris_global else None,
    }
tris_global = []

# --------------------------------------------------------------- design
RED = np.array([0.63, 0.048, 0.068]); RED_D = np.array([0.44, 0.035, 0.05])
BLACK = np.array([0.055, 0.055, 0.068]); BLACK_HI = np.array([0.16, 0.16, 0.19])
WHITE = np.array([0.93, 0.94, 0.96]); SILVER = np.array([0.55, 0.57, 0.62])

def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)

def spider_d(bx, by, cx, cy, scale):
    px, py = (bx - cx) / scale, (by - cy) / scale
    qx = np.abs(px)
    d = np.minimum((np.hypot(px / 17, (py + 6) / 42) - 1) * 17,
                   (np.hypot(px / 13, (py - 48) / 16) - 1) * 13)
    for ax, ay, bx2, by2, w in [(12, 30, 54, 60, 7.), (54, 60, 88, 50, 4.2),
                                (14, 18, 62, 34, 7.), (62, 34, 90, 10, 4.2),
                                (14, -2, 64, -6, 7.), (64, -6, 92, -34, 4.2),
                                (10, -24, 48, -52, 6.4), (48, -52, 74, -92, 3.8)]:
        d = np.minimum(d, seg_d(qx, py, ax, ay, bx2, by2) - w)
    return d * scale

def web_groove(bx, by, cx, cy, spacing):
    dx, dy = bx - cx, (by - cy) * 0.82
    r = np.hypot(dx, dy)
    rings = np.abs((r / spacing) % 1 - 0.5) * spacing
    spokes = np.abs((np.arctan2(dy, dx) / (2 * np.pi) * 12) % 1 - 0.5) * \
        np.maximum(r, 36) * 0.524
    return ss(2.4, 0.9, np.minimum(rings, spokes))

def design(mm, kind):
    """Analytic FFH design at bind-space points (mm). Returns
    albedo sRGB (n,3), height mm (n,), roughness (n,)."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    n = len(mm)
    col = np.tile(BLACK, (n, 1)).astype(np.float64)
    hgt = np.zeros(n); rough = np.full(n, 0.62)
    arc = np.arctan2(x, z) * 185.0          # 0 front centre, +-581 back
    df, db = np.abs(arc), 581 - np.abs(arc)
    # Black panel texture: fine horizontal ribbing + honeycomb-ish cells.
    rib = 0.5 + 0.5 * np.sin(y * 1.35)
    cell = np.abs(np.sin(x * 0.55) * np.sin((y + x * 0.5) * 0.48))
    black = BLACK[None, :] * (0.85 + 0.30 * rib[:, None]) + \
        BLACK_HI[None, :] * (0.16 * cell[:, None])
    col[:] = black
    hgt += 0.16 * rib + 0.10 * cell
    red_tone = 0.96 + 0.04 * np.sin(y * 0.9 + x * 0.4)
    red = np.clip(RED[None, :] * red_tone[:, None] +
                  (RED - RED_D)[None, :] * 0.25 * ss(1200, 1450, y)[:, None], 0, 1)

    def paint(sel, colour, rough_v, h=0.0):
        col[sel] = colour[sel] if colour.ndim == 2 else colour
        rough[sel] = rough_v
        hgt[sel] += h

    # ---- torso
    sel = kind == TORSO
    if sel.any():
        # Red front panel: wide over pecs, curving in under them to a
        # point at the belt (reference panel edge sweeps, not straight).
        half = interp(y, [(955, 8), (995, 98), (1030, 120), (1120, 128),
                          (1220, 144), (1310, 172), (1380, 184), (1450, 176),
                          (1520, 128)])
        panel = ss(half + 6, half - 6, df) * ss(953, 977, y)
        caps = ss(1352, 1400, y) * ss(390, 315, df)          # shoulder caps
        yoke = ss(1368, 1412, y) * ss(410, 330, db)          # back yoke
        redm = np.clip(panel + caps + yoke, 0, 1) * sel
        col[:] = col * (1 - redm[:, None]) + red * redm[:, None]
        rough[:] = rough * (1 - redm) + 0.48 * redm
        hgt += 0.10 * redm
        # Webbing over red, radial from emblem / back yoke.
        for cx, cy, sp in [(0, 1365, 44), (581, 1440, 46), (-581, 1440, 46)]:
            g = web_groove(arc, y, cx, cy, sp) * redm
            col[:] *= (1 - 0.20 * g[:, None])
            hgt -= 0.30 * g
        # Panel seam groove where red meets black.
        edge = ss(0.18, 0.02, np.abs(redm - 0.5)) * sel
        col[:] *= (1 - 0.42 * edge[:, None]); hgt -= 0.45 * edge
        # Belt: red band sides/back, black buckle blocks front-sides.
        belt = ss(998, 1010, y) * ss(1052, 1040, y) * ss(185, 235, df) * sel
        col[:] = col * (1 - belt[:, None]) + (red * 0.92) * belt[:, None]
        rough[:] = rough * (1 - belt) + 0.44 * belt; hgt += 0.22 * belt
        buckle = ss(30, 18, np.abs(df - 168)) * ss(1002, 1014, y) * \
            ss(1048, 1036, y) * sel
        col[:] = col * (1 - buckle[:, None]) + \
            np.array([0.05, 0.05, 0.07]) * buckle[:, None]
        hgt += 0.30 * buckle
        # Front emblem: small dark spider, silver rim, at sternum.
        sd = spider_d(x, y, 0, 1365, 0.42) + np.where(z > 40, 0, 999)
        cover = ss(1.6, -1.6, sd) * sel
        col[:] = col * (1 - cover[:, None]) + SILVER * 0.75 * cover[:, None]
        inner = ss(0.2, -2.6, sd) * sel
        col[:] = col * (1 - inner[:, None]) + \
            np.array([0.045, 0.04, 0.055]) * inner[:, None]
        hgt += 0.55 * cover; rough[:] = rough * (1 - cover) + 0.32 * cover
        # Back emblem: large white spider.
        sd = spider_d(x, y - 1290, 0, 0, 0.90) + np.where(z < -40, 0, 999)
        cover = ss(2.6, -2.6, sd) * sel
        col[:] = col * (1 - cover[:, None]) + WHITE * cover[:, None]
        hgt += 0.55 * cover; rough[:] = rough * (1 - cover) + 0.34 * cover
    # ---- arms: black, red cap, diagonal red forearm band, shooter
    sel = kind == ARM
    if sel.any():
        ax = np.abs(x)
        cap = ss(198, 174, ax) * sel
        band = ss(410, 426, ax) * ss(464, 448, ax) * sel
        redm = np.clip(cap + band, 0, 1)
        col[:] = col * (1 - redm[:, None]) + red * redm[:, None]
        rough[:] = rough * (1 - redm) + 0.48 * redm
        stripe = ss(10, 4, np.abs(ax - 437)) * band
        col[:] = col * (1 - stripe[:, None]) + \
            np.array([0.03, 0.03, 0.04]) * stripe[:, None]
        hgt -= 0.35 * stripe
        g = web_groove(ax, y, 170, 1400, 36) * cap
        col[:] *= (1 - 0.26 * g[:, None]); hgt -= 0.25 * g
        shooter = ss(492, 504, ax) * ss(534, 522, ax) * sel
        col[:] = col * (1 - shooter[:, None]) + \
            np.array([0.10, 0.10, 0.12]) * shooter[:, None]
        hgt += 0.7 * shooter; rough[:] = rough * (1 - shooter) + 0.34 * shooter
    # ---- legs: black ribbed, red boot shaft below mid-shin
    sel = kind == LEG
    if sel.any():
        boot = ss(398, 378, y) * sel
        col[:] = col * (1 - boot[:, None]) + (red * 0.86) * boot[:, None]
        rough[:] = rough * (1 - boot) + 0.44 * boot
        band = ss(15, 6, np.abs(y - 394)) * sel
        col[:] = col * (1 - band[:, None]) + \
            np.array([0.04, 0.04, 0.05]) * band[:, None]
        hgt += 0.28 * band
        for seam_y in (505, 760):
            seam = ss(9, 3, np.abs(y - seam_y)) * ss(-20, 40, z) * sel
            col[:] *= (1 - 0.36 * seam[:, None]); hgt -= 0.4 * seam
    # ---- boots: red, dark sole
    sel = kind == BOOT
    if sel.any():
        paint(sel, red * 0.88, 0.44)
        sole = ss(26, 10, y) * sel
        col[:] = col * (1 - sole[:, None]) + \
            np.array([0.05, 0.04, 0.045]) * sole[:, None]
        rough[:] = rough * (1 - sole) + 0.7 * sole
    # ---- gloves: black, red fingers
    sel = kind == GLOVE
    if sel.any():
        fing = ss(552, 582, np.abs(x)) * sel
        col[:] = col * (1 - fing[:, None]) + red * fing[:, None]
        rough[:] = rough * (1 - fing) + 0.48 * fing
        kn = ss(8, 2.5, np.abs(np.abs(x) - 560)) * sel
        col[:] *= (1 - 0.32 * kn[:, None]); hgt -= 0.4 * kn
    # ---- mask: red + webbing (lenses drawn by shader, not baked)
    sel = kind == MASK
    if sel.any():
        paint(sel, red, 0.48)
        harc = np.arctan2(x, z) * 90.0
        g = web_groove(harc, y, 0, 1622, 31) * sel
        col[:] *= (1 - 0.28 * g[:, None]); hgt -= 0.32 * g
    return np.clip(col, 0, 1), hgt, np.clip(rough, 0, 1)

def lens_overlay(mm, col):
    """White lenses for Blender renders only (never baked)."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    qx, qy = np.abs(x) - 37, y - 1628
    ca, sa = np.cos(-0.42), np.sin(-0.42)
    rx, ry = qx * ca - qy * sa, qx * sa + qy * ca
    d = np.hypot(rx / 19, ry / 26)
    rim = ss(1.22, 1.10, d) * ss(40, 62, z)
    lens = ss(1.04, 0.94, d) * ss(40, 62, z)
    col = col * (1 - rim[:, None]) + np.array([0.02, 0.02, 0.03]) * rim[:, None]
    col = col * (1 - lens[:, None]) + WHITE * lens[:, None]
    return col

# ------------------------------------------------------------------- UV
def ffh_uv(mm, kind):
    """layers.js ffhUV, vectorised. Returns (n,2) in [0,1]."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    u = np.zeros(len(mm)); v = np.zeros(len(mm))
    arc = np.arctan2(x, z) * 185.0
    sel = kind == TORSO
    b_arc = np.mod(arc[sel] - 290 + 581, 1162) - 581
    u[sel] = (b_arc + 581) / 1162
    v[sel] = 1 - (1520 - y[sel]) / 690 * 0.390625
    sel = kind == LEG
    side = (x[sel] >= 0).astype(float)
    cx = np.where(x[sel] < 0, -92, 92)
    ang = np.arctan2(x[sel] - cx, z[sel])
    u[sel] = (side * 256 + (ang + np.pi) / (2 * np.pi) * 256) / 1024
    v[sel] = 1 - (400 + (980 - y[sel]) / 860 * 400) / 1024
    sel = kind == ARM
    ax = np.clip(np.abs(x[sel]), 130, 650)
    axis_y = 1438 + (1008 - 1438) * np.clip((ax - 190) / 348, 0, 1)
    ang = np.arctan2(y[sel] - axis_y, z[sel] - 14)
    u[sel] = (512 + (ax - 130) / 520 * 512) / 1024
    v[sel] = 1 - (400 + (np.pi - ang) / (2 * np.pi) * 400) / 1024
    sel = kind == GLOVE
    u[sel] = (512 + (np.clip(np.abs(x[sel]), 430, 660) - 430) / 230 * 256) / 1024
    v[sel] = 1 - (800 + (1120 - np.clip(y[sel], 840, 1120)) / 280 * 224) / 1024
    sel = kind == BOOT
    u[sel] = (np.clip(x[sel], -210, 210) + 210) / 420 * 0.5
    v[sel] = 1 - (800 + (180 - np.clip(z[sel], -180, 180)) / 360 * 224) / 1024
    sel = kind == MASK
    harc = np.clip(np.arctan2(x[sel], z[sel]) * 90, -283, 283)
    u[sel] = (768 + (harc + 283) / 566 * 256) / 1024
    v[sel] = 1 - (800 + (1760 - np.clip(y[sel], 1480, 1760)) / 280 * 224) / 1024
    return np.stack([u, v], 1)

CHART_W = {TORSO: 1.0, LEG: 256 / 1024, ARM: 512 / 1024,
           GLOVE: 256 / 1024, BOOT: 512 / 1024, MASK: 256 / 1024}

def corner_data(Pts, tris, kind):
    """Per-corner UV + face kind for the bake target. Each face takes
    its majority kind's chart; wrap-seam faces are flagged for dropping
    from the bake target (margin/dilation fills them)."""
    fk = np.array([np.bincount(kind[t], minlength=41).argmax() for t in tris],
                  dtype=np.uint8)
    mm = Pts[tris].reshape(-1, 3) * 1000
    ck = np.repeat(fk, 3)
    uv = ffh_uv(mm, ck)
    uvf = uv.reshape(-1, 3, 2)
    span_u = uvf[:, :, 0].max(1) - uvf[:, :, 0].min(1)
    span_v = uvf[:, :, 1].max(1) - uvf[:, :, 1].min(1)
    cw = np.array([CHART_W[int(k)] for k in fk])
    seam = (span_u > 0.45 * cw) | (span_v > 0.30)
    return uv, fk, seam

def subdivide(Pts, tris, fk, levels=2):
    """Midpoint subdivision; face kind inherited. Returns verts, tris,
    face kinds."""
    for _ in range(levels):
        edges = {}
        new_pts = list(Pts)
        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in edges:
                edges[key] = len(new_pts)
                new_pts.append((Pts[a] + Pts[b]) / 2)
            return edges[key]
        new_tris, new_fk = [], []
        for t, k in zip(tris, fk):
            a, b, c = (int(v) for v in t)
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            new_tris += [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
            new_fk += [k] * 4
        Pts, tris, fk = np.array(new_pts), np.array(new_tris), np.array(new_fk)
    return Pts, tris, fk

def posed_down(Pts, JI, JW):
    """Arms-down pose for renders (like render-shell.mjs 'down'):
    rotate arm-chain verts about the shoulder by skin-weight share."""
    out = Pts.copy() * 1000
    for lo, hi, clav, pivot, sgn in [(23, 47, 22, (158, 1389), 1),
                                     (49, 73, 48, (-160, 1389), -1)]:
        share = np.zeros(len(out))
        for k in range(4):
            j, w = JI[:, k], JW[:, k]
            share += np.where((j >= lo) & (j <= hi), w, 0)
            share += np.where(j == clav, w * 0.25, 0)
        a = -0.61 * sgn * share
        c, s = np.cos(a), np.sin(a)
        dx, dy = out[:, 0] - pivot[0], out[:, 1] - pivot[1]
        out[:, 0] = pivot[0] + dx * c - dy * s
        out[:, 1] = pivot[1] + dx * s + dy * c
    return out / 1000

def to_blender(Pts):
    """Game (x right, y up, z front) -> Blender (x, -z, y)."""
    return np.stack([Pts[:, 0], -Pts[:, 2], Pts[:, 1]], 1).astype(np.float32)

def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def export_work(tag, person_id, Pts, N, tris, JI, JW, kind, bake=False):
    uv, fk, seam = corner_data(Pts, tris, kind)
    # Render colours on the low mesh (design + lenses), per corner.
    mm_c = Pts[tris].reshape(-1, 3) * 1000
    ck = np.repeat(fk, 3)
    col, _, _ = design(mm_c, ck)
    col = lens_overlay(mm_c, col)
    rPts, rTris, rFk = subdivide(Pts, tris, fk, levels=1)
    pPts, _, _ = subdivide(posed_down(Pts, JI, JW), tris, fk, levels=1)
    mm_r = rPts[rTris].reshape(-1, 3) * 1000
    col_r, _, _ = design(mm_r, np.repeat(rFk, 3))
    col_r = lens_overlay(mm_r, col_r)
    data = dict(
        low_verts=to_blender(Pts), low_tris=tris.astype(np.int32),
        low_uv=uv.astype(np.float32), seam_faces=seam,
        posed_verts=to_blender(pPts), render_tris=rTris.astype(np.int32),
        render_colors=srgb_to_linear(col_r).astype(np.float32),
    )
    if bake:
        sPts, sTris, sFk = subdivide(Pts, tris, fk, levels=2)
        sN = S.normals(sPts, sTris)
        mm_s = sPts[sTris].reshape(-1, 3) * 1000
        ck_s = np.repeat(sFk, 3)
        col_s, hgt_s, rough_s = design(mm_s, ck_s)
        # Displaced high-poly for the normal bake: height along the
        # (per-vertex averaged) normal, sampled per corner then averaged
        # back to verts so the mesh stays watertight.
        h_vert = np.zeros(len(sPts)); cnt = np.zeros(len(sPts))
        np.add.at(h_vert, sTris.ravel(), hgt_s); np.add.at(cnt, sTris.ravel(), 1)
        h_vert /= np.maximum(cnt, 1)
        hi = sPts + sN * (h_vert / 1000)[:, None]
        data.update(
            src_verts=to_blender(sPts), src_tris=sTris.astype(np.int32),
            src_colors=srgb_to_linear(col_s).astype(np.float32),
            src_rough=np.repeat(rough_s[:, None], 3, 1).astype(np.float32),
            hi_verts=to_blender(hi),
        )
        print(f'  bake source {len(sPts)} verts {len(sTris)} tris, '
              f'seam faces dropped {int(seam.sum())}/{len(tris)}')
    path = os.path.join(OUT, f'work-{tag}-{person_id}.npz')
    np.savez(path, **data)
    return path

def run_blender(work, tag, renders, bake):
    blender = os.path.expanduser('~/workspace/tools/bin/blender')
    script = os.path.join(os.path.dirname(__file__), 'method-c-blender.py')
    cmd = [blender, '-b', '--factory-startup', '-noaudio', '--python', script,
           '--', work, tag, SHOTS, OUT,
           'renders' if renders else '-', 'bake' if bake else '-']
    print(' ', ' '.join(cmd))
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1800)
    tail = [ln for ln in (r.stdout + r.stderr).splitlines()
            if 'METHODC' in ln or 'Error' in ln or 'Traceback' in ln]
    print('\n'.join(tail[-20:]))
    if r.returncode != 0:
        raise SystemExit(f'blender failed rc={r.returncode}')

def dilate(img, valid, iters=400):
    """Nearest-valid fill so clamped shader samples never hit void."""
    out = img.copy(); filled = valid.copy()
    for _ in range(iters):
        if filled.all():
            break
        acc = np.zeros_like(out); cnt = np.zeros(filled.shape, np.float32)
        for dy, dx in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
            sh_f = np.roll(filled, (dy, dx), (0, 1))
            sh_i = np.roll(out, (dy, dx), (0, 1))
            acc += sh_i * sh_f[..., None]; cnt += sh_f
        new = (~filled) & (cnt > 0)
        out[new] = acc[new] / cnt[new][:, None]
        filled |= new
    return out

def composite_atlas():
    alb = np.asarray(Image.open(os.path.join(OUT, 'bake-albedo.png')).convert('RGBA'),
                     np.float32) / 255
    ao = np.asarray(Image.open(os.path.join(OUT, 'bake-ao.png')).convert('RGBA'),
                    np.float32) / 255
    nor = np.asarray(Image.open(os.path.join(OUT, 'bake-normal.png')).convert('RGBA'),
                     np.float32) / 255
    rgh = np.asarray(Image.open(os.path.join(OUT, 'bake-rough.png')).convert('RGBA'),
                     np.float32) / 255
    # Cycles bake leaves alpha=1 in the void; void texels are exact
    # black, legit black panels are not. Detect void by colour.
    valid = alb[..., :3].max(2) > 2 / 255
    print(f'  atlas coverage {valid.mean():.3f}')
    ao_v = np.where(ao[..., 0] > 2 / 255, ao[..., 0], 1.0)
    rgb = alb[..., :3] * (0.82 + 0.18 * ao_v[..., None])
    rgb = dilate(rgb, valid)
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(OUT, 'atlas-albedo.png'))
    nvalid = nor[..., :3].max(2) > 2 / 255
    nrm = nor[..., :3].copy()
    nrm[~nvalid] = [0.5, 0.5, 1.0]
    # Renormalise baked normals (margin bleed can skew them).
    v = nrm * 2 - 1
    v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-6)
    nrm = v * 0.5 + 0.5
    rvalid = rgh[..., 0] > 2 / 255
    alpha = np.where(rvalid, rgh[..., 0], 0.55)
    alpha = dilate(alpha[..., None], rvalid)[..., 0]
    out = np.dstack([nrm, alpha])
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(OUT, 'atlas-normal.png'))
    print('  wrote atlas-albedo.png atlas-normal.png')

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--people', default=None)
    ap.add_argument('--bake', action='store_true')
    ap.add_argument('--renders', action='store_true')
    ap.add_argument('--mpfb', default=os.path.expanduser(
        '~/workspace/tools/mpfb2/src/mpfb/data'))
    ap.add_argument('--glb', default=os.path.join(ROOT, 'out/scans/Carla.glb'))
    args = ap.parse_args()
    tag = 'final' if args.final else f'iter{args.iter or 3}'
    prm = PARAMS['final' if args.final else (args.iter or 3)]
    people = args.people.split(',') if args.people else \
        (PEOPLE if args.final else ['spidermiles'])
    os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
    P.DATA = args.mpfb
    j, bin_ = P.read_glb(args.glb)
    names, world, rig = P.rig_joints(j, bin_)
    results = {}
    for pid in people:
        Pts, N, tris, JI, JW, kind = build_c(pid, rig, names, prm)
        tris_global.clear(); tris_global.append(tris)
        m = measure(Pts, kind); m['tris'] = int(len(tris))
        results[pid] = m
        print(pid, json.dumps(m))
        if args.final:
            uv, fk, seam = corner_data(Pts, tris, kind)
            vert_uv = ffh_uv(Pts * 1000, kind)
            np.savez(os.path.join(OUT, f'{pid}.npz'),
                     Pts=Pts.astype(np.float32), N=N.astype(np.float32),
                     tris=tris.astype(np.int32), JI=JI, JW=JW, kind=kind,
                     UV=vert_uv.astype(np.float32),
                     joint_names=np.array(names))
            print(f'  wrote out/methods/c/{pid}.npz')
        if args.renders or args.bake:
            work = export_work(tag, pid, Pts, N, tris, JI, JW, kind,
                               bake=args.bake and pid == 'spidermiles')
            run_blender(work, f'{tag}-{pid}' if pid != 'spidermiles' or not args.final
                        else 'final', args.renders, args.bake and pid == 'spidermiles')
    if args.bake:
        composite_atlas()
    mpath = os.path.join(OUT, f'measurements-{tag}.json')
    json.dump(results, open(mpath, 'w'), indent=1)
    print('wrote', mpath)

if __name__ == '__main__':
    main()

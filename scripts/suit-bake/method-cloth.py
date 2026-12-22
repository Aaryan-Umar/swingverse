#!/usr/bin/env python3
"""Method track 3A: Marvelous-style cloth-pattern FFH suit.

  python3 scripts/suit-bake/method-cloth.py [--iter N | --final]
      [--people spidermiles,peter] [--bake] [--renders] [--no-sim]

Pipeline (isolation: writes only out/methods/cloth/ and
out/shots-suits/method-cloth-*.png; never src/*):

1. Collision body: the existing fitted MakeHuman-derived shell for the
   person (shell.build_shell, read-only reuse) -- athletic proportions
   and game bind pose come from there; the suit surface itself is new.
2. Sewing pattern: the torso/arm/leg surface is cut into 12 named
   pattern panels whose boundaries follow the Far From Home panel
   splits in the reference (red front panel, black side panels, back
   yoke panel, upper/forearm sleeve panels, front/back leg panels).
   Each panel is flattened to 2D pattern coordinates (arc length x
   height / limb axis), reported in pattern-<person>.json/.png with
   pattern vs body area (ease), exactly the information a Marvelous
   Designer pattern carries.
3. Cloth simulation in headless Blender: panels are placed offset from
   the body with a seeded wrinkle field in fold zones (armpit, waist,
   elbow, crotch, knee), duplicated seam vertices are joined by cloth
   sewing springs, negative ease is applied with the cloth shrink
   vertex group (stretch fabric), neckline/cuff/ankle/belt anchors are
   pinned, and the garment drapes under gravity + tension against the
   collision body. Folds therefore come from the simulation buckling
   under compression, not from sculpting.
4. Assembly: draped panels are welded at the seams and combined with
   the shell's mask/gloves/boots (not cloth panels), keeping the
   existing suit-data format exactly: Pts/N float32 metres, tris
   int32, JI uint8, JW float32, kind uint8 35-40 (encode-methods.py),
   plus UV and joint_names like method C.
5. Bake (final): Blender Cycles selected-to-active bake onto the
   anatomical ffhUV atlas layout shared with layers.js/ffh.py --
   albedo from the analytic FFH design evaluated on a subdivided
   draped mesh, normal from that mesh displaced by design height
   (webbing/seams/ribbing) plus the simulated fold displacement, AO
   on the low shell; roughness rides in the normal map alpha.

This file also holds the shared design/atlas/render/bake utilities
used by method-scan.py (track 3B), so the two methods differ only in
where the suit surface comes from. Blender stages run by re-invoking
this file inside Blender with --blender-stage.
"""
import argparse, json, os, subprocess, sys
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/cloth')
SHOTS = os.path.join(ROOT, 'out/shots-suits')
BLENDER = os.path.expanduser('~/workspace/tools/bin/blender')
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
PEOPLE = ['spidermiles', 'peter']

# Iteration parameter sets for the cloth sim. iter1: first drape.
# iter2/3/final filled in as renders are judged.
PARAMS = {
    1: dict(offset_mm=10.0, shrink=0.025, gravity=-4.0, tension=28.0,
            compression=14.0, shear=9.0, bending=0.8, seed_mm=1.0,
            frames=40, quality=5, self_collision=False, smooth=0.15,
            fold_bake=0.6),
}
# iter2: iter1 garment stayed inflated (10mm offset, weak shrink) with
# oversized shoulder folds; pull in harder, finer bending, no shoulder pin.
PARAMS[2] = dict(PARAMS[1], offset_mm=5.0, shrink=0.045, gravity=-6.0,
                 tension=40.0, compression=20.0, shear=12.0, bending=0.4,
                 seed_mm=0.6, frames=48, smooth=0.25, pin_shoulder=False)
# iter3: iter2 pec folds read as breasts, traps bunched; less seed,
# stiffer compression (fewer, finer folds), more smoothing.
PARAMS[3] = dict(PARAMS[2], offset_mm=4.0, shrink=0.05, gravity=-5.0,
                 tension=45.0, compression=26.0, bending=0.25,
                 seed_mm=0.35, smooth=0.30, fold_zone_scale=0.55)
# final: between iter2/3, plus drape blend-back toward the body in
# assembly (keeps simulated folds, removes residual inflation).
PARAMS['final'] = dict(PARAMS[3], offset_mm=5.0, shrink=0.04,
                       gravity=-5.5, tension=42.0, compression=18.0,
                       bending=0.5, seed_mm=0.5, smooth=0.35,
                       fold_zone_scale=0.7, drape_blend=0.78)

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def interp(y, pts):
    return np.interp(y, [q[0] for q in pts], [q[1] for q in pts])

# --------------------------------------------------------------- design
# Analytic FFH design from the reference: deep red front panel + mask +
# shoulder caps + forearm bands + fingers + boots, black ribbed side
# panels/arms/legs, small dark sternum spider, white back spider,
# belt with black buckle blocks, radial webbing on the red cloth.
RED = np.array([0.56, 0.038, 0.052])
BLACK = np.array([0.042, 0.042, 0.052])
WHITE = np.array([0.93, 0.94, 0.96])
SILVER = np.array([0.52, 0.54, 0.59])
PANEL_HALF = [(950, 8), (995, 105), (1040, 128), (1130, 138),
              (1230, 158), (1320, 188), (1390, 192), (1460, 162),
              (1520, 130)]

def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)

def spider_d(bx, by, cx, cy, scale):
    """Signed distance to a spider emblem (body + 8 bent legs)."""
    px, py = (bx - cx) / scale, (by - cy) / scale
    qx = np.abs(px)
    d = np.minimum((np.hypot(px / 16, (py + 4) / 40) - 1) * 16,
                   (np.hypot(px / 12, (py - 46) / 15) - 1) * 12)
    for ax, ay, bx2, by2, w in [(11, 28, 52, 58, 6.5), (52, 58, 86, 46, 4.0),
                                (13, 16, 60, 32, 6.5), (60, 32, 88, 8, 4.0),
                                (13, -4, 62, -8, 6.5), (62, -8, 90, -36, 4.0),
                                (9, -26, 46, -54, 6.0), (46, -54, 72, -94, 3.6)]:
        d = np.minimum(d, seg_d(qx, py, ax, ay, bx2, by2) - w)
    return d * scale

def web_groove(bx, by, cx, cy, spacing):
    dx, dy = bx - cx, (by - cy) * 0.84
    r = np.hypot(dx, dy)
    rings = np.abs((r / spacing) % 1 - 0.5) * spacing
    spokes = np.abs((np.arctan2(dy, dx) / (2 * np.pi) * 12) % 1 - 0.5) * \
        np.maximum(r, 34) * 0.524
    return ss(2.2, 0.8, np.minimum(rings, spokes))

def design(mm, kind):
    """FFH design at bind-space points (mm). Returns albedo sRGB
    (n,3), height mm (n,), roughness (n,)."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    n = len(mm)
    arc = np.arctan2(x, z) * 185.0
    df, db = np.abs(arc), 581 - np.abs(arc)
    # Black cloth: fine horizontal ribbing + faint honeycomb.
    rib = 0.5 + 0.5 * np.sin(y * 0.92)
    cell = np.abs(np.sin(x * 0.52) * np.sin((y + x * 0.45) * 0.46))
    col = BLACK[None, :] * (0.82 + 0.42 * rib[:, None]) + \
        np.array([0.10, 0.10, 0.13])[None, :] * (0.20 * cell[:, None])
    hgt = 0.14 * rib + 0.08 * cell
    rough = np.full(n, 0.64)
    red = RED[None, :] * (0.94 + 0.10 * ss(1050, 1450, y))[:, None] * \
        (0.97 + 0.03 * np.sin(y * 0.8 + x * 0.35))[:, None]

    def blend(mask, colour, rough_v, h=0.0):
        nonlocal col, rough, hgt
        m = np.clip(mask, 0, 1)
        c = colour if colour.ndim == 2 else np.tile(colour, (n, 1))
        col = col * (1 - m[:, None]) + c * m[:, None]
        rough = rough * (1 - m) + rough_v * m
        hgt = hgt + h * m
        return m

    sel = (kind == TORSO).astype(float)
    if sel.any():
        half = interp(y, PANEL_HALF)
        panel = ss(half + 7, half - 7, df) * ss(950, 978, y)
        caps = ss(1348, 1396, y) * ss(405, 322, df)
        yoke = ss(1364, 1410, y) * ss(425, 338, db)
        redm = blend(np.clip(panel + caps + yoke, 0, 1) * sel, red, 0.47, 0.10)
        for cx, cy, sp in [(0, 1368, 43), (581, 1442, 45), (-581, 1442, 45)]:
            g = web_groove(arc, y, cx, cy, sp) * redm
            col *= (1 - 0.22 * g[:, None]); hgt -= 0.30 * g
        edge = ss(0.20, 0.02, np.abs(redm - 0.5)) * sel
        col *= (1 - 0.45 * edge[:, None]); hgt -= 0.45 * edge
        belt = ss(996, 1008, y) * ss(1050, 1038, y) * ss(180, 232, df) * sel
        blend(belt, red * 0.92, 0.43, 0.22)
        buckle = ss(32, 19, np.abs(df - 170)) * ss(1000, 1012, y) * \
            ss(1046, 1034, y) * sel
        blend(buckle, np.array([0.045, 0.045, 0.06]), 0.40, 0.30)
        sd = spider_d(x, y, 0, 1368, 0.46) + np.where(z > 40, 0, 999)
        cover = blend(ss(1.8, -1.8, sd) * sel, SILVER * 0.72, 0.32, 0.55)
        blend(ss(0.2, -2.8, sd) * sel, np.array([0.04, 0.035, 0.05]), 0.32, 0.1)
        sd = spider_d(x, y, 0, 1286, 0.92) + np.where(z < -40, 0, 999)
        blend(ss(2.8, -2.8, sd) * sel, WHITE, 0.34, 0.55)

    sel = (kind == ARM).astype(float)
    if sel.any():
        ax = np.abs(x)
        cap = ss(208, 182, ax)
        s_eff = ax + 0.22 * z                      # diagonal forearm band
        band = ss(398, 414, s_eff) * ss(462, 446, s_eff)
        redm = blend(np.clip(cap + band, 0, 1) * sel, red, 0.47, 0.08)
        stripe = ss(9, 3.5, np.abs(s_eff - 430)) * band * sel
        blend(stripe, np.array([0.03, 0.03, 0.04]), 0.5, -0.3)
        g = web_groove(ax, y, 168, 1402, 35) * cap * sel
        col *= (1 - 0.26 * g[:, None]); hgt -= 0.25 * g
        shooter = ss(490, 502, ax) * ss(536, 524, ax) * sel
        blend(shooter, np.array([0.09, 0.09, 0.11]), 0.34, 0.7)

    sel = (kind == LEG).astype(float)
    if sel.any():
        boot = ss(400, 380, y) * sel
        blend(boot, red * 0.86, 0.44)
        band = ss(16, 7, np.abs(y - 396)) * sel
        blend(band, np.array([0.035, 0.035, 0.045]), 0.5, 0.28)
        seam_y = 768 - 0.38 * (np.abs(x) - 92)
        seam = ss(9, 3, np.abs(y - seam_y)) * ss(-15, 45, z) * sel
        col *= (1 - 0.38 * seam[:, None]); hgt -= 0.4 * seam
        knee = ss(8, 3, np.abs(y - 512)) * ss(-15, 45, z) * sel
        col *= (1 - 0.30 * knee[:, None]); hgt -= 0.35 * knee

    sel = (kind == BOOT).astype(float)
    if sel.any():
        blend(sel, red * 0.88, 0.44)
        blend(ss(26, 10, y) * sel, np.array([0.045, 0.038, 0.042]), 0.7)

    sel = (kind == GLOVE).astype(float)
    if sel.any():
        blend(ss(556, 584, np.abs(x)) * sel, red, 0.47)
        kn = ss(8, 2.5, np.abs(np.abs(x) - 564)) * sel
        col *= (1 - 0.34 * kn[:, None]); hgt -= 0.4 * kn

    sel = (kind == MASK).astype(float)
    if sel.any():
        blend(sel, red, 0.47)
        harc = np.arctan2(x, z) * 90.0
        g = web_groove(harc, y, 0, 1624, 30) * sel
        col *= (1 - 0.30 * g[:, None]); hgt -= 0.32 * g
    return np.clip(col, 0, 1), hgt, np.clip(rough, 0, 1)

def lens_overlay(mm, col):
    """Angular white lenses for renders only (shader draws them live)."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    qx, qy = np.abs(x) - 37, y - 1628
    ca, sa = np.cos(-0.42), np.sin(-0.42)
    rx, ry = qx * ca - qy * sa, qx * sa + qy * ca
    # Teardrop: narrower at the top-inner corner.
    taper = 1 - 0.28 * ss(0, 26, ry) * ss(6, -14, rx * np.sign(x + 1e-6))
    d = np.hypot(rx / (19 * taper), ry / 27)
    rim = ss(1.24, 1.12, d) * ss(38, 60, z)
    lens = ss(1.05, 0.95, d) * ss(38, 60, z)
    col = col * (1 - rim[:, None]) + np.array([0.015, 0.015, 0.025]) * rim[:, None]
    col = col * (1 - lens[:, None]) + WHITE * lens[:, None]
    return col

# ------------------------------------------------------------------- UV
def ffh_uv(mm, kind):
    """Anatomical ffhUV chart layout shared with layers.js / ffh.py
    (1024 atlas: torso top, legs/arms middle, boots/gloves/mask
    bottom). Vectorised; returns (n,2) in [0,1]."""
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
    """Per-corner UV + majority face kind; wrap-seam faces flagged."""
    fk = np.array([np.bincount(kind[t], minlength=41).argmax() for t in tris],
                  dtype=np.uint8)
    mm = Pts[tris].reshape(-1, 3) * 1000
    uv = ffh_uv(mm, np.repeat(fk, 3))
    uvf = uv.reshape(-1, 3, 2)
    span_u = uvf[:, :, 0].max(1) - uvf[:, :, 0].min(1)
    span_v = uvf[:, :, 1].max(1) - uvf[:, :, 1].min(1)
    cw = np.array([CHART_W[int(k)] for k in fk])
    seam = (span_u > 0.45 * cw) | (span_v > 0.30)
    return uv, fk, seam

def subdivide(Pts, tris, fk, levels=1):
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
    """Arms-down render pose: rotate arm-chain verts about the shoulder
    by skin-weight share (approximates game skinning, reference pose)."""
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

def normals(Pts, tris):
    N = np.zeros_like(Pts)
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(N, tris[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)

def laplacian(Pts, tris, passes, lam):
    P = Pts.copy()
    edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    for _ in range(passes):
        acc = np.zeros_like(P); cnt = np.zeros(len(P))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], P[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        P += lam * (acc / np.maximum(cnt, 1)[:, None] - P)
    return P

def measure(Pts, tris, kind):
    mm = Pts * 1000
    def width(y, kinds=None, band=16, xmax=1e9):
        sel = (np.abs(mm[:, 1] - y) < band) & (np.abs(mm[:, 0]) < xmax)
        if kinds is not None:
            sel &= np.isin(kind, kinds)
        return round(float(mm[sel, 0].max() - mm[sel, 0].min())) \
            if sel.sum() > 2 else None
    def zrange(y, kinds, band=16):
        sel = (np.abs(mm[:, 1] - y) < band) & np.isin(kind, kinds)
        return [round(float(mm[sel, 2].min())), round(float(mm[sel, 2].max()))] \
            if sel.sum() > 2 else None
    trap = {}
    for lo, hi in [(40, 70), (90, 130), (150, 200)]:
        sel = np.isin(kind, [TORSO, ARM]) & (np.abs(mm[:, 0]) >= lo) & \
            (np.abs(mm[:, 0]) < hi) & (mm[:, 2] > 0) & (mm[:, 1] > 1300)
        trap[f'x{lo}-{hi}'] = round(float(mm[sel, 1].max())) if sel.any() else None
    return {
        'height_mm': round(float(mm[:, 1].max() - mm[:, 1].min())),
        'y_min_mm': round(float(mm[:, 1].min())),
        'head_width_1630_mm': width(1630, [MASK], 40),
        'jaw_width_1560_mm': width(1560, [MASK], 12),
        'neck_width_1500_mm': width(1500, [MASK, TORSO], 12, xmax=95),
        'shoulder_outer_1400_mm': width(1400, None, 30),
        'chest_torso_1310_mm': width(1310, [TORSO]),
        'waist_torso_1080_mm': width(1080, [TORSO]),
        'hips_980_mm': width(980, [TORSO, LEG], xmax=260),
        'thigh_750_mm': width(750, [LEG]),
        'chest_z_1310_mm': zrange(1310, [TORSO]),
        'trap_top_front_y_mm': trap,
        'verts': int(len(Pts)), 'tris': int(len(tris)),
        'kinds': {int(k): int((kind == k).sum()) for k in np.unique(kind)},
    }

def encoded_size(Pts, N, tris, JI, JW, kind):
    """encode-methods.py geometry blob size, computed in memory."""
    import struct, zlib
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(JW * 255), 0, 255).astype(np.uint8)
    blob = b''.join(a.tobytes() for a in
                    (pos, nor, JI.astype(np.uint8), wgt, kind.astype(np.uint8),
                     tris.astype('<u2')))
    return len(struct.pack('<II', len(Pts), len(tris)) + zlib.compress(blob, 9))

# ---------------------------------------------------------- appendages
def append_piece(Pts, tris, W, kind, pts, piece_tris, weights, piece_kind):
    base = len(Pts)
    W2 = np.zeros((len(pts), W.shape[1]))
    for col, w in weights.items():
        W2[:, col] = w
    return (np.vstack([Pts, pts]),
            np.vstack([tris, np.array(piece_tris) + base]),
            np.vstack([W, W2]),
            np.concatenate([kind, np.full(len(pts), piece_kind, np.uint8)]))

def lens_rims(Pts, tris, W, kind, head_col):
    """Raised angular lens rims on the mask surface."""
    for side in (1, -1):
        ring, seg = [], 30
        for i in range(seg):
            a = i / seg * 2 * np.pi
            lx, ly = np.cos(a) * 21.5, np.sin(a) * 29.5
            tilt = -0.42 * side
            x = side * 37 + lx * np.cos(tilt) - ly * np.sin(tilt) * side
            y = 1628 + lx * np.sin(tilt) * side + ly * np.cos(tilt)
            d = np.hypot(Pts[:, 0] * 1000 - x, Pts[:, 1] * 1000 - y)
            near = d < 48
            z = (Pts[near, 2].max() * 1000 + 3.0) if near.any() else 102
            ring.append([x / 1000, y / 1000, z / 1000])
        ring = np.array(ring)
        centre = np.array([side * 37 / 1000, 1628 / 1000, ring[:, 2].mean()])
        inner = centre + (ring - centre) * np.array([0.80, 0.87, 1.0])
        inner[:, 2] += 0.0015
        skirt = ring.copy(); skirt[:, 2] -= 0.014
        pts = np.vstack([ring, inner, skirt])
        t = []
        for i in range(seg):
            j = (i + 1) % seg
            t += [[i, j, seg + j], [i, seg + j, seg + i]]
            t += [[2 * seg + i, 2 * seg + j, j], [2 * seg + i, j, i]]
        Pts, tris, W, kind = append_piece(Pts, tris, W, kind, pts, t,
                                          {head_col: 1.0}, MASK)
    return Pts, tris, W, kind

def shooter_bands(Pts, tris, W, kind, cols, rig):
    """Web-shooter band at each wrist; cols maps bone name -> W column."""
    for s in 'lr':
        wrist, elbow = rig[f'hand_{s}'], rig[f'lowerarm_{s}']
        axis = wrist - elbow; axis /= np.linalg.norm(axis)
        centre = wrist - axis * 0.034
        u = np.cross(axis, [0, 1, 0]); u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        seg, pts = 20, []
        for along, r in ((-0.014, 0.036), (0.0, 0.041), (0.014, 0.036)):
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
        Pts, tris, W, kind = append_piece(
            Pts, tris, W, kind, np.array(pts), t,
            {cols[f'hand_{s}']: 0.65, cols[f'lowerarm_{s}']: 0.35}, GLOVE)
    return Pts, tris, W, kind

def weights_to_ji(W, col_to_game):
    order = np.argsort(-W, 1)[:, :4]
    JW = np.take_along_axis(W, order, 1)
    JW = JW / np.maximum(JW.sum(1, keepdims=True), 1e-9)
    JI = np.array(col_to_game, np.uint8)[order]
    return JI.astype(np.uint8), JW.astype(np.float32)

# ------------------------------------------------------ blender stages
def to_blender(Pts):
    """Game (x, y up, z front) -> Blender (x, -z, y)."""
    return np.stack([Pts[:, 0], -Pts[:, 2], Pts[:, 1]], 1).astype(np.float32)

def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def export_work(path, Pts, tris, JI, JW, kind, bake=False, fold_mm=None):
    """Work npz for the Blender render/bake stage."""
    uv, fk, seam = corner_data(Pts, tris, kind)
    rPts, rTris, rFk = subdivide(Pts, tris, fk, levels=1)
    pPts, _, _ = subdivide(posed_down(Pts, JI, JW), tris, fk, levels=1)
    mm_r = rPts[rTris].reshape(-1, 3) * 1000
    col_r, _, _ = design(mm_r, np.repeat(rFk, 3))
    col_r = lens_overlay(mm_r, col_r)
    data = dict(low_verts=to_blender(Pts), low_tris=tris.astype(np.int32),
                low_uv=uv.astype(np.float32), seam_faces=seam,
                posed_verts=to_blender(pPts), render_tris=rTris.astype(np.int32),
                render_colors=srgb_to_linear(col_r).astype(np.float32))
    if bake:
        sPts, sTris, sFk = subdivide(Pts, tris, fk, levels=2)
        sN = normals(sPts, sTris)
        mm_s = sPts[sTris].reshape(-1, 3) * 1000
        col_s, hgt_s, rough_s = design(mm_s, np.repeat(sFk, 3))
        h_vert = np.zeros(len(sPts)); cnt = np.zeros(len(sPts))
        np.add.at(h_vert, sTris.ravel(), hgt_s)
        np.add.at(cnt, sTris.ravel(), 1)
        h_vert /= np.maximum(cnt, 1)
        if fold_mm is not None:
            # Simulated/scanned fold displacement, carried through the
            # same subdivision by nearest low vertex (midpoint verts
            # average their parents via the corner accumulation above
            # is not available here, so use a KDTree-free chunked NN).
            fold_s = np.zeros(len(sPts))
            for i in range(0, len(sPts), 4096):
                d = ((sPts[i:i + 4096, None, :] - Pts[None]) ** 2).sum(2)
                fold_s[i:i + 4096] = fold_mm[np.argmin(d, 1)]
            h_vert = h_vert + fold_s
        hi = sPts + sN * (h_vert / 1000)[:, None]
        data.update(src_verts=to_blender(sPts), src_tris=sTris.astype(np.int32),
                    src_colors=srgb_to_linear(col_s).astype(np.float32),
                    src_rough=np.repeat(rough_s[:, None], 3, 1).astype(np.float32),
                    hi_verts=to_blender(hi))
        print(f'  bake source {len(sPts)} verts {len(sTris)} tris, '
              f'seam faces {int(seam.sum())}/{len(tris)}')
    np.savez(path, **data)
    return path

def run_blender_stage(args):
    """Executed inside Blender: --blender-stage sim|renderbake ..."""
    import bpy
    from mathutils import Vector
    mode = args[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    def make_mesh(name, verts, tris, uv=None, colors=None, edges=None):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(v) for v in verts],
                         [tuple(int(i) for i in e) for e in edges] if edges is not None else [],
                         [tuple(int(i) for i in t) for t in tris])
        mesh.update()
        if uv is not None:
            layer = mesh.uv_layers.new(name='ffhUV')
            layer.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
        if colors is not None:
            attr = mesh.color_attributes.new('design', 'FLOAT_COLOR', 'CORNER')
            rgba = np.hstack([colors, np.ones((len(colors), 1), np.float32)])
            attr.data.foreach_set('color', rgba.ravel())
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        for poly in mesh.polygons:
            poly.use_smooth = True
        return obj

    if mode == 'sim':
        # args: sim work.npz out.npz
        d = np.load(args[1])
        prm = json.loads(str(d['params']))
        body = make_mesh('body', d['body_verts'], d['body_tris'])
        col = body.modifiers.new('collision', 'COLLISION')
        col.settings.thickness_outer = 0.0022
        col.settings.thickness_inner = 0.001
        col.settings.cloth_friction = 14.0
        # from_pydata with an edge list creates ONLY those edges, so
        # face edges must be listed too or the cloth has no structural
        # springs (sewing springs = the loose edges not in any face).
        tris = d['cloth_tris']
        face_edges = np.unique(np.sort(np.vstack(
            [tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), axis=1), axis=0)
        cloth = make_mesh('garment', d['cloth_verts'], tris,
                          edges=np.vstack([face_edges, d['sewing_edges']]))
        for gname, weights in (('pin', d['pin_w']), ('shrink', d['shrink_w'])):
            grp = cloth.vertex_groups.new(name=gname)
            for i, w in enumerate(weights):
                if w > 0.001:
                    grp.add([i], float(w), 'REPLACE')
        mod = cloth.modifiers.new('cloth', 'CLOTH')
        st = mod.settings
        st.quality = int(prm['quality'])
        st.mass = 0.28
        st.tension_stiffness = prm['tension']
        st.compression_stiffness = prm['compression']
        st.shear_stiffness = prm['shear']
        st.bending_stiffness = prm['bending']
        st.tension_damping = 6.0
        st.compression_damping = 6.0
        st.shear_damping = 6.0
        st.bending_damping = 0.6
        st.air_damping = 1.2
        st.use_sewing_springs = prm.get('use_sewing', True)
        st.sewing_force_max = 0.0
        st.vertex_group_mass = 'pin' if prm.get('use_pins', True) else ''
        st.pin_stiffness = 1.0
        st.vertex_group_shrink = 'shrink' if prm.get('use_shrink', True) else ''
        st.shrink_min = 0.0
        st.shrink_max = 0.07
        cs = mod.collision_settings
        cs.use_collision = True
        cs.distance_min = 0.0016
        cs.collision_quality = 2
        cs.friction = 14.0
        cs.use_self_collision = bool(prm['self_collision'])
        cs.self_distance_min = 0.0022
        cs.self_friction = 4.0
        scene.gravity = (0, 0, prm['gravity'])
        scene.frame_start = 1
        scene.frame_end = int(prm['frames'])
        scene.render.fps = 24
        import time as _time
        _t0 = _time.time()
        deps = bpy.context.evaluated_depsgraph_get()
        verts = None
        snaps = {}
        for f in range(1, int(prm['frames']) + 1):
            scene.frame_set(f)
            deps = bpy.context.evaluated_depsgraph_get()
            ev = cloth.evaluated_get(deps)
            me = ev.to_mesh()
            verts = np.empty(len(me.vertices) * 3, np.float32)
            me.vertices.foreach_get('co', verts)
            verts = verts.reshape(-1, 3)
            ev.to_mesh_clear()
            if f in (12, 24, 36):
                snaps[f'snap{f}'] = verts.copy()
            if f % 5 == 0 or f == int(prm['frames']):
                print(f'CLOTH t={_time.time()-_t0:.1f}s', flush=True)
                print(f'CLOTH frame {f} z[{verts[:,2].min():.3f},'
                      f'{verts[:,2].max():.3f}] x[{verts[:,0].min():.3f},'
                      f'{verts[:,0].max():.3f}]', flush=True)
        np.savez(args[2], draped_verts=verts, **snaps)
        print('CLOTH done', args[2])
        return

    # renderbake: work.npz tag shots_dir out_dir renders|- bake|- prefix
    work_path, tag, shots_dir, out_dir, do_renders, do_bake, prefix = args[1:8]
    data = np.load(work_path)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.cycles.device = 'CPU'
    scene.view_settings.view_transform = 'Filmic'
    scene.view_settings.look = 'Medium High Contrast'
    world = bpy.data.worlds.new('W')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.055, 0.055, 0.06, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 1.0

    def principled(obj):
        mat = bpy.data.materials.new(obj.name + '-mat')
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes['Principled BSDF']
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'design'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.58
        bsdf.inputs['Specular IOR Level'].default_value = 0.28
        obj.data.materials.append(mat)

    def emission(obj):
        mat = bpy.data.materials.new(obj.name + '-emit')
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.remove(nt.nodes['Principled BSDF'])
        em = nt.nodes.new('ShaderNodeEmission')
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'design'
        nt.links.new(vc.outputs['Color'], em.inputs['Color'])
        nt.links.new(em.outputs['Emission'],
                     nt.nodes['Material Output'].inputs['Surface'])
        obj.data.materials.clear()
        obj.data.materials.append(mat)

    if do_renders == 'renders':
        obj = make_mesh('render', data['posed_verts'], data['render_tris'],
                        colors=data['render_colors'])
        principled(obj)
        def area(name, loc, energy, size, target=(0, 0, 0.95)):
            ld = bpy.data.lights.new(name, 'AREA')
            ld.energy, ld.shape, ld.size = energy, 'RECTANGLE', size
            ld.size_y = size * 1.6
            lo = bpy.data.objects.new(name, ld)
            lo.location = loc
            scene.collection.objects.link(lo)
            lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        area('key', (-1.6, -2.6, 2.2), 420, 1.4)
        area('fill', (1.8, -2.0, 1.0), 170, 1.6)
        area('rim', (0.6, 2.4, 2.0), 330, 1.2)
        cam_data = bpy.data.cameras.new('cam')
        cam_data.type = 'ORTHO'
        cam = bpy.data.objects.new('cam', cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        views = {
            'front': ((0, -3.4, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
            'back': ((0, 3.4, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
            'side': ((3.4, 0, 0.90), (0, 0, 0.90), 1.92, (512, 768)),
            'neck': ((0, -2.2, 1.50), (0, 0, 1.50), 0.78, (640, 512)),
            'chest': ((0, -2.2, 1.30), (0, 0, 1.30), 0.92, (640, 512)),
        }
        for view, (loc, target, scale, res) in views.items():
            cam.location = loc
            cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
            cam_data.ortho_scale = scale
            scene.render.resolution_x, scene.render.resolution_y = res
            scene.render.resolution_percentage = 100
            path = os.path.join(shots_dir, f'{prefix}-{tag}-{view}.png')
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            print('RENDER', path, flush=True)

    if do_bake == 'bake':
        low_tris = data['low_tris']
        seam = data['seam_faces']
        keep = ~seam
        target = make_mesh('target', data['low_verts'], low_tris[keep],
                           uv=data['low_uv'].reshape(-1, 3, 2)[keep].reshape(-1, 2))
        src = make_mesh('source', data['src_verts'], data['src_tris'],
                        colors=data['src_colors'])
        rough_src = make_mesh('roughsrc', data['src_verts'], data['src_tris'],
                              colors=data['src_rough'])
        hi = make_mesh('highpoly', data['hi_verts'], data['src_tris'])
        scene.cycles.samples = 4
        scene.render.bake.margin = 14
        scene.render.bake.use_clear = True
        scene.render.bake.cage_extrusion = 0.012
        scene.render.bake.max_ray_distance = 0.05

        def bake_image(name, bake_type, source):
            img = bpy.data.images.new(name, 1024, 1024, alpha=True)
            mat = bpy.data.materials.new(name + '-target')
            mat.use_nodes = True
            tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
            tex.image = img
            mat.node_tree.nodes.active = tex
            target.data.materials.clear()
            target.data.materials.append(mat)
            if source is not None:
                emission(source)
            for o in (target, src, rough_src, hi):
                o.select_set(False)
                o.hide_render = True
            target.hide_render = False
            if source is not None:
                source.hide_render = False
                source.select_set(True)
                scene.render.bake.use_selected_to_active = True
            else:
                scene.render.bake.use_selected_to_active = False
            bpy.context.view_layer.objects.active = target
            target.select_set(True)
            scene.cycles.bake_type = bake_type
            bpy.ops.object.bake(type=bake_type)
            path = os.path.join(out_dir, name + '.png')
            img.filepath_raw = path
            img.file_format = 'PNG'
            img.save()
            print('BAKE', path, flush=True)
            bpy.data.images.remove(img)

        bake_image('bake-albedo', 'EMIT', src)
        bake_image('bake-rough', 'EMIT', rough_src)
        bake_image('bake-normal', 'NORMAL', hi)
        scene.cycles.samples = 16
        bake_image('bake-ao', 'AO', None)
    print('STAGE done')

def blender_call(stage_args, timeout=1800):
    cmd = [BLENDER, '-b', '--factory-startup', '-noaudio', '--python',
           os.path.abspath(__file__), '--', '--blender-stage'] + stage_args
    print(' ', ' '.join(cmd), flush=True)
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    keep = [ln for ln in (r.stdout + r.stderr).splitlines()
            if any(k in ln for k in ('CLOTH', 'RENDER', 'BAKE', 'STAGE',
                                     'Error', 'Traceback'))]
    print('\n'.join(keep[-30:]))
    if r.returncode != 0:
        raise SystemExit(f'blender stage failed rc={r.returncode}')

def dilate(img, valid, iters=500):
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

def composite_atlas(out_dir):
    from PIL import Image
    def load(name):
        return np.asarray(Image.open(os.path.join(out_dir, name)).convert('RGBA'),
                          np.float32) / 255
    alb, ao, nor, rgh = (load(f'bake-{n}.png')
                         for n in ('albedo', 'ao', 'normal', 'rough'))
    valid = alb[..., :3].max(2) > 2 / 255
    print(f'  atlas coverage {valid.mean():.3f}')
    ao_v = np.where(ao[..., 0] > 2 / 255, ao[..., 0], 1.0)
    rgb = alb[..., :3] * (0.80 + 0.20 * ao_v[..., None])
    rgb = dilate(rgb, valid)
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(out_dir, 'atlas-albedo.png'))
    nvalid = nor[..., :3].max(2) > 2 / 255
    nrm = nor[..., :3].copy()
    nrm[~nvalid] = [0.5, 0.5, 1.0]
    v = nrm * 2 - 1
    v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-6)
    nrm = v * 0.5 + 0.5
    rvalid = rgh[..., 0] > 2 / 255
    alpha = dilate(np.where(rvalid, rgh[..., 0], 0.55)[..., None], rvalid)[..., 0]
    out = np.dstack([nrm, alpha])
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(out_dir, 'atlas-normal.png'))
    # AO kept as its own file too (fold AO evidence).
    Image.fromarray((np.clip(ao_v, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(out_dir, 'atlas-ao.png'))
    print('  wrote atlas-albedo.png atlas-normal.png atlas-ao.png')
    return float(valid.mean())

# ------------------------------------------------------------ cloth cut
def panel_of(cent_mm, face_kind):
    """Pattern panel name per face, from FFH panel splits."""
    x, y, z = cent_mm[:, 0], cent_mm[:, 1], cent_mm[:, 2]
    arc = np.arctan2(x, z) * 185.0
    df, db = np.abs(arc), 581 - np.abs(arc)
    names = np.empty(len(x), dtype=object)
    torso = face_kind == TORSO
    half = interp(y, PANEL_HALF)
    names[torso & (df < half)] = 'torso-front'
    names[torso & (db < 235) & (df >= half)] = 'torso-back'
    side = torso & (df >= half) & (db >= 235)
    names[side & (x >= 0)] = 'torso-side-l'
    names[side & (x < 0)] = 'torso-side-r'
    arm = face_kind == ARM
    for sgn, s in ((1, 'l'), (-1, 'r')):
        sel = arm & (np.sign(x) == sgn)
        names[sel & (np.abs(x) < 368)] = f'sleeve-upper-{s}'
        names[sel & (np.abs(x) >= 368)] = f'sleeve-fore-{s}'
    leg = face_kind == LEG
    for sgn, s in ((1, 'l'), (-1, 'r')):
        sel = leg & (np.sign(x) == sgn)
        names[sel & (z >= 0)] = f'leg-front-{s}'
        names[sel & (z < 0)] = f'leg-back-{s}'
    return names

def pattern_coords(panel, mm):
    """2D sewing-pattern coordinates (mm) for a panel's vertices:
    arc length around the body/limb (unwrapped about the panel's
    centre angle, at local radius) x height/along-limb."""
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    def wrap_delta(a, centre):
        return np.mod(a - centre + np.pi, 2 * np.pi) - np.pi
    if panel.startswith('torso'):
        centre = {'torso-front': 0, 'torso-back': np.pi,
                  'torso-side-l': np.pi / 2, 'torso-side-r': -np.pi / 2}[panel]
        radius = interp(y, [(850, 132), (1080, 128), (1310, 142), (1500, 118)])
        return np.stack([wrap_delta(np.arctan2(x, z), centre) * radius, y], 1)
    if panel.startswith('sleeve'):
        axis_y = 1438 + (1008 - 1438) * np.clip((np.abs(x) - 190) / 348, 0, 1)
        ang = np.arctan2(y - axis_y, z - 14)
        along = np.hypot(np.abs(x) - 158, 1389 - y)
        return np.stack([along, wrap_delta(ang, 0) * 50.0], 1)
    cx = 92 if panel.endswith('-l') else -92
    centre = 0 if 'front' in panel else np.pi
    radius = interp(y, [(200, 50), (500, 60), (800, 80), (1000, 86)])
    ang = np.arctan2(x - cx, z)
    return np.stack([wrap_delta(ang, centre) * radius, y], 1)

def tri_areas(Pts, tris):
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    return 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)

def build_garment(body, prm):
    """Cut panels, place garment, return sim inputs + assembly maps."""
    Pts, N, tris, kind = body['Pts'], body['N'], body['tris'], body['kind']
    fk = np.array([np.bincount(kind[t], minlength=41).argmax() for t in tris],
                  dtype=np.uint8)
    cent = Pts[tris].mean(1) * 1000
    panel_names = panel_of(cent, fk)
    cloth_faces = np.where(np.isin(fk, [TORSO, ARM, LEG]))[0]
    mm = Pts * 1000
    # Fold zones: where a stretch garment buckles (extra material /
    # compression): armpit, under-pec, waist side, elbow, crotch, knee.
    ax, y, z = np.abs(mm[:, 0]), mm[:, 1], mm[:, 2]
    fold_zone = (
        np.exp(-((ax - 185) / 55) ** 2) * np.exp(-((y - 1310) / 110) ** 2) +
        np.exp(-((ax - 140) / 60) ** 2) * np.exp(-((y - 1080) / 90) ** 2) +
        np.exp(-((ax - 368) / 45) ** 2) * np.exp(-((y - 1210) / 80) ** 2) +
        np.exp(-((ax - 60) / 55) ** 2) * np.exp(-((y - 930) / 80) ** 2) +
        np.exp(-((y - 515) / 60) ** 2) * (kind == LEG) +
        np.exp(-((y - 1245) / 55) ** 2) * np.exp(-((ax - 95) / 80) ** 2) *
        ss(30, 80, z))
    fold_zone = np.clip(fold_zone, 0, 1) * prm.get('fold_zone_scale', 1.0)
    # Pins: neckline, belt centre front/back, wrist cuffs, boot tops,
    # shoulder points. Weight 1 = pinned in Blender cloth pin group.
    pin = np.zeros(len(Pts))
    pin[(kind == TORSO) & (y > 1462)] = 1.0
    pin[(kind == TORSO) & (np.abs(y - 1022) < 22)] = 0.9   # waistband
    pin[(np.abs(y - 905) < 26) & np.isin(kind, [TORSO, LEG])] = 0.85  # hip band
    pin[(kind == LEG) & (np.abs(y - 512) < 20)] = 0.7       # knee band
    pin[(kind == ARM) & (ax > 498)] = 1.0
    pin[(kind == LEG) & (y < 232)] = 1.0
    if prm.get('pin_shoulder', True):
        pin[(kind == TORSO) & (y > 1418) & (ax > 150) & (ax < 215)] = 0.85
    # Negative ease (shrink) per vertex: base + elastic at waist/cuff/
    # ankle, less over the chest so pecs are not flattened.
    shrink = np.full(len(Pts), prm['shrink'])
    shrink += 0.020 * np.exp(-((y - 1022) / 45) ** 2) * (kind == TORSO)
    shrink += 0.018 * ss(470, 520, ax) * (kind == ARM)
    shrink += 0.018 * ss(320, 230, y) * (kind == LEG)
    shrink -= 0.010 * np.exp(-((y - 1320) / 90) ** 2) * (kind == TORSO) * ss(20, 80, z)
    shrink = np.clip(shrink, 0.0, 0.07)

    cloth_verts, cloth_tris, orig, pin_w, shrink_w = [], [], [], [], []
    panels_report = {}
    copies = {}          # original vertex -> [cloth vertex indices]
    for panel in sorted(set(panel_names[cloth_faces])):
        faces = cloth_faces[panel_names[cloth_faces] == panel]
        verts = np.unique(tris[faces])
        base = sum(len(a) for a in cloth_verts)
        remap = {int(v): base + i for i, v in enumerate(verts)}
        # Pattern (2D) + ease report.
        pat = pattern_coords(panel, mm[verts])
        pat_tris = np.vectorize(lambda v: remap[int(v)] - base)(tris[faces])
        pat_area = tri_areas(np.c_[pat, np.zeros(len(pat))], pat_tris).sum()
        body_area = tri_areas(Pts, tris[faces]).sum() * 1e6
        panels_report[panel] = {
            'faces': int(len(faces)), 'verts': int(len(verts)),
            'pattern_w_mm': round(float(pat[:, 0].max() - pat[:, 0].min())),
            'pattern_h_mm': round(float(pat[:, 1].max() - pat[:, 1].min())),
            'pattern_area_cm2': round(float(pat_area) / 100),
            'body_area_cm2': round(float(body_area) / 100),
            'ease_pct': round(float((pat_area / max(body_area, 1) - 1) * 100), 1),
            'pattern_xy': pat.round(1).tolist(),
            'pattern_tris': pat_tris.tolist(),
        }
        # Initial placement: offset along normals, extra lift + seeded
        # wrinkle in fold zones (deterministic sinusoid in pattern
        # space, so buckling has a wavelength to amplify).
        seed = prm['seed_mm'] * fold_zone[verts] * \
            np.sin(pat[:, 0] * 0.16 + pat[:, 1] * 0.11) * \
            np.sin(pat[:, 1] * 0.07 - pat[:, 0] * 0.05)
        lift = (prm['offset_mm'] + 5.0 * fold_zone[verts] + seed) / 1000
        placed = Pts[verts] + N[verts] * lift[:, None]
        for i, v in enumerate(verts):
            copies.setdefault(int(v), []).append(base + i)
        cloth_verts.append(placed)
        cloth_tris.append(np.vectorize(lambda v: remap[int(v)])(tris[faces]))
        orig.append(verts)
        pin_w.append(pin[verts])
        shrink_w.append(shrink[verts] / 0.07)
    cloth_verts = np.vstack(cloth_verts)
    cloth_tris = np.vstack(cloth_tris)
    orig = np.concatenate(orig)
    sewing = []
    for v, idxs in copies.items():
        for a in range(len(idxs)):
            for b in range(a + 1, len(idxs)):
                sewing.append([idxs[a], idxs[b]])
    return dict(cloth_verts=cloth_verts, cloth_tris=cloth_tris, orig=orig,
                sewing=np.array(sewing, np.int32),
                pin_w=np.concatenate(pin_w), shrink_w=np.concatenate(shrink_w),
                panels=panels_report, cloth_faces=cloth_faces,
                fold_zone=fold_zone)

def draw_pattern(panels, path):
    """Pattern layout sheet: every panel in 2D pattern space."""
    from PIL import Image, ImageDraw
    W, H = 1400, 1000
    img = Image.new('RGB', (W, H), (24, 24, 28))
    dr = ImageDraw.Draw(img)
    names = sorted(panels)
    cols, rows = 4, 3
    cw, ch = W // cols, H // rows
    palette = [(196, 60, 66), (70, 70, 84), (120, 120, 140), (90, 90, 110)]
    for i, name in enumerate(names):
        p = panels[name]
        pat = np.array(p['pattern_xy'])
        lo, hi = pat.min(0), pat.max(0)
        span = np.maximum(hi - lo, 1)
        scale = min((cw - 30) / span[0], (ch - 46) / span[1])
        ox, oy = (i % cols) * cw + 15, (i // cols) * ch + 34
        pts = np.c_[ox + (pat[:, 0] - lo[0]) * scale,
                    oy + (pat[:, 1] - lo[1]) * scale]
        col = palette[0] if 'front' in name and 'torso' in name else palette[1 + i % 3]
        for t in p['pattern_tris'][::2]:
            dr.polygon([tuple(pts[j]) for j in t], fill=col)
        dr.text(((i % cols) * cw + 15, (i // cols) * ch + 10),
                f"{name} {p['pattern_w_mm']}x{p['pattern_h_mm']}mm "
                f"ease {p['ease_pct']}%", fill=(235, 235, 240))
    img.save(path)

def assemble(body, garment, draped_blender, prm):
    """Weld draped panels + shell mask/gloves/boots into final shell."""
    Pts, tris, kind = body['Pts'].copy(), body['tris'], body['kind']
    draped = np.stack([draped_blender[:, 0], draped_blender[:, 2],
                       -draped_blender[:, 1]], 1)
    # Weld seam copies by original vertex (mean), fold displacement vs
    # the collision body along body normals.
    acc = np.zeros_like(Pts); cnt = np.zeros(len(Pts))
    np.add.at(acc, garment['orig'], draped)
    np.add.at(cnt, garment['orig'], 1)
    covered = cnt > 0
    welded = Pts.copy()
    welded[covered] = acc[covered] / cnt[covered][:, None]
    fold_mm = np.zeros(len(Pts))
    fold_mm[covered] = np.einsum('ij,ij->i', welded[covered] - Pts[covered],
                                 body['N'][covered]) * 1000
    seam_gap = 0.0
    if len(garment['sewing']):
        d = np.linalg.norm(draped[garment['sewing'][:, 0]] -
                           draped[garment['sewing'][:, 1]], axis=1) * 1000
        seam_gap = float(np.percentile(d, 95))
    out = Pts.copy()
    blend = prm.get('drape_blend', 1.0)
    out[covered] = Pts[covered] + (welded[covered] - Pts[covered]) * blend
    if prm.get('smooth'):
        sm = laplacian(out, tris, 1, prm['smooth'])
        out[covered] = sm[covered]
    out[:, 1] = np.maximum(out[:, 1], 0.002)
    stats = {
        'cloth_verts': int(len(draped)),
        'sewing_edges': int(len(garment['sewing'])),
        'seam_gap_p95_mm': round(seam_gap, 2),
        'fold_rms_mm': round(float(np.sqrt((fold_mm[covered] ** 2).mean())), 2),
        'fold_p95_mm': round(float(np.percentile(np.abs(fold_mm[covered]), 95)), 2),
        'fold_max_mm': round(float(np.abs(fold_mm[covered]).max()), 2),
        'drape_shift_rms_mm': round(float(np.sqrt(
            ((welded[covered] - Pts[covered]) ** 2).sum(1).mean()) * 1000), 2),
    }
    return out, fold_mm, stats

# ----------------------------------------------------------------- main
def load_body(person, rig, names, cache_dir=None):
    cache = os.path.join(cache_dir or OUT, f'body-{person}.npz')
    if os.path.exists(cache):
        d = np.load(cache)
        return {k: d[k] for k in d.files}
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import shell as S
    Pts, N, tris, JI, JW, kind = S.build_shell(person, rig, names)
    body = dict(Pts=Pts, N=N, tris=tris, JI=JI, JW=JW, kind=kind)
    np.savez(cache, **body)
    return body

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
    ap.add_argument('--no-sim', action='store_true',
                    help='reuse draped verts from a previous run')
    args = ap.parse_args()
    tag = 'final' if args.final else f'iter{args.iter or 1}'
    prm = PARAMS['final' if args.final else (args.iter or 1)]
    people = args.people.split(',') if args.people else \
        (PEOPLE if args.final else ['spidermiles'])
    os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True)
    sys.path.insert(0, os.path.join(ROOT, 'scripts'))
    import person as P
    P.DATA = os.path.expanduser('~/workspace/tools/mpfb2/src/mpfb/data')
    j, bin_ = P.read_glb(os.path.join(ROOT, 'out/scans/Carla.glb'))
    names, world, rig = P.rig_joints(j, bin_)
    results = {}
    for person in people:
        body = load_body(person, rig, names)
        garment = build_garment(body, prm)
        panels = {k: {kk: vv for kk, vv in v.items()
                      if kk not in ('pattern_xy', 'pattern_tris')}
                  for k, v in garment['panels'].items()}
        with open(os.path.join(OUT, f'pattern-{person}.json'), 'w') as f:
            json.dump(panels, f, indent=1)
        draw_pattern(garment['panels'],
                     os.path.join(OUT, f'pattern-{person}.png'))
        work = os.path.join(OUT, f'sim-{tag}-{person}.npz')
        draped_path = os.path.join(OUT, f'draped-{tag}-{person}.npz')
        if not (args.no_sim and os.path.exists(draped_path)):
            np.savez(work, body_verts=to_blender(body['Pts']),
                     body_tris=body['tris'].astype(np.int32),
                     cloth_verts=to_blender(garment['cloth_verts']),
                     cloth_tris=garment['cloth_tris'].astype(np.int32),
                     sewing_edges=garment['sewing'],
                     pin_w=garment['pin_w'].astype(np.float32),
                     shrink_w=garment['shrink_w'].astype(np.float32),
                     params=json.dumps(prm))
            blender_call(['sim', work, draped_path])
        draped = np.load(draped_path)['draped_verts']
        Pts, fold_mm, stats = assemble(body, garment, draped, prm)
        tris, kind = body['tris'], body['kind']
        N = normals(Pts, tris)
        JI, JW = body['JI'], body['JW']
        m = measure(Pts, tris, kind)
        m.update(stats)
        m['encoded_bytes'] = encoded_size(Pts, N, tris, JI, JW, kind)
        m['params'] = prm
        results[person] = m
        print(person, json.dumps(m), flush=True)
        out_name = f'{person}.npz' if args.final else f'{person}-{tag}.npz'
        np.savez(os.path.join(OUT, out_name),
                 Pts=Pts.astype(np.float32), N=N.astype(np.float32),
                 tris=tris.astype(np.int32), JI=JI, JW=JW, kind=kind,
                 UV=ffh_uv(Pts * 1000, kind).astype(np.float32),
                 joint_names=np.array(names), fold_mm=fold_mm.astype(np.float32))
        if args.renders or args.bake:
            bake = args.bake and person == people[0]
            wpath = os.path.join(OUT, f'work-{tag}-{person}.npz')
            export_work(wpath, Pts, tris, JI, JW, kind, bake=bake,
                        fold_mm=fold_mm * prm.get('fold_bake', 0.6) if bake else None)
            blender_call(['renderbake', wpath, f'{tag}-{person}', SHOTS, OUT,
                          'renders' if args.renders else '-',
                          'bake' if bake else '-', 'method-cloth'])
    if args.bake:
        results['_atlas_coverage'] = composite_atlas(OUT)
    mpath = os.path.join(OUT, f'measurements-{tag}.json')
    json.dump(results, open(mpath, 'w'), indent=1)
    print('wrote', mpath)

if __name__ == '__main__':
    main()

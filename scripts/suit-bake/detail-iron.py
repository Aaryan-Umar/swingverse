#!/usr/bin/env python3
"""Suit detail prototype: Iron Spider (red/gold armour).

  python3 out/methods/detail/iron.py [--iter 1|2|3] [--render]

Prototype only: writes out/methods/detail/iron-{atlas,height,rough,
normal}.png (iter1 gets iron-iter1-* names) and, with --render,
out/shots-suits/detail-iron[-iter1]-{front,back,neck,chest}.png via
the gentex harness on out/methods/lens/q-spidermiles.npz. No shared
code, src/, deploy or commit is touched.

Design (researched, no copyrighted textures; all procedural):
comics red/gold armour + MCU cues -- deep scarlet segmented armour
plates over a dark charcoal undersuit at the sides/joints, gold trim
lines along plate edges, a large elongated gold spider emblem with
relief on chest and back, four segmented waldo housings with joint
nodes stowed on the back, gold lens frames, gold forearm bracers /
knee / ankle / knuckle armour, etched gold webbing inlaid into the
red plates, brushed-metal variation, and a roughness split (polished
gold ~0.2 vs satin red armour ~0.38 vs matte undersuit ~0.58).
Height carries plate plateaus, bevel grooves, emblem/waldo relief;
the preview harness shades albedo only, so groove AO / bevel
highlights are also baked into the albedo.

Atlas is the anatomical chart layout of method-q-suits.py /
method-gentex.py at 2048 (S=2 over the 1024 layout), so it can be
downsampled into the existing ffh-iron-* format on integration.
"""
import argparse, importlib.util, json, os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/detail')
S = 2                                   # 2048 master over 1024 layout
CHARTS = [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
          (512, 400, 512, 400), (0, 800, 512, 224), (512, 800, 256, 224),
          (768, 800, 256, 224)]

def _mod(name, rel):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, rel))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', 'scripts/suit-bake/method-gentex.py')
L = _mod('method_lens', 'scripts/suit-bake/method-lens.py')
ss, mix, seg_d = G.ss, G.mix, G.seg_d

# iter1: first pass. iter2: tuned after viewing iter1 renders
# (see report): deeper red, quieter etched web, bigger emblem,
# narrower waldoes, stronger groove AO, less clown-gold on boots.
ITERS = {
 1: dict(red=(.74, .040, .050), gold=(.95, .55, .12), web_alpha=.42,
         emblem_f=.52, emblem_b=.80, emblem_thick=.62, groove=.55,
         trim_w=5.0, waldo_w=19.0, waldo_spread=1.0, joint_r=15.0,
         joint_dark=.92, side_at=198.0, bevel=.10, panel_contrast=.04,
         boot_gold=.85, rough_red=.34, rough_gold=.20,
         pauldron=(105, 78), collar_at=150.0, belt=(952, 1012),
         mask_front=999.0, knee=(58, 66), arm_cap=196.0, elbow=.9,
         shin_w=13.0, web_spacing=56.0),
 # iter2 fixes from viewing iter1: pauldrons/collar shrunk, emblem
 # bigger+thicker, waldoes narrower with smaller joints, web and
 # grooves quieter, belt/knee/arm-cap reduced, mask lens/brow/chin
 # confined to the front of the mask chart (was leaking to back of
 # head through the chart wrap), deeper red.
 2: dict(red=(.67, .033, .044), gold=(.93, .52, .13), web_alpha=.19,
         emblem_f=.74, emblem_b=.98, emblem_thick=1.18, groove=.28,
         trim_w=4.2, waldo_w=11.5, waldo_spread=.86, joint_r=9.0,
         joint_dark=.55, side_at=202.0, bevel=.14, panel_contrast=.055,
         boot_gold=.9, rough_red=.38, rough_gold=.19,
         pauldron=(60, 54), collar_at=96.0, belt=(966, 1006),
         mask_front=158.0, knee=(47, 53), arm_cap=176.0, elbow=.55,
         shin_w=8.0, web_spacing=70.0),
}

# iter3 polish: smaller pauldrons/arm cap (black-gold shoulder wedge),
# collar confined to a thin ring (gold throat bib), mask seams kept
# off the back of the head, thicker emblem legs.
ITERS[3] = dict(ITERS[2], pauldron=(44, 42), arm_cap=162.0,
                collar_at=58.0, collar_y=1508.0, emblem_thick=1.32,
                mask_seam_front=1.0)
ITERS[1].update(collar_y=1494.0, mask_seam_front=0.0)
ITERS[2].update(collar_y=1494.0, mask_seam_front=0.0)

DARK = np.array([.030, .032, .042], np.float32)      # charcoal undersuit
GROOVE = np.array([.10, .012, .016], np.float32)
CYAN = np.array([.55, .95, 1.0], np.float32)

def line(dist, w):
    """Coverage of a stroke of half-width w at signed/unsigned dist."""
    return ss(w, w * .35, np.abs(dist))

def blotch(x, y, seed=0.0):
    """Deterministic low-frequency variation in [-1, 1]."""
    return (np.sin(x * .021 + seed) * np.cos(y * .017 - seed * 1.7) * .55
            + np.sin((x + y) * .0085 + seed * 2.3) * .45)

def brushed(x, y, seed=0.0):
    """Anisotropic brushed-metal streaks (fine across y, long in x)."""
    return np.sin(y * 2.1 + 5.0 * blotch(x * .25, y * .25, seed) + seed) * .6 \
         + np.sin(y * 5.3 + 3.0 * np.sin(x * .013 + seed)) * .4

def metal(col, x, y, seed=0.0, amp=.045):
    """Brushed + blotch variation over a base metal colour."""
    v = 1 + amp * brushed(x, y, seed) + .05 * blotch(x, y, seed + 4.0)
    return np.broadcast_to(np.asarray(col, np.float32), x.shape + (3,)).copy() \
        * v[..., None]

def grid(w, h, x0, x1, y0, y1):
    xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
    ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
    return xs, ys

def poly_d(px, py, pts):
    d = np.full(px.shape, 1e6, np.float32)
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        d = np.minimum(d, seg_d(px, py, ax, ay, bx, by))
    return d

def iron_spider(px, py, cy, scale, elong, thick):
    """Elongated spider emblem SDF: fat body, thick tapered legs."""
    x = px / scale
    y = (py - cy) / (scale * elong)
    qx = np.abs(x)
    d = np.minimum((np.hypot(x / 19, (y + 6) / 46) - 1) * 19,
                   (np.hypot(x / 13.5, (y - 50) / 17) - 1) * 13.5)
    for ax, ay, bx, by, w in [(12, 38, 54, 72, 8.5), (54, 72, 92, 62, 5.0),
                               (14, 20, 62, 42, 8.5), (62, 42, 96, 20, 5.0),
                               (14, 0, 64, -4, 8.5), (64, -4, 96, -36, 5.0),
                               (11, -26, 48, -62, 8.0), (48, -62, 72, -108, 4.6)]:
        d = np.minimum(d, seg_d(qx, y, ax, ay, bx, by) - w * thick)
    return d * scale

def paint(P):
    RED = np.array(P['red'], np.float32)
    GOLD = np.array(P['gold'], np.float32)
    GOLD_D = GOLD * np.array([.78, .72, .62], np.float32)
    img = np.zeros((1024 * S, 1024 * S, 3), np.float32)
    height = np.zeros((1024 * S, 1024 * S), np.float32)
    rough = np.full((1024 * S, 1024 * S), P['rough_red'], np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [r * S for r in rect]
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    def apply_gold(col, hgt, rgh, mask, x, y, seed=1.0, relief=.55):
        gcol = metal(GOLD, x, y, seed, amp=.06)
        # vertical sheen gradient so big gold plates are not flat
        gcol *= (.92 + .16 * ss(830, 1520, y))[..., None] if y.max() > 800 \
            else 1.0
        m = np.clip(mask, 0, 1)
        col = mix(col, gcol, m)
        hgt = hgt + m * relief
        rgh = rgh * (1 - m) + (P['rough_gold'] + .04 * brushed(x, y, seed)) * m
        return col, hgt, rgh

    def groove(col, hgt, rgh, mask, depth=.85):
        m = np.clip(mask, 0, 1)
        col = mix(col, GROOVE, m * P['groove'] + m * .25)
        hgt = hgt - m * depth
        rgh = rgh * (1 - m) + .50 * m
        return col, hgt, rgh

    def etched_web(col, hgt, rgh, px, py, cy, spacing, mask):
        web = L.radial_web(px, py, 0, cy, spacing) * np.clip(mask, 0, 1)
        col = mix(col, GOLD * 1.05, web * P['web_alpha'])
        hgt = hgt - web * .30
        rgh = rgh * (1 - web) + .22 * web
        return col, hgt, rgh

    # ---------------------------------------------------------- torso
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290.0, 291.0
    du_f = np.mod(b - front + 581, 1162) - 581
    du_b = np.mod(b - back + 581, 1162) - 581
    df, db = np.abs(du_f), np.abs(du_b)
    px_f = 172 * np.sin(du_f / 185.0)          # front decal plane x
    px_b = 172 * np.sin(du_b / 185.0)
    col = metal(RED, b, y, seed=2.0)
    hgt = np.zeros(b.shape, np.float32)
    rgh = P['rough_red'] + .05 * brushed(b, y, 2.0) + .03 * blotch(b, y, 6.0)

    # Dark undersuit sides between front/back armour.
    side = ss(P['side_at'], P['side_at'] + 34, df) * \
           ss(P['side_at'], P['side_at'] + 34, db)
    rib = .92 + .08 * np.sin(y * .55)
    col = mix(col, DARK * rib[..., None], side)
    hgt -= side * .45
    rgh = rgh * (1 - side) + .58 * side

    # Plate tint segmentation (front): pecs / abs rows / pelvis.
    pc = P['panel_contrast']
    pec = ss(1288, 1312, y) * ss(1472, 1448, y) * ss(215, 185, df)
    col *= (1 + pc * 1.6 * pec)[..., None]; hgt += pec * .55
    for i, (y0, y1) in enumerate([(1218, 1288), (1148, 1218),
                                  (1078, 1148), (1008, 1078)]):
        row = ss(y0 - 4, y0 + 10, y) * ss(y1 + 4, y1 - 10, y) * ss(168, 140, df)
        col *= (1 + pc * (1 if i % 2 else -1) * row)[..., None]
        hgt += row * .34
    blade = ss(1310, 1340, y) * ss(1490, 1460, y) * ss(215, 185, db)
    col *= (1 + pc * 1.4 * blade)[..., None]; hgt += blade * .5

    # Etched gold webbing inlaid in the red plates.
    col, hgt, rgh = etched_web(col, hgt, rgh, px_f, y, 1362, P['web_spacing'],
                               ss(245, 205, df) * ss(900, 990, y))
    col, hgt, rgh = etched_web(col, hgt, rgh, px_b, y, 1310, P['web_spacing'] + 6,
                               ss(245, 205, db) * ss(940, 1030, y) * .8)

    # Armour panel grooves + bevel highlights (front).
    seams = np.zeros(b.shape, np.float32)
    seams = np.maximum(seams, line(y - (1302 - .0011 * df ** 2), 3.2)
                       * ss(215, 190, df))                       # pec bottom
    seams = np.maximum(seams, line(y - (1452 - .0016 * df ** 2), 3.0)
                       * ss(240, 205, df))                       # clavicle
    for sy in (1218, 1148, 1078):                                # abs rows
        seams = np.maximum(seams, line(y - (sy - .00045 * df ** 2), 2.8)
                           * ss(165, 138, df))
    seams = np.maximum(seams, line(df - 74, 2.6)
                       * ss(1008, 1040, y) * ss(1300, 1272, y))  # rectus edge
    seams = np.maximum(seams, line(df - 3, 2.4)
                       * ss(1000, 1040, y) * ss(1460, 1420, y))  # sternum
    for sgn in (1, -1):                                          # obliques
        seams = np.maximum(seams, line(poly_d(du_f, y,
            [(sgn * 196, 1330), (sgn * 150, 1160), (sgn * 118, 1010)]), 2.8))
        seams = np.maximum(seams, line(poly_d(du_f, y,
            [(sgn * 40, 955), (sgn * 130, 905), (sgn * 185, 845)]), 2.8))
    # Back seams: shoulder blades, spine, lower back.
    seams = np.maximum(seams, line(y - (1336 - .0012 * db ** 2), 3.2)
                       * ss(215, 190, db))
    seams = np.maximum(seams, line(db - 3, 2.4)
                       * ss(990, 1030, y) * ss(1490, 1450, y))
    for sy in (1188, 1118):
        seams = np.maximum(seams, line(y - (sy - .0004 * db ** 2), 2.8)
                           * ss(165, 138, db))
    col *= (1 + P['bevel'] * line(np.abs(y - 1294 + .0011 * df ** 2) - 7, 3.0)
            * ss(215, 190, df))[..., None]                       # bevel light
    col, hgt, rgh = groove(col, hgt, rgh, seams)

    # Gold trim lines: clavicle, pec edge, side armour borders, collar.
    trim = np.zeros(b.shape, np.float32)
    trim = np.maximum(trim, line(y - (1464 - .0016 * df ** 2), P['trim_w'])
                      * ss(255, 215, df))
    trim = np.maximum(trim, line(y - (1286 - .0011 * df ** 2), P['trim_w'] * .8)
                      * ss(215, 190, df))
    trim = np.maximum(trim, line(df - P['side_at'], P['trim_w'] * .8)
                      * ss(920, 1000, y) * ss(1500, 1440, y))
    trim = np.maximum(trim, line(db - P['side_at'], P['trim_w'] * .8)
                      * ss(920, 1000, y) * ss(1500, 1440, y))
    trim = np.maximum(trim, line(y - (1476 - .0010 * db ** 2), P['trim_w'])
                      * ss(240, 200, db))                        # back yoke
    collar = ss(P['collar_y'], P['collar_y'] + 10, y) * np.maximum(ss(P['collar_at'], P['collar_at'] - 38, df), ss(P['collar_at'], P['collar_at'] - 38, db))
    collar *= .75 + .25 * np.sin(b * .22)                        # segmented
    trim = np.maximum(trim, collar)
    # Gold shoulder pauldrons at the sides.
    side_d = np.minimum(np.abs(np.abs(du_f) - 291), np.abs(np.abs(du_b) - 291))
    pauldron = ss(1.0, .72, (side_d / P['pauldron'][0]) ** 2 + ((y - 1426) / P['pauldron'][1]) ** 2)
    col, hgt, rgh = apply_gold(col, hgt, rgh, pauldron * .96, b, y, 3.0, .8)
    col, hgt, rgh = groove(col, hgt, rgh,
                           line((side_d / P['pauldron'][0]) ** 2 + ((y - 1426) / P['pauldron'][1]) ** 2 - .82, .07)
                           * pauldron, .6)
    col, hgt, rgh = apply_gold(col, hgt, rgh, trim, b, y, 1.0, .6)

    # Waist belt: dark band, gold edges, gold centre plate, cyan lights.
    belt = ss(P['belt'][0], P['belt'][0] + 10, y) * ss(P['belt'][1], P['belt'][1] - 10, y)
    col = mix(col, DARK * 1.6, belt * .92); hgt += belt * .5
    rgh = rgh * (1 - belt) + .34 * belt
    belt_trim = np.maximum(line(y - (P['belt'][1] - 4), 3.2), line(y - (P['belt'][0] + 4), 3.2))
    col, hgt, rgh = apply_gold(col, hgt, rgh, belt_trim, b, y, 5.0, .7)
    buckle = ss(56, 44, df) * belt
    col, hgt, rgh = apply_gold(col, hgt, rgh, buckle, b, y, 6.0, .9)
    for lx in (-128, 128):
        dot = ss(6, 3, np.hypot(px_f - lx, y - 986))
        col = mix(col, CYAN, dot); hgt += dot * .35
        rgh = rgh * (1 - dot) + .12 * dot

    # Waldo housings (back): four segmented ridges with joint nodes.
    waldo = np.zeros(b.shape, np.float32)
    joints = np.zeros(b.shape, np.float32)
    paths = []
    for sgn in (1, -1):
        paths.append([(sgn * 30, 1428), (sgn * 74, 1388), (sgn * 86, 1240),
                      (sgn * 80, 1088), (sgn * 64, 1006)])       # inner
        paths.append([(sgn * 44, 1448), (sgn * 128, 1412), (sgn * 152, 1276),
                      (sgn * 146, 1120), (sgn * 122, 1018)])     # outer
    for pts in paths:
        pts = [(jx * P['waldo_spread'], jy) for jx, jy in pts]
        d = poly_d(px_b, y, pts)
        ridge = ss(P['waldo_w'], P['waldo_w'] * .55, d)
        waldo = np.maximum(waldo, ridge)
        for jx, jy in pts[1:-1]:
            joints = np.maximum(joints, ss(P['joint_r'], P['joint_r'] * .55, np.hypot(px_b - jx, y - jy)))
    waldo *= ss(250, 215, db)
    seg_bands = line(np.mod(y + 23, 46) - 23, 2.2) * waldo       # segment rings
    channel = np.zeros(b.shape, np.float32)                      # centre channel
    for pts in paths:
        pts = [(jx * P['waldo_spread'], jy) for jx, jy in pts]
        channel = np.maximum(channel, line(poly_d(px_b, y, pts), 2.4))
    seg_bands = np.maximum(seg_bands, channel * waldo * .8)
    col, hgt, rgh = apply_gold(col, hgt, rgh, waldo, b, y, 7.0, 1.25)
    col = mix(col, GOLD_D, waldo * .35 * ss(6, 14, np.abs(px_b)))  # shaded flank
    col, hgt, rgh = groove(col, hgt, rgh, seg_bands * .9, .7)
    col = mix(col, GOLD_D * .55, joints * waldo * P['joint_dark'])             # joint nodes
    hgt += joints * waldo * .5
    rgh = rgh * (1 - joints * waldo) + .30 * joints * waldo
    spine_dots = np.zeros(b.shape, np.float32)
    for sy in range(1060, 1461, 57):
        spine_dots = np.maximum(spine_dots, ss(8, 4, np.hypot(px_b, y - sy)))
    col, hgt, rgh = apply_gold(col, hgt, rgh, spine_dots * ss(60, 30, db),
                               b, y, 8.0, .8)

    # Elongated gold spider emblems with relief (front + back).
    for px, du, cy, scale, elong in [(px_f, du_f, 1362, P['emblem_f'], 1.30),
                                     (px_b, du_b, 1318, P['emblem_b'], 1.18)]:
        sd = iron_spider(px / .94, y, cy, scale, elong, P['emblem_thick'])
        cover_side = ss(265, 215, np.abs(du))
        outline = ss(5.5, 1.5, sd) * cover_side
        col, hgt, rgh = groove(col, hgt, rgh, outline * .85, .55)
        body = ss(1.6, -1.6, sd) * cover_side
        col, hgt, rgh = apply_gold(col, hgt, rgh, body, b, y, 9.0, 1.15)
        inner = line(sd + 7, 1.8) * body                         # engraved inner line
        col = mix(col, GOLD_D * .8, inner * .8); hgt -= inner * .4
        sheen = body * ss(-40, 90, px) * .18                     # relief shading
        col *= (1 + sheen)[..., None]
    col, hgt, rgh = G.wrap_x(col, hgt, rgh, 10)
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---------------------------------------------------------- legs
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62
        col = metal(RED, lx, ly, seed=11.0)
        hgt = np.zeros(ang.shape, np.float32)
        rgh = P['rough_red'] + .05 * brushed(lx, ly, 11.0)
        col *= (.86 + .26 * np.cos(ang) ** 2)[..., None]
        back_leg = ss(-.15, -.75, np.cos(ang))                   # dark calf/back
        col = mix(col, DARK * 2.4, back_leg * ss(640, 520, ly) * .55)
        rgh = rgh * (1 - back_leg * .4) + .52 * back_leg * .4
        col, hgt, rgh = etched_web(col, hgt, rgh, lx, ly, 730, 54,
                                   ss(.1, .7, np.cos(ang)) * ss(430, 500, ly) * .8)
        seams = np.zeros(ang.shape, np.float32)
        for sy in (806, 646, 392):                               # thigh/knee/shin
            seams = np.maximum(seams, line(ly - (sy + 14 * np.cos(ang)), 3.0))
        seams = np.maximum(seams, line(np.abs(np.abs(ang) - 1.15) * 62, 2.6)
                           * ss(430, 500, ly) * ss(960, 900, ly))
        seams = np.maximum(seams, line(np.abs(np.abs(ang) - .55) * 62, 2.4)
                           * ss(640, 700, ly) * ss(960, 900, ly))  # quad split
        col, hgt, rgh = groove(col, hgt, rgh, seams)
        # Gold knee plate + trim rings + outer thigh stripe.
        knee = ss(1.0, .68, (lx / P['knee'][0]) ** 2 + ((ly - 512) / P['knee'][1]) ** 2)
        col, hgt, rgh = apply_gold(col, hgt, rgh, knee * .97, lx, ly, 12.0, .95)
        col, hgt, rgh = groove(col, hgt, rgh,
                               line((lx / P['knee'][0]) ** 2 + ((ly - 512) / P['knee'][1]) ** 2 - .8, .08)
                               * knee, .6)
        col, hgt, rgh = groove(col, hgt, rgh, line(ly - 512, 2.6) * knee, .6)
        trim = np.maximum(line(ly - (762 + 10 * np.cos(ang)), P['trim_w'] * .8),
                          line(ly - (438 + 10 * np.cos(ang)), P['trim_w'] * .8))
        trim = np.maximum(trim, line(np.abs(np.abs(ang) - 1.57) * 62,
                                     P['trim_w'] * .9)
                          * ss(470, 540, ly) * ss(930, 860, ly))
        col, hgt, rgh = apply_gold(col, hgt, rgh, trim, lx, ly, 13.0, .6)
        # Boot shaft: red armour, gold ankle band + shin guard stripe.
        top = 394 + 16 * np.cos(ang)
        boot = ss(top + 8, top - 8, ly)
        bcol = metal(RED * .92, lx, ly, seed=14.0)
        col = mix(col, bcol, boot)
        shin = line(lx, P['shin_w']) * boot * ss(150, 210, ly)
        col, hgt, rgh = apply_gold(col, hgt, rgh, shin * .95, lx, ly, 15.0, .8)
        ankle = ss(196, 182, ly) * ss(140, 154, ly)
        col, hgt, rgh = apply_gold(col, hgt, rgh, ankle, lx, ly, 16.0, .85)
        col, hgt, rgh = groove(col, hgt, rgh,
                               np.maximum(line(ly - (top + 4), 4.5),
                                          line(ly - 168, 3.0)), .7)
        dot = ss(6, 3, np.hypot(lx - 34, ly - 168))
        col = mix(col, CYAN, dot); hgt += dot * .3
        col, hgt, rgh = G.wrap_x(col, hgt, rgh, 8)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---------------------------------------------------------- arms
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    ay = az * 48
    col = metal(RED, ax, ay, seed=21.0)
    hgt = np.zeros(ax.shape, np.float32)
    rgh = P['rough_red'] + .05 * brushed(ay, ax, 21.0)
    col *= (.86 + .26 * np.cos(az) ** 2)[..., None]
    col, hgt, rgh = etched_web(col, hgt, rgh, ax - 300, ay, 0, 54,
                               ss(430, 380, ax) * .85)
    seams = np.zeros(ax.shape, np.float32)
    for sx in (252, 338, 408):                                   # segment rings
        seams = np.maximum(seams, line(ax - (sx + 18 * np.sin(az)), 3.0))
    seams = np.maximum(seams, line(np.abs(np.abs(az) - 1.25) * 48, 2.6)
                       * ss(180, 230, ax) * ss(420, 380, ax))    # bicep split
    col, hgt, rgh = groove(col, hgt, rgh, seams)
    elbow = ss(356, 374, ax) * ss(410, 392, ax)                  # dark joint
    col = mix(col, DARK * 1.8, elbow * P['elbow']); hgt -= elbow * .5
    rgh = rgh * (1 - elbow) + .56 * elbow
    # Gold shoulder cap edge, bicep stripe, forearm bracer armour.
    cap = ss(P['arm_cap'], P['arm_cap'] - 24, ax)
    col, hgt, rgh = apply_gold(col, hgt, rgh, cap * .92, ax, ay, 22.0, .85)
    col, hgt, rgh = groove(col, hgt, rgh, line(ax - (206 + 16 * np.sin(az)), 3.4), .7)
    stripe = line(ax - (296 + 22 * np.sin(az)), P['trim_w'])
    col, hgt, rgh = apply_gold(col, hgt, rgh, stripe, ax, ay, 23.0, .6)
    bracer = ss(424, 442, ax) * ss(522, 504, ax)
    col, hgt, rgh = apply_gold(col, hgt, rgh, bracer * .97, ax, ay, 24.0, 1.0)
    bseams = np.zeros(ax.shape, np.float32)
    for sx in (456, 486):
        bseams = np.maximum(bseams, line(ax - (sx + 10 * np.sin(az)), 2.8))
    bseams = np.maximum(bseams, line(ay, 2.6) * bracer)
    col, hgt, rgh = groove(col, hgt, rgh, bseams, .75)
    for dy in (-52, 52):                                         # bracer lights
        dot = ss(6.5, 3, np.hypot(ax - 471, ay - dy))
        col = mix(col, CYAN, dot); hgt += dot * .35
        rgh = rgh * (1 - dot) + .12 * dot
    shooter = ss(524, 534, ax) * ss(560, 550, ax)                # web-shooter
    col = mix(col, DARK * 2.0, shooter * .95); hgt += shooter * .8
    rgh = rgh * (1 - shooter) + .30 * shooter
    col = mix(col, CYAN, ss(7, 3.5, np.abs(ax - 542)) * ss(.7, .25, np.abs(az)))
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---------------------------------------------------------- boot foot
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col = metal(RED * .94, bx, bz, seed=31.0)
    hgt = np.zeros(bx.shape, np.float32)
    rgh = P['rough_red'] + .04 * brushed(bx, bz, 31.0)
    col *= (.84 + .28 * ss(-140, 140, bz))[..., None]
    toe = ss(78, 128, bz)                                        # gold toe cap
    col, hgt, rgh = apply_gold(col, hgt, rgh, toe * P['boot_gold'], bx, bz, 32.0, .9)
    heel = ss(-96, -140, bz)
    col, hgt, rgh = apply_gold(col, hgt, rgh, heel * .8, bx, bz, 33.0, .7)
    sole = ss(-150, -172, bz)
    col = mix(col, DARK, sole * .9); rgh = rgh * (1 - sole) + .6 * sole
    seams = np.maximum(line(bz - 72, 3.2), line(bz + 88, 3.0))
    seams = np.maximum(seams, line(bx, 2.6) * ss(20, 70, bz))
    col, hgt, rgh = groove(col, hgt, rgh, seams)
    col, hgt, rgh = etched_web(col, hgt, rgh, bx, bz, 0, 44, ss(70, 20, bz) * .7)
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---------------------------------------------------------- gloves
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col = metal(RED, gx, gy, seed=41.0)
    hgt = np.zeros(gx.shape, np.float32)
    rgh = P['rough_red'] + .04 * brushed(gx, gy, 41.0)
    palm = ss(1120, 1060, gy) * ss(980, 1030, gy) * .0           # (chart is dorsal)
    knuckle = ss(548, 566, gx) * ss(606, 588, gx)                # gold knuckles
    col, hgt, rgh = apply_gold(col, hgt, rgh, knuckle * .96, gx, gy, 42.0, .9)
    fingers = ss(606, 626, gx)                                   # gold finger armour
    col, hgt, rgh = apply_gold(col, hgt, rgh, fingers * .88, gx, gy, 43.0, .7)
    seams = np.zeros(gx.shape, np.float32)
    for sx in (560, 596, 628):
        seams = np.maximum(seams, line(gx - sx, 3.0))
    for sy in (930, 980, 1030, 1080):                            # finger splits
        seams = np.maximum(seams, line(gy - sy, 2.4) * ss(560, 600, gx))
    col, hgt, rgh = groove(col, hgt, rgh, seams)
    wrist = ss(500, 486, gx)
    col, hgt, rgh = apply_gold(col, hgt, rgh, wrist * .9, gx, gy, 44.0, .7)
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---------------------------------------------------------- mask
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90.0)
    col = metal(RED, plane_x, my, seed=51.0)
    hgt = np.zeros(mx.shape, np.float32)
    rgh = P['rough_red'] - .03 + .04 * brushed(plane_x, my, 51.0)
    front_m = ss(P['mask_front'], P['mask_front'] - 44, np.abs(mx))
    col, hgt, rgh = etched_web(col, hgt, rgh, plane_x, my, 1626, 40,
                               ss(150, 105, np.abs(plane_x)) * front_m * .9)
    seams = np.zeros(mx.shape, np.float32)
    seams = np.maximum(seams, line(plane_x, 2.4) * ss(1560, 1600, my)
                       * ss(1760, 1720, my))                     # crown seam
    seams = np.maximum(seams, line(my - (1706 - .004 * plane_x ** 2), 2.8)
                       * ss(130, 95, np.abs(plane_x)))           # crown plate
    seams = np.maximum(seams, line(my - (1546 + .0035 * plane_x ** 2), 2.8)
                       * ss(120, 88, np.abs(plane_x)))           # jaw plate
    for sgn in (1, -1):                                          # cheek plates
        seams = np.maximum(seams, line(poly_d(plane_x, my,
            [(sgn * 62, 1588), (sgn * 88, 1548), (sgn * 84, 1506)]), 2.6))
    col, hgt, rgh = groove(col, hgt, rgh,
                           seams * (front_m if P['mask_seam_front'] else 1.0))
    trim = np.zeros(mx.shape, np.float32)
    trim = np.maximum(trim, line(my - (1524 + .0028 * plane_x ** 2),
                                 P['trim_w'] * .85)
                      * ss(125, 90, np.abs(plane_x)))            # collar trim
    for sgn in (1, -1):                                          # brow trim to lens
        trim = np.maximum(trim, line(poly_d(plane_x, my,
            [(sgn * 14, 1688), (sgn * 58, 1672), (sgn * 92, 1640)]),
            P['trim_w'] * .75))
    col, hgt, rgh = apply_gold(col, hgt, rgh, trim * front_m, plane_x, my, 52.0, .55)
    chin = ss(1532, 1518, my) * ss(46, 30, np.abs(plane_x)) * front_m      # gold chin plate
    col, hgt, rgh = apply_gold(col, hgt, rgh, chin * .9, plane_x, my, 53.0, .7)
    # Gold lens frames painted into the atlas (render overlay adds crisp edge).
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, 1.04)
    frame = ss(9.5, 5.5, sd) * ss(-2.5, .5, sd) * front_m
    col, hgt, rgh = apply_gold(col, hgt, rgh, frame, plane_x, my, 54.0, .95)
    col = mix(col, np.array([.94, .97, 1.0], np.float32), ss(-.5, -3.5, sd) * front_m)
    col, hgt, rgh = G.wrap_x(col, hgt, rgh, 8)
    put((768, 800, 256, 224), col, hgt, rgh)

    return np.clip(img, 0, 1), height, np.clip(rough, .05, .95)

def normal_map(height, rough, strength=3.4):
    normal = np.zeros(height.shape + (4,), np.float32)
    normal[..., 2] = 1
    for x, y, w, h in CHARTS:
        x, y, w, h = x * S, y * S, w * S, h * S
        tile = height[y:y + h, x:x + w]
        blurred = np.asarray(Image.fromarray(
            ((tile - tile.min()) / (np.ptp(tile) + 1e-6) * 255).astype(np.uint8)
        ).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
        gy, gx = np.gradient(blurred)
        n = np.dstack([-gx * strength, gy * strength, np.ones_like(gx)]).astype(np.float32)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal[y:y + h, x:x + w, :3] = n * .5 + .5
    normal[..., 3] = rough
    return normal

def save(arr, path):
    Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(path)
    return os.path.getsize(path)

def render(geom, atlas, prefix):
    """Harness render + gold lens frame overlay (as method-q-suits)."""
    paths = G.render_views(geom, atlas, prefix,
                           views=('front', 'back', 'neck', 'chest'))
    gold = np.array([.95, .55, .12], np.float32)
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, 1.04)
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        img[head & (sd < 7) & (sd >= -.5)] = gold * .92
        img[head & (sd < 2.5) & (sd >= -.5)] = gold * 1.05
        img[head & (sd < -.5)] = [.90, .97, 1.0]      # faint cyan-white lens
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=2, choices=sorted(ITERS))
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    tag = '' if args.iter == max(ITERS) else f'-iter{args.iter}'
    atlas, height, rough = paint(ITERS[args.iter])
    normal = normal_map(height, rough)
    h_norm = (height + 1.2) / 3.0
    files = {
        f'iron{tag}-atlas.png': save(atlas, os.path.join(OUT, f'iron{tag}-atlas.png')),
        f'iron{tag}-height.png': save(h_norm, os.path.join(OUT, f'iron{tag}-height.png')),
        f'iron{tag}-rough.png': save(rough, os.path.join(OUT, f'iron{tag}-rough.png')),
        f'iron{tag}-normal.png': save(normal, os.path.join(OUT, f'iron{tag}-normal.png')),
    }
    gold_m = (atlas[..., 0] > .65) & (atlas[..., 1] > .30) & (atlas[..., 1] < .75)
    red_m = (atlas[..., 0] > .35) & (atlas[..., 1] < .16)
    dark_m = atlas.max(2) < .14
    stats = dict(iter=args.iter, files=files,
                 atlas_mean=atlas.reshape(-1, 3).mean(0).round(3).tolist(),
                 height_range=[round(float(height.min()), 2),
                               round(float(height.max()), 2)],
                 rough_gold=round(float(rough[gold_m].mean()), 3),
                 rough_red=round(float(rough[red_m].mean()), 3),
                 rough_dark=round(float(rough[dark_m].mean()), 3)
                 if dark_m.any() else None,
                 gold_frac=round(float(gold_m.mean()), 3),
                 red_frac=round(float(red_m.mean()), 3))
    if args.render:
        d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
        geom = {k: d[k] for k in d.files}
        atlas1024 = np.asarray(Image.fromarray(
            (atlas * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS),
            np.float32) / 255
        stats['renders'] = [os.path.basename(p) for p in
                            render(geom, atlas1024, f'detail-iron{tag}')]
    with open(os.path.join(OUT, f'iron{tag}-report.json'), 'w') as fh:
        json.dump(stats, fh, indent=1)
    print(json.dumps(stats, indent=1))

if __name__ == '__main__':
    main()

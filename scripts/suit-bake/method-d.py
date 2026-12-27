#!/usr/bin/env python3
"""Method D: sculpt-and-bake Far From Home suit variant.

  python3 scripts/suit-bake/method-d.py --iter 1     # atlas + renders
  python3 scripts/suit-bake/method-d.py --final      # all 6 npz + high-poly

Unlike ffh.py (painted atlas) and shell.py (fitted shell as-is), this
method treats the suit as a sculpt: an anatomical height field in
millimetres -- muscle bellies (pecs with a lower-edge crease, abs,
obliques, serratus, lats, traps, deltoids, arm and leg bellies),
panel seams, raised webbing cords and emblem relief -- is displaced
onto a subdivided high-poly copy of the fitted shell
(out/methods/d/highpoly-<person>.obj), then baked back onto the
game shell's anatomical atlas (same chart layout as ffh.py /
layers.js ffhUV) as albedo + tangent-space normal (roughness in
alpha) + AO. The analytic bake evaluates the same height field per
texel; scripts/suit-bake/method-d-blender.py re-bakes normal/AO in
Blender (Cycles selected-to-active, high-poly -> low shell) as a
cross-check / alternative source.

The low-poly geometry also gets the macro sculpt corrections Nathan
asked for after rejecting the current shell ("no neck, weird pecs"):
the trap/clavicle top line is dropped onto a slope below the jaw,
the neck is narrowed well inside the head width, deltoid caps sit
lower and rounder, and the torso front is re-profiled so the pecs
are the forward-most point and the belly recedes (the old shell's
front was one flat barrel from clavicle to belt). Skeleton, skin
weights and paint kinds (35-40) are shell.py's, untouched in kind;
nothing under src/player/ is written. Outputs land in
out/methods/d/ (atlas PNGs, <person>.npz) and out/shots-suits/
(method-d-iter<N>-*.png renders).
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
sys.path.insert(0, os.path.dirname(__file__))
import person as P          # noqa: E402
import shell as S           # noqa: E402

OUT = os.path.join(ROOT, 'out', 'methods', 'd')
SHOTS = os.path.join(ROOT, 'out', 'shots-suits')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
W = H = 1024
rng = np.random.default_rng(11)

# Iteration presets: the sculpt corrections, strengthened as the
# renders were judged (see out/shots-suits/method-d-iter<N>-*).
#   trap_front/back: top-line cap at the neck base (mm, bind y)
#   neck:            neck width scale below the jaw
#   pec:             pec plateau displacement (mm)
#   profile:         front/back torso re-profile blend 0..1
#   waist:           waist width scale
#   delt_drop:       extra deltoid-cap lowering (mm)
PRESETS = {
    1: dict(trap_front=1462, trap_back=1490, neck=0.88, pec=4.0,
            profile=0.45, waist=0.97, delt_drop=6, head_w=1.02),
    2: dict(trap_front=1448, trap_back=1478, neck=0.82, pec=5.5,
            profile=0.70, waist=0.94, delt_drop=12, head_w=1.04),
    3: dict(trap_front=1442, trap_back=1472, neck=0.80, pec=7.5,
            profile=0.82, waist=0.93, delt_drop=15, head_w=1.05),
    4: dict(trap_front=1434, trap_back=1468, neck=0.80, pec=7.5,
            profile=0.85, waist=0.93, delt_drop=15, head_w=1.06),
    5: dict(trap_front=1428, trap_back=1464, neck=0.80, pec=7.5,
            profile=0.88, waist=0.93, delt_drop=15, head_w=1.06),
}
FINAL = 5

RED = np.array([.60, .032, .048], np.float32)
RED_HI = np.array([.78, .075, .09], np.float32)
BLACK = np.array([.045, .05, .065], np.float32)
BLACK_HI = np.array([.14, .15, .18], np.float32)
WHITE = np.array([.94, .95, .97], np.float32)


def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def gauss(v, c, w):
    return np.exp(-((v - c) / w) ** 2)


def plateau(v, c, w):
    """Super-gaussian: flat-topped muscle belly with a defined edge."""
    return np.exp(-np.abs((v - c) / w) ** 4)


def interp(y, pts):
    return np.interp(y, [q[0] for q in pts], [q[1] for q in pts])


def noise2(shape, scale):
    small = rng.random((max(2, shape[0] // scale),
                        max(2, shape[1] // scale))).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8)).resize(
        (shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255


# ------------------------------------------------------------ sculpt field
# Height in mm over anatomical chart coordinates. The same field
# displaces the high-poly mesh, the low-poly shell (scaled down) and
# is baked into the atlas, so geometry and normal map agree.

def web_cord(bx, by, cx, cy, spacing=42.):
    """Raised webbing cord: returns (cord height 0..1, groove 0..1)."""
    dx, dy = bx - cx, (by - cy) * .82
    r = np.hypot(dx, dy)
    rings = np.abs((r / spacing) % 1 - .5) * spacing
    spokes = np.abs((np.arctan2(dy, dx) / (2 * np.pi) * 14) % 1 - .5) \
        * np.maximum(r, 40) * .449
    d = np.minimum(rings, spokes)
    cord = ss(3.4, 1.1, d)                      # raised cord body
    groove = ss(1.5, .45, d)                    # dark centre line
    return cord, groove


def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)


def spider_sdf(bx, by, cx, cy, scale):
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


def torso_panels(s, y):
    """Red coverage on the torso. s: signed arc from front centre
    (0 front, +/-290 sides, +/-581 back), y: bind height mm.
    Panel shapes measured from Nathan's reference: red chest panel
    wide over the pecs, pinching at the waist to a point at the
    belt; red shoulder caps; black side sweep; red back yoke."""
    df, db = np.abs(s), 581 - np.abs(s)
    half = interp(y, [(830, 48), (950, 70), (1000, 92), (1080, 112),
                      (1180, 134), (1280, 152), (1380, 158), (1460, 120),
                      (1520, 80)])
    panel = ss(half + 6, half - 6, df) * ss(940, 972, y)
    caps = ss(1330, 1385, y) * ss(400, 315, df)
    yoke = ss(1350, 1400, y) * ss(415, 330, db)
    belt = ss(1000, 1012, y) * ss(1060, 1048, y) * ss(175, 228, df)
    return np.clip(panel + caps + yoke + belt, 0, 1), belt


def sculpt_torso(s, y, par):
    """Muscle/seam/webbing height (mm) on the torso chart."""
    df, db = np.abs(s), 581 - np.abs(s)
    front = ss(300, 190, df)          # 1 at front, 0 at sides/back
    back = ss(300, 190, db)
    h = np.zeros_like(s, np.float32)
    # Pecs: broad flat plateaus, defined lower edge, sternum groove.
    pec = plateau(df, 88, 92) * plateau(y, 1322, 78) * front
    h += par['pec'] * pec
    crease_y = 1246 - 26 * gauss(df, 95, 85)     # lower pec edge curve
    h -= 2.4 * gauss(y, crease_y, 11) * ss(185, 120, df) * front
    h -= 1.7 * gauss(df, 0, 15) * plateau(y, 1305, 130) * front
    # Clavicle ridge and the hollow below it.
    h += 1.1 * gauss(y, 1418 - .18 * df, 9) * ss(190, 90, df) * front
    h -= 1.2 * gauss(y, 1392 - .15 * df, 13) * ss(175, 80, df) * front
    # Abs: three subtle rows, centre line, obliques, serratus fingers.
    for cy in (1196, 1138, 1084):
        h += 2.6 * plateau(df, 46, 52) * plateau(y, cy, 27) * front
        h -= 1.5 * gauss(y, cy - 30, 7) * ss(105, 45, df) * front
    h -= 1.3 * gauss(df, 0, 11) * plateau(y, 1145, 105) * front
    h += 2.2 * plateau(df, 128, 42) * plateau(y, 1135, 95) * front
    for i, cy in enumerate((1272, 1240, 1208)):
        h += 1.0 * gauss(df, 168 + i * 7, 20) * gauss(y, cy, 12) * front
    # Traps (back + top), lats, spine groove, lower-back dimples.
    h += 3.4 * plateau(db, 95, 105) * plateau(y, 1408, 72) * back
    h += 3.8 * plateau(db, 138, 62) * plateau(y, 1258, 128) * back
    h -= 1.8 * gauss(db, 0, 14) * plateau(y, 1260, 190) * back
    h -= 1.6 * gauss(db, 196, 16) * plateau(y, 1245, 150) * back  # lat edge
    h += 2.0 * plateau(db, 70, 60) * plateau(y, 1052, 62) * back
    # Side waist hollow between lat/oblique and hip.
    h -= 1.6 * gauss(df, 288, 34) * plateau(y, 1095, 72)
    h += 3.2 * plateau(db, 82, 72) * plateau(y, 962, 58) * back  # glutes
    h -= 1.6 * gauss(y, 905, 12) * ss(190, 90, db) * back
    red, belt = torso_panels(s, y)
    # Raised webbing cords over the red (front radial, back radial).
    for cx, cy in [(0, 1342), (581, 1448), (-581, 1448)]:
        cord, groove = web_cord(s, y, cx, cy, 43.)
        m = red * (front if cx == 0 else back)
        h += (0.85 * cord - 0.55 * groove) * m
    # Panel seam groove where red meets black, stitched lip beside it.
    edge = ss(.18, .03, np.abs(red - .5))
    h -= 1.15 * edge
    h += 0.35 * ss(.42, .18, np.abs(red - .5)) * ss(.10, .20, np.abs(red - .5))
    # Belt relief + buckle block.
    h += 1.3 * belt
    h += 1.8 * ss(30, 18, np.abs(df - 172)) * ss(1004, 1018, y) \
        * ss(1056, 1042, y)
    # Emblem relief: small chest spider, large back spider.
    sd = spider_sdf(s, y, 0, 1346, .43)
    h += 1.5 * ss(2.4, -2.4, sd)  # chest emblem
    sd = spider_sdf(np.abs(s) - 581, y - 1268, 0, 0, 1.12)
    h += 1.5 * ss(2.8, -2.8, sd) * back
    return h


def sculpt_arm(ax, ang, par):
    """ax: |x| along bind arm, ang: angle around arm (0 = front/top
    in chart terms: cos = outward-facing in render-shell mapping)."""
    h = np.zeros_like(ax, np.float32)
    top = .5 + .5 * np.sin(ang)       # deltoid/biceps side
    under = .5 - .5 * np.sin(ang)     # triceps side
    h += 5.0 * plateau(ax, 212, 62) * (0.35 + 0.65 * top)     # deltoid
    h += 3.6 * plateau(ax, 300, 58) * top                     # biceps
    h += 3.8 * plateau(ax, 312, 66) * under                   # triceps
    h -= 1.6 * gauss(ax, 368, 15)                             # elbow crease
    h += 3.0 * plateau(ax, 428, 52) * (0.4 + 0.6 * top)       # forearm belly
    h -= 1.2 * gauss(ax, 500, 12)                             # wrist
    # Red shoulder cap + forearm band seams, webbing on the cap.
    cap = ss(228, 196, ax)
    band = ss(404, 420, ax) * ss(470, 454, ax)
    h -= 1.1 * (gauss(ax, 212, 6) + gauss(ax, 412, 6) + gauss(ax, 462, 6))
    h += 0.9 * band
    cord, groove = web_cord(ax, ang * 46 + 1150, 168, 1150, 36.)
    h += (0.8 * cord - 0.5 * groove) * cap
    h += 2.0 * ss(484, 496, ax) * ss(530, 518, ax)            # shooter band
    return h


def sculpt_leg(ang, y, par):
    """ang: 0 front of leg, +/-pi back; y: bind height."""
    h = np.zeros_like(y, np.float32)
    front = .5 + .5 * np.cos(ang)
    back = .5 - .5 * np.cos(ang)
    side = np.abs(np.sin(ang))
    h += 4.6 * plateau(y, 762, 128) * (0.3 + 0.7 * front)     # quad mass
    h += 3.2 * plateau(y, 592, 58) * gauss(ang, .55, .5)      # teardrop
    h -= 1.7 * gauss(ang, 0, .16) * plateau(y, 740, 120)      # quad split
    h += 3.4 * plateau(y, 720, 118) * back                    # hamstrings
    h -= 1.8 * gauss(y, 512, 13) * front                      # knee crease
    h += 1.6 * gauss(y, 528, 26) * gauss(ang, 0, .55)         # kneecap
    h += 4.4 * plateau(y, 368, 66) * back                     # calf belly
    h -= 1.5 * gauss(ang, np.pi, .18) * plateau(y, 372, 62)   # calf split
    h += 1.8 * plateau(y, 300, 90) * side                     # shin sides
    # Seam lines + boot top band.
    h -= 1.0 * (gauss(y, 762, 6) * front + gauss(y, 512, 6) * back)
    h += 1.2 * gauss(y, 390, 10)
    h -= 1.1 * gauss(y, 404, 5)
    return h


def sculpt_mask(arc, y, par):
    cord, groove = web_cord(arc, y, 0, 1632, 32.)
    h = 0.8 * cord - 0.55 * groove
    # Jaw taper crease under the chin line, neck cords (SCM) low.
    h -= 1.0 * gauss(y, 1518, 10) * ss(150, 60, np.abs(arc))
    h += 1.6 * gauss(np.abs(arc), 52, 17) * plateau(y, 1496, 44) \
        * ss(120, 40, np.abs(arc))
    return h


def sculpt_glove(gx, gy, par):
    h = 1.4 * plateau(gx, 520, 55) * plateau(gy, 1010, 90)
    h -= 1.2 * (gauss(gx, 560, 7) + .7 * gauss(gx, 594, 7))   # knuckles
    h -= 1.0 * gauss(gx, 486, 6)                              # cuff seam
    return h


def sculpt_boot(bx, bz, par):
    h = 1.2 * plateau(bz, 40, 95)
    h -= 1.1 * gauss(bz, 92, 8) * ss(55, 125, np.abs(bx))     # toe seam
    cord, groove = web_cord(bx, bz + 1150, 0, 1240, 38.)
    h += (0.7 * cord - 0.45 * groove) * ss(20, 90, bz)
    return h


# ------------------------------------------------------------- atlas bake

def cloth(shape, base, hi, rib=0):
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    cell = np.abs(np.sin(xx * .36) * np.sin((yy + xx * .5) * .32))
    ribs = .5 + .5 * np.sin((xx if rib else yy) * 1.25)
    tone = .97 + .018 * cell + .025 * ribs
    tone *= .94 + .11 * noise2(shape, 24)
    col = base[None, None] * tone[..., None] \
        + hi[None, None] * (cell[..., None] * .12)
    micro = cell * .16 + ribs * .20
    return col.astype(np.float32), micro.astype(np.float32)


def bake_atlas(par):
    """Evaluate albedo/height/roughness over the ffhUV chart layout.
    Returns albedo, normal(RGBA, roughness in alpha), ao, height."""
    albedo = np.zeros((H, W, 3), np.float32)
    height = np.zeros((H, W), np.float32)
    rough = np.full((H, W), .62, np.float32)
    ao = np.ones((H, W), np.float32)

    def put(rect, col, hgt, rgh, aov):
        x, y, w, h = rect
        albedo[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh
        ao[y:y + h, x:x + w] = aov

    def finish(col, hgt, rgh, cavity=0.16):
        # AO from sculpt cavity: grooves/creases darken, cords catch
        # light in the normal map instead. Laplacian of height (mm).
        lap = (np.roll(hgt, 1, 0) + np.roll(hgt, -1, 0)
               + np.roll(hgt, 1, 1) + np.roll(hgt, -1, 1) - 4 * hgt)
        aov = np.clip(1 + lap * cavity - np.clip(-hgt, 0, 3) * .045, .55, 1.06)
        return col * aov[..., None], hgt, rgh, aov

    # torso ---------------------------------------------------------
    b = np.linspace(-581, 581, 1024, np.float32)[None].repeat(400, 0)
    y = np.linspace(1520, 830, 400, np.float32)[:, None].repeat(1024, 1)
    s = ((b + 290 + 581) % 1162) - 581        # signed arc from front
    df, db = np.abs(s), 581 - np.abs(s)
    col, micro = cloth((400, 1024), BLACK, BLACK_HI)
    rcol, rmicro = cloth((400, 1024), RED, RED_HI, rib=1)
    red, belt = torso_panels(s, y)
    col = mix(col, rcol, red)
    micro = micro * (1 - red) + rmicro * red
    rgh = .70 - .20 * red
    # Webbing groove shading on red; emblems.
    for cx, cy, m in [(0, 1342, ss(300, 190, df)),
                      (581, 1448, ss(300, 190, db)),
                      (-581, 1448, ss(300, 190, db))]:
        cord, groove = web_cord(s, y, cx, cy, 43.)
        col = mix(col, np.array([.13, .02, .028], np.float32),
                  groove * red * m * .38)
        col += (cord * red * m)[..., None] * .035
    col *= (1 - .34 * gauss(y, 1458, 30) * ss(300, 170, df))[..., None]
    # Muscle AO painted from the same landmarks as the sculpt.
    crease = gauss(y, 1246 - 26 * gauss(df, 95, 85), 13) * ss(185, 110, df)
    col *= (1 - .30 * crease * ss(300, 190, df))[..., None]
    col *= (1 + .07 * plateau(df, 88, 92) * plateau(y, 1345, 62)
            * ss(300, 190, df))[..., None]
    col *= (1 - .13 * gauss(df, 0, 17) * plateau(y, 1300, 135)
            * ss(300, 190, df))[..., None]
    for cy in (1166, 1108):
        col *= (1 - .12 * gauss(y, cy, 9) * ss(110, 45, df)
                * ss(300, 190, df))[..., None]
    sd = spider_sdf(s, y, 0, 1346, .43)
    cover = ss(2.4, -2.4, sd)
    col = mix(col, np.array([.30, .22, .20], np.float32), cover)
    col = mix(col, np.array([.035, .035, .05], np.float32),
              ss(1.2, -3.5, sd) * .78)
    rgh = rgh * (1 - cover) + .30 * cover
    sd = spider_sdf(np.abs(s) - 581, y - 1268, 0, 0, 1.12)
    cover = ss(2.8, -2.8, sd) * ss(300, 190, db)
    col = mix(col, WHITE, cover)
    rgh = rgh * (1 - cover) + .32 * cover
    buckle = ss(30, 18, np.abs(df - 172)) * ss(1004, 1018, y) \
        * ss(1056, 1042, y)
    col = mix(col, np.array([.05, .05, .07], np.float32), buckle * .9)
    rgh = rgh * (1 - buckle) + .34 * buckle
    hgt = sculpt_torso(s, y, par) + micro * .55
    put((0, 0, 1024, 400), *finish(col, hgt, rgh))

    # legs ----------------------------------------------------------
    for side_i in range(2):
        ang = np.linspace(-np.pi, np.pi, 256, np.float32)[None].repeat(400, 0)
        ly = np.linspace(980, 120, 400, np.float32)[:, None].repeat(256, 1)
        col, micro = cloth((400, 256), BLACK, BLACK_HI, rib=1)
        rcol, rmicro = cloth((400, 256), RED, RED_HI)
        boot = ss(396, 374, ly)
        col = mix(col, rcol * .88, boot)
        micro = micro * (1 - boot) + rmicro * boot
        rgh = .72 - .26 * boot
        band = gauss(ly, 390, 11)
        col = mix(col, np.array([.04, .04, .055], np.float32), band * .8)
        cord, groove = web_cord(ang * 62, ly, 0, 300, 40.)
        col = mix(col, np.array([.13, .02, .028], np.float32),
                  groove * boot * .5)
        hgt = sculpt_leg(ang, ly, par) + micro * .55 \
            + (0.7 * cord - 0.45 * groove) * boot
        put((side_i * 256, 400, 256, 400), *finish(col, hgt, rgh))

    # arms ----------------------------------------------------------
    ax = np.linspace(130, 650, 512, np.float32)[None].repeat(400, 0)
    ang = np.linspace(np.pi, -np.pi, 400, np.float32)[:, None].repeat(512, 1)
    col, micro = cloth((400, 512), BLACK, BLACK_HI, rib=1)
    rcol, rmicro = cloth((400, 512), RED, RED_HI)
    cap = ss(228, 196, ax)
    band = ss(404, 420, ax) * ss(470, 454, ax)
    red = np.clip(cap + band, 0, 1)
    col = mix(col, rcol, red)
    micro = micro * (1 - red) + rmicro * red
    rgh = .70 - .20 * red
    stripe = gauss(ax, 437, 8)
    col = mix(col, np.array([.03, .03, .045], np.float32), stripe * band * .9)
    cord, groove = web_cord(ax, ang * 46 + 1150, 168, 1150, 36.)
    col = mix(col, np.array([.13, .02, .028], np.float32),
              groove * cap * .5)
    shooter = ss(484, 496, ax) * ss(530, 518, ax)
    col = mix(col, np.array([.09, .09, .11], np.float32), shooter * .92)
    col = mix(col, RED_HI, gauss(ax, 507, 6)
              * ss(.8, .25, np.abs(ang - np.pi / 2)) * .9)
    rgh = rgh * (1 - shooter) + .35 * shooter
    hgt = sculpt_arm(ax, ang, par) + micro * .55
    put((512, 400, 512, 400), *finish(col, hgt, rgh))

    # boots ---------------------------------------------------------
    bx = np.linspace(-210, 210, 512, np.float32)[None].repeat(224, 0)
    bz = np.linspace(180, -180, 224, np.float32)[:, None].repeat(512, 1)
    col, micro = cloth((224, 512), RED * .92, RED_HI)
    col *= (.80 + .28 * ss(-140, 140, bz))[..., None]
    col = mix(col, RED * .66, ss(100, 155, bz) * .65)
    rgh = np.full((224, 512), .44, np.float32)
    hgt = sculpt_boot(bx, bz, par) + micro * .5
    put((0, 800, 512, 224), *finish(col, hgt, rgh))

    # gloves --------------------------------------------------------
    gx = np.linspace(430, 660, 256, np.float32)[None].repeat(224, 0)
    gy = np.linspace(1120, 840, 224, np.float32)[:, None].repeat(256, 1)
    col, micro = cloth((224, 256), BLACK, BLACK_HI)
    rcol, rmicro = cloth((224, 256), RED, RED_HI)
    fingers = ss(548, 578, gx)
    col = mix(col, rcol, fingers)
    micro = micro * (1 - fingers) + rmicro * fingers
    rgh = .62 - .14 * fingers
    hgt = sculpt_glove(gx, gy, par) + micro * .5
    put((512, 800, 256, 224), *finish(col, hgt, rgh))

    # mask ----------------------------------------------------------
    mx = np.linspace(-283, 283, 256, np.float32)[None].repeat(224, 0)
    my = np.linspace(1760, 1480, 224, np.float32)[:, None].repeat(256, 1)
    col, micro = cloth((224, 256), RED, RED_HI)
    cord, groove = web_cord(mx, my, 0, 1632, 32.)
    col = mix(col, np.array([.11, .018, .026], np.float32), groove * .6)
    col += cord[..., None] * .04
    rgh = np.full((224, 256), .50, np.float32)
    hgt = sculpt_mask(mx, my, par) + micro * .5
    put((768, 800, 256, 224), *finish(col, hgt, rgh))

    # height (mm) -> tangent-space normal. Chart texel size is
    # ~1.1-1.7mm; gradient of mm height over texels, strength tuned
    # so cords/creases read at game distance without sparkle.
    blur = np.asarray(Image.fromarray(
        np.clip((height + 4) / 14 * 255, 0, 255).astype(np.uint8)
    ).filter(ImageFilter.GaussianBlur(.6)), np.float32) / 255 * 14 - 4
    gy_, gx_ = np.gradient(blur)
    strength = 1.15
    normal = np.dstack([-gx_ * strength, gy_ * strength,
                        np.ones_like(gx_)]).astype(np.float32)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    normal_img = np.dstack([normal * .5 + .5, rough])
    return albedo, normal_img, ao, height


# ------------------------------------------------------- geometry sculpt

def chart_coords(Pts, kind):
    """Bind-space anatomical chart coords per vertex (mm), matching
    ffhUV: returns dict of arrays used by the sculpt field."""
    mm = Pts * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    arc = np.arctan2(x, z) * 185
    b = ((arc - 290 + 581) % 1162) - 581
    s = ((b + 290 + 581) % 1162) - 581
    cx = np.where(x < 0, -92, 92)
    leg_ang = np.arctan2(x - cx, z)
    ax = np.clip(np.abs(x), 130, 650)
    axis_y = 1438 - 430 * np.clip((ax - 190) / 348, 0, 1)
    arm_ang = np.arctan2(y - axis_y, z - 14)
    return dict(x=x, y=y, z=z, s=s, leg_ang=leg_ang, ax=ax,
                arm_ang=arm_ang, head_arc=np.arctan2(x, z) * 90)


def sculpt_height_verts(Pts, kind, par):
    c = chart_coords(Pts, kind)
    h = np.zeros(len(Pts), np.float32)
    m = kind == TORSO
    h[m] = sculpt_torso(c['s'][m], c['y'][m], par)
    m = kind == ARM
    h[m] = sculpt_arm(c['ax'][m], c['arm_ang'][m], par)
    m = kind == LEG
    h[m] = sculpt_leg(c['leg_ang'][m], c['y'][m], par)
    m = kind == GLOVE
    h[m] = sculpt_glove(c['ax'][m], c['y'][m], par)
    m = kind == BOOT
    h[m] = sculpt_boot(c['x'][m], c['z'][m], par)
    m = kind == MASK
    h[m] = sculpt_mask(c['head_arc'][m], c['y'][m], par)
    return h


def correct_geometry(Pts, tris, kind, par):
    """Macro sculpt: neck/traps/deltoids/pecs/waist on the low shell."""
    P = Pts.copy()
    mm = P * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    ax = np.abs(x)

    # Torso width: chest/hips a touch wider, waist clearly narrower.
    torso = kind == TORSO
    fx = interp(y, [(820, 1.03), (950, 1.02), (1030, par['waist'] + .03),
                    (1100, par['waist']), (1200, 1.0), (1320, 1.035),
                    (1420, 1.02), (1520, 1.0)])
    P[torso, 0] *= fx[torso]
    # Torso depth: shallower barrel overall.
    fz = interp(y, [(850, .95), (1050, .90), (1250, .905), (1400, .92),
                    (1520, .95)])
    P[torso, 2] = .004 + (P[torso, 2] - .004) * fz[torso]
    mm = P * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    ax = np.abs(x)

    # Front profile: pecs forward-most, clavicle and belly recede.
    # Target front-surface z (mm) at centre, with a pec plateau bump
    # and sternum dip; blended in proportion to how frontal a vertex is.
    prof = interp(y, [(900, 100), (960, 102), (1020, 94), (1080, 89),
                      (1140, 92), (1200, 97), (1260, 106), (1320, 113),
                      (1380, 102), (1410, 82), (1440, 66), (1480, 54), (1540, 50)])
    pec_bump = 6.5 * gauss(ax, 86, 78) * plateau(y, 1318, 82)
    sternum = -5.0 * gauss(ax, 0, 26) * plateau(y, 1300, 120)
    target = prof + pec_bump + sternum - np.maximum(0, ax - 120) ** 2 / 260
    front = torso & (z > 25)
    w = par['profile'] * ss(25, 80, z) * ss(230, 150, ax)
    P[front, 2] = (z[front] * (1 - w[front])
                   + target[front] * w[front]) / 1000
    # Back profile: lats broad, waist hollow, no flat board.
    prof_b = interp(y, [(900, 98), (1000, 92), (1100, 84), (1200, 92),
                        (1300, 102), (1400, 104), (1480, 92), (1540, 80)])
    lat_bump = 6.0 * gauss(ax, 132, 62) * plateau(y, 1260, 130)
    target_b = -(prof_b + lat_bump - np.maximum(0, ax - 130) ** 2 / 300)
    back = torso & (z < -25)
    w = par['profile'] * ss(-25, -80, z) * ss(240, 160, ax)
    P[back, 2] = (z[back] * (1 - w[back])
                  + target_b[back] * w[back]) / 1000

    # Neck: narrow well inside the jaw/head width, throat recedes a
    # little, so a real neck segment reads between mask and traps.
    mask = kind == MASK
    neck = mask & (y < 1570)
    taper = interp(y, [(1420, par['neck']), (1480, par['neck']),
                       (1520, par['neck'] + .05), (1550, par['neck'] + .11),
                       (1570, 1.0)])
    P[neck, 0] *= taper[neck]
    P[neck, 2] = .008 + (P[neck, 2] - .008) * .90
    head = mask & (y >= 1570)
    P[head, 0] *= par['head_w']
    P[head, 2] = .010 + (P[head, 2] - .010) * .96
    # Neck column: mask-classified trap surface below the jaw is
    # pulled onto a neck ellipse, so the neck is a column narrower
    # than the jaw instead of a cone flaring into the traps.
    mm = P * 1000
    col_sel = mask & (mm[:, 1] < 1555)
    rx = interp(mm[:, 1], [(1420, 50), (1480, 52), (1520, 57), (1555, 68)])
    rz = interp(mm[:, 1], [(1420, 56), (1480, 58), (1520, 63), (1555, 76)])
    q = np.c_[mm[:, 0] / rx, (mm[:, 2] - 6) / rz]
    d = np.linalg.norm(q, axis=1)
    over = col_sel & (d > 1)
    blend = .82 * ss(1555, 1500, mm[:, 1])
    tx = mm[:, 0] / np.maximum(d, 1e-6)
    tz = 6 + (mm[:, 2] - 6) / np.maximum(d, 1e-6)
    P[over, 0] = (mm[over, 0] * (1 - blend[over])
                  + tx[over] * blend[over]) / 1000
    P[over, 2] = (mm[over, 2] * (1 - blend[over])
                  + tz[over] * blend[over]) / 1000
    # Mask, not face: smooth nose/lips/chin features under the cloth
    # (lens rims excluded by the eye-box test).
    mm = P * 1000
    face = mask & (mm[:, 1] < 1610) & ~((np.abs(np.abs(mm[:, 0]) - 37) < 30)
                                        & (mm[:, 1] > 1575))
    P = S.smooth_positions(P, tris, face, 7, 0.34)
    P = S.ellipsoid_blend(P, face & (mm[:, 1] > 1545),
                          np.array([0, 1.628, 0.012]),
                          np.array([0.082, 0.118, 0.092]), 0.80)

    # Trap top line: cap torso + deltoid surface on a slope from the
    # neck base down to the shoulder points. This is the "no neck"
    # fix: the old cap sat at jaw height across the whole shoulder.
    mm = P * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    ax = np.abs(x)
    frontness = np.clip((z + 15) / 80, 0, 1)
    limit = (par['trap_back'] - .17 * np.maximum(0, ax - 42)) * (1 - frontness) \
        + (par['trap_front'] - .19 * np.maximum(0, ax - 42)) * frontness
    sel = np.isin(kind, [TORSO, ARM]) & (y > limit) & (ax < 300)
    P[sel, 1] = (limit[sel] + (y[sel] - limit[sel])
                * np.where(ax[sel] < 75, 0.16, 0.38)) / 1000
    # Deltoids: drop the cap mass a little and push it out, so the
    # shoulder point is round and below the trap slope, arm emerging
    # underneath rather than sloping from the neck.
    mm = P * 1000
    delt = (kind == ARM) & (np.abs(mm[:, 0]) > 150) & (np.abs(mm[:, 0]) < 285) \
        & (mm[:, 1] > 1300)
    fall = gauss(np.abs(mm[:, 0]), 212, 58) * ss(1300, 1390, mm[:, 1])
    P[delt, 1] -= par['delt_drop'] * fall[delt] / 1000
    P[delt, 0] += np.sign(mm[delt, 0]) * 5 * fall[delt] / 1000

    # Relax the sculpted regions so caps/profile blend, then apply
    # the fine sculpt displacement at reduced strength (the rest of
    # the detail lives in the baked normal/AO).
    trap_sel = np.isin(kind, [TORSO, ARM]) & (P[:, 1] > 1.30) \
        & (P[:, 1] < 1.58) & (np.abs(P[:, 0]) < .32)
    P = S.smooth_positions(P, tris, trap_sel, 9, 0.34)
    chest_sel = (kind == TORSO) & (P[:, 1] > 1.12) & (P[:, 1] < 1.50)
    P = S.smooth_positions(P, tris, chest_sel, 3, 0.20)
    # Re-apply the neck column + jaw taper after all smoothing.
    mm = P * 1000
    rx = interp(mm[:, 1], [(1420, 49), (1480, 51), (1520, 56), (1555, 67)])
    rz = interp(mm[:, 1], [(1420, 55), (1480, 57), (1520, 62), (1555, 75)])
    q = np.c_[mm[:, 0] / rx, (mm[:, 2] - 6) / rz]
    d = np.linalg.norm(q, axis=1)
    over = (kind == MASK) & (mm[:, 1] < 1555) & (d > 1)
    blend = .88 * ss(1555, 1500, mm[:, 1])
    P[over, 0] = (mm[over, 0] * (1 - blend[over])
                  + mm[over, 0] / d[over] * blend[over]) / 1000
    P[over, 2] = (mm[over, 2] * (1 - blend[over])
                  + (6 + (mm[over, 2] - 6) / d[over]) * blend[over]) / 1000
    jaw = (kind == MASK) & (mm[:, 1] > 1515) & (mm[:, 1] < 1590)
    P[jaw, 0] *= interp(mm[jaw, 1], [(1515, .90), (1550, .92), (1590, 1.0)])
    ears = (kind == MASK) & (mm[:, 1] > 1575) & (mm[:, 1] < 1670) \
        & (np.abs(mm[:, 0]) > 78)
    P[ears, 0] *= .97
    N = S.normals(P, tris)
    h = sculpt_height_verts(P, kind, par)
    P = P + N * (h * np.where(kind == TORSO, 0.62, 0.40) / 1000)[:, None]
    P[:, 1] = np.maximum(P[:, 1], 0.002)
    return P


def subdivide(Pts, tris, kind, levels=2):
    """Midpoint subdivision; kind by majority of parent corners."""
    P, T, K = Pts, tris, kind
    for _ in range(levels):
        edges = {}
        mids = []

        def mid(a, b):
            key = (a, b) if a < b else (b, a)
            if key not in edges:
                edges[key] = len(P) + len(mids)
                mids.append((P[a] + P[b]) / 2)
            return edges[key]

        new = []
        for a, b, c in T:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            new += [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
        P = np.vstack([P, np.array(mids)])
        K = np.concatenate([K, np.zeros(len(mids), np.uint8)])
        # Kind for new verts: nearest parent kind via first edge use.
        for (a, b), idx in edges.items():
            K[idx] = K[a] if K[a] == K[b] else K[a]
        T = np.array(new)
    return P, T, K


def highpoly(Pts, tris, kind, par):
    """Subdivided shell with the full sculpt field displaced."""
    P, T, K = subdivide(Pts, tris, kind, levels=2)
    N = S.normals(P, T)
    h = sculpt_height_verts(P, K, par)
    P = P + N * (h / 1000)[:, None]
    return P, T, K


# ---------------------------------------------------------------- render

def ffh_uv(kind, x, y, z):
    """layers.js ffhUV in pixel coords (x,y,z in mm)."""
    k = kind - 6 if kind >= 35 else kind
    if k == 29:
        arc = np.arctan2(x, z) * 185
        b = ((arc - 290 + 581) % 1162) - 581
        return (b + 581) / 1162 * 1024, (1520 - y) / 690 * 400
    if k == 31:
        cx = -92 if x < 0 else 92
        ang = np.arctan2(x - cx, z)
        side = 0 if x < 0 else 1
        return side * 256 + (ang + np.pi) / (2 * np.pi) * 256, \
            400 + (980 - y) / 860 * 400
    if k == 30:
        ax = min(650, max(130, abs(x)))
        axis_y = 1438 - 430 * min(1, max(0, (ax - 190) / 348))
        ang = np.arctan2(y - axis_y, z - 14)
        return 512 + (ax - 130) / 520 * 512, 400 + (np.pi - ang) / (2 * np.pi) * 400
    if k == 32:
        return 512 + (min(660, max(430, abs(x))) - 430) / 230 * 256, \
            800 + (1120 - min(1120, max(840, y))) / 280 * 224
    if k == 33:
        return (min(210, max(-210, x)) + 210) / 420 * 512, \
            800 + (180 - min(180, max(-180, z))) / 360 * 224
    arc = min(283, max(-283, np.arctan2(x, z) * 90))
    return 768 + (arc + 283) / 566 * 256, \
        800 + (1760 - min(1760, max(1480, y))) / 280 * 224


def posed(Pts, JI, JW, names):
    """Arms down like the reference, by skin-weight share rotation
    about each shoulder pivot (render-shell.mjs approach)."""
    out = Pts.copy() * 1000
    for side, sgn in (('l', 1), ('r', -1)):
        lo = names.index(f'shoulder_{side}')
        hi = names.index(f'pinky_end_{side}')
        clav = lo
        pivot = np.array([sgn * 158, 1389], float)
        share = np.zeros(len(out))
        for k in range(4):
            j, w = JI[:, k], JW[:, k]
            share += np.where((j > lo) & (j <= hi), w, 0)
            share += np.where(j == clav, w * .08, 0)  # clavicle barely rotates
        a = -0.61 * sgn * share
        c, sn = np.cos(a), np.sin(a)
        dx, dy = out[:, 0] - pivot[0], out[:, 1] - pivot[1]
        out[:, 0] = pivot[0] + dx * c - dy * sn
        out[:, 1] = pivot[1] + dx * sn + dy * c
    return out


def render(Pts, N, tris, JI, JW, kind, names, albedo, view, path):
    rest = Pts * 1000
    if view.endswith('bind'):
        view, mm = view[:-4], rest.copy()
    else:
        mm = posed(Pts, JI, JW, names)
    if view in ('neck', 'chest'):
        Wd, Hd = 640, 640
        cy = 1560 if view == 'neck' else 1300
        scale = Hd / (470 if view == 'neck' else 560)
        proj = lambda p: np.c_[Wd / 2 + p[:, 0] * scale,
                                Hd / 2 - (p[:, 1] - cy) * scale, p[:, 2]]
    elif view == 'side':
        Wd, Hd, scale = 520, 820, 820 / 1920
        proj = lambda p: np.c_[Wd / 2 + p[:, 2] * scale,
                                Hd - (p[:, 1] + 70) * scale, p[:, 0]]
    elif view == 'back':
        Wd, Hd, scale = 520, 820, 820 / 1920
        proj = lambda p: np.c_[Wd / 2 - p[:, 0] * scale,
                                Hd - (p[:, 1] + 70) * scale, -p[:, 2]]
    else:
        Wd, Hd, scale = 520, 820, 820 / 1920
        proj = lambda p: np.c_[Wd / 2 + p[:, 0] * scale,
                                Hd - (p[:, 1] + 70) * scale, p[:, 2]]
    ps = proj(mm)
    img = np.full((Hd, Wd, 3), 36, np.float32)
    depth = np.full((Hd, Wd), -1e9, np.float32)
    light = np.array([.35, .55, 1.]); light /= np.linalg.norm(light)
    alb = np.clip(albedo, 0, 1)
    for t in tris:
        p = ps[t]
        area = ((p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1])
                - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0]))
        if abs(area) < 1e-6:
            continue
        n = N[t].mean(0)
        facing = -n[2] if view == 'back' else n[0] if view == 'side' else n[2]
        if facing < -.85:
            continue
        x0, x1 = max(0, int(p[:, 0].min())), min(Wd - 1, int(p[:, 0].max()) + 1)
        y0, y1 = max(0, int(p[:, 1].min())), min(Hd - 1, int(p[:, 1].max()) + 1)
        if x1 < x0 or y1 < y0:
            continue
        yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        w0 = ((p[1, 0] - xx) * (p[2, 1] - yy)
              - (p[1, 1] - yy) * (p[2, 0] - xx)) / area
        w1 = ((p[2, 0] - xx) * (p[0, 1] - yy)
              - (p[2, 1] - yy) * (p[0, 0] - xx)) / area
        w2 = 1 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        d = w0 * p[0, 2] + w1 * p[1, 2] + w2 * p[2, 2]
        sub_d = depth[y0:y1 + 1, x0:x1 + 1]
        hit = inside & (d > sub_d)
        if not hit.any():
            continue
        # Interpolate rest position, sample atlas, lens overlay.
        rx = w0 * rest[t[0], 0] + w1 * rest[t[1], 0] + w2 * rest[t[2], 0]
        ry = w0 * rest[t[0], 1] + w1 * rest[t[1], 1] + w2 * rest[t[2], 1]
        rz = w0 * rest[t[0], 2] + w1 * rest[t[1], 2] + w2 * rest[t[2], 2]
        ks = kind[t]
        tk = ks[0] if ks[0] == ks[1] or ks[0] == ks[2] else ks[1]
        # Vectorised ffh_uv for the triangle's kind.
        u, v = ffh_uv_vec(tk, rx, ry, rz)
        px = np.clip(np.round(u).astype(int), 0, 1023)
        py = np.clip(np.round(v).astype(int), 0, 1023)
        col = alb[py, px].copy()
        if tk == MASK:
            qx, qy = np.abs(rx) - 37, ry - 1628
            ca, sa = np.cos(-.50), np.sin(-.50)
            lx, ly = qx * ca - qy * sa, qx * sa + qy * ca
            dlen = (np.abs(lx) / 17) ** 2.4 + (np.abs(ly) / 25) ** 2.4
            dlen = dlen ** (1 / 2.4)
            lens = np.where((dlen < 1) & (rz > 55), 1.0,
                            np.where((dlen < 1.18) & (rz > 55), .25, 0.))
            col = col * (1 - lens[..., None]) \
                + np.array([.96, .97, 1.]) * lens[..., None]
        nv = (w0[..., None] * N[t[0]] + w1[..., None] * N[t[1]]
              + w2[..., None] * N[t[2]])
        if view == 'back':
            nv = nv * np.array([1, 1, -1.])
        shade = .40 + .72 * np.clip(nv @ light, 0, None)
        sub_img = img[y0:y1 + 1, x0:x1 + 1]
        vals = np.clip(np.power(col, .62) * 255 * shade[..., None] + 10, 0, 255)
        sub_img[hit] = vals[hit]
        sub_d[hit] = d[hit]
    Image.fromarray(img.astype(np.uint8)).save(path)
    return path


def ffh_uv_vec(kind, x, y, z):
    k = kind - 6 if kind >= 35 else kind
    if k == 29:
        arc = np.arctan2(x, z) * 185
        b = ((arc - 290 + 581) % 1162) - 581
        return (b + 581) / 1162 * 1024, (1520 - y) / 690 * 400
    if k == 31:
        cx = np.where(x < 0, -92, 92)
        ang = np.arctan2(x - cx, z)
        side = np.where(x < 0, 0, 1)
        return side * 256 + (ang + np.pi) / (2 * np.pi) * 256, \
            400 + (980 - y) / 860 * 400
    if k == 30:
        ax = np.clip(np.abs(x), 130, 650)
        axis_y = 1438 - 430 * np.clip((ax - 190) / 348, 0, 1)
        ang = np.arctan2(y - axis_y, z - 14)
        return 512 + (ax - 130) / 520 * 512, \
            400 + (np.pi - ang) / (2 * np.pi) * 400
    if k == 32:
        return 512 + (np.clip(np.abs(x), 430, 660) - 430) / 230 * 256, \
            800 + (1120 - np.clip(y, 840, 1120)) / 280 * 224
    if k == 33:
        return (np.clip(x, -210, 210) + 210) / 420 * 512, \
            800 + (180 - np.clip(z, -180, 180)) / 360 * 224
    arc = np.clip(np.arctan2(x, z) * 90, -283, 283)
    return 768 + (arc + 283) / 566 * 256, \
        800 + (1760 - np.clip(y, 1480, 1760)) / 280 * 224


# ------------------------------------------------------------ measurements

def measure(Pts, kind):
    mm = Pts * 1000

    def slice_wd(y, kinds=None, half=14):
        sel = np.abs(mm[:, 1] - y) < half
        if kinds is not None:
            sel &= np.isin(kind, kinds)
        if not sel.any():
            return None
        return (round(float(mm[sel, 0].max() - mm[sel, 0].min())),
                round(float(mm[sel, 2].max() - mm[sel, 2].min())))

    head = kind == MASK
    neck = head & (mm[:, 1] < 1545)
    # Visible neck: jaw underside (lowest mask front-centre vertex
    # above the throat) minus trap front centre top.
    throat = head & (np.abs(mm[:, 0]) < 34) & (mm[:, 2] > 45) \
        & (mm[:, 1] < 1580)
    trap_front = (kind == TORSO) & (np.abs(mm[:, 0]) < 34) & (mm[:, 2] > 40)
    shoulder = np.isin(kind, [TORSO, ARM]) & (mm[:, 1] > 1330) \
        & (mm[:, 1] < 1500)
    return {
        'height_mm': round(float(mm[:, 1].max())),
        'head_w_d_1630': slice_wd(1630, [MASK]),
        'head_h_mm': round(float(mm[head, 1].max() - mm[neck, 1].min()))
        if neck.any() else None,
        'neck_w_d_1500': slice_wd(1500, [MASK]),
        'neck_w_d_1470': slice_wd(1470, [MASK]),
        'visible_neck_front_mm': round(float(mm[throat, 1].max()
                                             - mm[trap_front, 1].max()))
        if throat.any() and trap_front.any() else None,
        'shoulder_outer_w': round(float(2 * np.abs(mm[shoulder, 0]).max())),
        'chest_torso_w_d_1320': slice_wd(1320, [TORSO]),
        'chest_torso_w_d_1250': slice_wd(1250, [TORSO]),
        'waist_torso_w_d_1090': slice_wd(1090, [TORSO]),
        'hips_torso_w_d_960': slice_wd(960, [TORSO]),
        'front_z_1320': round(float(mm[(np.abs(mm[:, 1] - 1320) < 20)
                                       & (kind == TORSO), 2].max())),
        'front_z_1140': round(float(mm[(np.abs(mm[:, 1] - 1140) < 20)
                                       & (kind == TORSO), 2].max())),
        'front_z_1450': round(float(mm[(np.abs(mm[:, 1] - 1450) < 20)
                                       & (kind == TORSO), 2].max())),
    }


def build_person(pid, rig, names, par):
    Pts, N, tris, JI, JW, kind = S.build_shell(pid, rig, names)
    Pts = correct_geometry(Pts, tris, kind, par)
    # Deltoid caps ride the clavicle more than the arm, so lowering
    # the arm does not tear a pit into the shoulder top.
    mm = Pts * 1000
    for side, sgn in (('l', 1), ('r', -1)):
        clav = names.index(f'shoulder_{side}')
        arm = names.index(f'upperarm_{side}')
        sel = (kind == ARM) & (np.sign(mm[:, 0]) == sgn) \
            & (np.abs(mm[:, 0]) > 145) & (np.abs(mm[:, 0]) < 290) \
            & (mm[:, 1] > 1325)
        t = ss(1325, 1420, mm[sel, 1])
        JI[sel] = np.array([clav, arm, arm, arm], np.uint8)
        JW[sel] = np.c_[.55 * t, 1 - .55 * t,
                        np.zeros(int(sel.sum())), np.zeros(int(sel.sum()))]
    N = S.normals(Pts, tris)
    return Pts, N, tris, JI, JW, kind


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--people', default='peter,spidermiles')
    args = ap.parse_args()
    it = FINAL if args.final else (args.iter or FINAL)
    par = PRESETS[it]
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(SHOTS, exist_ok=True)
    P.DATA = os.path.expanduser('~/workspace/tools/mpfb2/src/mpfb/data')
    j, bin_ = P.read_glb(os.path.join(ROOT, 'out/scans/Carla.glb'))
    names, world, rig = P.rig_joints(j, bin_)

    albedo, normal_img, ao, height = bake_atlas(par)
    tag = '' if args.final else f'-iter{it}'
    for name, img in [('atlas-albedo', albedo), ('atlas-normal', normal_img),
                      ('atlas-ao', np.dstack([ao] * 3))]:
        path = os.path.join(OUT, f'{name}{tag}.png')
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
        print('wrote', path)

    people = PEOPLE if args.final else args.people.split(',')
    report = {}
    for pid in people:
        Pts, N, tris, JI, JW, kind = build_person(pid, rig, names, par)
        report[pid] = measure(Pts, kind)
        print(pid, len(Pts), 'verts', len(tris), 'tris',
              json.dumps(report[pid]))
        if args.final:
            np.savez_compressed(
                os.path.join(OUT, f'{pid}.npz'),
                Pts=Pts.astype(np.float32), N=N.astype(np.float32),
                tris=tris.astype(np.int32), JI=JI.astype(np.uint8),
                JW=JW.astype(np.float32), kind=kind.astype(np.uint8))
            print('wrote', os.path.join(OUT, f'{pid}.npz'))
        if pid in ('peter', 'spidermiles'):
            views = ['front', 'back', 'side', 'neck', 'chest',
                     'frontbind', 'neckbind']
            for view in views:
                path = os.path.join(
                    SHOTS, f'method-d-iter{it}-{pid}-{view}.png')
                render(Pts, N, tris, JI, JW, kind, names, albedo, view, path)
                print('render', path)
            if args.final:
                for view in views:
                    path = os.path.join(
                        SHOTS, f'method-d-final-{pid}-{view}.png')
                    render(Pts, N, tris, JI, JW, kind, names, albedo,
                           view, path)
                    print('render', path)
                # High-poly sculpted mesh (the bake source).
                HP, HT, HK = highpoly(Pts, tris, kind, par)
                obj = os.path.join(OUT, f'highpoly-{pid}.obj')
                with open(obj, 'w') as f:
                    f.write(f'# Method D high-poly sculpt, {pid}: '
                            f'{len(HP)} verts {len(HT)} tris, metres\n')
                    for v in HP:
                        f.write(f'v {v[0]:.5f} {v[1]:.5f} {v[2]:.5f}\n')
                    for t in HT:
                        f.write(f'f {t[0]+1} {t[1]+1} {t[2]+1}\n')
                print('wrote', obj, len(HP), 'verts', len(HT), 'tris')
    with open(os.path.join(OUT, f'measurements{tag}.json'), 'w') as f:
        json.dump(report, f, indent=1)


if __name__ == '__main__':
    main()

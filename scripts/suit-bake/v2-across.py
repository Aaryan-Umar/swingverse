#!/usr/bin/env python3
"""V2 Across (Miles) suit painter, matched to Nathan's reference.

  python3 scripts/suit-bake/v2-across.py [--prefix v2-across-final]
                                         [--save-atlas]

Original procedural painting, no copied textures. paint() returns
(atlas, height, rough): float32 2048x2048x3 / 2048x2048 / 2048x2048 in
the same anatomical chart layout sampled by method-gentex.ffh_uv
(torso / 2 legs / arms / boot-foot / gloves / mask), graded with the
shader grade sat 1.22 / contrast 1.10.

Reference design (front): near-black navy suit, large thin red
spray-painted broken circle + chunky spray spider on the chest, big
triangular red deltoid caps whose apex points in toward the emblem,
red lateral stripe from under the armpit down the torso and the
outside of the leg to the ankle, red inner-arm stripe widening to
red fingers/palms, navy sock feet with a red sole only (no sneaker
boot, no cream midsole, no laces), pink-red lens rims (shader frame,
overlaid in previews), subtle dark webbing. Back (checked online:
Across suit carries a red spray spider on the back too, commonly
smaller than the chest emblem): circle + spider at 0.85x front.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
S = 2                                   # 2048 master over 1024 layout
CHARTS = [(x * S, y * S, w * S, h * S) for x, y, w, h in
          [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
           (512, 400, 512, 400), (0, 800, 512, 224), (512, 800, 256, 224),
           (768, 800, 256, 224)]]

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
Q = _mod('method_q_suits', os.path.join(ROOT, 'scripts/suit-bake/method-q-suits.py'))
ss, mix = G.ss, G.mix

# Palette: albedo the shader lights. Base is near-black navy (blue
# channel survives the grade + blue rim light in game); red is the
# reference's pink-leaning spray red.
NAVY   = np.array([.020, .032, .086], np.float32)   # main suit
NAVY2  = np.array([.040, .055, .122], np.float32)   # abdomen / panels
NAVY3  = np.array([.008, .012, .034], np.float32)   # mesh / shadow panel
SLATE  = np.array([.045, .060, .110], np.float32)   # subtle web lines
RED    = np.array([.86, .045, .120], np.float32)    # spray red
RED_HI = np.array([.97, .085, .175], np.float32)
RED_DK = np.array([.46, .020, .060], np.float32)
DARK   = np.array([.006, .008, .018], np.float32)
FRAME  = np.array([.96, .20, .30], np.float32)      # pink-red lens rim

def grid(w, h, x0, x1, y0, y1):
    xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
    ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
    return xs, ys

def noise(shape, cells, seed):
    rng = np.random.default_rng(seed)
    small = (rng.random((cells, cells)) * 255).astype(np.uint8)
    img = Image.fromarray(small).resize((shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255

def cloth(base, xs, ys, seed=1, web=None, web_col=SLATE, web_alpha=.20,
          mesh_mask=None, rough=.60):
    """Fabric: weave + mottling, optional subtle web / mesh texture."""
    h, w = xs.shape
    mott = .90 + .20 * noise((h, w), 26, seed)
    weave = 1 + .040 * np.sin(xs * 2.6) * np.sin(ys * 2.6) \
              + .024 * np.sin(ys * .5 + np.sin(xs * .04) * 2)
    col = np.broadcast_to(base, (h, w, 3)).copy() * (weave * mott)[..., None]
    hgt = (noise((h, w), 110, seed + 7) - .5) * .08
    rgh = np.full((h, w), rough, np.float32)
    if mesh_mask is not None:
        row = np.floor(ys / 12.0)
        xo = (row % 2) * 6.0
        dx = np.abs(((xs + xo) / 12.0) % 1 - .5) * 12.0
        dy = np.abs((ys / 12.0) % 1 - .5) * 12.0
        dots = ss(2.4, 1.1, np.hypot(dx, dy)) * mesh_mask
        col = mix(col, NAVY3, mesh_mask * .55)
        col = mix(col, DARK, dots * .7)
        hgt -= dots * .30
        rgh = rgh * (1 - mesh_mask) + .80 * mesh_mask
    if web is not None:
        col = mix(col, web_col, web * web_alpha)
        hgt += web * .30
        rgh = rgh * (1 - web) + .48 * web
    return col, hgt, rgh

def red_paint(col, hgt, rgh, mask, seed=3, web=None):
    """Sprayed/printed red fill: mottled, slight sheen, black web on top."""
    h, w = mask.shape
    mott = noise((h, w), 90, seed)
    paint = mix(np.broadcast_to(RED_DK, (h, w, 3)).copy(),
                np.broadcast_to(RED_HI, (h, w, 3)).copy(),
                np.clip(.30 + mott * .70, 0, 1))
    paint = mix(paint, RED, np.full((h, w), .50, np.float32))
    col = mix(col, paint, mask * .97)
    if web is not None:
        col = mix(col, DARK, web * mask * .18)
        hgt = hgt + web * mask * .22
    hgt = hgt + mask * .26
    rgh = rgh * (1 - mask) + .42 * mask
    return col, hgt, rgh

def poly_mask(px, py, pts, soft=3.0):
    """Soft mask of a convex polygon (half-plane intersection)."""
    m = np.ones(px.shape, np.float32)
    n = len(pts)
    # signed area for winding
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1]
               for i in range(n))
    sgn = 1.0 if area > 0 else -1.0
    for i in range(n):
        ax, ay = pts[i]; bx, by = pts[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        d = sgn * (ex * (py - ay) - ey * (px - ax)) / max(np.hypot(ex, ey), 1e-6)
        m = np.minimum(m, ss(-soft, soft, d))
    return m

def seam(col, hgt, dist, depth=.45):
    g = ss(2.4, .7, np.abs(dist))
    col = col * (1 - g[..., None] * depth)
    return col, hgt - g * .45

# ------------------------------------------------------- spray emblem
# The torso chart is angular: b - centre = 185 * atan2(x, z), so the
# old plane_x = 172*sin(theta) is NOT anatomical x. The torso radius
# R(y, theta) = hypot(x, z) collapses toward the throat (centre-front
# R ~125 at y1260 but ~67 at y1440) while staying ~155 at the mid-
# chest sides, so a circle drawn in plane_x pinches to a point at the
# top (and bottom) and bulges at the sides: the heart shape. Drawing
# in anatomical x = R(y, theta)*sin(theta) instead makes the emblem
# round in the front/back plane the viewer actually sees. Tables are
# smoothed medians measured from the spidermiles geometry (rows
# y=1220..1460 step 40, cols |theta|=0..1.0 step 0.2).
_R_FRONT = np.array([
    [131, 135, 141, 145, 150, 152], [125, 131, 136, 142, 145, 151],
    [121, 129, 140, 154, 162, 160], [115, 124, 136, 150, 162, 168],
    [99, 101, 110, 120, 130, 130], [82, 83, 88, 88, 84, 80],
    [60, 64, 64, 63, 60, 56]], np.float32)
_R_BACK = np.array([
    [92, 100, 108, 115, 125, 140], [95, 105, 112, 120, 135, 150],
    [100, 110, 118, 130, 145, 160], [102, 110, 121, 135, 152, 164],
    [86, 95, 105, 124, 135, 140], [78, 80, 93, 99, 110, 120],
    [67, 68, 77, 84, 87, 82]], np.float32)

def anatomical_x(db, y, is_front):
    """Chart arc offset db (mm) -> anatomical x (mm) on the torso."""
    theta = db / 185.0
    tab = _R_FRONT if is_front else _R_BACK
    fy = np.clip((y - 1220) / 40.0, 0, 5.999)
    fx = np.clip(np.abs(theta) / 0.2, 0, 4.999)
    iy, ix = fy.astype(int), fx.astype(int)
    ty, tx = fy - iy, fx - ix
    R = (tab[iy, ix] * (1 - tx) + tab[iy, ix + 1] * tx) * (1 - ty) \
        + (tab[iy + 1, ix] * (1 - tx) + tab[iy + 1, ix + 1] * tx) * ty
    return np.sign(theta) * R * np.sin(np.abs(theta))

def _taper_d(px, py, ax, ay, bx, by, wa, wb):
    """Distance to a segment whose half-width tapers wa -> wb."""
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (wa + (wb - wa) * t)

def spider_sd(px, py, scale):
    """Chunky spray spider SDF (mm, anatomical plane, ring radius 100):
    big spiky body and four arched, jointed legs per side as in the
    reference -- the front pair hooks over the top and points back
    down inside the ring, the middle pairs arch out then bend sharply
    down, the rear pair runs long to points below the ring. Legs are
    tapered polylines (half-width ~8 at the root, ~1 at the tip), so
    they read bolder than the thin circle stroke. Original geometry."""
    x, y = px / scale, py / scale
    qx = np.abs(x)
    # Abdomen (pointed teardrop) + cephalothorax + head.
    d = (np.hypot(x / 20, (y + 4) / 28) - 1) * 20
    d = np.minimum(d, _taper_d(qx, y, 0, -14, 0, -42, 12, 1.0))
    d = np.minimum(d, (np.hypot(x / 22, (y - 20) / 18) - 1) * 22)
    d = np.minimum(d, (np.hypot(x / 11, (y - 40) / 12) - 1) * 11)
    # Side spikes on the body, spray-star silhouette.
    d = np.minimum(d, _taper_d(qx, y, 14, 14, 34, 6, 6.5, 1.0))
    d = np.minimum(d, _taper_d(qx, y, 13, -10, 31, -22, 6, 1.0))
    legs = [
        [(8, 28, 7.6), (28, 58, 6.4), (50, 70, 5.2), (64, 52, 4.0),
         (63, 20, 2.1), (62, 8, 0.7)],                     # front hook
        [(16, 12, 8), (46, 28, 6.6), (72, 24, 5.0),
         (82, -10, 3.2), (83, -30, 1.0)],                  # upper-mid
        [(18, 0, 8), (54, 2, 6.2), (68, -20, 4.4),
         (58, -56, 2.4), (54, -70, 0.8)],                  # lower-mid
        [(13, -18, 7.6), (38, -40, 5.6), (46, -72, 3.4),
         (40, -104, 1.0)],                                 # rear, below ring
    ]
    for leg in legs:
        for (ax, ay, wa), (bx, by, wb) in zip(leg, leg[1:]):
            d = np.minimum(d, _taper_d(qx, y, ax, ay, bx, by, wa, wb))
    return d * scale

def spray_emblem(col, hgt, rgh, anat_x, y, cy, radius, seed):
    """Broken spray circle + spider + drips + overspray, centred cy.
    anat_x / y are anatomical mm, so `radius` is a true circle in the
    front/back plane (see anatomical_x for the chart correction)."""
    h, w = anat_x.shape
    py = y - cy
    edge_n = (noise((h, w), 170, seed) - .5) * 3.0 \
           + (noise((h, w), 52, seed + 1) - .5) * 2.6
    # Near-circular ring: true circle with a slight hand-sprayed
    # radius wobble, broken by a few narrow angular gaps + flecks.
    ang = np.arctan2(py, anat_x)
    wob = 1 + .016 * np.sin(3 * ang + seed) + .010 * np.sin(7 * ang + seed * 2)
    circ_d = np.hypot(anat_x, py) - radius * wob + edge_n
    gaps = np.zeros_like(ang)
    for ga, gw in [(2.45, .10), (.62, .08), (-2.15, .11), (-.55, .07)]:
        da = np.abs((ang - ga + np.pi) % (2 * np.pi) - np.pi)
        gaps = np.maximum(gaps, ss(gw, gw * .35, da))
    fleck = ss(.86, .96, noise((h, w), 240, seed + 2))
    circle = ss(3.6, 1.1, np.abs(circ_d)) * (1 - gaps * .90) * (1 - fleck * .40)
    # Spider, sprayed with the same noisy edge.
    sd = spider_sd(anat_x, py, radius / 100.0) + edge_n * .8
    spider = ss(1.7, -1.7, sd) * (1 - fleck * .35)
    mask = np.maximum(circle, spider)
    col, hgt, rgh = red_paint(col, hgt, rgh, mask, seed=seed + 3)
    # Overspray speckle halo outside both strokes.
    speck = noise((h, w), 360, seed + 4)
    near = np.minimum(np.abs(circ_d), np.maximum(sd, 0))
    halo = ss(11, 2, near) * ss(.68, .97, speck + ss(13, 0, near) * .32) \
         * (1 - mask)
    col = mix(col, RED, halo * .20); hgt += halo * .05
    # Drips: from the ring bottom and the lower leg tips, tapered
    # with bulbs (positions on the ring's lower arc, anatomical mm).
    sc = radius / 100.0
    for dx, dy, length, wid in [(2, -radius + 4, 20, 2.2),
                                (-22 * sc, -97 * sc, 15, 1.7),
                                (25 * sc, -96 * sc, 19, 1.7),
                                (-40 * sc, -102 * sc, 12, 1.5),
                                (40 * sc, -102 * sc, 16, 1.5)]:
        top = cy + dy
        t = np.clip((top - y) / max(length, 1), 0, 1)
        in_run = ss(top + 2, top - 4, y) * ss(top - length - 6, top - length + 4, y)
        wob = np.sin(y * .09 + dx) * 1.1
        drip = ss(wid, wid * .35, np.abs(anat_x - dx - wob * t)) * in_run
        bulb = ss(wid * 1.8, wid * .6, np.hypot(anat_x - dx - wob, y - (top - length)))
        a = np.maximum(drip * (1 - t * .3), bulb) * .9
        col, hgt, rgh = red_paint(col, hgt, rgh, a, seed=seed + 5)
    return col, hgt, rgh

# ---------------------------------------------------------------- paint
def paint():
    img = np.zeros((1024 * S, 1024 * S, 3), np.float32)
    height = np.zeros((1024 * S, 1024 * S), np.float32)
    rough = np.full((1024 * S, 1024 * S), .60, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [v * S for v in rect]
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    # ---- torso: bArc -581..581 (front -290, back +291), y 1520..830
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    dmin = np.minimum(df, db)
    mesh_mask = ss(168, 205, dmin) * ss(282, 258, dmin) * ss(1400, 1310, y)
    web = np.maximum(
        L.radial_web(172 * np.sin((b - front) / 185), y, 0, 1352, 52) * ss(330, 240, df),
        L.radial_web(172 * np.sin((b - back) / 185), y, 0, 1330, 52) * ss(330, 240, db))
    col, hgt, rgh = cloth(NAVY, b, y, seed=11, web=web, web_alpha=.16,
                          mesh_mask=mesh_mask)
    # Abdomen panel: lighter slate-navy, chevron point at the waist.
    abd = ss(112, 96, df) * ss(1268, 1236, y) * ss(952 + .55 * df, 986 + .55 * df, y)
    col = mix(col, NAVY2, abd * .50)
    col, hgt = seam(col, hgt, df - 104, .35)
    col, hgt = seam(col, hgt, y - (968 + .55 * df) + 90 * ss(120, 160, df), .35)
    # Chest yoke seam under the collarbone, very subtle.
    col, hgt = seam(col, hgt, y - (1446 - .0006 * dmin ** 2), .28)
    # Lateral red stripe: pointed under the armpit, down to the hip,
    # hugging the side seam so it reads at the silhouette edge.
    stripe_c = 222 + 10 * ss(1330, 1080, y) - 2 * ss(1000, 880, y)
    stripe_w = 6 + 10 * ss(1360, 1240, y)
    stripe = ss(stripe_w + 2.5, stripe_w - 2.5, np.abs(dmin - stripe_c)) \
           * ss(852, 900, y) * ss(1396, 1330, y)
    col, hgt, rgh = red_paint(col, hgt, rgh, stripe, seed=13)
    # Shoulder-cap wedge on the torso: sharp triangular point aimed
    # in at the emblem (apex just clear of the circle), widening over
    # the deltoid junction (arm chart completes the cap). Two convex
    # pieces: the pointed triangle + the outer shoulder block.
    wedge = np.maximum(
        poly_mask(df, y, [(138, 1304), (240, 1432), (302, 1342)], soft=2.2),
        poly_mask(df, y, [(240, 1432), (302, 1442), (302, 1342)], soft=2.2))
    col, hgt, rgh = red_paint(col, hgt, rgh, wedge, seed=15, web=web)
    # Collar: navy ribbed band, no red piping (reference neck is navy).
    collar = ss(1468, 1488, y)
    rib = .5 + .5 * np.sin(b * 1.9)
    col = mix(col, NAVY3, collar * .8)
    hgt += collar * (rib - .5) * .4
    # Spray emblems: chest large; back same motif at 0.86x. Drawn in
    # anatomical x (chart-distortion corrected) so the ring is round
    # on the body, not pointed/heart-shaped.
    for centre, cy, radius, seed, is_front in [(front, 1334, 94, 21, True),
                                               (back, 1330, 81, 31, False)]:
        anat_x = anatomical_x(b - centre, y, is_front)
        near = ss(330, 235, np.abs(b - centre))
        c2, h2, r2 = spray_emblem(col, hgt, rgh, anat_x, y, cy, radius, seed)
        col = mix(col, c2, near); hgt = hgt * (1 - near) + h2 * near
        rgh = rgh * (1 - near) + r2 * near
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---- legs: angle around leg, y 980..120. Navy, outer red stripe
    #      hip->ankle, sock foot with red sole band only.
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62
        mesh_mask = ss(.85, 1.35, np.abs(ang)) * ss(2.55, 2.0, np.abs(ang)) \
                  * ss(320, 460, ly) * ss(940, 860, ly)
        web = L.radial_web(lx, ly, 0, 700, 54) * .5
        col, hgt, rgh = cloth(NAVY, lx, ly, seed=41 + side_i, web=web,
                              web_alpha=.12, mesh_mask=mesh_mask)
        col *= (.86 + .24 * np.cos(ang) ** 2)[..., None]
        outer = (-np.pi / 2 + .32) if side_i == 0 else (np.pi / 2 - .32)
        sw = .108 + .018 * ss(980, 760, ly) - .032 * ss(340, 200, ly)
        stripe = ss(sw + .035, sw - .035, np.abs(ang - outer)) \
               * ss(968, 918, ly) * ss(136, 172, ly)
        col, hgt, rgh = red_paint(col, hgt, rgh, stripe, seed=43 + side_i)
        # Knee seam (front only), faint.
        d = (ly - 528 - 16 * np.cos(ang)) + 80 * ss(.3, -.5, np.cos(ang))
        col, hgt = seam(col, hgt, d, .30)
        # Sock ankle: slightly darker navy, then the red sole band.
        sock = ss(268, 238, ly)
        col = mix(col, NAVY3, sock * .55)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---- arms: |x| 130..650, az around arm (0 front, +pi/2 top,
    #      -pi/2 underside/inner, pi back). Big deltoid cap + inner
    #      stripe widening to the wrist.
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    web = L.radial_web(ax, az * 48, 300, 0, 50)
    mesh_mask = ss(-.5, -1.05, az) * ss(-2.45, -1.95, az) * ss(560, 470, ax)
    col, hgt, rgh = cloth(NAVY, ax, az * 48, seed=51, web=web,
                          web_alpha=.15, mesh_mask=mesh_mask)
    col *= (.86 + .24 * np.cos(az) ** 2)[..., None]
    # Deltoid cap: covers top/front/back of the shoulder, lower edge
    # sweeping down the outer arm; underside stays navy.
    cap_edge = 282 - 88 * ss(.9, 2.2, np.abs(az - np.pi / 2))
    cap_start = 140 + 55 * ss(-.2, 1.57, az) - 25 * ss(1.57, 3.14, az)
    d_under = np.abs((az + np.pi / 2 + np.pi) % (2 * np.pi) - np.pi)
    cap = ss(cap_edge + 7, cap_edge - 7, ax) * ss(.55, 1.05, d_under)
    cap = np.clip(cap, 0, 1) * ss(cap_start, cap_start + 34, ax)
    col, hgt, rgh = red_paint(col, hgt, rgh, cap, seed=53, web=web)
    # Inner-arm stripe: from below the cap to the wrist, widening.
    under_w = .16 + .27 * ss(280, 560, ax)
    under = ss(under_w + .05, under_w - .05, np.abs(az + 1.32)) \
          * ss(206, 262, ax) * ss(648, 612, ax)
    col, hgt, rgh = red_paint(col, hgt, rgh, under, seed=55, web=web)
    # Elbow seam, faint; plain navy wrist (no shooter band in ref).
    col, hgt = seam(col, hgt, ax - 398, .28)
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---- boot foot: x -210..210, z 180..-180 (top view). Navy sock
    #      foot, red sole perimeter + heel wedge. No toe cap/laces.
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    web = L.radial_web(bx, bz, 0, 0, 50) * .5
    col, hgt, rgh = cloth(NAVY, bx, bz, seed=61, web=web, web_alpha=.10,
                          rough=.56)
    col *= (.84 + .24 * ss(-140, 140, bz))[..., None]
    sole = np.zeros_like(bx)
    for cx in (-92, 92):
        dx = bx - cx
        near = ss(80, 60, np.abs(dx))
        # Foot outline inside the chart (measured: dx +-43, z -111..118):
        # thin red sole ring on the outline = sole edge seen from the
        # side. Faded out toward the toe (bz -> +118) so the toe top
        # stays black/navy as in the reference (red sole only, no cap);
        # a faint remnant keeps the sole line reaching the toe tip.
        r = (np.abs(dx / 44) ** 4 + np.abs((bz - 4) / 118) ** 4) ** .25
        toe_front = np.maximum(ss(52, 100, bz) * ss(40, 14, np.abs(dx)),
                               ss(58, 92, bz) * .92)
        sole = np.maximum(sole, ss(.088, .034, np.abs(r - .99)) * near
                          * (1 - .92 * toe_front))
        # Heel wedge: red at the back of the sole, inside the outline.
        heel = ss(-90, -122, bz) * ss(44, 24, np.abs(dx)) * near
        col, hgt, rgh = red_paint(col, hgt, rgh, heel, seed=63)
        # Toe seam arc, faint.
        col, hgt = seam(col, hgt, (bz - (104 - .010 * dx ** 2))
                        + 90 * (1 - near), .30)
    col, hgt, rgh = red_paint(col, hgt, rgh, sole, seed=65)
    rgh = rgh * (1 - sole) + .72 * sole
    hgt += sole * .35
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---- gloves: |x| 430..660, y 1120..840. Red fingers/palm half
    #      with black webbing + finger grooves; navy back-of-hand/wrist
    #      (chart has no palm/dorsal axis, so the split is along |x|).
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    web = L.radial_web(gx, gy, 545, 980, 44)
    col, hgt, rgh = cloth(NAVY, gx, gy, seed=71, web=web, web_alpha=.15)
    fing = ss(506, 540, gx + 12 * np.sin((gy - 980) / 55.0))
    col, hgt, rgh = red_paint(col, hgt, rgh, fing, seed=73, web=web)
    for fy in (896, 952, 1008, 1064):
        groove = ss(3.2, 1.1, np.abs(gy - fy)) * ss(520, 548, gx)
        col *= 1 - groove[..., None] * .6; hgt -= groove * .5
    knuckle = ss(516, 528, gx) * ss(572, 558, gx) \
            * ss(6, 2.5, np.abs((gy - 868) % 56 - 28) - 19)
    col = mix(col, RED_DK, knuckle * .65); hgt += knuckle * .3
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---- mask: head arc -283..283, y 1760..1480. Navy, subtle dark
    #      web, faint centre seam; lens rims are shader geometry.
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    mesh_mask = ss(48, 80, np.abs(plane_x)) * ss(1596, 1552, my)
    web = L.radial_web(plane_x, my, 0, 1628, 46)
    col, hgt, rgh = cloth(NAVY, plane_x, my, seed=81, web=web,
                          web_alpha=.18, mesh_mask=mesh_mask)
    col, hgt = seam(col, hgt, mx, .22)
    collar = ss(1530, 1510, my)
    col = mix(col, NAVY3, collar * .75)
    hgt += collar * ((.5 + .5 * np.sin(mx * 1.9)) - .5) * .4
    put((768, 800, 256, 224), col, hgt, rgh)

    img = Q.grade(img, sat=1.22, contrast=1.10)
    return (img.astype(np.float32), height.astype(np.float32),
            rough.astype(np.float32))

def render(geom, atlas, prefix):
    """Preview renders via method-gentex (ffh_uv) + pink-red lens rims
    overlaid where the shader frame sits."""
    small = np.asarray(Image.fromarray(
        (np.clip(atlas, 0, 1) * 255).astype(np.uint8)
    ).resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    paths = G.render_views(geom, small, prefix,
                           views=('front', 'back', 'side', 'neck', 'chest'))
    for view in ('front', 'neck', 'chest'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        px = (xx - w / 2) / scale + centre[0]
        py = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd_across(np.abs(px) - 37, py - 1628)
        head = (np.abs(px) < 92) & (py > 1545) & (py < 1715)
        img[head & (sd < 7.0) & (sd >= -.5)] = FRAME
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--prefix', default='v2-across-final-spidermiles')
    ap.add_argument('--save-atlas', action='store_true',
                    help='write out/methods/v2/across-atlas.png')
    args = ap.parse_args()
    atlas, height, rough = paint()
    print('atlas', atlas.shape, atlas.dtype, 'mean',
          atlas.reshape(-1, 3).mean(0).round(3),
          'height', height.shape, round(float(height.min()), 2),
          round(float(height.max()), 2),
          'rough', rough.shape, round(float(rough.mean()), 3))
    if args.save_atlas:
        out = os.path.join(ROOT, 'out/methods/v2')
        os.makedirs(out, exist_ok=True)
        path = os.path.join(out, 'across-atlas.png')
        Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(path)
        print('wrote', path, os.path.getsize(path))
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for p in render(geom, atlas, args.prefix):
        print('render', p)

if __name__ == '__main__':
    main()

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

# detail2 round (Nathan: Classic/Iron/Symbiote detail way too little;
# this file owns Iron only). ITERS[4] = detail2-iron-iter1, rendered
# with --detail2 N (writes only out/shots-suits/detail2-iron-iterN-*).
# paint() dispatches to paint2() when P['detail2'] is set; the return
# interface (atlas, height, rough) at 2048 is unchanged, roughness
# split gold .21 / red .38 / dark .53.
ITERS[4] = dict(ITERS[3], detail2=1, red=(.63, .030, .040),
                gold=(.89, .475, .110), rough_red=.38, rough_gold=.21,
                rough_dark=.53, web_alpha=.34, emblem_f=.76,
                emblem_b=.58, emblem_thick=1.25, waldo_w=18.0,
                ao=.55, bevel=.22, scratch=.50, rivet_r=4.2,
                pauldron_scale=1.0, plate_level=1.0, mesh_lift=1.0)
# iter2 (from iter1 renders): plates were floating islands on black,
# gold read as pale slabs, mask had a black centre stripe, back
# emblem was squeezed by over-long waldoes. Deeper red/gold, wider
# plates, red shell on arm/leg backs, bigger emblems, shorter waldoes.
ITERS[5] = dict(ITERS[4], red=(.575, .027, .037), gold=(.845, .425, .085),
                web_alpha=.42, emblem_f=.82, emblem_b=.68, waldo_w=15.5,
                ao=.42, bevel=.18, scratch=.42, pauldron_scale=.92,
                mesh_lift=1.28)
# iter3 (from iter2): etched web read as orange sunbursts and plate
# gaps as black voids. Quieter web, dark-red shell under the plates
# (gaps stay dark, mesh still shows at sides/neck/waist/joints),
# tighter abs rows, bigger/lower back emblem, deeper gold pauldron.
ITERS[6] = dict(ITERS[5], red=(.59, .028, .038), web_alpha=.27,
                emblem_b=.74, waldo_w=14.5, ao=.34, mesh_lift=1.45)
# iter4 final (from iter3): back emblem up a touch, waldo pods/nodes
# quieter, collar less bowtie, elbow/heel patches reduced, bevel and
# etched web back up slightly now the shells carry the gaps.
ITERS[7] = dict(ITERS[6], emblem_b=.78, web_alpha=.30, bevel=.21,
                scratch=.46)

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

# ------------------------------------------------------------ detail2
CHARCOAL = np.array([.058, .062, .076], np.float32)
GUNMETAL = np.array([.105, .108, .122], np.float32)
PALE = np.array([.96, .78, .50], np.float32)

def poly_sdf(px, py, pts):
    """Signed distance to a polygon (negative inside)."""
    d = np.full(px.shape, 1e6, np.float32)
    inside = np.zeros(px.shape, bool)
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        d = np.minimum(d, seg_d(px, py, ax, ay, bx, by))
        if ay != by:
            inside ^= ((ay > py) != (by > py)) & \
                      (px < (bx - ax) * (py - ay) / (by - ay) + ax)
    return np.where(inside, -d, d)

def web_etch(px, py, cx, cy, spacing, seed=0.0):
    """Warped, broken radial webbing (not a regular grid): ring radii
    and spoke angles are modulated, lines fade in blotch patches."""
    qx = px - cx + 14.0 * np.sin(py * .010 + seed)
    qy = (py - cy) * .88 + 10.0 * np.cos(px * .012 - seed)
    r = np.hypot(qx, qy)
    ang = np.arctan2(qy, qx)
    rr = r * (1 + .075 * np.sin(3 * ang + seed) + .045 * np.sin(7 * ang - seed))
    rings = np.abs((rr / spacing) % 1 - .5) * spacing
    aa = ang + .055 * np.sin(r * .021 + seed * 2.0)
    spokes = 14
    spoke = np.abs((aa / (2 * np.pi) * spokes) % 1 - .5) \
        * np.maximum(r, 34) * (2 * np.pi / spokes)
    fade = ss(-.55, .35, blotch(px * .6, py * .6, seed + 9.0))
    return ss(1.9, .6, np.minimum(rings, spoke)) * (.25 + .75 * fade)

def paint2(P):
    """Detail2 Iron: segmented armour plates with bevel/AO/gaps over a
    charcoal mesh undersuit. Same charts/interface as paint()."""
    RED = np.array(P['red'], np.float32)
    GOLD = np.array(P['gold'], np.float32)
    GOLD_D = GOLD * np.array([.76, .70, .60], np.float32)
    img = np.zeros((1024 * S, 1024 * S, 3), np.float32)
    height = np.zeros((1024 * S, 1024 * S), np.float32)
    rough = np.full((1024 * S, 1024 * S), P['rough_dark'], np.float32)

    def put(rect, st):
        x, y, w, h = [r * S for r in rect]
        img[y:y + h, x:x + w] = st['col']
        height[y:y + h, x:x + w] = st['hgt']
        rough[y:y + h, x:x + w] = st['rgh']

    def mesh(px, py, seed=0.0):
        """Charcoal undersuit: diagonal mesh + ribbing, matte."""
        m1 = .5 + .5 * np.sin((px + py) * .85 + seed)
        m2 = .5 + .5 * np.sin((px - py) * .85 - seed)
        weave = m1 * m2
        rib = .92 + .08 * np.sin(py * .5 + seed)
        col = CHARCOAL * P['mesh_lift'] * (.72 + .55 * weave)[..., None] \
            * rib[..., None] * (1 + .10 * blotch(px, py, seed))[..., None]
        return dict(col=col.astype(np.float32),
                    hgt=(-.42 + .13 * weave).astype(np.float32),
                    rgh=(P['rough_dark'] + .035 * brushed(px, py, seed)
                         ).astype(np.float32),
                    mask=np.zeros(px.shape, np.float32))

    def plate(st, px, py, pts, base, rgh_base, level, tint=1.0, seed=0.0,
              web=None, trim=False):
        """One armour plate: plateau height with bevel ramp, baked AO
        in the gap outside it, edge-wear highlight band, brushed metal
        variation, optional etched web / gold edge trim."""
        sdf = poly_sdf(px, py, pts)
        cover = ss(2.5, -2.5, sdf)
        ao_out = ss(17, 3, sdf) * ss(-1.5, 3.5, sdf)
        st['col'] *= (1 - P['ao'] * .62 * ao_out)[..., None]
        st['hgt'] -= ao_out * .30
        ys = [p[1] for p in pts]
        t = np.clip((py - min(ys)) / max(max(ys) - min(ys), 1), 0, 1)
        col = metal(np.asarray(base, np.float32) * tint, px, py, seed,
                    amp=.072)
        col *= (.83 + .27 * t)[..., None]               # top-lit sheen
        band = ss(-17, -5, sdf) * ss(2, -2, sdf)        # bevel band
        wear = band * (.45 + .55 * ss(-.4, .6, blotch(px, py, seed + 3)))
        col *= (1 + P['bevel'] * wear
                - .20 * band * ss(.42, .08, t))[..., None]
        st['col'] = mix(st['col'], col, cover)
        lvl = level * P['plate_level']
        ph = lvl * (.68 + .32 * ss(0, -17, sdf)) - .18 * line(sdf + 2, 2.0)
        st['hgt'] = st['hgt'] * (1 - cover) + np.maximum(st['hgt'], ph) * cover
        pr = rgh_base + .035 * brushed(px, py, seed) \
            + .02 * blotch(px, py, seed + 5)
        st['rgh'] = st['rgh'] * (1 - cover) + pr * cover
        st['mask'] = np.maximum(st['mask'], cover)
        if web is not None:
            cx, cy, spacing = web
            w = web_etch(px, py, cx, cy, spacing, seed) \
                * ss(-7, -18, sdf) * cover
            st['col'] = mix(st['col'], GOLD * 1.06, w * P['web_alpha'])
            st['col'] = mix(st['col'], GROOVE, w * .18)
            st['hgt'] -= w * .16
            st['rgh'] = st['rgh'] * (1 - w) + .24 * w
        if trim:
            tr = line(sdf + 7, 2.3) * cover
            st['col'] = mix(st['col'], metal(GOLD, px, py, seed + 1, .06), tr)
            st['hgt'] += tr * .22
            st['rgh'] = st['rgh'] * (1 - tr) + P['rough_gold'] * tr
        return cover, sdf

    def red_plate(st, px, py, pts, level=.82, tint=1.0, seed=0.0, **kw):
        return plate(st, px, py, pts, RED, P['rough_red'], level, tint,
                     seed, **kw)

    def gold_plate(st, px, py, pts, level=.95, tint=1.0, seed=0.0, **kw):
        return plate(st, px, py, pts, GOLD, P['rough_gold'], level, tint,
                     seed, **kw)

    def trim_line(st, px, py, pts, w=3.4, seed=0.0, base=None):
        d = poly_d(px, py, pts)
        out = line(d, w + 3.0)
        st['col'] = mix(st['col'], GROOVE, out * .55)
        st['hgt'] -= out * .22
        m = line(d, w)
        col = metal(GOLD if base is None else base, px, py, seed, .06)
        st['col'] = mix(st['col'], col, m)
        st['hgt'] += m * .38
        st['rgh'] = st['rgh'] * (1 - m) + P['rough_gold'] * m
        st['mask'] = np.maximum(st['mask'], m)
        return m

    def groove_line(st, px, py, pts, w=3.0):
        d = poly_d(px, py, pts)
        m = line(d, w)
        st['col'] = mix(st['col'], GROOVE, m * .8)
        st['col'] *= (1 + .10 * line(d - w - 4, 2.4))[..., None]
        st['hgt'] -= m * .55
        st['rgh'] = st['rgh'] * (1 - m) + .50 * m
        return m

    def rivets(st, px, py, pts, r=None):
        r = P['rivet_r'] if r is None else r
        for cx, cy in pts:
            d = np.hypot(px - cx, py - cy)
            ring = ss(r + 1.6, r - .5, d)
            core = ss(r * .62, r * .30, d)
            st['col'] = mix(st['col'], GROOVE, ring * .75)
            st['col'] = mix(st['col'], GOLD * 1.08, core)
            st['col'] *= (1 + .25 * ss(r * .5, 0, np.hypot(px - cx + r * .3,
                                                           py - cy - r * .3))
                          )[..., None]
            st['hgt'] += core * .30 - ring * .10
            st['rgh'] = st['rgh'] * (1 - core) + P['rough_gold'] * core

    def lights(st, px, py, pts, r=5.5):
        for cx, cy in pts:
            d = np.hypot(px - cx, py - cy)
            bezel = ss(r + 4.5, r + 1.5, d)
            core = ss(r, r * .45, d)
            st['col'] = mix(st['col'], GUNMETAL * .6, bezel)
            st['col'] = mix(st['col'], CYAN, core)
            st['col'] = mix(st['col'], np.array([.92, 1, 1], np.float32),
                            ss(r * .45, 0, d) * .8)
            st['hgt'] += core * .28
            st['rgh'] = st['rgh'] * (1 - core) + .12 * core

    def scratches(st, px, py, seed, n, box):
        rng = np.random.default_rng(seed)
        d = np.full(px.shape, 1e6, np.float32)
        for _ in range(n):
            cx, cy = rng.uniform(box[0], box[1]), rng.uniform(box[2], box[3])
            ang = rng.uniform(-.9, .9) + (np.pi / 2 if rng.random() < .3 else 0)
            ln = rng.uniform(16, 64)
            d = np.minimum(d, seg_d(px, py, cx, cy,
                                    cx + ln * np.cos(ang),
                                    cy + ln * np.sin(ang)))
        m = line(d, 1.15) * st['mask'] \
            * (.30 + .70 * ss(-.3, .7, blotch(px, py, seed)))
        st['col'] = mix(st['col'], PALE, m * P['scratch'] * .55)
        st['hgt'] -= m * .10
        st['rgh'] = st['rgh'] * (1 - m) + .30 * m
        # dark scuffs, offset seed
        d2 = np.full(px.shape, 1e6, np.float32)
        for _ in range(n // 2):
            cx, cy = rng.uniform(box[0], box[1]), rng.uniform(box[2], box[3])
            ang = rng.uniform(0, np.pi); ln = rng.uniform(20, 80)
            d2 = np.minimum(d2, seg_d(px, py, cx, cy, cx + ln * np.cos(ang),
                                      cy + ln * np.sin(ang)))
        m2 = line(d2, 2.2) * st['mask'] * .5
        st['col'] *= (1 - .28 * m2 * P['scratch'])[..., None]
        st['rgh'] = st['rgh'] * (1 - m2) + .48 * m2

    def emblem(st, px, py, du, cy, scale, elong, seed=9.0):
        sd = iron_spider(px / .94, py, cy, scale, elong, P['emblem_thick'])
        cover_side = ss(265, 215, np.abs(du))
        outline = ss(7.5, 2.0, sd) * cover_side
        st['col'] = mix(st['col'], GROOVE, outline * .85)
        st['hgt'] -= outline * .35
        body = ss(1.8, -1.8, sd) * cover_side
        col = metal(GOLD, px, py, seed, amp=.07)
        col *= (.90 + .22 * ss(cy - 90, cy + 90, py))[..., None]
        col *= (1 + .20 * body * ss(-46, 80, px))[..., None]
        st['col'] = mix(st['col'], col, body)
        st['hgt'] = st['hgt'] * (1 - body) \
            + np.maximum(st['hgt'], 1.28 * ss(3, -9, sd)) * body
        st['rgh'] = st['rgh'] * (1 - body) \
            + (P['rough_gold'] + .03 * brushed(px, py, seed)) * body
        inner = line(sd + 7.5, 1.9) * body
        st['col'] = mix(st['col'], GOLD_D * .78, inner * .85)
        st['hgt'] -= inner * .38
        bands = line(np.mod(py + 17, 34) - 17, 1.7) * body
        st['col'] = mix(st['col'], GOLD_D * .85, bands * .45)
        st['hgt'] -= bands * .20
        st['mask'] = np.maximum(st['mask'], body)
        return body

    def mir(pts, sgn):
        return [(sgn * x, y) for x, y in pts]
    # ---------------------------------------------------------- torso
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    du_f = np.mod(b + 290 + 581, 1162) - 581
    du_b = np.mod(b - 291 + 581, 1162) - 581
    px_f = 172 * np.sin(du_f / 185.0)
    px_b = 172 * np.sin(du_b / 185.0)
    sc = np.where(np.abs(b) < 290.5, b, b - np.sign(b) * 581)  # side-centred
    asc = np.abs(sc)
    st = mesh(b, y, seed=2.0)
    for du in (du_f, du_b):      # dark-red shell: gaps read deep, not void
        red_plate(st, du, y, [(-234, 1522), (234, 1522), (238, 828),
                              (-238, 828)], level=.16, tint=.46, seed=2.5)

    # --- front plates (du_f, y): yoke, pecs, serratus slats, abs,
    # obliques, pelvis. Gaps between plates show the charcoal mesh.
    red_plate(st, du_f, y, [(-216, 1456), (-170, 1498), (-92, 1512),
                            (-38, 1498), (0, 1507), (38, 1498), (92, 1512),
                            (170, 1498), (216, 1456), (203, 1416),
                            (128, 1439), (52, 1427), (0, 1439), (-52, 1427),
                            (-128, 1439), (-203, 1416)],
              level=.60, tint=.80, seed=3.0)
    for sgn in (1, -1):
        red_plate(st, du_f, y, mir([(10, 1424), (88, 1438), (164, 1430),
                                    (210, 1386), (204, 1322), (156, 1284),
                                    (72, 1274), (15, 1292), (8, 1360)], sgn),
                  level=.98, tint=1.10 if sgn > 0 else 1.04, seed=4 + sgn,
                  web=(sgn * 98, 1364, 46), trim=True)
        for i, pts in enumerate([
                [(122, 1279), (204, 1314), (213, 1262), (172, 1222),
                 (126, 1238)],
                [(116, 1226), (198, 1250), (205, 1196), (160, 1158),
                 (114, 1182)],
                [(108, 1174), (189, 1190), (194, 1138), (148, 1104),
                 (104, 1132)]]):
            red_plate(st, du_f, y, mir(pts, sgn), level=.72 - .04 * i,
                      tint=(.93, .99, .90)[i], seed=6 + i + sgn,
                      web=(sgn * 168, 1240 - 58 * i, 40))
        red_plate(st, du_f, y, mir([(96, 1096), (172, 1128), (188, 1058),
                                    (152, 1002), (98, 1024)], sgn),
                  level=.68, tint=.96, seed=10 + sgn,
                  web=(sgn * 145, 1072, 42))
    for i, (top, bot, ow) in enumerate([(1284, 1224, 128), (1214, 1152, 120),
                                        (1142, 1078, 112)]):
        for sgn in (1, -1):
            mid = (top + bot) / 2
            red_plate(st, du_f, y, mir([(9, top), (ow - 24, top - 8),
                                        (ow, mid + 5), (ow - 18, bot + 10),
                                        (30, bot), (8, mid - 4)], sgn),
                      level=.84 - .05 * i, tint=(1.04, .95, 1.01)[i],
                      seed=12 + 2 * i + sgn, web=(sgn * 48, mid, 38))
    red_plate(st, du_f, y, [(-78, 1053), (78, 1053), (94, 1007), (0, 985),
                            (-94, 1007)], level=.76, tint=.98, seed=18.0,
              web=(0, 1032, 36))
    # sternum channel: gold rails + rivets down the centre gap
    for sgn in (1, -1):
        trim_line(st, du_f, y, [(sgn * 7, 1426), (sgn * 6, 1330),
                                (sgn * 7, 1280)], w=2.6, seed=19.0)
    rivets(st, du_f, y, [(0, 1408), (0, 1346), (0, 1244), (0, 1174),
                         (0, 1103), (0, 1036)], r=3.8)
    for sgn in (1, -1):
        groove_line(st, du_f, y, [(sgn * 34, 1406), (sgn * 104, 1396),
                                  (sgn * 168, 1368)], w=2.6)
        groove_line(st, du_f, y, [(sgn * 26, 1268), (sgn * 92, 1242)], w=2.4)
        groove_line(st, du_f, y, [(sgn * 26, 1126), (sgn * 84, 1102)], w=2.4)
        trim_line(st, du_f, y, [(sgn * 196, 1328), (sgn * 188, 1220),
                                (sgn * 178, 1120)], w=2.6, seed=19.5)

    # --- back plates (du_b, y): trap yoke, scapulae, lats, lower back
    red_plate(st, du_b, y, [(-212, 1450), (-152, 1500), (-60, 1512),
                            (0, 1501), (60, 1512), (152, 1500), (212, 1450),
                            (191, 1407), (104, 1429), (0, 1417), (-104, 1429),
                            (-191, 1407)], level=.60, tint=.93, seed=21.0)
    for sgn in (1, -1):
        red_plate(st, du_b, y, mir([(17, 1405), (104, 1421), (177, 1387),
                                    (189, 1327), (128, 1295), (39, 1307),
                                    (13, 1351)], sgn),
                  level=.92, tint=1.03, seed=22 + sgn,
                  web=(sgn * 96, 1358, 46), trim=True)
        red_plate(st, du_b, y, mir([(35, 1291), (141, 1283), (197, 1235),
                                    (189, 1147), (119, 1107), (47, 1135),
                                    (29, 1209)], sgn),
                  level=.78, tint=.95, seed=25 + sgn,
                  web=(sgn * 112, 1196, 44))
        red_plate(st, du_b, y, mir([(9, 1121), (85, 1113), (97, 1051),
                                    (41, 1021), (11, 1057)], sgn),
                  level=.74, tint=1.0, seed=28 + sgn)
        red_plate(st, du_b, y, mir([(105, 1099), (179, 1137), (191, 1057),
                                    (139, 1011), (103, 1043)], sgn),
                  level=.66, tint=.91, seed=31 + sgn)

    # --- side torso: diagonal red slats over mesh + gold side trim
    for i, pts in enumerate([[(0, 1268), (66, 1238), (74, 1168), (28, 1112),
                              (0, 1132)],
                             [(0, 1104), (52, 1072), (58, 1012), (18, 972),
                              (0, 992)]]):
        red_plate(st, asc, y, pts, level=.66, tint=.92 + .05 * i,
                  seed=34 + i)
    trim_line(st, asc, y, [(84, 1330), (78, 1200), (70, 1080), (64, 990)],
              w=3.0, seed=36.0)

    # --- pauldrons: large layered gold/red lames over both shoulders
    ps = P['pauldron_scale']
    gold_plate(st, asc, y, [(0, 1522), (104 * ps, 1514), (150 * ps, 1470),
                            (148 * ps, 1412), (86 * ps, 1382), (0, 1394)],
               level=1.08, tint=.98, seed=37.0, trim=True)
    red_plate(st, asc, y, [(0, 1398), (90 * ps, 1386), (150 * ps, 1416),
                           (140 * ps, 1352), (62 * ps, 1318), (0, 1334)],
              level=.94, tint=1.0, seed=38.0, web=(70, 1372, 40))
    gold_plate(st, asc, y, [(0, 1332), (64 * ps, 1316), (128 * ps, 1344),
                            (116 * ps, 1298), (46 * ps, 1280), (0, 1292)],
               level=.84, tint=.94, seed=39.0)
    groove_line(st, asc, y, [(0, 1464), (70 * ps, 1452), (134 * ps, 1468)],
                w=3.2)
    rivets(st, asc, y, [(26, 1492), (86, 1478), (122, 1436), (52, 1396),
                        (104, 1330)], r=4.4)
    lights(st, asc, y, [(34, 1438)], r=5.0)

    # --- collar: dark mesh throat, segmented gold collar tabs
    throat = ss(50, 34, np.abs(du_f)) * ss(1462, 1490, y)
    throat_b = ss(50, 34, np.abs(du_b)) * ss(1462, 1490, y)
    th = np.maximum(throat, throat_b)
    st['col'] = mix(st['col'], CHARCOAL * 1.7, th * .88)
    st['hgt'] -= th * .45
    st['rgh'] = st['rgh'] * (1 - th) + P['rough_dark'] * th
    for du in (du_f, du_b):
        for sgn in (1, -1):
            red_plate(st, du, y, mir([(28, 1512), (88, 1498), (98, 1450),
                                      (54, 1428), (28, 1462)], sgn),
                      level=.70, tint=.92, seed=40.5)
            gold_plate(st, du, y, mir([(16, 1494), (52, 1504), (68, 1482),
                                       (40, 1464), (18, 1474)], sgn),
                       level=.88, tint=.76, seed=41.0)
            gold_plate(st, du, y, mir([(66, 1476), (104, 1486), (118, 1462),
                                       (86, 1446), (64, 1456)], sgn),
                       level=.72, tint=.90, seed=42.0)

    # --- waist: segmented belt over mesh, gold edges, buckle, lights
    belt = ss(1006, 996, y) * ss(950, 960, y)
    st['col'] = mix(st['col'], GUNMETAL * .8, belt * .85)
    st['hgt'] += belt * .34
    st['rgh'] = st['rgh'] * (1 - belt) + .34 * belt
    for yy in (1001, 955):
        m = line(y - yy, 3.0)
        st['col'] = mix(st['col'], metal(GOLD, b, y, 43.0, .06), m)
        st['hgt'] += m * .36
        st['rgh'] = st['rgh'] * (1 - m) + P['rough_gold'] * m
    for du in (du_f, du_b):
        for gx in (-196, -132, -68, 68, 132, 196):
            groove_line(st, du, y, [(gx, 1000), (gx + 4, 957)], w=3.0)
        gold_plate(st, du, y, [(-46, 999), (46, 999), (38, 958), (-38, 958)],
                   level=.92, tint=1.0, seed=44.0)
        red_plate(st, du, y, [(-30, 992), (30, 992), (24, 965), (-24, 965)],
                  level=1.0, tint=1.05, seed=45.0)
        lights(st, du, y, [(-104, 978), (104, 978)], r=5.2)
        rivets(st, du, y, [(-164, 978), (164, 978), (-228, 978), (228, 978)],
               r=3.8)
    # pelvis + hip plates below the belt
    red_plate(st, du_f, y, [(-152, 944), (-60, 956), (0, 944), (60, 956),
                            (152, 944), (170, 882), (104, 840), (0, 860),
                            (-104, 840), (-170, 882)],
              level=.74, tint=.99, seed=46.0, web=(0, 902, 44), trim=True)
    for sgn in (1, -1):
        red_plate(st, du_b, y, mir([(8, 946), (92, 954), (148, 932),
                                    (156, 876), (96, 838), (30, 852),
                                    (8, 896)], sgn),
                  level=.72, tint=.90, seed=47.0 + sgn, web=(sgn * 78, 900, 42))
    for du in (du_f, du_b):
        for sgn in (1, -1):
            red_plate(st, du, y, mir([(152, 938), (224, 914), (234, 850),
                                      (176, 822), (150, 874)], sgn),
                      level=.66, tint=.92, seed=48 + sgn)
            trim_line(st, du, y, [(sgn * 142, 928), (sgn * 72, 892),
                                  (0, 868)], w=3.2, seed=50.0)

    # --- waldo housings (back): four segmented mechanical housings
    # flanking the emblem; gunmetal shell, red segment insets, gold
    # rails/ridge, dark joint nodes, gold-rimmed mount pods.
    waldo_paths = []
    for sgn in (1, -1):
        waldo_paths.append((sgn, [(sgn * 88, 1448), (sgn * 98, 1364),
                                  (sgn * 101, 1250), (sgn * 95, 1146),
                                  (sgn * 86, 1082)], P['waldo_w']))
        waldo_paths.append((sgn, [(sgn * 150, 1434), (sgn * 168, 1352),
                                  (sgn * 174, 1240), (sgn * 166, 1132),
                                  (sgn * 152, 1074)], P['waldo_w'] + 2.0))
    for k, (sgn, pts, w) in enumerate(waldo_paths):
        d = poly_d(du_b, y, pts)
        shell = ss(w, w - 6, d)
        phase = 13 * k
        seg_id = np.floor((y + phase) / 56.0)
        gap = line(np.mod(y + phase, 56.0) - 28, 3.6) * shell
        st['col'] *= (1 - .5 * ss(w + 15, w + 2, d) * ss(w - 2, w + 4, d)
                      )[..., None]                       # AO halo
        scol = metal(GUNMETAL, du_b, y, 52 + k, amp=.07)
        scol *= (.88 + .24 * ss(w, 0, d))[..., None]
        st['col'] = mix(st['col'], scol, shell)
        st['hgt'] = st['hgt'] * (1 - shell) \
            + np.maximum(st['hgt'], 1.05 + .35 * ss(w, 0, d)) * shell
        st['rgh'] = st['rgh'] * (1 - shell) + .30 * shell
        inset = ss(w - 6.5, w - 10.5, d) * (1 - gap)
        icol = metal(RED, du_b, y, 56 + k, amp=.05) \
            * np.where(np.mod(seg_id, 2) > 0, .98, .80)[..., None]
        st['col'] = mix(st['col'], icol, inset * .96)
        st['hgt'] += inset * .16
        st['rgh'] = st['rgh'] * (1 - inset) + P['rough_red'] * inset
        for off, ww in ((w - 3.5, 2.7), (0.0, 2.3)):     # gold rails+ridge
            rail = line(d - off, ww) * (1 - gap * .85)
            st['col'] = mix(st['col'], metal(GOLD, du_b, y, 60 + k, .07),
                            rail)
            st['hgt'] += rail * .34
            st['rgh'] = st['rgh'] * (1 - rail) + P['rough_gold'] * rail
        st['col'] = mix(st['col'], GROOVE, gap * .9)    # segment gaps
        st['hgt'] -= gap * .62
        st['rgh'] = st['rgh'] * (1 - gap) + .52 * gap
        st['mask'] = np.maximum(st['mask'], shell)
        for jx, jy in pts[1:-1]:                          # joint nodes
            jd = np.hypot(du_b - jx, y - jy)
            node = ss(12.5, 8.5, jd)
            st['col'] = mix(st['col'], GUNMETAL * .55, node)
            ring = line(jd - 10.5, 2.3)
            st['col'] = mix(st['col'], metal(GOLD, du_b, y, 64.0, .07), ring)
            st['hgt'] += node * .42 + ring * .2
            rivets(st, du_b, y, [(jx, jy)], r=4.6)
        mx, my = pts[0]                                   # mount pod
        pod = ss(1.0, .78, ((du_b - mx) / 26) ** 2 + ((y - my) / 21) ** 2)
        st['col'] = mix(st['col'], metal(GOLD, du_b, y, 65.0, .07), pod)
        st['hgt'] = st['hgt'] * (1 - pod) + np.maximum(st['hgt'], 1.5) * pod
        st['rgh'] = st['rgh'] * (1 - pod) + P['rough_gold'] * pod
        inner = ss(1.0, .72, ((du_b - mx) / 16) ** 2 + ((y - my) / 12.5) ** 2)
        st['col'] = mix(st['col'], GUNMETAL * .6, inner)
        lights(st, du_b, y, [(mx, my)], r=3.8)
        rivets(st, du_b, y, [(mx - 24, my + 14), (mx + 24, my + 14),
                             (mx - 24, my - 14), (mx + 24, my - 14)], r=3.4)

    # --- emblems + chest lights + rivets + wear
    emblem(st, px_f, y, du_f, 1368, P['emblem_f'], 1.32, seed=9.0)
    emblem(st, px_b, y, du_b, 1316, P['emblem_b'], 1.24, seed=10.0)
    lights(st, du_f, y, [(-138, 1324), (138, 1324)], r=5.0)
    rivets(st, du_f, y, [(-182, 1402), (182, 1402), (-168, 1318),
                         (168, 1318), (-84, 1258), (84, 1258), (-76, 1090),
                         (76, 1090), (-196, 1468), (196, 1468)])
    rivets(st, du_b, y, [(-196, 1462), (196, 1462), (-176, 1348),
                         (176, 1348)])
    scratches(st, du_f, y, 71, 30, (-215, 215, 860, 1500))
    scratches(st, du_b, y, 72, 24, (-215, 215, 860, 1500))
    st['col'], st['hgt'], st['rgh'] = G.wrap_x(st['col'], st['hgt'],
                                               st['rgh'], 10)
    put((0, 0, 1024, 400), st)
    # ---------------------------------------------------------- legs
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62
        alx = np.abs(lx)
        st = mesh(lx, ly, seed=11.0 + side_i)
        red_plate(st, lx, ly, [(-132, 986), (132, 986), (132, 118),
                               (-132, 118)], level=.14, tint=.44, seed=80.0)
        red_plate(st, 195 - alx, ly, [(0, 986), (112, 986), (112, 118),
                                      (0, 118)], level=.14, tint=.42,
                  seed=80.5)
        # thigh: main quad plate, outer gold-accent plate, inner mesh
        red_plate(st, lx, ly, [(-88, 972), (-32, 984), (37, 978), (90, 960),
                               (94, 868), (66, 804), (0, 786), (-65, 802),
                               (-92, 872)], level=.92, tint=1.05, seed=81.0,
                  web=(0, 892, 44), trim=True)
        for sgn in (1, -1):
            red_plate(st, lx, ly, mir([(71, 942), (113, 920), (119, 838),
                                       (93, 781), (67, 819), (63, 897)], sgn),
                      level=.74, tint=.93, seed=82 + sgn)
            gold_plate(st, lx, ly, mir([(79, 874), (115, 853), (117, 799),
                                        (93, 763), (71, 805)], sgn),
                       level=.88, tint=.97, seed=84 + sgn)
            trim_line(st, lx, ly, [(sgn * 96, 946), (sgn * 104, 856),
                                   (sgn * 98, 768)], w=3.0, seed=86.0)
        red_plate(st, lx, ly, [(-65, 791), (0, 775), (67, 789), (73, 711),
                               (39, 663), (0, 651), (-43, 665), (-71, 713)],
                  level=.82, tint=.97, seed=87.0, web=(0, 722, 40))
        for sgn in (1, -1):      # side knee-gap slats over mesh
            red_plate(st, lx, ly, mir([(66, 700), (104, 682), (108, 618),
                                       (76, 584), (60, 640)], sgn),
                      level=.62, tint=.90, seed=88 + sgn)
        # back thigh + hamstring + calf plates (lx wrap) + Achilles trim
        blx = 195 - alx
        red_plate(st, blx, ly, [(0, 974), (88, 950), (98, 840), (66, 744),
                                (0, 764)], level=.80, tint=.94, seed=89.0,
                  web=(42, 862, 44), trim=True)
        red_plate(st, blx, ly, [(0, 744), (66, 724), (72, 632), (40, 564),
                                (0, 584)], level=.72, tint=.88, seed=89.5,
                  web=(32, 656, 40))
        red_plate(st, blx, ly, [(0, 552), (52, 528), (58, 424), (34, 348),
                                (0, 366)], level=.68, tint=.90, seed=90.0,
                  web=(24, 456, 38))
        trim_line(st, blx, ly, [(6, 540), (4, 430), (6, 320)], w=2.8,
                  seed=91.0)
        # gold knee: layered plate, red inset, centre ridge
        gold_plate(st, lx, ly, [(0, 650), (45, 627), (55, 565), (35, 511),
                                (0, 490), (-35, 511), (-55, 565), (-45, 627)],
                   level=1.12, tint=.95, seed=92.0)
        red_plate(st, lx, ly, [(0, 622), (31, 604), (38, 560), (23, 522),
                               (0, 508), (-23, 522), (-38, 560), (-31, 604)],
                  level=1.18, tint=1.06, seed=93.0, web=(0, 566, 34))
        trim_line(st, lx, ly, [(0, 640), (0, 500)], w=3.4, seed=94.0)
        groove_line(st, lx, ly, [(-46, 566), (46, 566)], w=3.0)
        rivets(st, lx, ly, [(-40, 612), (40, 612), (-40, 526), (40, 526)])
        for sgn in (1, -1):      # shin side plates (no black flanks)
            red_plate(st, lx, ly, mir([(50, 494), (110, 470), (114, 392),
                                       (64, 354), (46, 420)], sgn),
                      level=.66, tint=.90, seed=94.5 + sgn)
            red_plate(st, lx, ly, mir([(42, 382), (96, 360), (98, 276),
                                       (54, 232), (38, 302)], sgn),
                      level=.62, tint=.87, seed=95.5 + sgn)
        # shin plates + gold shin guard
        red_plate(st, lx, ly, [(-53, 499), (0, 485), (55, 497), (59, 423),
                               (31, 391), (0, 401), (-33, 391), (-57, 425)],
                  level=.84, tint=1.0, seed=95.0, web=(0, 446, 38))
        red_plate(st, lx, ly, [(-47, 385), (0, 397), (49, 383), (45, 291),
                               (23, 237), (0, 227), (-25, 239), (-45, 295)],
                  level=.80, tint=.95, seed=96.0, web=(0, 316, 38), trim=True)
        gold_plate(st, lx, ly, [(-14, 472), (14, 472), (10, 302), (0, 260),
                                (-10, 302)], level=1.14, tint=1.02, seed=97.0)
        groove_line(st, lx, ly, [(-11, 392), (11, 392)], w=2.6)
        # ankle: segmented gold band (front/sides), dark at back
        band = ss(242, 232, ly) * ss(192, 202, ly) * ss(-.55, .15, np.cos(ang))
        st['col'] = mix(st['col'], metal(GOLD, lx, ly, 98.0, .06), band)
        st['hgt'] += band * .55
        st['rgh'] = st['rgh'] * (1 - band) + P['rough_gold'] * band
        st['mask'] = np.maximum(st['mask'], band)
        for gx in (-92, -46, 46, 92, 138, -138):
            groove_line(st, lx, ly, [(gx, 240), (gx, 196)], w=3.0)
        lights(st, lx, ly, [(34, 217)], r=5.0)
        # boot shaft front plate below ankle
        red_plate(st, lx, ly, [(-44, 192), (0, 202), (45, 190), (42, 126),
                               (-42, 126)], level=.72, tint=.93, seed=99.0,
                  web=(0, 162, 36))
        rivets(st, lx, ly, [(-66, 930), (66, 930), (-58, 820), (58, 820),
                            (-50, 462), (50, 462), (-36, 262), (36, 262)])
        scratches(st, lx, ly, 101 + side_i, 22, (-120, 120, 140, 960))
        st['col'], st['hgt'], st['rgh'] = G.wrap_x(st['col'], st['hgt'],
                                                   st['rgh'], 8)
        put((side_i * 256, 400, 256, 400), st)

    # ---------------------------------------------------------- arms
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    ay = az * 48
    aay = np.abs(ay)
    st = mesh(ax, ay, seed=21.0)
    red_plate(st, ax, ay, [(126, -153), (568, -153), (568, 153), (126, 153)],
              level=.42, tint=.90, seed=110.0)          # arm shell
    elbow_m = ss(364, 372, ax) * ss(416, 408, ax)       # dark elbow joint
    st['col'] = mix(st['col'], CHARCOAL * 1.2, elbow_m * .9)
    st['hgt'] -= elbow_m * .5
    st['rgh'] = st['rgh'] * (1 - elbow_m) + P['rough_dark'] * elbow_m
    # deltoid cap: layered gold shell + red lame + gold trim ring
    gold_plate(st, ax, ay, [(128, -150), (208, -148), (250, -84), (250, 84),
                            (208, 148), (128, 150)], level=1.06, tint=.96,
               seed=111.0)
    groove_line(st, ax, ay, [(176, -118), (188, 0), (176, 118)], w=3.2)
    red_plate(st, ax, ay, [(216, -98), (262, -88), (282, -40), (282, 40),
                           (262, 88), (216, 98)], level=.94, tint=.98,
              seed=112.0, web=(248, 0, 38))
    trim_line(st, ax, ay, [(284, -96), (296, 0), (284, 96)], w=3.4,
              seed=113.0)
    rivets(st, ax, ay, [(152, -84), (152, 84), (224, -58), (224, 58)])
    lights(st, ax, ay, [(196, 0)], r=5.0)
    # bicep plates either side of a dark channel with gold rail
    for sgn in (1, -1):
        red_plate(st, ax, ay, [(296, sgn * 16), (352, sgn * 24),
                               (368, sgn * 58), (350, sgn * 98),
                               (300, sgn * 104), (286, sgn * 60)],
                  level=.86, tint=1.03 if sgn > 0 else .96, seed=114 + sgn,
                  web=(326, sgn * 60, 38), trim=True)
        red_plate(st, ax, ay, [(372, sgn * 30), (404, sgn * 38),
                               (412, sgn * 72), (398, sgn * 104),
                               (374, sgn * 100)], level=.66, tint=.90,
                  seed=117 + sgn)
    trim_line(st, ax, ay, [(292, 0), (368, 0)], w=3.0, seed=119.0)
    # elbow cop over dark joint mesh
    gold_plate(st, ax, ay, [(362, -46), (402, -52), (422, 0), (402, 52),
                            (362, 46)], level=1.0, tint=.94, seed=120.0)
    groove_line(st, ax, ay, [(392, -40), (392, 40)], w=3.0)
    # forearm bracer: gold housing, red insets, rails, segment grooves
    gold_plate(st, ax, ay, [(422, -150), (500, -152), (530, -80), (530, 80),
                            (500, 152), (422, 150), (410, 0)], level=1.04,
               tint=.92, seed=121.0)
    for sgn in (1, -1):          # bracer back insets (wrap side)
        red_plate(st, ax, ay, [(440, sgn * 104), (508, sgn * 108),
                               (522, sgn * 152), (442, sgn * 152)],
                  level=1.08, tint=.98, seed=123.5 + sgn)
    for sgn in (1, -1):
        red_plate(st, ax, ay, [(438, sgn * 15), (510, sgn * 21),
                               (523, sgn * 53), (507, sgn * 89),
                               (441, sgn * 91), (429, sgn * 54)],
                  level=1.10, tint=1.05, seed=122 + sgn,
                  web=(476, sgn * 54, 36))
    for sx in (458, 490):
        groove_line(st, ax, ay, [(sx, -104), (sx + 8, 0), (sx, 104)], w=3.2)
    trim_line(st, ax, ay, [(424, 0), (528, 0)], w=3.6, seed=125.0)
    trim_line(st, ax, ay, [(428, -102), (524, -102)], w=2.8, seed=126.0)
    trim_line(st, ax, ay, [(428, 102), (524, 102)], w=2.8, seed=127.0)
    lights(st, ax, ay, [(474, -54), (474, 54)], r=6.0)
    rivets(st, ax, ay, [(436, -88), (436, 88), (516, -88), (516, 88),
                        (436, 0), (516, 0)])
    # wrist band + web-shooter housing + cyan slit
    band = ss(532, 540, ax) * ss(566, 558, ax)
    st['col'] = mix(st['col'], GUNMETAL * .85, band)
    st['hgt'] += band * .5
    st['rgh'] = st['rgh'] * (1 - band) + .30 * band
    gold_plate(st, ax, ay, [(534, -30), (562, -26), (568, 0), (562, 26),
                            (534, 30)], level=1.06, tint=.98, seed=128.0)
    slit = ss(5, 2, np.abs(ax - 551)) * ss(20, 10, aay)
    st['col'] = mix(st['col'], CYAN, slit * .65)
    st['hgt'] += slit * .25
    st['rgh'] = st['rgh'] * (1 - slit) + .12 * slit
    scratches(st, ax, ay, 131, 24, (140, 560, -120, 120))
    put((512, 400, 512, 400), st)
    # ---------------------------------------------------------- boot foot
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    st = mesh(bx, bz, seed=31.0)
    red_plate(st, bx, bz, [(-150, 66), (-52, 92), (52, 92), (150, 66),
                           (168, -30), (120, -104), (0, -88), (-120, -104),
                           (-168, -30)], level=.78, tint=.98, seed=141.0,
              web=(0, 0, 42))
    for sgn in (1, -1):
        red_plate(st, bx, bz, mir([(58, 84), (142, 58), (158, -18),
                                   (104, -64), (62, -6)], sgn),
                  level=.70, tint=.92, seed=142 + sgn)
        trim_line(st, bx, bz, [(sgn * 52, 88), (sgn * 96, 10),
                               (sgn * 118, -88)], w=3.0, seed=145.0)
    gold_plate(st, bx, bz, [(-142, 84), (0, 126), (142, 84), (150, 168),
                            (58, 188), (-58, 188), (-150, 168)],
               level=1.02, tint=.97, seed=146.0)
    groove_line(st, bx, bz, [(-92, 128), (0, 148), (92, 128)], w=3.2)
    groove_line(st, bx, bz, [(0, 96), (0, 178)], w=2.8)
    gold_plate(st, bx, bz, [(-78, -96), (0, -82), (78, -96), (92, -150),
                            (34, -168), (-34, -168), (-92, -150)],
               level=.92, tint=.86, seed=147.0)
    groove_line(st, bx, bz, [(-100, -124), (0, -110), (100, -124)], w=3.0)
    sole = ss(-160, -178, bz)
    st['col'] = mix(st['col'], CHARCOAL * .8, sole * .92)
    st['hgt'] -= sole * .5
    st['rgh'] = st['rgh'] * (1 - sole) + P['rough_dark'] * sole
    rivets(st, bx, bz, [(-70, 108), (70, 108), (-128, -44), (128, -44),
                        (-64, -118), (64, -118)])
    lights(st, bx, bz, [(0, 58)], r=5.0)
    scratches(st, bx, bz, 151, 18, (-170, 170, -160, 175))
    put((0, 800, 512, 224), st)

    # ---------------------------------------------------------- gloves
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    st = mesh(gx, gy, seed=41.0)
    red_plate(st, gx, gy, [(452, 1096), (540, 1108), (566, 1046),
                           (556, 924), (492, 884), (452, 946)],
              level=.84, tint=1.02, seed=161.0, web=(505, 996, 40), trim=True)
    gold_plate(st, gx, gy, [(438, 1088), (474, 1096), (482, 880), (446, 868)],
               level=.92, tint=.97, seed=162.0)          # wrist band
    groove_line(st, gx, gy, [(460, 1092), (464, 874)], w=3.0)
    for i, cy in enumerate((1052, 1002, 952, 902)):       # knuckle pads
        gold_plate(st, gx, gy, [(548, cy + 21), (596, cy + 17),
                                (604, cy - 3), (592, cy - 21), (550, cy - 19)],
                   level=1.06, tint=1.0 - .04 * i, seed=163 + i)
        red_plate(st, gx, gy, [(600, cy + 16), (648, cy + 12), (660, cy - 4),
                               (646, cy - 17), (602, cy - 15)],
                  level=.88, tint=.96, seed=168 + i, web=(628, cy, 30))
        groove_line(st, gx, gy, [(622, cy + 15), (624, cy - 16)], w=2.8)
    rivets(st, gx, gy, [(486, 1072), (486, 916), (572, 1052), (572, 902)])
    lights(st, gx, gy, [(512, 996)], r=5.0)
    scratches(st, gx, gy, 173, 14, (445, 655, 870, 1105))
    put((512, 800, 256, 224), st)

    # ---------------------------------------------------------- mask
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90.0)
    front_m = ss(172, 132, np.abs(mx))
    st = mesh(plane_x, my, seed=51.0)
    # back/sides of head: red shell plates over mesh (mx coordinate)
    shell = ss(118, 158, np.abs(mx))
    scol = metal(RED * .94, mx, my, 181.0, amp=.05)
    scol *= (.90 + .16 * ss(1500, 1740, my))[..., None]
    st['col'] = mix(st['col'], scol, shell)
    st['hgt'] = st['hgt'] * (1 - shell) + .62 * shell
    st['rgh'] = st['rgh'] * (1 - shell) + P['rough_red'] * shell
    st['mask'] = np.maximum(st['mask'], shell)
    for yy in (1696, 1618, 1548):
        groove_line(st, mx, my, [(-283, yy + 10), (-190, yy - 8),
                                 (-128, yy + 6)], w=3.0)
        groove_line(st, mx, my, [(283, yy + 10), (190, yy - 8),
                                 (128, yy + 6)], w=3.0)
    # front plates (plane_x): crown, brow, cheeks, jaw over dark gaps.
    # Extra front_m factor keeps them off the back of the head.
    red_plate(st, plane_x, my, [(-104, 1762), (104, 1762), (104, 1478),
                                (-104, 1478)], level=.16, tint=.50, seed=180.5)
    leak0 = ss(172, 132, np.abs(mx))
    st['col'] = mix(st['col'], scol, 1 - leak0)
    def mask_plate(pts, level, tint, seed, gold=False, web=None, trim=False):
        fn = gold_plate if gold else red_plate
        cover, sdf = fn(st, plane_x, my, pts, level=level, tint=tint,
                        seed=seed, web=web, trim=trim)
        leak = cover * (1 - front_m)
        st['col'] = mix(st['col'], scol, leak)
        st['hgt'] = st['hgt'] * (1 - leak) + .62 * leak
        return cover
    mask_plate([(-79, 1697), (-41, 1749), (0, 1761), (43, 1749), (81, 1695),
                (63, 1667), (0, 1683), (-63, 1667)],
               .88, 1.04, 182.0, web=(0, 1718, 38))
    mask_plate([(-89, 1686), (-31, 1670), (0, 1680), (33, 1670), (89, 1686),
                (85, 1639), (41, 1651), (0, 1643), (-43, 1651), (-85, 1639)],
               .80, .97, 183.0)
    mask_plate([(-27, 1652), (27, 1652), (21, 1542), (0, 1529), (-21, 1542)],
               .86, 1.03, 183.5, web=(0, 1596, 34))
    for sgn in (1, -1):
        mask_plate(mir([(50, 1634), (96, 1618), (93, 1547), (59, 1527),
                        (43, 1574)], sgn), .82, 1.0, 184 + sgn,
                   web=(sgn * 70, 1576, 34), trim=True)
        mask_plate(mir([(5, 1589), (44, 1581), (47, 1539), (20, 1523),
                        (4, 1553)], sgn), .74, .94, 187 + sgn)
    mask_plate([(-59, 1553), (0, 1539), (59, 1553), (45, 1507), (0, 1495),
                (-45, 1507)], .84, 1.02, 190.0, web=(0, 1528, 32))
    mask_plate([(-34, 1533), (0, 1525), (34, 1533), (24, 1505), (0, 1499),
                (-24, 1505)], .96, .98, 191.0, gold=True)
    # gold brow/cheek trim following the lens line
    for sgn in (1, -1):
        trim_line(st, plane_x, my, [(sgn * 13, 1689), (sgn * 57, 1673),
                                    (sgn * 91, 1641)], w=3.0, seed=192.0)
    # dark neck seal + segmented gold collar trim (front only)
    seal = ss(1534, 1512, my)
    st['col'] = mix(st['col'], CHARCOAL * 1.1, seal * .88)
    st['hgt'] -= seal * .5
    st['rgh'] = st['rgh'] * (1 - seal) + P['rough_dark'] * seal
    for sgn in (1, -1):
        mask_plate(mir([(8, 1518), (44, 1526), (62, 1508), (38, 1492),
                        (10, 1500)], sgn), .90, .97, 193 + sgn, gold=True)
    rivets(st, plane_x, my, [(-66, 1708), (66, 1708), (-80, 1562),
                             (80, 1562)], r=3.6)
    scratches(st, plane_x, my, 197, 12, (-92, 92, 1500, 1755))
    # gold lens frames + cyan-white lenses (shader frame chart kept)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, 1.04)
    frame = ss(10.5, 6.0, sd) * ss(-2.5, .5, sd) * front_m
    st['col'] = mix(st['col'], metal(GOLD, plane_x, my, 198.0, .07), frame)
    st['hgt'] += frame * .8
    st['rgh'] = st['rgh'] * (1 - frame) + P['rough_gold'] * frame
    lens = ss(-.5, -3.5, sd) * front_m
    st['col'] = mix(st['col'], np.array([.88, .97, 1.0], np.float32), lens)
    st['hgt'] += lens * .3
    st['rgh'] = st['rgh'] * (1 - lens) + .10 * lens
    st['col'], st['hgt'], st['rgh'] = G.wrap_x(st['col'], st['hgt'],
                                               st['rgh'], 8)
    put((768, 800, 256, 224), st)
    return (np.clip(img, 0, 1), np.clip(height, -1.05, 1.70),
            np.clip(rough, .05, .95))

def paint(P):
    if P.get('detail2'):
        return paint2(P)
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

def grade_preview(atlas, sat=1.16, contrast=1.08):
    """Approximate the coordinator's grade (method-q-suits detail_paint)
    so detail2 previews judge the colours that will actually ship."""
    lum = (atlas @ np.array([.299, .587, .114], np.float32))[..., None]
    out = lum + (atlas - lum) * sat
    out = .16 + (out - .16) * contrast
    out = np.where(out > .82, .82 + (out - .82) * .45, out)
    out = np.where(out < .035, out * .72, out)
    return np.clip(out, 0, 1)

def render(geom, atlas, prefix, views=('front', 'back', 'neck', 'chest')):
    """Harness render + gold lens frame overlay (as method-q-suits)."""
    paths = G.render_views(geom, atlas, prefix, views=views)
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
    ap.add_argument('--detail2', type=int, default=0,
                    help='render detail2 round N (= ITERS[3+N]) to '
                         'out/shots-suits/detail2-iron-iterN-*.png only')
    args = ap.parse_args()
    if args.detail2:
        atlas, height, rough = paint(ITERS[3 + args.detail2])
        d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
        geom = {k: d[k] for k in d.files}
        atlas1024 = np.asarray(Image.fromarray(
            (grade_preview(atlas) * 255).astype(np.uint8)
        ).resize((1024, 1024), Image.LANCZOS), np.float32) / 255
        paths = render(geom, atlas1024, f'detail2-iron-iter{args.detail2}',
                       views=('front', 'back', 'side', 'chest', 'neck'))
        gold_m = (atlas[..., 0] > .60) & (atlas[..., 1] > .28) \
            & (atlas[..., 1] < .72)
        red_m = (atlas[..., 0] > .32) & (atlas[..., 1] < .16)
        dark_m = atlas.max(2) < .16
        print(json.dumps(dict(
            detail2=args.detail2, iters_key=3 + args.detail2,
            renders=[os.path.basename(p) for p in paths],
            atlas_mean=atlas.reshape(-1, 3).mean(0).round(3).tolist(),
            height_range=[round(float(height.min()), 2),
                          round(float(height.max()), 2)],
            rough_gold=round(float(rough[gold_m].mean()), 3),
            rough_red=round(float(rough[red_m].mean()), 3),
            rough_dark=round(float(rough[dark_m].mean()), 3),
            gold_frac=round(float(gold_m.mean()), 3),
            red_frac=round(float(red_m.mean()), 3),
            dark_frac=round(float(dark_m.mean()), 3)), indent=1))
        return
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

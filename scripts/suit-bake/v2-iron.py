#!/usr/bin/env python3
"""V2 suit painter: IRON SPIDER only, matched to Nathan's reference
(~/workspace/user/media_library/image/image-2919c157.png, measured
visually, never copied).

  python3 scripts/suit-bake/v2-iron.py --iter 1 --render
  python3 scripts/suit-bake/v2-iron.py --final --render

Reference colour blocking (the opposite of detail-iron.py, which was
all-red armour plate + gold slabs + cyan lights):
  * dark NAVY dominates: torso sides, pec panels, hips, whole legs
    down to the boot top, shoulder caps and upper arms;
  * RED is the centre column only (segmented abs), mask, forearms,
    gloves and boots;
  * GOLD is trim only, outlining the navy panels: ONE bold
    gold-outlined navy chest spider (small elongated navy body,
    NO red inlay, four legs per side -- top leg sweeping up/out
    to the shoulder, mid leg out to the arm, two lower legs down
    the torso sides framing the red segmented abs), navy shoulder
    caps with gold trim and only a small red accent sliver (no red
    shoulder patches), gold boot-top point, gold wrist lines;
  * white angular lenses in a
    BLACK frame (painted in the atlas and overlaid dark in renders;
    if the shader wants a frame colour it should be near-black here,
    not gold);
  * metallic sheen via low roughness on red/gold, satin navy;
  * NO cyan lights anywhere;
  * waldoes stowed on the back: four slim segmented housings
    (two per side, MCU) flanking a gold-outlined navy back spider,
    gold rails, red segment insets, dark joint nodes, gold-rimmed
    mount pods at the shoulder blades. (Comics stow them in a gold
    circle/pack on the back; MCU housings run down the back.)

Contract: paint() -> (atlas, height, rough), float32, 2048x2048x3 /
2048x2048 / 2048x2048, same anatomical chart layout as
method-gentex.py / layers.js ffhUV:
  torso (0,0,1024,400) legs (0,400,256,400)+(256,400,256,400)
  arms (512,400,512,400) boot (0,800,512,224)
  glove (512,800,256,224) mask (768,800,256,224)   [1024 layout, S=2]
The atlas is graded sat 1.22 / contrast 1.10 (shader grade) inside
paint(), so integration should not grade it a second time.
Roughness: gold ~0.18, red armour ~0.27, navy ~0.36, dark ~0.50.
All artwork procedural; no copied textures. Writes only
out/shots-suits/v2-iron-*.png and out/methods/v2/iron-atlas.png.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
S = 2                                   # 2048 master over 1024 layout

def _mod(name, rel):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, rel))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', 'scripts/suit-bake/method-gentex.py')
L = _mod('method_lens', 'scripts/suit-bake/method-lens.py')
ss, mix, seg_d = G.ss, G.mix, G.seg_d

# Iteration parameters. Each iter is rendered and read against the
# reference before the next is added (see report).
BASE = dict(
    navy=(.020, .052, .175), navy_hi=(.030, .075, .225),
    navy_dark=(.010, .026, .095), red=(.60, .034, .044),
    red_dark=(.42, .024, .034), gold=(.76, .50, .17),
    abs_half=62.0,          # red centre column half-width (arc mm)
    emblem_y=1406.0, emblem_leg=13.0, emblem_reach=1.0, emblem_gold=5.5,
    trim_w=3.2,             # gold trim half-width
    boot_top=452.0,         # leg ly of boot top at front centre
    forearm_at=398.0,       # arm ax where red forearm starts
    waldo_w=15.0, web_alpha=.16, shoulder_red=1.0,
    rough_navy=.36, rough_red=.27, rough_gold=.18,
    spider_outline=3.8,
)
ITERS = {1: dict(BASE)}
# iter2 (from iter1 sheet vs ref): emblem legs were thick gold
# ribcage stripes -> thinner legs, hairline gold outline, shorter
# lower legs; red column wider; navy lifted (torso read black);
# boot point lower/wider; waldoes wider; trim thinner.
ITERS[2] = dict(BASE, navy=(.026, .068, .210), navy_hi=(.040, .095, .270),
                navy_dark=(.014, .034, .115), abs_half=72.0,
                emblem_leg=10.5, emblem_gold=2.8, trim_w=2.8,
                boot_top=430.0, forearm_at=405.0, waldo_w=19.0)
# iter3 (from iter2): emblem still ribcage-like -> angular zigzag
# legs, navy (not black) leg interiors, smaller gold body; back
# spine/waldo insets de-reddened (navy dominant); red neck seal;
# drop busy parallel grooves / deltoid ring; flatter abs grooves.
ITERS[3] = dict(ITERS[2], emblem_leg=9.0, emblem_gold=2.2, trim_w=2.6)
# iter4 (from iter3): lower emblem legs were black stripes over the
# red abs -> shorter, navy interiors blending into pecs; red column
# top lowered (upper chest is navy in ref); deeper red, paler gold;
# waldo segments longer/less checkered; wider upper-arm red stripe.
ITERS[4] = dict(ITERS[3], red=(.56, .032, .042), gold=(.78, .54, .22),
                waldo_w=21.0)
# iter5 (from iter4): navy a touch too royal -> darker navy; waldo
# housings moved inboard/wider with smaller pods so they read on
# the back; upper-arm red stripe extended shoulder-to-elbow.
ITERS[5] = dict(ITERS[4], navy=(.022, .058, .185),
                navy_hi=(.034, .082, .235), waldo_w=23.0)
# iter6 (coordinator review vs ref): chest spider was many thin busy
# legs over the shoulders -> ONE bold gold-outlined navy silhouette
# (abdomen shield + one thick leg to each shoulder + thick columns
# down the torso sides framing the red abs, red yoke/centre);
# navy darker (was bright royal blue); mask panel seams + stronger
# web etch; torso gold trim cleaner/thicker (redundant parallel
# pec/oblique/abs-frame/side lines removed, spider columns are the
# side lines now); abs red segmentation unchanged.
ITERS[6] = dict(ITERS[5], navy=(.013, .034, .115),
                navy_hi=(.021, .050, .155), navy_dark=(.006, .016, .060),
                trim_w=3.2, web_alpha=.34, spider_outline=3.8)
# iter7 (from iter6 sheet): silhouette read as gold zigzag trim on
# navy, abdomen shield had no bottom point (red column ran up to
# the neck), legs compressed at the torso edges in plane-mm.
# -> spider redrawn in arc-mm (du) so legs reach the shoulders and
# columns sit at the torso sides, abdomen point over the red abs,
# spider fill a step lighter than the flank so columns read as
# bands not double lines, red shoulder chevron in the notch under
# each upper leg; mask seams softened a touch.
ITERS[7] = dict(ITERS[6], web_alpha=.28)
# iter8 (from iter7 sheet): columns/waist hook and dark navy read
# well, but the abdomen came out a narrow red diamond (even-odd
# hole) and the upper legs hid on the trap slope, red chevrons
# read as shoulder pads. -> explicit navy abdomen shield with a
# modest red centre inlay (gold-outlined), upper-leg band lowered
# across the chest/shoulder front, chevrons smaller/lower with a
# gold top edge.
ITERS[8] = dict(ITERS[7])
# iter9 (from iter8 sheet): emblem reads bold/clean now; abdomen
# shield + red centre inlay a touch narrow vs ref, shoulder
# chevrons slightly slab-like. -> widen shield/inlay, slim chevrons.
ITERS[9] = dict(ITERS[8])
# iter10 (emblem fix round vs ref): final chest was a red diamond
# body with gold outline, NO spider legs, plus red shoulder patches.
# -> emblem rebuilt as a union SDF: small elongated NAVY body centre
# (no red inlay), 4 tapered navy legs per side with a gold outline
# (top up/out to shoulder, mid out to arm, two lower legs down the
# torso sides), red segmented abs below the body point; red shoulder
# chevrons/patches removed -> navy caps, gold trim, small red sliver.
ITERS[10] = dict(ITERS[9], spider_outline=3.4)
# iter11 (from iter10 sheet): legs read as thin gold ribcage lines
# (navy interior = pec colour), body a narrow black oval, top leg
# looped flat on the shoulder, red yoke hidden. -> much thicker
# legs, wider body with lower top, navy lifted a step so leg bands
# read against darker pecs, top leg lowered, accent sliver shrunk,
# redundant shoulder trim line dropped, waist hooks shortened.
ITERS[11] = dict(ITERS[10], navy=(.018, .048, .155),
                 navy_hi=(.032, .076, .215),
                 navy_dark=(.010, .028, .095), spider_outline=3.0)
# iter12 (from iter11 sheet): arc compression halves horizontal
# widths in render -> lower legs still gold stripes, body still a
# black oval; long red shoulder streak traced to the ARM chart
# stripe starting at the deltoid. -> lower legs widened to true
# band width with a thin gap, body wider with a mid-navy core,
# arm stripe narrowed and started past the shoulder cap.
ITERS[12] = dict(ITERS[11])
# iter13 (from iter12 sheet): lower legs merged into one column
# with a gold slit, body keyline read as oval-in-oval, red shoulder
# streak persisted (arm stripe band faces front). -> lower-leg gap
# reopened, body filled flat mid-navy with no inner keyline, arm
# stripe moved to the outer arm edge, leg tips/hooks sharpened.
ITERS[13] = dict(ITERS[12])
# iter14 (from iter13 sheet + atlas): atlas spider reads clearly,
# but in render the accent sliver stretches across the shoulder
# top into a red slab and the cap trim + top-leg outline form a
# loop. -> accent tiny, lower, front only; cap trim line dropped
# (leg outlines are the gold trim); top/mid leg tips separated
# vertically; body a touch wider and more angular.
ITERS[14] = dict(ITERS[13])
# iter15 (polish from iter14 sheet): emblem matches the reference
# blocking; lower-leg waist hooks curled into feet-like loops and
# the gold outline was thin in render. -> hooks straightened to
# pointed waist tips, outline thickened to 3.6mm.
ITERS[15] = dict(ITERS[14], spider_outline=3.6)
# iter16 (from iter15 sheet): straightened tips tapered into
# drips below the columns. -> blunt rounded waist tips instead.
ITERS[16] = dict(ITERS[15])

DARK = np.array([.008, .010, .022], np.float32)      # near-black navy
GROOVE = np.array([.012, .008, .014], np.float32)
GUN = np.array([.055, .058, .070], np.float32)       # waldo shell

def grade(img, sat=1.22, contrast=1.10, pivot=.16):
    """Shader grade: saturation 1.22, contrast 1.10, soft shoulder."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .84, .84 + (img - .84) * .45, img)
    img = np.where(img < .030, img * .78, img)
    return np.clip(img, 0, 1).astype(np.float32)

def blotch(x, y, seed=0.0):
    return (np.sin(x * .019 + seed) * np.cos(y * .015 - seed * 1.7) * .55
            + np.sin((x + y) * .0078 + seed * 2.3) * .45)

def brushed(x, y, seed=0.0):
    return np.sin(y * 2.0 + 5.0 * blotch(x * .25, y * .25, seed) + seed) * .6 \
         + np.sin(y * 5.1 + 3.0 * np.sin(x * .012 + seed)) * .4

def grid(w, h, x0, x1, y0, y1):
    xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
    ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
    return xs, ys

def poly_d(px, py, pts):
    d = np.full(px.shape, 1e6, np.float32)
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        d = np.minimum(d, seg_d(px, py, ax, ay, bx, by))
    return d

def poly_sdf(px, py, pts):
    d = np.full(px.shape, 1e6, np.float32)
    inside = np.zeros(px.shape, bool)
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        d = np.minimum(d, seg_d(px, py, ax, ay, bx, by))
        if ay != by:
            inside ^= ((ay > py) != (by > py)) & \
                      (px < (bx - ax) * (py - ay) / (by - ay) + ax)
    return np.where(inside, -d, d)

class Chart:
    """One atlas chart being painted: colour / height / roughness."""
    def __init__(self, px, py, base, rough, P, seed=0.0):
        self.P = P
        self.col = self._mat(base, px, py, seed)
        self.hgt = np.zeros(px.shape, np.float32)
        self.rgh = np.full(px.shape, rough, np.float32) \
            + .02 * brushed(px, py, seed)

    def _mat(self, base, px, py, seed, amp=.040):
        v = 1 + amp * brushed(px, py, seed) + .055 * blotch(px, py, seed + 4)
        return np.broadcast_to(np.asarray(base, np.float32),
                               px.shape + (3,)).copy() * v[..., None]

    def apply(self, mask, base, px, py, rough, level=0.0, seed=0.0,
              amp=.040):
        m = np.clip(mask, 0, 1)
        self.col = mix(self.col, self._mat(base, px, py, seed, amp), m)
        if level:
            self.hgt = self.hgt * (1 - m) \
                + np.maximum(self.hgt, level) * m if level > 0 \
                else self.hgt + level * m
        self.rgh = self.rgh * (1 - m) \
            + (rough + .018 * brushed(px, py, seed)) * m
        return m

    def fill(self, px, py, pts, base, rough, level=.18, seed=0.0, amp=.040):
        sdf = poly_sdf(px, py, pts)
        cover = ss(2.2, -2.2, sdf)
        # soft AO just outside the panel edge, bevel light just inside
        ao = ss(13, 2, sdf) * ss(-1.5, 3.5, sdf)
        self.col *= (1 - .30 * ao)[..., None]
        self.hgt -= ao * .16
        self.apply(cover, base, px, py, rough, level, seed, amp)
        bev = ss(-13, -4, sdf) * ss(1.5, -1.5, sdf)
        self.col *= (1 + .10 * bev)[..., None]
        return cover, sdf

    def stroke(self, px, py, pts, w, base, rough, level=.34, seed=0.0):
        d = poly_d(px, py, pts)
        return self.apply(ss(w, w * .38, d), base, px, py, rough,
                          level, seed, amp=.055)

    def groove(self, px, py, pts, w=2.4, depth=.30):
        d = poly_d(px, py, pts)
        m = ss(w, w * .35, d)
        self.col = mix(self.col, GROOVE, m * .82)
        self.col *= (1 + .07 * ss(w + 3.4, w + .8, d) * ss(w - .5, w + 2, d)
                     )[..., None]
        self.hgt -= m * depth
        self.rgh = self.rgh * (1 - m) + .52 * m
        return m

    def trim(self, px, py, pts, seed=0.0, w=None):
        """Thin gold trim line with a dark keyline under it."""
        w = self.P['trim_w'] if w is None else w
        d = poly_d(px, py, pts)
        under = ss(w + 2.6, w + .6, d)
        self.col = mix(self.col, GROOVE, under * .55)
        self.hgt -= under * .12
        return self.stroke(px, py, pts, w, self.P['gold'],
                           self.P['rough_gold'], .38, seed)

    def ellipse(self, px, py, cx, cy, rx, ry, base, rough, level=.4,
                seed=0.0):
        q = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2
        return self.apply(ss(1.0, .72, q), base, px, py, rough, level, seed)

def mir(pts, sgn):
    return [(sgn * x, y) for x, y in pts]

def paint(P=None):
    P = dict(ITERS[max(ITERS)] if P is None else P)
    NAVY = np.array(P['navy'], np.float32)
    NAVY_HI = np.array(P['navy_hi'], np.float32)
    NAVY_D = np.array(P['navy_dark'], np.float32)
    RED = np.array(P['red'], np.float32)
    RED_D = np.array(P['red_dark'], np.float32)
    GOLD = np.array(P['gold'], np.float32)
    RN, RR, RG = P['rough_navy'], P['rough_red'], P['rough_gold']
    img = np.zeros((1024 * S, 1024 * S, 3), np.float32)
    height = np.zeros((1024 * S, 1024 * S), np.float32)
    rough = np.full((1024 * S, 1024 * S), RN, np.float32)

    def put(rect, st):
        x, y, w, h = [r * S for r in rect]
        img[y:y + h, x:x + w] = st.col
        height[y:y + h, x:x + w] = st.hgt
        rough[y:y + h, x:x + w] = st.rgh

    # ---------------------------------------------------------- torso
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    du_f = np.mod(b + 290 + 581, 1162) - 581     # 0 at front centre
    du_b = np.mod(b - 291 + 581, 1162) - 581     # 0 at back centre
    px_f = 172 * np.sin(du_f / 185.0)            # plane mm, front
    px_b = 172 * np.sin(du_b / 185.0)
    sc = np.where(np.abs(b) < 290.5, b, b - np.sign(b) * 581)
    asc = np.abs(sc)                             # 0 at either side
    st = Chart(b, y, NAVY_D, RN, P, seed=2.0)
    # navy field: lighter toward front/back centres, dark at sides
    centre = np.maximum(ss(300, 90, np.abs(du_f)), ss(300, 90, np.abs(du_b)))
    st.apply(centre * .85, NAVY, b, y, RN, 0, seed=2.5)
    st.col *= (.90 + .16 * ss(900, 1500, y))[..., None]

    ah = P['abs_half']
    # --- FRONT: red centre column (chest diamond into segmented abs)
    red_col = [(-ah * .58, 1412), (0, 1432), (ah * .58, 1412),
               (ah * .96, 1366), (ah, 1240), (ah * .92, 1090),
               (ah * .78, 1022), (0, 1006), (-ah * .78, 1022),
               (-ah * .92, 1090), (-ah, 1240), (-ah * .96, 1366)]
    st.fill(du_f, y, red_col, RED, RR, .30, seed=3.0)
    # abs segmentation: curved grooves + centre line, slight per-row tint
    for i, gy in enumerate((1318, 1246, 1174, 1102)):
        st.groove(du_f, y, [(-ah * .94, gy + 5), (0, gy - 4),
                            (ah * .94, gy + 5)], w=3.0, depth=.38)
        band = ss(gy + 34, gy + 4, y) * ss(gy - 30, gy - 62, y) \
            * ss(ah + 4, ah - 12, np.abs(du_f))
        st.col *= (1 + (.045 if i % 2 else -.02) * band)[..., None]
    st.groove(du_f, y, [(0, 1330), (0, 1024)], w=2.0, depth=.26)
    # --- FRONT: navy pec panels (lighter navy, gold outline)
    for sgn in (1, -1):
        pec = mir([(16, 1458), (96, 1476), (188, 1462), (224, 1408),
                   (218, 1336), (168, 1296), (ah * 1.28, 1288),
                   (ah * 1.02, 1378), (30, 1426)], sgn)
        st.fill(du_f, y, pec, NAVY, RN, .22, seed=5 + sgn)
        # oblique navy panel below pec, gold line down the torso side
        st.fill(du_f, y, mir([(ah * 1.30, 1278), (172, 1288), (196, 1206),
                              (178, 1088), (140, 1018), (ah * 1.02, 1024),
                              (ah * 1.12, 1160)], sgn),
                NAVY_D, RN, .16, seed=7 + sgn)
    # waist: navy band, thin gold line, red abs ends above it
    waist = ss(1024, 1012, y) * ss(952, 966, y) * ss(330, 250, np.abs(du_f))
    st.apply(waist, NAVY_D, du_f, y, RN, .10, seed=9.0)
    st.trim(du_f, y, [(-190, 1016), (0, 1002), (190, 1016)], seed=9.5)
    # pelvis / hips: navy with gold hip lines sweeping to the sides
    for sgn in (1, -1):
        st.trim(du_f, y, [(sgn * 26, 972), (sgn * 118, 952),
                          (sgn * 196, 908), (sgn * 238, 856)], seed=10.0,
                w=P['trim_w'] * .85)
        st.groove(du_f, y, [(sgn * 60, 944), (sgn * 140, 918),
                            (sgn * 205, 868)], w=2.2)

    # --- shoulders: NAVY cap, gold trim, small red accent sliver
    # only (front+back; no red shoulder patches -- iter10)
    for du in (du_f, du_b):
        for sgn in (1, -1):
            cap = mir([(58, 1520), (196, 1506), (258, 1452), (252, 1388),
                       (196, 1428), (104, 1458), (62, 1486)], sgn)
            st.fill(du, y, cap, NAVY, RN, .24, seed=13 + sgn)
            if du is du_f:
                # small red accent only: tiny sliver low on the cap
                # front, under the mid-leg tip (a higher/larger one
                # stretches across the shoulder top in render)
                accent = mir([(226, 1362), (250, 1350), (246, 1338),
                              (224, 1348)], sgn)
                st.fill(du, y, accent, RED, RR, .30, seed=14 + sgn)
    # collar: red band at the neck, gold keyline below
    collar = ss(1458, 1488, y) * np.maximum(ss(150, 70, np.abs(du_f)),
                                            ss(150, 70, np.abs(du_b)))
    st.apply(collar, RED_D, b, y, RR, .30, seed=16.0)
    for du in (du_f, du_b):
        st.trim(du, y, [(-96, 1484), (0, 1474), (96, 1484)], seed=16.5,
                w=P['trim_w'] * .8)

    # --- chest spider (iter10 emblem SDF, arc-mm du, absolute y):
    # union SDF of a small elongated NAVY body (pointed bottom over
    # the red segmented abs, NO red inlay) and FOUR tapered navy
    # legs per side, painted gold-expanded first then navy inside,
    # so every leg/body edge carries a ~3.4mm gold outline and the
    # gaps between legs show the navy pec / red yoke behind.
    #   L1 top:  body top -> up/out over the trap to the shoulder
    #   L2 mid:  body side -> out to a point at the arm/armpit
    #   L3 low-outer: body -> diagonally to the torso side, down
    #            to a waist hook
    #   L4 low-inner: body bottom -> down framing the red abs,
    #            hooking out at the waist
    SPIDER_BODY = [(0, 1452), (56, 1448), (80, 1424), (78, 1388),
                   (58, 1352), (28, 1336), (0, 1328), (-28, 1336),
                   (-58, 1352), (-78, 1388), (-80, 1424), (-56, 1448)]
    # (polyline points right side, half-width per segment, tapering
    # to a near-point at the free tip)
    SPIDER_LEGS = [
        ([(34, 1450), (88, 1482), (150, 1488), (214, 1470),
          (258, 1444)], [23, 22, 20, 6]),
        ([(54, 1400), (124, 1406), (194, 1392), (252, 1358)],
         [22, 20, 6]),
        ([(56, 1368), (116, 1348), (154, 1308), (160, 1200),
          (158, 1090), (160, 1048)],
         [23, 23, 23, 23, 16]),
        ([(36, 1350), (80, 1326), (92, 1245), (92, 1125),
          (96, 1056)], [22, 23, 23, 16]),
    ]
    def spider_sdf(du, yoff=0.0, xs=1.0):
        body = [(x * xs, yy + yoff) for x, yy in SPIDER_BODY]
        d = poly_sdf(du, y, body)
        for pts, widths in SPIDER_LEGS:
            for sgn in (1, -1):
                pp = [(sgn * x * xs, yy + yoff) for x, yy in pts]
                for (ax, ay), (bx, by), w in zip(pp, pp[1:], widths):
                    d = np.minimum(d, seg_d(du, y, ax, ay, bx, by) - w)
        return d
    def draw_spider(du, yoff=0.0, xs=1.0, seed=11.0):
        d = spider_sdf(du, yoff, xs)
        ow = P['spider_outline']
        # soft AO just outside the gold outline, then gold-expanded
        # silhouette, then navy interior (legs a step lighter than
        # the flank so they read as bands on the navy chest)
        ao = ss(ow + 12, ow + 2, d) * ss(ow - 2, ow + 3, d)
        st.col *= (1 - .28 * ao)[..., None]
        st.hgt -= ao * .14
        st.apply(ss(1.8, -1.8, d - ow), GOLD, du, y, RG, .34,
                 seed=seed + .5)
        st.apply(ss(1.8, -1.8, d), NAVY_HI, du, y, RN, .42, seed=seed)
        # body a step darker than the legs (ref: dark navy shield
        # against the red yoke/abs), flat fill, no red inlay
        body = [(x * xs, yy + yoff) for x, yy in SPIDER_BODY]
        bd = poly_sdf(du, y, body)
        st.apply(ss(1.8, -1.8, bd), NAVY, du, y, RN, .46,
                 seed=seed + 1.0)
    # red yoke between the top legs, above the body (ref trap panel);
    # shoulders stay navy -- no red chevron/patch under the legs
    st.fill(du_f, y, [(-100, 1515), (100, 1515), (66, 1448), (0, 1464),
                      (-66, 1448)], RED, RR, .30, seed=10.5)
    draw_spider(du_f)

    # --- BACK: navy field, red yoke, gold-outlined spider, waldoes
    for sgn in (1, -1):
        st.fill(du_b, y, mir([(14, 1452), (110, 1470), (196, 1448),
                              (220, 1378), (196, 1292), (120, 1264),
                              (46, 1296), (20, 1372)], sgn),
                NAVY_HI, RN, .20, seed=17 + sgn)
        st.trim(du_b, y, [(sgn * 196, 1336), (sgn * 186, 1196),
                          (sgn * 168, 1076), (sgn * 140, 1016)], seed=18.0)
        st.fill(du_b, y, mir([(52, 1260), (150, 1272), (188, 1180),
                              (172, 1064), (128, 1016), (58, 1028),
                              (44, 1150)], sgn), NAVY, RN, .14, seed=19 + sgn)
    # red spine column (narrower than front abs)
    st.fill(du_b, y, [(-34, 1440), (0, 1458), (34, 1440), (42, 1280),
                      (38, 1080), (26, 1020), (0, 1008), (-26, 1020),
                      (-38, 1080), (-42, 1280)], NAVY_D, RN, .24, seed=20.0)
    for gy in (1288, 1208, 1128):
        st.groove(du_b, y, [(-40, gy + 7), (0, gy - 5), (40, gy + 7)],
                  w=2.6, depth=.34)
    st.trim(du_b, y, [(-190, 1016), (0, 1002), (190, 1016)], seed=20.5)
    for sgn in (1, -1):
        st.trim(du_b, y, [(sgn * 26, 972), (sgn * 118, 952),
                          (sgn * 196, 908), (sgn * 238, 856)], seed=21.0,
                w=P['trim_w'] * .85)
    # back spider: same bold silhouette (waldoes stow over it)
    draw_spider(du_b, yoff=-22.0, xs=.94, seed=22.0)
    # waldo housings: 2 per side, slim, segmented, stowed down the back
    ww = P['waldo_w']
    for sgn in (1, -1):
        for k, (x0, wdt) in enumerate(((78, ww), (144, ww + 3))):
            pts = [(sgn * x0, 1446), (sgn * (x0 + 8), 1352),
                   (sgn * (x0 + 10), 1246), (sgn * (x0 + 4), 1150),
                   (sgn * (x0 - 4), 1086)]
            d = poly_d(du_b, y, pts)
            shell = ss(wdt, wdt - 5, d)
            st.col *= (1 - .38 * ss(wdt + 13, wdt + 2, d)
                       * ss(wdt - 2, wdt + 4, d))[..., None]
            st.apply(shell, GUN, du_b, y, .34, .78, seed=24 + k)
            seg = np.floor((y + 40 * k) / 76.0)
            gap = ss(3.4, 1.2, np.abs(np.mod(y + 40 * k, 76.0) - 38)) * shell
            inset = ss(wdt - 5.5, wdt - 9, d) * (1 - gap)
            icol = np.where(np.mod(seg, 3)[..., None] > 1, RED_D, NAVY)
            st.col = mix(st.col, icol * (1 + .04 * brushed(du_b, y, 25 + k)
                                         )[..., None], inset * .96)
            st.hgt += inset * .14
            st.rgh = st.rgh * (1 - inset) + RR * inset
            for off, w2 in ((wdt - 3.0, 2.4), (0.0, 2.0)):   # gold rails
                rail = ss(w2, w2 * .4, np.abs(d - off)) * (1 - gap * .8)
                st.apply(rail, GOLD, du_b, y, RG, .92, seed=26.0)
            st.col = mix(st.col, GROOVE, gap * .9)
            st.hgt -= gap * .5
            for jx, jy in pts[1:-1]:                          # joint nodes
                jd = np.hypot(du_b - jx, y - jy)
                st.apply(ss(10.5, 7.0, jd), GUN * .55, du_b, y, .4, .95,
                         seed=27.0)
                st.apply(ss(2.2, .9, np.abs(jd - 8.6)), GOLD, du_b, y, RG,
                         1.0, seed=27.5)
                st.ellipse(du_b, y, jx, jy, 3.6, 3.6, GOLD, RG, 1.05,
                           seed=28.0)
            mx, my = pts[0]                                   # mount pod
            st.ellipse(du_b, y, mx, my, 19, 15, GOLD, RG, 1.02, seed=28.5)
            st.ellipse(du_b, y, mx, my, 11, 8.5, GUN * .6, .36, 1.08,
                       seed=29.0)
            st.ellipse(du_b, y, mx, my, 4.2, 4.2, RED, RR, 1.14, seed=29.5)
    st.col, st.hgt, st.rgh = G.wrap_x(st.col, st.hgt, st.rgh, 10)
    put((0, 0, 1024, 400), st)

    # ---------------------------------------------------------- legs
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62
        alx = np.abs(lx)
        front = np.maximum(np.cos(ang), 0)
        st = Chart(lx, ly, NAVY_D, RN, P, seed=31 + side_i)
        st.apply(ss(150, 30, alx) * .9, NAVY, lx, ly, RN, 0, seed=32.0)
        st.apply(ss(70, 10, alx) * ss(980, 900, ly) * .55, NAVY_HI, lx, ly,
                 RN, .06, seed=32.5)
        st.col *= (.92 + .13 * ss(160, 940, ly))[..., None]
        # thigh panel seams (dark grooves, no gold slabs)
        for sgn in (1, -1):
            st.groove(lx, ly, [(sgn * 84, 952), (sgn * 96, 830),
                               (sgn * 88, 700), (sgn * 70, 612)], w=2.4)
            st.groove(lx, ly, [(sgn * 40, 930), (sgn * 66, 800),
                               (sgn * 60, 668)], w=2.0)
        st.groove(lx, ly, [(-88, 884), (0, 866), (88, 884)], w=2.2)
        # knee panel: navy, outlined seam, small gold tick at sides
        st.fill(lx, ly, [(0, 646), (52, 622), (62, 562), (40, 508),
                         (0, 492), (-40, 508), (-62, 562), (-52, 622)],
                NAVY_HI, RN, .20, seed=33.0)
        st.groove(lx, ly, [(0, 646), (52, 622), (62, 562), (40, 508),
                           (0, 492), (-40, 508), (-62, 562), (-52, 622),
                           (0, 646)], w=2.4)
        st.groove(lx, ly, [(-48, 566), (0, 554), (48, 566)], w=2.2)
        # shin chevron seams in the navy above the boot
        for gy in (508, 478):
            st.groove(lx, ly, [(-72, gy + 16), (0, gy - 10), (72, gy + 16)],
                      w=2.2)
        # red boot: pointed top at front centre, gold trim on the point
        top = P['boot_top'] - 44 + 44 * front ** 1.15 \
            - 16 * ss(1.2, 3.0, np.abs(ang))
        boot = ss(top + 5, top - 5, ly)
        st.apply(boot, RED, lx, ly, RR, .30, seed=34.0)
        st.apply(boot * ss(.4, 2.6, np.abs(ang)) * .7, RED_D, lx, ly, RR,
                 .30, seed=34.5)
        edge = ss(4.6, 1.6, np.abs(ly - top))
        st.apply(edge, GOLD, lx, ly, RG, .52, seed=35.0)
        edge2 = ss(3.4, 1.2, np.abs(ly - (top - 30 - 26 * front)))
        st.apply(edge2 * ss(1.5, .7, np.abs(ang)), GOLD, lx, ly, RG, .46,
                 seed=35.5)
        # gold lines down the boot front, ankle seam, heel darkening
        for sgn in (1, -1):
            st.trim(lx, ly, [(sgn * 44, P['boot_top'] - 66),
                             (sgn * 38, 320), (sgn * 34, 210),
                             (sgn * 36, 140)], seed=36.0,
                    w=P['trim_w'] * .8)
        st.groove(lx, ly, [(-70, 216), (0, 204), (70, 216)], w=2.6)
        st.col *= (1 - .25 * ss(190, 128, ly))[..., None]
        st.col, st.hgt, st.rgh = G.wrap_x(st.col, st.hgt, st.rgh, 8)
        put((side_i * 256, 400, 256, 400), st)

    # ---------------------------------------------------------- arms
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    ay = az * 48
    aay = np.abs(ay)
    top_m = ss(96, 118, ay) * ss(150, 136, ay)     # outer arm edge band
    st = Chart(ax, ay, NAVY_D, RN, P, seed=41.0)
    st.apply(ss(120, 20, aay) * .9, NAVY, ax, ay, RN, 0, seed=41.5)
    # shoulder cap + upper arm navy; red stripe along the top
    st.apply(ss(258, 232, ax) * ss(150, 60, aay), NAVY_HI, ax, ay, RN,
             .22, seed=42.0)
    stripe = top_m * ss(400, 378, ax) * ss(228, 264, ax)
    st.apply(stripe, RED, ax, ay, RR, .30, seed=42.5)
    for ay0 in (104, 142):
        st.trim(ax, ay, [(252, ay0), (322, ay0 - 4), (384, ay0 - 8)],
                seed=43.0, w=P['trim_w'] * .8)
    # gold ring at the deltoid / bicep boundary
    st.groove(ax, ay, [(330, -120), (336, 0), (330, 120)], w=2.2)
    # red forearm from the elbow, navy under-panel tapering to wrist
    fa = P['forearm_at']
    fore = ss(fa - 8, fa + 14, ax)
    st.apply(fore, RED, ax, ay, RR, .30, seed=44.0)
    under = fore * ss(-34, -78, ay) * ss(560, 500, ax)
    st.apply(under, NAVY, ax, ay, RN, .20, seed=44.5)
    # elbow: navy band + thin gold ring
    st.apply(ss(fa - 26, fa - 12, ax) * ss(fa + 16, fa + 4, ax), NAVY_D, ax,
             ay, RN, .12, seed=45.0)
    st.apply(ss(3.4, 1.3, np.abs(ax - (fa - 4))), GOLD, ax, ay, RG, .46,
             seed=45.5)
    # gold line along the forearm top + segment grooves in the red
    st.trim(ax, ay, [(fa + 18, 66), (480, 60), (548, 52)], seed=46.0,
            w=P['trim_w'] * .85)
    for gx in (452, 500):
        st.groove(ax, ay, [(gx, -110), (gx + 7, 0), (gx, 110)], w=2.4)
    # wrist: gold band, then red to the glove chart edge
    st.apply(ss(548, 556, ax) * ss(574, 566, ax), GOLD, ax, ay, RG, .48,
             seed=46.5)
    st.apply(ss(572, 582, ax), RED_D, ax, ay, RR, .26, seed=47.0)
    put((512, 400, 512, 400), st)

    # ---------------------------------------------------------- boot foot
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    st = Chart(bx, bz, RED_D, RR, P, seed=51.0)
    st.apply(ss(190, 60, np.abs(bx)) * .9, RED, bx, bz, RR, .16, seed=51.5)
    st.col *= (.86 + .26 * ss(-150, 150, bz))[..., None]
    for sgn in (1, -1):
        st.trim(bx, bz, [(sgn * 54, 150), (sgn * 84, 40), (sgn * 104, -84)],
                seed=52.0, w=P['trim_w'] * .8)
        st.groove(bx, bz, [(sgn * 96, 120), (sgn * 128, 0),
                           (sgn * 140, -110)], w=2.4)
    st.groove(bx, bz, [(-120, 96), (0, 112), (120, 96)], w=2.6)
    sole = ss(-146, -172, bz)
    st.apply(sole, DARK, bx, bz, .55, -.2, seed=53.0)
    put((0, 800, 512, 224), st)

    # ---------------------------------------------------------- gloves
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    st = Chart(gx, gy, RED_D, RR, P, seed=61.0)
    st.apply(ss(120, 40, np.abs(gy - 980)) * .9, RED, gx, gy, RR, .18,
             seed=61.5)
    # gold wrist line where glove meets forearm
    st.apply(ss(3.8, 1.5, np.abs(gx - 462)), GOLD, gx, gy, RG, .46,
             seed=62.0)
    st.groove(gx, gy, [(486, 1108), (492, 980), (486, 856)], w=2.4)
    for cy in (1052, 1002, 952, 902):            # knuckle / finger seams
        st.groove(gx, gy, [(548, cy + 20), (606, cy + 14), (652, cy + 6)],
                  w=2.2)
        st.groove(gx, gy, [(596, cy + 18), (600, cy - 18)], w=2.2)
    st.groove(gx, gy, [(520, 1086), (556, 1010), (548, 920)], w=2.2)
    put((512, 800, 256, 224), st)

    # ---------------------------------------------------------- mask
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90.0)
    front_m = ss(176, 134, np.abs(mx))
    st = Chart(plane_x, my, RED_D, RR, P, seed=71.0)
    st.apply(front_m * .92, RED, plane_x, my, RR, .14, seed=71.5)
    st.col *= (.92 + .14 * ss(1500, 1750, my))[..., None]
    # faint web grooves on the red (reference mask is near-smooth)
    web = L.radial_web(plane_x, my, 0, 1626, 36) * front_m
    st.col = mix(st.col, RED_D * .55, web * P['web_alpha'])
    st.hgt -= web * .22
    # panel seams: centre forehead/nose seam, cheek panels sweeping
    # from the lens corners to jaw and crown, nose-bridge seam
    st.groove(plane_x, my, [(0, 1756), (0, 1696)], w=1.6)
    st.groove(plane_x, my, [(0, 1596), (0, 1544)], w=1.6)
    st.groove(plane_x, my, [(-58, 1598), (0, 1586), (58, 1598)], w=1.9)
    for sgn in (1, -1):
        st.groove(plane_x, my, [(sgn * 18, 1668), (sgn * 52, 1702),
                                (sgn * 80, 1712)], w=1.9)
        st.groove(plane_x, my, [(sgn * 66, 1618), (sgn * 72, 1572),
                                (sgn * 58, 1538)], w=1.9)
        st.groove(plane_x, my, [(sgn * 20, 1602), (sgn * 30, 1564),
                                (sgn * 26, 1536)], w=1.7)
    # crown / jaw seams, dark neck seal
    st.groove(plane_x, my, [(-88, 1692), (0, 1706), (88, 1692)], w=2.2)
    st.groove(plane_x, my, [(-76, 1548), (0, 1536), (76, 1548)], w=2.2)
    seal = ss(1532, 1510, my)
    st.apply(seal, RED_D, plane_x, my, RR, -.15, seed=72.0)
    st.trim(plane_x, my, [(-80, 1524), (0, 1516), (80, 1524)], seed=72.5,
            w=P['trim_w'] * .75)
    # black lens frame + white angular lens (matches reference)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, 1.04)
    frame = ss(10.5, 6.0, sd) * ss(-2.5, .5, sd) * front_m
    st.apply(frame, DARK, plane_x, my, .30, .55, seed=73.0)
    lens = ss(-.5, -3.5, sd) * front_m
    st.apply(lens, np.array([.94, .96, 1.0], np.float32), plane_x, my,
             .10, .62, seed=73.5)
    st.col, st.hgt, st.rgh = G.wrap_x(st.col, st.hgt, st.rgh, 8)
    put((768, 800, 256, 224), st)

    return (grade(img), np.clip(height, -1.0, 1.6).astype(np.float32),
            np.clip(rough, .06, .95).astype(np.float32))

def render(atlas, prefix):
    """Preview renders on Q spidermiles geometry; lens frame overlaid
    DARK (black, per reference) with white lens, front + neck."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    small = np.asarray(Image.fromarray(
        (np.clip(atlas, 0, 1) * 255).astype(np.uint8)).resize(
        (1024, 1024), Image.LANCZOS), np.float32) / 255
    paths = G.render_views(geom, small, prefix)
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        im = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = im.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, 1.04)
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        im[head & (sd < 6) & (sd >= -.5)] = [.012, .012, .018]
        im[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    if args.final:
        P, prefix = ITERS[max(ITERS)], 'v2-iron-final-spidermiles'
    else:
        n = args.iter or max(ITERS)
        P, prefix = ITERS[n], f'v2-iron-iter{n}-spidermiles'
    atlas, height, rough = paint(P)
    print(prefix, 'atlas', atlas.shape, atlas.dtype,
          'mean', atlas.reshape(-1, 3).mean(0).round(3),
          'rough', round(float(rough.mean()), 3),
          'height', round(float(height.min()), 2),
          round(float(height.max()), 2))
    if args.final:
        out = os.path.join(ROOT, 'out/methods/v2')
        os.makedirs(out, exist_ok=True)
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(out, 'iron-atlas.png'))
        print('atlas preview', os.path.join(out, 'iron-atlas.png'))
    if args.render:
        for p in render(atlas, prefix):
            print('render', p)

if __name__ == '__main__':
    main()

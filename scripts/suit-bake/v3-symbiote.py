#!/usr/bin/env python3
"""V3 symbiote suit painter (Dev proof beside Symbiote V2; V2 stays
the ONLY default Symbiote, Black Symbiote stays Dev-only).

  python3 scripts/suit-bake/v3-symbiote.py --iter N
  python3 scripts/suit-bake/v3-symbiote.py --final

Writes ONLY:
  out/shots-suits/v3-symbiote-{iter<N>,final}-spidermiles-{front,back,side,neck,chest}.png
  out/methods/v3/symbiotev3-atlas.png  (--final preview)
Encoding is scripts/suit-bake/method-v3-symbiote.py (method 35;
34 taken by concurrent Across V3,
Dev-only; layers.js mild grade gate >28.5).

Forked from v2-symbiote.py (iter8). Canonical target: glossy black
living suit, LARGE white spider emblem wrapping chest/back with
long legs, larger angular white eye lenses, wet sheen, subtle
muscle shading, no webbing. V3 changes vs V2: emblem body/legs
substantially bolder (V2 read as a thin star with horizontal
stripes), lower pair thicker/longer to the waist, upper legs more
arched so tips wrap the ribcage below the deltoid and meet
front/back at the side seam; black lifted just enough (deep
blue-black, not grey) with muscle crest/relief carrying the read
instead of V2 mottle/tendril wash; veins/tendrils calmed (neck
wrinkle-creep cut); real CC0 ambientCG Fabric085 tile (already in
src/player/suit-material.js, as v3-ffh.py) at very low amplitude
under the gloss so flat black breaks up without reading as cloth;
atlas authored near-final and previewed with ONLY the V3 mild
shader grade (sat 1.08 / contrast 1.04, pivot .14) -- no V2
double grade / black crush; larger angular frameless lenses
(46x78mm polygon, gated to method 35 in layers.js).
paint() -> (atlas, height, rough) float32 2048, same chart layout
as v2-symbiote.py.
"""
import argparse, base64, importlib.util, io, os, re
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
D = _mod('detail_symbiote', os.path.join(ROOT, 'scripts/suit-bake/detail-symbiote.py'))
ss, mix = G.ss, G.mix
strand_sd, wavy, arc, line, gauss = D.strand_sd, D.wavy, D.arc, D.line, D.gauss

# Iteration log (renders out/shots-suits/v3-symbiote-iter<N>-spidermiles-*):
#  1: first V3 -- geo9 bolder wrapping emblem, deeper lifted black,
#     calmed vein/tendril/mottle, Fabric085 micro, mild grade,
#     larger angular lens.
#  2: iter1 head spiked, upper legs still horizontal into the arms,
#     lens hexagonal/blocky, black still silhouette -> geo10 steeper
#     forearm drop to lower seam tips, wider merged head/ceph,
#     slanted teardrop lens, base/crest/fabric up, patch smaller.
#  3: iter2 L1 still a shoulder stripe, abdomen tail arrow-pointy,
#     lens inner edge vertical, torso grooves too regular -> geo11
#     L1/L2/L3 seam tips dropped further, shorter wider abdomen,
#     true slanted teardrop lens, groove/tendril/vein calmed,
#     crest up for muscle read without grey wash.
#  4: polish -- lens outer edge slanted (less hexagon), grooves
#     calmer, base/crest a touch up. Final candidate.
ITERS = {
    1: dict(base=1.15, blue=.70, vein=.62, tendril=.30, crest=1.25,
            groove=.55, leg_w=1.00, body=1.00, cy=1296.0, lens=1.0,
            patch=(15, 18), rough=.115, emblem=.98, geo=9, fabric=.55),
    2: dict(base=1.35, blue=.80, vein=.70, tendril=.30, crest=1.45,
            groove=.55, leg_w=1.00, body=1.00, cy=1296.0, lens=1.0,
            patch=(13, 16), rough=.105, emblem=.98, geo=10, fabric=.70),
    3: dict(base=1.42, blue=.75, vein=.60, tendril=.22, crest=1.60,
            groove=.40, leg_w=.97, body=1.00, cy=1296.0, lens=1.0,
            patch=(13, 16), rough=.100, emblem=.98, geo=11, fabric=.70),
    4: dict(base=1.50, blue=.70, vein=.58, tendril=.20, crest=1.70,
            groove=.32, leg_w=.97, body=1.00, cy=1296.0, lens=1.0,
            patch=(13, 16), rough=.098, emblem=.98, geo=12, fabric=.70),
    # Round 3 iter5 (vs sheet V2/V3): emblem body read as a bulbous
    # oval with short horizontal bar legs; vein/tendril wash greyed
    # the limbs. Narrower body, slimmer legs, geo13 arched chevron
    # upper pairs (knee high, forearm dropping to the seam), emblem
    # raised, surface calmed so gloss/muscle carries the black.
    5: dict(base=1.55, blue=.65, vein=.45, tendril=.15, crest=1.50,
            groove=.25, leg_w=.92, body=.90, cy=1304.0, lens=1.0,
            patch=(13, 16), rough=.105, emblem=.96, geo=13, fabric=.50),
    # Round 3 iter6: iter5 arch was closer but the body stayed a
    # bulbous oval and the top leg thinned to a line over the
    # deltoid. Geo14: elongated teardrop body, thicker leg roots.
    6: dict(base=1.55, blue=.65, vein=.50, tendril=.15, crest=1.60,
            groove=.25, leg_w=.98, body=.95, cy=1300.0, lens=1.0,
            patch=(13, 16), rough=.105, emblem=.96, geo=14, fabric=.50),
    # Refinement iter7 (vs iter6 sheet): body was a bulbous oval and
    # upper legs read as horizontal rib bars; lens a hexagon blob.
    # Geo15: much narrower elongated body, radiating tapered spike
    # legs (top pair sweeping up to the shoulder seam, then fanning
    # down), slanted teardrop lens E, surface calmer still.
    7: dict(base=1.55, blue=.60, vein=.42, tendril=.12, crest=1.55,
            groove=.20, leg_w=1.00, body=1.00, cy=1302.0, lens=1.0,
            patch=(13, 16), rough=.100, emblem=.97, geo=15, fabric=.45),
    # Refinement iter8: iter7 narrow body was right but the radiating
    # top legs projected as straight horizontal shoulder lines and
    # the lens stayed a wide hexagon. Geo16: chevron legs (knee
    # raised, forearm dropping steeply to a low seam tip) on the
    # narrow body, slightly wider/shorter abdomen, narrower taller
    # lens F, deeper calmer black.
    8: dict(base=1.45, blue=.55, vein=.35, tendril=.10, crest=1.35,
            groove=.18, leg_w=1.00, body=1.00, cy=1302.0, lens=1.0,
            patch=(13, 16), rough=.100, emblem=.97, geo=16, fabric=.40),
    # Refinement iter9 polish: iter8 head forked into a W notch where
    # the narrow ceph met the top leg roots; lens outer edge vertical.
    # Geo17 widens ceph/head merge, lens G slants the outer edge.
    9: dict(base=1.45, blue=.55, vein=.35, tendril=.10, crest=1.35,
            groove=.18, leg_w=1.00, body=1.00, cy=1302.0, lens=1.0,
            patch=(13, 16), rough=.100, emblem=.97, geo=17, fabric=.40),
    # Refinement iter10: iter9 body was a narrow vertical column and
    # legs thin horizontal rib-bars (skeletal, V2's wider body was
    # closer); lens a vertical hexagon coffin; black flat silhouette.
    # Geo18: wider tapered abdomen + merged ceph, thicker bent legs
    # with diagonal forearms to lower seam tips, emblem raised,
    # wider slanted lens H, base/crest/vein up, fabric down, glossier.
    10: dict(base=1.62, blue=.55, vein=.48, tendril=.16, crest=1.65,
            groove=.18, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.092, emblem=.97, geo=18, fabric=.30),
    # Refinement iter11: iter10 body/legs bolder (closer) but the W
    # head fork returned, top forearm still a thin stripe to the arm,
    # lens H a squat diamond. Geo19: wider ceph/head merge fills the
    # fork, thicker forearms/tips, abdomen rx56, taller slanted
    # lens I, vein/groove calmed so legs don't stripe.
    11: dict(base=1.62, blue=.55, vein=.44, tendril=.14, crest=1.75,
            groove=.14, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.092, emblem=.97, geo=19, fabric=.30),
    # Refinement iter12: iter11 upper legs still read as three
    # parallel rib-bars running onto the arms (arc-mm beyond ~180 is
    # side torso and foreshortens, so a gentle drop projects
    # horizontal), body a straight column, lens a symmetric hexagon
    # gem. Geo20: knees pulled inboard (x~120-150) so forearms drop
    # steeply across the visible chest before wrapping the side,
    # fanned seam tips, stronger taper to fine points; narrower
    # abdomen (rx50) with harder tail taper and head sunk into the
    # ceph (no W fork, no column); lens J an asymmetric leaf --
    # pointed inner corner, diagonal brow to a pointed outer-top,
    # sweeping outer edge to a pointed bottom; black glossier and
    # calmer (vein down, crest up) so muscle, not wash, carries it.
    12: dict(base=1.62, blue=.55, vein=.38, tendril=.12, crest=1.90,
            groove=.14, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.085, emblem=.97, geo=20, fabric=.30),
    # Refinement iter13: iter12 legs contained/chevron (kept) but
    # lens J rendered squat/wide, W head-fork remained, black still
    # silhouette. Geo21: taller leaf lens K (56x84), legs a touch
    # wider/thicker, abdomen rx53, ceph as ONE tall mass with no
    # separate head bump (kills the fork), base lifted, blue cut.
    13: dict(base=1.70, blue=.50, vein=.38, tendril=.12, crest=1.90,
            groove=.14, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.085, emblem=.97, geo=21, fabric=.30),
    # Refinement iter14: iter13 upper legs read as three parallel
    # rib-bars (equal thickness/spacing) and lens K as a symmetric
    # hexagon; abdomen grooves carved/regular. Geo22: legs strongly
    # differentiated (top pair longest/thickest sweeping highest,
    # third thinner/shorter, seam-tip gaps widening downward, lower
    # pair bowed out), pinched-waist body rx50 + wider ceph, lens L
    # narrower with a steep angry brow and inner-shifted bottom
    # point; groove/vein calmed, crest up, glossier, base down.
    14: dict(base=1.62, blue=.48, vein=.32, tendril=.10, crest=2.05,
            groove=.09, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.080, emblem=.97, geo=22, fabric=.28),
    # Refinement iter15: iter14 lens L + differentiated legs kept,
    # but wider ceph + raised L1 roots formed a W crown fork at the
    # emblem top and L2/L3 stayed parallel. Geo23: central head
    # mass fills the fork (single top point), L3 forearm steeper,
    # legs slimmer (leg_w .96) for wider black gaps, softer tail.
    15: dict(base=1.66, blue=.48, vein=.32, tendril=.10, crest=2.05,
            groove=.09, leg_w=.96, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.080, emblem=.97, geo=23, fabric=.28),
    # Refinement iter16: iter15 emblem read as a narrow starburst --
    # crown spikes at the top, thin shoulder stripes, horizontal
    # rib-bars; limbs flat navy with pinstripe veins. Geo24: wider
    # abdomen (rx58), wide low head mass (no crown), all leg pairs
    # ~35% thicker with roots merged into the ceph and L1 knee
    # lowered so legs are bold bands wrapping the torso; black
    # neutralised (blue cut), vein/groove calmed, crest up.
    16: dict(base=1.72, blue=.38, vein=.26, tendril=.08, crest=2.20,
            groove=.07, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.075, emblem=.97, geo=24, fabric=.24),
    # Refinement iter17: iter16 L2-L4 bold bands kept, but L1 ran
    # as a thin stripe over the deltoid onto the arm and the head
    # mass + L1 roots still crowned into a W. Geo25: NO head bump
    # (ceph top is the emblem top), L1 root lowered into the ceph
    # side with a steep forearm drop to a low seam tip, abdomen
    # rx60; black a touch more neutral/lifted.
    17: dict(base=1.78, blue=.32, vein=.24, tendril=.08, crest=2.30,
            groove=.07, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.075, emblem=.97, geo=25, fabric=.24),
    # Refinement iter18: iter17 bands bold (kept) but the ceph
    # still cusped to a crown point, L1 still striped the deltoid,
    # and leg pinstripes persisted (groove-lip highlight was never
    # scaled by P['groove']). Geo26: lower wider ceph (rx44, top
    # py84, no cusp), L1 dropped onto the pec with the fan shifted
    # down, lip/tendril-edge highlights scaled for geo>=26.
    18: dict(base=1.78, blue=.32, vein=.24, tendril=.08, crest=2.30,
            groove=.10, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.075, emblem=.97, geo=26, fabric=.24),
    # Refinement iter19 polish: iter18 contained/bold/calm (kept)
    # but the abdomen ellipse still cusped above the ceph (crown
    # point) and upper bands read near-horizontal. Geo27: abdomen
    # shortened so its top hides under the ceph, leg fan dropped
    # steeper with wider seam gaps.
    19: dict(base=1.78, blue=.32, vein=.24, tendril=.08, crest=2.30,
            groove=.10, leg_w=1.00, body=1.00, cy=1312.0, lens=1.0,
            patch=(13, 16), rough=.075, emblem=.97, geo=27, fabric=.24),
}
P = ITERS[max(ITERS)]

# Palette (pre-grade). Near-neutral black, faint blue only in sheen.
BASE  = np.array([.030, .033, .042], np.float32)   # deep blue-black (mild grade, no crush)
DRIFT = np.array([.038, .044, .060], np.float32)   # faint blue drift clouds
SHEEN = np.array([.32, .38, .50], np.float32)      # wet vein/crest highlight
WHITE = np.array([.97, .98, 1.00], np.float32)

def grade(img, sat=1.08, contrast=1.04, pivot=.14):
    """V3 mild shader grade (layers.js ffhMethod>28.5), preview only.
    paint() returns the near-final atlas; do NOT apply the V2 grade."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    return np.clip(img, 0, 1).astype(np.float32)

_FABRIC = None
def fabric_tile():
    """CC0 ambientCG Fabric085 tile embedded in suit-material.js
    (same extraction as v3-ffh.py). No new assets."""
    global _FABRIC
    if _FABRIC is None:
        src = open(os.path.join(ROOT, 'src/player/suit-material.js')).read()
        block = src.split('fabric:')[1].split('metal:')[0]
        data = ''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", block))
        img = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')
        _FABRIC = np.asarray(img, np.float32) / 255
    return _FABRIC

def fabric_detail(xs, ys, period_mm=70.):
    """Fabric085 micro-surface at the game's 70mm tile period,
    scaled by P['fabric'] -- under gloss, not cloth read."""
    tile = fabric_tile()
    h, w = tile.shape[:2]
    iu = np.mod(xs * (w / period_mm), w).astype(int)
    iv = np.mod(ys * (h / period_mm), h).astype(int)
    t = tile[iv, iu]
    dev = np.abs(t[..., 0] - .5) + np.abs(t[..., 1] - .5)
    amp = P.get('fabric', .55)
    detail = 1 + amp * (.17 * (t[..., 3] - .5) + .10 * (dev - .22))
    return detail.astype(np.float32), (amp * (t[..., 3] - .5) * .30).astype(np.float32)

# Larger angular symbiote lens polygon (mm, q=(|x|-38, y-1626)):
# 54x72mm vs the standard 46x56 lensD, frameless white.
LENS_V3 = [(-26, -22), (-20, 8), (-6, 28), (18, 38), (28, 10),
           (20, -24), (-4, -34)]
LENS_V3B = [(-24, -26), (-22, 2), (-10, 24), (14, 36), (27, 16),
            (22, -18), (2, -36)]
LENS_V3C = [(-26, -18), (-14, 18), (8, 36), (26, 22), (28, -6),
            (16, -30), (-6, -38)]
LENS_V3D = [(-26, -16), (-15, 20), (6, 38), (24, 28), (30, 0),
            (19, -28), (-5, -38)]
# Lens E: true slanted teardrop -- inner-bottom point, long diagonal
# top edge to a sharp outer-top point, pointed bottom. 56x74mm.
LENS_V3E = [(-27, -20), (-21, 12), (0, 36), (28, 20), (21, -20),
            (-3, -38)]
# Lens F: narrower/taller (44x78mm), inner-bottom point, sharp top.
LENS_V3F = [(-24, -24), (-19, 14), (-2, 38), (20, 22), (16, -18),
            (-6, -40)]
LENS_V3G = [(-24, -24), (-19, 14), (-2, 38), (22, 18), (12, -22),
            (-6, -40)]
# Lens H: wider (58x70mm) slanted angular teardrop -- inner-bottom
# point, long diagonal brow to a sharp outer point, pointed bottom.
# Mirror in layers.js lensDsym; keep the two in step.
LENS_V3H = [(-28, -18), (-16, 16), (8, 34), (30, 14), (18, -24),
            (-4, -36)]
# Lens I: 56x74mm, steep diagonal brow to outer-top point, pointed
# bottom, inner-bottom point low. Mirror in layers.js lensDsym.
LENS_V3I = [(-27, -20), (-18, 14), (10, 36), (29, 12), (15, -26),
            (-5, -38)]
# Lens J: asymmetric leaf, 58x72mm -- pointed inner corner low,
# long diagonal brow to a pointed outer-top corner, outer edge
# sweeping down/in to a pointed bottom tip. Mirror in layers.js
# lensDsym; keep the two in step.
LENS_V3J = [(-28, -8), (-16, 18), (8, 30), (27, 31), (30, 4),
            (18, -24), (2, -41), (-19, -24)]
# Lens K: taller leaf, 56x84mm -- pointed inner corner, brow rising
# to a pointed outer-top, sweeping outer edge, pointed bottom.
# Mirror in layers.js lensDsym; keep the two in step.
LENS_V3K = [(-26, -14), (-14, 20), (6, 34), (23, 40), (30, 12),
            (17, -26), (-2, -44), (-20, -29)]
# Lens L: narrower angry leaf, 49x84mm -- inner point low, steep
# diagonal brow to a high outer-top point, bottom point shifted
# inboard. Mirror in layers.js lensDsym; keep the two in step.
LENS_V3L = [(-25, -10), (-17, 14), (2, 30), (24, 38), (23, 2),
            (9, -30), (-7, -46), (-21, -29)]
def lens_sd_v3(px, py):
    poly = LENS_V3L if P.get('geo', 9) >= 22 else LENS_V3K if P.get('geo', 9) >= 21 else LENS_V3J if P.get('geo', 9) >= 20 else LENS_V3I if P.get('geo', 9) >= 19 else LENS_V3H if P.get('geo', 9) >= 18 else LENS_V3G if P.get('geo', 9) >= 17 else LENS_V3F if P.get('geo', 9) >= 16 else LENS_V3E if P.get('geo', 9) >= 15 else LENS_V3D if P.get('geo', 9) >= 12 else LENS_V3C if P.get('geo', 9) >= 11 else LENS_V3B if P.get('geo', 9) >= 10 else LENS_V3
    d = np.full(px.shape, 1e5, np.float32)
    inside = np.ones(px.shape, bool)
    for i in range(len(poly)):
        ax_, ay_ = poly[i]
        bx_, by_ = poly[(i + 1) % len(poly)]
        d = np.minimum(d, G.seg_d(px, py, ax_, ay_, bx_, by_))
        inside &= (bx_ - ax_) * (py - ay_) - (by_ - ay_) * (px - ax_) <= 0
    return np.where(inside, -d, d)

# ------------------------------------------------------------------- fields
def fields(xs, ys, period_x=None, seed=3, stretch=1.0):
    """Vein ridges + sheen clouds. Lighter than detail-symbiote organic():
    3-octave fbm, veins meant as dark-on-black gloss, not colour."""
    n = D.fbm(xs * stretch, ys / stretch, 1 / 118.0, seed, period_x, octaves=3)
    ridge = np.clip(1 - np.abs(2 * n - 1), 0, 1)
    vein_broad, vein_core = ridge ** 3, ridge ** 10
    n2 = D.fbm(xs * stretch, ys / stretch, 1 / 44.0, seed + 40, period_x, octaves=3)
    vein_fine = np.clip(1 - np.abs(2 * n2 - 1), 0, 1) ** 8
    mottle = D.fbm(xs, ys, 1 / 185.0, seed + 80, period_x, octaves=3)
    drift = D.fbm(xs, ys, 1 / 260.0, seed + 120, period_x, octaves=2)
    return vein_broad, vein_core, vein_fine, mottle, drift

# ------------------------------------------------------------------- spider
# Emblem space: qx = |arc offset| mm from emblem centre, py = y - cy.
# Upper three leg pairs end at qx=292 (torso side seam) at identical
# heights front and back, so tips meet at the seam and the two spiders
# read as one wrapping insignia; lower pair sweeps long to the waist.
# Each leg: thick root, raised knee joint, tapering forearm to a point.
LEGS = [
    [(20, 60, 11.5), (78, 96, 10.2), (158, 98, 7.4), (232, 80, 4.9), (292, 58, 2.7)],
    [(26, 32, 11.0), (106, 60, 10.4), (190, 50, 7.0), (252, 36, 4.5), (292, 24, 2.5)],
    [(26, -8, 10.5), (110, 0, 10.0), (194, -28, 6.8), (254, -46, 4.3), (292, -54, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]
# Iter7: upper pairs arch -- root low on the body, knee raised, forearm
# dropping diagonally to a lower side-seam tip, so the legs wrap the
# ribcage instead of running straight/horizontal into the arms. Lower
# pair identical to LEGS (it was already right).
LEGS7 = [
    [(16, 54, 11.0), (64, 94, 10.0), (130, 110, 7.6), (212, 80, 5.0), (292, 40, 2.6)],
    [(22, 28, 10.5), (86, 60, 9.8), (152, 70, 7.2), (226, 42, 4.6), (292, 12, 2.5)],
    [(24, -10, 10.0), (90, 12, 9.4), (170, -8, 6.6), (242, -36, 4.2), (292, -56, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]
# Iter8: same arch, seam tips dropped down the ribcage so on-body the
# forearms wrap the sides below the deltoid instead of reaching the arms.
LEGS8 = [
    [(18, 50, 11.0), (70, 88, 10.0), (130, 104, 7.6), (204, 72, 5.0), (292, 18, 2.6)],
    [(22, 26, 10.5), (86, 58, 9.8), (150, 68, 7.2), (224, 24, 4.6), (292, -14, 2.5)],
    [(24, -12, 10.0), (90, 10, 9.4), (168, -12, 6.6), (240, -50, 4.2), (292, -70, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]

# V3 geo9: bolder body/legs, arched upper pairs wrapping to seam
# tips below the deltoid (front/back identical heights), thick
# long lower pair to the waist.
LEGS9 = [
    [(20, 58, 14.0), (82, 104, 12.5), (160, 112, 9.0), (232, 78, 6.0), (292, 22, 3.0)],
    [(28, 30, 13.5), (104, 66, 12.0), (186, 62, 8.5), (252, 30, 5.5), (292, -8, 2.8)],
    [(30, -10, 13.0), (112, 8, 11.5), (196, -18, 8.0), (256, -52, 5.2), (292, -76, 2.8)],
    [(36, -52, 13.0), (104, -128, 11.0), (168, -216, 7.5), (218, -288, 4.8), (248, -344, 2.4)],
]

LEGS10 = [
    [(18, 48, 13.5), (72, 96, 12.0), (138, 104, 8.5), (220, 62, 5.5), (292, 4, 2.8)],
    [(26, 22, 13.0), (100, 52, 11.5), (182, 40, 8.0), (252, 4, 5.2), (292, -36, 2.7)],
    [(28, -18, 12.5), (108, -4, 11.0), (192, -34, 7.6), (254, -70, 5.0), (292, -98, 2.7)],
    [(36, -52, 13.0), (110, -128, 11.5), (176, -216, 8.5), (226, -288, 5.5), (252, -344, 2.6)],
]

LEGS11 = [
    [(18, 42, 13.5), (68, 82, 12.0), (132, 88, 8.5), (214, 44, 5.5), (292, -14, 2.8)],
    [(26, 18, 13.0), (98, 46, 11.5), (180, 32, 8.0), (250, -10, 5.2), (292, -52, 2.7)],
    [(28, -22, 12.5), (106, -10, 11.0), (190, -42, 7.6), (252, -82, 5.0), (292, -112, 2.7)],
    [(36, -56, 13.0), (110, -130, 11.5), (176, -216, 8.5), (226, -288, 5.5), (252, -344, 2.6)],
]

# Round 3 geo13: upper pairs arch as chevrons -- root on the body,
# knee raised out, forearm dropping steeply to a lower seam tip --
# instead of iter4's near-horizontal bars. Lower pair unchanged
# reach, slightly slimmer.
LEGS13 = [
    [(16, 52, 12.5), (66, 96, 11.0), (140, 108, 8.0), (222, 66, 5.2), (292, 16, 2.6)],
    [(24, 24, 12.0), (94, 58, 10.5), (176, 52, 7.6), (250, 12, 5.0), (292, -28, 2.5)],
    [(26, -14, 11.5), (102, -2, 10.0), (188, -34, 7.2), (254, -78, 4.8), (292, -104, 2.5)],
    [(34, -54, 12.0), (106, -134, 10.5), (172, -222, 8.0), (224, -292, 5.2), (250, -346, 2.4)],
]

LEGS14 = [
    [(15, 50, 13.5), (62, 90, 11.5), (136, 100, 8.5), (220, 62, 5.8), (292, 14, 2.8)],
    [(23, 22, 13.0), (92, 54, 11.0), (174, 48, 8.0), (250, 10, 5.4), (292, -30, 2.6)],
    [(25, -16, 12.5), (100, -4, 10.5), (186, -36, 7.6), (254, -80, 5.2), (292, -106, 2.6)],
    [(32, -56, 13.0), (104, -136, 11.0), (170, -224, 8.4), (222, -294, 5.6), (248, -348, 2.6)],
]

# Geo15: radiating tapered spikes, not rib bars. Top pair sweeps up
# over the shoulder to a high seam tip, pairs fan down with wide
# black gaps, lower pair long to the waist. Roots slimmer than
# geo14 (13.5 -> 10.5) so legs separate from the narrow body.
LEGS15 = [
    [(12, 62, 10.5), (70, 102, 9.0), (150, 118, 6.8), (228, 108, 4.4), (292, 92, 2.0)],
    [(16, 34, 10.0), (92, 62, 8.6), (178, 62, 6.4), (248, 44, 4.0), (292, 28, 1.9)],
    [(17, 2, 9.8), (96, 8, 8.4), (184, -14, 6.2), (252, -44, 3.9), (292, -66, 1.9)],
    [(20, -38, 10.0), (84, -118, 8.8), (146, -210, 6.6), (202, -286, 4.4), (236, -348, 2.0)],
]

# Geo16: chevron legs on the narrow body -- knee raised near the
# body, forearm dropping steeply so front projection reads diagonal
# spider legs, seam tips spaced down the ribcage (front/back meet).
LEGS16 = [
    [(12, 58, 10.0), (62, 102, 8.8), (138, 104, 6.6), (220, 62, 4.2), (292, 16, 1.9)],
    [(16, 30, 9.6), (84, 60, 8.4), (168, 48, 6.2), (244, 2, 3.9), (292, -38, 1.8)],
    [(17, -2, 9.4), (92, 12, 8.2), (180, -18, 6.0), (250, -66, 3.8), (292, -96, 1.8)],
    [(20, -40, 9.8), (82, -120, 8.6), (144, -212, 6.4), (200, -288, 4.2), (234, -348, 1.9)],
]

# Geo18 legs: thicker roots/forearms, knees raised near the body so
# forearms fall diagonally across the pecs/ribs to lower seam tips
# (front/back identical heights, tips meet at the side seam).
LEGS18 = [
    [(14, 56, 12.5), (78, 102, 10.5), (160, 92, 7.8), (238, 44, 4.8), (292, 2, 2.4)],
    [(20, 28, 12.0), (92, 60, 10.0), (178, 46, 7.4), (250, 8, 4.5), (292, -28, 2.3)],
    [(22, -6, 11.5), (98, 14, 9.6), (186, -20, 7.0), (252, -66, 4.2), (292, -96, 2.3)],
    [(26, -42, 12.0), (90, -118, 10.0), (156, -208, 7.4), (208, -284, 4.8), (240, -348, 2.2)],
]

LEGS19 = [
    [(14, 54, 13.0), (80, 100, 11.0), (162, 90, 8.6), (238, 42, 6.2), (292, 0, 3.2)],
    [(20, 26, 12.5), (94, 58, 10.5), (180, 44, 8.0), (250, 6, 5.6), (292, -30, 3.0)],
    [(22, -8, 12.0), (100, 12, 10.0), (188, -22, 7.6), (252, -68, 5.2), (292, -98, 3.0)],
    [(26, -42, 12.5), (90, -118, 10.5), (156, -208, 7.8), (208, -284, 5.2), (240, -348, 2.6)],
]

# Geo20 legs: knees inboard (x 120-150, on the visible chest) so
# the forearm drop happens before the arc foreshortens at the side;
# tips fan down the seam (front/back identical, meet tip-to-tip).
LEGS20 = [
    [(16, 50, 13.5), (74, 98, 11.0), (122, 108, 8.2), (190, 46, 5.0), (292, -16, 2.4)],
    [(22, 24, 12.5), (88, 56, 10.5), (144, 58, 7.8), (212, 6, 4.7), (292, -46, 2.3)],
    [(24, -10, 11.5), (92, 8, 9.6), (152, -2, 7.0), (218, -52, 4.2), (292, -104, 2.2)],
    [(28, -44, 12.5), (92, -116, 10.5), (154, -206, 7.6), (206, -282, 4.8), (238, -348, 2.4)],
]

# Geo21 legs: geo20 chevrons widened/thickened slightly so the
# emblem keeps its wrap scale on the torso.
LEGS21 = [
    [(16, 48, 13.5), (78, 98, 11.4), (132, 108, 8.8), (200, 48, 5.6), (292, -14, 2.6)],
    [(22, 24, 12.5), (92, 56, 10.9), (152, 58, 8.4), (218, 8, 5.2), (292, -44, 2.5)],
    [(24, -10, 11.5), (96, 8, 10.0), (160, -2, 7.6), (224, -50, 4.7), (292, -102, 2.4)],
    [(28, -44, 12.5), (94, -116, 11.0), (158, -206, 8.2), (210, -282, 5.2), (240, -348, 2.6)],
]

# Geo22 legs: differentiated pairs -- top longest/thickest/highest,
# third thinner with a higher tip, seam gaps widen downward, lower
# pair bowed outward. Breaks iter13's parallel rib-bar read.
LEGS22 = [
    [(15, 52, 14.5), (72, 104, 12.0), (120, 118, 9.0), (196, 62, 5.8), (292, -4, 2.6)],
    [(21, 24, 12.5), (90, 56, 10.6), (146, 60, 8.0), (216, 4, 5.0), (292, -50, 2.4)],
    [(23, -12, 10.5), (94, 2, 9.0), (158, -14, 6.6), (224, -62, 4.2), (292, -116, 2.2)],
    [(27, -44, 13.0), (102, -112, 11.0), (168, -202, 8.2), (216, -282, 5.2), (242, -350, 2.6)],
]

LEGS23 = [
    [(15, 52, 14.5), (72, 104, 12.0), (120, 118, 9.0), (196, 62, 5.8), (292, -4, 2.6)],
    [(21, 24, 12.5), (90, 58, 10.6), (146, 64, 8.0), (216, 2, 5.0), (292, -52, 2.4)],
    [(23, -14, 10.5), (92, -4, 9.0), (150, -24, 6.6), (220, -76, 4.2), (292, -130, 2.2)],
    [(27, -44, 13.0), (102, -112, 11.0), (168, -202, 8.2), (216, -282, 5.2), (242, -350, 2.6)],
]

# Geo24 legs: bold bands, not stripes -- thick roots merged into
# the ceph, L1 knee lowered (118 -> 104) so the top pair sweeps
# over the pecs instead of spiking to the shoulders, forearms
# thick to the seam, lower pair thick to the hip. Front/back
# identical seam heights, tips meet tip-to-tip.
LEGS24 = [
    [(24, 58, 17.0), (84, 102, 14.5), (150, 104, 11.0), (224, 58, 7.5), (292, 6, 3.2)],
    [(30, 24, 15.5), (102, 54, 13.0), (176, 44, 10.0), (240, -2, 6.5), (292, -44, 3.0)],
    [(30, -14, 13.5), (104, -6, 11.5), (182, -34, 8.5), (248, -82, 5.5), (292, -122, 2.8)],
    [(34, -48, 15.5), (112, -118, 13.0), (176, -206, 10.0), (222, -284, 6.5), (244, -348, 3.0)],
]

# Geo25 legs: three bold upper bands fanning down the ribcage
# (L1 root low in the ceph side, steep drop -- no deltoid stripe),
# thick lower pair to the hip. Seam tips evenly fanned.
LEGS25 = [
    [(28, 44, 17.0), (92, 84, 14.0), (158, 78, 11.0), (228, 34, 7.5), (292, -8, 3.2)],
    [(32, 16, 15.5), (106, 40, 13.0), (180, 28, 10.0), (242, -18, 6.5), (292, -58, 3.0)],
    [(32, -20, 13.5), (106, -18, 11.5), (184, -48, 8.5), (250, -94, 5.5), (292, -132, 2.8)],
    [(34, -48, 15.5), (112, -118, 13.0), (176, -206, 10.0), (222, -284, 6.5), (244, -348, 3.0)],
]

# Geo26 legs: fan shifted down -- L1 across the upper pec (not
# the deltoid), L2/L3 fanned below it, thick lower pair to hip.
LEGS26 = [
    [(28, 36, 17.0), (88, 70, 14.5), (152, 58, 12.0), (224, 16, 8.0), (292, -24, 3.2)],
    [(32, 6, 15.5), (104, 28, 13.0), (180, 14, 10.5), (242, -34, 7.0), (292, -74, 3.0)],
    [(32, -28, 13.5), (106, -30, 11.5), (184, -60, 9.0), (250, -104, 6.0), (292, -142, 2.8)],
    [(34, -52, 15.5), (112, -120, 13.0), (176, -206, 10.0), (222, -284, 6.5), (244, -348, 3.0)],
]

LEGS27 = [
    [(28, 34, 17.0), (88, 64, 14.5), (152, 48, 12.0), (224, 2, 8.0), (292, -40, 3.2)],
    [(32, 2, 15.5), (104, 20, 13.0), (180, 2, 10.5), (242, -48, 7.0), (292, -90, 3.0)],
    [(32, -32, 13.5), (106, -38, 11.5), (184, -72, 9.0), (250, -116, 6.0), (292, -154, 2.8)],
    [(34, -52, 15.5), (112, -120, 13.0), (176, -206, 10.0), (222, -284, 6.5), (244, -348, 3.0)],
]

def _smin(a, b, k=9.0):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def spider_sd(u, y, body_mul=1.0, leg_mul=1.0):
    """Huge wrapping spider SDF (mm). Iter<=6: teardrop abdomen,
    pinched waist, small head. Iter7: oval abdomen + oval
    cephalothorax/head (no diamond points), arched jointed legs.
    Front and back share it, so seam tips align."""
    qx, py = np.abs(u), y - P['cy']
    bw = P['body'] * body_mul
    if P.get('geo', 6) >= 27:
        # Abdomen rx62 shortened ((py+10)/92: top py82) so its
        # ellipse cusp hides under the ceph (top py84) -- emblem
        # top is the broad ceph, no crown point.
        rx = 62.0 * bw * (1 - .55 * ss(-30, -128, py)) \
            * (1 - .38 * ss(8, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 10) / 92.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (44.0 * bw), (py - 44) / 40.0) - 1) * 26.0, 20.0)
        legs = LEGS27
    elif P.get('geo', 6) >= 26:
        # Abdomen rx62; ceph rx44 centred lower (py44) so its top
        # (py84) is a broad round mass, not a crown cusp.
        rx = 62.0 * bw * (1 - .55 * ss(-30, -128, py)) \
            * (1 - .38 * ss(8, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 102.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (44.0 * bw), (py - 44) / 40.0) - 1) * 26.0, 20.0)
        legs = LEGS26
    elif P.get('geo', 6) >= 25:
        # Abdomen rx60, hard tail taper; ceph rx40 as ONE mass with
        # no head bump -- its rounded top is the emblem top, and
        # the lowered L1 roots merge into its sides (no crown W).
        rx = 60.0 * bw * (1 - .55 * ss(-30, -128, py)) \
            * (1 - .38 * ss(8, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 102.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (40.0 * bw), (py - 52) / 44.0) - 1) * 25.0, 20.0)
        legs = LEGS25
    elif P.get('geo', 6) >= 24:
        # Wider abdomen (rx58) with hard tail taper; ceph rx38 and
        # a wide LOW head mass, so the top is one broad rounded
        # mass merged with the L1 roots -- no crown spikes.
        rx = 58.0 * bw * (1 - .55 * ss(-30, -128, py)) \
            * (1 - .38 * ss(8, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 102.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (38.0 * bw), (py - 56) / 42.0) - 1) * 24.0, 18.0)
        d = _smin(d, (np.hypot(u / 24.0, (py - 80) / 26.0) - 1) * 17.0, 18.0)
        legs = LEGS24
    elif P.get('geo', 6) >= 23:
        rx = 52.0 * bw * (1 - .50 * ss(-30, -125, py)) \
            * (1 - .40 * ss(8, 82, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 102.0) - 1) * 27.0
        d = _smin(d, (np.hypot(u / (36.0 * bw), (py - 58) / 44.0) - 1) * 23.0, 18.0)
        # Central head mass: fills the W fork between L1 roots so
        # the emblem top is one rounded point above the ceph.
        d = _smin(d, (np.hypot(u / 21.0, (py - 82) / 30.0) - 1) * 16.0, 16.0)
        legs = LEGS23
    elif P.get('geo', 6) >= 22:
        # Pinched waist (narrow at py~45), abdomen swell rx50, wider
        # ceph rx36 as one mass -- a spider body, not a column.
        rx = 50.0 * bw * (1 - .58 * ss(-30, -125, py)) \
            * (1 - .40 * ss(8, 82, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 102.0) - 1) * 27.0
        d = _smin(d, (np.hypot(u / (36.0 * bw), (py - 58) / 44.0) - 1) * 23.0, 18.0)
        legs = LEGS22
    elif P.get('geo', 6) >= 21:
        # Abdomen rx53, hard tail taper; ceph ONE tall mass (no head
        # bump) so the emblem top is a single rounded point.
        rx = 53.0 * bw * (1 - .55 * ss(-20, -120, py)) \
            * (1 - .34 * ss(20, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 2) / 100.0) - 1) * 27.0
        d = _smin(d, (np.hypot(u / (33.0 * bw), (py - 60) / 42.0) - 1) * 22.0, 18.0)
        legs = LEGS21
    elif P.get('geo', 6) >= 20:
        # Narrower abdomen (rx50 vs geo19 56), harder tail taper;
        # ceph wide, head sunk in with a big smooth-union so the top
        # is one rounded mass -- no W fork, no straight column sides.
        rx = 50.0 * bw * (1 - .55 * ss(-20, -120, py)) \
            * (1 - .34 * ss(20, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 2) / 100.0) - 1) * 27.0
        d = _smin(d, (np.hypot(u / (32.0 * bw), (py - 56) / 38.0) - 1) * 21.0, 16.0)
        d = _smin(d, (np.hypot(u / 18.0, (py - 86) / 17.0) - 1) * 12.0, 14.0)
        legs = LEGS20
    elif P.get('geo', 6) >= 19:
        rx = 56.0 * bw * (1 - .52 * ss(-24, -124, py)) \
            * (1 - .32 * ss(24, 88, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 104.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (34.0 * bw), (py - 58) / 40.0) - 1) * 22.0, 16.0)
        d = _smin(d, (np.hypot(u / 20.0, (py - 90) / 19.0) - 1) * 13.0, 12.0)
        legs = LEGS19
    elif P.get('geo', 6) >= 18:
        # Wider tapered abdomen (rx 52 vs geo16 41): a spider body,
        # not a column; strong tail taper, merged ceph/head.
        rx = 52.0 * bw * (1 - .48 * ss(-24, -124, py)) \
            * (1 - .30 * ss(24, 88, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 104.0) - 1) * 28.0
        d = _smin(d, (np.hypot(u / (30.0 * bw), (py - 60) / 38.0) - 1) * 21.0, 14.0)
        d = _smin(d, (np.hypot(u / 16.0, (py - 94) / 17.0) - 1) * 12.0, 10.0)
        legs = LEGS18
    elif P.get('geo', 6) >= 16:
        rx = 41.0 * bw * (1 - .42 * ss(-26, -128, py)) \
            * (1 - .24 * ss(28, 92, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 2) / 108.0) - 1) * 26.0
        if P.get('geo', 6) >= 17:   # wider ceph/head: no W fork
            d = _smin(d, (np.hypot(u / (25.0 * bw), (py - 62) / 36.0) - 1) * 19.0, 14.0)
            d = _smin(d, (np.hypot(u / 15.0, (py - 96) / 16.0) - 1) * 12.0, 10.0)
        else:
            d = _smin(d, (np.hypot(u / (22.0 * bw), (py - 64) / 34.0) - 1) * 18.0, 10.0)
            d = _smin(d, (np.hypot(u / 12.5, (py - 98) / 15.0) - 1) * 11.0, 7.0)
        legs = LEGS16
    elif P.get('geo', 6) >= 15:
        # Narrow elongated abdomen (rx 36 vs geo14 ~53): spider body,
        # not an oval blob; small ceph + head, long tapering tail.
        rx = 37.0 * bw * (1 - .38 * ss(-30, -140, py)) \
            * (1 - .22 * ss(30, 95, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 4) / 116.0) - 1) * 26.0
        d = _smin(d, (np.hypot(u / (21.0 * bw), (py - 66) / 34.0) - 1) * 18.0, 10.0)
        d = _smin(d, (np.hypot(u / 12.0, (py - 100) / 15.0) - 1) * 11.0, 7.0)
        legs = LEGS15
    elif P.get('geo', 6) >= 14:
        # Elongated teardrop: narrower, longer, tapering to the tail.
        rx = 56.0 * bw * (1 - .30 * ss(-20, -130, py)) \
            * (1 - .18 * ss(30, 90, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 6) / 108.0) - 1) * 30.0
        d = _smin(d, (np.hypot(u / (31.0 * bw), (py - 58) / 37.0) - 1) * 22.0, 14.0)
        d = _smin(d, (np.hypot(u / 17.0, (py - 93) / 17.0) - 1) * 13.0, 10.0)
        legs = LEGS14
    elif P.get('geo', 6) >= 11:
        rx = 66.0 * bw * (1 - .14 * ss(-36, -120, py)) \
            * (1 - .12 * ss(20, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 18) / 96.0) - 1) * 33.0
        d = _smin(d, (np.hypot(u / (36.0 * bw), (py - 58) / 40.0) - 1) * 24.0, 16.0)
        d = _smin(d, (np.hypot(u / 22.0, (py - 96) / 18.0) - 1) * 15.0, 12.0)
        legs = LEGS13 if P.get('geo', 6) >= 13 else LEGS11
    elif P.get('geo', 6) >= 10:
        rx = 64.0 * bw * (1 - .16 * ss(-40, -130, py)) \
            * (1 - .12 * ss(20, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 24) / 102.0) - 1) * 32.0
        d = _smin(d, (np.hypot(u / (36.0 * bw), (py - 58) / 40.0) - 1) * 24.0, 16.0)
        d = _smin(d, (np.hypot(u / 22.0, (py - 96) / 18.0) - 1) * 15.0, 12.0)
        legs = LEGS10
    elif P.get('geo', 6) >= 9:
        rx = 60.0 * bw * (1 - .18 * ss(-40, -130, py)) \
            * (1 - .14 * ss(20, 84, py))
        d = (np.hypot(u / np.maximum(rx, 4.0), (py + 24) / 100.0) - 1) * 30.0
        d = _smin(d, (np.hypot(u / (32.0 * bw), (py - 62) / 44.0) - 1) * 22.0, 14.0)
        d = _smin(d, (np.hypot(u / 20.0, (py - 102) / 22.0) - 1) * 15.0, 10.0)
        legs = LEGS9
    elif P.get('geo', 6) >= 7:
        # Oval abdomen: rx curves in smoothly toward both rounded
        # ends (ellipse closure, no cusp) -- no diamond points and
        # no straight column sides.
        rx = 52.0 * bw * (1 - .26 * ss(-30, -112, py)) \
            * (1 - .20 * ss(10, 72, py))
        d = (np.hypot(u / np.maximum(rx, 3.5), (py + 20) / 92.0) - 1) * 26.0
        # Oval cephalothorax + oval head, generously smooth-unioned so
        # the three ovals read as one body with a soft waist.
        d = _smin(d, (np.hypot(u / (27.0 * bw), (py - 60) / 40.0) - 1) * 20.0, 12.0)
        d = _smin(d, (np.hypot(u / 17.5, (py - 94) / 19.0) - 1) * 13.0, 9.0)
        legs = LEGS8 if P.get('geo', 6) >= 8 else LEGS7
    else:
        # Abdomen: rx swells at chest, tapers hard to the tail point.
        rx = 58.0 * bw * (1 - .52 * ss(-36, -128, py)) * (1 - .42 * ss(16, 70, py))
        d = (np.hypot(u / np.maximum(rx, 3.5), (py + 22) / 92.0) - 1) * 27.0
        # Cephalothorax + head, smooth-unioned so the waist pinches.
        d = _smin(d, (np.hypot(u / (24.0 * bw), (py - 64) / 38.0) - 1) * 19.0, 9.0)
        d = _smin(d, (np.hypot(u / 13.0, (py - 94) / 14.0) - 1) * 10.0, 6.0)
        legs = LEGS
    for leg in legs:
        pts = [(x, yy, w * P['leg_w']) for x, yy, w in leg]
        for a, b in zip(pts, pts[1:]):
            d = _smin(d, D._tapered_seg(qx / leg_mul, py, a, b), 3.0)
        for x, yy, w in pts[1:-1]:            # knee joint bulges
            d = _smin(d, np.hypot(qx / leg_mul - x, py - yy) - w * 1.18, 3.5)
    return d

# ------------------------------------------------------------------- paint
def paint():
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), P['rough'], np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = rect
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
        ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
        return xs, ys

    def skin(xs, ys, muscle, tend_sd=None, grov_sd=None, period_x=None,
             seed=3, stretch=1.0, vein_mul=1.0, rough_base=None):
        """Wet-obsidian black: deep neutral base, faint blue drift,
        dark vein network with thin wet cores, glossy tendril strands,
        muscle crest/groove shading, gloss roughness bands."""
        vb, vc, vf, mottle, drift = fields(xs, ys, period_x, seed, stretch)
        vein = np.clip(vc + .5 * vf, 0, 1) * vein_mul
        col = np.broadcast_to(BASE * P['base'], xs.shape + (3,)).copy()
        col = mix(col, DRIFT[None, None, :] * P['base'] * P['blue'],
                  ss(.42, .82, drift) * .38)
        col *= (.88 + .26 * mottle)[..., None]              # sheen clouds (calmed: no grey wash)
        fdet, fhgt = fabric_detail(xs, ys)
        col *= fdet[..., None]
        gy, gx = np.gradient(muscle)
        relief = np.clip(-gx * .5 - gy * .8, -.6, .6)
        crest = ss(.12, .62, muscle)
        col += SHEEN[None, None, :] * ((crest * .075 + relief * .045)
                                       * P['crest'])[..., None]
        col *= (1 - ss(-.05, -.42, muscle) * .38)[..., None]
        # Veins: dark halo groove, thin blue-grey wet core.
        col *= (1 - (vb - vc) * .34 * vein_mul * P['vein'] / .55)[..., None]
        col += SHEEN[None, None, :] * ((vc * .085 + vf * .035 + vb * .016)
                                       * vein_mul * P['vein'] / .55)[..., None]
        hgt = muscle + fhgt + (vc * .5 + vb * .14 + vf * .2) * vein_mul \
            + (mottle - .5) * .06
        rb = P['rough'] if rough_base is None else rough_base
        wet = ss(.55, .88, mottle)
        rgh = rb - .04 * wet - .045 * vein + .07 * ss(.1, -.35, muscle) \
            + .03 * (drift - .5)
        if grov_sd is not None:
            groove = ss(2.6, -1.8, grov_sd)
            lip = ss(10, 3.5, grov_sd) * ss(-.5, 3.5, grov_sd)
            col *= (1 - groove * .52 * P['groove'] / .55)[..., None]
            col += SHEEN[None, None, :] * (lip * .045 * (.30 if P.get('geo', 6) >= 26 else 1.0))[..., None]
            hgt -= groove * .8
            rgh = rgh + groove * .08 - lip * .025
        if tend_sd is not None:
            core = ss(1.2, -4.5, tend_sd)
            edge = ss(10, 2.2, tend_sd) * ss(-1.2, 2.2, tend_sd)
            col *= (1 - edge * .42 * (.55 if P.get('geo', 6) >= 26 else 1.0))[..., None]  # contact shadow
            col = mix(col, SHEEN[None, None, :] * .20,
                      core * .28 * P['tendril'] / .55)
            col += SHEEN[None, None, :] * (core * .05 * P['tendril'] / .55)[..., None]
            hgt += core * .7 + ss(2.6, -2.6, tend_sd) * .3
            rgh = rgh - core * .05 + edge * .035            # strands wettest
        return (np.clip(col, 0, 1), hgt.astype(np.float32),
                np.clip(rgh, .08, .30).astype(np.float32))

    # ---- torso (b: -581..581 arc mm, front centre -290, back 291)
    b, y = grid(2048, 800, -581, 581, 1520, 830)
    tend, grov = D.torso_lines()
    col, hgt, rgh = skin(b, y, D.torso_muscle(b, y),
                         strand_sd(b[0], y[:, 0], tend),
                         strand_sd(b[0], y[:, 0], grov),
                         period_x=1162, seed=3, stretch=1.25)
    uf = ((b + 290 + 581) % 1162) - 581
    ub = ((b - 291 + 581) % 1162) - 581
    rim = ss(208, 284, np.abs(uf)) * ss(340, 296, np.abs(uf))   # side wet streak
    col += SHEEN[None, None, :] * (rim * .05)[..., None]
    rgh = np.clip(rgh - rim * .04, .08, .30)
    # Huge wrapping spiders, front + back; seam tips meet tip-to-tip.
    # Iter7 drops the back x-stretch (leg_mul 1.10 crossed the seam
    # below the front tips, breaking continuity in side view).
    if P.get('geo', 6) >= 7:
        sd = np.minimum(spider_sd(uf, y),
                        spider_sd(ub, y, body_mul=1.06, leg_mul=1.0))
    else:
        sd = np.minimum(spider_sd(uf, y),
                        spider_sd(ub, y, body_mul=1.16, leg_mul=1.10))
    shadow = ss(26, 6, sd) * ss(-3, 4.5, sd)
    col *= 1 - shadow[..., None] * .55
    col += SHEEN[None, None, :] * (ss(11, 3.5, sd) * ss(-2, 2.5, sd) * .07)[..., None]
    a = ss(1.3, -1.3, sd)
    gy, gx = np.gradient(sd)
    dome = np.clip(.985 + .015 * ss(0, -24, sd)
                   + np.clip(-gx * .03 - gy * .04, -.015, .015), .96, 1.01)
    emblem_col = WHITE[None, None, :] * (P['emblem'] * dome)[..., None]
    col = mix(col, emblem_col, a)                           # clean comic white
    hgt += a * (.30 + .80 * np.sqrt(np.clip(-sd / 32.0, 0, 1)))
    rgh = rgh * (1 - a) + .32 * a                          # matte vs wet gloss
    put((0, 0, 2048, 800), col, hgt, rgh)

    # ---- legs (lx 0 front centre, +-195 back seam; ly 980 hip -> 120 ankle)
    for side_i in range(2):
        ang, ly = grid(512, 800, -np.pi, np.pi, 980, 120)
        lx = ang * 62.0
        muscle = (.58 * gauss(lx, ly, 0, 812, 58, 132)
                  + .46 * gauss(lx, ly, -34, 660, 40, 82)
                  + .42 * gauss(lx, ly, 36, 648, 38, 76)
                  + .50 * gauss(np.abs(lx), ly, 195, 796, 44, 122)
                  + .56 * gauss(np.abs(lx), ly, 195, 336, 42, 98)
                  + .34 * gauss(lx, ly, 0, 306, 44, 92)
                  + .30 * gauss(lx, ly, 0, 540, 52, 44)
                  - .30 * gauss(lx, ly, 0, 512, 64, 15)
                  - .24 * gauss(np.abs(lx), ly, 195, 476, 48, 14))
        tend, grov = [], []
        for s in (1, -1):
            tend += [wavy(s * 26, 984, s * .22, -1, 300, 12, 7, 1.3, s + side_i),
                     wavy(s * 92, 984, s * .30, -1, 240, 11, 6, 1.2, 3 + s),
                     wavy(s * 44, 124, s * -.18, 1, 260, 6, 5.5, 1.3, 2 + s),
                     wavy(s * 130, 124, s * -.3, 1, 210, 6, 5, 1.2, 4 + s)]
            grov += [wavy(s * 44, 930, s * -.02, -1, 330, 5, 5, 3.5, s),
                     wavy(s * 96, 900, s * -.06, -1, 320, 5, 4.5, 3.5, 2 + s),
                     line(s * 150, 880, s * 138, 560, 5, 4),
                     arc(s * 52, 548, 54, 40, np.pi * 1.1, np.pi * 1.9, 5)]
        for sx in (195.0, -195.0):
            grov.append(line(sx, 452, sx, 196, 5.5, 4))
            tend.append(wavy(sx - 22, 124, -.08, 1, 240, 6, 5, 1.2, sx))
        grov += [line(0, 920, 0, 620, 5), line(0, 470, 0, 190, 4.5),
                 arc(0, 512, 96, 26, np.pi * 1.12, np.pi * 1.88, 5.5),
                 arc(0, 186, 92, 30, np.pi * 1.15, np.pi * 1.85, 4)]
        col, hgt, rgh = skin(lx, ly, muscle, strand_sd(lx[0], ly[:, 0], tend),
                             strand_sd(lx[0], ly[:, 0], grov),
                             period_x=2 * np.pi * 62, seed=11 + side_i * 7,
                             stretch=1.5, vein_mul=1.1)
        put((side_i * 512, 800, 512, 800), col, hgt, rgh)

    # ---- arms (ax shoulder->wrist, ay around: 0 front, +-150 back)
    ax, az = grid(1024, 800, 130, 650, np.pi, -np.pi)
    ay = az * 48.0
    muscle = (.62 * gauss(ax, ay, 218, 58, 64, 58)
              + .48 * gauss(ax, ay, 334, 6, 88, 44)
              + .52 * gauss(ax, np.abs(ay), 334, 150, 92, 42)
              + .40 * gauss(ax, ay, 484, 18, 72, 46)
              + .36 * gauss(ax, np.abs(ay), 484, 140, 72, 44)
              + .30 * gauss(ax, ay, 560, 30, 46, 40)
              - .24 * gauss(ax, ay, 428, 0, 15, 62))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(648, s * 30, -1, s * .16, 215, 12, 7, 1.3, s),
                 wavy(648, s * 96, -1, s * -.1, 180, 11, 6, 1.2, 3 + s),
                 wavy(150, s * 44, 1, s * .2, 230, 12, 6.5, 1.3, 2 + s),
                 wavy(330, s * 148, 1, s * -.06, 260, 11, 6, 1.2, 4 + s)]
        grov += [wavy(196, s * 58, 1, s * -.02, 364, 5, 4.5, 3.5, s),
                 wavy(430, s * 34, 1, s * -.04, 166, 4, 4, 3, 2 + s),
                 arc(282, s * 20, 30, 118, -np.pi * .42, np.pi * .42, 5)]
    grov += [arc(428, 0, 16, 120, -np.pi * .5, np.pi * .5, 5),
             line(210, 0, 420, 0, 4.5), line(452, 0, 600, 0, 4)]
    col, hgt, rgh = skin(ax, ay, muscle, strand_sd(ax[0], ay[:, 0], tend),
                         strand_sd(ax[0], ay[:, 0], grov),
                         seed=23, stretch=.75)
    ring = ss(9, 3, np.abs(ax - 606))                       # organic wrist ring
    col += SHEEN[None, None, :] * (ring * .04)[..., None]
    hgt += ring * .35; rgh = np.clip(rgh - ring * .04, .08, .30)
    put((1024, 800, 1024, 800), col, hgt, rgh)

    # ---- boot foot
    bx, bz = grid(1024, 448, -210, 210, 180, -180)
    muscle = (.36 * gauss(bx, bz, 0, 66, 132, 72)
              + .26 * gauss(bx, bz, 0, -40, 120, 60)
              - .26 * gauss(bx, bz, 0, -128, 142, 42))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 60, 178, s * .25, -1, 210, 11, 6.5, 1.3, s),
                 wavy(s * 150, 178, s * -.2, -1, 170, 10, 5.5, 1.2, 3 + s)]
        grov += [arc(s * 84, -96, 92, 62, np.pi * .08, np.pi * .92, 5.5),
                 line(s * 168, 150, s * 150, -130, 5, 4)]
    grov += [arc(0, -118, 150, 52, np.pi * 1.08, np.pi * 1.92, 6),
             arc(0, 96, 168, 58, np.pi * 1.1, np.pi * 1.9, 5.5),
             line(-196, -158, 196, -158, 6), line(0, 150, 0, -60, 4.5)]
    col, hgt, rgh = skin(bx, bz, muscle, strand_sd(bx[0], bz[:, 0], tend),
                         strand_sd(bx[0], bz[:, 0], grov),
                         seed=31, stretch=1.2, vein_mul=1.15,
                         rough_base=P['rough'] + .03)
    sole = ss(-146, -162, bz)
    col = mix(col, np.array([.055, .058, .068], np.float32)[None, None, :], sole * .85)
    hgt -= sole * .5; rgh = rgh * (1 - sole) + .40 * sole
    put((0, 1600, 1024, 448), col, hgt, rgh)

    # ---- gloves + white arrow hand patch (comic square, PS5 taper)
    gx, gy = grid(512, 448, 430, 660, 1120, 840)
    muscle = (.34 * gauss(gx, gy, 542, 988, 56, 72)
              - .26 * gauss(gx, gy, 564, 982, 8, 96)
              - .20 * gauss(gx, gy, 600, 982, 7, 92))
    tend = [wavy(452, 1052, 1, -.2, 150, 9, 6, 1.2, 1),
            wavy(452, 918, 1, .18, 150, 9, 6, 1.2, 3),
            wavy(640, 1086, -.7, -.7, 120, 8, 5, 1.1, 2)]
    grov = [line(566, 1078, 566, 892, 5), line(602, 1072, 602, 898, 5),
            line(492, 1088, 492, 884, 4.5),
            arc(530, 1058, 62, 34, np.pi * 1.1, np.pi * 1.9, 5)]
    col, hgt, rgh = skin(gx, gy, muscle, strand_sd(gx[0], gy[:, 0], tend),
                         strand_sd(gx[0], gy[:, 0], grov),
                         seed=41, stretch=1.1, vein_mul=.75)
    pw, ph = P['patch']
    du, dv = np.abs(gx - 520), np.abs(gy - 995)
    patch_sd = np.maximum(du - pw * (1 - .38 * np.clip(dv / ph, 0, 1)), dv - ph)
    patch = ss(2.2, -2.2, patch_sd)
    patch_col = WHITE[None, None, :] * (.88 + .10 * ss(pw, 0, du))[..., None]
    col = mix(col, patch_col, patch)
    fingers = np.clip(ss(4, 1.2, np.abs(gy - 995 - (gx - 520) * .18))
                      + ss(4, 1.2, np.abs(gx - 548)), 0, 1)
    col *= (1 - fingers * patch * .30)[..., None]
    hgt += patch * .5 - fingers * patch * .35
    rgh = rgh * (1 - patch) + .32 * patch
    put((1024, 1600, 512, 448), col, hgt, rgh)

    # ---- mask: glossy black, vein/tendril creep, huge angular lenses
    # (lenses are shader in game; baked smooth here for the harness --
    #  wide smoothstep AA so the lens-area mask edge never stair-steps)
    mx, my = grid(512, 448, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    muscle = (.32 * gauss(plane_x, my, 0, 1666, 64, 32)
              + .26 * gauss(np.abs(plane_x), my, 60, 1590, 32, 44)
              + .24 * gauss(plane_x, my, 0, 1534, 36, 28)
              + .20 * gauss(plane_x, my, 0, 1718, 58, 34)
              - .22 * gauss(np.abs(plane_x), my, 38, 1628, 28, 36))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 52, 1484, s * .34, 1, 190, 9, 6.5, 1.2, s),
                 wavy(s * 118, 1484, s * .2, 1, 230, 10, 6, 1.2, 3 + s),
                 wavy(s * 196, 1500, s * -.12, 1, 210, 10, 5.5, 1.1, 5 + s),
                 wavy(s * 76, 1756, s * .3, -1, 140, 8, 5, 1.1, 2 + s),
                 wavy(s * 92, 1512, s * -.42, 1, 165, 8, 5.5, 1.1, 4 + s)]
        tend.append(wavy(s * 18, 1486, s * .55, 1, 120, 7, 5, 1.1, 6 + s))
        grov += [arc(s * 44, 1678, 46, 26, np.pi * 1.08, np.pi * 1.9, 4.5),
                 line(s * 96, 1640, s * 74, 1548, 4.5, 3.5)]
    col, hgt, rgh = skin(mx, my, muscle, strand_sd(mx[0], my[:, 0], tend),
                         strand_sd(mx[0], my[:, 0], grov),
                         period_x=566, seed=53, stretch=1.3, vein_mul=1.10)
    sd = lens_sd_v3(np.abs(plane_x) - 38, my - 1626)
    a = ss(2.4, -2.4, sd) * ss(156, 120, np.abs(mx))       # smooth lens mask
    col *= (1 - ss(11, 2.5, sd) * ss(-2, 2.5, sd) * .55)[..., None]
    lens_col = WHITE[None, None, :] * (.90 + .10 * ss(0, -18, sd))[..., None]
    col = mix(col, lens_col, a)
    hgt += a * (.28 + .55 * np.sqrt(np.clip(-sd / 18.0, 0, 1)))
    rgh = rgh * (1 - a) + .16 * a                          # glossy lens
    put((1536, 1600, 512, 448), col, hgt, rgh)

    return (np.clip(img, 0, 1).astype(np.float32),
            height.astype(np.float32), rough.astype(np.float32))

# ------------------------------------------------------------------- render
def render(atlas_graded, tag):
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    paths = G.render_views(geom, atlas_graded, tag,
                           views=('front', 'back', 'side', 'neck', 'chest'))
    # Replace harness oval lens preview with the angular symbiote lens,
    # smoothstep-blended (no hard stair-step edge).
    for view in ('front', 'neck', 'chest'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{tag}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = lens_sd_v3(np.abs(mx) - 38, my - 1626)
        head = (np.abs(mx) < 98) & (my > 1535) & (my < 1730)
        rim = ss(3.2, .4, sd) * ss(-.6, .4, sd)
        fill = ss(.6, -.6, sd)
        img = mix(img, np.array([.015, .016, .02], np.float32)[None, None, :],
                  (rim * head))
        img = mix(img, np.array([.96, .97, .99], np.float32)[None, None, :],
                  (fill * head))
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    global P
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=max(ITERS), choices=sorted(ITERS))
    ap.add_argument('--final', action='store_true',
                    help='final renders + out/methods/v2/symbiote-atlas.png')
    args = ap.parse_args()
    P = ITERS[args.iter]
    atlas, height, rough = paint()
    assert atlas.shape == (2048, 2048, 3) and height.shape == (2048, 2048) \
        and rough.shape == (2048, 2048)
    assert atlas.dtype == height.dtype == rough.dtype == np.float32
    graded = grade(atlas)
    tag = 'v3-symbiote-final-spidermiles' if args.final \
        else f'v3-symbiote-iter{args.iter}-spidermiles'
    for p in render(graded, tag):
        print('render', p)
    if args.final:
        out = os.path.join(ROOT, 'out/methods/v3')
        os.makedirs(out, exist_ok=True)
        path = os.path.join(out, 'symbiotev3-atlas.png')
        Image.fromarray((graded * 255).astype(np.uint8)).save(path)
        print('atlas', path, os.path.getsize(path))
    flat = graded.reshape(-1, 3)
    print('iter', args.iter, 'final', args.final,
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough mean/min/max', round(float(rough.mean()), 3),
          round(float(rough.min()), 3), round(float(rough.max()), 3),
          'graded mean', flat.mean(0).round(4),
          'median', np.median(flat, 0).round(4),
          'white frac', round(float((flat.mean(1) > .8).mean()), 4))

if __name__ == '__main__':
    main()

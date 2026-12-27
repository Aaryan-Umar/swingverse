#!/usr/bin/env python3
"""Integrated suit painter (NEW suit, Dev-only until Nathan
approves), matched to Nathan's reference
~/workspace/user/media_library/image/image-db03d83c.png (measured
visually, never copied). Forked from v3-iron.py (closest painter:
solid gold spider/columns, red mask/boots) and reworked.

  python3 scripts/suit-bake/v3-integrated.py --iter 1 --render
  python3 scripts/suit-bake/v3-integrated.py --final --render

Reference colour blocking (image-db03d83c, Integrated suit):
  * LARGE solid metallic-GOLD spider spanning the whole chest:
    angular shield body, top legs sweeping over the traps to the
    shoulder points, mid legs out to the arms, and long gold
    columns down both sides of the torso turning into a gold
    WAIST BAND either side of the red centre strip;
  * RED mask, traps/shoulders, outer-pec wedges under the top
    legs, narrow centre chest/abs strip, arm piping, fingers and
    boots below the knee (small black toe/sole);
  * BLACK (not navy) torso sides, arms and legs with panel seams,
    red piping and black knee pads with red trim; no waldoes;
  * white angular lenses in a black frame; fine subtle webbing.
Atlas grade is nearly removed (sat 1.02/contrast 1.02); the gated
shader grade for method 33 adds only sat 1.08/contrast 1.04, so
the red does not double-grade to scarlet. Black/red cloth carries
the real CC0 ambientCG Fabric085 tile (as FFH V3). All artwork
procedural; no copied textures. Writes only
out/shots-suits/v3-integrated-*.png and
out/methods/v3/integrated-atlas.png.
"""
import argparse, base64, importlib.util, io, os, re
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
    navy=(.015, .017, .026), navy_hi=(.028, .032, .046),
    navy_dark=(.007, .008, .014), red=(.52, .040, .046),
    red_dark=(.36, .028, .034), gold=(.62, .42, .14),
    abs_half=54.0,          # red centre strip half-width (arc mm)
    emblem_y=1406.0, emblem_leg=13.0, emblem_reach=1.0, emblem_gold=5.5,
    trim_w=2.6,
    boot_top=466.0,         # leg ly of boot top at front centre
    forearm_at=398.0,
    waldo_w=15.0, web_alpha=.16, shoulder_red=1.0,
    rough_navy=.42, rough_red=.32, rough_gold=.16,
    spider_outline=3.0, shape=1,
)
# iter1: fork of Iron V3 final with Integrated palette (black not
# navy, brighter gold, narrower red centre strip, higher red
# boots), waldoes removed, waist blocks widened into a band.
ITERS = {1: dict(BASE)}
# iter2 (from iter1 sheet vs ref): gold flat mustard -> deeper
# bronze with stronger rim; spider body blobbed into the neck ->
# lower/narrower shield, angular bent top legs, thinner mid legs;
# columns read as twin pipes -> wider, closer, near-merged bands;
# waist blocks small -> taller/wider band; red centre strip too
# wide/bright -> narrower, deeper red; shoulder wedges slab-like
# -> smaller; arm piping invisible -> red lines on the arm chart;
# knee pad invisible + boot point too high -> stronger pad trim,
# lower boot top; mask webbing too bold -> finer.
ITERS[2] = dict(BASE, gold=(.54, .35, .115), red=(.48, .036, .042),
                abs_half=44.0, boot_top=448.0, web_alpha=.09)
# iter3 (from iter2 sheet): body top still crown-spiked into the
# neck -> shield lowered below the collarbone, top legs rooted
# lower/more horizontal; columns still twin tubes with a black
# gap -> overlapping wide legs union into one band per side with
# a centre groove (reference); red shoulder slabs too big ->
# wedge/cap shrunk, black deltoid; abs webbing pinkish -> halved;
# back spider spindly -> full width; boot-top point sharp ->
# flatter curve; mask seams bold -> thinner grooves, finer web.
ITERS[3] = dict(ITERS[2], web_alpha=.06)
# iter4 polish (from iter3 sheet): gold crown spikes at the
# collarbone from the top-leg peaks -> leg path lowered/flattened;
# gold still flat tan -> darker bronze base, stronger bright core
# and dark rim for metallic contrast; body bulbous -> narrower,
# longer point; red torso cap still slabbed over the deltoid ->
# cap pulled inboard.
ITERS[4] = dict(ITERS[3], gold=(.48, .30, .10))
# iter5 refinement (2026-12-25, final sheet vs reference): the
# lower legs merged into twin rectangular gold pillars with boxy
# waist blocks, dwarfing a small spider body and thin top legs;
# arms/legs read featureless near-black, knee pads invisible and
# the red boot started well below the knee. Shape 2 enlarges the
# shield/top+mid legs, splits the columns into two narrower
# tapered legs with a black groove between them, angles/narrows
# the waist band, lifts black to charcoal panels, strengthens
# arm red piping/forearm panel, outlines the knee pad in red and
# raises the boot top to just under it; gold deepened to bronze.
ITERS[5] = dict(ITERS[4], shape=2, gold=(.50, .31, .090),
                navy=(.018, .019, .024), navy_hi=(.040, .042, .050),
                navy_dark=(.008, .009, .013), abs_half=48.0,
                boot_top=476.0, web_alpha=.035)
# iter6 (from iter5 render vs ref): columns overshot to thin
# double pipes and the waist blocks float detached; gold still
# flat tan; shield crowns into the neck; red shoulder slabs and
# mask/abs grooves too bold; black panels still crush to void.
# Shape 3 widens the lower legs halfway back, lowers the shield,
# angles the mid legs down, darkens the bronze base with a
# narrower bright core, lifts charcoal panels, fines grooves.
ITERS[6] = dict(ITERS[5], shape=3, gold=(.42, .255, .072),
                navy=(.022, .023, .028), navy_hi=(.055, .057, .065),
                navy_dark=(.010, .011, .015), web_alpha=.025)
# iter7 (from iter6 render): lower legs still narrow pipes
# against the waist band, the red torso cap slabs over the
# deltoid, and black cloth still crushes to void vs the
# reference's charcoal sheen. Shape 4 widens the lower legs
# again, pulls the red cap inboard, lifts charcoal further.
ITERS[7] = dict(ITERS[6], shape=4, navy=(.030, .031, .037),
                navy_hi=(.070, .072, .080),
                navy_dark=(.013, .014, .018))
# iter8 gold-only (2026-12-26, iter7 sheet vs reference, sampled):
# gold read flat saturated mustard/tan -- rendered median
# (.42,.24,.04), G/R .58, B/R .10 -- where the reference plate is
# desaturated champagne-bronze, median (.45,.30,.21), G/R .69,
# B/R .46, with pale near-white-gold raised cores and deep brown
# (not near-black) recesses. Shape 5 keeps iter7 geometry and
# only reworks the gold: much higher blue/green ratios in base,
# core and rim, stronger/wider pale core, bronze rim, a top-light
# sheen gradient down the columns, and lower roughness so the
# in-game metal specular carries it too.
ITERS[8] = dict(ITERS[7], shape=5, gold=(.46, .34, .20),
                rough_gold=.10)
# iter9 (from iter8 chest render vs ref): ratios landed (G/R .72
# vs ref .69, B/R .39 vs .46) but the pale core was too wide --
# columns/waist read pale beige/wood where the reference keeps
# pale gold to narrow raised highlights over a deeper bronze
# body with broad dark-brown edges. Narrower/weaker core and
# top sheen, deeper base, wider rim, stronger column falloff.
ITERS[9] = dict(ITERS[8], gold=(.44, .31, .19),
                gold_hi=(.92, .72, .46), gold_dark=(.14, .085, .045),
                gold_core=.38)
# iter10 polish (from iter9 chest vs ref): bronze landed but a
# touch dark (median .35 vs ref .45) and the waist band still
# read as a flat beige block. Split iter8/iter9 brightness,
# slightly stronger core, and a harder top-light/bottom-shadow
# split across the waist band.
ITERS[10] = dict(ITERS[9], gold=(.46, .33, .205),
                 gold_hi=(.94, .75, .50), gold_core=.44,
                 gold_waist=1)
# iter11 shape 6 (2026-12-26, iter10 sheet/chest vs reference):
# the emblem read as a ribcage -- huge tan shield, twin grooved
# pillars per side, waist blocks visually detached by their
# shadow split. Reference: small angular shield, thick top legs
# angled up over red traps, ONE smooth column per side tight
# against the red abs turning into a continuous waist band,
# red pec wedges, visible mask/abs webbing, larger knee pad
# over a black shin guard, more red on the forearm.
ITERS[11] = dict(ITERS[10], shape=6, gold=(.44, .305, .185),
                 abs_half=56.0, boot_top=462.0, web_alpha=.055)
# iter12 shape 7 (from iter11 render): single columns/continuous
# waist landed, but the shield shrank too far, the top legs
# horned up beside the neck and merged with the mid legs into a
# horizontal bar, traps/shoulders stayed black, and the columns
# + waist read pale tan. Shape 7 enlarges the shield, lowers/
# broadens the top legs over a bigger red trap/pec wedge, reds
# the deltoid, darkens the bronze core, and halves the waist
# band height.
ITERS[12] = dict(ITERS[11], shape=7, gold=(.405, .275, .160),
                 gold_core=.30, web_alpha=.040)
# iter13 shape 8 polish (from iter12 chest): top legs still
# horned beside the neck and merged with the mid legs into one
# horizontal bar; gold still pale tan; back waist blocks sat
# detached under the back columns. Shape 8 roots the top legs
# wider/lower, drops the mid legs, darkens the bronze, and
# joins the back waist band to the back columns.
ITERS[13] = dict(ITERS[12], shape=8, gold=(.38, .255, .145),
                 gold_hi=(.86, .64, .40), gold_core=.26)
# iter14 shape 9 (2026-12-26, iter13 sheet/chest vs reference):
# shield too tall/narrow (crucifix with the columns), top legs a
# thin line over black shoulders, mid legs a horizontal bar,
# columns straight parallel pillars into detached waist blocks,
# bold horizontal abs segment lines the reference does not have,
# gold flat tan, forearm/deltoid red missing in front view.
# Shape 9: shorter/wider shield ending at the sternum, thick top
# legs over a bigger red trap/pec wedge, mid legs angled down,
# columns bent at the ribs and narrower into a taller waist band
# they visibly join, faint abs grooves + stronger fine webbing,
# higher-contrast champagne-bronze (pale core, deep brown rim),
# red deltoid and a wider red inner-forearm panel, larger knee
# pad, slightly lifted charcoal legs.
ITERS[14] = dict(ITERS[13], shape=9, gold=(.46, .32, .17),
                 gold_hi=(.98, .80, .52), gold_dark=(.10, .06, .03),
                 gold_core=.50, red=(.52, .042, .048),
                 navy=(.034, .035, .041), navy_hi=(.078, .080, .088),
                 web_alpha=.070)
# iter15 shape 10 (from iter14 chest/front vs reference): gold
# metallic contrast, shield and red traps landed, but the red
# deltoid flooded the whole upper arm (reference upper arm is
# black), the taller waist read as flat tan rectangles, the
# column centre groove still split them into pipes, and the red
# forearm panel still missed the front of the arm. Shape 10:
# deltoid pulled back to the shoulder cap, waist band shorter
# with a bronze bottom shadow + pale top edge (metal, not flat
# fill), no column centre groove, forearm red as a front band
# (ay centred ~10) with wider diagonal stripes, top-leg roots
# lowered off the neck, abs grooves fainter still.
ITERS[15] = dict(ITERS[14], shape=10,
                 navy_hi=(.090, .092, .100))
# iter16 shape 11 (from iter15 front/chest vs reference):
# forearm red landed and the emblem reads metallic, but red
# still floods the inner upper arm (reference: black upper arm,
# red only on the shoulder cap top), the waist band is still a
# flat sharp-cornered rectangle, and the columns bulge at the
# rib kink. Shape 11: deltoid red moved to the top of the
# shoulder (ay 55..110), waist band tapered at the outer end
# with a stronger pale-top/bronze-bottom metal split, columns
# smoothed and narrowed through the kink.
ITERS[16] = dict(ITERS[15], shape=11)
# iter17 shape 12 (2026-12-26, iter16 sheet/chest vs reference):
# spider body small/pointy, top legs thin straight lines over red
# slabs, mid legs a short horizontal bar, columns twin-pipe
# pillars tight to a narrow red strip ending in pale detached
# waist blocks; forearm red floods, knee pad faint, mask grooves
# bold. Shape 12: taller/wider angular shield, thick arched top
# legs covering the traps, thick down-angled mid legs, columns
# moved outward/widened around a wider red strip and flowing
# into a same-shade waist band, narrower forearm red, stronger
# red knee outline, finer mask grooves/webbing.
ITERS[17] = dict(ITERS[16], shape=12, abs_half=62.0, web_alpha=.045)
# iter18 shape 13 (from iter17 chest/front vs reference): arched
# top legs landed on the trap tops and foreshortened to a pale
# line over red slabs, body crowned into the neck, waist still a
# pale detached block, forearm red still floods, abs/mask grooves
# bold, gold core pale tan. Shape 13: top legs lowered onto the
# front traps as thick plates cutting the red wedge, mid legs
# dropped clear below them, shield lowered/widened, waist band
# narrower with no pale/shadow split (same metal as columns),
# forearm red reduced to diagonal bands + piping, fainter abs
# grooves, deeper bronze with a weaker core.
ITERS[18] = dict(ITERS[17], shape=13, web_alpha=.030,
                 gold=(.44, .30, .16), gold_core=.38)
# iter19 shape 14 (from iter18 chest/front/back vs reference):
# emblem/forearm/knee landed; waist band still flat tan
# rectangles (front and especially back, where they float under
# narrower columns) and column brushing stripes read as pipes.
# Shape 14: waist gets a metal top-light/bottom-shadow gradient
# with dark keyline edges, back waist widened to match the
# front, column brush halved.
ITERS[19] = dict(ITERS[18], shape=14)
# iter20 shape 15 (2026-12-26, iter19 sheet vs reference): red
# centre strip too wide/bright, shield pale and crowning, waist
# blocks pale rectangles detached from darker columns, red pec
# wedge a thin stripe, knee trim graphic-bold. Shape 15 narrows
# the strip and pulls the columns in to hug it, shrinks/lowers
# the shield, thickens the top legs, drops/thins the mid legs,
# enlarges the red wedge, shortens/tapers the waist band and
# shades it like the column bottoms, deepens the bronze and
# weakens its pale core, and fines the knee trim.
ITERS[20] = dict(ITERS[19], shape=15, abs_half=52.0,
                 gold=(.40, .27, .145), gold_core=.30,
                 red=(.50, .040, .045))
# iter21 shape 16 (from iter20 front/chest vs reference): strip/
# waist shade landed, but top+mid legs parallel so the red wedge
# is a rectangular bar, waist grooves read as an envelope flap,
# shield still pale-crowned with bold centre grooves, legs crush
# to void, forearm red floods the wrist. Shape 16 peaks the top
# legs and angles the mid legs down-out (triangular wedge),
# flares the columns into a shorter point-tapered waist with no
# diagonal groove, lowers the shield, fades its grooves, deepens
# bronze/weakens core, lifts charcoal, narrows forearm red.
ITERS[21] = dict(ITERS[20], shape=16, abs_half=50.0,
                 gold=(.38, .255, .135), gold_hi=(.88, .68, .42),
                 gold_core=.22, navy=(.038, .039, .045),
                 navy_hi=(.085, .087, .095), web_alpha=.025)
FINAL_ITER = 21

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
    tile = fabric_tile(); h, w = tile.shape[:2]
    iu = np.mod(xs * (w / period_mm), w).astype(int)
    iv = np.mod(ys * (h / period_mm), h).astype(int)
    t = tile[iv, iu]
    dev = np.abs(t[..., 0] - .5) + np.abs(t[..., 1] - .5)
    detail = 1 + .20 * (t[..., 3] - .5) + .12 * (dev - .22)
    return detail.astype(np.float32), ((t[..., 3] - .5) * .42).astype(np.float32)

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
        if self.P.get('shape', 1) >= 12:
            w *= .52
        elif self.P.get('shape', 1) >= 3:
            w *= .68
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
                            (ah * .94, gy + 5)],
                  w=.6 if P['shape'] >= 13 else 1.0 if P['shape'] >= 10 else 1.5 if P['shape'] >= 9 else 3.0,
                  depth=.08 if P['shape'] >= 13 else .16 if P['shape'] >= 9 else .38)
        band = ss(gy + 34, gy + 4, y) * ss(gy - 30, gy - 62, y) \
            * ss(ah + 4, ah - 12, np.abs(du_f))
        st.col *= (1 + (.045 if i % 2 else -.02) * band)[..., None]
    st.groove(du_f, y, [(0, 1330), (0, 1024)],
              w=1.2 if P['shape'] >= 9 else 2.0,
              depth=.14 if P['shape'] >= 9 else .26)
    abs_web = L.radial_web(du_f, y, 0, 1270, 44) \
        * ss(ah + 8, ah - 8, np.abs(du_f)) * ss(1006, 1050, y) \
        * ss(1424, 1380, y)
    st.col = mix(st.col, np.array([.78, .52, .48], np.float32),
                 abs_web * (.05 if P['shape'] >= 6 else .025 if P['shape'] >= 3 else .05))
    st.hgt -= abs_web * .18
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
    # pelvis / hips: navy with gold hip lines sweeping to the sides
    for sgn in (1, -1):
        st.stroke(du_f, y, [(sgn * 26, 972), (sgn * 118, 952),
                            (sgn * 196, 908), (sgn * 238, 856)],
                  2.4, RED_D, RR, .24, seed=10.0)
        st.groove(du_f, y, [(sgn * 60, 944), (sgn * 140, 918),
                            (sgn * 205, 868)], w=2.2)

    # --- shoulders: NAVY cap, gold trim, small red accent sliver
    # only (front+back; no red shoulder patches -- iter10)
    for du in (du_f, du_b):
        for sgn in (1, -1):
            cap = mir([(64, 1518), (168, 1506), (198, 1462),
                       (192, 1418), (150, 1442), (96, 1460),
                       (66, 1488)] if P['shape'] >= 4 else
                      [(58, 1520), (172, 1508), (216, 1460),
                       (210, 1404), (168, 1436), (104, 1458),
                       (62, 1486)], sgn)
            st.fill(du, y, cap, RED, RR, .26, seed=13 + sgn)
            # navy band under the red deltoid, black keyline + a
            # thin gold line along its top edge (reference trim)
            band = mir([(196, 1428), (252, 1388), (246, 1346),
                        (196, 1382), (150, 1406)], sgn)
            st.fill(du, y, band, NAVY_D, RN, .20, seed=14 + sgn)
            st.groove(du, y, [(sgn * 150, 1408), (sgn * 198, 1384),
                              (sgn * 248, 1348)], w=3.0, depth=.36)
            st.stroke(du, y, [(sgn * 154, 1418), (sgn * 200, 1394),
                              (sgn * 250, 1358)], 2.2, RED_D, RR, .30,
                      seed=14.5)
    # collar: red band at the neck, gold keyline below
    collar = ss(1458, 1488, y) * np.maximum(ss(150, 70, np.abs(du_f)),
                                            ss(150, 70, np.abs(du_b)))
    st.apply(collar, RED_D, b, y, RR, .30, seed=16.0)
    for du in (du_f, du_b):
        st.groove(du, y, [(-96, 1484), (0, 1474), (96, 1484)], w=2.6)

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
    if P['shape'] >= 16:
        SPIDER_BODY = [(0, 1430), (34, 1434), (62, 1418), (74, 1392),
                       (56, 1364), (22, 1346), (0, 1338), (-22, 1346),
                       (-56, 1364), (-74, 1392), (-62, 1418), (-34, 1434)]
        SPIDER_LEGS = [
            ([(38, 1420), (96, 1452), (168, 1450), (232, 1414),
              (276, 1384)], [27, 26, 21, 13]),
            ([(56, 1370), (134, 1346), (206, 1312), (252, 1280)],
             [18, 15, 8]),
            ([(52, 1354), (80, 1308), (84, 1180), (86, 1092),
              (94, 1054)], [19, 18, 18, 20]),
            ([(34, 1342), (58, 1298), (60, 1180), (60, 1054)],
             [12, 11, 11]),
        ]
    elif P['shape'] >= 15:
        SPIDER_BODY = [(0, 1438), (36, 1442), (64, 1426), (76, 1398),
                       (58, 1368), (24, 1348), (0, 1340), (-24, 1348),
                       (-58, 1368), (-76, 1398), (-64, 1426), (-36, 1442)]
        SPIDER_LEGS = [
            ([(40, 1426), (98, 1448), (170, 1442), (232, 1412),
              (276, 1382)], [28, 27, 22, 14]),
            ([(58, 1376), (136, 1358), (208, 1328), (254, 1292)],
             [19, 16, 8]),
            ([(54, 1358), (82, 1310), (86, 1180), (84, 1052)],
             [19, 18, 18]),
            ([(36, 1346), (60, 1300), (62, 1180), (62, 1052)],
             [12, 11, 11]),
        ]
    elif P['shape'] >= 13:
        SPIDER_BODY = [(0, 1442), (42, 1446), (76, 1430), (90, 1400),
                       (70, 1368), (30, 1346), (0, 1336), (-30, 1346),
                       (-70, 1368), (-90, 1400), (-76, 1430), (-42, 1446)]
        SPIDER_LEGS = [
            ([(46, 1428), (102, 1450), (172, 1446), (232, 1418),
              (276, 1386)], [26, 25, 21, 13]),
            ([(68, 1382), (144, 1366), (214, 1338), (258, 1298)],
             [22, 18, 9]),
            ([(62, 1364), (94, 1312), (100, 1180), (98, 1046)],
             [20, 19, 19]),
            ([(42, 1352), (72, 1302), (74, 1180), (74, 1046)],
             [13, 12, 12]),
        ]
    elif P['shape'] >= 12:
        SPIDER_BODY = [(0, 1450), (40, 1456), (72, 1440), (86, 1408),
                       (68, 1372), (30, 1348), (0, 1338), (-30, 1348),
                       (-68, 1372), (-86, 1408), (-72, 1440), (-40, 1456)]
        SPIDER_LEGS = [
            ([(48, 1436), (106, 1472), (174, 1474), (234, 1448),
              (278, 1400)], [27, 25, 20, 12]),
            ([(66, 1392), (142, 1380), (212, 1350), (258, 1306)],
             [23, 19, 9]),
            ([(62, 1366), (94, 1312), (100, 1180), (98, 1060)],
             [20, 19, 19]),
            ([(42, 1354), (72, 1302), (74, 1180), (74, 1060)],
             [13, 12, 12]),
        ]
    elif P['shape'] >= 11:
        SPIDER_BODY = [(0, 1448), (44, 1444), (72, 1422), (76, 1396),
                       (54, 1368), (20, 1356), (0, 1348), (-20, 1356),
                       (-54, 1368), (-76, 1396), (-72, 1422), (-44, 1444)]
        SPIDER_LEGS = [
            ([(42, 1422), (96, 1450), (162, 1458), (226, 1440),
              (272, 1398)], [21, 19, 15, 9]),
            ([(58, 1384), (132, 1370), (202, 1344), (250, 1306)],
             [18, 15, 7]),
            ([(52, 1370), (80, 1314), (84, 1200), (84, 1058)],
             [18, 16, 16]),
            ([(34, 1358), (60, 1308), (62, 1180), (62, 1058)],
             [10, 10, 10]),
        ]
    elif P['shape'] >= 10:
        SPIDER_BODY = [(0, 1448), (44, 1444), (72, 1422), (76, 1396),
                       (54, 1368), (20, 1356), (0, 1348), (-20, 1356),
                       (-54, 1368), (-76, 1396), (-72, 1422), (-44, 1444)]
        SPIDER_LEGS = [
            ([(42, 1422), (96, 1450), (162, 1458), (226, 1440),
              (272, 1398)], [21, 19, 15, 9]),
            ([(58, 1384), (132, 1370), (202, 1344), (250, 1306)],
             [18, 15, 7]),
            ([(52, 1370), (84, 1320), (88, 1200), (86, 1058)],
             [19, 17, 17]),
            ([(34, 1358), (62, 1310), (64, 1180), (64, 1058)],
             [11, 10, 10]),
        ]
    elif P['shape'] >= 9:
        SPIDER_BODY = [(0, 1450), (44, 1446), (72, 1424), (76, 1398),
                       (54, 1370), (20, 1358), (0, 1350), (-20, 1358),
                       (-54, 1370), (-76, 1398), (-72, 1424), (-44, 1446)]
        SPIDER_LEGS = [
            ([(40, 1430), (92, 1462), (160, 1466), (226, 1442),
              (272, 1398)], [22, 20, 16, 9]),
            ([(58, 1386), (132, 1372), (202, 1346), (250, 1306)],
             [18, 15, 7]),
            ([(52, 1372), (86, 1320), (90, 1200), (88, 1058)],
             [20, 18, 18]),
            ([(34, 1360), (64, 1310), (66, 1180), (66, 1058)],
             [11, 10, 10]),
        ]
    elif P['shape'] >= 8:
        SPIDER_BODY = [(0, 1446), (48, 1442), (68, 1418), (70, 1388),
                       (48, 1352), (18, 1332), (0, 1322), (-18, 1332),
                       (-48, 1352), (-70, 1388), (-68, 1418), (-48, 1442)]
        SPIDER_LEGS = [
            ([(48, 1418), (98, 1452), (162, 1458), (224, 1436),
              (268, 1400)], [16, 15, 13, 7]),
            ([(56, 1378), (136, 1382), (208, 1362), (254, 1324)],
             [15, 13, 6]),
            ([(52, 1362), (80, 1316), (82, 1180), (82, 1046)],
             [23, 22, 22]),
            ([(32, 1346), (60, 1306), (62, 1180), (62, 1046)],
             [10, 9, 9]),
        ]
    elif P['shape'] >= 7:
        SPIDER_BODY = [(0, 1444), (42, 1440), (66, 1418), (68, 1388),
                       (46, 1352), (18, 1332), (0, 1322), (-18, 1332),
                       (-46, 1352), (-68, 1388), (-66, 1418), (-42, 1440)]
        SPIDER_LEGS = [
            ([(34, 1432), (86, 1464), (152, 1468), (220, 1444),
              (268, 1404)], [19, 17, 14, 7]),
            ([(54, 1388), (134, 1394), (206, 1376), (254, 1334)],
             [15, 13, 6]),
            ([(52, 1362), (80, 1316), (82, 1180), (82, 1046)],
             [23, 22, 22]),
            ([(32, 1346), (60, 1306), (62, 1180), (62, 1046)],
             [10, 9, 9]),
        ]
    elif P['shape'] >= 6:
        # Small angular shield (ref body is ~1/4 torso width);
        # top leg angles UP over the red trap then out to the
        # shoulder point, mid leg out under the red pec wedge,
        # and the two lower legs merge into one smooth column
        # tight against the red abs (no centre groove/pillars).
        SPIDER_BODY = [(0, 1436), (34, 1432), (54, 1412), (56, 1384),
                       (38, 1352), (16, 1336), (0, 1326), (-16, 1336),
                       (-38, 1352), (-56, 1384), (-54, 1412), (-34, 1432)]
        SPIDER_LEGS = [
            ([(28, 1424), (70, 1470), (138, 1476), (214, 1450),
              (268, 1408)], [17, 16, 14, 7]),
            ([(46, 1396), (126, 1404), (204, 1390), (256, 1346)],
             [16, 14, 6]),
            ([(48, 1366), (78, 1316), (80, 1180), (80, 1046)],
             [23, 22, 22]),
            ([(30, 1348), (58, 1306), (60, 1180), (60, 1046)],
             [10, 9, 9]),
        ]
    elif P['shape'] >= 3:
        SPIDER_BODY = [(0, 1430), (54, 1424), (88, 1402), (90, 1372),
                       (64, 1338), (28, 1318), (0, 1308), (-28, 1318),
                       (-64, 1338), (-90, 1372), (-88, 1402), (-54, 1424)]
        SPIDER_LEGS = [
            ([(34, 1420), (104, 1434), (164, 1430), (224, 1428),
              (272, 1394)], [20, 19, 15, 7]),
            ([(68, 1386), (148, 1376), (214, 1348), (258, 1308)],
             [17, 14, 6]),
            ([(64, 1354), (108, 1320), (116, 1240), (112, 1120),
              (108, 1052)], [21, 20, 19, 18]),
            ([(40, 1336), (68, 1300), (70, 1180), (72, 1052)],
             [18, 17, 17]),
        ]
        if P['shape'] >= 4:  # broader solid lower bands (ref)
            SPIDER_LEGS[2] = ([(64, 1354), (110, 1320), (118, 1240),
                               (114, 1120), (110, 1052)],
                              [22, 21, 20, 19])
            SPIDER_LEGS[3] = ([(40, 1336), (70, 1300), (72, 1180),
                               (74, 1052)], [19, 18, 18])
    elif P['shape'] >= 2:
        # Larger angular shield; thick top/mid legs; the two lower
        # legs stay separate tapered bands (black groove between)
        # instead of merging into one rectangular pillar per side.
        SPIDER_BODY = [(0, 1444), (52, 1438), (84, 1412), (86, 1378),
                       (62, 1342), (28, 1320), (0, 1308), (-28, 1320),
                       (-62, 1342), (-86, 1378), (-84, 1412), (-52, 1438)]
        SPIDER_LEGS = [
            ([(34, 1428), (104, 1446), (164, 1438), (224, 1436),
              (272, 1398)], [21, 20, 16, 7]),
            ([(66, 1392), (146, 1386), (214, 1360), (258, 1318)],
             [18, 15, 6]),
            ([(62, 1358), (104, 1324), (112, 1240), (108, 1120),
              (104, 1052)], [20, 18, 17, 16]),
            ([(38, 1338), (64, 1302), (66, 1180), (68, 1052)],
             [17, 15, 15]),
        ]
    else:
        SPIDER_BODY = [(0, 1432), (44, 1428), (72, 1406), (74, 1374),
                       (54, 1344), (24, 1328), (0, 1318), (-24, 1328),
                       (-54, 1344), (-74, 1374), (-72, 1406), (-44, 1428)]
        # (polyline points right side, half-width per segment,
        # tapering to a near-point at the free tip)
        SPIDER_LEGS = [
            ([(30, 1422), (96, 1436), (154, 1426), (216, 1430),
              (268, 1396)], [16, 15, 12, 6]),
            ([(58, 1388), (138, 1382), (208, 1358), (256, 1318)],
             [14, 12, 5]),
            ([(58, 1356), (112, 1328), (124, 1288), (124, 1176),
              (122, 1066), (120, 1040)],
             [20, 30, 30, 30, 28]),
            ([(36, 1340), (76, 1310), (86, 1236), (86, 1116),
              (88, 1044)], [18, 26, 26, 24]),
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
    GOLD_HI = np.array(P.get('gold_hi', [.95, .78, .52])
                       if P['shape'] >= 5 else
                       [.82, .58, .24] if P['shape'] >= 3 else
                       [.78, .52, .20] if P['shape'] >= 2
                       else [.85, .62, .28], np.float32)
    GOLD_D = np.array(P.get('gold_dark', [.16, .10, .055])
                      if P['shape'] >= 5 else
                      [.13, .070, .015] if P['shape'] >= 3 else
                      [.16, .090, .020] if P['shape'] >= 2
                      else [.22, .13, .035], np.float32)
    def draw_spider(du, yoff=0.0, xs=1.0, seed=11.0, front=True):
        d = spider_sdf(du, yoff, xs)
        ow = P['spider_outline']
        # soft AO + dark keyline outside the gold silhouette
        ao = ss(ow + 13, ow + 2, d) * ss(ow - 2, ow + 3, d)
        st.col *= (1 - .30 * ao)[..., None]
        st.hgt -= ao * .14
        st.apply(ss(1.8, -1.8, d - ow), DARK, du, y, .42, .30,
                 seed=seed + .4)
        # solid gold fill, then metallic modelling: bright core
        # away from the edge, bronze falloff at the rim, a top
        # light gradient and fine vertical brushing, so it reads
        # as metal plate rather than flat yellow paint.
        gold_m = ss(1.8, -1.8, d)
        if not front:  # back columns end at the waist band
            gold_m = gold_m * ss(1000, 1040, y)
        st.apply(gold_m, GOLD, du, y, RG, .52, seed=seed)
        core = ss(-10, -25, d) if P['shape'] >= 9 else \
            ss(-7, -19, d) if P['shape'] >= 6 else \
            ss(-14, -30, d) if 'gold_core' in P else \
            ss(-8, -24, d) if P['shape'] >= 5 else \
            ss(-10, -26, d) if P['shape'] >= 3 else ss(-4, -20, d)
        st.col = mix(st.col, GOLD_HI,
                     gold_m * core * (P['gold_core'] if 'gold_core' in P
                                      else .55 if P['shape'] >= 5 else
                                      .42 if P['shape'] >= 3 else
                                      .38 if P['shape'] >= 2 else .45))
        rim = ss(-16 if P['shape'] >= 9 else -11 if P['shape'] >= 6 else -17 if 'gold_core' in P else -13, -2.5, d) * gold_m
        st.col = mix(st.col, GOLD_D,
                     rim * (.88 if P['shape'] >= 3 else
                            .85 if P['shape'] >= 2 else .75))
        if P['shape'] >= 5:
            # metallic sheen: pale top-light band across the body /
            # top legs, bronze falloff down the long columns, so
            # each plate carries a bright-to-dark sweep like the
            # reference instead of one flat fill.
            st.col = mix(st.col, GOLD_HI,
                         gold_m * core * ss(1340, 1440, y)
                         * (.18 if 'gold_core' in P else .30))
            st.col = mix(st.col, GOLD_D,
                         gold_m * ss(1300, 1040, y)
                         * (.26 if P['shape'] >= 15 else .42 if 'gold_core' in P else .34))
            st.col = mix(st.col, GOLD_D,
                         gold_m * ss(1408, 1348, y) * ss(1300, 1360, y)
                         * .22)
        brush = .5 + .5 * np.sin(du * 2.4 + 6.0 * blotch(du * .3, y * .3, seed))
        st.col *= (1 + gold_m * ((.05 if P['shape'] >= 14 else .10) * brush
                                 - (.025 if P['shape'] >= 14 else .05))
                   + gold_m * .10 * ss(1020, 1480, y))[..., None]
        st.hgt += gold_m * core * .16
        st.rgh = st.rgh * (1 - gold_m) + (RG + .10 * rim) * gold_m
        # body plate detail: cephalothorax groove + centre seam
        if front:
            bw = 40 if P['shape'] >= 6 else 62
            st.groove(du, y, [(-bw, 1418), (0, 1428), (bw, 1418)], w=1.4 if P['shape'] >= 16 else 2.4, depth=.16 if P['shape'] >= 16 else .34)
            st.groove(du, y, [(0, 1440 if P['shape'] >= 6 else 1452),
                              (0, 1350)], w=1.0 if P['shape'] >= 16 else 1.8,
                      depth=.12 if P['shape'] >= 16 else .26)
            for sgn in (1, -1):
                st.groove(du, y, [(sgn * (44 if P['shape'] >= 6 else 68), 1396),
                                  (sgn * (26 if P['shape'] >= 6 else 40), 1358)],
                          w=2.2, depth=.30)
        # pale-gold shoulder tips (reference top legs end in
        # near-white gold points over the deltoids)
        for sgn in (1, -1):
            tip = [(sgn * 234 * xs, 1462 + yoff), (sgn * 280 * xs, 1418 + yoff),
                   (sgn * 264 * xs, 1402 + yoff), (sgn * 226 * xs, 1438 + yoff)]
            td = poly_sdf(du, y, tip)
            st.apply(ss(2, -2, td) * gold_m, np.array([.88, .78, .54], np.float32),
                     du, y, .20, .56, seed=seed + 2.0)
        # segment grooves across the long lower columns + a centre
        # groove down each column (reference columns are plated)
        gx0, gx1, gxc = ((54, 104, 76) if P['shape'] >= 15 else (64, 118, 88) if P['shape'] >= 12 else
                         (56, 104, 68) if P['shape'] >= 6 else
                         (52, 140, 94) if P['shape'] >= 4 else
                         (52, 132, 91) if P['shape'] >= 3 else
                         (50, 126, 86) if P['shape'] >= 2
                         else (78, 156, 115))
        for sgn in (1, -1):
            for gy in ((1308,) if P['shape'] >= 6 else (1296, 1196, 1096)):
                st.groove(du, y, [(sgn * gx0 * xs, gy + yoff),
                                  (sgn * gxc * xs, gy - 6 + yoff),
                                  (sgn * gx1 * xs, gy + yoff)], w=2.6, depth=.34)
            if P['shape'] < 10:
                st.groove(du, y, [(sgn * gxc * xs, 1310 + yoff),
                                  (sgn * gxc * xs, 1054 + yoff)],
                          w=2.2, depth=.30)
        if front:
            # gold waist band either side of the red abs point
            for sgn in (1, -1):
                blk = mir([(48, 1062), (116, 1056), (150, 1042),
                           (154, 1024), (118, 1012), (48, 1012)]
                          if P['shape'] >= 16 else
                          [(50, 1068), (118, 1062), (148, 1048),
                           (150, 1018), (104, 1010), (50, 1012)]
                          if P['shape'] >= 15 else
                          [(56, 1080), (128, 1074), (152, 1060),
                           (152, 1016), (100, 1008), (56, 1010)]
                          if P['shape'] >= 13 else
                          [(56, 1074), (138, 1068), (166, 1054),
                           (166, 1014), (104, 1006), (56, 1008)]
                          if P['shape'] >= 12 else
                          [(48, 1068), (122, 1062), (168, 1048),
                           (170, 1012), (110, 1002), (50, 1004)]
                          if P['shape'] >= 11 else
                          [(48, 1064), (170, 1058), (172, 1010),
                           (50, 1004)] if P['shape'] >= 10 else
                          [(48, 1074), (176, 1066), (180, 1008),
                           (50, 1002)] if P['shape'] >= 9 else
                          [(50, 1052), (168, 1046), (170, 1008),
                           (52, 1004)] if P['shape'] >= 7 else
                          [(50, 1064), (170, 1056), (172, 1002),
                           (52, 998)] if P['shape'] >= 6 else
                          [(52, 1054), (176, 1046), (180, 1002),
                           (54, 998)] if P['shape'] >= 4 else
                          [(54, 1052), (172, 1038), (176, 1000),
                           (56, 996)] if P['shape'] >= 3 else
                          [(56, 1056), (168, 1042), (172, 998),
                           (58, 994)] if P['shape'] >= 2 else
                          [(70, 1058), (208, 1050), (210, 996),
                           (72, 992)], sgn)
                st.fill(du, y, blk, GOLD, RG, .50, seed=seed + 3.0)
                if P['shape'] >= 15:
                    # same metal as the column bottoms: modest
                    # top light, bronze falloff, no pale block
                    wmask = ss(158, 146, np.abs(du)) * ss(46, 54, np.abs(du)) \
                        * ss(1006, 1014, y) * ss(1072, 1064, y)
                    st.col = mix(st.col, GOLD_HI,
                                 wmask * ss(1048, 1066, y) * .20)
                    st.col = mix(st.col, GOLD_D,
                                 wmask * ss(1046, 1014, y) * .48)
                    if P['shape'] < 16:
                        st.groove(du, y, [(sgn * 52, 1064), (sgn * 146, 1048)],
                                  w=2.0, depth=.30)
                    st.groove(du, y, [(sgn * 52, 1014), (sgn * 148, 1020)],
                              w=2.0, depth=.30)
                elif P['shape'] >= 14:
                    wmask = ss(160, 148, np.abs(du)) * ss(52, 60, np.abs(du)) \
                        * ss(1006, 1014, y) * ss(1084, 1076, y)
                    st.col = mix(st.col, GOLD_HI,
                                 wmask * ss(1046, 1072, y) * .34)
                    st.col = mix(st.col, GOLD_D,
                                 wmask * ss(1042, 1012, y) * .52)
                    st.groove(du, y, [(sgn * 58, 1076), (sgn * 150, 1058)],
                              w=2.0, depth=.30)
                    st.groove(du, y, [(sgn * 58, 1012), (sgn * 150, 1018)],
                              w=2.0, depth=.30)
                st.col = mix(st.col, GOLD_HI,
                             (ss(1026, 1046, y) if 'gold_waist' in P
                              else ss(1010, 1044, y)) * ss(1054, 1042, y)
                             * ss(196, 176, np.abs(du))
                             * ss(74, 90, np.abs(du))
                             * (0.0 if P['shape'] >= 13 else .20 if P['shape'] >= 12 else .48 if P['shape'] >= 11 else .24 if P['shape'] >= 8 else .40 if 'gold_waist' in P else
                                .22 if 'gold_core' in P else
                                .38 if P['shape'] >= 5 else .15))
                if 5 <= P['shape'] < 6 or 10 <= P['shape'] < 13:  # bronze shadow
                    st.col = mix(st.col, GOLD_D,
                                 ss(1028 if 'gold_waist' in P else 1032,
                                    1000, y)
                                 * ss(196, 176, np.abs(du))
                                 * ss(74, 90, np.abs(du))
                                 * (.68 if 'gold_waist' in P else
                                    .55 if 'gold_core' in P else .45))
                if 6 <= P['shape'] < 12:
                    st.groove(du, y, [(sgn * 56, 1006), (sgn * 168, 1002)],
                              w=2.2, depth=.30)
                if P['shape'] < 6:
                    st.groove(du, y, [(sgn * 62, 1026), (sgn * 168, 1018)]
                              if P['shape'] >= 2 else
                              [(sgn * 76, 1026), (sgn * 206, 1020)],
                              w=2.4, depth=.32)
    # red yoke between the top legs, above the body (ref trap panel);
    # shoulders stay navy -- no red chevron/patch under the legs
    st.fill(du_f, y, [(-176, 1518), (176, 1518), (118, 1448), (0, 1466),
                      (-118, 1448)] if P['shape'] >= 7 else
            [(-150, 1518), (150, 1518), (96, 1452), (0, 1470),
             (-96, 1452)], RED, RR, .30, seed=10.5)
    for sgn in (1, -1):
        st.fill(du_f, y, mir([(60, 1456), (182, 1450), (238, 1410),
                              (220, 1358), (124, 1362), (64, 1402)]
                             if P['shape'] >= 15 else
                             [(64, 1452), (178, 1448), (234, 1408),
                              (216, 1362), (128, 1366), (70, 1404)]
                             if P['shape'] >= 9 else
                             [(72, 1450), (168, 1444), (224, 1412),
                              (206, 1380), (120, 1384), (78, 1408)]
                             if P['shape'] >= 7 else
                             [(184, 1418), (226, 1402), (232, 1374),
                              (214, 1350), (192, 1370), (180, 1396)]
                             if P['shape'] >= 3 else
                             [(176, 1422), (226, 1404), (234, 1370),
                              (212, 1342), (186, 1366), (172, 1396)]
                             if P['shape'] >= 2 else
                             [(164, 1426), (228, 1406), (238, 1366),
                              (212, 1334), (180, 1362), (160, 1396)], sgn),
                RED if P['shape'] >= 9 else
                RED_D if P['shape'] >= 3 else RED, RR, .24,
                seed=10.4 + sgn)
    # red piping along the pec lower edge / oblique panel seam
    for sgn in (1, -1):
        st.stroke(du_f, y, [(sgn * 196, 1318), (sgn * 178, 1240),
                            (sgn * 186, 1140), (sgn * 168, 1064)],
                  2.6, RED, RR, .30, seed=10.6)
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
    for sgn in (1, -1):
        st.stroke(du_b, y, [(sgn * 26, 972), (sgn * 118, 952),
                            (sgn * 196, 908), (sgn * 238, 856)],
                  2.4, RED_D, RR, .24, seed=21.0)
    # back spider: same bold silhouette, no waldoes
    draw_spider(du_b, yoff=-18.0, xs=1.0, seed=22.0, front=False)
    # gold waist band across the back, joining the spider columns
    for sgn in (1, -1):
        st.fill(du_b, y, mir([(50, 1062), (150, 1052), (150, 1008),
                              (50, 1002)] if P['shape'] >= 15 else [(56, 1062), (152, 1056), (152, 996),
                              (56, 992)] if P['shape'] >= 14 else
                             [(50, 1038), (168, 1032), (170, 994),
                              (52, 990)] if P['shape'] >= 8 else
                             [(56, 1050), (166, 1038), (170, 996),
                              (58, 992)] if P['shape'] >= 2 else
                             [(66, 1052), (204, 1044), (206, 994),
                              (68, 990)], sgn), GOLD, RG, .50, seed=24.0)
        st.groove(du_b, y, [(sgn * 62, 1022), (sgn * 166, 1016)]
                  if P['shape'] >= 2 else
                  [(sgn * 72, 1022), (sgn * 202, 1016)],
                  w=2.4, depth=.32)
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
        knee = ([(0, 656), (60, 626), (68, 556), (46, 496),
                 (0, 478), (-46, 496), (-68, 556), (-60, 626)]
                if P['shape'] >= 9 else
                [(0, 644), (54, 618), (62, 556), (42, 504),
                 (0, 488), (-42, 504), (-62, 556), (-54, 618)]
                if P['shape'] >= 6 else
                [(0, 632), (48, 610), (56, 556), (36, 510),
                 (0, 496), (-36, 510), (-56, 556), (-48, 610)])
        st.fill(lx, ly, knee,
                np.array([.048, .050, .058] if P['shape'] >= 2
                         else [.030, .033, .045], np.float32),
                .38, .30, seed=33.0)
        if P['shape'] >= 2:  # red-trimmed hexagonal knee pad (ref)
            st.stroke(lx, ly, knee + [knee[0]],
                      3.2 if P['shape'] >= 15 else 4.6 if P['shape'] >= 12 else 3.0,
                      RED_D if P['shape'] >= 15 else RED if P['shape'] >= 12 else RED_D,
                      RR, .36, seed=33.2)
        st.stroke(lx, ly, [(-56, 540), (0, 522), (56, 540)],
                  3.4 if P['shape'] >= 15 else 5.0 if P['shape'] >= 2 else 4.0,
                  RED_D if P['shape'] >= 15 else RED, RR, .34, seed=33.4)
        st.groove(lx, ly, knee + [knee[0]], w=2.4)
        # light piping on thigh/shin panel seams (reference panels
        # are outlined, not just grooved)
        for sgn in (1, -1):
            st.stroke(lx, ly, [(sgn * 84, 952), (sgn * 96, 830),
                               (sgn * 88, 700), (sgn * 68, 616)],
                      2.6 if P['shape'] >= 3 else 1.8,
                      NAVY_HI, RN, .22, seed=33.6)
            if P['shape'] >= 3:  # thin red outer-leg piping (ref)
                st.stroke(lx, ly, [(sgn * 98, 930), (sgn * 104, 780),
                                   (sgn * 92, 640), (sgn * 74, 560)],
                          2.0, RED_D, RR, .24, seed=33.65)
            st.stroke(lx, ly, [(sgn * 62, 492), (sgn * 58, 470)], 1.8,
                      NAVY_HI, RN, .22, seed=33.7)
        st.groove(lx, ly, [(-48, 566), (0, 554), (48, 566)], w=2.2)
        # shin chevron seams in the navy above the boot
        for gy in (508, 478):
            st.groove(lx, ly, [(-72, gy + 16), (0, gy - 10), (72, gy + 16)],
                      w=2.2)
        # red boot: pointed top at front centre, gold trim on the point
        top = P['boot_top'] - 30 + 30 * front ** 1.6 \
            - 16 * ss(1.2, 3.0, np.abs(ang))
        boot = ss(top + 5, top - 5, ly)
        st.apply(boot, RED, lx, ly, RR, .30, seed=34.0)
        st.apply(boot * ss(.4, 2.6, np.abs(ang)) * .7, RED_D, lx, ly, RR,
                 .30, seed=34.5)
        # black strap band at the boot top with a small gold tick
        strap = ss(15, 7, np.abs(ly - (top + 4)))
        st.apply(strap, DARK, lx, ly, .42, .48, seed=35.0)
        tick = ss(3.0, 1.2, np.abs(ly - (top + 4))) * ss(30, 16, np.abs(lx - 58))
        st.apply(tick, GOLD, lx, ly, RG, .56, seed=35.5)
        # fine dark panel seams down the red boot front
        for sgn in (1, -1):
            st.groove(lx, ly, [(sgn * 44, P['boot_top'] - 66),
                               (sgn * 38, 320), (sgn * 34, 210),
                               (sgn * 36, 140)], w=2.0)
        st.groove(lx, ly, [(-70, 216), (0, 204), (70, 216)],
                  w=.8 if P['shape'] >= 4 else
                  1.4 if P['shape'] >= 3 else 2.6)
        st.col *= (1 - .25 * ss(190, 128, ly))[..., None]
        toe = ss(218, 186, ly) * ss(.15, .55, front)
        st.apply(toe, DARK, lx, ly, .48, .02, seed=36.5)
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
    # red deltoid cap on the arm chart itself (the torso cap is
    # compressed at the side seam; reference shoulders are red)
    delt = (ss(278, 246, ax) * ss(8, 52, ay) * ss(152, 108, ay)
            if P['shape'] >= 11 else
            ss(268, 240, ax) * ss(-120, -55, ay) * ss(70, 18, ay)
            if P['shape'] >= 10 else
            ss(296, 262, ax) * (ss(-140, -70, ay) * ss(80, 24, ay)
                                if P['shape'] >= 9 else ss(-60, -16, ay)))
    st.apply(delt, RED if P['shape'] >= 7 else
             np.array([.085, .087, .095], np.float32)
             if P['shape'] >= 4 else NAVY_HI, ax, ay, RN, .28,
             seed=42.2)
    st.stroke(ax, ay, [(196, 96), (252, 74), (300, 40)], 3.0,
              RED, RR, .32, seed=42.3)
    st.groove(ax, ay, [(258, -30), (268, 40), (262, 118)], w=2.8)
    stripe = top_m * ss(400, 378, ax) * ss(228, 264, ax)
    st.apply(stripe, RED, ax, ay, RR, .30, seed=42.5)
    for ay0 in (104, 142):
        st.groove(ax, ay, [(252, ay0), (322, ay0 - 4), (384, ay0 - 8)],
                  w=2.2)
    # gold ring at the deltoid / bicep boundary
    st.groove(ax, ay, [(330, -120), (336, 0), (330, 120)], w=2.2)
    # navy forearm with red diagonal stripes + red inner panel
    # running to the wrist (reference), navy outer panel
    fa = P['forearm_at']
    fore = ss(fa - 8, fa + 14, ax)
    st.apply(fore, NAVY, ax, ay, RN, .18, seed=44.0)
    diag = ax - .30 * ay
    for c0, wdt in ((452, 8), (522, 7)) if P['shape'] >= 16 else ((452, 11), (522, 9)) if P['shape'] >= 13 else \
            ((452, 15), (522, 12)) if P['shape'] >= 12 else \
            ((452, 24), (522, 19)) if P['shape'] >= 10 else \
            ((458, 12), (514, 10)) if P['shape'] >= 2 \
            else ((458, 7), (514, 6)):
        band = ss(wdt, wdt * .45, np.abs(diag - c0)) * fore
        st.apply(band, RED, ax, ay, RR, .30, seed=44.2)
    inner = fore * (ss(-72, -38, ay) * ss(-4, -28, ay)
                    if P['shape'] >= 16 else
                    ss(-84, -44, ay) * ss(6, -22, ay)
                    if P['shape'] >= 13 else
                    ss(-54, -10, ay) * ss(66, 30, ay)
                    if P['shape'] >= 12 else
                    ss(-78, -24, ay) * ss(96, 42, ay)
                    if P['shape'] >= 10 else
                    ss(14, -34, ay) if P['shape'] >= 9 else
                    ss(-16, -52, ay) if P['shape'] >= 6 else
                    ss(-44, -80, ay) if P['shape'] >= 2
                    else ss(-72, -104, ay))
    st.apply(inner, RED, ax, ay, RR, .26, seed=44.5)
    st.groove(ax, ay, [(fa + 22, 4), (480, -6), (548, -14)], w=2.4)
    # elbow: navy band + thin gold ring
    st.apply(ss(fa - 26, fa - 12, ax) * ss(fa + 16, fa + 4, ax), NAVY_D, ax,
             ay, RN, .12, seed=45.0)
    st.groove(ax, ay, [(fa - 6, -110), (fa - 2, 0), (fa - 6, 110)], w=2.6)
    # red piping along the forearm outer panel edge
    pw = 4.2 if P['shape'] >= 2 else 2.6
    st.stroke(ax, ay, [(fa + 18, 66), (480, 60), (548, 52)], pw,
              RED, RR, .30, seed=46.0)
    st.stroke(ax, ay, [(286, 88), (360, 80), (420, 72)], pw + .2,
              RED, RR, .30, seed=46.1)
    st.stroke(ax, ay, [(300, -64), (380, -56), (446, -48)], pw - .2,
              RED_D, RR, .28, seed=46.2)
    st.stroke(ax, ay, [(452, 30), (520, 22), (566, 16)], pw - .2,
              RED, RR, .30, seed=46.3)
    for gx in (452, 500):
        st.groove(ax, ay, [(gx, -110), (gx + 7, 0), (gx, 110)], w=2.4)
    # wrist: gold band, then red to the glove chart edge
    st.apply(ss(548, 556, ax) * ss(574, 566, ax), DARK, ax, ay, .42, .44,
             seed=46.5)
    st.apply(ss(572, 582, ax), NAVY_D, ax, ay, RN, .22, seed=47.0)
    put((512, 400, 512, 400), st)

    # ---------------------------------------------------------- boot foot
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    st = Chart(bx, bz, RED_D, RR, P, seed=51.0)
    st.apply(ss(190, 60, np.abs(bx)) * .9, RED, bx, bz, RR, .16, seed=51.5)
    st.col *= (.86 + .26 * ss(-150, 150, bz))[..., None]
    for sgn in (1, -1):
        st.groove(bx, bz, [(sgn * 54, 150), (sgn * 84, 40), (sgn * 104, -84)],
                  w=2.2)
        st.groove(bx, bz, [(sgn * 96, 120), (sgn * 128, 0),
                           (sgn * 140, -110)], w=2.4)
    st.groove(bx, bz, [(-120, 96), (0, 112), (120, 96)], w=2.6)
    sole = ss(-146, -172, bz)
    st.apply(sole, DARK, bx, bz, .55, -.2, seed=53.0)
    toe = ss(118, 148, bz) * ss(150, 90, np.abs(bx))
    st.apply(toe, DARK, bx, bz, .48, .05, seed=53.5)
    put((0, 800, 512, 224), st)

    # ---------------------------------------------------------- gloves
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    st = Chart(gx, gy, NAVY_D, RN, P, seed=61.0)
    st.apply(ss(120, 40, np.abs(gy - 980)) * .9, NAVY, gx, gy, RN, .18,
             seed=61.5)
    # red fingers + red palm underside, navy hand back (reference)
    fing = ss(518, 546, gx + 10 * np.sin((gy - 980) / 60.))
    st.apply(fing, RED, gx, gy, RR, .24, seed=61.8)
    st.apply(ss(1046, 1092, gy) * ss(500, 540, gx), RED_D, gx, gy, RR,
             .20, seed=61.9)
    st.apply(ss(3.8, 1.5, np.abs(gx - 462)), DARK, gx, gy, .42, .42,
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
                                (sgn * 80, 1712)], w=1.4)
        st.groove(plane_x, my, [(sgn * 66, 1618), (sgn * 72, 1572),
                                (sgn * 58, 1538)], w=1.4)
        st.groove(plane_x, my, [(sgn * 20, 1602), (sgn * 30, 1564),
                                (sgn * 26, 1536)], w=1.7)
    # crown / jaw seams, dark neck seal
    st.groove(plane_x, my, [(-88, 1692), (0, 1706), (88, 1692)], w=2.2)
    st.groove(plane_x, my, [(-76, 1548), (0, 1536), (76, 1548)], w=2.2)
    seal = ss(1532, 1510, my)
    st.apply(seal, RED_D, plane_x, my, RR, -.15, seed=72.0)
    st.groove(plane_x, my, [(-80, 1524), (0, 1516), (80, 1524)], w=2.2)
    # black lens frame + white angular lens (matches reference)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, 1.04)
    frame = ss(10.5, 6.0, sd) * ss(-2.5, .5, sd) * front_m
    st.apply(frame, DARK, plane_x, my, .30, .55, seed=73.0)
    lens = ss(-.5, -3.5, sd) * front_m
    st.apply(lens, np.array([.94, .96, 1.0], np.float32), plane_x, my,
             .10, .62, seed=73.5)
    st.col, st.hgt, st.rgh = G.wrap_x(st.col, st.hgt, st.rgh, 8)
    put((768, 800, 256, 224), st)

    # Real fabric micro-surface on navy (strong) and red (weak)
    # cloth, classified by hue so gold plate stays smooth metal;
    # fine horizontal ribbing on the navy legs / across the arms
    # like the reference's textured panels.
    yy, xx = np.mgrid[0:2048, 0:2048].astype(np.float32)
    detail, fhgt = fabric_detail(xx * .57, yy * .57)
    navy_m = ss(1.12, 1.55, img[..., 2] / np.maximum(img[..., 0], .01)) \
        * ss(.42, .30, img[..., 2])
    red_m = ss(3.0, 5.0, img[..., 0] / np.maximum(img[..., 2], .01)) \
        * ss(.18, .30, img[..., 0])
    img *= (1 + navy_m * (detail - 1) * 1.8 + red_m * (detail - 1) * .45)[..., None]
    height = height + navy_m * fhgt + red_m * fhgt * .4
    rib_leg = navy_m * ss(790, 830, yy) * ss(1610, 1570, yy) * ss(1030, 1000, xx)
    rib_arm = navy_m * ss(790, 830, yy) * ss(1610, 1570, yy) * ss(1000, 1030, xx)
    rib_torso = navy_m * ss(810, 770, yy)
    rib = np.sin(yy * .72) * rib_leg + np.sin(xx * .72) * rib_arm \
        + np.sin(yy * .88) * rib_torso
    img *= (1 + .12 * rib)[..., None]
    height = height + .10 * rib
    rough = rough + navy_m * .05 * np.sin(yy * 1.85)
    return (grade(img, sat=1.02, contrast=1.02),
            np.clip(height, -1.0, 1.6).astype(np.float32),
            np.clip(rough, .06, .95).astype(np.float32))

def render(atlas, prefix):
    """Preview renders on Q spidermiles geometry; lens frame overlaid
    DARK (black, per reference) with white lens, front + neck."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    preview = grade(atlas, sat=1.08, contrast=1.04, pivot=.14)
    small = np.asarray(Image.fromarray(
        (np.clip(preview, 0, 1) * 255).astype(np.uint8)).resize(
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
        P, prefix = ITERS[FINAL_ITER], 'v3-integrated-final-spidermiles'
    else:
        n = args.iter or FINAL_ITER
        P, prefix = ITERS[n], f'v3-integrated-iter{n}-spidermiles'
    atlas, height, rough = paint(P)
    print(prefix, 'atlas', atlas.shape, atlas.dtype,
          'mean', atlas.reshape(-1, 3).mean(0).round(3),
          'rough', round(float(rough.mean()), 3),
          'height', round(float(height.min()), 2),
          round(float(height.max()), 2))
    if args.final:
        out = os.path.join(ROOT, 'out/methods/v3')
        os.makedirs(out, exist_ok=True)
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(out, 'integrated-atlas.png'))
        print('atlas preview', os.path.join(out, 'integrated-atlas.png'))
    if args.render:
        for p in render(atlas, prefix):
            print('render', p)

if __name__ == '__main__':
    main()

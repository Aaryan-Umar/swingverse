#!/usr/bin/env python3
"""V3 suit painter: HOMECOMING (Stark suit) only, native 2048 atlas.

  python3 scripts/suit-bake/v3-homecoming.py --iter 1   # one iteration
  python3 scripts/suit-bake/v3-homecoming.py --final    # final + atlas preview

Forked from v2-homecoming.py (iter7) against Nathan's Homecoming
reference image-9ee536a2.png. V3 changes: pre-graded deeper red /
teal-blue for the mild V3 shader grade (layers.js method 30,
sat 1.08 / contrast 1.04; V2 double grade crushed blue and turned
red scarlet), real CC0 Fabric085 tile (as v3-ffh.py) inside the
cloth functions, finer webbing, custom compact chest spider
(oval abdomen, small head, thin near-vertical legs), wide diagonal
black shoulder + forearm bands, wide black wrist web-shooter cuff
(long underside bracer removed), cartridge clusters only at the
belt sides with the red panel point over the belt centre, black
piping along the red/blue boundary.

Contract: paint() -> (atlas, height, rough), float32
  atlas 2048x2048x3, height 2048x2048, rough 2048x2048,
in the SAME anatomical chart layout as the detail painters /
method-gentex.ffh_uv (1024 layout scaled x2):
  torso (0,0,2048,800)      bArc -581..581 (front -290, back +291), y 1520..830
  legs  (0/512,800,512,800) ang -pi..pi (0=front), y 980..120
  arms  (1024,800,1024,800) ax 130..650 shoulder->wrist,
                            az pi..-pi (pi/2 top, 0 front, -pi/2 underside)
  foot  (0,1600,1024,448)   x -210..210, z 180..-180 (toe +z)
  glove (1024,1600,512,448) |x| 430..660, y 1120..840
  mask  (1536,1600,512,448) headArc -283..283, y 1760..1480
Lenses are shader-drawn; the render harness overlays the black frame +
white fill for preview only. No textures copied: every pattern below is
procedural (web SDFs, weave/pebble functions, seam/stitch gates).

Design (Homecoming/Stark, checked against Nathan's red/blue refs for
panel construction + online suit descriptions): red torso front/arms/
mask/boots, blue sides/legs/back/inner-arm, thin printed black webbing
on red only, small black chest spider, larger red back spider on blue,
black upper-arm bands, black forearm web-shooter housings on the
underside of the forearm, black segmented cartridge waist belt, blue
pebbled texture with panel seams, red panel seams/stitching.
The game shader adds sat 1.22 / contrast 1.10, so paint() grades only
mildly (sat ~1.05, contrast ~1.03) to avoid neon clipping.
"""
import argparse, base64, importlib.util, io, os, re
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
S = 2  # 2048 atlas over the 1024 chart layout

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
ss, mix = G.ss, G.mix

# Iteration knobs. Each entry = what changed after visually reading the
# previous iteration's front/back/side/neck/chest renders.
BASE = dict(
    red=(0.60, 0.055, 0.065), blue=(0.035, 0.170, 0.360),
    bound_mul=1.0, web_alpha=0.36, web_half=0.52, torso_web=34.0,
    mask_web=26.0, chest_scale=1.0, back_scale=2.6,
    inset_w=28.0, boot_top=452.0, band=(250.0, 34.0),
    belt=(950.0, 992.0), grade_sat=1.02, grade_con=1.02,
    shade=1.0, pebble=1.15, inner_arm=0.85,
    spider_compact=0, torso_grid=0, band_slope=26.0, fore_slope=14.0,
    fore_band=(428.0, 30.0), cart_dc=(98.0, 208.0), cart_silver=0.55,
    boot_band=32.0, pec_seam=0.28, band_wedge=0, spider_v2=0,
    boot_seam=1.0, cuff=(488.0, 540.0), spider_v3=0, pipe_w=7.5,
    inner_w=0.72, cart_cell=32.0, leg_seam=0.45, spider_v4=0,
    inset_col=(0.030, 0.130, 0.285), spider_v5=0,
)
# iter1 = BASE (the V3 fork described above).
ITERS = {1: dict(),
 # iter2: bands were thin slashes (wider, gentler slope, shoulder-
 # ward), wrist cuff sat past the wrist geometry (ax 534+ is glove
 # chart) -> moved to 490..538, forearm band up the forearm,
 # cartridges bigger/brighter, chest spider up 15% with thicker
 # legs, red/blue deepened a touch, inner-arm blue eased, torso
 # web spokes 12->16 (reference reads near-vertical lines).
 2: dict(red=(0.57, 0.050, 0.060), blue=(0.040, 0.160, 0.325),
         band=(238.0, 54.0), belt=(956.0, 990.0), chest_scale=1.15,
         back_scale=2.45, inner_arm=0.68),
 # iter3: shoulder band up onto the deltoid junction as a diagonal
 # wedge, cartridge housings taller than the belt band (reference
 # cartridges ~55mm), blue teal-shifted/desaturated, finer mask +
 # torso webbing, chest spider back down a touch, throat collar
 # stitch quieter.
 3: dict(red=(0.55, 0.048, 0.058), blue=(0.035, 0.155, 0.300),
         band=(222.0, 46.0), chest_scale=1.05, torso_web=30.0,
         mask_web=21.0),
 # iter4 (round 2 vs image-9ee536a2): chest spider was a long-legged
 # tarantula -> compact chunky oval abdomen, short legs; radial torso
 # web made petals at the neck -> near-vertical grid webbing, finer/
 # greyer; shoulder+forearm bands were vertical slabs in front view
 # -> much steeper diagonal slope, forearm band thinner; cartridges
 # read as white ticks -> wider/taller housing, brighter silver,
 # wider belt; red coral-shifted, blue steel-desaturated; mesh inset
 # wider, inner-arm blue stronger, boot-top black band thinner,
 # dashed pec seam quieted.
 4: dict(red=(0.58, 0.090, 0.060), blue=(0.055, 0.165, 0.295),
         spider_compact=1, chest_scale=1.0, torso_grid=1,
         web_alpha=0.30, web_half=0.42, torso_web=44.0,
         band=(232.0, 40.0), band_slope=58.0,
         fore_band=(438.0, 22.0), fore_slope=42.0,
         belt=(948.0, 994.0), cart_dc=(88.0, 222.0), cart_silver=0.68,
         inset_w=36.0, inner_arm=0.85, boot_band=20.0, pec_seam=0.10),
 # iter5: grid web read as graph paper -> sagging arcs + waist-
 # converging verticals, finer/greyer; bands overshot thin -> wider,
 # gentler slope; cartridge cells wider/fuller with taller red caps;
 # blue steel-desaturated further (legs were royal); spider a touch
 # smaller; pec stitch removed; inner-arm blue ends at the elbow
 # (was purple patches on the forearm); boot band thinner.
 5: dict(blue=(0.070, 0.170, 0.270), chest_scale=0.92,
         web_alpha=0.22, web_half=0.36,
         band=(218.0, 52.0), band_slope=44.0,
         fore_band=(438.0, 28.0), fore_slope=36.0,
         boot_band=14.0, pec_seam=0.0),
 # iter6 (shoulder-band slab fix vs image-9ee536a2): the uniform ring
 # band spread ax148..288 across the front hemisphere (lateral end
 # pulled shoulderward, medial end pushed down the inner arm) and
 # read as a vertical slab. Reference band is a tapered wedge: a
 # pointed medial tip high at the chest-piping junction, descending
 # outward across the front deltoid, full width laterally, absent
 # over the blue inner-arm panel. band_wedge flips the slope
 # (centre now descends toward the lateral/top side), narrows the
 # band toward the medial/underside and fades it out there.
 6: dict(band=(202.0, 40.0), band_slope=30.0, band_wedge=1),
 # iter7: iter6 band vanished from the front -- chart az at the
 # shoulder is rotated/compressed (ffh_uv axis_y sits ~100mm above
 # the real arm centre there): front-facing az~-1.13, lower/medial
 # silhouette az~-1.75, upper/lateral silhouette az~-2.6, so the
 # sin(az) fade killed the front face. Wedge v2 is in chart az:
 # pointed tip at the medial/lower silhouette (az=-1.75, band[0]),
 # centre descending (ax growing) with angular distance from the
 # tip, width tapering to the point. Front centre lands ax~204,
 # lateral ax~214, vs iter5 slab ax215..287.
 7: dict(band=(178.0, 40.0), band_slope=42.0, band_wedge=2),
 # iter8: iter7 ring (ax185..225) hid under the torso-chart deltoid
 # cap -- only an armpit patch showed. Arm-kind surface visible in
 # front view starts ~ax230, so the wedge moves out: medial tip
 # ax224, front centre ax~248, lateral ax~262, width 36 (iter5 slab
 # was ax215..287). Straight band stitch rings skipped for wedge v2
 # (they no longer follow the band).
 8: dict(band=(224.0, 36.0), band_slope=42.0, band_wedge=2),
 # iter9: iter8 read as a rounded patch on the bicep front, barely
 # reaching the arm's top silhouette past the deltoid cap.
 # Wedge v3: quadratic centre (front centre stays ax~248, lateral/
 # top end descends to ax~285 where the top silhouette clears the
 # cap) and slower width taper (point at the medial tip, ~34mm at
 # the front, full 48mm laterally, as in the reference).
 9: dict(band=(222.0, 48.0), band_slope=70.0, band_wedge=3),
 # iter10: iter9 overshot (big jagged wedge down the arm); halfway
 # back toward iter8 -- front centre ax~241/~29mm wide, lateral
 # ax~269/42mm, medial point retained.
 10: dict(band=(222.0, 42.0), band_slope=52.0, band_wedge=3),
 # iter11 (refinement vs image-9ee536a2): red torso read pinched
 # with wide blue sides -> bound widened, mesh inset narrowed;
 # chest spider too small/spiky at full-body scale -> larger;
 # torso/mask webbing too dense (graph paper) -> wider spacing,
 # softer; red brightened, blue teal-shifted; cartridges read as
 # white piano keys -> darker silver; forearm band too thin/steep
 # -> wider, gentler; boot-top band wavy/prominent -> thinner;
 # inner-arm blue barely visible -> stronger; shoulder blob eased.
 11: dict(red=(0.62, 0.085, 0.055), blue=(0.055, 0.185, 0.305),
         bound_mul=1.16, inset_w=30.0, chest_scale=1.18,
         torso_web=56.0, mask_web=27.0, web_alpha=0.26,
         cart_silver=0.45, fore_band=(432.0, 34.0), fore_slope=26.0,
         boot_band=7.0, inner_arm=1.05,
         band=(228.0, 38.0), band_slope=44.0),
 # iter12: spider legs read as horns/spikes -> v2 emblem (big
 # teardrop abdomen, small head, thin close legs, scale eased);
 # shoulder blob too thick/distal -> thinner + proximal; forearm
 # stripe too steep -> slope halved; cartridges still white ->
 # darker; boot wavy double seam removed (reference plain boot);
 # wrist cuff barely visible -> widened; blue more teal, web
 # lines a touch stronger.
 12: dict(blue=(0.065, 0.200, 0.300), chest_scale=1.10,
         spider_v2=1, web_alpha=0.32, web_half=0.40,
         band=(205.0, 30.0), band_slope=50.0,
         fore_band=(425.0, 36.0), fore_slope=12.0,
         cart_silver=0.32, boot_band=0.0, boot_seam=0.15,
         cuff=(476.0, 544.0)),
 # iter13 (refinement vs image-9ee536a2, sheet iter12): chest spider
 # read as a beetle (legs merged into a wide abdomen) -> v3 emblem,
 # narrower abdomen/head, thin legs clearly separated from the body;
 # red torso too wide / blue sides thin strips -> bound narrowed,
 # mesh inset + black piping widened; inner-arm blue barely read ->
 # wider/stronger panel armpit->elbow; shoulder band a bicep patch
 # hidden by the deltoid cap -> moved outboard so it wraps the upper
 # arm; forearm band thick/straight -> thin diagonal (reference);
 # cartridges white piano keys -> wider cells, darker silver; thigh
 # panel seams faint/dashed -> bold solid dark seams (reference
 # angular thigh piping); red orange-scarlet -> crimson, blue royal
 # -> teal-steel (sampled reference chest/side/thigh).
 13: dict(red=(0.60, 0.070, 0.095), blue=(0.045, 0.190, 0.270),
         bound_mul=1.04, inset_w=42.0, pipe_w=11.0,
         spider_v3=1, chest_scale=0.98,
         inner_w=1.00, inner_arm=1.25,
         band=(232.0, 36.0), band_slope=55.0,
         fore_band=(438.0, 20.0), fore_slope=30.0,
         cart_cell=44.0, cart_silver=0.26, leg_seam=0.95),
 # iter14 (from iter13 sheet vs reference): shoulder band sat low as
 # a bicep wedge -> proximal + narrower; inner-arm blue bled onto
 # the front deltoid -> panel narrowed; torso web too sparse/graph-
 # like (4 verticals) -> denser, stronger; chest spider a touch
 # small at v3 shape -> scale up; cartridge clusters crept toward
 # the red centre point -> moved outboard; royal-blue mesh inset
 # strip clashed with the teal side panel -> teal-dark inset;
 # thigh seams slightly harsh -> eased.
 14: dict(red=(0.61, 0.065, 0.085), torso_web=44.0, mask_web=24.0,
         web_alpha=0.38, chest_scale=1.12,
         band=(220.0, 32.0), band_slope=48.0,
         inner_w=0.88, inner_arm=1.15,
         cart_dc=(104.0, 224.0), cart_cell=40.0,
         inset_col=(0.025, 0.110, 0.200), leg_seam=0.80),
 # iter15 (refinement vs image-9ee536a2, sheet iter14): red was pure
 # scarlet vs the reference crimson (sampled G/B ratios higher) and
 # blue too teal-saturated -> both desaturated toward steel/crimson;
 # red torso still rectangular with blue sides as thin strips ->
 # bound narrowed so the blue mesh side panel reads armpit->hip,
 # inset lightened toward the side blue, piping eased; chest spider
 # long-legged beetle -> v4 compact chunky abdomen, short thin legs
 # hugging it (reference emblem ~as wide as tall); webbing black
 # graph-paper -> denser but finer/greyer; inner-arm blue covered
 # half the arm circumference -> narrower panel; forearm band a
 # thin scratch + cuff barely read -> wider band, cuff extended;
 # cartridges small white ticks -> taller belt/housing, mid silver,
 # narrower cells; thigh piping stronger.
 15: dict(red=(0.575, 0.072, 0.112), blue=(0.072, 0.183, 0.283),
         bound_mul=0.93, inset_w=34.0, pipe_w=8.0,
         inset_col=(0.038, 0.148, 0.238),
         spider_v4=1, chest_scale=1.05,
         torso_web=38.0, mask_web=20.0, web_alpha=0.24, web_half=0.34,
         inner_w=0.64, inner_arm=1.0,
         fore_band=(434.0, 30.0), fore_slope=22.0, cuff=(464.0, 546.0),
         belt=(940.0, 998.0), cart_dc=(92.0, 232.0), cart_cell=34.0,
         cart_silver=0.38, leg_seam=1.0),
 # iter16 (from iter15 renders): blue sides/cartridges/spider now
 # read, but red still scarlet-saturated -> deeper crimson + grade
 # desaturated; red panel pinched hourglass -> bound back up a
 # touch; spider a touch small -> scale up; webbing still graph-
 # paper black -> softer; shoulder band still an inner-bicep patch
 # under the deltoid cap -> wedge moved outboard/wider so it wraps
 # the upper arm below the deltoid (front centre ax~253, lateral
 # ax~286, medial point retained, cf. iter9 overshoot/iter10);
 # cartridges white piano keys -> darker silver; forearm band
 # overshot thick -> eased; inner-arm blue still navy-heavy.
 16: dict(red=(0.540, 0.080, 0.118), grade_sat=0.94, grade_con=1.0,
         bound_mul=0.97, chest_scale=1.18, web_alpha=0.18,
         band=(228.0, 40.0), band_slope=58.0,
         cart_silver=0.30, fore_band=(434.0, 24.0), inner_arm=0.90),
 # iter17 (from iter16 renders): outboard band became a jagged
 # black blob on the outer bicep -- worse than iter15's patch.
 # Band back toward iter15, slightly wider/further out than iter14
 # (front centre ax~245); cartridges still white at the belt ->
 # darker silver. Colour/spider/web/bound wins from 15-16 kept.
 17: dict(band=(224.0, 36.0), band_slope=50.0, cart_silver=0.22),
 # iter18 (refinement vs image-9ee536a2, sheet iter17): suit read
 # dark navy/crimson vs the reference bright scarlet + teal-blue;
 # blue side inset a narrow dark strip and inner-arm blue barely
 # read vs the reference wide bright mesh side panel and large
 # inner-arm panel armpit->elbow; chest spider a beetle blob ->
 # v5 narrow abdomen, long thin separated legs; cartridges spilled
 # across the red front point -> clusters moved outboard; webbing
 # nearly invisible at full-body scale -> stronger.
 18: dict(red=(0.66, 0.075, 0.085), blue=(0.050, 0.240, 0.380),
         grade_sat=1.0, bound_mul=0.90, inset_w=46.0,
         inset_col=(0.040, 0.200, 0.330),
         inner_w=0.95, inner_arm=1.20,
         spider_v5=1, chest_scale=1.05, web_alpha=0.28,
         cart_dc=(118.0, 238.0)),
 # iter19 (from iter18 renders vs reference): colour/panels/spider
 # clearly closer, but red/blue overshot bright -> halfway back;
 # red chest a touch narrow -> bound up; torso web only ~4
 # verticals vs reference ~7 -> denser/finer; shoulder band still
 # a black bicep blob -> narrower; cartridges still grey ticks
 # wrapping to the front -> further outboard, wider cells, darker.
 19: dict(red=(0.62, 0.070, 0.090), blue=(0.045, 0.215, 0.345),
         inset_col=(0.035, 0.180, 0.300), bound_mul=0.94,
         torso_web=30.0, mask_web=17.0, web_alpha=0.24,
         band=(224.0, 28.0), band_slope=46.0,
         cart_dc=(132.0, 244.0), cart_cell=38.0, cart_silver=0.18,
         inner_w=0.88, chest_scale=1.0)}
FINAL = dict()  # filled from the last iteration once approved by eye
FINAL_ITER = 19


def _params(it):
    p = dict(BASE)
    for n in sorted(ITERS):
        if n <= it:
            p.update(ITERS[n])
    if it >= 99:
        for n in sorted(ITERS):
            if n <= FINAL_ITER:
                p.update(ITERS[n])
        p.update(FINAL)
    return p


# ---------------------------------------------------------------- helpers
def tone(xs, ys, seed=0.0):
    """Low-frequency tonal blotching so no panel is a flat fill."""
    return (np.sin(xs * .012 + seed + np.sin(ys * .0085 + seed) * 2.2)
            * np.sin(ys * .0105 - seed + np.sin(xs * .0065) * 1.8))


def weave(xs, ys):
    cross = np.sin(xs * 1.55) * np.sin(ys * 1.55)
    twill = np.sin((xs + ys) * 1.25) * .5 + np.sin((xs - ys) * 1.25) * .3
    return np.clip(cross * .65 + twill * .35, -1, 1)


def pebble(xs, ys, pitch=8.0):
    """Pebbled basketball-like cells: sharpened sin product = domes
    separated by grooves."""
    t = np.sin(xs * 2 * np.pi / pitch + np.sin(ys * .11) * .8) \
        * np.sin(ys * 2 * np.pi / pitch + np.sin(xs * .09) * .8)
    return np.sign(t) * np.abs(t) ** .55


def grain(xs, ys, seed=0.0):
    return (np.sin(xs * 5.3 + np.sin(ys * 3.9 + seed) * 2.0)
            * np.sin(ys * 4.8 + np.sin(xs * 3.4 - seed) * 2.0))


def gauss(xs, ys, cx, cy, sx, sy):
    return np.exp(-(((xs - cx) / sx) ** 2 + ((ys - cy) / sy) ** 2))


def shade(col, factor, mask):
    f = 1 - mask * (1 - factor)
    return col * f[..., None]


_FABRIC = None
def fabric_tile():
    """CC0 ambientCG Fabric085 normal+roughness tile embedded in
    src/player/suit-material.js (same extraction as v3-ffh.py)."""
    global _FABRIC
    if _FABRIC is None:
        src = open(os.path.join(ROOT, 'src/player/suit-material.js')).read()
        block = src.split('fabric:')[1].split('metal:')[0]
        data = ''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", block))
        img = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')
        _FABRIC = np.asarray(img, np.float32) / 255
    return _FABRIC


def fabric_detail(xs, ys, period_mm=70.0):
    """Real fabric micro-surface at the game's 70mm tile period.
    Returns (detail multiplier ~1, height offset)."""
    tile = fabric_tile()
    h, w = tile.shape[:2]
    iu = np.mod(xs * (w / period_mm), w).astype(int)
    iv = np.mod(ys * (h / period_mm), h).astype(int)
    t = tile[iv, iu]
    dev = np.abs(t[..., 0] - .5) + np.abs(t[..., 1] - .5)
    detail = 1 + .17 * (t[..., 3] - .5) + .10 * (dev - .22)
    return detail.astype(np.float32), ((t[..., 3] - .5) * .38).astype(np.float32)


def fabric(base, xs, ys, kind, p, seed=0.0):
    """Base cloth (colour, height, rough) for red / blue / inset / hw."""
    out = np.broadcast_to(np.array(base, np.float32), xs.shape + (3,)).copy()
    w, t, g = weave(xs, ys), tone(xs, ys, seed), grain(xs, ys, seed)
    detail, fhgt = fabric_detail(xs, ys)
    out *= detail[..., None]
    if kind == 'blue':                      # pebbled Stark blue
        pb = pebble(xs, ys)
        out *= (1 + .085 * pb * p['pebble'] + .07 * t + .03 * g
                + .012 * w)[..., None]
        crest = np.maximum(pb, 0)
        out[..., 1] += .004 * crest
        out[..., 2] += .007 * crest        # faint sheen, not electric
        hgt = .30 * pb * p['pebble'] + .05 * w + .05 * t + fhgt
        rgh = np.clip(.60 - .10 * pb + .05 * t, .30, .90)
    elif kind == 'inset':                   # black-blue mesh inset
        m = np.maximum(np.sin((xs + ys) * .9), np.sin((xs - ys) * .9))
        out *= (1 + .16 * m + .06 * t)[..., None]
        out[..., 2] += .012 * np.maximum(m, 0)
        hgt = .34 * m + fhgt
        rgh = np.clip(.72 - .08 * m, .45, .92)
    elif kind == 'hw':                      # black hardware / bands
        out *= (1 + .05 * w + .04 * t)[..., None]
        out += (.012 * np.maximum(w, 0))[..., None]
        hgt = np.full(xs.shape, .55, np.float32) + .03 * w + fhgt * .5
        rgh = np.clip(.34 - .05 * w, .18, .60)
    else:                                   # red suit cloth
        out *= (1 + .040 * w + .075 * t + .04 * g)[..., None]
        out[..., 0] += .013 * np.maximum(w, 0)
        hgt = .09 * w + .06 * g + .04 * t + fhgt
        rgh = np.clip(.50 - .08 * w + .04 * t, .26, .85)
    return out, hgt.astype(np.float32), rgh.astype(np.float32)


def web_dist(px, py, cx, cy, spacing, spokes=12, seed=0.0, sag=.16):
    """Distance (mm) to an irregular radial web: arcs sag toward the
    centre between uneven spokes, lines wobble. No perfect target."""
    qx0, qy0 = px - cx, (py - cy) * .88
    qx = qx0 + 5.0 * np.sin(qy0 * .017 + seed) + 2.5 * np.sin(qy0 * .045 - seed * 2)
    qy = qy0 + 5.0 * np.sin(qx0 * .015 - seed) + 2.5 * np.sin(qx0 * .041 + seed)
    r = np.hypot(qx, qy)
    ang = np.arctan2(qy, qx)
    phase = (.5 + ang / (2 * np.pi) * spokes
             + .18 * np.sin(ang * 2 + seed) + .10 * np.sin(ang * 5 - seed * 1.7))
    frac = phase % 1.0
    sag_amt = sag * spacing * np.sin(np.pi * frac) ** 1.5 * ss(0, spacing * 1.3, r)
    r_eff = (r + sag_amt + spacing * .18 * np.sin(r * .011 + seed * 2.1)
             + spacing * .09 * np.sin(ang * 3 - seed))
    ring_d = np.abs((r_eff / spacing) % 1 - .5) * spacing
    spoke_d = np.abs(frac - .5) * np.maximum(r, 40) * (2 * np.pi / spokes)
    return np.minimum(ring_d, spoke_d)


def grid_web_dist(u, v, su, sv, curve=7.0):
    """Distance to a limb-following web grid (rings + longitudinals),
    gently curved so it wraps anatomy instead of reading as graph paper."""
    uu = u + curve * np.sin(v / 150.0)
    vv = v + curve * .7 * np.cos(u / 170.0)
    du = np.abs((uu / su) % 1 - .5) * su
    dv = np.abs((vv / sv) % 1 - .5) * sv
    return np.minimum(du, dv)


def apply_web(col, hgt, rgh, dist, half, alpha, mask):
    """Thin printed black webbing: dark core, soft shadow groove beside
    it, faint lit lip of red cloth outside the groove."""
    core = ss(half + .55, half - .35, dist) * mask
    groove = ss(half + 1.7, half + .45, dist) * mask * (1 - core)
    lip = ss(half + 2.8, half + 1.4, dist) * ss(half, half + .9, dist) * mask
    col = col * (1 - groove[..., None] * .13)
    col = mix(col, col * 1.14 + np.array([.018, .004, .003], np.float32), lip * .30)
    col = mix(col, np.array([.045, .018, .022], np.float32), core * alpha)
    hgt = hgt - core * .20 - groove * .10 + lip * .05
    rgh = np.clip(rgh + core * .12, .15, .92)
    return col, hgt, rgh


def dash(along, period=16.0, duty=.58):
    ph = (along / period) % 1.0
    return ss(0.0, .10, ph) * ss(duty + .10, duty, ph)


def seam(col, hgt, rgh, dist, along, mask, thread, period=16.0,
         groove_w=2.0, strength=1.0, stitching=True):
    """Panel seam: shadow groove, lit lip, dashed stitching in groove."""
    ad = np.abs(dist)
    groove = ss(groove_w + 1.2, groove_w - .6, ad) * mask
    lip = ss(groove_w + 4.6, groove_w + 2.2, ad) \
        * ss(groove_w - .4, groove_w + 1.3, ad) * mask
    col = col * (1 - groove[..., None] * .38 * strength)
    col = mix(col, col * 1.32 + .016, lip * .40 * strength)
    hgt = hgt - groove * .48 * strength + lip * .15
    if stitching:
        st = ss(2.1, .9, ad) * dash(along, period) * mask
        col = mix(col, thread, st * .55)
        hgt = hgt + st * .18
    rgh = np.clip(rgh + groove * .08, .15, .92)
    return col, hgt, rgh


THREAD_BLUE = np.array([.20, .28, .42], np.float32)   # pale stitch on blue
THREAD_RED = np.array([.10, .05, .10], np.float32)    # dark stitch on red
THREAD_HW = np.array([.42, .46, .54], np.float32)     # stitch on hardware
BLACK = (0.020, 0.022, 0.030)
INSET = (0.030, 0.130, 0.285)
SILVER = np.array([.68, .72, .78], np.float32)


def grade(img, sat, contrast):
    lum = img @ np.array([.299, .587, .114], np.float32)
    img = lum[..., None] + (img - lum[..., None]) * sat
    img = (img - .5) * contrast + .5
    return np.clip(img, 0, 1).astype(np.float32)


def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)


def taper_d(px, py, ax, ay, bx, by, ra, rb):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (ra + (rb - ra) * t)


def stark_spider(px, py, cy, scale, compact=False, v2=False, v3=False,
                 v4=False, v5=False):
    """Homecoming emblem SDF (mm, scale=1 -> ~80mm tall, ~48 wide):
    compact oval abdomen pointed at the bottom, small round head
    above it, four thin near-vertical leg pairs hugging the body
    (reference: legs read as fine strokes beside the abdomen, not
    a splayed tarantula)."""
    x = np.abs(px) / scale
    y = (py - cy) / scale
    if v5:  # iter18: narrow hexagonal abdomen, small head, long thin
        # legs clearly separated from the body (reference emblem is
        # taller than wide, legs fine strokes reaching past abdomen)
        d = np.minimum((np.hypot(x / 10.5, (y + 1) / 13.5) - 1) * 10.5,
                       (np.hypot(x / 4.2, (y - 15) / 5.2) - 1) * 4.2)
        d = np.minimum(d, taper_d(x, y, 0, -7, 0, -24, 8.5, 1.2))
        d = np.minimum(d, taper_d(x, y, 0, 14, 0, 6, 3.6, 7.0))
        legs = [((3, 13), (15, 20), (18, 36), 1.0, .8, .4),
                ((6, 6), (18, 10), (21, 22), 1.0, .8, .4),
                ((7, -3), (19, -7), (21, -20), 1.0, .8, .4),
                ((5, -11), (16, -20), (18, -37), .95, .75, .4)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
        return d * scale
    if v4:  # iter15: chunky hexagonal abdomen, short legs hugging it;
        # reference emblem is ~55mm tall, legs fine strokes beside body
        d = np.minimum((np.hypot(x / 14.5, (y + 2) / 15.5) - 1) * 14.5,
                       (np.hypot(x / 5.0, (y - 15) / 6.0) - 1) * 5.0)
        d = np.minimum(d, taper_d(x, y, 0, -9, 0, -25, 11.5, 1.6))
        d = np.minimum(d, taper_d(x, y, 0, 14, 0, 5, 4.2, 9.5))
        legs = [((4, 13), (15, 18), (17, 27), 1.25, .95, .5),
                ((7, 6), (18, 8), (20, 16), 1.25, .95, .5),
                ((8, -3), (19, -6), (20, -15), 1.25, .95, .5),
                ((6, -11), (16, -18), (17, -27), 1.2, .9, .5)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
        return d * scale
    if v3:  # iter13: narrow abdomen, legs separated from the body
        d = np.minimum((np.hypot(x / 13.0, (y + 3) / 19) - 1) * 13.0,
                       (np.hypot(x / 5.5, (y - 19) / 6.5) - 1) * 5.5)
        d = np.minimum(d, taper_d(x, y, 0, -13, 0, -32, 10.5, 1.4))
        d = np.minimum(d, taper_d(x, y, 0, 18, 0, 7, 4.8, 9.0))
        legs = [((4, 17), (18, 24), (21, 35), 1.35, 1.0, .5),
                ((7, 8), (21, 12), (24, 22), 1.35, 1.0, .5),
                ((8, -3), (22, -7), (24, -19), 1.35, 1.0, .5),
                ((6, -13), (19, -23), (21, -36), 1.3, .95, .5)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
        return d * scale
    if v2:  # iter12: teardrop abdomen dominates, thin close legs
        d = np.minimum((np.hypot(x / 16.5, (y + 4) / 20) - 1) * 16.5,
                       (np.hypot(x / 6.5, (y - 18) / 7.5) - 1) * 6.5)
        d = np.minimum(d, taper_d(x, y, 0, -14, 0, -34, 13.0, 1.6))
        d = np.minimum(d, taper_d(x, y, 0, 17, 0, 6, 5.5, 11.0))
        legs = [((5, 16), (14, 22), (16, 31), 1.6, 1.2, .55),
                ((8, 7), (17, 10), (19, 18), 1.6, 1.2, .55),
                ((9, -3), (18, -7), (19, -16), 1.6, 1.2, .55),
                ((7, -13), (15, -22), (16, -33), 1.5, 1.1, .55)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
        return d * scale
    if compact:  # round-2: chunky oval abdomen dominates, short legs
        d = np.minimum((np.hypot(x / 15.0, (y + 6) / 19) - 1) * 15.0,
                       (np.hypot(x / 7.0, (y - 16) / 8.5) - 1) * 7.0)
        d = np.minimum(d, taper_d(x, y, 0, -16, 0, -32, 12.0, 1.8))
        d = np.minimum(d, taper_d(x, y, 0, 16, 0, 4, 6.0, 10.0))
        legs = [((6, 15), (17, 23), (20, 33), 2.4, 1.8, .8),
                ((9, 6), (20, 10), (23, 19), 2.4, 1.8, .8),
                ((10, -4), (21, -8), (23, -18), 2.4, 1.8, .8),
                ((8, -14), (18, -24), (19, -36), 2.3, 1.7, .8)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
        return d * scale
    d = np.minimum((np.hypot(x / 11.5, (y + 8) / 17) - 1) * 11.5,
                   (np.hypot(x / 6.5, (y - 15) / 8) - 1) * 6.5)
    d = np.minimum(d, taper_d(x, y, 0, -14, 0, -30, 9.5, 1.6))  # point
    d = np.minimum(d, taper_d(x, y, 0, 16, 0, 2, 5.5, 8.0))     # waist
    legs = [  # (root, elbow, tip, r_root, r_elbow, r_tip)
        ((5, 16), (16, 26), (19, 40), 2.6, 2.0, .9),    # up
        ((7, 8), (19, 14), (23, 26), 2.6, 2.0, .9),      # up/out
        ((8, -2), (20, -6), (23, -20), 2.6, 2.0, .9),    # out/down
        ((7, -12), (17, -24), (18, -40), 2.5, 1.9, .9)]  # down
    for (ax, ay), (ex, ey), (tx, ty), ra, re_, rt in legs:
        d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re_))
        d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re_, rt))
    return d * scale


# ---------------------------------------------------------------- painter
def paint(it=99):
    p = _params(it)
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), .52, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [r * S for r in rect]
        img[y:y+h, x:x+w] = col
        height[y:y+h, x:x+w] = hgt
        rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
        ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
        return xs, ys

    sh = p['shade']

    # ================= torso =================
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt, rgh = fabric(p['blue'], b, y, 'blue', p, seed=1.3)
    # Red front panel: wide over chest/shoulders, tapering to waist so
    # blue sides read from armpit to hip (reference construction).
    bound = np.interp(y, [830, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520],
                      [116, 122, 128, 132, 140, 154, 176, 200, 212]
                      ).astype(np.float32) * p['bound_mul']
    bottom = 966 + .52 * df   # red point over belt centre (reference)
    panel = ss(bound + 5, bound - 5, df) * ss(bottom - 7, bottom + 9, y)
    caps = ss(1308, 1362, y) * ss(470, 248, df) * ss(228, 358, db)
    # Red back yoke with a clean curved lower edge (seam added below).
    yoke_edge = 1396 - .16 * db
    yoke = ss(yoke_edge - 6, yoke_edge + 8, y) * ss(470, 360, db)
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt, rrgh = fabric(p['red'], b, y, 'red', p, seed=4.1)
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + rrgh * red_mask

    # Muscle / form shading baked under webbing (albedo + height).
    blue_m = 1 - red_mask
    f = (1 - .24 * sh * np.exp(-(db / 58) ** 2) * ss(940, 1050, y) * ss(1490, 1420, y)
         + .22 * sh * gauss(db, y, 104, 1328, 56, 96)      # shoulder blades
         + .15 * sh * gauss(db, y, 154, 1168, 64, 118)     # lats
         + .10 * sh * gauss(df, y, 196, 1180, 46, 150)     # side panel light
         - .12 * sh * ss(1045, 960, y) * ss(300, 160, db))  # lower back
    col = shade(col, np.clip(f, .58, 1.36), blue_m)
    hgt = hgt + blue_m * (.28 * gauss(db, y, 104, 1328, 56, 96)
                          - .32 * np.exp(-(db / 44) ** 2) * ss(960, 1080, y))
    f = (1 + .19 * sh * gauss(df, y, 84, 1352, 60, 72)     # pecs
         - .15 * sh * np.exp(-(df / 24) ** 2) * ss(1180, 1290, y)  # sternum
         - .10 * sh * ss(bound - 54, bound - 6, df)         # edge falloff
         - .09 * sh * ss(1272, 1222, y) * ss(1115, 1175, y))  # under-pec
    for ay in (1206, 1132, 1062):                            # abs
        f = f - .105 * sh * np.exp(-((y - ay) / 9) ** 2) * ss(112, 58, df) \
              + .08 * sh * np.exp(-((y - ay + 20) / 11) ** 2) * ss(112, 58, df)
        hgt = hgt - red_mask * .28 * np.exp(-((y - ay) / 8) ** 2) * ss(112, 58, df)
    col = shade(col, np.clip(f, .62, 1.34), red_mask)

    # Thin printed webbing on red: radial from chest spider (front) and
    # from upper back (yoke), sagging arcs, fading at the throat.
    if p['torso_grid']:  # reference: near-vertical lines + sagging arcs
        px_ = 172 * np.sin((b - front) / 185)
        uu = px_ * (1 + .16 * ss(1400, 1000, y)) + 4 * np.sin(y / 160.0)
        vv = y - .0022 * px_ ** 2 + 3 * np.cos(px_ / 120.0)
        du = np.abs((uu / p['torso_web']) % 1 - .5) * p['torso_web']
        sv_ = p['torso_web'] * 1.15
        dv = np.abs((vv / sv_) % 1 - .5) * sv_
        dist_f = np.minimum(du, dv)
    else:
        dist_f = web_dist(b, y, front, 1352, p['torso_web'], spokes=16, seed=2.0)
    dist_b = web_dist(b, y, back, 1408, p['torso_web'], spokes=16, seed=5.0)
    dist = np.where(df < db, dist_f, dist_b)
    web_m = red_mask * (1 - .75 * ss(1440, 1500, y) * ss(190, 110, df))
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                              p['web_alpha'], web_m)

    # Raised panel lines across blue back/sides (Stark panel construction).
    plu = np.abs(((b - back) / 94.0) % 1 - .5) * 94.0
    plv = np.abs((y / 118.0) % 1 - .5) * 118.0
    pline = ss(2.6, 1.1, np.minimum(plu, plv)) * blue_m * ss(430, 340, df)
    col = col * (1 - pline[..., None] * .13)
    hgt += pline * .20
    # Black-blue mesh side insets, ribcage -> hip, narrower than Q.
    inset = (ss(bound + 3, bound + 14, df)
             * ss(bound + p['inset_w'] + 14, bound + p['inset_w'] - 8, df)
             * ss(962, 1004, y) * ss(1352, 1308, y) * ss(424, 338, df))
    icol, ihgt, irgh = fabric(p['inset_col'], b, y, 'inset', p, seed=7.7)
    col = mix(col, icol, inset)
    hgt = hgt * (1 - inset) + ihgt * inset
    rgh = rgh * (1 - inset) + irgh * inset
    # Oblique striations in the inset.
    col = shade(col, 1 + .05 * np.sin((y + df * 1.4) * .055), inset)

    # Black piping along the red/blue boundary, armpit -> belt
    # (prominent trim in the reference), plus its lit edge.
    pipe = ss(p['pipe_w'], p['pipe_w'] - 3.5, np.abs(df - bound - 2)) * ss(958, 1010, y) \
        * ss(1368, 1318, y) * ss(430, 350, df)
    pcol, phgt, prgh = fabric(BLACK, b, y, 'hw', p, seed=11.1)
    col = mix(col, pcol, pipe)
    hgt += pipe * .55
    rgh = rgh * (1 - pipe) + prgh * pipe
    col = mix(col, SILVER, ss(1.8, .7, np.abs(df - bound - 9.5))
              * ss(958, 1010, y) * ss(1368, 1318, y) * .18)

    # Cartridge belt: narrow black band; silver cartridge clusters
    # only at the sides (reference), red panel point over the front.
    blo, bhi = p['belt']
    bcol, bhgt, brgh = fabric(BLACK, b, y, 'hw', p, seed=3.3)
    belt = ss(blo - 5, blo + 4, y) * ss(bhi + 5, bhi - 4, y)
    col = mix(col, bcol, belt * .92)
    hgt += belt * .55
    rgh = rgh * (1 - belt) + .36 * belt
    # Cartridge clusters at the hips: vertical silver cartridges with
    # dark-red caps, in a black housing, both sides front and back.
    for centre in (front, back):
        dc = np.abs(b - centre)
        housing = ss(blo - 20, blo - 12, y) * ss(bhi + 8, bhi, y) \
            * ss(p['cart_dc'][0], p['cart_dc'][0] + 12, dc) \
            * ss(p['cart_dc'][1], p['cart_dc'][1] - 12, dc)
        col = mix(col, np.array([.030, .032, .042], np.float32), housing)
        hgt += housing * .45
        cell_w = p['cart_cell']
        cell_ph = ((dc - 106) / cell_w) % 1.0
        cart = housing * ss(.04, .14, cell_ph) * ss(.96, .86, cell_ph) \
            * ss(blo - 14, blo - 7, y) * ss(bhi - 12, bhi - 18, y)
        sv = p['cart_silver']
        col = mix(col, np.array([sv, sv + .04, sv + .10], np.float32), cart * .92)
        col = shade(col, 1.25, cart * ss(.30, .12, np.abs(cell_ph - .38)))
        col = shade(col, .55, cart * ss(.18, .05, np.abs(cell_ph - .82)))
        hgt += cart * .5
        rgh = rgh * (1 - cart) + .30 * cart
        cap = housing * ss(.04, .14, cell_ph) * ss(.96, .86, cell_ph) \
            * ss(bhi - 18, bhi - 13, y) * ss(bhi - 2, bhi - 6, y)
        col = mix(col, np.array([.34, .075, .055], np.float32), cap * .95)
        divider = housing * ss(2.2, 1.0, np.abs(cell_ph - .5) * cell_w)
        col = mix(col, np.array([.008, .008, .012], np.float32), divider * .9)
    # Belt shadow cast on blue below.
    col = shade(col, .72, np.exp(-((y - blo + 26) / 18) ** 2) * ss(blo - 12, blo - 24, y))
    # Re-assert the red panel point over the belt centre front.
    point = ss(64, 40, df) * ss(958, 976, y) * ss(1012, 994, y)
    col = mix(col, rcol, point)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                              p['web_alpha'], point)

    # Seams: double-stitched red/blue boundary, inset edges, yoke edge,
    # back spine + scapula + lat panel seams, collar seam.
    torso_m = ss(940, 990, y) * ss(1505, 1455, y) * ss(440, 358, df)
    col, hgt, rgh = seam(col, hgt, rgh, df - bound - 11, y, torso_m, THREAD_BLUE)
    col, hgt, rgh = seam(col, hgt, rgh, df - bound + 11, y,
                         torso_m * ss(1405, 1352, y), THREAD_RED)
    col, hgt, rgh = seam(col, hgt, rgh, df - bound - p['inset_w'] - 10, y,
                         ss(965, 1015, y) * ss(1378, 1318, y) * ss(440, 358, df),
                         THREAD_BLUE, strength=.8)
    back_m = ss(320, 232, db)
    col, hgt, rgh = seam(col, hgt, rgh, y - yoke_edge + 10, b,
                         back_m * ss(255, 175, db), THREAD_RED, strength=.9)
    col, hgt, rgh = seam(col, hgt, rgh, y - yoke_edge - 12, b,
                         back_m * ss(255, 175, db), THREAD_BLUE, strength=.8)
    col, hgt, rgh = seam(col, hgt, rgh, db - 16, y,
                         back_m * ss(990, 1045, y) * ss(1380, 1330, y),
                         THREAD_BLUE, strength=.6)
    blade_d = np.hypot(db - 104, (y - 1328) * .82) - 92
    col, hgt, rgh = seam(col, hgt, rgh, blade_d,
                         np.arctan2(y - 1328, db - 104) * 92,
                         back_m * ss(1130, 1200, y) * ss(1420, 1370, y),
                         THREAD_BLUE, strength=.55)
    lat_d = (db - (176 - .10 * (y - 1150))) 
    col, hgt, rgh = seam(col, hgt, rgh, lat_d, y,
                         back_m * ss(1005, 1060, y) * ss(1330, 1275, y),
                         THREAD_BLUE, strength=.7)
    collar = y - (1458 - .15 * df)
    col, hgt, rgh = seam(col, hgt, rgh, collar, b,
                         ss(180, 118, df) * red_mask, THREAD_RED)
    col = shade(col, .78, ss(6, 30, collar) * ss(180, 118, df) * red_mask)
    # Under-pec panel seam on red.
    pec_d = y - (1268 - .0011 * df ** 2)
    col, hgt, rgh = seam(col, hgt, rgh, pec_d, b,
                         red_mask * ss(150, 105, df), THREAD_RED, strength=p['pec_seam'],
                         stitching=p['pec_seam'] > 0.05)

    # Emblems: small black chest spider (drone), larger red back spider.
    for centre, cy, scale, ecol, erough, elong in [
            (front, 1348, p['chest_scale'],
             np.array([.012, .013, .020], np.float32), .26, 1.0),
            (back, 1268, p['back_scale'],
             np.array([.56, .045, .055], np.float32), .36, 1.0)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        sd = stark_spider(plane_x * (1.0 if centre < 0 else .82),
                          (y - cy) * elong + cy, cy, scale,
                          compact=bool(p['spider_compact']) and centre < 0,
                          v2=bool(p['spider_v2']) and centre < 0,
                          v3=bool(p['spider_v3']) and centre < 0,
                          v4=bool(p['spider_v4']) and centre < 0,
                          v5=bool(p['spider_v5']) and centre < 0)
        side_m = ss(320, 220, np.abs(b - centre))
        if centre < 0:  # clear webbing under chest spider (tight halo)
            halo = ss(3.2, 1.0, sd) * side_m
            col = mix(col, np.array(p['red'], np.float32), halo * .55)
            hgt -= halo * .15
        gw = 3.2 if centre < 0 else 8.0   # chest: crisp, no fuzzy halo
        groove = ss(gw, gw * .35, sd) * ss(-1.0, 1.0, sd) * side_m
        col = col * (1 - groove[..., None] * (.22 if centre < 0 else .40))
        hgt -= groove * (.22 if centre < 0 else .42)
        a = ss(.45, -.45, sd) * side_m if centre < 0 else ss(.9, -.9, sd) * side_m
        col = mix(col, ecol, a)
        bevel = ss(-1.0, -5.5, sd) * ss(-14.0, -7.5, sd) * side_m
        col = mix(col, col * 1.5 + .035, bevel * (.16 if centre < 0 else .50))
        core = ss(-6.5, -15.0, sd) * side_m
        sheen = np.array([.10, .11, .15], np.float32) if centre < 0 \
            else np.array([.80, .10, .10], np.float32)
        col = mix(col, sheen, core * (.14 if centre < 0 else .42))
        hgt += ss(3.5, -3.5, sd) * side_m * 1.15
        rgh = rgh * (1 - a) + erough * a
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ================= legs =================
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        outer = 1.0 if side_i == 1 else -1.0   # +ang is outer on right leg
        u = ang * 62
        col, hgt, rgh = fabric(p['blue'], u, ly, 'blue', p, seed=2.2 + side_i)
        # Muscle shading: quad, hamstring, calf, knee, inner falloff.
        f = (1 + .30 * sh * gauss(ang, ly, 0, 792, .62, 148)
             + .10 * sh * np.exp(-(ang / .16) ** 2) * ss(565, 705, ly)
             + .16 * sh * gauss(ang, ly, 0, 468, .55, 92)          # calf front? shin
             - .15 * sh * np.exp(-((np.abs(ang) - np.pi) / .55) ** 2) * ss(615, 775, ly)
             - .14 * sh * np.exp(-((ly - 556) / 25) ** 2) * ss(1.15, .45, np.abs(ang))
             - .11 * sh * np.exp(-((ly - 934) / 30) ** 2) * ss(1.2, .4, np.abs(ang))
             + .11 * sh * gauss(np.abs(ang), ly, 1.57, 762, .34, 168)
             - .10 * sh * gauss(ang, ly, -outer * 1.57, 800, .40, 190))  # inner shade
        col = shade(col, np.clip(f, .60, 1.36), np.ones_like(ly))
        # Narrow black outer stripe panel, hip -> boot (Stark stripe).
        stripe = (ss(.30, .17, np.abs(ang - outer * 1.62))
                  * ss(952, 900, ly) * ss(438, 492, ly))
        scol, shgt, srgh = fabric(p['inset_col'], u, ly, 'inset', p, seed=6.1)
        col = mix(col, scol, stripe)
        hgt = hgt * (1 - stripe) + shgt * stripe
        rgh = rgh * (1 - stripe) + srgh * stripe

        # Taller red boot, pointed front top, dipped sides/back.
        ca = np.cos(ang)
        top = p['boot_top'] + 4 * np.sign(ca) * np.abs(ca) ** 1.4 \
            + 8 * np.cos(2 * ang)
        boot = ss(top + 7, top - 7, ly)
        bcol, bhgt, brgh = fabric(p['red'], u, ly, 'red', p, seed=5.0 + side_i)
        col = mix(col, bcol, boot)
        hgt = hgt * (1 - boot) + bhgt * boot
        rgh = rgh * (1 - boot) + brgh * boot
        dist = grid_web_dist(u + 17, ly + 9, 42, 46)
        col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                                  p['web_alpha'], boot)
        # Boot shading: shin ridge, ankle creases, heel falloff, cuff shadow.
        f = (1 + .17 * sh * np.exp(-(ang / .34) ** 2) * ss(185, 305, ly)
             - .19 * sh * np.exp(-((np.abs(ang) - np.pi) / .6) ** 2)
             - .10 * sh * np.exp(-((ly - 242) / 13) ** 2) * ss(1.0, .35, np.abs(ang))
             - .08 * sh * np.exp(-((ly - 276) / 12) ** 2) * ss(1.0, .35, np.abs(ang)))
        col = shade(col, np.clip(f, .62, 1.32), boot)
        col = shade(col, .70, np.exp(-((ly - top - 18) / 20) ** 2)
                    * ss(top - 4, top + 12, ly) * (1 - boot))
        # Black band at boot top (below-knee Stark band), segmented bevel.
        band = (ss(top - 2, top - 10, ly) * ss(top - p['boot_band'], top - p['boot_band'] + 8, ly)
                if p['boot_band'] > 3 else np.zeros_like(ly))
        kcol, khgt, krgh = fabric(BLACK, u, ly, 'hw', p, seed=8.8)
        col = mix(col, kcol, band)
        col = shade(col, 1.16, band * ss(6, 2, np.abs(ly - (top - 13))))
        col = shade(col, .70, band * ss(6, 2, np.abs(ly - (top - 29))))
        hgt += band * .85
        rgh = rgh * (1 - band) + krgh * band
        # Leg + boot seams.
        leg_m = (1 - boot) * ss(500, 560, ly)
        for a0 in (1.57, -1.57):
            col, hgt, rgh = seam(col, hgt, rgh, (ang - a0) * 62, ly,
                                 leg_m * ss(962, 902, ly), THREAD_BLUE, strength=.8)
        quad_a = .60 + .28 * ss(920, 610, ly)
        for sgn in (1, -1):
            col, hgt, rgh = seam(col, hgt, rgh, (np.abs(ang) - quad_a) * 62, ly,
                                 leg_m * ss(948, 880, ly), THREAD_BLUE,
                                 strength=p['leg_seam'],
                                 stitching=p['leg_seam'] < 0.6)
        col, hgt, rgh = seam(col, hgt, rgh, (np.abs(ang) - np.pi + .10) * 62, ly,
                             leg_m, THREAD_BLUE, strength=.65)
        col, hgt, rgh = seam(col, hgt, rgh, ly - (572 + 24 * np.cos(ang)), u,
                             ss(1.35, .8, np.abs(ang)) * (1 - boot),
                             THREAD_BLUE, strength=.15)
        for off in (52, 66):   # stitching below boot band
            col, hgt, rgh = seam(col, hgt, rgh, ly - top + off, u,
                                 boot, THREAD_RED,
                                 strength=.8 * p['boot_seam'],
                                 stitching=p['boot_seam'] > 0.3)
        col, hgt, rgh = seam(col, hgt, rgh, ly - 208, u, boot,
                             THREAD_RED, strength=.5)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ================= arms =================
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    v = az * 48
    col, hgt, rgh = fabric(p['red'], ax, v, 'red', p, seed=6.4)
    # Blue inner/under-arm panel (reference construction), shoulder->elbow,
    # tapering out over the forearm.
    d_under = np.abs(np.arctan2(np.sin(az + np.pi / 2), np.cos(az + np.pi / 2)))
    inner = (ss(p['inner_w'], p['inner_w'] - .32, d_under) * ss(205, 252, ax)
             * ss(408, 368, ax) * p['inner_arm'] * .80)
    icol, ihgt, irgh = fabric(p['blue'], ax, v, 'blue', p, seed=9.2)
    col = mix(col, icol, np.clip(inner, 0, 1))
    hgt = hgt * (1 - inner) + ihgt * inner
    rgh = rgh * (1 - inner) + irgh * inner
    # Muscle shading: deltoid/bicep/forearm top light, underside falloff,
    # elbow crease.
    f = (1 + .26 * sh * gauss(ax, az, 205, 1.30, 76, .85)
         + .18 * sh * gauss(ax, az, 322, 1.10, 92, .80)
         + .12 * sh * gauss(ax, az, 482, 1.00, 78, .75)
         - .16 * sh * gauss(ax, az, 330, -1.50, 112, .70)
         - .17 * sh * np.exp(-((ax - 404) / 16) ** 2) * ss(-.2, -1.2, az)
         - .09 * sh * ss(525, 580, ax))
    col = shade(col, np.clip(f, .62, 1.38), np.ones_like(ax))
    # Web grid on red arm (not on blue inner panel).
    dist = grid_web_dist(ax, v, 50, 50)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                              p['web_alpha'], 1 - np.clip(inner, 0, 1))
    kcol, khgt, krgh = fabric(BLACK, ax, v, 'hw', p, seed=4.4)
    # Wide diagonal black bands (reference): shoulder/upper-arm band
    # and a forearm band, both sloping so the top edge sits closer
    # to the shoulder than the underside edge.
    band_c, band_w = p['band']
    for is_shoulder, centre_ax, width, slope in [
            (True, band_c, band_w, p['band_slope']),
            (False, p['fore_band'][0], p['fore_band'][1], p['fore_slope'])]:
        if is_shoulder and p['band_wedge'] in (2, 3):
            # Chart-az wedge (see iter7 note): tip at az=-1.75.
            d_med = np.abs(np.arctan2(np.sin(az + 1.75), np.cos(az + 1.75)))
            if p['band_wedge'] == 3:
                c_ax = centre_ax + slope * np.minimum(d_med, 0.9) ** 2 / 0.9
                w_ax = width * (0.15 + 0.85 * ss(0.10, 0.90, d_med))
            else:
                c_ax = centre_ax + slope * np.minimum(d_med, 0.9)
                w_ax = width * (0.22 + 0.78 * ss(0.05, 0.55, d_med))
            band = ss(w_ax / 2 + 4, w_ax / 2 - 4, np.abs(ax - c_ax))
        elif is_shoulder and p['band_wedge']:
            # sin(az): -1 medial/underside, 0 front/back, +1 lateral/top.
            s_az = np.sin(az)
            c_ax = centre_ax + slope * s_az
            w_ax = width * (0.22 + 0.78 * ss(-0.85, 0.35, s_az))
            band = (ss(w_ax / 2 + 4, w_ax / 2 - 4, np.abs(ax - c_ax))
                    * ss(-1.0, -0.55, s_az))
        else:
            c_ax = centre_ax - slope * np.sin(az)
            w_ax = width
            band = ss(width / 2 + 4, width / 2 - 4, np.abs(ax - c_ax))
        col = mix(col, kcol, band)
        col = shade(col, 1.20, band * ss(6, 2, np.abs(ax - (c_ax - w_ax / 2 + 5))))
        col = shade(col, .66, band * ss(6, 2, np.abs(ax - (c_ax + w_ax / 2 - 5))))
        hgt += band * .9
        rgh = rgh * (1 - band) + krgh * band
    # Wide black wrist web-shooter cuff (reference): wraps the wrist,
    # raised shooter plate + silver nozzle on the underside, small
    # cartridge slots on the outer face.
    cuff = ss(p['cuff'][0], p['cuff'][0] + 8, ax) * ss(p['cuff'][1], p['cuff'][1] - 8, ax)
    col = mix(col, kcol, cuff)
    col = shade(col, 1.18, cuff * ss(6, 2, np.abs(ax - p['cuff'][0] - 9)))
    col = shade(col, .68, cuff * ss(6, 2, np.abs(ax - p['cuff'][1] + 9)))
    hgt += cuff * .95
    rgh = rgh * (1 - cuff) + .30 * cuff
    plate = ss(496, 504, ax) * ss(534, 526, ax) * ss(1.05, .72, d_under)
    col = mix(col, np.array([.055, .058, .072], np.float32), plate)
    hgt += plate * .45
    for sx in (506, 517, 528):
        slot = ss(3.4, 1.6, np.abs(ax - sx)) * ss(.40, .24, d_under)
        col = mix(col, np.array([.010, .011, .016], np.float32), slot * .9)
        hgt -= slot * .35
    nozzle = ss(10, 5, np.hypot(ax - 536, (az + np.pi / 2) * 48))
    col = mix(col, SILVER, nozzle)
    hgt += nozzle * .8
    rgh = rgh * (1 - nozzle) + .24 * nozzle
    # Cuff seam stitching.
    for d in (482, 546):
        col, hgt, rgh = seam(col, hgt, rgh, ax - d, v, np.ones_like(ax),
                             THREAD_HW, strength=.7)
    # Arm seams: deltoid cap arc, inner-panel edges, band/housing stitch.
    col, hgt, rgh = seam(col, hgt, rgh, ax - (196 + 24 * np.cos(az - 1.2)), v,
                         np.ones_like(ax), THREAD_RED, strength=.7)
    for sgn in (1, -1):
        edge_az = -np.pi / 2 + sgn * .95
        col, hgt, rgh = seam(col, hgt, rgh, (az - edge_az) * 48, ax,
                             ss(185, 240, ax) * ss(465, 415, ax),
                             THREAD_BLUE, strength=.7)
    if p['band_wedge'] not in (2, 3):
        for d in (band_c - band_w / 2 - 16, band_c + band_w / 2 + 22):
            col, hgt, rgh = seam(col, hgt, rgh, ax - d, v, np.ones_like(ax),
                                 THREAD_RED, strength=.30)
    col *= (.84 + .28 * np.cos(az) ** 2)[..., None]
    put((512, 400, 512, 400), col, hgt, rgh)

    # ================= boot foot =================
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt, rgh = fabric(p['red'], bx, bz, 'red', p, seed=8.3)
    dist = grid_web_dist(bx, bz, 48, 50)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                              p['web_alpha'], np.ones_like(bx))
    foot_d = np.abs(np.abs(bx) - 92)
    sole = ss(33, 45, foot_d)
    scol, shgt, srgh = fabric(BLACK, bx, bz, 'hw', p, seed=1.9)
    col = mix(col, scol, sole)
    hgt = hgt * (1 - sole) + (shgt - .4) * sole
    rgh = rgh * (1 - sole) + np.maximum(srgh, .66) * sole
    tread = ss(2.6, 1.2, np.abs((bz / 16.0) % 1 - .5) * 16.0) * sole
    col = col * (1 - tread[..., None] * .45)
    hgt -= tread * .5
    col, hgt, rgh = seam(col, hgt, rgh, foot_d - 32, bz, np.ones_like(bx),
                         THREAD_RED, strength=.9)
    toe_d = bz - (56 - .006 * foot_d ** 2)
    col = shade(col, .87, ss(4, 26, toe_d) * (1 - sole))
    col, hgt, rgh = seam(col, hgt, rgh, toe_d, bx, 1 - sole,
                         THREAD_RED, strength=.9)
    heel_d = bz + 60 - .006 * foot_d ** 2
    col = shade(col, .89, ss(-4, -26, heel_d) * (1 - sole))
    col, hgt, rgh = seam(col, hgt, rgh, heel_d, bx, 1 - sole,
                         THREAD_RED, strength=.85)
    col = shade(col, 1.15, gauss(bz, foot_d, 90, 0, 42, 30))
    col = shade(col, .84, gauss(bz, foot_d, -6, 30, 46, 16))
    col *= (.84 + .26 * ss(-140, 140, bz))[..., None]
    put((0, 800, 512, 224), col, hgt, rgh)

    # ================= gloves =================
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt, rgh = fabric(p['red'], gx, gy, 'red', p, seed=3.7)
    dist = grid_web_dist(gx, gy, 46, 48)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'],
                              p['web_alpha'], np.ones_like(gx))
    knuckle = ss(8, 2.5, np.abs(gx - 562))
    col *= 1 - knuckle[..., None] * .28
    hgt -= knuckle * .45
    for dy in (-72, -24, 24, 72):   # knuckle pads
        pad = gauss(gx, gy, 568, 980 + dy, 17, 20)
        col = shade(col, 1.14, pad)
        hgt += pad * .42
    # Black cuff band + stitching.
    cuff = ss(458, 446, gx)
    kcol, khgt, krgh = fabric(BLACK, gx, gy, 'hw', p, seed=5.5)
    col = mix(col, kcol, cuff)
    col = shade(col, 1.16, cuff * ss(6, 2, np.abs(gx - 452)))
    hgt += cuff * .85
    rgh = rgh * (1 - cuff) + krgh * cuff
    for off in (466, 482):
        col, hgt, rgh = seam(col, hgt, rgh, gx - off, gy, np.ones_like(gx),
                             THREAD_RED, strength=.85)
    panel_d = np.hypot(gx - 530, (gy - 980) * .78) - 56
    col, hgt, rgh = seam(col, hgt, rgh, panel_d,
                         np.arctan2(gy - 980, gx - 530) * 56,
                         ss(494, 514, gx), THREAD_RED, strength=.7)
    for fx in (594, 620, 644):       # finger segment creases
        col, hgt, rgh = seam(col, hgt, rgh, gx - fx, gy,
                             ss(150, 90, np.abs(gy - 980)), THREAD_RED,
                             strength=.8)
    for dy in (-48, 0, 48):          # seams between fingers
        col, hgt, rgh = seam(col, hgt, rgh, gy - 980 - dy, gx,
                             ss(568, 594, gx), THREAD_RED, strength=.75)
    col = shade(col, .87, ss(118, 144, np.abs(gy - 980)))
    nozzle = ss(10, 5, np.hypot(gx - 498, gy - 980))
    col = mix(col, SILVER, nozzle * .9)
    hgt += nozzle * .8
    rgh = rgh * (1 - nozzle) + .25 * nozzle
    put((512, 800, 256, 224), col, hgt, rgh)

    # ================= mask =================
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt, rgh = fabric(p['red'], plane_x, my, 'red', p, seed=2.9)
    f = (1 + .14 * sh * gauss(plane_x, my, 0, 1686, 46, 40)     # brow
         + .11 * sh * gauss(np.abs(plane_x), my, 44, 1594, 26, 42)  # cheeks
         - .16 * sh * ss(1566, 1506, my)                        # jaw/throat
         - .12 * sh * ss(58, 80, np.abs(plane_x))               # temples
         - .10 * sh * gauss(plane_x, my, 0, 1572, 20, 26))      # mouth/chin
    col = shade(col, np.clip(f, .66, 1.30), np.ones_like(mx))
    dist = web_dist(mx * .66, my, 0, 1628, p['mask_web'], spokes=14, seed=3.1)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, p['web_half'] * .92,
                              p['web_alpha'] * .92, np.ones_like(mx))
    col, hgt, rgh = seam(col, hgt, rgh, plane_x, my, ss(1660, 1710, my),
                         THREAD_RED, strength=.15)
    collar_y = 1489 + .08 * np.abs(plane_x)
    col, hgt, rgh = seam(col, hgt, rgh, my - collar_y, plane_x,
                         ss(88, 64, np.abs(plane_x)), THREAD_RED, strength=.28)
    col = shade(col, .77, ss(4, 26, collar_y - my) * ss(88, 64, np.abs(plane_x)))
    put((768, 800, 256, 224), col, hgt, rgh)

    img = grade(img, p['grade_sat'], p['grade_con'])
    height = np.clip(height, -1.2, 2.0).astype(np.float32)
    rough = np.clip(rough, .12, .92).astype(np.float32)
    return img, height, rough


def render(geom, atlas, prefix):
    """front/back/side/neck/chest via gentex harness + lens overlay
    (thick black mechanical frame, white fill; preview only)."""
    # Preview with the gated V3 shader grade (sat 1.08 / con 1.04,
    # pivot .14 as in layers.js method 30).
    lum = (atlas @ np.array([.299, .587, .114], np.float32))[..., None]
    preview = np.clip(lum + (atlas - lum) * 1.08, 0, 1)
    preview = np.clip(.14 + (preview - .14) * 1.04, 0, 1)
    small = np.asarray(Image.fromarray(
        (np.clip(preview, 0, 1) * 255).astype(np.uint8)
    ).resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    paths = G.render_views(geom, small, prefix)
    for view in ('front', 'neck', 'chest'):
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
        img[head & (sd < 7.5) & (sd >= -.5)] = [.016, .017, .024]
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    args = ap.parse_args()
    it = 99 if args.final else (args.iter or 1)
    tag = 'final' if args.final else f'iter{it}'
    atlas, height, rough = paint(it)
    assert atlas.shape == (2048, 2048, 3) and atlas.dtype == np.float32
    assert height.shape == (2048, 2048) and height.dtype == np.float32
    assert rough.shape == (2048, 2048) and rough.dtype == np.float32
    print(tag, 'atlas mean', atlas.reshape(-1, 3).mean(0).round(3),
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough', round(float(rough.min()), 2), round(float(rough.max()), 2))
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for pth in render(geom, atlas, f'v3-homecoming-{tag}-spidermiles'):
        print('render', pth)
    if args.final:
        outdir = os.path.join(ROOT, 'out/methods/v3')
        os.makedirs(outdir, exist_ok=True)
        prev = Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8))
        prev.resize((1024, 1024), Image.LANCZOS).save(
            os.path.join(outdir, 'homecomingv3-atlas.png'))
        print('atlas preview', os.path.join(outdir, 'homecomingv3-atlas.png'))


if __name__ == '__main__':
    main()

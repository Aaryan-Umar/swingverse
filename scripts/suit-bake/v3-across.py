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
import argparse, base64, importlib.util, io, os, re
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
# Iter params (tuned over render rounds; FINAL_ITER at the bottom).
BASE = dict(
    navy=(.062, .072, .128), navy2=(.098, .108, .168),
    navy3=(.030, .036, .072), web_col=(.42, .035, .065),
    red=(.74, .055, .095), red_hi=(.90, .125, .155),
    red_dk=(.44, .028, .055),
    web_alpha=.34, web_spacing=30., cap_web=.38,
    emblem_r=82., emblem_back_r=74., leg_w=.52, ring_w=2.3,
    cap_edge=258., wedge_apex=150.,
)
ITERS = {1: dict(BASE)}
# iter2: black still crushed navy in render light -> lift further;
# web grid too regular/bright (mask + leg targets) -> darker,
# wider spacing, lower alpha; emblem body a vertical thread ->
# widen; ring arcs still near-closed -> wider top/bottom gaps,
# thinner stroke; caps scarlet slabs -> deeper red, stronger
# black webbing over them.
ITERS[2] = dict(ITERS[1],
    navy=(.088, .098, .158), navy2=(.125, .135, .195),
    navy3=(.042, .048, .088), web_col=(.30, .028, .052),
    red=(.68, .048, .088), red_hi=(.84, .11, .14),
    web_alpha=.22, web_spacing=37., cap_web=.55,
    emblem_r=86., emblem_back_r=78., ring_w=1.9)
# iter3 polish: wedge apex sharpened/lowered toward the emblem
# (ref triangle points in-down), webbing lifted a touch (iter2
# torso lines nearly vanished), back emblem up toward the back
# reference's size.
ITERS[3] = dict(ITERS[2], web_alpha=.27,
    web_col=(.36, .032, .058), emblem_back_r=84.,
    wedge_apex=146.)
# Round 3 iter4 (vs sheet reference): V3 read grey-charcoal with
# dark mottled caps, a faint spindly emblem and near-navy hands.
# Reference is deep navy-black, solid bright spray-red caps/hands,
# a bold emblem nearly touching the wedge apexes, and a continuous
# bright lateral stripe. Deepen navy, brighten red, calm cap
# webbing, bolden spider/ring, widen stripes, redden gloves/sole.
ITERS[4] = dict(ITERS[3],
    navy=(.045, .055, .115), navy2=(.075, .085, .155),
    navy3=(.022, .028, .060), web_col=(.30, .026, .050),
    red=(.82, .060, .100), red_hi=(.98, .160, .180),
    red_dk=(.52, .030, .060),
    web_alpha=.20, web_spacing=40., cap_web=.28,
    emblem_r=90., emblem_back_r=88., leg_w=.68, ring_w=2.6,
    wedge_apex=138., torso_stripe=1.35, leg_stripe=1.30,
    arm_stripe=1.25, glove_start=468., sole_w=.115, sole_toe=.72)
# Round 3 iter5: iter4 front/chest/hands clearly closer, but back
# lacked the reference's red shoulder caps (wedge was front-only)
# and the lateral stripe doubled in side view (front+back copies
# 68mm from the seam). Add a back wedge, move stripe toward the
# seam so the pair merges at the silhouette, ease emblem boldness.
ITERS[5] = dict(ITERS[4], cap_web=.22, leg_w=.62, ring_w=2.4,
    back_wedge=1, stripe_shift=30.)
# Round 3 iter6: iter5 back wedge sat too low/small (caps still
# missing from behind) and stripe_shift=30 hid the front stripe.
# Raise/enlarge the back wedge over the traps, split the stripe
# shift, and close the emblem ring's top/bottom gaps toward the
# reference's near-complete spray circle.
ITERS[6] = dict(ITERS[5], stripe_shift=16., ring_gap=.55)
# Round 3 iter7: back caps still missing -- root cause is the arm
# chart, not the torso wedge: at back azimuth cap_edge (178) fell
# below cap_start (170..204 ramp), zeroing the cap behind the
# deltoid. Restore back-azimuth cap coverage only (front/side
# unchanged) so the red cap wraps the shoulder as in the reference.
ITERS[7] = dict(ITERS[6], cap_back=1)
# Round 4 iter8 (vs sheet references): spider/ring spindly and
# caps washed pink-streaky vs the reference's chunky solid spray
# emblem and solid caps; back emblem small vs the back reference
# (nearly touching the caps); leg webbing dashed red down the
# back of the legs; sole barely read. Bolder spider/ring, larger
# emblems, calmer paint mottling, deeper red, quieter leg web.
ITERS[8] = dict(ITERS[7],
    red=(.78, .045, .085), red_hi=(.92, .100, .130),
    cap_web=.12, emblem_r=94., emblem_back_r=96., leg_w=.88,
    ring_w=3.0, ring_gap=.38, wedge_apex=128.,
    leg_stripe=1.45, sole_w=.14, sole_toe=.55,
    paint_mott=.55, leg_web=.35, back_wedge_big=1)
# Round 4 iter9: iter8 front clearly closer, but the back wedge
# blobbed into the emblem, dashed red webbing still showed down
# the back legs/arms, and the torso stripe stayed thin/broken at
# the waist vs the reference's wide continuous lateral stripe.
# Ease spider/back emblem, pull the back apex out, quiet webbing
# globally, widen/shift stripes toward the front silhouette,
# calm the heel wedge.
ITERS[9] = dict(ITERS[8],
    red_hi=(.88, .090, .120), web_col=(.22, .020, .040),
    web_alpha=.13, emblem_back_r=92., leg_w=.78,
    torso_stripe=1.70, stripe_shift=6., leg_front=.18,
    back_apex=108., heel=.55)
# Round 4 iter10: wedge point still stopped short of the ring
# (reference point nearly touches it), back wedge overlapped the
# ring sides, dashed red seam bleed persisted at chart edges
# (atlas neighbours bleeding in mips/downscale, not webbing --
# web_alpha cut did not move it), heel still a red blob. Navy
# chart gutters, apex adjustments, smaller heel, wider sole.
ITERS[10] = dict(ITERS[9], wedge_apex=110., back_apex=124.,
    emblem_back_r=90., heel=.45, sole_w=.16, gutter=1)
# Round 4 iter11 (final): iter10 clearly closer than iter7
# (chunky emblem, solid caps, continuous lateral stripe), but
# the heel threshold shift expanded the heel wedge upward into a
# taller blob. Alpha-only heel calming; everything else iter10.
ITERS[11] = dict(ITERS[10], heel_alpha_only=1)
# Round 5 iter12 (vs sheet references): front wedge/caps spiked up
# to the neck and merged into the ring, the back emblem/caps sat
# small with a navy gap over it, the torso stripe doubled as two
# bands in side view and a wide panel from behind, the toe/heel
# read as red blobs, hands were solid red from behind, webbing was
# red-dashed yet invisible as texture, and dashed seam bleed still
# ran down the back legs. Lower both wedge tops, pull the front
# apex clear of the ring, grow the back emblem toward its caps,
# move the stripe toward the side seam and narrow it, fade the
# sole at the toe, start the glove red further out, make webbing
# dark-navy instead of red, widen the chart gutter.
ITERS[12] = dict(ITERS[11],
    navy=(.052, .062, .128), navy2=(.085, .095, .165),
    web_col=(.17, .020, .048), web_alpha=.17, leg_web=.50,
    emblem_r=91., emblem_back_r=97., leg_w=.72, ring_w=2.7,
    ring_gap=.45, wedge_apex=122., wedge_top=1408., back_top=1452.,
    back_apex=112., stripe_shift=20., torso_stripe=1.45,
    leg_stripe=1.35, arm_stripe=1.08, glove_start=492.,
    sole_w=.11, sole_toe=.85, heel=.30, gutter_w=8)
# Round 5 iter13: iter12 front/back clearly closer (neck spikes
# gone, caps separated from the ring, toe/hands fixed), but the
# torso stripe thinned and broke at the waist, the back emblem
# merged into the caps, a back-wedge patch peeked over one trap,
# the heel still blobbed, and the side mesh read as perforation
# dots. Split the stripe shift/width back, raise its top toward
# the armpit, ease the back emblem/apex, calm heel + mesh, run
# the leg stripe to the ankle.
ITERS[13] = dict(ITERS[12],
    emblem_back_r=94., leg_w=.75, back_top=1442., back_apex=120.,
    stripe_shift=14., torso_stripe=1.60, stripe_top=1406.,
    leg_end=118., heel_a=.35, sole_toe=.90, mesh=.55)
# Round 5 iter14 (rejected): pushing the torso stripe out to the
# side seam merged it into a single wide band in side view, but
# the front stripe thinned to an edge line and broke at the
# waist -- worse against the front reference than iter13.
ITERS[14] = dict(ITERS[13], stripe_shift=26., torso_stripe=1.85,
    back_apex=126., heel_a=.18)
# Round 5 final: iter13, clearly closer than iter11 (caps clear
# of neck/ring, back emblem up to the caps, continuous lateral
# stripe, navy toe/back-of-hand, dark webbing, calmer mesh).
# Round 6 iter15 (vs sheet references): front emblem chunkier and
# caps blotchier than the reference's finer spray spider and solid
# deltoid caps; wedge spikes still reach the ring; torso/leg/inner-
# arm stripes read thin from the front; back caps merge into a trap
# bar over the emblem; dashed webbing down the back legs, red toe
# spot and heel blob persist. Slim spider/ring, solidify caps, pull
# both apexes clear, lower the back wedge, widen stripes, quiet
# webbing/heel/toe.
ITERS[15] = dict(ITERS[13],
    web_alpha=.12, leg_web=.30, cap_web=.06, paint_mott=.30,
    emblem_r=88., emblem_back_r=90., leg_w=.62, ring_w=2.3,
    wedge_apex=132., wedge_top=1396., back_top=1428.,
    back_apex=132., torso_stripe=1.75, leg_stripe=1.50,
    arm_stripe=1.30, sole_toe=.97, heel_a=.20)
# Round 6 iter16: iter15 stripes/toe clearly closer, but the
# emblem shrank too far (reference spider fills its ring) and the
# lowered wedge opened a navy gap over the deltoid; side torso
# stripe still doubles, back-leg seam dashes and the heel sole
# blob persist. Split emblem/wedge back toward iter13, shift the
# stripe toward the seam at iter13 width, widen the chart gutter,
# thin the sole ring.
ITERS[16] = dict(ITERS[15],
    web_alpha=.10, leg_web=.22, cap_web=.04, paint_mott=.22,
    emblem_r=91., emblem_back_r=95., leg_w=.70, ring_w=2.55,
    wedge_apex=126., wedge_top=1418., back_top=1436.,
    back_apex=124., stripe_shift=20., torso_stripe=1.60,
    sole_w=.085, heel_a=.12, gutter_w=14)
# Round 6 iter17: iter16 caps/stripes/back clearly closer than
# iter13; remaining: heel sole still blobs from behind (sole ring,
# not the heel wedge), back-leg seam dashes (leg chart is clean --
# seam-triangle sampling; wider gutter is the only paint lever),
# front torso stripe still thin. Heel sole fade, gutter 24,
# torso stripe up a step.
ITERS[17] = dict(ITERS[16], torso_stripe=1.70, wedge_apex=130.,
    sole_heel=.65, gutter_w=24)
# Round 6 final: iter17, clearly closer than iter13 (solid caps,
# finer emblem clear of the wedge apexes, wider continuous torso/
# leg/inner-arm stripes, back emblem separated from the caps,
# clean toe). Heel blob and back-leg seam dashes remain.
# Round 7 iter18 (vs sheet references): side view showed the torso
# stripe doubled (front+back copies of the dmin stripe) where the
# reference has one wide lateral band; wedge apexes touched the
# ring, the spider body was a thin thread between chunky legs,
# drips ran long/even, the thumb stayed navy, and no red sole line
# read from the side. Single stripe centred on the side seam,
# apexes pulled clear, chunkier spider body + shorter drips,
# redder glove, stronger sole, cap extended down the deltoid.
ITERS[18] = dict(ITERS[17],
    navy=(.058, .068, .138), navy2=(.092, .102, .175),
    leg_w=.62, ring_gap=.62, body_w=1.45, drip_len=.55,
    wedge_apex=144., back_apex=138., back_top=1428.,
    seam_stripe=1, torso_stripe=1.55, arm_stripe=1.42,
    cap_edge=278., glove_start=468.,
    sole_w=.115, sole_toe=.55, sole_heel=.30)
# Round 7 iter19: iter18 side stripe single and hands/emblem body
# clearly closer, but the front torso stripe vanished to the
# silhouette edge and the toe blobbed red. Offset the seam stripe
# toward the front and widen it (back keeps the wider band's tail),
# restore the toe fade, run the leg stripe to the ankle, shrink
# the front emblem toward the reference, ease the spider body.
ITERS[19] = dict(ITERS[18],
    emblem_r=86., body_w=1.32, stripe_off=16., torso_stripe=1.80,
    leg_end=64., sole_w=.10, sole_toe=.82)
# Round 7 iter20: iter19 clearly closer than iter17 (single side
# stripe, full red hands, chunkier spider, apexes clear, shorter
# drips), but the front torso stripe still read as a broken edge
# line and the back wedge point poked into the back emblem.
# Offset/widen the stripe one more step, pull the back apex out,
# fade the toe sole further.
ITERS[20] = dict(ITERS[19], stripe_off=24., torso_stripe=1.90,
    back_apex=150., sole_toe=.90)
# Round 8 iter21 (vs sheet references): caps ran too far down the
# outer arm and blotched dark, the front torso stripe was still an
# edge line while the side band was a wide panel, both emblems sat
# small (back especially, caps clear of it), spider legs were stubby
# with short drips, red webbing dashed down the back legs/arms, and
# the toe/heel still spotted red. Asymmetric seam stripe (long front
# tail, short back tail, one side band), larger emblems, slimmer
# spider + longer drips, shorter/solid caps, near-navy webbing,
# leg stripe wider and rolled toward the front, bluer navy.
ITERS[21] = dict(ITERS[20],
    navy=(.065, .078, .165), navy2=(.100, .112, .195),
    web_col=(.10, .018, .055), web_alpha=.12, leg_web=.35,
    cap_web=.03, paint_mott=.12,
    emblem_r=92., emblem_back_r=103., leg_w=.55, body_w=1.15,
    ring_w=2.4, drip_len=.85,
    wedge_apex=136., wedge_apex_y=1322., wedge_top=1424.,
    back_apex=162., back_top=1456., cap_edge=252.,
    stripe_off=0., stripe_front=1.6, torso_stripe=1.55,
    leg_stripe=1.65, leg_front=.30, arm_stripe=1.35,
    sole_toe=.97, sole_heel=.50, heel_a=.10)
# Round 9 iter22: iter21 front/chest clearly closer (fuller ring,
# slimmer spider, wedge tips at the ring, inset torso stripe, wider
# front leg stripe, clean toe), but the shortened cap fragmented in
# side view, the back caps still sat clear of the larger back
# emblem, the spider body thinned to a thread, and the back-leg/arm
# red dashes were unchanged by darker webbing (seam-triangle UV
# interpolation across the chart, not paint). Split cap length back,
# grow/raise the back wedge+emblem, lengthen the stripe's front
# tail at narrower side width, restore some spider body, calm the
# heel further, and narrow the gutter (it was fading the seam-side
# torso stripe at the torso chart edge; dashes are not gutter bleed).
ITERS[22] = dict(ITERS[21],
    emblem_back_r=106., leg_w=.58, body_w=1.25,
    back_apex=150., back_top=1462., cap_edge=266.,
    stripe_front=1.85, torso_stripe=1.45,
    sole_heel=.75, heel_a=.05, gutter_w=10)
# Round 10 iter23: iter22 clearly closer than iter20 (inset front
# stripe both sides, solid caps, spider body restored, back emblem
# up to the caps, calmer heel; dashes unchanged at gutter 10,
# confirming seam-UV interpolation), but the raised back wedge
# spiked a red rectangle over the trap in side view. Lower it back
# a step and lengthen the cap slightly to close the side notch.
ITERS[23] = dict(ITERS[22], back_top=1448., cap_edge=272.)
# Round 10 final: iter23, clearly closer than iter20 (larger fuller
# emblems with slimmer spider + longer drips, wedge tips at the ring,
# solid shorter caps, asymmetric lateral stripe visible inset from
# the front and single from the side, wider front leg stripe, bluer
# navy, clean toe/calm heel). Back-leg/arm seam dashes remain
# (seam-triangle UV interpolation, not paint).
FINAL_ITER = 23
P = dict(BASE)  # active params, set by paint()/render()
NAVY = NAVY2 = NAVY3 = SLATE = RED = RED_HI = RED_DK = None
DARK   = np.array([.012, .014, .030], np.float32)
FRAME  = np.array([.92, .16, .26], np.float32)      # pink-red lens rim

def _palette():
    global NAVY, NAVY2, NAVY3, SLATE, RED, RED_HI, RED_DK
    NAVY = np.array(P['navy'], np.float32)
    NAVY2 = np.array(P['navy2'], np.float32)
    NAVY3 = np.array(P['navy3'], np.float32)
    SLATE = np.array(P['web_col'], np.float32)      # red web lines
    RED = np.array(P['red'], np.float32)
    RED_HI = np.array(P['red_hi'], np.float32)
    RED_DK = np.array(P['red_dk'], np.float32)
_palette()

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

def radial_web_fine(px, py, cx, cy, spacing, spokes=18, width=.95):
    """Fine irregular webbing (v3-ffh): warped ring/spoke field so
    lines read hand-sprayed, not a printed grid."""
    qx = (px - cx) + 2.3 * np.sin((py - cy) * .021 + 1.3) \
        + 1.3 * np.sin((py - cy) * .047 + (px - cx) * .008)
    qy = (py - cy) * .86 + 2.0 * np.sin((px - cx) * .019 + .6)
    r = np.hypot(qx, qy)
    rings = np.abs((r / spacing) % 1 - .5) * spacing
    ang = np.arctan2(qy, qx)
    spoke = np.abs((ang / (2 * np.pi) * spokes) % 1 - .5) \
        * np.maximum(r, 34) * (2 * np.pi / spokes)
    return ss(width, width * .32, np.minimum(rings, spoke))

def grade(img, sat=1.02, contrast=1.02, pivot=.14):
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    return np.clip(img, 0, 1)

def grid(w, h, x0, x1, y0, y1):
    xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
    ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
    return xs, ys

def noise(shape, cells, seed):
    rng = np.random.default_rng(seed)
    small = (rng.random((cells, cells)) * 255).astype(np.uint8)
    img = Image.fromarray(small).resize((shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255

def cloth(base, xs, ys, seed=1, web=None, web_col=None, web_alpha=.20,
          mesh_mask=None, rough=.60):
    """Fabric: weave + mottling, optional subtle web / mesh texture."""
    h, w = xs.shape
    if web_col is None: web_col = SLATE
    mott = .90 + .20 * noise((h, w), 26, seed)
    weave = 1 + .040 * np.sin(xs * 2.6) * np.sin(ys * 2.6) \
              + .024 * np.sin(ys * .5 + np.sin(xs * .04) * 2)
    col = np.broadcast_to(base, (h, w, 3)).copy() * (weave * mott)[..., None]
    detail, fhgt = fabric_detail(xs, ys)
    col *= detail[..., None]
    hgt = (noise((h, w), 110, seed + 7) - .5) * .08 + fhgt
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
    pm = P.get('paint_mott', 1.0)
    paint = mix(np.broadcast_to(RED_DK, (h, w, 3)).copy(),
                np.broadcast_to(RED_HI, (h, w, 3)).copy(),
                np.clip(.65 + (mott - .5) * .70 * pm, 0, 1))
    paint = mix(paint, RED, np.full((h, w), .50, np.float32))
    # Spray feel: fine speckle holes + edge erosion, stronger where
    # the mask is partial (edges) so fills stop reading as vector
    # shapes; interior keeps only a light grain.
    fleck = ss(.72, .96, noise((h, w), 300, seed + 11)) * pm
    mask = np.clip(mask * (1 - .16 * fleck)
                   - fleck * .30 * mask * (1 - mask) * 4 * .25, 0, 1)
    col = mix(col, paint, mask * .97)
    if web is not None:
        col = mix(col, DARK, web * mask * P['cap_web'])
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
    lw = P['leg_w']  # V3: spindly reference legs, not V2's chunky ones
    bw = P.get('body_w', 1.0)
    # Abdomen (pointed teardrop) + cephalothorax + head, all slimmed.
    d = (np.hypot(x / (16 * bw), (y + 4) / 24) - 1) * 16
    d = np.minimum(d, _taper_d(qx, y, 0, -14, 0, -44, 8 * bw, .8))
    d = np.minimum(d, (np.hypot(x / (17 * bw), (y - 20) / 16) - 1) * 17)
    d = np.minimum(d, (np.hypot(x / (8 * bw), (y - 40) / 11) - 1) * 8)
    # Side spikes on the body, spray-star silhouette.
    d = np.minimum(d, _taper_d(qx, y, 10, 14, 30, 6, 4.5 * lw + 1, .8))
    d = np.minimum(d, _taper_d(qx, y, 9, -10, 27, -22, 4.2 * lw + 1, .8))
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
            d = np.minimum(d, _taper_d(qx, y, ax, ay, bx, by,
                                       wa * lw + .6, wb * lw + .3))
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
    # Reference ring = two side arcs, open at top and bottom.
    rg = P.get('ring_gap', 1.0)
    for ga, gw in [(np.pi / 2, .52 * rg), (-np.pi / 2, .46 * rg),
                   (2.45, .07), (.62, .06), (-2.15, .08), (-.55, .05)]:
        da = np.abs((ang - ga + np.pi) % (2 * np.pi) - np.pi)
        gaps = np.maximum(gaps, ss(gw, gw * .35, da))
    fleck = ss(.86, .96, noise((h, w), 240, seed + 2))
    circle = ss(P['ring_w'] + 1.2, P['ring_w'] * .45, np.abs(circ_d)) * (1 - gaps * .96) * (1 - fleck * .45)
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
    for dx, dy, length, wid in [(dx_, dy_, ln_ * P.get('drip_len', 1.0), wd_) for dx_, dy_, ln_, wd_ in [(2, -radius + 4, 30, 1.7),
                                (-22 * sc, -97 * sc, 22, 1.3),
                                (25 * sc, -96 * sc, 27, 1.3),
                                (-40 * sc, -102 * sc, 17, 1.1),
                                (40 * sc, -102 * sc, 23, 1.1)]]:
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
def paint(params=None):
    global P
    P = dict(params) if params else dict(ITERS[FINAL_ITER])
    _palette()
    img = np.zeros((1024 * S, 1024 * S, 3), np.float32)
    height = np.zeros((1024 * S, 1024 * S), np.float32)
    rough = np.full((1024 * S, 1024 * S), .60, np.float32)

    def put(rect, col, hgt, rgh):
        if P.get('gutter'):
            # Navy gutter at chart borders so neighbouring charts'
            # red cannot bleed across seams in mips/downscales.
            g = P.get('gutter_w', 5)
            fade = np.ones(col.shape[:2], np.float32)
            ramp = np.linspace(0, 1, g, dtype=np.float32)
            fade[:g] = np.minimum(fade[:g], ramp[:, None])
            fade[-g:] = np.minimum(fade[-g:], ramp[::-1][:, None])
            fade[:, :g] = np.minimum(fade[:, :g], ramp[None, :])
            fade[:, -g:] = np.minimum(fade[:, -g:], ramp[::-1][None, :])
            col = mix(np.broadcast_to(NAVY, col.shape).copy(), col, fade)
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
        radial_web_fine(172 * np.sin((b - front) / 185), y, 0, 1352, P['web_spacing']) * ss(340, 250, df),
        radial_web_fine(172 * np.sin((b - back) / 185), y, 0, 1330, P['web_spacing']) * ss(340, 250, db))
    col, hgt, rgh = cloth(NAVY, b, y, seed=11, web=web, web_alpha=P['web_alpha'],
                          mesh_mask=mesh_mask * P.get('mesh', 1.))
    # Abdomen panel: lighter slate-navy, chevron point at the waist.
    abd = ss(112, 96, df) * ss(1268, 1236, y) * ss(952 + .55 * df, 986 + .55 * df, y)
    col = mix(col, NAVY2, abd * .50)
    col, hgt = seam(col, hgt, df - 104, .35)
    col, hgt = seam(col, hgt, y - (968 + .55 * df) + 90 * ss(120, 160, df), .35)
    # Chest yoke seam under the collarbone, very subtle.
    col, hgt = seam(col, hgt, y - (1446 - .0006 * dmin ** 2), .28)
    # Lateral red stripe: pointed under the armpit, down to the hip,
    # hugging the side seam so it reads at the silhouette edge.
    if P.get('seam_stripe'):
        # One band centred on each side seam (b=0, +-581) instead of
        # front+back copies that doubled in side view; half shows
        # from front/back, the full width from the side.
        off = P.get('stripe_off', 0.)
        d_side = np.minimum(np.abs(b + off),
                            np.minimum(np.abs(b - (581 + off)),
                                       np.abs(b - (-581 + off))))
        stripe_w = (9 + 13 * ss(1360, 1240, y)) * P.get('torso_stripe', 1.0) \
            * ss(1410, 1345, y)
        if P.get('stripe_front'):
            # Signed offset from the nearest side seam, positive
            # toward the front: the band reaches further around the
            # front (visible inset stripe in the reference) than the
            # back, while staying one band in side view.
            cand = np.stack([-b - off, b + 581 - off, b - 581 - off])
            fwd = cand[np.argmin(np.abs(cand), axis=0),
                       np.arange(b.shape[0])[:, None],
                       np.arange(b.shape[1])[None, :]]
            front_w = stripe_w * P['stripe_front']
            back_w = stripe_w * .8
            stripe = ss(-back_w - 2.5, -back_w + 2.5, fwd) \
                   * ss(front_w + 2.5, np.maximum(front_w - 2.5, .1), fwd) \
                   * ss(852, 900, y) * ss(P.get('stripe_top', 1406.), 1345, y)
        else:
            stripe = ss(stripe_w + 2.5, np.maximum(stripe_w - 2.5, .1), d_side) \
                   * ss(852, 900, y) * ss(P.get('stripe_top', 1406.), 1345, y)
    else:
        stripe_c = 222 + P.get('stripe_shift', 0.) + 10 * ss(1330, 1080, y) - 2 * ss(1000, 880, y)
        stripe_w = (6 + 10 * ss(1360, 1240, y)) * P.get('torso_stripe', 1.0)
        stripe = ss(stripe_w + 2.5, stripe_w - 2.5, np.abs(dmin - stripe_c)) \
               * ss(852, 900, y) * ss(P.get('stripe_top', 1396.), 1330, y)
    col, hgt, rgh = red_paint(col, hgt, rgh, stripe, seed=13)
    # Shoulder-cap wedge on the torso: sharp triangular point aimed
    # in at the emblem (apex just clear of the circle), widening over
    # the deltoid junction (arm chart completes the cap). Two convex
    # pieces: the pointed triangle + the outer shoulder block.
    wtop = P.get('wedge_top', 1428.)
    wedge = np.maximum(
        poly_mask(df, y, [(P['wedge_apex'], P.get('wedge_apex_y', 1298)),
                          (248, wtop), (302, 1352)], soft=2.2),
        poly_mask(df, y, [(248, wtop), (302, wtop + 8), (302, 1352)], soft=2.2))
    col, hgt, rgh = red_paint(col, hgt, rgh, wedge, seed=15, web=web)
    if P.get('back_wedge'):
        # Back caps (reference back): same triangular wedge mirrored
        # to the back centre, apex clear of the back emblem.
        apex = P.get('back_apex', 92 if P.get('back_wedge_big') else 105)
        top = P.get('back_top', 1482 if P.get('back_wedge_big') else 1468)
        bwedge = np.maximum(
            poly_mask(db, y, [(apex, 1352), (212, top), (302, 1396)],
                      soft=2.2),
            poly_mask(db, y, [(212, top), (302, top), (302, 1396)],
                      soft=2.2))
        col, hgt, rgh = red_paint(col, hgt, rgh, bwedge, seed=17, web=web)
    # Collar: navy ribbed band, no red piping (reference neck is navy).
    collar = ss(1468, 1488, y)
    rib = .5 + .5 * np.sin(b * 1.9)
    col = mix(col, NAVY3, collar * .8)
    hgt += collar * (rib - .5) * .4
    # Spray emblems: chest large; back same motif at 0.86x. Drawn in
    # anatomical x (chart-distortion corrected) so the ring is round
    # on the body, not pointed/heart-shaped.
    for centre, cy, radius, seed, is_front in [(front, 1342, P['emblem_r'], 21, True),
                                               (back, 1338, P['emblem_back_r'], 31, False)]:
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
        web = radial_web_fine(lx, ly, 0, 700, P['web_spacing'] + 4) * .8
        col, hgt, rgh = cloth(NAVY, lx, ly, seed=41 + side_i, web=web,
                              web_alpha=P['web_alpha'] * P.get('leg_web', .8),
                              mesh_mask=mesh_mask * P.get('mesh', 1.))
        col *= (.86 + .24 * np.cos(ang) ** 2)[..., None]
        outer = (-np.pi / 2 + .32 + P.get('leg_front', 0.)) if side_i == 0 \
            else (np.pi / 2 - .32 - P.get('leg_front', 0.))
        sw = (.108 + .018 * ss(980, 760, ly) - .032 * ss(340, 200, ly)) * P.get('leg_stripe', 1.0)
        stripe = ss(sw + .035, sw - .035, np.abs(ang - outer)) \
               * ss(968, 918, ly) * ss(P.get('leg_end', 136.), P.get('leg_end', 136.) + 54, ly)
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
    web = radial_web_fine(ax, az * 48, 300, 0, P['web_spacing'])
    mesh_mask = ss(-.5, -1.05, az) * ss(-2.45, -1.95, az) * ss(560, 470, ax)
    col, hgt, rgh = cloth(NAVY, ax, az * 48, seed=51, web=web,
                          web_alpha=P['web_alpha'] * .9, mesh_mask=mesh_mask * P.get('mesh', 1.))
    col *= (.86 + .24 * np.cos(az) ** 2)[..., None]
    # Deltoid cap: covers top/front/back of the shoulder, lower edge
    # sweeping down the outer arm; underside stays navy.
    cap_edge = P['cap_edge'] - 80 * ss(.9, 2.2, np.abs(az - np.pi / 2))
    cap_start = 140 + 55 * ss(-.2, 1.57, az) - 25 * ss(1.57, 3.14, az)
    if P.get('cap_back'):
        backness = ss(2.1, 3.0, np.abs(az))
        cap_edge = cap_edge + 62 * backness
        cap_start = cap_start - 48 * backness
    d_under = np.abs((az + np.pi / 2 + np.pi) % (2 * np.pi) - np.pi)
    cap = ss(cap_edge + 7, cap_edge - 7, ax) * ss(.55, 1.05, d_under)
    cap = np.clip(cap, 0, 1) * ss(cap_start, cap_start + 34, ax)
    col, hgt, rgh = red_paint(col, hgt, rgh, cap, seed=53, web=web)
    # Inner-arm stripe: from below the cap to the wrist, widening.
    under_w = (.16 + .27 * ss(280, 560, ax)) * P.get('arm_stripe', 1.0)
    under = ss(under_w + .05, under_w - .05, np.abs(az + 1.32)) \
          * ss(206, 262, ax) * ss(648, 612, ax)
    col, hgt, rgh = red_paint(col, hgt, rgh, under, seed=55, web=web)
    # Elbow seam, faint; plain navy wrist (no shooter band in ref).
    col, hgt = seam(col, hgt, ax - 398, .28)
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---- boot foot: x -210..210, z 180..-180 (top view). Navy sock
    #      foot, red sole perimeter + heel wedge. No toe cap/laces.
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    web = radial_web_fine(bx, bz, 0, 0, P['web_spacing'] + 6) * .7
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
        sole = np.maximum(sole, ss(P.get('sole_w', .088), .034, np.abs(r - .99)) * near
                          * (1 - P.get('sole_toe', .92) * toe_front)
                          * (1 - P.get('sole_heel', 0.) * ss(-70, -105, bz)))
        # Heel wedge: red at the back of the sole, inside the outline.
        hv = P.get('heel', 1.0)
        shift = 0 if P.get('heel_alpha_only') else 38 * (1 - hv)
        heel = ss(-90 + shift, -122 + shift, bz) \
            * ss(44, 24, np.abs(dx)) * near * P.get('heel_a', .55 + .45 * hv)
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
    web = radial_web_fine(gx, gy, 545, 980, 26)
    col, hgt, rgh = cloth(NAVY, gx, gy, seed=71, web=web, web_alpha=.15)
    gs = P.get('glove_start', 506.)
    fing = ss(gs, gs + 34, gx + 12 * np.sin((gy - 980) / 55.0))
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
    web = radial_web_fine(plane_x, my, 0, 1628, 24)
    col, hgt, rgh = cloth(NAVY, plane_x, my, seed=81, web=web,
                          web_alpha=P['web_alpha'] * .7, mesh_mask=mesh_mask * P.get('mesh', 1.))
    col, hgt = seam(col, hgt, mx, .22)
    collar = ss(1530, 1510, my)
    col = mix(col, NAVY3, collar * .75)
    hgt += collar * ((.5 + .5 * np.sin(mx * 1.9)) - .5) * .4
    put((768, 800, 256, 224), col, hgt, rgh)

    img = grade(img, sat=1.02, contrast=1.02)  # shader gate adds 1.08/1.04
    return (img.astype(np.float32), height.astype(np.float32),
            rough.astype(np.float32))

def render(geom, atlas, prefix):
    """Preview renders via method-gentex (ffh_uv) + pink-red lens rims
    overlaid where the shader frame sits."""
    preview = grade(atlas, sat=1.08, contrast=1.04)  # layers.js gate
    small = np.asarray(Image.fromarray(
        (np.clip(preview, 0, 1) * 255).astype(np.uint8)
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
        img[head & (sd < 5.5) & (sd >= -.5)] = FRAME
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--render', action='store_true')
    ap.add_argument('--save-atlas', action='store_true')
    args = ap.parse_args()
    n = FINAL_ITER if (args.final or args.iter is None) else args.iter
    atlas, height, rough = paint(ITERS[n])
    print(f'iter{n} atlas', atlas.shape, 'mean',
          atlas.reshape(-1, 3).mean(0).round(3),
          'height', round(float(height.min()), 2),
          round(float(height.max()), 2),
          'rough', round(float(rough.mean()), 3))
    if args.save_atlas or args.final:
        out = os.path.join(ROOT, 'out/methods/v3')
        os.makedirs(out, exist_ok=True)
        path = os.path.join(out, 'acrossv3-atlas.png')
        Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(path)
        print('wrote', path, os.path.getsize(path))
    if args.render:
        d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
        geom = {k: d[k] for k in d.files}
        prefix = 'v3-across-final-spidermiles' if args.final \
            else f'v3-across-iter{n}-spidermiles'
        for pth in render(geom, atlas, prefix):
            print('render', pth)

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""V3 Far From Home suit painter (FFH only, Dev proof beside V2).

  python3 scripts/suit-bake/v3-ffh.py --iter N [--render]
  python3 scripts/suit-bake/v3-ffh.py --final [--render]

paint() -> (atlas, height, rough) float32 numpy:
  atlas 2048x2048x3, height/rough 2048x2048, anatomical chart layout
  identical to method-q-suits.paint / detail-*.py (1024 layout x2):
  torso (0,0,2048,800), legs (0,800,512,800)+(512,800,512,800),
  arms (1024,800,1024,800), boot foot (0,1600,1024,448),
  glove (1024,1600,512,448), mask (1536,1600,512,448).
  Chart coordinates follow method-gentex.ffh_uv (torso bArc -581..581
  front -290/back +291, y 1520..830; arm |x| 130..650, az pi..-pi;
  leg angle/y 980..120; glove |x| 430..660 y 1120..840;
  boot x -210..210 z 180..-180; mask headArc -283..283 y 1760..1480).

Reference: Nathan's FFH turnaround (image.jpeg) + front view
(image-8c26748f.jpeg), measured visually, no copied textures.
Forked from v2-ffh.py (FINAL_ITER=12). V3 changes vs V2: deep
desaturated crimson + lifted charcoal (atlas grade nearly removed;
the V3 shader gate applies only sat 1.08 / contrast 1.04 instead of
the V2 double grade sat 1.22 / contrast 1.10, and render() previews
that gated grade), finer lower-contrast irregular webbing (torso
spacing 46->32mm, mask 27->22mm, thinner cords), back spider redrawn
tall/narrow with thin angular legs (style 8) instead of the fat
white beetle, larger/thicker chest spider, narrower red torso panel
(wider black side panels), thicker belt + larger hip pouches, bolder
diagonal forearm stripes + outer forearm line, rib pinstripe
contrast halved at finer pitch, sine weave replaced by the real CC0
ambientCG Fabric085 tile already in src/player/suit-material.js
(tiled at the game's 70mm period, panel-masked inside the cloth
functions), stronger baked muscle AO, stitch/scratch smudges cut.
render() overlays the proposed V3 lens (smaller slanted teardrop,
thick tapering frame, convex gloss) instead of the V2 hexagon.
Silhouette (thin neck / narrow shoulders) is Q geometry, unchanged.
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
ss, mix = G.ss, G.mix

# V2 final (iter12) parameter values, kept as the fork point.
BASE = dict(
    red=(.58, .025, .035), red_dark=(.45, .020, .028),
    black=(.074, .074, .082), black2=(.115, .115, .125),
    panel_w=1.10, panel_bottom=978., belt_y=1018., belt_h=17.,
    arm_cap=258., cap_top=54., band_ax=392., band_w=6.2,
    chest_scale=.385, chest_cy=1354., back_scale=1.50, back_cy=1208.,
    web_alpha=.21, web_spacing=46., mask_web=.20, rib=.10,
    stitch=.22, boot_top=402., finger_x=500., arm_finger_x=536.,
    mesh=.10, diag_amp=8., shoulder_seam=0, thigh_stitch=0,
    waist_w=16., chest_w=20., chest_spread=1.12, back_spread=1.05,
    cap_edge=.35, edge_top=1352., boot_web=.20, jaw_stitch=0,
    weave_black=.015, pouch_w=.68, rib_freq=.82, bottom_slope=.78,
    pouch_h=25., yoke_y=1388., arm_rib=.45, stitch_top=1395.,
    back_style=7, yoke_smooth=2, leg_irreg=1.6, chest_style=0,
)
# V3 iter1: colour/grade fix, fine webbing, style-8 back spider,
# bigger chest spider, wider black sides, thicker belt/pouches,
# bolder forearm stripes, quieter ribs/stitching.
ITERS = {1: dict(BASE,
    red=(.52, .058, .072), red_dark=(.36, .034, .046),
    black=(.108, .108, .118), black2=(.175, .175, .190),
    panel_w=.90, waist_w=0., chest_w=30.,
    belt_h=26., pouch_w=1.05, pouch_h=34.,
    band_w=13., diag_amp=22.,
    chest_scale=.52, chest_cy=1350., chest_spread=1.0, chest_style=1,
    back_scale=1.45, back_cy=1214., back_spread=1.0, back_style=8,
    web_alpha=.20, web_spacing=32., mask_web=.24, boot_web=.18,
    rib=.07, rib_freq=1.45, arm_rib=.22, mesh=.06,
    stitch=.13, weave_black=.005, cap_edge=.55,
)}
# iter2: back spider was an ant (too thin/narrow) -- body and legs
# fattened halfway back toward V2 while keeping the tall slim fan;
# forearm bands eased from slabs to stripes; arm rib barcode and
# mask webbing quieter; charcoal lifted a touch more; red deepened.
ITERS[2] = dict(ITERS[1],
    red=(.50, .052, .068), black=(.122, .122, .132),
    black2=(.190, .190, .205),
    band_w=10., diag_amp=18., arm_rib=.12, mesh=.04,
    mask_web=.18, chest_scale=.50, stitch_top=1360.,
    back_scale=1.50,
)
# iter3: back-spider body compacted/widened (iter2 still ant-like,
# lower legs merged with the abdomen point), arm rib moire zebra
# cut (finer pitch aliases at render/game scale), pouches lifted
# from black holes to charcoal, eye-crescent cover widened.
ITERS[3] = dict(ITERS[2], back_scale=1.42, back_cy=1222., arm_rib=.06)
# iter4: root-cause fix for the arm barcode/zebra -- the forearm
# seam stitch distance subtracted 99 past the elbow (inherited V2
# bug), so stitch()'s groove+dash covered the whole forearm in
# periodic stripes. Back-spider body widened in chart units to
# survive arc->projection compression (thin legs kept).
ITERS[4] = dict(ITERS[3])
# iter5 (final polish): back-spider lower legs eased out and the
# abdomen point shortened so the three lower spikes separate;
# emblem scaled down a touch toward the reference's size.
ITERS[5] = dict(ITERS[4], back_scale=1.38)
# iter6 (refinement vs turnaround): back spider was still ~2x the
# reference emblem (230mm wide, fat body) -> style 9 slim body +
# thin legs at scale .74, raised to the upper back; chest spider
# compacted (style 2, shorter legs, fuller body); shoulder-cap
# red/black fades sharpened (28-64mm fades read as smudges on the
# deltoids; reference edge is a clean seam); red deepened a step
# toward the reference crimson (render read scarlet).
ITERS[6] = dict(ITERS[5],
    red=(.465, .046, .060), red_dark=(.335, .030, .042),
    back_scale=.74, back_cy=1248., back_style=9,
    chest_scale=.48, chest_style=2, cap_sharp=1, cap_edge=.38,
)
# iter7 (from iter6 sheet): back spider overshot small/thin ->
# scale .74->1.02 with fuller style-9 body/legs (reference emblem
# ~1/4 torso width, between iter5 beetle and iter6 ant); red
# deltoid cap extended down the arm + torso caps wider/lower
# (side view showed only a red star patch on a black shoulder;
# reference cap covers the deltoid); dark panel piping softened
# (the trap/deltoid dark smudge).
ITERS[7] = dict(ITERS[6], back_scale=1.02, back_cy=1238.,
    arm_cap=284., cap_top=40., cap_edge=.22, edge_alpha=.42)
# iter8 (from iter7 sheet): back spider still narrow (27% of back
# width vs reference ~39%, already tall) -> widen leg fan via
# back_spread + fuller body/legs, scale only 1.02->1.10; forearm
# bands thinned toward the reference stripes; charcoal lifted a
# step so leg texture reads like the reference fabric.
ITERS[8] = dict(ITERS[7], back_scale=1.10, back_spread=1.38,
    back_cy=1234., band_w=7.5,
    black=(.135, .135, .145), black2=(.215, .215, .230), rib=.085)
# iter9 (back-spider splay fix): style 9's four legs fanned
# horizontally like a tarantula; the turnaround emblem is two
# near-vertical paired strokes per side (outer longer, inner
# shorter, both kinked in toward the waist) flanking a round
# head over a hexagonal shield abdomen, strokes clear of the
# body. Style 10 redraws that topology at iter8's footprint
# (spread back to 1.0; coordinates carry the width).
ITERS[9] = dict(ITERS[8], back_style=10, back_spread=1.0)
# iter10 (from iter9 render): paired strokes read correctly but
# centre compression shrank the body to an ant (abdomen ~21% of
# emblem width vs reference ~37%, head a tall oval, stroke gaps
# closing, emblem H/W 1.17 vs reference ~1.02) -> shield/head
# widened in chart units, strokes and kinks pushed out to clear
# the fatter body, emblem shortened.
ITERS[10] = dict(ITERS[9])
# iter11 (from iter10 render): emblem now matches the reference
# topology/proportions; polish only -- outer stroke segments
# still leaned outward (reference strokes are near-vertical),
# abdomen point was blunt, head a touch large -> stroke tops/
# bottoms pulled in to vertical, shield point deepened.
ITERS[11] = dict(ITERS[10])
# iter12 (refinement round 1 vs reference front/back): red panel
# widened at the waist so the black side wedges taper instead of
# running as slabs to the hips; crimson brightened and charcoal
# warmed/lifted (iter11 read burgundy + blue-black); webbing
# spacing/alpha up and rib pitch coarsened (1.45 aliased away, so
# legs read flat) so both textures survive at render scale; chest
# emblem redrawn as the reference's paired-stroke shield (style 3)
# instead of a splayed star; back spider style 11 (smaller head,
# wider shield, kinked strokes ending near the abdomen point);
# red outer-forearm wedge added below the elbow bands; deltoid
# cap cut away underneath (iter11 red sleeve chunk on the inner
# upper arm); red belt removed across the front, pouches slanted;
# back yoke lowered with a centre dip; stitching quieter.
ITERS[12] = dict(ITERS[11],
    red=(.545, .062, .075), red_dark=(.405, .040, .050),
    black=(.148, .138, .130), black2=(.235, .220, .208),
    panel_w=.98, waist_w=12., chest_w=18.,
    web_alpha=.24, web_spacing=38., mask_web=.20, mask_spacing=24.,
    rib=.11, rib_freq=1.0, arm_rib=.08, stitch=.09,
    chest_scale=.58, chest_style=3, chest_cy=1348.,
    back_style=11, back_cy=1218.,
    arm_cap=272., cap_top=46., cap_under=70., band_w=9.5,
    forearm_wedge=1, belt_h=20., belt_front=0,
    pouch_h=30., pouch_slant=.22, boot_band=8.,
    yoke_y=1362., yoke_dip=34., yoke_rise=18.,
)
# iter13 (round 2, from iter12 render): forearm wedge moved
# front-top and narrowed (iter12 centred az1.3 rendered as a big
# back-side blotch; reference is a narrow outer-edge strip),
# bands thinned back; chest emblem scaled up/widened with strokes
# clear of the body; pouches lifted to grey-charcoal with a thin
# top stripe (iter12 read as floating red chevrons on black);
# panel bottom raised/sharpened (iter12 square red tab); cap cut
# away at the back of the arm too (side-view red star); back
# spider head lowered to the shield, shield widened, stroke
# kinks pushed clear; rib/boot-band eased a step.
ITERS[13] = dict(ITERS[12],
    red=(.535, .060, .073), rib=.095,
    panel_bottom=995., bottom_slope=.95,
    chest_scale=.72, chest_cy=1342.,
    cap_back=48., band_w=7.8, wedge_c=0.95, wedge_w=.34,
    pouch_h=32., pouch_slant=.14, pouch_col=(.215, .205, .195),
    boot_band=6., boot_top_amp=8.,
)
# iter14 (polish, from iter13 render): panel point tapered to a
# true point below the belt (iter13 still left a square red tab
# from the fixed-width point re-assert); pouches lightened a step
# more with the red stripe at their top edge; yoke lateral fade
# narrowed (red corner triangles on the back of the arms); cap
# seam stitch quietened (red squiggles on the side-view shoulder).
ITERS[14] = dict(ITERS[13],
    point_taper=1, pouch_col=(.255, .243, .232), pouch_stripe_y=24.,
    yoke_lat=438., cap_stitch=.03,
)
# iter15 (refinement vs turnaround + front view): red torso panel
# was a narrow shield/arrowhead (waist red ~53% of torso half-width
# vs reference ~75%, bottom slope .95) -> panel widened low only
# (panel_low) with a shallow .38 chevron and a wider point
# re-assert; chest emblem was a small dark blob (~11% of chest
# width vs reference ~19%) -> scale/spread up, fill lifted so the
# silver strokes read; back spider style 12 narrower/taller
# (iter14 emblem ~58% of back width vs reference ~43%, heart
# shield + raised-arm strokes); forearm bands/wedge thinned
# (iter14 read as a solid red forearm); pouches darkened back to
# charcoal (iter14 pale grey floating boxes); charcoal cooled/
# darkened and rib/web quietened (warm flat slabs + target rings);
# belt thinned, yoke raised, boot trim band thickened, cap seam
# stitch dropped (side-view red squiggle).
ITERS[15] = dict(ITERS[14],
    red=(.505, .052, .064), red_dark=(.375, .036, .046),
    black=(.128, .124, .122), black2=(.205, .198, .195),
    panel_w=1.04, panel_low=42., panel_bottom=985.,
    bottom_slope=.38, point_w0=135.,
    chest_scale=.95, chest_spread=1.25, chest_cy=1352.,
    chest_fill=(.20, .20, .24),
    back_style=12, back_cy=1230.,
    band_w=4.6, wedge_w=.20,
    pouch_col=(.165, .158, .150), pouch_stripe_y=28.,
    pouch_slant=.08,
    web_alpha=.18, web_spacing=34., mask_web=.17, rib=.07,
    belt_h=15., yoke_y=1378., yoke_dip=26.,
    boot_band=9., boot_top_amp=18.,
    arm_cap=282., cap_stitch=0.,
)
# iter16 (round 2, from iter15 render): panel now reference-broad
# but covers the pouches (panel_low 42->34, pouch lifted a step);
# chest emblem overshot tall/narrow (tuning-fork strokes, small
# diamond body) -> style 4 shorter/wider with a fuller shield;
# back spider overshot narrow (34% of back width vs reference
# ~43%) -> scale up with a shallower shield point, merged head
# and strokes pushed out; cap under/back cuts halved (side-view
# red islands on the upper arm); yoke eased back down (iter15
# cape edge); forearm wedge/bands a step thinner.
ITERS[16] = dict(ITERS[15],
    panel_low=34., pouch_col=(.200, .190, .180),
    chest_style=4, chest_scale=.92, chest_spread=1.15,
    back_scale=1.26,
    cap_under=35., cap_back=20.,
    yoke_y=1368., yoke_dip=30.,
    wedge_w=.16, band_w=4.2,
)
# iter17 (polish, from iter16 render): cap under/back cuts
# restored (halving them put a red chunk in the armpit and a
# blotch on the side-view upper arm); cap_top eased (red streak
# down the outer arm); back-spider stroke tops pulled in and
# shield/head slimmed (iter16 strokes splayed like raised arms
# over a heart); chest strokes thinned/closer with a lighter
# fill (iter16 dark tuning forks vs reference silver strokes).
ITERS[17] = dict(ITERS[16],
    cap_under=70., cap_back=48., cap_top=30.,
    chest_fill=(.24, .24, .28),
)
# iter18 (refinement vs turnaround + front view): iter17 webbing
# and charcoal ribbing vanished at render scale (flat scarlet /
# flat black vs the reference's pale web lines and ribbed grey-
# black cloth) -> web alpha/spacing up, charcoal lifted, rib up;
# chest emblem small/pale -> larger, darker fill; back emblem
# narrow/tall -> strokes spread wider, emblem shortened; belt
# thin and panel bottom square -> thicker belt, deeper/sharper
# panel point, pouches lifted; forearm bands/wedge thinned past
# the reference -> bolder diagonal bands and outer wedge.
ITERS[18] = dict(ITERS[17],
    red=(.490, .048, .060), red_dark=(.360, .033, .044),
    black=(.145, .142, .140), black2=(.235, .230, .225),
    web_alpha=.30, web_spacing=42., mask_web=.26, mask_spacing=28.,
    boot_web=.26, rib=.11, arm_rib=.14,
    chest_scale=1.05, chest_spread=1.25, chest_cy=1346.,
    chest_fill=(.16, .16, .19),
    back_scale=1.18, back_spread=1.35, back_cy=1238.,
    belt_h=22., panel_bottom=978., bottom_slope=.55, point_w0=110.,
    pouch_col=(.225, .215, .205),
    band_w=7.0, diag_amp=24., wedge_w=.26,
    boot_band=12.,
)
# iter19 (polish, from iter18 render): iter18 is clearly closer
# (webbing/ribbing read, back emblem and belt at reference
# weight); ease the overshoots -- chest shield too large/black,
# back strokes splayed into a Y over a small body, webbing a
# touch target-like, pouches pale slabs, forearm bands/wedge
# blotchy in side view, boot band too thick.
ITERS[19] = dict(ITERS[18],
    red=(.475, .046, .058),
    web_alpha=.27, rib=.10,
    chest_scale=.95, chest_spread=1.15,
    chest_fill=(.19, .19, .22),
    back_scale=1.22, back_spread=1.22,
    pouch_col=(.190, .182, .174),
    band_w=6.0, wedge_w=.22, boot_band=9.,
)
# iter20 (refinement vs turnaround + front view): iter19 back
# emblem ~45% of back width with thick strokes/heart body vs
# reference ~32% thin strokes over a small body -> scale/spread
# down, raised; chest emblem a large pale shield vs reference
# small dark round body -> scale down, fill darkened; charcoal
# legs/sides flat near-black vs reference warm ribbed grey-black
# -> black lifted/warmed, rib up; red panel ~73% of waist width
# vs reference ~61% -> panel narrowed low; forearm wedge/bands
# and hip pouches faint vs reference bold red outer forearm and
# striped pouches -> widened/lifted; yoke a shallow band vs
# reference deep trap yoke -> lowered with deeper dip; deltoid
# cap barely wraps -> extended; mask web coarse -> finer.
ITERS[20] = dict(ITERS[19],
    red=(.510, .055, .066), red_dark=(.385, .038, .048),
    black=(.165, .155, .145), black2=(.260, .245, .230),
    rib=.13, arm_rib=.16,
    panel_w=.97, panel_low=12.,
    web_spacing=38., mask_spacing=22.,
    chest_scale=.78, chest_spread=1.10, chest_cy=1350.,
    chest_fill=(.10, .10, .12),
    back_scale=.95, back_spread=1.10, back_cy=1250.,
    band_w=7.5, wedge_w=.30,
    pouch_col=(.240, .228, .215),
    belt_h=25., yoke_y=1352., yoke_dip=42.,
    arm_cap=296., cap_top=44.,
)
# iter21 (round 2, from iter20 render): panel/pouches/forearm/
# charcoal clearly closer, but the back emblem overshot tiny
# (~22% of back width, top strokes lost under the yoke dip) and
# the extended cap put red islands on the side-view upper arm.
# Back style 13 (slim body, thin strokes) at intermediate scale,
# lowered clear of the yoke; chest style 5 (narrower shield) at
# a step up in scale; cap extension and yoke dip eased back.
ITERS[21] = dict(ITERS[20],
    chest_style=5, chest_scale=.90, chest_spread=1.12,
    back_style=13, back_scale=1.08, back_spread=1.16, back_cy=1236.,
    arm_cap=286., cap_top=36., yoke_dip=34.,
)
FINAL_ITER = 21  # refinement round 9

def seg_d(px, py, ax, ay, bx, by):
    return G.seg_d(px, py, ax, ay, bx, by)

def taper_d(px, py, ax, ay, bx, by, ra, rb):
    """Tapered-capsule SDF approx: segment distance minus the
    radius interpolated at the closest point (ra at A, rb at B),
    so legs are thick at the root and pointed at the tip."""
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (ra + (rb - ra) * t)


_FABRIC = None
def fabric_tile():
    """CC0 ambientCG Fabric085 normal+roughness tile (384px) embedded
    in src/player/suit-material.js; same extraction as ffh.py /
    method-decal.py. No new assets."""
    global _FABRIC
    if _FABRIC is None:
        src = open(os.path.join(ROOT, 'src/player/suit-material.js')).read()
        block = src.split('fabric:')[1].split('metal:')[0]
        data = ''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", block))
        img = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')
        _FABRIC = np.asarray(img, np.float32) / 255
    return _FABRIC

def fabric_detail(xs, ys, period_mm=70.):
    """Real fabric micro-surface at the game's tile period
    (layers.js samples suitFabric at rest/70, i.e. one tile per
    70mm). Returns (detail multiplier ~1, height offset)."""
    tile = fabric_tile()
    h, w = tile.shape[:2]
    iu = np.mod(xs * (w / period_mm), w).astype(int)
    iv = np.mod(ys * (h / period_mm), h).astype(int)
    t = tile[iv, iu]
    dev = np.abs(t[..., 0] - .5) + np.abs(t[..., 1] - .5)
    detail = 1 + .17 * (t[..., 3] - .5) + .10 * (dev - .22)
    return detail.astype(np.float32), ((t[..., 3] - .5) * .38).astype(np.float32)

def radial_web_fine(px, py, cx, cy, spacing, spokes=18, width=1.0):
    """Finer, thinner, slightly irregular radial webbing: the ring/
    spoke field is warped by low-frequency sine so lines stop
    reading as a perfectly regular printed grid (V2 tell)."""
    qx = (px - cx) + 2.3 * np.sin((py - cy) * .021 + 1.3) \
        + 1.3 * np.sin((py - cy) * .047 + (px - cx) * .008)
    qy = (py - cy) * .86 + 2.0 * np.sin((px - cx) * .019 + .6)
    r = np.hypot(qx, qy)
    rings = np.abs((r / spacing) % 1 - .5) * spacing
    ang = np.arctan2(qy, qx)
    spoke = np.abs((ang / (2 * np.pi) * spokes) % 1 - .5) \
        * np.maximum(r, 34) * (2 * np.pi / spokes)
    return ss(width, width * .32, np.minimum(rings, spoke))

# Proposed V3 lens polygon (mm, q = (|x|-36, y-1632)): smaller
# slanted teardrop than the V2 hexagon (46x56mm -> ~36x42mm),
# inner point low, outer point high, like the reference.
LENS_V3 = [(-19, -13), (-13, 5), (-2, 16), (15, 22), (19, 3),
           (11, -15), (-6, -20)]
def lens_sd_v3(px, py):
    d = np.full(px.shape, 1e5, np.float32)
    inside = np.ones(px.shape, bool)
    for i in range(len(LENS_V3)):
        ax_, ay_ = LENS_V3[i]
        bx_, by_ = LENS_V3[(i + 1) % len(LENS_V3)]
        d = np.minimum(d, seg_d(px, py, ax_, ay_, bx_, by_))
        inside &= (bx_ - ax_) * (py - ay_) - (by_ - ay_) * (px - ax_) <= 0
    return np.where(inside, -d, d)

def spider_ffh(px, py, cy, scale, spread=1.0, back=False, style=0):
    """FFH emblem SDF (mm): compact body, angular jointed legs.
    Chest version is narrow/tall, back version spread wider.
    back style 1 = turnaround emblem: tall/narrow, large round
    head over a pointed hexagonal abdomen, legs as two thin long
    angular paired strokes per side (top tips up, bottom tips
    pointed down), not a horizontal tarantula."""
    x = np.abs(px) / (scale * spread)
    y = (py - cy) / scale
    if back and style in (10, 11, 12, 13):
        # Turnaround emblem as drawn: round head over a hexagonal
        # shield abdomen; per side two near-vertical paired
        # strokes (outer longer than inner at both ends), each
        # bending diagonally in to a waist kink then back out,
        # never touching the body and never splaying sideways.
        # bx/x are pre-compression (projected half-width =
        # coord*scale*spread/.66; body bx uses spread=1 here).
        bx = np.abs(px) / scale
        # Head: ellipse in chart units that projects round
        # (x compresses ~1.52x more than y on the model).
        # Style 11: smaller head, wider shield, kinked strokes
        # ending near the abdomen point (style 10's head was a
        # detached ball and its lower strokes ran long/parallel).
        # Style 12: narrower/taller again (iter14 style 11 at
        # scale 1.10 rendered ~58% of back width vs reference
        # ~43%, shield a wide heart); head/shield/strokes all
        # pulled in, strokes lengthened.
        # Style 13: slimmer head/shield and thinner strokes than
        # 12 (iter19 body read as a wide heart, strokes as slabs;
        # iter20 at scale .95 then overshot tiny, so 13 runs at
        # an intermediate scale with the body share cut instead).
        head_r, head_cy = (11.5, 30) if style == 13 else \
            (13, 32) if style == 12 else \
            (19, 34) if style == 11 else (24, 37)
        head_ry = 16 if style == 13 else 18 if style == 12 else 22
        d = (np.hypot(bx / head_r, (y - head_cy) / head_ry) - 1) * head_r
        # Abdomen shield polygon (right half mirrored by bx):
        # flat top, angled shoulders, straight sides, bottom point.
        # Chart widths are ~1.55x the projected proportions: the
        # torso chart compresses the centre hard on the model
        # (iter9 shield half 24 rendered at 21% of emblem width
        # vs the reference's 37%).
        sw = 24 if style == 13 else 30 if style == 12 else \
            46 if style == 11 else 38
        tw = 17 if style == 13 else 22
        shield = [(0, 15), (tw, 15), (sw, 2), (sw, -32),
                  (0, -52 if style == 13 else -48 if style == 12
                   else -62 if style == 11 else -58)]
        sd_shield = np.full(bx.shape, 1e5, np.float32)
        inside = np.ones(bx.shape, bool)
        full = shield + [(-sw, -32), (-sw, 2), (-tw, 15)]
        sx = np.where(px >= 0, bx, -bx)
        for i in range(len(full)):
            ax_, ay_ = full[i]
            bx_, by_ = full[(i + 1) % len(full)]
            sd_shield = np.minimum(sd_shield,
                                   seg_d(sx, y, ax_, ay_, bx_, by_))
            inside &= (bx_ - ax_) * (y - ay_) \
                - (by_ - ay_) * (sx - ax_) <= 0
        d = np.minimum(d, np.where(inside, -sd_shield, sd_shield))
        strokes = [
            ([(48, 82), (50, 32), (42, 0), (47, -28), (46, -68)], 2.4),
            ([(38, 62), (40, 24), (35, -2), (39, -28), (38, -52)], 2.2)] \
            if style == 13 else [
            ([(46, 84), (48, 34), (40, 2), (45, -28), (44, -70)], 2.7),
            ([(36, 64), (38, 26), (33, -2), (37, -28), (36, -54)], 2.5)] \
            if style == 12 else [
            ([(68, 82), (66, 34), (54, 2), (60, -28), (58, -72)], 3.0),
            ([(54, 64), (53, 26), (47, -2), (50, -28), (48, -56)], 2.8)] \
            if style == 11 else [
            ([(64, 84), (63, 30), (52, 4), (60, -22), (60, -80)], 3.3),
            ([(50, 66), (49, 24), (43, 0), (49, -24), (49, -62)], 3.1)]
        for pts, w in strokes:
            for (ax, ay), (ex, ey) in zip(pts, pts[1:]):
                d = np.minimum(d, seg_d(x, y, ax, ay, ex, ey) - w)
        return d * scale
    if back and style == 9:
        # Refinement turnaround spider: small slim emblem high on
        # the back (reference ~110mm wide x ~135mm tall projected,
        # body ~40mm wide, legs thin paired strokes). Coordinates
        # are pre-compression: plane half-width = tip_x*scale/.66.
        bx = np.abs(px) / scale
        ceph, abd = (20, 40, 18), (26, -12, 27)
        d = np.minimum(
            (np.hypot(bx / ceph[0], (y - ceph[1]) / ceph[2]) - 1) * ceph[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, taper_d(bx, y, 0, 34, 0, 2, 12, 14))
        d = np.minimum(d, taper_d(bx, y, 0, -30, 0, -52, 14, 2.0))
        legs = [
            ((9, 46), (30, 62), (38, 94), 4.6, 3.4, .9),
            ((11, 26), (36, 36), (48, 56), 4.6, 3.4, .9),
            ((11, 0), (37, -7), (48, -30), 4.6, 3.4, .9),
            ((10, -22), (33, -42), (40, -86), 4.4, 3.3, .9)]
        for (ax, ay), (ex, ey), (tx, ty), ra, re, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re, rt))
        return d * scale
    if back and style == 8:
        # V3 turnaround spider: tall and narrow, small diamond body,
        # thin long angular legs in near-vertical pairs. Designed
        # against the V2 beetle (abdomen rx36, leg r~6.8, tips x~61):
        # body roughly half as wide, legs ~40% the thickness, tips
        # pulled in to x~40 while height is kept, so the emblem
        # reads as the reference's slim spider, not a tarantula.
        bx = np.abs(px) / scale
        ceph, abd = (26, 38, 20), (33, -18, 29)
        d = np.minimum(
            (np.hypot(bx / ceph[0], (y - ceph[1]) / ceph[2]) - 1) * ceph[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, taper_d(bx, y, 0, 32, 0, 0, 17, 20))
        d = np.minimum(d, taper_d(bx, y, 0, -36, 0, -56, 20, 2.4))
        legs = [  # (root, elbow, tip, r_root, r_elbow, r_tip)
            ((13, 44), (40, 60), (47, 92), 5.0, 3.6, .9),    # up
            ((15, 24), (45, 34), (55, 54), 5.0, 3.6, .9),    # up/out
            ((15, -2), (45, -9), (55, -31), 5.0, 3.6, .9),   # out/down
            ((14, -24), (42, -44), (49, -86), 4.8, 3.5, .9)]  # down
        for (ax, ay), (ex, ey), (tx, ty), ra, re, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re, rt))
        return d * scale
    if back and style in (3, 4, 5, 6, 7):
        # Turnaround back spider, rebuilt: cephalothorax oval
        # (upper, smaller) overlapping a larger abdomen oval
        # (lower, tapering to a point) with a waist bridge, so the
        # body is one connected hourglass -- no detached head.
        # Four legs per side, each two tapered segments with a
        # clear elbow, fanning up / up-out / out-down / down.
        # Body uses bx (spread-free); legs use x so back_spread
        # can widen/narrow the leg fan without fattening the body.
        # Style 4 coordinates are pre-distorted for the chart arc
        # -> projected-x compression, so the rendered body is a
        # wide oval and the elbows stay bent on the model.
        bx = np.abs(px) / scale
        if style == 3:
            ceph, abd = (15, 38, 26), (19, -28, 48)
            waist, point = (34, -2, 8.5, 9.5), (-52, -90, 13, 1.2)
            legs = [  # (root, elbow, tip, r_root, r_elbow, r_tip)
                ((9, 44), (34, 58), (48, 88), 7.0, 5.2, 1.2),
                ((13, 26), (42, 36), (62, 52), 7.0, 5.2, 1.2),
                ((14, -4), (44, -12), (62, -34), 7.0, 5.2, 1.2),
                ((11, -34), (36, -56), (44, -92), 6.6, 5.0, 1.2)]
        else:
            legs = [
                ((14, 44), (44, 61), (54, 92), 6.5, 4.8, 1.1),   # up
                ((16, 24), (50, 35), (59, 56), 6.5, 4.8, 1.1),   # up/out
                ((17, -4), (50, -13), (59, -39), 6.5, 4.8, 1.1),  # out/down
                ((15, -35), (43, -56), (50, -93), 6.2, 4.6, 1.1)]  # down
            if style == 4:
                ceph, abd = (21, 34, 28), (26, -30, 42)
                waist, point = (36, -6, 14, 16), (-52, -84, 17, 1.5)
            elif style == 5:  # wide ovals, short teardrop point
                ceph, abd = (32, 34, 28), (40, -30, 42)
                waist, point = (36, -6, 22, 24), (-48, -80, 24, 2.0)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.5, 4.8, 1.1)
            elif style == 6:  # hourglass pinch, thicker lower legs
                ceph, abd = (26, 36, 26), (33, -32, 40)
                waist, point = (38, -8, 16, 18), (-52, -84, 20, 1.8)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.8, 5.2, 1.3)
                legs[3] = ((15, -35), (43, -56), (50, -93), 6.8, 5.4, 1.4)
            else:  # style 7: abdomen dominant, pinch, blunt point
                ceph, abd = (24, 36, 26), (36, -32, 40)
                waist, point = (38, -8, 14.5, 16.5), (-54, -82, 19, 2.2)
                legs[0] = ((14, 44), (44, 61), (53, 90), 6.5, 4.8, 1.1)
                legs[1] = ((16, 24), (50, 35), (58, 55), 6.5, 4.8, 1.1)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.8, 5.2, 1.3)
                legs[3] = ((15, -35), (44, -58), (51, -97), 6.8, 5.4, 1.4)
        d = np.minimum(
            (np.hypot(bx / ceph[0], (y - ceph[1]) / ceph[2]) - 1) * ceph[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, taper_d(bx, y, 0, waist[0], 0, waist[1],
                                  waist[2], waist[3]))
        d = np.minimum(d, taper_d(bx, y, 0, point[0], 0, point[1],
                                  point[2], point[3]))
        for (ax, ay), (ex, ey), (tx, ty), ra, re, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re, rt))
        return d * scale
    if back and style in (1, 2):
        bx = np.abs(px) / scale
        if style == 1:
            head, abd, point = (12.5, 40, 14), (16.5, -14, 34), (-26, -56, 8.5)
            legs = [  # outer stroke, then inner stroke (right side)
                (36, 80, 34, 42, 2.7), (34, 42, 20, 18, 2.7),
                (20, 18, 34, -10, 2.7), (34, -10, 36, -74, 2.5),
                (25, 64, 24, 34, 2.4), (24, 34, 13, 14, 2.4),
                (13, 14, 25, -14, 2.4), (25, -14, 26, -54, 2.2)]
        else:  # style 2: wider, more angular, larger body
            head, abd, point = (13.5, 42, 15), (17.5, -13, 35), (-28, -58, 9.5)
            legs = [
                (40, 78, 38, 42, 3.0), (38, 42, 22, 18, 3.0),
                (22, 18, 38, -10, 3.0), (38, -10, 37, -76, 2.8),
                (29, 62, 28, 34, 2.6), (28, 34, 15, 14, 2.6),
                (15, 14, 27, -14, 2.6), (27, -14, 26, -56, 2.4)]
        # head (round, upper) + abdomen (wide, tapering to a point)
        d = np.minimum(
            (np.hypot(bx / head[0], (y - head[1]) / head[2]) - 1) * head[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, seg_d(bx, y, 0, point[0], 0, point[1]) - point[2])
        for ax, ay, bx2, by, w in legs:
            d = np.minimum(d, seg_d(x, y, ax, ay, bx2, by) - w)
        return d * scale
    # abdomen (lower, larger) + cephalothorax (upper, smaller);
    # V3 chest (style 1): fuller body, thicker legs so the emblem
    # reads at gameplay distance like the reference's.
    if style in (4, 5) and not back:
        # Style 3 at iter15 scale rendered as tall tuning forks
        # flanking a small diamond; the reference emblem is about
        # as wide as tall, strokes short, shield full. Style 4:
        # height 106->84 units, shield half-width 26->32, strokes
        # pushed out and shortened at both ends. Style 5: shield
        # back to half-width 24 with a smaller head (style 4's
        # body was ~70% of emblem width vs reference ~45%) and
        # strokes pulled in, so the body share drops without
        # shrinking the whole emblem to an ant.
        bx = np.abs(px) / scale
        hr, sw, tw = (12, 24, 13) if style == 5 else (16, 32, 17)
        d = (np.hypot(bx / hr, (y - 24) / 15) - 1) * hr
        shield = [(0, 11), (tw, 11), (sw, 0), (sw, -24), (0, -42)]
        sd_shield = np.full(bx.shape, 1e5, np.float32)
        inside = np.ones(bx.shape, bool)
        full = shield + [(-sw, -24), (-sw, 0), (-tw, 11)]
        sx = np.where(px >= 0, bx, -bx)
        for i in range(len(full)):
            ax_, ay_ = full[i]
            bx_, by_ = full[(i + 1) % len(full)]
            sd_shield = np.minimum(sd_shield,
                                   seg_d(sx, y, ax_, ay_, bx_, by_))
            inside &= (bx_ - ax_) * (y - ay_) \
                - (by_ - ay_) * (sx - ax_) <= 0
        d = np.minimum(d, np.where(inside, -sd_shield, sd_shield))
        strokes = [
            ([(41, 44), (40, 16), (34, -2), (38, -18), (37, -40)], 2.0),
            ([(31, 32), (30, 10), (28, -3), (30, -18), (29, -30)], 1.9)] \
            if style == 5 else [
            ([(46, 44), (45, 16), (38, -2), (42, -18), (41, -40)], 2.2),
            ([(35, 32), (34, 10), (31, -3), (33, -18), (32, -30)], 2.0)]
        for pts, w in strokes:
            for (ax, ay), (ex, ey) in zip(pts, pts[1:]):
                d = np.minimum(d, seg_d(x, y, ax, ay, ex, ey) - w)
        return d * scale
    if style == 3 and not back:
        # Reference chest emblem: miniature of the back motif --
        # small round head over a shield abdomen, flanked by two
        # near-vertical paired strokes per side (not splayed legs).
        bx = np.abs(px) / scale
        d = (np.hypot(bx / 14, (y - 28) / 15) - 1) * 14
        shield = [(0, 13), (14, 13), (26, 1), (26, -25), (0, -47)]
        sd_shield = np.full(bx.shape, 1e5, np.float32)
        inside = np.ones(bx.shape, bool)
        full = shield + [(-26, -25), (-26, 1), (-14, 13)]
        sx = np.where(px >= 0, bx, -bx)
        for i in range(len(full)):
            ax_, ay_ = full[i]
            bx_, by_ = full[(i + 1) % len(full)]
            sd_shield = np.minimum(sd_shield,
                                   seg_d(sx, y, ax_, ay_, bx_, by_))
            inside &= (bx_ - ax_) * (y - ay_) \
                - (by_ - ay_) * (sx - ax_) <= 0
        d = np.minimum(d, np.where(inside, -sd_shield, sd_shield))
        strokes = [
            ([(47, 56), (46, 20), (37, -1), (42, -20), (41, -50)], 2.9),
            ([(36, 42), (35, 14), (30, -3), (33, -20), (32, -38)], 2.7)]
        for pts, w in strokes:
            for (ax, ay), (ex, ey) in zip(pts, pts[1:]):
                d = np.minimum(d, seg_d(x, y, ax, ay, ex, ey) - w)
        return d * scale
    if style == 2 and not back:
        # Compact chest spider: fuller body, shorter jointed legs
        # (reference emblem is a tight ~55mm motif, not long legs).
        d = np.minimum((np.hypot(px / scale / 16, (y + 24) / 34) - 1) * 16,
                       (np.hypot(px / scale / 12.5, (y - 16) / 20) - 1) * 12.5)
        legs = [
            (9, 26, 30, 50, 5.6), (30, 50, 46, 34, 3.8),
            (11, 12, 40, 28, 5.6), (40, 28, 52, 8, 3.8),
            (11, -5, 39, -9, 5.6), (39, -9, 50, -32, 3.8),
            (9, -22, 31, -50, 5.4), (31, -50, 40, -80, 3.6)]
        for ax, ay, bx, by, w in legs:
            d = np.minimum(d, seg_d(x, y, ax, ay, bx, by) - w)
        return d * scale
    if style == 1 and not back:
        d = np.minimum((np.hypot(px / scale / 15, (y + 26) / 36) - 1) * 15,
                       (np.hypot(px / scale / 11.5, (y - 17) / 21) - 1) * 11.5)
        legs = [
            (8, 27, 32, 56, 6.2), (32, 56, 50, 38, 4.2),
            (10, 12, 43, 31, 6.2), (43, 31, 57, 9, 4.2),
            (10, -5, 42, -9, 6.2), (42, -9, 55, -35, 4.2),
            (8, -23, 33, -54, 6.0), (33, -54, 43, -90, 4.0)]
        for ax, ay, bx, by, w in legs:
            d = np.minimum(d, seg_d(x, y, ax, ay, bx, by) - w)
        return d * scale
    d = np.minimum((np.hypot(px / scale / 13, (y + 26) / 34) - 1) * 13,
                   (np.hypot(px / scale / 10, (y - 16) / 20) - 1) * 10)
    legs = [  # (x1,y1,x2,y2,width) right side, jointed pairs
        (8, 26, 34, 52, 4.6), (34, 52, 52, 34, 3.0),    # top pair up/out
        (10, 12, 44, 30, 4.6), (44, 30, 58, 8, 3.0),     # second pair
        (10, -4, 42, -8, 4.6), (42, -8, 56, -34, 3.0),  # third pair
        (8, -22, 34, -52, 4.4), (34, -52, 44, -88, 2.9)]  # long bottom pair
    if back:  # back emblem: top legs reach up, not flat across
        legs = [(8, 26, 30, 62, 4.6), (30, 62, 54, 48, 3.0),
                (10, 12, 46, 34, 4.6), (46, 34, 60, 10, 3.0),
                (10, -4, 44, -10, 4.6), (44, -10, 58, -38, 3.0),
                (8, -22, 36, -56, 4.4), (36, -56, 46, -94, 2.9)]
    for ax, ay, bx, by, w in legs:
        d = np.minimum(d, seg_d(x, y, ax, ay, bx, by) - w)
    return d * scale

def radial_web(px, py, cx, cy, spacing, spokes=16):
    return L.radial_web(px, py, cx, cy, spacing, spokes)

def grade(img, sat=1.22, contrast=1.10, pivot=.16):
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .85, .85 + (img - .85) * .45, img)
    return np.clip(img, 0, 1)

def paint(P=None):
    if P is None:
        P = ITERS[FINAL_ITER]
    S = 2
    RED = np.array(P['red'], np.float32)
    RED2 = np.array(P['red_dark'], np.float32)
    BLACK = np.array(P['black'], np.float32)
    BLACK2 = np.array(P['black2'], np.float32)
    DARK = np.array([.030, .030, .036], np.float32)
    PALE = np.array([.66, .40, .38], np.float32)
    SILVER = np.array([.72, .74, .78], np.float32)
    WHITE = np.array([.95, .95, .97], np.float32)
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), .58, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [v * S for v in rect]
        img[y:y+h, x:x+w] = col
        height[y:y+h, x:x+w] = hgt
        rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
        ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
        return xs, ys

    def weave(xs, ys, amp=.012):
        return (1 + amp * np.sin(xs * 2.6) * np.sin(ys * 2.6)
                + amp * .6 * np.sin(ys * .62 + np.sin(xs * .05) * 2))

    def red_cloth(xs, ys, web_cx=0., web_cy=1358., spacing=None,
                  web_mask=None, alpha=None):
        """Red suit cloth: weave, tonal variation, pale radial webbing
        with a dark groove lip (reference webbing reads light-on-red)."""
        spacing = spacing or P['web_spacing']
        alpha = P['web_alpha'] if alpha is None else alpha
        col = np.broadcast_to(RED, xs.shape + (3,)).copy()
        col *= weave(xs, ys)[..., None]
        detail, fhgt = fabric_detail(xs, ys)
        col *= detail[..., None]
        fine = np.sin(xs * 7.3) * np.sin(ys * 7.3)
        col *= (1 + .008 * fine)[..., None]
        tone = np.sin(xs * .019 + np.sin(ys * .012) * 3) * np.sin(ys * .016)
        col *= (1 + .038 * tone)[..., None]
        hgt = fhgt + .04 * fine
        web = radial_web_fine(xs, ys, web_cx, web_cy, spacing)
        if web_mask is not None:
            web = web * web_mask
        col = mix(col, PALE, web * alpha)
        groove = np.clip(radial_web_fine(xs - 1.5, ys - 1.5, web_cx, web_cy, spacing)
                         - web, 0, 1)
        if web_mask is not None:
            groove = groove * web_mask
        col = mix(col, RED2 * .62, groove * alpha * .85)
        hgt -= web * .62
        return col, hgt

    def black_cloth(xs, ys, rib_axis='y', mesh=True, rib_scale=1.0,
                    irreg=0., rib_freq_scale=1.0):
        """Charcoal panel cloth: horizontal ribbing + honeycomb mesh,
        clearly textured like the reference black fabric. irreg>0
        warps the rib phase and modulates its amplitude with slow
        spatial variation so stripes are not perfectly regular."""
        col = np.broadcast_to(BLACK, xs.shape + (3,)).copy()
        rib_c = ys if rib_axis == 'y' else xs
        rib_amp = 1.0
        if irreg:
            other = xs if rib_axis == 'y' else ys
            rib_c = rib_c + irreg * (
                1.15 * np.sin(other * .020 + 1.7)
                + .70 * np.sin(other * .051 + rib_c * .006)
                + .55 * np.sin(rib_c * .017 + other * .009 + 4.1))
            rib_amp = 1 - irreg * .42 * (
                .5 + .5 * np.sin(xs * .013 + 2.0) * np.sin(ys * .011))
        rib = np.sin(rib_c * P['rib_freq'] * rib_freq_scale) * rib_amp
        col *= (1 + P['rib'] * rib_scale * rib)[..., None]
        col *= weave(xs, ys, P['weave_black'])[..., None]
        detail, fhgt = fabric_detail(xs, ys)
        col *= detail[..., None]
        fine = np.sin(xs * 7.3) * np.sin(ys * 7.3)
        col *= (1 + .010 * fine)[..., None]
        tone = np.sin(xs * .017 + 2) * np.sin(ys * .014)
        col *= (1 + .05 * tone)[..., None]
        # lift toward BLACK2 on rib crests so texture survives lighting
        col = mix(col, BLACK2, ss(.55, .95, rib) * .38 * rib_scale)
        hgt = .20 * rib * rib_scale + fhgt + .04 * fine
        if mesh:
            hx = np.abs(((xs + ys * .577) % 8) - 4)
            hy = np.abs(((xs - ys * .577) % 8) - 4)
            m = ss(1.5, .45, np.minimum(hx, hy))
            col *= (1 - P['mesh'] * m)[..., None]
            hgt -= m * .26
        return col, hgt

    def stitch(col, hgt, dist, along, colr=None, strength=None):
        strength = P['stitch'] if strength is None else strength
        dash = ss(.35, .8, np.sin(along * .62)) * ss(3.4, 1.6, dist)
        groove = ss(2.4, .7, dist)
        c = colr if colr is not None else np.array([.80, .80, .84], np.float32)
        col = mix(col, c, dash * strength)
        col *= (1 - .32 * groove)[..., None]
        return col, hgt - groove * .65 + dash * .22

    # ---------------- torso ----------------
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt = black_cloth(b, y, irreg=P['leg_irreg'] * .5)
    rgh = np.full(b.shape, .66, np.float32)
    # Red front panel: wide at pecs/shoulders, tapering to waist,
    # pointed bottom over the belt (reference proportions).
    bound = np.interp(y, [830, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520],
                      [102, 110, 117, 124, 136, 153, 179, 206, 219]).astype(np.float32)
    bound = bound + P['waist_w'] * ss(1330, 1120, y) \
        + P.get('panel_low', 0.) * ss(1300, 1080, y) \
        + P['chest_w'] * ss(1240, 1380, y) * ss(1505, 1425, y)
    bound *= P['panel_w']
    bottom = P['panel_bottom'] + P['bottom_slope'] * df
    panel = ss(bound + 5, bound - 5, df) * ss(bottom - 7, bottom + 9, y)
    caps = ss(1342, 1392, y) * ss(472, 362, df)          # front shoulder caps
    if P['yoke_smooth'] == 2:  # sharper lateral cap fade, less blotch
        caps = ss(1350, 1392, y) * ss(438, 388, df)
    if P.get('cap_sharp'):  # clean seam edge, no red/black smudge band
        caps = ss(1352, 1384, y) * ss(452, 424, df)
    if P['yoke_smooth']:
        # Shaped yoke edge: shallow centre dip, rising over the
        # shoulder blades toward the deltoids, with a tight 14mm
        # transition (the old 44mm fade + 108mm lateral fade mixed
        # red/black into blotches across the traps/shoulders).
        # Style 2 shallows/widens the dip (style 1 was a pointy
        # tongue down the centre back).
        dip, dip_w, rise = (30, 95., 38) if P['yoke_smooth'] == 1 \
            else (P.get('yoke_dip', 14), 150., P.get('yoke_rise', 26))
        yoke_edge_y = (P['yoke_y'] - dip * np.exp(-(db / dip_w) ** 2)
                       + rise * ss(130, 310, db))
        yoke_lat = P.get('yoke_lat', 464.)
        yoke = ss(yoke_edge_y - 7, yoke_edge_y + 7, y) * (
            ss(yoke_lat, yoke_lat - 30, db) if P.get('cap_sharp')
            else ss(492, 428, db))
    else:
        yoke_edge_y = np.full(b.shape, P['yoke_y'], np.float32)
        yoke = ss(P['yoke_y'], P['yoke_y'] + 44, y) * ss(476, 368, db)          # back trap yoke only
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt = red_cloth(b - front, y, 0, P['chest_cy'],
                           web_mask=np.clip(panel + caps, 0, 1))
    # back yoke webbing radiates from back emblem instead
    rcol2, rhgt2 = red_cloth(b - back, y, 0, P['back_cy'], web_mask=yoke)
    rcol = mix(rcol, rcol2, yoke); rhgt = rhgt * (1 - yoke) + rhgt2 * yoke
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + .50 * red_mask
    # Panel piping (dark edge) + stitching just inside the red and
    # just outside on the black, following the panel boundary.
    edge = ss(.16, .02, np.abs(red_mask - .5)) * ss(P['edge_top'] + 22, P['edge_top'], y)
    col = mix(col, DARK, edge * P.get('edge_alpha', .75)); hgt -= edge * .6
    if P['yoke_smooth']:
        # Dark piping exactly on the shaped yoke boundary (the
        # generic edge piping above is suppressed this high, which
        # left the old yoke edge an undefined blur). Fades out
        # laterally where the yoke wraps into the shoulder caps.
        # Style 2 fades piping by the side seam (db~290); wider
        # fades wrapped a dark streak onto the front shoulder.
        ypipe = ss(9, 2.5, np.abs(y - yoke_edge_y)) * (
            ss(360, 300, db) if P['yoke_smooth'] == 2
            else ss(440, 350, db))
        col = mix(col, DARK, ypipe * .82); hgt -= ypipe * .55
    seam_d = np.abs(df - bound) * ss(980, 1060, y) * ss(1460, 1400, y)
    col, hgt = stitch(col, hgt, np.abs(df - (bound - 11)) + (1 - ss(980, 1060, y)) * 99 + ss(P['stitch_top'], P['stitch_top'] + 40, y) * 99, y)
    col, hgt = stitch(col, hgt, np.abs(df - (bound + 13)) + (1 - ss(980, 1060, y)) * 99 + ss(P['stitch_top'], P['stitch_top'] + 40, y) * 99, y)
    # Shoulder seam arc + side seam down the black panel.
    if P['shoulder_seam']:
        col, hgt = stitch(col, hgt, np.abs(y - (1406 - .22 * df)) + ss(360, 300, df) * 99, df)
    col, hgt = stitch(col, hgt, np.abs(df - 232) + (1 - ss(1010, 1090, y)) * 99, y, strength=.07)
    col, hgt = stitch(col, hgt, np.abs(db - 232) + (1 - ss(1010, 1090, y)) * 99, y, strength=.07)
    # Muscle AO: pec underside, ab lines, centre line (subtle).
    ao = (1 - .16 * ss(18, 5, np.abs(y - 1252)) * ss(170, 80, df)
          - .13 * ss(12, 4, np.abs(y - 1156)) * ss(125, 50, df)
          - .13 * ss(12, 4, np.abs(y - 1082)) * ss(115, 50, df)
          - .11 * ss(7, 2, df) * ss(1330, 1260, y) * ss(990, 1060, y)
          - .10 * ss(120, 40, np.abs(y - 1300)) * ss(90, 190, df) * panel
          + .07 * np.exp(-(((df - 78) / 62) ** 2 + ((y - 1328) / 58) ** 2)) * panel
          + .05 * np.exp(-(((df - 52) / 48) ** 2 + ((y - 1120) / 74) ** 2)) * panel)
    col *= ao[..., None]
    # Lat / side-panel shading: charcoal lightens toward the side
    # seam so the wide black panels model round the torso instead
    # of reading as flat cut-outs (reference sheen on the ribs).
    side_shade = (1 - panel) * ss(150, 300, df) * ss(1500, 1380, y)
    col *= (1 + .16 * side_shade)[..., None]
    # Wide red waist belt (back + sides), black hip pouches at front
    # sides with a red top stripe, panel point overlapping centre.
    belt = ss(P['belt_h'] + 5, P['belt_h'] - 4, np.abs(y - P['belt_y'])) \
        * ss(300, 240, np.minimum(df, db))
    if not P.get('belt_front', 1):  # no red belt across the front
        belt = belt * ss(120, 195, df)
    belt_col, belt_h = red_cloth(b, y, 0, P['belt_y'], spacing=26, alpha=.16)
    col = mix(col, belt_col, belt); hgt = hgt * (1 - belt) + (belt_h + .35) * belt
    rgh = rgh * (1 - belt) + .46 * belt
    pouch_cy = P['belt_y'] - P.get('pouch_slant', 0.) * (df - 140)
    pouch = ss(118, 132, df) * ss(118 + 110 * P['pouch_w'], 104 + 110 * P['pouch_w'], df) \
        * ss(P['pouch_h'] + 6, P['pouch_h'] - 6, np.abs(y - pouch_cy))
    col = mix(col, np.array(P.get('pouch_col', (.155, .155, .17)),
                            np.float32), pouch * .94); hgt += pouch * .55
    rgh = rgh * (1 - pouch) + .42 * pouch
    pstripe = pouch * ss(6, 2.5,
                         np.abs(y - (pouch_cy + P.get('pouch_stripe_y', 20.))))
    col = mix(col, RED, pstripe * .95)
    flap = pouch * ss(5, 2, np.abs(y - (pouch_cy + 3)))
    col *= (1 - .35 * flap)[..., None]; hgt -= flap * .4
    col, hgt = stitch(col, hgt, np.abs(df - 126) + (1 - pouch) * 99, y)
    # Re-assert red panel point over belt centre.
    point_w = P.get('point_w0', 83.) - 52 * ss(P['belt_y'] + 6, P['panel_bottom'] + 4, y) \
        if P.get('point_taper') else P.get('point_w0', 83.)
    point = ss(point_w + 13, point_w - 13, df) \
        * ss(P['panel_bottom'] - 6, P['panel_bottom'] + 10, y) \
        * ss(P['belt_y'] + 30, P['belt_y'] + 8, y)
    col = mix(col, rcol, point)
    # Emblems: small silver-outlined dark chest spider; large white
    # back spider.
    plane_f = 172 * np.sin((b - front) / 185)
    sd = spider_ffh(plane_f, y, P['chest_cy'], P['chest_scale'], spread=P['chest_spread'], style=P['chest_style'])
    side = ss(260, 190, df)
    col = mix(col, SILVER, ss(2.4, .7, sd) * side)
    col = mix(col, np.array(P.get('chest_fill', (.13, .13, .16)),
                            np.float32), ss(.8, -.8, sd) * side)
    hgt += ss(1.2, -1.2, sd) * side * 1.0
    rgh = rgh * (1 - ss(1.2, -1.2, sd) * side) + .30 * ss(1.2, -1.2, sd) * side
    plane_b = 172 * np.sin((b - back) / 185)
    sd = spider_ffh(plane_b * .66, y, P['back_cy'], P['back_scale'], spread=P['back_spread'], back=True, style=P['back_style'])
    side = ss(280, 200, db)
    col = mix(col, SILVER * .75, ss(2.0, .6, sd) * side)
    col = mix(col, WHITE * .96, ss(.8, -.8, sd) * side)
    hgt += ss(1.4, -1.4, sd) * side * 1.05
    rgh = rgh * (1 - ss(1.4, -1.4, sd) * side) + .32 * ss(1.4, -1.4, sd) * side
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---------------- legs ----------------
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        col, hgt = black_cloth(ang * 62, ly, rib_scale=1.3, irreg=P['leg_irreg'])  # horizontal ribs
        rgh = np.full(ang.shape, .68, np.float32)
        col *= (.90 + .22 * np.cos(ang) ** 2)[..., None]
        # diagonal thigh seam + outer stitch, knee seam
        col, hgt = stitch(col, hgt, np.abs(np.abs(ang) - 1.30) * 62, ly)
        if P['thigh_stitch']:
            col, hgt = stitch(col, hgt, np.abs(ly - (812 - 60 * np.cos(ang))), ang * 62)
        knee = ss(7, 2.5, np.abs(ly - 512)) * ss(-.5, .4, np.cos(ang))
        col *= 1 - knee[..., None] * .30; hgt -= knee * .45
        # red boot shaft, black trim band at its top edge
        top = P['boot_top'] + P.get('boot_top_amp', 15) * np.cos(ang)
        boot = ss(top + 7, top - 7, ly)
        rcol, rhgt = red_cloth(ang * 62, ly, 0, 300, spacing=26, alpha=P['boot_web'],
                               web_mask=boot)
        col = mix(col, rcol, boot); hgt = hgt * (1 - boot) + rhgt * boot
        rgh = rgh * (1 - boot) + .46 * boot
        band = ss(P.get('boot_band', 13), 5, np.abs(ly - (top + 3)))
        col = mix(col, DARK, band * .90); hgt += band * .30
        col, hgt = stitch(col, hgt, np.abs(ly - (top - 16)), ang * 62)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---------------- arms ----------------
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    col, hgt = black_cloth(ax, az * 48, rib_axis='x', rib_scale=P['arm_rib'], rib_freq_scale=.5)  # ribs across arm
    rgh = np.full(ax.shape, .66, np.float32)
    col *= (.90 + .22 * np.cos(az) ** 2)[..., None]
    # Red deltoid cap only: longer over the top of the shoulder,
    # shorter underneath; black upper arm below it (reference).
    cap_lim = P['arm_cap'] + P['cap_top'] * np.sin(az) - 14 * np.cos(az) \
        - P.get('cap_under', 0.) * ss(.2, -.8, np.sin(az)) \
        - P.get('cap_back', 0.) * ss(.2, .95, -np.cos(az))
    cap = ss(cap_lim + 4, cap_lim - 5, ax) if P.get('cap_sharp') \
        else ss(cap_lim + 12, cap_lim - 16, ax)
    rcol, rhgt = red_cloth(ax, az * 48, 210, 0, spacing=28, alpha=.22,
                           web_mask=cap)
    col = mix(col, rcol, cap); hgt = hgt * (1 - cap) + rhgt * cap
    rgh = rgh * (1 - cap) + .50 * cap
    cap_edge = ss(4.5, 1.5, np.abs(ax - cap_lim))
    col = mix(col, DARK, cap_edge * P['cap_edge']); hgt -= cap_edge * .5
    if P.get('cap_stitch', .07):
        col, hgt = stitch(col, hgt, np.abs(ax - (cap_lim + 13)), az * 48,
                          strength=P.get('cap_stitch', .07))
    # Thin diagonal double red stripes at the elbow/forearm top.
    diag = P['band_ax'] + P['diag_amp'] * np.sin(az) + 6 * np.cos(az)
    band1 = ss(P['band_w'], P['band_w'] * .45, np.abs(ax - diag))
    band2 = ss(P['band_w'] * .78, P['band_w'] * .36, np.abs(ax - (diag + 32)))
    bands = np.clip(band1 + band2, 0, 1)
    col = mix(col, RED, bands * .96); hgt += bands * .38
    rgh = rgh * (1 - bands) + .46 * bands
    col, hgt = stitch(col, hgt, np.abs(ax - (diag - 20)), az * 48)
    if P.get('forearm_wedge'):
        # Red outer-forearm panel: from the elbow bands it tapers
        # down the lateral (top in bind pose, az~1.3) edge to the
        # wrist; inner forearm stays black (reference).
        wedge_w = P.get('wedge_w', .58) \
            - (P.get('wedge_w', .58) - .16) * ss(405, 525, ax)
        wedge = ss(.14, -.04, np.abs(az - P.get('wedge_c', 1.30)) - wedge_w) \
            * ss(388, 420, ax) * ss(538, 508, ax)
        wcol, whgt = red_cloth(ax, az * 48, 460, 62, spacing=28,
                               alpha=.20, web_mask=wedge)
        col = mix(col, wcol, wedge)
        hgt = hgt * (1 - wedge) + whgt * wedge
        rgh = rgh * (1 - wedge) + .48 * wedge
    # Forearm panel seam along the outer arm + web-shooter band.
    col, hgt = stitch(col, hgt, np.abs(np.abs(az) - 1.25) * 48
                      + (1 - ss(330, 390, ax)) * 99, ax, strength=.08)
    shooter = ss(492, 503, ax) * ss(532, 521, ax)
    col = mix(col, np.array([.07, .07, .09], np.float32), shooter * .94)
    col = mix(col, RED, ss(8, 3.5, np.abs(ax - 512)) * ss(.75, .3, np.abs(az)) * .95)
    hgt += shooter * .7; rgh = rgh * (1 - shooter) + .34 * shooter
    fing = ss(P['arm_finger_x'], P['arm_finger_x'] + 22, ax)
    rcol, rhgt = red_cloth(ax, az * 48, 580, 0, spacing=25, alpha=.20,
                           web_mask=fing)
    col = mix(col, rcol, fing); hgt = hgt * (1 - fing) + rhgt * fing
    rgh = rgh * (1 - fing) + .48 * fing
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---------------- boot foot ----------------
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt = red_cloth(bx, bz, 0, 0, spacing=26, alpha=P['boot_web'])
    rgh = np.full(bx.shape, .46, np.float32)
    col *= (.80 + .30 * ss(-140, 140, bz))[..., None]
    toe = ss(6, 2, np.abs(bz - 90))
    col *= 1 - toe[..., None] * .38; hgt -= toe * .65
    col, hgt = stitch(col, hgt, np.abs(bz - 76), bx)
    sole = ss(-118, -150, bz)
    col = mix(col, RED2 * .6, sole * .8)
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---------------- gloves: black hand, red fingers ----------------
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt = black_cloth(gx, gy)
    rgh = np.full(gx.shape, .60, np.float32)
    fing = ss(P['finger_x'], P['finger_x'] + 26,
              gx + 12 * np.sin((gy - 980) / 58.))
    rcol, rhgt = red_cloth(gx, gy, 560, 980, spacing=25, alpha=.22,
                           web_mask=fing)
    col = mix(col, rcol, fing); hgt = hgt * (1 - fing) + rhgt * fing
    rgh = rgh * (1 - fing) + .48 * fing
    knuckle = ss(7, 2.5, np.abs(gx - 556)) + .6 * ss(6, 2.5, np.abs(gx - 594))
    col *= 1 - knuckle[..., None] * .30; hgt -= knuckle * .4
    col, hgt = stitch(col, hgt, np.abs(gx - (P['finger_x'] - 8)), gy)
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---------------- mask: red, fine radial webbing ----------------
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt = red_cloth(plane_x, my, 0, 1626,
                         spacing=P.get('mask_spacing', 22),
                         alpha=P['mask_web'])
    rgh = np.full(mx.shape, .50, np.float32)
    # centre seam + jaw seam stitching
    col, hgt = stitch(col, hgt, np.abs(plane_x) + (1 - ss(1660, 1720, my)) * 99,
                      my, strength=.18)
    if P['jaw_stitch']:
        col, hgt = stitch(col, hgt, np.abs(my - 1528), plane_x, strength=.18)
    put((768, 800, 256, 224), col, hgt, rgh)

    rough = np.clip(rough - np.clip(height, 0, 1.4) * .14
                    + np.clip(-height, 0, 1) * .09, .08, .92)
    # Almost no atlas grade: V3's shader gate adds only
    # sat 1.08 / contrast 1.04 (V2 double-graded sat 1.22/1.10
    # on top of its atlas grade and crushed to scarlet/near-black).
    img = grade(img, sat=1.02, contrast=1.02)
    return (np.clip(img, 0, 1).astype(np.float32),
            np.clip(height, -1.2, 1.8).astype(np.float32),
            rough.astype(np.float32))

def render(atlas, prefix):
    """method-gentex.render_views + proposed V3 lens overlay (smaller
    slanted teardrop, thick tapering frame, convex gloss), with the
    V3 gated shader grade (sat 1.08 / contrast 1.04) applied to the
    preview so colours judge as in game."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    preview = grade(atlas, sat=1.08, contrast=1.04)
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
        sd = lens_sd_v3(np.abs(mx) - 36, my - 1632)
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        # Thick tapering frame: widest at the top/outer brow,
        # thinning to the inner lower point (reference).
        frame_w = 4.2 + 3.4 * ss(-18, 22, my - 1632) \
            + 1.6 * ss(0, 20, np.abs(mx) - 36)
        # The smaller V3 lens reveals the render geometry's white
        # eye pigment below it; in game maskPaint's base is red
        # cloth there, so paint that crescent back to mask red.
        eye = head & (sd < frame_w + 11) & (im.mean(2) > .60)
        im[eye] = [.42, .045, .06]
        ring = head & (sd < frame_w) & (sd >= -.5)
        im[ring] = [.015, .015, .022]
        lens = head & (sd < -.5)
        # Convex gloss: brighter upper-inner, soft highlight spot.
        gloss = .86 + .14 * ss(-20, 22, my - 1632) \
            + .10 * np.exp(-(((np.abs(mx) - 30) / 11) ** 2
                             + ((my - 1646) / 13) ** 2))
        im[lens] = np.clip(gloss[lens, None]
                           * np.array([.96, .98, 1.02], np.float32), 0, 1)
        Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    n = FINAL_ITER if (args.final or args.iter is None) else args.iter
    atlas, height, rough = paint(ITERS[n])
    print(f'iter{n} atlas', atlas.shape, atlas.dtype,
          'range', float(atlas.min()), float(atlas.max()),
          'height', height.shape, float(height.min()), float(height.max()),
          'rough', rough.shape, float(rough.min()), float(rough.max()))
    if args.final:
        outdir = os.path.join(ROOT, 'out/methods/v3')
        os.makedirs(outdir, exist_ok=True)
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(outdir, 'ffhv3-atlas.png'))
        print('atlas preview', os.path.join(outdir, 'ffhv3-atlas.png'))
    if args.render:
        prefix = 'v3-ffh-final-spidermiles' if args.final \
            else f'v3-ffh-iter{n}-spidermiles'
        for p in render(atlas, prefix):
            print('render', p)

if __name__ == '__main__':
    main()

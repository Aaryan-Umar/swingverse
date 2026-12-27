#!/usr/bin/env python3
"""V3 Iron Spider painter (Dev proof beside V2), matched to Nathan's
reference ~/workspace/user/media_library/image/image-9c7551dd.png
(measured visually, never copied). Forked from v2-iron.py.

  python3 scripts/suit-bake/v3-iron.py --iter 1 --render
  python3 scripts/suit-bake/v3-iron.py --final --render

Reference colour blocking (image-9c7551dd, game Iron Spider):
  * SOLID metallic GOLD spider: shield body on the chest, top legs
    sweeping to pale-gold shoulder tips, mid legs to the arms, and
    long segmented gold columns down both sides of the red abs to
    gold waist blocks (V2 painted a navy spider with gold outline
    -- the opposite of this reference);
  * RED mask, traps/shoulders, centre abs column, diagonal forearm
    stripes, fingers and boots (black toe caps);
  * textured slate-NAVY pec/side panels, arms and legs with panel
    seams and red piping, black knee pads with red trim;
  * white angular lenses in a black frame; fine subtle webbing.
Atlas grade is nearly removed (sat 1.02/contrast 1.02); the gated
shader grade for method 31 adds only sat 1.08/contrast 1.04, so
the red does not double-grade to scarlet. Navy/red cloth carries
the real CC0 ambientCG Fabric085 tile (as FFH V3). All artwork
procedural; no copied textures. Writes only
out/shots-suits/v3-iron-*.png and out/methods/v3/ironv3-atlas.png.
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
# ---- V3 fork (reference image-9c7551dd) ----
# iter1: solid metallic-gold spider (shield body, shoulder legs,
# long columns to gold waist blocks), red shoulders/traps, slate
# navy + Fabric085 cloth, deep crimson with the atlas grade nearly
# removed, black knee pads, navy forearms with red diagonal
# stripes, navy glove backs/red fingers, red boots/black toes.
_V2 = ITERS[16]
ITERS = {1: dict(_V2,
    navy=(.042, .066, .140), navy_hi=(.066, .098, .185),
    navy_dark=(.020, .034, .082), red=(.50, .042, .052),
    red_dark=(.34, .028, .038), gold=(.70, .46, .15),
    abs_half=66.0, trim_w=2.6, web_alpha=.15,
    rough_navy=.44, rough_red=.34, rough_gold=.16,
    spider_outline=3.0, boot_top=438.0)}
# iter2 (from iter1 renders): gold was pale flat yellow, body an
# egg spiking into the neck, columns/waist blocks slabs, red
# shoulder caps hidden by the arm chart, back column tips dangled
# below the waldoes, fingers stayed navy. -> deeper bronze gold
# with stronger rim, lower angular shield body, thinner legs and
# columns, smaller waist blocks, red deltoid on the arm chart,
# back gold clipped under the waldoes, wider arm stripes.
ITERS[2] = dict(ITERS[1], gold=(.60, .385, .125), waldo_w=17.0,
                navy=(.050, .076, .155), navy_hi=(.076, .110, .200))
# iter3 (from iter2): waist-block highlight mask was inverted
# (ss(1012,1044,y) is 1 over the whole upper torso -- the tan pec
# wash), body still egg-like with a chevron groove, gold spikes
# at the neck from the top-leg roots, deltoid red only a stripe,
# legs too dark/smooth, boot toe red. -> mask fixed, wider
# angular shield, top legs lowered, deeper bronze, narrower
# columns, red deltoid widened, slate navy lifted with stronger
# fabric/rib, light panel piping, black toe in the leg chart,
# fine pale webbing on the red abs.
ITERS[3] = dict(ITERS[2], gold=(.55, .34, .11),
                navy=(.062, .092, .175), navy_hi=(.092, .128, .222),
                navy_dark=(.030, .050, .110))
# iter4 polish (from iter3): gold still mustard-flat, pale tip
# streak across the traps, deltoid red blotchy, elbow red
# squiggle, waist blocks glowing at the bevel, navy rib period
# aliased away at render scale, toe still red. -> darker bronze,
# tip narrowed to the deltoid point, sharper deltoid edge, elbow
# groove instead of a diagonal ring, coarser rib, toe extended.
ITERS[4] = dict(ITERS[3], gold=(.50, .30, .10))
# iter5 (refinement vs image-9c7551dd): gold read flat mustard-
# bronze -> brighter gold base with pale core, dark bronze rim,
# diagonal sheen streak and lower roughness so plate reads metal;
# shield body widened (~1/3 chest, lower point) with thicker top
# legs and columns moved outboard framing a wider red abs column;
# navy desaturated royal->slate; red deltoid extended on the arm
# chart (shoulders read navy with a red smudge); knee pads
# lightened from black blobs; forearm bands thinned; navy rib
# barcode quietened.
ITERS[5] = dict(ITERS[4],
    gold=(.62, .40, .14), rough_gold=.10, abs_half=74.0,
    navy=(.055, .075, .135), navy_hi=(.082, .102, .168),
    navy_dark=(.026, .040, .082), shield_wide=1, rib_amp=.07)
# iter6 (from iter5 sheet): shield washed pale yellow (sheen+core
# too strong) and red deltoid became an upper-arm blob with a
# gradient edge. -> sheen/core halved, gold base a step deeper,
# shield lower body shaded bronze, deltoid pulled back to the
# shoulder with a sharp edge, lower columns tapered thinner.
ITERS[6] = dict(ITERS[5], gold=(.58, .37, .13), gold_tame=1)
# iter7 (from iter6 sheet): red deltoid still blobbed down the
# front upper arm (reference upper arm is navy, red is the
# shoulder cap top only) -> delt restricted to top/front-upper
# quadrant of the arm chart; gold columns shaded bronze below
# the chest so they stop reading as bright parallel ribcage.
ITERS[7] = dict(ITERS[6], delt_top=1)
# iter8 (gold refinement vs image-9c7551dd): iter7 gold read flat
# saturated mustard/bronze. Measured ref gold is desaturated antique
# brass (B/R ~0.55 mid, ~0.85 in highlights vs iter7 ~0.21), darker
# mids (shield lum median .41 vs .54), near-white specular streaks
# (p90 lum .73-.88 vs .60) and near-black plate shadows, waist block
# darkest of all. -> desaturated darker base, value-curve remap,
# bright bevel ring inside the dark rim, narrow vertical specular
# streaks down the columns, facet blotch, near-white shoulder tips,
# dark waist blocks with a bright top bevel, lower gold roughness.
ITERS[8] = dict(ITERS[7], gold=(.50, .355, .175), rough_gold=.07,
                gold_metal=1)
# iter9 (from iter8 sheet): overshot to pale cream/bone -- bevel +
# streaks covered the whole narrow legs, shield washed out, waist
# top bevel a bright slab. Ref mid gold is still clearly golden-
# brown; highlights are small areas only. -> desat halved, darker
# value curve, bevel/streaks narrower and weaker, richer base,
# waist bevel thinner/dimmer. Contrast structure kept.
ITERS[9] = dict(ITERS[8], gold=(.54, .37, .16), gold_metal=2)
# iter10 (from iter9 sheet): medians/B-R now near ref (shield lum
# .434 vs .411, B/R .37 vs .53; was .539/.21) but shield highlights
# missing (p90 .56 vs ref .83), green a touch high (tan-grey), waist
# top still a bright slab. -> smaller stronger shield specular +
# bright shield crown, less green in warm/HI, dimmer waist bevel,
# stronger facet contrast. Median should stay put.
ITERS[10] = dict(ITERS[9], gold_metal=3)
# iter11 (further refinement vs image-9c7551dd): two thin separated
# gold columns per side read as a pale tan ribcage; ref has ONE thick
# dark-bronze column per side (groove only), shield body lower/wider
# under a red neck, thicker angular top legs to white shoulder tips,
# wider vivid-red abs, slate (not near-black) navy legs, bigger grey
# knee armour with layered chevrons and a longer navy shin before the
# red boot, red arm piping/forearm panel. Gold re-saturated toward
# golden-brown and mids darkened (pale bone -> bronze plate).
ITERS[11] = dict(ITERS[10], refine=1, gold=(.47, .305, .125),
    red=(.58, .045, .050), abs_half=82.0, boot_top=408.0,
    navy=(.066, .086, .146), navy_hi=(.096, .118, .184),
    navy_dark=(.032, .048, .092))
# iter12 (from iter11 sheet): merged columns/red/knee closer, but
# shield+top legs merged into a pale gold yoke hiding the red
# shoulders, white tips streaked over the shoulder tops, gold still
# khaki-tan. -> compact shield, top legs thinner and lowered so red
# shoulder caps show above them, tips moved to the leg ends on the
# shoulder front, saturated bronze (richer core, darker rim, less
# cream), waist blocks darker, navy lifted to slate.
ITERS[12] = dict(ITERS[11], refine=2, gold=(.52, .325, .105),
    navy=(.076, .096, .156), navy_hi=(.110, .130, .202),
    navy_dark=(.038, .056, .104))
# iter13 (from iter12 sheet): bronze gold/columns/shield now match
# ref blocking; white shoulder tips still render as huge streaks on
# the shoulder tops, back arms too red (piping + forearm panel),
# waist-block tops still tan slabs, legs still near-black.
# -> tips shrunk to small front segments, arm red thinned/narrowed,
# waist blocks darker, leg slate lifted in the leg chart.
ITERS[13] = dict(ITERS[12], refine=3)
# iter14 (refinement vs image-9c7551dd): iter13 shield/columns were
# far too wide and tan, hiding the navy pecs and red shoulders; red
# abs read as a wide brick. Ref: compact sternum shield, narrow dark
# bronze columns framing a narrower webbed red abs, large navy pecs
# with red piping outside the columns, big red shoulder caps above
# a white-tipped top leg, wide dark waist blocks, slate legs.
ITERS[14] = dict(ITERS[13], refine=4, gold=(.46, .285, .095),
    red=(.62, .050, .055), abs_half=64.0,
    navy=(.068, .088, .142), navy_hi=(.100, .120, .180),
    navy_dark=(.034, .050, .092))
# iter15 (from iter14 sheet): chest proportions/pecs/red shoulders
# now match ref blocking, but red deltoid flooded the upper arms
# (ref: navy upper arm), white tip streaked the whole shoulder,
# columns/shield still tan with a ribcage centre groove, waist
# blocks tall brown slabs, abs web read as a white target.
# -> delt back to cap only, tip shortened/dimmed, gold darkened to
# dark bronze with weaker core, centre groove hairline, waist
# blocks short/dark, abs web halved, leg slate lifted.
ITERS[15] = dict(ITERS[14], refine=5, gold=(.40, .245, .082))
# iter16 (refinement vs image-9c7551dd, from iter15 front/chest):
# biggest gaps were navy shoulders with a pale horizontal streak
# (ref: large RED shoulder caps above an angular white-tipped top
# leg), tan oval shield + double tan tube columns reading as a
# ribcage (ref: compact dark-bronze faceted shield, ONE dark
# column per side), bright red abs brick, near-black smooth navy
# legs/arms, small black knee pads, boot top too high, mask web
# grid too strong. -> red caps enlarged (torso cap + arm delt to
# ax308 front/top quadrant only, black trim at its edge), top leg
# thinner/angled with a short tip segment, shield narrower-topped,
# column centre groove + second specular streak removed and
# columns shaded darker bronze, abs narrower/deeper with faint
# web, navy lifted to slate, angular red pec piping, larger grey
# knee armour, boot top lowered, forearm red panel widened.
ITERS[16] = dict(ITERS[15], refine=6, gold=(.38, .230, .075),
    red=(.56, .042, .048), abs_half=58.0, boot_top=392.0,
    web_alpha=.10, rib_amp=.09,
    navy=(.075, .095, .150), navy_hi=(.115, .135, .195),
    navy_dark=(.040, .058, .105))
# iter17 (from iter16 sheet): shield shrank to a tan bowtie, pale
# tip still streaked the shoulder, red delt splodged the outer arm
# (arm-chart ay: 0=front, 75=top, 151=back, so the cap is the
# ay -10..95 quadrant), and the columns were STILL two tubes --
# the two lower legs never overlapped (3mm gap + bevel outlines).
# -> ONE wide lower leg per side (single dark-bronze column),
# shield back up a step, tip shortened to the leg end and dimmed,
# bevel/sheen cut, delt restricted to front/top quadrant with a
# trim groove at its edge, abs deeper/narrower with softer
# grooves, pec piping moved inboard, knee armour lifted to grey,
# boot top lowered again, front arm piping + elbow band added.
ITERS[17] = dict(ITERS[16], refine=7, gold=(.42, .260, .090),
    red=(.52, .038, .045), abs_half=56.0, boot_top=372.0,
    web_alpha=.06,
    navy=(.085, .105, .160), navy_hi=(.130, .150, .210),
    navy_dark=(.046, .064, .112))
# iter18 (from iter17 sheet): single column/knee/slate navy landed,
# but the pale streak still ran the whole shoulder (thin top leg
# is all core+bevel+sheen) and the red cap was a sliver -- geometry
# check: front shoulder x140-253 is TORSO chart, and the navy band
# under the cap + top leg cover it (ref: red cap down to a black
# trim above the navy upper arm). -> band painted red, top-leg
# sheen/crown/core cut, tip shrunk to the leg end, gold base
# darker with a stronger shield specular, abs filled deeper than
# mask/boot red, waist block darker with no split groove, forearm
# diagonal bands narrowed, boot top flattened/strap softened.
ITERS[18] = dict(ITERS[17], refine=8, gold=(.36, .220, .075))
# iter19 (from iter18 sheet): red caps/single dark columns landed;
# brown slabs under the waist blocks traced to the waist 'low'
# face mix ss(1024,1008,y) having no lower bound -- it painted
# brown down the whole pelvis. -> bounded to the block strip;
# tip dimmed/shrunk again, cap band a shade deeper, abs web
# nearly removed, abs grooves softer.
ITERS[19] = dict(ITERS[18], refine=9)
# iter20 (refinement vs image-9c7551dd, from iter19 front/chest):
# emblem read as thick matte-brown tubes framing a narrow red
# brick; ref shield is compact polished gold, top legs are large
# white/silver angular zigzags over the red shoulders, columns
# narrower and darker bronze, red abs wider with visible pale
# webbing, waist blocks wide belt plates, pec piping bolder/
# angular, forearm red diagonal larger, knee armour greyer.
# -> shield widened/flattened, column half-width 26->21 moved
# outboard for abs_half 56->68, top leg thickened with a big
# near-white outer segment, gold base brightened but columns
# shaded darker below the chest, abs web restored, waist blocks
# widened, arm diagonal bands widened, slate navy lifted.
ITERS[20] = dict(ITERS[19], refine=10, gold=(.54, .355, .135),
    red=(.58, .044, .050), abs_half=68.0, web_alpha=.10,
    navy=(.088, .108, .162), navy_hi=(.135, .152, .212))
# iter21 (from iter20 sheet): wider webbed abs / narrower dark
# columns / wide waist blocks landed, but the white top-leg
# segment collapsed to a thin stripe on the shoulder top (trap
# slope compresses chart-y) and the shield stayed matte brown
# with tube-like column highlights. -> top leg lowered onto the
# shoulder front (white segment with it), mid leg dropped clear,
# shield core/specular up, column bevel/specular flattened,
# abs web halved, waist blocks darker with a lit top edge,
# leg slate lifted in the leg chart.
ITERS[21] = dict(ITERS[20], refine=11, web_alpha=.07)
# iter22 (from iter21 sheet): white top-leg band landed but read
# as one clean stripe (ref: segmented white/gold zigzag), mid
# leg a thick horizontal bar, waist blocks still tan slabs.
# -> white dimmed a step with dark segment breaks across it,
# mid leg thinned, waist fill darkened further.
ITERS[22] = dict(ITERS[21], refine=12)
FINAL_ITER = 22  # refinement round (iter20-22 vs image-9c7551dd)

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
    st.fill(du_f, y, red_col, RED * .80 if P.get('refine', 0) > 7 else RED, RR, .30, seed=3.0)
    # abs segmentation: curved grooves + centre line, slight per-row tint
    for i, gy in enumerate((1318, 1246, 1174, 1102)):
        st.groove(du_f, y, [(-ah * .94, gy + 5), (0, gy - 4),
                            (ah * .94, gy + 5)], w=2.0 if P.get('refine', 0) > 3 else 3.0, depth=.16 if P.get('refine', 0) > 8 else .20 if P.get('refine', 0) > 6 else .38)
        band = ss(gy + 34, gy + 4, y) * ss(gy - 30, gy - 62, y) \
            * ss(ah + 4, ah - 12, np.abs(du_f))
        st.col *= (1 + (.045 if i % 2 else -.02) * band)[..., None]
    st.groove(du_f, y, [(0, 1330), (0, 1024)], w=2.0, depth=.14 if P.get('refine', 0) > 6 else .26)
    abs_web = L.radial_web(du_f, y, 0, 1270, 44) \
        * ss(ah + 8, ah - 8, np.abs(du_f)) * ss(1006, 1050, y) \
        * ss(1424, 1380, y)
    st.col = mix(st.col, np.array([.78, .52, .48], np.float32),
                 abs_web * (.08 if P.get('refine', 0) > 10 else .14 if P.get('refine', 0) > 9 else .02 if P.get('refine', 0) > 8 else .05 if P.get('refine', 0) > 5 else .20 if P.get('refine', 0) == 4 else .10))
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
            cap = mir([(48, 1520), (212, 1504), (270, 1446), (262, 1376),
                       (202, 1418), (100, 1450), (54, 1484)]
                      if P.get('refine', 0) > 5 else
                      [(58, 1520), (196, 1506), (258, 1452), (252, 1388),
                       (196, 1428), (104, 1458), (62, 1486)], sgn)
            st.fill(du, y, cap, RED, RR, .26, seed=13 + sgn)
            # navy band under the red deltoid, black keyline + a
            # thin gold line along its top edge (reference trim)
            band = mir([(202, 1418), (262, 1376), (254, 1338),
                        (202, 1374), (156, 1398)]
                       if P.get('refine', 0) > 5 else
                       [(196, 1428), (252, 1388), (246, 1346),
                        (196, 1382), (150, 1406)], sgn)
            st.fill(du, y, band,
                    RED * .90 if P.get('refine', 0) > 8 else
                    RED if P.get('refine', 0) > 7 else NAVY_D,
                    RR if P.get('refine', 0) > 7 else RN, .20,
                    seed=14 + sgn)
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
    SPIDER_BODY = [(0, 1458), (46, 1452), (72, 1426), (74, 1392),
                   (56, 1360), (24, 1344), (0, 1338), (-24, 1344),
                   (-56, 1360), (-74, 1392), (-72, 1426), (-46, 1452)]
    # (polyline points right side, half-width per segment, tapering
    # to a near-point at the free tip)
    SPIDER_LEGS = [
        ([(26, 1442), (84, 1460), (150, 1464), (216, 1446),
          (264, 1418)], [16, 15, 13, 6]),
        ([(52, 1396), (128, 1392), (200, 1372), (252, 1336)],
         [15, 13, 5]),
        ([(54, 1366), (110, 1340), (136, 1296), (136, 1180),
          (134, 1066), (132, 1042)],
         [16, 17, 17, 17, 15]),
        ([(34, 1348), (74, 1320), (86, 1240), (86, 1120),
          (88, 1046)], [15, 16, 16, 14]),
    ]
    if P.get('shield_wide'):
        SPIDER_BODY = [(0, 1462), (58, 1456), (92, 1428), (94, 1388),
                       (70, 1352), (30, 1332), (0, 1324), (-30, 1332),
                       (-70, 1352), (-94, 1388), (-92, 1428), (-58, 1456)]
        SPIDER_LEGS = [
            ([(30, 1446), (96, 1468), (168, 1466), (232, 1440),
              (272, 1412)], [20, 19, 16, 7]),
            ([(64, 1398), (140, 1394), (212, 1370), (258, 1332)],
             [17, 15, 6]),
            ([(66, 1362), (122, 1336), (148, 1292), (148, 1180),
              (146, 1066), (144, 1042)], [17, 17, 16, 16, 15]),
            ([(42, 1344), (84, 1316), (96, 1240), (96, 1120),
              (98, 1046)], [16, 16, 15, 14]),
        ]
    if P.get('gold_tame'):
        SPIDER_LEGS[2] = (SPIDER_LEGS[2][0], [17, 16, 14, 13, 12])
        SPIDER_LEGS[3] = (SPIDER_LEGS[3][0], [16, 15, 13, 12])
    if P.get('refine'):
        # lower, wider shield; thick angular top leg; ONE merged
        # thick column per side (inner/outer legs overlap, centre
        # groove at x=124 separates them visually as in ref)
        SPIDER_BODY = [(0, 1450), (62, 1444), (102, 1418), (106, 1378),
                       (78, 1342), (34, 1324), (0, 1316), (-34, 1324),
                       (-78, 1342), (-106, 1378), (-102, 1418), (-62, 1444)]
        SPIDER_LEGS = [
            ([(34, 1436), (104, 1452), (178, 1448), (238, 1424),
              (276, 1396)], [23, 22, 18, 8]),
            ([(72, 1388), (148, 1380), (218, 1352), (260, 1316)],
             [19, 16, 7]),
            ([(72, 1354), (124, 1328), (142, 1288), (142, 1180),
              (140, 1066), (138, 1044)], [19, 19, 18, 18, 16]),
            ([(46, 1336), (94, 1310), (106, 1240), (106, 1120),
              (108, 1048)], [18, 18, 17, 16]),
        ]
    if P.get('refine', 0) > 1:
        SPIDER_BODY = [(0, 1446), (54, 1440), (90, 1414), (94, 1376),
                       (68, 1340), (30, 1322), (0, 1314), (-30, 1322),
                       (-68, 1340), (-94, 1376), (-90, 1414), (-54, 1440)]
        SPIDER_LEGS[0] = ([(30, 1428), (100, 1438), (176, 1428),
                           (236, 1402), (274, 1372)], [19, 18, 15, 7])
        SPIDER_LEGS[1] = ([(66, 1382), (144, 1372), (216, 1342),
                           (258, 1306)], [17, 14, 6])
    if P.get('refine', 0) > 3:
        SPIDER_BODY = [(0, 1448), (40, 1442), (64, 1418), (66, 1384),
                       (48, 1350), (22, 1330), (0, 1322), (-22, 1330),
                       (-48, 1350), (-66, 1384), (-64, 1418), (-40, 1442)]
        SPIDER_LEGS = [
            ([(24, 1428), (84, 1438), (156, 1432), (220, 1408),
              (268, 1378)], [16, 15, 13, 6]),
            ([(46, 1386), (118, 1378), (188, 1350), (240, 1318)],
             [14, 12, 5]),
            ([(50, 1352), (92, 1328), (108, 1288), (108, 1180),
              (106, 1066), (104, 1044)], [15, 15, 14, 14, 13]),
            ([(32, 1338), (68, 1314), (78, 1240), (78, 1120),
              (80, 1048)], [14, 14, 13, 12]),
        ]
    if P.get('refine', 0) > 5:
        # compact angular shield (narrow top, pointed bottom),
        # thinner angled top leg, mid leg dropped clear of it,
        # lower legs closer together so they merge into ONE
        # column per side framing the narrower abs
        SPIDER_BODY = [(0, 1444), (36, 1438), (58, 1414), (60, 1382),
                       (44, 1348), (20, 1328), (0, 1320), (-20, 1328),
                       (-44, 1348), (-60, 1382), (-58, 1414), (-36, 1438)]
        SPIDER_LEGS = [
            ([(22, 1426), (82, 1448), (152, 1446), (216, 1424),
              (264, 1390)], [14, 13, 11, 5]),
            ([(42, 1382), (114, 1372), (184, 1344), (238, 1312)],
             [13, 11, 5]),
            ([(46, 1350), (88, 1326), (102, 1286), (102, 1180),
              (100, 1066), (98, 1044)], [15, 15, 14, 14, 13]),
            ([(30, 1336), (62, 1312), (72, 1240), (72, 1120),
              (74, 1048)], [14, 14, 13, 12]),
        ]
    if P.get('refine', 0) > 6:
        SPIDER_BODY = [(0, 1448), (40, 1442), (64, 1416), (66, 1384),
                       (48, 1350), (22, 1330), (0, 1322), (-22, 1330),
                       (-48, 1350), (-66, 1384), (-64, 1416), (-40, 1442)]
        SPIDER_LEGS = [
            ([(24, 1432), (86, 1450), (154, 1446), (216, 1422),
              (262, 1390)], [16, 15, 12, 6]),
            ([(46, 1384), (118, 1374), (186, 1346), (240, 1314)],
             [14, 12, 5]),
            # ONE wide column per side (reference), not two tubes
            ([(40, 1342), (78, 1316), (88, 1240), (88, 1120),
              (90, 1048)], [19, 25, 26, 24]),
        ]
    if P.get('refine', 0) > 9:
        # compact polished shield, thick angular top leg, ONE
        # narrower dark column per side framing wider red abs
        SPIDER_BODY = [(0, 1446), (46, 1440), (74, 1414), (76, 1378),
                       (54, 1344), (24, 1328), (0, 1320), (-24, 1328),
                       (-54, 1344), (-76, 1378), (-74, 1414), (-46, 1440)]
        SPIDER_LEGS = [
            ([(26, 1428), (90, 1444), (158, 1438), (220, 1414),
              (264, 1382)], [18, 17, 15, 7]),
            ([(50, 1382), (122, 1372), (192, 1344), (242, 1312)],
             [14, 12, 5]),
            ([(44, 1338), (84, 1312), (94, 1240), (94, 1120),
              (96, 1048)], [18, 22, 21, 20]),
        ]
    if P.get('refine', 0) > 10:
        SPIDER_LEGS[0] = ([(26, 1416), (90, 1426), (158, 1418),
                           (220, 1394), (264, 1362)], [18, 17, 15, 7])
        SPIDER_LEGS[1] = ([(50, 1366), (122, 1356), (192, 1330),
                           (242, 1298)], [13, 11, 5])
    if P.get('refine', 0) > 11:
        SPIDER_LEGS[1] = (SPIDER_LEGS[1][0], [11, 9, 4])
    def spider_sdf(du, yoff=0.0, xs=1.0):
        body = [(x * xs, yy + yoff) for x, yy in SPIDER_BODY]
        d = poly_sdf(du, y, body)
        for pts, widths in SPIDER_LEGS:
            for sgn in (1, -1):
                pp = [(sgn * x * xs, yy + yoff) for x, yy in pts]
                for (ax, ay), (bx, by), w in zip(pp, pp[1:], widths):
                    d = np.minimum(d, seg_d(du, y, ax, ay, bx, by) - w)
        return d
    GOLD_HI = np.array([.86, .54, .20] if P.get('refine', 0) > 1 else [.92, .68, .40] if P.get('gold_metal', 0) > 2 else [.90, .70, .38] if P.get('gold_metal', 0) > 1 else [.94, .78, .50] if P.get('gold_metal') else
                       [.88, .64, .26] if P.get('shield_wide') else [.80, .56, .22], np.float32)
    GOLD_D = np.array([.10, .058, .020] if P.get('refine', 0) > 1 else [.145, .095, .045] if P.get('gold_metal') else
                      [.26, .15, .04] if P.get('shield_wide') else [.30, .185, .05], np.float32)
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
        if not front:  # back columns end under the waldo housings
            gold_m = gold_m * ss(1106, 1156, y)
        st.apply(gold_m, GOLD, du, y, RG, .52, seed=seed)
        core = ss(-4, -20, d)
        st.col = mix(st.col, GOLD_HI, gold_m * core * (.34 if P.get('refine', 0) > 10 else .20 if P.get('refine', 0) > 9 else .04 if P.get('refine', 0) > 7 else .08 if P.get('refine', 0) > 5 else .12 if P.get('refine', 0) > 4 else .24 if P.get('refine') else .42 if P.get('shield_wide') else .38))
        rim = ss(-13, -2.5, d) * gold_m
        st.col = mix(st.col, GOLD_D, rim * (.78 if P.get('shield_wide') else .68))
        brush = .5 + .5 * np.sin(du * 2.4 + 6.0 * blotch(du * .3, y * .3, seed))
        if P.get('shield_wide'):  # diagonal specular sheen across plate
            sheen = np.exp(-(((du - .30 * (y - 1260)) / 58.0) ** 2)) * gold_m
            st.col = mix(st.col, np.array([1.0, .86, .52], np.float32),
                         sheen * (.04 if P.get('refine', 0) > 7 else .13 if P.get('gold_tame') else .30))
            sheen2 = np.exp(-(((du + .30 * (y - 1260)) / 58.0) ** 2)) * gold_m
            st.col = mix(st.col, np.array([1.0, .86, .52], np.float32),
                         sheen2 * (.02 if P.get('refine', 0) > 7 else .07 if P.get('gold_tame') else .18))
        st.col *= (1 + gold_m * (.10 * brush - .05)
                   + gold_m * .10 * ss(1020, 1480, y))[..., None]
        st.hgt += gold_m * core * .16
        st.rgh = st.rgh * (1 - gold_m) + (RG + .10 * rim) * gold_m
        if front and P.get('delt_top'):  # bronze columns below chest
            st.col = mix(st.col, GOLD_D, gold_m * ss(1320, 1080, y) * (.62 if P.get('refine', 0) > 9 else .46 if P.get('refine', 0) > 5 else .24))
        if front and P.get('gold_tame'):  # bronze shade low on shield
            st.col = mix(st.col, GOLD_D, gold_m * ss(1410, 1336, y)
                         * ss(110, 70, np.abs(du)) * .38)
        if P.get('gold_metal'):
            # Antique-brass remap: desaturate toward warm luminance
            # (ref B/R ~0.55, highlights ~0.85), darken mids while
            # keeping highlights, so plate stops reading as flat
            # saturated paint.
            lum = (st.col @ np.array([.299, .587, .114], np.float32))[..., None]
            warm = lum * np.array([1.12, .82 if P.get('refine', 0) > 1 else .90 if P.get('refine') else .94 if P['gold_metal'] < 3 else .88, .26 if P.get('refine', 0) > 1 else .40 if P.get('refine') else .70 if P['gold_metal'] < 2 else .55], np.float32)
            remap = mix(st.col, warm, np.full(gold_m.shape, .42 if P['gold_metal'] < 2 else .22, np.float32))
            remap = remap * ((.58 + .62 * np.clip(lum, 0, 1)) if P['gold_metal'] < 2 else (.38 + .56 * np.clip(lum, 0, 1)) if P.get('refine') else (.46 + .58 * np.clip(lum, 0, 1)))
            st.col = mix(st.col, np.clip(remap, 0, 1), gold_m)
            # Facet variation: broad blotch + fine vertical streaks
            # (brushed plate catching light unevenly, not a fill).
            facet = blotch(du * .055, y * .055, seed + 7.0)
            streak = np.sin(du * 1.65 + 7.0 * blotch(du * .18, y * .18, seed))
            st.col *= (1 + gold_m * ((.16 if P['gold_metal'] < 3 else .21) * facet + .05 * streak))[..., None]
            # Bright bevel ring just inside the dark rim: plate
            # edges catch the light in the reference.
            bevel = (ss(-2.5, -6.5, d) * ss(-17.0, -10.0, d) if P['gold_metal'] < 2 else ss(-2.0, -5.0, d) * ss(-11.0, -7.0, d)) * gold_m
            st.col = mix(st.col, np.array([.97, .86, .62], np.float32),
                         bevel * (.55 if P['gold_metal'] < 2 else .03 if P.get('refine', 0) > 10 else .06 if P.get('refine', 0) > 6 else .18 if P.get('refine') else .30))
            st.rgh = st.rgh * (1 - bevel) + .05 * bevel
            # Narrow specular streaks: down each column centre and
            # diagonally across the shield, near-white warm.
            adu = np.abs(du)
            sw = 7.0 if P['gold_metal'] < 2 else 4.5
            c1, c2 = (78, 108) if P.get('refine', 0) > 3 else (93, 141)
            col_streak = (np.exp(-(((adu - (94 if P.get('refine', 0) > 9 else 88)) / sw) ** 2))
                          if P.get('refine', 0) > 5 else
                          np.exp(-(((adu - c1) / sw) ** 2))
                          + np.exp(-(((adu - c2) / sw) ** 2))) \
                * ss(1330, 1260, y) * ss(1030, 1100, y) * gold_m
            shield_streak = np.exp(-(((du + .42 * (y - 1400)) / (26.0 if P['gold_metal'] < 2 else 15.0 if P['gold_metal'] < 3 else 11.0)) ** 2)) \
                * ss(1470, 1430, y) * ss(1320, 1360, y) * gold_m
            spec = np.clip(col_streak * .75 + shield_streak * (.8 if P['gold_metal'] < 3 else 1.5), 0, 1)
            st.col = mix(st.col, np.array([1.0, .93, .78], np.float32),
                         spec * (.72 if P['gold_metal'] < 2 else .30 if P.get('refine', 0) > 10 else .55 if P.get('refine', 0) > 7 else .38))
            st.rgh = st.rgh * (1 - spec) + .04 * spec
            st.hgt += bevel * .10
            if P['gold_metal'] > 2 and front:
                crown = ss(1418, 1452, y) * ss(96, 38, adu) * gold_m
                st.col = mix(st.col,
                             np.array([.98, .88, .62], np.float32),
                             crown * (.30 if P.get('refine', 0) > 10 else .08 if P.get('refine', 0) > 7 else .20 if P.get('refine') else .38))
        # body plate detail: cephalothorax groove + centre seam
        if front:
            st.groove(du, y, [(-52, 1418), (0, 1426), (52, 1418)], w=2.4, depth=.34)
            st.groove(du, y, [(0, 1452), (0, 1350)], w=1.8, depth=.26)
            for sgn in (1, -1):
                st.groove(du, y, [(sgn * 58, 1396), (sgn * 34, 1362)],
                          w=2.2, depth=.30)
        # pale-gold shoulder tips (reference top legs end in
        # near-white gold points over the deltoids)
        for sgn in (1, -1):
            tip = ([(sgn * 140 * xs, 1440 + yoff), (sgn * 204 * xs, 1418 + yoff),
                    (sgn * 264 * xs, 1362 + yoff), (sgn * 246 * xs, 1344 + yoff),
                    (sgn * 192 * xs, 1378 + yoff), (sgn * 146 * xs, 1396 + yoff),
                    (sgn * 132 * xs, 1418 + yoff)]
                   if P.get('refine', 0) > 10 else
                   [(sgn * 146 * xs, 1452 + yoff), (sgn * 206 * xs, 1430 + yoff),
                    (sgn * 264 * xs, 1382 + yoff), (sgn * 248 * xs, 1366 + yoff),
                    (sgn * 196 * xs, 1398 + yoff), (sgn * 150 * xs, 1418 + yoff),
                    (sgn * 138 * xs, 1438 + yoff)]
                   if P.get('refine', 0) > 9 else
                   [(sgn * 238 * xs, 1414 + yoff), (sgn * 254 * xs, 1402 + yoff),
                    (sgn * 263 * xs, 1392 + yoff), (sgn * 250 * xs, 1384 + yoff),
                    (sgn * 240 * xs, 1398 + yoff)]
                   if P.get('refine', 0) > 7 else
                   [(sgn * 222 * xs, 1424 + yoff), (sgn * 246 * xs, 1408 + yoff),
                    (sgn * 262 * xs, 1392 + yoff), (sgn * 248 * xs, 1382 + yoff),
                    (sgn * 228 * xs, 1400 + yoff), (sgn * 220 * xs, 1412 + yoff)]
                   if P.get('refine', 0) > 6 else
                   [(sgn * 196 * xs, 1432 + yoff), (sgn * 232 * xs, 1416 + yoff),
                    (sgn * 260 * xs, 1394 + yoff), (sgn * 246 * xs, 1384 + yoff),
                    (sgn * 216 * xs, 1402 + yoff), (sgn * 194 * xs, 1418 + yoff)]
                   if P.get('refine', 0) > 5 else
                   [(sgn * 204 * xs, 1416 + yoff), (sgn * 240 * xs, 1398 + yoff),
                    (sgn * 266 * xs, 1380 + yoff), (sgn * 250 * xs, 1368 + yoff),
                    (sgn * 220 * xs, 1386 + yoff), (sgn * 202 * xs, 1402 + yoff)]
                   if P.get('refine', 0) > 4 else
                   [(sgn * 172 * xs, 1426 + yoff), (sgn * 228 * xs, 1404 + yoff),
                    (sgn * 264 * xs, 1380 + yoff), (sgn * 246 * xs, 1368 + yoff),
                    (sgn * 208 * xs, 1390 + yoff), (sgn * 168 * xs, 1408 + yoff)]
                   if P.get('refine', 0) > 3 else
                   [(sgn * 196 * xs, 1422 + yoff), (sgn * 240 * xs, 1400 + yoff),
                    (sgn * 230 * xs, 1388 + yoff), (sgn * 192 * xs, 1406 + yoff)]
                   if P.get('refine', 0) > 2 else
                   [(sgn * 222 * xs, 1428 + yoff), (sgn * 270 * xs, 1396 + yoff),
                    (sgn * 256 * xs, 1380 + yoff), (sgn * 216 * xs, 1408 + yoff)]
                   if P.get('refine', 0) > 1 else
                   [(sgn * 218 * xs, 1458 + yoff), (sgn * 266 * xs, 1422 + yoff),
                    (sgn * 252 * xs, 1408 + yoff), (sgn * 212 * xs, 1438 + yoff)])
            td = poly_sdf(du, y, tip)
            st.apply(ss(2, -2, td) * gold_m,
                     np.array([.86, .82, .72] if P.get('refine', 0) > 11 else [.92, .89, .80] if P.get('refine', 0) > 9 else [.66, .56, .42] if P.get('refine', 0) > 8 else [.72, .62, .46] if P.get('refine', 0) > 7 else [.78, .68, .50] if P.get('refine', 0) > 6 else [.82, .72, .52] if P.get('refine', 0) > 4 else [.93, .84, .62] if P.get('refine', 0) > 1 else [.95, .88, .68] if P.get('gold_metal', 0) > 1 else [.98, .93, .80] if P.get('gold_metal')
                              else [.88, .78, .54], np.float32),
                     du, y, .20, .56, seed=seed + 2.0)
        if P.get('refine', 0) > 11 and front:
            for sgn in (1, -1):
                st.groove(du, y, [(sgn * 184 * xs, 1430 + yoff),
                                  (sgn * 196 * xs, 1380 + yoff)],
                          w=3.2, depth=.40)
                st.groove(du, y, [(sgn * 230 * xs, 1406 + yoff),
                                  (sgn * 240 * xs, 1364 + yoff)],
                          w=2.8, depth=.40)
        # segment grooves across the long lower columns + a centre
        # groove down each column (reference columns are plated)
        for sgn in (1, -1):
            for gy in (1296, 1196, 1096):
                gx0, gx1 = (72, 118) if P.get('refine', 0) > 9 else (60, 116) if P.get('refine', 0) > 6 else (66, 130) if P.get('refine', 0) > 3 else (86, 164) if P.get('refine') else (82, 172) if P.get('shield_wide') else (72, 158)
                st.groove(du, y, [(sgn * gx0 * xs, gy + yoff),
                                  (sgn * (gx0 + gx1) / 2 * xs, gy - 6 + yoff),
                                  (sgn * gx1 * xs, gy + yoff)], w=2.6, depth=.34)
            gxc = 93 if P.get('refine', 0) > 3 else 124 if P.get('refine') else 127 if P.get('shield_wide') else 114
            if P.get('refine', 0) <= 5:
                st.groove(du, y, [(sgn * gxc * xs, 1310 + yoff),
                                  (sgn * gxc * xs, 1054 + yoff)],
                          w=1.2 if P.get('refine', 0) > 4 else 2.2, depth=.30)
        if front:
            # gold waist blocks either side of the red abs point
            for sgn in (1, -1):
                blk = mir([(64, 1046), (214, 1044), (216, 1010),
                           (66, 1008)] if P.get('refine', 0) > 9 else
                          [(58, 1044), (188, 1042), (190, 1014),
                           (60, 1012)] if P.get('refine', 0) > 5 else
                          [(66, 1046), (178, 1044), (180, 1018),
                           (68, 1016)] if P.get('refine', 0) > 4 else
                          [(66, 1046), (190, 1042), (192, 1008),
                           (68, 1004)] if P.get('refine', 0) > 3 else
                          [(90, 1046), (198, 1042), (200, 1010),
                           (92, 1006)] if P.get('shield_wide') else
                          [(82, 1046), (180, 1042), (182, 1010),
                           (84, 1006)], sgn)
                st.fill(du, y, blk,
                        np.array([.072, .046, .020], np.float32) if P.get('refine', 0) > 11 else np.array([.105, .068, .030], np.float32) if P.get('refine', 0) > 10 else np.array([.14, .09, .038], np.float32) if P.get('refine', 0) > 7 else np.array([.17, .11, .045], np.float32) if P.get('refine', 0) > 6 else np.array([.20, .13, .055], np.float32) if P.get('refine', 0) > 5 else np.array([.095, .058, .024], np.float32) if P.get('refine', 0) > 4 else np.array([.125, .078, .032], np.float32) if P.get('refine', 0) > 3 else np.array([.155, .098, .042], np.float32) if P.get('refine', 0) > 2 else np.array([.22, .145, .062], np.float32) if P.get('refine') else np.array([.30, .205, .095], np.float32)
                        if P.get('gold_metal') else GOLD,
                        RG, .50, seed=seed + 3.0)
                st.col = mix(st.col, GOLD_HI,
                             ss(1010, 1044, y) * ss(1054, 1042, y)
                             * ss(196, 176, np.abs(du))
                             * ss(74, 90, np.abs(du))
                             * (.06 if P.get('refine') else .15 if not P.get('gold_metal') else .30 if P['gold_metal'] < 3 else .18))
                if P.get('gold_metal'):
                    # bright top bevel + dark lower face (ref waist
                    # block is the darkest gold, lit only on top)
                    top_bev = ss(1036, 1044, y) * ss(1052, 1046, y) \
                        * ss(202, 192, np.abs(du)) * ss(82, 92, np.abs(du))
                    st.col = mix(st.col,
                                 np.array([.96, .85, .60], np.float32),
                                 top_bev * (.8 if P['gold_metal'] < 2 else .45 if P['gold_metal'] < 3 else .26 if P.get('refine', 0) > 10 else .08 if P.get('refine', 0) > 6 else .18 if P.get('refine') else .32))
                    low = ss(1024, 1008, y) * ss(202, 192, np.abs(du)) \
                        * ss(82, 92, np.abs(du))
                    if P.get('refine', 0) > 8:
                        low = low * ss(994, 1008, y)
                    st.col = mix(st.col,
                                 np.array([.13, .085, .04], np.float32),
                                 low * .55)
                if P.get('refine', 0) <= 7:
                    st.groove(du, y, [(sgn * 86, 1026), (sgn * 180, 1024)],
                              w=2.4, depth=.32)
    # red yoke between the top legs, above the body (ref trap panel);
    # shoulders stay navy -- no red chevron/patch under the legs
    st.fill(du_f, y, [(-168, 1518), (168, 1518), (108, 1448), (0, 1468),
                      (-108, 1448)] if P.get('refine', 0) > 5 else
            [(-150, 1518), (150, 1518), (96, 1452), (0, 1470),
             (-96, 1452)], RED, RR, .30, seed=10.5)
    # red piping along the pec lower edge / oblique panel seam
    for sgn in (1, -1):
        pipe = ([(sgn * 124, 1358), (sgn * 182, 1308), (sgn * 190, 1216),
                 (sgn * 176, 1116), (sgn * 148, 1060)]
                if P.get('refine', 0) > 9 else
                [(sgn * 118, 1362), (sgn * 170, 1316), (sgn * 178, 1220),
                 (sgn * 166, 1120), (sgn * 140, 1062)]
                if P.get('refine', 0) > 6 else
                [(sgn * 132, 1362), (sgn * 192, 1316), (sgn * 200, 1220),
                 (sgn * 186, 1120), (sgn * 160, 1062)]
                if P.get('refine', 0) > 5 else
                [(sgn * 150, 1346), (sgn * 198, 1324), (sgn * 206, 1246),
                 (sgn * 192, 1146), (sgn * 176, 1068)]
                if P.get('refine', 0) > 3 else
                [(sgn * 196, 1318), (sgn * 178, 1240),
                 (sgn * 186, 1140), (sgn * 168, 1064)])
        st.stroke(du_f, y, pipe, 4.4 if P.get('refine', 0) > 9 else 3.4 if P.get('refine', 0) > 4 else 2.6, RED, RR, .30, seed=10.6)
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
    # back spider: same bold silhouette (waldoes stow over it)
    draw_spider(du_b, yoff=-22.0, xs=.94, seed=22.0, front=False)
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
            icol = np.where(np.mod(seg, 3)[..., None] > 1, NAVY_D, NAVY)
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
        st.apply(ss(70, 10, alx) * ss(980, 900, ly)
                 * (.85 if P.get('refine', 0) > 2 else .55), NAVY_HI,
                 lx, ly, RN, .06, seed=32.5)
        if P.get('refine', 0) > 2:
            st.apply(ss(150, 40, alx) * ss(980, 860, ly) * .45, NAVY_HI,
                     lx, ly, RN, .04, seed=32.6)
        if P.get('refine', 0) > 4:
            st.apply(ss(170, 30, alx) * ss(980, 700, ly) * .38, NAVY_HI,
                     lx, ly, RN, .03, seed=32.7)
        if P.get('refine', 0) > 10:
            st.apply(ss(180, 20, alx) * ss(980, 640, ly) * .42, NAVY_HI,
                     lx, ly, RN, .03, seed=32.8)
        st.col *= (.92 + .13 * ss(160, 940, ly))[..., None]
        # thigh panel seams (dark grooves, no gold slabs)
        for sgn in (1, -1):
            st.groove(lx, ly, [(sgn * 84, 952), (sgn * 96, 830),
                               (sgn * 88, 700), (sgn * 70, 612)], w=2.4)
            st.groove(lx, ly, [(sgn * 40, 930), (sgn * 66, 800),
                               (sgn * 60, 668)], w=2.0)
        st.groove(lx, ly, [(-88, 884), (0, 866), (88, 884)], w=2.2)
        # knee panel: navy, outlined seam, small gold tick at sides
        st.fill(lx, ly, [(0, 632), (48, 610), (56, 556), (36, 510),
                         (0, 496), (-36, 510), (-56, 556), (-48, 610)],
                np.array([.032, .038, .054] if P.get('shield_wide') else [.016, .020, .034], np.float32), .38, .30, seed=33.0)
        st.stroke(lx, ly, [(-56, 540), (0, 522), (56, 540)], 3.0,
                  RED, RR, .34, seed=33.4)
        st.groove(lx, ly, [(0, 632), (48, 610), (56, 556), (36, 510),
                           (0, 496), (-36, 510), (-56, 556), (-48, 610),
                           (0, 632)], w=2.4)
        # light piping on thigh/shin panel seams (reference panels
        # are outlined, not just grooved)
        for sgn in (1, -1):
            st.stroke(lx, ly, [(sgn * 84, 952), (sgn * 96, 830),
                               (sgn * 88, 700), (sgn * 68, 616)], 1.8,
                      NAVY_HI, RN, .22, seed=33.6)
            st.stroke(lx, ly, [(sgn * 62, 492), (sgn * 58, 470)], 1.8,
                      NAVY_HI, RN, .22, seed=33.7)
        st.groove(lx, ly, [(-48, 566), (0, 554), (48, 566)], w=2.2)
        if P.get('refine'):
            # larger grey-blue knee armour, red keyline, layered
            # chevron plates down the navy shin (reference)
            st.fill(lx, ly, [(0, 648), (60, 624), (68, 560), (46, 500),
                             (0, 482), (-46, 500), (-68, 560), (-60, 624)]
                    if P.get('refine', 0) > 5 else
                    [(0, 640), (54, 618), (62, 560), (42, 506),
                     (0, 490), (-42, 506), (-62, 560), (-54, 618)],
                    np.array([.185, .195, .225] if P.get('refine', 0) > 9 else [.160, .170, .200] if P.get('refine', 0) > 6 else [.105, .115, .140] if P.get('refine', 0) > 5 else [.072, .080, .098] if P.get('refine', 0) > 3 else [.052, .060, .078], np.float32), .36, .34,
                    seed=33.1)
            st.stroke(lx, ly, [(-54, 618), (0, 640), (54, 618)], 2.6,
                      RED, RR, .36, seed=33.2)
            st.stroke(lx, ly, [(-58, 532), (0, 514), (58, 532)], 3.0,
                      RED, RR, .36, seed=33.3)
            st.groove(lx, ly, [(-44, 588), (0, 576), (44, 588)], w=2.4)
            for gy, gw in ((488, 64), (464, 60), (442, 54)):
                st.stroke(lx, ly, [(-gw, gy + 14), (0, gy - 8),
                                   (gw, gy + 14)], 5.0,
                          np.array([.070, .078, .098], np.float32), .38,
                          .30, seed=33.5)
                st.groove(lx, ly, [(-gw, gy + 20), (0, gy - 2),
                                   (gw, gy + 20)], w=2.0)
        # shin chevron seams in the navy above the boot
        for gy in (508, 478):
            st.groove(lx, ly, [(-72, gy + 16), (0, gy - 10), (72, gy + 16)],
                      w=2.2)
        # red boot: pointed top at front centre, gold trim on the point
        top = P['boot_top'] - 44 + 44 * front ** 1.15 \
            - 16 * ss(1.2, 3.0, np.abs(ang))
        if P.get('refine', 0) > 7:
            top = P['boot_top'] - 22 + 22 * front ** 1.15 \
                - 10 * ss(1.2, 3.0, np.abs(ang))
        boot = ss(top + 5, top - 5, ly)
        st.apply(boot, RED, lx, ly, RR, .30, seed=34.0)
        st.apply(boot * ss(.4, 2.6, np.abs(ang)) * .7, RED_D, lx, ly, RR,
                 .30, seed=34.5)
        # black strap band at the boot top with a small gold tick
        strap = ss(15, 7, np.abs(ly - (top + 4)))
        st.apply(strap * (.55 if P.get('refine', 0) > 7 else 1), DARK, lx, ly, .42, .48, seed=35.0)
        tick = ss(3.0, 1.2, np.abs(ly - (top + 4))) * ss(30, 16, np.abs(lx - 58))
        st.apply(tick, GOLD, lx, ly, RG, .56, seed=35.5)
        # fine dark panel seams down the red boot front
        for sgn in (1, -1):
            st.groove(lx, ly, [(sgn * 44, P['boot_top'] - 66),
                               (sgn * 38, 320), (sgn * 34, 210),
                               (sgn * 36, 140)], w=2.0)
        st.groove(lx, ly, [(-70, 216), (0, 204), (70, 216)], w=2.6)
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
    delt = ss(284, 260, ax) * ss(-60, -16, ay)
    if P.get('shield_wide'):
        delt = np.clip(ss(308, 288, ax) * ss(-84, -26, ay)
                       + ss(296, 276, ax) * ss(-104, -132, ay), 0, 1)
        if P.get('gold_tame'):
            delt = np.clip(ss(294, 286, ax) * ss(-72, -30, ay)
                           + ss(288, 280, ax) * ss(-112, -134, ay), 0, 1)
        if P.get('delt_top'):
            delt = ss(292, 284, ax) * ss(-20, 10, ay) * ss(150, 130, ay)
        if P.get('refine', 0) == 4:
            delt = ss(314, 302, ax) * ss(-88, -44, ay) * ss(152, 138, ay)
        if P.get('refine', 0) > 4:
            delt = ss(296, 286, ax) * ss(-34, 6, ay) * ss(152, 140, ay)
        if P.get('refine', 0) > 5:
            delt = ss(312, 300, ax) * ss(-6, 26, ay) * ss(152, 140, ay)
        if P.get('refine', 0) > 6:
            # ay 0=front, 75=top: red cap = front/top quadrant
            delt = ss(304, 294, ax) * ss(-26, -8, ay) * ss(108, 92, ay)
    st.apply(delt, RED, ax, ay, RR, .28, seed=42.2)
    if P.get('refine', 0) > 6:
        st.groove(ax, ay, [(300, -14), (306, 38), (300, 96)], w=3.0,
                  depth=.36)
        st.stroke(ax, ay, [(308, -6), (312, 42), (306, 92)], 2.0,
                  GOLD, RG, .34, seed=42.3)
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
    for c0, wdt in ((452, 15), (516, 10)) if P.get('refine', 0) > 9 else ((458, 7), (514, 6)) if P.get('refine', 0) > 7 else ((458, 12), (514, 9)) if P.get('shield_wide') else ((458, 18), (514, 13)):
        band = ss(wdt, wdt * .45, np.abs(diag - c0)) * fore
        st.apply(band, RED, ax, ay, RR, .30, seed=44.2)
    inner = fore * ss(-40, -84, ay)
    st.apply(inner, RED, ax, ay, RR, .26, seed=44.5)
    st.groove(ax, ay, [(fa + 22, 4), (480, -6), (548, -14)], w=2.4)
    # elbow: navy band + thin gold ring
    st.apply(ss(fa - 26, fa - 12, ax) * ss(fa + 16, fa + 4, ax), NAVY_D, ax,
             ay, RN, .12, seed=45.0)
    st.groove(ax, ay, [(fa - 6, -110), (fa - 2, 0), (fa - 6, 110)], w=2.6)
    # red piping along the forearm outer panel edge
    st.stroke(ax, ay, [(fa + 18, 66), (480, 60), (548, 52)], 2.6,
              RED, RR, .30, seed=46.0)
    for gx in (452, 500):
        st.groove(ax, ay, [(gx, -110), (gx + 7, 0), (gx, 110)], w=2.4)
    if P.get('refine'):
        # red piping along outer arm, red forearm underside panel
        pw = 2.6 if P.get('refine', 0) > 5 else 2.0 if P.get('refine', 0) > 2 else 3.2
        st.stroke(ax, ay, [(286, 118), (360, 112), (430, 104),
                           (500, 92), (552, 80)], pw, RED, RR, .32,
                  seed=46.2)
        st.stroke(ax, ay, [(300, -118), (380, -112), (452, -100)],
                  pw * .85, RED, RR, .30, seed=46.3)
        st.apply(fore * (ss(-18, -60, ay) if P.get('refine', 0) > 5
                         else ss(-38, -74, ay) if P.get('refine', 0) > 2
                         else ss(-6, -52, ay)), RED, ax, ay, RR, .27,
                 seed=46.4)
        if P.get('refine', 0) > 6:
            # front red piping shoulder->wrist + elbow diagonal
            st.stroke(ax, ay, [(312, 16), (400, 12), (480, 8),
                               (548, 4)], 2.2, RED, RR, .32, seed=46.6)
            band = ss(11, 5, np.abs(diag - 428)) * fore
            st.apply(band, RED, ax, ay, RR, .30, seed=46.7)
        # black diagonal bands over forearm (reference)
        for c0 in (486, 532):
            band = ss(7, 3, np.abs(diag - c0)) * fore
            st.apply(band, DARK, ax, ay, .42, .40, seed=46.5)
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
    navy_m = ss(1.5, 2.2, img[..., 2] / np.maximum(img[..., 0], .01)) \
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
    img *= (1 + P.get('rib_amp', .12) * rib)[..., None]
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
        P, prefix = ITERS[FINAL_ITER], 'v3-iron-final-spidermiles'
    else:
        n = args.iter or FINAL_ITER
        P, prefix = ITERS[n], f'v3-iron-iter{n}-spidermiles'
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
            os.path.join(out, 'ironv3-atlas.png'))
        print('atlas preview', os.path.join(out, 'ironv3-atlas.png'))
    if args.render:
        for p in render(atlas, prefix):
            print('render', p)

if __name__ == '__main__':
    main()

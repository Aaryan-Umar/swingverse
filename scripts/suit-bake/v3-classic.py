#!/usr/bin/env python3
"""V3 Classic suit painter (Dev proof beside V2; V2 stays default).
Nathan refs image-9ed0052b front/back (primary) + image-5ea11211
navy variant, in ~/workspace/user/media_library/image/.
Forked from v2-classic.py. V3 changes vs V2: palette pre-graded for
the mild V3 shader gate (layers.js ffhMethod>28.5: sat 1.08 /
contrast 1.04) instead of the V2 double grade that pushed red to
scarlet and teal to electric cyan -- deeper muted crimson, steel
teal-blue with grey in it; real CC0 ambientCG Fabric085 tile (as
FFH V3) plus a diamond-mesh texture on the blue panels like the
reference; finer thinner black webbing (torso 28.5->23mm, more
spokes, mask denser); spiders redrawn as curved tapered legs with
fuller teardrop bodies (V2 chest was a spindly stick figure, back
was straight-segment polygons); narrower red waist column, taller
belt, smoother back yoke; much wider teal inner-upper-arm panel
(reference upper arm is mostly teal on the inner half, V2 showed
only a stripe); softer baked shading so panels stop blotching.
Standard angular lens kept (classic reference lens).
Iterations: 1 palette/fabric/spiders/arm-panel (red still scarlet,
back spider too small, yoke web chaotic); 2 deeper red/steel teal,
bigger thicker spiders, grid yoke web, sharper caps; 3 back-spider
mid legs arc down, wider caps, denser boot/belt/arm webbing;
4/final caps widened again for the trap/shoulder blue smudge.
Round 2 vs image-9ed0052b: 5 spiders were thick splayed tarantulas
-> slender near-vertical legs (radii ~40% thinner, tips pulled in),
fuller bodies; red column too narrow at waist -> bound_waist/abs
widened; palette scarlet/royal -> muted crimson/steel teal; teal
arm wedge wrapped to back/forearm (blue streaks) -> narrower,
ends at elbow, sharper edge; web spacing 23->30mm with bolder line
(reference web is coarse), mask web coarser; yoke raised, back
spider lowered/taller; boot top raised toward knee.
Round 3 (iter8-11) vs image-9ed0052b: spiders slendered then
pulled back to middle ground (iter8 back spider was a stick
insect reaching belt/yoke; final body fuller, legs ~30% thinner
than round 2, taller back emblem below a lowered sharper yoke);
red waist column narrowed (bound 92/102->80/90), belt taller
with stronger chevron + finer 2-line grid; web finer (30->21mm,
thinner/subtler, radial chest + curved-grid abs, squarer arm/
boot/belt/mask); palette lifted to brighter crimson/steel teal;
teal inner-arm wedge widened (.62->.82 rad) with gradual taper
(delaying it in iter10 shrank the panel and did not fix the
pre-existing trap/deltoid blue smudge, so restored; seam-thread
dashes darkened instead); leg panel seams added; boot/panel/
wedge edges sharpened; boot top lowered slightly; silver shooter
moved toward inner wrist. Kept: clearly closer than iter7 base.
Round 4 (iter12-14) vs image-9ed0052b: iter11 webbing read as dense
graph paper (abs/belt/mask) and palette was scarlet/electric teal
-> web coarse again (torso 34mm, abs grid 48x38, belt 58mm
verticals + 1 ring, mask/arm/boot/glove coarsened, alpha .72->.55,
radial spokes rotated half-step so no straight cross line);
palette deepened (red .50->.455, teal darker steel, mesh/fabric
contrast halved); red waist column narrowed (70/80), pec panel
widened, teal wedge given a sharp diagonal pointed top (caps edge
1530-df) instead of the soft horizontal fade; belt thinner
(72->54mm) with slighter chevron; chest spider smaller/thinner
with 4-point curved legs, back spider wider with fuller body,
horns bowing out, upper legs angled down; teal arm wedge shifted
to the back-inner quadrant (centre az -1.85, wider, ends at
elbow) so it reads from front and back like the reference;
boot top raised slightly. Kept iter14: clearly closer than iter11.
Pre-existing teal flecks on deltoids (UV islands) remain.
Round 5 (iter15-17) vs image-9ed0052b: iter14 spiders were wide
splayed tarantulas, column/belt too narrow/thin, teal arm panel
barely read from front, lenses oversized, web too coarse, boots
too high -> spiders redrawn tall/narrow with near-vertical legs
(iter15 overshot to stick-thin, iter16/17 middle ground: chest
1.08x.92 thinner legs, back 1.80x1.08 fuller body, brighter red
emblem), column widened (bound 70/80/166->84/92/178), belt taller
with stronger chevron, teal arm wedge wider/shifted front-inner
(centre az -1.65) so it reads front+back, pointed wedge top
(cap edge 1542-1.35df), boot top lowered 432->408, lens .88,
web 34->28mm, abs grid coarsened (58x47), palette brightened
(red .50, greener teal). Kept iter17: clearly closer than iter14.

Round 6 (iter18-20) vs image-9ed0052b: iter17 chest spider too
small/compact, back spider narrow/tall, red column too narrow,
belt too thick, abs/belt web too coarse, lenses small, teal arm
panel too low/small, teal too dark -> iter18 param probe (bigger
spiders/column/lens/arm panel, thinner belt, finer web, lower
boots) fixed proportions but scaled spiders went thick/squat;
iter19 thinned spider leg radii ~35% + narrower chest body in
geometry, finer abs (40x34) / belt (42mm) web, brighter steel
teal, less scarlet red, arm wedge widened and started at the
armpit so the inner upper arm reads teal front+back like the
reference; iter20 back spider taller/wider reaching the yoke,
yoke lowered, chest spider wider. Kept iter20: clearly closer
than iter17. Pre-existing teal deltoid flecks (UV islands) remain.
Round 7 (iter21-23) vs image-9ed0052b: iter20 palette scarlet/
electric, spiders small/thin (back horns lost in yoke), column
narrow, belt thin/shallow, teal arm wedge covered forearm, web
fine/dense, boots high, red smear down one back side (unwrapped
torso df/db at chart seam -- now wrapped) -> deeper crimson/steel
teal; spiders bigger/thicker then compacted (chest 1.56x.94,
back 2.58x1.34, slimmer bodies, horns fit teal panel); column
widened (112/120/198), belt taller (1068/994) + stronger chevron;
arm wedge narrower/underside-centred, ends at elbow; web coarser/
bolder (31mm, curved abs grid, finer mask); boots lowered (368);
shooter enlarged to back-inner forearm (visible from back like
ref); cap edge raised only at exact torso side so back teal panel
reaches sides without exposing deltoid UV islands (iter21 slope
.62 exposed them, iter23 bump fixed); leg seams softened. Kept
iter23: clearly closer than iter20. Teal deltoid flecks remain.

Measured from ref 9ed0052b (primary; 5ea11211 for web density/lenses):
  red mask, chest yoke + narrow central column (~50% torso width at
  waist, widening to full chest at pecs) down to a wrapping red belt
  (~62mm tall, slight front chevron dip), red outer shoulders/arms and
  forearms/gloves, red mid-calf boots; TEAL-blue (green-leaning, not
  electric/navy) side wedges armpit->belt, inner upper arms, legs,
  hips below belt, and back panel below a red shoulder yoke; slender
  black chest spider (long near-vertical legs), LARGE red back spider
  (tall, legs arcing up/down); fine black webbing on red only
  (~28mm spacing); silver rectangular web-shooters on inner forearms.

Contract: paint() -> (atlas, height, rough), float32 2048x2048x3 /
2048x2048 / 2048x2048, same anatomical chart layout as the detail
painters (ffh_uv method-gentex): torso (0,0,1024,400), legs
(0/256,400,256,400), arms (512,400,512,400), boot foot (0,800,512,224),
gloves (512,800,256,224), mask (768,800,256,224) -- all x2 at 2048.
paint() returns PRE-grade albedo; the shader grade sat1.22/contrast1.10
is applied on top in game, and render previews here apply that same
grade so they can be judged against the references.

  python3 scripts/suit-bake/v3-classic.py --iter 1 [--set key=value ...]
  python3 scripts/suit-bake/v3-classic.py --final
Renders: out/shots-suits/v3-classic-{iter<N>,final}-spidermiles-{front,
back,side,neck,chest}.png ; atlas preview out/methods/v3/classicv3-atlas.png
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

# Pre-graded palette for the mild V3 gate (sat 1.08/contrast 1.04):
# post-gate red ~(.64,.06,.08) deep crimson, teal ~(.07,.31,.42)
# steel teal-blue -- neither scarlet nor electric cyan.
P = dict(
    red=(.438, .052, .068), teal=(.050, .232, .328),
    red_dark=(.39, .044, .058), teal_dark=(.036, .138, .218),
    black=(.020, .022, .030), silver=(.70, .74, .80),
    web_spacing=31.0, web_half=0.40, web_alpha=.68,
    bound_waist=112.0, bound_abs=120.0, bound_chest=198.0,
    belt_top=1068.0, belt_bot=994.0, belt_chevron=30.0,
    yoke_y=1358.0, yoke_slope=-.08,
    boot_top=368.0, arm_teal_w=1.12, arm_teal_end=432.0,
    chest_cy=1340.0, chest_w=1.56, chest_h=0.94,
    back_cy=1226.0, back_w=2.58, back_h=1.34,
    lens_scale=1.0, frame_w=7.0,
)

def grade(img, sat=1.08, contrast=1.04, pivot=.14):
    """Mild V3 shader gate simulated for previews."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .82, .82 + (img - .82) * .45, img)
    img = np.where(img < .035, img * .72, img)
    return np.clip(img, 0, 1).astype(np.float32)

# ---------------------------------------------------------------- helpers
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
    detail = 1 + .11 * (t[..., 3] - .5) + .06 * (dev - .22)
    return detail.astype(np.float32), ((t[..., 3] - .5) * .36).astype(np.float32)

def fabric(base, xs, ys, kind, seed=0.0):
    """Cloth albedo/height/rough: Fabric085 micro-surface + tonal
    drift; blue gets the diamond-mesh texture the reference shows
    on legs/sides, red stays smoother fine fabric."""
    out = np.broadcast_to(np.array(base, np.float32), xs.shape + (3,)).copy()
    detail, fhgt = fabric_detail(xs + seed * 13, ys - seed * 7)
    tone = np.sin(xs * .012 + seed + np.sin(ys * .009) * 2.0) * \
        np.sin(ys * .010 - seed + np.sin(xs * .007) * 1.6)
    out *= detail[..., None]
    if kind == 'teal':
        # diamond mesh: two diagonal groove families
        d1 = np.abs(((xs + ys) / 9.0) % 1 - .5) * 9.0
        d2 = np.abs(((xs - ys) / 9.0) % 1 - .5) * 9.0
        mesh = ss(1.15, .35, np.minimum(d1, d2))
        out *= (1 + .035 * tone - .035 * mesh)[..., None]
        out[..., 1] += .008 * (1 - mesh)
        out[..., 2] += .010 * (1 - mesh)
        hgt = fhgt - .30 * mesh + .03 * tone
        rgh = np.clip(.60 + .10 * mesh + .03 * tone, .32, .86)
    else:
        weave = np.sin(xs * 2.2 + seed) * np.sin(ys * 2.2 - seed)
        out *= (1 + .018 * weave + .035 * tone)[..., None]
        hgt = fhgt + .05 * weave + .03 * tone
        rgh = np.clip(.50 - .05 * weave + .03 * tone, .28, .8)
    return out, hgt.astype(np.float32), rgh.astype(np.float32)

def web_dist(px, py, cx, cy, spacing, spokes=14, seed=0.0):
    """Distance to fine radial web: sagging rings + spokes, slight
    irregularity so it reads printed/stitched, not a perfect grid."""
    qx = px - cx + 3.5 * np.sin((py - cy) * .018 + seed)
    qy = (py - cy) * .90 + 3.5 * np.sin((px - cx) * .016 - seed)
    r = np.hypot(qx, qy); ang = np.arctan2(qy, qx)
    phase = .5 + .5 / spokes + ang / (2 * np.pi) * spokes + .10 * np.sin(ang * 3 + seed)
    frac = phase % 1.0
    sag = .07 * spacing * np.sin(np.pi * frac) ** 1.5 * ss(0, spacing * 1.2, r)
    ring = np.abs(((r + sag) / spacing) % 1 - .5) * spacing
    spoke = np.abs(frac - .5) * np.maximum(r, 40) * (2 * np.pi / spokes)
    return np.minimum(ring, spoke)

def grid_web_dist(px, py, spacing, curve=13.0, spacing_y=None, phase=0.0, phase_y=0.0):
    """Curved grid web distance for limbs/boots (radial distorts there).
    spacing = lines of constant px, spacing_y = lines of constant py;
    limbs/boots use sparse longitudinals so they don't read as a grid."""
    sy = spacing if spacing_y is None else spacing_y
    uu = px + phase + curve * np.sin(py / 190.0)
    vv = py + phase_y + curve * .7 * np.cos(px / 210.0)
    du = np.abs((uu / spacing) % 1 - .5) * spacing
    dv = np.abs((vv / sy) % 1 - .5) * sy
    return np.minimum(du, dv)

def apply_web(col, hgt, rgh, dist, mask, p):
    core = ss(p['web_half'] + .7, p['web_half'] - .4, dist) * mask
    col = mix(col, np.array(p['black'], np.float32), core * p['web_alpha'])
    lip = ss(p['web_half'] + 2.4, p['web_half'] + 1.0, dist) * (1 - core) * mask
    col = mix(col, col * 1.22 + .02, lip * .18)
    return col, hgt - core * .30 + lip * .10, np.clip(rgh + core * .08, .15, .92)

def seam(col, hgt, rgh, dist, along, mask, thread, strength=1.0):
    """Panel seam: groove + lit lip + subtle dashed stitch."""
    ad = np.abs(dist)
    groove = ss(3.4, 1.2, ad) * mask
    lip = ss(6.5, 3.6, ad) * ss(1.0, 3.0, ad) * mask
    ph = (along / 16.0) % 1.0
    dash = ss(0, .12, ph) * ss(.62, .5, ph) * ss(2.2, .8, ad) * mask
    col = col * (1 - groove[..., None] * .34 * strength)
    col = mix(col, col * 1.26 + .015, lip * .38 * strength)
    col = mix(col, np.array(thread, np.float32), dash * .55)
    return col, hgt - groove * .4 * strength + lip * .14, rgh

def taper_d(px, py, ax, ay, bx, by, ra, rb):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (ra + (rb - ra) * t)

def spider_sd(px, py, cy, wscale, hscale, kind):
    """Curved tapered-leg spider (plane mm). Chest: compact black,
    fuller teardrop body, legs arc up/out/down. Back: large red,
    horn legs arcing up, long curved lower legs (reference)."""
    x = np.abs(px) / wscale
    y = (py - cy) / hscale
    if kind == 'chest':
        taper = 1 - .58 * np.clip(-(y + 4) / 26, 0, 1) ** 1.4
        d = np.minimum((np.hypot(px / wscale / 7.0, (y - 16) / 12) - 1) * 7.0,
                       (np.hypot(px / wscale / (9.5 * taper), (y + 4) / 20) - 1) * 9.5)
        d = np.minimum(d, taper_d(x, y, 0, -20, 0, -38, 6.0, .9))
        legs = [  # 4-point curved legs, thin (ref chest spider is small)
            ([(4, 20), (14, 42), (23, 56), (28, 64)], [1.45, 1.15, .8, .45]),
            ([(6, 10), (24, 26), (36, 22), (42, 11)], [1.5, 1.2, .8, .45]),
            ([(6, -4), (24, -16), (34, -36), (37, -54)], [1.5, 1.2, .8, .45]),
            ([(5, -16), (15, -42), (19, -68), (20, -84)], [1.4, 1.1, .75, .4])]
    else:
        taper = 1 - .50 * np.clip(-y / 38, 0, 1) ** 1.4
        d = np.minimum((np.hypot(px / wscale / 11.0, (y - 28) / 16) - 1) * 11.0,
                       (np.hypot(px / wscale / (13.0 * taper), y / 36) - 1) * 13.0)
        d = np.minimum(d, taper_d(x, y, 0, -30, 0, -50, 7.5, 1.0))
        legs = [  # curved horns bowing out, fuller body, shorter splay
            ([(8, 36), (21, 64), (29, 88), (28, 100)], [3.4, 2.8, 1.85, .8]),
            ([(11, 18), (34, 32), (48, 20), (54, -2)], [3.5, 2.9, 1.9, .8]),
            ([(11, -2), (35, -20), (46, -50), (47, -76)], [3.5, 2.9, 1.9, .8]),
            ([(9, -24), (21, -60), (26, -92), (27, -108)], [3.3, 2.7, 1.8, .75])]
    for pts, radii in legs:
        for (ax, ay), (bx, by), ra, rb in zip(pts, pts[1:], radii, radii[1:]):
            d = np.minimum(d, taper_d(x, y, ax, ay, bx, by, ra, rb))
    return d * min(wscale, hscale)

# ---------------------------------------------------------------- painter
def paint(p=None):
    p = {**P, **(p or {})}
    S = 2
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), .52, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [v * S for v in rect]
        img[y:y+h, x:x+w] = col; height[y:y+h, x:x+w] = hgt
        rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
        ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
        return xs, ys

    # ================= torso =================
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df = np.minimum(np.abs(b - front), 1162 - np.abs(b - front))
    db = np.minimum(np.abs(b - back), 1162 - np.abs(b - back))
    col, hgt, rgh = fabric(p['teal'], b, y, 'teal', seed=1.3)
    # teal shading: spine valley, blade/lat lift, side falloff
    f = (1 - .20 * np.exp(-(db / 55) ** 2) * ss(1000, 1120, y) * ss(1480, 1400, y)
         + .16 * np.exp(-(((db - 105) / 60) ** 2 + ((y - 1300) / 105) ** 2))
         - .10 * ss(240, 290, np.minimum(df, db)))
    col *= np.clip(f, .78, 1.16)[..., None]

    bound = np.interp(y, [830, 1000, 1060, 1140, 1220, 1290, 1345, 1400, 1460, 1520],
                      [p['bound_waist'], p['bound_waist'], p['bound_waist'] + 4,
                       p['bound_abs'], p['bound_abs'] + 10, 128,
                       p['bound_chest'], 212, 218, 190]).astype(np.float32)
    # belt geometry (wraps whole torso; front chevron dip)
    front_m = ss(215, 125, df)
    belt_top = p['belt_top'] - p['belt_chevron'] * .65 * np.exp(-(df / 85) ** 2) * front_m
    belt_bot = p['belt_bot'] - p['belt_chevron'] * np.exp(-(df / 80) ** 2) * front_m
    belt = ss(belt_bot - 6, belt_bot + 6, y) * ss(belt_top + 6, belt_top - 6, y)
    # red front column: bound width, from belt top to neck
    panel = ss(bound + 3, bound - 3, df) * ss(belt_top - 6, belt_top + 8, y)
    # shoulder caps: red over deltoids/side-top, teal wedge below armpit
    cap_edge = 1546 - 1.18 * df + 130 * ss(262, 294, df)
    caps = ss(cap_edge - 3, cap_edge + 3, y) * ss(430, 350, df)
    # back yoke: red shoulders/upper back, edge curving up to sides
    yoke_edge = p['yoke_y'] + p['yoke_slope'] * db
    yoke = ss(yoke_edge - 2, yoke_edge + 3, y) * ss(318, 292, db)
    traps = ss(1360, 1400, y)
    red_mask = np.clip(np.maximum(np.maximum(panel, caps), np.maximum(np.maximum(yoke, belt), traps)), 0, 1)
    rcol, rhgt, rrgh = fabric(p['red'], b, y, 'red', seed=4.1)
    # red shading: pec lift, sternum valley, ab grooves (mild, baked)
    f = (1 + .13 * np.exp(-(((df - 82) / 62) ** 2 + ((y - 1352) / 78) ** 2))
         - .10 * np.exp(-(df / 24) ** 2) * ss(1170, 1280, y) * front_m
         - .07 * ss(bound - 46, bound - 4, df) * front_m)
    for ay in (1206, 1136, 1072):
        f = f - .09 * np.exp(-((y - ay) / 9) ** 2) * ss(105, 55, df)
    rcol *= np.clip(f, .82, 1.14)[..., None]
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + rrgh * red_mask
    hgt += belt * .38
    # belt shadow on teal hips below
    col *= (1 - .26 * np.exp(-((y - belt_bot + 16) / 20) ** 2)
            * ss(belt_bot + 4, belt_bot - 12, y))[..., None]

    # fine webbing on red: front radial from chest emblem, back radial
    # from yoke centre, belt gets its own small grid (verticals+2 rings)
    plane_f = 172 * np.sin((b - front) / 185)
    plane_b = 172 * np.sin((b - back) / 185)
    dist_f = web_dist(plane_f, y, 0, p['chest_cy'] + 34, p['web_spacing'],
                      spokes=12, seed=2.0)
    grid_f = grid_web_dist(plane_f, y, 44.0, curve=24.0, spacing_y=33.0, phase=22.0, phase_y=16.0)
    dist_f = np.where(y > 1300, dist_f,
                      np.where(y < 1240, grid_f, np.minimum(dist_f, grid_f)))
    dist_b = grid_web_dist(plane_b, y, 48.0, curve=10.0, spacing_y=46.0, phase=24.0)
    dist = np.where(df < db, dist_f, dist_b)
    web_m = red_mask * np.where(df < db, 1.0 - .45 * ss(170, 265, df), .26) * (1 - belt) * (1 - .55 * ss(1400, 1460, y))
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, web_m, p)
    belt_v = np.abs(((b / 38.0) % 1) - .5) * 38.0
    belt_h = np.abs(y - (belt_top + belt_bot) / 2)
    col, hgt, rgh = apply_web(col, hgt, rgh, np.minimum(belt_v, belt_h),
                              belt, {**p, 'web_half': .36, 'web_alpha': .60})

    # seams: column boundary, yoke edge, belt edges, back centre
    thread_t = (.10, .22, .30); thread_r = (.20, .05, .06)
    thread_d = (.05, .08, .11)
    torso_m = ss(1040, 1100, y) * ss(1470, 1410, y)
    col, hgt, rgh = seam(col, hgt, rgh, df - bound - 9, y,
                         torso_m * ss(430, 350, df), thread_d, .50)
    col, hgt, rgh = seam(col, hgt, rgh, y - yoke_edge - 9, b,
                         ss(320, 240, db) * ss(330, 250, df), thread_d, .50)
    col, hgt, rgh = seam(col, hgt, rgh, y - belt_top + 3, b,
                         np.ones_like(y), thread_r, .65)
    col, hgt, rgh = seam(col, hgt, rgh, y - belt_bot - 3, b,
                         np.ones_like(y), thread_r, .65)
    col, hgt, rgh = seam(col, hgt, rgh, db - 14, y,
                         ss(300, 220, db) * ss(1000, 1080, y) * ss(1400, 1330, y),
                         thread_t, .5)

    # emblems
    for plane, dcent, cy, ws, hs, kind, ecol, erough in [
            (plane_f, df, p['chest_cy'], p['chest_w'], p['chest_h'], 'chest',
             p['black'], .32),
            (plane_b, db, p['back_cy'], p['back_w'], p['back_h'], 'back',
             (.66, .075, .090), .40)]:
        sd = spider_sd(plane, y, cy, ws, hs, kind)
        side = ss(300, 215, dcent)
        if kind == 'chest':   # clear webbing halo so slender legs read
            halo = ss(13, 4, sd) * side
            col = mix(col, np.array(p['red'], np.float32), halo * .75)
        groove = ss(7, 2.5, sd) * ss(-1.5, 1.5, sd) * side
        col *= (1 - groove[..., None] * .38); hgt -= groove * .35
        a = ss(1.0, -1.0, sd) * side
        col = mix(col, np.array(ecol, np.float32), a)
        bevel = ss(-1, -5, sd) * ss(-13, -7, sd) * side
        col = mix(col, col * 1.4 + .025, bevel * .5)
        hgt += ss(3, -3, sd) * side * .9
        rgh = rgh * (1 - a) + erough * a
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ================= legs =================
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        col, hgt, rgh = fabric(p['teal'], ang * 62, ly, 'teal', seed=2.2 + side_i)
        f = (1 + .20 * np.exp(-((ang / .62) ** 2 + ((ly - 790) / 155) ** 2))
             - .13 * np.exp(-(((np.abs(ang) - np.pi) / .55) ** 2)) * ss(600, 770, ly)
             - .12 * np.exp(-((ly - 548) / 25) ** 2) * ss(1.15, .45, np.abs(ang))
             - .10 * np.exp(-((ly - 930) / 30) ** 2) * ss(1.2, .4, np.abs(ang)))
        col *= np.clip(f, .80, 1.18)[..., None]
        col *= (.88 + .20 * np.cos(ang) ** 2)[..., None]
        # mid-calf boot, near-straight top, slight front rise
        top = p['boot_top'] + 9 * np.cos(ang) + 3 * np.cos(2 * ang)
        boot = ss(top + 3, top - 3, ly)
        bcol, bhgt, brgh = fabric(p['red'], ang * 62, ly, 'red', seed=5.0 + side_i)
        bcol *= np.clip(1 + .14 * np.exp(-(ang / .34) ** 2) * ss(180, 300, ly)
                        - .16 * np.exp(-(((np.abs(ang) - np.pi) / .6) ** 2))
                        - .09 * np.exp(-((ly - 242) / 13) ** 2)
                        * ss(1.0, .35, np.abs(ang)), .7, 1.25)[..., None]
        col = mix(col, bcol, boot)
        hgt = hgt * (1 - boot) + bhgt * boot
        rgh = rgh * (1 - boot) + brgh * boot
        dist = grid_web_dist(ang * 62, ly, 44.0, curve=6.0, spacing_y=42.0, phase=29.0)
        boot_m = boot * (.12 + .88 * ss(200, 275, ly)) * (1 - .92 * ss(2.2, 2.95, np.abs(ang)))
        col, hgt, rgh = apply_web(col, hgt, rgh, dist, boot_m, {**p, 'web_half': .38, 'web_alpha': .52})
        # boot-top seam + cuff shadow, leg seams
        col *= (1 - .24 * np.exp(-((ly - top - 18) / 20) ** 2)
                * ss(top - 4, top + 12, ly) * (1 - boot))[..., None]
        col, hgt, rgh = seam(col, hgt, rgh, ly - top + 12, ang * 62,
                             np.ones_like(ly), thread_r, .65)
        for a0 in (1.57, -1.57):
            col, hgt, rgh = seam(col, hgt, rgh, (ang - a0) * 62, ly,
                                 ss(500, 570, ly) * ss(965, 905, ly),
                                 thread_t, .15)
        col, hgt, rgh = seam(col, hgt, rgh, (np.abs(ang) - np.pi + .10) * 62, ly,
                             ss(500, 570, ly), thread_t, .22)
        col, hgt, rgh = seam(col, hgt, rgh, ly - 205, ang * 62, boot,
                             thread_r, .5)
        front_leg = ss(1.25, .5, np.abs(ang))
        col, hgt, rgh = seam(col, hgt, rgh, (ly - 742) - .38 * ang * 62,
                             ang * 62, front_leg * ss(620, 680, ly), thread_t, .28)
        col, hgt, rgh = seam(col, hgt, rgh, ly - 562, ang * 62,
                             front_leg, thread_t, .25)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ================= arms =================
    # ax 130 shoulder -> 650 wrist; az pi/2 top, 0 front, -pi/2 underside
    # (inner arm), +/-pi back. Red outer/top/front/back + forearm;
    # teal wedge on the underside/inner upper arm tapering to wrist.
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    col, hgt, rgh = fabric(p['red'], ax, az * 48, 'red', seed=6.4)
    f = (1 + .18 * np.exp(-(((ax - 230) / 85) ** 2 + ((az - 1.2) / .9) ** 2))
         + .12 * np.exp(-(((ax - 470) / 85) ** 2 + ((az - 1.0) / .8) ** 2))
         - .12 * np.exp(-((ax - 402) / 17) ** 2) * ss(-.2, -1.2, az))
    col *= np.clip(f, .82, 1.18)[..., None]
    dist = grid_web_dist(ax, az * 48, 42.0, curve=8.0, spacing_y=48.0, phase=21.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(ax), {**p, 'web_half': .34, 'web_alpha': .42})
    # teal inner wedge
    width = p['arm_teal_w'] * np.interp(ax, [210, 270, 360, 420, 455, 490],
                                        [.30, .88, 1.0, .82, .38, .0]).astype(np.float32)
    d_az = np.abs(np.arctan2(np.sin(az + 1.80), np.cos(az + 1.80)))
    teal_m = ss(width + .02, width - .02, d_az) * ss(210, 255, ax) \
        * ss(p['arm_teal_end'] + 14, p['arm_teal_end'] - 14, ax)
    tcol, thgt, trgh = fabric(p['teal'], ax, az * 48, 'teal', seed=7.7)
    tcol *= np.clip(1 - .14 * np.exp(-((ax - 402) / 20) ** 2), .75, 1.1)[..., None]
    col = mix(col, tcol, teal_m)
    hgt = hgt * (1 - teal_m) + thgt * teal_m
    rgh = rgh * (1 - teal_m) + trgh * teal_m
    # wedge boundary seams (both edges)
    for sgn in (1, -1):
        edge = -1.80 + sgn * width
        d = np.abs(np.arctan2(np.sin(az - edge), np.cos(az - edge))) * 48
        col, hgt, rgh = seam(col, hgt, rgh, d, ax,
                             ss(218, 262, ax) * ss(478, 442, ax), (.08, .04, .05), .30)
    # silver web-shooter plate, inner forearm (underside, near wrist)
    px_, pz_ = ax - 472, (az + np.pi / 2 - .38) * 48
    plate_d = np.hypot(np.maximum(np.abs(px_) - 34, 0),
                       np.maximum(np.abs(pz_) - 21, 0)) \
        + np.minimum(np.maximum(np.abs(px_) - 34, np.abs(pz_) - 21), 0)
    plate = ss(2.5, -2.5, plate_d)
    scol = np.broadcast_to(np.array(p['silver'], np.float32), ax.shape + (3,)).copy()
    scol *= np.clip(.88 + .22 * ss(16, -16, pz_) - .18 * ss(-8, -16, pz_), .55, 1.2)[..., None]
    rim = ss(-4.5, -1.5, plate_d)
    scol = mix(scol, np.array([.16, .17, .20], np.float32), rim * .85)
    hinge = ss(2.4, .9, np.abs(px_ + 2)) * ss(15, 11, np.abs(pz_))
    scol = mix(scol, np.array([.14, .15, .18], np.float32), hinge * .9)
    slots = ss(2.2, .8, np.minimum(np.abs(px_ + 9), np.abs(px_ - 9))) \
        * ss(9, 5, np.abs(pz_))
    scol = mix(scol, np.array([.10, .11, .13], np.float32), slots * .9)
    nozzle = ss(6.5, 3, np.hypot(px_ - 17, pz_))
    scol = mix(scol, np.array([.16, .17, .20], np.float32), nozzle)
    col = mix(col, scol, plate)
    hgt += plate * 1.05 - slots * plate * .4
    rgh = rgh * (1 - plate) + .26 * plate
    # glove cuff seam at wrist
    col, hgt, rgh = seam(col, hgt, rgh, ax - 562, az * 48,
                         np.ones_like(ax), thread_r, .8)
    col *= (.90 + .18 * np.cos(az) ** 2)[..., None]
    put((512, 400, 512, 400), col, hgt, rgh)

    # ================= boot foot =================
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt, rgh = fabric(p['red'], bx, bz, 'red', seed=8.3)
    dist = grid_web_dist(bx, bz, 40.0, curve=8.0, spacing_y=42.0, phase=20.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(bx), {**p, 'web_half': .40, 'web_alpha': .66})
    foot_d = np.abs(np.abs(bx) - 92)
    sole = ss(54, 64, foot_d)
    scol, shgt, srgh = fabric((.30, .045, .055), bx, bz, 'red', seed=9.1)
    col = mix(col, scol, sole)
    hgt = hgt * (1 - sole) + (shgt - .35) * sole
    rgh = rgh * (1 - sole) + np.maximum(srgh, .72) * sole
    tread = ss(2.6, 1.2, np.abs((bz / 17.0) % 1 - .5) * 17.0) * sole
    col *= (1 - tread[..., None] * .45); hgt -= tread * .5
    col, hgt, rgh = seam(col, hgt, rgh, foot_d - 34, bz, np.ones_like(bx),
                         thread_r, .65)
    col, hgt, rgh = seam(col, hgt, rgh, bz - (60 - .006 * foot_d ** 2), bx,
                         1 - sole, thread_r, .5)
    col, hgt, rgh = seam(col, hgt, rgh, bz + 64 - .006 * foot_d ** 2, bx,
                         1 - sole, thread_r, .85)
    col *= (.82 + .28 * ss(-140, 140, bz))[..., None]
    put((0, 800, 512, 224), col, hgt, rgh)

    # ================= gloves =================
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt, rgh = fabric(p['red'], gx, gy, 'red', seed=3.7)
    dist = grid_web_dist(gx, gy, 40.0, curve=7.0, spacing_y=48.0, phase=20.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(gx), {**p, 'web_half': .38, 'web_alpha': .68})
    knuckle = ss(8, 2.5, np.abs(gx - 560))
    col *= 1 - knuckle[..., None] * .28; hgt -= knuckle * .42
    col, hgt, rgh = seam(col, hgt, rgh, gx - 468, gy, np.ones_like(gx),
                         thread_r, .65)
    for fx in (592, 618, 642):
        col, hgt, rgh = seam(col, hgt, rgh, gx - fx, gy,
                             ss(150, 90, np.abs(gy - 980)), thread_r, .8)
    for dy in (-48, 0, 48):
        col, hgt, rgh = seam(col, hgt, rgh, gy - 980 - dy, gx,
                             ss(566, 592, gx), thread_r, .75)
    col *= np.clip(1 - .13 * ss(118, 145, np.abs(gy - 980)), .8, 1.05)[..., None]
    put((512, 800, 256, 224), col, hgt, rgh)

    # ================= mask =================
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt, rgh = fabric(p['red'], plane_x, my, 'red', seed=2.9)
    f = (1 + .11 * np.exp(-((plane_x / 48) ** 2 + ((my - 1688) / 42) ** 2))
         - .14 * ss(1568, 1508, my) - .10 * ss(58, 80, np.abs(plane_x)))
    col *= np.clip(f, .82, 1.12)[..., None]
    dist = web_dist(mx * .66, my, 0, 1632, p['web_spacing'] * .72,
                    spokes=12, seed=6.6)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(mx), {**p, 'web_half': .34, 'web_alpha': .62})
    collar_y = 1498 + .08 * np.abs(plane_x)
    col, hgt, rgh = seam(col, hgt, rgh, my - collar_y, plane_x,
                         ss(88, 64, np.abs(plane_x)), thread_r, .55)
    col *= (1 - .22 * ss(4, 26, collar_y - my)
            * ss(88, 64, np.abs(plane_x)))[..., None]
    put((768, 800, 256, 224), col, hgt, rgh)

    height = np.clip(height, -1.2, 1.9).astype(np.float32)
    rough = np.clip(rough, .15, .9).astype(np.float32)
    img = grade(img, sat=1.02, contrast=1.02)  # near-no atlas grade
    return np.clip(img, 0, 1).astype(np.float32), height, rough

# ---------------------------------------------------------------- render
def render(atlas, prefix, p):
    """Mild-gate preview (sat 1.08/contrast 1.04) + lens overlay."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    graded = grade(atlas)  # mild V3 gate
    paths = G.render_views(geom, graded, prefix,
                           views=('front', 'back', 'side', 'neck', 'chest'))
    for view in ('front', 'neck', 'chest'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        im = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = im.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, p['lens_scale'])
        head = (np.abs(mx) < 94) & (my > 1542) & (my < 1718)
        im[head & (sd < p['frame_w']) & (sd >= -.5)] = [.015, .016, .022]
        im[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--set', action='append', default=[])
    args = ap.parse_args()
    p = dict(P)
    for kv in args.set:
        k, v = kv.split('=', 1)
        p[k] = float(v) if k in P and not isinstance(P[k], tuple) else v
    atlas, height, rough = paint(p)
    assert atlas.shape == (2048, 2048, 3) and height.shape == (2048, 2048) \
        and rough.shape == (2048, 2048)
    assert atlas.dtype == height.dtype == rough.dtype == np.float32
    tag = 'final' if args.final else f'iter{args.iter or 1}'
    os.makedirs(os.path.join(ROOT, 'out/methods/v3'), exist_ok=True)
    Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(ROOT, 'out/methods/v3/classicv3-atlas.png'))
    print(tag, 'atlas mean', atlas.reshape(-1, 3).mean(0).round(3),
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough', round(float(rough.min()), 2), round(float(rough.max()), 2),
          'params', {k: p[k] for k in p if p[k] != P[k]})
    for path in render(atlas, f'v3-classic-{tag}-spidermiles', p):
        print('render', path)

if __name__ == '__main__':
    main()

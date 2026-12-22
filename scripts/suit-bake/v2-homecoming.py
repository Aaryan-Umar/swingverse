#!/usr/bin/env python3
"""V2 suit painter: HOMECOMING (Stark suit) only, native 2048 atlas.

  python3 scripts/suit-bake/v2-homecoming.py --iter 1   # one iteration
  python3 scripts/suit-bake/v2-homecoming.py --final    # final + atlas preview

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
import argparse, importlib.util, os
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
    red=(0.70, 0.042, 0.052), blue=(0.030, 0.145, 0.415),
    bound_mul=1.0, web_alpha=0.60, web_half=0.95, torso_web=44.0,
    mask_web=36.0, chest_scale=0.42, back_scale=0.85,
    inset_w=52.0, boot_top=428.0, band=(202.0, 238.0),
    belt=(940.0, 998.0), grade_sat=1.05, grade_con=1.03,
    shade=1.0, pebble=1.0, inner_arm=1.0,
)
ITERS = {1: dict(),
 # iter2: deepen blue, narrow inset, taller/flatter boots, band down the
 # bicep, denser torso/mask web, taller back spider, wider belt
 2: dict(blue=(0.025, 0.128, 0.362), inset_w=34.0, boot_top=452.0,
         band=(228.0, 264.0), belt=(932.0, 1004.0), torso_web=38.0,
         mask_web=30.0, chest_scale=0.40, back_scale=0.88),
 # iter3: steel-teal blue + deeper red (shader sat still to come),
 # narrower inset, stronger pebble/shading
 3: dict(blue=(0.028, 0.138, 0.332), red=(0.665, 0.037, 0.050),
         inset_w=28.0, pebble=1.3, shade=1.12),
 # iter4: slight vibrancy up (still leaving headroom for shader grade)
 4: dict(grade_sat=1.08, grade_con=1.04),
 # iter5: final polish pass (waist width via bound table below)
 5: dict(),
 # iter6 (coordinator fix): Homecoming webbing is THIN printed lines,
 # not a bold black grid -> narrower core, much lower alpha, wider
 # spacing; blue deeper navy (shader sat 1.22 still to come) with
 # stronger pebble groove contrast; upper-arm band thinner (36->18mm)
 # and moved down the bicep so it stops merging with the dark inner-
 # arm panel into one black patch; chest spider smaller/crisper;
 # belt cartridges get additive grey faces/caps (multiplicative
 # shading on near-black was invisible).
 6: dict(blue=(0.014, 0.068, 0.215), web_alpha=0.40, web_half=0.52,
         torso_web=46.0, mask_web=34.0, chest_scale=0.30,
         band=(242.0, 260.0), pebble=1.55, inner_arm=0.62),
 # iter7: blue lifted a touch off near-black navy (legs read too dark
 # in iter6 side view); belt caps toned down; band stitch seams
 # weakened so band+companion+seams stop reading as barcode stripes.
 7: dict(blue=(0.016, 0.080, 0.238))}
FINAL = dict()  # filled from the last iteration once approved by eye


def _params(it):
    p = dict(BASE)
    for n in sorted(ITERS):
        if n <= it:
            p.update(ITERS[n])
    if it >= 99:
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


def fabric(base, xs, ys, kind, p, seed=0.0):
    """Base cloth (colour, height, rough) for red / blue / inset / hw."""
    out = np.broadcast_to(np.array(base, np.float32), xs.shape + (3,)).copy()
    w, t, g = weave(xs, ys), tone(xs, ys, seed), grain(xs, ys, seed)
    if kind == 'blue':                      # pebbled Stark blue
        pb = pebble(xs, ys)
        out *= (1 + .105 * pb * p['pebble'] + .07 * t + .03 * g
                + .025 * w)[..., None]
        crest = np.maximum(pb, 0)
        out[..., 1] += .004 * crest
        out[..., 2] += .007 * crest        # faint sheen, not electric
        hgt = .30 * pb * p['pebble'] + .10 * w + .05 * t
        rgh = np.clip(.60 - .10 * pb + .05 * t, .30, .90)
    elif kind == 'inset':                   # black-blue mesh inset
        m = np.maximum(np.sin((xs + ys) * .9), np.sin((xs - ys) * .9))
        out *= (1 + .16 * m + .06 * t)[..., None]
        out[..., 2] += .012 * np.maximum(m, 0)
        hgt = .34 * m
        rgh = np.clip(.72 - .08 * m, .45, .92)
    elif kind == 'hw':                      # black hardware / bands
        out *= (1 + .05 * w + .04 * t)[..., None]
        out += (.012 * np.maximum(w, 0))[..., None]
        hgt = np.full(xs.shape, .55, np.float32) + .06 * w
        rgh = np.clip(.34 - .05 * w, .18, .60)
    else:                                   # red suit cloth
        out *= (1 + .085 * w + .075 * t + .04 * g)[..., None]
        out[..., 0] += .026 * np.maximum(w, 0)
        hgt = .20 * w + .06 * g + .04 * t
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
INSET = (0.036, 0.072, 0.152)
SILVER = np.array([.68, .72, .78], np.float32)


def grade(img, sat, contrast):
    lum = img @ np.array([.299, .587, .114], np.float32)
    img = lum[..., None] + (img - lum[..., None]) * sat
    img = (img - .5) * contrast + .5
    return np.clip(img, 0, 1).astype(np.float32)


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
    bottom = 1012 + .13 * df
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
    dist_f = web_dist(b, y, front, 1352, p['torso_web'], spokes=12, seed=2.0)
    dist_b = web_dist(b, y, back, 1408, p['torso_web'], spokes=12, seed=5.0)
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
    icol, ihgt, irgh = fabric(INSET, b, y, 'inset', p, seed=7.7)
    col = mix(col, icol, inset)
    hgt = hgt * (1 - inset) + ihgt * inset
    rgh = rgh * (1 - inset) + irgh * inset
    # Oblique striations in the inset.
    col = shade(col, 1 + .05 * np.sin((y + df * 1.4) * .055), inset)

    # Segmented cartridge belt wrapping the whole waist.
    blo, bhi = p['belt']
    bcol, bhgt, brgh = fabric(BLACK, b, y, 'hw', p, seed=3.3)
    belt = ss(blo - 6, blo + 5, y) * ss(bhi + 6, bhi - 5, y)
    cell_w = 44.0
    cell_ph = ((b - front) / cell_w) % 1.0
    divider = ss(3.4, 1.5, np.abs(cell_ph - .5) * cell_w)
    cell_face = ss(.06, .22, cell_ph) * ss(.94, .78, cell_ph)
    col = mix(col, bcol, belt)
    # Cartridge faces: additive grey (near-black base swallows shading),
    # silver-grey cap strip along the top of each cell, dark divider
    # groove with a lit edge, centre slot + cap dot.
    face_m = belt * cell_face * ss(blo + 9, blo + 17, y) * ss(bhi - 6, bhi - 14, y)
    col = mix(col, np.array([.105, .115, .135], np.float32), face_m * .85)
    cap = belt * cell_face * ss(bhi - 17, bhi - 11, y) * ss(bhi - 3, bhi - 8, y)
    col = mix(col, SILVER, cap * .27)
    col = shade(col, .62, belt * ss(7, 2.5, np.abs(y - (blo + 7))))
    col = mix(col, np.array([.008, .008, .012], np.float32), belt * divider * .9)
    edge = ss(1.6, .6, np.abs(np.abs(cell_ph - .5) * cell_w - 3.2))
    col = mix(col, SILVER, belt * edge * .22)              # divider lit edge
    slot = ss(2.6, 1.2, np.abs((cell_ph - .5) * cell_w)) \
        * ss(13, 7, np.abs(y - (blo + bhi) / 2 + 4))
    col = mix(col, np.array([.010, .010, .016], np.float32), belt * slot * .85)
    dot = ss(4.2, 2.0, np.hypot((cell_ph - .5) * cell_w, y - (bhi - 14)))
    col = mix(col, SILVER, belt * dot * .40)
    hgt += belt * (.95 + .35 * cell_face - .55 * divider)
    rgh = rgh * (1 - belt) + .33 * belt
    # Belt shadow cast on blue below / red above.
    col = shade(col, .70, np.exp(-((y - blo + 16) / 20) ** 2) * ss(blo + 2, blo - 10, y))
    col = shade(col, .82, np.exp(-((y - bhi - 12) / 16) ** 2) * ss(bhi - 2, bhi + 10, y))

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
                         red_mask * ss(150, 105, df), THREAD_RED, strength=.28)

    # Emblems: small black chest spider (drone), larger red back spider.
    for centre, cy, scale, ecol, erough, elong in [
            (front, 1352, p['chest_scale'],
             np.array([.010, .011, .018], np.float32), .28, 1.0),
            (back, 1284, p['back_scale'],
             np.array([.62, .035, .045], np.float32), .36, .76)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        sd = G.spider(plane_x * (1.0 if centre < 0 else .80),
                      (y - cy) * elong + cy, 0, cy, scale)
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
        scol, shgt, srgh = fabric(INSET, u, ly, 'inset', p, seed=6.1)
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
        band = ss(top - 2, top - 12, ly) * ss(top - 44, top - 34, ly)
        kcol, khgt, krgh = fabric(BLACK, u, ly, 'hw', p, seed=8.8)
        col = mix(col, kcol, band)
        col = shade(col, 1.16, band * ss(6, 2, np.abs(ly - (top - 13))))
        col = shade(col, .70, band * ss(6, 2, np.abs(ly - (top - 41))))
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
                                 leg_m * ss(948, 880, ly), THREAD_BLUE, strength=.45)
        col, hgt, rgh = seam(col, hgt, rgh, (np.abs(ang) - np.pi + .10) * 62, ly,
                             leg_m, THREAD_BLUE, strength=.65)
        col, hgt, rgh = seam(col, hgt, rgh, ly - (572 + 24 * np.cos(ang)), u,
                             ss(1.35, .8, np.abs(ang)) * (1 - boot),
                             THREAD_BLUE, strength=.15)
        for off in (52, 66):   # stitching below boot band
            col, hgt, rgh = seam(col, hgt, rgh, ly - top + off, u,
                                 boot, THREAD_RED, strength=.8)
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
    inner = (ss(.72, .40, d_under) * ss(205, 252, ax)
             * ss(438, 392, ax) * p['inner_arm'] * .80)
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
    # Black upper-arm band + thin companion stripe, bevelled edges.
    blo, bhi = p['band']
    for lo, hi, amp in [(blo, bhi, 1.0), (bhi + 7, bhi + 11, .9)]:
        band = ss(lo - 5, lo + 5, ax) * ss(hi + 5, hi - 5, ax)
        col = mix(col, kcol, band)
        col = shade(col, 1.18, band * ss(6, 2, np.abs(ax - (lo + 6))))
        col = shade(col, .68, band * ss(6, 2, np.abs(ax - (hi - 6))))
        hgt += band * .85 * amp
        rgh = rgh * (1 - band) + krgh * band
    # Forearm web-shooter housing on the UNDERSIDE (az=-pi/2): long black
    # bracer, red inset panel, cartridge slots, silver nozzle at wrist.
    housing = (ss(414, 430, ax) * ss(552, 538, ax) * ss(1.56, 1.16, d_under))
    col = mix(col, kcol, housing)
    hgt += housing * 1.0
    rgh = rgh * (1 - housing) + .30 * housing
    inset = ss(434, 446, ax) * ss(528, 516, ax) * ss(1.18, .86, d_under)
    col = mix(col, np.array(p['red'], np.float32) * .80, inset)
    hgt += inset * .30
    for sx in (458, 482, 506):   # cartridge slots on the inset
        slot = ss(4.2, 2.0, np.abs(ax - sx)) * ss(.42, .26, d_under)
        col = mix(col, np.array([.015, .016, .024], np.float32), slot * .9)
        hgt -= slot * .4
    nozzle = ss(11, 5.5, np.hypot(ax - 540, (az + np.pi / 2) * 48))
    col = mix(col, SILVER, nozzle)
    hgt += nozzle * .85
    rgh = rgh * (1 - nozzle) + .25 * nozzle
    dots = np.zeros_like(ax)
    for dx in (448, 472, 496, 520):
        dots = np.maximum(dots, ss(4.6, 2.2, np.hypot(ax - dx, d_under * 48 - 30)))
    col = mix(col, SILVER, dots * housing * .5)
    hgt += dots * .45
    # Black wrist band.
    wrist = ss(556, 564, ax) * ss(584, 576, ax)
    col = mix(col, kcol, wrist)
    hgt += wrist * .8
    rgh = rgh * (1 - wrist) + krgh * wrist
    # Arm seams: deltoid cap arc, inner-panel edges, band/housing stitch.
    col, hgt, rgh = seam(col, hgt, rgh, ax - (196 + 24 * np.cos(az - 1.2)), v,
                         np.ones_like(ax), THREAD_RED, strength=.7)
    for sgn in (1, -1):
        edge_az = -np.pi / 2 + sgn * .95
        col, hgt, rgh = seam(col, hgt, rgh, (az - edge_az) * 48, ax,
                             ss(185, 240, ax) * ss(465, 415, ax),
                             THREAD_BLUE, strength=.7)
    for d in (blo - 9, bhi + 20, 406, 560):
        col, hgt, rgh = seam(col, hgt, rgh, ax - d, v, np.ones_like(ax),
                             THREAD_HW if d > 400 else THREAD_RED,
                             strength=.75 if d > 400 else .30)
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
                         ss(88, 64, np.abs(plane_x)), THREAD_RED, strength=.55)
    col = shade(col, .77, ss(4, 26, collar_y - my) * ss(88, 64, np.abs(plane_x)))
    put((768, 800, 256, 224), col, hgt, rgh)

    img = grade(img, p['grade_sat'], p['grade_con'])
    height = np.clip(height, -1.2, 2.0).astype(np.float32)
    rough = np.clip(rough, .12, .92).astype(np.float32)
    return img, height, rough


def render(geom, atlas, prefix):
    """front/back/side/neck/chest via gentex harness + lens overlay
    (thick black mechanical frame, white fill; preview only)."""
    small = np.asarray(Image.fromarray(
        (np.clip(atlas, 0, 1) * 255).astype(np.uint8)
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
    for pth in render(geom, atlas, f'v2-homecoming-{tag}-spidermiles'):
        print('render', pth)
    if args.final:
        outdir = os.path.join(ROOT, 'out/methods/v2')
        os.makedirs(outdir, exist_ok=True)
        prev = Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8))
        prev.resize((1024, 1024), Image.LANCZOS).save(
            os.path.join(outdir, 'homecoming-atlas.png'))
        print('atlas preview', os.path.join(outdir, 'homecoming-atlas.png'))


if __name__ == '__main__':
    main()

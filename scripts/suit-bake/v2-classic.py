#!/usr/bin/env python3
"""V2 Classic suit painter (Nathan refs image-9ed0052b front/back +
image-5ea11211 navy variant). Prototype only: no shared-file edits,
no commit, no deploy.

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

  python3 scripts/suit-bake/v2-classic.py --iter 1 [--set key=value ...]
  python3 scripts/suit-bake/v2-classic.py --final
Renders: out/shots-suits/v2-classic-{iter<N>,final}-spidermiles-{front,
back,side,neck,chest}.png ; atlas preview out/methods/v2/classic-atlas.png
"""
import argparse, importlib.util, os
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

# Pre-grade palette (post sat1.22/contrast1.10: red ~(.80,.06,.08),
# teal ~(.03,.27,.43) -- teal-blue with real green, not electric).
P = dict(
    red=(.625, .055, .072), teal=(.060, .215, .318),
    red_dark=(.55, .055, .070), teal_dark=(.045, .165, .250),
    black=(.012, .014, .020), silver=(.74, .78, .84),
    web_spacing=28.5, web_half=0.52, web_alpha=.70,
    bound_waist=84.0, bound_abs=98.0, bound_chest=158.0,
    belt_top=1049.0, belt_bot=1001.0, belt_chevron=20.0,
    yoke_y=1366.0, yoke_slope=.13,
    boot_top=408.0, arm_teal_w=.63, arm_teal_end=505.0,
    chest_cy=1306.0, chest_w=.78, chest_h=.88,
    back_cy=1252.0, back_w=1.50, back_h=.86,
    lens_scale=1.07, frame_w=5.0,
)

def grade(img, sat=1.22, contrast=1.10, pivot=.16):
    """Shader grade simulated for previews (not baked into paint())."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .82, .82 + (img - .82) * .45, img)
    img = np.where(img < .035, img * .72, img)
    return np.clip(img, 0, 1).astype(np.float32)

# ---------------------------------------------------------------- helpers
def fabric(base, xs, ys, kind, seed=0.0):
    """Cloth albedo/height/rough: weave + tonal drift; teal gets the
    fine mesh-dot texture visible in the refs, red stays smoother."""
    out = np.broadcast_to(np.array(base, np.float32), xs.shape + (3,)).copy()
    weave = np.sin(xs * 1.55 + seed) * np.sin(ys * 1.55 - seed)
    tone = np.sin(xs * .012 + seed + np.sin(ys * .009) * 2.0) * \
        np.sin(ys * .010 - seed + np.sin(xs * .007) * 1.6)
    if kind == 'teal':
        dots = np.sin(xs * 2.6) * np.sin(ys * 2.6)
        out *= (1 + .055 * weave + .07 * tone + .05 * dots)[..., None]
        out[..., 1] += .010 * np.maximum(dots, 0)   # teal sheen crest
        out[..., 2] += .012 * np.maximum(dots, 0)
        hgt = .10 * weave + .12 * dots + .04 * tone
        rgh = np.clip(.58 - .07 * dots + .04 * tone, .3, .85)
    else:
        out *= (1 + .045 * weave + .06 * tone)[..., None]
        out[..., 0] += .018 * np.maximum(weave, 0)
        hgt = .08 * weave + .04 * tone
        rgh = np.clip(.47 - .06 * weave + .04 * tone, .25, .8)
    return out, hgt.astype(np.float32), rgh.astype(np.float32)

def web_dist(px, py, cx, cy, spacing, spokes=14, seed=0.0):
    """Distance to fine radial web: sagging rings + spokes, slight
    irregularity so it reads printed/stitched, not a perfect grid."""
    qx = px - cx + 3.5 * np.sin((py - cy) * .018 + seed)
    qy = (py - cy) * .90 + 3.5 * np.sin((px - cx) * .016 - seed)
    r = np.hypot(qx, qy); ang = np.arctan2(qy, qx)
    phase = .5 + ang / (2 * np.pi) * spokes + .10 * np.sin(ang * 3 + seed)
    frac = phase % 1.0
    sag = .16 * spacing * np.sin(np.pi * frac) ** 1.5 * ss(0, spacing * 1.2, r)
    ring = np.abs(((r + sag) / spacing) % 1 - .5) * spacing
    spoke = np.abs(frac - .5) * np.maximum(r, 40) * (2 * np.pi / spokes)
    return np.minimum(ring, spoke)

def grid_web_dist(px, py, spacing, curve=13.0, spacing_y=None, phase=0.0):
    """Curved grid web distance for limbs/boots (radial distorts there).
    spacing = lines of constant px, spacing_y = lines of constant py;
    limbs/boots use sparse longitudinals so they don't read as a grid."""
    sy = spacing if spacing_y is None else spacing_y
    uu = px + phase + curve * np.sin(py / 190.0)
    vv = py + curve * .7 * np.cos(px / 210.0)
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

def spider_sd(px, py, cy, wscale, hscale, kind):
    """Custom slender spider SDF (plane mm). Chest: small body, long
    near-vertical legs. Back: tall, legs arc up then long down."""
    x = np.abs(px) / wscale
    y = (py - cy) / hscale
    if kind == 'chest':
        # body: small teardrop (head up, abdomen down)
        taper = 1 - .42 * np.clip(-(y + 14) / 32, 0, 1) ** 1.5
        d = np.minimum((np.hypot(px / wscale / 9.5, (y - 18) / 14) - 1) * 9.5,
                       (np.hypot(px / wscale / (13.5 * taper), (y + 14) / 32) - 1) * 13.5)
        legs = [  # (ax,ay,bx,by,halfwidth) mirrored, y up
            (6, 24, 26, 66, 3.2), (26, 66, 34, 96, 2.1),      # top, near vertical
            (8, 12, 40, 34, 3.4), (40, 34, 52, 8, 2.2),        # upper-mid out/down
            (8, -4, 38, -22, 3.4), (38, -22, 46, -62, 2.2),   # lower-mid long down
            (6, -24, 22, -70, 3.2), (22, -70, 26, -118, 2.0)] # bottom, long parallel
    else:
        taper = 1 - .40 * np.clip(-(y + 6) / 44, 0, 1) ** 1.5
        d = np.minimum((np.hypot(px / wscale / 15, (y - 34) / 22) - 1) * 15,
                       (np.hypot(px / wscale / (20 * taper), (y + 6) / 46) - 1) * 20)
        legs = [  # arcs: out a little, then long up/down near-parallel
            (10, 44, 36, 90, 5.0), (36, 90, 43, 130, 3.1),
            (13, 26, 54, 54, 5.2), (54, 54, 64, 4, 3.4), (64, 4, 60, -44, 2.7),
            (13, 2, 52, -32, 5.2), (52, -32, 58, -110, 3.4),
            (10, -32, 30, -108, 4.8), (30, -108, 34, -178, 2.9)]
    for ax, ay, bx, by, w in legs:
        d = np.minimum(d, G.seg_d(x, y, ax, ay, bx, by) - w)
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
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt, rgh = fabric(p['teal'], b, y, 'teal', seed=1.3)
    # teal shading: spine valley, blade/lat lift, side falloff
    f = (1 - .20 * np.exp(-(db / 55) ** 2) * ss(1000, 1120, y) * ss(1480, 1400, y)
         + .16 * np.exp(-(((db - 105) / 60) ** 2 + ((y - 1300) / 105) ** 2))
         - .10 * ss(240, 290, np.minimum(df, db)))
    col *= np.clip(f, .68, 1.25)[..., None]

    bound = np.interp(y, [830, 1000, 1060, 1140, 1220, 1290, 1345, 1400, 1460, 1520],
                      [p['bound_waist'], p['bound_waist'], p['bound_waist'] + 4,
                       p['bound_abs'], p['bound_abs'] + 16, 132,
                       p['bound_chest'], 198, 208, 182]).astype(np.float32)
    # belt geometry (wraps whole torso; front chevron dip)
    front_m = ss(215, 125, df)
    belt_top = p['belt_top'] - p['belt_chevron'] * .65 * np.exp(-(df / 85) ** 2) * front_m
    belt_bot = p['belt_bot'] - p['belt_chevron'] * np.exp(-(df / 80) ** 2) * front_m
    belt = ss(belt_bot - 6, belt_bot + 6, y) * ss(belt_top + 6, belt_top - 6, y)
    # red front column: bound width, from belt top to neck
    panel = ss(bound + 5, bound - 5, df) * ss(belt_top - 6, belt_top + 8, y)
    # shoulder caps: red over deltoids/side-top, teal wedge below armpit
    caps = ss(1318, 1376, y) * ss(305, 238, df)
    # back yoke: red shoulders/upper back, edge curving up to sides
    yoke_edge = p['yoke_y'] + p['yoke_slope'] * db
    yoke = ss(yoke_edge - 8, yoke_edge + 10, y) * ss(330, 250, db)
    red_mask = np.clip(np.maximum(np.maximum(panel, caps), np.maximum(yoke, belt)), 0, 1)
    rcol, rhgt, rrgh = fabric(p['red'], b, y, 'red', seed=4.1)
    # red shading: pec lift, sternum valley, ab grooves (mild, baked)
    f = (1 + .13 * np.exp(-(((df - 82) / 62) ** 2 + ((y - 1352) / 78) ** 2))
         - .10 * np.exp(-(df / 24) ** 2) * ss(1170, 1280, y) * front_m
         - .07 * ss(bound - 46, bound - 4, df) * front_m)
    for ay in (1206, 1136, 1072):
        f = f - .09 * np.exp(-((y - ay) / 9) ** 2) * ss(105, 55, df)
    rcol *= np.clip(f, .74, 1.22)[..., None]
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
                      spokes=14, seed=2.0)
    dist_b = web_dist(plane_b, y, 0, 1392, p['web_spacing'], spokes=14, seed=5.0)
    dist = np.where(df < db, dist_f, dist_b)
    web_m = red_mask * (1 - belt) * (1 - .95 * ss(1378, 1442, y) * front_m) * (1 - .85 * ss(1428, 1480, y) * (1 - front_m))
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, web_m, p)
    belt_v = np.abs(((b / 46.0) % 1) - .5) * 46.0
    belt_h = np.abs(y - (belt_top + belt_bot) / 2)
    col, hgt, rgh = apply_web(col, hgt, rgh, np.minimum(belt_v, belt_h),
                              belt, {**p, 'web_half': .48, 'web_alpha': .62})

    # seams: column boundary, yoke edge, belt edges, back centre
    thread_t = (.10, .22, .30); thread_r = (.20, .05, .06)
    torso_m = ss(1040, 1100, y) * ss(1470, 1410, y)
    col, hgt, rgh = seam(col, hgt, rgh, df - bound - 9, y,
                         torso_m * ss(430, 350, df), thread_t, .85)
    col, hgt, rgh = seam(col, hgt, rgh, y - yoke_edge - 9, b,
                         ss(320, 240, db) * ss(330, 250, df), thread_t, .85)
    col, hgt, rgh = seam(col, hgt, rgh, y - belt_top + 3, b,
                         np.ones_like(y), thread_r, .9)
    col, hgt, rgh = seam(col, hgt, rgh, y - belt_bot - 3, b,
                         np.ones_like(y), thread_r, .9)
    col, hgt, rgh = seam(col, hgt, rgh, db - 14, y,
                         ss(300, 220, db) * ss(1000, 1080, y) * ss(1400, 1330, y),
                         thread_t, .5)

    # emblems
    for plane, dcent, cy, ws, hs, kind, ecol, erough in [
            (plane_f, df, p['chest_cy'], p['chest_w'], p['chest_h'], 'chest',
             p['black'], .32),
            (plane_b, db, p['back_cy'], p['back_w'], p['back_h'], 'back',
             (.70, .065, .072), .38)]:
        sd = spider_sd(plane, y, cy, ws, hs, kind)
        side = ss(300, 215, dcent)
        if kind == 'chest':   # clear webbing halo so slender legs read
            halo = ss(13, 4, sd) * side
            col = mix(col, np.array(p['red'], np.float32), halo * .9)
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
        col *= np.clip(f, .7, 1.28)[..., None]
        col *= (.82 + .30 * np.cos(ang) ** 2)[..., None]
        # mid-calf boot, near-straight top, slight front rise
        top = p['boot_top'] + 9 * np.cos(ang) + 3 * np.cos(2 * ang)
        boot = ss(top + 7, top - 7, ly)
        bcol, bhgt, brgh = fabric(p['red'], ang * 62, ly, 'red', seed=5.0 + side_i)
        bcol *= np.clip(1 + .14 * np.exp(-(ang / .34) ** 2) * ss(180, 300, ly)
                        - .16 * np.exp(-(((np.abs(ang) - np.pi) / .6) ** 2))
                        - .09 * np.exp(-((ly - 242) / 13) ** 2)
                        * ss(1.0, .35, np.abs(ang)), .7, 1.25)[..., None]
        col = mix(col, bcol, boot)
        hgt = hgt * (1 - boot) + bhgt * boot
        rgh = rgh * (1 - boot) + brgh * boot
        dist = grid_web_dist(ang * 62, ly, 58.0, curve=6.0, spacing_y=42.0, phase=29.0)
        boot_m = boot * (.12 + .88 * ss(200, 275, ly)) * (1 - .92 * ss(2.2, 2.95, np.abs(ang)))
        col, hgt, rgh = apply_web(col, hgt, rgh, dist, boot_m, {**p, 'web_half': .48, 'web_alpha': .58})
        # boot-top seam + cuff shadow, leg seams
        col *= (1 - .24 * np.exp(-((ly - top - 18) / 20) ** 2)
                * ss(top - 4, top + 12, ly) * (1 - boot))[..., None]
        col, hgt, rgh = seam(col, hgt, rgh, ly - top + 12, ang * 62,
                             np.ones_like(ly), thread_r, .9)
        for a0 in (1.57, -1.57):
            col, hgt, rgh = seam(col, hgt, rgh, (ang - a0) * 62, ly,
                                 ss(500, 570, ly) * ss(965, 905, ly),
                                 thread_t, .7)
        col, hgt, rgh = seam(col, hgt, rgh, (np.abs(ang) - np.pi + .10) * 62, ly,
                             ss(500, 570, ly), thread_t, .6)
        col, hgt, rgh = seam(col, hgt, rgh, ly - 205, ang * 62, boot,
                             thread_r, .5)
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
    col *= np.clip(f, .74, 1.28)[..., None]
    dist = grid_web_dist(ax, az * 48, 34.0, curve=8.0, spacing_y=56.0, phase=17.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(ax), {**p, 'web_half': .48, 'web_alpha': .58})
    # teal inner wedge
    width = p['arm_teal_w'] * np.interp(ax, [235, 290, 370, 445, 510, 560],
                                        [.15, 1.0, 1.0, .82, .45, .0]).astype(np.float32)
    d_az = np.abs(np.arctan2(np.sin(az + np.pi / 2), np.cos(az + np.pi / 2)))
    teal_m = ss(width + .10, width - .10, d_az) * ss(262, 306, ax) \
        * ss(p['arm_teal_end'] + 18, p['arm_teal_end'] - 18, ax)
    tcol, thgt, trgh = fabric(p['teal'], ax, az * 48, 'teal', seed=7.7)
    tcol *= np.clip(1 - .14 * np.exp(-((ax - 402) / 20) ** 2), .75, 1.1)[..., None]
    col = mix(col, tcol, teal_m)
    hgt = hgt * (1 - teal_m) + thgt * teal_m
    rgh = rgh * (1 - teal_m) + trgh * teal_m
    # wedge boundary seams (both edges)
    for sgn in (1, -1):
        edge = -np.pi / 2 + sgn * width
        d = np.abs(np.arctan2(np.sin(az - edge), np.cos(az - edge))) * 48
        col, hgt, rgh = seam(col, hgt, rgh, d, ax,
                             ss(262, 300, ax) * ss(535, 495, ax), thread_t, .5)
    # silver web-shooter plate, inner forearm (underside, near wrist)
    px_, pz_ = ax - 462, (az + np.pi / 2 + .85) * 48
    plate_d = np.hypot(np.maximum(np.abs(px_) - 30, 0),
                       np.maximum(np.abs(pz_) - 19, 0)) \
        + np.minimum(np.maximum(np.abs(px_) - 30, np.abs(pz_) - 19), 0)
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
    col *= (.84 + .28 * np.cos(az) ** 2)[..., None]
    put((512, 400, 512, 400), col, hgt, rgh)

    # ================= boot foot =================
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt, rgh = fabric(p['red'], bx, bz, 'red', seed=8.3)
    dist = grid_web_dist(bx, bz, 40.0, curve=8.0, spacing_y=42.0, phase=20.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(bx), {**p, 'web_half': .48, 'web_alpha': .58})
    foot_d = np.abs(np.abs(bx) - 92)
    sole = ss(54, 64, foot_d)
    scol, shgt, srgh = fabric((.30, .045, .055), bx, bz, 'red', seed=9.1)
    col = mix(col, scol, sole)
    hgt = hgt * (1 - sole) + (shgt - .35) * sole
    rgh = rgh * (1 - sole) + np.maximum(srgh, .72) * sole
    tread = ss(2.6, 1.2, np.abs((bz / 17.0) % 1 - .5) * 17.0) * sole
    col *= (1 - tread[..., None] * .45); hgt -= tread * .5
    col, hgt, rgh = seam(col, hgt, rgh, foot_d - 34, bz, np.ones_like(bx),
                         thread_r, .9)
    col, hgt, rgh = seam(col, hgt, rgh, bz - (60 - .006 * foot_d ** 2), bx,
                         1 - sole, thread_r, .5)
    col, hgt, rgh = seam(col, hgt, rgh, bz + 64 - .006 * foot_d ** 2, bx,
                         1 - sole, thread_r, .85)
    col *= (.82 + .28 * ss(-140, 140, bz))[..., None]
    put((0, 800, 512, 224), col, hgt, rgh)

    # ================= gloves =================
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt, rgh = fabric(p['red'], gx, gy, 'red', seed=3.7)
    dist = grid_web_dist(gx, gy, 30.0, curve=7.0, spacing_y=40.0, phase=15.0)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(gx), {**p, 'web_half': .46, 'web_alpha': .60})
    knuckle = ss(8, 2.5, np.abs(gx - 560))
    col *= 1 - knuckle[..., None] * .28; hgt -= knuckle * .42
    col, hgt, rgh = seam(col, hgt, rgh, gx - 468, gy, np.ones_like(gx),
                         thread_r, .9)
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
    col *= np.clip(f, .72, 1.2)[..., None]
    dist = web_dist(mx * .66, my, 0, 1632, p['web_spacing'] * .82,
                    spokes=10, seed=6.6)
    col, hgt, rgh = apply_web(col, hgt, rgh, dist, np.ones_like(mx), {**p, 'web_half': .46, 'web_alpha': .62})
    collar_y = 1498 + .08 * np.abs(plane_x)
    col, hgt, rgh = seam(col, hgt, rgh, my - collar_y, plane_x,
                         ss(88, 64, np.abs(plane_x)), thread_r, .55)
    col *= (1 - .22 * ss(4, 26, collar_y - my)
            * ss(88, 64, np.abs(plane_x)))[..., None]
    put((768, 800, 256, 224), col, hgt, rgh)

    height = np.clip(height, -1.2, 1.9).astype(np.float32)
    rough = np.clip(rough, .15, .9).astype(np.float32)
    return np.clip(img, 0, 1).astype(np.float32), height, rough

# ---------------------------------------------------------------- render
def render(atlas, prefix, p):
    """Graded preview (shader grade on top) + lens overlay, 5 views."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    graded = grade(atlas)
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
    os.makedirs(os.path.join(ROOT, 'out/methods/v2'), exist_ok=True)
    Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(ROOT, 'out/methods/v2/classic-atlas.png'))
    print(tag, 'atlas mean', atlas.reshape(-1, 3).mean(0).round(3),
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough', round(float(rough.min()), 2), round(float(rough.max()), 2),
          'params', {k: p[k] for k in p if p[k] != P[k]})
    for path in render(atlas, f'v2-classic-{tag}-spidermiles', p):
        print('render', path)

if __name__ == '__main__':
    main()

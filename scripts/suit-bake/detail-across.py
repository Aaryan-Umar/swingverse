#!/usr/bin/env python3
"""Detail prototype: Across the Spider-Verse (Miles) enhanced atlas.

  python3 out/methods/detail/across.py [--prefix detail-across]

Original procedural painting in the existing 1024 anatomical chart
layout (same charts as scripts/suit-bake/method-q-suits.py paint()):
black mesh-panel suit, hand-sprayed red spider emblem front/back
(overspray speckle + paint drips + mottled interior), fine raised red
webbing, perforated mesh side/underarm panels, jacket-like princess /
yoke / hem seams with dashed stitching, red ribcage-to-palm striping,
red fingers with black webbing and knuckle segmentation, and
sneaker-like red/black high-top boots (toe cap, laces, eyelets,
off-white midsole, red outsole pinstripe). No copied textures; design
notes from public references (see report). Outputs 1024 atlas +
height + rough (+ normal with rough in alpha) PNGs beside this file
and renders front/back/neck/chest via method-gentex.render_views on
out/methods/lens/q-spidermiles.npz, with red lens frames overlaid
(method-lens.lens_sd_across, as in method-q-suits.render). Prototype only:
nothing under src/ is touched.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/detail')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
Q = _mod('method_q_suits', os.path.join(ROOT, 'scripts/suit-bake/method-q-suits.py'))
ss, mix = G.ss, G.mix

# Palette (albedo values the preview shader lights; deep, not neon).
BLACK   = np.array([.030, .032, .042], np.float32)   # main suit black
BLACK2  = np.array([.052, .055, .070], np.float32)   # lighter panel black
MESH    = np.array([.020, .022, .030], np.float32)   # perforated mesh
RED     = np.array([.80, .038, .085], np.float32)    # Across pink-red
RED_HI  = np.array([.96, .075, .125], np.float32)
RED_DK  = np.array([.42, .018, .045], np.float32)
WEB_RED = np.array([.62, .030, .065], np.float32)    # webbing, dimmer
CREAM   = np.array([.86, .83, .76], np.float32)      # sneaker midsole
GREY    = np.array([.27, .28, .31], np.float32)      # stitching / eyelets
DARK    = np.array([.010, .010, .014], np.float32)

CHARTS = [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
          (512, 400, 512, 400), (0, 800, 512, 224), (512, 800, 256, 224),
          (768, 800, 256, 224)]

def grid(w, h, x0, x1, y0, y1):
    xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
    ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
    return xs, ys

def noise(shape, cells, seed):
    """Deterministic value noise in 0..1 at the given cell count."""
    rng = np.random.default_rng(seed)
    small = (rng.random((cells, cells)) * 255).astype(np.uint8)
    img = Image.fromarray(small).resize((shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255

def weave(xs, ys, amp=.045):
    return 1 + amp * np.sin(xs * 2.6) * np.sin(ys * 2.6) \
             + amp * .6 * np.sin(ys * .5 + np.sin(xs * .04) * 2)

def mesh_dots(xs, ys, spacing=13.0):
    """Perforated mesh: dark holes on a staggered grid (0..1 mask)."""
    row = np.floor(ys / spacing)
    xo = (row % 2) * spacing * .5
    dx = np.abs(((xs + xo) / spacing) % 1 - .5) * spacing
    dy = np.abs((ys / spacing) % 1 - .5) * spacing
    return ss(2.6, 1.2, np.hypot(dx, dy))

def stitch(dist, along, period=15.0, width=1.15):
    """Dashed stitching along a seam: dist to seam line, along = arc pos."""
    dash = ss(.18, .30, (along / period) % 1) * ss(.82, .70, (along / period) % 1)
    return ss(width + .8, width - .4, np.abs(dist)) * dash

def cloth(base, xs, ys, seed=1, mesh_mask=None, web=None, web_alpha=.30,
          web_col=WEB_RED, rough=.62):
    """Fabric base: weave + mottling, optional mesh holes / raised web."""
    h, w = xs.shape
    mott = .88 + .24 * noise((h, w), 24, seed)
    col = np.broadcast_to(base, (h, w, 3)).copy() * (weave(xs, ys) * mott)[..., None]
    hgt = (noise((h, w), 96, seed + 7) - .5) * .10
    rgh = np.full((h, w), rough, np.float32)
    if mesh_mask is not None:
        dots = mesh_dots(xs, ys) * mesh_mask
        col = mix(col, DARK, dots * .85)
        col = mix(col, MESH, mesh_mask * .55)
        hgt -= dots * .38
        rgh = rgh * (1 - mesh_mask) + .82 * mesh_mask
    if web is not None:
        col = mix(col, web_col, web * web_alpha)
        hgt += web * .42                      # puff-printed relief
        rgh = rgh * (1 - web) + .46 * web
    return col, hgt, rgh

def seam(col, hgt, rgh, dist, along, stitch_col=GREY, groove=.55, stitched=True):
    """Grooved seam with dashed stitching offset to one side."""
    g = ss(2.6, .8, np.abs(dist))
    col *= 1 - g[..., None] * groove
    hgt -= g * .5
    st = stitch(dist - 6.5, along) if stitched else np.zeros_like(dist)
    col = mix(col, stitch_col, st * .5)
    hgt += st * .18
    return col, hgt, rgh

# ---------------------------------------------------------- spray emblem
def spider_sd(px, py, scale):
    """Chunky angular spider SDF (mm), original geometry: thick body,
    bent legs with pointed tips -- stencil/spray silhouette, no wiggle."""
    x, y = px / scale, py / scale
    qx = np.abs(x)
    d = np.minimum((np.hypot(x / 24, (y + 2) / 44) - 1) * 24,
                   (np.hypot(x / 14, (y - 48) / 17) - 1) * 14)
    for ax, ay, bx, by, w in [(11, 34, 52, 72, 8.2), (52, 72, 88, 60, 4.6),
                              (13, 18, 60, 42, 8.2), (60, 42, 92, 22, 4.6),
                              (13, -2, 62, -1, 7.8), (62, -1, 94, -38, 4.4),
                              (10, -24, 46, -58, 7.2), (46, -58, 70, -98, 4.2)]:
        d = np.minimum(d, G.seg_d(qx, y, ax, ay, bx, by) - w)
    return d * scale

def spray_emblem(col, hgt, rgh, plane_x, y, cy, scale, seed):
    """Spray-painted emblem: noisy stencil edge, mottled interior,
    overspray speckle halo, and paint drips below leg tips / body."""
    h, w = plane_x.shape
    sd = spider_sd(plane_x, y - cy, scale)
    edge_n = (noise((h, w), 160, seed) - .5) * 2.6 \
           + (noise((h, w), 48, seed + 1) - .5) * 2.2
    sd_n = sd + edge_n
    core = ss(1.6, -1.6, sd_n)
    # Stencil breaks: thin unpainted flecks, denser near the edge.
    fleck = ss(.90, .97, noise((h, w), 220, seed + 2)) * ss(-10, -2, sd_n)
    core = core * (1 - fleck * .55)
    mott = noise((h, w), 90, seed + 3)
    paint = mix(np.broadcast_to(RED_DK, (h, w, 3)).copy(),
                np.broadcast_to(RED_HI, (h, w, 3)).copy(),
                np.clip(.38 + mott * .62, 0, 1))
    paint = mix(paint, RED, np.full((h, w), .45, np.float32))
    col = mix(col, paint, core * .97)
    hgt += core * .30
    rgh = rgh * (1 - core) + .40 * core
    # Overspray: speckle density falls off with distance outside edge.
    speck = noise((h, w), 340, seed + 4)
    halo = ss(15, 2, sd_n) * ss(.62, .97, speck + ss(13, 0, sd_n) * .35) \
         * ss(-1, 3, sd_n)
    col = mix(col, RED, halo * .38)
    hgt += halo * .06
    # Drips: tapered runs downward from body and lower leg tips.
    for dx, dy, length, wid in [(0, -40, 46, 3.4), (-58, -64, 40, 2.8),
                                (58, -64, 34, 2.8), (-84, -34, 26, 2.2),
                                (84, -34, 30, 2.2), (-16, -42, 26, 2.0),
                                (20, -42, 20, 2.0)]:
        dx, dy, length = dx * scale, cy + dy * scale, length * scale
        t = np.clip((dy - y) / max(length, 1), 0, 1)
        in_run = ss(dy + 2, dy - 4, y) * ss(dy - length - 6, dy - length + 4, y)
        wob = np.sin(y * .09 + dx) * 1.2
        drip = ss(wid, wid * .35, np.abs(plane_x - dx - wob * t)) * in_run
        bulb = ss(wid * 1.7, wid * .6,
                  np.hypot(plane_x - dx - wob, y - (dy - length)))
        a = np.maximum(drip * (1 - t * .35), bulb) * .9
        col = mix(col, paint, a)
        hgt += a * .22
        rgh = rgh * (1 - a) + .38 * a
    return col, hgt, rgh

# ------------------------------------------------------------------ paint
def paint():
    img = np.zeros((1024, 1024, 3), np.float32)
    height = np.zeros((1024, 1024), np.float32)
    rough = np.full((1024, 1024), .62, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = rect
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    # ---- torso: bArc -581..581 (front -290, back +291), y 1520..830
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    dmin = np.minimum(df, db)
    # Mesh side panels between princess seam and ribcage stripe.
    mesh_mask = ss(140, 175, dmin) * ss(275, 235, dmin) * ss(1460, 1380, y)
    web = np.maximum(
        L.radial_web(172 * np.sin((b - front) / 185), y, 0, 1362, 34) * ss(330, 240, df),
        L.radial_web(172 * np.sin((b - back) / 185), y, 0, 1330, 34) * ss(330, 240, db))
    col, hgt, rgh = cloth(BLACK, b, y, seed=11, mesh_mask=mesh_mask,
                          web=web, web_alpha=.25)
    # Shoulder yoke panel (jacket-like), slightly lighter, curved seam.
    yoke_line = 1408 - .00055 * dmin ** 2
    yoke = ss(yoke_line - 4, yoke_line + 6, y) * ss(360, 280, dmin)
    col = mix(col, BLACK2, yoke * .8)
    col, hgt, rgh = seam(col, hgt, rgh, y - yoke_line, b)
    # Princess seams front and back.
    for d in (df, db):
        seam_x = 122 + 16 * np.sin((y - 1000) / 260)
        col, hgt, rgh = seam(col, hgt, rgh, d - seam_x, y,
                             stitch_col=np.array([.55, .10, .13], np.float32))
    # Waist hem band + seam (jacket hem) with ribbing below.
    hem = ss(1018, 1006, y) * ss(958, 972, y)
    rib = .5 + .5 * np.sin(b * 1.9)
    col *= 1 - hem[..., None] * .18
    hgt += hem * (rib - .5) * .30
    col, hgt, rgh = seam(col, hgt, rgh, y - 1014, b)
    # Red ribcage stripe: tapered, from underarm down to hem, stitched.
    stripe_w = 6 + 4.5 * ss(1350, 1050, y)
    stripe = ss(stripe_w + 3, stripe_w - 3, np.abs(dmin - 218)) \
           * ss(930, 985, y) * ss(1420, 1345, y)
    col = mix(col, RED, stripe * .95)
    hgt += stripe * .34
    rgh = rgh * (1 - stripe) + .44 * stripe
    col, hgt, rgh = seam(col, hgt, rgh, np.abs(dmin - 218) - stripe_w - 2, y,
                         stitch_col=GREY, groove=.25)
    # Collar: ribbed band + red piping at the neck.
    collar = ss(1462, 1480, y)
    col = mix(col, MESH, collar * .8)
    hgt += collar * (rib - .5) * .45
    pipe = ss(3.2, 1.2, np.abs(y - 1466))
    col = mix(col, RED, pipe * .9); hgt += pipe * .3
    # Spray emblems: front medium, back larger (readable in motion).
    for centre, cy, scale, seed in [(front, 1358, .98, 21), (back, 1328, 1.18, 31)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        near = ss(320, 230, np.abs(b - centre))
        c2, h2, r2 = spray_emblem(col, hgt, rgh, plane_x, y, cy, scale, seed)
        col = mix(col, c2, near); hgt = hgt * (1 - near) + h2 * near
        rgh = rgh * (1 - near) + r2 * near
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---- legs: angle, y 980..120; plain black, outer red stripe,
    #      knee/thigh seams, sneaker high-top at the ankle.
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62
        mesh_mask = ss(.9, 1.5, np.abs(ang)) * ss(2.6, 2.0, np.abs(ang)) \
                  * ss(300, 420, ly)
        web = L.radial_web(lx, ly, 0, 700, 38) * .35   # barely-there
        col, hgt, rgh = cloth(BLACK, lx, ly, seed=41 + side_i,
                              mesh_mask=mesh_mask, web=web, web_alpha=.16)
        col *= (.84 + .28 * np.cos(ang) ** 2)[..., None]
        outer = -1.62 if side_i == 0 else 1.62
        stripe = ss(.13, .06, np.abs(ang - outer)) * ss(900, 820, ly) \
               * ss(235, 320, ly)
        col = mix(col, RED, stripe * .95); hgt += stripe * .32
        rgh = rgh * (1 - stripe) + .44 * stripe
        # Knee panel seams (front) + diagonal thigh seam.
        for sy in (512, 556):
            d = (ly - sy - 18 * np.cos(ang)) * ss(-.5, .4, np.cos(ang)) \
                + 60 * ss(.4, -.5, np.cos(ang))
            col, hgt, rgh = seam(col, hgt, rgh, d, lx)
        col, hgt, rgh = seam(col, hgt, rgh,
                             ly - (760 - 90 * np.sin(ang - outer)), lx)
        # Sneaker high-top upper over the ankle/shin bottom.
        top = 292 + 14 * np.cos(ang)
        upper = ss(top + 6, top - 6, ly)
        vamp = ss(.75, .25, np.abs(ang)) * upper          # black front
        side_panel = ss(.10, .05, np.abs(np.abs(ang) - 1.55)) * upper
        col = mix(col, BLACK2, upper * .85)
        col = mix(col, MESH, vamp * .6)
        col = mix(col, RED, side_panel * .9)
        hgt += upper * .22 + side_panel * .18
        rgh = rgh * (1 - upper) + .52 * upper
        collar = ss(238, 252, ly) * ss(top + 4, top - 8, ly)
        col = mix(col, RED_DK, collar * .85)
        hgt += collar * ((.5 + .5 * np.sin(lx * 1.7)) - .5) * .5
        col, hgt, rgh = seam(col, hgt, rgh, ly - top, lx, groove=.4)
        # Midsole band + red outsole pinstripe at the very bottom.
        sole = ss(168, 156, ly)
        col = mix(col, DARK, sole * .7); hgt += sole * .5
        rgh = rgh * (1 - sole) + .80 * sole
        pin = ss(4.5, 2.0, np.abs(ly - 150))
        col = mix(col, RED, pin * .6); hgt += pin * .3
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---- arms: |x| 130..650, angle around arm; red webbing, deltoid
    #      slash, underarm stripe widening toward the palm, cuff.
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    mesh_mask = ss(-.55, -1.1, az) * ss(-2.4, -1.9, az)
    web = L.radial_web(ax, az * 48, 300, 0, 34)
    col, hgt, rgh = cloth(BLACK, ax, az * 48, seed=51, mesh_mask=mesh_mask,
                          web=web, web_alpha=.34)
    col *= (.84 + .28 * np.cos(az) ** 2)[..., None]
    slash = ss(196, 226, ax) * ss(312, 278, ax + 46 * np.sin(az)) \
          * ss(-.25, .35, az) * ss(2.15, 1.65, az)
    col = mix(col, RED, slash * .92); hgt += slash * .30
    rgh = rgh * (1 - slash) + .46 * slash
    under_w = .13 + .20 * ss(300, 540, ax)
    under = ss(under_w + .05, under_w - .05, np.abs(az + 1.38)) \
          * ss(215, 275, ax)
    col = mix(col, RED, under * .95); hgt += under * .32
    rgh = rgh * (1 - under) + .44 * under
    col, hgt, rgh = seam(col, hgt, rgh, ax - 392, az * 48)       # elbow
    col, hgt, rgh = seam(col, hgt, rgh, az * 48 - 62, ax)        # forearm
    shooter = ss(488, 500, ax) * ss(530, 518, ax)
    col = mix(col, np.array([.07, .07, .09], np.float32), shooter * .94)
    col = mix(col, RED_HI, ss(9, 4, np.abs(ax - 509))
              * ss(.7, .25, np.abs(az)) * .95)
    hgt += shooter * .8
    rgh = rgh * (1 - shooter) + .30 * shooter
    cuff = ss(536, 548, ax) * ss(584, 570, ax)
    col = mix(col, RED_DK, cuff * .8)
    hgt += cuff * ((.5 + .5 * np.sin(az * 26)) - .5) * .45
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---- boot foot: x -210..210, z 180..-180; sneaker toe cap, mesh
    #      vamp, laces + eyelets, side stripe, midsole perimeter.
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt, rgh = cloth(BLACK2, bx, bz, seed=61, rough=.54)
    col *= (.82 + .26 * ss(-140, 140, bz))[..., None]
    for cx in (-92, 92):                       # each foot centre
        dx = bx - cx
        near = ss(78, 58, np.abs(dx))
        vamp = ss(18, 60, bz) * ss(150, 118, bz) * near
        dots = mesh_dots(bx, bz, 11) * vamp
        col = mix(col, MESH, vamp * .65); col = mix(col, DARK, dots * .8)
        hgt -= dots * .35
        toe = ss(94, 124, bz) * near          # glossy red toe cap
        col = mix(col, RED, toe * .94); hgt += toe * .34
        rgh = rgh * (1 - toe) + .34 * toe
        col, hgt, rgh = seam(col, hgt, rgh,
                             (bz - (108 - .012 * dx ** 2)) + 80 * (1 - near),
                             bx, groove=.45)
        heel = ss(-104, -134, bz) * near       # red heel counter
        col = mix(col, RED_DK, heel * .9); hgt += heel * .3
        # Lace panel: tongue + cross laces + eyelet dots.
        tongue = ss(26, 18, np.abs(dx)) * ss(-6, 16, bz) * ss(118, 96, bz)
        col = mix(col, MESH, tongue * .8); hgt += tongue * .18
        for i, lz in enumerate(range(26, 100, 17)):
            lace = ss(4.2, 1.8, np.abs(bz - lz - dx * .55)) \
                 * ss(24, 15, np.abs(dx)) * near
            lace = np.maximum(lace, ss(4.2, 1.8, np.abs(bz - lz + dx * .55))
                              * ss(24, 15, np.abs(dx)) * near)
            col = mix(col, np.array([.52, .46, .40], np.float32), lace * .88); hgt += lace * .42
            rgh = rgh * (1 - lace) + .78 * lace
            for ex in (-27, 27):
                eye = ss(4.2, 2.0, np.hypot(dx - ex, bz - lz))
                col = mix(col, GREY, eye * .95); hgt += eye * .3
        # Generic red side stripe panel (no brand mark).
        side = ss(9, 4, np.abs(np.abs(dx) - 52)) * ss(-118, -70, bz) \
             * ss(128, 84, bz)
        col = mix(col, RED, side * .92); hgt += side * .3
    # Midsole perimeter: cream edge band + red pinstripe inside it.
    edge = np.maximum(ss(200, 210, np.abs(bx)), ss(164, 176, np.abs(bz)))
    col = mix(col, CREAM, edge * .9); hgt += edge * .55
    rgh = rgh * (1 - edge) + .82 * edge
    pin_d = np.minimum(200 - np.abs(bx), 164 - np.abs(bz))
    pin = ss(4.5, 2.0, np.abs(pin_d - 7))
    col = mix(col, RED, pin * .9); hgt += pin * .28
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---- gloves: |x| 430..660, y 1120..840; black hand, red fingers
    #      with black webbing, knuckle pads, finger seams, ribbed cuff.
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    web = L.radial_web(gx, gy, 540, 980, 30)
    col, hgt, rgh = cloth(BLACK, gx, gy, seed=71, web=web, web_alpha=.34)
    fing = ss(518, 548, gx + 10 * np.sin((gy - 980) / 55.0))
    fcol, fhgt, frgh = cloth(RED, gx, gy, seed=72, web=web, web_alpha=.0,
                             rough=.48)
    fweb = L.radial_web(gx, gy, 600, 980, 26)
    fcol = mix(fcol, DARK, fweb * .55); fhgt += fweb * .4
    col = mix(col, fcol, fing); hgt = hgt * (1 - fing) + fhgt * fing
    rgh = rgh * (1 - fing) + frgh * fing
    for fy in (896, 952, 1008, 1064):          # finger separations
        groove = ss(3.4, 1.2, np.abs(gy - fy)) * ss(534, 562, gx)
        col *= 1 - groove[..., None] * .65; hgt -= groove * .55
    knuckle = ss(522, 534, gx) * ss(576, 562, gx)
    pad = knuckle * ss(6, 2.5, np.abs((gy - 868) % 56 - 28) - 19)
    col = mix(col, RED_DK, pad * .75); hgt += pad * .38
    cuff = ss(430, 442, gx) * ss(478, 464, gx)
    col = mix(col, RED_DK, cuff * .8)
    hgt += cuff * ((.5 + .5 * np.sin(gy * 1.8)) - .5) * .45
    col, hgt, rgh = seam(col, hgt, rgh, gx - 484, gy, groove=.4)
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---- mask: head arc -283..283, y 1760..1480; fine red webbing,
    #      centre seam, mesh cheeks, collar piping.
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    mesh_mask = ss(46, 78, np.abs(plane_x)) * ss(1588, 1548, my)
    web = L.radial_web(plane_x, my, 0, 1626, 30)
    col, hgt, rgh = cloth(BLACK, plane_x, my, seed=81, mesh_mask=mesh_mask,
                          web=web, web_alpha=.33)
    col, hgt, rgh = seam(col, hgt, rgh, mx, my, groove=.3, stitched=False)
    collar = ss(1526, 1508, my)
    col = mix(col, MESH, collar * .8)
    hgt += collar * ((.5 + .5 * np.sin(mx * 1.9)) - .5) * .45
    put((768, 800, 256, 224), col, hgt, rgh)

    img = Q.grade(img, sat=1.16, contrast=1.09, pivot=.14)
    return img, height, rough

def render(geom, atlas, prefix):
    paths = G.render_views(geom, atlas, prefix,
                           views=('front', 'back', 'neck', 'chest'))
    frame = np.array([.88, .05, .10], np.float32)   # red lens frames
    for view in ('front', 'neck', 'chest'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd_across(np.abs(mx) - 37, my - 1628)
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        img[head & (sd < 6.5) & (sd >= -.5)] = frame
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def save(arr, name):
    path = os.path.join(OUT, name)
    Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(path)
    return path, os.path.getsize(path)

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--prefix', default='detail-across')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    atlas, height, rough = paint()
    normal = Q.normal_map(height, rough, CHARTS, strength=2.4)
    hnorm = (height - height.min()) / (np.ptp(height) + 1e-6)
    for arr, name in [(atlas, 'across-atlas.png'), (hnorm, 'across-height.png'),
                      (rough, 'across-rough.png'), (normal, 'across-normal.png')]:
        path, size = save(arr, name)
        print('wrote', path, size)
    red = (atlas[..., 0] > .25) & (atlas[..., 1] < .16)
    print('atlas mean', atlas.reshape(-1, 3).mean(0).round(3),
          'red frac', round(float(red.mean()), 4),
          'height range', round(float(height.min()), 2),
          round(float(height.max()), 2),
          'rough mean/range', round(float(rough.mean()), 3),
          round(float(rough.min()), 2), round(float(rough.max()), 2))
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for p in render(geom, atlas, args.prefix):
        print('render', p)

if __name__ == '__main__':
    main()

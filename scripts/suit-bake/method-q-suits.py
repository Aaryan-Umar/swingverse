#!/usr/bin/env python3
"""Q method rolled to the other suits + vibrant FFH Q colour grade.

  python3 scripts/suit-bake/method-q-suits.py [--render]

Nathan approved FFH Q Lens Final in game (image-b5f2dd22.png): shape
good, colours muted. This (1) re-grades the Q atlas vibrant/contrasted
(richer red, deeper black panels, emblem/lens pop, soft shoulder so
nothing blows out) and (2) paints Homecoming / Across / Iron /
Classic / Symbiote atlases in the same anatomical chart layout, worn
on the same Q geometry (F sculpt + A neck + Q angular lens in
layers.js). Geometry bins are shared with Q (suit-shell.js loaders);
only ffh-<suit>-{albedo,normal}{1024,512}.webp are new binaries,
regenerable by this script. A-Q variants untouched.
"""
import argparse, importlib.util, io, os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/q-suits')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
ss, mix = G.ss, G.mix

# Vibrant palettes (linear-ish albedo values the shader lights).
RED   = np.array([.86, .045, .060], np.float32)   # rich suit red
RED2  = np.array([.72, .030, .045], np.float32)
BLUE  = np.array([.035, .11, .55], np.float32)    # saturated suit blue
BLUE2 = np.array([.030, .09, .42], np.float32)
BLACK = np.array([.022, .024, .034], np.float32)  # deep panel black
BLACK2= np.array([.045, .048, .062], np.float32)
GOLD  = np.array([.92, .52, .10], np.float32)
GOLD2 = np.array([.78, .42, .08], np.float32)
WHITE = np.array([.97, .97, .99], np.float32)
DARK  = np.array([.012, .012, .018], np.float32)

SUITS = {
 'homecoming': dict(main=RED, side=BLUE, leg=BLUE, arm=RED, boot=RED,
   glove=RED, mask=RED, web=DARK, web_alpha=.45, chest=DARK, back=RED,
   chest_scale=.34, back_scale=.62, rough=.52, frame=DARK, panel='redblue'),
 'classic': dict(main=RED, side=np.array([.02,.07,.40],np.float32), leg=np.array([.02,.07,.40],np.float32), arm=RED, boot=RED,
   glove=RED, mask=RED, web=DARK, web_alpha=.55, chest=DARK, back=RED,
   chest_scale=.42, back_scale=.78, rough=.50, frame=DARK, panel='classic'),
 'across': dict(main=BLACK, side=BLACK, leg=BLACK, arm=BLACK, boot=BLACK2,
   glove=BLACK, mask=BLACK, web=np.array([.92,.03,.10],np.float32),
   web_alpha=.40, chest=np.array([.95,.03,.10],np.float32),
   back=np.array([.95,.03,.10],np.float32),
   chest_scale=.62, back_scale=.95, rough=.58, frame=np.array([.92,.03,.10],np.float32),
   panel='across'),
 'iron': dict(main=RED2, side=RED2, leg=RED2, arm=RED2, boot=GOLD2,
   glove=GOLD, mask=RED2, web=GOLD, web_alpha=.36, chest=GOLD, back=GOLD,
   chest_scale=.55, back_scale=.85, rough=.24, frame=GOLD, panel='iron'),
 'symbiote': dict(main=BLACK, side=BLACK, leg=BLACK, arm=BLACK, boot=BLACK,
   glove=BLACK, mask=BLACK, web=None, web_alpha=0., chest=WHITE, back=WHITE,
   chest_scale=1.38, back_scale=1.55, rough=.16, frame=DARK, panel='symbiote'),
}

def grade(img, sat=1.5, contrast=1.22, pivot=.16):
    """Vibrant/contrasted grade with soft shoulder (no blowout)."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .82, .82 + (img - .82) * .45, img)  # shoulder
    img = np.where(img < .035, img * .72, img)               # deep blacks
    return np.clip(img, 0, 1)

def weave(xs, ys, amp=.05):
    """Fine fabric weave + low-frequency variation, deterministic."""
    w = np.sin(xs * 2.4) * np.sin(ys * 2.4)
    rib = np.sin(ys * .55 + np.sin(xs * .05) * 2)
    return 1 + amp * w + amp * .7 * rib

def radial_web(px, py, cx, cy, spacing, spokes=16):
    return L.radial_web(px, py, cx, cy, spacing, spokes)

def paint(suit, S=2):
    cfg = SUITS[suit]
    img = np.zeros((1024*S, 1024*S, 3), np.float32)
    height = np.zeros((1024*S, 1024*S), np.float32)
    rough = np.full((1024*S, 1024*S), cfg['rough'], np.float32)
    charts = [(x*S,y*S,w*S,h*S) for x,y,w,h in [(0,0,1024,400),(0,400,256,400),(256,400,256,400),(512,400,512,400),(0,800,512,224),(512,800,256,224),(768,800,256,224)]]

    def put(rect, col, hgt=None, rgh=None):
        x, y, w, h = [v*S for v in rect]
        img[y:y+h, x:x+w] = col
        if hgt is not None: height[y:y+h, x:x+w] = hgt
        if rgh is not None: rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
        ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
        return xs, ys

    def cloth(col, xs, ys, web_col=None, web_mask=None, spacing=46, cy=1358, cx=0):
        out = np.broadcast_to(col, xs.shape + (3,)).copy()
        # Layered micro-surface: coarse weave, fine weave, mesh dots on
        # dark panels, low-frequency tonal variation (no flat fill).
        out *= weave(xs, ys)[..., None]
        fine = np.sin(xs * 7.1) * np.sin(ys * 7.1)
        out *= (1 + .028 * fine)[..., None]
        tone = np.sin(xs * .021 + np.sin(ys * .013) * 3) * np.sin(ys * .017)
        out *= (1 + .05 * tone)[..., None]
        hgt = .12 * fine + .08 * np.sin(xs * 2.4) * np.sin(ys * 2.4)
        if col.mean() < .08:  # dark mesh panel honeycomb
            hx = np.abs(((xs + ys * .577) % 9) - 4.5)
            hy = np.abs(((xs - ys * .577) % 9) - 4.5)
            mesh = ss(1.6, .5, np.minimum(hx, hy))
            out *= (1 - .22 * mesh)[..., None]; hgt -= mesh * .35
        if web_col is not None and cfg['web'] is not None:
            web = radial_web(xs, ys, cx, cy, spacing)
            if web_mask is not None: web = web * web_mask
            a = web * cfg['web_alpha']
            out = mix(out, web_col, a)
            hgt -= web * .8
            # Lit lip beside the groove: raised webbing catches light.
            lip = np.clip(radial_web(xs + 2.2, ys + 2.2, cx, cy, spacing) - web, 0, 1)
            if web_mask is not None: lip = lip * web_mask
            out *= (1 + .18 * lip)[..., None]; hgt += lip * .4
        return out, hgt

    def stitch(col, hgt, dist, along, colr=None):
        # Dashed stitching along a seam: dist = distance to seam line,
        # along = coordinate running along it.
        dash = ss(.45, .75, np.sin(along * .55)) * ss(3.2, 1.4, dist)
        groove = ss(2.6, .8, dist)
        c = colr if colr is not None else np.array([.85, .85, .88], np.float32)
        col = mix(col, c, dash * .28)
        col *= (1 - .35 * groove)[..., None]
        return col, hgt - groove * .7 + dash * .25

    # ---- torso
    b, y = grid(1024*S, 400*S, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    if cfg['panel'] in ('redblue', 'classic'):
        col, hgt = cloth(cfg['side'], b, y)
        bound = np.interp(y, [830,960,1040,1120,1200,1280,1360,1440,1520],
                          [118,126,134,138,148,162,186,212,224]).astype(np.float32)
        if cfg['panel'] == 'classic': bound *= 1.06
        bottom = 956 + .42 * df
        panel = ss(bound + 6, bound - 6, df) * ss(bottom - 8, bottom + 10, y)
        caps = ss(1336, 1388, y) * ss(476, 360, df)
        # Classic: blue back panel; Homecoming: red yoke over blue back.
        yoke = ss(1350, 1400, y) * ss(476, 366, db) if cfg['panel'] == 'redblue' \
            else ss(1420, 1460, y) * ss(476, 366, db)
        red_mask = np.clip(panel + caps + yoke, 0, 1)
        rcol, rhgt = cloth(cfg['main'], b - front, y, cfg['web'], red_mask, 44, 1358)
        col = mix(col, rcol, red_mask); hgt = hgt * (1 - red_mask) + rhgt * red_mask
        edge = ss(.14, .02, np.abs(red_mask - .5)) * ss(1520, 1492, y)
        col *= 1 - edge[..., None] * .45; hgt -= edge * .6
    elif cfg['panel'] == 'across':
        col, hgt = cloth(cfg['main'], b, y, cfg['web'], None, 42, 1358)
        # Red side stripe down the torso sides.
        stripe = ss(16, 7, np.abs(df - 205)) * ss(900, 980, y) * ss(1460, 1380, y)
        col = mix(col, cfg['chest'], stripe * .9); hgt += stripe * .3
    elif cfg['panel'] == 'iron':
        col, hgt = cloth(cfg['main'], b, y, cfg['web'], None, 52, 1358)
        # Gold armour trim: chest curve, waist, side seams, waldo ridges.
        trim = np.maximum(ss(7, 3, np.abs(y - (1408 - .0016 * (b - front)**2))) * ss(300, 200, df),
                 ss(7, 3, np.abs(y - 1030)) * ss(320, 220, np.minimum(df, db)))
        waldo = (ss(16, 6, np.abs(np.abs(b - back) - 72)) +
                 ss(16, 6, np.abs(np.abs(b - back) - 128))) * \
                ss(1460, 1380, y) * ss(980, 1080, y)
        col = mix(col, GOLD, np.clip(trim, 0, 1) * .95)
        col = mix(col, GOLD2, np.clip(waldo, 0, 1) * .8)
        hgt += np.clip(trim + waldo, 0, 1) * .7
    else:  # symbiote: plain glossy black, subtle muscle shading
        col, hgt = cloth(cfg['main'], b, y)
        col *= (.82 + .30 * np.cos(np.clip((b - front) / 300, -1, 1) * np.pi / 2) ** 2)[..., None]
    # ---- torso detail pass (reference-driven, per suit)
    if suit == 'homecoming':
        # Black tech bands: shoulder straps, waist cartridge belt with
        # segmented pouches, side panel seams with stitching.
        strap = ss(22, 10, np.abs(y - (1432 - .10 * df))) * ss(430, 330, df) * ss(240, 300, df)
        belt = ss(26, 14, np.abs(y - 1002)) * ss(330, 250, np.minimum(df, db))
        pouch = ss(.35, .7, np.sin((b - front) * .16)) * belt
        col = mix(col, DARK, np.clip(strap + belt, 0, 1) * .92)
        col = mix(col, np.array([.16,.16,.20], np.float32), pouch * .8)
        hgt += np.clip(strap + belt, 0, 1) * .8 - pouch * .3
        col, hgt = stitch(col, hgt, np.abs(df - 168), y)
        col, hgt = stitch(col, hgt, np.abs(db - 168), y)
    elif suit == 'classic':
        # Differentiated: deeper blue, bold webbing already, red belt
        # line, stitched panel edges, larger back spider (cfg scale).
        belt = ss(14, 6, np.abs(y - 1006)) * ss(330, 250, np.minimum(df, db))
        col = mix(col, RED, belt * .9); hgt += belt * .5
        col, hgt = stitch(col, hgt, np.abs(df - 176), y, np.array([.9,.75,.3], np.float32))
        col, hgt = stitch(col, hgt, np.abs(db - 176), y, np.array([.9,.75,.3], np.float32))
    elif suit == 'across':
        # Reflective red rib-cage stripes + shoulder red, spray speckle.
        rib = (ss(9, 4, np.abs(df - 196)) + ss(9, 4, np.abs(df - 222))) * ss(940, 1020, y) * ss(1330, 1250, y)
        shoulder = ss(1360, 1420, y) * ss(470, 360, df)
        col = mix(col, cfg['chest'], np.clip(rib, 0, 1) * .95)
        col = mix(col, cfg['chest'] * .82, shoulder * .55)
        hgt += np.clip(rib, 0, 1) * .5
        speckle = ss(.92, .99, np.sin(b * 12.9898) * np.sin(y * 78.233))
        col = mix(col, cfg['chest'], speckle * .25 * ss(300, 180, df))
    elif suit == 'iron':
        # Segmented armour: horizontal plate lines, vertical centre
        # seam, gold chest plate border, darker red side armour.
        plates = ss(3.5, 1.2, np.abs(((y - 900) % 92) - 46)) * ss(320, 230, np.minimum(df, db))
        centre_seam = ss(3, 1, np.abs(b - front)) * ss(1010, 1080, y) * ss(1420, 1360, y)
        side_armour = ss(210, 260, np.minimum(df, db)) * ss(1520, 1460, y)
        col *= (1 - .20 * plates)[..., None]
        col = mix(col, GOLD2, centre_seam * .8)
        col = mix(col, RED2 * .62, side_armour * .65)
        hgt -= plates * .9; hgt += centre_seam * .5
        # Waldo joint rings on the back ridges.
        rings = ss(.4, .8, np.sin(y * .22)) * ss(20, 8, np.abs(np.abs(b - back) - 100)) * ss(1440, 1380, y) * ss(1020, 1100, y)
        col = mix(col, GOLD, rings * .85); hgt += rings * .6
    elif suit == 'symbiote':
        # Organic veins/tendrils + blue-tint sheen bands.
        vein = ss(.90, .99, np.sin(b * .045 + np.sin(y * .03) * 4) * np.sin(y * .038 + np.sin(b * .02) * 3))
        tendril = ss(5, 1.5, np.abs(np.sin((b - front) * .012) * 90 + (y - 1180) * .55)) * ss(300, 200, df)
        col = mix(col, np.array([.10,.11,.16], np.float32), vein * .7)
        col *= (1 - .3 * tendril)[..., None]
        hgt += vein * .55 - tendril * .4
    # Emblems front/back.
    for centre, cy, scale, ecol in [(front, 1358, cfg['chest_scale'], cfg['chest']),
                                    (back, 1302, cfg['back_scale'], cfg['back'])]:
        plane_x = 172 * np.sin((b - centre) / 185)
        sd = G.spider(plane_x if centre < 0 else plane_x * .62,
                      y if centre < 0 else (y - cy) * 1.04 + cy, 0, cy, scale)
        if suit == 'across':  # spray edge
            sd = sd + (np.sin(plane_x * .35) * np.cos(y * .31)) * 3.2
        side = ss(300, 210, np.abs(b - centre))
        a = ss(2.0, .2, sd) * side
        outline = WHITE if suit in ('iron',) else ecol * .55 + .25
        col = mix(col, outline, a * .8)
        a = ss(.9, -.9, sd) * side
        col = mix(col, ecol, a)
        hgt += a * 1.15
        if suit == 'across':
            halo = ss(14, 2, sd) * side * ss(.55, .95, np.sin(plane_x * 2.7) * np.sin(y * 2.3))
            col = mix(col, ecol, halo * .35)
    put((0, 0, 1024, 400), col, hgt)

    # ---- legs
    for side_i in range(2):
        ang, ly = grid(256*S, 400*S, -np.pi, np.pi, 980, 120)
        col, hgt = cloth(cfg['leg'], ang * 62, ly,
                         None, None, 44, 700)
        col *= (.80 + .34 * np.cos(ang) ** 2)[..., None]
        if suit in ('homecoming', 'classic'):
            # Red boot shaft.
            top = 394 + 16 * np.cos(ang)
            boot = ss(top + 8, top - 8, ly)
            rcol, rhgt = cloth(RED, ang * 62, ly, DARK, boot, 36, 300)
            col = mix(col, rcol, boot); hgt = hgt * (1 - boot) + rhgt * boot
            band = ss(15, 6, np.abs(ly - (top + 4)))
            col = mix(col, DARK, band * .88)
        if suit == 'across':
            stripe = ss(.16, .07, np.abs(np.abs(ang) - 1.85)) * ss(880, 800, ly)
            col = mix(col, cfg['chest'], stripe * .9)
        if suit == 'iron':
            trim = ss(8, 3, np.abs(ly - 512)) + ss(8, 3, np.abs(ly - 762))
            col = mix(col, GOLD, np.clip(trim, 0, 1) * .85); hgt += trim * .5
            plates = ss(3.5, 1.2, np.abs(((ly - 200) % 96) - 48))
            col *= (1 - .18 * plates)[..., None]; hgt -= plates * .8
        # Knee seam + shin panel stitching, all suits.
        col, hgt = stitch(col, hgt, np.abs(ly - 505), ang * 62)
        col, hgt = stitch(col, hgt, np.abs(np.abs(ang) - 1.35) * 62, ly)
        if suit == 'across':
            # Sneaker-like red/black boot with white sole line.
            boot = ss(330, 300, ly)
            col = mix(col, cfg['chest'] * .8, boot * .75)
            sole = ss(10, 4, np.abs(ly - 150)) * ss(.6, .2, np.abs(ang))
            col = mix(col, WHITE, sole * .85); hgt += sole * .5
        if suit == 'symbiote':
            vein = ss(.90, .99, np.sin(ang * 9 + np.sin(ly * .03) * 4) * np.sin(ly * .04))
            col = mix(col, np.array([.10,.11,.16], np.float32), vein * .65); hgt += vein * .5
        put((side_i * 256, 400, 256, 400), col, hgt)

    # ---- arms
    ax, az = grid(512*S, 400*S, 130, 650, np.pi, -np.pi)
    col, hgt = cloth(cfg['arm'], ax, az * 48, cfg['web'], None, 44, 0, 300)
    col *= (.80 + .34 * np.cos(az) ** 2)[..., None]
    if suit == 'across':
        stripe = ss(10, 4, np.abs(ax - (330 + 90 * np.sin(az)))) * ss(520, 460, ax)
        col = mix(col, cfg['chest'], stripe * .92); hgt += stripe * .35
    if suit == 'iron':
        band = ss(26, 14, np.abs(ax - 442))
        col = mix(col, GOLD, band * .95); hgt += band * .7
    if suit == 'homecoming':
        # Black forearm tech frame + shoulder band.
        frame = ss(300, 330, ax) * ss(500, 470, ax) * ss(1.15, .75, np.abs(az))
        col = mix(col, DARK, frame * .55); hgt += frame * .45
        col, hgt = stitch(col, hgt, np.abs(ax - 318), az * 48)
    if suit == 'classic':
        col, hgt = stitch(col, hgt, np.abs(ax - 330), az * 48, np.array([.9,.75,.3], np.float32))
    if suit == 'iron':
        plates = ss(3.5, 1.2, np.abs(((ax - 160) % 84) - 42))
        col *= (1 - .18 * plates)[..., None]; hgt -= plates * .8
    if suit == 'symbiote':
        vein = ss(.90, .99, np.sin(ax * .05 + np.sin(az * 3) * 3) * np.sin(az * 5 + ax * .02))
        col = mix(col, np.array([.10,.11,.16], np.float32), vein * .65); hgt += vein * .5
    # Web-shooter band.
    shooter = ss(488, 500, ax) * ss(530, 518, ax)
    col = mix(col, np.array([.06, .06, .08], np.float32), shooter * .92)
    col = mix(col, RED, ss(9, 4, np.abs(ax - 509)) * ss(.7, .25, np.abs(az)) * .95)
    hgt += shooter * .75
    put((512, 400, 512, 400), col, hgt)

    # ---- boot foot
    bx, bz = grid(512*S, 224*S, -210, 210, 180, -180)
    col, hgt = cloth(cfg['boot'], bx, bz, cfg['web'] if suit != 'symbiote' else None,
                     None, 36, 0)
    col *= (.80 + .30 * ss(-140, 140, bz))[..., None]
    toe = ss(6, 2, np.abs(bz - 92))
    col *= (1 - .4 * toe)[..., None]; hgt -= toe * .7
    if suit == 'across':  # sneaker toe cap, laces, white sole
        cap = ss(70, 110, bz)
        col = mix(col, WHITE * .92, cap * .85)
        laces = ss(.45, .75, np.sin(bx * .5)) * ss(30, 8, np.abs(bz - 30)) * ss(90, 45, np.abs(bx))
        col = mix(col, DARK, laces * .9); hgt += laces * .6
    if suit == 'iron':
        col = mix(col, GOLD2, ss(20, 8, np.abs(bz - 40)) * .7); hgt += .3
    put((0, 800, 512, 224), col, hgt)

    # ---- gloves
    gx, gy = grid(256*S, 224*S, 430, 660, 1120, 840)
    col, hgt = cloth(cfg['glove'], gx, gy, cfg['web'] if suit != 'symbiote' else None,
                     None, 36, 980, 540)
    if suit == 'across':
        fing = ss(512, 540, gx)
        col = mix(col, cfg['chest'], fing * .9)
    if suit == 'symbiote':  # white hand patch
        patch = ss(46, 30, np.abs(gx - 585)) * ss(90, 55, np.abs(gy - 980))
        col = mix(col, WHITE, patch * .95); hgt += patch * .5
    if suit == 'iron':
        col = mix(col, GOLD, ss(10, 4, np.abs(gx - 520)) * .85)
    knuckle = ss(8, 2.5, np.abs(gx - 560))
    col *= 1 - knuckle[..., None] * .33; hgt -= knuckle * .45
    put((512, 800, 256, 224), col, hgt)

    # ---- mask
    mx, my = grid(256*S, 224*S, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt = cloth(cfg['mask'], plane_x, my, cfg['web'], None, 33, 1626)
    put((768, 800, 256, 224), col, hgt)

    # Roughness follows relief: raised trim/emblem smoother (metal,
    # gloss, spray paint), grooves rougher fabric.
    rough = np.clip(rough - np.clip(height, 0, 1.4) * .16
                    + np.clip(-height, 0, 1) * .10, .08, .92).astype(np.float32)
    img = grade(img, sat=1.28, contrast=1.14)
    return img, height, rough, charts

def normal_map(height, rough, charts, strength=2.2):
    normal = np.zeros(height.shape + (4,), np.float32); normal[..., 2] = 1
    for x, y, w, h in charts:
        tile = height[y:y+h, x:x+w]
        blurred = np.asarray(Image.fromarray(
            ((tile - tile.min()) / (np.ptp(tile) + 1e-6) * 255).astype(np.uint8)
        ).filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
        gy, gx = np.gradient(blurred)
        n = np.dstack([-gx * strength, gy * strength, np.ones_like(gx)]).astype(np.float32)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal[y:y+h, x:x+w, :3] = n * .5 + .5
    normal[..., 3] = rough
    return normal

def encode(atlas, normal, name):
    total = 0
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    for kind, arr in (('albedo', atlas), ('normal', normal)):
        img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
        for size in ((2048, 1024, 512) if kind == 'albedo' else (1024, 512)):
            buf = io.BytesIO()
            img.resize((size, size), Image.LANCZOS).save(buf, 'WEBP', quality=90)
            data = buf.getvalue()
            with open(os.path.join(outdir, f'ffh-{name}-{kind}{size}.webp'), 'wb') as f:
                f.write(data)
            total += len(data)
    return total

def render(geom, atlas, prefix, frame):
    if atlas.shape[0] != 1024:
        atlas = np.asarray(Image.fromarray((np.clip(atlas,0,1)*255).astype(np.uint8)).resize((1024,1024), Image.LANCZOS), np.float32)/255
    paths = G.render_views(geom, atlas, prefix)
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = (L.lens_sd_across(np.abs(mx) - 37, my - 1628) if 'across' in prefix
              else L.lens_sd(np.abs(mx) - 37, my - 1628, 1.04))
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        img[head & (sd < 6) & (sd >= -.5)] = frame
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def detail_paint(suit):
    """Reference-detail prototype painters (detail-*.py), blended with
    the 2048 micro-detail height from paint() above."""
    base_atlas, base_height, base_rough, charts = paint(suit)
    if suit in ('homecoming', 'classic'):
        mod = _mod('detail_hc', os.path.join(ROOT, 'scripts/suit-bake/detail-homecoming_classic.py'))
        atlas, height, rough, _ = mod.paint_detail(suit)
    elif suit == 'across':
        mod = _mod('detail_across', os.path.join(ROOT, 'scripts/suit-bake/detail-across.py'))
        atlas, height, rough = mod.paint()
    elif suit == 'iron':
        mod = _mod('detail_iron', os.path.join(ROOT, 'scripts/suit-bake/detail-iron.py'))
        atlas, height, rough = mod.paint(mod.ITERS[max(mod.ITERS)])
    else:
        mod = _mod('detail_sym', os.path.join(ROOT, 'scripts/suit-bake/detail-symbiote.py'))
        atlas, height, rough = mod.paint()[:3]
    def up(arr):
        if arr.shape[0] == 2048: return arr.astype(np.float32)
        img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
        return np.asarray(img.resize((2048, 2048), Image.LANCZOS), np.float32) / 255
    atlas = up(atlas)
    rough = up(np.repeat(rough[..., None], 3, 2))[..., 0]
    himg = Image.fromarray(((height - height.min()) / (np.ptp(height) + 1e-6) * 255).astype(np.uint8))
    height = np.asarray(himg.resize((2048, 2048), Image.LANCZOS), np.float32) / 255 * np.ptp(height) + height.min() if height.shape[0] != 2048 else height
    # Micro-detail from the 2048 base: weave/mesh/stitch relief + tone.
    atlas = np.clip(atlas * (0.94 + 0.12 * np.clip(base_height, -1, 1))[..., None], 0, 1)
    height = height + base_height * 0.30
    atlas = grade(atlas, sat=1.16, contrast=1.08)
    return atlas, height, rough, charts

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    geom = None
    if args.render:
        d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
        geom = {k: d[k] for k in d.files}
    # 1. Vibrant FFH Q: repaint Q atlas, grade hard, re-encode.
    q_atlas = L.paint_atlas(L.VARIANTS['q'], L.ITERS['final'], 'q')
    before = q_atlas.reshape(-1, 3).mean(0)
    q_graded = grade(q_atlas, sat=1.38, contrast=1.20)
    # Extra red richness where red dominates, blacks deepened by grade.
    red = (q_graded[..., 0] > .25) & (q_graded[..., 1] < .16)
    q_graded[..., 0] = np.where(red, np.clip(q_graded[..., 0] * 1.16, 0, .90), q_graded[..., 0])
    print('q atlas mean before', before.round(3), 'after',
          q_graded.reshape(-1, 3).mean(0).round(3),
          'bytes', L.encode_atlas(q_graded, 'q'))
    Image.fromarray((q_graded * 255).astype(np.uint8)).save(os.path.join(OUT, 'atlas-q-vibrant.png'))
    if args.render:
        for p in render(geom, q_graded, 'q-ffh-vibrant-spidermiles', DARK):
            print('render', p)
    # 2. Other suits on Q geometry.
    for suit in SUITS:
        atlas, height, rough, charts = detail_paint(suit)
        # Detail-push suits carry deeper relief (web cord, armour
        # bevels, symbiote veins); stronger normal so it reads in game.
        strength = 3.2 if suit in ('classic', 'iron', 'symbiote') else 2.2
        normal = normal_map(height, rough, charts, strength=strength)
        print(suit, 'atlas bytes', encode(atlas, normal, suit),
              'mean', atlas.reshape(-1, 3).mean(0).round(3))
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'atlas-{suit}.png'))
        if args.render:
            for p in render(geom, atlas, f'q-{suit}-final-spidermiles', SUITS[suit]['frame']):
                print('render', p)

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Detail prototype: Homecoming (Stark tech) vs Classic differentiation.

Prototype only -- does not edit shared files, encode suit-data, or deploy.
Reuses Q-method machinery (grade / normal_map) and gentex helpers
(spider SDF, ss, mix, render_views) + lens radial_web/lens_sd, painting
into the same anatomical 1024 atlas chart layout as method-q-suits.paint().

Design facts (from reference descriptions, no textures copied):
  Homecoming: red torso/mask/arms, blue legs/sides, BLACK bands on
    shoulders + boot tops, black forearm web-shooter frames, black waist
    strips holding web-fluid cartridges, small black chest spider (drone),
    larger red back spider on blue, raised panel lines + pebbled
    (basketball-like) texture in blue sections, thin printed black webbing
    on red, expressive mechanical lenses with thick black frames.
  Classic: mostly blue (back, sides, sleeves, legs -- deep navy), red
    mask/gloves/boots/mid-section only, bold web pattern covering only the
    red portions, black chest spider, LARGE red back spider, white lenses
    rimmed black, smooth spandex, no tech bands / cartridge belt.

Outputs (out/methods/detail/): atlas/height/rough/normal PNGs per suit.
Renders (out/shots-suits/): detail-{homecoming,classic}-{front,back,neck,chest}.png
Integration: paint_detail(suit) is a drop-in replacement for
method-q-suits.paint(suit) for these two suits -- same return tuple
(atlas, height, rough, charts), so normal_map()/encode()/render() apply.
"""
import importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/detail')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

Q = _mod('method_q_suits', os.path.join(ROOT, 'scripts/suit-bake/method-q-suits.py'))
G, L = Q.G, Q.L
ss, mix = G.ss, G.mix

# ---- palettes: deliberately separated -------------------------------------
# Homecoming: bright tech red, mid blue, near-black hardware.
HC_RED   = np.array([.88, .050, .062], np.float32)
HC_BLUE  = np.array([.045, .14, .58], np.float32)   # brighter, tech blue
HC_BLACK = np.array([.018, .020, .028], np.float32) # bands / hardware
HC_INSET = np.array([.025, .035, .10], np.float32)  # blue-black side inset
# Classic: deeper crimson, deep navy (blue reads near-black in shadow,
# per early-comic descriptions), no hardware black except emblem/lens rim.
CL_RED   = np.array([.80, .038, .052], np.float32)
CL_BLUE  = np.array([.020, .065, .40], np.float32)  # deep navy
CL_DARK  = np.array([.010, .012, .020], np.float32)
SILVER   = np.array([.72, .75, .80], np.float32)
WHITE    = np.array([.97, .97, .99], np.float32)

CFG = {
 'homecoming': dict(red=HC_RED, blue=HC_BLUE, web_alpha=.55, web_spacing=36,
                    web_half=0.85, web_h=-.55, chest_scale=.36, back_scale=.68,
                    bound_mul=.92, rough_red=.50, rough_blue=.64,
                    frame=HC_BLACK, frame_w=7.5),
 'classic':    dict(red=CL_RED, blue=CL_BLUE, web_alpha=.82, web_spacing=50,
                    web_half=2.3, web_h=+.85, chest_scale=.54, back_scale=.95,
                    bound_mul=1.09, rough_red=.44, rough_blue=.48,
                    frame=CL_DARK, frame_w=4.0),
}

# ---- detail helpers (the reusable integration pieces) ----------------------

def radial_web_w(px, py, cx, cy, spacing, half, spokes=16):
    """Radial web coverage with controllable line half-width (mm).
    half<1 = thin printed Homecoming lines; half~2.3 = bold Classic lines.
    Same ring+spoke construction as method-lens.radial_web."""
    qx, qy = px - cx, (py - cy) * 0.86
    r = np.hypot(qx, qy)
    rings = np.abs((r / spacing) % 1 - 0.5) * spacing
    ang = np.arctan2(qy, qx)
    spoke = (np.abs((ang / (2 * np.pi) * spokes) % 1 - 0.5)
             * np.maximum(r, 36) * (2 * np.pi / spokes))
    return ss(half + 0.8, half - 0.3, np.minimum(rings, spoke))

def dash(along, period=17.0, duty=.58):
    """Dashed-stitch gate along a seam's arc-length coordinate."""
    ph = (along / period) % 1.0
    return ss(0.0, .10, ph) * ss(duty + .10, duty, ph)

def stitch(dist, along, half=1.5, period=17.0):
    """Dashed stitching mask: thin line at dist==0, dashed along seam."""
    return ss(half + .8, half - .4, np.abs(dist)) * dash(along, period)

def pebble(xs, ys, pitch=9.0):
    """Pebbled / basketball-like micro texture (Homecoming blue panels)."""
    return np.sin(xs * 2 * np.pi / pitch) * np.sin(ys * 2 * np.pi / pitch)

def mesh(xs, ys, pitch=7.0):
    """Diagonal crosshatch mesh (Homecoming black side insets)."""
    a = np.sin((xs + ys) * 2 * np.pi / pitch)
    b = np.sin((xs - ys) * 2 * np.pi / pitch)
    return np.maximum(a, b)

def spandex(xs, ys):
    """Smooth fine weave (Classic): subtle horizontal rib + micro weave."""
    return np.sin(ys * 1.9) * .6 + np.sin(xs * 2.6) * np.sin(ys * 2.6) * .4

def panel_lines(xs, ys, spacing=58.0, half=1.1):
    """Raised panel lines in blue sections (Homecoming)."""
    du = np.abs((xs / spacing) % 1 - .5) * spacing
    dv = np.abs((ys / (spacing * 1.35)) % 1 - .5) * spacing * 1.35
    return ss(half + .8, half - .3, np.minimum(du, dv))

# ---- painter ----------------------------------------------------------------

def paint_detail(suit):
    cfg = CFG[suit]
    hc = suit == 'homecoming'
    img = np.zeros((1024, 1024, 3), np.float32)
    height = np.zeros((1024, 1024), np.float32)
    rough = np.full((1024, 1024), .52, np.float32)
    charts = [(0,0,1024,400),(0,400,256,400),(256,400,256,400),
              (512,400,512,400),(0,800,512,224),(512,800,256,224),
              (768,800,256,224)]

    def put(rect, col, hgt, rgh):
        x, y, w, h = rect
        img[y:y+h, x:x+w] = col; height[y:y+h, x:x+w] = hgt
        rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
        ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
        return xs, ys

    def fabric(col, xs, ys, kind):
        """Base cloth: colour, height, roughness for one fabric kind."""
        out = np.broadcast_to(col, xs.shape + (3,)).copy()
        if kind == 'pebble':            # HC blue
            t = pebble(xs, ys)
            out *= (1 + .055 * t)[..., None]
            return out, t * .22, np.full(xs.shape, cfg['rough_blue'], np.float32)
        if kind == 'mesh':              # HC black inset
            t = mesh(xs, ys)
            out *= (1 + .10 * t)[..., None]
            return out, t * .30, np.full(xs.shape, .70, np.float32)
        if kind == 'hardware':          # HC black bands: smooth, glossier
            out *= (1 + .02 * spandex(xs, ys))[..., None]
            return out, np.full(xs.shape, .55, np.float32), \
                   np.full(xs.shape, .34, np.float32)
        t = spandex(xs, ys)             # red / classic spandex
        out *= (1 + .035 * t)[..., None]
        r = cfg['rough_red'] if kind == 'red' else cfg['rough_blue']
        return out, t * .10, np.full(xs.shape, r, np.float32)

    def apply_web(col, hgt, rgh, web, mask):
        """Webbing relief: HC thin+recessed, Classic bold+raised."""
        a = web * mask
        col = mix(col, CL_DARK if not hc else HC_BLACK, a * cfg['web_alpha'])
        hgt = hgt + a * cfg['web_h']
        rgh = rgh * (1 - a * .5) + .40 * a * .5
        return col, hgt, rgh

    def apply_stitch(col, hgt, mask, thread):
        col = mix(col, thread, mask * .85)
        return col, hgt - mask * .35   # stitch sits in a groove

    # ================= torso =================
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    blue_kind = 'pebble' if hc else 'spandex'
    col, hgt, rgh = fabric(cfg['blue'], b, y, blue_kind)
    if hc:  # raised panel lines across blue torso sides/back
        pl = panel_lines(b, y, spacing=86)
        col *= 1 - pl[..., None] * .08; hgt += pl * .22
    bound = np.interp(y, [830,960,1040,1120,1200,1280,1360,1440,1520],
                      [118,126,134,138,148,162,186,212,224]).astype(np.float32)
    bound = bound * cfg['bound_mul']
    # Classic belt point droops at centre; HC red ends higher, belt below.
    bottom = (985 + .30 * df) if hc else (918 + .55 * df)
    panel = ss(bound + 6, bound - 6, df) * ss(bottom - 8, bottom + 10, y)
    caps = ss(1310, 1370, y) * ss(476, 262, df) * ss(255, 385, db)
    # HC: red yoke over blue back. Classic: back stays blue (big red spider).
    yoke = ss(1350, 1400, y) * ss(476, 366, db) if hc else np.zeros_like(y)
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt, rrgh = fabric(cfg['red'], b, y, 'red')
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + rrgh * red_mask
    # Webbing on red only, centred per face (front chest / back yoke).
    spokes = 16 if hc else 12
    web_f = radial_web_w(b, y, front, 1358, cfg['web_spacing'], cfg['web_half'], spokes)
    web_b = radial_web_w(b, y, back, 1358, cfg['web_spacing'], cfg['web_half'], spokes)
    web = np.where(df < db, web_f, web_b)
    col, hgt, rgh = apply_web(col, hgt, rgh, web, red_mask)

    if hc:
        # Black/blue-black mesh side insets, ribcage -> hip, both flanks.
        inset = (ss(bound + 4, bound + 16, df) * ss(bound + 96, bound + 78, df)
                 * ss(952, 992, y) * ss(1348, 1308, y) * ss(430, 340, df))
        icol, ihgt, irgh = fabric(HC_INSET, b, y, 'mesh')
        col = mix(col, icol, inset)
        hgt = hgt * (1 - inset) + ihgt * inset
        rgh = rgh * (1 - inset) + irgh * inset
        # Waist cartridge belt: black strip, segmented cartridge cells,
        # silver cell dividers -- front + sides (fades at back centre).
        bcol, bhgt, brgh = fabric(HC_BLACK, b, y, 'hardware')
        belt = ss(938, 950, y) * ss(992, 980, y) * ss(470, 380, np.minimum(df, db + 120))
        cells = ss(3.2, 1.4, np.abs(((b - front) / 46.0) % 1 - .5) * 46.0)
        col = mix(col, bcol, belt)
        col = mix(col, SILVER, belt * cells * .30)
        col *= 1 - (belt * ss(6, 2, np.abs(y - 965)))[..., None] * .25
        hgt += belt * .9 - belt * cells * .5
        rgh = rgh * (1 - belt) + .36 * belt
        # Double stitching: red/blue boundary + inset edges + belt edges.
        thread = np.array([.36, .40, .50], np.float32)
        for dist, along in [(df - bound - 10, y), (df - bound - 86, y),
                            (y - 944, b), (y - 986, b)]:
            m = stitch(dist, along) * ss(940, 980, y) * ss(1360, 1320, y)
            col, hgt = apply_stitch(col, hgt, m * ss(430, 350, df), thread)
    else:
        # Classic: single navy stitch along red/blue boundary + belt point.
        thread = np.array([.30, .36, .62], np.float32)
        m = stitch(df - bound - 9, y, period=20) * ss(900, 960, y) * ss(1500, 1460, y)
        col, hgt = apply_stitch(col, hgt, m * ss(430, 350, df), thread)
        m2 = stitch(y - bottom + 12, b, period=20) * ss(bound, bound - 40, df)
        col, hgt = apply_stitch(col, hgt, m2, thread)

    # Emblems: HC small black chest drone-spider + red back spider;
    # Classic medium black chest + LARGE red back spider. Raised relief,
    # glossy (low rough), thin pale outline only on HC hardware emblem.
    for centre, cy, scale, ecol, erough in [
            (front, 1358, cfg['chest_scale'], CL_DARK, .30),
            (back, 1288, cfg['back_scale'], cfg['red'], .38)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        sd = G.spider(plane_x if centre < 0 else plane_x * .78,
                      y if centre < 0 else (y - cy) * 1.04 + cy, 0, cy, scale)
        side = ss(320, 220, np.abs(b - centre))
        if centre < 0:  # clear webbing under chest spider so it reads
            halo = ss(7.0, 2.5, sd) * side
            col = mix(col, cfg['red'], halo * .92); hgt -= halo * .3
        a = ss(.9, -.9, sd) * side
        col = mix(col, ecol, a)
        hgt += a * 1.05
        rgh = rgh * (1 - a) + erough * a
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ================= legs =================
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        col, hgt, rgh = fabric(cfg['blue'], ang * 62, ly, blue_kind)
        if hc:
            pl = panel_lines(ang * 62, ly, spacing=84)
            col *= 1 - pl[..., None] * .07; hgt += pl * .20
            # black side stripe panel down outer thigh
            stripe = ss(.34, .20, np.abs(np.abs(ang) - 1.72)) * ss(940, 880, ly) * ss(430, 500, ly)
            icol, ihgt, irgh = fabric(HC_INSET, ang * 62, ly, 'mesh')
            col = mix(col, icol, stripe)
            hgt = hgt * (1 - stripe) + ihgt * stripe
            rgh = rgh * (1 - stripe) + irgh * stripe
        col *= (.80 + .34 * np.cos(ang) ** 2)[..., None]
        # Boots: Classic taller with scalloped top; HC lower + black band.
        if hc:
            top = 362 + 10 * np.cos(ang)
        else:
            top = 468 + 34 * np.cos(ang) + 12 * np.cos(2 * ang)
        boot = ss(top + 8, top - 8, ly)
        bcol, bhgt, brgh = fabric(cfg['red'], ang * 62, ly, 'red')
        col = mix(col, bcol, boot)
        hgt = hgt * (1 - boot) + bhgt * boot
        rgh = rgh * (1 - boot) + brgh * boot
        web = radial_web_w(ang * 62, ly, 0, 300, cfg['web_spacing'] * .8, cfg['web_half'])
        col, hgt, rgh = apply_web(col, hgt, rgh, web, boot)
        if hc:  # sculpted black band on top of boot
            band = ss(top + 34, top + 22, ly) * ss(top - 4, top + 6, ly)
            kcol, khgt, krgh = fabric(HC_BLACK, ang * 62, ly, 'hardware')
            col = mix(col, kcol, band); hgt += band * .85
            rgh = rgh * (1 - band) + krgh * band
            for d in (top + 14, top + 40):
                m = stitch(ly - d, ang * 62)
                col, hgt = apply_stitch(col, hgt, m, np.array([.36,.40,.50], np.float32))
        else:   # classic: stitched boot cuff, no black band
            m = stitch(ly - top - 14, ang * 62, period=20)
            col, hgt = apply_stitch(col, hgt, m, np.array([.30,.36,.62], np.float32))
            cuff = ss(7, 3, np.abs(ly - top - 26))
            col *= 1 - cuff[..., None] * .18; hgt -= cuff * .3
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ================= arms =================
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    if hc:   # red sleeves
        col, hgt, rgh = fabric(cfg['red'], ax, az * 48, 'red')
        web = radial_web_w(ax, az * 48, 300, 0, cfg['web_spacing'], cfg['web_half'])
        col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(ax))
        # Black shoulder/deltoid bands + bicep band.
        kcol, khgt, krgh = fabric(HC_BLACK, ax, az * 48, 'hardware')
        for lo, hi in [(168, 214), (228, 240)]:
            band = ss(lo - 6, lo + 6, ax) * ss(hi + 6, hi - 6, ax)
            col = mix(col, kcol, band); hgt += band * .85
            rgh = rgh * (1 - band) + krgh * band
        # Forearm web-shooter housing: long black frame on outer forearm,
        # red inset panel, silver nozzle + cartridge dots.
        housing = (ss(408, 424, ax) * ss(548, 532, ax)
                   * ss(1.02, .78, np.abs(az)))
        col = mix(col, kcol, housing); hgt += housing * 1.0
        rgh = rgh * (1 - housing) + .30 * housing
        inset = (ss(430, 442, ax) * ss(526, 514, ax) * ss(.88, .62, np.abs(az)))
        col = mix(col, cfg['red'] * .82, inset); hgt += inset * .35
        nozzle = ss(10, 5, np.hypot(ax - 512, az * 48))
        col = mix(col, SILVER, nozzle); hgt += nozzle * .8
        dots = np.zeros_like(ax)
        for dx in (452, 476, 500):
            dots = np.maximum(dots, ss(5.0, 2.5, np.hypot(ax - dx, az * 48 - 22)))
            dots = np.maximum(dots, ss(5.0, 2.5, np.hypot(ax - dx, az * 48 + 22)))
        col = mix(col, SILVER, dots * housing * .55); hgt += dots * .5
        for d in (162, 220, 402, 554):
            m = stitch(ax - d, az * 48)
            col, hgt = apply_stitch(col, hgt, m, np.array([.36,.40,.50], np.float32))
    else:    # Classic: BLUE sleeves (key differentiator), red only at glove
        col, hgt, rgh = fabric(cfg['blue'], ax, az * 48, 'spandex')
        # faint navy seam lines along sleeve, stitched cuff at wrist
        seam = ss(3.5, 1.5, np.abs(np.abs(az) - 2.6))
        col *= 1 - seam[..., None] * .25; hgt -= seam * .3
        cuff = ss(566, 580, ax)
        rcol, rhgt, rrgh = fabric(cfg['red'], ax, az * 48, 'red')
        col = mix(col, rcol, cuff)
        hgt = hgt * (1 - cuff) + rhgt * cuff
        rgh = rgh * (1 - cuff) + rrgh * cuff
        web = radial_web_w(ax, az * 48, 610, 0, cfg['web_spacing'] * .8, cfg['web_half'])
        col, hgt, rgh = apply_web(col, hgt, rgh, web, cuff)
        m = stitch(ax - 556, az * 48, period=20)
        col, hgt = apply_stitch(col, hgt, m, np.array([.30,.36,.62], np.float32))
        # small red under-glove web-shooter hint (classic shooters sit
        # under the gloves): subtle wrist bump, no black housing.
        bump = ss(16, 8, np.hypot(ax - 600, az * 48))
        hgt += bump * .5
    col *= (.80 + .34 * np.cos(az) ** 2)[..., None]
    put((512, 400, 512, 400), col, hgt, rgh)

    # ================= boot foot =================
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt, rgh = fabric(cfg['red'], bx, bz, 'red')
    web = radial_web_w(bx, bz, 0, 0, cfg['web_spacing'] * .8, cfg['web_half'])
    col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(bx))
    if hc:  # black toe cap / sole band
        toe = ss(96, 128, bx)
        kcol, khgt, krgh = fabric(HC_BLACK, bx, bz, 'hardware')
        col = mix(col, kcol, toe * .92); hgt += toe * .5
        rgh = rgh * (1 - toe) + krgh * toe
    col *= (.80 + .30 * ss(-140, 140, bz))[..., None]
    put((0, 800, 512, 224), col, hgt, rgh)

    # ================= gloves =================
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt, rgh = fabric(cfg['red'], gx, gy, 'red')
    web = radial_web_w(gx, gy, 540, 980, cfg['web_spacing'] * .8, cfg['web_half'])
    col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(gx))
    knuckle = ss(8, 2.5, np.abs(gx - 560))
    col *= 1 - knuckle[..., None] * .30; hgt -= knuckle * .45
    if hc:  # black cuff band + shooter nozzle on glove back
        cuff = ss(452, 440, gx)
        kcol, khgt, krgh = fabric(HC_BLACK, gx, gy, 'hardware')
        col = mix(col, kcol, cuff); hgt += cuff * .8
        rgh = rgh * (1 - cuff) + krgh * cuff
        nozzle = ss(11, 6, np.hypot(gx - 492, gy - 980))
        col = mix(col, SILVER, nozzle); hgt += nozzle * .8
    else:   # classic stitched glove cuff
        m = stitch(gx - 452, gy, period=20)
        col, hgt = apply_stitch(col, hgt, m, np.array([.30,.36,.62], np.float32))
    put((512, 800, 256, 224), col, hgt, rgh)

    # ================= mask =================
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt, rgh = fabric(cfg['red'], plane_x, my, 'red')
    # HC: finer web (spacing 30); Classic: bold wide web (spacing 46).
    web = radial_web_w(plane_x, my, 0, 1626,
                       30 if hc else 46, cfg['web_half'], 16 if hc else 12)
    col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(mx))
    # (no neck collar: mask chart base maps to throat, read as a bib)
    put((768, 800, 256, 224), col, hgt, rgh)

    img = Q.grade(img, sat=1.26, contrast=1.13)
    return img, height, rough, charts

def render_detail(geom, atlas, suit):
    """front/back/neck/chest via gentex harness + lens frame overlay.
    HC: thick mechanical black frame; Classic: thinner black rim."""
    cfg = CFG[suit]
    prefix = f'detail-{suit}'
    paths = G.render_views(geom, atlas, prefix,
                           views=('front', 'back', 'neck', 'chest'))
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
        img[head & (sd < cfg['frame_w']) & (sd >= -.5)] = cfg['frame']
        img[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    os.makedirs(OUT, exist_ok=True)
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for suit in CFG:
        atlas, height, rough, charts = paint_detail(suit)
        normal = Q.normal_map(height, rough, charts, strength=2.4)
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'atlas-{suit}.png'))
        hn = (height - height.min()) / (np.ptp(height) + 1e-6)
        Image.fromarray((hn * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'height-{suit}.png'))
        Image.fromarray((rough * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'rough-{suit}.png'))
        Image.fromarray((normal * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'normal-{suit}.png'))
        print(suit, 'atlas mean', atlas.reshape(-1, 3).mean(0).round(3),
              'height range', round(float(height.min()), 2),
              round(float(height.max()), 2),
              'rough', round(float(rough.min()), 2), round(float(rough.max()), 2))
        for p in render_detail(geom, atlas, suit):
            print('render', p)

if __name__ == '__main__':
    main()

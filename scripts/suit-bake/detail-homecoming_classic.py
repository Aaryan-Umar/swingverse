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
# Values are pre-grade: paint_detail grades once and method-q-suits
# detail_paint() grades again, so these land at roughly crimson
# R~.82 / navy B~.37 in the integrated atlas (not electric blue).
CL_RED   = np.array([.515, .030, .070], np.float32)
CL_BLUE  = np.array([.013, .052, .20], np.float32)  # deep navy
CL_DARK  = np.array([.010, .012, .020], np.float32)
CL_EMBLEM = np.array([.66, .040, .070], np.float32)  # back spider pops
CL_THREAD_BLUE = np.array([.15, .21, .40], np.float32)  # stitch on navy
CL_THREAD_RED  = np.array([.030, .035, .10], np.float32)  # stitch on red
SILVER   = np.array([.72, .75, .80], np.float32)
WHITE    = np.array([.97, .97, .99], np.float32)

CFG = {
 'homecoming': dict(red=HC_RED, blue=HC_BLUE, web_alpha=.55, web_spacing=36,
                    web_half=0.85, web_h=-.55, chest_scale=.36, back_scale=.68,
                    bound_mul=.92, rough_red=.50, rough_blue=.64,
                    frame=HC_BLACK, frame_w=7.5),
 'classic':    dict(red=CL_RED, blue=CL_BLUE, web_alpha=.94, web_spacing=48,
                    web_half=2.45, web_h=+1.0, chest_scale=.58, back_scale=1.36,
                    bound_mul=.98, rough_red=.52, rough_blue=.60,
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

# ---- Classic-only detail helpers (detail2 push) ----------------------------
# Everything below is used only on the classic path; Homecoming output is
# bit-identical. Coordinates are chart millimetres. Relief is baked into
# albedo (groove shadow + lit lip) as well as height/roughness, because
# the preview renderer is albedo-only and the game normal map is derived
# from height -- both need to read.

def cl_tone(xs, ys, seed=0.0):
    """Low-frequency tonal blotching so no panel is a flat fill."""
    return (np.sin(xs * .013 + seed + np.sin(ys * .009 + seed) * 2.1)
            * np.sin(ys * .011 - seed + np.sin(xs * .007) * 1.7))

def cl_weave(xs, ys):
    """Spandex weave: cross weave + diagonal twill + fine rib."""
    cross = np.sin(xs * 1.43) * np.sin(ys * 1.43)          # ~4.4 mm pitch
    twill = np.sin((xs + ys) * 1.21) * .55 + np.sin((xs - ys) * 1.21) * .30
    rib = np.sin(ys * .90 + np.sin(xs * .05) * 1.5) * .08  # ~7 mm rib
    return np.clip(cross * .62 + twill * .38 + rib * .30, -1, 1)

def cl_fabric(base, xs, ys, kind, seed=0.0):
    """Classic cloth: strong visible weave + tonal variation in albedo,
    height and roughness. Blue gets the stronger treatment (it was the
    flat electric fill Nathan rejected)."""
    out = np.broadcast_to(base, xs.shape + (3,)).copy()
    w = cl_weave(xs, ys)
    tone = cl_tone(xs, ys, seed)
    grain = np.sin(xs * 5.1 + np.sin(ys * 3.7 + seed) * 2.0) \
        * np.sin(ys * 4.6 + np.sin(xs * 3.3 - seed) * 2.0)
    if kind == 'blue':
        out *= (1 + .10 * w + .10 * tone + .05 * grain)[..., None]
        crest = np.maximum(w, 0)
        out[..., 1] += .007 * crest      # sheen lift on weave crests
        out[..., 2] += .013 * crest
        rough0 = CFG['classic']['rough_blue']
    else:
        out *= (1 + .11 * w + .08 * tone + .045 * grain)[..., None]
        out[..., 0] += .020 * np.maximum(w, 0)
        rough0 = CFG['classic']['rough_red']
    hgt = .22 * w + .07 * grain + .05 * tone
    rgh = np.clip(rough0 - .09 * w + .05 * tone + .03 * grain,
                  .18, .92).astype(np.float32)
    return out, hgt.astype(np.float32), rgh

def cl_web_dist(px, py, cx, cy, spacing, spokes=14, seed=0.0, sag=.17,
                phase0=.5):
    """Distance (mm) to an irregular radial web centred on (cx, cy):
    arcs sag toward the centre between spokes (real web geometry),
    ring spacing and spoke angles are uneven, lines wobble -- no
    perfect grid. Returns distance to nearest line centre."""
    qx0, qy0 = px - cx, (py - cy) * .88
    qx = qx0 + 6.0 * np.sin(qy0 * .016 + seed) + 3.0 * np.sin(qy0 * .043 - seed * 2)
    qy = qy0 + 6.0 * np.sin(qx0 * .014 - seed) + 3.0 * np.sin(qx0 * .039 + seed)
    r = np.hypot(qx, qy)
    ang = np.arctan2(qy, qx)
    phase = (phase0 + ang / (2 * np.pi) * spokes
             + .20 * np.sin(ang * 2 + seed) + .11 * np.sin(ang * 5 - seed * 1.7))
    frac = phase % 1.0
    sag_amt = sag * spacing * np.sin(np.pi * frac) ** 1.5 * ss(0, spacing * 1.3, r)
    r_eff = (r + sag_amt + spacing * .20 * np.sin(r * .010 + seed * 2.1)
             + spacing * .10 * np.sin(ang * 3 - seed))
    ring_d = np.abs((r_eff / spacing) % 1 - .5) * spacing
    spoke_d = np.abs(frac - .5) * np.maximum(r, 44) * (2 * np.pi / spokes)
    return np.minimum(ring_d, spoke_d)

def cl_apply_web(col, hgt, rgh, dist, half, mask):
    """Bold raised webbing cord: dark core with a centre sheen stripe,
    shadow groove beside it, lit lip of base cloth outside the groove."""
    core = ss(half + .8, half - .5, dist) * mask
    groove = ss(half + 3.4, half + .8, dist) * mask * (1 - core)
    lip = ss(half + 5.6, half + 2.8, dist) * ss(half + .2, half + 1.8, dist) * mask
    col = col * (1 - groove[..., None] * .40)
    col = mix(col, col * 1.38 + np.array([.055, .014, .010], np.float32), lip * .55)
    col = mix(col, np.array([.008, .010, .022], np.float32), core * .94)
    centre = ss(half * .55, 0.0, dist) * mask
    col = mix(col, np.array([.080, .090, .120], np.float32), centre * .50)
    hgt = hgt + core * 1.0 - groove * .40 + lip * .20
    rgh = rgh * (1 - core * .55) + .30 * core * .55
    rgh = np.clip(rgh + groove * .10, .15, .92)
    return col, hgt, rgh

def cl_seam(col, hgt, rgh, dist, along, mask, thread, period=18.0,
            groove_w=2.2, strength=1.0):
    """Panel seam: shadow groove, lit lip either side, dashed stitching
    sitting in the groove."""
    ad = np.abs(dist)
    groove = ss(groove_w + 1.3, groove_w - .6, ad) * mask
    lip = ss(groove_w + 5.0, groove_w + 2.4, ad) \
        * ss(groove_w - .4, groove_w + 1.4, ad) * mask
    st = stitch(dist, along, half=1.35, period=period) * mask
    col = col * (1 - groove[..., None] * .36 * strength)
    col = mix(col, col * 1.30 + .018, lip * .42 * strength)
    col = mix(col, thread, st * .78)
    hgt = hgt - groove * .45 * strength + lip * .16 + st * .20
    rgh = np.clip(rgh + groove * .08, .15, .92)
    return col, hgt, rgh

def cl_gauss(xs, ys, cx, cy, sx, sy):
    return np.exp(-(((xs - cx) / sx) ** 2 + ((ys - cy) / sy) ** 2))

def cl_shade(col, factor, mask):
    """Multiply colour by factor only inside mask (soft)."""
    f = 1 - mask * (1 - factor)
    return col * f[..., None]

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
    if hc:
        col, hgt, rgh = fabric(cfg['blue'], b, y, blue_kind)
    else:
        col, hgt, rgh = cl_fabric(cfg['blue'], b, y, 'blue', seed=1.3)
    if hc:  # raised panel lines across blue torso sides/back
        pl = panel_lines(b, y, spacing=86)
        col *= 1 - pl[..., None] * .08; hgt += pl * .22
    bound = np.interp(y, [830,960,1040,1120,1200,1280,1360,1440,1520],
                      [118,126,134,138,148,162,186,212,224]).astype(np.float32)
    bound = bound * cfg['bound_mul']
    if not hc:  # red panel narrows into the neck, navy traps show
        bound = bound * (1 - .13 * ss(1395, 1500, y))
    # Classic belt point droops at centre; HC red ends higher, belt below.
    bottom = (985 + .30 * df) if hc else (898 + .82 * df)
    panel = ss(bound + 6, bound - 6, df) * ss(bottom - 8, bottom + 10, y)
    if hc:
        caps = ss(1310, 1370, y) * ss(476, 262, df) * ss(255, 385, db)
    else:  # classic: red deltoid caps stay front/side, back stays navy
        caps = ss(1335, 1395, y) * ss(476, 262, df) * ss(345, 455, db)
    # HC: red yoke over blue back. Classic: back stays blue (big red spider).
    yoke = ss(1350, 1400, y) * ss(476, 366, db) if hc else np.zeros_like(y)
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    if hc:
        rcol, rhgt, rrgh = fabric(cfg['red'], b, y, 'red')
    else:
        rcol, rhgt, rrgh = cl_fabric(cfg['red'], b, y, 'red', seed=4.1)
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + rrgh * red_mask
    if not hc:
        # --- Classic muscle / panel shading, baked under the webbing ---
        blue_m = 1 - red_mask
        # Navy back: spine valley, shoulder-blade + lat highlights,
        # trapezius lift, lower-back falloff.
        f = (1 - .26 * np.exp(-(db / 62) ** 2) * ss(930, 1040, y) * ss(1500, 1430, y)
             + .24 * cl_gauss(db, y, 108, 1338, 58, 98)
             + .16 * cl_gauss(db, y, 158, 1175, 66, 120)
             + .13 * ss(1395, 1470, y) * ss(210, 90, db)
             - .13 * ss(1045, 955, y) * ss(300, 160, db))
        # Navy sides: darker inset strip beside the red panel, lighter
        # side panel beyond it, oblique striations, waist shadow cast
        # by the drooping belt point onto the blue below it.
        inset = ss(bound - 6, bound + 22, df) * ss(bound + 86, bound + 58, df)
        side_p = ss(bound + 62, bound + 105, df) * ss(430, 330, df)
        f = f - .14 * inset + .12 * side_p \
            + .055 * np.sin((y + df * 1.35) * .052) * inset * ss(980, 1080, y)
        belt_shadow = np.exp(-((y - bottom + 20) / 24) ** 2) \
            * ss(bound + 26, bound - 24, df) * ss(bottom + 4, bottom - 14, y)
        f = f - .34 * belt_shadow
        col = cl_shade(col, np.clip(f, .55, 1.38), blue_m)
        hgt = hgt + blue_m * (.30 * cl_gauss(db, y, 108, 1338, 58, 98)
                              - .34 * np.exp(-(db / 46) ** 2) * ss(960, 1080, y))
        # Crimson front: pec highlights, sternum valley, ab segmentation,
        # darker falloff toward the panel edges and under the chest.
        f = (1 + .20 * cl_gauss(df, y, 88, 1362, 62, 74)
             - .16 * np.exp(-(df / 26) ** 2) * ss(1180, 1290, y)
             - .10 * ss(bound - 58, bound - 6, df)
             - .09 * ss(1278, 1228, y) * ss(1120, 1180, y))
        for ay in (1212, 1138, 1068):   # ab grooves with a lit lip below
            f = f - .15 * np.exp(-((y - ay) / 9) ** 2) * ss(118, 62, df) \
                  + .09 * np.exp(-((y - ay + 20) / 11) ** 2) * ss(118, 62, df)
            hgt = hgt - red_mask * .30 * np.exp(-((y - ay) / 8) ** 2) * ss(118, 62, df)
        col = cl_shade(col, np.clip(f, .60, 1.34), red_mask)
    # Webbing on red only, centred per face (front chest / back yoke).
    if hc:
        web_f = radial_web_w(b, y, front, 1358, cfg['web_spacing'], cfg['web_half'], 16)
        web_b = radial_web_w(b, y, back, 1358, cfg['web_spacing'], cfg['web_half'], 16)
        web = np.where(df < db, web_f, web_b)
        col, hgt, rgh = apply_web(col, hgt, rgh, web, red_mask)
    else:
        # Irregular sagging radial web from the chest emblem centre;
        # shoulder caps get the same web (front-centred, they are front).
        dist = cl_web_dist(b, y, front, 1358, cfg['web_spacing'],
                           spokes=12, seed=2.0)
        # Fade the web on the throat so spokes do not stripe the neck.
        web_m = red_mask * (1 - .80 * ss(1435, 1495, y))
        col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist,
                                     cfg['web_half'], web_m)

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
        # Classic seams: double-stitched red/blue boundary (pale thread
        # on navy, dark thread on crimson), blue side-panel seam, back
        # spine double stitch + waist seam + shoulder-blade panel seams,
        # collar seam, and the raised drooping belt band.
        torso_m = ss(905, 955, y) * ss(1505, 1455, y) * ss(445, 360, df)
        col, hgt, rgh = cl_seam(col, hgt, rgh, df - bound - 12, y,
                                torso_m, CL_THREAD_BLUE)
        col, hgt, rgh = cl_seam(col, hgt, rgh, df - bound + 12, y,
                                torso_m * ss(1405, 1355, y), CL_THREAD_RED)
        col, hgt, rgh = cl_seam(col, hgt, rgh, df - bound - 80, y,
                                ss(955, 1010, y) * ss(1375, 1315, y)
                                * ss(445, 360, df), CL_THREAD_BLUE,
                                strength=.8)
        back_m = ss(320, 235, db)
        col, hgt, rgh = cl_seam(col, hgt, rgh, db - 17, y,
                                back_m * ss(975, 1030, y) * ss(1485, 1425, y),
                                CL_THREAD_BLUE, strength=.65)
        col, hgt, rgh = cl_seam(col, hgt, rgh, y - 972, b,
                                back_m * ss(255, 185, db), CL_THREAD_BLUE,
                                strength=.55)
        blade_d = np.hypot(db - 108, (y - 1338) * .82) - 96
        blade_along = np.arctan2(y - 1338, db - 108) * 96
        col, hgt, rgh = cl_seam(col, hgt, rgh, blade_d, blade_along,
                                back_m * ss(1130, 1200, y), CL_THREAD_BLUE,
                                strength=.32)
        # Collar seam across the front neck + shadow above it.
        collar = y - (1476 - .16 * df)
        col, hgt, rgh = cl_seam(col, hgt, rgh, collar, b,
                                ss(185, 120, df) * red_mask, CL_THREAD_RED)
        col = cl_shade(col, .78, ss(6, 30, collar) * ss(185, 120, df)
                       * red_mask)
        # Raised belt band along the drooping point: darker crimson,
        # double dark stitching, lit lower lip.
        belt = ss(42, 32, y - bottom) * ss(-3, 7, y - bottom) \
            * ss(bound + 8, bound - 34, df)
        col = cl_shade(col, .80, belt)
        hgt = hgt + belt * .38
        rgh = np.clip(rgh - belt * .07, .15, .92)
        for off in (15, 33):
            col, hgt, rgh = cl_seam(col, hgt, rgh, y - bottom - off, b,
                                    ss(bound + 4, bound - 30, df),
                                    CL_THREAD_RED, strength=.9)
        col, hgt, rgh = cl_seam(col, hgt, rgh, df, y,
                                ss(900, 924, y) * ss(992, 966, y),
                                CL_THREAD_RED, strength=.7)

    # Emblems: HC small black chest drone-spider + red back spider;
    # Classic medium black chest + LARGE red back spider. Raised relief,
    # glossy (low rough), thin pale outline only on HC hardware emblem.
    for centre, cy, scale, ecol, erough in [
            (front, 1358, cfg['chest_scale'], CL_DARK, .30),
            (back, 1288 if hc else 1296, cfg['back_scale'],
             cfg['red'] if hc else CL_EMBLEM, .38)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        back_w = .78 if hc else .92   # classic back spider spreads wide
        sd = G.spider(plane_x if centre < 0 else plane_x * back_w,
                      y if centre < 0 else (y - cy) * 1.04 + cy, 0, cy, scale)
        side = ss(320, 220, np.abs(b - centre))
        if centre < 0:  # clear webbing under chest spider so it reads
            halo = (ss(7.0, 2.5, sd) if hc else ss(20.0, 8.0, sd)) * side
            col = mix(col, cfg['red'], halo * .92); hgt -= halo * .3
        if not hc:
            # Relief outline: dark groove outside the emblem, lit bevel
            # just inside its edge, so both spiders read as raised
            # applique at game distance, not printed decals.
            groove = ss(9.0, 3.0, sd) * ss(-1.5, 1.5, sd) * side
            col = col * (1 - groove[..., None] * .42)
            hgt -= groove * .45
        a = ss(.9, -.9, sd) * side
        col = mix(col, ecol, a)
        if not hc:
            bevel = ss(-1.0, -6.0, sd) * ss(-15.0, -8.0, sd) * side
            col = mix(col, col * 1.45 + .03, bevel * .55)
            # Sheen down the emblem body core.
            core = ss(-7.0, -16.0, sd) * side
            sheen = np.array([.10, .11, .15], np.float32) if centre < 0 \
                else np.array([.78, .10, .10], np.float32)
            col = mix(col, sheen, core * .45)
            hgt += ss(3.5, -3.5, sd) * side * 1.25   # bevelled relief
        else:
            hgt += a * 1.05
        rgh = rgh * (1 - a) + erough * a
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ================= legs =================
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        if hc:
            col, hgt, rgh = fabric(cfg['blue'], ang * 62, ly, blue_kind)
        else:
            col, hgt, rgh = cl_fabric(cfg['blue'], ang * 62, ly, 'blue',
                                      seed=2.2 + side_i)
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
            # Pointed front scallop, dipped sides/back.
            ca = np.cos(ang)
            top = 472 + 52 * np.sign(ca) * np.abs(ca) ** 1.4 \
                + 16 * np.cos(2 * ang)
        boot = ss(top + 8, top - 8, ly)
        if hc:
            bcol, bhgt, brgh = fabric(cfg['red'], ang * 62, ly, 'red')
        else:
            bcol, bhgt, brgh = cl_fabric(cfg['red'], ang * 62, ly, 'red',
                                         seed=5.0 + side_i)
        col = mix(col, bcol, boot)
        hgt = hgt * (1 - boot) + bhgt * boot
        rgh = rgh * (1 - boot) + brgh * boot
        if hc:
            web = radial_web_w(ang * 62, ly, 0, 300, cfg['web_spacing'] * .8, cfg['web_half'])
            col, hgt, rgh = apply_web(col, hgt, rgh, web, boot)
        else:
            # Boot web radiates from the shin centre; navy leg gets
            # muscle shading + panel seams (below, after the cuff).
            dist = cl_web_dist(ang * 62, ly, 0, 565, 44, spokes=10,
                               seed=3.1 + side_i)
            col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist, 2.3, boot)
            blue_m = 1 - boot
            # Quad highlight + centre ridge, hamstring/calf-back shade,
            # knee shadow band, inner-leg falloff, hip crease.
            f = (1 + .26 * cl_gauss(ang, ly, 0, 790, .62, 150)
                 + .10 * np.exp(-(ang / .16) ** 2) * ss(560, 700, ly)
                 - .16 * np.exp(-((np.abs(ang) - np.pi) / .55) ** 2)
                 * ss(620, 780, ly)
                 - .15 * np.exp(-((ly - 548) / 26) ** 2) * ss(1.15, .45, np.abs(ang))
                 - .12 * np.exp(-((ly - 932) / 30) ** 2) * ss(1.2, .4, np.abs(ang))
                 + .12 * cl_gauss(np.abs(ang), ly, 1.57, 760, .34, 170))
            col = cl_shade(col, np.clip(f, .60, 1.36), blue_m)
            # Boot shaft shading: shin ridge light, ankle creases,
            # heel/back falloff, cuff shadow on the navy above.
            f = (1 + .18 * np.exp(-(ang / .34) ** 2) * ss(180, 300, ly)
                 - .20 * np.exp(-((np.abs(ang) - np.pi) / .6) ** 2)
                 - .10 * np.exp(-((ly - 238) / 13) ** 2) * ss(1.0, .35, np.abs(ang))
                 - .08 * np.exp(-((ly - 272) / 12) ** 2) * ss(1.0, .35, np.abs(ang)))
            col = cl_shade(col, np.clip(f, .62, 1.32), boot)
            cuff_shadow = np.exp(-((ly - top - 20) / 22) ** 2) \
                * ss(top - 4, top + 12, ly)
            col = cl_shade(col, .70, cuff_shadow * blue_m)
        if hc:  # sculpted black band on top of boot
            band = ss(top + 34, top + 22, ly) * ss(top - 4, top + 6, ly)
            kcol, khgt, krgh = fabric(HC_BLACK, ang * 62, ly, 'hardware')
            col = mix(col, kcol, band); hgt += band * .85
            rgh = rgh * (1 - band) + krgh * band
            for d in (top + 14, top + 40):
                m = stitch(ly - d, ang * 62)
                col, hgt = apply_stitch(col, hgt, m, np.array([.36,.40,.50], np.float32))
        else:   # classic: scalloped cuff band + seams, no black band
            # Raised cuff band following the scallop, double dark
            # stitching, lit top lip.
            cuff = ss(40, 30, top - ly) * ss(-4, 6, top - ly)
            col = cl_shade(col, .82, cuff)
            hgt += cuff * .42
            rgh = np.clip(rgh - cuff * .07, .15, .92)
            lip = ss(9, 3, np.abs(ly - top + 3))
            col = mix(col, col * 1.35 + .03, lip * .5)
            for off in (16, 34):
                col, hgt, rgh = cl_seam(col, hgt, rgh, ly - top + off,
                                        ang * 62, np.ones_like(ly),
                                        CL_THREAD_RED, strength=.9)
            # Navy leg seams: side/inseam double stitch, quad panel
            # seams curving hip->knee, back centre seam, knee seam arc.
            leg_m = ss(520, 580, ly)
            for a0 in (1.57, -1.57):
                col, hgt, rgh = cl_seam(
                    col, hgt, rgh, (ang - a0) * 62, ly,
                    leg_m * ss(965, 905, ly), CL_THREAD_BLUE, strength=.85)
            quad_a = .58 + .30 * ss(920, 600, ly)
            for sgn in (1, -1):
                col, hgt, rgh = cl_seam(
                    col, hgt, rgh, (np.abs(ang) - quad_a) * 62, ly,
                    leg_m * ss(950, 880, ly), CL_THREAD_BLUE, strength=.5)
            col, hgt, rgh = cl_seam(
                col, hgt, rgh, (np.abs(ang) - np.pi + .10) * 62, ly,
                leg_m, CL_THREAD_BLUE, strength=.7)
            col, hgt, rgh = cl_seam(
                col, hgt, rgh, ly - (566 + 26 * np.cos(ang)), ang * 62,
                ss(1.35, .8, np.abs(ang)), CL_THREAD_BLUE, strength=.25)
            # Boot seams: back centre + side shaft seams, ankle seam.
            for a0, th in ((np.pi - .10, CL_THREAD_RED),
                           (1.57, CL_THREAD_RED), (-1.57, CL_THREAD_RED)):
                d = (np.abs(ang) - a0) * 62 if a0 > 3 else (ang - a0) * 62
                col, hgt, rgh = cl_seam(col, hgt, rgh, d, ly,
                                        boot * ss(150, 210, ly), th,
                                        strength=.8)
            col, hgt, rgh = cl_seam(col, hgt, rgh, ly - 205, ang * 62,
                                    boot, CL_THREAD_RED, strength=.55)
            col, hgt, rgh = cl_seam(col, hgt, rgh, ang * 62, ly,
                                    boot * ss(215, 265, ly)
                                    * ss(520, 470, ly), CL_THREAD_RED,
                                    strength=.6)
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
        col, hgt, rgh = cl_fabric(cfg['blue'], ax, az * 48, 'blue', seed=6.4)
        # Sleeve muscle shading: deltoid + bicep highlights (top of arm
        # az~pi/2), tricep/forearm falloff, elbow crease shadow.
        f = (1 + .30 * cl_gauss(ax, az, 205, 1.35, 78, .85)
             + .20 * cl_gauss(ax, az, 320, 1.15, 95, .80)
             + .13 * cl_gauss(ax, az, 478, 1.05, 80, .75)
             - .15 * cl_gauss(ax, az, 330, -1.45, 110, .70)
             - .18 * np.exp(-((ax - 402) / 17) ** 2) * ss(-.2, -1.2, az)
             - .10 * ss(520, 575, ax))
        col = cl_shade(col, np.clip(f, .62, 1.38), np.ones_like(ax))
        # Scalloped red glove cuff at the wrist.
        cuff_edge = 562 + 15 * np.cos(az - 1.2)
        cuff = ss(cuff_edge - 7, cuff_edge + 7, ax)
        rcol, rhgt, rrgh = cl_fabric(cfg['red'], ax, az * 48, 'red', seed=7.2)
        col = mix(col, rcol, cuff)
        hgt = hgt * (1 - cuff) + rhgt * cuff
        rgh = rgh * (1 - cuff) + rrgh * cuff
        dist = cl_web_dist(ax, az * 48, 622, 0, 31, spokes=10, seed=1.1)
        col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist, 2.0, cuff)
        # Cuff shadow on navy + double stitching both sides of the edge.
        col = cl_shade(col, .72, np.exp(-((ax - cuff_edge + 16) / 18) ** 2)
                       * (1 - cuff))
        for off, th in ((-13, CL_THREAD_BLUE), (15, CL_THREAD_RED)):
            col, hgt, rgh = cl_seam(col, hgt, rgh, ax - cuff_edge - off,
                                    az * 48, np.ones_like(ax), th,
                                    strength=.9)
        # Sleeve seams: deltoid cap arc, longitudinal front/back seams,
        # forearm panel seam, elbow seam.
        sleeve_m = 1 - cuff
        col, hgt, rgh = cl_seam(col, hgt, rgh,
                                ax - (232 + 26 * np.cos(az - 1.2)), az * 48,
                                sleeve_m, CL_THREAD_BLUE, strength=.9)
        for a0 in (2.55, -2.55, .35):
            col, hgt, rgh = cl_seam(col, hgt, rgh, (az - a0) * 48, ax,
                                    sleeve_m * ss(215, 275, ax)
                                    * ss(565, 520, ax), CL_THREAD_BLUE,
                                    strength=.75)
        col, hgt, rgh = cl_seam(col, hgt, rgh, ax - 418, az * 48,
                                sleeve_m * ss(-.1, -1.1, az),
                                CL_THREAD_BLUE, strength=.7)
        # Web-shooter under the glove: subtle raised wrist disc with a
        # dark nozzle dot on the underside of the wrist (az~-pi/2),
        # no black tech housing.
        bump = ss(19, 9, np.hypot(ax - 596, (az + 1.35) * 48))
        col = mix(col, col * .72, bump * .8)
        hgt += bump * .65
        nozzle = ss(7.5, 3.5, np.hypot(ax - 596, (az + 1.35) * 48))
        col = mix(col, np.array([.16, .17, .20], np.float32), nozzle)
        hgt += nozzle * .5
        rgh = np.clip(rgh - bump * .18, .15, .92)
    col *= (.80 + .34 * np.cos(az) ** 2)[..., None]
    put((512, 400, 512, 400), col, hgt, rgh)

    # ================= boot foot =================
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    if hc:
        col, hgt, rgh = fabric(cfg['red'], bx, bz, 'red')
        web = radial_web_w(bx, bz, 0, 0, cfg['web_spacing'] * .8, cfg['web_half'])
        col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(bx))
    else:
        col, hgt, rgh = cl_fabric(cfg['red'], bx, bz, 'red', seed=8.3)
        dist = cl_web_dist(bx, bz, 0, 6, 42, spokes=10, seed=4.4)
        col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist, 2.3,
                                     np.ones_like(bx))
        # Foot chart is an x/z projection of both feet (centres bx=+-92,
        # toe bz>0): navy sole strips wrap each foot's sides, toe-cap
        # and heel-counter seams, vamp seam, tread grooves in the sole.
        foot_d = np.abs(np.abs(bx) - 92)          # 0 at foot centreline
        sole = ss(34, 46, foot_d)
        scol, shgt, srgh = cl_fabric(cfg['blue'] * .55, bx, bz, 'blue',
                                     seed=9.1)
        col = mix(col, scol, sole)
        hgt = hgt * (1 - sole) + (shgt - .35) * sole
        rgh = rgh * (1 - sole) + np.maximum(srgh, .72) * sole
        tread = ss(2.6, 1.2, np.abs((bz / 17.0) % 1 - .5) * 17.0) * sole
        col = col * (1 - tread[..., None] * .45)
        hgt -= tread * .5
        col, hgt, rgh = cl_seam(col, hgt, rgh, foot_d - 33, bz,
                                np.ones_like(bx), CL_THREAD_RED,
                                strength=.95)
        toe_d = bz - (58 - .006 * foot_d ** 2)
        col = cl_shade(col, .86, ss(4, 26, toe_d) * (1 - sole))
        col, hgt, rgh = cl_seam(col, hgt, rgh, toe_d, bx,
                                1 - sole, CL_THREAD_RED, strength=.95)
        heel_d = bz + 62 - .006 * foot_d ** 2
        col = cl_shade(col, .88, ss(-4, -26, heel_d) * (1 - sole))
        col, hgt, rgh = cl_seam(col, hgt, rgh, heel_d, bx,
                                1 - sole, CL_THREAD_RED, strength=.9)
        for sgn in (1, -1):   # vamp seams flanking each foot's top
            col, hgt, rgh = cl_seam(
                col, hgt, rgh, (np.abs(bx) - 92 - sgn * 24), bz,
                ss(-58, -30, bz) * ss(66, 40, bz), CL_THREAD_RED,
                strength=.7)
        # Toe highlight + arch shadow.
        col = cl_shade(col, 1.16, cl_gauss(bz, foot_d, 92, 0, 42, 30))
        col = cl_shade(col, .82, cl_gauss(bz, foot_d, -6, 30, 46, 16))
    if hc:  # black toe cap / sole band
        toe = ss(96, 128, bx)
        kcol, khgt, krgh = fabric(HC_BLACK, bx, bz, 'hardware')
        col = mix(col, kcol, toe * .92); hgt += toe * .5
        rgh = rgh * (1 - toe) + krgh * toe
    col *= (.80 + .30 * ss(-140, 140, bz))[..., None]
    put((0, 800, 512, 224), col, hgt, rgh)

    # ================= gloves =================
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    if hc:
        col, hgt, rgh = fabric(cfg['red'], gx, gy, 'red')
        web = radial_web_w(gx, gy, 540, 980, cfg['web_spacing'] * .8, cfg['web_half'])
        col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(gx))
    else:
        col, hgt, rgh = cl_fabric(cfg['red'], gx, gy, 'red', seed=3.7)
        dist = cl_web_dist(gx, gy, 542, 980, 36, spokes=10, seed=5.5)
        col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist, 2.1,
                                     np.ones_like(gx))
    knuckle = ss(8, 2.5, np.abs(gx - 560))
    col *= 1 - knuckle[..., None] * .30; hgt -= knuckle * .45
    if hc:  # black cuff band + shooter nozzle on glove back
        cuff = ss(452, 440, gx)
        kcol, khgt, krgh = fabric(HC_BLACK, gx, gy, 'hardware')
        col = mix(col, kcol, cuff); hgt += cuff * .8
        rgh = rgh * (1 - cuff) + krgh * cuff
        nozzle = ss(11, 6, np.hypot(gx - 492, gy - 980))
        col = mix(col, SILVER, nozzle); hgt += nozzle * .8
    else:
        # Classic glove: raised cuff band + double stitching, back-of-
        # hand panel seam, knuckle pads, finger segment creases and
        # longitudinal finger seams, palm-side falloff, subtle shooter.
        cuff = ss(486, 474, gx)
        col = cl_shade(col, .84, cuff)
        hgt += cuff * .40
        for off in (452, 470):
            col, hgt, rgh = cl_seam(col, hgt, rgh, gx - off, gy,
                                    np.ones_like(gx), CL_THREAD_RED,
                                    strength=.9)
        panel_d = np.hypot(gx - 528, (gy - 980) * .78) - 58
        col, hgt, rgh = cl_seam(col, hgt, rgh, panel_d,
                                np.arctan2(gy - 980, gx - 528) * 58,
                                ss(492, 512, gx), CL_THREAD_RED,
                                strength=.75)
        for dy in (-72, -24, 24, 72):   # knuckle pads
            pad = cl_gauss(gx, gy, 566, 980 + dy, 17, 20)
            col = cl_shade(col, 1.15, pad)
            hgt += pad * .45
        for fx in (592, 618, 642):       # finger segment creases
            col, hgt, rgh = cl_seam(col, hgt, rgh, gx - fx, gy,
                                    ss(150, 90, np.abs(gy - 980)),
                                    CL_THREAD_RED, strength=.85)
        for dy in (-48, 0, 48):          # seams between fingers
            col, hgt, rgh = cl_seam(col, hgt, rgh, gy - 980 - dy, gx,
                                    ss(566, 592, gx), CL_THREAD_RED,
                                    strength=.8)
        col = cl_shade(col, .86, ss(120, 145, np.abs(gy - 980)))
        bump = ss(17, 8, np.hypot(gx - 498, gy - 980))
        col = mix(col, col * .74, bump * .8)
        hgt += bump * .6
        nozzle = ss(6.5, 3.0, np.hypot(gx - 498, gy - 980))
        col = mix(col, np.array([.16, .17, .20], np.float32), nozzle)
        hgt += nozzle * .5
        rgh = np.clip(rgh - bump * .16, .15, .92)
    put((512, 800, 256, 224), col, hgt, rgh)

    # ================= mask =================
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    if hc:
        col, hgt, rgh = fabric(cfg['red'], plane_x, my, 'red')
        # HC: finer web (spacing 30).
        web = radial_web_w(plane_x, my, 0, 1626, 30, cfg['web_half'], 16)
        col, hgt, rgh = apply_web(col, hgt, rgh, web, np.ones_like(mx))
    else:
        col, hgt, rgh = cl_fabric(cfg['red'], plane_x, my, 'red', seed=2.9)
        # Face shading: brow/cheek highlights, jaw + temple falloff,
        # throat shadow at the chart base.
        f = (1 + .15 * cl_gauss(plane_x, my, 0, 1688, 46, 40)
             + .11 * cl_gauss(np.abs(plane_x), my, 44, 1596, 26, 42)
             - .17 * ss(1568, 1508, my)
             - .12 * ss(58, 80, np.abs(plane_x)))
        col = cl_shade(col, np.clip(f, .66, 1.30), np.ones_like(mx))
        # Bold irregular web radiating from between the lenses.
        dist = cl_web_dist(mx * .66, my, 0, 1626, 46, spokes=10, seed=6.6)
        col, hgt, rgh = cl_apply_web(col, hgt, rgh, dist, 1.95,
                                     np.ones_like(mx))
        # Centre seam over the crown + collar seam ring at the neck
        # (stitched, with shadow below it) -- not a bib: it sits at
        # the throat where mask meets torso.
        col, hgt, rgh = cl_seam(col, hgt, rgh, plane_x, my,
                                ss(1662, 1712, my), CL_THREAD_RED,
                                strength=.25)
        collar_y = 1496 + .08 * np.abs(plane_x)
        col, hgt, rgh = cl_seam(col, hgt, rgh, my - collar_y, plane_x,
                                ss(88, 64, np.abs(plane_x)),
                                CL_THREAD_RED, strength=.95)
        col = cl_shade(col, .76, ss(4, 26, collar_y - my)
                       * ss(88, 64, np.abs(plane_x)))
    put((768, 800, 256, 224), col, hgt, rgh)

    if hc:
        img = Q.grade(img, sat=1.26, contrast=1.13)
    else:   # gentler: coordinator grades again in detail_paint()
        img = Q.grade(img, sat=1.18, contrast=1.09)
        # Keep relief range bounded: normal_map() normalises per chart,
        # so extreme emblem/web stacking would flatten everything else.
        height = np.clip(height, -1.15, 1.85).astype(np.float32)
        rough = np.clip(rough, .18, .88).astype(np.float32)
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

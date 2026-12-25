#!/usr/bin/env python3
"""Symbiote suit detail (atlas + height + roughness), detail2 push.

  python3 scripts/suit-bake/detail-symbiote.py --iter N \
      --tag detail2-symbiote-iterN

Writes ONLY harness renders out/shots-suits/<tag>-{front,back,neck,
chest,side}.png on Q geometry (plus, with --atlas, prototype maps in
out/methods/detail/). No suit-data encoding, no src/ edits: the
coordinator integrates via method-q-suits.py detail_paint() calling
paint()[:3] -> (atlas, height, rough), blending micro height, grading
(sat 1.16 / contrast 1.08, blacks < .035 crushed) and encoding 2048
albedo + 1024 normal. Albedo is therefore painted ABOVE the crush:
lifted blue-black base so organic detail survives the grade and reads
at full-body distance, not only in close-up.

Design (all procedural, no copied textures): black glossy organic
symbiote, NO webbing, NO shooter hardware. Huge white spider front
and back, thick jointed arched legs, upper three pairs wrapping the
torso sides and meeting tip-to-tip at the side seams, long lower pair
to the waist; domed emblem relief in height with edge shading and
black creep-veins over the white in albedo. Organic vein/tendril
network in albedo (blue-grey highlights), height and roughness
(veins ~.07 wet, base ~.13, grooves rougher); explicit muscle groove
lines (pecs/abs/obliques/serratus/lats/quads/hamstrings/calves/
forearms) with dark groove + lit lip; tendril strands creeping from
emblem, neck, wrists and ankles; blue-purple iridescent tonal drift
so no chart is flat black; white hand patches with finger grooves;
organic boot seams; mask chart kept (huge angular lenses are shader
in game, baked here only for the harness) with vein/tendril detail
and neck tendrils.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/detail')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
ss, mix = G.ss, G.mix

# detail2 iterations (renders out/shots-suits/detail2-symbiote-iter<N>-*):
#  1: full rewrite vs rejected near-plain black: lifted iridescent base,
#     thick jointed wrapping spider, vein network + explicit tendril and
#     muscle-groove strand fields, wet roughness bands.
ITERS = {
    1: dict(base=1.00, vein_a=.20, vein_h=.55, crest=.17, groove=.60,
            tendril=.17, leg_w=1.00, body=1.00, irid=.55, relief=.38,
            rough_base=.13, lens=1.28, patch=(23, 34)),
    # 2: after viewing iter1: emblem was grey/marble (creep + dome shade
    #    too strong) -> whiter; groove mask was ~24mm full-dark bars ->
    #    narrow core + lip; base slightly darker/less blue; spider body
    #    wider, legs more arched; mask detail boosted; hand patch
    #    shrunk; straight ab/quad/arm grooves curved/wavy.
    2: dict(base=.90, vein_a=.19, vein_h=.55, crest=.16, groove=.48,
            tendril=.16, leg_w=1.00, body=1.10, irid=.46, relief=.36,
            rough_base=.13, lens=1.28, patch=(19, 29)),
    # 3: after viewing iter2: base still too blue/purple -> desaturated
    #    toward black; emblem still marbled -> creep/dome softened;
    #    top leg pairs merged into a collar chevron -> L1 peak lowered,
    #    L2 dropped; grooves softened; ankle lace band calmed; mask
    #    cheek tendrils added, crown tendrils moved to the sides;
    #    back spider legs widened (back chart compresses them).
    3: dict(base=.92, vein_a=.19, vein_h=.55, crest=.18, groove=.42,
            tendril=.16, leg_w=1.00, body=1.10, irid=.42, relief=.36,
            rough_base=.13, lens=1.28, patch=(20, 31)),
    # 4: final polish after viewing iter3. Fixed vein_mul not scaling
    #    the core-vein highlight (mask/glove veins were weaker than
    #    intended); shin/boot vein boost (lower leg read darkest);
    #    roughness floor raised so wet veins sit ~.06-.07 vs .13 base
    #    instead of clipping at .05; chin tendril on the mask.
    4: dict(base=.92, vein_a=.20, vein_h=.55, crest=.18, groove=.44,
            tendril=.17, leg_w=1.00, body=1.10, irid=.42, relief=.36,
            rough_base=.13, lens=1.28, patch=(19, 30)),
}
P = ITERS[max(ITERS)]

DEEP   = np.array([.020, .026, .052], np.float32)  # groove / shadow black-blue
BASE   = np.array([.038, .046, .082], np.float32)  # lifted blue-black body
PURPLE = np.array([.066, .038, .105], np.float32)  # iridescent drift
TEAL   = np.array([.028, .072, .100], np.float32)  # wet teal drift
SHEEN  = np.array([.34, .44, .62], np.float32)     # vein / crest highlight
WHITE  = np.array([.96, .97, .99], np.float32)

# ------------------------------------------------------------------- noise
def _hash(ix, iy, seed):
    n = (ix * 374761393 + iy * 668265263 + seed * 974634211) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffff) / 65535.0

def vnoise(xs, ys, scale, seed=0, period_x=None):
    """Value noise; xs/ys mm, scale cells/mm. period_x mm => seamless wrap."""
    gx, gy = xs * scale, ys * scale
    if period_x:
        per = max(1, int(round(period_x * scale)))
        gx = gx * (per / (period_x * scale))
    else:
        per = None
    ix, iy = np.floor(gx).astype(np.int64), np.floor(gy).astype(np.int64)
    fx, fy = gx - ix, gy - iy
    ux, uy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    def h(dx, dy):
        jx = (ix + dx) % per if per else ix + dx
        return _hash(jx, iy + dy, seed)
    return (h(0, 0) * (1 - ux) * (1 - uy) + h(1, 0) * ux * (1 - uy)
            + h(0, 1) * (1 - ux) * uy + h(1, 1) * ux * uy).astype(np.float32)

def fbm(xs, ys, scale, seed=0, period_x=None, octaves=4):
    out, amp, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        out = out + amp * vnoise(xs, ys, scale * 2 ** o, seed + o * 17, period_x)
        tot += amp; amp *= .55
    return out / tot

def organic(xs, ys, period_x=None, seed=3, stretch=1.0):
    """Vein ridges (broad halo + bright core + fine) + tonal drift fields.
    stretch>1 elongates veins along y."""
    n = fbm(xs * stretch, ys / stretch, 1 / 105.0, seed, period_x)
    ridge = np.clip(1 - np.abs(2 * n - 1), 0, 1)
    vein_broad = ridge ** 3
    vein_core = ridge ** 9
    n2 = fbm(xs * stretch, ys / stretch, 1 / 38.0, seed + 40, period_x)
    vein2 = np.clip(1 - np.abs(2 * n2 - 1), 0, 1) ** 7     # fine veins
    mottle = fbm(xs, ys, 1 / 170.0, seed + 80, period_x)    # wet sheen clouds
    irid = fbm(xs, ys, 1 / 230.0, seed + 120, period_x)     # purple/teal drift
    stri = (np.sin(ys * .30 + n * 26.0) * .5 + .5).astype(np.float32)
    return vein_broad, vein_core, vein2, mottle, irid, stri

# ------------------------------------------------------------------- strands
# A strand field is the SDF (distance minus half-width, mm) of tapered
# polylines [(x, y, half_width), ...] in chart mm coordinates. Used for
# tendrils (raised glossy strands) and muscle grooves (sunken lines).
def _tapered_seg(px, py, a, b):
    ax, ay, aw = a; bx, by, bw = b
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy + 1e-9), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (aw + (bw - aw) * t)

def strand_sd(x1d, y1d, polylines, margin=26.0):
    """SDF over the grid x1d (cols) x y1d (rows); bbox-culled per segment."""
    sd = np.full((len(y1d), len(x1d)), 1e4, np.float32)
    for line in polylines:
        for a, b in zip(line, line[1:]):
            w = max(a[2], b[2]) + margin
            cols = np.where((x1d >= min(a[0], b[0]) - w)
                            & (x1d <= max(a[0], b[0]) + w))[0]
            rows = np.where((y1d >= min(a[1], b[1]) - w)
                            & (y1d <= max(a[1], b[1]) + w))[0]
            if not len(cols) or not len(rows):
                continue
            px = x1d[cols][None, :].repeat(len(rows), 0)
            py = y1d[rows][:, None].repeat(len(cols), 1)
            sub = sd[np.ix_(rows, cols)]
            sd[np.ix_(rows, cols)] = np.minimum(sub, _tapered_seg(px, py, a, b))
    return sd

def wavy(x, y, dx, dy, length, amp, w0, w1, phase=0.0, bend=0.0, n=16,
         freq=5.2):
    """Creeping tendril: wavy tapered strand from (x, y) along (dx, dy)."""
    d = np.hypot(dx, dy); dx, dy = dx / d, dy / d
    t = np.linspace(0, 1, n)
    off = np.sin(t * freq + phase) * amp * (.25 + .75 * t) + bend * t * t
    return [(float(x + dx * length * ti - dy * oi),
             float(y + dy * length * ti + dx * oi),
             float(w0 + (w1 - w0) * ti)) for ti, oi in zip(t, off)]

def arc(cx, cy, rx, ry, a0, a1, w0, w1=None, n=22):
    t = np.linspace(0, 1, n); ang = a0 + (a1 - a0) * t
    w1 = w0 if w1 is None else w1
    return [(float(cx + rx * np.cos(a)), float(cy + ry * np.sin(a)),
             float(w0 + (w1 - w0) * ti)) for a, ti in zip(ang, t)]

def line(x0, y0, x1, y1, w0, w1=None, n=10):
    w1 = w0 if w1 is None else w1
    t = np.linspace(0, 1, n)
    return [(float(x0 + (x1 - x0) * ti), float(y0 + (y1 - y0) * ti),
             float(w0 + (w1 - w0) * ti)) for ti in t]

def mirror(lines, cx):
    """Mirror polylines about x=cx (point order reversed, widths kept)."""
    return [[(2 * cx - x, y, w) for x, y, w in reversed(ln)] for ln in lines]

# ------------------------------------------------------------------- spider
# Huge wrapping spider, emblem space: qx=|arc offset| mm from emblem
# centre, py = y - CY. Upper three leg pairs end at qx=292 (torso side
# seam) at identical heights front and back, so tips meet at the seam;
# the lower pair sweeps long to the waist. Thick roots, arched joints.
CY = 1325.0
LEGS = [
    [(20, 74, 21), (86, 118, 15), (188, 122, 10), (292, 96, 5.0)],
    [(26, 30, 20), (122, 52, 14), (218, 40, 8.5), (292, 26, 4.6)],
    [(26, -12, 19), (124, -14, 13), (220, -42, 8.5), (292, -56, 4.6)],
    [(18, -48, 19), (92, -122, 13.5), (170, -214, 8), (236, -306, 4.0)],
]

def spider_sd(u, y, body=1.0, leg_w=1.0):
    qx, py = np.abs(u), y - CY
    # Abdomen: big, long, tapering to a point at the bottom.
    rx = 42.0 * body * (1 - .52 * ss(-34, -138, py)) * (1 - .30 * ss(48, 84, py))
    d = (np.hypot(u / np.maximum(rx, 4), (py + 30) / 112.0) - 1) * 26.0
    # Cephalothorax + head bump.
    d = np.minimum(d, (np.hypot(u / (27.0 * body), (py - 62) / 42.0) - 1) * 20.0)
    d = np.minimum(d, (np.hypot(u / 15.0, (py - 102) / 20.0) - 1) * 12.0)
    for leg in LEGS:
        pts = [(x, yy, w * P['leg_w'] * leg_w) for x, yy, w in leg]
        for a, b in zip(pts, pts[1:]):
            d = np.minimum(d, _tapered_seg(qx, py, a, b))
        for x, yy, w in pts[1:-1]:      # joint bulges
            d = np.minimum(d, np.hypot(qx - x, py - yy) - w * 1.18)
    return d

# ------------------------------------------------------------------- muscle
def gauss(u, y, cu, cy, su, sy):
    return np.exp(-(((u - cu) / su) ** 2 + ((y - cy) / sy) ** 2)).astype(np.float32)

def torso_muscle(b, y):
    uf = ((b + 290 + 581) % 1162) - 581     # offset from front centre
    ub = ((b - 291 + 581) % 1162) - 581     # offset from back centre
    h = np.zeros(b.shape, np.float32)
    for s in (1, -1):
        h += .62 * gauss(uf, y, s * 92, 1352, 76, 64)      # pecs
        h += .40 * gauss(uf, y, s * 54, 1222, 48, 36)      # upper abs
        h += .38 * gauss(uf, y, s * 52, 1150, 46, 34)      # mid abs
        h += .34 * gauss(uf, y, s * 50, 1082, 44, 32)      # lower abs
        h += .36 * gauss(uf, y, s * 146, 1160, 36, 100)    # obliques
        h += .42 * gauss(uf, y, s * 212, 1410, 56, 56)     # front delts/serratus
        h += .30 * gauss(uf, y, s * 70, 1448, 62, 30)      # upper chest/clavicle
        h += .56 * gauss(ub, y, s * 110, 1306, 82, 110)    # lats
        h += .46 * gauss(ub, y, s * 76, 1426, 70, 50)      # traps
        h += .34 * gauss(ub, y, s * 60, 1165, 42, 74)      # spinal erectors
        h += .38 * gauss(ub, y, s * 198, 1226, 50, 84)     # side lats
        h += .30 * gauss(uf, y, s * 120, 972, 66, 52)      # hip flexors
        h += .34 * gauss(ub, y, s * 104, 968, 72, 56)      # glutes
    h -= .34 * gauss(uf, y, 0, 1264, 10, 158)              # sternum/ab groove
    h -= .38 * gauss(ub, y, 0, 1276, 11, 178)              # spinal groove
    h -= .26 * gauss(uf, y, 0, 1286, 128, 11)              # pec/ab break
    h -= .22 * gauss(uf, y, 0, 1186, 100, 9)               # ab breaks
    h -= .22 * gauss(uf, y, 0, 1116, 96, 9)
    return h

def torso_lines():
    """(tendrils, grooves) in torso chart coords: front centre b=-290,
    back centre b=291, side seams b=0 and b=+-581 (wrap duplicates)."""
    tend, grov = [], []
    for cx, front in ((-290.0, True), (291.0, False)):
        # Tendrils creeping out from under the emblem, between the legs.
        for s in (1, -1):
            tend += [
                wavy(cx + s * 46, CY + 96, s * .8, .62, 215, 13, 7.5, 1.4, s),
                wavy(cx + s * 58, CY + 22, s * 1, -.12, 235, 15, 8, 1.4, 2 + s),
                wavy(cx + s * 52, CY - 66, s * .72, -.7, 250, 14, 7.5, 1.3, 4 + s),
                wavy(cx + s * 30, CY - 150, s * .38, -1, 235, 12, 6.5, 1.2, 1 + s),
                # Neck tendrils crawling down from the mask.
                wavy(cx + s * 34, 1524, s * .30, -1, 205, 11, 7, 1.3, 3 + s),
                wavy(cx + s * 96, 1524, s * .55, -1, 165, 10, 6, 1.2, 5 + s),
                # Waist tendrils crawling up.
                wavy(cx + s * 120, 836, s * -.25, 1, 190, 12, 6.5, 1.3, 2 * s),
            ]
        tend.append(wavy(cx, CY - 168, .06, -1, 215, 10, 6, 1.2, 1.7))
        if front:
            g = []
            for s in (1, -1):
                g += [arc(cx + s * 94, 1366, 88, 74, np.pi * 1.08, np.pi * 1.92, 5.5),
                      arc(cx + s * 86, 1462, 92, 30, np.pi * 1.15, np.pi * 1.85, 4.5),
                      line(cx + s * 152, 1252, cx + s * 98, 1032, 5.5, 4),      # oblique
                      line(cx + s * 196, 1326, cx + s * 168, 1252, 4.5),        # serratus
                      line(cx + s * 202, 1264, cx + s * 172, 1194, 4.5),
                      line(cx + s * 204, 1202, cx + s * 176, 1138, 4.5),
                      line(cx + s * 128, 1010, cx + s * 34, 902, 5, 3.5),       # hip V
                      arc(cx + s * 150, 1006, 96, 44, np.pi * 1.1, np.pi * 1.7, 5)]
            g += [line(cx, 1408, cx, 1006, 4.5),
                  arc(cx, 1304, 100, 19, np.pi * 1.1, np.pi * 1.9, 4.5),
                  arc(cx, 1204, 92, 18, np.pi * 1.1, np.pi * 1.9, 4.5),
                  arc(cx, 1134, 88, 18, np.pi * 1.1, np.pi * 1.9, 4.5),
                  arc(cx, 1066, 80, 17, np.pi * 1.1, np.pi * 1.9, 4)]
            grov += g
        else:
            g = []
            for s in (1, -1):
                g += [arc(cx + s * 118, 1320, 104, 150, np.pi * .62, np.pi * 1.38, 5.5),
                      line(cx + s * 16, 1468, cx + s * 158, 1378, 5),           # trap edge
                      line(cx + s * 46, 1300, cx + s * 46, 1060, 5),            # erector
                      line(cx + s * 172, 1236, cx + s * 112, 1046, 5, 4),       # lat sweep
                      arc(cx + s * 104, 1018, 88, 58, np.pi * 1.08, np.pi * 1.86, 5)]
            g += [line(cx, 1496, cx, 1010, 5.5),
                  arc(cx, 1052, 52, 30, np.pi * 1.15, np.pi * 1.85, 4.5)]
            grov += g
    for sx in (0.0, 581.0, -581.0):     # side-seam tendrils (wrap-safe)
        tend += [wavy(sx + 8, 1460, .12, -1, 330, 12, 6.5, 1.3, sx),
                 wavy(sx - 14, 900, -.1, 1, 300, 12, 6, 1.3, 2 + sx)]
        grov.append(line(sx, 1240, sx, 1010, 5))
    return tend, grov

# ------------------------------------------------------------------- paint
def paint():
    img = np.zeros((1024, 1024, 3), np.float32)
    height = np.zeros((1024, 1024), np.float32)
    rough = np.full((1024, 1024), P['rough_base'], np.float32)
    charts = [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
              (512, 400, 512, 400), (0, 800, 512, 224), (512, 800, 256, 224),
              (768, 800, 256, 224)]

    def put(rect, col, hgt, rgh):
        x, y, w, h = rect
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
        ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
        return xs, ys

    def skin(xs, ys, muscle, tend_sd=None, grov_sd=None, period_x=None,
             seed=3, stretch=1.0, vein_mul=1.0, rough_base=None, tint=0.0):
        """Glossy organic black: iridescent base, vein network, tendril
        strands, muscle crest/groove shading, wet roughness bands."""
        vb, vc, v2, mottle, irid, stri = organic(xs, ys, period_x, seed, stretch)
        vein = np.clip(vc + .55 * v2, 0, 1) * vein_mul
        # Iridescent base: blue-black drifting purple / teal, never flat.
        col = np.broadcast_to(BASE * P['base'], xs.shape + (3,)).copy()
        col = mix(col, PURPLE[None, None, :] * P['base'],
                  ss(.38, .78, irid) * P['irid'])
        col = mix(col, TEAL[None, None, :] * P['base'],
                  ss(.62, .30, irid) * .45 * P['irid'])
        col *= (.72 + .62 * mottle)[..., None]              # wet sheen clouds
        if tint:
            col *= np.array([1 - tint, 1, 1 + tint], np.float32)[None, None, :]
        # Muscle relief shading baked in: crests lit, slopes shaded.
        gy, gx = np.gradient(muscle)
        relief = np.clip(-gx * .55 - gy * .85, -.6, .6)
        crest = ss(.10, .62, muscle)
        col += SHEEN[None, None, :] * (crest * P['crest']
               + relief * P['relief'] * .30)[..., None]
        col *= (1 - ss(-.05, -.42, muscle) * .42)[..., None]   # sunken areas
        # Veins: dark halo, blue-grey core highlight.
        col *= (1 - (vb - vc) * .30 * vein_mul)[..., None]
        col += SHEEN[None, None, :] * (vc * P['vein_a'] * vein_mul + v2 * .07 * vein_mul
               + vb * .035 * vein_mul)[..., None]
        col += np.array([.10, .12, .18], np.float32) * ((stri - .5) * .05)[..., None]
        hgt = muscle + (vc * P['vein_h'] + vb * .16 + v2 * .22) * vein_mul \
            + (mottle - .5) * .12 + (stri - .5) * .05
        rb = P['rough_base'] if rough_base is None else rough_base
        wet = ss(.55, .85, mottle)                          # wet sheen bands
        rgh = rb - .035 * wet - .04 * vein + .09 * ss(.1, -.35, muscle) \
            + .05 * (irid - .5)
        if grov_sd is not None:
            groove = ss(3.0, -2.0, grov_sd)
            lip = ss(11, 4, grov_sd) * ss(-.5, 4, grov_sd)  # lit lip beside groove
            col *= (1 - groove * P['groove'])[..., None]
            col += SHEEN[None, None, :] * (lip * .10)[..., None]
            hgt -= groove * .85
            rgh = rgh + groove * .10 - lip * .03
        if tend_sd is not None:
            core = ss(1.5, -5, tend_sd)                     # strand centre
            edge = ss(11, 2.5, tend_sd) * ss(-1.5, 2.5, tend_sd)
            col *= (1 - edge * .48)[..., None]              # contact shadow
            col = mix(col, SHEEN[None, None, :] * .42, core * P['tendril'] * 2.2)
            col += SHEEN[None, None, :] * (core * P['tendril'])[..., None]
            hgt += core * .75 + ss(3, -3, tend_sd) * .35
            rgh = rgh - core * .055 + edge * .04            # strands wettest
        return (np.clip(col, 0, 1), hgt.astype(np.float32),
                np.clip(rgh, .06, .45).astype(np.float32))

    # ---- torso
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    muscle = torso_muscle(b, y)
    tend, grov = torso_lines()
    col, hgt, rgh = skin(b, y, muscle, strand_sd(b[0], y[:, 0], tend),
                         strand_sd(b[0], y[:, 0], grov),
                         period_x=1162, seed=3, stretch=1.25)
    uf = ((b + 290 + 581) % 1162) - 581
    ub = ((b - 291 + 581) % 1162) - 581
    rim = ss(205, 282, np.abs(uf)) * ss(338, 294, np.abs(uf))   # side wet streak
    col += SHEEN[None, None, :] * (rim * .10)[..., None]
    rgh = np.clip(rgh - rim * .045, .05, .45)
    # Huge wrapping spiders, front + back (tips meet at the side seams).
    sd = np.minimum(spider_sd(uf, y, P['body']),
                    spider_sd(ub, y, P['body'] * 1.05, leg_w=1.10))
    shadow = ss(30, 7, sd) * ss(-3, 5, sd)                  # contact shadow
    col *= 1 - shadow[..., None] * .58
    col += SHEEN[None, None, :] * (ss(13, 4, sd) * ss(-2, 3, sd) * .16)[..., None]
    a = ss(1.7, -1.7, sd)
    gy, gx = np.gradient(sd)
    dome_shade = np.clip(.88 + .12 * ss(0, -26, sd)
                         + np.clip(-gx * .22 - gy * .32, -.13, .13), .62, 1.04)
    emblem_col = WHITE[None, None, :] * dome_shade[..., None]
    emblem_col *= np.array([.94, .97, 1.05], np.float32)[None, None, :]
    # Black symbiote creep-veins crawling over the white near its edges.
    _, _, creep, _, _, _ = organic(b, y, 1162, seed=97, stretch=1.1)
    emblem_col *= (1 - creep * ss(-22, -3, sd) * .15)[..., None]
    col = mix(col, emblem_col, a)
    hgt += a * (.38 + .95 * np.sqrt(np.clip(-sd / 34.0, 0, 1)))   # domed relief
    rgh = rgh * (1 - a) + .30 * a                           # matte white vs wet black
    put((0, 0, 1024, 400), col, hgt, rgh)
    emblem_stats = dict(sd_min=float(sd.min()), white_frac=float((a > .5).mean()))

    # ---- legs (lx: 0 front centre, +-195 back seam; ly 980 hip -> 120 ankle)
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62.0
        muscle = (.58 * gauss(lx, ly, 0, 812, 58, 132)      # quad
                  + .46 * gauss(lx, ly, -34, 660, 40, 82)   # vastus lateralis
                  + .42 * gauss(lx, ly, 36, 648, 38, 76)    # vastus medialis
                  + .50 * gauss(np.abs(lx), ly, 195, 796, 44, 122)   # hamstring
                  + .56 * gauss(np.abs(lx), ly, 195, 336, 42, 98)    # calf
                  + .34 * gauss(lx, ly, 0, 306, 44, 92)              # shin
                  + .30 * gauss(lx, ly, 0, 540, 52, 44)              # knee
                  - .30 * gauss(lx, ly, 0, 512, 64, 15)              # knee break
                  - .24 * gauss(np.abs(lx), ly, 195, 476, 48, 14))   # calf top break
        tend, grov = [], []
        for s in (1, -1):
            tend += [wavy(s * 26, 984, s * .22, -1, 300, 12, 7, 1.3, s + side_i),
                     wavy(s * 92, 984, s * .30, -1, 240, 11, 6, 1.2, 3 + s),
                     wavy(s * 44, 124, s * -.18, 1, 260, 6, 5.5, 1.3, 2 + s),
                     wavy(s * 130, 124, s * -.3, 1, 210, 6, 5, 1.2, 4 + s)]
            grov += [wavy(s * 44, 930, s * -.02, -1, 330, 5, 5, 3.5, s),  # quad split
                     wavy(s * 96, 900, s * -.06, -1, 320, 5, 4.5, 3.5, 2 + s),  # IT band
                     line(s * 150, 880, s * 138, 560, 5, 4),          # hamstring edge
                     arc(s * 52, 548, 54, 40, np.pi * 1.1, np.pi * 1.9, 5)]
        for sx in (195.0, -195.0):                          # calf split (wrap)
            grov.append(line(sx, 452, sx, 196, 5.5, 4))
            tend.append(wavy(sx - 22, 124, -.08, 1, 240, 6, 5, 1.2, sx))
        grov += [line(0, 920, 0, 620, 5), line(0, 470, 0, 190, 4.5),
                 arc(0, 512, 96, 26, np.pi * 1.12, np.pi * 1.88, 5.5),
                 arc(0, 186, 92, 30, np.pi * 1.15, np.pi * 1.85, 4)]
        col, hgt, rgh = skin(lx, ly, muscle, strand_sd(lx[0], ly[:, 0], tend),
                             strand_sd(lx[0], ly[:, 0], grov),
                             period_x=2 * np.pi * 62, seed=11 + side_i * 7,
                             stretch=1.5, vein_mul=1.15)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---- arms (ax along arm shoulder->wrist, ay around: 0 front, +-150 back)
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    ay = az * 48.0
    muscle = (.62 * gauss(ax, ay, 218, 58, 64, 58)          # deltoid
              + .48 * gauss(ax, ay, 334, 6, 88, 44)         # biceps
              + .52 * gauss(ax, np.abs(ay), 334, 150, 92, 42)    # triceps
              + .40 * gauss(ax, ay, 484, 18, 72, 46)        # forearm flexors
              + .36 * gauss(ax, np.abs(ay), 484, 140, 72, 44)
              + .30 * gauss(ax, ay, 560, 30, 46, 40)        # wrist
              - .24 * gauss(ax, ay, 428, 0, 15, 62))        # elbow break
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(648, s * 30, -1, s * .16, 215, 12, 7, 1.3, s),   # wrist creep
                 wavy(648, s * 96, -1, s * -.1, 180, 11, 6, 1.2, 3 + s),
                 wavy(150, s * 44, 1, s * .2, 230, 12, 6.5, 1.3, 2 + s),  # shoulder creep
                 wavy(330, s * 148, 1, s * -.06, 260, 11, 6, 1.2, 4 + s)]
        grov += [wavy(196, s * 58, 1, s * -.02, 364, 5, 4.5, 3.5, s),  # bicep/tricep
                 wavy(430, s * 34, 1, s * -.04, 166, 4, 4, 3, 2 + s),  # forearm split
                 arc(282, s * 20, 30, 118, -np.pi * .42, np.pi * .42, 5)]
    grov += [arc(428, 0, 16, 120, -np.pi * .5, np.pi * .5, 5),
             line(210, 0, 420, 0, 4.5), line(452, 0, 600, 0, 4)]
    col, hgt, rgh = skin(ax, ay, muscle, strand_sd(ax[0], ay[:, 0], tend),
                         strand_sd(ax[0], ay[:, 0], grov),
                         seed=23, stretch=.75)
    ring = ss(10, 3.5, np.abs(ax - 606))                    # organic wrist ring
    col += SHEEN[None, None, :] * (ring * .07)[..., None]
    hgt += ring * .4; rgh = np.clip(rgh - ring * .04, .05, .45)
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---- boot foot (bx across, bz along foot)
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    muscle = (.36 * gauss(bx, bz, 0, 66, 132, 72)
              + .26 * gauss(bx, bz, 0, -40, 120, 60)
              - .26 * gauss(bx, bz, 0, -128, 142, 42))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 60, 178, s * .25, -1, 210, 11, 6.5, 1.3, s),
                 wavy(s * 150, 178, s * -.2, -1, 170, 10, 5.5, 1.2, 3 + s)]
        grov += [arc(s * 84, -96, 92, 62, np.pi * .08, np.pi * .92, 5.5),
                 line(s * 168, 150, s * 150, -130, 5, 4)]   # side seam
    grov += [arc(0, -118, 150, 52, np.pi * 1.08, np.pi * 1.92, 6),   # toe seam
             arc(0, 96, 168, 58, np.pi * 1.1, np.pi * 1.9, 5.5),    # ankle seam
             line(-196, -158, 196, -158, 6),                          # sole edge
             line(0, 150, 0, -60, 4.5)]
    col, hgt, rgh = skin(bx, bz, muscle, strand_sd(bx[0], bz[:, 0], tend),
                         strand_sd(bx[0], bz[:, 0], grov),
                         seed=31, stretch=1.2, vein_mul=1.2,
                         rough_base=P['rough_base'] + .04)
    sole = ss(-146, -162, bz)
    col = mix(col, np.array([.10, .11, .15], np.float32)[None, None, :], sole * .8)
    hgt -= sole * .5; rgh = rgh * (1 - sole) + .38 * sole
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---- gloves + white hand patch with finger grooves
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    muscle = (.34 * gauss(gx, gy, 542, 988, 56, 72)
              - .26 * gauss(gx, gy, 564, 982, 8, 96)        # knuckle groove
              - .20 * gauss(gx, gy, 600, 982, 7, 92))
    tend = [wavy(452, 1052, 1, -.2, 150, 9, 6, 1.2, 1),
            wavy(452, 918, 1, .18, 150, 9, 6, 1.2, 3),
            wavy(640, 1086, -.7, -.7, 120, 8, 5, 1.1, 2)]
    grov = [line(566, 1078, 566, 892, 5), line(602, 1072, 602, 898, 5),
            line(492, 1088, 492, 884, 4.5),
            arc(530, 1058, 62, 34, np.pi * 1.1, np.pi * 1.9, 5)]
    col, hgt, rgh = skin(gx, gy, muscle, strand_sd(gx[0], gy[:, 0], tend),
                         strand_sd(gx[0], gy[:, 0], grov),
                         seed=41, stretch=1.1, vein_mul=.8)
    pw, ph = P['patch']
    patch = ss(pw, pw - 7, np.abs(gx - 530)) * ss(ph, ph - 8, np.abs(gy - 984))
    patch_col = WHITE[None, None, :] * (.80 + .20 * ss(pw, 0, np.abs(gx - 530)))[..., None]
    col = mix(col, patch_col, patch)
    # Finger grooves cut across the patch + tendril creep over its edges.
    fingers = ss(4.5, 1.5, np.abs(gy - 984 - (gx - 530) * .18)) \
        + ss(4.5, 1.5, np.abs(gx - 548))
    col *= (1 - np.clip(fingers, 0, 1) * patch * .38)[..., None]
    _, _, creep, _, _, _ = organic(gx, gy, seed=61, stretch=1.1)
    col *= (1 - creep * patch * .20)[..., None]
    hgt += patch * .55 - np.clip(fingers, 0, 1) * patch * .4
    rgh = rgh * (1 - patch) + .30 * patch
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---- mask: glossy black, veins + neck tendrils, huge angular lenses
    # (lenses are shader in game; baked here so the harness reads right)
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    muscle = (.32 * gauss(plane_x, my, 0, 1666, 64, 32)     # brow
              + .26 * gauss(np.abs(plane_x), my, 60, 1590, 32, 44)  # cheeks
              + .24 * gauss(plane_x, my, 0, 1534, 36, 28)   # jaw/chin
              + .20 * gauss(plane_x, my, 0, 1718, 58, 34)   # crown
              - .22 * gauss(np.abs(plane_x), my, 38, 1628, 28, 36))  # eye sockets
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 52, 1484, s * .34, 1, 190, 9, 6.5, 1.2, s),   # neck creep
                 wavy(s * 118, 1484, s * .2, 1, 230, 10, 6, 1.2, 3 + s),
                 wavy(s * 196, 1500, s * -.12, 1, 210, 10, 5.5, 1.1, 5 + s),
                 wavy(s * 76, 1756, s * .3, -1, 140, 8, 5, 1.1, 2 + s),  # crown creep
                 wavy(s * 92, 1512, s * -.42, 1, 165, 8, 5.5, 1.1, 4 + s)]  # cheek creep
        tend.append(wavy(s * 18, 1486, s * .55, 1, 120, 7, 5, 1.1, 6 + s))  # chin creep
        grov += [arc(s * 44, 1678, 46, 26, np.pi * 1.08, np.pi * 1.9, 4.5),  # brow
                 line(s * 96, 1640, s * 74, 1548, 4.5, 3.5)]                  # cheek/jaw
    col, hgt, rgh = skin(mx, my, muscle, strand_sd(mx[0], my[:, 0], tend),
                         strand_sd(mx[0], my[:, 0], grov),
                         period_x=566, seed=53, stretch=1.3, vein_mul=1.6)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, P['lens'])
    a = ss(1.5, -1.5, sd) * ss(152, 122, np.abs(mx))        # face only, no wrap
    col *= (1 - ss(12, 3, sd) * ss(-2, 3, sd) * .6)[..., None]   # lens rim shadow
    lens_col = WHITE[None, None, :] * (.84 + .16 * ss(0, -20, sd))[..., None]
    col = mix(col, lens_col, a)
    hgt += a * (.32 + .6 * np.sqrt(np.clip(-sd / 18.0, 0, 1)))
    rgh = rgh * (1 - a) + .20 * a
    put((768, 800, 256, 224), col, hgt, rgh)

    return np.clip(img, 0, 1), height, rough, charts, emblem_stats

def normal_map(height, rough, charts, strength=2.6):
    normal = np.zeros((1024, 1024, 4), np.float32); normal[..., 2] = 1
    for x, y, w, h in charts:
        tile = height[y:y + h, x:x + w]
        lo, hi = np.percentile(tile, 1), np.percentile(tile, 99)
        norm = np.clip((tile - lo) / max(hi - lo, 1e-6), 0, 1)
        blurred = np.asarray(Image.fromarray((norm * 255).astype(np.uint8))
                             .filter(ImageFilter.GaussianBlur(.8)), np.float32) / 255
        gy, gx = np.gradient(blurred)
        n = np.dstack([-gx * strength, gy * strength, np.ones_like(gx)]).astype(np.float32)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal[y:y + h, x:x + w, :3] = n * .5 + .5
    normal[..., 3] = rough
    return normal

def save(arr, path):
    Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(path)
    return os.path.getsize(path)

def render(geom, atlas, tag):
    paths = G.render_views(geom, atlas, tag,
                           views=('front', 'back', 'neck', 'chest', 'side'))
    # Replace harness oval lens preview with the angular symbiote lens.
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{tag}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, P['lens'])
        head = (np.abs(mx) < 95) & (my > 1540) & (my < 1720)
        img[head & (sd < 2.5) & (sd >= -.5)] = [.03, .035, .05]
        img[head & (sd < -.5)] = [.96, .97, .99]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    global P
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--tag', default='detail2-symbiote-iter%d' % max(ITERS))
    ap.add_argument('--iter', type=int, default=max(ITERS), choices=sorted(ITERS))
    ap.add_argument('--atlas', action='store_true',
                    help='also write prototype maps to out/methods/detail/')
    args = ap.parse_args()
    P = ITERS[args.iter]
    atlas, height, rough, charts, stats = paint()
    if args.atlas:
        os.makedirs(OUT, exist_ok=True)
        normal = normal_map(height, rough, charts)
        hnorm = (height - height.min()) / max(np.ptp(height), 1e-6)
        for name, arr in [('symbiote-albedo', atlas), ('symbiote-height', hnorm),
                          ('symbiote-rough', rough), ('symbiote-normal', normal)]:
            print(name, save(arr, os.path.join(OUT, name + '.png')))
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for p in render(geom, atlas, args.tag):
        print('render', p)
    flat = atlas.reshape(-1, 3)
    print('iter', args.iter, 'emblem', {k: round(v, 4) for k, v in stats.items()},
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough mean/min/max', round(float(rough.mean()), 3),
          round(float(rough.min()), 3), round(float(rough.max()), 3),
          'albedo mean', flat.mean(0).round(4),
          'median', np.median(flat, 0).round(4))

if __name__ == '__main__':
    main()

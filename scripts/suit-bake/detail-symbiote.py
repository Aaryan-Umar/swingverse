#!/usr/bin/env python3
"""Symbiote suit detail prototype (atlas + height + roughness).

  python3 out/methods/detail/symbiote.py [--tag detail-symbiote] [--iter 1|2]

Prototype only: writes out/methods/detail/symbiote-{albedo,height,rough,
normal}.png (1024 chart layout, same as method-q-suits.py, normal alpha =
roughness) and harness renders out/shots-suits/<tag>-{front,back,neck,
chest,side}.png on Q geometry. No src/ edits, no shared files touched.

Design (researched, no copyrighted textures copied; all procedural):
pitch-black glossy organic suit, NO webbing, huge white spider front and
back whose upper three leg pairs wrap around the torso sides and meet
the opposite emblem (classic Secret Wars / Classic Black Suit), long
lower legs sweeping to the waist, huge white angular lenses, white
square hand patches, subtle muscle/vein relief under a wet sheen.
Sources: marvels-spider-man.fandom.com/wiki/Classic_Black_Suit (pitch
black, no webbing, huge white eyes, giant insignias wrapping torso,
glossy blue-tinted fabric, white hand squares); GameRant Spider-Man 2 /
Midnight Suns comparison (glossy ribbed tissue-like texture, legs wrap
sides and connect front/back insignias).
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

# iter1: first pass. iter2: tuned after viewing iter1 renders (see report).
ITERS = {
    1: dict(sheen=.055, vein_h=.34, vein_a=.030, muscle_h=1.0,
            rough_base=.15, leg_w=1.0, lens=1.28, crest=.10,
            vein_pow=9, stri=.10, patch=(30, 42), body_rx=24.0, legs=0),
    # iter2 (after viewing iter1): legs re-posed with arched joints and
    # wider tip spread (iter1 read as straight ribcage bars), wider body,
    # stronger crest/vein sheen (iter1 near-flat black), wider veins,
    # striation halved (banding), lens confined to face (iter1 baked lens
    # wrapped to back of head), hand patch shrunk (iter1 smeared fingers).
    2: dict(sheen=.09, vein_h=.46, vein_a=.075, muscle_h=1.15,
            rough_base=.13, leg_w=1.0, lens=1.28, crest=.24,
            vein_pow=6, stri=.045, patch=(17, 26), body_rx=30.0, legs=1),
}
P = ITERS[2]

BLACK = np.array([.016, .019, .032], np.float32)   # blue-tinted pitch black
SHEEN = np.array([.30, .38, .55], np.float32)      # wet blue-grey sheen
WHITE = np.array([.96, .97, .99], np.float32)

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
    """Vein ridges + mottling. stretch>1 elongates veins along y."""
    n = fbm(xs * stretch, ys / stretch, 1 / 95.0, seed, period_x)
    vein = np.clip(1 - np.abs(2 * n - 1), 0, 1) ** P['vein_pow']          # main veins
    n2 = fbm(xs * stretch, ys / stretch, 1 / 34.0, seed + 40, period_x)
    vein2 = np.clip(1 - np.abs(2 * n2 - 1), 0, 1) ** 14       # fine veins
    mottle = fbm(xs, ys, 1 / 160.0, seed + 80, period_x)       # sheen clouds
    stri = np.sin(ys * .34 + n * 22.0) * .5 + .5              # fibre striation
    return vein, vein2, mottle, stri.astype(np.float32)

# ------------------------------------------------------------------- spider
# Legs in emblem space (qx=|arc offset| mm, y offset from cy=1325, half-width).
# Upper three pairs reach qx=292 = torso side seam, where front and back
# emblem tips meet at the same heights; lower pair sweeps to the waist.
LEG_SETS = [
    [[(16, 62, 17), (105, 112, 13), (205, 108, 8), (292, 72, 3.5)],
     [(18, 38, 16), (130, 58, 11), (230, 44, 7), (292, 28, 3.0)],
     [(18, 8, 15), (140, -2, 10), (240, -18, 6), (292, -34, 3.0)],
     [(15, -28, 15), (95, -88, 11), (175, -168, 7), (245, -245, 3.5)]],
    [[(18, 58, 15), (82, 100, 11), (172, 114, 7), (292, 84, 3.0)],
     [(20, 34, 14), (112, 54, 10), (212, 50, 6), (292, 34, 2.8)],
     [(20, 4, 13), (118, -16, 9), (222, -36, 5.5), (292, -48, 2.8)],
     [(16, -30, 14), (88, -94, 10), (166, -174, 6.5), (238, -248, 3.0)]],
]
CY = 1325.0

def _tapered_seg(px, py, a, b):
    ax, ay, aw = a; bx, by, bw = b
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (aw + (bw - aw) * t) * P['leg_w']

def spider_sd(u, y, body_rx=24.0):
    """SDF of the huge wrapping spider. u = signed arc offset from emblem
    centre (mm, wrapped to +-581), y = absolute torso y (mm)."""
    qx, py = np.abs(u), y - CY
    # Abdomen: long, tapering to a point at the bottom.
    rx = body_rx * (1 - .48 * ss(-30, -118, py)) * (1 - .25 * ss(45, 78, py))
    d = (np.hypot(u / np.maximum(rx, 4), (py + 26) / 94.0) - 1) * 22.0
    # Cephalothorax.
    d = np.minimum(d, (np.hypot(u / (19.0 + (body_rx - 24) * .7), (py - 56) / 36.0) - 1) * 18.0)
    for leg in LEG_SETS[P['legs']]:
        for a, b in zip(leg, leg[1:]):
            d = np.minimum(d, _tapered_seg(qx, py, a, b))
    return d

# ------------------------------------------------------------------- muscle
def gauss(u, y, cu, cy, su, sy):
    return np.exp(-(((u - cu) / su) ** 2 + ((y - cy) / sy) ** 2)).astype(np.float32)

def torso_muscle(b, y):
    """Muscle relief height over the whole torso chart (front+back+sides)."""
    uf = ((b + 290 + 581) % 1162) - 581     # offset from front centre
    ub = ((b - 291 + 581) % 1162) - 581     # offset from back centre
    h = np.zeros(b.shape, np.float32)
    for s in (1, -1):
        h += .55 * gauss(uf, y, s * 88, 1348, 72, 62)      # pecs
        h += .34 * gauss(uf, y, s * 52, 1218, 46, 34)      # upper abs
        h += .32 * gauss(uf, y, s * 50, 1146, 44, 32)      # mid abs
        h += .28 * gauss(uf, y, s * 48, 1078, 42, 30)      # lower abs
        h += .30 * gauss(uf, y, s * 138, 1160, 34, 95)     # obliques
        h += .38 * gauss(uf, y, s * 205, 1405, 55, 55)     # front delts/serratus
        h += .50 * gauss(ub, y, s * 105, 1310, 78, 105)    # lats
        h += .40 * gauss(ub, y, s * 72, 1422, 66, 48)      # traps
        h += .30 * gauss(ub, y, s * 58, 1165, 40, 70)      # spinal erectors
        h += .34 * gauss(ub, y, s * 190, 1230, 48, 80)     # side lats
    h -= .30 * gauss(uf, y, 0, 1270, 9, 150)               # sternum/ab groove
    h -= .34 * gauss(ub, y, 0, 1280, 10, 170)              # spinal groove
    h -= .22 * gauss(uf, y, 0, 1282, 120, 10)              # pec/ab break
    h -= .18 * gauss(uf, y, 0, 1182, 95, 8)                # ab breaks
    h -= .18 * gauss(uf, y, 0, 1112, 90, 8)
    return h * P['muscle_h']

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

    def skin(xs, ys, muscle, period_x=None, seed=3, stretch=1.0,
             vein_mul=1.0, rough_base=None):
        """Glossy organic black: albedo sheen + height + roughness."""
        vein, vein2, mottle, stri = organic(xs, ys, period_x, seed, stretch)
        hgt = muscle + (vein * P['vein_h'] + vein2 * .16) * vein_mul \
            + (stri - .5) * .07 + (mottle - .5) * .10
        crest = ss(.05, .55, muscle)                       # muscle crests catch light
        col = np.broadcast_to(BLACK, xs.shape + (3,)).copy()
        col *= (.78 + .5 * mottle)[..., None]              # sheen clouds
        col += SHEEN[None, None, :] * (crest * P['crest']
               + vein * P['vein_a'] * vein_mul + vein2 * .018)[..., None]
        col += np.array([.05, .06, .09], np.float32) * ((stri - .5) * P['stri'])[..., None]
        rb = P['rough_base'] if rough_base is None else rough_base
        rgh = rb + .13 * ss(.25, -.15, muscle) \
            - .055 * vein * vein_mul - .03 * vein2 \
            + .07 * (mottle - .5) + .035 * (stri - .5)
        return col, hgt.astype(np.float32), np.clip(rgh, .05, .6).astype(np.float32)

    # ---- torso
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    muscle = torso_muscle(b, y)
    col, hgt, rgh = skin(b, y, muscle, period_x=1162, seed=3, stretch=1.25)
    # Side rim sheen: vertical wet streak where torso turns away.
    uf = ((b + 290 + 581) % 1162) - 581
    rim = ss(215, 285, np.abs(uf)) * ss(330, 292, np.abs(uf))
    col += SHEEN[None, None, :] * (rim * P['sheen'])[..., None]
    rgh = np.clip(rgh - rim * .04, .05, .6)
    # Huge wrapping spiders, front + back (periodic in b: tips meet at sides).
    ub = ((b - 291 + 581) % 1162) - 581
    sd = np.minimum(spider_sd(uf, y, P['body_rx']), spider_sd(ub, y, P['body_rx'] + 2))
    ao_ring = ss(16, 3, sd) * ss(-2, 4, sd)                # contact shadow
    col *= 1 - ao_ring[..., None] * .55
    a = ss(1.6, -1.6, sd)
    emblem_col = WHITE[None, None, :] * (.90 + .10 * ss(0, -26, sd))[..., None]
    col = mix(col, emblem_col, a)
    hgt += a * (.30 + .62 * np.sqrt(np.clip(-sd / 20.0, 0, 1)))   # domed relief
    rgh = rgh * (1 - a) + .34 * a                          # matte white vs wet black
    put((0, 0, 1024, 400), col, hgt, rgh)
    emblem_stats = dict(sd_min=float(sd.min()),
                        white_frac=float((a > .5).mean()))

    # ---- legs
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        lx = ang * 62.0
        muscle = (.5 * gauss(lx, ly, 0, 800, 55, 130)      # quad
                  + .42 * gauss(lx, ly, 0, 655, 48, 80)
                  + .45 * gauss(np.abs(lx), ly, 195, 790, 42, 120)   # hamstring (back seam)
                  + .5 * gauss(np.abs(lx), ly, 195, 330, 40, 95)     # calf
                  + .3 * gauss(lx, ly, 0, 300, 42, 90)              # shin
                  - .25 * gauss(lx, ly, 0, 512, 60, 16)             # knee break
                  - .2 * gauss(np.abs(lx), ly, 195, 470, 45, 14)) * P['muscle_h']
        col, hgt, rgh = skin(lx, ly, muscle, period_x=2 * np.pi * 62,
                             seed=11 + side_i, stretch=1.5)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---- arms (ax along arm, az around: 0 front, +pi/2 top, +-pi back)
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    ay = az * 48.0
    muscle = (.55 * gauss(ax, ay, 215, 62, 62, 55)         # deltoid
              + .42 * gauss(ax, ay, 330, 8, 85, 42)        # biceps
              + .46 * gauss(ax, np.abs(ay), 330, 150, 90, 40)   # triceps
              + .34 * gauss(ax, ay, 480, 20, 70, 45)       # forearm flexors
              + .30 * gauss(ax, np.abs(ay), 480, 140, 70, 42)
              - .2 * gauss(ax, ay, 425, 0, 14, 60)) * P['muscle_h']  # elbow break
    col, hgt, rgh = skin(ax, ay, muscle, period_x=None, seed=23, stretch=.7)
    # Organic: no web-shooter hardware, just a faint raised wrist ring.
    ring = ss(9, 3, np.abs(ax - 512))
    col += SHEEN[None, None, :] * (ring * .03)[..., None]
    hgt += ring * .22; rgh = np.clip(rgh - ring * .03, .05, .6)
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---- boot foot
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    muscle = (.3 * gauss(bx, bz, 0, 60, 130, 70)
              - .2 * gauss(bx, bz, 0, -120, 140, 40)) * P['muscle_h']
    col, hgt, rgh = skin(bx, bz, muscle, seed=31, stretch=1.2,
                         rough_base=P['rough_base'] + .05)
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---- gloves + white square hand patch (classic symbiote)
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    muscle = (.3 * gauss(gx, gy, 540, 985, 55, 70)
              - .22 * gauss(gx, gy, 562, 980, 7, 95)       # knuckle groove
              - .16 * gauss(gx, gy, 598, 980, 6, 90)) * P['muscle_h']
    col, hgt, rgh = skin(gx, gy, muscle, seed=41, stretch=1.1, vein_mul=.7)
    pw, ph = P['patch']
    patch = ss(pw, pw - 6, np.abs(gx - 530)) * ss(ph, ph - 7, np.abs(gy - 982))
    col = mix(col, WHITE[None, None, :] * .94, patch)
    hgt += patch * .35; rgh = rgh * (1 - patch) + .32 * patch
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---- mask: glossy black, faint veins, huge angular white lenses
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    muscle = (.28 * gauss(plane_x, my, 0, 1662, 62, 30)    # brow
              + .22 * gauss(np.abs(plane_x), my, 58, 1588, 30, 42)  # cheeks
              + .2 * gauss(plane_x, my, 0, 1532, 34, 26)   # jaw/chin
              - .18 * gauss(np.abs(plane_x), my, 37, 1628, 26, 34)) * P['muscle_h']
    col, hgt, rgh = skin(plane_x, my, muscle, seed=53, stretch=1.3, vein_mul=.55)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, P['lens'])
    a = ss(1.4, -1.4, sd) * ss(150, 120, np.abs(mx))  # face only, no wrap
    lens_col = WHITE[None, None, :] * (.88 + .12 * ss(0, -18, sd))[..., None]
    col = mix(col, lens_col, a)
    hgt += a * (.25 + .45 * np.sqrt(np.clip(-sd / 16.0, 0, 1)))
    rgh = rgh * (1 - a) + .22 * a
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
    ap.add_argument('--tag', default='detail-symbiote')
    ap.add_argument('--iter', type=int, default=2, choices=sorted(ITERS))
    args = ap.parse_args()
    P = ITERS[args.iter]
    os.makedirs(OUT, exist_ok=True)
    atlas, height, rough, charts, stats = paint()
    normal = normal_map(height, rough, charts)
    hnorm = (height - height.min()) / max(np.ptp(height), 1e-6)
    files = {}
    for name, arr in [('symbiote-albedo', atlas), ('symbiote-height', hnorm),
                      ('symbiote-rough', rough), ('symbiote-normal', normal)]:
        files[name + '.png'] = save(arr, os.path.join(OUT, name + '.png'))
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    for p in render(geom, atlas, args.tag):
        print('render', p)
    print('iter', args.iter, 'files', files)
    print('emblem', {k: round(v, 4) for k, v in stats.items()},
          'height range', round(float(height.min()), 3), round(float(height.max()), 3),
          'rough mean/min/max', round(float(rough.mean()), 3),
          round(float(rough.min()), 3), round(float(rough.max()), 3),
          'albedo mean', atlas.reshape(-1, 3).mean(0).round(4))

if __name__ == '__main__':
    main()

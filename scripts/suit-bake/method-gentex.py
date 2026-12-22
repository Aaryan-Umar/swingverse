#!/usr/bin/env python3
"""Method track 4A "gentex": generated texture sheets mapped to shell UVs.

  python3 scripts/suit-bake/method-gentex.py [--variant iter1|iter2|iter3|final]
      [--people spidermiles,peter] [--render] [--mh-sheet]

Design source: Nathan's FFH references
(~/workspace/user/media_library/image/image-8c26748f.jpeg front view and
image.jpeg turnaround; measured, never copied into the build).

What is different from methods a-d: the cloth itself is *generated artwork*.
Two high-res texture sheets were synthesized with the image tool from the
reference design -- a crimson web-grid cloth and a charcoal ribbed cloth
(out/methods/gentex/gen-red-sheet.webp, gen-black-sheet.webp, 1024px) --
then made seamlessly tileable here (mirror-wrap sampling + seam crossfade
on the chart wrap edges), colour-normalised to the reference red/black,
and composed into a 2048px master atlas in the same anatomical chart
layout as ffh.py / layers.js ffhUV, so the result drops into the existing
suit-data format (encode-methods.py: <person>.npz Pts,N,tris,JI,JW,kind
+ atlas-albedo.png + atlas-normal.png, roughness in normal alpha).
Panel boundaries, belt, forearm band, boot tops and emblems are painted
from reference measurements over the generated cloth; height (web grooves
from the sheet luminance, seams, emblem relief) drives the normal map.

MakeHuman UV mapping: each shell vertex also gets a real MakeHuman UV
(nearest transferred MPFB2 base-body vertex, stored as extra `UV` array
in the npz -- encode-methods.py ignores extra keys), and with --mh-sheet
the atlas is re-baked into MakeHuman UV space
(out/methods/gentex/mhuv-sheet-<person>.png, 2048px) by rasterising UV
triangles and sampling the anatomical atlas per texel through the
interpolated bind position, then dilating texels across UV island edges
so seams do not bleed. That sheet is the portable deliverable if a
future loader carries a UV attribute; the chart atlas is what the
current shader samples.

Geometry is held constant with method B (out/methods/b/<person>.npz,
the anatomical shell) so this track isolates the texture method.
Nothing under src/ is edited; parent integrates.
"""
import argparse, importlib.util, json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/gentex')
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40
S = 2                      # master atlas scale (2048) over the 1024 layout
W = H = 1024 * S

VARIANTS = {
    # iter1: raw sheets, wide panel, big emblem (first render check)
    'iter1': dict(panel=1.10, emblem=0.40, sheet_contrast=1.00,
                  red_gain=1.00, black_gain=1.00, seam=0.35, ao=0.5),
    # iter2: panel narrowed to reference, emblem shrunk, sheet darkened
    'iter2': dict(panel=1.00, emblem=0.34, sheet_contrast=1.12,
                  red_gain=0.94, black_gain=1.06, seam=0.55, ao=0.8),
    # iter3: web grooves deepened, AO/seams up, black lifted a touch
    'iter3': dict(panel=0.97, emblem=0.32, sheet_contrast=1.22,
                  red_gain=0.92, black_gain=1.14, seam=0.75, ao=1.0),
    # final: iter3 with gentler contrast so webbing reads pale-on-red
    # like the reference instead of black-on-red
    'final': dict(panel=0.97, emblem=0.32, sheet_contrast=1.10,
                  red_gain=0.95, black_gain=1.12, seam=0.70, ao=0.9),
}

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def mix(a, b, t):
    return a + (b - a) * t[..., None]

def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)

def spider(bx, by, cx, cy, scale):
    """Spider emblem SDF in mm (thin long legs, reference chest emblem)."""
    px, py = (bx - cx) / scale, (by - cy) / scale
    qx = np.abs(px)
    d = np.minimum((np.hypot(px / 15, (py + 4) / 40) - 1) * 15,
                   (np.hypot(px / 11, (py - 46) / 15) - 1) * 11)
    for ax, ay, bx2, by2, w in [(10, 32, 50, 64, 5.4), (50, 64, 86, 56, 3.2),
                                (12, 18, 58, 38, 5.4), (58, 38, 88, 16, 3.2),
                                (12, 0, 60, -2, 5.4), (60, -2, 90, -30, 3.2),
                                (9, -22, 44, -54, 5.0), (44, -54, 68, -94, 3.0)]:
        d = np.minimum(d, seg_d(qx, py, ax, ay, bx2, by2) - w)
    return d * scale

def web_grid(u, v, spacing_u=36.0, spacing_v=39.0, curve=12.0):
    """Curved anatomical web grid coverage (decal webbing / overlay)."""
    uu = u + curve * np.sin(v / 210.0)
    du = np.abs((uu / spacing_u) % 1 - 0.5) * spacing_u
    vv = v + 9.0 * np.cos(u / 260.0)
    dv = np.abs((vv / spacing_v) % 1 - 0.5) * spacing_v
    return ss(1.6, 0.5, np.minimum(du, dv))

# ---------------------------------------------------------- generated sheets
class Sheet:
    """A generated texture sheet, mirror-tiled so sampling is seamless."""
    def __init__(self, path, target_mean, contrast, gain):
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        mean = img.reshape(-1, 3).mean(0)
        img = np.clip((img - mean) * contrast + np.array(target_mean), 0, 1) * gain
        self.img = np.clip(img, 0, 1)
        self.lum = self.img @ np.array([.299, .587, .114], np.float32)

    def sample(self, xs, ys, px_per_mm):
        """xs, ys: chart coords in mm. Mirror wrap = no tile seams."""
        h, w = self.img.shape[:2]
        u = np.mod(xs * px_per_mm, 2 * w); u = np.where(u > w, 2 * w - u, u)
        v = np.mod(ys * px_per_mm, 2 * h); v = np.where(v > h, 2 * h - v, v)
        iu = np.clip(u.astype(int), 0, w - 1); iv = np.clip(v.astype(int), 0, h - 1)
        return self.img[iv, iu], self.lum[iv, iu]

class GentexMaterial:
    """Red/black cloth from the generated sheets."""
    def __init__(self, var):
        self.red_sheet = Sheet(os.path.join(OUT, 'gen-red-sheet.webp'),
                               (.50, .035, .045), var['sheet_contrast'], var['red_gain'])
        self.black_sheet = Sheet(os.path.join(OUT, 'gen-black-sheet.webp'),
                                 (.045, .048, .062), var['sheet_contrast'], var['black_gain'])

    def red(self, xs, ys):
        # Sheet grid cell is ~36px; at 1.05px/mm cells land ~34mm, the
        # reference web spacing. Dark lines in the sheet = grooves.
        col, lum = self.red_sheet.sample(xs, ys, 1.05)
        groove = ss(0.30, 0.10, lum)
        col = mix(col, np.array([.78, .42, .40], np.float32), groove * 0.10)
        return col, 0.55 - groove * 0.38 + lum * 0.25

    def black(self, xs, ys, rot=False):
        # Ribs run across the limb: rotate sampling on the arm chart.
        col, lum = self.black_sheet.sample(ys if rot else xs, xs if rot else ys, 0.85)
        return col, 0.35 + lum * 1.6

# ------------------------------------------------------------------- painting
def wrap_x(col, hgt, rgh, n=16):
    """Crossfade chart left/right edges (torso side, leg/mask back seam)."""
    for arr in (col, hgt, rgh):
        left, right = arr[:, :n].copy(), arr[:, -n:].copy()
        t = np.linspace(0, 1, n, dtype=np.float32)
        tt = t[None, :, None] if arr.ndim == 3 else t[None, :]
        arr[:, :n] = left * (1 - tt * .5) + right[:, ::-1] * (tt * .5)
        arr[:, -n:] = right * (1 - tt[:, ::-1] * .5) + left[:, ::-1] * (tt[:, ::-1] * .5)
    return col, hgt, rgh

def paint_atlas(mat, var, mode='gentex'):
    """Compose the 2048 master atlas. mode='gentex' paints emblems into
    the atlas (webbing comes from the generated sheet); mode='decal'
    leaves the base clean and returns projected-decal layers instead
    (RGBA + relief height, atlas space) for method-decal.py to composite.
    Returns albedo, height, rough, decal_rgba, decal_height."""
    albedo = np.zeros((H, W, 3), np.float32)
    height = np.zeros((H, W), np.float32)
    rough = np.full((H, W), 0.62, np.float32)
    decal = np.zeros((H, W, 4), np.float32)
    decal_h = np.zeros((H, W), np.float32)
    charts = []

    def put(rect, col, hgt, rgh, wrap='x', dec=None, dec_h=None):
        x, y, w, h = [r * S for r in rect]
        albedo[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh
        if dec is not None:
            decal[y:y + h, x:x + w] = dec
            decal_h[y:y + h, x:x + w] = dec_h
        charts.append(((x, y, w, h), wrap))

    def grid(w_mm, h_mm, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w_mm * S, dtype=np.float32)[None, :].repeat(h_mm * S, 0)
        ys = np.linspace(y0, y1, h_mm * S, dtype=np.float32)[:, None].repeat(w_mm * S, 1)
        return xs, ys

    PALE = np.array([.88, .52, .48], np.float32)
    WHITE = np.array([.93, .94, .96], np.float32)
    DARK = np.array([.035, .037, .048], np.float32)

    # ---- torso: bArc -581..581 (front -290, back +291), y 1520..830
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290.0, 291.0
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt = mat.black(b, y)
    rgh = np.full(b.shape, 0.68, np.float32)
    bound = np.interp(y, [830, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520],
                      [118, 126, 134, 138, 148, 162, 186, 212, 224]).astype(np.float32)
    bound *= var['panel']
    bottom = 956 + 0.42 * df
    panel = ss(bound + 6, bound - 6, df) * ss(bottom - 8, bottom + 10, y)
    caps = ss(1336, 1388, y) * ss(476, 360, df)
    yoke = ss(1350, 1400, y) * ss(476, 366, db)
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt = mat.red(b - front, y)
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + 0.50 * red_mask
    edge = ss(0.14, 0.02, np.abs(red_mask - 0.5)) * ss(1520, 1492, y)
    col *= 1 - edge[..., None] * 0.42 * var['seam'] / 0.7
    hgt -= edge * 0.65 * var['seam']
    belt = ss(1006, 1018, y) * ss(1062, 1050, y) * ss(104, 150, df)
    col = mix(col, DARK, belt * 0.92)
    stripe = ss(7, 3, np.abs(y - 1034)) * belt
    col = mix(col, np.array([.50, .03, .04], np.float32), stripe * 0.9)
    hgt += belt * 0.22
    rgh = rgh * (1 - belt) + 0.44 * belt
    ao = 1 - var['ao'] * 0.05 * ss(30, 10, np.abs(y - 1246)) * ss(180, 70, df)
    ao *= 1 - var['ao'] * 0.10 * ss(13, 4, np.abs(y - 1150)) * ss(130, 45, df)
    ao *= 1 - var['ao'] * 0.11 * ss(13, 4, np.abs(y - 1078)) * ss(120, 45, df)
    ao *= 1 - var['ao'] * 0.09 * ss(15, 5, df) * ss(1420, 1300, y)
    ao *= 0.86 + 0.14 * np.cos(np.clip((b - front) / 581, -1, 1) * np.pi / 2) ** 2
    col *= ao[..., None]
    dec = np.zeros(b.shape + (4,), np.float32); dec_h = np.zeros(b.shape, np.float32)
    # Projected decal planes: front plane x = R sin(arc/185), back mirrored.
    for centre, cy, is_front in [(front, 1358, True), (back, 1302, False)]:
        plane_x = 172.0 * np.sin((b - centre) / 185.0)
        near = ss(430, 300, np.abs(b - centre))
        if mode == 'decal':
            line = web_grid(plane_x, y - cy) * red_mask * near
            a = line * 0.55
            dec[..., :3] = mix(dec[..., :3], PALE, np.clip(a - dec[..., 3], 0, 1))
            dec[..., 3] = np.maximum(dec[..., 3], a)
            dec_h -= line * 0.30
        sd = spider(plane_x, y, 0, cy, var['emblem'] if is_front else 0.78)
        if not is_front:
            sd = spider(plane_x * 0.62, (y - cy) * 1.04 + cy, 0, cy, 0.78)
        # Plane projection wraps (sin is periodic): confine each emblem
        # to its own side of the torso chart.
        cover = ss(2.2, -2.2, sd) * ss(270, 190, np.abs(b - centre))
        if mode == 'gentex':
            if is_front:
                side = ss(270, 190, np.abs(b - centre))
                col = mix(col, np.array([.46, .48, .52], np.float32), ss(1.8, 0.4, sd) * side)
                col = mix(col, np.array([.08, .08, .11], np.float32), ss(0.9, -0.9, sd) * side)
            else:
                col = mix(col, WHITE, cover)
            hgt += cover * 0.55
            rgh = rgh * (1 - cover) + 0.30 * cover
        else:
            emblem_col = np.array([.10, .10, .13], np.float32) if is_front else WHITE
            a = cover * 0.97
            dec[..., :3] = mix(dec[..., :3], emblem_col, np.clip(a, 0, 1))
            dec[..., 3] = np.maximum(dec[..., 3], a)
            dec_h += cover * 0.85
    col, hgt, rgh = wrap_x(col, hgt, rgh)
    put((0, 0, 1024, 400), col, hgt, rgh, dec=dec, dec_h=dec_h)

    # ---- legs (two 256px halves): angle, y 980..120, red boot shaft
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        col, hgt = mat.black(ang * 62, ly)
        rgh = np.full(ang.shape, 0.70, np.float32)
        col *= (0.84 + 0.28 * np.cos(ang) ** 2)[..., None]
        for seam_y in (512, 762):
            seam = ss(8, 3, np.abs(ly - seam_y)) * ss(-0.4, 0.5, np.cos(ang))
            col *= 1 - seam[..., None] * 0.38; hgt -= seam * 0.55 * var['seam']
        top = 394 + 16 * np.cos(ang)
        boot = ss(top + 8, top - 8, ly)
        rcol, rhgt = mat.red(ang * 62, ly)
        col = mix(col, rcol * 0.90, boot)
        hgt = hgt * (1 - boot) + rhgt * boot
        rgh = rgh * (1 - boot) + 0.44 * boot
        band = ss(15, 6, np.abs(ly - (top + 4)))
        col = mix(col, DARK, band * 0.88); hgt += band * 0.28
        dec = np.zeros(ang.shape + (4,), np.float32); dec_h = np.zeros(ang.shape, np.float32)
        if mode == 'decal':  # boot-shaft webbing decal
            line = web_grid(ang * 62, ly - 300, 30, 34) * boot
            dec[..., :3] = mix(dec[..., :3], PALE, line * 0.45)
            dec[..., 3] = line * 0.45
            dec_h -= line * 0.28
        col, hgt, rgh = wrap_x(col, hgt, rgh, 12)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh, dec=dec, dec_h=dec_h)

    # ---- arms: |x| 130..650, angle around arm axis
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    col, hgt = mat.black(ax, az * 48, rot=True)
    rgh = np.full(ax.shape, 0.68, np.float32)
    col *= (0.84 + 0.28 * np.cos(az) ** 2)[..., None]
    rcol, rhgt = mat.red(ax, az * 48)
    cap = ss(268, 238, ax)
    band_c = 442 + 26 * np.sin(az)
    band = ss(24, 15, np.abs(ax - band_c))
    red_mask = np.clip(cap + band, 0, 1)
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + 0.50 * red_mask
    stripe = ss(8, 3.5, np.abs(ax - band_c))
    dec = np.zeros(ax.shape + (4,), np.float32); dec_h = np.zeros(ax.shape, np.float32)
    if mode == 'gentex':
        col = mix(col, DARK, stripe * band * 0.9)
        hgt += stripe * band * 0.3
    else:  # forearm band stripe + piping as a wrapped decal
        a = np.maximum(stripe * band, ss(3, 1, np.abs(np.abs(ax - band_c) - 19)) * 0.8)
        dec[..., :3] = mix(dec[..., :3], DARK, np.clip(a, 0, 1))
        dec[..., 3] = a * 0.95
        dec_h += a * 0.5
    seam = ss(7, 3, np.abs(ax - 254))
    col *= 1 - seam[..., None] * 0.4; hgt -= seam * 0.55 * var['seam']
    shooter = ss(488, 500, ax) * ss(530, 518, ax)
    col = mix(col, np.array([.085, .085, .105], np.float32), shooter * 0.92)
    col = mix(col, np.array([.62, .06, .07], np.float32),
              ss(9, 4, np.abs(ax - 509)) * ss(0.7, 0.25, np.abs(az)) * 0.9)
    hgt += shooter * 0.75
    rgh = rgh * (1 - shooter) + 0.35 * shooter
    put((512, 400, 512, 400), col, hgt, rgh, wrap='y', dec=dec, dec_h=dec_h)

    # ---- boots (foot chart): x -210..210, z 180..-180
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt = mat.red(bx, bz)
    rgh = np.full(bx.shape, 0.44, np.float32)
    col *= (0.82 + 0.26 * ss(-140, 140, bz))[..., None]
    toe = ss(92, 148, bz)
    col = mix(col, np.array([.36, .02, .03], np.float32), toe * 0.6)
    seam = ss(8, 3, np.abs(bz - 86)) * ss(55, 125, np.abs(bx))
    col *= 1 - seam[..., None] * 0.38; hgt -= seam * 0.55 * var['seam']
    dec = np.zeros(bx.shape + (4,), np.float32); dec_h = np.zeros(bx.shape, np.float32)
    if mode == 'decal':  # boot-foot webbing decal
        line = web_grid(bx, bz, 30, 34)
        dec[..., :3] = mix(dec[..., :3], PALE, line * 0.40)
        dec[..., 3] = line * 0.40
        dec_h -= line * 0.28
    put((0, 800, 512, 224), col, hgt, rgh, wrap=None, dec=dec, dec_h=dec_h)

    # ---- gloves: |x| 430..660, y 1120..840, red fingers
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt = mat.black(gx, gy)
    rgh = np.full(gx.shape, 0.60, np.float32)
    rcol, rhgt = mat.red(gx, gy)
    fingers = ss(548, 578, gx + 14 * np.sin((gy - 980) / 60.0))
    col = mix(col, rcol, fingers)
    hgt = hgt * (1 - fingers) + rhgt * fingers
    rgh = rgh * (1 - fingers) + 0.48 * fingers
    knuckle = ss(8, 2.5, np.abs(gx - 560)) + 0.6 * ss(7, 2.5, np.abs(gx - 596))
    col *= 1 - knuckle[..., None] * 0.33; hgt -= knuckle * 0.45 * var['seam']
    put((512, 800, 256, 224), col, hgt, rgh, wrap=None)

    # ---- mask: head arc -283..283, y 1760..1480
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    col, hgt = mat.red(mx, my)
    rgh = np.full(mx.shape, 0.50, np.float32)
    dec = np.zeros(mx.shape + (4,), np.float32); dec_h = np.zeros(mx.shape, np.float32)
    if mode == 'decal':
        plane_x = 82.0 * np.sin(mx / 90.0)
        line = web_grid(plane_x, my - 1624, 30, 33, curve=7.0)
        dec[..., :3] = mix(dec[..., :3], PALE, line * 0.5)
        dec[..., 3] = line * 0.5
        dec_h -= line * 0.30
    col, hgt, rgh = wrap_x(col, hgt, rgh, 12)
    put((768, 800, 256, 224), col, hgt, rgh, dec=dec, dec_h=dec_h)

    return albedo, height, rough, decal, decal_h, charts

def normal_from_height(height, rough, charts, strength=2.4):
    normal = np.zeros((H, W, 4), np.float32)
    normal[..., 2] = 1.0
    for (x, y, w, h), wrap in charts:
        tile = height[y:y + h, x:x + w]
        blurred = np.asarray(Image.fromarray(
            ((tile - tile.min()) / (np.ptp(tile) + 1e-6) * 255).astype(np.uint8)
        ).filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
        if wrap == 'x':
            gx = (np.roll(blurred, -1, 1) - np.roll(blurred, 1, 1)) / 2
            gy = np.gradient(blurred, axis=0)
        elif wrap == 'y':
            gx = np.gradient(blurred, axis=1)
            gy = (np.roll(blurred, -1, 0) - np.roll(blurred, 1, 0)) / 2
        else:
            gy, gx = np.gradient(blurred)
        n = np.dstack([-gx * strength, gy * strength, np.ones_like(gx)]).astype(np.float32)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal[y:y + h, x:x + w, :3] = n * 0.5 + 0.5
    normal[..., 3] = rough
    return normal

def save_img(arr, path, size=None):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
    if size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(path)
    return os.path.getsize(path)

# ------------------------------------------------------------- geometry / UV
def load_geometry(person):
    d = np.load(os.path.join(ROOT, 'out/methods/b', person + '.npz'))
    return {k: d[k] for k in d.files}

def _method_b():
    spec = importlib.util.spec_from_file_location(
        'method_b', os.path.join(ROOT, 'scripts/suit-bake/method-b.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

def mh_uv(person, Pts):
    """Real MakeHuman UV per shell vertex: nearest transferred MPFB2
    base-body vertex (CC0), whose UV is the mean of its face-corner UVs."""
    cache = os.path.join(OUT, f'.uv-cache-{person}.npy')
    if os.path.exists(cache):
        uv = np.load(cache)
        if len(uv) == len(Pts):
            return uv
    sys.path.insert(0, os.path.join(ROOT, 'scripts'))
    import person as P
    P.DATA = os.path.expanduser('~/workspace/tools/mpfb2/src/mpfb/data')
    cfg = json.load(open(os.path.join(ROOT, 'scripts/people', person + '.json')))
    V, VT, F, FT, G = P.build(cfg['macro'], cfg.get('targets', {}).items())
    body, tri_ft = [], []
    for f, ft, g in zip(F, FT, G):
        if g != 'body':
            continue
        body.append(f)
        tri_ft += [[ft[0], ft[1], ft[2]]] if len(f) == 3 else \
            [[ft[0], ft[1], ft[2]], [ft[0], ft[2], ft[3]]]
    tri_ft = np.array(tri_ft)
    mb = _method_b()
    j, bin_ = P.read_glb(os.path.join(ROOT, 'out/scans/Carla.glb'))
    names, world, rig = P.rig_joints(j, bin_)
    mh_pts, tris, Wn, bones, dominant = mb.transfer(cfg, rig)
    # Nearest transferred vertex, then closest incident face: UV from
    # that face's corner UVs barycentrically (per-vertex averaged UVs
    # smear across UV seams; corner UVs do not).
    incident = [[] for _ in range(len(mh_pts))]
    for ti, t in enumerate(tris):
        for vi in t:
            incident[vi].append(ti)
    nearest = np.empty(len(Pts), int)
    for i in range(0, len(Pts), 512):
        d = ((Pts[i:i + 512, None, :] - mh_pts[None]) ** 2).sum(2)
        nearest[i:i + 512] = np.argmin(d, 1)
    out = np.zeros((len(Pts), 2), np.float32)
    for i, p in enumerate(Pts):
        best, best_uv = 1e18, VT[tri_ft[incident[nearest[i]][0], 0]]
        for ti in incident[nearest[i]]:
            a, b, c = mh_pts[tris[ti]]
            ab, ac, ap = b - a, c - a, p - a
            d1, d2 = ab @ ap, ac @ ap
            if d1 <= 0 and d2 <= 0:
                bary = np.array([1.0, 0, 0])
            else:
                bp = p - b; d3, d4 = ab @ bp, ac @ bp
                if d3 >= 0 and d4 <= d3:
                    bary = np.array([0, 1.0, 0])
                else:
                    vc = d1 * d4 - d3 * d2
                    cp = p - c; d5, d6 = ab @ cp, ac @ cp
                    if d6 >= 0 and d5 <= d6:
                        bary = np.array([0, 0, 1.0])
                    elif vc <= 0 and d1 >= 0 and d3 <= 0:
                        v = d1 / (d1 - d3); bary = np.array([1 - v, v, 0])
                    else:
                        vb = d5 * d2 - d1 * d6
                        if vb <= 0 and d2 >= 0 and d6 <= 0:
                            w = d2 / (d2 - d6); bary = np.array([1 - w, 0, w])
                        else:
                            va = d3 * d6 - d5 * d4
                            if va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0:
                                w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
                                bary = np.array([0, 1 - w, w])
                            else:
                                denom = 1.0 / (va + vb + vc)
                                bary = np.array([1 - (vb + vc) * denom,
                                                 vb * denom, vc * denom])
            q = bary[0] * a + bary[1] * b + bary[2] * c
            dist = float(((p - q) ** 2).sum())
            if dist < best:
                best = dist
                best_uv = bary @ VT[tri_ft[ti]]
        out[i] = best_uv
    os.makedirs(OUT, exist_ok=True)
    np.save(cache, out)
    return out

def ffh_uv(Pts, kind):
    """layers.js ffhUV, vectorised (bind mm -> atlas uv)."""
    mm = Pts * 1000
    x, y, z = mm[:, 0], mm[:, 1], mm[:, 2]
    k = kind.astype(int) - 6
    uv = np.zeros((len(Pts), 2))
    arc = np.arctan2(x, z) * 185.0
    m = k == 29
    b_arc = np.mod(arc - 290 + 581, 1162) - 581
    uv[m, 0] = (b_arc[m] + 581) / 1162
    uv[m, 1] = 1 - (1520 - y[m]) / 690 * 0.390625
    m = k == 31
    side = (x >= 0).astype(float); cx = np.where(x < 0, -92.0, 92.0)
    ang = np.arctan2(x - cx, z)
    uv[m, 0] = (side[m] * 256 + (ang[m] + np.pi) / (2 * np.pi) * 256) / 1024
    uv[m, 1] = 1 - (400 + (980 - y[m]) / 860 * 400) / 1024
    m = k == 30
    ax = np.clip(np.abs(x), 130, 650)
    axis_y = 1438 + (1008 - 1438) * np.clip((ax - 190) / 348, 0, 1)
    ang = np.arctan2(y - axis_y, z - 14)
    uv[m, 0] = (512 + (ax[m] - 130) / 520 * 512) / 1024
    uv[m, 1] = 1 - (400 + (np.pi - ang[m]) / (2 * np.pi) * 400) / 1024
    m = k == 32
    uv[m, 0] = (512 + (np.clip(np.abs(x[m]), 430, 660) - 430) / 230 * 256) / 1024
    uv[m, 1] = 1 - (800 + (1120 - np.clip(y[m], 840, 1120)) / 280 * 224) / 1024
    m = k == 33
    uv[m, 0] = (np.clip(x[m], -210, 210) + 210) / 420 * 0.5
    uv[m, 1] = 1 - (800 + (180 - np.clip(z[m], -180, 180)) / 360 * 224) / 1024
    m = k == 34
    head_arc = np.clip(np.arctan2(x, z) * 90, -283, 283)
    uv[m, 0] = (768 + (head_arc[m] + 283) / 566 * 256) / 1024
    uv[m, 1] = 1 - (800 + (1760 - np.clip(y[m], 1480, 1760)) / 280 * 224) / 1024
    return np.clip(uv, 0.001, 0.999)

def bake_mh_sheet(person, geom, uv, albedo):
    """Re-bake the chart atlas into MakeHuman UV space (2048), dilating
    across island edges so UV seams sample clean colour."""
    size = 2048
    sheet = np.zeros((size, size, 3), np.float32)
    filled = np.zeros((size, size), bool)
    Pts, tris, kind = geom['Pts'].astype(float), geom['tris'], geom['kind']
    atlas_uv = ffh_uv(Pts, kind)
    px = uv * (size - 1)
    for t in tris:
        xs, ys = px[t, 0], (1 - uv[t, 1]) * (size - 1)
        if np.ptp(xs) > size * 0.45 or np.ptp(ys) > size * 0.45:
            continue                      # UV seam triangle, skip streaks
        x0, x1 = int(max(0, xs.min())), int(min(size - 1, xs.max()))
        y0, y1 = int(max(0, ys.min())), int(min(size - 1, ys.max()))
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        den = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
        if abs(den) < 1e-9:
            continue
        a = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / den
        b = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / den
        c = 1 - a - b
        inside = (a >= -0.01) & (b >= -0.01) & (c >= -0.01)
        if not inside.any():
            continue
        # Interpolate bind position, then sample atlas per texel exactly
        # as the shader would (not per-vertex colour).
        pos = (a[..., None] * Pts[t[0]] + b[..., None] * Pts[t[1]]
               + c[..., None] * Pts[t[2]])
        knd = np.full(pos.shape[:2], kind[t[0]], np.uint8)
        tuv = ffh_uv(pos.reshape(-1, 3), knd.reshape(-1)).reshape(pos.shape[:2] + (2,))
        ai = np.clip((tuv[..., 0] * (albedo.shape[1] - 1)).astype(int), 0, albedo.shape[1] - 1)
        aj = np.clip(((1 - tuv[..., 1]) * (albedo.shape[0] - 1)).astype(int), 0, albedo.shape[0] - 1)
        sub = sheet[y0:y1 + 1, x0:x1 + 1]
        sub[inside] = albedo[aj, ai][inside]
        filled[y0:y1 + 1, x0:x1 + 1] |= inside
    # Seam dilation: repeatedly bleed filled texels into empty neighbours.
    for _ in range(24):
        if filled.all():
            break
        acc = np.zeros_like(sheet); cnt = np.zeros(filled.shape, np.float32)
        for dy, dx in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
            sh = np.roll(sheet, (dy, dx), (0, 1))
            fh = np.roll(filled, (dy, dx), (0, 1))
            acc += sh * fh[..., None]; cnt += fh
        grow = ~filled & (cnt > 0)
        sheet[grow] = acc[grow] / cnt[grow][:, None]
        filled |= grow
    path = os.path.join(OUT, f'mhuv-sheet-{person}.png')
    save_img(sheet, path)
    return path, float(filled.mean())

# ------------------------------------------------------------------ renderer
VIEWS = {  # screen axis, depth axis, centre mm, height mm, w, h
    'front': ('x', 'z', (0, 880), 1880, 620, 920),
    'back': ('-x', '-z', (0, 880), 1880, 620, 920),
    'side': ('z', 'x', (10, 880), 1880, 520, 920),
    'neck': ('x', 'z', (0, 1555), 560, 720, 720),
    'chest': ('x', 'z', (0, 1290), 660, 760, 760),
}

def render_views(geom, atlas, prefix, views=('front', 'back', 'side', 'neck', 'chest')):
    Pts, N, tris, kind = (geom['Pts'].astype(float), geom['N'].astype(float),
                          geom['tris'], geom['kind'])
    uv = ffh_uv(Pts, kind)
    # Preview-only white lens fills inside the raised rims.
    lp, lt = [], []
    for side in (1, -1):
        ring = []
        for i in range(30):
            a = i / 30 * 2 * np.pi
            lx, ly = np.cos(a) * 15.5, np.sin(a) * 23.5
            tilt = -0.40 * side
            x = side * 34 + lx * np.cos(tilt) - ly * np.sin(tilt) * side
            y = 1624 + lx * np.sin(tilt) * side + ly * np.cos(tilt)
            d = np.hypot(Pts[:, 0] * 1000 - x, Pts[:, 1] * 1000 - y)
            near = (d < 42) & (kind == MASK)
            z = (Pts[near, 2].max() * 1000 + 4.2) if near.any() else 102
            ring.append([x / 1000, y / 1000, z / 1000])
        base = len(lp)
        lp.append([side * 0.034, 1.624, np.mean([r[2] for r in ring]) + 0.002])
        lp.extend(ring)
        lt += [[base, base + 1 + i, base + 1 + (i + 1) % 30] for i in range(30)]
    Pts = np.vstack([Pts, lp]); tris = np.vstack([tris, np.array(lt) + len(uv)])
    N = np.vstack([N, np.tile([0, 0, 1.0], (len(lp), 1))])
    uv = np.vstack([uv, np.tile([-1.0, -1.0], (len(lp), 1))])
    outdir = os.path.join(ROOT, 'out/shots-suits')
    os.makedirs(outdir, exist_ok=True)
    paths = []
    for view in views:
        sx_axis, dep_axis, centre, height_mm, w, h = VIEWS[view]
        mm = Pts * 1000
        def axis(name):
            return mm[:, 'xyz'.index(name[-1])] * (-1 if name[0] == '-' else 1)
        sx, dep, sy = axis(sx_axis), axis(dep_axis), mm[:, 1]
        scale = h / height_mm
        px = (sx - centre[0]) * scale + w / 2
        py = h / 2 - (sy - centre[1]) * scale
        light = {'back': [-0.45, 0.55, -0.72], 'side': [0.72, 0.55, 0.45]}.get(
            view, [0.45, 0.55, 0.72])
        light = np.array(light, float); light /= np.linalg.norm(light)
        shade = 0.36 + 0.76 * np.clip(N @ light, 0, 1)
        img = np.full((h, w, 3), 0.13, np.float32)
        zbuf = np.full((h, w), -1e18, np.float32)
        ah, aw = atlas.shape[:2]
        for t in tris[np.argsort(dep[tris].mean(1))]:
            xs, ys, ds = px[t], py[t], dep[t]
            x0, x1 = int(max(0, np.floor(xs.min()))), int(min(w - 1, np.ceil(xs.max())))
            y0, y1 = int(max(0, np.floor(ys.min()))), int(min(h - 1, np.ceil(ys.max())))
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            den = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
            if abs(den) < 1e-9:
                continue
            a = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / den
            b = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / den
            c = 1 - a - b
            inside = (a >= -0.001) & (b >= -0.001) & (c >= -0.001)
            if not inside.any():
                continue
            d = a * ds[0] + b * ds[1] + c * ds[2]
            sub_z = zbuf[y0:y1 + 1, x0:x1 + 1]
            hit = inside & (d > sub_z)
            if not hit.any():
                continue
            sub_z[hit] = d[hit]
            sh = a * shade[t[0]] + b * shade[t[1]] + c * shade[t[2]]
            if uv[t].min() >= 0 and np.ptp(uv[t], axis=0).max() < 0.45:
                pu = a * uv[t[0], 0] + b * uv[t[1], 0] + c * uv[t[2], 0]
                pv = a * uv[t[0], 1] + b * uv[t[1], 1] + c * uv[t[2], 1]
                ai = np.clip((pu * (aw - 1)).astype(int), 0, aw - 1)
                aj = np.clip(((1 - pv) * (ah - 1)).astype(int), 0, ah - 1)
                col = atlas[aj, ai] * sh[..., None]
            elif uv[t].min() >= 0:
                # Cross-chart triangle: interpolate per-vertex atlas colour.
                vai = np.clip((uv[t, 0] * (aw - 1)).astype(int), 0, aw - 1)
                vaj = np.clip(((1 - uv[t, 1]) * (ah - 1)).astype(int), 0, ah - 1)
                vc = atlas[vaj, vai]
                col = (a[..., None] * vc[0] + b[..., None] * vc[1]
                       + c[..., None] * vc[2]) * sh[..., None]
            else:
                col = np.tile(np.array([.94, .95, .97], np.float32), gx.shape + (1,)) * sh[..., None]
            img[y0:y1 + 1, x0:x1 + 1][hit] = np.clip(col, 0, 1)[hit]
        path = os.path.join(outdir, f'{prefix}-{view}.png')
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
        paths.append(path)
    return paths

def measure(geom):
    return _method_b().measure(geom['Pts'].astype(float), geom['kind'])

# ----------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--variant', default='final', choices=sorted(VARIANTS))
    ap.add_argument('--people', default='spidermiles,peter')
    ap.add_argument('--render', action='store_true')
    ap.add_argument('--mh-sheet', action='store_true')
    args = ap.parse_args()
    var = VARIANTS[args.variant]
    os.makedirs(OUT, exist_ok=True)
    mat = GentexMaterial(var)
    albedo, height, rough, _, _, charts = paint_atlas(mat, var, 'gentex')
    normal = normal_from_height(height, rough, charts)
    suffix = '' if args.variant == 'final' else '-' + args.variant
    files = {}
    files['atlas-albedo-2048.png'] = save_img(albedo, os.path.join(OUT, f'atlas-albedo-2048{suffix}.png'))
    files['atlas-albedo.png'] = save_img(albedo, os.path.join(OUT, f'atlas-albedo{suffix}.png'), 1024)
    files['atlas-normal.png'] = save_img(normal, os.path.join(OUT, f'atlas-normal{suffix}.png'), 1024)
    measurements = {}
    for person in args.people.split(','):
        geom = load_geometry(person)
        uv = mh_uv(person, geom['Pts'].astype(float))
        path = os.path.join(OUT, person + suffix + '.npz')
        np.savez_compressed(path, Pts=geom['Pts'], N=geom['N'], tris=geom['tris'],
                            JI=geom['JI'], JW=geom['JW'], kind=geom['kind'], UV=uv)
        files[person + suffix + '.npz'] = os.path.getsize(path)
        measurements[person] = measure(geom)
        measurements[person]['verts'] = int(len(geom['Pts']))
        measurements[person]['tris'] = int(len(geom['tris']))
        measurements[person]['uv_range'] = [round(float(uv.min()), 4), round(float(uv.max()), 4)]
        if args.mh_sheet:
            sheet_path, coverage = bake_mh_sheet(person, geom, uv, albedo)
            files[os.path.basename(sheet_path)] = os.path.getsize(sheet_path)
            measurements[person]['mhuv_sheet_coverage'] = round(coverage, 4)
        if args.render:
            atlas1024 = np.asarray(Image.fromarray(
                (np.clip(albedo, 0, 1) * 255).astype(np.uint8)).resize(
                (1024, 1024), Image.LANCZOS), np.float32) / 255
            tag = args.variant if args.variant != 'final' else f'final-{person}'
            if args.variant != 'final' and person != 'spidermiles':
                tag = f'{args.variant}-{person}'
            for p in render_views(geom, atlas1024, f'method-gentex-{tag}'):
                print('render', p)
    if args.variant == 'final':
        with open(os.path.join(OUT, 'measurements.json'), 'w') as fh:
            json.dump({'variant': args.variant, 'files': files,
                       'people': measurements}, fh, indent=1)
    print(json.dumps({'variant': args.variant, 'files': files,
                      'people': measurements}, indent=1))

if __name__ == '__main__':
    main()

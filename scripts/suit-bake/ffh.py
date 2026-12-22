#!/usr/bin/env python3
"""Bake the Far From Home suit into anatomical-space textures.

The reference turnaround Nathan supplied (front/side/back) is the design
source: panel splits, emblem placement, belt, forearm bands and boots are
measured from it and painted into an atlas addressed by bind-space
anatomical coordinates, which layers.js samples per fragment (ffhUV).
The reference image itself is never copied into the repo or the build;
only this generated texture set ships, as base64 WebP in a lazy chunk
(src/player/ffh-data.js).

Atlas layout (1024x1024, must match ffhUV in src/player/layers.js):
  torso  rect (0,0,1024,400)     bArc -581..581 (seam at the right side,
                                 front centre -290, back centre +291),
                                 body y 1520..830
  legs   rect (0,400,512,400)    two 256px halves, angle around each leg,
                                 body y 980..120
  arms   rect (512,400,512,400)  |x| 130..650 along the arm, z 90..-90
  boots  rect (0,800,512,224)    x -210..210, z 180..-180
  gloves rect (512,800,256,224)  |x| 430..660, body y 1120..840
  mask   rect (768,800,256,224)  head arc -283..283, body y 1760..1480

Micro-surface comes from the sourced CC0 ambientCG Fabric085 tile already
embedded in src/player/suit-material.js (normal+roughness): its roughness
channel is tiled into the height/roughness bake so the weave is real
material data, not drawn noise. Rollout to another suit: copy this file,
change the panel functions and emblem colours, add a paint-group family
and a loader entry; the atlas layout and shader sampling stay the same.
"""
import base64, io, os, re, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
W = H = 1024
rng = np.random.default_rng(7)

albedo = np.zeros((H, W, 3), np.float32)
height = np.zeros((H, W), np.float32)
rough = np.full((H, W), .62, np.float32)

RED = np.array([.56, .028, .045], np.float32)
RED_HI = np.array([.74, .07, .085], np.float32)
BLACK = np.array([.024, .026, .036], np.float32)
BLACK_HI = np.array([.10, .105, .13], np.float32)
WHITE = np.array([.93, .94, .96], np.float32)
SILVER = np.array([.62, .65, .70], np.float32)

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def mix(a, b, t):
    return a + (b - a) * t[..., None]

def noise2(shape, scale):
    small = rng.random((max(2, shape[0] // scale), max(2, shape[1] // scale))).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8)).resize(
        (shape[1], shape[0]), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255

def fabric_tile():
    """The CC0 ambientCG Fabric085 roughness channel, from suit-material.js."""
    src = open(os.path.join(ROOT, 'src/player/suit-material.js')).read()
    block = src.split('fabric:')[1].split('metal:')[0]
    data = ''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", block))
    img = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')
    return np.asarray(img, np.float32) / 255

FABRIC = fabric_tile()

def weave(shape, period=7):
    """Tiled sourced fabric roughness as micro height, in [0,1]."""
    tile = FABRIC[..., 3]
    ys = (np.arange(shape[0]) * period // 8) % tile.shape[0]
    xs = (np.arange(shape[1]) * period // 8) % tile.shape[1]
    return tile[np.ix_(ys, xs)]

def black_cloth(shape, rib_axis=1):
    """Textured black panels: fine armour honeycomb + ribbing + weave."""
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    # Hexagonal-ish armour cells, as on the reference's black panels.
    cell = np.abs(np.sin(xx * .34) * np.sin((yy + xx * .5) * .30))
    rib = .5 + .5 * np.sin((xx if rib_axis else yy) * 1.15)
    tone = .80 + .26 * cell + .10 * rib
    tone *= .88 + .24 * noise2(shape, 26)
    col = BLACK[None, None, :] * tone[..., None] + BLACK_HI[None, None, :] * (cell[..., None] * .35)
    hgt = cell * .5 + rib * .18 + weave(shape) * .5
    return col.astype(np.float32), hgt.astype(np.float32)

def red_cloth(shape):
    tone = .86 + .20 * noise2(shape, 30) + .10 * weave(shape, 9)
    col = mix(RED[None, None, :] * np.ones(shape + (1,)), RED_HI[None, None, :],
              np.clip(noise2(shape, 90) * .8, 0, 1))
    return (col * tone[..., None]).astype(np.float32), (weave(shape, 9) * .55).astype(np.float32)

def webbing(bx, by, cx, cy, spacing=30.):
    """Radial web lines from (cx,cy): groove coverage in [0,1]."""
    dx, dy = bx - cx, (by - cy) * .82
    r = np.hypot(dx, dy)
    rings = np.abs((r / spacing) % 1 - .5) * spacing
    spokes = np.abs((np.arctan2(dy, dx) / (2 * np.pi) * 16) % 1 - .5) * np.maximum(r, 36) * .393
    d = np.minimum(rings, spokes)
    return ss(2.3, .9, d), ss(5., 2.8, d) * ss(1.6, 3.2, d)

def seg_d(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t)

def spider(bx, by, cx, cy, scale):
    """Spider emblem signed distance (mm), same family as layers.js."""
    px, py = (bx - cx) / scale, (by - cy) / scale
    qx = np.abs(px)
    d = np.minimum((np.hypot(px / 17, (py + 6) / 42) - 1) * 17,
                   (np.hypot(px / 13, (py - 48) / 16) - 1) * 13)
    for ax, ay, bx2, by2, w in [(12, 30, 54, 60, 7.), (54, 60, 88, 50, 4.2),
                                (14, 18, 62, 34, 7.), (62, 34, 90, 10, 4.2),
                                (14, -2, 64, -6, 7.), (64, -6, 92, -34, 4.2),
                                (10, -24, 48, -52, 6.4), (48, -52, 74, -92, 3.8)]:
        d = np.minimum(d, seg_d(qx, py, ax, ay, bx2, by2) - w)
    return d * scale

def wrap_blend(col, hgt, rgh, n=10):
    # Blend chart left/right edges so wrap seams (torso side, leg back,
    # mask back) do not show a noise/colour step.
    for arr in (col, hgt, rgh):
        left = arr[:, :n].copy(); right = arr[:, -n:].copy()
        t = np.linspace(0, 1, n, dtype=np.float32)
        if arr.ndim == 3: t = t[None, :, None]
        else: t = t[None, :]
        arr[:, :n] = left * (1 - t * .5) + right[:, ::-1] * (t * .5) if arr.ndim == 3 else left * (1 - t * .5) + right[:, ::-1] * (t * .5)
        arr[:, -n:] = right * (1 - t[:, ::-1] * .5) + left[:, ::-1] * (t[:, ::-1] * .5) if arr.ndim == 3 else right * (1 - t[:, ::-1] * .5) + left[:, ::-1] * (t[:, ::-1] * .5)
    return col, hgt, rgh

def put(rect, col, hgt, rgh):
    x, y, w, h = rect
    albedo[y:y + h, x:x + w] = col
    height[y:y + h, x:x + w] = hgt
    rough[y:y + h, x:x + w] = rgh

# ---------------------------------------------------------------- torso
rect = (0, 0, 1024, 400)
b = np.linspace(-581, 581, 1024, dtype=np.float32)[None, :].repeat(400, 0)
y = np.linspace(1520, 830, 400, dtype=np.float32)[:, None].repeat(1024, 1)
front = -290.0
back = 291.0
df = np.abs(b - front)          # distance from front centre line
db = np.abs(b - back)
col, hgt = black_cloth((400, 1024))
rgh = np.full((400, 1024), .68, np.float32)
# Red front panel: wide at the chest, tapering to a point at the belt.
half = 168 - 62 * ss(1380, 1040, y) + 30 * ss(1040, 1000, y) - 70 * ss(1000, 958, y) * ss(90, 10, df)
panel = ss(half + 7, half - 7, df) * ss(948, 978, y)
# Red shoulder caps wrapping to the sides, and the back yoke.
caps = ss(1338, 1382, y) * ss(445, 360, df)
yoke = ss(1362, 1406, y) * ss(445, 345, db)
red_mask = np.clip(panel + caps + yoke, 0, 1)
rcol, rhgt = red_cloth((400, 1024))
col = mix(col, rcol, red_mask)
hgt = hgt * (1 - red_mask) + rhgt * red_mask
rgh = rgh * (1 - red_mask) + .5 * red_mask
# Black webbing over the red, radial from the chest emblem / back yoke.
for cx, cy in [(front, 1336), (back, 1445)]:
    groove, lip = webbing(b, y, cx, cy, 23.)
    # Over the traps the radial spokes fan out; the reference webbing
    # there is a near-regular lattice, so blend to one above y1400.
    lat_d = np.minimum(np.abs((b / 23.) % 1 - .5) * 23,
                       np.abs((y / 23.) % 1 - .5) * 23)
    lat = ss(2.3, .9, lat_d)
    top = ss(1395, 1445, y)
    groove = groove * (1 - top) + lat * top
    lip = lip * (1 - top)
    g = groove * red_mask
    col = mix(col, np.array([.02, .02, .028], np.float32), g * .62)
    col += lip[..., None] * red_mask[..., None] * .03
    hgt -= g * .35
# Panel seams where red meets black, with a stitched lip.
edge = ss(.16, .02, np.abs(red_mask - .5)) * ss(1520, 1490, y)
col *= 1 - edge[..., None] * .45
hgt -= edge * .7
# Red belt band around sides and back, black buckle block at the front.
belt = ss(1002, 1014, y) * ss(1058, 1046, y)
col = mix(col, rcol * .92, belt)
rgh = rgh * (1 - belt) + .46 * belt
hgt += belt * .25
buckle = ss(34, 24, df) * ss(1006, 1018, y) * ss(1054, 1042, y)
col = mix(col, np.array([.05,.05,.07], np.float32), buckle * .9)
rgh = rgh * (1 - buckle) + .34 * buckle
brief = ss(7, 2.5, np.abs(y - (972 - 46 * ss(0, 190, np.minimum(df, db))))) * ss(1010, 990, y)
col *= 1 - brief[..., None] * .42
hgt -= brief * .55
# Muscle shading baked as AO: pec shelf, ab lines, lat sweep, side falloff.
ao = 1 - .16 * ss(120, 30, np.abs(y - 1248)) * ss(170, 60, df)
ao *= 1 - .10 * ss(14, 4, np.abs(y - 1150)) * ss(120, 40, df)
ao *= 1 - .12 * ss(14, 4, np.abs(y - 1082)) * ss(110, 40, df)
ao *= .82 + .18 * np.cos(np.clip((b - front) / 581, -1, 1) * np.pi / 2) ** 2
col *= ao[..., None]
# Emblem decals with relief: small silver/black chest, large white back.
sd = spider(b, y, front, 1336, .22)
cover = ss(2.2, -2.2, sd)
col = mix(col, SILVER * .72, cover)
col = mix(col, np.array([.04, .04, .06], np.float32), ss(1.2, -3.5, sd) * .72)
hgt += cover * .6
rgh = rgh * (1 - cover) + .3 * cover
sd = spider((b - back) * .38 + back, (y - 1286) * 1.22 + 1286, back, 1286, .94)
cover = ss(2.6, -2.6, sd)
col = mix(col, WHITE, cover)
hgt += cover * .65
rgh = rgh * (1 - cover) + .32 * cover
col, hgt, rgh = wrap_blend(col, hgt, rgh)
put(rect, col, hgt, rgh)

# ----------------------------------------------------------------- legs
for side_i in range(2):
    rect = (side_i * 256, 400, 256, 400)
    ang = np.linspace(-np.pi, np.pi, 256, dtype=np.float32)[None, :].repeat(400, 0)
    ly = np.linspace(980, 120, 400, dtype=np.float32)[:, None].repeat(256, 1)
    col, hgt = black_cloth((400, 256))
    rgh = np.full((400, 256), .7, np.float32)
    # Front-of-leg highlight and inner shadow, knee and thigh seams.
    col *= (.8 + .34 * np.cos(ang) ** 2)[..., None]
    for seam_y in (505, 760):
        seam = ss(9, 3, np.abs(ly - seam_y)) * ss(-.4, .5, np.cos(ang))
        col *= 1 - seam[..., None] * .4
        hgt -= seam * .6
    # Red boot shaft below mid-shin with a black top band.
    boot = ss(392, 372, ly)
    rcol, rhgt = red_cloth((400, 256))
    col = mix(col, rcol, boot)
    hgt = hgt * (1 - boot) + rhgt * boot
    rgh = rgh * (1 - boot) + .44 * boot
    band = ss(16, 6, np.abs(ly - 388))
    col = mix(col, np.array([.04, .04, .05], np.float32), band * .85)
    hgt += band * .3
    col, hgt, rgh = wrap_blend(col, hgt, rgh, 8)
    put(rect, col, hgt, rgh)

# ----------------------------------------------------------------- arms
rect = (512, 400, 512, 400)
ax = np.linspace(130, 650, 512, dtype=np.float32)[None, :].repeat(400, 0)
az = np.linspace(np.pi, -np.pi, 400, dtype=np.float32)[:, None].repeat(512, 1)  # angle around arm axis
col, hgt = black_cloth((400, 512), rib_axis=0)
rgh = np.full((400, 512), .68, np.float32)
col *= (.80 + .34 * np.cos(az) ** 2)[..., None]
rcol, rhgt = red_cloth((400, 512))
# Red shoulder cap, red forearm band with black stripe, shooter band.
cap = ss(258, 218, ax)
band = ss(398, 416, ax) * ss(478, 460, ax)
stripe = ss(9, 3.5, np.abs(ax - 438))
red_mask = np.clip(cap + band, 0, 1)
col = mix(col, rcol, red_mask)
hgt = hgt * (1 - red_mask) + rhgt * red_mask
rgh = rgh * (1 - red_mask) + .5 * red_mask
col = mix(col, np.array([.03, .03, .04], np.float32), stripe * band * .9)
groove, lip = webbing(ax, az * 42 + 1150, 150, 1150, 23.)
col = mix(col, np.array([.02, .02, .028], np.float32), groove * cap * .6)
hgt -= groove * cap * .3
shooter = ss(486, 498, ax) * ss(528, 516, ax)
col = mix(col, np.array([.09, .09, .11], np.float32), shooter * .92)
col = mix(col, RED, ss(10, 5, np.abs(ax - 507)) * ss(.7, .25, np.abs(az)) * .9)
hgt += shooter * .8
rgh = rgh * (1 - shooter) + .35 * shooter
col, hgt, rgh = wrap_blend(col, hgt, rgh, 6)
put(rect, col, hgt, rgh)

# ---------------------------------------------------------------- boots
rect = (0, 800, 512, 224)
bx = np.linspace(-210, 210, 512, dtype=np.float32)[None, :].repeat(224, 0)
bz = np.linspace(180, -180, 224, dtype=np.float32)[:, None].repeat(512, 1)
col, hgt = red_cloth((224, 512))
rgh = np.full((224, 512), .44, np.float32)
col *= (.78 + .3 * ss(-140, 140, bz))[..., None]
toe = ss(96, 150, bz)
col = mix(col, RED * .72, toe * .7)
seam = ss(8, 3, np.abs(bz - 88)) * ss(60, 130, np.abs(bx))
col *= 1 - seam[..., None] * .4
hgt -= seam * .6
put(rect, col, hgt, rgh)

# --------------------------------------------------------------- gloves
rect = (512, 800, 256, 224)
gx = np.linspace(430, 660, 256, dtype=np.float32)[None, :].repeat(224, 0)
gy = np.linspace(1120, 840, 224, dtype=np.float32)[:, None].repeat(256, 1)
col, hgt = black_cloth((224, 256))
rgh = np.full((224, 256), .6, np.float32)
rcol, rhgt = red_cloth((224, 256))
fingers = ss(556, 584, gx)
col = mix(col, rcol, fingers)
hgt = hgt * (1 - fingers) + rhgt * fingers
rgh = rgh * (1 - fingers) + .48 * fingers
knuckle = ss(8, 2.5, np.abs(gx - 562)) + .6 * ss(7, 2.5, np.abs(gx - 596))
col *= 1 - knuckle[..., None] * .35
hgt -= knuckle * .5
put(rect, col, hgt, rgh)

# ----------------------------------------------------------------- mask
rect = (768, 800, 256, 224)
mx = np.linspace(-283, 283, 256, dtype=np.float32)[None, :].repeat(224, 0)
my = np.linspace(1760, 1480, 224, dtype=np.float32)[:, None].repeat(256, 1)
col, hgt = red_cloth((224, 256))
rgh = np.full((224, 256), .5, np.float32)
groove, lip = webbing(mx, my, 0, 1622, 20.)
col = mix(col, np.array([.02, .02, .028], np.float32), groove * .72)
col += lip[..., None] * .06
hgt -= groove * .35
col, hgt, rgh = wrap_blend(col, hgt, rgh, 8)
put(rect, col, hgt, rgh)

# ------------------------------------------------------------ normal map
# Height -> tangent-space normal, roughness in alpha (as suit-material).
blurred = np.asarray(Image.fromarray(
    ((height - height.min()) / (np.ptp(height) + 1e-6) * 255).astype(np.uint8)
).filter(ImageFilter.GaussianBlur(.7)), np.float32) / 255
gy_, gx_ = np.gradient(blurred)
strength = 2.6
normal = np.dstack([-gx_ * strength, gy_ * strength,
                    np.ones_like(gx_)]).astype(np.float32)
normal /= np.linalg.norm(normal, axis=2, keepdims=True)
normal_img = np.dstack([normal * .5 + .5, rough])

def encode(img, size, quality=84):
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    if size != W:
        im = im.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=quality, method=6)
    return buf.getvalue()

os.makedirs(os.path.join(ROOT, 'out/shots-suits'), exist_ok=True)
Image.fromarray((np.clip(albedo, 0, 1) * 255).astype(np.uint8)).save(
    os.path.join(ROOT, 'out/shots-suits/ffh-atlas.png'))
Image.fromarray((np.clip(normal_img, 0, 1) * 255).astype(np.uint8)).save(
    os.path.join(ROOT, 'out/shots-suits/ffh-normal.png'))

parts = {}
for name, img in [('albedo', albedo), ('normal', normal_img)]:
    for size in (1024, 512):
        raw = encode(img, size)
        parts[f'{name}{size}'] = base64.b64encode(raw).decode()
        print(name, size, len(raw), 'bytes webp')

out = os.path.join(ROOT, 'src/player/ffh-data.js')
with open(out, 'w') as f:
    f.write("""// Far From Home suit texture set, baked by scripts/suit-bake/ffh.py
// from Nathan's reference turnaround (design measured, image not shipped)
// over the CC0 ambientCG Fabric085 micro-surface. Albedo + normal with
// roughness in alpha, anatomical atlas (see the bake script for layout),
// WebP base64 so the repo stays text-only. Loaded lazily by ffh-suit.js
// only when the suit is worn; 512px set for small/save-data clients.
export const FFH_DATA = {
""")
    for key, val in parts.items():
        f.write(f"  {key}:\n")
        chunks = [val[i:i + 100] for i in range(0, len(val), 100)]
        f.write(' +\n'.join(f"  '{c}'" for c in chunks) + ',\n')
    f.write('}\n')
print('wrote', out, os.path.getsize(out), 'bytes')

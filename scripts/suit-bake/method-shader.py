#!/usr/bin/env python3
"""Refined FFH panel design as bind-space SDFs (Python mirror of GLSL).

  python3 scripts/suit-bake/method-shader.py NPZ TAG VARIANT [views...]
  python3 scripts/suit-bake/method-shader.py NPZ TAG atlas:ATLAS_PNG [views...]

VARIANT 'a' = FFH A Silk refined: A's panel boundaries kept, B Anatomy's
emblem + pale web-grid borrowed, angular teardrop lenses, belt tab
corrected to the reference (black tab, red border). Geometry partner:
out/methods/refine/a/<person>.npz (jaw-plane mask + angular lens caps).

VARIANT 'e' = FFH E Shader: full procedural SDF design (arc-based torso
panels with black side wedges + grey insets, diagonal forearm band and
boot cuff, seam piping, muscle AO lines, B emblem/webbing, angular
lenses) painted on the untouched MakeHuman mesh
(out/methods/refine/e/<person>.npz, no appended geometry at all).

The GLSL twin of panel() is out/methods/refine/ffh-panel-refine.glsl;
constants are identical, keep them in sync. Bind space millimetres,
+x character's left, +y up, +z front. kinds 35 torso 36 arm 37 leg
38 glove 39 boot 40 mask. Renders pose arms down like method A's
render.py; colours always from unposed bind coordinates. Rasterized
buffers are cached in /tmp so panel iteration recolours instantly.
"""
import hashlib, os, sys
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
RED = np.array([178., 22, 30]); RED_DK = np.array([110., 12, 18])
BLACK = np.array([26., 27, 33]); GREY = np.array([52., 55, 64])
PALE = np.array([228., 150, 142]); SILVER = np.array([168., 172, 180])
GUNMETAL = np.array([36., 38, 46]); RIM = np.array([10., 10, 14])

# Angular teardrop lens (white), local mm: u outward from centreline,
# v up, centre at (|x|, y) = (37, 1630). Inner-bottom point, sharp
# outer-top point, near-straight bottom edge -- the reference lens,
# replacing A's round 44x60 ellipse. Convex, clockwise; rim = SDF-4.5.
LENS = [(-22, -17), (-15, 7), (-2, 22), (22, 30), (24, 7),
        (15, -19), (-7, -26)]
LENS_C = (37.0, 1628.0)


def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def interp(v, pts):
    return np.interp(v, [p[0] for p in pts], [p[1] for p in pts])


def seg_dist(x, y, a, b):
    ax, ay = a; bx, by = b
    t = np.clip(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
                ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1)
    return np.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)))


def lens_sdf(ax, y):
    """Signed distance to the white lens polygon (negative inside)."""
    u, v = ax - LENS_C[0], y - LENS_C[1]
    d = np.full(np.shape(u), 1e9)
    inside = np.ones(np.shape(u), bool)
    for i in range(len(LENS)):
        a, b = LENS[i], LENS[(i + 1) % len(LENS)]
        d = np.minimum(d, seg_dist(u, v, a, b))
        # Convex + clockwise: inside is right of every edge.
        inside &= (b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]) <= 0
    return np.where(inside, -d, d)


def spider_sdf(x, y, cy, scale, xfac=1.0):
    """Method B's spider emblem SDF (thin two-segment bent legs)."""
    px, py = x * xfac / scale, (y - cy) / scale
    qx = np.abs(px)
    # Body/head enlarged vs B's atlas version (arc compression there
    # shrank it); legs compressed in x and thinned so they hook
    # vertically like the reference instead of spreading in an X.
    d = np.minimum((np.hypot(px / 26, (py + 2) / 44) - 1) * 26,
                   (np.hypot(px / 15, (py - 48) / 16) - 1) * 15)
    for a, b, w in [((16, 32), (42, 64), 4.4), ((42, 64), (70, 54), 2.7),
                    ((19, 18), (48, 38), 4.4), ((48, 38), (72, 14), 2.7),
                    ((19, 0), (49, -2), 4.4), ((49, -2), (74, -30), 2.7),
                    ((15, -22), (37, -54), 4.1), ((37, -54), (56, -94), 2.6)]:
        d = np.minimum(d, seg_dist(qx, py, a, b) - w)
    return d * scale


def web_grid_d(u, v, su=44.0, sv=46.0, curve=14.0):
    """Method B's web grid: verticals bow out, horizontals sag.
    Returns distance (mm) to the nearest line."""
    uu = u + curve * np.sin(v / 210.0)
    du = np.abs((uu / su) % 1 - 0.5) * su
    vv = v + 10.0 * np.cos(u / 260.0)
    dv = np.abs((vv / sv) % 1 - 0.5) * sv
    return np.minimum(du, dv)


def panel(x, y, z, kind, variant):
    """FFH panel colour (sRGB 0..255) per pixel from bind mm."""
    ax = np.abs(x)
    e = variant == 'e'
    col = np.tile(BLACK, (len(x), 1))
    # Black cloth: fine horizontal ribbing (+ faint diagonal honeycomb
    # on E, as the reference's black panels).
    rib = (np.mod(y, 7) < 1.2) & np.isin(kind, [35, 36, 37, 38])
    col[rib] += 7
    if e:
        honey = np.abs(np.sin(x * 0.30) * np.sin((y + x * 0.5) * 0.26))
        col[np.isin(kind, [35, 36, 37, 38])] += \
            (honey[np.isin(kind, [35, 36, 37, 38])] * 5)[:, None]

    arc = np.arctan2(x, z) * 165.0          # torso arc mm, 0 = front
    s = interp(ax, [(120, -40), (158, 0), (329, 242), (513, 528),
                    (620, 640)])            # mm along arm
    axis_y = interp(ax, [(158, 1389), (329, 1218), (513, 1035)])
    arm_ang = np.arctan2(y - axis_y, z)     # around arm axis

    red = np.zeros(len(x), bool)
    if e:
        # --- E torso: B's arc boundary, black wedges bite under pecs.
        bound = interp(y, [(830, 120), (960, 128), (1040, 136),
                           (1120, 140), (1200, 150), (1280, 164),
                           (1360, 188), (1440, 214), (1520, 226)])
        df, db = np.abs(arc), 581 * 165 / 185 - np.abs(arc)
        front = (kind == 35) & (df < bound) & (y > 958 + 0.42 * df)
        back = (kind == 35) & (db < bound + 64) & (y > 945 + 0.18 * db)
        red |= front | back
        # Grey inset inside the black side wedge (reference panel).
        inset = (kind == 35) & (z > 0) & (df > bound + 14) & \
            (df < bound + 88) & (y > 1055) & (y < 1375)
        col[inset] = np.array([62., 66, 76])
        # Seam + red piping along the front boundary.
        seam = (kind == 35) & (z > 0) & (np.abs(df - bound) < 2.6) & \
            (y > 970) & (y < 1440)
        col[seam] *= 0.45
        pipe = (kind == 35) & (z > 0) & (df > bound + 2.6) & \
            (df < bound + 6.5) & (y > 1050) & (y < 1400)
        col[pipe] = RED_DK
    else:
        # --- A torso: original x-based boundaries, unchanged.
        hw_f = interp(y, [(900, 138), (1000, 132), (1100, 110),
                          (1200, 114), (1300, 130), (1380, 148),
                          (1450, 162), (1550, 118)])
        hw_b = interp(y, [(900, 134), (1050, 124), (1200, 128),
                          (1350, 142), (1450, 160), (1550, 118)])
        red |= np.isin(kind, [35, 37]) & (z > 22) & (ax < hw_f) & \
            (y > 932 + 48 * (ax / 140) ** 2) & (y > 900)
        red |= (kind == 35) & (z < -22) & (ax < hw_b) & (y > 955)
        inset = (kind == 35) & (z > 0) & (ax >= hw_f) & \
            (ax < hw_f + 40) & (y > 1040) & (y < 1390)
        col[inset] = np.array([44., 47, 56])

    # Trap / shoulder top red out to the deltoid cap (both variants).
    red |= np.isin(kind, [35, 36, 40]) & (ax < 215) & \
        (y > 1422 - 0.34 * np.maximum(0, ax - 55)) & (y < 1560)
    # Deltoid cap + diagonal forearm band with black stripe.
    red |= (kind == 36) & (s < 74) & (y > axis_y + 14)
    band_c = 281 + (16 * np.sin(arm_ang) if e else 0)
    band = (kind == 36) & (np.abs(s - band_c) < 17)
    red |= band
    # Glove: red fingers/thumb, web-shooter band.
    red |= (kind == 38) & ((ax > 532) | ((z > 205) & (ax > 455)))
    # Mask red (neck included).
    red |= kind == 40
    if e:
        # Boot painted on the untouched shin/foot: diagonal cuff just
        # below the knee, higher at the front.
        cuff = 362 + 0.38 * z
        red |= np.isin(kind, [37, 39]) & (y < cuff) & (y > 14)
    else:
        red |= kind == 39
    col[red] = RED
    # Red cloth weave tone (same formula in GLSL).
    weave = 0.97 + 0.03 * np.sin(x * 2.2) * np.sin(y * 2.2)
    col[red] *= weave[red][:, None]

    # Black details over red/black.
    col[band & (np.abs(s - band_c - 8) < 3)] = BLACK      # band stripe
    if e:
        cuff = 362 + 0.38 * z
        col[np.isin(kind, [37, 39]) & (np.abs(y - cuff) < 9)] = BLACK
        col[np.isin(kind, [37, 39]) & (y <= 14)] = BLACK * 0.6  # sole
    else:
        col[(kind == 39) & (y > 262)] = BLACK           # cuff edge
        col[(kind == 39) & (y < 16)] = BLACK * 0.6      # sole
    # Belt side tabs: black tab with red border (reference; A had it
    # inverted). Front centre stays red panel.
    tab_lo, tab_hi = (118, 172) if e else (104, 162)
    tab = np.isin(kind, [35, 37]) & (ax > tab_lo) & (ax < tab_hi) & \
        (y > 998) & (y < 1032) & (z > 20)
    col[tab] = BLACK
    col[tab & ((y < 1004) | (y > 1026))] = RED
    # Web-shooter band over the glove paint.
    shooter = (kind == 38) & (s > 488) & (s < 522)
    col[shooter] = GREY
    col[(kind == 38) & (s > 502) & (s < 512)] = RED

    # --- B webbing: pale fine grid over red cloth (groove + pale lip),
    # replacing A's dark radial target webbing.
    u = np.where(kind == 40, np.arctan2(x, z) * 86.0,
        np.where(kind == 36, s,
        np.where(np.isin(kind, [37, 39]),
                 np.arctan2(x - np.sign(x) * 89, z) * 48.0, arc)))
    v = np.where(kind == 36, arm_ang * 48.0, y)
    su = np.where(kind == 40, 34.0, 44.0)
    sv = np.where(kind == 40, 36.0, 46.0)
    # web_grid_d with per-pixel spacing, inlined:
    uu = u + np.where(kind == 40, 26.0, 20.0) * np.sin((v - 1352) / 210.0)
    du = np.abs((uu / su) % 1 - 0.5) * su
    vv = (v - 1352) + 10.0 * np.cos(u / 260.0)
    dv = np.abs((vv / sv) % 1 - 0.5) * sv
    wd = np.minimum(du, dv)
    webbed = red & np.isin(kind, [35, 36, 37, 38, 39, 40]) & \
        ~((kind == 40) & (y < 1490))
    lip = webbed & (wd < 1.5)
    col[lip] = col[lip] * 0.84 + PALE * 0.16
    groove = webbed & (wd < 0.6)
    col[groove] = col[groove] * 0.74 + RED_DK * 0.26

    if e:
        # B's baked muscle AO, as SDF lines: under-pec, abs, sternum.
        front = (kind == 35) & (z > 40) & red
        ao = np.ones(len(x))
        ao *= 1 - 0.10 * ss(16, 4, np.abs(y - 1246)) * ss(180, 70, np.abs(arc))
        ao *= 1 - 0.13 * ss(13, 4, np.abs(y - 1150)) * ss(130, 45, np.abs(arc))
        ao *= 1 - 0.11 * ss(13, 4, np.abs(y - 1078)) * ss(120, 45, np.abs(arc))
        ao *= 1 - 0.09 * ss(15, 5, np.abs(arc)) * ss(1420, 1300, y)
        col[front] *= ao[front][:, None]

    # --- B emblems: small gunmetal chest spider, silver edge; large
    # white back spider. (A's was a thick straight-legged X.)
    sel = (kind == 35) & (z > 40)
    if sel.any():
        sd = spider_sdf(x, y, 1352, 0.36)
        m = sel & (sd < 1.3)
        col[m] = col[m] * 0.3 + SILVER * 0.7
        m = sel & (sd < 0.2)
        col[m] = GUNMETAL
    sel = (kind == 35) & (z < -40)
    if sel.any():
        sd = spider_sdf(x, y, 1300, 0.62, xfac=0.95)
        m = sel & (sd < 1.8)
        col[m] = col[m] * 0.2 + SILVER * 0.8
        m = sel & (sd < 0.6)
        col[m] = np.array([238., 240, 244])

    if e:
        toe = np.isin(kind, [37, 39]) & (y < 50) & (np.abs(z - 98) < 3)
        col[toe] *= 0.55
        ear = (kind == 40) & (ax > 70) & (y > 1575) & (y < 1670) & \
            (z > -25) & (z < 35)
        col[ear] *= 0.60
    else:
        throat = (kind == 40) & (y < 1570) & (z > 25)
        col[throat] = np.minimum(255, col[throat] * 1.10)

    # --- Angular lenses over webbing: black rim, white teardrop.
    sel = (kind == 40) & (z > 35) & (y > 1570) & (y < 1700) & (ax < 95)
    if sel.any():
        sd = lens_sdf(ax, y)
        col[sel & (sd < 4.5)] = RIM
        white = sel & (sd < 0.6)
        grad = 232 + 22 * ss(-24, 28, y - LENS_C[1])
        col[white] = np.stack([grad[white], grad[white] + 3,
                               np.minimum(255, grad[white] + 8)], 1)
    return col


def atlas_colour(x, y, z, kind, img):
    """Sample a baked atlas through the ffhUV chart layout (layers.js),
    for rendering B/C/D quick-win atlas copies."""
    H, W = img.shape[:2]
    arc = np.arctan2(x, z) * 185.0
    u = np.zeros(len(x)); v = np.zeros(len(x))
    m = kind == 35
    b_arc = np.mod(arc - 290 + 581, 1162) - 581
    u[m] = (b_arc[m] + 581) / 1162
    v[m] = 1 - (1520 - y[m]) / 690 * 0.390625
    m = kind == 37
    side = (x >= 0).astype(float)
    ang = np.arctan2(x - np.where(x < 0, -92, 92), z)
    u[m] = (side[m] * 256 + (ang[m] + np.pi) / (2 * np.pi) * 256) / 1024
    v[m] = 1 - (400 + (980 - y[m]) / 860 * 400) / 1024
    m = kind == 36
    axc = np.clip(np.abs(x), 130, 650)
    axis_y = 1438 + (1008 - 1438) * np.clip((axc - 190) / 348, 0, 1)
    ang = np.arctan2(y - axis_y, z - 14)
    u[m] = (512 + (axc[m] - 130) / 520 * 512) / 1024
    v[m] = 1 - (400 + (np.pi - ang[m]) / (2 * np.pi) * 400) / 1024
    m = kind == 38
    u[m] = (512 + (np.clip(np.abs(x[m]), 430, 660) - 430) / 230 * 256) / 1024
    v[m] = 1 - (800 + (1120 - np.clip(y[m], 840, 1120)) / 280 * 224) / 1024
    m = kind == 39
    u[m] = (np.clip(x[m], -210, 210) + 210) / 420 * 0.5
    v[m] = 1 - (800 + (180 - np.clip(z[m], -180, 180)) / 360 * 224) / 1024
    m = kind == 40
    head_arc = np.clip(np.arctan2(x, z) * 90, -283, 283)
    u[m] = (768 + (head_arc[m] + 283) / 566 * 256) / 1024
    v[m] = 1 - (800 + (1760 - np.clip(y[m], 1480, 1760)) / 280 * 224) / 1024
    px = np.clip((u * W).astype(int), 0, W - 1)
    py = np.clip(((1 - v) * H).astype(int), 0, H - 1)
    return img[py, px].astype(float)


def posed(Pts, JI, JW):
    """Arms down about shoulder pivots by skin-weight share (bind mm),
    same approximation as method A's render.py."""
    out = Pts.copy()
    for lo, hi, clav, pivot, total in ((23, 47, 22, (158, 1389), -0.62),
                                       (49, 73, 48, (-158, 1389), 0.62)):
        share = np.zeros(len(Pts))
        for k in range(4):
            share += np.where((JI[:, k] >= lo) & (JI[:, k] <= hi),
                              JW[:, k], 0)
            share += np.where(JI[:, k] == clav, JW[:, k] * 0.25, 0)
        a = total * share
        c, sn = np.cos(a), np.sin(a)
        dx, dy = out[:, 0] - pivot[0], out[:, 1] - pivot[1]
        out[:, 0] = pivot[0] + dx * c - dy * sn
        out[:, 1] = pivot[1] + dx * sn + dy * c
    return out


def rasterize(npz, view):
    """Depth-buffered bind xyz / kind / shade per pixel (cached)."""
    d = np.load(npz)
    key = hashlib.sha1(d['Pts'].tobytes() + d['tris'].tobytes() +
                       d['kind'].tobytes() + view.encode()).hexdigest()
    cache = f'/tmp/refine-raster-{key}.npz'
    if os.path.exists(cache):
        c = np.load(cache)
        return c['buf'], c['kbuf'], c['sbuf'], c['hit']
    bind = d['Pts'] * 1000
    N, tris, JI, JW, kind = d['N'], d['tris'], d['JI'], d['JW'], d['kind']
    pos = posed(bind, JI, JW)
    W, H = 560, 800
    scale = H / 1920
    if view == 'neck':
        scale *= 2.55; cy = 1485
    elif view == 'chest':
        scale *= 2.15; cy = 1290
    else:
        cy = 880
    if view == 'side':
        sx = W / 2 + (pos[:, 2] - 10) * scale; depth_v = pos[:, 0]
        light = np.array([0.9, 0.5, 0.35])
    elif view == 'back':
        sx = W / 2 - pos[:, 0] * scale; depth_v = -pos[:, 2]
        light = np.array([-0.35, 0.55, -0.85])
    else:
        sx = W / 2 + pos[:, 0] * scale; depth_v = pos[:, 2]
        light = np.array([0.35, 0.55, 0.85])
    light = light / np.linalg.norm(light)
    sy = H / 2 - (pos[:, 1] - cy) * scale
    shade_v = 0.42 + 0.78 * np.maximum(0, N @ light)
    buf = np.zeros((H, W, 3), np.float32)
    kbuf = np.zeros((H, W), np.uint8)
    sbuf = np.zeros((H, W), np.float32)
    zbuf = np.full((H, W), -1e9, np.float32)
    for t in tris:
        px, py, pd = sx[t], sy[t], depth_v[t]
        x0, x1 = int(max(0, px.min())), int(min(W - 1, px.max()) + 1)
        y0, y1 = int(max(0, py.min())), int(min(H - 1, py.max()) + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        area = (px[1] - px[0]) * (py[2] - py[0]) - \
            (py[1] - py[0]) * (px[2] - px[0])
        if area == 0:
            continue
        w0 = ((px[1] - gx) * (py[2] - gy) -
              (py[1] - gy) * (px[2] - gx)) / area
        w1 = ((px[2] - gx) * (py[0] - gy) -
              (py[2] - gy) * (px[0] - gx)) / area
        w2 = 1 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        dep = w0 * pd[0] + w1 * pd[1] + w2 * pd[2]
        sub_z = zbuf[y0:y1, x0:x1]
        hit = inside & (dep > sub_z)
        if not hit.any():
            continue
        sub_z[hit] = dep[hit]
        for ch in range(3):
            sub = buf[y0:y1, x0:x1, ch]
            sub[hit] = (w0 * bind[t[0], ch] + w1 * bind[t[1], ch] +
                        w2 * bind[t[2], ch])[hit]
        ksub = kbuf[y0:y1, x0:x1]
        ksub[hit] = kind[t[0]] if kind[t[0]] == kind[t[1]] or \
            kind[t[0]] == kind[t[2]] else kind[t[1]]
        ssub = sbuf[y0:y1, x0:x1]
        ssub[hit] = (w0 * shade_v[t[0]] + w1 * shade_v[t[1]] +
                     w2 * shade_v[t[2]])[hit]
    hit = zbuf > -1e8
    np.savez_compressed(cache, buf=buf, kbuf=kbuf, sbuf=sbuf, hit=hit)
    return buf, kbuf, sbuf, hit


def render(npz, tag, variant, views):
    atlas = None
    if variant.startswith('atlas:'):
        atlas = np.asarray(Image.open(variant[6:]).convert('RGB'))
    for view in views:
        buf, kbuf, sbuf, hit = rasterize(npz, view)
        img = np.full(buf.shape[:2] + (3,), 34, np.uint8)
        if hit.any():
            bx, by, bz = buf[hit, 0], buf[hit, 1], buf[hit, 2]
            if atlas is not None:
                col = atlas_colour(bx, by, bz, kbuf[hit], atlas)
                col = np.clip(np.power(col / 255, 0.72) * 255, 0, 255)
            else:
                col = panel(bx, by, bz, kbuf[hit], variant)
            col = np.clip(col * sbuf[hit][:, None] + 8, 0, 255)
            img[hit] = col.astype(np.uint8)
        path = os.path.join(ROOT, 'out/shots-suits', f'{tag}-{view}.png')
        Image.fromarray(img).save(path)
        print(path)


if __name__ == '__main__':
    views = sys.argv[4:] or ['front', 'back', 'side', 'neck', 'chest']
    render(sys.argv[1], sys.argv[2], sys.argv[3], views)

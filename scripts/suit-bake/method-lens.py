#!/usr/bin/env python3
"""FFH M-P lens-focus hybrid variations.

  python3 scripts/suit-bake/method-lens.py [--variant m|n|o|p|all]
      [--iter iter1|iter2|iter3|final] [--people ...] [--render]

Nathan: L Hybrid lenses read as round white ovals; F Import's angular
teardrop lenses with black frames are the target, reference
image-8c26748f.jpeg. Four new variants, A-L untouched:
  M LensGeo   F polygon lens (layers.js lensD) + black frame in shader
  N Super     superellipse teardrop GLSL (out/methods/character/lens.js)
  O RimFill   F geometry rim emphasised in atlas + inset shader fill
  P DecalLens angular lens+frame baked into the mask atlas chart
All share: radial fine webbing repainted over the clean decal base
atlas (no grid), torso widened, deltoid seam patches painted over,
pec lift. Geometry from L Hybrid (out/methods/hybrid/<person>.npz).
Final encodes src/player/suit-data/<m>-<person>.bin +
ffh-<m>-{albedo,normal}{1024,512}.webp (regenerable binaries).
"""
import argparse, importlib.util, io, json, os, struct, zlib
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/lens')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
MASK = 40

# Lens polygon (mm, relative centre 37,1628), same points as layers.js
# lensD / F Import angular teardrop.
LENS_POLY = [(-22, -17), (-15, 7), (-2, 22), (22, 30), (24, 7),
             (15, -19), (-7, -26)]

VARIANTS = {
    'm': dict(name='LensGeo', widen=0.055, web=54, web_alpha=0.20,
              emblem=0.34, cap=285, frame=5.0, lens_scale=1.0),
    'n': dict(name='Super', widen=0.070, web=50, web_alpha=0.18,
              emblem=0.33, cap=292, frame=4.2, lens_scale=1.0),
    'o': dict(name='RimFill', widen=0.045, web=56, web_alpha=0.22,
              emblem=0.35, cap=280, frame=7.5, lens_scale=0.92),
    'p': dict(name='DecalLens', widen=0.062, web=48, web_alpha=0.17,
              emblem=0.34, cap=288, frame=5.5, lens_scale=1.0),
    'q': dict(name='LensFinal', widen=0.085, web=52, web_alpha=0.19,
              emblem=0.37, cap=300, frame=6.0, lens_scale=1.04),
}
ITERS = {
    'iter1': dict(widen_mul=0.6, web_alpha_mul=1.3, cap_add=-14),
    'iter2': dict(widen_mul=0.85, web_alpha_mul=1.1, cap_add=-6),
    'iter3': dict(widen_mul=1.0, web_alpha_mul=1.0, cap_add=0),
    'final': dict(widen_mul=1.0, web_alpha_mul=1.0, cap_add=0),
}

def _gentex():
    spec = importlib.util.spec_from_file_location(
        'method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _gentex()

def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def deform(geom, var, it):
    Pts = geom['Pts'].astype(float) * 1000
    kind = geom['kind'].astype(int)
    x, y, z = Pts[:, 0].copy(), Pts[:, 1].copy(), Pts[:, 2].copy()
    ax = np.abs(x)
    widen = var['widen'] * it['widen_mul']
    # Torso wider (reference torso reads shorter/wider than L), arms
    # carried out with the shoulder, thighs a touch fuller.
    band = ss(880, 1020, y) * ss(1540, 1440, y)
    x *= 1 + widen * band * ss(30, 130, ax) * (kind == 35)
    x += np.sign(x) * 9 * widen / 0.055 * ss(150, 240, ax) * ss(560, 430, ax) * (kind == 36)
    x *= 1 + 0.02 * ss(560, 700, y) * ss(960, 860, y) * (kind == 37)
    # Deltoid seam: raise trap/arm junction stretched by L trap drop.
    seam = np.exp(-((ax - 175) / 62) ** 2) * np.exp(-((y - 1415) / 58) ** 2)
    y = y + 16 * seam * ss(-10, 45, z)
    # Pec lift: gentle forward fullness, not pads.
    pec = np.exp(-((ax - 82) / 62) ** 2) * np.exp(-((y - 1335) / 78) ** 2)
    z += 4.5 * pec * ss(30, 80, z) * (kind == 35)
    if var.get('name') == 'LensFinal':
        seam_kind = (kind == 36) & (ax > 115) & (ax < 245) & (y > 1340) & (y < 1490) & (z > -20)
        kind = kind.copy(); kind[seam_kind] = 35
        geom = dict(geom); geom['kind'] = kind.astype(geom['kind'].dtype)
    Pts = np.stack([x, y, z], 1)
    tris = geom['tris']
    tp = Pts[tris]
    fn = np.cross(tp[:, 1] - tp[:, 0], tp[:, 2] - tp[:, 0])
    N = np.zeros_like(Pts)
    for c in range(3):
        np.add.at(N, tris[:, c], fn)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    out = dict(geom)
    out['Pts'] = (Pts / 1000).astype(np.float32)
    out['N'] = N.astype(np.float32)
    return out

def radial_web(px, py, cx, cy, spacing, spokes=16):
    qx, qy = (px - cx) * 1.0, (py - cy) * 0.86
    r = np.hypot(qx, qy)
    rings = np.abs((r / spacing) % 1 - 0.5) * spacing
    ang = np.arctan2(qy, qx)
    spoke = np.abs((ang / (2 * np.pi) * spokes) % 1 - 0.5) * np.maximum(r, 36) * (2 * np.pi / spokes)
    return ss(1.7, 0.55, np.minimum(rings, spoke))

def lens_sd(px, py, scale=1.0):
    """Signed distance to F lens polygon, px=|x|-37, py=y-1628 (mm)."""
    px, py = px / scale, py / scale
    d = np.full(px.shape, 1e5, np.float32)
    inside = np.ones(px.shape, bool)
    poly = LENS_POLY
    for i in range(len(poly)):
        ax_, ay_ = poly[i]; bx_, by_ = poly[(i + 1) % len(poly)]
        d = np.minimum(d, G.seg_d(px, py, ax_, ay_, bx_, by_))
        # convex clockwise polygon: inside is right of each edge
        inside &= (bx_ - ax_) * (py - ay_) - (by_ - ay_) * (px - ax_) <= 0
    return np.where(inside, -d, d) * scale

def lens_sd_across(px, py):
    """Across (Miles) lens: tall rounded oval, px=|x|-37, py=y-1628
    (mm). 43x68mm white (vs the standard angular lensD's 46x56),
    tilted so the top leans out, egg-tapered narrower at the bottom.
    Mirror of layers.js lensDacross; keep the two in step."""
    c, s = np.cos(.22), np.sin(.22)
    x, y = c * px - s * py, s * px + c * py
    taper = 1 - .22 * ss(6, -32, y) - .06 * ss(14, 34, y)
    u, v, e = x / (21.5 * taper), y / 34., 2.2
    r = (np.abs(u) ** e + np.abs(v) ** e) ** (1 / e)
    # (r-1)/|grad r| is a true distance, so the rim stays even.
    g = np.hypot(np.maximum(r, .01) ** (1 - e) * np.abs(u) ** (e - 1) / (21.5 * taper),
                 np.maximum(r, .01) ** (1 - e) * np.abs(v) ** (e - 1) / 34.)
    return (r - 1) / np.maximum(g, 1e-4)

def paint_atlas(var, it, variant):
    img = np.asarray(Image.open(os.path.join(
        ROOT, 'out/methods/decal/base-atlas.png')).convert('RGB'),
        np.float32) / 255
    h, w = img.shape[:2]  # 1024 layout
    red = (img[..., 0] > 0.22) & (img[..., 1] < 0.12)
    pale = np.array([.78, .42, .40], np.float32)
    dark = np.array([.30, .015, .03], np.float32)
    alpha = var['web_alpha'] * it['web_alpha_mul']

    # Torso chart (0,0,1024,400): bArc -581..581, y 1520..830.
    yy, xx = np.mgrid[0:400, 0:1024].astype(np.float32)
    b = xx / 1024 * 1162 - 581
    y = 1520 - yy / 400 * 690
    for centre, cy in [(-290, 1362), (291, 1330)]:
        plane_x = 172 * np.sin((b - centre) / 185)
        web = radial_web(plane_x, y, 0, cy, var['web']) * ss(430, 300, np.abs(b - centre))
        m = web * red[:400] * alpha
        img[:400] = img[:400] * (1 - m[..., None]) + pale * m[..., None]
        m2 = ss(0.85, 0.25, np.minimum(
            np.abs((np.hypot(plane_x, (y - cy) * .86) / var['web']) % 1 - .5) * var['web'], 99)) * red[:400] * alpha * .5
        img[:400] = img[:400] * (1 - m2[..., None]) + dark * m2[..., None]
    # Deltoid caps: extend red over shoulder seam on torso chart.
    df = np.abs(b + 290); db = np.abs(b - 291)
    cap = ss(1320, 1385, y) * np.maximum(ss(500, 405, df), ss(500, 405, db))
    capcol = np.array([.52, .035, .045], np.float32)
    img[:400] = img[:400] * (1 - cap[..., None] * .92) + capcol * cap[..., None] * .92
    # Emblems.
    for centre, cy, scale, col, outline in [
            (-290, 1358, var['emblem'], [.09, .09, .12], [.62, .64, .68]),
            (291, 1302, 0.78, [.94, .94, .96], [.62, .64, .68])]:
        plane_x = 172 * np.sin((b - centre) / 185)
        sd = G.spider(plane_x if centre < 0 else plane_x * .62,
                      y if centre < 0 else (y - cy) * 1.04 + cy, 0, cy, scale)
        side = ss(270, 190, np.abs(b - centre))
        a = ss(2.0, 0.2, sd) * side
        img[:400] = img[:400] * (1 - a[..., None]) + np.array(outline, np.float32) * a[..., None]
        a = ss(0.9, -0.9, sd) * side
        img[:400] = img[:400] * (1 - a[..., None]) + np.array(col, np.float32) * a[..., None]

    # Arm chart (512,400,512,400): ax 130..650, az pi..-pi.
    yy, xx = np.mgrid[0:400, 0:512].astype(np.float32)
    axc = 130 + xx / 512 * 520
    az = np.pi - yy / 400 * 2 * np.pi
    cap_ax = var['cap'] + it['cap_add']
    # Red deltoid cap over the top/front of the shoulder, tapering out;
    # kills the black seam patches at the deltoid.
    capm = ss(cap_ax + 18, cap_ax - 30, axc)
    sub = img[400:800, 512:1024]
    img[400:800, 512:1024] = sub * (1 - capm[..., None] * .95) + capcol * capm[..., None] * .95

    # Forearm band: reference is a thin red band, not a red sleeve.
    band = ss(418, 432, axc) * ss(468, 454, axc)
    stripe = ss(9, 4, np.abs(axc - (442 + 14 * np.sin(az))))
    sub = img[400:800, 512:1024]
    sub = sub * (1 - (band * (1 - stripe))[..., None] * .96) + np.array([.05,.05,.07],np.float32) * (band * (1 - stripe))[..., None] * .96
    sub = sub * (1 - (band * stripe)[..., None] * .95) + capcol * (band * stripe)[..., None] * .95
    img[400:800, 512:1024] = sub
    # Glove chart (512,800,256,224): red fingers like reference.
    yy, xx = np.mgrid[0:224, 0:256].astype(np.float32)
    gx = 430 + xx / 256 * 230
    fing = ss(512, 540, gx)
    sub = img[800:1024, 512:768]
    img[800:1024, 512:768] = sub * (1 - fing[..., None] * .95) + capcol * fing[..., None] * .95

    # Boot leg charts + foot chart: faint radial webbing on red.
    yy, xx = np.mgrid[0:400, 0:512].astype(np.float32)
    web = radial_web((xx - 128) * .62, 980 - yy / 400 * 860, 0, 300, 34, 12)
    m = web * red[400:800, :512] * alpha * .8
    img[400:800, :512] = img[400:800, :512] * (1 - m[..., None]) + pale * m[..., None]

    # Mask chart (768,800,256,224): headArc -283..283, y 1760..1480.
    yy, xx = np.mgrid[0:224, 0:256].astype(np.float32)
    mx = -283 + xx / 256 * 566
    my = 1760 - yy / 224 * 280
    plane_x = 82 * np.sin(mx / 90)
    web = radial_web(plane_x, my, 0, 1626, 33, 14)
    sub = img[800:1024, 768:1024]
    m = web * alpha
    sub = sub * (1 - m[..., None]) + pale * m[..., None]
    if variant in ('o', 'p'):
        # Baked black frame ring (O: rim emphasis under shader fill;
        # P: full decal lens white + frame, shader lens disabled).
        sd = lens_sd(np.abs(plane_x) - 37, my - 1628, var['lens_scale'])
        ring = ss(var['frame'] + 1.2, var['frame'] - 1.2, sd) * ss(-1.2, 1.2, sd + var['frame'])
        ring = np.clip(ss(var['frame'], var['frame'] - 2.4, sd) * ss(-2.4, 0.0, sd), 0, 1)
        sub = sub * (1 - ring[..., None]) + np.array([.02, .02, .03], np.float32) * ring[..., None]
        if variant == 'p':
            fill = ss(0.8, -0.8, sd)
            sub = sub * (1 - fill[..., None]) + np.array([.96, .97, .99], np.float32) * fill[..., None]
    img[800:1024, 768:1024] = sub
    return np.clip(img, 0, 1)

def lens_measure(var):
    yy, xx = np.mgrid[1540:1700, 0:95].astype(np.float32)
    sd = lens_sd(xx - 37, yy - 1628, var['lens_scale'])
    inside = sd < 0
    ys, xs = np.where(inside)
    return dict(lens_width_mm=float(xs.max() - xs.min()),
                lens_height_mm=float(ys.max() - ys.min()),
                lens_area_mm2=float(inside.sum()),
                frame_mm=var['frame'],
                lens_centre_mm=[37, 1628])

def render(geom, atlas, prefix, variant, var):
    """Gentex renderer with variant lens fill instead of oval preview."""
    orig = G.render_views
    # Monkey-patch preview ellipse by rendering then overpainting is
    # fragile; instead temporarily scale: use render_views but replace
    # its lens ring generation via a copy of the function is overkill.
    # We render with atlas only and draw lens polygons in screen space
    # for front/neck views using the same projection as VIEWS.
    paths = orig(geom, atlas, prefix)
    # Overpaint white ovals with angular lens + frame on front/neck.
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        if variant == 'n':
            qx, qy = np.abs(mx) - 37, my - 1628
            c, s = np.cos(0.50), np.sin(0.50)
            rx_, ry_ = c * qx - s * qy, s * qx + c * qy
            inner = ss(6, -14, rx_)
            rx_ = rx_ + 0.34 * inner * ss(4, -25, ry_) * 10
            ry_ = ry_ - 0.26 * inner * ss(2, 23, ry_) * 14
            rx = np.where(rx_ < 0, 13.5, 17.5); ry = np.where(ry_ < 0, 25, 23)
            r = ((np.abs(rx_) / rx) ** 3.2 + (np.abs(ry_) / ry) ** 3.2) ** (1 / 3.2)
            sd = (r - 1) * 13.5
        else:
            sd = lens_sd(np.abs(mx) - 37, my - 1628, var['lens_scale'])
        # Only where head is (avoid painting background corners).
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        frame = head & (sd < var['frame']) & (sd >= -0.5)
        fill = head & (sd < -0.5)
        img[frame] = [.02, .02, .03]
        img[fill] = [.96, .97, .99]
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def encode(geom, person, variant):
    Pts, N, tris = geom['Pts'], geom['N'], geom['tris']
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(geom['JW'] * 255), 0, 255).astype(np.uint8)
    blob = b''.join(a.tobytes() for a in
                    (pos, nor, geom['JI'].astype(np.uint8), wgt,
                     geom['kind'].astype(np.uint8), tris.astype('<u2')))
    blob = struct.pack('<II', len(Pts), len(tris)) + zlib.compress(blob, 9)
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    with open(os.path.join(outdir, f'{variant}-{person}.bin'), 'wb') as f:
        f.write(blob)
    return len(blob)

def encode_atlas(atlas, variant):
    total = 0
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    normal = Image.open(os.path.join(ROOT, 'out/methods/decal/atlas-normal.png')).convert('RGBA')
    albedo = Image.fromarray((atlas * 255).astype(np.uint8))
    for name, img in (('albedo', albedo), ('normal', normal)):
        for size in (1024, 512):
            buf = io.BytesIO()
            img.resize((size, size), Image.LANCZOS).save(buf, 'WEBP', quality=82)
            data = buf.getvalue()
            with open(os.path.join(outdir, f'ffh-{variant}-{name}{size}.webp'), 'wb') as f:
                f.write(data)
            total += len(data)
    return total

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--variant', default='all')
    ap.add_argument('--iter', default='final', choices=sorted(ITERS))
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    variants = list(VARIANTS) if args.variant == 'all' else [args.variant]
    os.makedirs(OUT, exist_ok=True)
    report = {}
    for variant in variants:
        var, it = VARIANTS[variant], ITERS[args.iter]
        atlas = paint_atlas(var, it, variant)
        measurements = {}
        for person in args.people.split(','):
            d = np.load(os.path.join(ROOT, 'out/methods/hybrid', person + '.npz'))
            geom = deform({k: d[k] for k in d.files}, var, it)
            suffix = '' if args.iter == 'final' else '-' + args.iter
            np.savez_compressed(os.path.join(OUT, f'{variant}-{person}{suffix}.npz'),
                                Pts=geom['Pts'], N=geom['N'], tris=geom['tris'],
                                JI=geom['JI'], JW=geom['JW'], kind=geom['kind'],
                                UV=geom['UV'])
            m = G.measure(geom)
            m.update(lens_measure(var))
            m['verts'] = int(len(geom['Pts'])); m['tris'] = int(len(geom['tris']))
            if args.iter == 'final':
                m['encoded_bin_bytes'] = encode(geom, person, variant)
            measurements[person] = m
            if args.render and person in ('spidermiles', 'peter'):
                tag = f'{variant}-{args.iter}-{person}' if args.iter != 'final' \
                    else f'{variant}-final-{person}'
                for p in render(geom, atlas, f'method-lens-{tag}', variant, var):
                    print('render', p)
        if args.iter == 'final':
            print(variant, 'atlas bytes', encode_atlas(atlas, variant))
            Image.fromarray((atlas * 255).astype(np.uint8)).save(
                os.path.join(OUT, f'atlas-{variant}.png'))
        report[variant] = measurements
        print(json.dumps({variant: {p: {k: m.get(k) for k in
              ('neck_width_mm', 'chest_width_mm', 'hips_width_mm',
               'visible_neck_front_mm', 'lens_width_mm', 'lens_height_mm',
               'lens_area_mm2', 'frame_mm')}
              for p, m in measurements.items()}}, indent=1))
    if args.iter == 'final':
        with open(os.path.join(OUT, 'measurements.json'), 'w') as fh:
            json.dump(report, fh, indent=1)

if __name__ == '__main__':
    main()

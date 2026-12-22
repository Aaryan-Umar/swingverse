#!/usr/bin/env python3
"""Method L "Hybrid": F Import geometry + K Decal graphics + A Silk neck.

  python3 scripts/suit-bake/method-hybrid.py [--variant iter1|iter2|iter3|final]
      [--people rook,tam,nia,kai,spidermiles,peter] [--render]

Geometry starts from method F (out/methods/fbx/<person>.npz: supplied
FBX sculpt -- pecs/traps/deltoids/angular lens geometry, retargeted).
Its faults were a thick/short neck (visible neck -21mm, neck 175mm
wide at y1475 vs A Silk 129mm / +47mm visible) and wide hips
(350mm at y960 vs A 323mm). A spatial correction field fixes those
toward A anatomy without touching the sculpt elsewhere: neck narrowed
and shifted forward, trap line lowered into a slope, head raised a
few mm, hips/thighs drawn in. Graphics are method K's projected
decal atlas (out/methods/decal/atlas-*.png: emblems, webbing relief,
sourced CC0 PBR micro-surface) -- both share the anatomical atlas
charts (layers.js ffhUV), so K graphics dress F geometry directly.
Final variant also encodes src/player/suit-data/l-<person>.bin and
ffh-l-{albedo,normal}{1024,512}.webp (regenerable binaries).
Fan-asset provenance of F geometry: see ASSET-LICENCES.md.
"""
import argparse, importlib.util, io, json, os, struct, zlib
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/hybrid')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']

VARIANTS = {
    'iter1': dict(neck=0.16, neck_fwd=10, trap_drop=26, head_raise=4,
                  hip=0.035, thigh=0.015),
    'iter2': dict(neck=0.24, neck_fwd=16, trap_drop=44, head_raise=7,
                  hip=0.055, thigh=0.025),
    'iter3': dict(neck=0.28, neck_fwd=20, trap_drop=58, head_raise=9,
                  hip=0.068, thigh=0.032),
    # final: iter2 anatomy eased (neck was thinning), hips kept
    'final': dict(neck=0.14, neck_fwd=14, trap_drop=36, head_raise=6,
                  hip=0.060, thigh=0.028),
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

def deform(geom, var):
    """F geometry corrected toward A neck/traps/hips, in bind mm."""
    Pts = geom['Pts'].astype(float) * 1000
    kind = geom['kind'].astype(int)
    x, y, z = Pts[:, 0], Pts[:, 1], Pts[:, 2]
    ax = np.abs(x)
    # Neck: narrow + forward in the 1390..1550 band, centre only, so
    # traps/deltoids keep F sculpt. A neck centre sits ~30mm ahead of F.
    band = ss(1380, 1450, y) * ss(1560, 1500, y)
    centre = ss(115, 55, ax)
    w = band * centre
    x = x * (1 - var['neck'] * w)
    z = z + var['neck_fwd'] * w * ss(90, 30, ax)
    # Trap line: lower the slope peak (x 60..190) so a visible neck
    # segment reads between jaw and traps, A-style. Head untouched.
    trap = (np.exp(-((y - 1470) / 95) ** 2) * ss(35, 85, ax)
            * ss(265, 185, ax) * (kind != 40))
    y = y - var['trap_drop'] * trap
    # Head/mask raised a few mm, stretching the neck segment.
    y = y + var['head_raise'] * ss(1490, 1560, y)
    # Hips/thighs drawn in toward A widths; arms (kind 36) excluded.
    hip_band = ss(800, 900, y) * ss(1120, 1010, y) * (kind != 36)
    x = x * (1 - var['hip'] * hip_band * ss(60, 150, ax))
    thigh_band = ss(580, 680, y) * ss(920, 830, y) * (kind == 37)
    x = x * (1 - var['thigh'] * thigh_band * ss(40, 130, ax))
    Pts = np.stack([x, y, z], 1)
    # Recompute smooth normals from faces.
    tris = geom['tris']
    tri_pts = Pts[tris]
    fn = np.cross(tri_pts[:, 1] - tri_pts[:, 0], tri_pts[:, 2] - tri_pts[:, 0])
    N = np.zeros_like(Pts)
    for c in range(3):
        np.add.at(N, tris[:, c], fn)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    out = dict(geom)
    out['Pts'] = (Pts / 1000).astype(np.float32)
    out['N'] = N.astype(np.float32)
    return out

def encode_geometry(geom, person):
    Pts, N, tris = geom['Pts'], geom['N'], geom['tris']
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(geom['JW'] * 255), 0, 255).astype(np.uint8)
    blob = b''.join(a.tobytes() for a in
                    (pos, nor, geom['JI'].astype(np.uint8), wgt,
                     geom['kind'].astype(np.uint8), tris.astype('<u2')))
    blob = struct.pack('<II', len(Pts), len(tris)) + zlib.compress(blob, 9)
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, f'l-{person}.bin'), 'wb') as f:
        f.write(blob)
    return len(blob)

def hybrid_atlas():
    """K decal atlas with webbing darkened toward the reference and a
    larger chest emblem (K's read small on F geometry)."""
    img = np.asarray(Image.open(os.path.join(
        ROOT, 'out/methods/decal/atlas-albedo-2048.png')).convert('RGB'),
        np.float32) / 255
    # Pale grid lines on red -> dark red webbing like the reference.
    pale = (img[..., 0] > 0.25) & (img[..., 1] > 0.10) & (img[..., 1] < img[..., 0] * 0.75)
    img[pale] *= np.array([0.45, 0.30, 0.30], np.float32)
    # Chest emblem at torso-chart front centre, scale 0.46.
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    b_arc = xx / w * 1162 - 581
    plane_x = 172 * np.sin((b_arc + 290) / 185)
    y_mm = 1520 - yy / (0.390625 * h) * 690
    sd = G.spider(plane_x, y_mm, 0, 1358, 0.46)
    a = np.clip(0.5 - sd / 3, 0, 1) * (np.abs(b_arc + 290) < 150) * (yy < 0.39 * h)
    img = img * (1 - a[..., None]) + np.array([.08, .08, .11], np.float32) * a[..., None]
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))

def encode_atlas():
    """Hybrid atlas (K-based) + K normal, encoded as the L set."""
    total = 0
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    for name in ('albedo', 'normal'):
        img = hybrid_atlas() if name == 'albedo' else Image.open(os.path.join(
            ROOT, f'out/methods/decal/atlas-{name}.png')).convert('RGBA')
        for size in (1024, 512):
            buf = io.BytesIO()
            img.resize((size, size), Image.LANCZOS).save(
                buf, 'WEBP', quality=82)
            data = buf.getvalue()
            with open(os.path.join(outdir, f'ffh-l-{name}{size}.webp'), 'wb') as f:
                f.write(data)
            total += len(data)
    return total

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--variant', default='final', choices=sorted(VARIANTS))
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    var = VARIANTS[args.variant]
    os.makedirs(OUT, exist_ok=True)
    atlas_img = hybrid_atlas() if args.variant == 'final' else Image.open(
        os.path.join(ROOT, 'out/methods/decal/atlas-albedo.png')).convert('RGB')
    atlas = np.asarray(atlas_img.resize((1024, 1024), Image.LANCZOS),
                       np.float32) / 255
    suffix = '' if args.variant == 'final' else '-' + args.variant
    measurements = {}
    for person in args.people.split(','):
        d = np.load(os.path.join(ROOT, 'out/methods/fbx', person + '.npz'))
        geom = deform({k: d[k] for k in d.files}, var)
        path = os.path.join(OUT, person + suffix + '.npz')
        np.savez_compressed(path, Pts=geom['Pts'], N=geom['N'],
                            tris=geom['tris'], JI=geom['JI'], JW=geom['JW'],
                            kind=geom['kind'], UV=geom['UV'])
        m = G.measure(geom)
        m['verts'] = int(len(geom['Pts'])); m['tris'] = int(len(geom['tris']))
        if args.variant == 'final':
            m['encoded_bin_bytes'] = encode_geometry(geom, person)
        measurements[person] = m
        if args.render:
            tag = args.variant if args.variant != 'final' else f'final-{person}'
            if args.variant != 'final' and person != 'spidermiles':
                tag = f'{args.variant}-{person}'
            for p in G.render_views(geom, atlas, f'method-hybrid-{tag}'):
                print('render', p)
    if args.variant == 'final':
        print('atlas bytes', encode_atlas())
        with open(os.path.join(OUT, 'measurements.json'), 'w') as fh:
            json.dump({'variant': args.variant, 'params': var,
                       'people': measurements}, fh, indent=1)
    print(json.dumps({'variant': args.variant, 'people': {
        p: {k: m.get(k) for k in ('height', 'neck_width_mm', 'hips_width_mm',
             'chest_width_mm', 'visible_neck_front_mm', 'trap_top_y_mm', 'verts', 'tris')}
        for p, m in measurements.items()}}, indent=1))

if __name__ == '__main__':
    main()

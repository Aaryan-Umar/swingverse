#!/usr/bin/env python3
"""Method track 4B "decal": projected decals over a sourced PBR suit.

  python3 scripts/suit-bake/method-decal.py [--variant iter1|iter2|iter3|final]
      [--people spidermiles,peter] [--render]

Design source: Nathan's FFH references
(~/workspace/user/media_library/image/image-8c26748f.jpeg front view and
image.jpeg turnaround; measured, never copied into the build).

What is different from methods a-d and from gentex: the suit is built in
two layers, like a game decal pipeline.

1. Base PBR suit (out/methods/decal/base-atlas.png): panel layout only --
   red torso/mask/boots, black sides/limbs, belt, forearm band -- with
   NO emblem and NO webbing. Its micro-surface is sourced, not drawn:
   the CC0 ambientCG tiles already in the repo (src/player/
   suit-material.js: Fabric085, Leather009, Metal032, normal+roughness
   packed) are extracted and tiled as detail/height/roughness under the
   panel tints -- fabric on red, leather+fabric on black, metal reserved
   for shooter/emblem hardware tones. No new external assets; licence
   already recorded in ASSET-LICENCES.md.
2. Projected decals (out/methods/decal/decal-*.png RGBA +
   decal-height.png + decals.json manifest): chest emblem, back emblem,
   torso webbing front/back, mask webbing and forearm-band stripe are
   defined on projection planes (front plane x = 172*sin(arc/185) mm,
   back plane mirrored, mask plane x = 82*sin(headArc/90)) and projected
   onto the curved shell through the anatomical chart inverse, each with
   a relief height (emblems raised ~+0.85, webbing grooved ~-0.30 in
   height units) that is added to the base height before the normal map
   is derived -- so decals catch light as relief, not flat paint.

The composite (base + decals) is written in the existing suit-data
format (encode-methods.py: <person>.npz Pts,N,tris,JI,JW,kind +
atlas-albedo.png + atlas-normal.png, roughness in normal alpha), at a
2048 master downsampled to the 1024 atlas. Geometry is held constant
with method B (out/methods/b/<person>.npz) and each npz also carries
the MakeHuman `UV` array from method-gentex.py, so this track isolates
the material/decal method. Nothing under src/ is edited.
"""
import argparse, base64, importlib.util, io, json, os, re
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/decal')

def _gentex():
    spec = importlib.util.spec_from_file_location(
        'method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _gentex()

VARIANTS = {
    # iter1: flat-ish decals, dark base (first render check)
    'iter1': dict(panel=1.06, emblem=0.38, decal_alpha=0.80, relief=0.5,
                  red_gain=0.92, black_gain=0.95, seam=0.45, ao=0.6),
    # iter2: full-strength decals, relief up, panel to reference width
    'iter2': dict(panel=1.00, emblem=0.34, decal_alpha=1.00, relief=1.0,
                  red_gain=0.98, black_gain=1.05, seam=0.65, ao=0.85),
    # iter3: emblem to reference size, black lifted, seams/AO up
    'iter3': dict(panel=0.97, emblem=0.32, decal_alpha=1.00, relief=1.35,
                  red_gain=1.00, black_gain=1.16, seam=0.80, ao=1.0),
    # final: iter3 relief eased so webbing grooves don't look carved
    'final': dict(panel=0.97, emblem=0.32, decal_alpha=1.00, relief=1.15,
                  red_gain=1.00, black_gain=1.14, seam=0.75, ao=0.95),
}

# ------------------------------------------------- sourced ambientCG tiles
def ambientcg_tiles():
    """Extract the CC0 tiles embedded in src/player/suit-material.js.
    Each is normal RGB + roughness alpha, 384px WebP."""
    src = open(os.path.join(ROOT, 'src/player/suit-material.js')).read()
    tiles = {}
    for name, nxt in [('fabric', 'metal:'), ('metal', 'leather:'), ('leather', None)]:
        block = src.split(name + ':')[1]
        if nxt:
            block = block.split(nxt)[0]
        data = ''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", block))
        img = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')
        tiles[name] = np.asarray(img, np.float32) / 255
    return tiles

TILES = ambientcg_tiles()
TILE_DOC = {
    'fabric': 'ambientCG Fabric085 (CC0 1.0) https://ambientcg.com/view?id=Fabric085',
    'leather': 'ambientCG Leather009 (CC0 1.0) https://ambientcg.com/view?id=Leather009',
    'metal': 'ambientCG Metal032 (CC0 1.0) https://ambientcg.com/view?id=Metal032',
    'source': 'already in repo: src/player/suit-material.js (see ASSET-LICENCES.md); no new assets',
}

class DecalMaterial:
    """Panel tints over sourced PBR micro-surface. No webbing/emblem:
    those arrive only via the decal layer."""
    def __init__(self, var):
        self.var = var

    def _tile(self, name, xs, ys, px_per_mm):
        tile = TILES[name]
        h, w = tile.shape[:2]
        iu = np.mod(xs * px_per_mm, w).astype(int)
        iv = np.mod(ys * px_per_mm, h).astype(int)
        return tile[iv, iu]                      # normal rgb + roughness a

    def _detail(self, name, xs, ys, px_per_mm=2.2):
        t = self._tile(name, xs, ys, px_per_mm)
        # Micro detail from real roughness + normal deviation.
        detail = 0.86 + 0.28 * (t[..., 3] - 0.5) + 0.18 * (np.abs(t[..., 0] - 0.5)
                                                           + np.abs(t[..., 1] - 0.5))
        height = 0.35 + t[..., 3] * 0.45
        return detail, height

    def red(self, xs, ys):
        detail, height = self._detail('fabric', xs, ys)
        base = np.array([.52, .032, .042], np.float32) * self.var['red_gain']
        col = np.clip(base[None, None, :] * detail[..., None]
                      * np.array([1.06, 0.96, 0.96], np.float32), 0, 1)
        return col.astype(np.float32), height

    def black(self, xs, ys, rot=False):
        if rot:
            xs, ys = ys, xs
        d1, h1 = self._detail('leather', xs, ys, 1.7)
        d2, h2 = self._detail('fabric', xs, ys, 2.6)
        detail = 0.55 * d1 + 0.45 * d2
        # Fine horizontal ribbing of the reference black cloth, as height.
        rib = 0.5 + 0.5 * np.sin(ys * 2 * np.pi / 7.5)
        base = np.array([.048, .051, .066], np.float32) * self.var['black_gain']
        col = np.clip(base[None, None, :] * detail[..., None]
                      * (0.94 + 0.10 * rib)[..., None], 0, 1)
        return col.astype(np.float32), 0.45 * h1 + 0.35 * h2 + rib * 0.20

DECAL_MANIFEST = [
    {'name': 'chest-emblem', 'plane': 'front, x=172*sin(arc/185)mm, centre y1358',
     'relief': '+0.85 raised', 'colour': 'gunmetal'},
    {'name': 'back-emblem', 'plane': 'back, x=172*sin(arc/185)mm, centre y1302',
     'relief': '+0.85 raised', 'colour': 'white'},
    {'name': 'torso-webbing-front/back', 'plane': 'front/back planes as emblems',
     'relief': '-0.30 groove', 'colour': 'pale rose line'},
    {'name': 'mask-webbing', 'plane': 'mask, x=82*sin(headArc/90)mm, centre y1624',
     'relief': '-0.30 groove', 'colour': 'pale rose line'},
    {'name': 'forearm-band-stripe', 'plane': 'wrapped arm chart, diagonal band_c=442+26*sin(angle)',
     'relief': '+0.50 raised', 'colour': 'near-black with piping'},
]

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--variant', default='final', choices=sorted(VARIANTS))
    ap.add_argument('--people', default='spidermiles,peter')
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    var = VARIANTS[args.variant]
    os.makedirs(OUT, exist_ok=True)
    mat = DecalMaterial(var)
    base, height, rough, decal, decal_h, charts = G.paint_atlas(mat, var, 'decal')
    # Composite: decal RGBA over base; relief height added before normals.
    alpha = np.clip(decal[..., 3] * var['decal_alpha'], 0, 1)
    albedo = G.mix(base, decal[..., :3], alpha)
    height = height + decal_h * var['relief']
    rough = rough * (1 - alpha * 0.6) + 0.34 * (alpha * 0.6)
    normal = G.normal_from_height(height, rough, charts, strength=2.7)
    suffix = '' if args.variant == 'final' else '-' + args.variant
    files = {}
    files['base-atlas.png'] = G.save_img(base, os.path.join(OUT, f'base-atlas{suffix}.png'), 1024)
    files['decal-rgba.png'] = G.save_img(decal, os.path.join(OUT, f'decal-rgba{suffix}.png'), 1024)
    dh = np.clip(decal_h * 0.5 + 0.5, 0, 1)
    files['decal-height.png'] = G.save_img(dh, os.path.join(OUT, f'decal-height{suffix}.png'), 1024)
    files['atlas-albedo-2048.png'] = G.save_img(albedo, os.path.join(OUT, f'atlas-albedo-2048{suffix}.png'))
    files['atlas-albedo.png'] = G.save_img(albedo, os.path.join(OUT, f'atlas-albedo{suffix}.png'), 1024)
    files['atlas-normal.png'] = G.save_img(normal, os.path.join(OUT, f'atlas-normal{suffix}.png'), 1024)
    measurements = {}
    for person in args.people.split(','):
        geom = G.load_geometry(person)
        uv = G.mh_uv(person, geom['Pts'].astype(float))
        path = os.path.join(OUT, person + suffix + '.npz')
        np.savez_compressed(path, Pts=geom['Pts'], N=geom['N'], tris=geom['tris'],
                            JI=geom['JI'], JW=geom['JW'], kind=geom['kind'], UV=uv)
        files[person + suffix + '.npz'] = os.path.getsize(path)
        measurements[person] = G.measure(geom)
        measurements[person]['verts'] = int(len(geom['Pts']))
        measurements[person]['tris'] = int(len(geom['tris']))
        if args.render:
            atlas1024 = np.asarray(Image.fromarray(
                (np.clip(albedo, 0, 1) * 255).astype(np.uint8)).resize(
                (1024, 1024), Image.LANCZOS), np.float32) / 255
            tag = args.variant if args.variant != 'final' else f'final-{person}'
            if args.variant != 'final' and person != 'spidermiles':
                tag = f'{args.variant}-{person}'
            for p in G.render_views(geom, atlas1024, f'method-decal-{tag}'):
                print('render', p)
    if args.variant == 'final':
        with open(os.path.join(OUT, 'measurements.json'), 'w') as fh:
            json.dump({'variant': args.variant, 'files': files, 'tiles': TILE_DOC,
                       'decals': DECAL_MANIFEST, 'people': measurements}, fh, indent=1)
        with open(os.path.join(OUT, 'decals.json'), 'w') as fh:
            json.dump({'tiles': TILE_DOC, 'decals': DECAL_MANIFEST}, fh, indent=1)
    print(json.dumps({'variant': args.variant, 'files': files,
                      'people': measurements}, indent=1))

if __name__ == '__main__':
    main()

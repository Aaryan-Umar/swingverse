#!/usr/bin/env python3
"""Classic V3 proof encode (Dev-only beside V2; V2 stays default).

  python3 scripts/suit-bake/method-v3-classic.py [--render]
  node scripts/ktx2.mjs --only suit   # KTX2 twins for the new WebPs

Paints scripts/suit-bake/v3-classic.py (reference image-9ed0052b
front/back + image-5ea11211: deep crimson/steel-teal, fine black
webbing, curved tapered spiders, wide teal inner-arm panels,
Fabric085 + diamond-mesh blue) and encodes
ffh-classicv3-{albedo2048,1024,512,normal1024,512}.webp into
src/player/suit-data/ via method-q-suits.encode, same format as
method-v2-suits.py. Normal relief strength 3.2 (as V2 classic).
Method index 32 (ffh-suit.js; layers.js mild grade gate >28.5).
Bundle impact: +5 WebP here, +5 KTX2 from ktx2.mjs = +10 files
(suit-data 346 -> 356, asset bundle 456 -> 466); the MediaFire
bundle must be rebuilt/re-uploaded and its sha256/url updated in
scripts/download-assets.mjs before a fresh clone can fetch V3.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/v3')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

Q = _mod('method_q_suits', os.path.join(ROOT, 'scripts/suit-bake/method-q-suits.py'))
V3 = _mod('v3_classic', os.path.join(ROOT, 'scripts/suit-bake/v3-classic.py'))
CHARTS2048 = [(x * 2, y * 2, w * 2, h * 2) for x, y, w, h in
              [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
               (512, 400, 512, 400), (0, 800, 512, 224),
               (512, 800, 256, 224), (768, 800, 256, 224)]]

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    atlas, height, rough = V3.paint()
    assert atlas.shape == (2048, 2048, 3), atlas.shape
    normal = Q.normal_map(height, rough, CHARTS2048, strength=3.2)
    total = Q.encode(np.clip(atlas, 0, 1), normal, 'classicv3')
    Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(
        os.path.join(OUT, 'atlas-classicv3.png'))
    print('classicv3', 'webp bytes', total,
          'mean', atlas.reshape(-1, 3).mean(0).round(3),
          'rough', round(float(rough.mean()), 3))
    if args.render:
        for p in V3.render(atlas, 'v3-classic-final-spidermiles', V3.P):
            print('render', p)

if __name__ == '__main__':
    main()

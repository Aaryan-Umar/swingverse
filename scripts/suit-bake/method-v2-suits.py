#!/usr/bin/env python3
"""V2 suits: reference-measured rebuilds of all six suits.

  python3 scripts/suit-bake/method-v2-suits.py [--render] [--only iron,classic]

Each v2-<suit>.py painter returns (atlas, height, rough) at 2048 in the
anatomical chart layout, iterated >=5 render rounds against Nathan's
reference images (see each painter's docstring). This encodes
ffh-<suit>v2-{albedo,normal}{2048,1024,512}.webp into
src/player/suit-data/ (regenerable; binary atlases cannot snapshot-push)
and renders final front/back/side/neck/chest + a front/back sheet.
Current suits and FFH A-Q variants are untouched; V2 outfits are
selectable beside them on the same Q geometry.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out/methods/v2')
SHOTS = os.path.join(ROOT, 'out/shots-suits')

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

Q = _mod('method_q_suits', os.path.join(ROOT, 'scripts/suit-bake/method-q-suits.py'))
G = Q.G

SUITS = ['ffh', 'homecoming', 'classic', 'across', 'iron', 'symbiote']
FRAMES = {
    'ffh': np.array([.02, .02, .03], np.float32),
    'homecoming': np.array([.02, .02, .03], np.float32),
    'classic': np.array([.02, .02, .03], np.float32),
    'across': np.array([.90, .05, .12], np.float32),
    'iron': np.array([.02, .02, .03], np.float32),
    'symbiote': np.array([.02, .02, .03], np.float32),
}
# Relief strength: web cord / armour trim / veins read in game.
STRENGTH = {'ffh': 2.6, 'homecoming': 2.6, 'classic': 3.2,
            'across': 2.6, 'iron': 3.2, 'symbiote': 3.2}
CHARTS2048 = [(x * 2, y * 2, w * 2, h * 2) for x, y, w, h in
              [(0, 0, 1024, 400), (0, 400, 256, 400), (256, 400, 256, 400),
               (512, 400, 512, 400), (0, 800, 512, 224),
               (512, 800, 256, 224), (768, 800, 256, 224)]]

def paint(suit):
    mod = _mod(f'v2_{suit}', os.path.join(
        ROOT, f'scripts/suit-bake/v2-{suit}.py'))
    atlas, height, rough = mod.paint()
    atlas = np.asarray(atlas, np.float32)
    height = np.asarray(height, np.float32)
    rough = np.asarray(rough, np.float32)
    assert atlas.shape == (2048, 2048, 3), (suit, atlas.shape)
    assert height.shape == (2048, 2048), (suit, height.shape)
    assert rough.shape == (2048, 2048), (suit, rough.shape)
    return np.clip(atlas, 0, 1), height, np.clip(rough, .03, .97)

def sheet(suits):
    """Front/back sheet, one column per suit."""
    cols = []
    for suit in suits:
        pair = []
        for view in ('front', 'back'):
            path = os.path.join(SHOTS, f'v2-{suit}-final-spidermiles-{view}.png')
            pair.append(Image.open(path).convert('RGB'))
        w = min(p.width for p in pair); h = min(p.height for p in pair)
        cols.append(Image.new('RGB', (w * 2, h)))
        cols[-1].paste(pair[0].resize((w, h)), (0, 0))
        cols[-1].paste(pair[1].resize((w, h)), (w, 0))
    W = sum(c.width for c in cols); H = max(c.height for c in cols)
    img = Image.new('RGB', (W, H), (18, 18, 22))
    x = 0
    for c in cols:
        img.paste(c, (x, 0)); x += c.width
    path = os.path.join(SHOTS, 'v2-six-front-back.png')
    img.save(path)
    return path

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--render', action='store_true')
    ap.add_argument('--only', default='')
    args = ap.parse_args()
    suits = [s for s in SUITS if not args.only or s in args.only.split(',')]
    os.makedirs(OUT, exist_ok=True)
    geom = None
    if args.render:
        d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
        geom = {k: d[k] for k in d.files}
    for suit in suits:
        atlas, height, rough = paint(suit)
        normal = Q.normal_map(height, rough, CHARTS2048,
                              strength=STRENGTH[suit])
        total = Q.encode(atlas, normal, suit + 'v2')
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(OUT, f'atlas-{suit}v2.png'))
        print(suit + 'v2', 'bytes', total,
              'mean', atlas.reshape(-1, 3).mean(0).round(3),
              'rough', round(float(rough.mean()), 3))
        if args.render:
            # Preview with the in-game V2 shader grade applied once.
            preview = Q.grade(atlas, sat=1.22, contrast=1.10, pivot=.14)
            for p in Q.render(geom, preview, f'v2-{suit}-final-spidermiles',
                              FRAMES[suit]):
                print('render', p)
    if args.render and len(suits) == len(SUITS):
        print('sheet', sheet(suits))

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Embed Quixel Megascans PBR surfaces into subway-assets.js.

Sources (free downloads, Fab Standard License, downloaded 2026-12-23
from Nathan's Fab account into ~/workspace/browser_downloads/
sess-2701039405/; do not redistribute the source files themselves):
  - Subway Tiles      sgtb0fn  2K  (grimy mosaic tile)
  - Smooth Concrete   pjEfK0   2K
  - Asphalt           tjmnbdmcw 2K
  - Red Brick Wall    tgzpcj3bw 2K
  - Corrugated Metal  vlxldfs  4K
Each set is downscaled (base/normal 512px, roughness 256px), AO is
baked into the base colour, and the maps ship as WebP data URLs in
the lazy subway chunk (SUBWAY_TEX), so they cost nothing until the
player nears an entrance. `megaTileLight` is the same subway tile
with its levels lifted for the main station walls; the as-scanned
dark mosaic dresses wainscots, shafts and the emergency passages.

Usage: python3 scripts/subway-megascans.py [downloadDir]
"""
import base64, io, json, re, sys, zipfile
from pathlib import Path
from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parent.parent
DL = Path(sys.argv[1] if len(sys.argv) > 1 else
          Path.home() / 'workspace/browser_downloads/sess-2701039405')

# key -> (zip glob, base px, brightness lift, saturation)
SETS = {
    'megaTile':      ('*subway_tiles*', 512, 1.0, 1.0),
    'megaTileLight': ('*subway_tiles*', 512, 1.85, 0.82),
    'megaConcrete':  ('*smooth_concrete*', 512, 1.0, 1.0),
    'megaPavement':  ('*smooth_concrete*', 512, 1.3, 0.32),
    'megaAsphalt':   ('*asphalt*', 384, 1.0, 1.0),
    'megaBrick':     ('*red_brick*', 384, 0.92, 1.0),
    'megaMetal':     ('*corrugated_metal*', 512, 1.0, 1.0),
}

def member(zf, suffix):
    for name in zf.namelist():
        if name.endswith(suffix):
            return Image.open(io.BytesIO(zf.read(name))).convert('RGB')
    return None

def webp(im, quality):
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=quality, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()

def square(im, px):
    # Corrugated sheet is 2:1; crop the centre square so world-scale
    # UVs stay uniform on merged boxes.
    w, h = im.size
    side = min(w, h)
    im = im.crop(((w - side) // 2, (h - side) // 2,
                  (w + side) // 2, (h + side) // 2))
    return im.resize((px, px), Image.LANCZOS)

out = {}
for key, (glob, px, lift, sat) in SETS.items():
    zips = sorted(DL.glob(glob + '.zip'))
    if not zips:
        sys.exit(f'missing download for {key}: {glob} in {DL}')
    with zipfile.ZipFile(zips[0]) as zf:
        base = square(member(zf, '_BaseColor.jpg'), px)
        ao = member(zf, '_AO.jpg')
        if ao is not None:
            ao = square(ao, px)
            # Bake AO at 65% strength: full AO double-darkens under
            # the game's point lights.
            base = Image.blend(base, Image.composite(
                base, Image.new('RGB', base.size, (0, 0, 0)),
                ao.convert('L')), 0.65)
        if lift != 1.0:
            base = ImageEnhance.Brightness(base).enhance(lift)
        if sat != 1.0:
            base = ImageEnhance.Color(base).enhance(sat)
        normal = square(member(zf, '_Normal.jpg'), px)
        rough = square(member(zf, '_Roughness.jpg'), 256)
    out[key] = {'base': webp(base, 82), 'normal': webp(normal, 80),
                'rough': webp(rough, 78)}
    print(key, {k: len(v) // 1024 for k, v in out[key].items()}, 'KB')

path = ROOT / 'src/expansion/subway-assets.js'
src = path.read_text()
m = re.search(r'export const SUBWAY_TEX = (\{.*\})\n', src)
if not m:
    sys.exit('SUBWAY_TEX line not found')
tex = json.loads(m.group(1))
tex.update(out)
line = 'export const SUBWAY_TEX = ' + json.dumps(tex, separators=(',', ':')) + '\n'
path.write_text(src[:m.start()] + line + src[m.end():])
print('SUBWAY_TEX keys:', ', '.join(sorted(tex)))
print('subway-assets.js now', path.stat().st_size // 1024, 'KB')

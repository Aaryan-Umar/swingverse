#!/usr/bin/env python3
"""Encode method A/B/C/D suit geometry + atlases into lazy JS modules.

Geometry: out/methods/<m>/<person>.npz -> src/player/suit-shell-<m>-<person>.js
(same deflate layout as suit-shell.js decode). Atlases (b/c/d):
out/methods/<m>/atlas-{albedo,normal}.png -> src/player/ffh-data-<m>.js
(WebP base64 1024 + 512, same shape as ffh-data.js). Method A has no
atlas: its panels are drawn in the shader (layers.js ffhPanel).
"""
import io, os, struct, zlib
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
METHODS = ['a', 'b', 'c', 'd']

def encode_geometry(method, person):
    d = np.load(os.path.join(ROOT, 'out/methods', method, person + '.npz'))
    Pts, N, tris, JI, JW, kind = d['Pts'], d['N'], d['tris'], d['JI'], d['JW'], d['kind']
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(JW * 255), 0, 255).astype(np.uint8)
    blob = b''.join(a.tobytes() for a in
                    (pos, nor, JI.astype(np.uint8), wgt, kind.astype(np.uint8),
                     tris.astype('<u2')))
    blob = struct.pack('<II', len(Pts), len(tris)) + zlib.compress(blob, 9)
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, f'{method}-{person}.bin')
    with open(out, 'wb') as f:
        f.write(blob)
    return len(blob)

def webp_bytes(img, size, quality):
    buf = io.BytesIO()
    img.resize((size, size), Image.LANCZOS).save(buf, 'WEBP', quality=quality)
    return buf.getvalue()

def encode_atlas(method):
    base = os.path.join(ROOT, 'out/methods', method)
    albedo = Image.open(os.path.join(base, 'atlas-albedo.png')).convert('RGB')
    normal = Image.open(os.path.join(base, 'atlas-normal.png')).convert('RGBA')
    outdir = os.path.join(ROOT, 'src/player/suit-data')
    os.makedirs(outdir, exist_ok=True)
    total = 0
    for name, img in (('albedo', albedo), ('normal', normal)):
        for size in (1024, 512):
            data = webp_bytes(img, size, 82)
            with open(os.path.join(outdir, f'ffh-{method}-{name}{size}.webp'), 'wb') as f:
                f.write(data)
            total += len(data)
    return total

if __name__ == '__main__':
    for m in METHODS:
        for p in PEOPLE:
            print(m, p, encode_geometry(m, p), 'bytes')
        if m != 'a':
            print(m, 'atlas files', encode_atlas(m), 'bytes')

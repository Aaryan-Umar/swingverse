#!/usr/bin/env python3
"""Method track 5: refine FFH A Silk + new FFH E Shader geometry.

  python3 scripts/suit-bake/method-refine.py [--people a,b] [--atlas-only]

Outputs (isolation: nothing under src/ is touched; the coordinator
integrates per out/methods/refine/DESIGN.md):
  out/methods/refine/a/<person>.npz   A refined geometry
  out/methods/refine/e/<person>.npz   E Shader geometry
  out/methods/refine/{a,e}-<person>.bin  suit-data bins, ready to copy
                                      over / beside src/player/suit-data/
  out/methods/refine/{b,c,d}-atlas-albedo.png
                                      B/C/D quick-win atlas copies
                                      (angular lens stamp; C emblem)
  out/methods/refine/measurements.json

A refined = method A exactly (shared anatomical torso transform,
athletic macros, ellipsoid mask, boot tube, shooter bands) except:
  * mask ellipsoid deformed into jaw planes -- flattened side jaw
    planes angled in z (narrow chin front, wider jaw angle back),
    chin protrusion, flattened jaw underside, slightly narrower
    cranium (83mm half-width vs 86);
  * round lens ellipsoid caps replaced by angular teardrop caps
    (polygon from method-shader.py LENS) sitting proud of the mask,
    black rim cap behind, both following the mask surface.
Panel colour changes (B emblem/webbing, angular lens paint) live in
the shader: method-shader.py panel() / ffh-panel-refine.glsl.

E Shader = the untouched MakeHuman mesh: same transfer as A, but no
surface removed and nothing appended -- natural head (jaw, nose, ears
under cloth), natural feet/shins; the whole design including angular
lenses and the diagonal boot cuff is bind-space SDF in the shader.
Only the uniform 2.5mm cloth offset A also applies.
"""
import argparse, importlib.util, json, os, struct, sys, zlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
OUT = os.path.join(ROOT, 'out', 'methods', 'refine')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


A = load('method_a', os.path.join(HERE, 'method-a.py'))
SH = load('method_shader', os.path.join(HERE, 'method-shader.py'))
PAR = A.VARIANTS['final']
MASK_C = np.array([0.0, 1622.0, 14.0])
MASK_R = np.array([83.0, 112.0, 100.0])   # A was (86, 118, 100) @1618


def ss(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def jaw_mask(Pts, tris, Wn, kind, bones):
    """Ellipsoid mask deformed into jaw planes (mm deformation field)."""
    head, neck = bones.index('head'), bones.index('neck_01')
    pts, t = A.ellipsoid(MASK_C, MASK_R, nu=48, nv=36,
                         rot_x=PAR['mask_tilt'])
    p = pts * 1000
    x, y, z = p[:, 0].copy(), p[:, 1].copy(), p[:, 2].copy()
    jaw = ss(1595, 1520, y)                       # 0 cheek -> 1 jaw
    # Side jaw plane: max half-width profile, angled in z.
    hw = np.interp(y, [1498, 1515, 1540, 1565, 1595, 1620],
                   [42, 47, 55, 65, 76, 83])
    hw = hw + jaw * (11 * ss(20, -60, z) - 6 * ss(30, 90, z))
    over = np.abs(x) > hw
    x[over] = np.sign(x[over]) * (hw[over] +
                                  (np.abs(x[over]) - hw[over]) * 0.12)
    # Cheek plane: flatten the front-side diagonal below the lenses.
    diag = np.abs(x) + 0.55 * np.maximum(z, 0)
    lim = 120 - 16 * jaw
    over = (diag > lim) & (y < 1620) & (z > 0)
    shrink = np.where(over, lim / np.maximum(diag, 1), 1.0)
    x *= shrink
    z = np.where(over, z * (0.55 + 0.45 * shrink), z)
    # Chin protrusion + flattened jaw underside at the front, so the
    # mask reads as a jaw over the neck instead of an egg overhang.
    chin = np.exp(-(x / 34) ** 2) * ss(1570, 1535, y) * ss(1492, 1518, y)
    z = z + 11 * chin * ss(20, 70, z)
    under = (y < 1520) & (z > 0)
    y = np.where(under, 1520 - (1520 - y) * (1 - 0.45 * ss(0, 80, z)), y)
    pts = np.stack([x, y, z], 1) / 1000
    f = np.clip((MASK_C[1] - 55 - pts[:, 1] * 1000) / 70, 0, 1)
    W = np.zeros((len(pts), Wn.shape[1]))
    W[:, head] = 1 - 0.45 * f
    W[:, neck] = 0.45 * f
    return A.append(Pts, tris, Wn, kind, pts, t, W, MASK)


def lens_cap(side, scale, lift, bulge):
    """Angular teardrop cap following the mask ellipsoid surface.

    Rings of the LENS polygon scaled toward its centroid; z from the
    ellipsoid equation in mask-local space, then tilt + centre."""
    poly = np.array(SH.LENS, float)
    cen = np.array([0.0, 2.0])
    poly = cen + (poly - cen) * scale
    # Subdivide boundary for a smooth rim silhouette.
    bnd = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        for k in range(4):
            bnd.append(a + (b - a) * k / 4)
    bnd = np.array(bnd)
    rings = [0.0, 0.38, 0.72, 1.0]
    pts = []
    for r in rings:
        ring = cen + (bnd - cen) * r if r else cen[None, :]
        for u, v in ring:
            lx = side * (SH.LENS_C[0] + u)
            ly = SH.LENS_C[1] + v - MASK_C[1]
            q = (lx / MASK_R[0]) ** 2 + (ly / MASK_R[1]) ** 2
            lz = MASK_R[2] * np.sqrt(max(0.02, 1 - q)) + lift + \
                bulge * (1 - r * r)
            # Jaw deformation barely touches the lens band; ignore it.
            c, s = np.cos(PAR['mask_tilt']), np.sin(PAR['mask_tilt'])
            wy = MASK_C[1] + ly * c - lz * s
            wz = MASK_C[2] + ly * s + lz * c
            pts.append([lx, wy, wz])
    pts = np.array(pts) / 1000
    nb = len(bnd)
    tris = []
    for i in range(nb):                     # centre fan
        tris.append([0, 1 + (i + 1) % nb, 1 + i] if side > 0 else
                    [0, 1 + i, 1 + (i + 1) % nb])
    for ri in range(len(rings) - 2):
        a0 = 1 + ri * nb
        b0 = a0 + nb
        for i in range(nb):
            j = (i + 1) % nb
            quad = [a0 + i, a0 + j, b0 + j, b0 + i]
            if side < 0:
                quad = quad[::-1]
            tris += [[quad[0], quad[1], quad[2]],
                     [quad[0], quad[2], quad[3]]]
    return pts, tris


def mask_skirt(Pts, tris, Wn, kind, bones):
    """Tapered cone from the jaw down over the neck top, so the mask
    merges into the traps instead of hovering over a shadow notch.
    Open bottom ring sits inside the trap surface (mask hem seam)."""
    head, neck = bones.index('head'), bones.index('neck_01')
    rings = [(1542, 14, 52, 80), (1520, 16, 53, 70), (1500, 18, 55, 60),
             (1480, 16, 60, 53), (1452, 6, 68, 52)]
    seg, pts, W = 40, [], []
    for ri, (y, cz, rx, rz) in enumerate(rings):
        for i in range(seg):
            a = 2 * np.pi * i / seg
            # Front of the hem drops to meet the chest (no hollow slit
            # under the skirt front); sides/back sink into the traps.
            drop = (0, 0, 4, 12, 26)[ri] * max(np.sin(a), 0) ** 2
            pts.append([rx * np.cos(a), y - drop, cz + rz * np.sin(a)])
            w = np.zeros(Wn.shape[1])
            f = ri / (len(rings) - 1)
            w[head], w[neck] = 1 - 0.75 * f, 0.75 * f
            W.append(w)
    t = []
    for r in range(len(rings) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            a, b = r * seg + i, r * seg + j
            t += [[a, b, b + seg], [a, b + seg, a + seg]]
    return A.append(Pts, tris, Wn, kind, np.array(pts) / 1000, t,
                    np.array(W), MASK)


def angular_lenses(Pts, tris, Wn, kind, bones):
    head = bones.index('head')
    for side in (1, -1):
        # Rim cap (larger, lower) then white cap proud of it. The
        # shader paints rim/white by the same polygon SDF.
        for scale, lift, bulge in ((1.20, 0.7, 1.0), (1.0, 1.6, 3.4)):
            pts, t = lens_cap(side, scale, lift, bulge)
            Pts, tris, Wn, kind = A.append(Pts, tris, Wn, kind, pts, t,
                                           {head: 1.0}, MASK)
    return Pts, tris, Wn, kind


def finish(Pts, tris, Wn, kind, bones, rig_names):
    N = A.normals(Pts, tris)
    rig_index = {n: i for i, n in enumerate(rig_names)}
    order = np.argsort(-Wn, 1)[:, :4]
    JW = np.take_along_axis(Wn, order, 1)
    JW /= JW.sum(1, keepdims=True)
    JI = np.vectorize(lambda k: rig_index[A.P.MAP[bones[k]]])(order)
    return (Pts.astype(np.float32), N.astype(np.float32),
            tris.astype(np.int32), JI.astype(np.uint8),
            JW.astype(np.float32), kind.astype(np.uint8))


def build_both(person_id, rig, names):
    """One transfer -> A-refined and E geometry."""
    macro = A.config(person_id, PAR['athletic'])
    Pts0, tris0, Wn0, bones, dominant = A.transfer(macro, rig, PAR)

    # ---- E Shader: untouched mesh, no surface dropped or appended.
    # (Verts in no body triangle are MakeHuman helpers; removing those
    # orphans is bookkeeping, not surface editing.)
    kind_e = A.classify(Pts0, dominant, 400)
    used_e = sorted({i for t in tris0 for i in t})
    remap_e = -np.ones(len(Pts0), int)
    remap_e[used_e] = np.arange(len(used_e))
    tris_e = remap_e[tris0]
    Wn_e = A.smooth_weights(Wn0[used_e], tris_e)
    Pts_e = Pts0[used_e] + A.normals(Pts0[used_e], tris_e) * 0.0025
    Pts_e[:, 1] = np.maximum(Pts_e[:, 1], 0.002)
    e = finish(Pts_e, tris_e, Wn_e, kind_e[used_e], bones, names)

    # ---- A refined: A's build with jaw mask + angular lenses.
    kind = A.classify(Pts0, dominant, PAR['boot_top'])
    y = Pts0[:, 1] * 1000
    drop = (dominant == 'head') | \
        ((kind == BOOT) & (y < PAR['boot_top'] - 8))
    tris = tris0[~drop[tris0].any(1)]
    used = sorted({i for t in tris for i in t})
    remap = -np.ones(len(Pts0), int)
    remap[used] = np.arange(len(used))
    Pts, Wn, kind = Pts0[used], Wn0[used], kind[used]
    tris = remap[tris]
    Wn = A.smooth_weights(Wn, tris)
    Pts = Pts + A.normals(Pts, tris) * 0.0025
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    Pts, tris, Wn, kind = jaw_mask(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = mask_skirt(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = angular_lenses(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = A.boots(Pts, tris, Wn, kind, bones, rig, PAR)
    Pts, tris, Wn, kind = A.shooter_bands(Pts, tris, Wn, kind, bones, rig)
    a = finish(Pts, tris, Wn, kind, bones, names)
    return a, e


def encode_bin(geom, path):
    """Same deflate layout as scripts/suit-bake/encode-methods.py."""
    Pts, N, tris, JI, JW, kind = geom
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(JW * 255), 0, 255).astype(np.uint8)
    blob = b''.join(arr.tobytes() for arr in
                    (pos, nor, JI.astype(np.uint8), wgt,
                     kind.astype(np.uint8), tris.astype('<u2')))
    blob = struct.pack('<II', len(Pts), len(tris)) + zlib.compress(blob, 9)
    with open(path, 'wb') as f:
        f.write(blob)
    return len(blob)


def measure(geom, variant):
    Pts, N, tris, JI, JW, kind = geom
    mm = Pts * 1000
    out = {'verts': len(Pts), 'tris': len(tris),
           'height_mm': round(float(mm[:, 1].max() - mm[:, 1].min()))}

    def width(y, kinds, dy=14, xmax=1e9):
        sel = (np.abs(mm[:, 1] - y) < dy) & np.isin(kind, kinds) & \
            (np.abs(mm[:, 0]) < xmax)
        if sel.sum() < 3:
            return None
        return {'w': round(float(mm[sel, 0].max() - mm[sel, 0].min())),
                'z': [round(float(mm[sel, 2].min())),
                      round(float(mm[sel, 2].max()))]}
    out['head_w_1620'] = width(1620, [MASK])
    out['jaw_w_1560'] = width(1560, [MASK])
    out['jaw_w_1530'] = width(1530, [MASK])
    out['neck_w_1475'] = width(1475, [MASK, TORSO], dy=10, xmax=95)
    out['chest_w_1300'] = width(1300, [TORSO], dy=25, xmax=260)
    out['waist_w_1100'] = width(1100, [TORSO], dy=25, xmax=260)
    out['shoulders_w_1389'] = width(1389, [TORSO, ARM, MASK], dy=25)
    # Chin: frontmost mask point in the jaw band.
    sel = (kind == MASK) & (mm[:, 1] > 1495) & (mm[:, 1] < 1560) & \
        (np.abs(mm[:, 0]) < 30)
    if sel.any():
        i = np.argmax(mm[sel, 2])
        out['chin'] = {'y': round(float(mm[sel, 1][i])),
                       'z': round(float(mm[sel, 2][i]))}
    if variant == 'a':
        # Lens cap extent: mask verts proud of the ellipsoid front in
        # the lens band (caps sit at z above the mask surface).
        sel = (kind == MASK) & (mm[:, 1] > 1585) & (mm[:, 1] < 1680) & \
            (np.abs(mm[:, 0]) > 8) & (np.abs(mm[:, 0]) < 80) & \
            (mm[:, 2] > 92)
        if sel.any():
            out['lens_cap_region'] = {
                'x': [round(float(mm[sel, 0].min())),
                      round(float(mm[sel, 0].max()))],
                'y': [round(float(mm[sel, 1].min())),
                      round(float(mm[sel, 1].max()))],
                'z_max': round(float(mm[sel, 2].max()))}
    return out


# ---- B/C/D quick wins: stamp the angular lens into atlas copies ----
def stamp_lens(img, grow=0.0):
    """Paint black-rim angular lenses into the mask chart
    (768,800,256,224; headArc -283..283, y 1760..1480)."""
    img = img.copy()
    px, py = np.meshgrid(np.arange(768, 1024), np.arange(800, 1024))
    arc = (px - 768) / 256 * 566 - 283
    y = 1760 - (py - 800) / 224 * 280
    # arc -> bind |x| near the lens (dArc/dx ~ 0.82 there).
    sd = SH.lens_sdf(np.abs(arc) / 0.82, y)
    rim = (sd < 4.5 + grow) & (y > 1570) & (y < 1700)
    white = (sd < 0.6 + grow * 0.7) & (y > 1570) & (y < 1700)
    img[py[rim], px[rim]] = [10, 10, 14]
    g = 232 + 22 * SH.ss(-26, 30, y - SH.LENS_C[1])
    img[py[white], px[white]] = np.stack(
        [g[white], g[white] + 3, np.minimum(255, g[white] + 8)], 1)
    return img


def stamp_emblem_c(img):
    """C's chest emblem renders as a washed grey butterfly; restamp
    B's gunmetal spider over a feathered clean red patch (torso chart)."""
    img = img.copy()
    px, py = np.meshgrid(np.arange(150, 370), np.arange(20, 200))
    arc = (px / 1024 * 1162 - 581) + 290    # front-relative arc mm
    y = 1520 - py / 400 * 690
    # Base = C's own red, heavily blurred so the old emblem dissolves
    # but the mottled tone/webbing family stays.
    from PIL import ImageFilter
    blurred = np.asarray(Image.fromarray(
        np.clip(img, 0, 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(7))).astype(float)
    col = blurred[py, px].copy() * np.array([1.04, 0.78, 0.84])
    sd = SH.spider_sdf(arc, y, 1352, 0.50)
    edge = sd < 2.2
    col[edge] = col[edge] * 0.3 + SH.SILVER * 0.7
    col[sd < 0.9] = SH.GUNMETAL
    # Feather the patch into C's own red so no rectangle edge shows.
    feather = SH.ss(96, 58, np.abs(arc)) * SH.ss(1258, 1282, y) * \
        SH.ss(1452, 1428, y)
    orig = img[py, px]
    img[py, px] = orig * (1 - feather[..., None]) + \
        col * feather[..., None]
    return img


def atlas_quick_wins():
    for m in 'bcd':
        src = os.path.join(ROOT, 'out', 'methods', m, 'atlas-albedo.png')
        img = np.asarray(Image.open(src).convert('RGB')).astype(float)
        img = stamp_lens(img, grow=3.0 if m == 'd' else 0.0)
        if m == 'c':
            img = stamp_emblem_c(img)
        path = os.path.join(OUT, f'{m}-atlas-albedo.png')
        Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path)
        print('atlas', path, os.path.getsize(path), 'bytes')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--people', default=','.join(PEOPLE))
    ap.add_argument('--atlas-only', action='store_true')
    ap.add_argument('--skip-atlas', action='store_true')
    ap.add_argument('--mpfb', default=os.path.expanduser(
        '~/workspace/tools/mpfb2/src/mpfb/data'))
    ap.add_argument('--rig', default=os.path.join(ROOT, 'out/scans/Carla.glb'))
    args = ap.parse_args()
    os.makedirs(os.path.join(OUT, 'a'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'e'), exist_ok=True)
    if args.atlas_only:
        atlas_quick_wins()
        return
    A.P.DATA = args.mpfb
    j, bin_ = A.P.read_glb(args.rig)
    names, world, rig = A.P.rig_joints(j, bin_)
    report = {}
    for person_id in args.people.split(','):
        a, e = build_both(person_id, rig, names)
        report[person_id] = {}
        for variant, geom in (('a', a), ('e', e)):
            Pts, N, tris, JI, JW, kind = geom
            npz = os.path.join(OUT, variant, person_id + '.npz')
            np.savez_compressed(npz, Pts=Pts, N=N, tris=tris, JI=JI,
                                JW=JW, kind=kind)
            size = encode_bin(geom, os.path.join(
                OUT, f'{variant}-{person_id}.bin'))
            m = measure(geom, variant)
            m['bin_bytes'] = size
            report[person_id][variant] = m
            print(variant, person_id, len(Pts), 'verts', len(tris),
                  'tris', size, 'bin bytes')
            print(' ', json.dumps(m))
    with open(os.path.join(OUT, 'measurements.json'), 'w') as f:
        json.dump(report, f, indent=1)
    if not args.skip_atlas:
        atlas_quick_wins()


if __name__ == '__main__':
    main()

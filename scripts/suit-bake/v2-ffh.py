#!/usr/bin/env python3
"""V2 Far From Home suit painter (FFH only).

  python3 scripts/suit-bake/v2-ffh.py --iter N [--render]
  python3 scripts/suit-bake/v2-ffh.py --final [--render]

paint() -> (atlas, height, rough) float32 numpy:
  atlas 2048x2048x3, height/rough 2048x2048, anatomical chart layout
  identical to method-q-suits.paint / detail-*.py (1024 layout x2):
  torso (0,0,2048,800), legs (0,800,512,800)+(512,800,512,800),
  arms (1024,800,1024,800), boot foot (0,1600,1024,448),
  glove (1024,1600,512,448), mask (1536,1600,512,448).
  Chart coordinates follow method-gentex.ffh_uv (torso bArc -581..581
  front -290/back +291, y 1520..830; arm |x| 130..650, az pi..-pi;
  leg angle/y 980..120; glove |x| 430..660 y 1120..840;
  boot x -210..210 z 180..-180; mask headArc -283..283 y 1760..1480).

Reference: Nathan's FFH turnaround + front view (measured visually,
no copied textures). Corrections vs approved Q: red stops at the
deltoid (black upper arm), charcoal ribbed/mesh black panels instead
of flat blue-black, small silver-outlined chest spider, tall white
back spider, wide red waist belt with black hip pouches, thin
diagonal double forearm stripes, red fingers/boots, fine pale radial
webbing, panel piping + dashed stitching. Angular lenses are
shader-drawn (black frame); render() overlays them like
method-q-suits.render. The game shader applies sat 1.22 / contrast
1.10 for V2, so the atlas itself is only mildly graded; render()
applies that grade to the preview only.
"""
import argparse, importlib.util, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

def _mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod

G = _mod('method_gentex', os.path.join(ROOT, 'scripts/suit-bake/method-gentex.py'))
L = _mod('method_lens', os.path.join(ROOT, 'scripts/suit-bake/method-lens.py'))
ss, mix = G.ss, G.mix

# Iteration parameters; each entry is the full parameter set rendered
# as v2-ffh-iter<N>-*.png. Final = last entry.
BASE = dict(
    red=(.66, .032, .042), red_dark=(.50, .022, .030),
    black=(.052, .052, .060), black2=(.085, .085, .095),
    panel_w=1.00, panel_bottom=942., belt_y=1018., belt_h=17.,
    arm_cap=252., cap_top=46., band_ax=408., band_w=11.,
    chest_scale=.30, chest_cy=1366., back_scale=.80, back_cy=1312.,
    web_alpha=.34, web_spacing=38., mask_web=.38, rib=.16,
    stitch=.30, boot_top=402., finger_x=548., arm_finger_x=999.,
    mesh=.30, diag_amp=30., shoulder_seam=1, thigh_stitch=1,
    waist_w=0., chest_spread=.92, back_spread=1.18, cap_edge=.7,
    edge_top=9999., chest_w=0., boot_web=.30, jaw_stitch=1,
    weave_black=.035, pouch_w=1.0, rib_freq=1.05, bottom_slope=.52,
    pouch_h=34., yoke_y=1396., arm_rib=1.0, stitch_top=1460.,
    back_style=0, yoke_smooth=0, leg_irreg=0.,
)
ITERS = {1: dict(BASE)}
# iter2: wider waist panel, bigger emblems, thinner forearm bands,
# subtler webbing, lifted charcoal, deeper crimson, shorter belt
# point, red fingers from further back on the glove chart.
ITERS[2] = dict(BASE, red=(.60, .027, .037), red_dark=(.45, .020, .028),
    black=(.066, .066, .074), black2=(.105, .105, .115),
    panel_w=1.10, panel_bottom=970., arm_cap=246., cap_top=38.,
    band_ax=392., band_w=7.5, chest_scale=.42, chest_cy=1354.,
    back_scale=1.02, back_cy=1296., web_alpha=.25, web_spacing=43.,
    mask_web=.27, rib=.11, stitch=.22, finger_x=522.,
    arm_finger_x=546., mesh=.17, diag_amp=15., shoulder_seam=0,
    thigh_stitch=0, waist_w=16., chest_spread=1.12, back_spread=1.30,
    cap_edge=.35)
# iter3: kill deltoid black bar (cap-boundary piping), wider chest
# panel, smaller pouches, finer/subtler mask+boot webbing, less arm
# pinstriping, fingers red from knuckle, emblem tweaks.
ITERS[3] = dict(ITERS[2], red=(.58, .025, .035),
    black=(.074, .074, .082), black2=(.115, .115, .125),
    arm_finger_x=530., finger_x=508., band_w=6.2,
    chest_scale=.385, back_scale=.96, back_cy=1300., back_spread=1.14,
    mask_web=.20, rib=.14, mesh=.10, edge_top=1352., chest_w=20.,
    boot_web=.20, jaw_stitch=0, weave_black=.015, pouch_w=.78)
# iter4: longer top deltoid cap, straighter forearm stripes, softer
# webbing/ribbing, sharper belt point, smaller pouches, smoother
# back yoke, fingers red earlier on glove chart.
ITERS[4] = dict(ITERS[3], arm_cap=258., cap_top=54., diag_amp=8.,
    web_alpha=.21, web_spacing=46., rib=.10, rib_freq=.82,
    bottom_slope=.78, panel_bottom=978., pouch_h=25., pouch_w=.68,
    yoke_y=1388., finger_x=486., arm_finger_x=524.)
# iter5: back-spider legs reach up, arm ribbing halved (side zebra),
# trap stitch scratches removed, hand red starts at knuckles.
ITERS[5] = dict(ITERS[4], arm_rib=.45, stitch_top=1395.,
    finger_x=500., arm_finger_x=536., back_cy=1292.)
# iter6 (coordinator fix): back spider rebuilt as the turnaround's
# tall narrow emblem -- ~1.5x taller (scale .96->1.45), centred
# lower on the mid-back (cy 1292->1224), big head/abdomen, thin
# long angular legs in two paired strokes per side instead of the
# wide thick-legged tarantula; width deliberately narrowed
# (spread 1.14->.82) to the reference proportions. Back yoke gets
# a shaped, sharply-piped edge (centre dip, rising over the
# shoulder blades) instead of the 44mm soft fade that blotched
# over the traps/shoulders. Leg (and mildly torso) ribbing phase
# is warped + amplitude-modulated so the stripes stop reading as
# perfectly regular bands.
ITERS[6] = dict(ITERS[5], back_scale=1.45, back_cy=1224.,
    back_spread=.82, back_style=1, yoke_smooth=1, leg_irreg=.8)
# iter7: iter6 emblem read as a narrow stick figure (legs hugging
# the body, straight up) and the yoke centre dip was a pointy
# tongue. Wider angular leg strokes + larger body (style 2,
# scale 1.52/spread 1.10/cy 1216), shallower/wider yoke dip,
# sharper cap lateral fade, stronger rib irregularity.
ITERS[7] = dict(ITERS[6], back_scale=1.52, back_cy=1216.,
    back_spread=1.10, back_style=2, yoke_smooth=2, leg_irreg=1.6)
# iter8: back emblem rebuilt (style 3) after iter7 read as a
# stick figure with a detached round head. Connected oval
# cephalothorax + larger oval abdomen (overlapping, waist bridge),
# four thick tapered jointed legs per side fanning up/out/down,
# large and centred on the black back panel.
ITERS[8] = dict(ITERS[7], back_scale=1.50, back_cy=1226.,
    back_spread=1.0, back_style=3)
# iter9: iter8's atlas tarantula compressed ~2.5x horizontally in
# the render (chart arc -> projected x is tan-like), so the body
# read as a narrow slug and the legs as straight spears. Style 4
# is designed in projected space: much wider oval body in chart
# units, shorter leg fan with pronounced elbows, centred lower
# (cy 1226->1208, the black panel's centre).
ITERS[9] = dict(ITERS[8], back_cy=1208., back_style=4)
# iter10: iter9 legs read jointed/thick/tapered and the fan size
# is right, but the body was still a narrow column (abdomen ~27px
# wide vs ~60px tall in the back render) with a spiky point.
# Style 5 widens both ovals ~1.55x in chart units (abdomen rx
# 26->40, cephalothorax 21->32, waist bridge to match) and makes
# the abdomen point a short wide teardrop; legs unchanged except
# the third tip eased out so it hooks less vertically.
ITERS[10] = dict(ITERS[9], back_style=5)
# iter11: iter10 overshot -- ovals merged into one beetle blob
# (waist pinch lost) and the wide body swallowed the lower leg
# roots, leaving stub legs. Style 6 sits between iter9/10:
# intermediate oval widths, slimmer waist bridge, ovals barely
# overlapping so the hourglass pinch reads, leg fan widened via
# back_spread 1.08 and lower legs thickened.
ITERS[11] = dict(ITERS[10], back_style=6, back_spread=1.08)
# iter12 (polish): iter11 read as a proper large spider, but the
# abdomen was no wider than the cephalothorax, the waist pinch
# was weak, the abdomen point spiky, and the top tips touched
# the red yoke. Style 7: abdomen rx 33->36, cephalothorax
# 26->24, slimmer waist bridge, shorter/blunter point, spread
# 1.08->1.05 with top tips eased in, bottom legs lengthened.
ITERS[12] = dict(ITERS[11], back_style=7, back_spread=1.05)
FINAL_ITER = 12  # updated as iterations are added

def seg_d(px, py, ax, ay, bx, by):
    return G.seg_d(px, py, ax, ay, bx, by)

def taper_d(px, py, ax, ay, bx, by, ra, rb):
    """Tapered-capsule SDF approx: segment distance minus the
    radius interpolated at the closest point (ra at A, rb at B),
    so legs are thick at the root and pointed at the tip."""
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - vx * t, py - ay - vy * t) - (ra + (rb - ra) * t)

def spider_ffh(px, py, cy, scale, spread=1.0, back=False, style=0):
    """FFH emblem SDF (mm): compact body, angular jointed legs.
    Chest version is narrow/tall, back version spread wider.
    back style 1 = turnaround emblem: tall/narrow, large round
    head over a pointed hexagonal abdomen, legs as two thin long
    angular paired strokes per side (top tips up, bottom tips
    pointed down), not a horizontal tarantula."""
    x = np.abs(px) / (scale * spread)
    y = (py - cy) / scale
    if back and style in (3, 4, 5, 6, 7):
        # Turnaround back spider, rebuilt: cephalothorax oval
        # (upper, smaller) overlapping a larger abdomen oval
        # (lower, tapering to a point) with a waist bridge, so the
        # body is one connected hourglass -- no detached head.
        # Four legs per side, each two tapered segments with a
        # clear elbow, fanning up / up-out / out-down / down.
        # Body uses bx (spread-free); legs use x so back_spread
        # can widen/narrow the leg fan without fattening the body.
        # Style 4 coordinates are pre-distorted for the chart arc
        # -> projected-x compression, so the rendered body is a
        # wide oval and the elbows stay bent on the model.
        bx = np.abs(px) / scale
        if style == 3:
            ceph, abd = (15, 38, 26), (19, -28, 48)
            waist, point = (34, -2, 8.5, 9.5), (-52, -90, 13, 1.2)
            legs = [  # (root, elbow, tip, r_root, r_elbow, r_tip)
                ((9, 44), (34, 58), (48, 88), 7.0, 5.2, 1.2),
                ((13, 26), (42, 36), (62, 52), 7.0, 5.2, 1.2),
                ((14, -4), (44, -12), (62, -34), 7.0, 5.2, 1.2),
                ((11, -34), (36, -56), (44, -92), 6.6, 5.0, 1.2)]
        else:
            legs = [
                ((14, 44), (44, 61), (54, 92), 6.5, 4.8, 1.1),   # up
                ((16, 24), (50, 35), (59, 56), 6.5, 4.8, 1.1),   # up/out
                ((17, -4), (50, -13), (59, -39), 6.5, 4.8, 1.1),  # out/down
                ((15, -35), (43, -56), (50, -93), 6.2, 4.6, 1.1)]  # down
            if style == 4:
                ceph, abd = (21, 34, 28), (26, -30, 42)
                waist, point = (36, -6, 14, 16), (-52, -84, 17, 1.5)
            elif style == 5:  # wide ovals, short teardrop point
                ceph, abd = (32, 34, 28), (40, -30, 42)
                waist, point = (36, -6, 22, 24), (-48, -80, 24, 2.0)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.5, 4.8, 1.1)
            elif style == 6:  # hourglass pinch, thicker lower legs
                ceph, abd = (26, 36, 26), (33, -32, 40)
                waist, point = (38, -8, 16, 18), (-52, -84, 20, 1.8)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.8, 5.2, 1.3)
                legs[3] = ((15, -35), (43, -56), (50, -93), 6.8, 5.4, 1.4)
            else:  # style 7: abdomen dominant, pinch, blunt point
                ceph, abd = (24, 36, 26), (36, -32, 40)
                waist, point = (38, -8, 14.5, 16.5), (-54, -82, 19, 2.2)
                legs[0] = ((14, 44), (44, 61), (53, 90), 6.5, 4.8, 1.1)
                legs[1] = ((16, 24), (50, 35), (58, 55), 6.5, 4.8, 1.1)
                legs[2] = ((17, -4), (50, -13), (61, -36), 6.8, 5.2, 1.3)
                legs[3] = ((15, -35), (44, -58), (51, -97), 6.8, 5.4, 1.4)
        d = np.minimum(
            (np.hypot(bx / ceph[0], (y - ceph[1]) / ceph[2]) - 1) * ceph[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, taper_d(bx, y, 0, waist[0], 0, waist[1],
                                  waist[2], waist[3]))
        d = np.minimum(d, taper_d(bx, y, 0, point[0], 0, point[1],
                                  point[2], point[3]))
        for (ax, ay), (ex, ey), (tx, ty), ra, re, rt in legs:
            d = np.minimum(d, taper_d(x, y, ax, ay, ex, ey, ra, re))
            d = np.minimum(d, taper_d(x, y, ex, ey, tx, ty, re, rt))
        return d * scale
    if back and style in (1, 2):
        bx = np.abs(px) / scale
        if style == 1:
            head, abd, point = (12.5, 40, 14), (16.5, -14, 34), (-26, -56, 8.5)
            legs = [  # outer stroke, then inner stroke (right side)
                (36, 80, 34, 42, 2.7), (34, 42, 20, 18, 2.7),
                (20, 18, 34, -10, 2.7), (34, -10, 36, -74, 2.5),
                (25, 64, 24, 34, 2.4), (24, 34, 13, 14, 2.4),
                (13, 14, 25, -14, 2.4), (25, -14, 26, -54, 2.2)]
        else:  # style 2: wider, more angular, larger body
            head, abd, point = (13.5, 42, 15), (17.5, -13, 35), (-28, -58, 9.5)
            legs = [
                (40, 78, 38, 42, 3.0), (38, 42, 22, 18, 3.0),
                (22, 18, 38, -10, 3.0), (38, -10, 37, -76, 2.8),
                (29, 62, 28, 34, 2.6), (28, 34, 15, 14, 2.6),
                (15, 14, 27, -14, 2.6), (27, -14, 26, -56, 2.4)]
        # head (round, upper) + abdomen (wide, tapering to a point)
        d = np.minimum(
            (np.hypot(bx / head[0], (y - head[1]) / head[2]) - 1) * head[0],
            (np.hypot(bx / abd[0], (y - abd[1]) / abd[2]) - 1) * abd[0])
        d = np.minimum(d, seg_d(bx, y, 0, point[0], 0, point[1]) - point[2])
        for ax, ay, bx2, by, w in legs:
            d = np.minimum(d, seg_d(x, y, ax, ay, bx2, by) - w)
        return d * scale
    # abdomen (lower, larger) + cephalothorax (upper, smaller)
    d = np.minimum((np.hypot(px / scale / 13, (y + 26) / 34) - 1) * 13,
                   (np.hypot(px / scale / 10, (y - 16) / 20) - 1) * 10)
    legs = [  # (x1,y1,x2,y2,width) right side, jointed pairs
        (8, 26, 34, 52, 4.6), (34, 52, 52, 34, 3.0),    # top pair up/out
        (10, 12, 44, 30, 4.6), (44, 30, 58, 8, 3.0),     # second pair
        (10, -4, 42, -8, 4.6), (42, -8, 56, -34, 3.0),  # third pair
        (8, -22, 34, -52, 4.4), (34, -52, 44, -88, 2.9)]  # long bottom pair
    if back:  # back emblem: top legs reach up, not flat across
        legs = [(8, 26, 30, 62, 4.6), (30, 62, 54, 48, 3.0),
                (10, 12, 46, 34, 4.6), (46, 34, 60, 10, 3.0),
                (10, -4, 44, -10, 4.6), (44, -10, 58, -38, 3.0),
                (8, -22, 36, -56, 4.4), (36, -56, 46, -94, 2.9)]
    for ax, ay, bx, by, w in legs:
        d = np.minimum(d, seg_d(x, y, ax, ay, bx, by) - w)
    return d * scale

def radial_web(px, py, cx, cy, spacing, spokes=16):
    return L.radial_web(px, py, cx, cy, spacing, spokes)

def grade(img, sat=1.22, contrast=1.10, pivot=.16):
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .85, .85 + (img - .85) * .45, img)
    return np.clip(img, 0, 1)

def paint(P=None):
    if P is None:
        P = ITERS[FINAL_ITER]
    S = 2
    RED = np.array(P['red'], np.float32)
    RED2 = np.array(P['red_dark'], np.float32)
    BLACK = np.array(P['black'], np.float32)
    BLACK2 = np.array(P['black2'], np.float32)
    DARK = np.array([.014, .014, .018], np.float32)
    PALE = np.array([.82, .44, .42], np.float32)
    SILVER = np.array([.72, .74, .78], np.float32)
    WHITE = np.array([.95, .95, .97], np.float32)
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), .58, np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = [v * S for v in rect]
        img[y:y+h, x:x+w] = col
        height[y:y+h, x:x+w] = hgt
        rough[y:y+h, x:x+w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w * S, dtype=np.float32)[None, :].repeat(h * S, 0)
        ys = np.linspace(y0, y1, h * S, dtype=np.float32)[:, None].repeat(w * S, 1)
        return xs, ys

    def weave(xs, ys, amp=.045):
        return (1 + amp * np.sin(xs * 2.6) * np.sin(ys * 2.6)
                + amp * .6 * np.sin(ys * .62 + np.sin(xs * .05) * 2))

    def red_cloth(xs, ys, web_cx=0., web_cy=1358., spacing=None,
                  web_mask=None, alpha=None):
        """Red suit cloth: weave, tonal variation, pale radial webbing
        with a dark groove lip (reference webbing reads light-on-red)."""
        spacing = spacing or P['web_spacing']
        alpha = P['web_alpha'] if alpha is None else alpha
        col = np.broadcast_to(RED, xs.shape + (3,)).copy()
        col *= weave(xs, ys)[..., None]
        fine = np.sin(xs * 7.3) * np.sin(ys * 7.3)
        col *= (1 + .026 * fine)[..., None]
        tone = np.sin(xs * .019 + np.sin(ys * .012) * 3) * np.sin(ys * .016)
        col *= (1 + .055 * tone)[..., None]
        hgt = .10 * fine + .07 * np.sin(xs * 2.6) * np.sin(ys * 2.6)
        web = radial_web(xs, ys, web_cx, web_cy, spacing)
        if web_mask is not None:
            web = web * web_mask
        col = mix(col, PALE, web * alpha)
        groove = np.clip(radial_web(xs - 2.0, ys - 2.0, web_cx, web_cy, spacing)
                         - web, 0, 1)
        if web_mask is not None:
            groove = groove * web_mask
        col = mix(col, RED2 * .55, groove * alpha * .8)
        hgt -= web * .75
        return col, hgt

    def black_cloth(xs, ys, rib_axis='y', mesh=True, rib_scale=1.0,
                    irreg=0.):
        """Charcoal panel cloth: horizontal ribbing + honeycomb mesh,
        clearly textured like the reference black fabric. irreg>0
        warps the rib phase and modulates its amplitude with slow
        spatial variation so stripes are not perfectly regular."""
        col = np.broadcast_to(BLACK, xs.shape + (3,)).copy()
        rib_c = ys if rib_axis == 'y' else xs
        rib_amp = 1.0
        if irreg:
            other = xs if rib_axis == 'y' else ys
            rib_c = rib_c + irreg * (
                1.15 * np.sin(other * .020 + 1.7)
                + .70 * np.sin(other * .051 + rib_c * .006)
                + .55 * np.sin(rib_c * .017 + other * .009 + 4.1))
            rib_amp = 1 - irreg * .42 * (
                .5 + .5 * np.sin(xs * .013 + 2.0) * np.sin(ys * .011))
        rib = np.sin(rib_c * P['rib_freq']) * rib_amp  # ~6mm ribs
        col *= (1 + P['rib'] * rib_scale * rib)[..., None]
        col *= weave(xs, ys, P['weave_black'])[..., None]
        fine = np.sin(xs * 7.3) * np.sin(ys * 7.3)
        col *= (1 + .03 * fine)[..., None]
        tone = np.sin(xs * .017 + 2) * np.sin(ys * .014)
        col *= (1 + .07 * tone)[..., None]
        # lift toward BLACK2 on rib crests so texture survives lighting
        col = mix(col, BLACK2, ss(.55, .95, rib) * .55 * rib_scale)
        hgt = .30 * rib + .08 * fine
        if mesh:
            hx = np.abs(((xs + ys * .577) % 8) - 4)
            hy = np.abs(((xs - ys * .577) % 8) - 4)
            m = ss(1.5, .45, np.minimum(hx, hy))
            col *= (1 - P['mesh'] * m)[..., None]
            hgt -= m * .38
        return col, hgt

    def stitch(col, hgt, dist, along, colr=None, strength=None):
        strength = P['stitch'] if strength is None else strength
        dash = ss(.35, .8, np.sin(along * .62)) * ss(3.4, 1.6, dist)
        groove = ss(2.4, .7, dist)
        c = colr if colr is not None else np.array([.80, .80, .84], np.float32)
        col = mix(col, c, dash * strength)
        col *= (1 - .32 * groove)[..., None]
        return col, hgt - groove * .65 + dash * .22

    # ---------------- torso ----------------
    b, y = grid(1024, 400, -581, 581, 1520, 830)
    front, back = -290., 291.
    df, db = np.abs(b - front), np.abs(b - back)
    col, hgt = black_cloth(b, y, irreg=P['leg_irreg'] * .5)
    rgh = np.full(b.shape, .66, np.float32)
    # Red front panel: wide at pecs/shoulders, tapering to waist,
    # pointed bottom over the belt (reference proportions).
    bound = np.interp(y, [830, 960, 1040, 1120, 1200, 1280, 1360, 1440, 1520],
                      [102, 110, 117, 124, 136, 153, 179, 206, 219]).astype(np.float32)
    bound = bound + P['waist_w'] * ss(1330, 1120, y) \
        + P['chest_w'] * ss(1240, 1380, y) * ss(1505, 1425, y)
    bound *= P['panel_w']
    bottom = P['panel_bottom'] + P['bottom_slope'] * df
    panel = ss(bound + 5, bound - 5, df) * ss(bottom - 7, bottom + 9, y)
    caps = ss(1342, 1392, y) * ss(472, 362, df)          # front shoulder caps
    if P['yoke_smooth'] == 2:  # sharper lateral cap fade, less blotch
        caps = ss(1342, 1392, y) * ss(460, 390, df)
    if P['yoke_smooth']:
        # Shaped yoke edge: shallow centre dip, rising over the
        # shoulder blades toward the deltoids, with a tight 14mm
        # transition (the old 44mm fade + 108mm lateral fade mixed
        # red/black into blotches across the traps/shoulders).
        # Style 2 shallows/widens the dip (style 1 was a pointy
        # tongue down the centre back).
        dip, dip_w, rise = (30, 95., 38) if P['yoke_smooth'] == 1 \
            else (14, 150., 26)
        yoke_edge_y = (P['yoke_y'] - dip * np.exp(-(db / dip_w) ** 2)
                       + rise * ss(130, 310, db))
        yoke = ss(yoke_edge_y - 7, yoke_edge_y + 7, y) * ss(492, 428, db)
    else:
        yoke_edge_y = np.full(b.shape, P['yoke_y'], np.float32)
        yoke = ss(P['yoke_y'], P['yoke_y'] + 44, y) * ss(476, 368, db)          # back trap yoke only
    red_mask = np.clip(panel + caps + yoke, 0, 1)
    rcol, rhgt = red_cloth(b - front, y, 0, P['chest_cy'],
                           web_mask=np.clip(panel + caps, 0, 1))
    # back yoke webbing radiates from back emblem instead
    rcol2, rhgt2 = red_cloth(b - back, y, 0, P['back_cy'], web_mask=yoke)
    rcol = mix(rcol, rcol2, yoke); rhgt = rhgt * (1 - yoke) + rhgt2 * yoke
    col = mix(col, rcol, red_mask)
    hgt = hgt * (1 - red_mask) + rhgt * red_mask
    rgh = rgh * (1 - red_mask) + .50 * red_mask
    # Panel piping (dark edge) + stitching just inside the red and
    # just outside on the black, following the panel boundary.
    edge = ss(.16, .02, np.abs(red_mask - .5)) * ss(P['edge_top'] + 22, P['edge_top'], y)
    col = mix(col, DARK, edge * .75); hgt -= edge * .6
    if P['yoke_smooth']:
        # Dark piping exactly on the shaped yoke boundary (the
        # generic edge piping above is suppressed this high, which
        # left the old yoke edge an undefined blur). Fades out
        # laterally where the yoke wraps into the shoulder caps.
        # Style 2 fades piping by the side seam (db~290); wider
        # fades wrapped a dark streak onto the front shoulder.
        ypipe = ss(9, 2.5, np.abs(y - yoke_edge_y)) * (
            ss(360, 300, db) if P['yoke_smooth'] == 2
            else ss(440, 350, db))
        col = mix(col, DARK, ypipe * .82); hgt -= ypipe * .55
    seam_d = np.abs(df - bound) * ss(980, 1060, y) * ss(1460, 1400, y)
    col, hgt = stitch(col, hgt, np.abs(df - (bound - 11)) + (1 - ss(980, 1060, y)) * 99 + ss(P['stitch_top'], P['stitch_top'] + 40, y) * 99, y)
    col, hgt = stitch(col, hgt, np.abs(df - (bound + 13)) + (1 - ss(980, 1060, y)) * 99 + ss(P['stitch_top'], P['stitch_top'] + 40, y) * 99, y)
    # Shoulder seam arc + side seam down the black panel.
    if P['shoulder_seam']:
        col, hgt = stitch(col, hgt, np.abs(y - (1406 - .22 * df)) + ss(360, 300, df) * 99, df)
    col, hgt = stitch(col, hgt, np.abs(df - 232) + (1 - ss(1010, 1090, y)) * 99, y)
    col, hgt = stitch(col, hgt, np.abs(db - 232) + (1 - ss(1010, 1090, y)) * 99, y)
    # Muscle AO: pec underside, ab lines, centre line (subtle).
    ao = (1 - .10 * ss(16, 5, np.abs(y - 1252)) * ss(170, 80, df)
          - .08 * ss(11, 4, np.abs(y - 1156)) * ss(125, 50, df)
          - .08 * ss(11, 4, np.abs(y - 1082)) * ss(115, 50, df)
          - .07 * ss(6, 2, df) * ss(1330, 1260, y) * ss(990, 1060, y))
    col *= ao[..., None]
    # Wide red waist belt (back + sides), black hip pouches at front
    # sides with a red top stripe, panel point overlapping centre.
    belt = ss(P['belt_h'] + 5, P['belt_h'] - 4, np.abs(y - P['belt_y'])) \
        * ss(300, 240, np.minimum(df, db))
    belt_col, belt_h = red_cloth(b, y, 0, P['belt_y'], spacing=30, alpha=.18)
    col = mix(col, belt_col, belt); hgt = hgt * (1 - belt) + (belt_h + .35) * belt
    rgh = rgh * (1 - belt) + .46 * belt
    pouch = ss(118, 132, df) * ss(118 + 110 * P['pouch_w'], 104 + 110 * P['pouch_w'], df) \
        * ss(P['belt_y'] - P['pouch_h'], P['belt_y'] - P['pouch_h'] + 12, y) * ss(P['belt_y'] + P['pouch_h'], P['belt_y'] + P['pouch_h'] - 12, y)
    col = mix(col, DARK, pouch * .94); hgt += pouch * .55
    rgh = rgh * (1 - pouch) + .42 * pouch
    pstripe = pouch * ss(7, 3, np.abs(y - (P['belt_y'] + 20)))
    col = mix(col, RED, pstripe * .95)
    col, hgt = stitch(col, hgt, np.abs(df - 126) + (1 - pouch) * 99, y)
    # Re-assert red panel point over belt centre.
    point = ss(96, 70, df) * ss(P['panel_bottom'] - 6, P['panel_bottom'] + 10, y) \
        * ss(P['belt_y'] + 30, P['belt_y'] + 8, y)
    col = mix(col, rcol, point)
    # Emblems: small silver-outlined dark chest spider; large white
    # back spider.
    plane_f = 172 * np.sin((b - front) / 185)
    sd = spider_ffh(plane_f, y, P['chest_cy'], P['chest_scale'], spread=P['chest_spread'])
    side = ss(260, 190, df)
    col = mix(col, SILVER, ss(2.6, .6, sd) * side)
    col = mix(col, np.array([.10, .10, .13], np.float32), ss(.8, -.8, sd) * side)
    hgt += ss(1.2, -1.2, sd) * side * 1.0
    rgh = rgh * (1 - ss(1.2, -1.2, sd) * side) + .30 * ss(1.2, -1.2, sd) * side
    plane_b = 172 * np.sin((b - back) / 185)
    sd = spider_ffh(plane_b * .66, y, P['back_cy'], P['back_scale'], spread=P['back_spread'], back=True, style=P['back_style'])
    side = ss(280, 200, db)
    col = mix(col, SILVER * .8, ss(2.8, .8, sd) * side)
    col = mix(col, WHITE, ss(1.0, -1.0, sd) * side)
    hgt += ss(1.4, -1.4, sd) * side * 1.05
    rgh = rgh * (1 - ss(1.4, -1.4, sd) * side) + .32 * ss(1.4, -1.4, sd) * side
    put((0, 0, 1024, 400), col, hgt, rgh)

    # ---------------- legs ----------------
    for side_i in range(2):
        ang, ly = grid(256, 400, -np.pi, np.pi, 980, 120)
        col, hgt = black_cloth(ang * 62, ly, irreg=P['leg_irreg'])  # horizontal ribs
        rgh = np.full(ang.shape, .68, np.float32)
        col *= (.82 + .32 * np.cos(ang) ** 2)[..., None]
        # diagonal thigh seam + outer stitch, knee seam
        col, hgt = stitch(col, hgt, np.abs(np.abs(ang) - 1.30) * 62, ly)
        if P['thigh_stitch']:
            col, hgt = stitch(col, hgt, np.abs(ly - (812 - 60 * np.cos(ang))), ang * 62)
        knee = ss(7, 2.5, np.abs(ly - 512)) * ss(-.5, .4, np.cos(ang))
        col *= 1 - knee[..., None] * .30; hgt -= knee * .45
        # red boot shaft, black trim band at its top edge
        top = P['boot_top'] + 15 * np.cos(ang)
        boot = ss(top + 7, top - 7, ly)
        rcol, rhgt = red_cloth(ang * 62, ly, 0, 300, spacing=31, alpha=P['boot_web'],
                               web_mask=boot)
        col = mix(col, rcol, boot); hgt = hgt * (1 - boot) + rhgt * boot
        rgh = rgh * (1 - boot) + .46 * boot
        band = ss(13, 5, np.abs(ly - (top + 3)))
        col = mix(col, DARK, band * .90); hgt += band * .30
        col, hgt = stitch(col, hgt, np.abs(ly - (top - 16)), ang * 62)
        put((side_i * 256, 400, 256, 400), col, hgt, rgh)

    # ---------------- arms ----------------
    ax, az = grid(512, 400, 130, 650, np.pi, -np.pi)
    col, hgt = black_cloth(ax, az * 48, rib_axis='x', rib_scale=P['arm_rib'])  # ribs across arm
    rgh = np.full(ax.shape, .66, np.float32)
    col *= (.82 + .32 * np.cos(az) ** 2)[..., None]
    # Red deltoid cap only: longer over the top of the shoulder,
    # shorter underneath; black upper arm below it (reference).
    cap_lim = P['arm_cap'] + P['cap_top'] * np.sin(az) - 14 * np.cos(az)
    cap = ss(cap_lim + 12, cap_lim - 16, ax)
    rcol, rhgt = red_cloth(ax, az * 48, 210, 0, spacing=34, alpha=.30,
                           web_mask=cap)
    col = mix(col, rcol, cap); hgt = hgt * (1 - cap) + rhgt * cap
    rgh = rgh * (1 - cap) + .50 * cap
    cap_edge = ss(4.5, 1.5, np.abs(ax - cap_lim))
    col = mix(col, DARK, cap_edge * P['cap_edge']); hgt -= cap_edge * .5
    col, hgt = stitch(col, hgt, np.abs(ax - (cap_lim + 13)), az * 48)
    # Thin diagonal double red stripes at the elbow/forearm top.
    diag = P['band_ax'] + P['diag_amp'] * np.sin(az) + 6 * np.cos(az)
    band1 = ss(P['band_w'], P['band_w'] * .45, np.abs(ax - diag))
    band2 = ss(P['band_w'] * .62, P['band_w'] * .28, np.abs(ax - (diag + 26)))
    bands = np.clip(band1 + band2, 0, 1)
    col = mix(col, RED, bands * .96); hgt += bands * .38
    rgh = rgh * (1 - bands) + .46 * bands
    col, hgt = stitch(col, hgt, np.abs(ax - (diag - 20)), az * 48)
    # Forearm panel seam along the outer arm + web-shooter band.
    col, hgt = stitch(col, hgt, np.abs(np.abs(az) - 1.25) * 48 + ss(330, 390, ax) * -99
                      + (1 - ss(330, 390, ax)) * 99, ax)
    shooter = ss(492, 503, ax) * ss(532, 521, ax)
    col = mix(col, np.array([.07, .07, .09], np.float32), shooter * .94)
    col = mix(col, RED, ss(8, 3.5, np.abs(ax - 512)) * ss(.75, .3, np.abs(az)) * .95)
    hgt += shooter * .7; rgh = rgh * (1 - shooter) + .34 * shooter
    fing = ss(P['arm_finger_x'], P['arm_finger_x'] + 22, ax)
    rcol, rhgt = red_cloth(ax, az * 48, 580, 0, spacing=30, alpha=.26,
                           web_mask=fing)
    col = mix(col, rcol, fing); hgt = hgt * (1 - fing) + rhgt * fing
    rgh = rgh * (1 - fing) + .48 * fing
    put((512, 400, 512, 400), col, hgt, rgh)

    # ---------------- boot foot ----------------
    bx, bz = grid(512, 224, -210, 210, 180, -180)
    col, hgt = red_cloth(bx, bz, 0, 0, spacing=31, alpha=P['boot_web'])
    rgh = np.full(bx.shape, .46, np.float32)
    col *= (.80 + .30 * ss(-140, 140, bz))[..., None]
    toe = ss(6, 2, np.abs(bz - 90))
    col *= 1 - toe[..., None] * .38; hgt -= toe * .65
    col, hgt = stitch(col, hgt, np.abs(bz - 76), bx)
    sole = ss(-118, -150, bz)
    col = mix(col, RED2 * .6, sole * .8)
    put((0, 800, 512, 224), col, hgt, rgh)

    # ---------------- gloves: black hand, red fingers ----------------
    gx, gy = grid(256, 224, 430, 660, 1120, 840)
    col, hgt = black_cloth(gx, gy)
    rgh = np.full(gx.shape, .60, np.float32)
    fing = ss(P['finger_x'], P['finger_x'] + 26,
              gx + 12 * np.sin((gy - 980) / 58.))
    rcol, rhgt = red_cloth(gx, gy, 560, 980, spacing=30, alpha=.28,
                           web_mask=fing)
    col = mix(col, rcol, fing); hgt = hgt * (1 - fing) + rhgt * fing
    rgh = rgh * (1 - fing) + .48 * fing
    knuckle = ss(7, 2.5, np.abs(gx - 556)) + .6 * ss(6, 2.5, np.abs(gx - 594))
    col *= 1 - knuckle[..., None] * .30; hgt -= knuckle * .4
    col, hgt = stitch(col, hgt, np.abs(gx - (P['finger_x'] - 8)), gy)
    put((512, 800, 256, 224), col, hgt, rgh)

    # ---------------- mask: red, fine radial webbing ----------------
    mx, my = grid(256, 224, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    col, hgt = red_cloth(plane_x, my, 0, 1626, spacing=27,
                         alpha=P['mask_web'])
    rgh = np.full(mx.shape, .50, np.float32)
    # centre seam + jaw seam stitching
    col, hgt = stitch(col, hgt, np.abs(plane_x) + (1 - ss(1660, 1720, my)) * 99,
                      my, strength=.18)
    if P['jaw_stitch']:
        col, hgt = stitch(col, hgt, np.abs(my - 1528), plane_x, strength=.18)
    put((768, 800, 256, 224), col, hgt, rgh)

    rough = np.clip(rough - np.clip(height, 0, 1.4) * .14
                    + np.clip(-height, 0, 1) * .09, .08, .92)
    # Mild grade only; shader adds sat1.22/contrast1.10 for V2.
    img = grade(img, sat=1.10, contrast=1.05)
    return (np.clip(img, 0, 1).astype(np.float32),
            np.clip(height, -1.2, 1.8).astype(np.float32),
            rough.astype(np.float32))

def render(atlas, prefix):
    """method-gentex.render_views + angular lens overlay (black frame,
    white fill) like method-q-suits.render, with the V2 shader grade
    applied to the preview so colours judge as in game."""
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    preview = grade(atlas, sat=1.22, contrast=1.10)
    small = np.asarray(Image.fromarray(
        (np.clip(preview, 0, 1) * 255).astype(np.uint8)).resize(
        (1024, 1024), Image.LANCZOS), np.float32) / 255
    paths = G.render_views(geom, small, prefix)
    for view in ('front', 'neck'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{prefix}-{view}.png')
        im = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = im.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, 1.04)
        head = (np.abs(mx) < 92) & (my > 1545) & (my < 1715)
        im[head & (sd < 6) & (sd >= -.5)] = [.02, .02, .03]
        im[head & (sd < -.5)] = [.97, .98, 1.0]
        Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=None)
    ap.add_argument('--final', action='store_true')
    ap.add_argument('--render', action='store_true')
    args = ap.parse_args()
    n = FINAL_ITER if (args.final or args.iter is None) else args.iter
    atlas, height, rough = paint(ITERS[n])
    print(f'iter{n} atlas', atlas.shape, atlas.dtype,
          'range', float(atlas.min()), float(atlas.max()),
          'height', height.shape, float(height.min()), float(height.max()),
          'rough', rough.shape, float(rough.min()), float(rough.max()))
    if args.final:
        outdir = os.path.join(ROOT, 'out/methods/v2')
        os.makedirs(outdir, exist_ok=True)
        Image.fromarray((atlas * 255).astype(np.uint8)).save(
            os.path.join(outdir, 'ffh-atlas.png'))
        print('atlas preview', os.path.join(outdir, 'ffh-atlas.png'))
    if args.render:
        prefix = 'v2-ffh-final-spidermiles' if args.final \
            else f'v2-ffh-iter{n}-spidermiles'
        for p in render(atlas, prefix):
            print('render', p)

if __name__ == '__main__':
    main()

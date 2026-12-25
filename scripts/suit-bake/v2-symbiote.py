#!/usr/bin/env python3
"""V2 symbiote / black suit painter (SYMBIOTE only).

  python3 scripts/suit-bake/v2-symbiote.py --iter N
  python3 scripts/suit-bake/v2-symbiote.py --final   # final renders + atlas

Writes ONLY:
  out/shots-suits/v2-symbiote-iter<N>-spidermiles-{front,back,side,neck,chest}.png
  out/shots-suits/v2-symbiote-final-spidermiles-{front,back,side,neck,chest}.png
  out/methods/v2/symbiote-atlas.png   (2048 graded albedo preview, --final)
No shared-file edits, no suit-data encoding, no commit/deploy: the
coordinator integrates paint().

Contract: paint() -> (atlas, height, rough), all float32:
  atlas  (2048, 2048, 3) albedo in [0, 1], PRE-grade
  height (2048, 2048)    relief (arbitrary units, ~[-1, 2])
  rough  (2048, 2048)    roughness in [0, 1]
Same anatomical chart layout as method-gentex ffh_uv (1024 layout x2):
  torso (0,0,2048,800) | legL (0,800,512,800) legR (512,800,512,800)
  arms (1024,800,1024,800) | boot (0,1600,1024,448)
  glove (1024,1600,512,448) | mask (1536,1600,512,448)
Downstream shader/integrator grade: saturation 1.22 / contrast 1.10
(pivot .16, soft shoulder, blacks <.035 crushed x.72 -- same grade()
shape as method-q-suits). paint() returns pre-grade albedo lifted just
enough that vein/muscle detail survives that crush; the harness renders
and the atlas preview below apply grade() so what is judged here is
what ships. Do NOT grade twice.

Design choice (researched online, all geometry procedural, no copied
textures): clean iconic comic black suit (Mike Zeck, Secret Wars #8 /
ASM #252) as the silhouette, PS5 Marvel's Spider-Man 2 gloss as the
material -- a hybrid, deliberately NOT the mutated PS5 "Symbiote Suit"
rage form and NOT Raimi webbed black:
  * pitch-black, seamless, NO webbing, NO shooter hardware, no red/blue;
  * two GIANT white spider insignias (front + back) whose upper three
    leg pairs wrap the ribcage and meet tip-to-tip at the side seams,
    long lower pair sweeping to the waist -- the comic/Classic Black
    Suit read ("pitch-black, no webbing, huge white eyes, two giant
    white spider insignias that wrap around the torso", glossy fabric
    with a blue tint, white square hand patches, discreet veins);
  * huge angular white lenses, no visible pupils/frame colour;
  * white hand patches (comic squares, given the PS5 arrow taper);
  * PS5 material only: wet-obsidian gloss (roughness ~.08-.18, veins
    wettest ~.08, matte white emblem rougher ~.32), subtle organic
    vein/tendril creep and panel nuance under the surface, muscle
    definition showing through -- tendrils kept as surface creep, not
    the PS5 suit's armoured tendril mass, so the emblem stays clean.
Vs the rejected detail2/q-symbiote: neutral deep black instead of
navy marble (veins are dark-on-black sheen, not blue lightning),
emblem rebuilt with real spider anatomy (oval abdomen, oval
cephalothorax/head, arched jointed legs that taper to points and
wrap the sides) instead of straight star bars, emblem white kept clean
(no creep-veins marbling it), hand patch shrunk to a patch.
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
D = _mod('detail_symbiote', os.path.join(ROOT, 'scripts/suit-bake/detail-symbiote.py'))
ss, mix = G.ss, G.mix
strand_sd, wavy, arc, line, gauss = D.strand_sd, D.wavy, D.arc, D.line, D.gauss

# Iteration log (renders out/shots-suits/v2-symbiote-iter<N>-spidermiles-*):
#  1: first V2 -- neutral deep-black base, rebuilt jointed emblem,
#     subtle dark veins, clean white, arrow hand patch, gloss rough.
#  2: iter1 emblem too thin/star-like, top pair horned into the neck,
#     body detail too flat at full-body distance -> bolder/wider body
#     and legs, emblem lowered, L1 peak dropped below the neck, base
#     and vein/crest/tendril lifted, blue cut, hand patch shrunk.
#  3: iter2 legs merged into a solid chest plate, L1 read as a detached
#     shoulder stripe, neck tendrils wrinkled like a collar, limbs flat
#     -> tighter leg smin + slimmer roots/body so black wedges separate
#     the legs, emblem vertically compressed, tendril down, vein/crest
#     up, sheen/drift desaturated, back body widened, patch re-centred.
#  4: iter3 L1 still a detached shoulder stripe, abdomen read as a
#     white column not an oval, back legs short, patch read as a cuff
#     in side view -> L1 arch lowered, abdomen widened/narrower ceph,
#     back legs x-stretched to the seam, patch rotated, mask vein and
#     tendril mix calmed, thigh grooves softened.
#  5: iter4 head read as a crown spike, legs too straight/horizontal,
#     dome shading banded the white grey, rotated patch banded the
#     fingers -> smaller round head, knee-up/forearm-down leg arch,
#     flatter clean white, patch back to portrait, tendril down.
#  6: polish -- abdomen tail rounder (less arrow/star), hand patch
#     smaller so it stops reading as a cuff in side view.
#  7: coordinator fix -- top legs too straight/horizontal into the arms
#     and body too diamond/pointy -> arched jointed upper legs (knees
#     raised, forearms dropping to lower side-seam tips), oval abdomen
#     + oval cephalothorax/head, lower pair unchanged; back leg stretch
#     removed so front/back tips meet tip-to-tip at the seam (the x1.10
#     stretch crossed the seam ~25mm below the front tips); veins and
#     tendrils calmed so the gloss stays subtle.
#  8: iter7 emblem right in chart space, but on-body projection still
#     laid the L1 forearm along the shoulder into the arm and hid the
#     back L1/L2 tips behind the deltoid -> seam tips dropped down the
#     ribcage (40/12/-56 to 18/-14/-70), arch kept, so the legs wrap
#     the sides below the arms front and back. Final.
ITERS = {
    1: dict(base=1.00, blue=1.00, vein=.55, tendril=.55, crest=.55,
            groove=.55, leg_w=1.00, body=1.00, cy=1312.0, lens=1.34,
            patch=(20, 30), rough=.135, emblem=.97),
    2: dict(base=1.18, blue=.80, vein=.75, tendril=.70, crest=.85,
            groove=.65, leg_w=1.42, body=1.22, cy=1296.0, lens=1.34,
            patch=(14, 22), rough=.13, emblem=.97),
    3: dict(base=1.24, blue=.62, vein=.92, tendril=.52, crest=1.05,
            groove=.60, leg_w=1.30, body=1.12, cy=1300.0, lens=1.31,
            patch=(16, 24), rough=.125, emblem=.97),
    4: dict(base=1.24, blue=.55, vein=.92, tendril=.48, crest=1.05,
            groove=.50, leg_w=1.32, body=1.10, cy=1302.0, lens=1.31,
            patch=(24, 15), rough=.125, emblem=.97),
    5: dict(base=1.24, blue=.55, vein=.92, tendril=.42, crest=1.05,
            groove=.50, leg_w=1.32, body=1.10, cy=1302.0, lens=1.31,
            patch=(18, 21), rough=.125, emblem=.98),
    6: dict(base=1.24, blue=.55, vein=.92, tendril=.42, crest=1.05,
            groove=.50, leg_w=1.32, body=1.10, cy=1302.0, lens=1.31,
            patch=(15, 18), rough=.125, emblem=.98),
    7: dict(base=1.24, blue=.55, vein=.80, tendril=.36, crest=1.05,
            groove=.50, leg_w=1.26, body=1.08, cy=1302.0, lens=1.31,
            patch=(15, 18), rough=.125, emblem=.98, geo=7),
    8: dict(base=1.24, blue=.55, vein=.80, tendril=.36, crest=1.05,
            groove=.50, leg_w=1.26, body=1.08, cy=1302.0, lens=1.31,
            patch=(15, 18), rough=.125, emblem=.98, geo=8),
}
P = ITERS[max(ITERS)]

# Palette (pre-grade). Near-neutral black, faint blue only in sheen.
BASE  = np.array([.020, .022, .030], np.float32)   # deep neutral blue-black
DRIFT = np.array([.027, .030, .044], np.float32)   # faint blue drift clouds
SHEEN = np.array([.30, .34, .42], np.float32)      # wet vein/crest highlight
WHITE = np.array([.97, .98, 1.00], np.float32)

def grade(img, sat=1.22, contrast=1.10, pivot=.16):
    """Downstream shader grade, simulated for renders/atlas preview."""
    lum = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    img = lum + (img - lum) * sat
    img = pivot + (img - pivot) * contrast
    img = np.where(img > .82, .82 + (img - .82) * .45, img)
    img = np.where(img < .035, img * .72, img)
    return np.clip(img, 0, 1).astype(np.float32)

# ------------------------------------------------------------------- fields
def fields(xs, ys, period_x=None, seed=3, stretch=1.0):
    """Vein ridges + sheen clouds. Lighter than detail-symbiote organic():
    3-octave fbm, veins meant as dark-on-black gloss, not colour."""
    n = D.fbm(xs * stretch, ys / stretch, 1 / 118.0, seed, period_x, octaves=3)
    ridge = np.clip(1 - np.abs(2 * n - 1), 0, 1)
    vein_broad, vein_core = ridge ** 3, ridge ** 10
    n2 = D.fbm(xs * stretch, ys / stretch, 1 / 44.0, seed + 40, period_x, octaves=3)
    vein_fine = np.clip(1 - np.abs(2 * n2 - 1), 0, 1) ** 8
    mottle = D.fbm(xs, ys, 1 / 185.0, seed + 80, period_x, octaves=3)
    drift = D.fbm(xs, ys, 1 / 260.0, seed + 120, period_x, octaves=2)
    return vein_broad, vein_core, vein_fine, mottle, drift

# ------------------------------------------------------------------- spider
# Emblem space: qx = |arc offset| mm from emblem centre, py = y - cy.
# Upper three leg pairs end at qx=292 (torso side seam) at identical
# heights front and back, so tips meet at the seam and the two spiders
# read as one wrapping insignia; lower pair sweeps long to the waist.
# Each leg: thick root, raised knee joint, tapering forearm to a point.
LEGS = [
    [(20, 60, 11.5), (78, 96, 10.2), (158, 98, 7.4), (232, 80, 4.9), (292, 58, 2.7)],
    [(26, 32, 11.0), (106, 60, 10.4), (190, 50, 7.0), (252, 36, 4.5), (292, 24, 2.5)],
    [(26, -8, 10.5), (110, 0, 10.0), (194, -28, 6.8), (254, -46, 4.3), (292, -54, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]
# Iter7: upper pairs arch -- root low on the body, knee raised, forearm
# dropping diagonally to a lower side-seam tip, so the legs wrap the
# ribcage instead of running straight/horizontal into the arms. Lower
# pair identical to LEGS (it was already right).
LEGS7 = [
    [(16, 54, 11.0), (64, 94, 10.0), (130, 110, 7.6), (212, 80, 5.0), (292, 40, 2.6)],
    [(22, 28, 10.5), (86, 60, 9.8), (152, 70, 7.2), (226, 42, 4.6), (292, 12, 2.5)],
    [(24, -10, 10.0), (90, 12, 9.4), (170, -8, 6.6), (242, -36, 4.2), (292, -56, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]
# Iter8: same arch, seam tips dropped down the ribcage so on-body the
# forearms wrap the sides below the deltoid instead of reaching the arms.
LEGS8 = [
    [(18, 50, 11.0), (70, 88, 10.0), (130, 104, 7.6), (204, 72, 5.0), (292, 18, 2.6)],
    [(22, 26, 10.5), (86, 58, 9.8), (150, 68, 7.2), (224, 24, 4.6), (292, -14, 2.5)],
    [(24, -12, 10.0), (90, 10, 9.4), (168, -12, 6.6), (240, -50, 4.2), (292, -70, 2.5)],
    [(32, -46, 10.5), (94, -116, 9.0), (158, -200, 6.1), (210, -268, 3.9), (244, -322, 2.1)],
]

def _smin(a, b, k=9.0):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def spider_sd(u, y, body_mul=1.0, leg_mul=1.0):
    """Huge wrapping spider SDF (mm). Iter<=6: teardrop abdomen,
    pinched waist, small head. Iter7: oval abdomen + oval
    cephalothorax/head (no diamond points), arched jointed legs.
    Front and back share it, so seam tips align."""
    qx, py = np.abs(u), y - P['cy']
    bw = P['body'] * body_mul
    if P.get('geo', 6) >= 7:
        # Oval abdomen: rx curves in smoothly toward both rounded
        # ends (ellipse closure, no cusp) -- no diamond points and
        # no straight column sides.
        rx = 52.0 * bw * (1 - .26 * ss(-30, -112, py)) \
            * (1 - .20 * ss(10, 72, py))
        d = (np.hypot(u / np.maximum(rx, 3.5), (py + 20) / 92.0) - 1) * 26.0
        # Oval cephalothorax + oval head, generously smooth-unioned so
        # the three ovals read as one body with a soft waist.
        d = _smin(d, (np.hypot(u / (27.0 * bw), (py - 60) / 40.0) - 1) * 20.0, 12.0)
        d = _smin(d, (np.hypot(u / 17.5, (py - 94) / 19.0) - 1) * 13.0, 9.0)
        legs = LEGS8 if P.get('geo', 6) >= 8 else LEGS7
    else:
        # Abdomen: rx swells at chest, tapers hard to the tail point.
        rx = 58.0 * bw * (1 - .52 * ss(-36, -128, py)) * (1 - .42 * ss(16, 70, py))
        d = (np.hypot(u / np.maximum(rx, 3.5), (py + 22) / 92.0) - 1) * 27.0
        # Cephalothorax + head, smooth-unioned so the waist pinches.
        d = _smin(d, (np.hypot(u / (24.0 * bw), (py - 64) / 38.0) - 1) * 19.0, 9.0)
        d = _smin(d, (np.hypot(u / 13.0, (py - 94) / 14.0) - 1) * 10.0, 6.0)
        legs = LEGS
    for leg in legs:
        pts = [(x, yy, w * P['leg_w']) for x, yy, w in leg]
        for a, b in zip(pts, pts[1:]):
            d = _smin(d, D._tapered_seg(qx / leg_mul, py, a, b), 3.0)
        for x, yy, w in pts[1:-1]:            # knee joint bulges
            d = _smin(d, np.hypot(qx / leg_mul - x, py - yy) - w * 1.18, 3.5)
    return d

# ------------------------------------------------------------------- paint
def paint():
    img = np.zeros((2048, 2048, 3), np.float32)
    height = np.zeros((2048, 2048), np.float32)
    rough = np.full((2048, 2048), P['rough'], np.float32)

    def put(rect, col, hgt, rgh):
        x, y, w, h = rect
        img[y:y + h, x:x + w] = col
        height[y:y + h, x:x + w] = hgt
        rough[y:y + h, x:x + w] = rgh

    def grid(w, h, x0, x1, y0, y1):
        xs = np.linspace(x0, x1, w, dtype=np.float32)[None, :].repeat(h, 0)
        ys = np.linspace(y0, y1, h, dtype=np.float32)[:, None].repeat(w, 1)
        return xs, ys

    def skin(xs, ys, muscle, tend_sd=None, grov_sd=None, period_x=None,
             seed=3, stretch=1.0, vein_mul=1.0, rough_base=None):
        """Wet-obsidian black: deep neutral base, faint blue drift,
        dark vein network with thin wet cores, glossy tendril strands,
        muscle crest/groove shading, gloss roughness bands."""
        vb, vc, vf, mottle, drift = fields(xs, ys, period_x, seed, stretch)
        vein = np.clip(vc + .5 * vf, 0, 1) * vein_mul
        col = np.broadcast_to(BASE * P['base'], xs.shape + (3,)).copy()
        col = mix(col, DRIFT[None, None, :] * P['base'] * P['blue'],
                  ss(.42, .82, drift) * .55)
        col *= (.78 + .55 * mottle)[..., None]              # sheen clouds
        gy, gx = np.gradient(muscle)
        relief = np.clip(-gx * .5 - gy * .8, -.6, .6)
        crest = ss(.12, .62, muscle)
        col += SHEEN[None, None, :] * ((crest * .075 + relief * .045)
                                       * P['crest'])[..., None]
        col *= (1 - ss(-.05, -.42, muscle) * .38)[..., None]
        # Veins: dark halo groove, thin blue-grey wet core.
        col *= (1 - (vb - vc) * .34 * vein_mul * P['vein'] / .55)[..., None]
        col += SHEEN[None, None, :] * ((vc * .085 + vf * .035 + vb * .016)
                                       * vein_mul * P['vein'] / .55)[..., None]
        hgt = muscle + (vc * .5 + vb * .14 + vf * .2) * vein_mul \
            + (mottle - .5) * .10
        rb = P['rough'] if rough_base is None else rough_base
        wet = ss(.55, .88, mottle)
        rgh = rb - .04 * wet - .045 * vein + .07 * ss(.1, -.35, muscle) \
            + .03 * (drift - .5)
        if grov_sd is not None:
            groove = ss(2.6, -1.8, grov_sd)
            lip = ss(10, 3.5, grov_sd) * ss(-.5, 3.5, grov_sd)
            col *= (1 - groove * .52 * P['groove'] / .55)[..., None]
            col += SHEEN[None, None, :] * (lip * .045)[..., None]
            hgt -= groove * .8
            rgh = rgh + groove * .08 - lip * .025
        if tend_sd is not None:
            core = ss(1.2, -4.5, tend_sd)
            edge = ss(10, 2.2, tend_sd) * ss(-1.2, 2.2, tend_sd)
            col *= (1 - edge * .42)[..., None]              # contact shadow
            col = mix(col, SHEEN[None, None, :] * .20,
                      core * .28 * P['tendril'] / .55)
            col += SHEEN[None, None, :] * (core * .05 * P['tendril'] / .55)[..., None]
            hgt += core * .7 + ss(2.6, -2.6, tend_sd) * .3
            rgh = rgh - core * .05 + edge * .035            # strands wettest
        return (np.clip(col, 0, 1), hgt.astype(np.float32),
                np.clip(rgh, .08, .30).astype(np.float32))

    # ---- torso (b: -581..581 arc mm, front centre -290, back 291)
    b, y = grid(2048, 800, -581, 581, 1520, 830)
    tend, grov = D.torso_lines()
    col, hgt, rgh = skin(b, y, D.torso_muscle(b, y),
                         strand_sd(b[0], y[:, 0], tend),
                         strand_sd(b[0], y[:, 0], grov),
                         period_x=1162, seed=3, stretch=1.25)
    uf = ((b + 290 + 581) % 1162) - 581
    ub = ((b - 291 + 581) % 1162) - 581
    rim = ss(208, 284, np.abs(uf)) * ss(340, 296, np.abs(uf))   # side wet streak
    col += SHEEN[None, None, :] * (rim * .05)[..., None]
    rgh = np.clip(rgh - rim * .04, .08, .30)
    # Huge wrapping spiders, front + back; seam tips meet tip-to-tip.
    # Iter7 drops the back x-stretch (leg_mul 1.10 crossed the seam
    # below the front tips, breaking continuity in side view).
    if P.get('geo', 6) >= 7:
        sd = np.minimum(spider_sd(uf, y),
                        spider_sd(ub, y, body_mul=1.10, leg_mul=1.0))
    else:
        sd = np.minimum(spider_sd(uf, y),
                        spider_sd(ub, y, body_mul=1.16, leg_mul=1.10))
    shadow = ss(26, 6, sd) * ss(-3, 4.5, sd)
    col *= 1 - shadow[..., None] * .55
    col += SHEEN[None, None, :] * (ss(11, 3.5, sd) * ss(-2, 2.5, sd) * .07)[..., None]
    a = ss(1.3, -1.3, sd)
    gy, gx = np.gradient(sd)
    dome = np.clip(.97 + .03 * ss(0, -24, sd)
                   + np.clip(-gx * .05 - gy * .07, -.025, .025), .92, 1.01)
    emblem_col = WHITE[None, None, :] * (P['emblem'] * dome)[..., None]
    col = mix(col, emblem_col, a)                           # clean comic white
    hgt += a * (.30 + .80 * np.sqrt(np.clip(-sd / 32.0, 0, 1)))
    rgh = rgh * (1 - a) + .32 * a                          # matte vs wet gloss
    put((0, 0, 2048, 800), col, hgt, rgh)

    # ---- legs (lx 0 front centre, +-195 back seam; ly 980 hip -> 120 ankle)
    for side_i in range(2):
        ang, ly = grid(512, 800, -np.pi, np.pi, 980, 120)
        lx = ang * 62.0
        muscle = (.58 * gauss(lx, ly, 0, 812, 58, 132)
                  + .46 * gauss(lx, ly, -34, 660, 40, 82)
                  + .42 * gauss(lx, ly, 36, 648, 38, 76)
                  + .50 * gauss(np.abs(lx), ly, 195, 796, 44, 122)
                  + .56 * gauss(np.abs(lx), ly, 195, 336, 42, 98)
                  + .34 * gauss(lx, ly, 0, 306, 44, 92)
                  + .30 * gauss(lx, ly, 0, 540, 52, 44)
                  - .30 * gauss(lx, ly, 0, 512, 64, 15)
                  - .24 * gauss(np.abs(lx), ly, 195, 476, 48, 14))
        tend, grov = [], []
        for s in (1, -1):
            tend += [wavy(s * 26, 984, s * .22, -1, 300, 12, 7, 1.3, s + side_i),
                     wavy(s * 92, 984, s * .30, -1, 240, 11, 6, 1.2, 3 + s),
                     wavy(s * 44, 124, s * -.18, 1, 260, 6, 5.5, 1.3, 2 + s),
                     wavy(s * 130, 124, s * -.3, 1, 210, 6, 5, 1.2, 4 + s)]
            grov += [wavy(s * 44, 930, s * -.02, -1, 330, 5, 5, 3.5, s),
                     wavy(s * 96, 900, s * -.06, -1, 320, 5, 4.5, 3.5, 2 + s),
                     line(s * 150, 880, s * 138, 560, 5, 4),
                     arc(s * 52, 548, 54, 40, np.pi * 1.1, np.pi * 1.9, 5)]
        for sx in (195.0, -195.0):
            grov.append(line(sx, 452, sx, 196, 5.5, 4))
            tend.append(wavy(sx - 22, 124, -.08, 1, 240, 6, 5, 1.2, sx))
        grov += [line(0, 920, 0, 620, 5), line(0, 470, 0, 190, 4.5),
                 arc(0, 512, 96, 26, np.pi * 1.12, np.pi * 1.88, 5.5),
                 arc(0, 186, 92, 30, np.pi * 1.15, np.pi * 1.85, 4)]
        col, hgt, rgh = skin(lx, ly, muscle, strand_sd(lx[0], ly[:, 0], tend),
                             strand_sd(lx[0], ly[:, 0], grov),
                             period_x=2 * np.pi * 62, seed=11 + side_i * 7,
                             stretch=1.5, vein_mul=1.1)
        put((side_i * 512, 800, 512, 800), col, hgt, rgh)

    # ---- arms (ax shoulder->wrist, ay around: 0 front, +-150 back)
    ax, az = grid(1024, 800, 130, 650, np.pi, -np.pi)
    ay = az * 48.0
    muscle = (.62 * gauss(ax, ay, 218, 58, 64, 58)
              + .48 * gauss(ax, ay, 334, 6, 88, 44)
              + .52 * gauss(ax, np.abs(ay), 334, 150, 92, 42)
              + .40 * gauss(ax, ay, 484, 18, 72, 46)
              + .36 * gauss(ax, np.abs(ay), 484, 140, 72, 44)
              + .30 * gauss(ax, ay, 560, 30, 46, 40)
              - .24 * gauss(ax, ay, 428, 0, 15, 62))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(648, s * 30, -1, s * .16, 215, 12, 7, 1.3, s),
                 wavy(648, s * 96, -1, s * -.1, 180, 11, 6, 1.2, 3 + s),
                 wavy(150, s * 44, 1, s * .2, 230, 12, 6.5, 1.3, 2 + s),
                 wavy(330, s * 148, 1, s * -.06, 260, 11, 6, 1.2, 4 + s)]
        grov += [wavy(196, s * 58, 1, s * -.02, 364, 5, 4.5, 3.5, s),
                 wavy(430, s * 34, 1, s * -.04, 166, 4, 4, 3, 2 + s),
                 arc(282, s * 20, 30, 118, -np.pi * .42, np.pi * .42, 5)]
    grov += [arc(428, 0, 16, 120, -np.pi * .5, np.pi * .5, 5),
             line(210, 0, 420, 0, 4.5), line(452, 0, 600, 0, 4)]
    col, hgt, rgh = skin(ax, ay, muscle, strand_sd(ax[0], ay[:, 0], tend),
                         strand_sd(ax[0], ay[:, 0], grov),
                         seed=23, stretch=.75)
    ring = ss(9, 3, np.abs(ax - 606))                       # organic wrist ring
    col += SHEEN[None, None, :] * (ring * .04)[..., None]
    hgt += ring * .35; rgh = np.clip(rgh - ring * .04, .08, .30)
    put((1024, 800, 1024, 800), col, hgt, rgh)

    # ---- boot foot
    bx, bz = grid(1024, 448, -210, 210, 180, -180)
    muscle = (.36 * gauss(bx, bz, 0, 66, 132, 72)
              + .26 * gauss(bx, bz, 0, -40, 120, 60)
              - .26 * gauss(bx, bz, 0, -128, 142, 42))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 60, 178, s * .25, -1, 210, 11, 6.5, 1.3, s),
                 wavy(s * 150, 178, s * -.2, -1, 170, 10, 5.5, 1.2, 3 + s)]
        grov += [arc(s * 84, -96, 92, 62, np.pi * .08, np.pi * .92, 5.5),
                 line(s * 168, 150, s * 150, -130, 5, 4)]
    grov += [arc(0, -118, 150, 52, np.pi * 1.08, np.pi * 1.92, 6),
             arc(0, 96, 168, 58, np.pi * 1.1, np.pi * 1.9, 5.5),
             line(-196, -158, 196, -158, 6), line(0, 150, 0, -60, 4.5)]
    col, hgt, rgh = skin(bx, bz, muscle, strand_sd(bx[0], bz[:, 0], tend),
                         strand_sd(bx[0], bz[:, 0], grov),
                         seed=31, stretch=1.2, vein_mul=1.15,
                         rough_base=P['rough'] + .03)
    sole = ss(-146, -162, bz)
    col = mix(col, np.array([.055, .058, .068], np.float32)[None, None, :], sole * .85)
    hgt -= sole * .5; rgh = rgh * (1 - sole) + .40 * sole
    put((0, 1600, 1024, 448), col, hgt, rgh)

    # ---- gloves + white arrow hand patch (comic square, PS5 taper)
    gx, gy = grid(512, 448, 430, 660, 1120, 840)
    muscle = (.34 * gauss(gx, gy, 542, 988, 56, 72)
              - .26 * gauss(gx, gy, 564, 982, 8, 96)
              - .20 * gauss(gx, gy, 600, 982, 7, 92))
    tend = [wavy(452, 1052, 1, -.2, 150, 9, 6, 1.2, 1),
            wavy(452, 918, 1, .18, 150, 9, 6, 1.2, 3),
            wavy(640, 1086, -.7, -.7, 120, 8, 5, 1.1, 2)]
    grov = [line(566, 1078, 566, 892, 5), line(602, 1072, 602, 898, 5),
            line(492, 1088, 492, 884, 4.5),
            arc(530, 1058, 62, 34, np.pi * 1.1, np.pi * 1.9, 5)]
    col, hgt, rgh = skin(gx, gy, muscle, strand_sd(gx[0], gy[:, 0], tend),
                         strand_sd(gx[0], gy[:, 0], grov),
                         seed=41, stretch=1.1, vein_mul=.75)
    pw, ph = P['patch']
    du, dv = np.abs(gx - 520), np.abs(gy - 995)
    patch_sd = np.maximum(du - pw * (1 - .38 * np.clip(dv / ph, 0, 1)), dv - ph)
    patch = ss(2.2, -2.2, patch_sd)
    patch_col = WHITE[None, None, :] * (.88 + .10 * ss(pw, 0, du))[..., None]
    col = mix(col, patch_col, patch)
    fingers = np.clip(ss(4, 1.2, np.abs(gy - 995 - (gx - 520) * .18))
                      + ss(4, 1.2, np.abs(gx - 548)), 0, 1)
    col *= (1 - fingers * patch * .30)[..., None]
    hgt += patch * .5 - fingers * patch * .35
    rgh = rgh * (1 - patch) + .32 * patch
    put((1024, 1600, 512, 448), col, hgt, rgh)

    # ---- mask: glossy black, vein/tendril creep, huge angular lenses
    # (lenses are shader in game; baked smooth here for the harness --
    #  wide smoothstep AA so the lens-area mask edge never stair-steps)
    mx, my = grid(512, 448, -283, 283, 1760, 1480)
    plane_x = 82 * np.sin(mx / 90)
    muscle = (.32 * gauss(plane_x, my, 0, 1666, 64, 32)
              + .26 * gauss(np.abs(plane_x), my, 60, 1590, 32, 44)
              + .24 * gauss(plane_x, my, 0, 1534, 36, 28)
              + .20 * gauss(plane_x, my, 0, 1718, 58, 34)
              - .22 * gauss(np.abs(plane_x), my, 38, 1628, 28, 36))
    tend, grov = [], []
    for s in (1, -1):
        tend += [wavy(s * 52, 1484, s * .34, 1, 190, 9, 6.5, 1.2, s),
                 wavy(s * 118, 1484, s * .2, 1, 230, 10, 6, 1.2, 3 + s),
                 wavy(s * 196, 1500, s * -.12, 1, 210, 10, 5.5, 1.1, 5 + s),
                 wavy(s * 76, 1756, s * .3, -1, 140, 8, 5, 1.1, 2 + s),
                 wavy(s * 92, 1512, s * -.42, 1, 165, 8, 5.5, 1.1, 4 + s)]
        tend.append(wavy(s * 18, 1486, s * .55, 1, 120, 7, 5, 1.1, 6 + s))
        grov += [arc(s * 44, 1678, 46, 26, np.pi * 1.08, np.pi * 1.9, 4.5),
                 line(s * 96, 1640, s * 74, 1548, 4.5, 3.5)]
    col, hgt, rgh = skin(mx, my, muscle, strand_sd(mx[0], my[:, 0], tend),
                         strand_sd(mx[0], my[:, 0], grov),
                         period_x=566, seed=53, stretch=1.3, vein_mul=1.10)
    sd = L.lens_sd(np.abs(plane_x) - 37, my - 1628, P['lens'])
    a = ss(2.4, -2.4, sd) * ss(156, 120, np.abs(mx))       # smooth lens mask
    col *= (1 - ss(11, 2.5, sd) * ss(-2, 2.5, sd) * .55)[..., None]
    lens_col = WHITE[None, None, :] * (.90 + .10 * ss(0, -18, sd))[..., None]
    col = mix(col, lens_col, a)
    hgt += a * (.28 + .55 * np.sqrt(np.clip(-sd / 18.0, 0, 1)))
    rgh = rgh * (1 - a) + .16 * a                          # glossy lens
    put((1536, 1600, 512, 448), col, hgt, rgh)

    return (np.clip(img, 0, 1).astype(np.float32),
            height.astype(np.float32), rough.astype(np.float32))

# ------------------------------------------------------------------- render
def render(atlas_graded, tag):
    d = np.load(os.path.join(ROOT, 'out/methods/lens/q-spidermiles.npz'))
    geom = {k: d[k] for k in d.files}
    paths = G.render_views(geom, atlas_graded, tag,
                           views=('front', 'back', 'side', 'neck', 'chest'))
    # Replace harness oval lens preview with the angular symbiote lens,
    # smoothstep-blended (no hard stair-step edge).
    for view in ('front', 'neck', 'chest'):
        path = os.path.join(ROOT, 'out/shots-suits', f'{tag}-{view}.png')
        img = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
        h, w = img.shape[:2]
        centre, height_mm = G.VIEWS[view][2], G.VIEWS[view][3]
        scale = h / height_mm
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        mx = (xx - w / 2) / scale + centre[0]
        my = centre[1] - (yy - h / 2) / scale
        sd = L.lens_sd(np.abs(mx) - 37, my - 1628, P['lens'])
        head = (np.abs(mx) < 95) & (my > 1540) & (my < 1720)
        rim = ss(3.2, .4, sd) * ss(-.6, .4, sd)
        fill = ss(.6, -.6, sd)
        img = mix(img, np.array([.015, .016, .02], np.float32)[None, None, :],
                  (rim * head))
        img = mix(img, np.array([.96, .97, .99], np.float32)[None, None, :],
                  (fill * head))
        Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    return paths

def main():
    global P
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--iter', type=int, default=max(ITERS), choices=sorted(ITERS))
    ap.add_argument('--final', action='store_true',
                    help='final renders + out/methods/v2/symbiote-atlas.png')
    args = ap.parse_args()
    P = ITERS[args.iter]
    atlas, height, rough = paint()
    assert atlas.shape == (2048, 2048, 3) and height.shape == (2048, 2048) \
        and rough.shape == (2048, 2048)
    assert atlas.dtype == height.dtype == rough.dtype == np.float32
    graded = grade(atlas)
    tag = 'v2-symbiote-final-spidermiles' if args.final \
        else f'v2-symbiote-iter{args.iter}-spidermiles'
    for p in render(graded, tag):
        print('render', p)
    if args.final:
        out = os.path.join(ROOT, 'out/methods/v2')
        os.makedirs(out, exist_ok=True)
        path = os.path.join(out, 'symbiote-atlas.png')
        Image.fromarray((graded * 255).astype(np.uint8)).save(path)
        print('atlas', path, os.path.getsize(path))
    flat = graded.reshape(-1, 3)
    print('iter', args.iter, 'final', args.final,
          'height', round(float(height.min()), 2), round(float(height.max()), 2),
          'rough mean/min/max', round(float(rough.mean()), 3),
          round(float(rough.min()), 3), round(float(rough.max()), 3),
          'graded mean', flat.mean(0).round(4),
          'median', np.median(flat, 0).round(4),
          'white frac', round(float((flat.mean(1) > .8).mean()), 4))

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Build fitted suit shells from the MPFB2 MakeHuman base body (CC0).

  python3 scripts/suit-bake/shell.py MPFB_DATA out/scans/Carla.glb

For every playable person the base body is shaped by that person's macro
settings (scripts/people/<id>.json; Rook gets an athletic build below),
moved bone by bone onto the player's bind pose exactly as scripts/person.py
does, offset a few millimetres along its normals so it sits over the skin
like fitted clothing, and written as a lazy per-person data module
(src/player/suit-shell-<id>.js): quantized positions/normals, skin joints
and weights in the rig's joint order, and a paint-group kind per vertex
(SHELLTORSO..SHELLMASK in src/player/wardrobe.js / layers.js). The game
swaps this mesh in for the tailored figure only while a baked suit is
worn; jackets keep the tailored figure untouched.

Unlike person.py nothing is hidden: the whole body is the suit. The mask
is the shell's head (plus raised lens rims appended here), the boots are
the shell's feet and lower shins with a flattened sole, and a web-shooter
band is appended at each wrist. Weights are smoothed over mesh edges so
shoulders, hips, elbows and knees bend without pinching, and the mesh is
vertex-clustered (finer at head/hands/feet) to keep the lazy chunk small.
Only MPFB2 data files are read; no other project's code or assets.
"""
import base64, json, os, sys, zlib
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import person as P

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']
# Rook has no person.py config (she is the scan); her shell is an athletic
# build in her proportions.
ROOK = {'macro': {'gender': 0, 'age': 0.42, 'muscle': 0.62, 'weight': 0.4,
                  'height': 0.5, 'proportions': 0.62, 'african': 0.7,
                  'asian': 0.05, 'caucasian': 0.25}, 'targets': {}}
# Paint groups, numbered as in wardrobe.js / layers.js.
TORSO, ARM, LEG, GLOVE, BOOT, MASK = 35, 36, 37, 38, 39, 40

def transfer(person_cfg, rig, names):
    """The shaped MakeHuman body on the player's bind pose (person.py)."""
    V, VT, F, FT, G = P.build(person_cfg['macro'], person_cfg.get('targets', {}).items())
    J = P.joints(V)
    tris = []
    for f, g in zip(F, G):
        if g != 'body':
            continue
        tris += [[f[0], f[1], f[2]]] if len(f) == 3 else [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]
    W = P.skin()
    bones = list(P.MAP)
    Wm = np.zeros((len(V), len(bones)))
    for k, bname in enumerate(bones):
        for vi, w in W.get(bname, []):
            Wm[vi, k] += w
    girth = person_cfg.get('girth', {})
    eyeL = V[P.members('helper-l-eye')].mean(0)
    eyeR = V[P.members('helper-r-eye')].mean(0)
    Ms = []
    for bname in bones:
        rb = P.MAP[bname]
        H, T = J[bname][0], J[P.MH_TAIL[bname]][0] if bname in P.MH_TAIL else J[bname][1]
        h = rig[rb]
        t = rig[P.TAIL[rb]] if rb in P.TAIL else h + (T - H)
        if bname == 'Root':
            M = np.eye(4); M[:3, 3] = h - H; Ms.append(M); continue
        if bname == 'head':
            src_mid, dst_mid = (eyeL + eyeR) / 2, (rig['eye_l'] + rig['eye_r']) / 2
            k = np.linalg.norm(rig['eye_l'] - rig['eye_r']) / np.linalg.norm(eyeL - eyeR) \
                * person_cfg.get('head_scale', 1)
            Ms.append(P.similarity(src_mid, dst_mid, (eyeL - eyeR, T - H),
                                   (rig['eye_l'] - rig['eye_r'], t - h), k))
            continue
        sec = None
        if bname.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')):
            s = bname[-1]
            sec = (J[f'index_01_{s}'][0] - J[f'pinky_01_{s}'][0],
                   rig[f'index_01_{s}'] - rig[f'pinky_01_{s}'])
        elif bname in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01'):
            sec = (J['thigh_l'][0] - J['thigh_r'][0], rig['upperleg_l'] - rig['upperleg_r'])
        g = girth.get(bname, girth.get(bname.rsplit('_', 1)[0] if bname[-2] == '_' else bname, 1.0))
        Ms.append(P.bone_matrix(H, T, h, t, *(sec or (None, None)), girth=g))
    Ms = np.array(Ms)
    tot = Wm.sum(1, keepdims=True); tot[tot == 0] = 1
    Wn = Wm / tot
    out = np.einsum('vb,bij,vj->vi', Wn, Ms, np.c_[V, np.ones(len(V))])[:, :3]
    dominant = np.array([P.MAP[bones[k]] for k in np.argmax(Wn, 1)])
    return out, np.array(tris), Wn, bones, dominant

def normals(Pts, tris):
    N = np.zeros_like(Pts)
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(N, tris[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)

def smooth_weights(Wn, tris, passes=3, keep=0.5):
    """Blur skin weights over mesh edges: joints bend, not pinch."""
    W = Wn.copy()
    edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    for _ in range(passes):
        acc = np.zeros_like(W); cnt = np.zeros(len(W))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], W[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        W = keep * W + (1 - keep) * acc / np.maximum(cnt, 1)[:, None]
        W /= W.sum(1, keepdims=True)
    return W

def classify(Pts, dominant):
    """Paint group per vertex, by dominant bone and bind-space height."""
    kind = np.full(len(Pts), TORSO, np.uint8)
    y = Pts[:, 1] * 1000
    for i, d in enumerate(dominant):
        if d == 'head' or (d == 'neck' and y[i] > 1465):
            kind[i] = MASK
        elif d.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')):
            kind[i] = GLOVE
        elif d.startswith(('shoulder', 'upperarm', 'lowerarm')):
            kind[i] = ARM
        elif y[i] < 205 and d.startswith(('foot', 'ball', 'lowerleg')):
            kind[i] = BOOT
        elif d.startswith(('upperleg', 'lowerleg')):
            kind[i] = LEG
    return kind

def smooth_positions(Pts, tris, sel, passes, lam):
    """Laplacian smoothing over mesh edges for the selected vertices."""
    P = Pts.copy()
    edges = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    for _ in range(passes):
        acc = np.zeros_like(P); cnt = np.zeros(len(P))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(acc, edges[:, a], P[edges[:, b]])
            np.add.at(cnt, edges[:, a], 1)
        avg = acc / np.maximum(cnt, 1)[:, None]
        P[sel] += lam * (avg[sel] - P[sel])
    return P

def ellipsoid_blend(Pts, sel, centre, radii, amount):
    """Pull selected vertices toward an ellipsoid: a mask over a face,
    a boot over toes -- features soften, the silhouette stays."""
    P = Pts.copy()
    q = (P[sel] - centre) / radii
    surf = centre + q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6) * radii
    P[sel] = P[sel] * (1 - amount) + surf * amount
    return P

def append_geometry(Pts, tris, Wn, kind, extra_pts, extra_tris, bone_weights, extra_kind):
    """Append rigid-ish pieces (lens rims, shooter bands) skinned to bones.

    bone_weights: list of (bone_index_in_Wn_columns, weight) for the piece.
    """
    base = len(Pts)
    W = np.zeros((len(extra_pts), Wn.shape[1]))
    if isinstance(bone_weights, np.ndarray):
        W[:] = bone_weights
    else:
        for col, w in bone_weights:
            W[:, col] = w
    kinds = extra_kind if isinstance(extra_kind, np.ndarray) else np.full(len(extra_pts), extra_kind)
    return (np.vstack([Pts, extra_pts]), np.vstack([tris, np.array(extra_tris) + base]),
            np.vstack([Wn, W]), np.concatenate([kind, kinds.astype(np.uint8)]))

def lens_rims(Pts, tris, Wn, kind, bones):
    """Raised lens rims on the mask, following the shader's lens shape."""
    head = bones.index('head')
    for side in (1, -1):
        # Ellipse ring in the lens plane, tilted like maskPaint's lens,
        # pushed out to the mask surface at each sample.
        ring, seg = [], 28
        for i in range(seg):
            a = i / seg * 2 * np.pi
            lx, ly = np.cos(a) * 21, np.sin(a) * 29
            tilt = -0.42 * side
            x = side * 37 + lx * np.cos(tilt) - ly * np.sin(tilt) * side
            y = 1628 + lx * np.sin(tilt) * side + ly * np.cos(tilt)
            # Mask surface depth near this point, from shell vertices.
            d = np.hypot(Pts[:, 0] * 1000 - x, Pts[:, 1] * 1000 - y)
            near = d < 45
            z = (Pts[near, 2].max() * 1000 + 3.5) if near.any() else 105
            ring.append([x / 1000, y / 1000, z / 1000])
        ring = np.array(ring)
        # Two rings (outer/inner) with a front face and a skirt to the mask.
        centre = np.array([side * 37 / 1000, 1628 / 1000, ring[:, 2].mean()])
        inner = centre + (ring - centre) * np.array([0.82, 0.88, 1.0])
        inner[:, 2] += 0.0015
        skirt = ring.copy(); skirt[:, 2] -= 0.012
        pts = np.vstack([ring, inner, skirt])
        t = []
        for i in range(seg):
            j = (i + 1) % seg
            t += [[i, j, seg + j], [i, seg + j, seg + i]]            # rim face
            t += [[2 * seg + i, 2 * seg + j, j], [2 * seg + i, j, i]]  # skirt
        Pts, tris, Wn, kind = append_geometry(Pts, tris, Wn, kind, pts, t,
                                              [(head, 1.0)], MASK)
    return Pts, tris, Wn, kind

def shooter_bands(Pts, tris, Wn, kind, bones, rig):
    """A web-shooter band around each wrist, skinned hand/forearm."""
    for s in 'lr':
        hand = bones.index(f'hand_{s}')
        fore = bones.index(f'lowerarm_{s}')
        wrist = rig[f'hand_{s}']
        elbow = rig[f'lowerarm_{s}']
        axis = wrist - elbow; axis /= np.linalg.norm(axis)
        centre = wrist - axis * 0.035
        u = np.cross(axis, [0, 1, 0]); u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        seg, pts = 20, []
        for along, r in ((-0.015, 0.037), (0.0, 0.042), (0.015, 0.037)):
            for i in range(seg):
                a = i / seg * 2 * np.pi
                pts.append(centre + axis * along + (u * np.cos(a) + v * np.sin(a)) * r)
        t = []
        for row in range(2):
            for i in range(seg):
                j = (i + 1) % seg
                a, b = row * seg + i, row * seg + j
                t += [[a, b, b + seg], [a, b + seg, a + seg]]
        Pts, tris, Wn, kind = append_geometry(
            Pts, tris, Wn, kind, np.array(pts), t,
            [(hand, 0.65), (fore, 0.35)], GLOVE)
    return Pts, tris, Wn, kind

def cluster(Pts, tris, Wn, kind):
    """Vertex-cluster to a web-sized mesh; finer at head, hands, feet."""
    fine = np.isin(kind, [MASK, GLOVE, BOOT])
    cell = np.where(fine, 0.005, 0.008)
    keys = {}
    remap = np.empty(len(Pts), int)
    reps = []
    for i, p in enumerate(Pts):
        key = (kind[i],) + tuple(np.floor(p / cell[i]).astype(int))
        if key not in keys:
            keys[key] = len(reps); reps.append([])
        remap[i] = keys[key]
        reps[keys[key]].append(i)
    n = len(reps)
    P2 = np.zeros((n, 3)); W2 = np.zeros((n, Wn.shape[1])); K2 = np.zeros(n, np.uint8)
    for r, members in enumerate(reps):
        P2[r] = Pts[members].mean(0)
        W2[r] = Wn[members].mean(0)
        K2[r] = kind[members[0]]
    T2 = remap[tris]
    keep = (T2[:, 0] != T2[:, 1]) & (T2[:, 1] != T2[:, 2]) & (T2[:, 0] != T2[:, 2])
    T2 = np.unique(np.sort(T2[keep], axis=1), axis=0)
    # Restore winding from the first original triangle with these corners.
    return P2, T2, W2 / W2.sum(1, keepdims=True), K2

def fix_winding(Pts, tris):
    """Clustered triangles sorted for dedup lose winding; orient each by
    its centroid normal against the body centre line."""
    a, b, c = Pts[tris[:, 0]], Pts[tris[:, 1]], Pts[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    centre = (a + b + c) / 3
    outward = centre.copy(); outward[:, 1] = 0
    flip = np.einsum('ij,ij->i', fn, outward) < 0
    tris = tris.copy()
    tris[flip] = tris[flip][:, [0, 2, 1]]
    return tris


def _band(y, lo, hi):
    """Smooth 0..1..0 window over bind height y (metres)."""
    t = np.clip((y - lo) / max(hi - lo, 1e-6), 0, 1)
    return np.sin(t * np.pi) ** 2

def _interp(y, pts):
    xs = np.array([q[0] for q in pts]); ys = np.array([q[1] for q in pts])
    return np.interp(y, xs, ys)

def reshape(Pts, kind, gender=1.0):
    """Heroic proportions: uniform scale cannot fix a long/narrow ratio,
    so widen chest/traps/shoulders, thicken arms and legs around their
    axes, and shorten the head/neck read -- all in bind space, skeleton
    and game height untouched. Nathan: traps deformed, suit much longer
    than wider; chest measured narrower than the waist before this."""
    P = Pts.copy(); y = P[:, 1] * 1000
    # Torso: chest/traps much wider, waist kept, hips slightly wider;
    # depth added at chest/back so it does not read as a flat board.
    torso = kind == TORSO
    fx = _interp(y, [(800,1.05),(950,0.98),(1050,0.95),(1150,1.10),
                     (1250,1.18),(1350,1.20),(1420,1.13),(1480,1.06),(1540,1.00)])
    fx = 1 + (fx-1) * np.clip((300-np.abs(P[:,0]*1000))/130, 0.25, 1)
    fz = _interp(y, [(800,1.06),(1050,1.02),(1250,1.20),(1400,1.18),(1540,1.08)])
    P[torso,0] *= fx[torso]; P[torso,2] *= fz[torso]
    # Pecs/abs: forward bulge per pec and a shallow centre groove, so
    # the chest reads as muscle under cloth (reference), not a shelf.
    pec = np.exp(-((np.abs(P[:,0]*1000)-88)/82)**2) * np.exp(-((y-1312)/95)**2)
    groove = np.exp(-((P[:,0]*1000)/26)**2) * np.exp(-((y-1310)/150)**2)
    absb = np.exp(-((np.abs(P[:,0]*1000)-52)/58)**2) * np.exp(-((y-1148)/105)**2)
    frontz = torso & (P[:,2] > 0.02)
    P[frontz,2] += (0.011*pec[frontz] - 0.010*groove[frontz] + 0.009*absb[frontz])
    # Taper the upper-chest front back toward the clavicle so no
    # horizontal shelf forms where pec meets trap line.
    taperz = _interp(y, [(1280,1.0),(1360,0.97),(1420,0.88),(1480,0.80)])
    P[frontz,2] *= taperz[frontz]
    # Lat sweep at the back so the torso is not a flat board behind.
    lat = np.exp(-((np.abs(P[:,0]*1000)-128)/64)**2) * np.exp(-((y-1265)/155)**2)
    backz = torso & (P[:,2] < -0.02)
    P[backz,2] -= 0.014*lat[backz]
    # Traps: a slope DOWN from the neck base to the shoulder points,
    # as in the reference -- the polish pass lifted/filled this line
    # until it met the jaw and the neck vanished. Drop the outer trap
    # and clavicle line, leaving the neck base high and visible.
    # Depth: the spine transfer shifts the torso ~60-70mm forward and
    # flattens the back (person.py hides the torso under a jacket, so
    # nobody saw it). Recentring puts chest front and back equidistant
    # from the skeleton line, as in the reference side view.
    zshift = _interp(y, [(950,0),(1050,-0.035),(1200,-0.055),(1400,-0.072),(1560,-0.058)])
    upper = torso & (y > 950)
    P[upper,2] = (P[upper,2] + zshift[upper]) * 1.12
    # Top line: cap the torso/clavicle surface on a trap slope from the
    # neck base (y1495 at centre) down to the shoulder points, back a
    # little higher than front. Without this the chest surface rises
    # to the chin and there is no visible neck at all.
    ax = np.abs(P[:,0]*1000)
    front = np.clip((P[:,2] + 0.02) / 0.09, 0, 1)   # 1 chest, 0 back
    limit = (1512 - 0.20*np.maximum(0, ax-55)) * (1-front) + \
            (1486 - 0.22*np.maximum(0, ax-55)) * front
    over = torso & (y > limit)
    P[over,1] = (limit[over] + 16*np.tanh((y[over]-limit[over])/16)) / 1000
    trap = torso & (y > 1360) & (y < 1560) & (ax > 40) & (ax < 300)
    drop = 0.024 * _band(y, 1360, 1560) * np.clip((ax-40)/150, 0, 1)
    P[trap,1] -= drop[trap]
    # Neck: narrow it well inside the jaw width so a visible neck
    # segment reads between mask bottom and trap line. Head keeps its
    # height (eye line is skeleton-fixed); no crown/chin compression.
    mask = kind == MASK
    neck = mask & (y < 1575)
    taper = _interp(y, [(1440,1.04),(1480,1.01),(1520,1.00),(1550,1.02),(1575,1.04)]) * (0.90 + 0.10 * (1 - gender))
    P[neck,0] *= taper[neck]
    P[neck,2] = 0.010 + (P[neck,2]-0.010) * 0.94
    head = mask & (y >= 1575)
    P[head,0] *= 0.96
    # Arms/gloves: thicken around the bind arm axis, shift out to meet
    # the wider shoulders.
    for sgn in (1,-1):
        axis = np.array([[sgn*0.190,1.438,0.0],[sgn*0.365,1.210,0.015],[sgn*0.538,1.008,0.028]])
        sel = np.isin(kind,[ARM,GLOVE]) & (np.sign(P[:,0]) == sgn)
        for i in np.where(sel)[0]:
            d = [np.linalg.norm(P[i]-axis[0]), np.linalg.norm(P[i]-axis[1])]
            a,b = (axis[0],axis[1]) if d[0] < d[1] else (axis[1],axis[2])
            t = np.clip(np.dot(P[i]-a,b-a)/np.dot(b-a,b-a),0,1)
            c = a+(b-a)*t
            f = 1.34 if kind[i]==ARM and abs(P[i,0])<0.365 else 1.25 if kind[i]==ARM else 1.12
            P[i] = c + (P[i]-c)*f
            P[i,0] += sgn*0.014*np.clip((abs(P[i,0])-0.19)/0.35,0,1)
    # Legs/boots: fuller thigh/calf around each leg axis, centres out.
    for sgn in (1,-1):
        sel = np.isin(kind,[LEG,BOOT]) & (np.sign(P[:,0]) == sgn)
        cx = sgn*0.092
        f = np.where(y>600,1.15,np.where(y>380,1.11,1.08))
        P[sel,0] = cx + (P[sel,0]-cx)*f[sel] + sgn*0.006
        P[sel,2] *= np.where(y[sel]>380,1.14,1.10)
    P[:,1] = np.maximum(P[:,1],0.002)
    return P

def deltoid_caps(Pts, tris, kind):
    """Real shoulder caps: sculpt the existing torso/arm surface out
    to a rounded deltoid mass over each shoulder joint, so the arm
    emerges below a cap instead of sloping straight from the neck
    (Nathan vs the FFH reference: no shoulders, bad shoulder-arm
    joint). The rig's shoulder joint sits low and narrow (x158 y1389)
    and the transferred surface never forms a cap on its own; blending
    it toward an ellipsoid centred over the joint (top at the trap
    line, outer point at reference shoulder width, bottom tapering
    into the upper arm) gives the cap without a separate ball mesh."""
    P = Pts.copy()
    for side in (1, -1):
        centre = np.array([side * 0.188, 1.408, 0.0])
        radii = np.array([0.060, 0.062, 0.062])
        sel = ((kind == ARM) | ((kind == TORSO) & (np.abs(P[:,0]) > 0.150))) & (np.sign(P[:, 0]) == side)
        q = (P[sel] - centre) / radii
        d = np.linalg.norm(q, axis=1)
        surf = centre + q / np.maximum(d, 1e-6)[:, None] * radii
        # Teardrop: lower cap tapers into the arm, top flattens to traps.
        low = np.clip(-q[:, 1], 0, 1)
        surf[:, 0] -= side * 0.020 * low
        surf[:, 2] *= 1 - 0.30 * low
        amount = 0.72 * np.exp(-1.20 * np.maximum(0, d - 0.55) ** 2)
        amount = np.where(d < 1.7, amount, 0)
        P[sel] = P[sel] * (1 - amount[:, None]) + surf * amount[:, None]
    cap_sel = np.isin(kind, [TORSO, ARM]) & (P[:, 1] > 1.30) & (P[:, 1] < 1.56) & (np.abs(P[:, 0]) > 0.10)
    return smooth_positions(P, tris, cap_sel, 4, 0.28)

def shoulder_weights(Pts, Wn, kind, bones):
    """Reweight the existing trap/neck/shoulder surface to match the
    caps: traps stay with spine/clavicle when an arm raises, the neck
    turns with head/neck without dragging the trap line, and the
    upper arm keeps a clavicle share so the joint does not pinch."""
    W = Wn.copy(); mm = Pts * 1000
    for side, s in ((1, 'l'), (-1, 'r')):
        clav, arm = bones.index(f'clavicle_{s}'), bones.index(f'upperarm_{s}')
        spine, neck, head = bones.index('spine_03'), bones.index('neck_01'), bones.index('head')
        trap = (kind == TORSO) & (np.sign(mm[:, 0]) == side) & (mm[:, 1] > 1340) & \
               (mm[:, 1] < 1560) & (np.abs(mm[:, 0]) > 35) & (np.abs(mm[:, 0]) < 230)
        target = np.zeros_like(W); target[:, spine] = 0.45; target[:, clav] = 0.55
        W[trap] = W[trap] * 0.35 + target[trap] * 0.65
        joint = (kind == ARM) & (np.sign(mm[:, 0]) == side) & (mm[:, 1] > 1280) & (mm[:, 1] < 1500)
        target = np.zeros_like(W); target[:, arm] = 0.68; target[:, clav] = 0.32
        W[joint] = W[joint] * 0.4 + target[joint] * 0.6
    neckv = (kind == MASK) & (mm[:, 1] < 1575)
    target = np.zeros_like(W)
    t = np.clip((mm[neckv, 1] - 1440) / 140, 0, 1)
    target[neckv, bones.index('spine_03')] = 0.30 * (1 - t)
    target[neckv, bones.index('neck_01')] = 0.55
    target[neckv, bones.index('head')] = 0.15 + 0.30 * t
    W[neckv] = W[neckv] * 0.3 + target[neckv] * 0.7
    return W / W.sum(1, keepdims=True)


def build_shell(person_id, rig, names):
    if person_id == 'rook':
        cfg = ROOK
    else:
        cfg = json.load(open(os.path.join(ROOT, 'scripts/people', person_id + '.json')))
    Pts, tris, Wn, bones, dominant = transfer(cfg, rig, names)
    used = sorted({i for t in tris for i in t})
    remap = -np.ones(len(Pts), int); remap[used] = np.arange(len(used))
    Pts, Wn, dominant = Pts[used], Wn[used], dominant[used]
    tris = remap[tris]
    Wn = smooth_weights(Wn, tris)
    kind = classify(Pts, dominant)
    # Fitted clothing: offset along normals, more at mask and boots;
    # flatten the sole so the boot stands on the floor.
    N = normals(Pts, tris)
    offset = np.where(kind == MASK, 0.004, np.where(kind == BOOT, 0.005, 0.0028))
    Pts = Pts + N * offset[:, None]
    sole = (kind == BOOT) & (Pts[:, 1] < 0.02)
    Pts[sole, 1] = np.maximum(Pts[sole, 1], 0.002)
    # A mask is not a face: smooth the head toward an ellipsoid so nose,
    # lips and ears soften under the cloth. A boot is not a foot: toes
    # blend into a toe box. Torso/shoulders get a light pass so the
    # clavicle transfer does not peak at the neck.
    Pts = smooth_positions(Pts, tris, kind == MASK, 3, 0.30)
    Pts = ellipsoid_blend(Pts, kind == MASK,
                          np.array([0, 1.628, 0.012]), np.array([0.080, 0.116, 0.100]), 0.48)
    for side in (1, -1):
        sel = (kind == BOOT) & (Pts[:, 1] < 0.10) & (np.sign(Pts[:, 0]) == side)
        Pts = ellipsoid_blend(Pts, sel, np.array([side * 0.092, 0.042, 0.052]),
                              np.array([0.050, 0.050, 0.128]), 0.45)
    Pts[:, 1] = np.maximum(Pts[:, 1], 0.002)
    # Traps/neck: heavy smoothing where the clavicle transfer peaked,
    # then the proportion reshape (wider, not scaled).
    trap_sel = (Pts[:,1] > 1.34) & (Pts[:,1] < 1.58) & (np.abs(Pts[:,0]) < 0.30)
    Pts = smooth_positions(Pts, tris, trap_sel, 5, 0.30)
    Pts = reshape(Pts, kind, cfg['macro'].get('gender', 1.0))
    Pts = smooth_positions(Pts, tris, trap_sel, 3, 0.22)
    Pts = smooth_positions(Pts, tris, np.isin(kind, [TORSO, ARM]), 4, 0.20)
    chest_sel = (kind == TORSO) & (Pts[:,1] > 1.18) & (Pts[:,1] < 1.52) & (Pts[:,2] > 0)
    Pts = smooth_positions(Pts, tris, chest_sel, 6, 0.32)
    Pts = deltoid_caps(Pts, tris, kind)
    Wn = shoulder_weights(Pts, Wn, kind, bones)
    Pts, tris, Wn, kind = lens_rims(Pts, tris, Wn, kind, bones)
    Pts, tris, Wn, kind = shooter_bands(Pts, tris, Wn, kind, bones, rig)
    Pts, tris, Wn, kind = cluster(Pts, tris, Wn, kind)
    tris = fix_winding(Pts, tris)
    N = normals(Pts, tris)
    # Four strongest influences, in the rig's joint order.
    rig_index = {n: i for i, n in enumerate(names)}
    order = np.argsort(-Wn, 1)[:, :4]
    JW = np.take_along_axis(Wn, order, 1); JW /= JW.sum(1, keepdims=True)
    JI = np.vectorize(lambda k: rig_index[P.MAP[bones[k]]])(order).astype(np.uint8)
    return Pts, N, tris, JI, JW, kind

def encode(person_id, Pts, N, tris, JI, JW, kind):
    pos = np.clip(np.round(Pts * 1000), -32768, 32767).astype('<i2')
    nor = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    wgt = np.clip(np.round(JW * 255), 0, 255).astype(np.uint8)
    idx = tris.astype('<u2')
    blob = b''.join(a.tobytes() for a in (pos, nor, JI, wgt, kind, idx))
    counts = [len(Pts), len(tris)]
    blob = zlib.compress(blob, 9)
    b64 = base64.b64encode(blob).decode()
    chunks = ' +\n'.join(f"  '{b64[i:i+100]}'" for i in range(0, len(b64), 100))
    out = os.path.join(ROOT, 'src/player', f'suit-shell-{person_id}.js')
    with open(out, 'w') as f:
        f.write(f"""// Fitted suit shell for {person_id}, built by scripts/suit-bake/shell.py
// from the CC0 MPFB2 MakeHuman base body shaped by
// scripts/people/{person_id}.json (Rook: the script's athletic build),
// transferred onto the game skeleton and offset like fitted clothing.
// Lazy-loaded only while a baked suit is worn. Deflate-compressed
// layout: int16 positions
// (mm), int8 normals, uint8 joints, uint8 weights, uint8 paint kinds,
// uint16 indices; {counts[0]} vertices, {counts[1]} triangles.
export const SHELL = {{verts:{counts[0]}, tris:{counts[1]}, data:
{chunks}}}
""")
    return out, len(blob)

def measure(Pts, kind):
    mm = Pts * 1000
    rows = {}
    for y in (1600, 1450, 1350, 1250, 1150, 1050, 950, 850, 720, 600, 505, 400, 300, 150):
        sel = np.abs(mm[:, 1] - y) < 25
        if sel.any():
            rows[y] = (mm[sel, 0].max() - mm[sel, 0].min(),
                       mm[sel, 2].max() - mm[sel, 2].min())
    return rows

def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    P.DATA = sys.argv[1]
    j, bin_ = P.read_glb(sys.argv[2])
    names, world, rig = P.rig_joints(j, bin_)
    for person_id in PEOPLE:
        Pts, N, tris, JI, JW, kind = build_shell(person_id, rig, names)
        out, size = encode(person_id, Pts, N, tris, JI, JW, kind)
        kinds = {int(k): int((kind == k).sum()) for k in np.unique(kind)}
        print(person_id, len(Pts), 'verts', len(tris), 'tris', size, 'bytes raw',
              'kinds', kinds)
        print('  heights mm y[min,max]', round(Pts[:, 1].min() * 1000),
              round(Pts[:, 1].max() * 1000),
              'widths', {y: round(w) for y, (w, d) in measure(Pts, kind).items()})

if __name__ == '__main__':
    main()

"""Bake MPFB2 (CC0) base body into compact skinned NPC geometry.

  MPFB_DATA=~/workspace/tools/mpfb2/src/mpfb/data python3 scripts/npc-bake.py

Writes src/expansion/npc-body-data.js: one decimated, reposed (arms and
legs down, feet flat) skinned body in four macro variants (masc/fem/
broad/older) at two LODs, plus helper-hair and skirt geometry. NPCs
share topology/weights/UVs; only positions differ per variant, stored
as int8 deltas from the neutral body. Clothing/skin colour is applied
at runtime (vertex colours + shader), so no textures are baked here.
"""
import sys, os, json, base64, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import person as P

P.DATA = os.environ.get('MPFB_DATA', '/home/hatch/workspace/tools/mpfb2/src/mpfb/data')

BONES = ['hips','torso','head','upperArmR','forearmR','upperArmL','forearmL',
         'thighR','calfR','footR','thighL','calfL','footL']
def bone_of(mh):
    if mh in ('Root','pelvis','spine_01'): return 'hips'
    if mh in ('spine_02','spine_03','clavicle_l','clavicle_r'): return 'torso'
    if mh in ('neck_01','head'): return 'head'
    for s, S in (('l','L'),('r','R')):
        if mh == f'upperarm_{s}': return 'upperArm'+S
        if mh == f'lowerarm_{s}' or mh == f'hand_{s}' or mh.endswith('_'+s) and any(
                f in mh for f in ('thumb','index','middle','ring','pinky')):
            return 'forearm'+S
        if mh == f'thigh_{s}': return 'thigh'+S
        if mh == f'calf_{s}': return 'calf'+S
        if mh in (f'foot_{s}', f'ball_{s}'): return 'foot'+S
    return 'hips'

# Per-vertex mapped bone weights (dense 13) + dominant original bone.
W = None; DOM = None
def weights(n):
    global W, DOM
    if W is not None: return W, DOM
    W = np.zeros((n, len(BONES)), np.float32)
    best = {}
    for mh, lst in P.skin().items():
        b = BONES.index(bone_of(mh))
        for i, w in lst:
            W[i, b] += w
            if w > best.get(i, (0, ''))[0]: best[i] = (w, mh)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
    DOM = [best.get(i, (0, 'pelvis'))[1] for i in range(n)]
    return W, DOM

def quat_from_to(a, b):
    a = a/np.linalg.norm(a); b = b/np.linalg.norm(b)
    v = np.cross(a, b); c = float(np.dot(a, b))
    if c < -0.9999:
        ax = np.cross(a, [1,0,0])
        if np.linalg.norm(ax) < .1: ax = np.cross(a, [0,0,1])
        ax /= np.linalg.norm(ax); ang = math.pi
    else:
        ax = v; s = np.linalg.norm(v)
        if s < 1e-8: return np.eye(3)
        ax = v/s; ang = math.atan2(s, c)
    K = np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]])
    return np.eye(3) + math.sin(ang)*K + (1-math.cos(ang))*(K@K)

def repose(V, macro):
    """Return reposed verts (feet on y=0), joint positions dict."""
    J = P.joints(V)
    j = {k: v[0].copy() for k, v in J.items()}
    Wm, _ = weights(len(V))
    # Absolute bind->reposed rotation + pivot per bone.
    R = {b: np.eye(3) for b in BONES}
    piv_bind = {'hips': j['pelvis'], 'torso': j['spine_02'], 'head': j['head']}
    piv_new = dict(piv_bind)
    for s, S, side in (('l','L',1),('r','R',-1)):
        # Leg: thigh/calf to near vertical, foot keeps sole flat.
        hip, knee, ank = j[f'thigh_{s}'], j[f'calf_{s}'], j[f'foot_{s}']
        R['thigh'+S] = quat_from_to(knee-hip, np.array([side*.035,-1,.012]))
        knee_n = hip + R['thigh'+S] @ (knee-hip)
        R['calf'+S] = quat_from_to(ank-knee, np.array([side*.015,-1,-.01]))
        ank_n = knee_n + R['calf'+S] @ (ank-knee)
        piv_bind.update({f'thigh{S}': hip, f'calf{S}': knee, f'foot{S}': ank})
        piv_new.update({f'thigh{S}': hip, f'calf{S}': knee_n, f'foot{S}': ank_n})
        # Arm: upper arm down with slight out-angle, forearm down/forward.
        sh, el, wr = j[f'upperarm_{s}'], j[f'lowerarm_{s}'], j[f'hand_{s}']
        R['upperArm'+S] = quat_from_to(el-sh, np.array([side*.15,-1,-.03]))
        el_n = sh + R['upperArm'+S] @ (el-sh)
        R['forearm'+S] = quat_from_to(wr-el, np.array([side*.07,-1,.16]))
        piv_bind.update({f'upperArm{S}': sh, f'forearm{S}': el})
        piv_new.update({f'upperArm{S}': sh, f'forearm{S}': el_n})
    out = np.zeros_like(V)
    for bi, b in enumerate(BONES):
        w = Wm[:, bi:bi+1]
        if w.max() < 1e-4: continue
        out += w * ((V - piv_bind[b]) @ R[b].T + piv_new[b])
    # Hands: pull fingers toward the hand centre so they read as a
    # relaxed hand at NPC distance, not splayed claws.
    _, dom = weights(len(V))
    for side in ('l', 'r'):
        mask = np.array([d.startswith('hand_'+side) or
            (d.endswith('_'+side) and any(f in d for f in
             ('thumb','index','middle','ring','pinky'))) for d in dom])
        if mask.any():
            cen = out[mask].mean(0)
            out[mask] = cen + (out[mask]-cen) * [.62, .8, .68]
    # Ground: shift so lowest foot vertex sits at y=0.
    foot = (Wm[:, BONES.index('footL')] + Wm[:, BONES.index('footR')]) > .5
    dy = -out[foot, 1].min()
    out[:, 1] += dy
    joints = {b: (piv_new[b] + [0, dy, 0]).tolist() for b in BONES}
    joints['neck'] = (j['neck_01'] + [0, dy, 0]).tolist()
    joints['crown'] = float(out[:, 1].max())
    return out, joints

REGIONS = ['skin','top','shirt','hips','thigh','shin','sleeve','forearm','shoe','sole']
def regions(V, normals):
    Wm, dom = weights(len(V))
    reg = np.zeros(len(V), np.uint8)
    for i in range(len(V)):
        b = BONES[int(np.argmax(Wm[i]))]; y = V[i,1]; d = dom[i]
        if b in ('hips',): reg[i] = 3
        elif b == 'torso':
            if y < .995: reg[i] = 3
            elif normals[i,2] > .45 and abs(V[i,0]) < .088 and y < 1.44: reg[i] = 2
            else: reg[i] = 1
        elif b == 'head': reg[i] = 0
        elif b.startswith('upperArm'): reg[i] = 6
        elif b.startswith('forearm'):
            reg[i] = 0 if (d.startswith('hand') or any(f in d for f in
                ('thumb','index','middle','ring','pinky'))) else 7
        elif b.startswith('thigh'): reg[i] = 4
        elif b.startswith('calf'): reg[i] = 5
        elif b.startswith('foot'): reg[i] = 9 if y < .028 else 8
    return reg

def vertex_normals(V, tris):
    n = np.zeros_like(V)
    a, b, c = V[tris[:,0]], V[tris[:,1]], V[tris[:,2]]
    fn = np.cross(b-a, c-a)
    for k in range(3): np.add.at(n, tris[:,k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

def cell_size(reg, lod, V):
    base = {'hi': .0225, 'low': .036}[lod]
    fine = {'hi': .0095, 'low': .02}[lod]
    hand = {'hi': .020, 'low': .028}[lod]
    # skin region: head fine, hands coarse so fingers merge to a mitten
    return np.where(reg == 0, np.where(V[:,1] > 1.38, fine, hand), base)

def cluster(V, tris, reg, lod):
    """Vertex-cluster decimation; returns cluster id per source vertex."""
    cell = cell_size(reg, lod, V)
    keys = {}
    cid = np.empty(len(V), np.int32)
    for i, p in enumerate(V):
        k = tuple(np.floor(p / cell[i]).astype(int)) + (round(float(cell[i]),3),)
        if k not in keys: keys[k] = len(keys)
        cid[i] = keys[k]
    return cid, len(keys)

def build_lod(variants, tris, reg, lod):
    neutral = variants['neutral'][0]
    cid, n = cluster(neutral, tris, reg, lod)
    counts = np.bincount(cid, minlength=n).astype(np.float64)
    # Region: majority vote. Weights: average. UV from neutral position.
    Wm, _ = weights(len(neutral))
    votes = np.stack([np.bincount(cid[reg == r], minlength=n) for r in range(len(REGIONS))], 1)
    reg_c = votes.argmax(1).astype(np.uint8)
    w_c = np.stack([np.bincount(cid, Wm[:, b], minlength=n) for b in range(len(BONES))], 1)
    w_c /= np.maximum(w_c.sum(1, keepdims=True), 1e-6)
    pos = {}
    for name, (V, joints) in variants.items():
        p = np.stack([np.bincount(cid, V[:, k], minlength=n) for k in range(3)], 1)
        pos[name] = p / counts[:, None]
    # Faces: map, drop degenerate/duplicate.
    f = cid[tris]
    keep = (f[:,0] != f[:,1]) & (f[:,1] != f[:,2]) & (f[:,0] != f[:,2])
    f = f[keep]
    seen = set(); faces = []
    for tri in f:
        k = tuple(sorted(tri.tolist()))
        if k in seen: continue
        seen.add(k); faces.append(tri)
    faces = np.array(faces, np.int32)
    # Drop unused clusters, remap.
    used = np.unique(faces)
    remap = -np.ones(n, np.int32); remap[used] = np.arange(len(used))
    faces = remap[faces]
    return {'pos': {k: v[used] for k, v in pos.items()}, 'faces': faces,
            'reg': reg_c[used], 'w': w_c[used]}

def uvs(Pn, reg, joints):
    uv = np.zeros((len(Pn), 2), np.float64)
    head_c = np.array([0, joints['head'][1] + .075, .01])
    for i, p in enumerate(Pn):
        r = reg[i]
        if r == 0 and p[1] > 1.40:  # head: spherical, face centre u=.25
            d = p - head_c
            ang = math.atan2(d[0], d[2])          # 0 at face front
            uv[i] = [.25 + ang / (2*math.pi) * .46,
                     .97 - max(0., min(1., (1.72 - p[1]) / .34)) * .40]
        elif r in (1, 2, 3, 6, 7):  # torso/arms clothing atlas half
            cx = 0 if r in (1,2,3) else math.copysign(.235, p[0])
            ang = math.atan2(p[0]-cx, p[2])       # 0 at front
            v = .36 + max(0., min(1., (p[1]-.82)/.66)) * .60 if r in (1,2,3) \
                else .52 + max(0., min(1., (p[1]-.92)/.46)) * .44
            uv[i] = [.75 + ang/(2*math.pi)*.92, v]
        elif r in (4, 5):  # legs
            cx = math.copysign(.105, p[0])
            ang = math.atan2(p[0]-cx, p[2])
            uv[i] = [.75 + ang/(2*math.pi)*.92,
                     .03 + max(0., min(1., p[1]/.95)) * .30]
        elif r in (8, 9):  # shoe: planar from above
            uv[i] = [.60 + (p[0]+.25)*.5, .03 + max(0., min(1., (p[2]+.05)/.32))*.12]
        else:  # neck/hands skin: plain patch
            uv[i] = [.55, .06]  # plain white cloth patch
    return uv

def b64(arr): return base64.b64encode(arr.tobytes()).decode()

def pack_lod(lod_data, joints):
    faces = lod_data['faces']; reg = lod_data['reg']; w = lod_data['w']
    Pn = lod_data['pos']['neutral']
    uv = uvs(Pn, reg, joints)
    # Seam fix: duplicate verts where a face crosses the u wrap in its atlas half.
    # Simpler: clamp per-face u spread by shifting u of verts >0.5 spread.
    # (Faces at the back seam will stretch a near-uniform texture strip.)
    top = np.argsort(-w, 1)[:, :4]
    tw = np.take_along_axis(w, top, 1)
    tw = tw / tw.sum(1, keepdims=True)
    out = {'index': b64(faces.astype('<u2')), 'region': b64(reg.astype(np.uint8)),
           'skinIndex': b64(top.astype(np.uint8)),
           'skinWeight': b64(np.round(tw*255).astype(np.uint8)),
           'uv': b64(np.round(np.clip(uv,0,1)*65535).astype('<u2')),
           'verts': len(Pn), 'tris': len(faces), 'pos': {}}
    lo, hi = Pn.min(0), Pn.max(0)
    q = np.round((Pn-lo)/np.maximum(hi-lo,1e-6)*65535).astype('<u2')
    out['pos']['neutral'] = {'data': b64(q), 'min': lo.round(4).tolist(),
                             'size': (hi-lo).round(4).tolist()}
    for name, p in lod_data['pos'].items():
        if name == 'neutral': continue
        # int8 delta from neutral, +-0.09 m at 0.7 mm steps
        d = np.clip(np.round((p-Pn)/0.0007), -127, 127).astype(np.int8)
        out['pos'][name] = {'delta': b64(d)}
    return out

VARIANTS = {
  'neutral': dict(gender=.5, age=.5, muscle=.5, weight=.5),
  'masc':    dict(gender=.93, age=.5, muscle=.6, weight=.52),
  'fem':     dict(gender=.07, age=.5, muscle=.42, weight=.46),
  'broad':   dict(gender=.6, age=.55, muscle=.75, weight=.82),
  'older':   dict(gender=.45, age=.85, muscle=.36, weight=.44),
}
_load_obj = P.load_obj
_obj_cache = None
def _cached_obj():
    global _obj_cache
    if _obj_cache is None: _obj_cache = _load_obj()
    return _obj_cache
P.load_obj = _cached_obj

def main():
    base = dict(height=.5, proportions=.5, african=.33, asian=.33, caucasian=.34)
    variants = {}; tris = None; reg = None
    for name, macro in VARIANTS.items():
        V, VT, F, FT, G = P.build({**base, **macro})
        Fb = [f for f, g in zip(F, G) if g == 'body']
        t = []
        for f in Fb:
            t.append(f[:3])
            if len(f) == 4: t.append([f[0], f[2], f[3]])
        tris = np.array(t, np.int32)
        Vr, joints = repose(V, macro)
        variants[name] = (Vr, joints)
        print(name, 'bounds', Vr.min(0).round(3), Vr.max(0).round(3),
              'crown', round(joints['crown'],3))
        if name == 'neutral':
            reg = regions(Vr, vertex_normals(Vr, tris))
            print('regions', {REGIONS[r]: int((reg==r).sum()) for r in range(len(REGIONS))})
    data = {'bones': BONES, 'regions': REGIONS,
            'joints': {k: v[1] for k, v in variants.items() if k != 'neutral'},
            'lod': {}}
    for lod in ('hi', 'low'):
        d = build_lod(variants, tris, reg, lod)
        data['lod'][lod] = pack_lod(d, variants['neutral'][1])
        print(lod, data['lod'][lod]['verts'], 'verts', data['lod'][lod]['tris'], 'tris')
    data['hair'] = {}
    V, VT, F, FT, G = P.build({**base, **VARIANTS['neutral']})
    for grp, variants_y in (('helper-hair', {'long': 0, 'bob': 1.34, 'crop': 1.50}),
                            ('helper-skirt', {'skirt': .38})):
        faces_g = [f for f, g in zip(F, G) if g == grp]
        tris_g = []
        for f in faces_g:
            tris_g.append(f[:3])
            if len(f) == 4: tris_g.append([f[0], f[2], f[3]])
        tris_g = np.array(tris_g, np.int32)
        # Repose like the body (identity for head/hips) and ground-shift.
        dy = variants['neutral'][1]['hips'][1] - P.joints(V)['pelvis'][0][1]
        Vg = V + [0, dy, 0]
        if grp == 'helper-hair':
            # The helper is a solid volume with a sheet over the face.
            # Part it: front-centre vertices move to the sides, forming
            # two strands and a hairline instead of a face curtain.
            m = (Vg[:,1] < 1.615) & (Vg[:,2] > .04) & (np.abs(Vg[:,0]) < .07)
            Vg[m,0] = np.sign(Vg[m,0] + 1e-6) * .07
            Vg[m,2] = np.minimum(Vg[m,2], .088)
        for vname, ymin in variants_y.items():
            keep = Vg[tris_g][:, :, 1].min(1) > ymin
            t = tris_g[keep]
            used = np.unique(t)
            remap = -np.ones(len(Vg), np.int32); remap[used] = np.arange(len(used))
            p = Vg[used]
            # cluster-decimate to ~14 mm
            keys = {}; cid = np.empty(len(p), np.int32)
            for i, pt in enumerate(p):
                cell = .010 if grp == 'helper-hair' else .020
                k = tuple(np.floor(pt/cell).astype(int))
                if k not in keys: keys[k] = len(keys)
                cid[i] = keys[k]
            counts = np.bincount(cid).astype(float)
            pc = np.stack([np.bincount(cid, p[:,k]) for k in range(3)],1)/counts[:,None]
            f2 = cid[remap[t]]
            ok = (f2[:,0]!=f2[:,1]) & (f2[:,1]!=f2[:,2]) & (f2[:,0]!=f2[:,2])
            f2 = f2[ok]
            seen=set(); fl=[]
            for tri in f2:
                k=tuple(sorted(tri.tolist()))
                if k in seen: continue
                seen.add(k); fl.append(tri)
            f2 = np.array(fl, np.int32)
            used2 = np.unique(f2); remap2 = -np.ones(len(pc), np.int32)
            remap2[used2] = np.arange(len(used2)); f2 = remap2[f2]; pc = pc[used2]
            lo, hi = pc.min(0), pc.max(0)
            q = np.round((pc-lo)/np.maximum(hi-lo,1e-6)*65535).astype('<u2')
            # spherical-ish uv around head centre / cylindrical for skirt
            if grp == 'helper-hair':
                d = pc - [0, 1.615, .01]
                uv = np.stack([.5+np.arctan2(d[:,0],d[:,2])/(2*np.pi),
                               np.clip((pc[:,1]-1.0)/.72,0,1)],1)
            else:
                uv = np.stack([.5+np.arctan2(pc[:,0],pc[:,2])/(2*np.pi),
                               np.clip((pc[:,1]-.42)/.62,0,1)],1)
            data['hair'][vname] = {'index': b64(f2.astype('<u2')),
                'pos': b64(q), 'min': lo.round(4).tolist(),
                'size': (hi-lo).round(4).tolist(),
                'uv': b64(np.round(np.clip(uv,0,1)*65535).astype('<u2')),
                'verts': len(pc), 'tris': len(f2)}
            print(vname, len(pc), 'verts', len(f2), 'tris')
    js = '// Generated by scripts/npc-bake.py from MPFB2 base body (CC0 1.0).\n' \
         'export const NPC_BODY = ' + json.dumps(data) + '\n'
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..',
                       'src', 'expansion', 'npc-body-data.js')
    open(out, 'w').write(js)
    print('wrote', out, len(js), 'bytes')

if __name__ == '__main__':
    main()

// Bind-pose figure render for suit-fit checks: cuts a person the way the
// game does (cut.js), dresses them in an outfit (wardrobe.js), applies the
// vertex shader's suit shaping (layers.js suitShape/legShape, mirrored
// below -- keep the two in step), and rasterises front/back/side
// silhouettes to PNG with flat shading. No GPU needed, so proportions can
// be eyeballed and measured headlessly.
//
//   node scripts/suit-bake/render-figure.mjs [person] [outfit] [tag]
//   e.g. node scripts/suit-bake/render-figure.mjs spidermiles upgraded ffh-fix
import {NodeIO} from '@gltf-transform/core'
import sharp from 'sharp'
import {cuttingTable} from '../../src/player/atelier.js'
import {standIn, cut} from '../../src/player/cut.js'
import {dress, outfit} from '../../src/player/wardrobe.js'
import {looks} from '../../src/player/people/all.js'

const [person = 'spidermiles', outfitId = 'upgraded', tag = 'ffh-fix'] =
  process.argv.slice(2)

// --- layers.js suit shaping, mirrored -------------------------------------
const sat = v => Math.min(1, Math.max(0, v))
const sstep = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a, b, t) => a + (b - a) * t
const gauss = (v, c, w) => Math.exp(-(((v - c) / w) ** 2))

export function suitShape(p) {
  const ax = Math.abs(p[0])
  const fx = (.70 + .04 * sstep(950, 1100, p[1]) + .06 * sstep(1150, 1320, p[1]))
    * (.90 + .10 * sstep(900, 1020, p[1]))
  const fz = .70 + .05 * sstep(950, 1120, p[1]) + .07 * sstep(1180, 1350, p[1])
  const torso = [p[0] * fx, p[1] + 68 * (1 - sstep(873, 1010, p[1])), p[2] * fz]
  const pec = gauss(ax, 88, 74) * gauss(p[1], 1338, 72)
  const absM = gauss(ax, 0, 86) * gauss(p[1], 1145, 118)
  const lat = gauss(ax, 128, 62) * gauss(p[1], 1260, 150)
  if (p[2] > 0) torso[2] += 15 * pec + 8 * absM
  if (p[2] < 0) torso[2] -= 13 * lat
  torso[0] += Math.sign(p[0]) * 7 * lat
  torso[1] = mix(torso[1], 945, .75 * (1 - sstep(900, 980, p[1])))
  const neck = sstep(1400, 1480, p[1]) * sstep(150, 90, ax)
  torso[0] *= mix(1, .80, neck)
  torso[2] *= mix(1, .82, neck)
  const side = p[0] < 0 ? -1 : 1
  const a = [side * 178, 1438, 2], b = [side * 538, 1008, 28]
  const ab = b.map((v, i) => v - a[i])
  const t = sat(ab.reduce((s, v, i) => s + (p[i] - a[i]) * v, 0) /
    ab.reduce((s, v) => s + v * v, 0))
  const axis = a.map((v, i) => v + ab[i] * t)
  const f = .62 - .10 * sstep(.05, .35, t) + .04 * sstep(.30, .55, t) -
    .02 * sstep(.62, .85, t) + .12 * sstep(.82, 1, t)
  const off = p.map((v, i) => v - axis[i])
  off[2] *= .72
  const arm = axis.map((v, i) => v + off[i] * f)
  const m = sstep(200, 285, ax)
  return torso.map((v, i) => mix(v, arm[i], m))
}
export function legShape(p) {
  const side = p[0] < 0 ? -1 : 1
  const cx = side * 92
  const f = 1.02 + .10 * gauss(p[1], 730, 200) - .04 * gauss(p[1], 505, 70) +
    .09 * gauss(p[1], 370, 120) - .18 * sstep(380, 280, p[1])
    - .12 * sstep(260, 210, p[1])
  const fz = 1.02 + .05 * gauss(p[1], 720, 220) + .04 * gauss(p[1], 370, 120) -
    .08 * sstep(300, 180, p[1])
  return [cx + (p[0] - cx) * f, p[1], p[2] * fz]
}
export function bootShape(p) {
  const cx = (p[0] < 0 ? -1 : 1) * 92
  return [cx + (p[0] - cx) * .88, p[1], p[2] * .94]
}
const SUIT_KINDS = new Set([13, 14, 21, 23, 24, 25, 26, 28, 29, 30])
const LEG_KINDS = new Set([22, 27, 31])
const BOOT_KINDS = new Set([33])
export function shaped(p, kind) {
  if (SUIT_KINDS.has(kind)) return suitShape(p)
  if (LEG_KINDS.has(kind)) return legShape(p)
  if (BOOT_KINDS.has(kind)) return bootShape(p)
  return p
}

// --- cut + dress -----------------------------------------------------------
async function figure(personId) {
  const io = new NodeIO()
  const doc = await io.read(`out/scans/people/${personId}.glb`)
  const root = doc.getRoot()
  const prim = root.listMeshes()[0].listPrimitives()[0]
  const skin = root.listSkins()[0]
  const joints = skin.listJoints()
  const attributes = {}
  for (const [name, sem] of [['position', 'POSITION'], ['normal', 'NORMAL'],
      ['uv', 'TEXCOORD_0'], ['skinIndex', 'JOINTS_0'], ['skinWeight', 'WEIGHTS_0']]) {
    const acc = prim.getAttribute(sem)
    attributes[name] = {array: acc.getArray(), size: acc.getElementSize(),
      normalized: acc.getNormalized()}
  }
  const inverses = skin.getInverseBindMatrices().getArray()
  const sent = {attributes, index: prim.getIndices().getArray(),
    bind: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]),
    names: joints.map(j => j.getName()), inverses}
  return cut(cuttingTable(standIn(sent)), looks[personId] ?? {})
}

const {geometry, parts} = await figure(person)
const pos = geometry.getAttribute('position').array
const norm = geometry.getAttribute('normal').array
const pigment = geometry.getAttribute('pigment').array
const index = geometry.index.array
const dressed = new Float32Array(pigment.length)
dress(dressed, pigment, parts, outfit(outfitId), pos)

const verts = []
for (let i = 0; i < pos.length / 3; i++) {
  const kind = Math.round(dressed[4 * i + 3])
  if (kind === 19) { verts.push(null); continue } // GONE
  const rest = [pos[3*i] * 1000, pos[3*i+1] * 1000, pos[3*i+2] * 1000]
  verts.push({p: shaped(rest, kind), rest, kind,
    n: [norm[3*i], norm[3*i+1], norm[3*i+2]],
    c: [dressed[4*i], dressed[4*i+1], dressed[4*i+2]]})
}

if (process.env.ARM_DEBUG) {
  for (const [lo,hi] of [[0,.15],[.15,.35],[.35,.55],[.55,.75],[.75,.9],[.9,1.01]]) {
    let mx=0, mxr=0
    for (const v of verts) {
      if (!v || v.kind !== 30 || v.rest[0] < 0) continue
      const a=[178,1438,2], b=[538,1008,28], ab=b.map((q,i)=>q-a[i])
      const t=sat(ab.reduce((s,q,i)=>s+(v.rest[i]-a[i])*q,0)/ab.reduce((s,q)=>s+q*q,0))
      if (t<lo||t>=hi) continue
      const axis=a.map((q,i)=>q+ab[i]*t)
      mx=Math.max(mx, Math.hypot(...v.p.map((q,i)=>q-axis[i])))
      mxr=Math.max(mxr, Math.hypot(...v.rest.map((q,i)=>q-axis[i])))
    }
    console.log(`arm t[${lo},${hi}) radius rest=${mxr.toFixed(0)} shaped=${mx.toFixed(0)}`)
  }
  for (const y of [1350,1250,1150,1050,950]) {
    let lo=1e9,hi=-1e9
    for (const v of verts) if (v && v.kind===29 && Math.abs(v.p[1]-y)<25) {
      lo=Math.min(lo,v.p[0]); hi=Math.max(hi,v.p[0]) }
    console.log(`torso y=${y} width=${(hi-lo).toFixed(0)}`)
  }
}
// Silhouette widths (front view) per height band, for proportion checks.
for (const y of [1600, 1450, 1350, 1250, 1150, 1050, 950, 850, 720, 600, 505, 400, 300, 150]) {
  let lo = 1e9, hi = -1e9, zlo = 1e9, zhi = -1e9
  for (const v of verts) {
    if (!v || Math.abs(v.p[1] - y) > 25) continue
    lo = Math.min(lo, v.p[0]); hi = Math.max(hi, v.p[0])
    zlo = Math.min(zlo, v.p[2]); zhi = Math.max(zhi, v.p[2])
  }
  if (hi > lo) console.log(`y=${y} width=${(hi-lo).toFixed(0)}mm depth=${(zhi-zlo).toFixed(0)}mm x[${lo.toFixed(0)},${hi.toFixed(0)}]`)
}

// --- rasterise -------------------------------------------------------------
const W = 520, H = 760, scale = H / 1900
function render(view) {
  const img = new Uint8Array(W * H * 3).fill(38)
  const depth = new Float32Array(W * H).fill(-1e9)
  const tris = []
  for (let k = 0; k < index.length; k += 3) {
    const vs = [index[k], index[k+1], index[k+2]].map(i => verts[i])
    if (vs.some(v => !v)) continue
    tris.push(vs)
  }
  const proj = v => view === 'side'
    ? [W/2 + v.p[2] * scale, H - (v.p[1] + 60) * scale, v.p[0]]
    : [W/2 + (view === 'back' ? -v.p[0] : v.p[0]) * scale,
       H - (v.p[1] + 60) * scale, view === 'back' ? -v.p[2] : v.p[2]]
  const light = view === 'side' ? [1, .4, .3] : [.35, .5, 1]
  const ll = Math.hypot(...light)
  for (const vs of tris) {
    const ps = vs.map(proj)
    const [x0, x1] = [Math.min(...ps.map(p => p[0])), Math.max(...ps.map(p => p[0]))]
    const [y0, y1] = [Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[1]))]
    const area = (ps[1][0]-ps[0][0]) * (ps[2][1]-ps[0][1]) -
      (ps[1][1]-ps[0][1]) * (ps[2][0]-ps[0][0])
    if (!area) continue
    const n = vs[0].n
    const facing = view === 'back' ? -n[2] : view === 'side' ? n[0] : n[2]
    const shade = .38 + .62 * Math.max(0,
      (n[0]*light[0] + n[1]*light[1] + (view === 'back' ? -n[2] : n[2])*light[2]) / ll)
    // Baked FFH regions: flat design colours so the silhouette reads.
    const kind = vs[0].kind, rest = vs[0].rest
    let c = vs[0].c
    if (kind === 29) c = Math.abs(rest[0]) > 118 && rest[1] < 1380 ? [.07,.07,.09] : [.72,.07,.10]
    else if (kind === 30 || kind === 31) c = [.08,.08,.10]
    else if (kind === 32) c = [.10,.10,.12]
    else if (kind === 33) c = [.68,.06,.09]
    else if (kind === 34) c = [.72,.07,.10]
    if (facing < -.25) continue
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H-1, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W-1, x1); x++) {
        const w0 = ((ps[1][0]-x)*(ps[2][1]-y) - (ps[1][1]-y)*(ps[2][0]-x)) / area
        const w1 = ((ps[2][0]-x)*(ps[0][1]-y) - (ps[2][1]-y)*(ps[0][0]-x)) / area
        const w2 = 1 - w0 - w1
        if (w0 < 0 || w1 < 0 || w2 < 0) continue
        const d = w0*ps[0][2] + w1*ps[1][2] + w2*ps[2][2]
        const o = y * W + x
        if (d <= depth[o]) continue
        depth[o] = d
        for (let ch = 0; ch < 3; ch++)
          img[o*3+ch] = Math.min(255, 255 * Math.pow(c[ch], .55) * shade + 14)
      }
  }
  return sharp(img, {raw: {width: W, height: H, channels: 3}}).png().toBuffer()
}
for (const view of ['front', 'back', 'side']) {
  const file = `out/shots-suits/${tag}-${person}-${view}.png`
  await sharp(await render(view)).toFile(file)
  console.log(file)
}

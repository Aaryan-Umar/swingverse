// Bind-pose render of a fitted suit shell (shell.py) wearing the baked
// Far From Home atlas, for proportion/panel checks without a GPU.
//
//   node scripts/suit-bake/render-shell.mjs [person] [tag]
//   e.g. node scripts/suit-bake/render-shell.mjs spidermiles mesh-ffh
import sharp from 'sharp'
import {inflateSync} from 'node:zlib'
import {FFH_DATA} from '../../src/player/ffh-data.js'

const [person = 'spidermiles', tag = 'mesh-ffh'] = process.argv.slice(2)
const {SHELL} = await import(`../../src/player/suit-shell-${person}.js`)
const {verts, tris, data} = SHELL
const bytes = inflateSync(Buffer.from(data, 'base64'))
let o = 0
const take = (Type, n) => {
  const a = new Type(bytes.buffer, bytes.byteOffset + o, n)
  o += a.byteLength
  return a
}
const pos = take(Int16Array, verts * 3)
const nor = take(Int8Array, verts * 3)
const joints = take(Uint8Array, verts * 4)
const weights = take(Uint8Array, verts * 4)
const kind = take(Uint8Array, verts)
const index = take(Uint16Array, tris * 3)

const atlasImg = sharp(Buffer.from(FFH_DATA.albedo1024, 'base64'))
const {data: atlas, info} = await atlasImg.raw().toBuffer({resolveWithObject: true})
const AW = info.width, AH = info.height, AC = info.channels

// layers.js ffhUV, mirrored (shell kinds share the baked charts).
function ffhUV(k, x, y, z) {
  if (k >= 35) k -= 6
  const arc = Math.atan2(x, z) * 185
  if (k === 29) {
    const bArc = ((arc - 290 + 581) % 1162 + 1162) % 1162 - 581
    return [(bArc + 581) / 1162, 1 - (1520 - y) / 690 * .390625]
  }
  if (k === 31) {
    const side = x < 0 ? 0 : 1, cx = x < 0 ? -92 : 92
    const ang = Math.atan2(x - cx, z)
    return [(side * 256 + (ang + Math.PI) / (2 * Math.PI) * 256) / 1024,
      1 - (400 + (980 - y) / 860 * 400) / 1024]
  }
  if (k === 30) {
    const ax = Math.min(650, Math.max(130, Math.abs(x)))
    const axisY = 1438 + (1008 - 1438) * Math.min(1, Math.max(0, (ax - 190) / 348))
    const ang = Math.atan2(y - axisY, z - 14)
    return [(512 + (ax - 130) / 520 * 512) / 1024,
      1 - (400 + (Math.PI - ang) / (2 * Math.PI) * 400) / 1024]
  }
  if (k === 32)
    return [(512 + (Math.abs(x) - 430) / 230 * 256) / 1024,
      1 - (800 + (1120 - y) / 280 * 224) / 1024]
  if (k === 33)
    return [(x + 210) / 420 * .5, 1 - (800 + (180 - z) / 360 * 224) / 1024]
  const headArc = Math.atan2(x, z) * 90
  return [(768 + (headArc + 283) / 566 * 256) / 1024,
    1 - (800 + (1760 - y) / 280 * 224) / 1024]
}
function sample(k, x, y, z) {
  const [u, v] = ffhUV(k, x, y, z)
  const px = Math.min(AW - 1, Math.max(0, Math.round(u * (AW - 1))))
  const py = Math.min(AH - 1, Math.max(0, Math.round((1 - v) * (AH - 1))))
  const i = (py * AW + px) * AC
  return [atlas[i], atlas[i + 1], atlas[i + 2]]
}
// The shader's expressive lens, approximated: white teardrop per eye.
function lens(x, y, z) {
  if (z < 55) return 0
  let qx = Math.abs(x) - 37, qy = y - 1628
  const ca = Math.cos(-.42), sa = Math.sin(-.42)
  const rx = qx * ca - qy * sa, ry = qx * sa + qy * ca
  const d = Math.hypot(rx / 20, ry / 29)
  return d < 1 ? 1 : d < 1.18 ? .25 : 0
}

for (const y of [1600, 1450, 1350, 1250, 1150, 1050, 950, 850, 720, 600, 505, 400, 300, 150]) {
  let lo = 1e9, hi = -1e9, zlo = 1e9, zhi = -1e9
  for (let i = 0; i < verts; i++) {
    if (Math.abs(pos[3 * i + 1] - y) > 25) continue
    lo = Math.min(lo, pos[3 * i]); hi = Math.max(hi, pos[3 * i])
    zlo = Math.min(zlo, pos[3 * i + 2]); zhi = Math.max(zhi, pos[3 * i + 2])
  }
  if (hi > lo) console.log(`y=${y} width=${hi - lo}mm depth=${zhi - zlo}mm`)
}

const W = 520, H = 760, scale = H / 1900
// Posed arm views: rotate arm-chain vertices about the shoulder pivot
// by their skin-weight share (clavicle takes a quarter), approximating
// the game's skinning -- arms down like the reference turnaround, and
// raised overhead like a swing reach, to judge the deltoid cap.
function posed(view) {
  if (view !== 'down' && view !== 'raised') return pos
  const out = Float32Array.from(pos)
  const total = view === 'down' ? -0.61 : 2.44   // radians, left arm
  for (let i = 0; i < verts; i++) {
    for (const [lo, hi, clav, pivot, sgn] of [[23, 47, 22, [158, 1389], 1], [49, 73, 48, [-160, 1389], -1]]) {
      let share = 0
      for (let k = 0; k < 4; k++) {
        const j = joints[4 * i + k], w = weights[4 * i + k] / 255
        if (j >= lo && j <= hi) share += w
        else if (j === clav) share += w * 0.25
      }
      if (!share) continue
      const a = total * sgn * share, c = Math.cos(a), sn = Math.sin(a)
      const x = out[3 * i] - pivot[0], y = out[3 * i + 1] - pivot[1]
      out[3 * i] = pivot[0] + x * c - y * sn
      out[3 * i + 1] = pivot[1] + x * sn + y * c
    }
  }
  return out
}
async function render(view) {
  const pos = posed(view)
  const img = new Uint8Array(W * H * 3).fill(38)
  const depth = new Float32Array(W * H).fill(-1e9)
  const proj = i => {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2]
    if (view === 'neck') return [W / 2 + x * scale * 2.6, H * .62 - (y - 1450) * scale * 2.6, z]
    if (view === 'side') return [W / 2 + z * scale, H - (y + 60) * scale, x]
    if (view === 'back') return [W / 2 - x * scale, H - (y + 60) * scale, -z]
    return [W / 2 + x * scale, H - (y + 60) * scale, z]
  }
  const light = [.35, .5, 1], ll = Math.hypot(...light)
  for (let t = 0; t < index.length; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]]
    const ps = ids.map(proj)
    const area = (ps[1][0] - ps[0][0]) * (ps[2][1] - ps[0][1]) -
      (ps[1][1] - ps[0][1]) * (ps[2][0] - ps[0][0])
    if (!area) continue
    const n = [0, 1, 2].map(k =>
      (nor[3 * ids[0] + k] + nor[3 * ids[1] + k] + nor[3 * ids[2] + k]) / 381)
    const facing = view === 'back' ? -n[2] : view === 'side' ? n[0] : n[2]
    if (facing < -.85) continue
    const shade = .42 + .68 * Math.max(0,
      (n[0] * light[0] + n[1] * light[1] + (view === 'back' ? -n[2] : n[2]) * light[2]) / ll)
    const x0 = Math.max(0, Math.floor(Math.min(...ps.map(p => p[0]))))
    const x1 = Math.min(W - 1, Math.ceil(Math.max(...ps.map(p => p[0]))))
    const y0 = Math.max(0, Math.floor(Math.min(...ps.map(p => p[1]))))
    const y1 = Math.min(H - 1, Math.ceil(Math.max(...ps.map(p => p[1]))))
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const w0 = ((ps[1][0] - xx) * (ps[2][1] - yy) - (ps[1][1] - yy) * (ps[2][0] - xx)) / area
      const w1 = ((ps[2][0] - xx) * (ps[0][1] - yy) - (ps[2][1] - yy) * (ps[0][0] - xx)) / area
      const w2 = 1 - w0 - w1
      if (w0 < 0 || w1 < 0 || w2 < 0) continue
      const d = w0 * ps[0][2] + w1 * ps[1][2] + w2 * ps[2][2]
      const o2 = yy * W + xx
      if (d <= depth[o2]) continue
      const x = w0 * pos[3 * ids[0]] + w1 * pos[3 * ids[1]] + w2 * pos[3 * ids[2]]
      const y = w0 * pos[3 * ids[0] + 1] + w1 * pos[3 * ids[1] + 1] + w2 * pos[3 * ids[2] + 1]
      const z = w0 * pos[3 * ids[0] + 2] + w1 * pos[3 * ids[1] + 2] + w2 * pos[3 * ids[2] + 2]
      const ks = ids.map(i => kind[i])
      const triKind = ks[0] === ks[1] || ks[0] === ks[2] ? ks[0] : ks[1]
      let c = sample(triKind, x, y, z)
      const l = triKind === 40 ? lens(x, y, z) : 0
      if (l) c = c.map((v, k) => v * (1 - l) + [245, 248, 255][k] * l)
      depth[o2] = d
      for (let ch = 0; ch < 3; ch++)
        img[o2 * 3 + ch] = Math.min(255, Math.pow(c[ch] / 255, .6) * 255 * shade + 12)
    }
  }
  const file = `out/shots-suits/${tag}-${person}-${view}.png`
  await sharp(img, {raw: {width: W, height: H, channels: 3}}).png().toFile(file)
  console.log(file)
}
for (const view of ['front', 'back', 'side', 'neck', 'down', 'raised']) await render(view)

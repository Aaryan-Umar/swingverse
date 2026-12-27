import * as T from 'three'
import {NPC_BODY} from './npc-body-data.js'
import {expansionSettings} from './settings.js'

// Shared realistic NPC figure (street pedestrians, interior residents,
// subway commuters, bus-stop waiters). The body is the CC0 MakeHuman
// MPFB2 base mesh (same source as scripts/person.py), macro-shaped into
// four variants (masc/fem/broad/older), reposed arms/legs-down and
// decimated offline by scripts/npc-bake.py into one skinned mesh with
// real human proportions, hands, feet, ears, nose and jaw — the old
// sphere/cylinder figures read as mannequins however they were tuned.
//
// Per NPC the cost is one skinned draw call for the whole body plus
// hair and at most three merged accessory meshes. Variety is data:
// vertex colours pick the palette per body region, a fragment-shader
// layer draws the clothing design (open jacket over shirt, zip, tie,
// hivis bands, patterns, seams, cuffs, shoe toe/laces) per-pixel from
// the baked UVs, and a cached canvas texture paints the face (eyes,
// brows, nose/lip shading, beard/stubble, age lines) for the skin tone.
// Clothing volume comes from inflating clothed regions along their
// normals at spawn; dress/shorts/sleeves change region colours and
// inflation, plus a baked helper-skirt mesh for dresses.
//
// Returned shape matches the old makePerson: {group, legs, arms, head,
// phone, flash, spec, detailParts, setDetail} with joint pivots
// (hip/knee/ankle, shoulder/elbow, torso, head) that callers may pose
// directly, or via poseFigure modes below.

// The scene has no environment map, so paint/glass/metal shaded flat
// (and metalness just went black). One tiny generated equirect sky
// (zenith, warm horizon, dark ground, sun blob) shared as envMap by
// every prop/people material gives real reflections for ~zero cost:
// it is a 128x64 DataTexture, no download, no PMREM pass.
let envTex = null
export function envTexture() {
  if (envTex) return envTex
  const w = 128, h = 64, data = new Uint8Array(w*h*4)
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const v = y/(h-1) // 0 zenith .. 1 nadir
    let r,g,b
    if (v < .48) { const k = v/.48
      r = .34+.5*k; g = .47+.38*k; b = .68+.24*k }
    else if (v < .54) { r = 1.15; g = .92; b = .68 } // warm horizon
    else { const k = (v-.54)/.46
      r = .30-.16*k; g = .27-.14*k; b = .24-.11*k }
    // Sun blob so glossy paint/glass has something to catch.
    const dx = Math.min(Math.abs(x/w-.72),1-Math.abs(x/w-.72))
    const sun = Math.exp(-(dx*dx*90+(v-.42)**2*260))*1.6
    const i = (y*w+x)*4
    data[i] = Math.min(255,(r+sun)*255)
    data[i+1] = Math.min(255,(g+sun*.82)*255)
    data[i+2] = Math.min(255,(b+sun*.55)*255)
    data[i+3] = 255
  }
  envTex = new T.DataTexture(data,w,h)
  envTex.mapping = T.EquirectangularReflectionMapping
  envTex.colorSpace = T.SRGBColorSpace
  envTex.needsUpdate = true
  return envTex
}

export const FIGURE = {
  nominalHeight: 1.72, headWidth: .185, headHeight: .25,
  shoulderWidth: .44, hipWidth: .34, hipY: .92, kneeY: .50,
  shoulderY: 1.38, crownY: 1.72, maxDetailedMeshes: 12, maxLowMeshes: 7,
  maxDetailedTris: 10800, maxLowTris: 5200
}

// Hit-flash emissive intensity for a flash value (combat decays it
// 1 -> 0 at its own rate; this only maps value+reaction force to
// brightness, so flash timing/balance are untouched). Nonlinear so
// the first frames pop at FP distance and the tail dies cleanly;
// heavier moves (force > 1) flash brighter, web-shot taps dimmer.
export function hitFlashIntensity(flash = 0, force = 1) {
  const f = Math.min(1, Math.max(0, flash))
  const k = Math.min(1.35, Math.max(.65, force))
  return .62 * Math.pow(f, 1.35) * k
}

const skinTones = [0x4a2c17, 0x5c3a21, 0x7a4a28, 0x8d5524, 0xa0663a,
  0xb87a4a, 0xc68642, 0xd9a066, 0xe0ac69, 0xf1c27d, 0xffdbac]
const hairColours = [0x14100e, 0x211712, 0x2a1a12, 0x3b2314, 0x54331c,
  0x6b4423, 0x9a6b3f, 0xc9a86a, 0xb8b0a4, 0x7a2e1d, 0xd6d3d1, 0x8a3324]
// Muted, lived-in clothing palette with a few brighter pieces.
const topColours = [0x3a4552, 0x6e2a30, 0x2c4a3a, 0x6b4a2f, 0x2a435f,
  0x463a5c, 0x2a5a5e, 0x8a4a2a, 0xd8d5cc, 0x22262c, 0x9a6a34, 0x39584a,
  0x7d3350, 0x33507d, 0xb08a3e, 0x4a7d9c, 0xa85a74, 0x6d7d3a, 0x8c8c84,
  0x54443a, 0x9c3d38, 0x347b79, 0xc08a3e]
const bottomColours = [0x2a3038, 0x1c1f24, 0x3d434c, 0x2c3e57, 0x4a453e,
  0x2e2a26, 0x6b4a2f, 0x5c3a28, 0x3d4a2e, 0x6e6a60, 0x1e3a5f, 0x713f12]
const shoeColours = [0x1a1a1c, 0xd8d5cc, 0x6e2a30, 0x33507d, 0x4a453e,
  0x9a6a34, 0x8c8c84, 0x2c4a3a]
const eyeColours = [0x33241a, 0x241810, 0x3e4c32, 0x2e4a63, 0x46525a, 0x54371f]
export const HAIR_STYLES = ['crop', 'crop', 'long', 'bun', 'ponytail', 'bob',
  'curly', 'buzz', 'bald', 'hat', 'cap']

// Deterministic rolls so a seed always builds the same person (tests,
// and residents who keep their face between visits).
export function seededRolls(seed, count = 40) {
  let a = (seed >>> 0) || 1
  return Array.from({length: count}, () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  })
}

// Shirt and accent share the top's palette, so an independent pick
// landed within 0.25 (RGB distance, 0-1 per channel) of the top for
// ~30% of a 20,000-seed sample: at the shader's 0.22-0.32 pattern
// mix that erases stripes/check, and an open jacket showed a shirt
// the same colour as the jacket. Pick instead from the palette
// entries that clear that distance from the top (every top leaves
// at least 10 of the 23), using the same roll, so no new colours,
// cache keys or textures are introduced.
const colourDistance = (a, b) => Math.hypot(
  ((a >> 16) & 255) - ((b >> 16) & 255),
  ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255)) / 255
function contrasting(roll, against) {
  const choices = topColours.filter(c => colourDistance(c, against) >= .25)
  const list = choices.length ? choices : topColours
  return list[Math.floor(roll * list.length) % list.length]
}

export function figureSpec(rolls) {
  const r = i => rolls[i % rolls.length]
  const pickFrom = (list, i) => list[Math.floor(r(i) * list.length) % list.length]
  const top = pickFrom(topColours, 5)
  const dress = r(8) < .18
  const child = r(19) < .06
  const older = !child && r(20) < .12
  const beard = !child && !dress && r(16) < .17
  // Body variant coherent with the rest of the look, not a stereotype
  // lock: dresses mostly on the fem body, beards on masc/broad, older
  // people mostly on the older body, everyone else mixed.
  const bodyRoll = r(28)
  const body = older && bodyRoll < .72 ? 'older'
    : dress ? (bodyRoll < .85 ? 'fem' : 'broad')
    : beard ? (bodyRoll < .7 ? 'masc' : 'broad')
    : bodyRoll < .40 ? 'masc' : bodyRoll < .78 ? 'fem' : 'broad'
  const hairStyle = child && r(4) < .5 ? 'crop' : pickFrom(HAIR_STYLES, 4)
  return {
    age: child ? 'child' : older ? 'older' : 'adult',
    body,
    height: child ? 1.16 + r(0) * .22 : 1.57 + r(0) * .31,
    build: .90 + r(1) * .26,
    skin: pickFrom(skinTones, 2),
    hair: older ? pickFrom([0xb8b0a4, 0xd6d3d1, 0x9a6b3f, 0x8c8c84], 3)
      : pickFrom(hairColours, 3),
    hairStyle,
    top,
    bottom: pickFrom(bottomColours, 6),
    shoes: pickFrom(shoeColours, 7),
    sole: r(32) < .55 ? 0xe8e4da : 0x2a2622,
    dress,
    bag: r(9) < .28,
    stoop: older ? .12 : r(10) < .05 ? .08 : 0,
    jacket: r(11) < .45,
    shirt: contrasting(r(12), top),
    shorts: !dress && r(13) < .2,
    sleeves: r(14) < .55,
    glasses: r(15) < (older ? .3 : .16),
    beard,
    stubble: !beard && !child && !dress && r(33) < .2,
    backpack: r(17) < .22,
    scarf: r(18) < .12,
    headphones: !child && r(21) < .13,
    coffee: !child && r(22) < .16,
    shopping: r(23) < .15,
    hood: r(24) < .12,
    headscarf: !child && r(25) < .07,
    hivis: !child && r(26) < .06,
    tie: !child && !dress && r(27) < .1,
    pattern: r(29) < .52 ? 0 : r(29) < .70 ? 1 : r(29) < .84 ? 2 : 3,
    eyes: pickFrom(eyeColours, 30),
    face: Math.floor(r(31) * 4) % 4, // brow/lip/freckle/makeup variant
    accent: contrasting(r(34), top)
  }
}

// ---- baked body data -------------------------------------------------
const dec = (s, Type) => {
  const bin = atob(s), buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return new Type(buf.buffer)
}
const REGION = {skin: 0, top: 1, shirt: 2, hips: 3, thigh: 4, shin: 5,
  sleeve: 6, forearm: 7, shoe: 8, sole: 9}
const lodCache = {}
function lodData(lodName) {
  if (lodCache[lodName]) return lodCache[lodName]
  const lod = NPC_BODY.lod[lodName], n = lod.verts
  const base = lod.pos.neutral, q = dec(base.data, Uint16Array)
  const neutral = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++)
    neutral[i * 3 + k] = base.min[k] + q[i * 3 + k] / 65535 * base.size[k]
  const positions = {}
  for (const name of ['masc', 'fem', 'broad', 'older']) {
    const d = dec(lod.pos[name].delta, Int8Array)
    const p = new Float32Array(neutral)
    for (let i = 0; i < n * 3; i++) p[i] += d[i] * .0007
    positions[name] = p
  }
  const uvq = dec(lod.uv, Uint16Array), uv = new Float32Array(n * 2)
  for (let i = 0; i < n * 2; i++) uv[i] = uvq[i] / 65535
  const sw = dec(lod.skinWeight, Uint8Array), swf = new Float32Array(sw.length)
  sw.forEach((v, i) => swf[i] = v / 255)
  const region = dec(lod.region, Uint8Array)
  const regionF = new Float32Array(n)
  region.forEach((v, i) => regionF[i] = v)
  const index = new T.BufferAttribute(dec(lod.index, Uint16Array), 1)
  // Smooth normals per variant, computed lazily once and shared.
  const normals = {}
  const normalFor = name => {
    if (!normals[name]) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(positions[name], 3))
      g.setIndex(index)
      g.computeVertexNormals()
      normals[name] = g.getAttribute('normal')
    }
    return normals[name]
  }
  return lodCache[lodName] = {n, tris: lod.tris, positions, normalFor, region,
    index, uv: new T.BufferAttribute(uv, 2),
    regionAttr: new T.BufferAttribute(regionF, 1),
    skinIndex: new T.BufferAttribute(dec(lod.skinIndex, Uint8Array), 4),
    skinWeight: new T.BufferAttribute(swf, 4)}
}
const hairCache = {}
function hairGeometry(kind, scale = 1, noise = 0) {
  const key = `${kind}/${scale}/${noise}`
  if (hairCache[key]) return hairCache[key]
  const h = NPC_BODY.hair[kind], q = dec(h.pos, Uint16Array)
  const pos = new Float32Array(h.verts * 3)
  const c = [0, 1.60, .005]
  for (let i = 0; i < h.verts; i++) {
    for (let k = 0; k < 3; k++) {
      let v = h.min[k] + q[i * 3 + k] / 65535 * h.size[k]
      if (kind !== 'skirt')
        v = c[k] + (v - c[k]) * (k === 1 ? 1 + (scale - 1) * 1.7 : scale)
      pos[i * 3 + k] = v
    }
    if (noise) { // curly: deterministic radial jitter
      const s = Math.sin(i * 127.1) * 43758.5453
      const j = (s - Math.floor(s) - .5) * noise
      pos[i * 3] += j; pos[i * 3 + 1] += j * .7; pos[i * 3 + 2] += j
    }
  }
  const uvq = dec(h.uv, Uint16Array), uv = new Float32Array(h.verts * 2)
  for (let i = 0; i < h.verts * 2; i++) uv[i] = uvq[i] / 65535
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(dec(h.index, Uint16Array), 1))
  g.computeVertexNormals()
  return hairCache[key] = g
}

// ---- face + clothing texture -----------------------------------------
// Atlas: left half is the head (spherical UV, face centre u=.25),
// right half is grayscale cloth shading multiplied by vertex colour,
// and the lower-left (below the head's texels) is cloth too: garment
// UVs wrap into it (see the spill repaint in faceTexture).
// Feature heights are the neutral body's (eyes 1.585, lips 1.498 m);
// the baked UV sticks to vertices, so variants keep their features.
// LRU, cap 25: a hit re-inserts at the tail, so eviction takes the
// least recently *used* face, not the oldest inserted. FIFO evicted
// (and disposed) faces the visible crowd was still hitting, forcing
// a full canvas repaint (~15k draw ops) plus GPU re-upload on the
// next spawn of that key. Simulated on 20k-spec streams, LRU vs
// FIFO misses: hot-set reuse 6665 vs 8668 (-23%), sliding locality
// 12102 vs 12177, no-reuse stream identical (cap/keyspace bound).
const FACE_CACHE_CAP = 25
const faceCache = new Map()
function faceTexture(spec) {
  if (typeof document === 'undefined') return null
  // Facial hair is one 3-state axis in the key: beard+stubble draws
  // exactly like beard alone, so keying both booleans wasted cache
  // slots (cap unchanged) on duplicate 1024 hero atlases.
  const key = [spec.skin, spec.eyes, spec.hair,
    spec.beard ? 2 : spec.stubble ? 1 : 0,
    spec.age, spec.face, spec.hero?1:0, spec.menace?1:0, spec.scar?1:0].join('/')
  const hit = faceCache.get(key)
  if (hit) { faceCache.delete(key); faceCache.set(key, hit); return hit }
  const cv = document.createElement('canvas')
  // Hero figures (combat thugs, seen close in FP/TP) keep the full
  // authored 1024 atlas; the crowd stores 512. Same drawing code.
  cv.width = cv.height = spec.hero ? 1024 : 512
  const g = cv.getContext('2d')
  if (!spec.hero) g.scale(.5,.5) // authored at 1024, stored 512
  const css = hex => '#' + hex.toString(16).padStart(6, '0')
  const skin = css(spec.skin)
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 1024, 1024)
  // Cloth half: weave noise + side/back seam shading.
  let seed = 1234567
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = `rgba(0,0,0,${rnd() * .055})`
    g.fillRect(512 + rnd() * 512, rnd() * 1024, 2, 1)
  }
  // Woven crosshatch + soft vertical fold shading so cloth is not
  // one flat multiply at close range.
  g.fillStyle = 'rgba(0,0,0,.045)'
  for (let x = 512; x < 1024; x += 4) g.fillRect(x, 0, 1, 1024)
  g.fillStyle = 'rgba(255,255,255,.05)'
  for (let y = 0; y < 1024; y += 4) g.fillRect(512, y, 512, 1)
  for (const x of [512, 1023]) {
    const grad = g.createLinearGradient(x === 512 ? 512 : 960, 0, x === 512 ? 575 : 1024, 0)
    grad.addColorStop(0, 'rgba(0,0,0,.20)'); grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad; g.fillRect(x === 512 ? 512 : 960, 0, 64, 1024)
  }
  // Head half.
  g.fillStyle = skin; g.fillRect(0, 0, 512, 1024)
  // Skin is not one flat tone: large soft warm/cool mottling and a
  // fine pore speckle. The variant (spec.face) shifts the warm/cool
  // balance and strength so cached faces do not all share one skin
  // print up close; still deterministic per cache key.
  const mottleWarm = [.62,.48,.70,.55][spec.face]
  const mottleAmt = [.040,.032,.048,.036][spec.face]
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 512, y = rnd() * 560, r = 18 + rnd() * 60
    const mg = g.createRadialGradient(x, y, 2, x, y, r)
    const warm = rnd() < mottleWarm
    mg.addColorStop(0, warm ? `rgba(150,80,50,${mottleAmt})`
      : `rgba(90,70,90,${mottleAmt*.85})`)
    mg.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = mg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
  }
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = `rgba(60,32,20,${rnd() * .05})`
    g.fillRect(rnd() * 512, rnd() * 520, 1.4, 1.4)
  }
  // Garment UVs are cylindrical about u=.75 (scripts/npc-bake.py:
  // .75 + ang/2pi*.92), so the back/side of every garment wraps to
  // u .29-.5, into the head half of this atlas. Measured on the hi
  // LOD, 16.4% of cloth area (triangle centroid u<.5) was multiplied
  // by the skin tone painted there: the back of a dark-skinned NPC's
  // trousers rendered near-black brown whatever colour they wore
  // (linear multiply 0.08/0.03/0.01 vs the front's ~0.91). Hips and
  // legs are 62% of that spill and land at v<.57, below every skin
  // texel (head/neck v>=.60), so repaint that unused lower-left
  // atlas as cloth, with the same weave and seam shading as the
  // right half: side seam darkening into u=.5 to match the gradient
  // just right of it, back seam at u=.29 (x=297) to match u=1.
  // Torso/sleeve spill (v .52-.96) shares texels with the side/back
  // of the head and cannot be repainted here; it needs a UV rebake
  // wrapping cloth u into .5-1. Own seed, so the face's rnd stream
  // (beard strands, freckles) is unchanged.
  {
    let spillSeed = 7654321
    const srnd = () => (spillSeed = (spillSeed * 16807) % 2147483647) / 2147483647
    g.fillStyle = '#f4f4f4'; g.fillRect(272, 440, 240, 584)
    for (let i = 0; i < 3800; i++) {
      g.fillStyle = `rgba(0,0,0,${srnd() * .055})`
      g.fillRect(272 + srnd() * 240, 440 + srnd() * 584, 2, 1)
    }
    g.fillStyle = 'rgba(0,0,0,.045)'
    for (let x = 272; x < 512; x += 4) g.fillRect(x, 440, 1, 584)
    g.fillStyle = 'rgba(255,255,255,.05)'
    for (let y = 440; y < 1024; y += 4) g.fillRect(272, y, 240, 1)
    for (const [x, w, x0, x1, a0, a1] of [[272, 88, 297, 360, .20, 0],
        [449, 63, 449, 512, 0, .20]]) {
      const grad = g.createLinearGradient(x0, 0, x1, 0)
      grad.addColorStop(0, `rgba(0,0,0,${a0})`)
      grad.addColorStop(1, `rgba(0,0,0,${a1})`)
      g.fillStyle = grad; g.fillRect(x, 440, w, 584)
    }
  }
  const cx = 256, eyeY = 193, browY = 158, noseY = 248, lipY = 299
  // Face-variant proportions (spec.face, already in the cache key, so
  // this widens the 4 variants into 4 recognisably different faces --
  // eye spacing/size, nose width, lip width/fullness, jaw weight --
  // for zero extra cache entries or texture memory).
  const fv = spec.face % 4
  const eyeDX = [54, 50, 58, 52][fv], eyeW = [19, 17.5, 20, 18.5][fv]
  const noseW = [1, .84, 1.16, .93][fv]
  const lipW = [26, 22, 29, 24][fv], lipFull = [1, .82, 1.18, .95][fv]
  const jawShade = [.20, .26, .16, .13][fv]
  // No real face is bilaterally symmetric, and a perfectly mirrored
  // painted face is a doll cue at conversation distance: one brow a
  // touch higher, one aperture a touch narrower, one mouth corner a
  // touch up, by variant (sign flips so the four do not share a
  // "high side"). The gaze sits a pixel or two off centre for the
  // same reason -- centred irises stare through the player.
  const asym = [1,-1,1,-1][fv]
  const gazeX = [-1.8,1.4,.6,-1][fv], gazeY = .9
  g.save(); g.translate(cx, 0); g.scale(.52, 1); g.translate(-cx, 0)
  const shade = (x, y, rx, ry, a) => {
    const grad = g.createRadialGradient(x, y, 2, x, y, rx)
    grad.addColorStop(0, `rgba(70,38,24,${a})`); grad.addColorStop(1, 'rgba(70,38,24,0)')
    g.fillStyle = grad
    g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y)
    g.beginPath(); g.arc(x, y, rx, 0, 7); g.fill(); g.restore()
  }
  // Cheek, jaw, temple and under-jaw shading; forehead highlight.
  for (const s of [-1, 1]) {
    shade(cx + s * 92, eyeY + 62, 62, 78, .16)
    shade(cx + s * 118, eyeY - 8, 52, 92, .14)
    shade(cx + s * 202, eyeY + 14, 34, 52, .30) // ears
    if (spec.face === 3) shade(cx + s * 78, eyeY + 58, 40, 30, .13) // blush
  }
  shade(cx, lipY + 62, 96, 52, jawShade)
  // T-zone sheen (forehead, cheekbones) and the soft shadow the eye
  // socket throws under each eye: the two cues that stop a painted
  // face reading flat at conversation distance. Hero sweat sheen
  // below stacks on top of this, it does not replace it.
  for (const [x,y,r,a] of [[cx,browY-40,92,.055],[cx-80,eyeY+40,40,.045],
      [cx+80,eyeY+40,40,.045],[cx,lipY+44,30,.04]]) {
    const sg = g.createRadialGradient(x,y,2,x,y,r)
    sg.addColorStop(0,`rgba(255,240,224,${a})`)
    sg.addColorStop(1,'rgba(255,240,224,0)')
    g.fillStyle = sg; g.beginPath(); g.arc(x,y,r,0,7); g.fill()
  }
  for (const s of [-1,1]) shade(cx+s*eyeDX, eyeY+20, 30, 13, .13)
  const grad = g.createLinearGradient(0, lipY + 42, 0, lipY + 118)
  grad.addColorStop(0, 'rgba(60,32,20,.34)'); grad.addColorStop(1, 'rgba(60,32,20,0)')
  g.fillStyle = grad; g.fillRect(90, lipY + 42, 332, 76)
  // Beard / stubble over the jaw (lips drawn after, on top).
  if (spec.beard || spec.stubble) {
    const hc = new T.Color(spec.hair).lerp(new T.Color(0x2e1c12), .45)
    g.fillStyle = '#' + hc.getHexString()
    // Four beard shapes by face variant (full / goatee / chinstrap /
    // moustache+chin patch); stubble follows the same outline at low
    // alpha. Same cache key -- spec.face already distinguishes them.
    const bw = [108, 56, 108, 44][fv]           // half-width at the jaw
    const topY = [eyeY + 34, lipY - 26, eyeY + 34, lipY - 20][fv]
    const chinY = [102, 96, 100, 88][fv]
    g.globalAlpha = spec.beard ? .88 : [.30, .24, .34, .26][fv]
    g.beginPath()
    g.moveTo(cx - bw, topY)
    g.quadraticCurveTo(cx - bw - 4, lipY + 66, cx - bw * .43, lipY + chinY - 14)
    g.quadraticCurveTo(cx, lipY + chinY, cx + bw * .43, lipY + chinY - 14)
    g.quadraticCurveTo(cx + bw + 4, lipY + 66, cx + bw, topY)
    g.quadraticCurveTo(cx + bw * .68, lipY - 6, cx + 40, lipY - 14)
    g.quadraticCurveTo(cx, lipY - 24, cx - 40, lipY - 14)
    g.quadraticCurveTo(cx - bw * .68, lipY - 6, cx - bw, topY)
    if (fv === 2) { // chinstrap: hollow the cheeks back out
      g.moveTo(cx + 82, lipY + 18)
      g.ellipse(cx, lipY + 18, 82, 58, 0, 0, 7)
      g.fill('evenodd')
    } else g.fill()
    if (fv === 1 || fv === 3) { // moustache bar over the lip
      g.beginPath()
      g.ellipse(cx, lipY - 16, fv === 1 ? 34 : 40, 8, 0, 0, 7)
      g.fill()
    }
    g.globalAlpha = spec.beard ? .5 : .2
    g.strokeStyle = '#' + hc.getHexString(); g.lineWidth = 2
    for (let i = 0; i < 260; i++) {
      const x = cx + (rnd() - .5) * bw * 1.76, y = lipY - 16 + rnd() * 104
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 5, y + 7 + rnd() * 7); g.stroke()
    }
    g.globalAlpha = 1
  }
  // Eyes: almond white, iris part-covered by the upper lid, lash line.
  for (const s of [-1, 1]) {
    const ex = cx + s * eyeDX
    const aperture = 7.0 - (s === asym ? .55 : 0) // narrower eye
    shade(ex, eyeY - 16, 36, 22, .17) // socket
    // Sclera is shaded, not paper-white: warm and darker toward the
    // corners, shadowed under the upper lid, brighter at the
    // waterline. A flat white almond is the loudest doll cue.
    const sclera = g.createLinearGradient(ex-19, eyeY-7, ex+19, eyeY+7)
    sclera.addColorStop(0,'#bfa78e'); sclera.addColorStop(.35,'#ddd0ba')
    sclera.addColorStop(.65,'#e4d8c2'); sclera.addColorStop(1,'#bda189')
    g.fillStyle = sclera
    g.beginPath(); g.ellipse(ex, eyeY, eyeW, aperture, 0, 0, 7); g.fill()
    g.save()
    g.beginPath(); g.ellipse(ex, eyeY, eyeW, aperture, 0, 0, 7); g.clip()
    const lidShadow = g.createLinearGradient(0, eyeY-8, 0, eyeY+3)
    lidShadow.addColorStop(0,'rgba(70,40,28,.38)')
    lidShadow.addColorStop(1,'rgba(70,40,28,0)')
    g.fillStyle = lidShadow; g.fillRect(ex-20, eyeY-8, 40, 11)
    g.fillStyle = 'rgba(255,252,244,.35)' // waterline catchlight
    g.fillRect(ex-18, eyeY+4.6, 36, 1.8)
    g.restore()
    const ix = ex + gazeX, iy = eyeY + 1.2 + gazeY
    g.fillStyle = css(spec.eyes)
    g.beginPath(); g.arc(ix, iy, 8.2, 0, 7); g.fill()
    // Iris shading: darker under the lid, lighter at the bottom
    // where light bounces up into it.
    g.save()
    g.beginPath(); g.arc(ix, iy, 8.2, 0, 7); g.clip()
    const irisShade = g.createLinearGradient(0, eyeY-9, 0, eyeY+12)
    irisShade.addColorStop(0,'rgba(10,6,4,.42)')
    irisShade.addColorStop(.55,'rgba(10,6,4,0)')
    irisShade.addColorStop(1,'rgba(255,226,180,.20)')
    g.fillStyle = irisShade; g.fillRect(ix-9, iy-9, 18, 19)
    g.restore()
    // Limbal ring + radial flecks: an iris, not a flat disc.
    g.strokeStyle = 'rgba(18,12,8,.75)'; g.lineWidth = 2.4
    g.beginPath(); g.arc(ix, iy, 7.5, 0, 7); g.stroke()
    g.strokeStyle = 'rgba(255,240,210,.28)'; g.lineWidth = 1.3
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * Math.PI * 2 + s
      g.beginPath()
      g.moveTo(ix + Math.cos(a) * 3.6, iy + Math.sin(a) * 3.6)
      g.lineTo(ix + Math.cos(a) * 7.1, iy + Math.sin(a) * 7.1)
      g.stroke()
    }
    g.fillStyle = '#0c0906'
    g.beginPath(); g.arc(ix, iy, 3.4, 0, 7); g.fill()
    // Two highlights: the key light and a fainter bounce opposite.
    // One centred dot reads as a sticker; the pair reads as a wet,
    // curved cornea.
    g.fillStyle = 'rgba(255,255,255,.92)'
    g.beginPath(); g.arc(ix + 2.4, iy - 3.4, 1.6, 0, 7); g.fill()
    g.fillStyle = 'rgba(210,228,255,.38)'
    g.beginPath(); g.arc(ix - 2.8, iy + 3.2, 1.0, 0, 7); g.fill()
    g.fillStyle = 'rgba(190,120,110,.55)' // inner corner
    g.beginPath(); g.ellipse(ex - s * (eyeW - 2), eyeY + 1, 3.4, 2.2, 0, 0, 7); g.fill()
    g.fillStyle = skin // upper lid covers the top of the iris; menace
    // lowers it further (a glare, not wide doll eyes), by variant
    const lidDrop = spec.menace ? [2.6, 3.6, 1.8, 3.0][fv] : 0
    g.beginPath(); g.ellipse(ex, eyeY - 10.5 + lidDrop, eyeW + 2, 8.5, 0, 0, 7); g.fill()
    // Eyelid crease above the lash line.
    g.strokeStyle = 'rgba(90,52,36,.38)'; g.lineWidth = 2.2
    g.beginPath(); g.ellipse(ex, eyeY - 4, eyeW + .5, 10.5, 0, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
    if (spec.face === 3) { // eyeshadow
      g.fillStyle = 'rgba(90,60,80,.28)'
      g.beginPath(); g.ellipse(ex, eyeY - 13, 25, 9, 0, Math.PI, 7); g.fill()
    }
    g.strokeStyle = 'rgba(24,14,10,.72)'; g.lineWidth = 3.1; g.lineCap = 'round'
    g.beginPath(); g.ellipse(ex, eyeY - .5, eyeW + .5, 8.6, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke()
    g.strokeStyle = 'rgba(90,52,36,.4)'; g.lineWidth = 2.4
    g.beginPath(); g.ellipse(ex, eyeY + 1, eyeW + 3, 10.5, 0, Math.PI * .12, Math.PI * .88); g.stroke()
    // Brow: tapered, following the brow ridge.
    const thick = [6, 8, 4.8, 7][spec.face]
    // Brow-bone highlight under the brow and a soft shadow in the
    // glabella, so the brow sits on a ridge instead of floating.
    const bone = g.createRadialGradient(ex, browY+13, 2, ex, browY+13, 34)
    bone.addColorStop(0,'rgba(255,240,224,.10)')
    bone.addColorStop(1,'rgba(255,240,224,0)')
    g.fillStyle = bone; g.beginPath(); g.arc(ex, browY+13, 34, 0, 7); g.fill()
    shade(cx + s*16, browY+6, 15, 20, .12)
    g.strokeStyle = spec.age === 'older' ? 'rgba(120,114,106,.85)' : css(spec.hair)
    for (let k = 0; k < 26; k++) {
      const t = k / 25, bx = ex + s * (-26 + t * 54)
      const by = browY + 4 - Math.sin(t * Math.PI) * thick
        + (s === asym ? -2.2 : .8) // one brow rides higher
        + (spec.menace ? (1-t) * [13, 17, 9, 14][fv] : 0) // inner brow drops: a glare, steepness by variant
      // Denser/darker toward the inner third, feathering to the tail.
      g.globalAlpha = .52 + .38*Math.sin(Math.min(1,t*1.25)*Math.PI*.72)
      g.lineWidth = 3.8 - Math.abs(t - .45) * 3
      g.beginPath(); g.moveTo(bx, by + 3.4)
      g.lineTo(bx + s * 3.5, by - 2.2); g.stroke()
    }
    g.globalAlpha = 1
    if (spec.age === 'older') { // crow's feet
      g.strokeStyle = 'rgba(80,46,30,.4)'; g.lineWidth = 2
      for (let k = -1; k <= 1; k++) {
        g.beginPath()
        g.moveTo(ex + s * 25, eyeY + k * 5)
        g.lineTo(ex + s * 40, eyeY + k * 8)
        g.stroke()
      }
    }
  }
  // Nose: bridge side shading, nostrils, tip highlight.
  g.strokeStyle = 'rgba(88,48,32,.20)'; g.lineWidth = 11; g.lineCap = 'round'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(cx + s * 13 * noseW, eyeY + 22)
    g.quadraticCurveTo(cx + s * 17 * noseW, noseY - 8, cx + s * 21 * noseW, noseY + 12)
    g.stroke()
  }
  g.fillStyle = 'rgba(58,30,22,.45)'
  for (const s of [-1, 1]) {
    g.beginPath(); g.ellipse(cx + s * 16 * noseW, noseY + 19,
      (s === asym ? 6.6 : 7.5) * noseW, 4.6, s * .3, 0, 7); g.fill()
    // Alar groove where the nostril wing meets the cheek.
    g.strokeStyle = 'rgba(88,48,32,.26)'; g.lineWidth = 3.4
    g.beginPath()
    g.moveTo(cx + s*25*noseW, noseY+4)
    g.quadraticCurveTo(cx + s*29*noseW, noseY+16, cx + s*22*noseW, noseY+25)
    g.stroke()
  }
  shade(cx, noseY + 26, 30, 12, .22)
  // Bridge highlight down the centre and a small tip specular: the
  // nose is the most forward feature and must catch light first.
  const bridge = g.createLinearGradient(cx-9, 0, cx+9, 0)
  bridge.addColorStop(0,'rgba(255,240,224,0)')
  bridge.addColorStop(.5,'rgba(255,240,224,.13)')
  bridge.addColorStop(1,'rgba(255,240,224,0)')
  g.fillStyle = bridge; g.fillRect(cx-9, eyeY+14, 18, noseY-eyeY+2)
  const tip = g.createRadialGradient(cx, noseY+10, 1, cx, noseY+10, 13)
  tip.addColorStop(0,'rgba(255,244,230,.20)')
  tip.addColorStop(1,'rgba(255,244,230,0)')
  g.fillStyle = tip; g.beginPath(); g.arc(cx, noseY+10, 13, 0, 7); g.fill()
  // Lips: upper darker and flatter, lower fuller with sheen, a
  // philtrum shadow above and shadow tucked into the corners, so
  // the mouth is modelled rather than two stacked ellipses.
  shade(cx, lipY-17, 13, 12, .14) // philtrum
  const lip = spec.face === 3 ? '#98555c' : '#8a564c'
  g.fillStyle = lip
  g.beginPath(); g.ellipse(cx, lipY - 3.5, lipW, 7.5 * lipFull, 0, Math.PI, 7); g.fill()
  g.fillStyle = 'rgba(52,24,22,.28)' // upper lip turns away from light
  g.beginPath(); g.ellipse(cx, lipY - 4.5, lipW - 2, 6 * lipFull, 0, Math.PI, 7); g.fill()
  g.fillStyle = lip
  g.beginPath(); g.ellipse(cx, lipY + 4.5, lipW - 3, 8 * lipFull, 0, 0, Math.PI); g.fill()
  g.fillStyle = 'rgba(255,220,205,.20)' // lower-lip sheen
  g.beginPath(); g.ellipse(cx, lipY + 7, 13, 3.4, 0, 0, 7); g.fill()
  for (const s of [-1,1]) shade(cx+s*(lipW+1), lipY+1, 8, 6, .22) // corners
  shade(cx, lipY+21, 24, 8, .13) // chin crease
  g.strokeStyle = 'rgba(90,44,40,.28)'; g.lineWidth = 1.4
  for (let k = -4; k <= 4; k++) { // vertical lip lines
    g.beginPath(); g.moveTo(cx + k * 5, lipY - 5)
    g.lineTo(cx + k * 5.4, lipY + 8); g.stroke()
  }
  g.strokeStyle = 'rgba(66,30,26,.78)'; g.lineWidth = 3.2
  g.beginPath()
  if (spec.menace) { // set mouth: flat line, corners dragged down
    g.moveTo(cx - lipW, lipY + 3)
    g.quadraticCurveTo(cx, lipY - 1, cx + lipW, lipY + 3)
  } else {
    g.moveTo(cx - lipW, lipY + (asym < 0 ? -1.6 : 0))
    g.quadraticCurveTo(cx, lipY + (spec.face === 1 ? 6 : 3),
      cx + lipW, lipY + (asym > 0 ? -1.6 : 0))
  }
  g.stroke()
  // One identifying mark per variant, so faces are tellable apart at
  // conversation distance: cheek mole / chin cleft / (2 has freckles)
  // / temple mole. Drawn over beard-free skin only where it shows.
  if (fv === 0) {
    g.fillStyle = 'rgba(52,30,20,.65)'
    g.beginPath(); g.arc(cx + 62, eyeY + 66, 3.2, 0, 7); g.fill()
  } else if (fv === 1 && !spec.beard) {
    g.strokeStyle = 'rgba(80,46,30,.4)'; g.lineWidth = 2.6
    g.beginPath(); g.moveTo(cx, lipY + 34); g.lineTo(cx, lipY + 52); g.stroke()
  } else if (fv === 3) {
    g.fillStyle = 'rgba(52,30,20,.6)'
    g.beginPath(); g.arc(cx - 84, browY - 6, 2.8, 0, 7); g.fill()
  }
  if (spec.face === 2) { // freckles across nose and cheeks
    g.fillStyle = 'rgba(110,62,36,.30)'
    for (let i = 0; i < 80; i++) {
      const x = cx + (rnd() - .5) * 190, y = noseY - 6 + (rnd() - .5) * 66
      g.beginPath(); g.arc(x, y, 1.1 + rnd() * 1.6, 0, 7); g.fill()
    }
  }
  if (spec.age === 'older') { // forehead + nasolabial lines
    g.strokeStyle = 'rgba(80,46,30,.32)'; g.lineWidth = 2.6
    for (const dy of [-58, -42]) {
      g.beginPath(); g.moveTo(cx - 66, browY + dy)
      g.quadraticCurveTo(cx, browY + dy - 8, cx + 66, browY + dy); g.stroke()
    }
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(cx + s * 24, noseY + 16)
      g.quadraticCurveTo(cx + s * 42, lipY - 8, cx + s * 38, lipY + 20); g.stroke()
    }
  }
  if (spec.hero) {
    // Sweat sheen on forehead/nose/cheeks, a scar through one brow
    // or cheek, and a set jaw line -- close-range thug detail the
    // crowd atlas never pays for.
    for (const [x,y,r,a] of [[cx,browY-34,86,.10],[cx,noseY-6,20,.16],
        [cx-72,eyeY+44,34,.08],[cx+72,eyeY+44,34,.08]]) {
      const sg=g.createRadialGradient(x,y,2,x,y,r)
      sg.addColorStop(0,`rgba(255,244,230,${a})`)
      sg.addColorStop(1,'rgba(255,244,230,0)')
      g.fillStyle=sg; g.beginPath(); g.arc(x,y,r,0,7); g.fill()
    }
    if (spec.scar) {
      // Four scar placements by variant: brow slash / cheek diagonal /
      // jaw nick / nose-bridge line. Pale line + darker offset edge.
      const side = spec.face % 2 ? 1 : -1
      const pts = [
        [[38,browY-26],[52,eyeY+6],[66,eyeY+52]],
        [[70,eyeY+30],[88,eyeY+58],[96,lipY-6]],
        [[30,lipY+30],[44,lipY+48],[52,lipY+72]],
        [[7,browY+16],[4,eyeY+30],[9,noseY-2]]][fv]
      for (const [style,w,off] of [['rgba(216,168,150,.85)',4.5,0],
          ['rgba(120,64,52,.5)',1.8,4]]) {
        g.strokeStyle=style; g.lineWidth=w; g.lineCap='round'
        g.beginPath()
        g.moveTo(cx+side*(pts[0][0]+off),pts[0][1])
        g.quadraticCurveTo(cx+side*(pts[1][0]+off),pts[1][1],
          cx+side*(pts[2][0]+off),pts[2][1])
        g.stroke()
      }
    }
    if (spec.menace) { // jaw clench shadow under the lip corners
      g.strokeStyle='rgba(70,38,24,.35)'; g.lineWidth=3
      for (const sd of [-1,1]) {
        g.beginPath(); g.moveTo(cx+sd*30,lipY+16)
        g.quadraticCurveTo(cx+sd*44,lipY+30,cx+sd*40,lipY+48); g.stroke()
      }
    }
  }
  g.restore()
  const tex = new T.CanvasTexture(cv)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = spec.hero ? 8 : 4
  while (faceCache.size >= FACE_CACHE_CAP) {
    const old = faceCache.keys().next().value
    faceCache.get(old)?.dispose?.(); faceCache.delete(old)
  }
  faceCache.set(key, tex)
  return tex
}

// Strand texture for hair (grayscale, multiplied by hair colour).
let hairTex = null
function hairTexture() {
  if (hairTex !== null) return hairTex || null
  if (typeof document === 'undefined') { hairTex = false; return null }
  const cv = document.createElement('canvas')
  cv.width = cv.height = 256
  const g = cv.getContext('2d')
  g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, 256, 256)
  let seed = 987654
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * 256, v = 132 + rnd() * 103
    g.strokeStyle = `rgba(${v},${v},${v},.26)`
    g.lineWidth = 1 + rnd() * 1.6
    g.beginPath(); g.moveTo(x, -8)
    g.quadraticCurveTo(x + (rnd() - .5) * 22, 128, x + (rnd() - .5) * 30, 264)
    g.stroke()
  }
  hairTex = new T.CanvasTexture(cv)
  hairTex.wrapS = hairTex.wrapT = T.RepeatWrapping
  hairTex.colorSpace = T.SRGBColorSpace
  return hairTex
}

// Soft contact-shadow blob (people cast no shadow-map shadows).
let blobTex = null
function contactShadow() {
  if (!blobTex) {
    const n = 64, data = new Uint8Array(n * n * 4)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2, y - n / 2) / (n / 2)
      data[(y * n + x) * 4 + 3] = Math.max(0, 1 - d) ** 1.8 * 255
    }
    blobTex = new T.DataTexture(data, n, n)
    blobTex.needsUpdate = true
  }
  const m = new T.Mesh(new T.PlaneGeometry(.78, .62),
    new T.MeshBasicMaterial({map: blobTex, color: 0x000000, transparent: true,
      opacity: .32, depthWrite: false}))
  m.rotation.x = -Math.PI / 2
  m.position.y = .015
  m.renderOrder = 1
  m.frustumCulled = false
  return m
}

// ---- clothing shader --------------------------------------------------
// Per-pixel clothing design from baked UVs + region id. Vertex colour
// carries the base palette; uniforms carry shirt/skin/accent + style.
function bodyMaterial(spec, normY) {
  const mat = new T.MeshStandardMaterial({vertexColors: true,
    roughness: .72, metalness: 0,
    envMap: envTexture(), envMapIntensity: spec.hero ? .5 : .30})
  const face = faceTexture(spec)
  if (face) mat.map = face
  const uniforms = {
    uShirt: {value: new T.Color(spec.shirt).lerp(new T.Color(0x8a8d90), .32)},
    uSkin: {value: new T.Color(spec.skin)},
    uAccent: {value: new T.Color(spec.accent)},
    uNormY: {value: normY},
    // jacket, hivis, tie, shorts / dress, sleeves, pattern, belt
    uStyle: {value: new T.Vector4(spec.jacket ? 1 : 0, spec.hivis ? 1 : 0,
      spec.tie ? 1 : 0, spec.shorts ? 1 : 0)},
    uStyle2: {value: new T.Vector4(spec.dress ? 1 : 0, spec.sleeves ? 1 : 0,
      spec.pattern, 1)},
    uHero: {value: spec.hero ? 1 : 0},
    // Combat kind + outfit variant (combat.js thugTraits): shader-only
    // clothing identity, no texture/geometry cost. -1 = civilian.
    uKind: {value: {brawler:0,bat:1,gunner:2,shield:3,brute:4}[spec.kindLook] ?? -1},
    uLookVar: {value: spec.lookVar ?? 0}
  }
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = 'attribute float region;\n' +
      'varying float vRegion;\nvarying vec3 vLocal;\nvarying vec2 vNpcUv;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvRegion = region;\nvLocal = position;\nvNpcUv = uv;')
    shader.fragmentShader =
      'varying float vRegion;\nvarying vec3 vLocal;\nvarying vec2 vNpcUv;\n' +
      'uniform vec3 uShirt;\nuniform vec3 uSkin;\nuniform vec3 uAccent;\n' +
      'uniform float uNormY;\nuniform vec4 uStyle;\nuniform vec4 uStyle2;\nuniform float uHero;\nuniform float uKind;\nuniform float uLookVar;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        {
          float reg = vRegion;
          float ny = vLocal.y * uNormY;
          float du = abs(vNpcUv.x - 0.75);           // 0 at body front
          float front = 1.0 - smoothstep(0.09, 0.17, du);
          float wrinkle = 0.965 + 0.035 * sin(vNpcUv.x * 140.0 + ny * 26.0)
                        * sin(ny * 44.0 - vNpcUv.x * 60.0);
          // Fine woven grain, faded out before it can shimmer.
          float weaveFade = 1.0 - smoothstep(0.0015, 0.008, fwidth(vNpcUv.x));
          float weave = 1.0 + weaveFade * 0.028
            * sin(vNpcUv.x * 1500.0) * sin(ny * 1100.0);
          float stitch = step(0.5, fract(ny * 90.0)); // dashed thread
          if (reg > 0.5 && reg < 2.5) {             // top / shirt front
            diffuseColor.rgb *= wrinkle * weave;
            float pat = uStyle2.z;
            if (pat > 0.5 && pat < 1.5)             // stripes
              diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                step(0.62, fract(ny * 11.0)) * 0.32);
            else if (pat > 1.5 && pat < 2.5)        // check
              diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                step(0.5, fract(ny * 9.0)) * step(0.5, fract(vNpcUv.x * 18.0)) * 0.22);
            else if (pat > 2.5) {                   // chest graphic
              float bars = (step(1.225, ny) * step(ny, 1.262)
                + step(1.288, ny) * step(ny, 1.310) * 0.7)
                * (1.0 - smoothstep(0.030, 0.044, du));
              diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                clamp(bars, 0.0, 1.0) * front * (1.0 - uStyle.x) * 0.62);
            }
            if (uStyle.x > 0.5 && uStyle2.x < 0.5) { // open jacket, shirt V
              float halfW = mix(0.014, 0.034, smoothstep(1.02, 1.46, ny));
              float panel = (1.0 - smoothstep(halfW, halfW + 0.010, du))
                * step(ny, 1.455);
              diffuseColor.rgb = mix(diffuseColor.rgb, uShirt, panel);
              float lapel = (1.0 - smoothstep(0.0, 0.016, abs(du - halfW - 0.012)))
                * step(1.06, ny) * step(ny, 1.46);
              diffuseColor.rgb *= 1.0 - lapel * 0.28;   // lapel fold shadow
            } else {                                 // zip / placket + buttons
              float zip = (1.0 - smoothstep(0.002, 0.006, du)) * front
                * step(1.0, ny) * step(ny, 1.44);
              diffuseColor.rgb *= 1.0 - zip * 0.45;
              float btn = (1.0 - smoothstep(0.004, 0.008,
                  length(vec2(du * 2.6, fract(ny * 7.5) - 0.5))))
                * front * step(1.04, ny) * step(ny, 1.42) * (1.0 - uStyle.z);
              diffuseColor.rgb *= 1.0 - btn * 0.55;
            }
            // Hem stitching + collar ribbing.
            float hemStitch = (1.0 - smoothstep(0.0, 0.006, abs(ny - 1.015)))
              * stitch * (1.0 - uStyle2.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
              hemStitch * 0.35);
            diffuseColor.rgb *= 1.0 - step(1.425, ny) * step(ny, 1.465) * 0.14;
            if (ny > 1.44) {                         // collar opening
              float v = (1.0 - smoothstep(0.008, 0.032, du)) * front
                * smoothstep(1.44, 1.49, ny);
              diffuseColor.rgb = mix(diffuseColor.rgb,
                uStyle.x > 0.5 && uStyle2.x < 0.5 ? uShirt : uSkin, v * 0.9);
            }
            diffuseColor.rgb *= 1.0 - 0.16 * (1.0 - smoothstep(0.995, 1.03, ny)); // hem
            if (uHero > 0.5) {
              // Kind clothing identity at FP distance, painted in the
              // shader (uKind/uLookVar uniforms; one program, no new
              // textures or geometry). Front panel coords: du 0 at the
              // sternum, ~0.09 at the chest edge, 0.5 at the back.
              float back = 1.0 - smoothstep(0.09, 0.17, abs(du - 0.5));
              float chest = (1.0 - smoothstep(0.082, 0.092, du))
                * step(1.06, ny) * step(ny, 1.42);
              float chestBack = (1.0 - smoothstep(0.082, 0.092, abs(du - 0.5)))
                * step(1.06, ny) * step(ny, 1.42);
              if (uKind > -0.5 && uKind < 0.5) { // brawler: diagonal sash stripe
                float sash = (1.0 - smoothstep(0.0, 0.020,
                    abs(ny - 1.24 - (vNpcUv.x - 0.75) * (uLookVar < 0.5 ? 1.5 : -1.5))))
                  * front * step(1.04, ny) * step(ny, 1.44);
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, sash * 0.55);
                if (uLookVar > 1.5) {       // variant: chest pocket flaps
                  float pocket = (1.0 - smoothstep(0.0, 0.008,
                      abs(abs(du - 0.055) - 0.028)))
                    * step(1.24, ny) * step(ny, 1.34) * front;
                  diffuseColor.rgb *= 1.0 - pocket * 0.35;
                }
              } else if (uKind < 1.5) {     // bat: jersey placket + chest bars
                float placket = (1.0 - smoothstep(0.0, 0.006, abs(du - 0.016)))
                  * front * step(1.02, ny) * step(ny, 1.44);
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, placket * 0.7);
                float bars = (step(1.27, ny) * step(ny, 1.315)
                  + step(1.335, ny) * step(ny, 1.365) * 0.75)
                  * (1.0 - smoothstep(0.038, 0.050, du)) * front;
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                  clamp(bars, 0.0, 1.0) * (uLookVar < 0.5 ? 0.65 : 0.4));
                float backBar = step(1.30, ny) * step(ny, 1.40) * back
                  * (1.0 - smoothstep(0.045, 0.058, abs(du - 0.5)));
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, backBar * 0.5);
              } else if (uKind < 2.5) {     // gunner: tactical vest + MOLLE rows
                diffuseColor.rgb = mix(diffuseColor.rgb,
                  diffuseColor.rgb * 0.42 + vec3(0.008), chest * 0.88);
                diffuseColor.rgb = mix(diffuseColor.rgb,
                  diffuseColor.rgb * 0.5 + vec3(0.008), chestBack * 0.8);
                float molle = step(0.55, fract(ny * 13.0)) * chest
                  * step(1.10, ny) * step(ny, 1.38);
                diffuseColor.rgb *= 1.0 - molle * 0.30;
                float pouch = (1.0 - smoothstep(0.0, 0.008,
                    abs(abs(du - 0.048) - 0.030)))
                  * step(1.07, ny) * step(ny, 1.19) * front;
                diffuseColor.rgb *= 1.0 - pouch * 0.4;
                // (Not 'patch': a reserved word in GLSL ES 3.0, and
                // ANGLE rejects the whole body shader for it.)
                float chestPatch = step(1.335, ny) * step(ny, 1.385) * front
                  * (1.0 - smoothstep(0.0, 0.008, abs(du - 0.052) - 0.020));
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, chestPatch * 0.75);
              } else if (uKind < 3.5) {     // shield: padded plate, front+back
                float plate = max(chest, chestBack);
                diffuseColor.rgb = mix(diffuseColor.rgb,
                  diffuseColor.rgb * 1.35 + vec3(0.020), plate * 0.75);
                float ribs = step(0.5, fract(ny * 16.0)) * plate;
                diffuseColor.rgb *= 1.0 - ribs * 0.13;
                float stripe = step(1.10, ny) * step(ny, 1.155)
                  * max(front, back);
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, stripe * 0.65);
              } else if (uKind < 4.5) {     // brute: tank sides + chest bars
                float side = smoothstep(0.055, 0.10, du)
                  * (1.0 - smoothstep(0.16, 0.24, du))
                  * step(1.08, ny) * step(ny, 1.44);
                diffuseColor.rgb *= 1.0 - side * 0.38;
                float bars = (step(1.24, ny) * step(ny, 1.285)
                  + step(1.31, ny) * step(ny, 1.34) * 0.7)
                  * (1.0 - smoothstep(0.042, 0.056, du)) * front;
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                  clamp(bars, 0.0, 1.0) * 0.6);
                float tear = step(ny, 1.045 + 0.02 * sin(vNpcUv.x * 220.0))
                  * step(1.0, ny) * front;
                diffuseColor.rgb *= 1.0 - tear * 0.30; // ragged hem
              }
              // Worn fade + grime at the hem for every kind: clothes
              // that have been lived (and fought) in.
              float worn = front * smoothstep(0.10, 0.02, du)
                * smoothstep(1.02, 1.30, ny) * step(ny, 1.42);
              diffuseColor.rgb = mix(diffuseColor.rgb,
                diffuseColor.rgb * 1.18 + vec3(0.014), worn * 0.45);
              diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.99, 1.09, ny));
            }
            if (uStyle.y > 0.5) {                   // hivis vest
              diffuseColor.rgb = vec3(0.62, 0.80, 0.16);
              float band = step(1.07, ny) * step(ny, 1.135)
                         + step(1.27, ny) * step(ny, 1.325);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82),
                clamp(band, 0.0, 1.0) * 0.92);
            }
            if (uStyle.z > 0.5 && uStyle.y < 0.5) { // tie: knot, taper, tip
              float tieW = mix(0.0045, 0.0085, smoothstep(1.44, 1.16, ny))
                * smoothstep(1.055, 1.10, ny);
              float tie = (1.0 - smoothstep(tieW, tieW + 0.004, du)) * front
                * step(1.06, ny) * step(ny, 1.45);
              float knot = (1.0 - smoothstep(0.007, 0.011, du)) * front
                * step(1.415, ny) * step(ny, 1.462);
              diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * 0.72,
                clamp(tie + knot, 0.0, 1.0));
            }
          } else if (reg > 2.5 && reg < 3.5) {      // hips / waistband
            diffuseColor.rgb *= wrinkle;
            float belt = step(0.982, ny) * step(ny, 1.022) * uStyle2.w
              * (1.0 - uStyle2.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.016, 0.013, 0.010), belt);
            float fly = (1.0 - smoothstep(0.002, 0.006, du)) * front * step(ny, 0.98);
            diffuseColor.rgb *= 1.0 - fly * 0.35;
            float pocket = (1.0 - smoothstep(0.0, 0.010,
              abs(du - 0.085 - (0.99 - ny) * 0.35))) * step(0.86, ny) * step(ny, 0.99);
            diffuseColor.rgb *= 1.0 - pocket * 0.30 * (1.0 - uStyle2.x);
          } else if (reg > 3.5 && reg < 5.5) {      // thigh / shin
            if (uStyle2.x < 0.5) {
              diffuseColor.rgb *= wrinkle * weave;
              float crease = (1.0 - smoothstep(0.002, 0.008, du)) * front;
              diffuseColor.rgb *= 1.0 - crease * 0.18;
              // Worn fade down the front of the leg + hip whiskers.
              float fade = front * smoothstep(0.16, 0.02, du)
                * smoothstep(0.12, 0.55, ny) * step(ny, 0.98);
              diffuseColor.rgb = mix(diffuseColor.rgb,
                diffuseColor.rgb * 1.22 + vec3(0.018), fade * 0.5);
              float whisker = front * step(0.86, ny) * step(ny, 0.97)
                * (0.5 + 0.5 * sin(ny * 260.0 + du * 40.0));
              diffuseColor.rgb *= 1.0 + whisker * 0.05;
              float seam = 1.0 - smoothstep(0.0, 0.008, abs(du - 0.23));
              diffuseColor.rgb *= 1.0 - seam * 0.25;
              float thread = (1.0 - smoothstep(0.0, 0.005,
                abs(du - 0.215))) * stitch;
              diffuseColor.rgb = mix(diffuseColor.rgb,
                vec3(0.55, 0.36, 0.16), thread * 0.4);
              if (uHero > 0.5 && reg < 4.5) {
                // Cargo pocket outline (gunner/shield) or a side
                // stripe down the leg (bat/brawler variant).
                if (uKind > 1.5 && uKind < 3.5) {
                  float cargo = (1.0 - smoothstep(0.0, 0.008,
                      abs(abs(du - 0.075) - 0.032)))
                    * step(0.58, ny) * step(ny, 0.74);
                  diffuseColor.rgb *= 1.0 - cargo * 0.32;
                } else if (uKind > -0.5 && uKind < 1.5 && uLookVar > 0.5) {
                  float legStripe = 1.0 - smoothstep(0.0, 0.010, abs(du - 0.20));
                  diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                    legStripe * step(0.18, ny) * step(ny, 0.92) * 0.5);
                }
              }
              if (reg < 4.5 && uStyle.w > 0.5 && ny < 0.70)
                diffuseColor.rgb = uSkin;            // shorts hem -> legs
              if (reg > 4.5 && ny < 0.155)
                diffuseColor.rgb *= 0.82;            // trouser cuff
            }
          } else if (reg > 5.5 && reg < 7.5) {      // sleeve / forearm
            diffuseColor.rgb *= wrinkle * weave;
            if (reg > 6.5 && uStyle2.y > 0.5 && ny < 0.985)
              diffuseColor.rgb *= 0.86 + 0.04 * sin(ny * 420.0); // ribbed cuff
            if (uHero > 0.5 && reg < 6.5) {
              if (uKind > -0.5 && uKind < 1.5) { // brawler/bat: twin sleeve stripes
                float stripe = step(1.16, ny) * step(ny, 1.20)
                  + step(1.225, ny) * step(ny, 1.26);
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent,
                  clamp(stripe, 0.0, 1.0) * 0.55);
              } else if (uKind < 3.5) {   // gunner/shield: dark elbow band
                float band = step(1.10, ny) * step(ny, 1.22);
                diffuseColor.rgb *= 1.0 - band * 0.42;
              } else if (uKind > 3.5) {   // brute: one thick armband
                float band = step(1.24, ny) * step(ny, 1.33);
                diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, band * 0.65);
              }
            }
          } else if (reg > 7.5 && reg < 8.5) {      // shoe
            if (ny < 0.038) diffuseColor.rgb = mix(diffuseColor.rgb,
              vec3(0.78, 0.76, 0.72), 0.65);        // sole stripe
            float toeSeam = 1.0 - smoothstep(0.0, 0.006,
              abs(vLocal.z - 0.118));
            diffuseColor.rgb *= 1.0 - toeSeam * step(0.04, ny) * 0.3;
            float toe = smoothstep(0.115, 0.15, vLocal.z);
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, toe * 0.55);
            float lace = step(0.5, fract(vLocal.z * 46.0))
              * step(0.015, vLocal.z) * step(vLocal.z, 0.115) * step(0.045, ny);
            diffuseColor.rgb *= 1.0 - lace * 0.30;
          }
        }`)
    // Skin catches light (sweat sheen on heroes), cloth stays matte,
    // shoes sit between: one material, per-region roughness.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        float skinRough = mix(0.62, 0.42, uHero);
        // The face itself is oilier than hands/neck: a lower
        // roughness above the collar so the head catches a soft
        // highlight instead of shading like matte cloth.
        skinRough = mix(skinRough, min(skinRough, 0.50),
          smoothstep(1.42, 1.52, vLocal.y * uNormY));
        roughnessFactor = vRegion < 0.5 ? skinRough
          : vRegion > 7.5 ? 0.52 : 0.84;`)
  }
  mat.customProgramCacheKey = () => 'npc-cloth-v5'
  return mat
}

// ---- merged accessory geometry ----------------------------------------
const accessoryMat = new T.MeshStandardMaterial({vertexColors: true,
  roughness: .68, envMap: envTexture(), envMapIntensity: .42})
accessoryMat.emissiveIntensity = 0 // black emissive; clean flash state
function mergeParts(parts) {
  // parts: [{geo, pos, rot, scale, color}] in bind-pose coordinates.
  let vCount = 0, iCount = 0
  const prepared = parts.map(p => {
    const geo = p.geo.index ? p.geo : p.geo.toNonIndexed()
    const m = new T.Matrix4().compose(
      new T.Vector3(...(p.pos ?? [0, 0, 0])),
      new T.Quaternion().setFromEuler(new T.Euler(...(p.rot ?? [0, 0, 0]))),
      new T.Vector3(...(p.scale ?? [1, 1, 1])))
    vCount += geo.getAttribute('position').count
    iCount += geo.index.count
    return {geo, m, color: new T.Color(p.color)}
  })
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3)
  const col = new Float32Array(vCount * 3), idx = new Uint32Array(iCount)
  let vo = 0, io = 0
  const v = new T.Vector3(), nm = new T.Matrix3()
  for (const {geo, m, color} of prepared) {
    const pa = geo.getAttribute('position'), na = geo.getAttribute('normal')
    nm.getNormalMatrix(m)
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(m)
      pos.set([v.x, v.y, v.z], (vo + i) * 3)
      v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize()
      nor.set([v.x, v.y, v.z], (vo + i) * 3)
      col.set([color.r, color.g, color.b], (vo + i) * 3)
    }
    for (let i = 0; i < geo.index.count; i++) idx[io + i] = geo.index.getX(i) + vo
    vo += pa.count; io += geo.index.count
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.BufferAttribute(nor, 3))
  g.setAttribute('color', new T.BufferAttribute(col, 3))
  g.setIndex(new T.BufferAttribute(idx, 1))
  return g
}
const sphere = new T.SphereGeometry(.5, 11, 8)
const box = new T.BoxGeometry(1, 1, 1)
const cyl = new T.CylinderGeometry(.5, .5, 1, 12)
const torus = new T.TorusGeometry(.5, .07, 7, 18)
const capsule = new T.CapsuleGeometry(.5, .6, 4, 10)
const lowSphere = new T.SphereGeometry(.5, 9, 7)
const hiSphere = new T.SphereGeometry(.5, 18, 13)
const thickTorus = new T.TorusGeometry(.5, .17, 9, 22)
const part = (geo, w, h, d, color, x, y, z, rot) =>
  ({geo, scale: [w, h, d], color, pos: [x, y, z], rot})

function headAccessories(spec) {
  const parts = []
  const s = spec.hairStyle
  if (s === 'hat') {
    parts.push(part(cyl, .295, .014, .30, spec.top, 0, 1.660, .008, [.05, 0, 0]))
    parts.push(part(hiSphere, .195, .16, .205, spec.top, 0, 1.678, .002))
    parts.push(part(cyl, .20, .034, .21, spec.accent, 0, 1.674, .004))
  } else if (s === 'cap') {
    parts.push(part(hiSphere, .20, .155, .215, spec.top, 0, 1.648, -.008))
    // Bat thugs wear it backwards: brim behind, face fully readable.
    const brimZ = spec.capBack ? -.126 : .126
    parts.push(part(hiSphere, .155, .016, .115, spec.top, 0, 1.638, brimZ,
      [spec.capBack ? -.22 : .22, 0, 0]))
    parts.push(part(sphere, .032, .018, .032, spec.accent, 0, 1.722, -.008))
  }
  if (spec.hivis) { // hard hat over hair
    parts.push(part(cyl, .275, .018, .285, 0xf2c230, 0, 1.668, .01))
    parts.push(part(sphere, .215, .16, .225, 0xf2c230, 0, 1.69, .005))
  }
  if (spec.glasses) {
    for (const side of [-1, 1]) {
      parts.push(part(torus, .058, .050, .009, 0x17191d, side * .033, 1.586, .100))
      parts.push(part(box, .006, .006, .10, 0x17191d, side * .076, 1.596, .045))
    }
    parts.push(part(box, .026, .007, .008, 0x17191d, 0, 1.592, .106))
  }
  if (spec.hero && spec.gear === 1 && spec.hairStyle !== 'cap') {
    // Beanie: ribbed band + dome, accent stripe.
    parts.push(part(cyl, .205, .055, .215, spec.top, 0, 1.652, -.004))
    parts.push(part(hiSphere, .20, .14, .21, spec.top, 0, 1.672, -.006))
    parts.push(part(cyl, .208, .018, .218, spec.accent, 0, 1.636, -.004))
  }
  if (spec.hero && spec.gear === 3) { // gold earring, one side
    parts.push(part(torus, .020, .024, .006, 0xc9a227, .096, 1.552, .01))
  }
  // Kind head gear (merged into the same accessory mesh: no extra
  // draw calls, silhouette/face reads at FP conversation distance).
  if (spec.hero && spec.kindLook === 'shield') {
    // Riot helmet: dome + accent band + dark visor brim + chin straps.
    // Hair table for shield is bald/buzz/crop so nothing pokes through.
    parts.push(part(hiSphere, .222, .185, .232, spec.top, 0, 1.672, -.006))
    parts.push(part(cyl, .226, .026, .236, spec.accent, 0, 1.640, -.006))
    parts.push(part(box, .175, .018, .075, 0x141a22, 0, 1.632, .118, [.18, 0, 0]))
    for (const side of [-1, 1])
      parts.push(part(box, .014, .085, .02, 0x1c1c20, side * .098, 1.575, .03))
  } else if (spec.hero && spec.kindLook === 'gunner') {
    // Earpiece + mic boom to the mouth corner; shades on one variant.
    parts.push(part(sphere, .030, .036, .030, 0x14161a, .098, 1.580, .008))
    parts.push(part(box, .008, .008, .105, 0x14161a, .082, 1.548, .055, [.35, .5, 0]))
    parts.push(part(sphere, .018, .018, .018, 0x2a2e34, .052, 1.522, .098))
    if (spec.lookVar === 0) {
      for (const side of [-1, 1]) {
        parts.push(part(box, .062, .042, .012, 0x0d1014, side * .036, 1.588, .102))
        parts.push(part(box, .006, .006, .10, 0x0d1014, side * .078, 1.598, .045))
      }
      parts.push(part(box, .024, .008, .010, 0x0d1014, 0, 1.594, .106))
    }
  } else if (spec.hero && spec.kindLook === 'brawler' &&
      spec.lookVar === 1 && spec.gear !== 1 && s !== 'cap' && s !== 'hat') {
    // Bandana band + knot tails at the back.
    parts.push(part(cyl, .208, .048, .218, spec.accent, 0, 1.656, -.004))
    parts.push(part(box, .030, .085, .012, spec.accent, .045, 1.600, -.108, [.25, 0, .18]))
    parts.push(part(box, .030, .070, .012, spec.accent, .075, 1.608, -.100, [.25, 0, -.22]))
  } else if (spec.hero && spec.kindLook === 'brute' &&
      spec.gear !== 1 && s !== 'cap' && s !== 'hat') {
    // Sweatband: one accent band across the brow line.
    parts.push(part(cyl, .210, .040, .220, spec.accent, 0, 1.650, -.004))
  }
  if (spec.headphones && !spec.headscarf && !spec.hood) {
    parts.push(part(torus, .19, .245, .045, 0x17191d, 0, 1.612, 0))
    for (const side of [-1, 1])
      parts.push(part(cyl, .082, .038, .082, 0x232830, side * .094, 1.578, .005, [0, 0, Math.PI / 2]))
  }
  return parts
}
function torsoAccessories(spec) {
  const parts = []
  if (spec.scarf) {
    parts.push(part(thickTorus, .128, .120, .128, spec.accent, 0, 1.458, .008,
      [Math.PI / 2 - .12, 0, 0]))
  }
  if (spec.backpack) {
    parts.push(part(capsule, .30, .27, .16, spec.accent, 0, 1.21, -.195))
    parts.push(part(box, .20, .18, .04, spec.bottom, 0, 1.10, -.275))
    for (const side of [-1, 1])
      parts.push(part(box, .034, .22, .014, spec.bottom, side * .14, 1.29, .115, [.22, 0, side * -.08]))
  } else if (spec.bag) {
    parts.push(part(box, .21, .29, .10, spec.accent, .262, 1.02, -.03, [0, 0, .05]))
    parts.push(part(box, .215, .10, .105, spec.bottom, .262, 1.13, -.03, [0, 0, .05]))
    parts.push(part(box, .05, .045, .02, 0xb8a888, .262, 1.085, .028))
    parts.push(part(torus, .13, .17, .028, spec.bottom, .262, 1.20, -.03))
  }
  if (spec.hero && spec.gear === 0) {
    // Chain necklace: torus arc at the collar + pendant.
    parts.push(part(torus, .105, .115, .020, 0xc9a227, 0, 1.438, .035,
      [Math.PI / 2 - .5, 0, 0]))
    parts.push(part(box, .028, .04, .01, 0xd8b23a, 0, 1.372, .128))
  }
  if (spec.hero && spec.gear === 2) {
    // Cross-body strap with a buckle (bag-less silhouette break).
    parts.push(part(box, .055, .52, .016, 0x1c1c20, .02, 1.24, .135, [0, 0, .62]))
    parts.push(part(box, .07, .05, .02, 0x8c8c84, -.09, 1.13, .145, [0, 0, .62]))
  }
  if (spec.hero && spec.kindLook === 'shield') {
    // Shoulder pads: the wide silhouette survives side/back views
    // where the shield itself is edge-on or hidden.
    for (const side of [-1, 1])
      parts.push(part(sphere, .150, .105, .150, spec.top,
        side * .205, 1.445, 0, [0, 0, side * -.18]))
  } else if (spec.hero && spec.kindLook === 'gunner') {
    // Hip holster on the gun side.
    parts.push(part(box, .055, .17, .085, 0x1c1c20, -.205, .985, .015, [0, 0, .10]))
    parts.push(part(box, .058, .035, .088, spec.accent, -.205, 1.065, .015, [0, 0, .10]))
  } else if (spec.hero && spec.kindLook === 'brute') {
    // Weight-belt buckle over the shader belt line.
    parts.push(part(box, .085, .055, .022, 0xc9a227, 0, 1.002, .138))
    parts.push(part(box, .045, .028, .024, 0x1c1c20, 0, 1.002, .140))
  }
  if (spec.hood) // hood resting behind the neck when not up over hair
    parts.push(part(sphere, .19, .15, .09, spec.top, 0, 1.42, -.11))
  return parts
}
function handAccessories(spec, side) {
  // side -1 = right hand (arms[0]), +1 = left. Bind hand ~ (±.245,.95,.07).
  const parts = [], x = side * .248
  if (spec.hero && (spec.gear === 1 || spec.gear === 3)) {
    // Wrist wraps: taped fists read as fighters at any distance.
    parts.push(part(cyl, .082, .11, .082, spec.accent, x, 1.005, .055,
      [0, 0, side * .12]))
    parts.push(part(cyl, .084, .03, .084, 0xd8d5cc, x, .962, .06,
      [0, 0, side * .12]))
  }
  if (spec.hero && spec.kindLook === 'bat' && side > 0 && spec.lookVar >= 1) {
    // Elbow pad on the lead arm.
    parts.push(part(cyl, .098, .105, .098, spec.accent, side * .242, 1.125, .038,
      [0, 0, side * .12]))
  }
  if (spec.hero && spec.kindLook === 'gunner' && side < 0) {
    // Shooting glove cuff on the gun hand.
    parts.push(part(cyl, .084, .075, .084, 0x1c1c20, x, .982, .058,
      [0, 0, side * .12]))
  }
  if (spec.hero && spec.kindLook === 'shield' && side < 0) {
    // Forearm guard on the free arm (the other is behind the shield).
    parts.push(part(cyl, .096, .16, .096, spec.top, side * .246, 1.055, .045,
      [0, 0, side * .12]))
    parts.push(part(cyl, .098, .028, .098, spec.accent, side * .246, 1.115, .040,
      [0, 0, side * .12]))
  }
  if (spec.coffee && side < 0) {
    parts.push(part(cyl, .066, .115, .066, 0xf0ece2, x, .945, .085))
    parts.push(part(cyl, .07, .026, .07, 0x6b4a2f, x, .998, .085))
    parts.push(part(cyl, .068, .045, .068, spec.accent, x, .945, .085))
  }
  if (spec.shopping) {
    // One bag, in the left hand (coffee takes the right): two
    // matching bags read as a glitch, especially raised in a cheer.
    if (side > 0) {
      parts.push(part(box, .20, .27, .11, spec.accent, x + side * .025, .655, .05, [0, side * .15, 0]))
      parts.push(part(box, .205, .035, .115, spec.top, x + side * .025, .782, .05, [0, side * .15, 0]))
      parts.push(part(torus, .09, .11, .026, spec.accent, x + side * .012, .825, .05))
    }
  }
  return parts
}

// ---- figure ------------------------------------------------------------
const BONE_PARENTS = {hips: null, torso: 'hips', head: 'torso',
  upperArmR: 'torso', forearmR: 'upperArmR', upperArmL: 'torso',
  forearmL: 'upperArmL', thighR: 'hips', calfR: 'thighR', footR: 'calfR',
  thighL: 'hips', calfL: 'thighL', footL: 'calfL'}

// Skirt cloth pattern matching the shader's top pattern (stripes/check).
// Pattern 3 is a chest graphic painted in the body shader; a skirt
// has no chest, so it gets no map. It used to fall through and cache
// a blank white 128x128 canvas per accent -- all 23 palette accents
// in a 20k-spec sample (16.5% of dresses), ~64KB GPU + canvas each,
// multiplying the skirt colour by white: pure waste, no visual.
const patternCache = new Map()
function patternTexture(spec) {
  if (typeof document === 'undefined' ||
      (spec.pattern !== 1 && spec.pattern !== 2)) return null
  const key = `${spec.pattern}/${spec.accent}`
  if (patternCache.has(key)) return patternCache.get(key)
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const g = cv.getContext('2d')
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128)
  g.fillStyle = '#' + spec.accent.toString(16).padStart(6, '0')
  g.globalAlpha = .75
  if (spec.pattern === 1) for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 16)
  else if (spec.pattern === 2)
    for (let y = 0; y < 128; y += 32) for (let x = 0; x < 128; x += 32)
      if ((x + y) % 64 === 0) g.fillRect(x, y, 32, 32)
  const tex = new T.CanvasTexture(cv)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(3, 2)
  tex.colorSpace = T.SRGBColorSpace
  patternCache.set(key, tex)
  return tex
}

export function makeFigure({detailed = true, seed = 1, rolls, spec: given} = {}) {
  const spec = given ?? figureSpec(rolls ?? seededRolls(seed))
  const joints = NPC_BODY.joints[spec.body]
  const normY = 1.677 / joints.crown
  const inflate = reg => {
    switch (reg) {
      case REGION.top: return spec.jacket ? .021 : .017
      case REGION.shirt: return spec.jacket ? .009 : .017
      case REGION.hips: return spec.dress ? .008 : .015
      case REGION.thigh: return spec.dress ? 0 : .014
      case REGION.shin: return spec.dress || spec.shorts ? 0 : .012
      case REGION.sleeve: return .014
      case REGION.forearm: return spec.sleeves ? .011 : 0
      case REGION.shoe: return .016
      case REGION.sole: return .006
      default: return 0
    }
  }
  const regionColour = (reg, ny) => {
    switch (reg) {
      case REGION.skin: return ny > 1.40 ? 0xffffff : spec.skin
      case REGION.top: case REGION.shirt: case REGION.sleeve: return spec.top
      case REGION.hips: return spec.dress ? spec.top : spec.bottom
      case REGION.thigh: return spec.dress ? spec.skin : spec.bottom
      case REGION.shin: return spec.dress || spec.shorts ? spec.skin : spec.bottom
      case REGION.forearm: return spec.sleeves ? spec.top : spec.skin
      case REGION.shoe: return spec.shoes
      case REGION.sole: return spec.sole
      default: return spec.skin
    }
  }
  // Body geometry for one LOD: shared topology/weights/UVs, per-NPC
  // inflated positions + region colours. Built lazily so setDetail()
  // can swap hi<->low by distance without paying for both up front.
  const geometries = {}
  const buildGeometry = lodName => {
    if (geometries[lodName]) return geometries[lodName]
    const lod = lodData(lodName)
    const basePos = lod.positions[spec.body]
    const normals = lod.normalFor(spec.body).array
    const pos = new Float32Array(basePos)
    const col = new Float32Array(lod.n * 3)
    const palette = Array.from({length: 10}, (_, reg) => {
      const c = new T.Color(regionColour(reg, 1.5))
      return [c.r, c.g, c.b]
    })
    const skinC = new T.Color(spec.skin)
    for (let i = 0; i < lod.n; i++) {
      const reg = lod.region[i]
      const amt = inflate(reg)
      if (amt) for (let k = 0; k < 3; k++)
        pos[i * 3 + k] += normals[i * 3 + k] * amt
      if (reg === REGION.sole) pos[i * 3 + 1] = Math.min(pos[i * 3 + 1], .016)
      // Skin below the head (neck/hands) takes the skin tone; the head
      // itself is white so the painted face texture shows true.
      if (reg === REGION.skin && basePos[i * 3 + 1] * normY <= 1.40)
        col.set([skinC.r, skinC.g, skinC.b], i * 3)
      else col.set(palette[reg], i * 3)
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(pos, 3))
    geo.setAttribute('normal', lod.normalFor(spec.body))
    geo.setAttribute('color', new T.BufferAttribute(col, 3))
    geo.setAttribute('uv', lod.uv)
    geo.setAttribute('region', lod.regionAttr)
    geo.setAttribute('skinIndex', lod.skinIndex)
    geo.setAttribute('skinWeight', lod.skinWeight)
    geo.setIndex(lod.index)
    return geometries[lodName] = geo
  }

  const bones = {}
  for (const name of NPC_BODY.bones) {
    const b = new T.Bone()
    b.name = name
    const p = joints[name], par = BONE_PARENTS[name]
    if (par) {
      const pp = joints[par]
      b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2])
      bones[par].add(b)
    } else b.position.set(p[0], p[1], p[2])
    bones[name] = b
  }
  const mesh = new T.SkinnedMesh(buildGeometry(detailed ? 'hi' : 'low'),
    bodyMaterial(spec, normY))
  mesh.name = 'npc-body'
  mesh.frustumCulled = false
  mesh.add(bones.hips)
  mesh.bind(new T.Skeleton(NPC_BODY.bones.map(b => bones[b])))

  const group = new T.Group()
  // A figure is animated as a whole, and its phone/flash/hair meshes
  // share module-level geometries that mergeParts reads on the CPU for
  // the next figure: never a static source for array release.
  group.userData.dynamic = true
  group.add(mesh)
  group.add(contactShadow())
  const detailParts = []
  // Hair/accessory geometry is authored in neutral-body coordinates;
  // scale it about the neutral joint so it lands on this variant's
  // (shorter fem / taller masc) head, torso and hands.
  const NEUTRAL_JOINT = {head: [0, 1.537, .045], torso: [0, 1.041, -.01],
    hips: [0, .905, .01], forearmR: [-.207, 1.098, .01],
    forearmL: [.207, 1.098, .01]}
  const variantScale = joints.crown / 1.677
  const attach = (obj, boneName, detail = true, flare = 1, rotY = 0) => {
    const nj = NEUTRAL_JOINT[boneName], s = variantScale
    const [fx, fz] = Array.isArray(flare) ? flare : [flare, flare]
    obj.scale.set(s * fx, s, s * fz)
    obj.rotation.y = rotY
    const flip = rotY ? -1 : 1
    obj.position.set(-flip * s * fx * nj[0], -s * nj[1], -flip * s * fz * nj[2])
    obj.frustumCulled = false
    bones[boneName].add(obj)
    if (detail) detailParts.push(obj)
    return obj
  }
  // Hair (silhouette, never LOD-hidden) or headwear.
  const hairMat = new T.MeshStandardMaterial({
    color: spec.hair, roughness: .60, side: T.DoubleSide,
    envMap: envTexture(), envMapIntensity: .55})
  if (hairTexture()) hairMat.map = hairTexture()
  // Materials setHitFlash may light: body + hair (+ hero accessory
  // clone below). All per-figure; the shared civilian accessoryMat
  // is never in this list, so a thug flash cannot light the crowd.
  const flashMats = [mesh.material, hairMat]
  const addHair = (kind, scale = 1.055, noise = 0, mat = hairMat) =>
    attach(new T.Mesh(hairGeometry(kind, scale, noise), mat), 'head', false)
  if (spec.headscarf) {
    const mat = new T.MeshStandardMaterial({color: spec.accent, roughness: .82,
      side: T.DoubleSide, envMap: envTexture(), envMapIntensity: .3})
    if (hairTexture()) mat.map = hairTexture()
    flashMats.push(mat)
    addHair('bob', 1.05, 0, mat)
  } else if (spec.hairStyle === 'long') addHair('long')
  else if (spec.hairStyle === 'bob') addHair('bob')
  else if (spec.hairStyle === 'curly') addHair('crop', 1.13, .016)
  else if (spec.hairStyle === 'buzz') {
    const buzzMat = new T.MeshStandardMaterial({
      color: new T.Color(spec.hair).lerp(new T.Color(spec.skin), .3),
      roughness: .92, side: T.DoubleSide})
    flashMats.push(buzzMat)
    addHair('crop', 1.01, 0, buzzMat)
  }
  else if (spec.hairStyle === 'bun' || spec.hairStyle === 'ponytail') {
    addHair('crop')
    const extra = spec.hairStyle === 'bun'
      ? [part(sphere, .098, .092, .098, spec.hair, 0, 1.688, -.092)]
      : [part(capsule, .06, .34, .06, spec.hair, 0, 1.44, -.15, [.20, 0, 0]),
         part(sphere, .075, .07, .075, spec.accent, 0, 1.655, -.105)]
    attach(new T.Mesh(mergeParts(extra), hairMat), 'head', false)
  } else if (spec.hairStyle === 'crop') addHair('crop')
  if (!spec.headscarf && ['crop', 'long', 'bob', 'bun', 'ponytail', 'curly']
      .includes(spec.hairStyle)) {
    // Crown cap: the helper-hair shell sits behind the forehead, so a
    // flattened hair mass covers the scalp and sets the hairline.
    const cap = [part(sphere, .188, .108, .198, spec.hair, 0, 1.660, -.020, [.5, 0, 0])]
    attach(new T.Mesh(mergeParts(cap), hairMat), 'head', false)
  }
  // bald / hat / cap: no hair mesh (hat/cap are head accessories below).
  if (spec.dress) {
    const skirtMat = new T.MeshStandardMaterial({color: spec.top,
      roughness: .86, side: T.DoubleSide})
    const pat = patternTexture(spec)
    if (pat) skirtMat.map = pat
    attach(new T.Mesh(hairGeometry('skirt'), skirtMat), 'hips', false, [1.13, 1.32], Math.PI)
  }
  if (detailed) {
    // Heroes get their own accessory material clone so hit-flash can
    // light helmet/gear/wraps without touching the shared crowd
    // material. Same program, no texture: one material per thug.
    const accMat = spec.hero ? accessoryMat.clone() : accessoryMat
    if (spec.hero) flashMats.push(accMat)
    const headParts = headAccessories(spec)
    if (headParts.length)
      attach(new T.Mesh(mergeParts(headParts), accMat), 'head')
    const torsoParts = torsoAccessories(spec)
    if (torsoParts.length)
      attach(new T.Mesh(mergeParts(torsoParts), accMat), 'torso')
    for (const side of [-1, 1]) {
      const handParts = handAccessories(spec, side)
      if (handParts.length)
        attach(new T.Mesh(mergeParts(handParts), accMat),
          side < 0 ? 'forearmR' : 'forearmL')
    }
  }
  // Streetlife-compatible props (hidden until a caller raises them).
  const phone = new T.Mesh(box, new T.MeshStandardMaterial({
    color: 0x0a0a0c, roughness: .3}))
  phone.scale.set(.075, .15, .016)
  phone.position.set(.3, 1.54, .26)
  phone.visible = false
  phone.frustumCulled = false
  group.add(phone)
  const flash = new T.Mesh(sphere, new T.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0}))
  flash.scale.setScalar(.16)
  flash.position.set(.3, 1.62, .34)
  flash.visible = false
  flash.frustumCulled = false
  group.add(flash)

  const heightScale = spec.height / joints.crown
  group.scale.set(heightScale * spec.build, heightScale, heightScale * spec.build)
  if (spec.age === 'child') bones.head.scale.setScalar(1.13)

  // Emissive starts black at intensity 1 in three.js; zero it so
  // "not flashing" is a clean, testable state for setHitFlash.
  for (const m of flashMats) m.emissiveIntensity = 0
  const fig = {
    group, mesh, bones, torso: bones.torso, hips: bones.hips,
    legs: [{hip: bones.thighR, knee: bones.calfR, ankle: bones.footR},
           {hip: bones.thighL, knee: bones.calfL, ankle: bones.footL}],
    arms: [{shoulder: bones.upperArmR, elbow: bones.forearmR},
           {shoulder: bones.upperArmL, elbow: bones.forearmL}],
    head: bones.head, phone, flash, spec, detailParts,
    baseHipsY: joints.hips[1], detailed,
    setDetail(show) {
      for (const m of detailParts) m.visible = show
      if (detailed) mesh.geometry = buildGeometry(show ? 'hi' : 'low')
    },
    // Emissive hit-flash over body/hair/gear (combat drives the
    // decay; force = reactionFor force). Warm white so it reads
    // against navy shield plate, red brute and dark gunner alike.
    // Returns the intensity applied (tests / prop flash sync).
    setHitFlash(flash = 0, force = 1) {
      const k = hitFlashIntensity(flash, force)
      for (const m of flashMats) {
        m.emissive.setRGB(1, .93, .84)
        m.emissiveIntensity = k
      }
      return k
    }
  }
  poseFigure(fig, 'idle', seed * 1.7)
  return fig
}

// --- Dev Anim lab: SupaVoxel/Mesh2Motion clips on NPC figures ---
// When Dev Mode + Anim lab=SupaVoxel (settings.js), poseFigure modes
// play the baked CC0 clips (player/supavoxel-clips.js, lazy-loaded)
// instead of the procedural poses below, so pedestrians, commuters
// and combat enemies compare against the same library as the player.
// Every other setting -- the default 'hybrid' mix included, and
// Dev Mode off -- leaves NPCs on untouched procedural poses; the
// hybrid mix is a player-only source.
const NPC_CLIP_BONES = {hips:'hip',torso:'spine_02',head:'head',
  upperArmL:'upperarm_l',forearmL:'lowerarm_l',
  upperArmR:'upperarm_r',forearmR:'lowerarm_r',
  thighL:'upperleg_l',calfL:'lowerleg_l',footL:'foot_l',
  thighR:'upperleg_r',calfR:'lowerleg_r',footR:'foot_r'}
const NPC_CLIP_CHILD = {hips:'torso',torso:'head',upperArmL:'forearmL',
  upperArmR:'forearmR',thighL:'calfL',calfL:'footL',
  thighR:'calfR',calfR:'footR'}
const decode16 = b64 => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}
const npcClipCache = new WeakMap()
function decodedNpcClips(mod) {
  let out = npcClipCache.get(mod)
  if (out) return out
  const index = new Map(mod.SUPAVOXEL_BONES.map((n,i) => [n,i]))
  out = {index,bindDirs:mod.SUPAVOXEL_BIND_DIRS,clips:{}}
  for (const [name,c] of Object.entries(mod.SUPAVOXEL_CLIPS))
    out.clips[name] = {...c,quat:decode16(c.data),hip:decode16(c.hip)}
  npcClipCache.set(mod,out)
  return out
}
const _qA = new T.Quaternion(), _qB = new T.Quaternion()
const _qDesired = new T.Quaternion(), _qParent = new T.Quaternion()
const _vA = new T.Vector3(), _vB = new T.Vector3()
// Pose fig from one baked clip at `time` seconds, blended by weight
// against the arms-down bind pose. Exported for tests; poseFigure
// calls it in Dev SupaVoxel mode once the clip chunk has loaded.
export function applyNpcClip(fig,clipName,time,weight=1,mod) {
  const {index,bindDirs,clips} = decodedNpcClips(mod)
  const c = clips[clipName]
  if (!c) return false
  const b = fig.bones
  // Bind positions in figure space (bind rotations are identity, so
  // a bone's bind position is the sum of local offsets up its chain).
  if (!fig._svBind) {
    fig._svBind = {}
    for (const name of Object.keys(NPC_CLIP_BONES)) {
      const pos = new T.Vector3()
      for (let n = name; n; n = BONE_PARENTS[n]) pos.add(b[n].position)
      fig._svBind[name] = pos
    }
    fig._svAlign = {}
    for (const [name,clipBone] of Object.entries(NPC_CLIP_BONES)) {
      const child = NPC_CLIP_CHILD[name]
      if (child) _vA.copy(fig._svBind[child]).sub(fig._svBind[name])
      else if (name === 'head') _vA.set(0,-1,0)
      else { // forearm/foot: continue the parent segment's direction
        const par = BONE_PARENTS[name]
        _vA.copy(fig._svBind[name]).sub(fig._svBind[par])
      }
      const src = bindDirs[clipBone]
      fig._svAlign[name] = src && _vA.lengthSq() > 1e-8
        ? new T.Quaternion().setFromUnitVectors(
            _vA.normalize(),_vB.set(...src).normalize())
        : new T.Quaternion()
    }
  }
  const pos = ((time % c.dur)+c.dur) % c.dur*c.fps
  const f0 = Math.floor(pos) % c.frames, f1 = (f0+1) % c.frames
  const u = pos-Math.floor(pos), stride = c.quat.length/(c.frames*4)
  const desired = {}
  for (const [name,clipBone] of Object.entries(NPC_CLIP_BONES)) {
    const idx = index.get(clipBone)
    const o0 = (f0*stride+idx)*4, o1 = (f1*stride+idx)*4
    _qA.set(c.quat[o0]/32767,c.quat[o0+1]/32767,c.quat[o0+2]/32767,c.quat[o0+3]/32767)
    _qB.set(c.quat[o1]/32767,c.quat[o1+1]/32767,c.quat[o1+2]/32767,c.quat[o1+3]/32767)
    _qDesired.copy(_qA).slerp(_qB,u).multiply(fig._svAlign[name])
    desired[name] = new T.Quaternion().slerp(_qDesired,weight)
  }
  for (const name of Object.keys(NPC_CLIP_BONES)) {
    const par = BONE_PARENTS[name]
    if (par && desired[par])
      b[name].quaternion.copy(_qParent.copy(desired[par]).invert())
        .multiply(desired[name])
    else b[name].quaternion.copy(desired[name])
  }
  b.hips.position.x = c.hip[f0*3]/1000*weight*.6
  b.hips.position.y = fig.baseHipsY+c.hip[f0*3+1]/1000*weight
  b.hips.position.z = c.hip[f0*3+2]/1000*weight*.4
  return true
}
// Hit-reaction settle envelope: the pose snaps most of the way on
// the hit frame, peaks a beat later, then decays toward a held
// stagger floor with a small damped wobble (head/torso secondary
// motion). Heavier reactions (react.force, from combat.js
// reactionFor) settle slower, so a jab is already recovering while
// a hook/counter is still unfolding. react.hold (grabbed enemy)
// pulses instead of decaying: held bodies keep struggling.
// Exported for tests.
export function hitSettle(age = 0, react = null) {
  const t = Math.max(0, age), force = react?.force ?? 1
  if (react?.hold) return .82 + .18 * Math.sin(t * 1.3)
  const rate = react?.settle ?? 3.6 / (.55 + force)
  const snap = .74 + .26 * (1 - Math.exp(-t * 26))
  const decay = .24 + .76 * Math.exp(-Math.max(0, t - .06) * rate)
  const wobble = 1 + Math.sin(t * 15) * Math.exp(-t * 5) *
    .07 * Math.min(1.4, force)
  return snap * decay * wobble
}
// Getup progress remap by damage taken (hurt 0..1): fresh thugs
// spring up early and settle into guard, badly hurt ones stay down
// through the first half, wobble, then scramble to their feet.
// Endpoints are exact (0 and 1) -- the getup *duration* and the
// punish window never change, only how the body spends it.
export function getupEase(u = 0, hurt = 0) {
  const x = Math.min(1, Math.max(0, u))
  const h = Math.min(1, Math.max(0, hurt))
  const e = Math.pow(x, .72 + 1.15 * h) -
    Math.sin(x * Math.PI) * .06 * h * (1 - x)
  return Math.min(1, Math.max(0, e))
}
let svMod = null, svLoading = false
function npcClipFor(fig,mode,phase,amount) {
  if (fig._svVariant === undefined)
    fig._svVariant = Math.abs(Math.sin(
      (fig.spec?.height || 1.7)*997+(fig.spec?.build || 1)*131))%1
  const v = fig._svVariant, cyc = phase/(Math.PI*2)
  const walks = fig.spec?.body === 'fem'
    ? ['npc_walk_female','npc_walk_texting','npc_walk_relaxed','walk']
    : ['walk','npc_walk_relaxed','npc_walk_formal','npc_walk_happy',
       'npc_walk_carry','npc_walk_cautious']
  const idles = ['npc_idle','npc_idle_fold','npc_listen','idle']
  switch (mode) {
    case 'walk': return [walks[Math.floor(v*walks.length)],cyc,.55+.45*Math.min(1,amount),true]
    case 'idle': return [idles[Math.floor(v*idles.length)],phase,.92]
    case 'talk': return ['talk',phase,.92]
    case 'phone': return ['npc_phone',phase,.92]
    case 'sit': return [v < .5 ? 'npc_sit_talk' : 'sit',phase,.95]
    case 'wave': case 'point': return ['npc_greet',phase,.92]
    case 'cheer': case 'clap': case 'gather':
      return ['npc_cheer',cyc*1.6,.92]
    case 'fight': case 'guard': case 'shieldBlock': return ['guard',phase,.92]
    case 'punch': return ['jab',Math.min(1,Math.max(0,phase)),.95,true]
    case 'hookPunch': case 'batSwing':
      return ['hook',Math.min(1,Math.max(0,phase)),.95,true]
    case 'shieldBash': case 'bruteSlam':
      return ['finisher',Math.min(1,Math.max(0,phase)),.95,true]
    case 'charge': return ['sprint',cyc,.95,true]
    case 'shoot': return ['shoot',Math.min(1,Math.max(0,phase)),.95,true]
    case 'hit': case 'flinch': case 'dodge': return ['hit',phase,.95]
    case 'hitHeavy': case 'knockdown': return ['knockback',phase,.97]
    case 'getup': return ['npc_hurt',phase,.92]
    case 'webbed': return ['npc_hurt',phase,.9]
    case 'down': return ['death',Math.min(phase*1.8,4.39),.97]
    default: return null // photo etc. stay procedural
  }
}
function tryNpcClip(fig,mode,phase,amount,react=null) {
  if (!expansionSettings.devMode || expansionSettings.animLab !== 'supavoxel')
    return false
  if (!svMod) {
    if (!svLoading) {
      svLoading = true
      import('../player/supavoxel-clips.js')
        .then(mod => { svMod = mod }).catch(() => {})
    }
    return false // procedural until the chunk lands
  }
  const pick = npcClipFor(fig,mode,phase,amount)
  if (!pick) return false
  let [name,t,weight,scaled] = pick
  // Per-move reaction variety survives the clip swap: heavier hits
  // play the hit/knockback clip faster and at fuller weight, hurt
  // getups spend their progress late, webbed struggle rate follows
  // how bound/hurt the thug is (seed offsets the loop per enemy).
  if (react) {
    const force = react.force ?? 1
    if (mode === 'hit' || mode === 'flinch' || mode === 'hitHeavy' ||
        mode === 'knockdown') {
      t *= .75 + .5 * Math.min(1.4, force)
      weight = Math.min(.98, weight * (.62 + .38 * Math.min(1.3, force)))
    } else if (mode === 'getup') {
      t = getupEase(phase, react.hurt ?? 0)
    } else if (mode === 'webbed') {
      const bind = Math.min(1.8, Math.max(.6, react.bind ?? 1))
      t = phase * (1.2 - .3 * bind) * (1 - .3 * (react.hurt ?? 0)) +
        (react.seed ?? 0)
      weight = Math.min(.97, weight * (.8 + .18 * bind))
    }
  }
  const clip = svMod.SUPAVOXEL_CLIPS[name]
  if (!clip) return false
  const time = scaled ? t*clip.dur : t
  if (!applyNpcClip(fig,name,time,weight,svMod)) return false
  if (mode === 'sit') fig.bones.hips.position.y = .07 // seat origin
  return true
}

// Pose a figure. Modes: walk, idle, sit, wave, photo, dodge, cheer,
// flinch, talk, phone, guard. phase in radians (advance walk phase by
// speed * dt * ~3.6 for a natural stride; reactions use elapsed time);
// amount blends walk/idle amplitude or reaction intensity 0..1.
// react (combat only) is the per-move reaction descriptor from
// combat.js reactionFor: {force,twist,snap,fold,step,flail,swing,
// dir} for hit/flinch/hitHeavy/knockdown/down, plus {hurt} for
// getup and {seed,bind,hurt,age} for webbed. Without it the
// reaction poses keep their old single-pose behaviour (civilians).
// Deterministic — no hidden state. Head/torso overrides by callers
// should be applied after this call.
export function poseFigure(fig, mode, phase = 0, amount = 1, dir = 1,
    react = null) {
  // dir: hit-reaction twist direction (combat passes hitSide);
  // react.dir (hitSide x the move's swing sign) wins when present,
  // so a jab and a cross twist the thug opposite ways.
  if (tryNpcClip(fig,mode,phase,amount,react)) return fig
  const b = fig.bones, s = Math.sin(phase), c = Math.cos(phase)
  const stoop = fig.spec.stoop
  // Reset to a neutral standing pose, then apply the mode.
  for (const name in b) b[name].rotation.set(0, 0, 0)
  b.hips.position.y = fig.baseHipsY
  b.hips.position.x = 0
  b.upperArmR.rotation.z = -.07
  b.upperArmL.rotation.z = .07
  b.forearmR.rotation.x = -.18
  b.forearmL.rotation.x = -.18
  b.torso.rotation.x = stoop
  const walkLegs = (amp, kneeAmp = 1) => {
    for (const [thigh, calf, foot, off] of [
      [b.thighR, b.calfR, b.footR, 0], [b.thighL, b.calfL, b.footL, Math.PI]]) {
      const p = phase + off
      thigh.rotation.x = Math.sin(p) * .56 * amp
      // Knee: straight at heel strike, bends through swing-through.
      calf.rotation.x = (.05 + .82 * Math.max(0, Math.sin(p - 1.85)) ** 1.35) * kneeAmp
      foot.rotation.x = -(thigh.rotation.x + calf.rotation.x) * .68
        + .34 * Math.max(0, Math.sin(p - .5)) * amp // toe-off push
    }
  }
  const walkArms = amp => {
    b.upperArmR.rotation.x = -s * .44 * amp
    b.upperArmL.rotation.x = s * .44 * amp
    b.forearmR.rotation.x = -.32 - Math.max(0, -s) * .34 * amp
    b.forearmL.rotation.x = -.32 - Math.max(0, s) * .34 * amp
  }
  // Per-move hit reaction, shared by hit / hitHeavy / combat
  // flinch. base scales the whole pose (flinch < hit < hitHeavy);
  // the descriptor axes separate the moves: twist (torso/head yaw,
  // hook >> jab), snap (head pitch back, launcher/counter),
  // fold (torso pitch: negative arches back, positive crumples
  // forward -- ground pound / web-strike), step (stagger-step leg
  // split + hip shift), flail (asymmetric arm windmill). phase is
  // hitAge seconds; hitSettle owns the snap-in/decay curve.
  const rDir = react?.dir ?? dir * (react?.swing ?? 1)
  const reactPose = (base, guard = false) => {
    const r = {force:1,twist:1,snap:1,fold:-1,step:1,flail:1,...react}
    const t = Math.max(0, phase)
    const env = hitSettle(t, react)
    // Cap the stack (finisher + hurt + webbed) before joints fold
    // past anatomical: variety saturates, it does not wrap round.
    r.flail=Math.min(r.flail,1.3); r.snap=Math.min(r.snap,1.4)
    const k = Math.min(1.45, amount * base * r.force * env)
    // Secondary oscillation: head and arms keep moving after the
    // main snap, decaying faster than the torso settle.
    const wob = Math.sin(t * 13.5) * Math.exp(-t * 4.2) *
      Math.min(1.3, r.force)
    b.hips.position.y = fig.baseHipsY - .085 * k * (.55 + .45 * r.step)
      - .05 * k * Math.max(0, r.fold)
    b.hips.position.x = .055 * k * r.step * rDir
    b.torso.rotation.set(
      stoop + .36 * k * r.fold + wob * .045,
      .44 * k * r.twist * rDir,
      .19 * k * rDir * (.45 + .55 * Math.min(1.4, r.twist)))
    b.head.rotation.set(
      -.52 * k * r.snap + wob * .09,
      -.42 * k * r.twist * rDir + wob * .06 * rDir,
      .23 * k * rDir * (.5 + .5 * Math.min(1.4, r.twist)))
    // The arm on the blow side windmills wide; the far arm clutches
    // in toward the chest -- asymmetry is what sells the direction.
    const lead = rDir > 0 ? 1.18 : .72, far = rDir > 0 ? .72 : 1.18
    if (guard) { // flinch: guard stays up, one arm knocked wide
      b.upperArmR.rotation.set(-1.15 * base - .55 * k * r.flail * lead,
        0, -.85 * base - .5 * k * r.flail * lead)
      b.upperArmL.rotation.set(-1.3 * base - .4 * k * r.flail * far,
        0, .8 * base + .5 * k * r.flail * far)
      b.forearmR.rotation.x = -1.75 * base + .7 * k * r.flail * lead
      b.forearmL.rotation.x = -1.9 * base + .7 * k * r.flail * far
    } else {
      b.upperArmR.rotation.set(
        (.95 * lead + wob * .35) * k * r.flail, 0,
        -1.2 * k * r.flail * lead)
      b.upperArmL.rotation.set(
        (.8 * far - wob * .3) * k * r.flail, 0,
        1.35 * k * r.flail * far)
      b.forearmR.rotation.x = (-.55 + wob * .4) * k * r.flail * lead
      b.forearmL.rotation.x = (-.85 - wob * .35) * k * r.flail * far
    }
    // Stagger step: legs split fore/aft by step, knees buckle,
    // trailing foot drags -- a jab shuffles, a hook stumbles.
    b.thighR.rotation.x = .42 * k * r.step
    b.thighL.rotation.x = -.34 * k * r.step
    b.calfR.rotation.x = .55 * k * (.5 + .5 * r.step)
    b.calfL.rotation.x = .7 * k * (.5 + .5 * r.step)
    b.footR.rotation.x = -.3 * k * r.step
    b.footL.rotation.x = .22 * k * r.step
  }
  if (mode === 'walk') {
    if (fig.spec.dress) amount *= .58 // shorter stride in a skirt
    walkLegs(amount)
    walkArms(amount)
    b.torso.rotation.x = stoop + .055 * amount
    b.torso.rotation.y = s * .075 * amount   // shoulders counter-rotate
    b.torso.rotation.z = s * .038 * amount
    b.hips.rotation.y = -s * .055 * amount
    b.hips.rotation.z = c * .03 * amount
    b.hips.position.y = fig.baseHipsY + Math.abs(c) * .026 * amount - .012 * amount
    b.hips.position.x = s * .012 * amount
    b.head.rotation.set(-.03 - stoop * .5, -s * .05 * amount, -s * .02 * amount)
  } else if (mode === 'sit') {
    // Group origin is the seat: hips rest on it, feet reach the floor
    // ~0.45 m below (subway bench convention).
    b.hips.position.y = .07
    for (const [thigh, calf, foot] of [[b.thighR, b.calfR, b.footR],
                                        [b.thighL, b.calfL, b.footL]]) {
      thigh.rotation.x = -1.46; calf.rotation.x = 1.40; foot.rotation.x = .06
    }
    b.upperArmR.rotation.x = -.30; b.upperArmL.rotation.x = -.30
    b.forearmR.rotation.x = -.62; b.forearmL.rotation.x = -.62
    b.torso.rotation.x = stoop + .045
    b.head.rotation.set(Math.sin(phase * .5) * .06 + .04,
      Math.sin(phase * .33) * .34, Math.sin(phase * .21) * .04)
  } else if (mode === 'wave') {
    walkLegs(amount * .55, amount * .7)
    b.upperArmR.rotation.x = s * .3 * amount
    b.upperArmL.rotation.z = 2.58
    b.forearmL.rotation.z = .45 + Math.sin(phase * 6.2) * .55
    b.forearmL.rotation.x = -.15
    b.torso.rotation.z = -.05
    b.head.rotation.set(-.16, .14, .07)
  } else if (mode === 'point') { // one arm up at the sky, nudging
    walkLegs(amount * .5, amount * .65)
    b.upperArmR.rotation.set(-2.35, 0, -.18) // pointing up-forward
    b.forearmR.rotation.x = -.08
    b.upperArmL.rotation.x = s * .3 * amount
    b.forearmL.rotation.x = -.4
    b.torso.rotation.set(stoop - .06, .22, -.04)
    b.head.rotation.set(-.38, .18, 0)
  } else if (mode === 'clap') { // applauding a landing, feet planted
    b.hips.position.y = fig.baseHipsY + Math.abs(Math.sin(phase * 4.4)) * .03
    const clap = Math.sin(phase * 9.5)
    // Hands meet in front of the chest: arms forward, angled in.
    b.upperArmR.rotation.set(-1.22, 0, .20 - clap * .16)
    b.upperArmL.rotation.set(-1.22, 0, -.20 + clap * .16)
    b.forearmR.rotation.x = -.38; b.forearmL.rotation.x = -.38
    b.torso.rotation.x = stoop - .05
    b.head.rotation.x = -.22
  } else if (mode === 'photo') {
    walkLegs(amount * .4, amount * .6)
    b.upperArmR.rotation.x = -2.02; b.upperArmL.rotation.x = -2.02
    b.upperArmR.rotation.z = -.12; b.upperArmL.rotation.z = .12
    b.forearmR.rotation.x = -.52; b.forearmL.rotation.x = -.52
    b.torso.rotation.x = stoop - .05
    b.head.rotation.x = -.34
  } else if (mode === 'dodge' || (mode === 'flinch' && !react)) {
    // Civilian startle (no descriptor): the old held guard pose.
    // Combat flinch carries a descriptor and takes the reactPose
    // branch below, so armoured/blocked hits still read per move.
    const k = mode === 'dodge' ? 1 : .72
    b.hips.position.y = fig.baseHipsY - .13 * k * amount
    b.thighR.rotation.x = -.42 * k; b.thighL.rotation.x = .34 * k
    b.calfR.rotation.x = .62 * k; b.calfL.rotation.x = .5 * k
    b.footR.rotation.x = -.2; b.footL.rotation.x = -.3
    b.torso.rotation.x = stoop + .30 * k
    b.torso.rotation.y = .38 * k
    b.upperArmR.rotation.set(-1.15 * k, 0, -.85 * k)
    b.upperArmL.rotation.set(-1.3 * k, 0, .8 * k)
    b.forearmR.rotation.x = -1.75 * k; b.forearmL.rotation.x = -1.9 * k
    b.head.rotation.set(.30 * k, -.3 * k, 0)
  } else if (mode === 'cheer' || mode === 'gather') {
    walkLegs(.25, .5)
    b.hips.position.y = fig.baseHipsY + Math.abs(Math.sin(phase * 5.2)) * .075
    b.upperArmR.rotation.z = -2.62 + Math.sin(phase * 6.4) * .22
    b.upperArmL.rotation.z = 2.62 - Math.sin(phase * 6.4 + 1) * .22
    b.forearmR.rotation.z = -.4 + Math.sin(phase * 7.1) * .4
    b.forearmL.rotation.z = .4 - Math.sin(phase * 7.1) * .4
    b.torso.rotation.x = stoop - .07
    b.head.rotation.x = -.30
  } else if (mode === 'fight') { // combat guard: bounce, fists up, chin down
    const bounce=Math.abs(Math.sin(phase*1.6))
    b.hips.position.y=fig.baseHipsY-.06+bounce*.035
    b.thighR.rotation.x=-.28;b.thighL.rotation.x=.22
    b.calfR.rotation.x=.42;b.calfL.rotation.x=.36
    b.torso.rotation.set(stoop+.14,.34,.04)
    b.upperArmR.rotation.set(-.72,0,-.34);b.forearmR.rotation.x=-1.85
    b.upperArmL.rotation.set(-.95,0,.30);b.forearmL.rotation.x=-1.95
    b.head.rotation.set(.10,-.28,0)
  } else if (mode === 'punch') { // phase 0..1: coil, then snap
    const k=Math.min(1,Math.max(0,phase))
    const coil=Math.min(1,k/.55), snap=Math.max(0,(k-.55)/.45)
    const strike=snap*snap*(3-2*snap), load=coil*(1-strike)
    b.hips.position.y=fig.baseHipsY-.05-.05*load+.02*strike
    b.thighR.rotation.x=-.2-.3*strike+.15*load;b.thighL.rotation.x=.3-.12*strike
    b.calfR.rotation.x=.4+.25*load;b.calfL.rotation.x=.3
    b.torso.rotation.set(stoop+.12+.2*strike-.08*load,.55+.35*load-1.3*strike,.06*load)
    b.upperArmR.rotation.set(-.7+.35*load-.9*strike,0,-.3-.25*load+.22*strike)
    b.forearmR.rotation.x=-1.9-.25*load+1.85*strike
    b.upperArmL.rotation.set(-.95-.2*strike,0,.3);b.forearmL.rotation.x=-1.95
    b.head.rotation.set(.12,-.2-.15*load+.35*strike,0)
  } else if (mode === 'shoot') {
    const k=Math.min(1,Math.max(0,phase))
    b.torso.rotation.set(stoop+.06,.18,0)
    b.upperArmR.rotation.set(-1.48,0,-.08);b.forearmR.rotation.x=-.06
    b.upperArmL.rotation.set(-1.32,0,.42);b.forearmL.rotation.x=-.55
    b.head.rotation.set(.04,-.12,0);b.hips.position.y=fig.baseHipsY-.03-k*.01
  } else if (mode === 'hit') { // stagger: per-move reactPose on hitAge
    reactPose(1)
  } else if (mode === 'flinch') { // armoured/blocked: guard up, knocked wide
    reactPose(.9,true)
  } else if (mode === 'hookPunch') { // phase 0..1: wide coil, swing through
    const k=Math.min(1,Math.max(0,phase))
    const coil=Math.min(1,k/.58), snap=Math.max(0,(k-.58)/.42)
    const strike=snap*snap*(3-2*snap), load=coil*(1-strike)
    b.hips.position.y=fig.baseHipsY-.06-.06*load
    b.thighR.rotation.x=-.3-.25*strike;b.thighL.rotation.x=.26
    b.calfR.rotation.x=.45+.2*load;b.calfL.rotation.x=.34
    b.torso.rotation.set(stoop+.16+.14*strike,.85+.4*load-1.95*strike,.1+.12*load-.3*strike)
    b.upperArmR.rotation.set(-.55+.3*load-.85*strike,0,-1.05-.45*load+1.35*strike)
    b.forearmR.rotation.x=-1.55-.3*load+.7*strike
    b.upperArmL.rotation.set(-.95-.25*strike,0,.3);b.forearmL.rotation.x=-1.95
    b.head.rotation.set(.14,-.35-.2*load+.55*strike,0)
  } else if (mode === 'batSwing') { // overhead bat raise, then chop down
    const k=Math.min(1,Math.max(0,phase))
    const raise=Math.min(1,k/.62), chop=Math.max(0,(k-.62)/.38)
    const c=chop*chop*(3-2*chop)
    b.hips.position.y=fig.baseHipsY-.04-.1*c
    b.thighR.rotation.x=-.34-.2*c;b.thighL.rotation.x=.3
    b.calfR.rotation.x=.5;b.calfL.rotation.x=.36
    b.torso.rotation.set(stoop-.18*raise+.62*c,.3-.55*c,0)
    b.upperArmR.rotation.set(-.7-1.75*raise+2.5*c,0,-.25-.2*raise)
    b.forearmR.rotation.x=-1.5*raise+.9*c-.2
    b.upperArmL.rotation.set(-.8-1.2*raise+1.7*c,0,.35)
    b.forearmL.rotation.x=-1.7*raise+.8*c-.3
    b.head.rotation.set(-.25*raise+.4*c,-.15+.2*c,0)
  } else if (mode === 'shieldBlock') { // crouched behind the shield, advancing
    const bounce=Math.abs(Math.sin(phase*1.7))
    b.hips.position.y=fig.baseHipsY-.13+bounce*.025
    b.thighR.rotation.x=-.42;b.thighL.rotation.x=.3
    b.calfR.rotation.x=.62;b.calfL.rotation.x=.48
    b.torso.rotation.set(stoop+.3,.42,.05)
    b.upperArmL.rotation.set(-.95,0,.2);b.forearmL.rotation.x=-1.6
    b.upperArmR.rotation.set(-.65,0,-.4);b.forearmR.rotation.x=-1.9
    b.head.rotation.set(.02,-.34,0)
  } else if (mode === 'shieldBash') { // phase 0..1: pull back, thrust shield
    const k=Math.min(1,Math.max(0,phase)), strike=k*k*(3-2*k)
    b.hips.position.y=fig.baseHipsY-.1-.05*strike
    b.thighR.rotation.x=.34-.75*strike;b.thighL.rotation.x=-.3
    b.calfR.rotation.x=.4;b.calfL.rotation.x=.55
    b.torso.rotation.set(stoop+.18+.3*strike,.5-.55*strike,0)
    b.upperArmL.rotation.set(-.75-.85*strike,0,.3-.18*strike)
    b.forearmL.rotation.x=-1.15+.85*strike
    b.upperArmR.rotation.set(-.6+.5*strike,0,-.45);b.forearmR.rotation.x=-1.8
    b.head.rotation.set(.08,-.3+.3*strike,0)
  } else if (mode === 'bruteSlam') { // both fists overhead, slam to the street
    const k=Math.min(1,Math.max(0,phase))
    const raise=Math.min(1,k/.58), slam=Math.max(0,(k-.58)/.42)
    const c=slam*slam*(3-2*slam)
    b.hips.position.y=fig.baseHipsY+.03*raise-.24*c
    b.thighR.rotation.x=-.4-.35*c;b.thighL.rotation.x=.34-.1*c
    b.calfR.rotation.x=.55+.5*c;b.calfL.rotation.x=.45+.4*c
    b.torso.rotation.set(stoop-.3*raise+.95*c,0,0)
    b.upperArmR.rotation.set(-.8-1.9*raise+3.1*c,0,-.35)
    b.upperArmL.rotation.set(-.8-1.9*raise+3.1*c,0,.35)
    b.forearmR.rotation.x=-.9*raise+.5*c-.15
    b.forearmL.rotation.x=-.9*raise+.5*c-.15
    b.head.rotation.set(-.4*raise+.55*c,0,0)
  } else if (mode === 'charge') { // head-down run, arms pumping (phase rad)
    walkLegs(1.15,1.1)
    b.hips.position.y=fig.baseHipsY-.1+Math.abs(c)*.04
    b.torso.rotation.set(stoop+.52,s*.14,s*.06)
    b.upperArmR.rotation.set(-s*1.05,0,-.5);b.forearmR.rotation.x=-1.5
    b.upperArmL.rotation.set(s*1.05,0,.5);b.forearmL.rotation.x=-1.5
    b.head.rotation.set(-.32,0,0)
  } else if (mode === 'hitHeavy') { // launched/thrown/grabbed: bigger flail
    reactPose(1.35)
  } else if (mode === 'knockdown') { // flat on the street, rolling to a stop
    // Heavier blows slam flat faster and sprawl wider, rolling
    // toward the blow side; a trip/hook spill is slower, tighter.
    const force=react?.force??1, flail=react?.flail??1
    const settle=Math.min(1,phase*(2+1.1*Math.min(1.4,force)))
    const sprawl=Math.min(1.35,.65+.45*Math.min(1.4,force)*flail)
    b.hips.position.y=fig.baseHipsY*(1-settle)+.15*settle
    b.hips.position.x=.06*settle*rDir*Math.min(1.3,force)
    b.torso.rotation.set(stoop+1.38*settle,
      .3*settle*rDir*(react?.twist??.8),.4*settle*rDir)
    b.head.rotation.set(-.32*settle*(react?.snap??1),.32*settle*rDir,
      .12*settle*rDir)
    b.upperArmR.rotation.set(-.9*settle*sprawl,0,-1.5*settle*sprawl)
    b.upperArmL.rotation.set(.55*settle*sprawl,0,1.3*settle*sprawl)
    b.forearmR.rotation.x=-.25*sprawl;b.forearmL.rotation.x=-1.1*sprawl
    b.thighR.rotation.x=-.34*settle*(react?.step??1)
    b.thighL.rotation.x=.27*settle*(react?.step??1)
    b.calfR.rotation.x=.55*settle;b.calfL.rotation.x=.2*settle
  } else if (mode === 'getup') { // phase 0..1: prone -> hands/knees -> guard
    // getupEase spends the (unchanged) duration by damage taken:
    // hurt thugs lag, wobble and push up one-armed on the blow
    // side, then scramble; fresh ones spring up and settle.
    const hurt=Math.min(1,Math.max(0,react?.hurt??0))
    const u=getupEase(phase,hurt), e=u*u*(3-2*u)
    const wob=Math.sin(Math.min(1,Math.max(0,phase))*11+(react?.seed??0))*
      hurt*(1-u)*.09
    const push=rDir>0?1:.55, other=rDir>0?.55:1 // blow-side arm pushes
    b.hips.position.y=.15+(fig.baseHipsY-.06-.15)*e-
      hurt*.05*Math.sin(u*Math.PI)
    b.hips.position.x=rDir*hurt*.055*Math.sin(u*Math.PI)+wob*.4
    b.torso.rotation.set(stoop+1.3*(1-e)+.14*e+hurt*.16*(1-e)*e*4*.25,
      .24*(1-e)*rDir,.34*(1-e)*rDir+wob)
    b.head.rotation.set(-.3*(1-e)+.1*e+hurt*.22*(1-e),
      .28*(1-e)*rDir+wob*1.4,hurt*.1*(1-e)*rDir)
    b.upperArmR.rotation.set(-1.3*(1-e)*push-.72*e,0,
      -.9*(1-e)*push-.34*e)
    b.forearmR.rotation.x=-.3-1.55*e-hurt*.35*(1-e)*push
    b.upperArmL.rotation.set(-1.1*(1-e)*other-.95*e,0,
      .8*(1-e)*other+.3*e)
    b.forearmL.rotation.x=-.4-1.55*e-hurt*.35*(1-e)*other
    // Stagger step on the way up, worse the more hurt they are.
    const step=Math.sin(u*Math.PI)*(.25+.75*hurt)
    b.thighR.rotation.x=-.7*(1-e)-.28*e+.3*step*rDir
    b.thighL.rotation.x=.5*(1-e)+.22*e-.24*step*rDir
    b.calfR.rotation.x=1.15*(1-e)+.42*e+.3*step
    b.calfL.rotation.x=.9*(1-e)+.36*e+.22*step
  } else if (mode === 'webbed') { // bound, struggling against the webbing
    // Layered, seeded struggle -- not one phase loop: effort pulses
    // (heave, sag, heave) over a slower twist, alternating forearm
    // strain and leg shuffle, plus a bind tremor. More webbing
    // (bind) shrinks the thrash but raises the tremor; damage
    // (hurt) weakens and slows the effort; the web-shot's own tug
    // (age = hitAge) jerks them forward on entry, then decays.
    const seed=react?.seed??0
    const bind=Math.min(1.8,Math.max(.6,react?.bind??1))
    const hurt=Math.min(1,Math.max(0,react?.hurt??0))
    const amp=Math.min(1,Math.max(.32,(1.18-.3*bind)*(1-.38*hurt)))
    const rate=1-.3*hurt
    const pulse=Math.pow(Math.max(0,Math.sin(phase*.85*rate+seed)),3)
    const twist=(Math.sin(phase*1.3*rate+seed)*.17+
      Math.sin(phase*2.63*rate+seed*2.1)*.055)*amp
    const tremor=Math.sin(phase*6.1+seed*3)*.028*bind
    const tug=Math.exp(-Math.max(0,react?.age??9)*4.5)
    b.hips.position.y=fig.baseHipsY-.035-.075*pulse*amp
    b.hips.position.x=Math.sin(phase*1.05*rate+seed)*.04*amp
    b.torso.rotation.set(
      stoop+.2+.24*pulse*amp+.3*tug*(react?.fold??.55),
      twist+.22*tug*rDir,
      .07*Math.sin(phase*.9*rate+seed+1.2)*amp+tremor)
    b.head.rotation.set(.3-.3*pulse*amp-.18*tug,
      twist*2.1+Math.sin(phase*2.2*rate+seed)*.09*amp,tremor*1.6)
    b.upperArmR.rotation.set(.35-.42*pulse*amp,0,
      -.17-.13*Math.sin(phase*1.7*rate+seed)*amp+tremor)
    b.upperArmL.rotation.set(.35-.42*pulse*amp,0,
      .17+.13*Math.sin(phase*1.7*rate+seed+Math.PI)*amp-tremor)
    b.forearmR.rotation.x=-.25-.75*Math.max(0,
      Math.sin(phase*1.8*rate+seed))*amp+tremor*2
    b.forearmL.rotation.x=-.25-.75*Math.max(0,
      Math.sin(phase*1.8*rate+seed+Math.PI))*amp-tremor*2
    const shuffle=Math.sin(phase*1.12*rate+seed+.6)*amp
    b.thighR.rotation.x=.1*shuffle+.14*pulse*amp
    b.thighL.rotation.x=-.1*shuffle-.06*pulse*amp
    b.calfR.rotation.x=.3*Math.max(0,shuffle)+.18*pulse*amp
    b.calfL.rotation.x=.3*Math.max(0,-shuffle)+.1*pulse*amp
  } else if (mode === 'down') { // knocked out on the ground
    const force=react?.force??1
    const settle=Math.min(1,phase*(1.8+1.2*Math.min(1.4,force)))
    const sprawl=.7+.4*Math.min(1.4,force)
    b.hips.position.y=fig.baseHipsY*(1-settle)+.16*settle
    b.torso.rotation.set(stoop+1.42*settle,.18*settle*rDir,
      .3*settle*rDir)
    b.head.rotation.set(-.35*settle,.3*settle*rDir,.14*settle*rDir)
    b.upperArmR.rotation.set(-.45*settle*sprawl,0,-1.3*settle*sprawl)
    b.upperArmL.rotation.set(.32*settle*sprawl,0,1.1*settle*sprawl)
    b.forearmR.rotation.x=-.4*sprawl;b.forearmL.rotation.x=-.9*sprawl
    b.thighR.rotation.x=-.14*sprawl;b.thighL.rotation.x=.18*sprawl
    b.calfR.rotation.x=.24;b.calfL.rotation.x=.09
  } else if (mode === 'guard') { // stopped, hands half-raised
    b.upperArmR.rotation.x = -.85; b.upperArmL.rotation.x = -.85
    b.upperArmR.rotation.z = -.18; b.upperArmL.rotation.z = .18
    b.forearmR.rotation.x = -.85; b.forearmL.rotation.x = -.85
    b.torso.rotation.x = stoop - .04
    b.head.rotation.x = -.08
  } else if (mode === 'talk') {
    const gesture = Math.sin(phase * 2.6), turn = Math.sin(phase * .55)
    b.upperArmR.rotation.x = -.26 - Math.max(0, turn) * .20
    b.upperArmL.rotation.x = -.26 - Math.max(0, -turn) * .20
    b.forearmR.rotation.x = -.68 - Math.max(0, turn) * Math.abs(gesture) * .38
    b.forearmL.rotation.x = -.68 - Math.max(0, -turn) * Math.abs(gesture) * .38
    b.forearmR.rotation.z = -.18; b.forearmL.rotation.z = .18
    b.torso.rotation.y = turn * .09
    b.hips.position.x = Math.sin(phase * .4) * .014
    b.head.rotation.set(.05 + Math.sin(phase * 2.2) * .05,
      Math.sin(phase * .8) * .15, Math.sin(phase * .63) * .06)
  } else if (mode === 'phone') {
    b.upperArmR.rotation.x = -.52; b.forearmR.rotation.x = -1.18
    b.upperArmL.rotation.x = -.38; b.forearmL.rotation.x = -.95
    b.torso.rotation.x = stoop + .09
    b.head.rotation.x = .46
  } else { // idle: breathing, weight shift, looking about
    const breathe = Math.sin(phase * 1.25)
    b.thighR.rotation.x = .025; b.thighL.rotation.x = -.025
    b.calfR.rotation.x = .05; b.calfL.rotation.x = .05
    b.upperArmR.rotation.x = Math.sin(phase * .9) * .05
    b.upperArmL.rotation.x = Math.sin(phase * .9 + Math.PI) * .05
    b.forearmR.rotation.x = -.24 - Math.sin(phase * .7) * .06
    b.forearmL.rotation.x = -.24 - Math.sin(phase * .7 + 1) * .06
    b.torso.rotation.x = stoop + breathe * .014
    b.torso.rotation.y = Math.sin(phase * .38) * .055
    b.torso.rotation.z = Math.sin(phase * .52) * .022
    b.hips.position.x = Math.sin(phase * .45) * .016
    b.hips.position.y = fig.baseHipsY + breathe * .004
    b.head.rotation.set(Math.sin(phase * .74) * .05 - stoop * .4,
      Math.sin(phase * .43) * .40 + Math.sin(phase * 1.13) * .08,
      Math.sin(phase * .57) * .035)
  }
  return fig
}

// Visible mesh / triangle counts (the draw-call budget a caller pays).
export function figureMeshCount(fig) {
  let n = 0
  fig.group.traverse(o => { if (o.isMesh && o.visible) n++ })
  return n
}
export function figureTriangles(fig) {
  let n = 0
  fig.group.traverse(o => {
    if (o.isMesh && o.visible && o.geometry.index)
      n += o.geometry.index.count / 3
  })
  return Math.round(n)
}

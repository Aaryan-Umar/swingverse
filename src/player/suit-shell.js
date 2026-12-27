import * as T from 'three'
import {SHELLTORSO, SHELLARM, SHELLLEG, SHELLGLOVE, SHELLBOOT, SHELLMASK} from './wardrobe.js'

// The fitted suit shell: the MakeHuman body itself as clothing
// (scripts/suit-bake/shell.py), one lazy chunk per person, swapped in
// for the tailored figure while a baked suit is worn. It shares the
// actor's skeleton, material and depth material, so animation, studio
// light, weather and shadows all follow; the paint groups tell
// layers.js which baked-atlas region each vertex samples. Jackets and
// procedural suits keep the tailored figure exactly as before.
// Method variants ship as fetched binary assets (suit-data/, copied
// by the build) so four extra shells per person stay out of the JS
// bundle graph; the original shell keeps its lazy JS chunks.
async function fetchSuit(name) {
  const res = await fetch(`suit/${name}.bin`)
  if (!res.ok) throw Error('suit data ' + res.status)
  const buf = await res.arrayBuffer()
  const head = new DataView(buf)
  return {SHELL:{verts:head.getUint32(0,true), tris:head.getUint32(4,true),
    bytes:new Uint8Array(buf,8)}}
}
const loaders = {
  ffh: {
    rook: () => import('./suit-shell-rook.js'),
    tam: () => import('./suit-shell-tam.js'),
    nia: () => import('./suit-shell-nia.js'),
    kai: () => import('./suit-shell-kai.js'),
    spidermiles: () => import('./suit-shell-spidermiles.js'),
    peter: () => import('./suit-shell-peter.js'),
  },
  a: {
    rook: () => fetchSuit('a-rook'),
    tam: () => fetchSuit('a-tam'),
    nia: () => fetchSuit('a-nia'),
    kai: () => fetchSuit('a-kai'),
    spidermiles: () => fetchSuit('a-spidermiles'),
    peter: () => fetchSuit('a-peter'),
  },
  b: {
    rook: () => fetchSuit('b-rook'),
    tam: () => fetchSuit('b-tam'),
    nia: () => fetchSuit('b-nia'),
    kai: () => fetchSuit('b-kai'),
    spidermiles: () => fetchSuit('b-spidermiles'),
    peter: () => fetchSuit('b-peter'),
  },
  c: {
    rook: () => fetchSuit('c-rook'),
    tam: () => fetchSuit('c-tam'),
    nia: () => fetchSuit('c-nia'),
    kai: () => fetchSuit('c-kai'),
    spidermiles: () => fetchSuit('c-spidermiles'),
    peter: () => fetchSuit('c-peter'),
  },
  d: {
    rook: () => fetchSuit('d-rook'),
    tam: () => fetchSuit('d-tam'),
    nia: () => fetchSuit('d-nia'),
    kai: () => fetchSuit('d-kai'),
    spidermiles: () => fetchSuit('d-spidermiles'),
    peter: () => fetchSuit('d-peter'),
  },
  e: {
    rook: () => fetchSuit('e-rook'),
    tam: () => fetchSuit('e-tam'),
    nia: () => fetchSuit('e-nia'),
    kai: () => fetchSuit('e-kai'),
    spidermiles: () => fetchSuit('e-spidermiles'),
    peter: () => fetchSuit('e-peter'),
  },
  f: {
    rook: () => fetchSuit('f-rook'),
    tam: () => fetchSuit('f-tam'),
    nia: () => fetchSuit('f-nia'),
    kai: () => fetchSuit('f-kai'),
    spidermiles: () => fetchSuit('f-spidermiles'),
    peter: () => fetchSuit('f-peter'),
  },
  g: {
    rook: () => fetchSuit('g-rook'),
    tam: () => fetchSuit('g-tam'),
    nia: () => fetchSuit('g-nia'),
    kai: () => fetchSuit('g-kai'),
    spidermiles: () => fetchSuit('g-spidermiles'),
    peter: () => fetchSuit('g-peter'),
  },
  h: {
    spidermiles: () => fetchSuit('h-spidermiles'),
    peter: () => fetchSuit('h-peter'),
  },
  i: {
    spidermiles: () => fetchSuit('i-spidermiles'),
    peter: () => fetchSuit('i-peter'),
  },
  j: {
    spidermiles: () => fetchSuit('j-spidermiles'),
    peter: () => fetchSuit('j-peter'),
  },
  k: {
    spidermiles: () => fetchSuit('k-spidermiles'),
    peter: () => fetchSuit('k-peter'),
  },
  l: {
    rook: () => fetchSuit('l-rook'),
    tam: () => fetchSuit('l-tam'),
    nia: () => fetchSuit('l-nia'),
    kai: () => fetchSuit('l-kai'),
    spidermiles: () => fetchSuit('l-spidermiles'),
    peter: () => fetchSuit('l-peter'),
  },
  m: {
    rook: () => fetchSuit('m-rook'),
    tam: () => fetchSuit('m-tam'),
    nia: () => fetchSuit('m-nia'),
    kai: () => fetchSuit('m-kai'),
    spidermiles: () => fetchSuit('m-spidermiles'),
    peter: () => fetchSuit('m-peter'),
  },
  n: {
    rook: () => fetchSuit('n-rook'),
    tam: () => fetchSuit('n-tam'),
    nia: () => fetchSuit('n-nia'),
    kai: () => fetchSuit('n-kai'),
    spidermiles: () => fetchSuit('n-spidermiles'),
    peter: () => fetchSuit('n-peter'),
  },
  o: {
    rook: () => fetchSuit('o-rook'),
    tam: () => fetchSuit('o-tam'),
    nia: () => fetchSuit('o-nia'),
    kai: () => fetchSuit('o-kai'),
    spidermiles: () => fetchSuit('o-spidermiles'),
    peter: () => fetchSuit('o-peter'),
  },
  p: {
    rook: () => fetchSuit('p-rook'),
    tam: () => fetchSuit('p-tam'),
    nia: () => fetchSuit('p-nia'),
    kai: () => fetchSuit('p-kai'),
    spidermiles: () => fetchSuit('p-spidermiles'),
    peter: () => fetchSuit('p-peter'),
  },
  q: {
    rook: () => fetchSuit('q-rook'),
    tam: () => fetchSuit('q-tam'),
    nia: () => fetchSuit('q-nia'),
    kai: () => fetchSuit('q-kai'),
    spidermiles: () => fetchSuit('q-spidermiles'),
    peter: () => fetchSuit('q-peter'),
  },
  // Q method rolled to the other suits: same Q geometry, own atlas.
  homecoming: qLoaders(), across: qLoaders(), iron: qLoaders(),
  classic: qLoaders(), symbiote: qLoaders(),
  // V2 reference rebuilds: same Q geometry, own atlases.
  ffhv2: qLoaders(), homecomingv2: qLoaders(), classicv2: qLoaders(),
  acrossv2: qLoaders(), ironv2: qLoaders(), symbiotev2: qLoaders(),
  ffhv3: qLoaders(), homecomingv3: qLoaders(), ironv3: qLoaders(), classicv3: qLoaders(), integrated: qLoaders(), acrossv3: qLoaders(), symbiotev3: qLoaders(),
}
function qLoaders() {
  return {
    rook: () => fetchSuit('q-rook'), tam: () => fetchSuit('q-tam'),
    nia: () => fetchSuit('q-nia'), kai: () => fetchSuit('q-kai'),
    spidermiles: () => fetchSuit('q-spidermiles'),
    peter: () => fetchSuit('q-peter'),
  }
}

// Base dye per region, seen until the baked textures land (and in the
// procedural fallback): the Far From Home colour blocking.
const dye = {
  [SHELLTORSO]: [0.72, 0.07, 0.10], [SHELLARM]: [0.08, 0.08, 0.10],
  [SHELLLEG]: [0.08, 0.08, 0.10], [SHELLGLOVE]: [0.10, 0.10, 0.12],
  [SHELLBOOT]: [0.68, 0.06, 0.09], [SHELLMASK]: [0.72, 0.07, 0.10],
}

async function decode({verts, tris, data, bytes: packedBytes}) {
  let packed = packedBytes
  if (!packed) {
    const bin = atob(data)
    packed = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) packed[i] = bin.charCodeAt(i)
  }
  const stream = new Blob([packed]).stream()
    .pipeThrough(new DecompressionStream('deflate'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let o = 0
  const take = (Type, n) => {
    const a = new Type(bytes.buffer, o, n)
    o += a.byteLength
    return a
  }
  const posMm = take(Int16Array, verts * 3)
  const nor8 = take(Int8Array, verts * 3)
  const joints = take(Uint8Array, verts * 4)
  const weights8 = take(Uint8Array, verts * 4)
  const kind = take(Uint8Array, verts)
  const index = take(Uint16Array, tris * 3)
  // Expand to one kind per triangle: paint kind is a varying, so a
  // triangle spanning two regions would interpolate the kind and sample
  // the wrong atlas chart mid-face (boot/arm streaks). Every other
  // attribute is a pure function of the source vertex, so corners
  // sharing a vertex and a triangle kind are identical: keep one
  // copy of each such pair (a boundary vertex once per kind it
  // serves) and index the triangles, instead of expanding to three
  // loose corners per triangle. The per-corner values the shader
  // sees are unchanged; a shell drops from ~5.0 MiB to under 0.9 MiB
  // of attribute arrays, on the CPU and the card alike (skinned, so
  // release() never drops the CPU copy), and the cache below holds
  // one per person and method tried.
  const corners = tris * 3
  const remap = new Map(), source = [], kinds = []
  const drawn = new Uint32Array(corners)
  for (let t = 0; t < tris; t++) {
    const ids = [index[3 * t], index[3 * t + 1], index[3 * t + 2]]
    const at = ids.map(i => kind[i])
    const triKind = at[0] === at[1] || at[0] === at[2] ? at[0] : at[1]
    for (let v = 0; v < 3; v++) {
      const i = ids[v], key = i * 256 + triKind
      let o = remap.get(key)
      if (o === undefined) {
        o = source.length
        remap.set(key, o)
        source.push(i)
        kinds.push(triKind)
      }
      drawn[3 * t + v] = o
    }
  }
  const count = source.length
  const position = new Float32Array(count * 3)
  const normal = new Float32Array(count * 3)
  const pigment = new Float32Array(count * 4)
  // Four attributes are integers at heart, so they keep integer
  // storage, non-normalized: brush.xy is anatomical millimetres
  // (Int16 in the packed data, brush.zw zero), skinIndex is a joint
  // number (Uint8 in the packed data), and uv and occlusion are
  // zero throughout. Bound non-normalized, the card converts each
  // integer to the float the shader declares, and every Int16 and
  // Uint8 value is exact in float32, so the shader sees bit-for-bit
  // what the Float32/Uint16 arrays held, for 21 fewer bytes a vertex
  // (92 to 71). The rest have no exact smaller form and stay Float32:
  // a normalized Int8 normal would decode as nor8/127 only as far as
  // the driver's rounding of that division (a possible 1 ulp from
  // the Float32 value), pigment's dye hundredths and kind in one
  // attribute fit no integer scale, position in millimetres would
  // change the metres the shared shader and CPU readers expect, and
  // skinWeight divides by a per-vertex sum of 254-256, not 255.
  const brush = new Int16Array(count * 4)
  const skinIndex = new Uint8Array(count * 4)
  const skinWeight = new Float32Array(count * 4)
  for (let o = 0; o < count; o++) {
    const i = source[o], triKind = kinds[o]
    const c = dye[triKind] ?? dye[SHELLTORSO]
    for (let k = 0; k < 3; k++) {
      position[3 * o + k] = posMm[3 * i + k] / 1000
      normal[3 * o + k] = nor8[3 * i + k] / 127
    }
    pigment.set([c[0], c[1], c[2], triKind], 4 * o)
    // The mask painter reads anatomical millimetres from brush.xy.
    brush[4 * o] = posMm[3 * i]
    brush[4 * o + 1] = posMm[3 * i + 1]
    let sum = 0
    for (let k = 0; k < 4; k++) {
      skinIndex[4 * o + k] = joints[4 * i + k]
      sum += weights8[4 * i + k]
    }
    for (let k = 0; k < 4; k++)
      skinWeight[4 * o + k] = sum ? weights8[4 * i + k] / sum : (k ? 0 : 1)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('pigment', new T.Float32BufferAttribute(pigment, 4))
  geometry.setAttribute('brush', new T.Int16BufferAttribute(brush, 4))
  geometry.setAttribute('uv', new T.Uint8BufferAttribute(new Uint8Array(count * 2), 2))
  geometry.setAttribute('occlusion', new T.Uint8BufferAttribute(new Uint8Array(count), 1))
  geometry.setAttribute('skinIndex', new T.Uint8BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4))
  geometry.setIndex(new T.BufferAttribute(
    count <= 65536 ? Uint16Array.from(drawn) : drawn, 1))
  // Indexed now, but its shadow keeps every triangle (shade.js):
  // simplification was skipped while it was non-indexed, and the
  // shadow it casts is not this change's to alter.
  geometry.userData.suitShell = true
  return geometry
}

const cache = new Map()
const Q_METHODS = new Set(['q','homecoming','across','iron','classic','symbiote',
  'ffhv2','homecomingv2','classicv2','acrossv2','ironv2','symbiotev2','ffhv3','homecomingv3','ironv3','classicv3','integrated','acrossv3','symbiotev3'])
const shellKey = (personId, method) => {
  const table = loaders[method] ?? loaders.ffh
  const id = table[personId] ? personId : (table.spidermiles ? 'spidermiles' : 'rook')
  // Q-family suits share one geometry file; cache it once, not per alias.
  return {table, id, key:(Q_METHODS.has(method)?'q':method) + ':' + id}
}
// Whether this person's shell geometry is already decoded, so wearing
// the suit needs no placeholder while it loads (customizer hologram).
export function suitShellReady(personId, method = 'ffh') {
  return !!cache.get(shellKey(personId, method).key)?.geometry
}

// The shell mesh for a person, sharing the actor's skeleton and
// materials. Resolves null if the chunk cannot load: the tailored
// figure (with the baked paint groups) stands in, as before.
export function suitShell(personId, actor, method = 'ffh') {
  const {table, id, key} = shellKey(personId, method)
  let entry = cache.get(key)
  if (!entry) {
    entry = {geometry:null, promise:null}
    entry.promise = table[id]().then(({SHELL}) => decode(SHELL))
      .then(geometry => { entry.geometry = geometry; return geometry })
      .catch(() => { cache.delete(key); return null })
    cache.set(key, entry)
  }
  return entry.promise.then(geometry => {
    if (!geometry) return null
    const mesh = new T.SkinnedMesh(geometry, actor.material)
    mesh.name = 'Suit shell'
    mesh.frustumCulled = false
    mesh.castShadow = true
    mesh.customDepthMaterial = actor.customDepthMaterial
    mesh.bind(actor.skeleton, new T.Matrix4())
    mesh.visible = false
    return mesh
  })
}

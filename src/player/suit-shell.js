import * as T from 'three'
import {SHELLTORSO, SHELLARM, SHELLLEG, SHELLGLOVE, SHELLBOOT, SHELLMASK} from './wardrobe.js'

// The fitted suit shell: the MakeHuman body itself as clothing
// (scripts/suit-bake/shell.py), one lazy chunk per person, swapped in
// for the tailored figure while a baked suit is worn. It shares the
// actor's skeleton, material and depth material, so animation, studio
// light, weather and shadows all follow; the paint groups tell
// layers.js which baked-atlas region each vertex samples. Jackets and
// procedural suits keep the tailored figure exactly as before.
const loaders = {
  rook: () => import('./suit-shell-rook.js'),
  tam: () => import('./suit-shell-tam.js'),
  nia: () => import('./suit-shell-nia.js'),
  kai: () => import('./suit-shell-kai.js'),
  spidermiles: () => import('./suit-shell-spidermiles.js'),
  peter: () => import('./suit-shell-peter.js'),
}

// Base dye per region, seen until the baked textures land (and in the
// procedural fallback): the Far From Home colour blocking.
const dye = {
  [SHELLTORSO]: [0.72, 0.07, 0.10], [SHELLARM]: [0.08, 0.08, 0.10],
  [SHELLLEG]: [0.08, 0.08, 0.10], [SHELLGLOVE]: [0.10, 0.10, 0.12],
  [SHELLBOOT]: [0.68, 0.06, 0.09], [SHELLMASK]: [0.72, 0.07, 0.10],
}

async function decode({verts, tris, data}) {
  const bin = atob(data)
  const packed = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) packed[i] = bin.charCodeAt(i)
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
  // triangle spanning two regions would interpolate the kind and
  // sample the wrong atlas chart mid-face (boot/arm streaks).
  const corners = tris * 3
  const position = new Float32Array(corners * 3)
  const normal = new Float32Array(corners * 3)
  const pigment = new Float32Array(corners * 4)
  const brush = new Float32Array(corners * 4)
  const skinIndex = new Uint16Array(corners * 4)
  const skinWeight = new Float32Array(corners * 4)
  for (let t = 0; t < tris; t++) {
    const ids = [index[3 * t], index[3 * t + 1], index[3 * t + 2]]
    const kinds = ids.map(i => kind[i])
    const triKind = kinds[0] === kinds[1] || kinds[0] === kinds[2]
      ? kinds[0] : kinds[1]
    const c = dye[triKind] ?? dye[SHELLTORSO]
    for (let v = 0; v < 3; v++) {
      const i = ids[v], o = 3 * t + v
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
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('pigment', new T.Float32BufferAttribute(pigment, 4))
  geometry.setAttribute('brush', new T.Float32BufferAttribute(brush, 4))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(corners * 2), 2))
  geometry.setAttribute('occlusion', new T.Float32BufferAttribute(new Float32Array(corners), 1))
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWeight, 4))
  return geometry
}

const cache = new Map()

// The shell mesh for a person, sharing the actor's skeleton and
// materials. Resolves null if the chunk cannot load: the tailored
// figure (with the baked paint groups) stands in, as before.
export function suitShell(personId, actor) {
  const id = loaders[personId] ? personId : 'rook'
  if (!cache.has(id)) {
    cache.set(id, loaders[id]().then(({SHELL}) => decode(SHELL))
      .catch(() => { cache.delete(id); return null }))
  }
  return cache.get(id).then(geometry => {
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

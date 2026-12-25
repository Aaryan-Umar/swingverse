import * as T from 'three'
import {isKept} from './keep.js'
import {bufferOf,pad} from './pad.js'
import {sent} from './free.js'

// Everything the scene holds reaches the card a batch a frame, before the
// first frame draws it all at once. A phone that takes the whole island's
// buffers and atlases in one frame holds every source, its own copy and
// the card's at the same moment; a batch at a time, each source can be let
// go (release) before the next lands. Nothing is drawn while it is sent:
// the scene's own materials read the sun's shadow maps, which are only
// made after it, and the card refuses a draw that reads one too soon.
const drawable = o => (o.isMesh || o.isLine || o.isPoints) && o.geometry && o.material

// The pictures a material reads: a built-in material's own maps, and a
// shader's uniforms that its source names. One that no shader reads stays
// off the card, as it would if the material were drawn.
function pictures(m) {
  let found = Object.values(m)
  if (m.isShaderMaterial) {
    const source = m.vertexShader+'\n'+m.fragmentShader
    found = Object.entries(m.uniforms ?? {}).filter(([name]) => new RegExp('\\b'+name+'\\b').test(source))
      .flatMap(([,u]) => [u?.value].flat())
  }
  return found.filter(t => t?.isTexture && !t.isRenderTargetTexture)
}

function weight(o,seen,read) {
  let n = 0
  const g = o.geometry
  if (!seen.has(g)) {
    seen.add(g)
    n += g.index?.array?.byteLength ?? 0
    for (const b of new Set(Object.values(g.attributes).map(bufferOf))) n += b.array?.byteLength ?? 0
  }
  for (const m of [o.material].flat()) for (const t of read(m)) {
    if (seen.has(t)) continue
    seen.add(t)
    const image = t.image
    n += image?.data?.byteLength ?? (image?.width ?? 0)*(image?.height ?? 0)*4
  }
  return n
}

// The vertex arrays of what is only drawn, let go once on the card: a mesh
// that never moves its vertices (static, never rewritten, not instanced or
// skinned). A buffer shared between meshes (the squares chunk() cuts a
// mesh into) goes only if every mesh that draws it may let it go. What the
// game reads back, the colliders and the plan, is held apart from these.
// Bounds are found first, for the culling. Meshes that keep their arrays:
// dynamic ones, any keep(o) and any whose buffer is kept (render/keep.js).
// But for an index that is kept, written again to choose what is drawn (a
// bridge's, by what is in view): it stays, and the vertices it draws from,
// which nothing writes or reads again, go like any others.
// A padded copy was made here and nothing else holds it (a mesh that came
// with one is left alone): its bytes go back at once (render/free.js). Any
// other array may be read by whoever made it, and is the collector's.
function discard() {
  if (this.isInterleavedBuffer) sent.call(this)
  else this.array = null
}
const buffers = g => [...Object.values(g.attributes),...g.index ? [g.index] : []]
// pads: their fields are padded first (render/pad.js).
export function shed(scene,{keep = () => false,pads = false} = {}) {
  const meshes = [], dynamicMeshes = new WeakSet()
  // userData.dynamic covers the whole animated subtree, as in
  // freezeStatic/releaseStatic: a figure group is ordinary meshes
  // around shared primitives the next figure still reads on the CPU.
  const walk = (o, dynamic) => {
    dynamic = dynamic || o.userData?.dynamic === true
    if (drawable(o)) {
      meshes.push(o)
      if (dynamic) dynamicMeshes.add(o)
    }
    for (const child of o.children ?? []) walk(child, dynamic)
  }
  walk(scene, false)
  const free = o => {
    const g = o.geometry
    if (o.isInstancedMesh || o.isSkinnedMesh || dynamicMeshes.has(o) || keep(o) ||
        g.isInstancedBufferGeometry || Object.keys(g.morphAttributes).length) return false
    return !buffers(g).some(a => !(a === g.index && isKept(a)) && (!a.array || a.usage !== T.StaticDrawUsage || a.version ||
      a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute || Object.hasOwn(a,'onUploadCallback') || isKept(a)))
  }
  // Each buffer: whether every mesh that draws it may let it go.
  const ok = new Map()
  for (const o of meshes) {
    const f = free(o)
    for (const a of buffers(o.geometry)) ok.set(a,(ok.get(a) ?? true) && f)
  }
  let bytes = 0
  const done = new Set(), steps = new Map()
  for (const o of meshes) {
    const g = o.geometry, list = buffers(g)
    if (!list.every(a => ok.get(a))) continue
    if (!g.boundingSphere) g.computeBoundingSphere()
    if (!g.boundingBox) g.computeBoundingBox()
    if (pads) pad(g,steps)
    for (const a of buffers(g).map(bufferOf)) if (!done.has(a) && !isKept(a)) { done.add(a); bytes += a.array.byteLength; a.onUpload(discard) }
  }
  return bytes
}

// What a batch holds at most, in bytes and in meshes.
export const BATCH = {bytes:12e6,count:200}

// `each` hears the share of the batches sent, after each one. A batch's
// pictures go up on their own. Its buffers, the index with them, go up as
// a stand-in for each mesh is set up to draw: a set of no copies of the
// mesh, which the renderer never asks the card to draw.
export async function trickle({renderer,scene},{bytes,count},each) {
  const all = [], known = new Map()
  scene.traverse(o => { if (drawable(o)) all.push(o) })
  const read = m => known.get(m) ?? known.set(m,pictures(m)).get(m)
  const seen = new Set(), batches = []
  let batch = [], size = 0
  for (const o of all) {
    const w = weight(o,seen,read)
    if (batch.length && (size+w > bytes || batch.length >= count)) { batches.push(batch); batch = []; size = 0 }
    batch.push(o)
    size += w
  }
  if (batch.length) batches.push(batch)
  const probe = new T.MeshBasicMaterial({colorWrite:false,depthWrite:false,depthTest:false})
  const matrix = new T.InstancedBufferAttribute(new Float32Array(16),16)
  const pass = new T.Scene(), eye = new T.PerspectiveCamera(), up = new Set()
  pass.matrixWorldAutoUpdate = false
  let sent = 0, spare = null
  try {
    for (const list of batches) {
      for (const o of list) for (const m of [o.material].flat()) for (const t of read(m)) {
        if (up.has(t)) continue
        up.add(t)
        renderer.initTexture(t)
      }
      for (const o of list) {
        const stand = new T.InstancedMesh(o.geometry,probe,0)
        if (o.isInstancedMesh) {
          stand.instanceMatrix = o.instanceMatrix
          stand.instanceColor = o.instanceColor
        } else {
          stand.instanceMatrix = matrix
          spare ??= stand
        }
        stand.frustumCulled = false
        pass.add(stand)
      }
      const active = renderer.getRenderTarget(), sort = renderer.sortObjects, clear = renderer.autoClear
      try {
        renderer.setRenderTarget(null)
        renderer.sortObjects = renderer.autoClear = false
        renderer.render(pass,eye)
      } finally {
        renderer.sortObjects = sort
        renderer.autoClear = clear
        renderer.setRenderTarget(active)
        pass.clear()
      }
      await new Promise(resolve => setTimeout(resolve,0))
      await each?.(++sent/batches.length)
    }
  } finally {
    // The stand-ins' own matrix, then their program and its bindings.
    spare?.dispose()
    probe.dispose()
  }
  return batches.length
}

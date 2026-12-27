import { StaticDrawUsage } from 'three'
import { ensureBounds } from './bounds.js'
import { isKept } from './keep.js'
import { bufferOf, pad } from './pad.js'
import { sent } from './free.js'
import { trim } from './budget.js'

// These byte fields are painted once. Traffic, skeletons and pedestrians
// keep their pose textures on the CPU and update them during play.
const plates = new Set(['weave', 'strokeSheet', 'glass', 'plates', 'tide', 'boroughLight'])

function afterUpload(texture) {
  const {image, version} = texture
  texture.onUpdate = () => {
    texture.onUpdate = null
    if (texture.image !== image || texture.version !== version || !texture.source.dataReady ||
        texture.userData.dynamic || image.isConnected) return
    if (image.close) image.close()
    else if (texture.isCanvasTexture || image.getContext) image.width = image.height = 1
    // A decoded picture cannot be emptied in place: leave its size where
    // the element was, so nothing holds the element.
    else if (image.tagName === 'IMG') texture.source.data = {width: image.width, height: image.height}
    else image.data = null
  }
}

// ---- Static roots the city release never sees ---------------------------
// The expansion systems (subway, interiors, landmarks, helicopter, sourced
// props) build after release(ctx) has run and were never registered, so
// every CPU copy they decoded stayed beside its GPU copy for the session:
// GLB attribute arrays, ImageBitmap/IMG texture backing (tens of MB of
// decoded PBR/slice textures), canvas atlases. releaseStatic registers a
// root's static sources for the same drop-on-upload the city gets, widened
// to what those systems actually use: every material texture slot (not
// just map), instanced meshes' geometry (never their instance matrices,
// which trains rewrite), points, and the index. Skinned meshes, morphs,
// dynamic-marked objects, rewritten buffers (usage/version/keep) and
// buffers shared with any of those are left alone, as is anything already
// registered, so callers may register a root again as lazy parts land.
// Register before the root is first drawn or warmed: the drop rides the
// upload callbacks. A texture image shared by several textures is let go
// only once every one of them has uploaded. Returns the CPU bytes
// registered, for tests and logs. Context loss still means reload, as
// above; revisiting an area reuses the GPU buffers, which never left.
const registered = new WeakSet()

function imageBytes(image) {
  if (!image) return 0
  if (image.data?.byteLength) return image.data.byteLength
  return (image.width || 0) * (image.height || 0) * (image.depth || 1) * 4
}

function releasableImage(texture) {
  const image = texture?.image
  if (!texture?.isTexture || texture.isRenderTargetTexture || texture.isDepthTexture ||
      texture.userData.dynamic || texture.onUpdate || registered.has(texture) ||
      !image || image.isConnected || !(image.width > 0)) return false
  return image.close || image.tagName === 'IMG' || image.getContext ||
    image.data instanceof Uint8Array || image.data instanceof Uint16Array ||
    image.data instanceof Float32Array
}

// Let one texture's decoded image go once it reaches the card. For
// textures loaded outside a root (suit sets, PBR cache): register after
// the image is set and needsUpdate raised, before it is drawn. A disposed
// texture that is loaded again is a new texture, so re-equipping a suit
// or revisiting a room never needs the dropped image.
export function releaseTexture(texture) {
  if (!releasableImage(texture)) return 0
  registered.add(texture)
  afterUpload(texture)
  return imageBytes(texture.image)
}

function registerBuffers(geometry, allowed) {
  const buffers = [...new Set([...Object.values(geometry.attributes),
    ...(geometry.index ? [geometry.index] : [])]
    .filter(a => !a.isInstancedBufferAttribute).map(bufferOf))]
  const ready = buffers.filter(b => (!allowed || allowed.get(b)) && b.array &&
    b.usage === StaticDrawUsage && !b.version && !isKept(b) &&
    !Object.hasOwn(b, 'onUploadCallback') && !registered.has(b))
  if (!ready.length) return 0
  // Culling and sorting read the bounds after the arrays are gone.
  if (geometry.attributes.position?.array) ensureBounds(geometry)
  let bytes = 0
  for (const b of ready) {
    registered.add(b)
    bytes += b.array.byteLength
    b.onUpload(discardArray)
  }
  return bytes
}

// One shared geometry's arrays, dropped at its first upload: for pooled
// props whose meshes are made and recycled around a cached geometry.
export function releaseGeometry(geometry) {
  if (!geometry || geometry.isInstancedBufferGeometry ||
      Object.values(geometry.morphAttributes ?? {}).some(list => list.length)) return 0
  return registerBuffers(geometry, null)
}

export function releaseStatic(root, {textures = true, geometry = true} = {}) {
  if (!root?.traverse) return 0
  let bytes = 0
  const meshes = [], bufferUse = new Map(), imageUse = new Map()
  const protectedImages = new Set()
  // userData.dynamic marks a whole animated subtree (the freezeStatic
  // contract): residents/commuters are groups of ordinary meshes whose
  // shared accessory primitives are still read on the CPU when the next
  // figure is built, so nothing under a dynamic node is a static source.
  const walk = (o, dynamic) => {
    dynamic = dynamic || o.userData?.dynamic === true
    if (o.isMesh || o.isPoints || o.isLine) {
      meshes.push(o)
      const still = !dynamic && !o.isSkinnedMesh && o.geometry &&
        !o.geometry.isInstancedBufferGeometry &&
        !Object.values(o.geometry.morphAttributes ?? {}).some(list => list.length)
      if (geometry && o.geometry) {
        const buffers = [...Object.values(o.geometry.attributes),
          ...(o.geometry.index ? [o.geometry.index] : [])]
        for (const a of buffers) {
          if (a.isInstancedBufferAttribute) continue
          const buffer = bufferOf(a)
          bufferUse.set(buffer, (bufferUse.get(buffer) ?? true) && still)
        }
      }
      // A skinned figure's textures (its face) may be disposed and
      // re-uploaded by their cache; they are not static sources. A
      // dynamic subtree's textures are protected the same way, including
      // an image a static mesh shares with one.
      if (textures && o.material && !o.isSkinnedMesh) {
        for (const m of [o.material].flat()) {
          if (!m) continue
          const found = new Set()
          for (const v of Object.values(m)) if (v?.isTexture) found.add(v)
          for (const u of Object.values(m.uniforms ?? {}))
            for (const t of [u?.value].flat()) if (t?.isTexture) found.add(t)
          for (const t of found) {
            if (dynamic) protectedImages.add(t.image)
            if (!imageUse.has(t.image)) imageUse.set(t.image, new Set())
            imageUse.get(t.image).add(t)
          }
        }
      }
    }
    for (const child of o.children ?? []) walk(child, dynamic)
  }
  walk(root, false)
  if (geometry) {
    const doneGeo = new Set()
    for (const o of meshes) {
      const g = o.geometry
      if (!g || doneGeo.has(g)) continue
      doneGeo.add(g)
      bytes += registerBuffers(g, bufferUse)
    }
  }
  if (textures) for (const [image, sharing] of imageUse) {
    if (protectedImages.has(image)) continue
    const list = [...sharing].filter(releasableImage)
    // A sharing texture that cannot be registered (already released, or
    // dynamic) may upload after the others: keep the image for it.
    if (!list.length || list.length !== sharing.size) continue
    bytes += imageBytes(image)
    let waiting = list.length
    for (const texture of list) {
      registered.add(texture)
      const {version} = texture
      texture.onUpdate = () => {
        texture.onUpdate = null
        if (texture.image !== image || texture.version !== version ||
            !texture.source.dataReady || texture.userData.dynamic ||
            image.isConnected) return
        if (--waiting > 0) return
        if (image.close) image.close()
        else if (image.getContext) image.width = image.height = 1
        else if (image.tagName === 'IMG')
          for (const t of list) t.source.data = {width: image.width, height: image.height}
        else image.data = null
      }
    }
  }
  return bytes
}

// A padded copy was made here (staticBatch) and nothing else holds it:
// its bytes go back at once (render/free.js). Any other array may be read
// by whoever made it, and is the collector's.
function discardArray() {
  if (this.version !== 0 || this.usage !== StaticDrawUsage || isKept(this)) return
  if (this.isInterleavedBuffer) sent.call(this)
  else this.array = null
}

function staticBatch(mesh, shared, pads) {
  if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.userData.dynamic ||
      mesh.customDepthMaterial || mesh.customDistanceMaterial || Array.isArray(mesh.material) ||
      mesh.material?.defines?.IN_MOTION) return
  const g = mesh.geometry
  if (!g.index || g.isInstancedBufferGeometry || Object.keys(g.morphAttributes).length) return
  const {position, normal, color, surface, uv, pigmentKey} = g.attributes
  if (!position) return
  let attributes
  if (mesh.material?.defines?.PIGMENT_TABLE && pigmentKey?.array instanceof Uint16Array) {
    attributes = [position, pigmentKey]
  } else {
    if (!color || !surface || !(normal?.array instanceof Int16Array)) return
    // Loose tree leaves rewrite position and normal despite default usage.
    if (g.index.usage !== StaticDrawUsage && !surface.isFloat16BufferAttribute) return
    attributes = [position, normal, color, surface]
  }
  if (uv) attributes.push(uv)
  if (attributes.some(a => a.usage !== StaticDrawUsage || a.version || a.isInterleavedBufferAttribute ||
      a.isInstancedBufferAttribute || shared.has(a) || Object.hasOwn(a, 'onUploadCallback') || isKept(a))) return
  // The renderer may request the sort centre after it has uploaded a mesh.
  ensureBounds(g)
  if (pads) {
    const done = new Map()
    pad(g, done, attributes)
    attributes = attributes.map(a => done.get(a))
  }
  for (const a of attributes) bufferOf(a).onUpload(discardArray)
  // The index was the one array every batch kept: some 35 MB of them
  // at the summit census, beside their GPU copies. A kept or rewritten
  // index (a bridge's view-chosen one) stays, as shed() leaves it.
  const index = g.index
  if (index.array && index.usage === StaticDrawUsage && !index.version &&
      !shared.has(index) && !isKept(index) &&
      !Object.hasOwn(index, 'onUploadCallback'))
    index.onUpload(discardArray)
  return true
}

// Register before the shadow bake, then separately for the new actor root.
// Each source stays alive until its own first upload, including hidden LODs.
// Editable atlases and meshes must set userData.dynamic or use DynamicDrawUsage,
// or keep their buffers (render/keep.js).
// The scene has one renderer. Context loss requires rebuilding it on reload.
// Returns the meshes whose vertex sources are now dropped on upload. With
// textures: false, atlases wait for a later call; with meshes: false, only
// the atlases are let go. Each is first cut to its share (render/budget.js).
export function release(ctx, root = ctx.scene, {textures = true, meshes: vertices = true} = {}) {
  if (textures) trim(ctx, root)
  const images = new Map(), meshes = [], seen = new Set(), shared = new Set()
  const dynamicMeshes = new WeakSet()
  // Every material texture slot and uniform (as releaseStatic reads
  // them), not just map: normal/roughness/emissive sheets kept their
  // CPU copies beside the GPU ones. A source shared by several
  // textures is let go only once every one has uploaded; a dynamic
  // subtree sharing it keeps it, whoever came first.
  function register(texture, key, dynamic) {
    if (!texture?.isTexture || texture.isRenderTargetTexture || texture.isDepthTexture) return
    const image = texture.image
    if (!image) return
    if (!images.has(image)) images.set(image,{sharing:new Set(),keep:false})
    const entry = images.get(image)
    entry.sharing.add(texture)
    // A sheet cut to its share is a canvas of the page's own, whatever it was.
    const atlas = ((texture.isCanvasTexture || ctx.sheets?.own.has(image)) && !image.isConnected) ||
      (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) ||
      // Where the model's loader decodes through an image element.
      (image.tagName === 'IMG' && !image.isConnected) ||
      (plates.has(key) && image.data instanceof Uint8Array)
    if (!atlas || dynamic || texture.onUpdate || texture.userData.dynamic ||
        registered.has(texture)) entry.keep = true
  }
  // As in releaseStatic, userData.dynamic covers the whole subtree.
  const walk = (o, dynamic) => {
    dynamic = dynamic || o.userData?.dynamic === true
    if (o.geometry) {
      meshes.push(o)
      if (dynamic) dynamicMeshes.add(o)
      for (const a of [...Object.values(o.geometry.attributes),
        ...(o.geometry.index ? [o.geometry.index] : [])]) {
        if (seen.has(a)) shared.add(a)
        seen.add(a)
      }
    }
    if (o.material && textures) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue
        for (const [key,v] of Object.entries(m))
          if (v?.isTexture) register(v, key, dynamic)
        for (const [key, u] of Object.entries(m.uniforms ?? {}))
          for (const t of [u?.value].flat()) register(t, key, dynamic)
      }
    }
    for (const child of o.children ?? []) walk(child, dynamic)
  }
  walk(root, false)
  for (const [image,entry] of images) {
    if (entry.keep) continue
    const list = [...entry.sharing]
    let waiting = list.length
    for (const texture of list) {
      registered.add(texture)
      const {version} = texture
      texture.onUpdate = () => {
        texture.onUpdate = null
        if (texture.image !== image || texture.version !== version ||
            !texture.source.dataReady || texture.userData.dynamic ||
            image.isConnected) return
        if (--waiting > 0) return
        if (image.close) image.close()
        else if (image.getContext) image.width = image.height = 1
        else if (image.tagName === 'IMG')
          for (const t of list) t.source.data = {width: image.width, height: image.height}
        else image.data = null
      }
    }
  }
  return vertices ? meshes.filter(mesh => !dynamicMeshes.has(mesh) &&
    staticBatch(mesh, shared, ctx.pads)) : []
}

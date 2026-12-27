import * as T from 'three'
import {releaseTexture} from '../render/release.js'
import {loadKTX2} from '../render/ktx2.js'

// Lazy loader for the baked Far From Home texture set (ffh-data.js, baked
// by scripts/suit-bake/ffh.py). Nothing downloads until the suit is first
// worn; until the textures land the shader falls back to the procedural
// suit design, so there is no blank or broken frame. Crowd actors share
// the player's uniform objects, so one load dresses everyone.
const loading = new Map()
// Decoded sets kept: the equipped suit and the last few previewed.
// A 2048 albedo + 1024 normal is ~28 MB on the card, and the
// customizer can walk all 35 methods (Dev variants included), which
// held every set for the session. Evicted sets dispose their
// textures and reload from the HTTP cache if worn again, through
// the same placeholder path as a first wear; the applied set and
// the equipped (pinned) set are never evicted. Pinning matters
// because browsing previews applies each hovered suit in turn:
// protecting only the applied set let five hovers evict the suit
// actually equipped, so leaving without equipping (or previewing
// another character in it) restored the procedural fallback until
// its atlas reloaded, with no placeholder over the game. The pin
// counts inside KEEP, so the bound is unchanged.
const KEEP = 4
let applied = null, pinned = null
function evict() {
  const ready = [...loading].filter(([,e]) => e.result)
  while (ready.length > KEEP) {
    const at = ready.findIndex(([method]) => method !== applied && method !== pinned)
    if (at < 0) return
    const [method,entry] = ready.splice(at,1)[0]
    loading.delete(method)
    entry.result.map.dispose(); entry.result.norm.dispose()
  }
}
// The equipped suit's method, or null when a jacket/procedural suit
// is equipped: its decoded set stays cached however many suits are
// previewed over it. Moving the pin frees the old set at once.
export function pinFfh(method) {
  pinned = method ?? null
  evict()
}
const dataLoaders = { ffh: () => import('./ffh-data.js') }
const methodIndex = {ffh:0, a:1, b:2, c:3, d:4, e:5, f:6, g:7, h:8, i:9, j:10, k:11, l:12, m:13, n:14, o:15, p:16, q:17, homecoming:18, across:19, iron:20, classic:21, symbiote:22, ffhv2:23, homecomingv2:24, classicv2:25, acrossv2:26, ironv2:27, symbiotev2:28, ffhv3:29, homecomingv3:30, ironv3:31, classicv3:32, integrated:33, acrossv3:34, symbiotev3:35}

export function ffhPlaceholder() {
  const tex = new T.DataTexture(new Uint8Array([128, 128, 255, 160]), 1, 1)
  tex.needsUpdate = true
  return tex
}

function decode(base64, srgb) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const tex = new T.Texture(img)
      tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
      tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping
      tex.anisotropy = 8
      tex.needsUpdate = true
      // The decoded picture drops once uploaded; a cached set
      // re-applies from the card, an evicted set loads afresh.
      releaseTexture(tex)
      resolve(tex)
    }
    img.onerror = reject
    img.src = 'data:image/webp;base64,' + base64
  })
}

async function decodeUrl(url, srgb) {
  // KTX2 UASTC first (1 byte/texel on the card); WebP fallback where
  // no compressed format is supported or the file is missing.
  const ktx = await loadKTX2(url.replace(/\.webp$/, '.ktx2'),
    {srgb, anisotropy: 8}).catch(() => null)
  if (ktx) { ktx.wrapS = ktx.wrapT = T.ClampToEdgeWrapping; return ktx }
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const tex = new T.Texture(img)
      tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
      tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping
      tex.anisotropy = 8
      tex.needsUpdate = true
      // The decoded picture drops once uploaded; a cached set
      // re-applies from the card, an evicted set loads afresh.
      releaseTexture(tex)
      resolve(tex)
    }
    img.onerror = reject
    img.src = url
  })
}

// Load a method's baked textures onto these uniforms. Returns
// {cached, ready}: cached when the textures were already decoded and
// are applied at once (no placeholder needed in the customizer), and
// ready resolving true once they are on, false if they could not load
// (the procedural fallback then stays). Until an uncached set lands
// ffhReady is 0, so the previous suit's atlas is never sampled under
// the new method; a cached set re-applies synchronously when the
// player comes back to it. Hover preview and equip wear through this
// same loader and the same size choice below -- there is no
// preview-only lower LOD; anisotropy 8 keeps the atlas webbing sharp
// at the customizer's close framing and at grazing angles on limbs.
export function loadFfh(uniforms, method = 'ffh') {
  uniforms.ffhMethod.value = methodIndex[method] ?? 0
  // A and E are shader-drawn: nothing to fetch, ready at once.
  if (method === 'a' || method === 'e') {
    uniforms.ffhReady.value = 1
    return {cached:true, ready:Promise.resolve(true)}
  }
  const apply = ({map, norm}) => {
    if ((methodIndex[method] ?? 0) !== uniforms.ffhMethod.value) return
    uniforms.ffhMap.value = map
    uniforms.ffhNorm.value = norm
    uniforms.ffhReady.value = 1
    applied = method
    // Refresh recency: Map order is the eviction order.
    const entry = loading.get(method)
    if (entry) { loading.delete(method); loading.set(method,entry) }
    evict()
  }
  let entry = loading.get(method)
  if (entry?.result) {
    apply(entry.result)
    return {cached:true, ready:Promise.resolve(true)}
  }
  uniforms.ffhReady.value = 0
  if (!entry) {
    entry = {result:null, promise:null}
    entry.promise = (async () => {
      const small = navigator.connection?.saveData || innerWidth < 900
      const detail = ['homecoming','across','iron','classic','symbiote',
        'ffhv2','homecomingv2','classicv2','acrossv2','ironv2','symbiotev2','ffhv3','homecomingv3','ironv3','classicv3','integrated','acrossv3','symbiotev3'].includes(method)
      const size = small ? '512' : detail ? '2048' : '1024'
      let map, norm
      if (method === 'ffh') {
        const {FFH_DATA} = await dataLoaders.ffh()
        ;[map, norm] = await Promise.all([
          decode(FFH_DATA['albedo' + size], true),
          decode(FFH_DATA['normal' + size], false),
        ])
      } else {
        ;[map, norm] = await Promise.all([
          decodeUrl(`suit/ffh-${method}-albedo${size}.webp`, true),
          decodeUrl(`suit/ffh-${method}-normal${detail && !small ? '1024' : size}.webp`, false),
        ])
      }
      entry.result = {map, norm}
      evict()
      return true
    })().catch(() => { loading.delete(method); return false })
    loading.set(method, entry)
  }
  return {cached:false,
    ready:entry.promise.then(ok => { if (ok && entry.result) apply(entry.result); return ok })}
}

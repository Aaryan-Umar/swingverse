import * as T from 'three'

// Lazy loader for the baked Far From Home texture set (ffh-data.js, baked
// by scripts/suit-bake/ffh.py). Nothing downloads until the suit is first
// worn; until the textures land the shader falls back to the procedural
// suit design, so there is no blank or broken frame. Crowd actors share
// the player's uniform objects, so one load dresses everyone.
let loading = null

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
      tex.anisotropy = 4
      tex.needsUpdate = true
      resolve(tex)
    }
    img.onerror = reject
    img.src = 'data:image/webp;base64,' + base64
  })
}

export function loadFfh(uniforms) {
  if (uniforms.ffhReady.value > 0) return Promise.resolve(true)
  loading ??= import('./ffh-data.js').then(async ({FFH_DATA}) => {
    const small = navigator.connection?.saveData || innerWidth < 900
    const size = small ? '512' : '1024'
    const [map, norm] = await Promise.all([
      decode(FFH_DATA['albedo' + size], true),
      decode(FFH_DATA['normal' + size], false),
    ])
    uniforms.ffhMap.value = map
    uniforms.ffhNorm.value = norm
    uniforms.ffhReady.value = 1
    return true
  }).catch(() => { loading = null; return false })
  return loading
}

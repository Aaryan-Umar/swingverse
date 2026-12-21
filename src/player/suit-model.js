import * as T from 'three'
import {MeshoptDecoder} from 'meshoptimizer/decoder'

// The model suit: Nathan's supplied rigged suit, re-skinned onto the
// game skeleton at build time (scripts/suit/build-suit.mjs) and shipped
// as a lazy chunk (suit-model-data.js). It replaces the tailored figure
// while worn; the procedural suit spec in wardrobe.js remains the
// crowd/remote fallback. Lighting follows layers.js: the same sun,
// night and studio uniforms, so the customizer preview and the city
// agree. Lenses narrow with the same blink the mask uses.
const pending = new Map()

function decode(text) {
  const bin = atob(text.replace(/\s/g, ''))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

async function build(id) {
  const data = id === 'miles'
    ? (await import('./suit-miles-data.js')).suitMilesData
    : (await import('./suit-model-data.js')).suitModelData
  await MeshoptDecoder.ready
  const verts = new Uint8Array(data.vertCount * data.stride)
  MeshoptDecoder.decodeVertexBuffer(verts, data.vertCount, data.stride,
    decode(data.verts))
  const indexBytes = new Uint8Array(data.indexCount * 2)
  MeshoptDecoder.decodeIndexBuffer(indexBytes, data.indexCount, 2,
    decode(data.index))
  const index = new Uint16Array(indexBytes.buffer)
  const view = new DataView(verts.buffer)
  const position = new Float32Array(data.vertCount * 3)
  const normal = new Float32Array(data.vertCount * 3)
  const uv = new Float32Array(data.vertCount * 2)
  const skinIndex = new Uint16Array(data.vertCount * 4)
  const skinWeight = new Float32Array(data.vertCount * 4)
  const metal = new Float32Array(data.vertCount)
  for (let i = 0; i < data.vertCount; i++) {
    const o = i * data.stride
    for (let a = 0; a < 3; a++) {
      const q = (view.getInt16(o + a * 2, true) + 32768) / 65535
      position[i * 3 + a] = data.min[a] + q * (data.max[a] - data.min[a])
      normal[i * 3 + a] = view.getInt8(o + 6 + a) / 127
    }
    uv[i * 2] = view.getUint16(o + 9, true) / 65535
    uv[i * 2 + 1] = view.getUint16(o + 11, true) / 65535
    for (let k = 0; k < 4; k++) {
      skinIndex[i * 4 + k] = verts[o + 13 + k]
      skinWeight[i * 4 + k] = verts[o + 17 + k] / 255
    }
    metal[i] = verts[o + 21] / 255
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geometry.setAttribute('skinIndex', new T.BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new T.BufferAttribute(skinWeight, 4))
  geometry.setAttribute('metal', new T.BufferAttribute(metal, 1))
  geometry.setIndex(new T.BufferAttribute(index, 1))
  geometry.boundingSphere = new T.Sphere(new T.Vector3(0, .9, 0), 1.4)
  const texture = src => {
    const tex = new T.Texture()
    const image = new Image()
    image.onload = () => { tex.image = image; tex.needsUpdate = true }
    image.src = src
    tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping
    tex.anisotropy = 4
    return tex
  }
  return {geometry, base: texture(data.base), normal: texture(data.normal),
    eyeCentre: new T.Vector3(...data.eyeCentre), bones: data.bones}
}

const vertex = /* glsl */`
uniform vec4 look;
uniform vec3 eyeCentre;
attribute float metal;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vMetal;
varying vec3 vBind;
#include <skinning_pars_vertex>
void main(){
  vUv = uv;
  vMetal = metal;
  vBind = position;
  vec3 transformed = position;
  vec3 objectNormal = normal;
  // Expressive lenses: the lens area narrows with the blink, as the
  // painted mask's lenses do (layers.js).
  float blink = clamp(look.z, 0., 1.);
  float narrow = clamp(.45 * look.w, 0., 1.);
  vec3 toEye = position - eyeCentre;
  float lens = smoothstep(.075, .035, length(toEye * vec3(1., 1.4, .6)))
    * smoothstep(-.02, .03, toEye.z);
  transformed.y = mix(transformed.y,
    eyeCentre.y + toEye.y * (1. - .82 * blink - .3 * narrow), lens);
  transformed.x += look.x * .004 * lens;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 world = modelMatrix * vec4(transformed, 1.);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragment = /* glsl */`
uniform sampler2D baseMap;
uniform sampler2D normalMap;
uniform vec3 sun;
uniform float night;
uniform float lit;
uniform float studio;
uniform vec2 damp;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vMetal;
varying vec3 vBind;
float sat(float x){ return clamp(x, 0., 1.); }
vec3 perturb(vec3 N, vec3 V, vec2 uv, vec3 mapN){
  vec3 q0 = dFdx(-V), q1 = dFdy(-V);
  vec2 st0 = dFdx(uv), st1 = dFdy(uv);
  vec3 S = normalize(q0 * st1.t - q1 * st0.t);
  vec3 T = -normalize(cross(N, S));
  return normalize(mat3(S, T, N) * mapN);
}
void main(){
  vec4 albedo = texture2D(baseMap, vUv);
  vec3 dye = pow(albedo.rgb, vec3(2.2));
  vec4 nTex = texture2D(normalMap, vUv);
  float rough = clamp(nTex.a, .05, 1.);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormal);
  if(dot(V, N) < 0.) N = -N;
  vec3 mapN = nTex.rgb * 2. - 1.;
  mapN.z = sqrt(max(0., 1. - dot(mapN.xy, mapN.xy)));
  N = perturb(N, V, vUv, normalize(mapN));
  // The customizer's studio key, as in layers.js.
  vec3 sunDir = mix(sun,
    normalize(vec3(V.x, .85, V.z) + vec3(-V.z, 0., V.x) * .55), studio);
  float nightAmt = night * (1. - studio);
  float litAmt = mix(lit, 1.25, studio);
  float diffuse = sat(dot(sunDir, N));
  float wrap = sat((dot(sunDir, N) + .35) / 1.35);
  float sky = sat(N.y * .5 + .5);
  // Wet cloth darkens and shines (wet.js damp uniform).
  float wet = damp.y * (1. - studio);
  dye *= 1. - .28 * wet;
  rough = mix(rough, .18, wet * .7);
  vec3 ambient = dye * mix(vec3(.30, .34, .46), vec3(.10, .13, .24), nightAmt)
    * (.45 + .55 * sky);
  vec3 key = dye * vec3(1.05, .82, .62) * diffuse * 1.15
    * litAmt * (1. - nightAmt * .85);
  vec3 fill = dye * vec3(.36, .42, .58) * wrap * .35 * (1. - nightAmt * .6);
  // Specular: GGX-ish lobe, tinted by the dye on metal panels.
  vec3 H = normalize(sunDir + V);
  float ndh = sat(dot(N, H));
  float alpha = rough * rough;
  float ggx = alpha * alpha / max(1e-4,
    pow(ndh * ndh * (alpha * alpha - 1.) + 1., 2.));
  vec3 f0 = mix(vec3(.04), dye, vMetal);
  vec3 spec = f0 * ggx * diffuse * litAmt * (1. - nightAmt * .8) * 2.2;
  float fresnel = pow(1. - sat(dot(N, V)), 3.);
  vec3 rim = mix(vec3(.30, .42, .66), vec3(.16, .22, .44), nightAmt)
    * fresnel * (.25 + .75 * wrap) * (1. - rough * .6);
  vec3 c = ambient + key + fill + spec + rim;
  c *= 1. + .30 * studio;
  c = pow(c, vec3(1. / 2.2));
  gl_FragColor = vec4(c, 1.);
}
`

// One decoded geometry/texture set, shared by every person who wears
// the suit; each wearer gets a material bound to their own uniforms.
export function loadSuitModel(id = 'nowayhome') {
  if (!pending.has(id))
    pending.set(id, build(id).catch(error => {
      pending.delete(id); throw error
    }))
  return pending.get(id)
}

export function suitModelMesh(built, actor, uniforms) {
  const material = new T.ShaderMaterial({
    name: 'Model suit',
    uniforms: {
      baseMap: {value: built.base},
      normalMap: {value: built.normal},
      eyeCentre: {value: built.eyeCentre},
      sun: uniforms.sun, night: uniforms.night, lit: uniforms.lit,
      studio: uniforms.studio, look: uniforms.look, damp: uniforms.damp,
    },
    vertexShader: vertex,
    fragmentShader: fragment,
  })
  // Skin indices were baked in the archived rig's joint order; remap
  // if this actor's skeleton orders its bones differently.
  let geometry = built.geometry
  const order = actor.skeleton.bones.map(b => b.name)
  if (order.some((name, i) => name !== built.bones[i])) {
    geometry = geometry.clone()
    const remap = built.bones.map(name => Math.max(0, order.indexOf(name)))
    const skin = geometry.getAttribute('skinIndex')
    for (let i = 0; i < skin.count * 4; i++)
      skin.array[i] = remap[skin.array[i]]
    skin.needsUpdate = true
  }
  const mesh = new T.SkinnedMesh(geometry, material)
  mesh.name = 'Model suit'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.bind(actor.skeleton, new T.Matrix4())
  return mesh
}

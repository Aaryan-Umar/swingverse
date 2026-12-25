import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'

// One shared KTX2Loader for every shipped texture (scripts/ktx2.mjs
// encodes them UASTC at source resolution). The Basis transcoder is
// served from ktx2/ beside the page (vite.config.js copies it from
// three's examples; worker/files.js serves it). Support is probed on a
// throwaway WebGL2 context so textures can load before the real
// renderer exists (the paintings do); the context is released at once.
// No compressed-format support, or any load failure, and callers fall
// back to the original WebP — same picture, more GPU memory.
let loader=null,supported=null
export function ktx2Loader(){
  if(loader)return loader
  if(typeof document==='undefined')return null
  try{
    const canvas=document.createElement('canvas')
    const gl=canvas.getContext('webgl2')
    if(!gl){supported=false;return null}
    const has=name=>!!gl.getExtension(name)
    // Even with no compressed format the transcoder falls back to
    // RGBA32, so KTX2-only assets (paintings, GLB images) still load.
    supported=true
    if(supported){
      loader=new KTX2Loader()
      loader.setTranscoderPath(new URL('ktx2/',document.baseURI).href)
      loader.detectSupport({extensions:{
        has,get:name=>gl.getExtension(name)}})
      loader.setWorkerLimit(2)
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }catch{supported=false;loader=null}
  return loader
}
export const ktx2Supported=()=>!!ktx2Loader()

// Load a .ktx2 URL as a texture; resolves null when unsupported/failed
// so the caller can use its WebP fallback.
export function loadKTX2(url,{srgb=false,repeat=false,anisotropy=4}={}){
  const l=ktx2Loader()
  if(!l)return Promise.resolve(null)
  return new Promise(resolve=>{
    l.load(url,tex=>{
      tex.colorSpace=srgb?'srgb':''
      if(repeat)tex.wrapS=tex.wrapT=1000 // RepeatWrapping
      tex.anisotropy=anisotropy
      resolve(tex)
    },undefined,()=>resolve(null))
  })
}
// Parse KTX2 bytes already in hand (scene pack paintings, SUBWAY_TEX).
export function parseKTX2(bytes,{srgb=false,repeat=false,anisotropy=4}={}){
  const l=ktx2Loader()
  if(!l)return Promise.resolve(null)
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  return new Promise(resolve=>{
    l.parse(buffer,tex=>{
      tex.colorSpace=srgb?'srgb':''
      if(repeat)tex.wrapS=tex.wrapT=1000
      tex.anisotropy=anisotropy
      resolve(tex)
    },()=>resolve(null))
  })
}
// Adopt a transcoded texture's payload into a placeholder Texture that
// materials already reference (PBR maps, scene paintings): same object,
// compressed upload. Returns false when KTX2 is unavailable/failed.
const families=new WeakMap()
// Clone a placeholder that adoptKTX2 will fill: the clone is updated
// with the compressed payload too (a plain clone would keep the empty
// source and fail upload).
export function cloneAdopted(base){
  const clone=base.clone()
  if(base.isCompressedTexture){
    clone.isCompressedTexture=true;clone.mipmaps=base.mipmaps
    clone.format=base.format;clone.type=base.type;clone.generateMipmaps=false
  }else{
    if(!families.has(base))families.set(base,new Set())
    families.get(base).add(clone)
  }
  return clone
}
export async function adoptKTX2(target,urlOrBytes,opts={}){
  const tex=typeof urlOrBytes==='string'
    ?await loadKTX2(urlOrBytes,opts):await parseKTX2(urlOrBytes,opts)
  if(!tex)return false
  for(const t of [target,...(families.get(target)??[])]){
    t.isCompressedTexture=true
    t.mipmaps=tex.mipmaps
    t.image=tex.image
    t.source=tex.source
    t.format=tex.format
    t.type=tex.type
    t.generateMipmaps=false
    t.minFilter=tex.minFilter
    t.magFilter=tex.magFilter
    t.colorSpace=tex.colorSpace
    t.needsUpdate=true
  }
  families.delete(target)
  return true
}
// Hand the loader to a GLTFLoader so KHR_texture_basisu images transcode.
export function withKTX2(gltfLoader){
  const l=ktx2Loader()
  if(l)gltfLoader.setKTX2Loader(l)
  return gltfLoader
}

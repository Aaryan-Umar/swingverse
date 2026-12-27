import {Texture,NoColorSpace,MeshBasicMaterial,Mesh,Points,BoxGeometry,InstancedMesh,InstancedBufferAttribute,Scene,PerspectiveCamera} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {loadPack,wantedParts} from './delivery.js'
import {perf,idle,SLICE_MS,warmPrograms,warmTextures} from './perf.js'
import {capped,sized} from './render/budget.js'
import {adoptKTX2} from './render/ktx2.js'

// Base64 to bytes without freezing a frame. A lazy chunk that carries its
// models as base64 (the subway's is ~2.5 MB of it) decoded in one
// synchronous atob+charCodeAt run blocks the main thread for the whole
// string — measured ~80 ms for 2 MB in Node, more on a phone, and four
// models decoded back to back multiply it. This decodes in slices through
// the idle queue (perf.js), yielding between them; small strings take the
// direct path. Accepts one string or the array of lines a generated chunk
// exports. The result is the same bytes either way.
export function bytesFromBase64(b64,key){
  const text=Array.isArray(b64)?b64.join(''):b64
  const decode=(from,to,bytes)=>{
    const bin=atob(text.slice(from,to))
    for(let i=0;i<bin.length;i++)bytes[from/4*3+i]=bin.charCodeAt(i)
  }
  // Whole 4-char groups only, so each slice decodes independently; the
  // final group may carry padding and is decoded with the last slice.
  const groups=Math.floor(text.length/4),bytes=new Uint8Array(groups*3)
  if(text.length<1<<18){
    const bin=atob(text),out=new Uint8Array(bin.length)
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
    return Promise.resolve(out)
  }
  let group=0
  const slice=()=>{
    const until=performance.now()+SLICE_MS
    while(group<groups-1&&performance.now()<until){
      const next=Math.min(groups-1,group+(1<<15))
      decode(group*4,next*4,bytes)
      group=next
    }
    if(group<groups-1)return slice
    const bin=atob(text.slice(group*4)),at=group*3
    const out=new Uint8Array(at+bin.length)
    out.set(bytes.subarray(0,at))
    for(let i=0;i<bin.length;i++)out[at+i]=bin.charCodeAt(i)
    return out
  }
  return idle.enqueue(key??`b64:${text.length}:${text.slice(0,16)}:${text.slice(-16)}`,slice)
}

// At most `limit` of these at once. Decoding every painting at once lets
// the browser's image decoders and the model parse fight for the same
// cores, and the memory of every decoded bitmap lands at the same moment;
// a few at a time is as fast and peaks lower.
async function staggered(jobs,limit=3){
  const out=new Array(jobs.length)
  let at=0
  await Promise.all(Array.from({length:Math.min(limit,jobs.length)},async()=>{
    while(at<jobs.length){const i=at++;out[i]=await jobs[i]()}
  }))
  return out
}

async function painting(name,bytes,map=new Texture(),share=1,format='webp'){
  if(format==='ktx2'){
    // Same resolution, 1 byte/texel on the card; the sheet share
    // resize no longer applies (compressed is already smaller).
    if(await adoptKTX2(map,bytes,{anisotropy:4})){
      map.name=name; map.flipY=false; map.colorSpace=NoColorSpace
      return map
    }
    throw new Error('KTX2 painting failed to transcode: '+name)
  }
  // ImageBitmap applies the UV flip at decode time. Sample the painting's
  // display RGB and straight alpha directly in the scene shaders.
  let image=await createImageBitmap(new Blob([bytes],{type:'image/webp'}),{
    imageOrientation:'flipY',colorSpaceConversion:'none',premultiplyAlpha:'none'
  })
  // A painting sent at a share of its size (render/budget.js) is resized
  // from the decoded one, whose size is not known before.
  const [resizeWidth,resizeHeight]=sized(image.width,image.height,share)
  if(resizeWidth<image.width||resizeHeight<image.height){
    const full=image
    image=await createImageBitmap(full,{resizeWidth,resizeHeight,resizeQuality:'high',
      colorSpaceConversion:'none',premultiplyAlpha:'none'})
    full.close()
  }
  map.image=image
  map.name=name
  map.flipY=false
  map.colorSpace=NoColorSpace
  map.needsUpdate=true
  return map
}

// Supply the internal glTF buffer directly to Three's dependency cache.
async function model(descriptor,block,low,sheets){
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(parser=>({
    name:'scene-buffer',
    beforeRoot(){
      parser.cache.add('buffer:0',Promise.resolve(block))
      // Resize only the scan during decode. Leave the sky and art at full detail.
      if(low)parser.textureLoader.setOptions?.({
        premultiplyAlpha:'none',resizeWidth:1024,resizeHeight:1024,resizeQuality:'high'
      })
    }
  }))
  const asset=await loader.parseAsync(descriptor,'')
  // The parser holds the pack's block, and all it read from it, for as long
  // as it is held. Nothing asks it again once the scene is made.
  asset.parser=null
  // A loader that decodes through an image element takes no options, and
  // handed the light tier the scan at full size, four times the texels:
  // there it is resized after the decode.
  if(low)asset.scene.traverse(o=>{
    for(const m of [o.material??[]].flat())capped(sheets,m.map,1024)
  })
  return asset
}

// A person other than Rook: a pack of their own, with no paintings.
// preloadPerson fetches and parses one at idle time, before they are
// chosen, so switching character does not decode a model (and then upload
// and compile it on first draw) inside the frame that asked. The preload
// is consumed by the first person() call for that id; a later call loads
// afresh, as before, so no scene is ever handed out twice.
const preloaded=new Map()
async function fetchPerson(id,progress){
  const parts=__PEOPLE__[id]
  if(!parts)throw new Error('Unknown person')
  const file=await loadPack(parts,progress)
  const size=new DataView(file).getUint32(0,true)
  const {descriptor}=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  return model(descriptor,file.slice(4+size),false)
}
export function preloadPerson(id){
  if(preloaded.has(id))return preloaded.get(id)
  const held=idle.enqueue(`person:${id}`,()=>fetchPerson(id,()=>{}))
  preloaded.set(id,held)
  held.catch(()=>preloaded.delete(id))
  return held
}
export async function person(id,progress=()=>{}){
  const held=preloaded.get(id)
  if(held){
    preloaded.delete(id)
    // Needed now: if the preload is still queued behind other idle work,
    // it jumps to the front of the queue (perf.js).
    idle.enqueue(`person:${id}`,()=>held,true)
    return held
  }
  return fetchPerson(id,progress)
}

// sheets: the painted sheets' shares on this page (render/budget.js).
export async function load(progress=()=>{},low=false,targets={},sheets=null){
  // A painting this city never draws (a null target) is not fetched
  // either: its block is tagged for it at build time
  // (scripts/scene-parts.mjs), and its place in the pack stays empty.
  const file=await loadPack(wantedParts(__SCENE_PARTS__,targets),progress)
  const fetched=perf.span('scene download')
  const size=new DataView(file).getUint32(0,true)
  const {paintings,descriptor}=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  let offset=4+size,finished=0
  // A painting whose target is null is one this city never draws: its bytes
  // are passed over, not decoded.
  const wanted=paintings.filter(([name])=>targets[name]!==null).length
  const jobs=paintings.flatMap(([name,length,format])=>{
    const bytes=new Uint8Array(file,offset,length)
    offset+=length
    if(targets[name]===null)return []
    return [()=>painting(name,bytes,targets[name],sheets?.share(name),format).then(map=>{
      progress(.71+.15*++finished/wanted)
      return map
    })]
  })

  const [asset,others]=await Promise.all([
    model(descriptor,file.slice(offset),low,sheets),staggered(jobs,low?2:3)])
  const [sky,...rest]=others
  const art=Object.fromEntries(rest.map(map=>[map.name,map]))
  progress(1)
  perf.span('scene decode',fetched)
  return {asset,sky,art}
}

// Upload a root's geometry buffers a slice at a time, before it is drawn:
// a mesh first drawn mid-swing sends its buffers to the card inside that
// frame. Each geometry goes up through a stand-in instanced mesh of no
// copies with a probe material, as the streamed city's trickle does
// (render/trickle.js), so nothing is drawn and no program of the real
// materials is needed. Pair with warmFirstSight (perf.js) for textures
// and programs. Resolves to how many geometries were sent.
export function warmGeometry(renderer,root,key){
  if(!renderer?.render||!root?.traverse)return Promise.resolve(0)
  const geometries=new Set()
  root.traverse(object=>{
    if((object.isMesh||object.isLine||object.isPoints)&&object.geometry)
      geometries.add(object.geometry)
  })
  const list=[...geometries]
  const probe=new MeshBasicMaterial({colorWrite:false,depthWrite:false,depthTest:false})
  const matrix=new InstancedBufferAttribute(new Float32Array(16),16)
  const pass=new Scene(),eye=new PerspectiveCamera()
  pass.matrixWorldAutoUpdate=false
  let at=0,spare=null
  const slice=()=>{
    const until=performance.now()+SLICE_MS
    while(at<list.length&&performance.now()<until){
      const stand=new InstancedMesh(list[at++],probe,0)
      stand.instanceMatrix=matrix
      stand.frustumCulled=false
      spare??=stand
      pass.add(stand)
    }
    if(pass.children.length){
      const active=renderer.getRenderTarget?.(),sort=renderer.sortObjects,
        clear=renderer.autoClear
      try{
        renderer.setRenderTarget?.(null)
        renderer.sortObjects=renderer.autoClear=false
        renderer.render(pass,eye)
      }finally{
        renderer.sortObjects=sort
        renderer.autoClear=clear
        renderer.setRenderTarget?.(active)
        pass.clear()
      }
    }
    if(at<list.length)return slice
    spare?.dispose()
    probe.dispose()
    return list.length
  }
  return idle.enqueue(key??`warm-geometry:${root.uuid??list.length}`,slice)
}

// Everything first sight of a lazy group would otherwise pay inside one
// frame, paid ahead in idle slices: its programs compiled, its textures
// uploaded, its geometry buffers sent. The group may be invisible or not
// yet in the scene — that is the point — so programs are warmed through
// a probe scene holding one tiny mesh per unique material (instanced or
// points where the real object is, so the program key matches), compiled
// against the page scene's lights (targetScene); compileAsync alone
// only traverses visible objects. This is the subway's warmGroup,
// shared: interiors warm a room on approach and their sourced slices
// before showing them. Call once per key (a second call only repeats
// the traverse and queueing; uploads are version-gated); never
// rejects — a failed warm leaves first sight exactly
// as it was. Resolves to the counts warmed, or false with no renderer.
export async function warmGroup(renderer,root,camera,targetScene=null,key){
  if(!renderer||!root?.traverse||!camera)return false
  const seen=new Map()
  root.traverse(object=>{
    if(!object.isMesh&&!object.isPoints)return
    const kind=object.isPoints?'p':object.isInstancedMesh?'i':'m'
    for(const material of [object.material??[]].flat())
      if(material)seen.set(material.uuid+':'+kind,[material,kind])
  })
  const probe=new Scene(),box=new BoxGeometry(.01,.01,.01)
  for(const [material,kind] of seen.values())
    probe.add(kind==='p'?new Points(box,material)
      :kind==='i'?new InstancedMesh(box,material,1)
      :new Mesh(box,material))
  try{
    await warmPrograms(renderer,probe,camera,targetScene)
    const textures=await warmTextures(renderer,root,key?key+':tex':undefined)
    const geometries=await warmGeometry(renderer,root,key?key+':geo':undefined)
    return {materials:seen.size,textures,geometries}
  }catch{return false}
  finally{box.dispose()}
}

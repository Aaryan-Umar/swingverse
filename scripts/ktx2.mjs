// KTX2 UASTC pipeline: convert every shipped raster image to KTX2 at the
// same resolution, so the GPU holds 1 byte/texel (BC7/ASTC/ETC2 after
// transcode) instead of 4-byte RGBA. Sources stay in the repo as the
// fallback for devices with no compressed-texture support.
//
//   node scripts/ktx2.mjs [--force] [--only suit|pbr|paintings|glb|subwaytex]
//
// Outputs:
//   src/player/suit-data/*.ktx2          beside each suit .webp
//   art/textures/**/*.ktx2               beside each referenced PBR .webp
//   art/*.ktx2                           the three paintings (pack.mjs)
//   src/expansion/*-assets.js            GLB images -> KHR_texture_basisu,
//                                        SUBWAY_TEX webp -> ktx2 base64
// Encoder: ktx2-encoder (Basis Universal UASTC, effort 1, Zstd
// supercompression, mipmaps generated). Normal maps use the encoder's
// normal-map preset and linear transfer; colour maps are perceptual/sRGB.
// Work is pooled across worker threads; existing outputs newer than
// their source are skipped unless --force.
import {existsSync,readdirSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {availableParallelism} from 'node:os'

const QUALITY=1
async function encodeOne({src,normal,srgb,flip=true,b64=false}){
  const {encodeToKTX2}=await import('ktx2-encoder')
  const sharp=(await import('sharp')).default
  const imageDecoder=async b=>{
    const {data,info}=await sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    return {data:new Uint8Array(data),width:info.width,height:info.height}
  }
  const bytes=b64?Buffer.from(src,'base64'):readFileSync(src)
  const meta=await sharp(bytes).metadata()
  const log=console.log;console.log=()=>{}
  const out=await encodeToKTX2(new Uint8Array(bytes),{
    isUASTC:true,generateMipmap:true,needSupercompression:true,isYFlip:flip,
    uastcLDRQualityLevel:QUALITY,
    isNormalMap:!!normal,isPerceptual:!!srgb,isSetKTX2SRGBTransferFunc:!!srgb,
    imageDecoder}).finally(()=>{console.log=log})
  return {out:Buffer.from(out),width:meta.width,height:meta.height,srcBytes:bytes.length}
}

if(!isMainThread){
  parentPort.on('message',async job=>{
    try{
      const r=await encodeOne(job)
      parentPort.postMessage({id:job.id,ok:true,out:r.out.toString('base64'),
        width:r.width,height:r.height,srcBytes:r.srcBytes})
    }catch(e){parentPort.postMessage({id:job.id,ok:false,error:String(e?.message||e)})}
  })
}else{
  const args=process.argv.slice(2)
  const force=args.includes('--force')
  const only=args.includes('--only')?args[args.indexOf('--only')+1]:null
  const want=name=>!only||only===name

  // ---- job pool ------------------------------------------------------
  const jobs=[] // {src,normal,srgb,dest|null,tag}
  const results=new Map()
  async function runPool(){
    const pending=jobs.filter(j=>force||!j.dest||!existsSync(j.dest)||
      statSync(j.dest).mtimeMs<statSync(j.src).mtimeMs)
    const skipped=jobs.length-pending.length
    if(skipped)console.log(`ktx2: ${skipped} up to date, ${pending.length} to encode`)
    if(!pending.length)return
    const lanes=Math.min(availableParallelism(),6,pending.length)
    let at=0,done=0
    await Promise.all(Array.from({length:lanes},()=>new Promise((resolve,reject)=>{
      const w=new Worker(new URL(import.meta.url))
      const next=()=>{
        if(at>=pending.length){w.terminate();resolve();return}
        const job=pending[at++]
        w.postMessage({id:job.tag,src:job.src,normal:job.normal,srgb:job.srgb})
      }
      w.on('message',m=>{
        if(!m.ok)return reject(new Error(m.id+': '+m.error))
        const job=pending.find(j=>j.tag===m.id)
        const out=Buffer.from(m.out,'base64')
        if(job.dest)writeFileSync(job.dest,out)
        results.set(job.tag,{...m,out})
        console.log(`ktx2 ${++done}/${pending.length} ${job.tag} ${m.width}x${m.height} `+
          `${Math.round(m.srcBytes/1024)}KiB -> ${Math.round(out.length/1024)}KiB`)
        next()
      })
      w.on('error',reject)
      next()
    })))
  }
  const census=(label,list)=>{
    let px=0,src=0,out=0
    for(const r of list){px+=r.width*r.height;src+=r.srcBytes;out+=r.out.length}
    console.log(`${label}: ${list.length} images, file ${(src/1048576).toFixed(1)}MB -> `+
      `${(out/1048576).toFixed(1)}MB, GPU RGBA+mip ${(px*16/3/1048576).toFixed(1)}MB -> `+
      `UASTC+mip ${(px*4/3/1048576).toFixed(1)}MB`)
  }

  // ---- suit textures -------------------------------------------------
  if(want('suit')){
    const dir='src/player/suit-data'
    for(const f of readdirSync(dir).filter(f=>f.endsWith('.webp')).sort())
      jobs.push({src:join(dir,f),dest:join(dir,f.replace(/\.webp$/,'.ktx2')),
        normal:f.includes('normal'),srgb:f.includes('albedo'),tag:'suit/'+f})
  }
  // ---- PBR sets referenced by interiors/landmarks --------------------
  if(want('pbr')){
    const refs=new Set()
    for(const f of ['src/expansion/interiors.js','src/expansion/landmarks.js'])
      for(const m of readFileSync(f,'utf8').matchAll(/art\/textures\/[\w/-]+\.(?:webp|ktx2)/g))refs.add(m[0].replace(/\.ktx2$/,'.webp'))
    for(const f of [...refs].sort())
      jobs.push({src:f,dest:f.replace(/\.webp$/,'.ktx2'),
        normal:f.endsWith('normal.webp'),srgb:f.endsWith('color.webp'),tag:'pbr/'+f})
  }
  // ---- paintings -----------------------------------------------------
  if(want('paintings'))
    for(const f of ['art/sundown.webp','art/east.webp','art/flight.webp'])
      jobs.push({src:f,dest:f.replace(/\.webp$/,'.ktx2'),normal:false,srgb:true,tag:f})
  await runPool()
  for(const label of ['suit/','pbr/','art/']){
    const list=[...results].filter(([k])=>k.startsWith(label)).map(([,v])=>v)
    if(list.length)census(label,list)
  }

  // ---- GLB embedded images + SUBWAY_TEX ------------------------------
  // Rewrites the generated data modules in place: each base64 GLB's
  // images become KHR_texture_basisu (UASTC), and SUBWAY_TEX data-URL
  // WebPs become data-URL KTX2. Idempotent: GLBs already carrying the
  // extension are left alone. Regenerating an asset module with its
  // own script drops this; re-run `node scripts/ktx2.mjs --only glb`.
  if(want('glb')||want('subwaytex')){
    const {NodeIO}=await import('@gltf-transform/core')
    const {ALL_EXTENSIONS}=await import('@gltf-transform/extensions')
    const {MeshoptEncoder,MeshoptDecoder}=await import('meshoptimizer')
    const sharp=(await import('sharp')).default
    await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
    const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
    const imageDecoder=async b=>{
      const {data,info}=await sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true})
      return {data:new Uint8Array(data),width:info.width,height:info.height}
    }
    const files=['src/expansion/subway-assets.js','src/expansion/interior-assets.js',
      'src/expansion/train-interior-assets.js']
    for(const file of files){
      let text=readFileSync(file,'utf8'),changed=0
      // base64 GLBs: arrays of 120-char lines (bytesFromBase64 format)
      const arrays=[...text.matchAll(/\[\s*'[A-Za-z0-9+/=]+'(?:\s*,\s*'[A-Za-z0-9+/=]+')*\s*\]/g)]
      for(const m of arrays){
        const b64=[...m[0].matchAll(/'([A-Za-z0-9+/=]+)'/g)].map(x=>x[1]).join('')
        let buf
        try{buf=Buffer.from(b64,'base64')}catch{continue}
        if(buf.toString('ascii',0,4)!=='glTF')continue
        const doc=await io.readBinary(new Uint8Array(buf))
        const textures=doc.getRoot().listTextures()
        if(!textures.length||doc.getRoot().listExtensionsUsed()
          .some(e=>e.extensionName==='KHR_texture_basisu'))continue
        // Per-slot encode: baseColor/emissive are sRGB, normal maps get
        // the normal preset, data maps stay linear. glTF images are
        // flipY=false, so no Y flip here.
        const {KHRTextureBasisu}=await import('@gltf-transform/extensions')
        for(const tex of textures){
          if(tex.getMimeType()==='image/ktx2')continue
          const slots=tex.getGraph().listParentEdges(tex)
            .filter(e=>e.getParent()!==doc.getRoot()).map(e=>e.getName())
          const srgb=slots.some(s=>/baseColor|emissive/.test(s))
          const normal=slots.some(s=>/normal/.test(s))
          const r=await encodeOne({b64:true,src:Buffer.from(tex.getImage()).toString('base64'),
            normal,srgb,flip:false})
          tex.setImage(new Uint8Array(r.out)).setMimeType('image/ktx2')
        }
        doc.createExtension(KHRTextureBasisu).setRequired(true)
        const out=Buffer.from(await io.writeBinary(doc)).toString('base64')
        const lines=out.match(/.{1,120}/g).map(s=>`'${s}'`).join(',\n')
        text=text.replace(m[0],'['+lines+']')
        changed++
        console.log(`ktx2 glb ${file} ${textures.length} images `+
          `${Math.round(buf.length/1024)}KiB -> ${Math.round(out.length*3/4/1024)}KiB`)
      }
      // SUBWAY_TEX: data:image/webp;base64,... -> data:image/ktx2;base64,...
      const texJobs=[...text.matchAll(/"(base|normal|rough)":"data:image\/webp;base64,([A-Za-z0-9+/=]+)"/g)]
      for(const m of texJobs){
        const r=await encodeOne({b64:true,src:m[2],normal:m[1]==='normal',srgb:m[1]==='base'})
        text=text.replace(m[0],`"${m[1]}":"data:image/ktx2;base64,`+r.out.toString('base64')+'"')
        changed++
        console.log(`ktx2 subwaytex ${r.width}x${r.height} `+
          `${Math.round(r.srcBytes/1024)}KiB -> ${Math.round(r.out.length/1024)}KiB`)
      }
      if(changed){writeFileSync(file,text);console.log(`ktx2: rewrote ${file} (${changed})`)}
      else console.log(`ktx2: ${file} already converted`)
    }
  }
}

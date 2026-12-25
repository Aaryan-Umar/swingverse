// Assemble the scene pack: the sky and mural paintings plus the player's
// compressed mesh, color map and walk, in a single binary resource. Each
// other person (out/scans/people/<id>.glb) gets a pack of their own, read
// only when that person is chosen.
import {writeFile,mkdir,readdir,rm} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,resample} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

async function encode(doc){
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  await doc.transform(prune(),dedup(),resample(),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
  return Buffer.from(await io.writeBinary(doc))
}

// The scene index contains the glTF description. Only the embedded buffer
// follows the paintings, without a model container or any external URIs.
function split(bytes){
  const end=20+bytes.readUInt32LE(12)
  const descriptor=JSON.parse(bytes.subarray(20,end))
  if(bytes.toString('ascii',end+4,end+7)!=='BIN'||
    bytes.readUInt32LE(end)+end+8!==bytes.length||
    [...descriptor.buffers,...descriptor.images].some(x=>x.uri))throw Error('Invalid scene block')
  return {descriptor,bytes:bytes.subarray(end+8)}
}

async function pack(){
  // Only the hands and denim sample the scan's color. Tailoring supplies
  // its own normals. Keep the full-resolution model untouched.
  const doc=await io.read('out/scans/Carla.glb').catch(()=>{
    throw Error('Missing out/scans/Carla.glb. See "Get the character model" in README.md.')
  })
  const [material]=doc.getRoot().listMaterials()
  material.setNormalTexture(null)
  const color=material.getBaseColorTexture()
  const jpeg=await sharp(color.getImage()).resize(2048,2048)
    .jpeg({quality:95,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
  color.setImage(jpeg).setMimeType('image/jpeg')
  const {descriptor,bytes}=split(await encode(doc))
  if(descriptor.meshes.length!==1||!descriptor.nodes.some(n=>n.name==='Carla'&&n.mesh===0)||
    descriptor.images.length!==1||descriptor.materials[0].normalTexture||
    !descriptor.animations.some(a=>a.name==='Walk')||
    !descriptor.extensionsRequired.includes('EXT_meshopt_compression'))throw Error('Unexpected player rig')
  const paintings=[],images=[]
  async function add(name,path){
    if(paintings.some(([key])=>key===name))throw Error('Duplicate painting '+name)
    // KTX2 UASTC at source resolution (scripts/ktx2.mjs); WebP only
    // if the .ktx2 has not been generated.
    const {readFileSync,existsSync}=await import('node:fs')
    const ktx2=path.replace(/\.webp$/,'.ktx2')
    const image=existsSync(ktx2)?readFileSync(ktx2)
      :await sharp(path).webp({quality:96,alphaQuality:100,smartSubsample:true}).toBuffer()
    paintings.push([name,image.length,existsSync(ktx2)?'ktx2':'webp'])
    images.push(image)
    console.log(name,Math.round(image.length/1024)+' KiB')
  }
  await add('sundown','art/sundown.webp')
  await add('east','art/east.webp')
  await add('flight','art/flight.webp')
  const index=Buffer.from(JSON.stringify({paintings,descriptor}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  const pack=Buffer.concat([header,index,...images,bytes])
  await mkdir('out',{recursive:true})
  await writeFile('out/pack.bin',pack)
  console.log('Scene',Math.round(pack.length/1024)+' KiB')
}

// A person: their mesh, skin weights and small color map on the player's
// skeleton. No paintings and no walk: those stay in the scene pack.
async function people(){
  const names=(await readdir('out/scans/people').catch(()=>[])).filter(f=>/^[a-z]+\.glb$/.test(f)).sort()
  await rm('out/people',{recursive:true,force:true})
  await mkdir('out/people',{recursive:true})
  for(const file of names){
    const doc=await io.read('out/scans/people/'+file)
    for(const animation of doc.getRoot().listAnimations())animation.dispose()
    const {descriptor,bytes}=split(await encode(doc))
    if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||descriptor.images.length!==1||
      descriptor.animations?.length||
      !descriptor.extensionsRequired.includes('EXT_meshopt_compression'))throw Error('Unexpected person '+file)
    const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
    const header=Buffer.alloc(4)
    header.writeUInt32LE(index.length)
    const pack=Buffer.concat([header,index,bytes])
    await writeFile('out/people/'+file.replace('.glb','.bin'),pack)
    console.log(file.replace('.glb',''),Math.round(pack.length/1024)+' KiB')
  }
}

await pack()
await people()

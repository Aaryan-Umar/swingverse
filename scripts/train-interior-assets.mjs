// Train-interior asset pipeline (orchestrator + optimizer).
//
//   node scripts/train-interior-assets.mjs
//
// Builds src/expansion/train-interior-assets.js, a lazy chunk
// subway.js imports only once the player is underground: ONE
// detailed car interior from the Sketchfab "Subway Train Interior"
// FBX (benches/walls PBR atlases downscaled, 1.30M source tris
// decimated to ~30k by scripts/train-interior-assets.py and remapped
// into the Dekogon car envelope), plus four small slices of the
// Sketchfab dirty NY subway station GLB (bench, wet-floor sign,
// cone, trash can — the rest of that 217k-tri/501-prim diorama is
// structure the game already builds better). The interior is shown
// only in the car being boarded/ridden; the slices dress platforms
// and mezzanines. Provenance/licences: ASSET-LICENCES.md.
//
// Sources are the free downloads in ~/workspace/browser_downloads,
// extracted/copied under out/subway-src/ (kept out of git).
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readdirSync,writeFileSync,statSync}
  from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,weld,unpartition,textureCompress,
  mergeDocuments,
  getBounds} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..')
const src = join(root,'out/subway-src/train-interior')
const out = join(root,'out/train-interior-assets')
const texDir = join(out,'tex')
mkdirSync(texDir,{recursive:true})

const dl = join(process.env.HOME,'workspace/browser_downloads')
const findDl = suffix => {
  const hit = readdirSync(dl,{recursive:true})
    .map(f => join(dl,String(f))).find(f => f.endsWith(suffix))
  if (!hit) throw Error(`download not found: *${suffix}`)
  return hit
}
if (!existsSync(join(src,'source/Train_FINAL_SKETCHFAB_tex.fbx'))) {
  mkdirSync(src,{recursive:true})
  execFileSync('unzip',['-o','-q',
    findDl('0-subway-train-interior.zip'),'-d',src])
}
// Prefer the 2026-12-24 re-download (same geometry, 4K textures
// instead of 1K — cleaner downscales for the slices).
const dirtyGlb = (() => {
  try { return findDl('8-2-floor_dirty_new_york_subway_station.glb') }
  catch { return findDl('3-2-floor_dirty_new_york_subway_station.glb') }
})()

// ---- texture prep -----------------------------------------------------
// Benches/walls atlases: base colour multiplied by a lifted AO (the
// occlusion survives without an aoMap), roughness/metallic as
// separate grayscale maps for Blender to pack into glTF MR. The
// 4K normal maps are near-flat (checked) and are not shipped.
const T = join(src,'textures')
async function rawOf(path,size) {
  const {data,info} = await sharp(path).resize(size,size,{fit:'fill'})
    .removeAlpha().raw().toBuffer({resolveWithObject:true})
  return {data,info}
}
async function prepAtlas(name,stem,size=512) {
  const base = await rawOf(join(T,`${stem}_BaseColor.png`),size)
  const ao = await rawOf(join(T,`${stem}_AO.png`),size)
  for (let i=0;i<base.data.length;i+=3) {
    const k = .42+.58*(ao.data[i]/255)
    base.data[i] *= k; base.data[i+1] *= k; base.data[i+2] *= k
  }
  await sharp(base.data,{raw:{width:size,height:size,channels:3}})
    .jpeg({quality:86}).toFile(join(texDir,name+'-base.jpg'))
  for (const [kind,file] of [['rough','Roughness'],['metal','Metallic']])
    await sharp(join(T,`${stem}_${file}.png`))
      .resize(256,256,{fit:'fill'}).grayscale()
      .jpeg({quality:84}).toFile(join(texDir,`${name}-${kind}.jpg`))
  return {base:name+'-base.jpg',rough:name+'-rough.jpg',
    metal:name+'-metal.jpg',roughness:1,metallic:1}
}
async function flatEmission(name,color,strength) {
  const c = color.map(v => Math.round(Math.min(1,v)*255))
  await sharp({create:{width:8,height:8,channels:3,background:
    {r:c[0],g:c[1],b:c[2]}}}).jpeg()
    .toFile(join(texDir,name+'-emission.jpg'))
  return {color,emission:name+'-emission.jpg',
    emissionStrength:strength}
}
await sharp(join(T,'RoughMetalRefl.png')).resize(256,256,{fit:'fill'})
  .modulate({brightness:.52,saturation:.3}).tint({r:150,g:175,b:180})
  .jpeg({quality:85}).toFile(join(texDir,'floor-base.jpg'))
await sharp(join(T,'brushedmetal.jpg')).resize(256,256,{fit:'fill'})
  .modulate({brightness:1.05}).jpeg({quality:85})
  .toFile(join(texDir,'metal-base.jpg'))
const manifest = {
  walls: await prepAtlas('walls','walls_train_DefaultMaterial'),
  bench: await prepAtlas('bench','Benches_Train_DefaultMaterial'),
  floor: {base:'floor-base.jpg',roughness:.6,metallic:.28},
  metal: {base:'metal-base.jpg',roughness:.36,metallic:.82},
  metalDark: {color:[.12,.13,.15],roughness:.5,metallic:.6},
  rubber: {color:[.03,.03,.035],roughness:.92,metallic:0},
  roof: {color:[.52,.56,.59],roughness:.7,metallic:.1},
  divider: {color:[.4,.44,.48],roughness:.62,metallic:.25},
  door: {color:[.42,.46,.5],roughness:.55,metallic:.3},
  wallsFlat: {color:[.44,.47,.5],roughness:.65,metallic:.15},
  benchSide: {color:[.015,.26,.3],roughness:.5,metallic:.05},
  benchUnder: {color:[.04,.11,.13],roughness:.8,metallic:.1},
  lights: {...await flatEmission('lights',[1,.96,.88],2.4),
    roughness:.4},
  billboard: {...await flatEmission('billboard',[.86,.83,.72],.55),
    roughness:.6},
}
writeFileSync(join(texDir,'manifest.json'),
  JSON.stringify(manifest,null,1))
console.log('textures prepared:',Object.keys(manifest).length,'materials')

// ---- Blender half -----------------------------------------------------
const blender = process.env.BLENDER ||
  join(process.env.HOME,'workspace/tools/bin/blender')
execFileSync(blender,['-b','--python',
  join(root,'scripts/train-interior-assets.py')],{stdio:'inherit'})

// ---- dirty-station slices ---------------------------------------------
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,
    'meshopt.decoder':MeshoptDecoder})
const doc = await io.read(join(out,'interior.glb'))

const SLICES = [
  // kind, source node, target height (m), rotateY
  ['sliceBench','Bench_M_SubwayAssets_0',.92,Math.PI/2],
  ['sliceWetSign','Wet_Sign_M_SubwayAssets_0',.68,0],
  ['sliceCone','Cone_M_SubwayAssets_0',.72,0],
  ['sliceTrashcan','Trashcan_M_SubwayAssets_0',.85,0],
]
const sliceDoc = await io.read(dirtyGlb)
const sliceScene = sliceDoc.getRoot().getDefaultScene() ||
  sliceDoc.getRoot().listScenes()[0]
const kept = []
for (const [kind,name,height,ry] of SLICES) {
  const node = sliceDoc.getRoot().listNodes()
    .find(n => n.getName() === name)
  if (!node) throw Error(`dirty station slice missing: ${name}`)
  const b = getBounds(node)
  const dim = b.max.map((v,i) => v-b.min[i])
  const s = height/dim[1]
  const c = Math.cos(ry), sn = Math.sin(ry)
  // World -> centred on x/z, base at y=0, scaled to real height.
  // Source coords are baked at diorama scale (~5-8 units per metre).
  const map = ([x,y,z]) => {
    const px = x-(b.min[0]+b.max[0])/2, pz = z-(b.min[2]+b.max[2])/2
    return [(px*c+pz*sn)*s,(y-b.min[1])*s,(-px*sn+pz*c)*s]
  }
  const world = node.getWorldMatrix()
  const applyWorld = ([x,y,z]) => [
    world[0]*x+world[4]*y+world[8]*z+world[12],
    world[1]*x+world[5]*y+world[9]*z+world[13],
    world[2]*x+world[6]*y+world[10]*z+world[14]]
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const arr = pos.getArray().slice()
    for (let i=0;i<arr.length;i+=3) {
      const p = map(applyWorld([arr[i],arr[i+1],arr[i+2]]))
      arr.set(p,i)
    }
    pos.setArray(arr)
    const nor = prim.getAttribute('NORMAL')
    if (nor) {
      const na = nor.getArray().slice()
      for (let i=0;i<na.length;i+=3) {
        const [x,y,z] = [na[i],na[i+1],na[i+2]]
        const rx = x*c+z*sn, rz = -x*sn+z*c
        const len = Math.hypot(rx,y,rz) || 1
        na.set([rx/len,y/len,rz/len],i)
      }
      nor.setArray(na)
    }
    const mat = prim.getMaterial()
    if (mat) {
      mat.setName('TI_dirtyStation')
      mat.setNormalTexture(null)
      mat.setMetallicRoughnessTexture(null)
      mat.setRoughnessFactor(.82); mat.setMetallicFactor(.08)
    }
  }
  node.setName(kind)
  node.setTranslation([0,0,0]); node.setRotation([0,0,0,1])
  node.setScale([1,1,1])
  kept.push(node)
  console.log(kind,'source dim',dim.map(v => v.toFixed(2)).join('x'),
    'scale',s.toFixed(3))
}
// Detach kept slices to the scene root, drop everything else.
for (const node of kept) {
  node.getParentNode()?.removeChild(node)
  if (!sliceScene.listChildren().includes(node))
    sliceScene.addChild(node)
}
for (const node of sliceDoc.getRoot().listNodes())
  if (!kept.includes(node) && node.getMesh()) node.setMesh(null)
mergeDocuments(doc,sliceDoc)
// Fold every scene's roots into the default scene.
{
  const scenes = doc.getRoot().listScenes()
  const main = doc.getRoot().getDefaultScene() || scenes[0]
  for (const scene of scenes) {
    if (scene === main) continue
    for (const child of scene.listChildren()) main.addChild(child)
    scene.dispose()
  }
}

// ---- optimize + embed ---------------------------------------------------
await doc.transform(dedup(),prune(),weld(),unpartition(),
  textureCompress({encoder:sharp,targetFormat:'jpeg',
    pattern:/rough|metal/i,resize:[256,256],quality:82}),
  textureCompress({encoder:sharp,targetFormat:'jpeg',
    resize:[512,512],quality:85}),
  meshopt({encoder:MeshoptEncoder,level:'high',
    quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
const glb = await io.writeBinary(doc)
const stats = {bytes:glb.length,tris:0,interiorTris:0,doorTris:0,
  sliceTris:{},meshes:doc.getRoot().listMeshes().length,
  textures:doc.getRoot().listTextures().length}
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue
  let tris = 0
  for (const prim of mesh.listPrimitives())
    tris += (prim.getIndices()?.getCount() ??
      prim.getAttribute('POSITION').getCount())/3
  stats.tris += tris
  if (node.getName() === 'interior') stats.interiorTris += tris
  else if (node.getName().startsWith('intDoor')) stats.doorTris += tris
  else if (node.getName().startsWith('slice'))
    stats.sliceTris[node.getName()] = Math.round(tris)
}
stats.tris = Math.round(stats.tris)
stats.interiorTris = Math.round(stats.interiorTris)
stats.doorTris = Math.round(stats.doorTris)
console.log('train interior',stats)
if (stats.interiorTris+stats.doorTris > 34000)
  throw Error('interior over 34k tri budget')
if (glb.length > 900_000) throw Error('interior chunk over 900 KB')

const b64 = '['+Buffer.from(glb).toString('base64').match(/.{1,120}/g)
  .map(s => `'${s}'`).join(',\n')+'].join(\'\')'
const body = `// Generated by scripts/train-interior-assets.mjs - do not edit by hand.
// Sketchfab subway train interior (one detailed car, decimated and
// remapped into the Dekogon envelope) plus dirty-NY-station slices
// (bench/wet sign/cone/trash can), lazy-loaded by subway.js once the
// player is underground. Provenance/licences: ASSET-LICENCES.md.
// Regenerate with node scripts/train-interior-assets.mjs (sources
// under out/subway-src/train-interior/ + browser_downloads).
export const TRAIN_INTERIOR_STATS = ${JSON.stringify(stats)}
export const TRAIN_INTERIOR_GLB =
${b64}
`
const dest = join(root,'src/expansion/train-interior-assets.js')
writeFileSync(dest,body)
console.log('wrote',dest,(statSync(dest).size/1024).toFixed(0),'KB')

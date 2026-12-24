// Underground asset pipeline (orchestrator + optimizer).
//
//   node scripts/subway-assets.mjs
//
// Prepares downscaled PBR textures, runs the Blender half
// (scripts/subway-assets.py: Dekogon train assembly, tunnel lining
// decimation, CGTrader station parts), merges the AssetsFactory
// props, optimizes every GLB (texture resize, dedup/prune, meshopt
// + quantization) and embeds the results base64 in
// src/expansion/subway-assets.js, which subway.js lazy-loads the
// first time the player nears an entrance. The procedural station
// is the fallback until (and unless) that chunk arrives.
//
// Sources (downloaded assets, kept out of git under out/subway-src/;
// see ASSET-LICENCES.md for provenance and licences):
//   train/     Dekogon City Subway Train Modular unitypackage,
//              extracted (Models/*.fbx, Textures/**, Materials/*)
//   cgtrader/  CGTrader harshitverma Subway Station Textures.rar,
//              extracted; the FBX itself is read from
//              ~/workspace/browser_downloads
//   props/     AssetsFactory Free Subway Station Props GLB zip,
//              extracted (auto-extracted below if missing)
//   cgtrader-gates/    CGTrader RetroStyleGames Turnstile Fare
//              Gate FBX zip, extracted (auto-extracted below)
//   cgtrader-entrance/ CGTrader sssb14 Subway Station Entrance
//              GLTF (IN.glb, auto-copied below)
// The tunnel GLB is read from ~/workspace/browser_downloads.
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync,statSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,textureCompress,simplify,mergeDocuments,weld,unpartition}
  from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer'

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..')
const src = join(root,'out/subway-src')
const out = join(root,'out/subway-assets')
const texDir = join(out,'tex')
mkdirSync(texDir,{recursive:true})

for (const need of ['train/Models','train/Textures','cgtrader']) {
  if (!existsSync(join(src,need)))
    throw Error(`missing ${join(src,need)} - extract the downloaded `+
      'assets there first (see header)')
}
// Props: auto-extract from the browser download if needed.
if (!existsSync(join(src,'props'))) {
  const dl = join(process.env.HOME,'workspace/browser_downloads')
  const zip = readdirSync(dl,{recursive:true})
    .find(f => String(f).endsWith('freesubwaystationprops_glb.zip'))
  if (!zip) throw Error('props zip not found in browser_downloads')
  mkdirSync(join(src,'props'),{recursive:true})
  execFileSync('unzip',['-o','-q',join(dl,zip),'-d',join(src,'props')])
}
// Fare gates: auto-extract the CGTrader FBX zip if needed.
if (!existsSync(join(src,'cgtrader-gates'))) {
  const dl = join(process.env.HOME,'workspace/browser_downloads')
  const zip = readdirSync(dl,{recursive:true})
    .find(f => String(f).endsWith('RSG_NY_Subway_Station_Gates_Vending_FBX.zip'))
  if (!zip) throw Error('fare gate zip not found in browser_downloads')
  mkdirSync(join(src,'cgtrader-gates'),{recursive:true})
  execFileSync('unzip',['-o','-q',join(dl,zip),'-d',join(src,'cgtrader-gates')])
}
// Entrance: auto-copy the CGTrader GLTF if needed.
if (!existsSync(join(src,'cgtrader-entrance/IN.glb'))) {
  const dl = join(process.env.HOME,'workspace/browser_downloads')
  const glb = readdirSync(dl,{recursive:true})
    .find(f => String(f).endsWith('-IN.glb'))
  if (!glb) throw Error('entrance IN.glb not found in browser_downloads')
  mkdirSync(join(src,'cgtrader-entrance'),{recursive:true})
  copyFileSync(join(dl,glb),join(src,'cgtrader-entrance/IN.glb'))
}

// ---- texture prep ---------------------------------------------------
// Dekogon RMA maps pack R=roughness G=metallic B=AO. Base colour is
// multiplied by a lifted AO so the occlusion survives without an
// aoMap; roughness/metallic become grayscale maps for Blender to
// pack into glTF metallicRoughness.
// sharp cannot read TGA (the Dekogon textures); convert on demand
// through PIL into a cache, capped at 1024px.
const tgaCache = join(out,'tga-png')
mkdirSync(tgaCache,{recursive:true})
function img(path) {
  if (!/\.tga$/i.test(path)) return path
  const dest = join(tgaCache,path.replace(/[^a-z0-9]+/gi,'_')+'.png')
  if (!existsSync(dest))
    execFileSync('python3',['-c',
      'import sys,os;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGB");'+
      'im.thumbnail((1024,1024));im.save(sys.argv[2]+".tmp.png");'+
      'os.rename(sys.argv[2]+".tmp.png",sys.argv[2])',path,dest])
  return dest
}
async function rawOf(path,size) {
  const {data,info} = await sharp(img(path)).resize(size,size,{fit:'fill'})
    .removeAlpha().raw().toBuffer({resolveWithObject:true})
  return {data,info}
}
async function prepMaterial(name,{alb,nrm,rma,emm,size=512,...rest}) {
  const spec = {...rest}
  if (alb) {
    const base = await rawOf(alb,size)
    if (rma) {
      const ao = await rawOf(rma,size)
      const tint = rest.tint||[1,1,1]
      for (let i=0;i<base.data.length;i+=3) {
        const k = .38+.62*(ao.data[i+2]/255)
        base.data[i]*=k*tint[0]; base.data[i+1]*=k*tint[1]
        base.data[i+2]*=k*tint[2]
      }
      const rough = Buffer.alloc(size*size), metal = Buffer.alloc(size*size)
      for (let p=0;p<size*size;p++) {
        rough[p] = ao.data[p*3]; metal[p] = ao.data[p*3+1]
      }
      await sharp(rough,{raw:{width:size,height:size,channels:1}})
        .jpeg({quality:85}).toFile(join(texDir,name+'-rough.jpg'))
      await sharp(metal,{raw:{width:size,height:size,channels:1}})
        .jpeg({quality:85}).toFile(join(texDir,name+'-metal.jpg'))
      spec.rough = name+'-rough.jpg'; spec.metal = name+'-metal.jpg'
    }
    await sharp(base.data,{raw:{width:size,height:size,channels:3}})
      .jpeg({quality:86}).toFile(join(texDir,name+'-base.jpg'))
    spec.base = name+'-base.jpg'
  }
  if (nrm) {
    await sharp(img(nrm)).resize(size,size,{fit:'fill'}).removeAlpha()
      .jpeg({quality:88}).toFile(join(texDir,name+'-normal.jpg'))
    spec.normal = name+'-normal.jpg'
  }
  if (emm) {
    await sharp(img(emm)).resize(256,256,{fit:'fill'}).removeAlpha()
      .jpeg({quality:85}).toFile(join(texDir,name+'-emission.jpg'))
    spec.emission = name+'-emission.jpg'
    spec.emissionStrength = rest.emissionStrength ?? 1.6
  }
  return spec
}
const T = join(src,'train/Textures')
const dek = (dir,stem) => ({
  alb:join(T,dir,`TX_${stem}_ALB.TGA`), nrm:join(T,dir,`TX_${stem}_NRM.TGA`),
  rma:join(T,dir,`TX_${stem}_RMA.TGA`)})
const CG = join(src,'cgtrader')
const manifest = {}
const materials = {
  // Dekogon train materials (names as in the FBX modules).
  MI_metal_exterior_panels_01:{...dek('Tiling','extpanel')},
  MI_ext_parts_01:{...dek('Unique','ext_part'),
    emm:join(T,'Unique','TX_ext_part_EMM.tga'),emissionStrength:1.2,tint:[.72,.76,.84]},
  MI_metal_02:{...dek('Tiling','metal_02')},
  MI_trim_01:{...dek('Tiling','metaltrim')},
  MI_exterior_trims_01:{...dek('Tiling','trims_01'),
    emm:join(T,'Tiling','TX_trims_01_EMM.tga'),emissionStrength:.8,tint:[.78,.8,.84]},
  MI_metal_dull_01:{...dek('Tiling','metal_dull_01')},
  MI_underbody_trim_01:{...dek('Tiling','metal_dull_01'),color:[.32,.32,.34]},
  MI_bogie_01:{...dek('Unique','bogie')},
  MI_hardware_01:{...dek('Unique','hardware')},
  MI_glass_02a:{alb:join(T,'Tiling','TX_glass_02_ALB2.TGA'),
    roughness:.12,metallic:.1,alpha:.62,color:[.22,.3,.36]},
  MI_wall_01:{...dek('Tiling','wallpanel_01')},
  MI_wallplastic_01:{...dek('Tiling','wallpanel_02')},
  MI_plastic_01:{...dek('Tiling','wallpanel_02'),tint:[.7,.74,.8]},
  MI_floor_01:{...dek('Tiling','floor_01')},
  MI_chair_01:{...dek('Unique','chair_01')},
  MI_ceilingpanel_01:{...dek('Tiling','ceilingpanel_01')},
  MI_ads_01a:{alb:join(T,'Unique','TX_ads_01a_ALB.tga'),
    nrm:join(T,'Unique','TX_ads_01_NRM.TGA'),
    rma:join(T,'Unique','TX_ads_01_RMA.TGA'),emissionStrength:.35},
  MI_metalpole_01:{...dek('Tiling','metal_02')},
  MI_woodenpanel_01:{alb:join(T,'Tiling','TX_woodenpanel_ALB.TGA'),
    roughness:.7},
  MI_overheadlight_On_01:{alb:join(T,'Unique','TX_overheadlight_ALB.TGA'),
    emm:join(T,'Unique','TX_overheadlight_EMM.tga'),emissionStrength:2.2},
  MI_emissive_headlights_01:{color:[1,.95,.8],roughness:.3,
    emissionStrength:3},
  MM_scrolling_marquee_01:{color:[.05,.02,.02],roughness:.4,
    emissionStrength:1},
  // CGTrader station part materials.
  CG_greenRust:{alb:join(CG,'green_metal_rust_2k.blend/textures/green_metal_rust_diff_2k.jpg'),
    roughOnly:join(CG,'green_metal_rust_2k.blend/textures/green_metal_rust_rough_2k.jpg'),
    roughness:.62,metallic:.35},
  CG_steel:{color:[.62,.65,.68],roughness:.34,metallic:.85},
  CG_lightPanel:{color:[1,.97,.88],roughness:.4,emissionStrength:2.4},
  CG_signFrame:{color:[.04,.14,.08],roughness:.45,metallic:.2},
  CG_signFace:{color:[.08,.1,.12],roughness:.5,emissionStrength:.25},
  CG_adFace:{alb:join(CG,'coffee-to-go-advertisement-composition-vector-20771259.jpg'),
    roughness:.55,emissionStrength:.3},
  CG_adFace2:{alb:join(CG,'277491b8-19bb-4f7b-b794-3117c075b7e3_2x.jpg'),
    roughness:.55,emissionStrength:.3},
  CG_wood:{alb:join(CG,'fine_grained_wood_2k.blend/textures/fine_grained_wood_col_2k.jpg'),
    roughness:.72},
}
for (const [name,spec] of Object.entries(materials)) {
  const {roughOnly,...rest} = spec
  manifest[name] = await prepMaterial(name,rest)
  if (roughOnly) {
    await sharp(img(roughOnly)).resize(512,512,{fit:'fill'}).removeAlpha()
      .jpeg({quality:85}).toFile(join(texDir,name+'-rough.jpg'))
    manifest[name].rough = name+'-rough.jpg'
  }
  // Emissive-only materials: give Blender an emission map of the
  // flat colour so glTF carries emissiveFactor via the map.
  if (!manifest[name].emission && manifest[name].emissionStrength) {
    const c = (spec.color||[1,1,1]).map(v => Math.round(v*255))
    await sharp({create:{width:8,height:8,channels:3,background:
      {r:c[0],g:c[1],b:c[2]}}}).jpeg().toFile(join(texDir,name+'-emission.jpg'))
    manifest[name].emission = name+'-emission.jpg'
  }
}
// Tunnel lining panel texture: the corrosed tunnel's own rust
// albedo (extracted from its GLB) with segment seams and rivets
// drawn over it. The source lining mesh is 180k tris of individual
// riveted panels that collapse-decimation destroys, so the pipeline
// rebuilds the bore as a clean arch tube wearing this texture and
// keeps the source cables/lamps as detail.
{
  const dl = join(process.env.HOME,'workspace/browser_downloads')
  const glbPath = readdirSync(dl,{recursive:true})
    .map(f => join(dl,String(f)))
    .find(f => f.endsWith('corrosed_subway_tunnel.glb'))
  const glb = readFileSync(glbPath)
  const jsonLen = glb.readUInt32LE(12)
  const gltf = JSON.parse(glb.subarray(20,20+jsonLen))
  const binOff = 20+jsonLen+8
  // Image_1 (256x128) is the rust albedo; Image_2 is packed MR.
  const view = gltf.bufferViews[gltf.images[1].bufferView]
  const rust = glb.subarray(binOff+view.byteOffset,
    binOff+view.byteOffset+view.byteLength)
  const seams = Buffer.from(`<svg width="512" height="512">
    <rect width="512" height="512" fill="none"/>
    ${[0,128,256,384].map(x=>`<rect x="${x}" width="5" height="512" fill="rgba(20,10,6,.55)"/>`).join('')}
    ${[0,170,341].map(y=>`<rect y="${y}" width="512" height="5" fill="rgba(20,10,6,.55)"/>`).join('')}
    ${[16,144,272,400].map(x=>[24,88,194,258,365,429].map(y=>
      `<circle cx="${x}" cy="${y}" r="6" fill="rgba(30,16,10,.8)"/>
       <circle cx="${x-2}" cy="${y-2}" r="2.4" fill="rgba(255,190,140,.5)"/>`).join('')).join('')}
    <rect width="512" height="512" fill="rgba(40,18,8,.18)"/></svg>`)
  // Desaturate/darken: the source rust albedo reads signal-red
  // under warm tunnel lights; real lining is brown-grey.
  await sharp(rust).resize(512,512,{fit:'fill'})
    .modulate({saturation:.5,brightness:.8})
    .composite([{input:seams}]).jpeg({quality:86})
    .toFile(join(texDir,'tunnel-panel.jpg'))
  manifest.TUN_panel = {base:'tunnel-panel.jpg',roughness:.84,metallic:.07}
  manifest.TUN_rib = {color:[.3,.24,.2],roughness:.78,metallic:.18}
}
writeFileSync(join(texDir,'manifest.json'),JSON.stringify(manifest,null,1))
console.log('textures prepared:',Object.keys(manifest).length,'materials')

// ---- Blender half ---------------------------------------------------
const blender = process.env.BLENDER ||
  join(process.env.HOME,'workspace/tools/bin/blender')
execFileSync(blender,['-b','--python',join(root,'scripts/subway-assets.py')],
  {stdio:'inherit'})

// ---- optimize + props ----------------------------------------------
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready,
  MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,
    'meshopt.decoder':MeshoptDecoder})
const stats = {}
async function optimize(doc,name,{texSize=512,simplifyRatio=null,format='jpeg',
  simplifyError=.008,keepNormal=null,keepMR=null,alphaPng=false}={}) {
  // Strip detail maps where they earn least: normal/MR textures are
  // the bulk of the bundle, base colour carries the look at speed.
  for (const mat of doc.getRoot().listMaterials()) {
    if (keepNormal && !keepNormal.test(mat.getName())) mat.setNormalTexture(null)
    if (keepMR && !keepMR.test(mat.getName())) {
      const mr = mat.getMetallicRoughnessTexture()
      if (mr) { mat.setRoughnessFactor(.55); mat.setMetallicFactor(.35)
        mat.setMetallicRoughnessTexture(null) }
    }
  }
  const transforms = [dedup(),prune(),weld(),unpartition(),
    // Alpha-carrying base colours stay PNG (WebP alpha trips some
    // WebGL decoders); everything else converts to JPEG below.
    ...(alphaPng?[textureCompress({encoder:sharp,targetFormat:'png',
      pattern:/(SecurityBin|WallAdFrame|WallEmergencyPlunger).*BaseColor/,resize:[256,256]})]:[]),
    // Detail maps (normal/roughness/metallic) at half size: they
    // are most of the bytes and least of the look.
    textureCompress({encoder:sharp,targetFormat:format,
      pattern:/normal|rough|metal/i,resize:[192,192],quality:80}),
    textureCompress({encoder:sharp,targetFormat:format,
      pattern:/^(?!.*(SecurityBin|WallAdFrame|WallEmergencyPlunger).*BaseColor)/,
      resize:[texSize,texSize],quality:84})]
  if (simplifyRatio) transforms.push(simplify(
    {simplifier:MeshoptSimplifier,ratio:simplifyRatio,error:simplifyError}))
  transforms.push(meshopt({encoder:MeshoptEncoder,level:'high',
    quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
  await doc.transform(...transforms)
  const glb = await io.writeBinary(doc)
  let tris = 0
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives())
      tris += (prim.getIndices()?.getCount() ??
        prim.getAttribute('POSITION').getCount())/3
  stats[name] = {bytes:glb.length,tris:Math.round(tris),
    meshes:doc.getRoot().listMeshes().length,
    textures:doc.getRoot().listTextures().length}
  console.log(name,stats[name])
  return Buffer.from(glb)
}
const glbs = {}
for (const name of ['train','tunnel','station','gates','entrance']) {
  const doc = await io.read(join(out,name+'.glb'))
  glbs[name] = await optimize(doc,name,
    name==='tunnel' ? {texSize:512}
    : name==='train' ? {texSize:384,
        keepNormal:/exterior_panels|ext_parts|metal_02|bogie|wall_01|floor_01/,
        keepMR:/exterior_panels|ext_parts|metal_02|bogie|trim/}
    // Fare gates are read at arm's length on the mezzanine: keep
    // the turnstile atlas at 512. The entrance atlas dresses the
    // whole railing/globes/sign, also 512.
    : name==='gates' || name==='entrance' ? {texSize:512}
    : {texSize:256})
}
// AssetsFactory props: one merged GLB, root node per prop so the
// game can instance each type. Heavy props simplified first.
const PROP_FILES = {
  validator:'SM_SW_FareGates_ValidatorPost_clean',
  validatorDirty:'SM_SW_FareGates_ValidatorPost_dirty',
  ticketBin:'SM_SW_FareGates_TicketBin_clean',
  recycling:'SM_SW_Waiting_RecyclingStation_clean',
  securityBin:'SM_SW_Waiting_SecurityBin_clean',
  clock:'SM_SW_Signage_CeilStationClock_clean',
  wallAd:'SM_SW_Signage_WallAdFrame_clean',
  timetable:'SM_SW_Signage_WallTimetableFrame_clean',
  platformNumber:'SM_SW_Signage_WallPlatformNumber_clean',
  carStop:'SM_SW_Platform_CarStopMarker_clean',
  dangerSign:'SM_SW_Maintenance_TrackDangerSign_clean',
  trackPhone:'SM_SW_Maintenance_WallTrackPhone_clean',
  suitcase:'SM_SW_Railway_Suitcase_clean',
  plunger:'SM_SW_Platform_WallEmergencyPlunger_clean',
}
const propDir = join(src,'props','FreeSubwayStationProps-glb','glb')
let propsDoc = null
for (const [key,file] of Object.entries(PROP_FILES)) {
  const doc = await io.read(join(propDir,file+'.glb'))
  if (key==='securityBin') await doc.transform(simplify(
    {simplifier:MeshoptSimplifier,ratio:.35,error:.01}))
  if (key==='clock') await doc.transform(simplify(
    {simplifier:MeshoptSimplifier,ratio:.6,error:.01}))
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0]
  const holder = doc.createNode(key)
  for (const child of scene.listChildren()) holder.addChild(child)
  scene.addChild(holder)
  propsDoc = propsDoc ? (mergeDocuments(propsDoc,doc),propsDoc) : doc
}
// mergeDocuments keeps one scene per source GLB; the game loads the
// default scene only, so fold every scene's roots into it.
{
  const scenes = propsDoc.getRoot().listScenes()
  const main = propsDoc.getRoot().getDefaultScene() || scenes[0]
  for (const scene of scenes) {
    if (scene === main) continue
    for (const child of scene.listChildren()) main.addChild(child)
    scene.dispose()
  }
}
glbs.props = await optimize(propsDoc,'props',{texSize:256,alphaPng:true})

// ---- game PBR textures (CGTrader package, downscaled WebP) ---------
async function webp(path,size,quality=82) {
  const buf = await sharp(img(path)).resize(size,size,{fit:'fill'})
    .webp({quality}).toBuffer()
  return 'data:image/webp;base64,'+buf.toString('base64')
}
// WhiteTiles02's base colour is near-blank (pattern lives in its
// normal map); the station walls read better with SmallTiles01's
// grout grid lightened to white ceramic.
async function webpLightened(path,size) {
  // SmallTiles01 is dark tiles (grey ~66) with pale grout (~124+);
  // invert so it reads as white ceramic with grey grout.
  const buf = await sharp(img(path)).resize(size,size,{fit:'fill'})
    .negate({alpha:false}).linear(1.6,-60).webp({quality:84}).toBuffer()
  return 'data:image/webp;base64,'+buf.toString('base64')
}
const gameTex = {
  tileWall:{base:await webpLightened(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_BaseColor.png'),512),
    normal:await webp(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_Normal.png'),512,88),
    rough:await webp(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_Roughness.png'),256)},
  tileSmall:{base:await webp(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_BaseColor.png'),512),
    normal:await webp(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_Normal.png'),512,88),
    rough:await webp(join(CG,'SmallTiles01_MR_2K/SmallTiles01_2K_Roughness.png'),256)},
  floorPattern:{base:await webp(join(CG,'patterned_brick_floor_2k.blend/textures/patterned_brick_floor_diff_2k.jpg'),512)},
  floorTiles:{base:await webp(join(CG,'BathroomFloorTiles01_MR_2K/BathroomFloorTiles01_2K_BaseColor.png'),512),
    normal:await webp(join(CG,'BathroomFloorTiles01_MR_2K/BathroomFloorTiles01_2K_Normal.png'),512,88),
    rough:await webp(join(CG,'BathroomFloorTiles01_MR_2K/BathroomFloorTiles01_2K_Roughness.png'),256)},
  concrete:{base:await webp(join(CG,'gravel_embedded_concrete_2k.blend/textures/gravel_embedded_concrete_diff_2k.jpg'),512)},
  greenRust:{base:await webp(join(CG,'green_metal_rust_2k.blend/textures/green_metal_rust_diff_2k.jpg'),512),
    rough:await webp(join(CG,'green_metal_rust_2k.blend/textures/green_metal_rust_rough_2k.jpg'),256)},
  wood:{base:await webp(join(CG,'fine_grained_wood_2k.blend/textures/fine_grained_wood_col_2k.jpg'),256)},
  tactile:{base:await webp(join(CG,'johnson-endura-tactile-tac-button-yellow-30x30cm-500x500.webp'),256)},
  tinRoof:{base:await webp(join(CG,'rough_tin_roof_1_20.jpg'),512)},
}

// ---- embed ----------------------------------------------------------
// Array-join, not a + chain: Rollup recurses on long binary
// expression chains and overflows its stack at this size.
const b64 = buf => '['+buf.toString('base64').match(/.{1,120}/g)
  .map(s => `'${s}'`).join(',\n')+'].join(\'\')'
const body = `// Generated by scripts/subway-assets.mjs - do not edit by hand.
// Sourced underground assets, lazy-loaded by subway.js: Dekogon
// train, AssetsFactory props, corrosed tunnel lining, CGTrader
// station parts, fare gates and entrance railing, plus downscaled
// PBR textures from the CGTrader
// package. Provenance/licences: ASSET-LICENCES.md. Regenerate with
// node scripts/subway-assets.mjs (sources under out/subway-src/).
export const SUBWAY_ASSET_STATS = ${JSON.stringify(stats)}
export const SUBWAY_GLB = {
${Object.entries(glbs).map(([k,v]) => `${k}:\n${b64(v)},`).join('\n')}
}
export const SUBWAY_TEX = ${JSON.stringify(gameTex)}
`
const dest = join(root,'src/expansion/subway-assets.js')
writeFileSync(dest,body)
console.log('wrote',dest,(statSync(dest).size/1048576).toFixed(2),'MB')

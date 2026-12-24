// Interior slice asset pipeline (orchestrator + optimizer).
//
//   node scripts/interior-assets.mjs
//
// Builds src/expansion/interior-assets.js, a lazy chunk interiors.js
// and subway.js import only near/inside a landmark room or
// underground: sourced slices of the general interior downloads
// (browser_downloads/sess-1681983835 files 12-18) - One Blackfriars
// lobby furniture/shell/pillar, the Building Lobby After Hours
// lobby, Library Hall bookcase/end/arch bays, the vintage living
// room lounge set, metro station bin/tile/sign/column - decimated
// by scripts/interior-assets.py, plus the Palau Moja hall scan
// (file 13, a 4.6M-point coloured point cloud, CC-BY-4.0 Giravolt)
// voxel-downsampled to a point exhibit. File 15 is byte-identical
// to file 0 (train interior, already shipped). Fab Bank Interior
// and Unity Japan Office are library-only, no files. Provenance/
// licences: ASSET-LICENCES.md.
//
// Sources are extracted under out/interior-src/ (kept out of git).
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync,
  statSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,weld,unpartition,textureCompress,
  mergeDocuments} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..')
const src = join(root,'out/interior-src')
const parts = join(root,'out/interior-assets/parts')
mkdirSync(parts,{recursive:true})

// ---- source extraction (only if not already extracted) ---------------
const dl = join(process.env.HOME,'workspace/browser_downloads',
  'sess-1681983835')
const sevenZip = join(process.env.HOME,'workspace/tools/7z/7zz')
const findDl = suffix => {
  const hit = readdirSync(dl).find(f => f.endsWith(suffix))
  if (!hit) throw Error(`download not found: *${suffix} in ${dl}`)
  return join(dl,hit)
}
const unzip = (file,dest) => {
  mkdirSync(dest,{recursive:true})
  execFileSync('unzip',['-o','-q',file,'-d',dest])
}
const unrar = (file,dest) => {
  mkdirSync(dest,{recursive:true})
  execFileSync(sevenZip,['x','-y','-o'+dest,file],{stdio:'ignore'})
}
if (!existsSync(join(src,'12/source'))) {
  unzip(findDl('12-free-london-skyscraper.zip'),join(src,'12'))
  unrar(join(src,'12/source/LONDON SKYSCRAPER.rar'),join(src,'12/source'))
}
if (!existsSync(join(src,'13/scene.gltf')))
  unzip(findDl('13-palau_moja._salo_del_vigata..zip'),join(src,'13'))
if (!existsSync(join(src,'14/inner'))) {
  unzip(findDl('14-vintage-living-room.zip'),join(src,'14'))
  unzip(join(src,'14/source/vintage_living_room.zip'),join(src,'14/inner'))
}
if (!existsSync(join(src,'16/source/station.blend')))
  unzip(findDl('16-metrosubway-station-interior.zip'),join(src,'16'))
if (!existsSync(join(src,'17/lobby.glb'))) {
  mkdirSync(join(src,'17'),{recursive:true})
  execFileSync('cp',[findDl('17-building_lobby_after_hours.glb'),
    join(src,'17/lobby.glb')])
}
if (!existsSync(join(src,'18/[MySimsWorld]LibraryHall.blend')))
  unrar(findDl('18-_MySimsWorld_LibraryHall.rar'),join(src,'18'))

// ---- Blender half -----------------------------------------------------
const blender = process.env.BLENDER ||
  join(process.env.HOME,'workspace/tools/bin/blender')
execFileSync(blender,['-b','--factory-startup','-noaudio','--python',
  join(root,'scripts/interior-assets.py')],{stdio:'inherit'})

// ---- merge + optimize -------------------------------------------------
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,
    'meshopt.decoder':MeshoptDecoder})
const partNames = readdirSync(parts).filter(f => f.endsWith('.glb')).sort()
if (!partNames.length) throw Error('no slice parts built')
const doc = await io.read(join(parts,partNames[0]))
for (const name of partNames.slice(1))
  mergeDocuments(doc,await io.read(join(parts,name)))
{
  const scenes = doc.getRoot().listScenes()
  const main = doc.getRoot().getDefaultScene() || scenes[0]
  for (const scene of scenes) {
    if (scene === main) continue
    for (const child of scene.listChildren()) main.addChild(child)
    scene.dispose()
  }
}
await doc.transform(dedup(),prune(),weld(),unpartition(),
  textureCompress({encoder:sharp,targetFormat:'webp',
    resize:[512,512],quality:82}),
  meshopt({encoder:MeshoptEncoder,level:'high',
    quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
const glb = await io.writeBinary(doc)
const stats = {bytes:glb.length,tris:0,slices:{},
  meshes:doc.getRoot().listMeshes().length,
  textures:doc.getRoot().listTextures().length}
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue
  let tris = 0
  for (const prim of mesh.listPrimitives())
    tris += (prim.getIndices()?.getCount() ??
      prim.getAttribute('POSITION').getCount())/3
  stats.tris += tris
  const slice = node.getName().split('.')[0]
  stats.slices[slice] = (stats.slices[slice] || 0) + Math.round(tris)
}
stats.tris = Math.round(stats.tris)

// ---- Palau Moja point cloud -------------------------------------------
// 4,606,993 coloured points, no mesh. Apply the root matrix
// (scale 1.2617, source z -> up), voxel-downsample to <=15k points,
// normalise to an 11 m-wide exhibit volume, base at y=0.
const palau = (() => {
  const gltf = JSON.parse(readFileSync(join(src,'13/scene.gltf'),'utf8'))
  const bin = readFileSync(join(src,'13/scene.bin'))
  const m = gltf.nodes[0].matrix
  const raw = []
  for (const mesh of gltf.meshes) for (const prim of mesh.primitives) {
    const read = (accIdx,itemSize) => {
      const acc = gltf.accessors[accIdx]
      const view = gltf.bufferViews[acc.bufferView]
      const off = (view.byteOffset || 0) + (acc.byteOffset || 0)
      return {arr:new Float32Array(bin.buffer,bin.byteOffset + off,
        acc.count * itemSize),count:acc.count}
    }
    const pos = read(prim.attributes.POSITION,3)
    const col = read(prim.attributes.COLOR_0,4)
    for (let i = 0;i < pos.count;i++) {
      const x = pos.arr[i*3],y = pos.arr[i*3+1],z = pos.arr[i*3+2]
      raw.push([m[0]*x + m[4]*y + m[8]*z,
        m[1]*x + m[5]*y + m[9]*z,
        m[2]*x + m[6]*y + m[10]*z,
        col.arr[i*4],col.arr[i*4+1],col.arr[i*4+2]])
    }
  }
  const mn = [1e9,1e9,1e9],mx = [-1e9,-1e9,-1e9]
  for (const p of raw) for (let i = 0;i < 3;i++) {
    mn[i] = Math.min(mn[i],p[i]); mx[i] = Math.max(mx[i],p[i])
  }
  const s = 11/(mx[0] - mn[0])
  const norm = raw.map(p => [(p[0] - (mn[0] + mx[0])/2)*s,
    (p[1] - mn[1])*s,(p[2] - (mn[2] + mx[2])/2)*s,p[3],p[4],p[5]])
  let kept = norm
  for (let voxel = 0.08;voxel < 1;voxel *= 1.25) {
    const seen = new Set(); kept = []
    for (const p of norm) {
      const key = p.slice(0,3).map(v => Math.floor(v/voxel)).join(',')
      if (seen.has(key)) continue
      seen.add(key); kept.push(p)
    }
    if (kept.length <= 15000) break
  }
  const posArr = new Float32Array(kept.length*3)
  const colArr = new Uint8Array(kept.length*3)
  kept.forEach((p,i) => {
    posArr.set(p.slice(0,3),i*3)
    colArr.set(p.slice(3).map(v => Math.round(Math.min(1,v)*255)),i*3)
  })
  const dim = [0,1,2].map(i => +((mx[i] - mn[i])*s).toFixed(2))
  console.log('palau points',raw.length,'->',kept.length,'dim',dim)
  return {count:kept.length,dim,
    pos:Buffer.from(posArr.buffer).toString('base64'),
    col:Buffer.from(colArr.buffer).toString('base64')}
})()
stats.palauPoints = palau.count
console.log('interior assets',stats)
if (stats.tris > 30000) throw Error('slices over 30k tri budget')
if (glb.length > 1_200_000) throw Error('interior chunk over 1.2 MB')

const b64 = s => '[' + s.match(/.{1,120}/g)
  .map(x => `'${x}'`).join(',\n') + '].join(\'\')'
const body = `// Generated by scripts/interior-assets.mjs - do not edit by hand.
// Sourced interior slices (London lobby, after-hours lobby, library
// hall bays, vintage lounge, metro station props) plus the Palau
// Moja hall point-cloud scan, lazy-loaded by interiors.js near a
// landmark room and by subway.js underground. Provenance/licences:
// ASSET-LICENCES.md (Palau Moja CC-BY-4.0, Giravolt).
// Regenerate with node scripts/interior-assets.mjs (sources under
// out/interior-src/ + browser_downloads/sess-1681983835).
export const INTERIOR_ASSET_STATS = ${JSON.stringify(stats)}
export const PALAU_POINTS = {count:${palau.count},
  dim:${JSON.stringify(palau.dim)},
  pos:${b64(palau.pos)},
  col:${b64(palau.col)}}
export const INTERIOR_ASSETS_GLB =
${b64(Buffer.from(glb).toString('base64'))}
`
const dest = join(root,'src/expansion/interior-assets.js')
writeFileSync(dest,body)
console.log('wrote',dest,(statSync(dest).size/1024).toFixed(0),'KB')

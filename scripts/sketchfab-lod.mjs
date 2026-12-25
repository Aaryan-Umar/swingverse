// Extracts light LOD slices from the Dec 23 Sketchfab packs into a
// compact lazy chunk (same quantized vertex-colour format as
// scripts/nyc-props.mjs). Raw packs are far too heavy to ship
// (cars 69k tris/39 textures, props 70k/90 textures, NY Blvd 748k,
// dirty subway 217k, MD-902 80k); only decimated silhouettes with
// material-name colours are kept, procedural fallbacks retained.
// Sources: ~/workspace/browser_downloads/sess-1270160152/*.glb
// Run: node scripts/sketchfab-lod.mjs
import {writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {NodeIO} from '@gltf-transform/core'
import {MeshoptSimplifier} from 'meshoptimizer'

const root = join(dirname(fileURLToPath(import.meta.url)),'..')
const SRC = join(homedir(),'workspace/browser_downloads/sess-1270160152')
const CAR = 'browser-download-20261223T202742.748287784Z-1-generic_passenger_car_pack.glb'
const PROPS = 'browser-download-20261223T203038.322521854Z-6-city_props_collection_volume_1.glb'

// name -> {file, node matcher, target tris, colour by material name}
const WANT = {
  lodCompact:{file:CAR,match:/^Compact Body_|^Wheel_C/,tris:1100,
    colour:m=>/Glass/.test(m)?[0.05,0.08,0.12]:/Wheel/.test(m)?[0.03,0.03,0.035]:
      /Optics/.test(m)?[0.85,0.88,0.8]:[0.72,0.16,0.14]},
  lodDumpster:{file:PROPS,match:/^(Dumpster_|Lid)/,tris:700,colour:()=>[0.18,0.32,0.24]},
  lodHydrant:{file:PROPS,match:/^FireHydrant_/,tris:520,colour:()=>[0.72,0.14,0.1]},
  lodTrash:{file:PROPS,match:/^TrashCanLarge_/,tris:420,colour:()=>[0.2,0.34,0.26]},
}

const io = new NodeIO()
await MeshoptSimplifier.ready
const docs = {}
async function doc(file){ return docs[file] ??= await io.read(join(SRC,file)) }

// World matrix per node (column-major), via parent chain.
function worldMatrices(rootNode){
  const map = new Map()
  const mul=(a,b)=>{const o=new Array(16).fill(0)
    for(let c=0;c<4;c++)for(let r=0;r<4;r++)
      for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o}
  const walk=(n,parent)=>{
    const t=n.getTranslation(),q=n.getRotation(),s=n.getScale()
    const [x,y,z,w]=q
    const r=[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,
      2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,
      2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,0,0,0,1]
    const local=mul([1,0,0,0,0,1,0,0,0,0,1,0,t[0],t[1],t[2],1],
      mul(r,[s[0],0,0,0,0,s[1],0,0,0,0,s[2],0,0,0,0,1]))
    const world=mul(parent,local); map.set(n,world)
    for(const c of n.listChildren()) walk(c,world)
  }
  const ident=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
  for(const n of rootNode.listChildren()) walk(n,ident)
  return map
}
const xform=(m,[x,y,z])=>[m[0]*x+m[4]*y+m[8]*z+m[12],
  m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]]
const xnorm=(m,[x,y,z])=>{const v=[m[0]*x+m[4]*y+m[8]*z,
  m[1]*x+m[5]*y+m[9]*z,m[2]*x+m[6]*y+m[10]*z]
  const l=Math.hypot(...v)||1;return v.map(c=>c/l)}

const out = {}
for (const [name,spec] of Object.entries(WANT)) {
  const d = await doc(spec.file)
  const scene = d.getRoot().getDefaultScene() ?? d.getRoot().listScenes()[0]
  const mats = worldMatrices(scene)
  const pos=[],nor=[],col=[],idx=[]
  let rawTris = 0, anchor = null
  for (const node of d.getRoot().listNodes()) {
    if (!node.getMesh() || !spec.match.test(node.getName())) continue
    const m = mats.get(node); if (!m) continue
    for (const prim of node.getMesh().listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL')
      const I = prim.getIndices()
      const count = P.getCount()
      const positions = new Float32Array(count*3)
      const normals = new Float32Array(count*3)
      const tmp=[0,0,0]
      for (let i=0;i<count;i++) {
        P.getElement(i,tmp); positions.set(xform(m,tmp),i*3)
        if (N) { N.getElement(i,tmp); normals.set(xnorm(m,tmp),i*3) }
        else normals.set([0,1,0],i*3)
      }
      // Duplicate node names in the pack (sedan/wagon share Wheel_A):
      // keep only prims near the body anchor.
      const centre=[0,0,0]
      for(let i=0;i<count;i++){centre[0]+=positions[i*3]/count;
        centre[1]+=positions[i*3+1]/count;centre[2]+=positions[i*3+2]/count}
      if(!anchor) anchor=centre
      else if(Math.hypot(centre[0]-anchor[0],centre[2]-anchor[2])>3.4) continue
      let indices = I ? Uint32Array.from(I.getArray())
        : Uint32Array.from({length:count},(_,i)=>i)
      rawTris += indices.length/3
      // Decimate this primitive toward its share of the budget.
      const share = Math.max(60, Math.round(spec.tris*3*
        (indices.length/ (spec.tris*3)) ))
      const target = Math.min(indices.length,
        Math.max(180, Math.round(indices.length*.14/3)*3))
      if (indices.length > target) {
        const [simplified] = MeshoptSimplifier.simplifySloppy(
          indices,positions,3,null,target,.12)
        if (simplified.length >= 3) indices = simplified
      }
      const colour = spec.colour(prim.getMaterial()?.getName() ?? '')
      const base = pos.length/3
      for (let i=0;i<count;i++) {
        pos.push(positions[i*3],positions[i*3+1],positions[i*3+2])
        nor.push(normals[i*3],normals[i*3+1],normals[i*3+2])
        col.push(...colour)
      }
      for (const i of indices) idx.push(base+i)
    }
  }
  // Drop vertices the simplifier orphaned (most of them).
  {
    const used=new Map(),np=[],nn=[],nc=[],ni=[]
    for(const i of idx){
      if(!used.has(i)){used.set(i,np.length/3)
        np.push(pos[i*3],pos[i*3+1],pos[i*3+2])
        nn.push(nor[i*3],nor[i*3+1],nor[i*3+2])
        nc.push(col[i*3],col[i*3+1],col[i*3+2])}
      ni.push(used.get(i))
    }
    pos.length=0;pos.push(...np);nor.length=0;nor.push(...nn)
    col.length=0;col.push(...nc);idx.length=0;idx.push(...ni)
  }
  // Centre on XZ, sit on y=0.
  let min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9]
  for (let i=0;i<pos.length;i+=3) for (let a=0;a<3;a++) {
    min[a]=Math.min(min[a],pos[i+a]); max[a]=Math.max(max[a],pos[i+a])
  }
  const size=[max[0]-min[0],max[1]-min[1],max[2]-min[2]]
  const cx=(min[0]+max[0])/2, cz=(min[2]+max[2])/2
  for (let i=0;i<pos.length;i+=3) {
    pos[i]-=cx; pos[i+1]-=min[1]; pos[i+2]-=cz
  }
  if((name.startsWith('lodCompact')||name.startsWith('lodSedan'))&&Math.max(size[0],size[2])/Math.min(size[0],size[2])<1.6){
    // Pack cars sit at a diagonal yaw; rotate the long axis onto Z.
    let sxx=0,szz=0,sxz=0
    for(let i=0;i<pos.length;i+=3){sxx+=pos[i]**2;szz+=pos[i+2]**2;sxz+=pos[i]*pos[i+2]}
    const theta=.5*Math.atan2(2*sxz,sxx-szz)
    // Principal axis angle in XZ; rotate so it aligns with Z.
    const rot=Math.PI/2-theta,cos=Math.cos(rot),sin=Math.sin(rot)
    for(let i=0;i<pos.length;i+=3){
      const x=pos[i],z=pos[i+2]
      pos[i]=x*cos-z*sin; pos[i+2]=x*sin+z*cos
      const nx=nor[i],nz=nor[i+2]
      nor[i]=nx*cos-nz*sin; nor[i+2]=nx*sin+nz*cos
    }
    let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
    for(let i=0;i<pos.length;i+=3)for(let a=0;a<3;a++){
      mn[a]=Math.min(mn[a],pos[i+a]);mx[a]=Math.max(mx[a],pos[i+a])}
    size[0]=mx[0]-mn[0];size[1]=mx[1]-mn[1];size[2]=mx[2]-mn[2]
    const ccx=(mn[0]+mx[0])/2,ccz=(mn[2]+mx[2])/2
    for(let i=0;i<pos.length;i+=3){pos[i]-=ccx;pos[i+1]-=mn[1];pos[i+2]-=ccz}
    if(size[0]>size[2]){ // length ended on X: swap axes
      for(let i=0;i<pos.length;i+=3){
        ;[pos[i],pos[i+2]]=[pos[i+2],pos[i]]
        ;[nor[i],nor[i+2]]=[nor[i+2],nor[i]]}
      ;[size[0],size[2]]=[size[2],size[0]]
    }
  }
  const extent=Math.max(...size,1e-6), scale=extent/32767
  const q=new Int16Array(pos.length)
  pos.forEach((v,i)=>q[i]=Math.round(v/scale))
  const n8=new Int8Array(nor.length)
  nor.forEach((v,i)=>n8[i]=Math.round(Math.max(-1,Math.min(1,v))*127))
  const c8=new Uint8Array(col.length)
  col.forEach((v,i)=>c8[i]=Math.round(Math.max(0,Math.min(1,v))*255))
  const idxArr = pos.length/3 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx)
  const b64=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64')
  out[name]={size:size.map(v=>+v.toFixed(3)),scale,pos:b64(q),nor:b64(n8),
    col:b64(c8),idx:b64(idxArr),idx32:idxArr instanceof Uint32Array}
  console.log(name,'raw',Math.round(rawTris),'-> lod',idx.length/3,
    'tris size',out[name].size.join('x'))
}
writeFileSync(join(root,'src/expansion/sketchfab-lod-data.js'),
`// Generated by scripts/sketchfab-lod.mjs - do not edit by hand.
// Decimated LOD slices of the Dec 23 Sketchfab packs (generic passenger
// car pack, city props collection); see ASSET-LICENCES.md. Merged,
// quantized vertex-colour geometry, lazy-loaded with the NYC props.
export const SKETCHFAB_LOD = ${JSON.stringify(out)}
`)
console.log('wrote src/expansion/sketchfab-lod-data.js')

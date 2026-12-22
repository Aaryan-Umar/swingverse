// Rendering our own cars (sim in ./own-cars.js): detailed procedural
// models, instanced part by part so a street full of them costs a few
// dozen draw calls, not thousands. No sourced models: CC0 car packs
// are mostly single-mesh with split wheels and a stylised look that
// fights the realistic style, so the bodies are lofted here — varied
// body types and paints inside the exact native envelopes, rolling and
// steering wheels, drivers behind glass, plates, mirrors, trim,
// brake/reverse/indicator/headlight lenses and beams. Cars beyond the
// detailed pool, and parked cars beyond theirs, are instanced
// silhouettes with light dots; the native models are hidden by the
// fleet, which hands its route data and parked list to this module.
import * as T from 'three'
import {createOwnSim,carSpec,dimsOf,buildParkedIndex,parkedNear,STREET_Y}
  from './own-cars.js'

const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const ZERO = new T.Matrix4().makeScale(0,0,0)

// --- geometry helpers -------------------------------------------------
// Merge transformed geometries into one non-indexed geometry, filling
// missing uv/colour so parts can be assembled from boxes and lofts.
function mergeGeos(parts) {
  let total = 0
  const made = parts.map(({geo,matrix,color}) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    if (matrix) g.applyMatrix4(matrix)
    if (!g.attributes.uv)
      g.setAttribute('uv',new T.BufferAttribute(
        new Float32Array(g.attributes.position.count*2),2))
    if (!g.attributes.color) {
      const c = new T.Color(color ?? 0xffffff)
      const arr = new Float32Array(g.attributes.position.count*3)
      for (let i = 0;i < arr.length;i += 3) arr.set([c.r,c.g,c.b],i)
      g.setAttribute('color',new T.BufferAttribute(arr,3))
    }
    total += g.attributes.position.count
    return g
  })
  const out = new T.BufferGeometry()
  for (const name of ['position','normal','uv','color']) {
    const item = made[0].attributes[name].itemSize
    const arr = new Float32Array(total*item)
    let at = 0
    for (const g of made) {
      arr.set(g.attributes[name].array,at)
      at += g.attributes[name].array.length
    }
    out.setAttribute(name,new T.BufferAttribute(arr,item))
  }
  return out
}
const mat4 = (x=0,y=0,z=0,rx=0,ry=0,rz=0,sx=1,sy=sx,sz=sx) =>
  new T.Matrix4().compose(new T.Vector3(x,y,z),
    new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),
    new T.Vector3(sx,sy,sz))
const box = (w,h,d,x=0,y=0,z=0,ry=0,rx=0,rz=0,color) =>
  ({geo:new T.BoxGeometry(w,h,d),matrix:mat4(x,y,z,rx,ry,rz),color})
const cyl = (r,len,x=0,y=0,z=0,rx=0,ry=0,rz=0,seg=14,color) =>
  ({geo:new T.CylinderGeometry(r,r,len,seg),matrix:mat4(x,y,z,rx,ry,rz),color})

// A car body lofted through cross-sections: each section is a rounded
// rectangle ring (half-width hw, y0..y1, slight roof crown) at z.
// Sections are in normalised units (length/width/height fractions) and
// scaled per car, so one geometry serves every car of a style.
// Vertex colour shades the lower body and caps; paint multiplies it.
function loft(sections,{shadeLo=.66,shadeHi=1}={}) {
  const ring = s => {
    const h = s.y1-s.y0, c = s.crown ?? .015
    return [[-.8*s.hw,s.y0],[-s.hw,s.y0+h*.16],[-s.hw,s.y1-h*.2],
      [-.86*s.hw,s.y1],[-.44*s.hw,s.y1+c],[.44*s.hw,s.y1+c],
      [.86*s.hw,s.y1],[s.hw,s.y1-h*.2],[s.hw,s.y0+h*.16],[.8*s.hw,s.y0]]
  }
  const pos = [], col = [], uv = [], idx = []
  const rings = sections.map(ring), R = rings[0].length
  sections.forEach((s,i) => {
    rings[i].forEach(([x,y],j) => {
      pos.push(x,y,s.z)
      const f = clamp((y-s.y0)/Math.max(.001,s.y1-s.y0),0,1)
      const shade = shadeLo+(shadeHi-shadeLo)*f
      col.push(shade,shade,shade)
      uv.push(j/(R-1),s.z+.5)
    })
  })
  for (let i = 0;i < sections.length-1;i++)
    for (let j = 0;j < R;j++) {
      const a = i*R+j, b = i*R+(j+1)%R, c = a+R, d = b+R
      idx.push(a,c,b,b,c,d)
    }
  // End caps as fans round the ring centroid.
  for (const i of [0,sections.length-1]) {
    const s = sections[i], centre = pos.length/3
    pos.push(0,(s.y0+s.y1)/2,s.z); col.push(.8,.8,.8); uv.push(.5,s.z+.5)
    for (let j = 0;j < R;j++) {
      const a = i*R+j, b = i*R+(j+1)%R
      if (i === 0) idx.push(centre,b,a); else idx.push(centre,a,b)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(col,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}
const S = (z,hw,y1,y0=.1) => ({z,hw,y0,y1})

// Lower-body profiles by style (z/half-width/top in fractions).
const BODY = {
  sedan:() => loft([S(-.5,.44,.8),S(-.46,.5,.9),S(-.28,.5,.97),S(0,.5,1),
    S(.28,.5,.97),S(.43,.49,.87),S(.5,.43,.7)]),
  hatch:() => loft([S(-.5,.46,.94),S(-.44,.5,.98),S(-.2,.5,1),S(.1,.5,1),
    S(.3,.5,.96),S(.44,.48,.85),S(.5,.42,.68)]),
  coupe:() => loft([S(-.5,.45,.82),S(-.4,.5,.88),S(-.1,.5,.94),S(.2,.5,.92),
    S(.4,.48,.8),S(.5,.41,.62)]),
  wagon:() => loft([S(-.5,.47,.96),S(-.44,.5,1),S(0,.5,1),S(.3,.5,.97),
    S(.44,.49,.86),S(.5,.43,.7)]),
  suv:() => loft([S(-.5,.48,.98,.14),S(-.44,.5,1,.14),S(0,.5,1,.14),
    S(.32,.5,.98,.14),S(.45,.49,.9,.14),S(.5,.44,.76,.14)]),
  taxi:null, // sedan body, sign on top
  van:() => loft([S(-.5,.48,.97,.12),S(-.3,.5,1,.12),S(.18,.5,1,.12),
    S(.36,.49,.82,.12),S(.47,.46,.58,.12),S(.5,.42,.44,.12)]),
  minivan:() => loft([S(-.5,.47,.95,.11),S(-.3,.5,1,.11),S(.12,.5,1,.11),
    S(.34,.49,.8,.11),S(.46,.45,.55,.11),S(.5,.4,.42,.11)]),
  boxTruck:() => loft([S(.02,.48,.92,.14),S(.18,.5,.98,.14),S(.34,.49,.9,.14),
    S(.46,.46,.66,.14),S(.5,.42,.52,.14)]),
  bus:() => loft([S(-.5,.48,.99,.06),S(-.46,.5,1,.06),S(.4,.5,1,.06),
    S(.49,.48,.96,.06),S(.5,.44,.9,.06)]),
  coach:() => loft([S(-.5,.47,.98,.06),S(-.44,.5,1,.06),S(.38,.5,1,.06),
    S(.48,.47,.92,.06),S(.5,.42,.82,.06)])
}
BODY.taxi = BODY.sedan
// Glasshouse profiles (fractions of total height/length/width).
const GLASS = {
  car:() => loft([{z:-.32,hw:.34,y0:.62,y1:.7},{z:-.26,hw:.39,y0:.62,y1:.94},
    {z:-.06,hw:.4,y0:.62,y1:.99},{z:.12,hw:.4,y0:.62,y1:.98},
    {z:.27,hw:.38,y0:.62,y1:.72}],{shadeLo:.85,shadeHi:1}),
  hatch:() => loft([{z:-.42,hw:.36,y0:.62,y1:.74},{z:-.34,hw:.4,y0:.62,y1:.96},
    {z:-.04,hw:.4,y0:.62,y1:.99},{z:.14,hw:.4,y0:.62,y1:.97},
    {z:.28,hw:.38,y0:.62,y1:.72}],{shadeLo:.85,shadeHi:1}),
  wagon:() => loft([{z:-.42,hw:.38,y0:.6,y1:.82},{z:-.37,hw:.41,y0:.6,y1:.97},
    {z:0,hw:.41,y0:.6,y1:.99},{z:.16,hw:.41,y0:.6,y1:.97},
    {z:.29,hw:.39,y0:.6,y1:.72}],{shadeLo:.85,shadeHi:1}),
  van:() => loft([{z:-.47,hw:.44,y0:.52,y1:.94},{z:0,hw:.45,y0:.52,y1:.96},
    {z:.24,hw:.45,y0:.52,y1:.95},{z:.4,hw:.43,y0:.52,y1:.68}],
    {shadeLo:.85,shadeHi:1}),
  truck:() => loft([{z:.04,hw:.46,y0:.62,y1:.96},{z:.24,hw:.47,y0:.62,y1:.97},
    {z:.4,hw:.45,y0:.62,y1:.72}],{shadeLo:.85,shadeHi:1}),
  bus:() => loft([{z:-.49,hw:.505,y0:.44,y1:.8},{z:.42,hw:.505,y0:.44,y1:.8},
    {z:.5,hw:.47,y0:.44,y1:.76}],{shadeLo:.85,shadeHi:1})
}
const glassFor = style => style === 'bus' || style === 'coach' ? 'bus'
  : style === 'boxTruck' ? 'truck'
  : style === 'van' || style === 'minivan' ? 'van'
  : style === 'hatch' ? 'hatch'
  : style === 'wagon' || style === 'suv' ? 'wagon' : 'car'

// Canvas textures where a document exists (plates, tyre, rim, checker);
// headless tests get plain materials instead.
function canvasTex(w,h,draw) {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d'),w,h)
  const tex = new T.CanvasTexture(c)
  tex.anisotropy = 4; tex.colorSpace = T.SRGBColorSpace
  return tex
}
const plateTex = () => canvasTex(512,512,(g) => {
  const words = ['SWING','KRONOS','SUNSET','MILES','PARKER','QUEENS',
    'BROOKLYN','HARLEM','ASTORIA','MIDTOWN','RIVER','BRIDGE','NIGHT',
    'WEBHEAD','OSCORP','DAILY']
  for (let i = 0;i < 16;i++) {
    const x = (i%4)*128, y = Math.floor(i/4)*128
    g.fillStyle = '#eef1f4'; g.fillRect(x,y,128,128)
    g.fillStyle = '#1d4e89'; g.fillRect(x,y,128,26)
    g.fillStyle = '#fff'; g.font = 'bold 15px system-ui'
    g.textAlign = 'center'; g.fillText(words[i],x+64,y+18)
    g.fillStyle = '#17202b'; g.font = 'bold 34px system-ui'
    g.fillText('K'+(100+i*37)%900+'-'+String.fromCharCode(65+i%26)+
      String.fromCharCode(65+(i*7)%26),x+64,y+78)
    g.strokeStyle = '#94a3b8'; g.strokeRect(x+2,y+2,124,124)
  }
})
const tyreTex = () => canvasTex(128,64,(g,w,h) => {
  g.fillStyle = '#17181a'; g.fillRect(0,0,w,h)
  g.fillStyle = '#232529'
  for (let x = 0;x < w;x += 8) g.fillRect(x,4,4,h-8)
  g.fillStyle = '#101112'; g.fillRect(0,0,w,5); g.fillRect(0,h-5,w,5)
})
const rimTex = () => canvasTex(128,128,(g) => {
  g.clearRect(0,0,128,128)
  g.fillStyle = '#2a2c30'; g.beginPath(); g.arc(64,64,62,0,7); g.fill()
  g.fillStyle = '#c8ccd2'
  for (let i = 0;i < 5;i++) {
    g.save(); g.translate(64,64); g.rotate(i*Math.PI*2/5)
    g.fillRect(-7,-58,14,52); g.restore()
  }
  g.beginPath(); g.arc(64,64,17,0,7); g.fill()
  g.fillStyle = '#6b7280'; g.beginPath(); g.arc(64,64,7,0,7); g.fill()
})
const checkerTex = () => canvasTex(128,16,(g,w,h) => {
  for (let x = 0;x < w;x += 8) for (let y = 0;y < h;y += 8) {
    g.fillStyle = ((x+y)/8)%2 ? '#111' : '#f5f5f5'; g.fillRect(x,y,8,8)
  }
})

export function createOwnTraffic(ctx,{cars,positions,parked=[],shared}) {
  const low = !!ctx.low
  const D = low ? 38 : 64          // detailed moving pool
  const P = low ? 20 : 40          // detailed parked pool
  const SLOTS = D+P
  const sim = createOwnSim({cars,positions,shared,detailedCap:D,
    farCap:low ? 380 : 640})
  const parkedIndex = buildParkedIndex(parked)
  const group = new T.Group(); group.name = 'Own cars'
  ctx.scene.add(group)

  const paintMat = new T.MeshPhysicalMaterial({vertexColors:true,
    metalness:.14,roughness:.42,clearcoat:.5,clearcoatRoughness:.3,
    emissive:0x07090c})
  const glassMat = new T.MeshPhysicalMaterial({vertexColors:true,
    color:0x7d94a8,metalness:.1,roughness:.06,transparent:true,
    opacity:.52,depthWrite:false,emissive:0x14202c})
  const trimMat = new T.MeshStandardMaterial({vertexColors:true,
    color:0x22242a,roughness:.82,metalness:.1})
  const chromeMat = new T.MeshStandardMaterial({vertexColors:true,
    color:0xb9bfc7,roughness:.32,metalness:.65})
  const interiorMat = new T.MeshStandardMaterial({vertexColors:true,
    color:0x3d434d,roughness:.95})
  const clothMat = new T.MeshStandardMaterial({vertexColors:true,roughness:.85})
  const skinMat = new T.MeshStandardMaterial({vertexColors:true,roughness:.65})
  const lensMat = new T.MeshBasicMaterial({vertexColors:true,toneMapped:false})
  const tyre = tyreTex(), rim = rimTex(), plates = plateTex()
  const tyreMat = new T.MeshStandardMaterial({...(tyre?{map:tyre}:{}),
    color:tyre ? 0xffffff : 0x17181a,roughness:.96})
  const rimMat = new T.MeshStandardMaterial({...(rim?{map:rim}:{}),
    transparent:!!rim,color:rim ? 0xffffff : 0x9aa0a8,
    roughness:.35,metalness:.6,side:T.DoubleSide})
  const plateMat = new T.MeshBasicMaterial({...(plates?{map:plates}:{}),
    color:plates ? 0xffffff : 0xe8ecf0,toneMapped:false})
  if (plates) plateMat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 plateOff;\n'+shader.vertexShader
      .replace('#include <uv_vertex>',
        '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = vMapUv*.25+plateOff;\n#endif')
  }
  const beamMat = new T.MeshBasicMaterial({color:0xffe2a8,transparent:true,
    opacity:.16,blending:T.AdditiveBlending,depthWrite:false,
    side:T.DoubleSide,fog:false})
  const glowMat = new T.MeshBasicMaterial({color:0xffd9a0,transparent:true,
    opacity:.2,blending:T.AdditiveBlending,depthWrite:false,fog:false})
  const shadowMat = new T.MeshBasicMaterial({color:0x05060a,transparent:true,
    opacity:.36,depthWrite:false})
  const checker = checkerTex()
  if (checker) { checker.wrapS = T.RepeatWrapping; checker.repeat.set(10,1) }
  const checkerMat = new T.MeshBasicMaterial({...(checker?{map:checker}:{}),
    color:checker ? 0xffffff : 0x333333,toneMapped:false})

  // Instanced part registry. Every part has one instance per slot
  // (wheels four); a slot writes ZERO into parts it does not use.
  const parts = {}
  function part(name,geo,mat,cap=SLOTS,order=0) {
    const mesh = new T.InstancedMesh(geo,mat,cap)
    mesh.name = 'Own car '+name
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor = new T.InstancedBufferAttribute(
      new Float32Array(cap*3).fill(1),3)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    mesh.renderOrder = order
    for (let i = 0;i < cap;i++) mesh.setMatrixAt(i,ZERO)
    group.add(mesh)
    return parts[name] = mesh
  }
  for (const style of Object.keys(BODY)) part('body:'+style,BODY[style](),paintMat)
  for (const kind of Object.keys(GLASS)) part('glass:'+kind,GLASS[kind](),glassMat,SLOTS,2)
  // Roof panel, interior tub, dashboard, seats: unit boxes scaled.
  part('roof',mergeGeos([box(1,1,1)]),paintMat)
  part('tub',mergeGeos([box(1,1,1)]),interiorMat)
  part('dash',mergeGeos([box(1,1,1)]),interiorMat)
  part('seats',mergeGeos([
    box(.42,.12,.44,-.38,0,0),box(.42,.62,.12,-.38,.3,-.2),
    box(.42,.12,.44,.38,0,0),box(.42,.62,.12,.38,.3,-.2),
    box(.24,.16,.08,-.38,.68,-.22),box(.24,.16,.08,.38,.68,-.22)]),interiorMat)
  part('busSeats',mergeGeos(Array.from({length:6},(_,r) =>
    [-0.5,0.5].map(x => box(.8,.75,.14,x,.35,-r*.13))).flat()),interiorMat)
  // Driver/passenger: torso, head (with hair cap), arms to the wheel.
  part('torso',mergeGeos([box(.44,.58,.26,0,0,0),box(.5,.16,.28,0,.24,0)]),clothMat)
  part('head',mergeGeos([
    {geo:new T.SphereGeometry(.115,14,10),matrix:mat4(0,0,0,0,0,0,1,1.18,1)},
    {geo:new T.SphereGeometry(.12,14,8,0,Math.PI*2,0,Math.PI*.55),
     matrix:mat4(0,.015,-.012),color:0x333333}]),skinMat)
  part('arms',mergeGeos([
    cyl(.055,.52,-.24,-.08,.24,1.15,0,.5),cyl(.055,.52,.24,-.08,.24,1.15,0,-.5),
    {geo:new T.SphereGeometry(.06,10,8),matrix:mat4(-.17,-.2,.46)},
    {geo:new T.SphereGeometry(.06,10,8),matrix:mat4(.17,-.2,.46)}]),clothMat)
  part('wheel',mergeGeos([
    {geo:new T.TorusGeometry(.19,.026,8,22),matrix:mat4(0,0,0,-.5,0,0)},
    box(.34,.045,.04,0,0,-.01),box(.05,.2,.04,0,-.08,-.01)]),interiorMat)
  part('passTorso',parts.torso.geometry,clothMat)
  part('passHead',parts.head.geometry,skinMat)
  part('busHeads',mergeGeos(Array.from({length:8},(_,i) => ({
    geo:new T.SphereGeometry(.11,10,8),
    matrix:mat4(i%2 ? .5 : -.5,0,-Math.floor(i/2)*.24)}))),skinMat)
  // Trim/chrome in normalised (width, hood, length) coordinates.
  part('trim',mergeGeos([
    box(1.0,.2,.032,0,.27,.5),box(1.0,.2,.032,0,.27,-.5),      // bumpers
    box(.52,.24,.02,0,.58,.505),                               // grille
    box(.04,.12,.86,-.5,.15,0),box(.04,.12,.86,.5,.15,0),      // skirts
    box(.02,.035,.72,-.505,.94,-.02),box(.02,.035,.72,.505,.94,-.02), // beltline
    box(.015,.62,.006,-.502,.62,.14),box(.015,.62,.006,.502,.62,.14),
    box(.015,.62,.006,-.502,.62,-.2),box(.015,.62,.006,.502,.62,-.2),
    box(.3,.1,.02,0,.18,.51),box(.3,.1,.02,0,.18,-.51)         // valances
  ]),trimMat)
  part('chrome',mergeGeos([
    box(.5,.045,.02,0,.66,.515),box(.5,.045,.02,0,.52,.515),    // grille slats
    box(.02,.035,.09,-.508,.84,.02),box(.02,.035,.09,.508,.84,.02),
    box(.02,.035,.09,-.508,.84,-.3),box(.02,.035,.09,.508,.84,-.3),
    cyl(.035,.09,.32,.14,-.52,Math.PI/2,0,0)                   // exhaust
  ]),chromeMat)
  part('mirrors',mergeGeos([
    box(.12,.04,.04,-.55,0,0),box(.12,.04,.04,.55,0,0),
    box(.06,.14,.1,-.62,.02,0),box(.06,.14,.1,.62,.02,0)]),paintMat)
  const lensPair = (y,z,w=.24,h=.1) => mergeGeos([
    box(w,h,.018,-.33,y,z),box(w,h,.018,.33,y,z)])
  part('headlights',lensPair(.62,.5,.26,.11),lensMat)
  part('taillights',lensPair(.68,-.5,.27,.1),lensMat)
  part('indicatorR',mergeGeos([box(.07,.09,.018,.46,.62,.5),
    box(.07,.09,.018,.46,.68,-.5)]),lensMat)
  part('indicatorL',mergeGeos([box(.07,.09,.018,-.46,.62,.5),
    box(.07,.09,.018,-.46,.68,-.5)]),lensMat)
  part('reverse',mergeGeos([box(.11,.07,.018,-.2,.56,-.505),
    box(.11,.07,.018,.2,.56,-.505)]),lensMat)
  part('sign',mergeGeos([box(.54,.17,.24,0,.09,0),box(.4,.05,.18,0,0,0)]),lensMat)
  part('destSign',mergeGeos([box(.62,.2,.04,0,0,0)]),lensMat)
  part('stripe',mergeGeos([box(.02,.14,.96,-.505,.42,0),
    box(.02,.14,.96,.505,.42,0)]),checkerMat)
  part('spoiler',mergeGeos([box(.8,.035,.16,0,.1,0),
    box(.05,.13,.07,-.3,.05,0),box(.05,.13,.07,.3,.05,0)]),paintMat)
  part('rails',mergeGeos([box(.05,.05,1,-.36,.05,0),
    box(.05,.05,1,.36,.05,0)]),chromeMat)
  part('fin',mergeGeos([box(.03,.09,.22,0,.035,0,0,-.25,0)]),paintMat)
  part('truckBox',mergeGeos([box(1,1,1),
    box(.02,.92,.02,0,0,-.51),box(.9,.03,.02,0,.3,-.51)]),paintMat)
  part('roofPod',mergeGeos([box(.55,.14,1.6)]),chromeMat)
  // Plates, front and rear, with a per-instance atlas offset.
  const plateGeoF = new T.PlaneGeometry(.46,.12)
  const plateGeoR = new T.PlaneGeometry(.46,.12)
  plateGeoR.rotateY(Math.PI)
  const uvR = plateGeoR.attributes.uv
  for (let i = 0;i < uvR.count;i++) uvR.setX(i,1-uvR.getX(i))
  for (const [name,geo] of [['plateF',plateGeoF],['plateR',plateGeoR]]) {
    const mesh = part(name,geo,plateMat)
    mesh.geometry = geo.clone()
    mesh.geometry.setAttribute('plateOff',
      new T.InstancedBufferAttribute(new Float32Array(SLOTS*2),2)
        .setUsage(T.DynamicDrawUsage))
  }
  // Wheels: tyre, rim faces, dark arch disc behind.
  part('tyre',mergeGeos([{geo:new T.CylinderGeometry(1,1,1,22),
    matrix:mat4(0,0,0,0,0,Math.PI/2)}]),tyreMat,SLOTS*4)
  part('rim',mergeGeos([
    {geo:new T.CircleGeometry(.62,22),matrix:mat4(.51,0,0,0,Math.PI/2,0)},
    {geo:new T.CircleGeometry(.62,22),matrix:mat4(-.51,0,0,0,-Math.PI/2,0)}
  ]),rimMat,SLOTS*4)
  part('arch',mergeGeos([
    {geo:new T.CircleGeometry(1.16,20),matrix:mat4(0,0,0,0,Math.PI/2,0)}
  ]),trimMat,SLOTS*4)
  // Shadow blob, headlight beams and road glow.
  const shadowGeo = new T.CircleGeometry(1,24); shadowGeo.rotateX(-Math.PI/2)
  part('shadow',shadowGeo,shadowMat,SLOTS,1)
  const cone = x => ({geo:new T.ConeGeometry(.5,8,18,1,true),
    matrix:mat4(x,0,4,-Math.PI/2,0,0)})
  part('beam',mergeGeos([cone(-.62),cone(.62)]),beamMat,SLOTS,3)
  const glowGeo = new T.CircleGeometry(1,24); glowGeo.rotateX(-Math.PI/2)
  part('glow',glowGeo,glowMat,SLOTS,3)
  // Far silhouettes: car and tall variants, plus light dots.
  const farCar = mergeGeos([
    {geo:loft([S(-.5,.46,.6,.08),S(-.44,.5,.64,.08),S(.3,.5,.64,.08),
      S(.5,.43,.48,.08)]),color:0xffffff},
    {geo:loft([{z:-.36,hw:.4,y0:.6,y1:.72},{z:-.28,hw:.42,y0:.6,y1:.98},
      {z:.14,hw:.42,y0:.6,y1:.97},{z:.3,hw:.4,y0:.6,y1:.68}]),
     color:0x2c3844}])
  const farTall = mergeGeos([
    {geo:loft([S(-.5,.48,.99,.05),S(.42,.5,1,.05),S(.5,.44,.86,.05)]),
     color:0xffffff},
    {geo:loft([{z:-.48,hw:.505,y0:.5,y1:.8},{z:.44,hw:.505,y0:.5,y1:.8}]),
     color:0x2c3844}])
  const farCap = low ? 380 : 640, parkedFarCap = low ? 320 : 560
  const farParts = {}
  function farPart(name,geo,mat,cap) {
    const mesh = new T.InstancedMesh(geo,mat,cap)
    mesh.name = 'Own far '+name
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor = new T.InstancedBufferAttribute(
      new Float32Array(cap*3).fill(1),3)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    mesh.count = 0
    group.add(mesh)
    return farParts[name] = mesh
  }
  farPart('car',farCar,paintMat,farCap)
  farPart('tall',farTall,paintMat,farCap)
  farPart('head',lensPair(.42,.5,.26,.1),lensMat,farCap)
  farPart('tail',lensPair(.46,-.5,.28,.1),lensMat,farCap)
  farPart('parkedCar',farCar,paintMat,parkedFarCap)
  farPart('parkedTall',farTall,paintMat,parkedFarCap)

  // Slot bookkeeping: stable slots per car, wheel roll integrated in
  // the view so admission never snaps a wheel.
  const slotOf = new Map(), slotKey = new Array(SLOTS).fill(null)
  const wheelAngle = new Float64Array(SLOTS)
  const specCache = new Map()
  const specOf = (car,id,parkedCar) => {
    const key = (parkedCar ? 'p' : 'm')+id
    let spec = specCache.get(key)
    if (!spec) specCache.set(key,spec = carSpec(car,id,{parked:parkedCar}))
    return spec
  }
  const tmpM = new T.Matrix4(), tmpL = new T.Matrix4()
  const tmpQ = new T.Quaternion(), tmpE = new T.Euler()
  const tmpV = new T.Vector3(), tmpS = new T.Vector3(), tmpC = new T.Color()
  function write(mesh,slot,carMat,x,y,z,rx,ry,rz,sx,sy,sz) {
    tmpL.compose(tmpV.set(x,y,z),
      tmpQ.setFromEuler(tmpE.set(rx,ry,rz)),tmpS.set(sx,sy,sz))
    mesh.setMatrixAt(slot,tmpM.multiplyMatrices(carMat,tmpL))
  }
  function colour(mesh,slot,hex,scale=1) {
    tmpC.setHex(hex).multiplyScalar(scale)
    mesh.instanceColor.setXYZ(slot,tmpC.r,tmpC.g,tmpC.b)
  }
  const LENS = {head:new T.Color(0xfff3d0),tail:new T.Color(0xff2233),
    amber:new T.Color(0xff9500),white:new T.Color(0xffffff),
    sign:new T.Color(0xffc266),dest:new T.Color(0xffb03a)}
  function colourC(mesh,slot,col,scale=1) {
    mesh.instanceColor.setXYZ(slot,col.r*scale,col.g*scale,col.b*scale)
  }
  function zeroSlot(slot) {
    for (const mesh of Object.values(parts)) {
      if (mesh.count === SLOTS*4) {
        for (let k = 0;k < 4;k++) mesh.setMatrixAt(slot*4+k,ZERO)
      } else mesh.setMatrixAt(slot,ZERO)
    }
  }
  for (let slot = 0;slot < SLOTS;slot++) zeroSlot(slot)

  // Static part transforms per spec, built once: a detailed car then
  // costs one matrix multiply a part a frame, not a compose.
  function localsFor(spec) {
    if (spec.locals) return spec.locals
    const d = spec.dims, W = d.w, H = d.h, L = d.len, hood = d.hood
    const tall = spec.style === 'bus' || spec.style === 'coach'
    const cabinZ = d.cabinOff, cabinLen = d.cabinLen || L*.8
    const drv = spec.driver
    const headY = Math.min(H-.26,1.17+Math.max(0,hood-1)*.55)
    const seatX = tall ? -W*.32 : -.38
    const seatZ = cabinZ+cabinLen/2-.62
    const pass = drv?.passenger && !tall
    const plateY = tall || spec.style === 'boxTruck' ? .72 : .5
    const tyreW = tall || spec.style === 'boxTruck' ? .3 : .23
    const arch = []
    for (const fz of [d.axle,-d.axle]) for (const fx of [-1,1])
      arch.push(mat4(fx*(W/2+.004),d.wheelR,fz,0,fx > 0 ? 0 : Math.PI,0,
        d.wheelR,d.wheelR,d.wheelR))
    return spec.locals = {
      body:mat4(0,0,0,0,0,0,W,hood,L),
      glass:mat4(0,0,0,0,0,0,W,H,L),
      roof:mat4(0,H-.015,cabinZ,0,0,0,tall ? 0 : d.cabinW*.8,.045,cabinLen*.66),
      tub:mat4(0,hood*.66,cabinZ,0,0,0,tall ? W*.9 : d.cabinW*.94,hood*.62,cabinLen*.96),
      dash:mat4(0,hood+.02,cabinZ+cabinLen/2-.16,0,0,0,
        tall ? W*.88 : d.cabinW*.94,.2,.36),
      seats:mat4(0,.5,cabinZ-.05,0,0,0,tall ? 0 : 1,1,1),
      busSeats:mat4(0,.55,L*.3,0,0,0,tall ? W*.92 : 0,1.5,L*.82),
      busHeads:mat4(0,1.32,L*.3,0,0,0,tall && drv ? W*.9 : 0,1,L*.8),
      torso:mat4(seatX,headY-.38,seatZ,0,0,0,drv ? 1 : 0,1,1),
      arms:mat4(seatX,headY-.3,seatZ+.1,0,0,0,drv ? 1 : 0,1,1),
      passTorso:mat4(.38,headY-.38,seatZ,0,0,0,pass ? 1 : 0,1,1),
      passHead:mat4(.38,headY,seatZ+.02,0,0,0,pass ? 1 : 0,1,1),
      trim:mat4(0,0,0,0,0,0,W,hood,L),
      chrome:mat4(0,0,0,0,0,0,W,hood,L),
      mirrors:mat4(0,hood+.16,cabinZ+cabinLen/2-.3,0,0,0,W,1,1),
      headlights:mat4(0,0,0,0,0,0,W,hood,L),
      taillights:mat4(0,0,0,0,0,0,W,hood,L),
      indicatorR:mat4(0,0,0,0,0,0,W,hood,L),
      indicatorL:mat4(0,0,0,0,0,0,W,hood,L),
      reverse:mat4(0,0,0,0,0,0,W,hood,L),
      sign:mat4(0,H+.02,cabinZ,0,0,0,spec.taxiSign ? 1 : 0,1,1),
      destSign:mat4(0,H-.58,L/2+.01,0,0,0,tall ? 1.5 : 0,1,1),
      stripe:mat4(0,0,0,0,0,0,W,hood,spec.taxiSign ? L : 0),
      spoiler:mat4(0,hood+.06,-L/2+.2,0,0,0,spec.spoiler ? W*.82 : 0,1,1),
      rails:mat4(0,H+.01,cabinZ,0,0,0,spec.roofRails ? 1 : 0,1,cabinLen*.78),
      fin:mat4(0,H+.01,cabinZ-cabinLen*.34,0,0,0,
        tall || spec.style === 'van' ? 0 : 1,1,1),
      truckBox:mat4(0,(H+hood)/2-.06,-L*.21,0,0,0,
        spec.style === 'boxTruck' ? W*.98 : 0,H-hood+.24,L*.58),
      roofPod:mat4(0,H+.05,-L*.08,0,0,0,tall ? 1 : 0,1,1),
      plateF:mat4(0,plateY,L/2+.035),
      plateR:mat4(0,plateY,-L/2-.035),
      shadow:mat4(0,.028,0,0,0,0,W/2+.2,1,L/2+.24),
      beam:spec.parked ? ZERO : mat4(0,hood*.62,L/2-.05,.05,0,0,W/1.88,1,1),
      glow:spec.parked ? ZERO : mat4(0,.035,L/2+3.1,0,0,0,W*.85,1,2.7),
      arch,headY,seatX,seatZ,tyreW
    }
  }
  const carMat = new T.Matrix4()
  const put = (mesh,slot,local) =>
    mesh.setMatrixAt(slot,tmpM.multiplyMatrices(carMat,local))

  // Draw one detailed car into a slot. `live` carries the sim state
  // for moving cars; parked cars are still, dark and driverless.
  function drawCar(slot,spec,pose,live,time,lamp,dt) {
    const d = spec.dims, yaw = Math.atan2(pose.dx,pose.dz)
    const pitch = clamp(-(live?.accel ?? 0)*.013,-.035,.05)
    const roll = clamp(-(live?.lateralVel ?? 0)*.045 -
      (live?.yawRate ?? 0)*(live?.speed ?? 0)*.005,-.05,.05)
    carMat.compose(tmpV.set(pose.x,STREET_Y,pose.z),
      tmpQ.setFromEuler(tmpE.set(pitch,yaw,roll,'YXZ')),tmpS.set(1,1,1))
    const fresh = slotKey[slot] !== spec.key
    if (fresh) {
      slotKey[slot] = spec.key
      // Clear the previous occupant's body/glass style instances.
      for (const style of Object.keys(BODY)) {
        parts['body:'+style].setMatrixAt(slot,ZERO)
        colour(parts['body:'+style],slot,spec.paint)
      }
      for (const kind of Object.keys(GLASS)) {
        parts['glass:'+kind].setMatrixAt(slot,ZERO)
        colour(parts['glass:'+kind],slot,0xffffff)
      }
      colour(parts.roof,slot,spec.paint)
      colour(parts.mirrors,slot,spec.paint)
      colour(parts.spoiler,slot,spec.paint)
      colour(parts.fin,slot,spec.paint)
      colour(parts.truckBox,slot,spec.style === 'boxTruck' ? 0xe8e6df : spec.paint)
      colour(parts.trim,slot,0xffffff)
      colour(parts.chrome,slot,0xffffff)
      colour(parts.shadow,slot,0xffffff)
      colour(parts.beam,slot,0xffffff)
      colour(parts.glow,slot,0xffffff)
      colour(parts.plateF,slot,0xffffff); colour(parts.plateR,slot,0xffffff)
      const off = [(spec.plate%4)/4,Math.floor(spec.plate/4)/4]
      for (const name of ['plateF','plateR']) {
        const attr = parts[name].geometry.attributes.plateOff
        attr.setXY(slot,off[0],1-.25-off[1]); attr.needsUpdate = true
      }
      const drv = spec.driver
      colour(parts.torso,slot,drv?.shirt ?? 0x333333)
      colour(parts.arms,slot,drv?.shirt ?? 0x333333)
      colour(parts.head,slot,drv?.skin ?? 0x333333)
      colour(parts.passTorso,slot,drv?.passengerShirt ?? 0x333333)
      colour(parts.passHead,slot,drv?.passengerSkin ?? 0x333333)
      colour(parts.busHeads,slot,0xc68642)
      colour(parts.tub,slot,0xffffff); colour(parts.dash,slot,0xffffff)
      colour(parts.seats,slot,0xffffff); colour(parts.busSeats,slot,0xffffff)
      colour(parts.wheel,slot,0xffffff); colour(parts.rails,slot,0xffffff)
      colour(parts.roofPod,slot,0xffffff); colour(parts.stripe,slot,0xffffff)
      for (let k = 0;k < 4;k++) {
        colour(parts.tyre,slot*4+k,0xffffff)
        colour(parts.rim,slot*4+k,[0xffffff,0xd8dce2,0x8f959e][spec.wheelStyle])
        colour(parts.arch,slot*4+k,0x0b0c0e)
      }
    }
    const loc = localsFor(spec)
    put(parts['body:'+spec.style],slot,loc.body)
    put(parts['glass:'+glassFor(spec.style)],slot,loc.glass)
    for (const name of ['roof','tub','dash','seats','busSeats','busHeads',
        'torso','arms','passTorso','passHead','trim','chrome','mirrors',
        'headlights','taillights','indicatorR','indicatorL','reverse',
        'sign','destSign','stripe','spoiler','rails','fin','truckBox',
        'roofPod','plateF','plateR','shadow','beam','glow'])
      put(parts[name],slot,loc[name])
    // Driver head (looks around while hazards are on) and the wheel.
    write(parts.head,slot,carMat,loc.seatX,loc.headY,loc.seatZ+.02,0,
      live?.hazards ? Math.sin(time*2.2)*.4 : 0,0,spec.driver ? 1 : 0,1,1)
    write(parts.wheel,slot,carMat,loc.seatX,loc.headY-.3,loc.seatZ+.58,0,0,
      (live?.steer ?? 0)*2.2,spec.driver ? 1 : 0,1,1)
    // Wheels roll with rendered speed, front pair steers.
    if (live && dt > 0)
      wheelAngle[slot] += (live.speed-(live.reversing ? .45 : 0))/d.wheelR*dt
    const steer = live?.steer ?? spec.parkedWheelTurn
    let k = 0
    for (const fz of [d.axle,-d.axle]) for (const fx of [-1,1]) {
      const wx = fx*(d.w/2-loc.tyreW/2+.015)
      const wSteer = fz > 0 ? steer : 0
      write(parts.tyre,slot*4+k,carMat,wx,d.wheelR,fz,
        wheelAngle[slot],wSteer,0,loc.tyreW,d.wheelR,d.wheelR)
      write(parts.rim,slot*4+k,carMat,wx,d.wheelR,fz,
        wheelAngle[slot],wSteer,0,loc.tyreW,d.wheelR,d.wheelR)
      put(parts.arch,slot*4+k,loc.arch[k])
      k++
    }
    // Lens brightness: headlights by lamp factor, brake flare,
    // indicators blink, reverse and signs steady.
    const blink = (time*1.7)%1 < .55
    const ind = live?.indicator ?? 0, hazards = live?.hazards
    colourC(parts.headlights,slot,LENS.head,live ? .45+1.7*lamp : .1)
    colourC(parts.taillights,slot,LENS.tail,
      live ? (live.braking ? 2.6 : .55+.8*lamp) : .12)
    colourC(parts.indicatorR,slot,LENS.amber,
      live && blink && (hazards || ind > 0) ? 2.4 : .14)
    colourC(parts.indicatorL,slot,LENS.amber,
      live && blink && (hazards || ind < 0) ? 2.4 : .14)
    colourC(parts.reverse,slot,LENS.white,live?.reverseLight ? 2.2 : .1)
    colourC(parts.sign,slot,LENS.sign,live ? .8+1.2*lamp : .25)
    colourC(parts.destSign,slot,LENS.dest,live ? 1.1+lamp : .2)
  }

  // Parked admission, refreshed as the camera moves: detailed near,
  // silhouettes beyond, both dispersed by the kerbside spacing itself.
  let parkedDetailed = [], parkedFar = [], parkedCentre = null, parkedAt = -9
  function refreshParked(centre,time) {
    if (parkedCentre && time-parkedAt < .45 &&
        Math.hypot(centre.x-parkedCentre.x,centre.z-parkedCentre.z) < 16)
      return false
    parkedCentre = {x:centre.x,z:centre.z}; parkedAt = time
    const nearList = parkedNear(parkedIndex,centre.x,centre.z,345)
      .sort((a,b) => a.dist-b.dist)
    parkedDetailed = nearList.filter(c => c.dist < 128).slice(0,P)
    const detailedIds = new Set(parkedDetailed.map(c => c.id))
    parkedFar = nearList.filter(c => !detailedIds.has(c.id))
      .slice(0,parkedFarCap)
    return true
  }
  const farKeys = new WeakMap()
  function writeFar(meshCar,meshTall,list,poseOfCar,specOfCar,lamp,headMesh,tailMesh) {
    const lampKey = Math.round(lamp*20)
    let ci = 0, ti = 0, hi = 0
    for (const item of list) {
      const spec = specOfCar(item), d = spec.dims, pose = poseOfCar(item)
      const tall = ['bus','coach','boxTruck','van','minivan'].includes(spec.style)
      const mesh = tall ? meshTall : meshCar
      const slot = tall ? ti : ci
      if (slot >= mesh.instanceMatrix.count) continue
      if (tall) ti++; else ci++
      const yaw = Math.atan2(pose.dx,pose.dz)
      tmpL.compose(tmpV.set(pose.x,STREET_Y,pose.z),
        tmpQ.setFromEuler(tmpE.set(0,yaw,0)),tmpS.set(d.w,d.h,d.len))
      mesh.setMatrixAt(slot,tmpL)
      let keys = farKeys.get(mesh)
      if (!keys) farKeys.set(mesh,keys = [])
      if (keys[slot] !== item.id) {
        keys[slot] = item.id
        colour(mesh,slot,spec.paint,headMesh ? 1 : .82)
      }
      if (headMesh && hi < headMesh.instanceMatrix.count) {
        headMesh.setMatrixAt(hi,tmpL)
        tailMesh.setMatrixAt(hi,tmpL)
        let hKeys = farKeys.get(headMesh)
        if (!hKeys) farKeys.set(headMesh,hKeys = [])
        const hKey = item.id*32+lampKey
        if (hKeys[hi] !== hKey) {
          hKeys[hi] = hKey
          colourC(headMesh,hi,LENS.head,.35+1.5*lamp)
          colourC(tailMesh,hi,LENS.tail,.4+.7*lamp)
        }
        hi++
      }
    }
    meshCar.count = ci; meshTall.count = ti
    if (headMesh) { headMesh.count = hi; tailMesh.count = hi }
    for (const mesh of [meshCar,meshTall,headMesh,tailMesh]) {
      if (!mesh) continue
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    }
  }

  let lastTick = null
  function tick(time,dt,camera,playerPos) {
    const centre = shared.player ?? playerPos ?? camera?.position ??
      {x:0,z:0}
    sim.update(time,centre)
    const lamp = clamp(ctx.u?.day?.value?.y ?? .55,0,1)
    beamMat.opacity = .008+.16*lamp
    glowMat.opacity = .02+.2*lamp
    const frameDt = lastTick === null ? 0 : clamp(time-lastTick,0,.1)
    lastTick = time
    // Detailed moving slots, stable per car.
    const wanted = new Set(sim.detailed)
    for (const [id,slot] of [...slotOf])
      if (!wanted.has(id)) { slotOf.delete(id); zeroSlot(slot); slotKey[slot] = null }
    const used = new Set(slotOf.values()), free = []
    for (let slot = 0;slot < D;slot++) if (!used.has(slot)) free.push(slot)
    for (const id of wanted) {
      if (!slotOf.has(id) && free.length) slotOf.set(id,free.pop())
    }
    for (const [id,slot] of slotOf) {
      const spec = specOf(cars[id],id,false); spec.key = 'm'+id
      const s = sim.states.get(id)
      const live = {speed:sim.speedOf(id),accel:s?.accel ?? 0,
        braking:s?.braking ?? sim.nativeMotion(id) > .45,
        indicator:s?.indicator ?? 0,hazards:s?.hazards ?? false,
        reverseLight:s?.reverseLight ?? false,reversing:s?.reversing ?? false,
        steer:s?.steer ?? 0,lateralVel:s?.lateralVel ?? 0,
        yawRate:s?.yawRate ?? 0}
      drawCar(slot,spec,sim.poseOf(id),live,time,lamp,frameDt)
    }
    // Detailed parked slots.
    const parkedChanged = refreshParked(centre,time)
    parkedDetailed.forEach((item,i) => {
      const slot = D+i
      if (slotKey[slot] === 'p'+item.id) return // still, already drawn
      const spec = specOf(item.car,item.id,true); spec.key = 'p'+item.id
      drawCar(slot,spec,{x:item.car.x,z:item.car.z,
        dx:item.car.dx,dz:item.car.dz},null,time,lamp,0)
    })
    for (let i = parkedDetailed.length;i < P;i++) {
      zeroSlot(D+i); slotKey[D+i] = null
    }
    for (const mesh of Object.values(parts)) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    }
    // Far moving every frame; far parked when admission changes.
    writeFar(farParts.car,farParts.tall,sim.far,
      item => sim.poseOf(item.id),
      item => specOf(cars[item.id],item.id,false),
      lamp,farParts.head,farParts.tail)
    if (parkedChanged)
      writeFar(farParts.parkedCar,farParts.parkedTall,parkedFar,
        item => item.car,
        item => specOf(item.car,item.id,true),lamp,null,null)
  }
  ctx.tick(tick)
  return {movers:sim.movers,sim,states:sim.states,tick,group,
    get detailedCount(){ return slotOf.size }}
}

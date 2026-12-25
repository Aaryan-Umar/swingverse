// Rendering our own cars (sim in ./own-cars.js): detailed procedural
// models, instanced part by part so a street full of them costs a few
// dozen draw calls, not thousands. No sourced models: the free car
// packs reachable without an account (Polyfork CC BY, Kenney/Quaternius
// CC0) are low-poly and boxy — the exact look being fixed — so the
// bodies are lofted here: varied body types and paints inside the
// exact native envelopes, rolling and steering wheels, drivers behind
// glass, plates, mirrors, trim, brake/reverse/indicator/headlight
// lenses and beams. Cars beyond the detailed pool, and parked cars
// beyond theirs, are instanced far models (paint body + glass/wheel
// trim + light dots); the native models are hidden by the fleet,
// which hands its route data and parked list to this module.
//
// Decision (Nathan, 2026-12-22): embrace the native models. They are
// not baked into the scene — fleet.js builds them per type/LOD
// (motors/car.js curved panels, ~3.4k tris at LOD0, 28 at LOD3, a
// decal sheet with driver/rider/plates/wheel prints, surface kinds
// lit by the city's wash shader, brake/indicator/wheel-roll in the
// bend shader) and poses them by instance matrix, so the sim can
// drive them exactly. Sourced realistic cars (Mint CC0 ~19k tris a
// fused shell, CGTrader/Fab packs needing account/licence checks)
// would fight the painterly city, its lighting and the perf budget;
// free low-poly packs are the boxy look being fixed. The procedural
// renderer below is kept, fixed, behind ctx.ownCarsProcedural.
//
// Why the first version read as black blocks with glowing outlines:
// unused parts were hidden by zeroing ONE scale axis, which leaves a
// full-area plane with degenerate normals — a black slab through
// every cabin (truckBox on non-trucks, sign, spoiler, roof pod...).
// On top of that the city is custom-shaded and gives standard materials only a weak
// hemisphere+sun, with no environment map, so clearcoat paint and
// glass had nothing to reflect and their shade sides went black; the
// glasshouse was a solid near-black interior tub behind unreflective
// transparent glass; bumpers/grille/arches were unlit-black slabs;
// far silhouettes multiplied an already-dark glass vertex colour by
// the paint; and additive beams/glow wrote alpha > 1 into the HDR
// finish pass, whose aura pyramid bloomed a halo round them. The fix
// below: a sky-ambient floor injected into every car material (tinted
// by the surface colour, driven by the atmosphere's day uniform), a
// small PMREM environment for paint/glass/chrome reflections, a lit
// interior with pillars instead of a black tub, body-coloured
// bumpers, split far body/trim, and beams through ctx.beam so their
// alpha means what the finish pass expects.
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
// ring (half-width hw, y0..y1, slight roof crown, optional top taper
// for tumblehome) at z. Fourteen points a ring — rocker tuck, flat
// flank, shoulder roll, crown — so panels shade as curves, not slabs.
// Sections are in normalised units (length/width/height fractions) and
// scaled per car, so one geometry serves every car of a style.
// Vertex colour shades the lower body and caps; paint multiplies it.
function loft(sections,{shadeLo=.8,shadeHi=1}={}) {
  const ring = s => {
    const h = s.y1-s.y0, c = s.crown ?? .012, t = (s.top ?? 1)*s.hw
    return [[-.7*s.hw,s.y0],[-.93*s.hw,s.y0+h*.06],[-s.hw,s.y0+h*.3],
      [-s.hw,s.y1-h*.34],[-.97*s.hw,s.y1-h*.14],[-.85*t,s.y1-h*.015],
      [-.48*t,s.y1+c],[.48*t,s.y1+c],[.85*t,s.y1-h*.015],
      [.97*s.hw,s.y1-h*.14],[s.hw,s.y1-h*.34],[s.hw,s.y0+h*.3],
      [.93*s.hw,s.y0+h*.06],[.7*s.hw,s.y0]]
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
    pos.push(0,(s.y0+s.y1)/2,s.z); col.push(.94,.94,.94); uv.push(.5,s.z+.5)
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
const G = (z,hw,y1,y0=.62) => ({z,hw,y0,y1,top:.8})
const GLASS = {
  car:() => loft([G(-.32,.34,.7),G(-.27,.39,.93),G(-.18,.4,.98),
    G(.02,.4,.99),G(.14,.4,.97),G(.27,.38,.72)],{shadeLo:.9,shadeHi:1}),
  hatch:() => loft([G(-.42,.36,.74),G(-.35,.4,.95),G(-.2,.4,.99),
    G(.04,.4,.99),G(.16,.4,.96),G(.28,.38,.72)],{shadeLo:.9,shadeHi:1}),
  wagon:() => loft([G(-.42,.38,.82,.6),G(-.38,.41,.96,.6),G(-.2,.41,.99,.6),
    G(.06,.41,.99,.6),G(.18,.41,.96,.6),G(.29,.39,.72,.6)],
    {shadeLo:.9,shadeHi:1}),
  van:() => loft([G(.02,.45,.95,.52),G(.16,.45,.96,.52),G(.28,.45,.93,.52),
    G(.42,.43,.66,.52)],{shadeLo:.9,shadeHi:1}),
  minivan:() => loft([G(-.47,.44,.94,.52),G(-.2,.45,.96,.52),G(.1,.45,.96,.52),
    G(.26,.45,.94,.52),G(.4,.43,.68,.52)],{shadeLo:.9,shadeHi:1}),
  truck:() => loft([G(.04,.46,.96),G(.16,.47,.97),G(.3,.46,.9),G(.4,.45,.72)],
    {shadeLo:.9,shadeHi:1}),
  bus:() => loft([{z:-.49,hw:.505,y0:.44,y1:.8,top:.97},
    {z:.42,hw:.505,y0:.44,y1:.8,top:.97},
    {z:.5,hw:.47,y0:.44,y1:.76,top:.97}],{shadeLo:.9,shadeHi:1})
}
const glassFor = style => style === 'bus' || style === 'coach' ? 'bus'
  : style === 'boxTruck' ? 'truck'
  : style === 'van' ? 'van' : style === 'minivan' ? 'minivan'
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
const tyreTex = () => canvasTex(256,64,(g,w,h) => {
  g.fillStyle = '#222428'; g.fillRect(0,0,w,h)
  g.strokeStyle = '#101114'; g.lineWidth = 5
  for (let x = -16;x < w+16;x += 16) {
    g.beginPath(); g.moveTo(x,6); g.lineTo(x+10,h/2); g.lineTo(x,h-6); g.stroke()
  }
  g.fillStyle = '#2e3036'; g.fillRect(0,0,w,4); g.fillRect(0,h-4,w,4)
  g.fillStyle = '#17181b'; g.fillRect(0,h/2-2,w,4)
})
const rimTex = () => canvasTex(256,256,(g) => {
  g.clearRect(0,0,256,256)
  // Dark brake barrel behind bright split spokes and a polished lip.
  g.fillStyle = '#26282d'; g.beginPath(); g.arc(128,128,124,0,7); g.fill()
  g.fillStyle = '#3a3e45'; g.beginPath(); g.arc(128,128,88,0,7); g.fill()
  g.strokeStyle = '#d7dbe1'; g.lineWidth = 13
  g.beginPath(); g.arc(128,128,117,0,7); g.stroke()
  g.fillStyle = '#c9ced6'
  for (let i = 0;i < 5;i++) for (const off of [-.11,.11]) {
    g.save(); g.translate(128,128); g.rotate(i*Math.PI*2/5+off)
    g.beginPath(); g.moveTo(-9,-30); g.lineTo(9,-30); g.lineTo(13,-112)
    g.lineTo(-13,-112); g.closePath(); g.fill(); g.restore()
  }
  g.beginPath(); g.arc(128,128,34,0,7); g.fill()
  g.fillStyle = '#565d68'; g.beginPath(); g.arc(128,128,15,0,7); g.fill()
  g.fillStyle = '#2b2f36'
  for (let i = 0;i < 5;i++) {
    const a = i*Math.PI*2/5
    g.beginPath(); g.arc(128+Math.cos(a)*24,128+Math.sin(a)*24,5,0,7); g.fill()
  }
})
// Paint micro-flake as a roughness variation (procedural, no sourced
// tile needed at this scale): breaks the clearcoat highlight up so
// panels read as painted metal, not coloured plastic.
const flakeTex = () => canvasTex(256,256,(g,w,h) => {
  g.fillStyle = '#8a8a8a'; g.fillRect(0,0,w,h)
  let seed = 1234567
  const rnd = () => (seed = (seed*1103515245+12345)&0x7fffffff)/0x7fffffff
  for (let i = 0;i < 9000;i++) {
    const v = 96+Math.floor(rnd()*84)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.fillRect(rnd()*w,rnd()*h,1.6,1.6)
  }
})
const checkerTex = () => canvasTex(128,16,(g,w,h) => {
  for (let x = 0;x < w;x += 8) for (let y = 0;y < h;y += 8) {
    g.fillStyle = ((x+y)/8)%2 ? '#111' : '#f5f5f5'; g.fillRect(x,y,8,8)
  }
})

// Sky-ambient floor for car materials, from the atmosphere's day
// uniform (x sun elevation, y lamp factor). The custom-shaded city
// bounces sky and street light onto everything; standard materials
// get only the expansion's hemisphere+sun, which left shade sides
// black at dusk. This is that missing bounce, as an irradiance tint:
// bright blue-grey by day, warm at sunset, low blue street bounce at
// night — but never zero, so no panel is a silhouette.
export function carSky(elevation=0,lamp=.55) {
  const day = clamp(elevation*2.4+.28,0,1)
  const dusk = clamp(1-Math.abs(elevation-.02)*4.5,0,1)*(1-day*.55)
  const night = clamp(lamp,0,1)*(1-day)
  const base = [.055+.30*day,.07+.34*day,.11+.38*day]
  base[0] += .17*dusk; base[1] += .05*dusk; base[2] -= .02*dusk
  base[0] += .035*night; base[1] += .03*night; base[2] += .015*night
  return base
}

// Driver head yaw: a glance toward the turn being signalled or steered
// into, instead of staring through the windscreen mid-corner. Hazards
// keep the look-around. Bounded so it reads as a check, not a swivel.
export function driverGlance(live,time=0) {
  if (!live) return 0
  if (live.hazards) return Math.sin(time*2.2)*.4
  const want=(live.steer ?? 0)*.85+(live.indicator ?? 0)*.3
  return Math.max(-.55,Math.min(.55,want))
}

export function createOwnTraffic(ctx,{cars,positions,parked=[],shared}) {
  const low = !!ctx.low
  // Native models by default (see header): this module is then the
  // sim only, and the fleet poses its own instanced models — curved
  // panels, decal sheet, wash lighting, LODs — at the sim's lagged,
  // swerved, reversed poses with brake/indicator state. The
  // procedural renderer below remains as a fallback/comparison
  // behind ctx.ownCarsProcedural.
  if (!ctx.ownCarsProcedural) {
    const sim = createOwnSim({cars,positions,shared,
      detailedCap:low ? 42 : 72,farCap:low ? 380 : 640})
    const group = new T.Group(); group.name = 'Own cars (native models)'
    ctx.scene.add(group)
    const tick = (time,dt,camera,playerPos) => {
      sim.update(time,shared.player ?? playerPos ?? camera?.position ??
        {x:0,z:0})
    }
    ctx.tick(tick)
    return {movers:sim.movers,sim,states:sim.states,tick,group,
      native:true,get detailedCount(){ return sim.detailed.size }}
  }
  const D = low ? 42 : 72          // detailed moving pool
  const P = low ? 24 : 44          // detailed parked pool
  const SLOTS = D+P
  const sim = createOwnSim({cars,positions,shared,detailedCap:D,
    farCap:low ? 380 : 640})
  const parkedIndex = buildParkedIndex(parked)
  const group = new T.Group(); group.name = 'Own cars'
  ctx.scene.add(group)

  // Sky-ambient injection: diffuseColor already carries paint x
  // vertex shade x instance colour, so the bounce is tinted by the
  // panel itself and weighted by world up-facing. One shared uniform,
  // updated per tick from the day uniform.
  const skyUniform = {value:new T.Color(...carSky(.08,.75))}
  function skyLit(mat,strength) {
    mat.onBeforeCompile = shader => {
      shader.uniforms.uCarSky = skyUniform
      shader.vertexShader = 'varying vec3 vCarNormal;\n'+shader.vertexShader
        .replace('#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vCarNormal = normalize(mat3(modelMatrix)*
               mat3(instanceMatrix)*normal);
           #else
             vCarNormal = normalize(mat3(modelMatrix)*normal);
           #endif`)
      shader.fragmentShader =
        'uniform vec3 uCarSky;\nvarying vec3 vCarNormal;\n'+
        shader.fragmentShader.replace('#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           reflectedLight.indirectDiffuse += diffuseColor.rgb*uCarSky*
             ${strength.toFixed(2)}*(.58+.42*vCarNormal.y);`)
    }
    mat.customProgramCacheKey = () => 'car-sky-'+strength
    return mat
  }
  const flake = flakeTex()
  if (flake) { flake.wrapS = flake.wrapT = T.RepeatWrapping
    flake.repeat.set(6,3); flake.colorSpace = T.NoColorSpace }
  const paintMat = skyLit(new T.MeshPhysicalMaterial({vertexColors:true,
    metalness:0,roughness:flake ? .66 : .34,
    ...(flake ? {roughnessMap:flake} : {}),
    clearcoat:.75,clearcoatRoughness:.22,envMapIntensity:.55}),1)
  const glassMat = skyLit(new T.MeshPhysicalMaterial({vertexColors:true,
    color:0xa9c2d2,metalness:0,roughness:.13,transparent:true,
    opacity:.55,depthWrite:false,emissive:0x16222e,
    envMapIntensity:.85}),.85)
  const trimMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    color:0x33373f,roughness:.78,metalness:.08}),.95)
  const chromeMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    color:0xa9b1bc,roughness:.38,metalness:.45,envMapIntensity:.75}),.55)
  const interiorMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    color:0x5d646f,roughness:.95}),1.15)
  const clothMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    roughness:.85}),1)
  const skinMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    roughness:.62}),1)
  const lensMat = new T.MeshBasicMaterial({vertexColors:true})
  const tyre = tyreTex(), rim = rimTex(), plates = plateTex()
  if (tyre) { tyre.wrapS = T.RepeatWrapping; tyre.repeat.set(3,1) }
  const tyreMat = skyLit(new T.MeshStandardMaterial({...(tyre?{map:tyre}:{}),
    color:tyre ? 0xffffff : 0x232529,roughness:.96}),.85)
  const rimMat = skyLit(new T.MeshStandardMaterial({...(rim?{map:rim}:{}),
    transparent:!!rim,alphaTest:rim ? .08 : 0,
    color:rim ? 0xffffff : 0xaab0ba,
    roughness:.32,metalness:.45,side:T.DoubleSide,
    envMapIntensity:.7}),.7)
  // A small environment for paint/glass/chrome to reflect: gradient
  // sky, a bright sun patch, dark building slabs and a warm street.
  // Without it clearcoat and glass reflect nothing and read black.
  const envMats = [[paintMat,.55],[glassMat,.85],[chromeMat,.75],[rimMat,.7]]
  let carEnvTex = null
  if (ctx.renderer) try {
    const env = new T.Scene()
    const dome = new T.Mesh(new T.SphereGeometry(50,24,14),
      new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
        vertexShader:'varying vec3 vP; void main(){ vP=position;'+
          ' gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader:'varying vec3 vP; void main(){'+
          ' float h=normalize(vP).y;'+
          ' vec3 c=mix(vec3(.24,.2,.18),vec3(.5,.58,.7),smoothstep(-.25,.65,h));'+
          ' c+=vec3(.5,.34,.2)*pow(max(0.,1.-abs(h-.06)*3.2),2.)*.55;'+
          ' gl_FragColor=vec4(c,1.); }'}))
    env.add(dome)
    const slabMat = new T.MeshBasicMaterial({color:0x4a576c})
    const litMat = new T.MeshBasicMaterial({color:0xaeb9c6})
    for (let i = 0;i < 14;i++) {
      const a = i/14*Math.PI*2, hgt = 14+(i*37%23)
      const slab = new T.Mesh(new T.BoxGeometry(9,hgt,4),
        i%3 ? slabMat : litMat)
      slab.position.set(Math.cos(a)*34,hgt/2-4,Math.sin(a)*34)
      slab.lookAt(0,hgt/2-4,0)
      env.add(slab)
    }
    const sunPatch = new T.Mesh(new T.CircleGeometry(7,20),
      new T.MeshBasicMaterial({color:new T.Color(4.2,3.1,2)}))
    sunPatch.position.set(-28,17,-30); sunPatch.lookAt(0,0,0)
    env.add(sunPatch)
    const pmrem = new T.PMREMGenerator(ctx.renderer)
    carEnvTex = pmrem.fromScene(env,.05).texture
    for (const [mat] of envMats) mat.envMap = carEnvTex
    pmrem.dispose()
  } catch { /* headless or no GL: sky-ambient floor still applies */ }
  const plateMat = new T.MeshBasicMaterial({...(plates?{map:plates}:{}),
    color:plates ? 0xf2f4f6 : 0xe8ecf0})
  if (plates) plateMat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 plateOff;\n'+shader.vertexShader
      .replace('#include <uv_vertex>',
        '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = vMapUv*.25+plateOff;\n#endif')
  }
  plateMat.customProgramCacheKey = () => 'car-plate'
  // Beams/glow through ctx.beam when the stage provides it, so their
  // alpha encodes shaft strength for the finish pass instead of
  // additive alpha > 1 blooming a halo round the whole car.
  // Vertex colours fade the beam/glow geometry to black at its
  // edges (additive black is invisible). Uniform opacity gave
  // hard-edged cones and discs on the asphalt.
  const beamMat = new T.MeshBasicMaterial({color:0xffe2a8,transparent:true,
    opacity:.07,blending:T.AdditiveBlending,depthWrite:false,
    side:T.DoubleSide,fog:false,vertexColors:true})
  const glowMat = new T.MeshBasicMaterial({color:0xffd9a0,transparent:true,
    opacity:.06,blending:T.AdditiveBlending,depthWrite:false,fog:false,
    vertexColors:true})
  const beamCustom = !!ctx.beam
  if (beamCustom) { ctx.beam(beamMat); ctx.beam(glowMat) }
  const beamBase = new T.Color(0xffe2a8), glowBase = new T.Color(0xffd9a0)
  const shadowMat = new T.MeshBasicMaterial({color:0x0a0c14,transparent:true,
    opacity:.3,depthWrite:false})
  // Per-vertex alpha (aFade) so the contact shadow melts into the
  // road instead of ending in a hard ellipse.
  shadowMat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float aFade;\nvarying float vFade;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvFade = aFade;')
    shader.fragmentShader = 'varying float vFade;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.a *= vFade;')
  }
  shadowMat.customProgramCacheKey = () => 'car-shadow-fade'
  const checker = checkerTex()
  if (checker) { checker.wrapS = T.RepeatWrapping; checker.repeat.set(10,1) }
  const checkerMat = new T.MeshBasicMaterial({...(checker?{map:checker}:{}),
    color:checker ? 0xffffff : 0x333333})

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
  // Roof panel (lofted cap, not a slab), interior, seats.
  part('roof',loft([S(-.5,.4,.5,0),S(-.36,.5,1,0),S(.36,.5,1,0),
    S(.5,.4,.5,0)]),paintMat)
  // Pillars + roof rails in glasshouse fractions (width, height,
  // length): they break the glass into windows so the cabin reads as
  // a car interior, not one black slab. Zero-scaled for tall styles.
  part('pillars',mergeGeos([
    box(.028,.44,.045,-.39,.79,.21,0,-.62,0),box(.028,.44,.045,.39,.79,.21,0,-.62,0),
    box(.03,.37,.035,-.405,.8,-.03),box(.03,.37,.035,.405,.8,-.03),
    box(.04,.42,.06,-.39,.79,-.25,0,.58,0),box(.04,.42,.06,.39,.79,-.25,0,.58,0),
    box(.045,.04,.54,-.355,.985,-.02),box(.045,.04,.54,.355,.985,-.02)
  ]),paintMat)
  part('tub',mergeGeos([box(1,1,1)]),interiorMat)
  part('dash',mergeGeos([box(1,1,1),
    box(.3,.07,.2,-.3,.14,0,0,0,0,0x2e333b)]),interiorMat)
  part('seats',mergeGeos([
    box(.42,.12,.44,-.38,0,0,0,0,0,0x9aa1ab),box(.42,.62,.12,-.38,.3,-.2,0,0,0,0x848c97),
    box(.42,.12,.44,.38,0,0,0,0,0,0x9aa1ab),box(.42,.62,.12,.38,.3,-.2,0,0,0,0x848c97),
    box(.24,.16,.08,-.38,.68,-.22,0,0,0,0xaab1bb),box(.24,.16,.08,.38,.68,-.22,0,0,0,0xaab1bb),
    box(1.05,.5,.14,0,.26,-.78,0,0,0,0x848c97)]),interiorMat)
  part('busSeats',mergeGeos(Array.from({length:6},(_,r) =>
    [-0.5,0.5].map(x => box(.8,.75,.14,x,.35,-r*.13,0,0,0,0x7d8aa0))).flat()),
    interiorMat)
  // Driver/passenger: rounded torso, head (with hair cap), arms.
  part('torso',mergeGeos([
    {geo:new T.CylinderGeometry(.2,.23,.56,14),
     matrix:mat4(0,-.02,0,0,0,0,1.18,1,.66)},
    {geo:new T.SphereGeometry(.21,14,10),
     matrix:mat4(0,.24,0,0,0,0,1.22,.62,.7)}]),clothMat)
  part('head',mergeGeos([
    {geo:new T.SphereGeometry(.115,14,10),matrix:mat4(0,0,0,0,0,0,1,1.18,1)},
    {geo:new T.SphereGeometry(.122,14,8,0,Math.PI*2,0,Math.PI*.55),
     matrix:mat4(0,.018,-.014),color:0x2a2a2a}]),skinMat)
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
  // Body-coloured bumpers with wrapped corners (normalised width,
  // hood, length), so the ends are paint, not black slabs.
  part('bumpers',mergeGeos([
    box(.97,.17,.05,0,.3,.492),box(.97,.17,.05,0,.3,-.492),
    box(.05,.17,.13,-.482,.3,.452),box(.05,.17,.13,.482,.3,.452),
    box(.05,.17,.13,-.482,.3,-.452),box(.05,.17,.13,.482,.3,-.452)
  ]),paintMat)
  // Trim/chrome in normalised (width, hood, length) coordinates.
  part('trim',mergeGeos([
    box(.46,.2,.02,0,.6,.5),                                   // grille
    box(.28,.14,.02,-.34,.67,.496),box(.28,.14,.02,.34,.67,.496), // lamp housings
    box(.29,.13,.02,-.34,.7,-.496),box(.29,.13,.02,.34,.7,-.496),
    box(.035,.1,.84,-.5,.14,0),box(.035,.1,.84,.5,.14,0),      // skirts
    box(.015,.6,.006,-.502,.6,.14),box(.015,.6,.006,.502,.6,.14),
    box(.015,.6,.006,-.502,.6,-.2),box(.015,.6,.006,.502,.6,-.2),
    box(.34,.09,.02,0,.16,.505),box(.34,.09,.02,0,.16,-.505)   // valances
  ]),trimMat)
  part('chrome',mergeGeos([
    box(.44,.04,.02,0,.68,.512),box(.44,.04,.02,0,.6,.512),
    box(.44,.04,.02,0,.52,.512),                               // grille slats
    box(.02,.03,.74,-.505,.95,-.02),box(.02,.03,.74,.505,.95,-.02), // beltline
    box(.014,.022,.8,-.506,.56,0),box(.014,.022,.8,.506,.56,0),     // side crease
    box(.02,.035,.09,-.508,.84,.02),box(.02,.035,.09,.508,.84,.02),
    box(.02,.035,.09,-.508,.84,-.3),box(.02,.035,.09,.508,.84,-.3),
    cyl(.035,.09,.32,.14,-.52,Math.PI/2,0,0)                   // exhaust
  ]),chromeMat)
  part('mirrors',mergeGeos([
    box(.12,.035,.035,-.545,0,0),box(.12,.035,.035,.545,0,0),
    box(.055,.13,.1,-.615,.02,0),box(.055,.13,.1,.615,.02,0)]),paintMat)
  const lensPair = (y,z,w=.24,h=.1) => mergeGeos([
    box(w,h,.018,-.34,y,z),box(w,h,.018,.34,y,z)])
  part('headlights',mergeGeos([
    box(.18,.07,.018,-.34,.66,.51),box(.18,.07,.018,.34,.66,.51),
    box(.21,.024,.018,-.34,.725,.51),box(.21,.024,.018,.34,.725,.51)]),lensMat)
  part('taillights',mergeGeos([
    box(.24,.07,.018,-.34,.7,-.51),box(.24,.07,.018,.34,.7,-.51),
    box(.3,.028,.018,0,.7,-.51)]),lensMat)
  part('indicatorR',mergeGeos([box(.055,.08,.018,.47,.66,.505),
    box(.055,.08,.018,.47,.7,-.505)]),lensMat)
  part('indicatorL',mergeGeos([box(.055,.08,.018,-.47,.66,.505),
    box(.055,.08,.018,-.47,.7,-.505)]),lensMat)
  part('reverse',mergeGeos([box(.1,.06,.018,-.18,.58,-.505),
    box(.1,.06,.018,.18,.58,-.505)]),lensMat)
  part('sign',mergeGeos([box(.48,.15,.22,0,.085,0),box(.36,.05,.16,0,0,0)]),lensMat)
  part('destSign',mergeGeos([box(.56,.17,.04,0,0,0)]),lensMat)
  part('stripe',mergeGeos([box(.02,.13,.96,-.505,.42,0),
    box(.02,.13,.96,.505,.42,0)]),checkerMat)
  part('spoiler',mergeGeos([box(.8,.035,.16,0,.1,0),
    box(.05,.13,.07,-.3,.05,0),box(.05,.13,.07,.3,.05,0)]),paintMat)
  part('rails',mergeGeos([box(.035,.035,1,-.34,.03,0),
    box(.035,.035,1,.34,.03,0)]),chromeMat)
  part('fin',mergeGeos([box(.03,.09,.22,0,.035,0,0,-.25,0)]),paintMat)
  part('truckBox',mergeGeos([box(1,1,1),
    box(.02,.92,.02,0,0,-.51),box(.9,.03,.02,0,.3,-.51)]),paintMat)
  part('roofPod',mergeGeos([box(.55,.13,1.6)]),chromeMat)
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
  part('tyre',mergeGeos([{geo:new T.CylinderGeometry(1,1,1,28),
    matrix:mat4(0,0,0,0,0,Math.PI/2)}]),tyreMat,SLOTS*4)
  part('rim',mergeGeos([
    {geo:new T.CircleGeometry(.62,22),matrix:mat4(.51,0,0,0,Math.PI/2,0)},
    {geo:new T.CircleGeometry(.62,22),matrix:mat4(-.51,0,0,0,-Math.PI/2,0)}
  ]),rimMat,SLOTS*4)
  part('arch',mergeGeos([
    {geo:new T.CircleGeometry(1.13,22),matrix:mat4(0,0,0,0,Math.PI/2,0)},
    {geo:new T.TorusGeometry(1.13,.07,6,18,Math.PI),
     matrix:mat4(0,0,0,0,Math.PI/2,0)}
  ]),trimMat,SLOTS*4)
  // Shadow blob, headlight beams and road glow, all edge-faded:
  // beam colour dies along its length, glow/shadow die radially.
  const shadowGeo = new T.CircleGeometry(1,24); shadowGeo.rotateX(-Math.PI/2)
  {
    const pos = shadowGeo.attributes.position, fade = new Float32Array(pos.count)
    for (let i = 0;i < pos.count;i++) {
      const r = Math.min(1,Math.hypot(pos.getX(i),pos.getZ(i)))
      fade[i] = (1-r*r)**1.4
    }
    shadowGeo.setAttribute('aFade',new T.BufferAttribute(fade,1))
  }
  part('shadow',shadowGeo,shadowMat,SLOTS,1)
  const cone = x => ({geo:new T.ConeGeometry(.42,6.5,18,3,true),
    matrix:mat4(x,0,3.25,-Math.PI/2,0,0)})
  const beamGeo = mergeGeos([cone(-.62),cone(.62)])
  {
    const pos = beamGeo.attributes.position, col = beamGeo.attributes.color
    for (let i = 0;i < pos.count;i++) {
      const f = clamp(1-pos.getZ(i)/6.5,0,1)**1.6
      col.setXYZ(i,f,f,f)
    }
  }
  part('beam',beamGeo,beamMat,SLOTS,3)
  const glowGeo = new T.CircleGeometry(1,24); glowGeo.rotateX(-Math.PI/2)
  {
    const pos = glowGeo.attributes.position
    const col = new Float32Array(pos.count*3)
    for (let i = 0;i < pos.count;i++) {
      const r = Math.min(1,Math.hypot(pos.getX(i),pos.getZ(i)))
      const f = (1-r*r)**1.6
      col.set([f,f,f],i*3)
    }
    glowGeo.setAttribute('color',new T.BufferAttribute(col,3))
  }
  part('glow',glowGeo,glowMat,SLOTS,3)
  // Far models: paint body and fixed-colour trim as separate
  // instanced meshes. (One mesh meant the instance paint multiplied
  // the glass/wheels too, so a dark car was a black block.) Trim
  // carries the glass band, wheels and bumpers in their own colours.
  const farTrimMat = skyLit(new T.MeshStandardMaterial({vertexColors:true,
    roughness:.5,metalness:.12,envMapIntensity:.6}),.9)
  envMats.push([farTrimMat,.6])
  if (carEnvTex) farTrimMat.envMap = carEnvTex
  const farWheel = (x,y,z,ry,rz) => ({
    geo:new T.CylinderGeometry(1,1,1,14),
    matrix:mat4(x,y,z,0,0,Math.PI/2,ry,.11,rz),color:0x23262b})
  const farWheels = (y,ry,rz,axle) => [-axle,axle].flatMap(z =>
    [-.44,.44].map(x => farWheel(x,y,z,ry,rz)))
  const farCarBody = mergeGeos([
    {geo:loft([S(-.5,.44,.52,.07),S(-.45,.5,.62,.07),S(-.2,.5,.65,.07),
      S(.28,.5,.63,.07),S(.44,.48,.54,.07),S(.5,.42,.42,.07)])},
    {geo:loft([G(-.34,.36,.7,.58),G(-.27,.41,.94,.58),G(-.1,.42,.99,.58),
      G(.13,.42,.97,.58),G(.29,.39,.68,.58)])}])
  const farCarTrim = mergeGeos([
    {geo:loft([G(-.33,.375,.68,.6),G(-.26,.425,.9,.6),G(-.1,.435,.94,.6),
      G(.12,.435,.92,.6),G(.28,.405,.66,.6)]),color:0x5d7184},
    box(.97,.1,.04,0,.2,.49,0,0,0,0x3a3f47),box(.97,.1,.04,0,.2,-.49,0,0,0,0x3a3f47),
    box(.44,.13,.02,0,.4,.5,0,0,0,0x2e333b),
    ...farWheels(.22,.22,.072,.31)])
  const farTallBody = mergeGeos([
    {geo:loft([S(-.5,.47,.98,.04),S(-.44,.5,1,.04),S(.38,.5,1,.04),
      S(.48,.47,.93,.04),S(.5,.43,.84,.04)])}])
  const farTallTrim = mergeGeos([
    {geo:loft([{z:-.48,hw:.506,y0:.52,y1:.79,top:.97},
      {z:.43,hw:.506,y0:.52,y1:.79,top:.97},
      {z:.5,hw:.466,y0:.52,y1:.74,top:.97}]),color:0x5d7184},
    box(.97,.07,.04,0,.14,.49,0,0,0,0x3a3f47),box(.97,.07,.04,0,.14,-.49,0,0,0,0x3a3f47),
    ...farWheels(.15,.15,.046,.29)])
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
  farPart('car',farCarBody,paintMat,farCap)
  farPart('carTrim',farCarTrim,farTrimMat,farCap)
  farPart('tall',farTallBody,paintMat,farCap)
  farPart('tallTrim',farTallTrim,farTrimMat,farCap)
  farPart('head',lensPair(.42,.5,.22,.07),lensMat,farCap)
  farPart('tail',lensPair(.45,-.5,.24,.06),lensMat,farCap)
  farPart('parkedCar',farCarBody,paintMat,parkedFarCap)
  farPart('parkedCarTrim',farCarTrim,farTrimMat,parkedFarCap)
  farPart('parkedTall',farTallBody,paintMat,parkedFarCap)
  farPart('parkedTallTrim',farTallTrim,farTrimMat,parkedFarCap)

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
    const plateY = tall || spec.style === 'boxTruck' ? .72 : .44
    const tyreW = tall || spec.style === 'boxTruck' ? .3 : .23
    const arch = []
    for (const fz of [d.axle,-d.axle]) for (const fx of [-1,1])
      arch.push(mat4(fx*(W/2+.004),d.wheelR,fz,0,fx > 0 ? 0 : Math.PI,0,
        d.wheelR,d.wheelR,d.wheelR))
    return spec.locals = {
      body:mat4(0,0,0,0,0,0,W,hood,L),
      glass:mat4(0,0,0,0,0,0,W,H,L),
      roof:tall || spec.style === 'boxTruck' ? ZERO :
        mat4(0,H-.035,cabinZ,0,0,0,d.cabinW*.85,.06,cabinLen*.74),
      pillars:tall || spec.style === 'van' || spec.style === 'minivan' ||
        spec.style === 'boxTruck' ? ZERO : mat4(0,0,0,0,0,0,W,H,L),
      // Interior floor tub only up to the beltline: seats and driver
      // sit above it in the glass, lit, instead of inside a solid box.
      tub:mat4(0,hood*.5,cabinZ,0,0,0,tall ? W*.9 : d.cabinW*.92,
        hood*.52,cabinLen*.94),
      dash:mat4(0,hood+.03,cabinZ+cabinLen/2-.18,0,0,0,
        tall ? W*.88 : d.cabinW*.92,.18,.36),
      seats:tall ? ZERO : mat4(0,.5,cabinZ-.05),
      busSeats:tall ? mat4(0,.55,L*.3,0,0,0,W*.92,1.5,L*.82) : ZERO,
      busHeads:tall && drv ? mat4(0,1.32,L*.3,0,0,0,W*.9,1,L*.8) : ZERO,
      torso:drv ? mat4(seatX,headY-.38,seatZ) : ZERO,
      arms:drv ? mat4(seatX,headY-.3,seatZ+.1) : ZERO,
      passTorso:pass ? mat4(.38,headY-.38,seatZ) : ZERO,
      passHead:pass ? mat4(.38,headY,seatZ+.02) : ZERO,
      bumpers:mat4(0,0,0,0,0,0,W,hood,L),
      trim:mat4(0,0,0,0,0,0,W,hood,L),
      chrome:mat4(0,0,0,0,0,0,W,hood,L),
      mirrors:mat4(0,hood+.16,cabinZ+cabinLen/2-.3,0,0,0,W,1,1),
      headlights:mat4(0,0,0,0,0,0,W,hood,L),
      taillights:mat4(0,0,0,0,0,0,W,hood,L),
      indicatorR:mat4(0,0,0,0,0,0,W,hood,L),
      indicatorL:mat4(0,0,0,0,0,0,W,hood,L),
      reverse:mat4(0,0,0,0,0,0,W,hood,L),
      sign:spec.taxiSign ? mat4(0,H+.02,cabinZ) : ZERO,
      destSign:tall ? mat4(0,H-.58,L/2+.01,0,0,0,1.5,1,1) : ZERO,
      stripe:spec.taxiSign ? mat4(0,0,0,0,0,0,W,hood,L) : ZERO,
      spoiler:spec.spoiler ? mat4(0,hood+.06,-L/2+.2,0,0,0,W*.82,1,1) : ZERO,
      rails:spec.roofRails ? mat4(0,H+.01,cabinZ,0,0,0,1,1,cabinLen*.78) : ZERO,
      fin:tall || spec.style === 'van' ? ZERO :
        mat4(0,H+.01,cabinZ-cabinLen*.34),
      truckBox:spec.style === 'boxTruck' || spec.style === 'van' ?
        mat4(0,(H+hood)/2-.06,-L*.21,0,0,0,W*.98,H-hood+.24,L*.58) : ZERO,
      roofPod:tall ? mat4(0,H+.05,-L*.08) : ZERO,
      plateF:mat4(0,plateY,L/2+.065),
      plateR:mat4(0,plateY,-L/2-.065),
      shadow:mat4(0,.028,0,0,0,0,W/2+.12,1,L/2+.15),
      beam:spec.parked ? ZERO : mat4(0,hood*.66,L/2-.05,.045,0,0,W/1.88,1,1),
      glow:spec.parked ? ZERO : mat4(0,.035,L/2+2.3,0,0,0,W*.7,1,2),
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
      colour(parts.pillars,slot,spec.paint)
      colour(parts.bumpers,slot,spec.paint)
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
        colour(parts.arch,slot*4+k,0xffffff)
      }
    }
    const loc = localsFor(spec)
    put(parts['body:'+spec.style],slot,loc.body)
    put(parts['glass:'+glassFor(spec.style)],slot,loc.glass)
    for (const name of ['roof','pillars','tub','dash','seats','busSeats',
        'busHeads','torso','arms','passTorso','passHead','bumpers','trim',
        'chrome','mirrors',
        'headlights','taillights','indicatorR','indicatorL','reverse',
        'sign','destSign','stripe','spoiler','rails','fin','truckBox',
        'roofPod','plateF','plateR','shadow','beam','glow'])
      put(parts[name],slot,loc[name])
    // Driver head (glances into the turn; looks around on hazards).
    write(parts.head,slot,carMat,loc.seatX,loc.headY,loc.seatZ+.02,0,
      driverGlance(live,time),0,
      spec.driver ? 1 : 0,spec.driver ? 1 : 0,spec.driver ? 1 : 0)
    write(parts.wheel,slot,carMat,loc.seatX,loc.headY-.3,loc.seatZ+.58,0,0,
      (live?.steer ?? 0)*2.2,spec.driver ? 1 : 0,spec.driver ? 1 : 0,
      spec.driver ? 1 : 0)
    // Wheels roll with rendered speed, front pair steers.
    if (live && dt > 0)
      wheelAngle[slot] += (live.speed-(live.reversing ? .45 : 0))/d.wheelR*dt
    const steer = live?.steer ?? spec.parkedWheelTurn
    let k = 0
    for (const fz of [d.axle,-d.axle]) for (const fx of [-1,1]) {
      const wx = fx*(d.w/2-loc.tyreW/2+.032)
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
    colourC(parts.headlights,slot,LENS.head,live ? .34+.9*lamp : .14)
    colourC(parts.taillights,slot,LENS.tail,
      live ? (live.braking ? 1.9 : .48+.55*lamp) : .14)
    colourC(parts.indicatorR,slot,LENS.amber,
      live && blink && (hazards || ind > 0) ? 1.7 : .16)
    colourC(parts.indicatorL,slot,LENS.amber,
      live && blink && (hazards || ind < 0) ? 1.7 : .16)
    colourC(parts.reverse,slot,LENS.white,live?.reverseLight ? 1.6 : .12)
    colourC(parts.sign,slot,LENS.sign,live ? .72+.8*lamp : .3)
    colourC(parts.destSign,slot,LENS.dest,live ? .85+.6*lamp : .25)
  }

  // Parked admission, refreshed as the camera moves: detailed near,
  // far models beyond, both dispersed by the kerbside spacing itself.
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
  function writeFar(meshCar,meshTall,trimCar,trimTall,list,poseOfCar,specOfCar,lamp,headMesh,tailMesh) {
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
      ;(tall ? trimTall : trimCar).setMatrixAt(slot,tmpL)
      let keys = farKeys.get(mesh)
      if (!keys) farKeys.set(mesh,keys = [])
      if (keys[slot] !== item.id) {
        keys[slot] = item.id
        colour(mesh,slot,spec.paint,headMesh ? 1 : .92)
      }
      if (headMesh && hi < headMesh.instanceMatrix.count) {
        headMesh.setMatrixAt(hi,tmpL)
        tailMesh.setMatrixAt(hi,tmpL)
        let hKeys = farKeys.get(headMesh)
        if (!hKeys) farKeys.set(headMesh,hKeys = [])
        const hKey = item.id*32+lampKey
        if (hKeys[hi] !== hKey) {
          hKeys[hi] = hKey
          colourC(headMesh,hi,LENS.head,.32+1.05*lamp)
          colourC(tailMesh,hi,LENS.tail,.38+.5*lamp)
        }
        hi++
      }
    }
    meshCar.count = ci; meshTall.count = ti
    trimCar.count = ci; trimTall.count = ti
    if (headMesh) { headMesh.count = hi; tailMesh.count = hi }
    for (const mesh of [meshCar,meshTall,trimCar,trimTall,headMesh,tailMesh]) {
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
    const elevation = ctx.u?.day?.value?.x ?? .08
    skyUniform.value.setRGB(...carSky(elevation,lamp))
    const envScale = .38+.62*clamp(elevation*2.4+.35,0,1)
    for (const [mat,base] of envMats) mat.envMapIntensity = base*envScale
    beamMat.opacity = .003+.042*lamp
    glowMat.opacity = .005+.06*lamp
    // ctx.beam blending adds RGB as-is: premultiply by strength.
    if (beamCustom) {
      beamMat.color.copy(beamBase).multiplyScalar(beamMat.opacity)
      glowMat.color.copy(glowBase).multiplyScalar(glowMat.opacity)
    }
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
    writeFar(farParts.car,farParts.tall,farParts.carTrim,farParts.tallTrim,
      sim.far,
      item => sim.poseOf(item.id),
      item => specOf(cars[item.id],item.id,false),
      lamp,farParts.head,farParts.tail)
    if (parkedChanged)
      writeFar(farParts.parkedCar,farParts.parkedTall,
        farParts.parkedCarTrim,farParts.parkedTallTrim,parkedFar,
        item => item.car,
        item => specOf(item.car,item.id,true),lamp,null,null)
  }
  ctx.tick(tick)
  return {movers:sim.movers,sim,states:sim.states,tick,group,
    get detailedCount(){ return slotOf.size }}
}

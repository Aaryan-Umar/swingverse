import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {classifyGroundShape, STREET_Y, SIDEWALK_Y} from './streetlife.js'
import {makeFigure, poseFigure} from './npc-figure.js'
import {setUndergroundZones} from './subway-zones.js'

// Explorable underground: three subway stations joined by walkable /
// swingable tunnels, with mezzanines, turnstiles, passing trains,
// commuters, and five signed connections back to the surface (one
// entrance per station plus two emergency exits mid-tunnel).
//
// The network is built in a local frame (u along the line, v across
// it) and placed as a whole: chooseNetwork() searches translations
// and quarter-turn rotations around the summit for entrance footprints
// that land on real pavement clear of buildings, in either city.
// Everything underground sits below the street (platforms ~11 m down)
// inside an enclosed, culled shell, so the surface city is untouched
// except for the entrance kiosks. Colliders ride ctx.movers like the
// interiors; the motion body reads subway-zones.js so its street
// clamp lets the player stay below ground.
//
// AAA asset redo: the procedural shell (layout, colliders, trains'
// timetable) stays as the always-present fallback, and a lazy-loaded
// chunk (subway-assets.js, built by scripts/subway-assets.mjs from
// sourced downloads - see ASSET-LICENCES.md) dresses it: a Dekogon
// modular train (instanced, sliding doors, interior), AssetsFactory
// station props (validators, bins, clock, signs), the corrosed
// tunnel lining, CGTrader riveted columns/fixtures, and that
// station's PBR textures on the procedural surfaces. Static boxes
// are merged per segment/material with world-scale UVs, so the
// textured station costs fewer draw calls than the flat one did.

export const PLATFORM_Y = -30.4
export const TRACK_Y = -31.55
export const CEILING_Y = -25.65
export const MEZZ_Y = -27.3
export const STATION_U = [-230,0,230]
export const STATION_NAMES = ['Harbor','Summit Central','Foundry']
export const EMERGENCY_U = [-115,115]
const LINE_END = 315

// Local (u,v) -> world for a placed network.
export function localToWorld(net,u,v) {
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  return {x:net.x+c*u+s*v, z:net.z-s*u+c*v}
}
export function worldToLocal(net,x,z) {
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  const dx = x-net.x, dz = z-net.z
  return {u:dx*c-dz*s, v:dx*s+dz*c}
}
// Surface connection points in local coords: station entrances and
// the two emergency exits.
export function entrancesLocal() {
  return [
    ...STATION_U.map((u,i) => ({u,v:37,kind:'station',name:STATION_NAMES[i]})),
    ...EMERGENCY_U.map(u => ({u,v:31,kind:'emergency',name:'Emergency exit'}))
  ]
}

// Pick where the line goes. `sample(x,z)` reports {blocked,sidewalk}
// from the real colliders; entrances want pavement and no building in
// the stair footprint, and the centre wants to stay near the summit
// so the first entrance is findable from spawn.
export function chooseNetwork(sample,summit) {
  const sx = summit?.[0] ?? 0, sz = summit?.[2] ?? 0
  const score = net => {
    let total = -Math.hypot(net.x-sx,net.z-sz)*.55
    for (const e of entrancesLocal()) {
      for (const [du,dv] of [[0,0],[-2.4,0],[2.4,0],[0,-4],[0,-8],[-2.4,-8],[2.4,-8],[0,3]]) {
        const p = localToWorld(net,e.u+du,e.v+dv)
        const s = sample(p.x,p.z)
        total += s.blocked ? -90 : s.sidewalk ? 14 : 1.5
      }
    }
    return total
  }
  let best = null, bestScore = -Infinity
  const search = (radius,step,cx,cz) => {
    for (let yawIndex=0;yawIndex<4;yawIndex++) {
      const yaw = yawIndex*Math.PI/2
      for (let dx=-radius;dx<=radius;dx+=step)
        for (let dz=-radius;dz<=radius;dz+=step) {
          const net = {x:cx+dx,z:cz+dz,yaw}
          const value = score(net)
          if (value > bestScore) { bestScore = value; best = net }
        }
    }
  }
  search(280,28,sx,sz)
  if (best) search(24,6,best.x,best.z)
  return best || {x:sx,z:sz,yaw:0}
}

// Train timetable as a pure function: two trains, one per track,
// stopping at every station. Returns centre u along the line, speed
// (signed, m/s) and whether the doors are open at a platform.
const DWELL = 6, TRAVEL = 15, TURN = 7
export function trainState(time,dir=1) {
  const stops = dir > 0 ? STATION_U : [...STATION_U].reverse()
  const leg = DWELL+TRAVEL
  const cycle = leg*2+DWELL+TURN
  let t = ((time+(dir>0?0:cycle/2))%cycle+cycle)%cycle
  // Dwell, travel, dwell, travel, dwell, turn around (out of sight
  // past the end station the train waits, then comes back).
  for (let i=0;i<3;i++) {
    if (t < DWELL) return {u:stops[i],speed:0,doors:true,at:i}
    t -= DWELL
    if (i === 2) break
    if (t < TRAVEL) {
      const k = t/TRAVEL
      const ease = k*k*(3-2*k)
      const u = stops[i]+(stops[i+1]-stops[i])*ease
      const speed = (stops[i+1]-stops[i])*(6*k*(1-k))/TRAVEL
      return {u,speed,doors:false,at:-1}
    }
    t -= TRAVEL
  }
  return {u:stops[2]+dir*55,speed:0,doors:false,at:-1}
}
export const TRAIN_CARS = 4, TRAIN_CAR_LEN = 16.4 // Dekogon car is 15.1 m

const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]

const matCache = new Map()
function mat(color,roughness=.72,metalness=0,emissive=0) {
  const key = `${color}/${roughness}/${metalness}/${emissive}`
  if (!matCache.has(key)) matCache.set(key,new T.MeshStandardMaterial({
    color,roughness,metalness,emissive,emissiveIntensity:emissive?.9:0}))
  return matCache.get(key)
}
// PBR surfaces: flat fallback colour until the lazy texture chunk
// lands, then map/normal/roughness from the CGTrader station pack
// (downscaled, see ASSET-LICENCES.md). `scale` is metres per repeat;
// merged geometry gets world-scale UVs so texture density is uniform
// whatever size box a surface was built from.
const SURFACES = {
  tile:{tex:'tileWall',color:0xb8bcc0,tint:0xe8ebee,roughness:.34,scale:2.4},
  tileDark:{tex:'tileSmall',color:0x3c4147,tint:0x9aa0a6,roughness:.4,scale:2.4},
  floorPattern:{tex:'floorPattern',color:0x7d8288,tint:0xc4c8cc,roughness:.62,scale:3.6},
  floorTiles:{tex:'floorTiles',color:0x84898f,tint:0xd6dade,roughness:.5,scale:3.2},
  concrete:{tex:'concrete',color:0x8b9096,tint:0xb4b8bc,roughness:.88,scale:4},
  concreteDark:{tex:'concrete',color:0x4a4e52,tint:0x767c82,roughness:.92,scale:4},
  ballast:{tex:'concrete',color:0x33363a,tint:0x5c6165,roughness:.97,scale:2.6},
  greenMetal:{tex:'greenRust',color:0x3f6b57,tint:0xa8c4b2,roughness:.58,metalness:.35,scale:2},
  wood:{tex:'wood',color:0x7a5a3d,tint:0xc8a888,roughness:.74,scale:1.8},
  tactile:{tex:'tactile',color:0xf2c230,tint:0xffffff,roughness:.8,scale:.62},
  tinRoof:{tex:'tinRoof',color:0x4a4e52,tint:0x9aa0a4,roughness:.66,metalness:.3,scale:4.5},
}
const surfMats = {}
for (const [name,def] of Object.entries(SURFACES))
  surfMats[name] = new T.MeshStandardMaterial({color:def.color,
    roughness:def.roughness,metalness:def.metalness||0})
const unitBox = new T.BoxGeometry(1,1,1)
const unitCyl = new T.CylinderGeometry(1,1,1,14)
const unitSphere = new T.SphereGeometry(1,12,9)

function signTexture(lines,{bg='#101820',fg='#f5f7fa',accent='#2fbf71',w=1024,h=256}={}) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d')
  g.fillStyle = bg; g.fillRect(0,0,w,h)
  g.fillStyle = accent; g.fillRect(0,0,w,Math.round(h*.12))
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'
  const size = lines.length > 1 ? h*.3 : h*.44
  g.font = `800 ${size}px system-ui,sans-serif`
  lines.forEach((line,i) =>
    g.fillText(line,w/2,h*(lines.length>1?.36+i*.34:.56),w*.94))
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 4
  return tex
}
function mapTexture() {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 512
  const g = canvas.getContext('2d')
  g.fillStyle = '#eef1f4'; g.fillRect(0,0,1024,512)
  g.fillStyle = '#101820'; g.font = '800 54px system-ui,sans-serif'
  g.textAlign = 'left'; g.fillText('K LINE',48,78)
  g.strokeStyle = '#2fbf71'; g.lineWidth = 16; g.beginPath()
  g.moveTo(90,300); g.lineTo(934,300); g.stroke()
  g.textAlign = 'center'
  STATION_NAMES.forEach((name,i) => {
    const x = 150+i*362
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x,300,30,0,7); g.fill()
    g.strokeStyle = '#101820'; g.lineWidth = 8; g.stroke()
    g.fillStyle = '#101820'; g.font = '700 40px system-ui,sans-serif'
    g.fillText(name,x,410)
  })
  g.fillStyle = '#5b6672'; g.font = '600 32px system-ui,sans-serif'
  g.fillText('Trains both ways · mind the gap',512,150)
  return new T.CanvasTexture(canvas)
}
const AD_LINES = [
  ['SWING CITY','see it from above'],['KRONOS COLA','tastes like altitude'],
  ['NIGHT MARKET','open till late'],['MIND','THE GAP'],['RIDE THE K','every few minutes'],
  ['LOST?','follow the green signs']]
function adTexture(i) {
  const [a,b] = AD_LINES[i%AD_LINES.length]
  const hues = ['#7c3aed','#c8102e','#0ea5e9','#f59e0b','#14532d','#db2777']
  return signTexture([a,b],{bg:hues[i%hues.length],accent:'#ffffff',h:384})
}

export function createSubway(ctx,{motor,settings,hurt,kill}) {
  const summit = ctx.summit?.position ?? [94,460,294]
  const nearby = []
  const sample = (x,z) => {
    let blocked = false, sidewalk = false
    for (const s of motor.geo.query(x-1,z-1,x+1,z+1,nearby,STREET_Y-1,STREET_Y+6)) {
      const kind = classifyGroundShape(s)
      if (!kind || !motor.geo.overlap(s,x,z,.45)) continue
      if (kind === 'blocker') blocked = true
      else sidewalk = true
    }
    return {blocked,sidewalk}
  }
  const net = chooseNetwork(sample,summit)
  setUndergroundZones([
    {x:net.x,z:net.z,yaw:net.yaw,hu:LINE_END+24,hv:46,y0:-34,y1:STREET_Y+2},
    ...STATION_U.map(u => { const p = localToWorld(net,u,34.8)
      return {x:p.x,z:p.z,yaw:net.yaw,hu:3.4,hv:5.8,y0:-34,y1:STREET_Y+2,kind:'shaft'} }),
    ...EMERGENCY_U.map(u => { const p = localToWorld(net,u,29)
      return {x:p.x,z:p.z,yaw:net.yaw,hu:3.0,hv:5.6,y0:-34,y1:STREET_Y+2,kind:'shaft'} })
  ])

  const root = new T.Group()
  root.position.set(net.x,0,net.z)
  root.rotation.y = net.yaw
  ctx.scene.add(root)
  const surface = new T.Group(); root.add(surface)
  const segments = [] // {group,u,v,lights[]} culled by distance/depth
  const segment = (u,v) => {
    const group = new T.Group(); root.add(group)
    const seg = {group,u,v,lights:[]}; segments.push(seg); return seg
  }
  const addLight = (seg,u,y,v,{color=0xffe6c0,intensity=110,dist=62}={}) => {
    const light = new T.PointLight(color,0,dist,1.7)
    light.position.set(u,y,v); light.visible = false
    seg.group.add(light)
    seg.lights.push({light,intensity,u,v})
    return light
  }
  // Sourced-asset placements recorded while building; instanced
  // when the lazy chunk lands. {u,y,v,ry,s,sy}
  const placements = {}
  const place = (kind,u,y,v,ry=0,s=1,sy=null) =>
    (placements[kind] ??= []).push({u,y,v,ry,s,sy})

  const colliders = []
  let nextId = 930000
  const solid = (u,y,v,w,h,d,opts={}) => {
    const p = localToWorld(net,u,v)
    colliders.push({id:nextId++,x:p.x,y,z:p.z,w,h,d,
      yaw:net.yaw+(opts.yaw||0),vx:0,vy:0,vz:0,tag:opts.tag||'subway',
      grip:opts.grip!==false,roof:opts.roof!==false,
      ...(opts.slope?{slope:opts.slope}:{})})
  }
  // A box in local coords, optionally colliding. Sizes are (u,y,v).
  const box = (parent,u,y,v,w,h,d,color,opts={}) => {
    const m = new T.Mesh(unitBox,opts.material||
      (opts.surface?surfMats[opts.surface]
        :mat(color,opts.rough??.72,opts.metal??0,opts.emissive??0)))
    m.scale.set(w,h,d); m.position.set(u,y,v)
    if (opts.ry) m.rotation.y = opts.ry
    if (opts.rz) m.rotation.z = opts.rz
    m.frustumCulled = false
    m.userData.uvScale = opts.surface?SURFACES[opts.surface].scale:3
    if (opts.replace) m.userData.replace = opts.replace
    if (opts.merge === false) m.userData.noMerge = true
    parent.add(m)
    if (opts.collide) solid(u,y,v,w,h,d,opts)
    return m
  }
  const sign = (parent,u,y,v,w,h,texture,ry=0) => {
    if (!texture) return null
    const m = new T.Mesh(new T.PlaneGeometry(w,h),
      new T.MeshStandardMaterial({map:texture,roughness:.55,
        emissive:0xffffff,emissiveMap:texture,emissiveIntensity:.38}))
    m.position.set(u,y,v); m.rotation.y = ry; m.frustumCulled = false
    parent.add(m); return m
  }
  // A stair flight: steps as meshes, one slope collider. Runs along
  // v (axis 'v') or u (axis 'u') from (u0,v0,y0) to (u1,v1,y1).
  const flight = (parent,u0,v0,y0,u1,v1,y1,width) => {
    const alongV = Math.abs(v1-v0) > Math.abs(u1-u0)
    const run = alongV ? v1-v0 : u1-u0
    const steps = Math.max(4,Math.round(Math.abs(y1-y0)/.24))
    for (let i=0;i<steps;i++) {
      const k = (i+.5)/steps
      const u = u0+(u1-u0)*k, v = v0+(v1-v0)*k, y = y0+(y1-y0)*k
      box(parent,u,y-.09,v,alongV?width:Math.abs(run)/steps+.06,.18,
        alongV?Math.abs(run)/steps+.06:width,0,{surface:'concrete'})
    }
    const slope = (y1-y0)/run
    solid((u0+u1)/2,(y0+y1)/2-.22,(v0+v1)/2,
      alongV?width:Math.abs(run),.44,alongV?Math.abs(run):width,
      {slope:alongV?slope:slope,yaw:alongV?0:Math.PI/2,tag:'subway'})
    // Handrails both sides.
    for (const side of [-1,1]) {
      const off = side*(width/2-.06)
      const rail = box(parent,(u0+u1)/2+(alongV?off:0),(y0+y1)/2+.95,
        (v0+v1)/2+(alongV?0:off),alongV?.07:Math.hypot(run,y1-y0),
        .07,alongV?Math.hypot(run,y1-y0):.07,0xc7ccd4,{rough:.35,metal:.7})
      rail.rotation[alongV?'x':'z'] = alongV
        ? Math.atan2(y0-y1,run) : Math.atan2(y1-y0,run)
    }
  }
  const wallRun = (parent,u,y,v,w,h,d,color=0x9aa0a3,surface=null,replace=null) =>
    box(parent,u,y,v,w,h,d,color,{collide:true,rough:.9,
      ...(surface?{surface}:{}),...(replace?{replace}:{})})

  // ---- Safety shell: a floor under everything and end walls, so no
  // gap in the layout can drop the player out of the world.
  {
    const seg = segment(0,0)
    box(seg.group,0,-32.6,8,LINE_END*2+40,.5,92,0,{collide:true,surface:'ballast'})
    for (const end of [-1,1])
      wallRun(seg.group,end*(LINE_END+8),(CEILING_Y+TRACK_Y)/2-1,0,1.2,7,26,0x3a3e42)
  }

  const tile = 0xb8bcc0, tileDark = 0x5b6167, accent = 0x2fbf71
  const commuters = [], rats = [], drips = [], puddles = []

  // ---- Stations -------------------------------------------------
  STATION_U.forEach((su,index) => {
    const name = STATION_NAMES[index]
    const seg = segment(su,0)
    const g = seg.group
    const L = 96 // platform length along u
    // Track bed, rails, sleepers.
    box(g,su,TRACK_Y-.15,0,L+8,.3,13,0,{collide:true,surface:'ballast'})
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,su,TRACK_Y+.16,trackV+railOff,L+8,.14,.09,0xb9c0c8,{rough:.3,metal:.85})
      for (let u=-L/2;u<=L/2;u+=2.4)
        box(g,su+u,TRACK_Y+.05,trackV,1.1,.09,2.1,0,{surface:'wood'})
      // Third rail with yellow guard.
      box(g,su,TRACK_Y+.28,trackV+(trackV<0?-1.35:1.35),L+8,.1,.16,0xf2c230,{rough:.6})
    }
    // Platforms both sides, yellow edge, tactile strip.
    for (const side of [-1,1]) {
      const pv = side*7.6
      box(g,su,PLATFORM_Y-.35,pv,L,.7,5.4,0,{collide:true,surface:'floorPattern'})
      box(g,su,PLATFORM_Y+.02,side*5.25,L,.05,.55,0xf2c230,{rough:.8})
      box(g,su,PLATFORM_Y+.02,side*6.05,L,.05,.4,0,{surface:'tactile'})
      // Tiled back wall with accent band and name signs.
      wallRun(g,su,(PLATFORM_Y+CEILING_Y)/2,side*10.5,L,CEILING_Y-PLATFORM_Y,.6,tile,'tile')
      box(g,su,CEILING_Y-.55,side*10.15,L,.5,.08,accent,{emissive:0x1d7a4a})
      const nameTex = signTexture([name.toUpperCase(),'K LINE'])
      for (const du of [-30,0,30])
        sign(g,su+du,PLATFORM_Y+2.9,side*10.16,11,2.4,nameTex,side<0?0:Math.PI)
      // Adverts and the line map.
      for (let i=0;i<4;i++)
        sign(g,su-36+i*24,PLATFORM_Y+1.9,side*10.16,5.6,2.1,adTexture(index*4+i+(side>0?2:0)),side<0?0:Math.PI)
      sign(g,su+42,PLATFORM_Y+2.0,side*10.16,6.4,3.2,mapTexture(),side<0?0:Math.PI)
      // Benches, bins, columns.
      for (const du of [-34,-12,12,34]) {
        box(g,su+du,PLATFORM_Y+.48,side*9.3,3.6,.12,.62,0,{collide:true,surface:'wood'})
        box(g,su+du,PLATFORM_Y+.85,side*9.62,3.6,.55,.1,0,{surface:'wood'})
        place('benchRail',su+du,PLATFORM_Y,side*8.55,Math.PI/2)
        for (const leg of [-1.5,1.5])
          box(g,su+du+leg,PLATFORM_Y+.22,side*9.3,.12,.44,.55,0x2e3237,{metal:.5,rough:.5})
      }
      for (const du of [-22,22]) {
        const bin = new T.Mesh(unitCyl,mat(0x2e6b4f,.55,.35))
        bin.scale.set(.62,.95,.62); bin.position.set(su+du,PLATFORM_Y+.48,side*9.4)
        bin.frustumCulled = false; bin.userData.replace = 'bin'; g.add(bin)
        solid(su+du,PLATFORM_Y+.48,side*9.4,.62,.95,.62,{tag:'prop'})
        place(du<0?'recycling':'securityBin',su+du,PLATFORM_Y,side*9.4,
          side<0?0:Math.PI)
      }
      for (let du=-42;du<=42;du+=14) {
        box(g,su+du,(PLATFORM_Y+CEILING_Y)/2,side*8.9,.55,CEILING_Y-PLATFORM_Y,.55,
          0,{collide:true,surface:'greenMetal',replace:'column'})
        box(g,su+du,PLATFORM_Y+1.15,side*8.9,.62,.5,.62,0xf2c230,
          {rough:.6,replace:'column'})
        // Riveted CGTrader column, stretched to the ceiling.
        place('column',su+du,PLATFORM_Y,side*8.9,0,1.15,
          (CEILING_Y-PLATFORM_Y)/4.02)
        place('platformNumber',su+du,PLATFORM_Y+2.6,side*8.58,
          side<0?0:Math.PI)
      }
      // Hanging wayfinding signs.
      const exitTex = signTexture(['EXIT ↑','to street'],{accent:'#f2c230'})
      const dirTex = signTexture([side<0?'← Harbor':'Foundry →','K LINE trains'])
      for (const du of [-28,28]) {
        sign(g,su+du,CEILING_Y-.95,side*7.6,5.4,1.25,exitTex,Math.PI)
        sign(g,su+du,CEILING_Y-.95,side*7.6,5.4,1.25,exitTex,0)
      }
      sign(g,su,CEILING_Y-.95,side*7.6,6.4,1.25,dirTex,Math.PI)
      sign(g,su,CEILING_Y-.95,side*7.6,6.4,1.25,dirTex,0)
      // Sourced props along the wall / platform edge.
      place('clock',su-18,CEILING_Y,side*7.6,Math.PI/2)
      place('timetable',su+16,PLATFORM_Y+1.7,side*10.18,side<0?0:Math.PI)
      place('plunger',su-6,PLATFORM_Y+1.5,side*10.1,side<0?0:Math.PI)
      place('trackPhone',su+38,PLATFORM_Y+1.4,side*10.05,side<0?0:Math.PI)
      place('carStop',su+44,PLATFORM_Y,side*5.6,-Math.PI/2)
      place('suitcase',su-13.8,PLATFORM_Y,side*8.7,rand(0,3))
      for (const du of [-24,0,24])
        place('adFrame',su+du,PLATFORM_Y+.9,
          side*10.12,side>0?Math.PI/2:-Math.PI/2)
      for (let du=-36;du<=36;du+=12)
        place('lightPanel',su+du,CEILING_Y-.08,side*7.6,0,2.3,.55)
    }
    // Ceiling with light strips, pipes, cable trays.
    box(g,su,CEILING_Y+.3,0,L+8,.6,22,0,{collide:true,surface:'tinRoof'})
    for (const v of [-7.6,0,7.6])
      box(g,su,CEILING_Y-.06,v,L,.1,.5,0xfff3d6,{emissive:0xffe9bb,rough:.4})
    for (const v of [-9.6,9.6]) {
      const pipe = new T.Mesh(unitCyl,mat(0x6b7280,.45,.6))
      pipe.scale.set(.34,L,.34); pipe.rotation.z = Math.PI/2
      pipe.position.set(su,CEILING_Y-.42,v); pipe.frustumCulled = false; g.add(pipe)
    }
    for (const du of [-30,0,30])
      addLight(seg,su+du,CEILING_Y-.85,0,{intensity:120,dist:64})
    // End walls with tunnel mouths (gap in the middle for tracks).
    for (const end of [-1,1]) {
      for (const side of [-1,1])
        wallRun(g,su+end*(L/2+2),(PLATFORM_Y+CEILING_Y)/2,side*8.6,1.2,
          CEILING_Y-PLATFORM_Y,4.4,tileDark,'tileDark')
      box(g,su+end*(L/2+2),CEILING_Y-.35,0,1.2,.7,13.4,0,
        {collide:true,surface:'tileDark'})
      place('dangerSign',su+end*(L/2-1),PLATFORM_Y,5.9,
        end>0?-Math.PI/2:Math.PI/2)
    }

    // ---- Mezzanine + entrance stair (v+ side) ----
    const mz = segment(su,18)
    const mg = mz.group
    box(mg,su,MEZZ_Y-.25,17,44,.5,15,0,{collide:true,surface:'floorTiles'})
    box(mg,su,CEILING_Y+1.9,17,44,.5,15,0,{collide:true,surface:'tinRoof'})
    for (const side of [-1,1])
      wallRun(mg,su+side*22,(MEZZ_Y+CEILING_Y+1.9)/2,17,.6,6.6,15,tile,'tile')
    // Back wall with a gap where the entrance stair comes down.
    for (const side of [-1,1])
      wallRun(mg,su+side*12.5,(MEZZ_Y+CEILING_Y+1.9)/2,24.3,19,6.6,.6,tile,'tile')
    // Opening wall toward the platform with stair + bridge gaps.
    for (const [cu,w] of [[su-18.25,7.5],[su-6.5,6],[su+6.5,6],[su+18.25,7.5]])
      wallRun(mg,cu,(MEZZ_Y+CEILING_Y+1.9)/2,9.8,w,6.6,.6,tile,'tile')
    // Stairs mezzanine -> platform (both platforms via a bridge).
    for (const du of [-12,12]) {
      flight(mg,su+du,9.8,MEZZ_Y,su+du,5.6,PLATFORM_Y,4.6)
      // Bridge over the tracks at mezzanine level between stairs.
    }
    box(mg,su,MEZZ_Y-.2,0,7,.4,11,0,{collide:true,surface:'concrete'})
    box(mg,su,MEZZ_Y-.2,7.6,7,.4,4.6,0,{collide:true,surface:'concrete'})
    for (const side of [-1,1])
      box(mg,su+side*3.4,MEZZ_Y+.55,0,.1,1.1,11,0x9aa3ad,{rough:.4,metal:.6})
    flight(mg,su,-5.6,MEZZ_Y,su,-9.8,PLATFORM_Y,4.6)
    // Turnstiles across the mezzanine.
    for (let i=0;i<6;i++) {
      const tu = su-12.5+i*5
      box(mg,tu,MEZZ_Y+.5,19.5,.55,1.0,2.3,0xb9c0c8,{collide:true,rough:.35,metal:.7})
      box(mg,tu,MEZZ_Y+1.06,19.5,.6,.1,2.3,accent,{emissive:0x1d7a4a})
      for (let arm=0;arm<3;arm++) {
        const bar = box(mg,tu+1.05,MEZZ_Y+.72,18.9,.07,.07,1.15,0xd7dde5,{rough:.3,metal:.8})
        bar.rotation.x = arm*Math.PI*2/3
      }
      place(index===1&&i===4?'validatorDirty':'validator',
        tu+1.05,MEZZ_Y,21.35,0)
    }
    place('ticketBin',su-15.5,MEZZ_Y,20.6,0)
    place('ticketBin',su+15.5,MEZZ_Y,20.6,Math.PI)
    place('clock',su,CEILING_Y+1.65,17,Math.PI/2)
    place('wallAd',su-8,MEZZ_Y+1.9,23.9,Math.PI)
    place('wallAd',su+8,MEZZ_Y+1.9,23.9,Math.PI)
    place('recycling',su-19.5,MEZZ_Y,13,Math.PI/2)
    place('securityBin',su+19.5,MEZZ_Y,13,-Math.PI/2)
    for (let du=-18;du<=18;du+=9)
      place('lightPanel',su+du,CEILING_Y+1.58,17,0,2.3,.55)
    // Ticket machines, map, signs, ads on the mezzanine.
    for (const du of [-18,-15.6,15.6,18]) {
      box(mg,su+du,MEZZ_Y+.85,23.6,1.15,1.7,.7,0x2b3440,{collide:true,rough:.45,metal:.4})
      box(mg,su+du,MEZZ_Y+1.25,23.22,.85,.65,.06,0x9fd8ff,{emissive:0x3d7ea6})
    }
    sign(mg,su,MEZZ_Y+3.1,23.95,13,2.6,signTexture([name.toUpperCase()+' STATION','K LINE']),Math.PI)
    sign(mg,su-19,MEZZ_Y+2.2,16,6.4,3.2,mapTexture(),Math.PI/2)
    for (const [i,du] of [-16,16].entries())
      sign(mg,su+du,MEZZ_Y+2.1,23.95,5.6,2.1,adTexture(i+index+3),Math.PI)
    addLight(mz,su-12,CEILING_Y+1.15,17,{intensity:95,dist:52})
    addLight(mz,su+12,CEILING_Y+1.15,17,{intensity:95,dist:52})
    // Entrance stair: mezzanine up to the street, two flights with a
    // landing, inside a walled shaft.
    flight(mg,su,23.8,MEZZ_Y,su,31.5,-23.2,5.2)
    box(mg,su,-23.45,32.6,5.6,.5,2.4,0,{collide:true,surface:'floorTiles'})
    flight(mg,su,33.6,-23.2,su,40.5,SIDEWALK_Y,5.2)
    for (const side of [-1,1])
      wallRun(mg,su+side*2.9,-23.4,32,.55,8.6,19,tileDark,'tile')
    box(mg,su,-19.7,28.5,6.4,.5,11,0,{collide:true,surface:'tinRoof'})
    const exitTex2 = signTexture(['EXIT ↑','to street'],{accent:'#f2c230'})
    sign(mg,su,MEZZ_Y+3.4,24.6,5.4,1.25,exitTex2,0)
    sign(mg,su,MEZZ_Y+3.4,24.6,5.4,1.25,exitTex2,Math.PI)

    // Surface kiosk: railed stair head, green globe lamps, SUBWAY sign.
    buildEntrance(su,40.5,name+' station',accent)
    // Commuters on both platforms + mezzanine.
    for (let i=0;i<7;i++) {
      const side = i%2?1:-1
      commuters.push(makeCommuter(su+rand(-40,40),side*rand(6.4,9.2),PLATFORM_Y,su))
    }
    commuters.push(makeCommuter(su+rand(-16,16),rand(13,17),MEZZ_Y,su))
    // Rats along the track bed, drips + puddles on the platform.
    for (let i=0;i<3;i++) rats.push(makeRat(su+rand(-44,44),pick([-5.6,5.6])))
    for (let i=0;i<3;i++) {
      const side = i%2?1:-1
      drips.push({u:su+rand(-38,38),v:side*rand(6,9.4),y:CEILING_Y-.2,
        floor:PLATFORM_Y,phase:Math.random()})
      const puddle = new T.Mesh(unitCyl,mat(0x1c2836,.05,.85))
      puddle.scale.set(rand(1.4,2.6),.03,rand(.9,1.7))
      puddle.position.set(su+rand(-38,38),PLATFORM_Y+.035,side*rand(6.2,9.2))
      puddle.frustumCulled = false; g.add(puddle); puddles.push(puddle)
    }
  })

  function buildEntrance(u,vTop,label,color) {
    const g = surface
    // Dark opening over the stairwell: the city's street surface has
    // no hole in it, so this reads as the mouth of the shaft and
    // masks the pavement plane slicing across the descending stair.
    const mouth = new T.Mesh(new T.PlaneGeometry(5.9,17.5),
      new T.MeshBasicMaterial({color:0x05070a,transparent:true,opacity:.94}))
    mouth.rotation.x = -Math.PI/2
    mouth.position.set(u,SIDEWALK_Y+.03,vTop-8.6)
    mouth.frustumCulled = false; g.add(mouth)
    // Railed opening: low walls round the stair head, open at the top
    // step where the player walks in.
    for (const side of [-1,1]) {
      box(g,u+side*2.9,SIDEWALK_Y+.55,vTop-3.4,.28,1.1,7.6,0,
        {collide:true,surface:'greenMetal'})
      box(g,u+side*2.9,SIDEWALK_Y+1.16,vTop-3.4,.4,.12,7.6,0xc7ccd4,
        {rough:.35,metal:.7})
    }
    box(g,u,SIDEWALK_Y+.55,vTop-7.2,6.1,1.1,.28,0,{collide:true,surface:'greenMetal'})
    // Sign gantry over the entrance + green globe lamps.
    for (const side of [-1,1]) {
      const pole = new T.Mesh(unitCyl,mat(0x22262b,.45,.6))
      pole.scale.set(.16,4.6,.16); pole.position.set(u+side*3.3,SIDEWALK_Y+2.3,vTop+.6)
      pole.frustumCulled = false; g.add(pole)
      solid(u+side*3.3,SIDEWALK_Y+2.3,vTop+.6,.3,4.6,.3,{tag:'prop'})
      const globe = new T.Mesh(unitSphere,mat(0x51e08a,.3,0,0x2fbf71))
      globe.scale.setScalar(.42); globe.position.set(u+side*3.3,SIDEWALK_Y+4.85,vTop+.6)
      globe.frustumCulled = false; g.add(globe)
    }
    box(g,u,SIDEWALK_Y+4.35,vTop+.6,7.4,1.05,.24,0x101820,{rough:.5})
    const tex = signTexture(['SUBWAY',label],{h:300})
    sign(g,u,SIDEWALK_Y+4.35,vTop+.74,7.2,.95,tex,0)
    sign(g,u,SIDEWALK_Y+4.35,vTop+.46,7.2,.95,tex,Math.PI)
    // Beacon of light so entrances read from the air / minimap-less.
    const beam = new T.Mesh(new T.CylinderGeometry(.8,.8,64,10,1,true),
      new T.MeshBasicMaterial({color,transparent:true,opacity:.13,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
    beam.position.set(u,SIDEWALK_Y+32,vTop-.5); beam.frustumCulled = false
    g.add(beam)
  }

  // ---- Tunnels between stations + stubs + emergency exits -------
  const tunnelSpans = [[-LINE_END,-278],[-182,-48],[48,182],[278,LINE_END]]
  for (const [u0,u1] of tunnelSpans) {
    const seg = segment((u0+u1)/2,0), g = seg.group
    const len = u1-u0, cu = (u0+u1)/2
    box(g,cu,TRACK_Y-.15,0,len,.3,13,0,{collide:true,surface:'ballast'})
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,cu,TRACK_Y+.16,trackV+railOff,len,.14,.09,0xaab2bc,{rough:.3,metal:.85})
      for (let u=u0+1;u<u1;u+=3.2)
        box(g,u,TRACK_Y+.05,trackV,1.1,.09,2.1,0,{surface:'wood'})
    }
    // Side walkways so the tunnel is walkable clear of the trains.
    for (const side of [-1,1]) {
      box(g,cu,-30.95,side*5.9,len,.5,1.9,0,{collide:true,surface:'concrete'})
      box(g,cu,-30.68,side*5.15,len,.06,.3,0xf2c230,{rough:.8})
      // Retaining wall under the walkway stays; the upper wall is
      // replaced by the corrosed tunnel lining when it loads.
      wallRun(g,cu,-30.2,side*7.1,len,2.7,.6,0x565b60,'concreteDark')
      wallRun(g,cu,(CEILING_Y-28.85)/2,side*7.1,len,CEILING_Y+28.85,.6,
        0x565b60,'concreteDark','tunnelShell')
      box(g,cu,CEILING_Y-1.1,side*6.72,len,.16,.16,0x22262b,
        {rough:.7,replace:'tunnelShell'})
      box(g,cu,CEILING_Y-1.45,side*6.72,len,.1,.1,0x8a4a2a,
        {rough:.6,metal:.4,replace:'tunnelShell'})
    }
    box(g,cu,CEILING_Y+.3,0,len,.6,15,0,{collide:true,surface:'concreteDark',replace:'tunnelShell'})
    // Arched ribs + sparse lights: swingable, readable in the dark.
    for (let u=u0+8;u<u1;u+=16) {
      for (const side of [-1,1])
        box(g,u,(TRACK_Y+CEILING_Y)/2,side*6.75,.5,CEILING_Y-TRACK_Y,.35,
          0x3a3e42,{rough:.8,replace:'tunnelShell'})
      box(g,u,CEILING_Y-.25,0,.5,.5,13.8,0x3a3e42,{rough:.8,replace:'tunnelShell'})
      box(g,u,CEILING_Y-.55,0,1.6,.09,.42,0xffe9bb,
        {emissive:0xffd98a,replace:'tunnelShell'})
    }
    for (let u=u0+12;u<u1;u+=24)
      addLight(seg,u,CEILING_Y-1.1,0,{color:0xffd9a0,intensity:135,dist:58})
    seg.tunnelSpan = [u0,u1]
    for (let u=u0+22;u<u1-10;u+=44) {
      place('dangerSign',u,-30.7,6.55,Math.PI)
      place('trackPhone',u+18,-29.6,-6.7,0)
    }
    for (let i=0;i<2;i++) rats.push(makeRat(rand(u0+6,u1-6),pick([-5.9,5.9])))
    drips.push({u:rand(u0+8,u1-8),v:rand(-4,4),y:CEILING_Y-.3,floor:TRACK_Y,phase:Math.random()})
  }
  // Emergency exits: side passage + stair to a street hatch kiosk.
  for (const eu of EMERGENCY_U) {
    const seg = segment(eu,16), g = seg.group
    box(g,eu,-31.0,13,5,.5,13,0,{collide:true,surface:'concrete'})
    for (const side of [-1,1])
      wallRun(g,eu+side*2.8,-28.2,13,.55,6.4,13,0x565b60,'tileDark')
    box(g,eu,-24.9,13,6.2,.5,13.6,0,{collide:true,surface:'tinRoof'})
    flight(g,eu,18.5,-30.75,eu,26,-24.6,4.2)
    box(g,eu,-24.85,27.2,4.8,.5,2.6,0,{collide:true,surface:'concrete'})
    flight(g,eu,28.4,-24.6,eu,34.5,SIDEWALK_Y,4.2)
    for (const side of [-1,1])
      wallRun(g,eu+side*2.4,-22.6,27,.5,7.6,15,0x565b60,'tile')
    const tex = signTexture(['EMERGENCY EXIT ↑','to street'],{accent:'#f2c230'})
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,0)
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,Math.PI)
    addLight(seg,eu,-26,14,{intensity:70,dist:40})
    buildEntrance(eu,34.5,'emergency exit',0xf2c230)
  }

  // ---- Trains ----------------------------------------------------
  const trains = [1,-1].map(dir => {
    const group = new T.Group(); root.add(group)
    const cars = []
    for (let i=0;i<TRAIN_CARS;i++) {
      const car = new T.Group()
      const body = box(car,0,1.95,0,TRAIN_CAR_LEN-1.2,3.1,2.9,0xb9c0c8,{rough:.38,metal:.55})
      box(car,0,.62,0,TRAIN_CAR_LEN-1.6,.75,2.6,0x33383f,{rough:.7,metal:.3})
      box(car,0,3.62,0,TRAIN_CAR_LEN-2.4,.28,2.5,0x8b939c,{rough:.5,metal:.5})
      box(car,0,1.28,1.47,TRAIN_CAR_LEN-1.4,.5,.05,accent,{emissive:0x1d7a4a})
      box(car,0,1.28,-1.47,TRAIN_CAR_LEN-1.4,.5,.05,accent,{emissive:0x1d7a4a})
      // Windows + doors both sides.
      for (const side of [-1,1]) {
        for (let wnd=0;wnd<6;wnd++)
          box(car,-7+wnd*2.8,2.55,side*1.47,1.7,.95,.05,0xbfd9e8,{emissive:0x8fb8cc,rough:.2})
        for (const du of [-4.6,0,4.6])
          box(car,du,1.85,side*1.47,1.5,2.5,.06,0x9aa3ad,{rough:.45,metal:.5})
      }
      // Bogies.
      for (const du of [-6.4,6.4]) for (const side of [-1,1]) {
        const wheel = new T.Mesh(unitCyl,mat(0x17191c,.8,.3))
        wheel.scale.set(.78,.22,.78); wheel.rotation.x = Math.PI/2
        wheel.position.set(du,.4,side*.72); wheel.frustumCulled = false; car.add(wheel)
      }
      if (i === 0) { // cab front: windscreen, headlights, route sign
        box(car,dir*(TRAIN_CAR_LEN/2-.55),2.5,0,.14,1.5,2.4,0x1c2733,{rough:.18,metal:.3})
        for (const side of [-1,1])
          box(car,dir*(TRAIN_CAR_LEN/2-.5),1.25,side*.85,.12,.42,.5,0xfff3c4,{emissive:0xffe9a0})
        const tex = signTexture(['K'],{bg:'#2fbf71',accent:'#2fbf71',w:256,h:256})
        sign(car,dir*(TRAIN_CAR_LEN/2-.44),3.25,0,.85,.85,tex,dir>0?Math.PI/2:-Math.PI/2)
      }
      car.position.set(-dir*i*TRAIN_CAR_LEN,TRACK_Y,dir>0?-3.2:3.2)
      group.add(car); cars.push(car)
    }
    return {dir,group,cars,state:trainState(0,dir)}
  })

  function makeCommuter(u,v,y,stationU) {
    // Realistic shared figure (npc-figure.js): detailed faces/clothes
    // up close underground, detail LOD-hidden past 38 m in step().
    const seed = Math.abs(Math.round(u*13+v*71+stationU))%100000+1
    const made = makeFigure({detailed:!ctx.low,seed})
    made.group.position.set(u,y,v)
    made.group.rotation.y = rand(0,Math.PI*2)
    root.add(made.group)
    return {...made,u,v,y,stationU,homeU:u,wait:rand(0,6),targetU:u,
      speed:rand(.9,1.5),seated:Math.random()<.22,phase:rand(0,9)}
  }
  function makeRat(u,v) {
    const g = new T.Group()
    const body = new T.Mesh(unitSphere,mat(0x4a4038,.9))
    body.scale.set(.34,.17,.15); body.position.y = .12; g.add(body)
    const head = new T.Mesh(unitSphere,mat(0x55483e,.9))
    head.scale.set(.16,.11,.1); head.position.set(.3,.13,0); g.add(head)
    const tail = box(g,-.42,.07,0,.5,.025,.025,0x9a7b72,{rough:.9})
    tail.rotation.z = .25
    g.position.set(u,TRACK_Y+.05,v)
    g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
    root.add(g)
    return {group:g,u,v,dir:Math.random()<.5?-1:1,speed:rand(1.2,2.6),wait:rand(0,4)}
  }
  // Drip droplets: one small elongated sphere each, recycled.
  for (const drip of drips) {
    const drop = new T.Mesh(unitSphere,mat(0x9fd4e8,.1,.1))
    drop.scale.set(.035,.09,.035); drop.frustumCulled = false
    root.add(drop); drip.mesh = drop
  }
  // Pigeons near the mezzanines.
  const pigeons = []
  for (const su of STATION_U) for (let i=0;i<3;i++) {
    const g = new T.Group()
    const body = new T.Mesh(unitSphere,mat(pick([0x8b93a1,0x6d7684,0xa8aeb8]),.85))
    body.scale.set(.19,.15,.13); body.position.y = .16; g.add(body)
    const head = new T.Mesh(unitSphere,mat(0x3f5a52,.8))
    head.scale.setScalar(.075); head.position.set(.16,.3,0); g.add(head)
    g.position.set(su+rand(-16,16),MEZZ_Y,rand(12,16))
    g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
    root.add(g)
    pigeons.push({group:g,phase:rand(0,9),home:g.position.clone()})
  }


  // ---- Merge static geometry ------------------------------------
  // Thousands of unit boxes/cylinders become a handful of meshes per
  // segment and material, with world-scale UVs for the PBR surfaces.
  // Meshes marked `replace` merge into their own group so they can
  // hide when the sourced version loads.
  const replaceGroups = {column:[],bin:[],tunnelShell:[]}
  const mergeStats = {before:0,after:0}
  function mergeStatic(group) {
    const byKey = new Map(), originals = []
    group.traverse(o => {
      if (!o.isMesh || o.userData.noMerge || o.material.transparent) return
      if (o.geometry !== unitBox && o.geometry !== unitCyl &&
          o.geometry !== unitSphere) return
      originals.push(o)
      const key = o.material.uuid+'|'+(o.userData.replace||'')
      if (!byKey.has(key)) byKey.set(key,{material:o.material,
        replace:o.userData.replace,geos:[]})
      const geo = o.geometry.clone()
      o.updateMatrix()
      geo.applyMatrix4(o.matrix)
      if (o.geometry === unitBox) {
        const pos = geo.attributes.position, nor = geo.attributes.normal
        const uv = geo.attributes.uv, scale = o.userData.uvScale||3
        for (let i=0;i<pos.count;i++) {
          const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i))
          const [a,b] = ax>.5?[pos.getZ(i),pos.getY(i)]
            : ay>.5?[pos.getX(i),pos.getZ(i)]:[pos.getX(i),pos.getY(i)]
          uv.setXY(i,a/scale,b/scale)
        }
      }
      byKey.get(key).geos.push(geo)
    })
    mergeStats.before += originals.length
    for (const o of originals) o.parent.remove(o)
    for (const {material,replace,geos} of byKey.values()) {
      const merged = mergeGeometries(geos,false)
      geos.forEach(g => g.dispose())
      if (!merged) continue
      merged.computeBoundingSphere()
      const mesh = new T.Mesh(merged,material)
      mesh.frustumCulled = true
      group.add(mesh)
      mergeStats.after++
      if (replace && replaceGroups[replace]) replaceGroups[replace].push(mesh)
    }
  }
  for (const seg of segments) mergeStatic(seg.group)
  mergeStatic(surface)

  // Dust motes + fake volumetric cones under the station lights.
  const dust = (() => {
    const n = 1100, pos = new Float32Array(n*3)
    for (let i=0;i<n;i++) {
      const inStation = Math.random()<.65
      pos[i*3] = inStation ? pick(STATION_U)+rand(-46,46) : rand(-300,300)
      pos[i*3+1] = rand(PLATFORM_Y+.3,CEILING_Y-.4)
      pos[i*3+2] = rand(-9.5,9.5)
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(pos,3))
    const points = new T.Points(geo,new T.PointsMaterial({color:0xffe9c4,
      size:.045,transparent:true,opacity:.32,depthWrite:false,
      blending:T.AdditiveBlending,sizeAttenuation:true}))
    points.frustumCulled = false; points.visible = false
    root.add(points); return points
  })()
  const lightCones = (() => {
    const geos = []
    for (const su of STATION_U) for (const side of [-1,1])
      for (let du=-36;du<=36;du+=18) {
        const geo = new T.ConeGeometry(3.1,4.5,18,1,true)
        geo.translate(su+du,CEILING_Y-2.3,side*7.6)
        geos.push(geo)
      }
    const mesh = new T.Mesh(mergeGeometries(geos,false),
      new T.MeshBasicMaterial({color:0xffdfae,transparent:true,opacity:.045,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
    mesh.frustumCulled = false; mesh.visible = false
    root.add(mesh); return mesh
  })()

  // ---- Sourced assets (lazy) -------------------------------------
  const assetGroup = new T.Group(); root.add(assetGroup)
  let assetState = 'idle', assetPromise = null
  const assetStats = {}
  let trainInstances = null
  const doorOpen = {1:0,'-1':0}
  const trainLights = trains.map(train => {
    const spot = new T.SpotLight(0xfff2cf,0,95,.46,.65,1.4)
    const glow = new T.PointLight(0xffe9c4,0,30,1.6)
    spot.visible = glow.visible = false
    root.add(spot,spot.target,glow)
    return {spot,glow}
  })
  function templatesOf(scene,node=null) {
    scene.updateMatrixWorld(true)
    // Relative to the scene root, NOT the node: quantized geometry
    // is normalized to -1..1 and the node's own scale/translation
    // carries its real size (train/station nodes are meshes).
    const inv = new T.Matrix4().copy(scene.matrixWorld).invert()
    const out = []
    ;(node||scene).traverse(o => {
      if (o.isMesh) out.push({geometry:o.geometry,material:o.material,
        matrix:new T.Matrix4().multiplyMatrices(inv,o.matrixWorld)})
    })
    return out
  }
  function addInstances(templates,matrices,parent) {
    const meshes = []
    for (const t of templates) {
      const im = new T.InstancedMesh(t.geometry,t.material,matrices.length)
      matrices.forEach((m,i) =>
        im.setMatrixAt(i,new T.Matrix4().multiplyMatrices(m,t.matrix)))
      im.instanceMatrix.needsUpdate = true
      im.frustumCulled = false
      parent.add(im); meshes.push(im)
    }
    return meshes
  }
  const placementMatrix = ({u,y,v,ry=0,s=1,sy=null}) =>
    new T.Matrix4().compose(new T.Vector3(u,y,v),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),ry),
      new T.Vector3(s,sy??s,s))
  async function applyTextures(tex) {
    const loader = new T.TextureLoader()
    const load = async (url,srgb) => {
      const t = await loader.loadAsync(url)
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 8
      if (srgb) t.colorSpace = T.SRGBColorSpace
      return t
    }
    for (const [name,def] of Object.entries(SURFACES)) {
      const maps = tex[def.tex]; if (!maps) continue
      const m = surfMats[name]
      if (maps.base) m.map = await load(maps.base,true)
      if (maps.normal) { m.normalMap = await load(maps.normal,false)
        m.normalScale.setScalar(.75) }
      if (maps.rough) m.roughnessMap = await load(maps.rough,false)
      m.color.setHex(def.tint)
      m.needsUpdate = true
    }
  }
  function loadAssets() {
    if (assetPromise) return assetPromise
    assetState = 'loading'
    assetPromise = import('./subway-assets.js').then(async mod => {
      await applyTextures(mod.SUBWAY_TEX)
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      const parse = async b64 => {
        const bin = atob(b64), bytes = new Uint8Array(bin.length)
        for (let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i)
        return (await loader.parseAsync(bytes.buffer,'')).scene
      }
      const [trainScene,propsScene,tunnelScene,stationScene] =
        await Promise.all([parse(mod.SUBWAY_GLB.train),
          parse(mod.SUBWAY_GLB.props),parse(mod.SUBWAY_GLB.tunnel),
          parse(mod.SUBWAY_GLB.station)])
      // Train: one InstancedMesh per body/door primitive, 8 cars.
      trainInstances = []
      for (const node of trainScene.children) {
        const meshes = templatesOf(trainScene,node).map(t => {
          const im = new T.InstancedMesh(t.geometry,t.material,
            TRAIN_CARS*2)
          im.frustumCulled = false
          assetGroup.add(im)
          return {im,matrix:t.matrix}
        })
        trainInstances.push({group:node.name,meshes})
      }
      // Props + station parts, instanced per kind.
      for (const [kind,list] of Object.entries(placements)) {
        const node = propsScene.getObjectByName(kind) ||
          stationScene.getObjectByName(kind)
        if (!node) { console.warn('subway prop missing',kind); continue }
        addInstances(templatesOf(
          propsScene.getObjectByName(kind)?propsScene:stationScene,node),
          list.map(placementMatrix),assetGroup)
      }
      // Tunnel lining per span, inside the culled segment groups.
      const tunnelTemplates = templatesOf(tunnelScene)
      for (const seg of segments) {
        if (!seg.tunnelSpan) continue
        const [u0,u1] = seg.tunnelSpan, len = u1-u0
        const count = Math.max(1,Math.round(len/31))
        const matrices = []
        for (let i=0;i<count;i++)
          matrices.push(new T.Matrix4().compose(
            new T.Vector3(u0+len*(i+.5)/count,TRACK_Y,0),
            new T.Quaternion().setFromAxisAngle(
              new T.Vector3(0,1,0),Math.PI/2),
            new T.Vector3(1,1,len/count/31)))
        addInstances(tunnelTemplates,matrices,seg.group)
      }
      for (const group of Object.values(replaceGroups))
        for (const mesh of group) mesh.visible = false
      Object.assign(assetStats,mod.SUBWAY_ASSET_STATS)
      assetState = 'ready'
    }).catch(err => {
      assetState = 'failed'
      console.warn('subway assets failed to load',err)
    })
    return assetPromise
  }
  const _m = new T.Matrix4(), _m2 = new T.Matrix4(), _q = new T.Quaternion(),
    _p = new T.Vector3(), _s = new T.Vector3(1,1,1),
    _yAxis = new T.Vector3(0,1,0),
    _zero = new T.Matrix4().makeScale(0,0,0)
  function updateTrainInstances(detailed) {
    if (!trainInstances) return
    trains.forEach((train,ti) => {
      const st = train.state, v = train.dir>0?-3.2:3.2
      _q.setFromAxisAngle(_yAxis,train.dir>0?0:Math.PI)
      for (let i=0;i<TRAIN_CARS;i++) {
        const u = st.u-train.dir*i*TRAIN_CAR_LEN
        for (const {group,meshes} of trainInstances) {
          let offset = 0
          if (group === 'doorAminus') offset = -doorOpen[train.dir]*.62
          if (group === 'doorAplus') offset = doorOpen[train.dir]*.62
          _p.set(u,TRACK_Y+1.15,v)
          _m.compose(_p,_q,_s).multiply(
            _m2.makeTranslation(offset,0,-1.5))
          for (const {im,matrix} of meshes)
            im.setMatrixAt(ti*TRAIN_CARS+i,detailed[ti]
              ? _m2.multiplyMatrices(_m,matrix) : _zero)
        }
      }
    })
    for (const {meshes} of trainInstances)
      for (const {im} of meshes) im.instanceMatrix.needsUpdate = true
  }

  // ---- HUD: nearest entrance on the surface, line map below ------
  let hud = null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.id = 'expansion-subway'
    hud.setAttribute('aria-hidden','true')
    hud.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);'+
      'z-index:6;font:700 12px/1.35 system-ui,sans-serif;letter-spacing:.08em;color:#fff;'+
      'text-shadow:0 1px 4px #000c;pointer-events:none;text-align:center;display:none;'+
      'background:rgba(8,12,16,.55);padding:6px 14px;border-radius:99px;border:1px solid #2fbf7188'
    document.body.append(hud)
  }

  const ambient = new T.HemisphereLight(0xdfe8f2,0x2a2622,0)
  root.add(ambient)
  // Green globe glow at each entrance kiosk (nearest two lit).
  const entranceLights = entrancesLocal().map(e => {
    const light = new T.PointLight(e.kind==='emergency'?0xf2c230:0x51e08a,
      0,30,1.7)
    light.position.set(e.u,SIDEWALK_Y+4.6,e.v+.6)
    light.visible = false
    root.add(light)
    return {light,...e}
  })
  let elapsed = 0, hurtCooldown = 0
  const entrances = entrancesLocal().map(e => ({...e,...localToWorld(net,e.u,e.v)}))
  const stations = STATION_U.map((u,i) => ({name:STATION_NAMES[i],u,
    ...localToWorld(net,u,0),entrance:entrances[i]}))

  function shapes(player) {
    const out = []
    for (const c of colliders) {
      if (player && Math.hypot(c.x-player.x,c.z-player.z) > 185) continue
      out.push(c)
    }
    // Train cars as dynamic colliders with their velocity.
    for (const train of trains) {
      const st = train.state
      for (let i=0;i<TRAIN_CARS;i++) {
        const u = st.u-train.dir*i*TRAIN_CAR_LEN
        const v = train.dir>0?-3.2:3.2
        if (player) {
          const p = localToWorld(net,u,v)
          if (Math.hypot(p.x-player.x,p.z-player.z) > 185) continue
        }
        const p = localToWorld(net,u,v)
        const vel = localToWorld({x:0,z:0,yaw:net.yaw},st.speed,0)
        out.push({id:940000+(train.dir>0?0:10)+i,x:p.x,y:TRACK_Y+1.85,z:p.z,
          w:TRAIN_CAR_LEN-1,h:3.7,d:2.95,yaw:net.yaw,
          vx:vel.x,vy:0,vz:vel.z,tag:'train',grip:true,roof:true})
      }
    }
    return out
  }

  function step(dt,player,action) {
    elapsed += dt; hurtCooldown -= dt
    const local = worldToLocal(net,player.x,player.z)
    const underground = player.y < STREET_Y-1.2 &&
      Math.abs(local.u) < LINE_END+24 && Math.abs(local.v) < 46
    ambient.intensity = underground ? .62 : 0
    // Lazy-load the sourced assets when the player nears an entrance
    // or is already below; the procedural station covers the wait.
    if (assetState === 'idle' && (underground ||
        entrances.some(e => Math.hypot(e.x-player.x,e.z-player.z) < 430)))
      loadAssets()
    dust.visible = lightCones.visible = underground
    assetGroup.visible = underground
    if (underground) {
      dust.position.y = Math.sin(elapsed*.24)*.14
      dust.position.x = Math.sin(elapsed*.07)*.5
    }
    for (const entry of entranceLights) {
      const p = localToWorld(net,entry.u,entry.v)
      const near = !underground &&
        Math.hypot(p.x-player.x,p.z-player.z) < 75 &&
        player.y < STREET_Y+70
      entry.light.visible = near
      entry.light.intensity = near ? 26 : 0
    }
    // Culling: underground segments only draw near / below ground;
    // surface kiosks always draw (they are the way in). Lights are
    // visibility-culled too, so the shader only loops nearby ones.
    for (const seg of segments) {
      const p = localToWorld(net,seg.u,seg.v)
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      seg.group.visible = underground ? dist < 240 : dist < 120
      for (const entry of seg.lights) {
        const on = underground && dist < 175
        entry.light.visible = on
        entry.light.intensity = on ? entry.intensity : 0
      }
    }
    // Trains: Dekogon instanced cars near/underground (LOD), the
    // procedural cars otherwise; doors slide at platforms, headlight
    // spotlight + interior glow on the detailed train.
    const detailed = trains.map(train =>
      assetState === 'ready' && underground &&
      Math.abs(local.u-train.state.u) < 205)
    trains.forEach((train,ti) => {
      train.state = trainState(elapsed,train.dir)
      train.group.position.set(train.state.u,0,0)
      train.group.visible = !detailed[ti] && (underground ||
        Math.abs(local.u-train.state.u) < 160)
      const target = train.state.doors ? 1 : 0
      doorOpen[train.dir] += clamp(target-doorOpen[train.dir],
        -dt*1.5,dt*1.5)
      const {spot,glow} = trainLights[ti]
      const front = train.state.u+train.dir*(TRAIN_CAR_LEN/2)
      const v = train.dir>0?-3.2:3.2
      spot.visible = glow.visible = detailed[ti]
      if (detailed[ti]) {
        spot.position.set(front,TRACK_Y+2.2,v)
        spot.target.position.set(front+train.dir*55,TRACK_Y+.8,v)
        spot.intensity = 900
        glow.position.set(train.state.u-train.dir*TRAIN_CAR_LEN,
          TRACK_Y+2.6,v)
        glow.intensity = 46
      }
    })
    if (assetState === 'ready') updateTrainInstances(detailed)
    // Train danger: standing in its path at speed is lethal; a slow
    // nudge at the platform hurts and shoves.
    if (underground && hurtCooldown <= 0 && Math.abs(local.v) < 5.2 &&
        player.y < PLATFORM_Y+.4) {
      for (const train of trains) {
        const st = train.state
        const v = train.dir>0?-3.2:3.2
        if (Math.abs(local.v-v) > 1.75) continue
        const front = st.u+train.dir*(TRAIN_CAR_LEN/2)
        const back = st.u-train.dir*((TRAIN_CARS-1)*TRAIN_CAR_LEN+TRAIN_CAR_LEN/2)
        if (local.u < Math.min(front,back) || local.u > Math.max(front,back)) continue
        if (Math.abs(st.speed) > 7) { kill?.('train'); hurtCooldown = 2 }
        else if (Math.abs(st.speed) > .5) {
          hurt?.(18,'train'); hurtCooldown = 1
        }
      }
    }
    // Commuters: wait, stroll the platform, step to the edge as their
    // train arrives, sit on benches.
    for (const c of commuters) {
      const near = underground && Math.abs(local.u-c.u) < 130
      c.group.visible = near
      if (!near) continue
      c.wait -= dt
      c.setDetail?.(Math.hypot(local.u-c.u,local.v-c.v) < 38)
      if (c.seated && c.y === PLATFORM_Y) {
        c.group.position.set(c.homeU,PLATFORM_Y+.52,Math.sign(c.v)*9.3)
        c.group.rotation.y = c.v>0?Math.PI:0
        poseFigure(c,'sit',elapsed+c.phase)
        continue
      }
      if (c.wait <= 0) {
        c.targetU = c.stationU+rand(-42,42)
        c.wait = rand(3,9)
      }
      const du = c.targetU-c.u
      if (Math.abs(du) > .3) {
        c.u += Math.sign(du)*Math.min(Math.abs(du),c.speed*dt)
        c.group.rotation.y = du>0?Math.PI/2:-Math.PI/2
        c.group.position.y = c.y
        c.stride = (c.stride??c.phase)+dt*c.speed*3.6
        poseFigure(c,'walk',c.stride)
      } else {
        c.group.position.y = c.y
        poseFigure(c,'idle',elapsed+c.phase)
      }
      c.group.position.x = c.u
      c.group.position.z = c.v
    }
    for (const rat of rats) {
      rat.group.visible = underground && Math.abs(local.u-rat.u) < 90
      if (!rat.group.visible) continue
      rat.wait -= dt
      if (rat.wait <= 0) {
        rat.u += rat.dir*rat.speed*dt
        if (Math.random() < dt*.25) { rat.dir *= -1; rat.wait = rand(.5,3) }
        rat.u = clamp(rat.u,-LINE_END+6,LINE_END-6)
      }
      rat.group.position.x = rat.u
      rat.group.rotation.y = rat.dir>0?0:Math.PI
    }
    for (const drip of drips) {
      const k = (elapsed*.55+drip.phase)%1
      drip.mesh.visible = underground && Math.abs(local.u-drip.u) < 70
      drip.mesh.position.set(drip.u,drip.y-(drip.y-drip.floor)*k*k,drip.v)
    }
    for (const pigeon of pigeons) {
      pigeon.group.visible = underground && Math.abs(local.u-pigeon.home.x) < 90
      if (!pigeon.group.visible) continue
      const t = elapsed*.7+pigeon.phase
      pigeon.group.position.x = pigeon.home.x+Math.sin(t)*1.6
      pigeon.group.position.z = pigeon.home.z+Math.cos(t*1.3)*1.1
      pigeon.group.rotation.y = Math.atan2(Math.cos(t),-Math.sin(t*1.3))
      pigeon.group.position.y = MEZZ_Y+Math.abs(Math.sin(elapsed*9+pigeon.phase))*.02
    }
    // HUD marker / line map.
    if (hud) {
      if (underground) {
        const nearest = STATION_NAMES[STATION_U.reduce((best,u,i) =>
          Math.abs(local.u-u)<Math.abs(local.u-STATION_U[best])?i:best,0)]
        hud.style.display = ''
        hud.textContent = `K LINE · Harbor — Summit Central — Foundry · near ${nearest} · EXIT signs to street`
      } else {
        let best = null, bestDist = Infinity
        for (const e of entrances) {
          const d = Math.hypot(e.x-player.x,e.z-player.z)
          if (d < bestDist) { bestDist = d; best = e }
        }
        if (best && bestDist < 320 && player.y < STREET_Y+90) {
          hud.style.display = ''
          hud.textContent = `SUBWAY · ${best.name} entrance ${Math.round(bestDist)} m`
        } else hud.style.display = 'none'
      }
    }
    return {underground,local}
  }

  return {step,shapes,net,stations,entrances,trains,loadAssets,
    mergeStats,assetStats,placements,
    get assetState() { return assetState },
    get assetsReady() { return assetPromise },
    get elapsed() { return elapsed }}
}

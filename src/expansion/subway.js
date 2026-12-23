import * as T from 'three'
import {classifyGroundShape, makePerson, STREET_Y, SIDEWALK_Y} from './streetlife.js'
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
export const TRAIN_CARS = 4, TRAIN_CAR_LEN = 18.5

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
  const segments = [] // {group,u,v,light?} culled by distance/depth
  const segment = (u,v) => {
    const group = new T.Group(); root.add(group)
    const seg = {group,u,v}; segments.push(seg); return seg
  }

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
    const m = new T.Mesh(unitBox,opts.material||mat(color,opts.rough??.72,opts.metal??0,opts.emissive??0))
    m.scale.set(w,h,d); m.position.set(u,y,v)
    if (opts.ry) m.rotation.y = opts.ry
    if (opts.rz) m.rotation.z = opts.rz
    m.frustumCulled = false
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
        alongV?Math.abs(run)/steps+.06:width,0x8b9096,{rough:.85})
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
  const wallRun = (parent,u,y,v,w,h,d,color=0x9aa0a3) =>
    box(parent,u,y,v,w,h,d,color,{collide:true,rough:.9})

  // ---- Safety shell: a floor under everything and end walls, so no
  // gap in the layout can drop the player out of the world.
  {
    const seg = segment(0,0)
    box(seg.group,0,-32.6,8,LINE_END*2+40,.5,92,0x2c2f33,{collide:true})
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
    box(g,su,TRACK_Y-.15,0,L+8,.3,13,0x33363a,{collide:true,rough:.95})
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,su,TRACK_Y+.16,trackV+railOff,L+8,.14,.09,0xb9c0c8,{rough:.3,metal:.85})
      for (let u=-L/2;u<=L/2;u+=2.4)
        box(g,su+u,TRACK_Y+.05,trackV,1.1,.09,2.1,0x4a3a2c,{rough:.95})
      // Third rail with yellow guard.
      box(g,su,TRACK_Y+.28,trackV+(trackV<0?-1.35:1.35),L+8,.1,.16,0xf2c230,{rough:.6})
    }
    // Platforms both sides, yellow edge, tactile strip.
    for (const side of [-1,1]) {
      const pv = side*7.6
      box(g,su,PLATFORM_Y-.35,pv,L,.7,5.4,0x7d8288,{collide:true,rough:.9})
      box(g,su,PLATFORM_Y+.02,side*5.25,L,.05,.55,0xf2c230,{rough:.8})
      box(g,su,PLATFORM_Y+.02,side*6.05,L,.05,.4,0xd8d2c4,{rough:.9})
      // Tiled back wall with accent band and name signs.
      wallRun(g,su,(PLATFORM_Y+CEILING_Y)/2,side*10.5,L,CEILING_Y-PLATFORM_Y,.6,tile)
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
        box(g,su+du,PLATFORM_Y+.48,side*9.3,3.6,.12,.62,0x7a5a3d,{collide:true,rough:.8})
        box(g,su+du,PLATFORM_Y+.85,side*9.62,3.6,.55,.1,0x7a5a3d,{rough:.8})
        for (const leg of [-1.5,1.5])
          box(g,su+du+leg,PLATFORM_Y+.22,side*9.3,.12,.44,.55,0x2e3237,{metal:.5,rough:.5})
      }
      for (const du of [-22,22]) {
        const bin = new T.Mesh(unitCyl,mat(0x2e6b4f,.55,.35))
        bin.scale.set(.62,.95,.62); bin.position.set(su+du,PLATFORM_Y+.48,side*9.4)
        bin.frustumCulled = false; g.add(bin)
        solid(su+du,PLATFORM_Y+.48,side*9.4,.62,.95,.62,{tag:'prop'})
      }
      for (let du=-42;du<=42;du+=14) {
        box(g,su+du,(PLATFORM_Y+CEILING_Y)/2,side*8.9,.55,CEILING_Y-PLATFORM_Y,.55,
          0x3f6b57,{collide:true,rough:.5,metal:.35})
        box(g,su+du,PLATFORM_Y+1.15,side*8.9,.62,.5,.62,0xf2c230,{rough:.6})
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
    }
    // Ceiling with light strips, pipes, cable trays.
    box(g,su,CEILING_Y+.3,0,L+8,.6,22,0x4a4e52,{collide:true,rough:.95})
    for (const v of [-7.6,0,7.6])
      box(g,su,CEILING_Y-.06,v,L,.1,.5,0xfff3d6,{emissive:0xffe9bb,rough:.4})
    for (const v of [-9.6,9.6]) {
      const pipe = new T.Mesh(unitCyl,mat(0x6b7280,.45,.6))
      pipe.scale.set(.34,L,.34); pipe.rotation.z = Math.PI/2
      pipe.position.set(su,CEILING_Y-.42,v); pipe.frustumCulled = false; g.add(pipe)
    }
    const light = new T.PointLight(0xffe6c0,0,58,1.55)
    light.position.set(su,CEILING_Y-.8,0); g.add(light); seg.light = light
    // End walls with tunnel mouths (gap in the middle for tracks).
    for (const end of [-1,1]) {
      for (const side of [-1,1])
        wallRun(g,su+end*(L/2+2),(PLATFORM_Y+CEILING_Y)/2,side*8.6,1.2,
          CEILING_Y-PLATFORM_Y,4.4,tileDark)
      box(g,su+end*(L/2+2),CEILING_Y-.35,0,1.2,.7,13.4,tileDark,{collide:true})
    }

    // ---- Mezzanine + entrance stair (v+ side) ----
    const mz = segment(su,18)
    const mg = mz.group
    box(mg,su,MEZZ_Y-.25,17,44,.5,15,0x84898f,{collide:true,rough:.9})
    box(mg,su,CEILING_Y+1.9,17,44,.5,15,0x4a4e52,{collide:true,rough:.95})
    for (const side of [-1,1])
      wallRun(mg,su+side*22,(MEZZ_Y+CEILING_Y+1.9)/2,17,.6,6.6,15,tile)
    // Back wall with a gap where the entrance stair comes down.
    for (const side of [-1,1])
      wallRun(mg,su+side*12.5,(MEZZ_Y+CEILING_Y+1.9)/2,24.3,19,6.6,.6,tile)
    // Opening wall toward the platform with stair + bridge gaps.
    for (const [cu,w] of [[su-18.25,7.5],[su-6.5,6],[su+6.5,6],[su+18.25,7.5]])
      wallRun(mg,cu,(MEZZ_Y+CEILING_Y+1.9)/2,9.8,w,6.6,.6,tile)
    // Stairs mezzanine -> platform (both platforms via a bridge).
    for (const du of [-12,12]) {
      flight(mg,su+du,9.8,MEZZ_Y,su+du,5.6,PLATFORM_Y,4.6)
      // Bridge over the tracks at mezzanine level between stairs.
    }
    box(mg,su,MEZZ_Y-.2,0,7,.4,11,0x6d7278,{collide:true,rough:.85})
    box(mg,su,MEZZ_Y-.2,7.6,7,.4,4.6,0x6d7278,{collide:true,rough:.85})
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
    }
    // Ticket machines, map, signs, ads on the mezzanine.
    for (const du of [-18,-15.6,15.6,18]) {
      box(mg,su+du,MEZZ_Y+.85,23.6,1.15,1.7,.7,0x2b3440,{collide:true,rough:.45,metal:.4})
      box(mg,su+du,MEZZ_Y+1.25,23.22,.85,.65,.06,0x9fd8ff,{emissive:0x3d7ea6})
    }
    sign(mg,su,MEZZ_Y+3.1,23.95,13,2.6,signTexture([name.toUpperCase()+' STATION','K LINE']),Math.PI)
    sign(mg,su-19,MEZZ_Y+2.2,16,6.4,3.2,mapTexture(),Math.PI/2)
    for (const [i,du] of [-16,16].entries())
      sign(mg,su+du,MEZZ_Y+2.1,23.95,5.6,2.1,adTexture(i+index+3),Math.PI)
    const mzLight = new T.PointLight(0xffe6c0,0,44,1.55)
    mzLight.position.set(su,CEILING_Y+1.2,17); mg.add(mzLight); mz.light = mzLight
    // Entrance stair: mezzanine up to the street, two flights with a
    // landing, inside a walled shaft.
    flight(mg,su,23.8,MEZZ_Y,su,31.5,-23.2,5.2)
    box(mg,su,-23.45,32.6,5.6,.5,2.4,0x84898f,{collide:true,rough:.9})
    flight(mg,su,33.6,-23.2,su,40.5,SIDEWALK_Y,5.2)
    for (const side of [-1,1])
      wallRun(mg,su+side*2.9,-23.4,32,.55,8.6,19,tileDark)
    box(mg,su,-19.7,28.5,6.4,.5,11,0x4a4e52,{collide:true,rough:.95})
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
      const puddle = new T.Mesh(unitCyl,mat(0x2c3e50,.08,.35))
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
      box(g,u+side*2.9,SIDEWALK_Y+.55,vTop-3.4,.28,1.1,7.6,0x2e4a3a,
        {collide:true,rough:.5,metal:.4})
      box(g,u+side*2.9,SIDEWALK_Y+1.16,vTop-3.4,.4,.12,7.6,0xc7ccd4,
        {rough:.35,metal:.7})
    }
    box(g,u,SIDEWALK_Y+.55,vTop-7.2,6.1,1.1,.28,0x2e4a3a,{collide:true,rough:.5,metal:.4})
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
    box(g,cu,TRACK_Y-.15,0,len,.3,13,0x2e3134,{collide:true,rough:.95})
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,cu,TRACK_Y+.16,trackV+railOff,len,.14,.09,0xaab2bc,{rough:.3,metal:.85})
      for (let u=u0+1;u<u1;u+=3.2)
        box(g,u,TRACK_Y+.05,trackV,1.1,.09,2.1,0x42342a,{rough:.95})
    }
    // Side walkways so the tunnel is walkable clear of the trains.
    for (const side of [-1,1]) {
      box(g,cu,-30.95,side*5.9,len,.5,1.9,0x5f646a,{collide:true,rough:.92})
      box(g,cu,-30.68,side*5.15,len,.06,.3,0xf2c230,{rough:.8})
      wallRun(g,cu,(TRACK_Y+CEILING_Y)/2,side*7.1,len,CEILING_Y-TRACK_Y,.6,0x565b60)
      // Cable runs + small signs along the wall.
      box(g,cu,CEILING_Y-1.1,side*6.72,len,.16,.16,0x22262b,{rough:.7})
      box(g,cu,CEILING_Y-1.45,side*6.72,len,.1,.1,0x8a4a2a,{rough:.6,metal:.4})
    }
    box(g,cu,CEILING_Y+.3,0,len,.6,15,0x42464a,{collide:true,rough:.95})
    // Arched ribs + sparse lights: swingable, readable in the dark.
    for (let u=u0+8;u<u1;u+=16) {
      for (const side of [-1,1])
        box(g,u,(TRACK_Y+CEILING_Y)/2,side*6.75,.5,CEILING_Y-TRACK_Y,.35,0x3a3e42,{rough:.8})
      box(g,u,CEILING_Y-.25,0,.5,.5,13.8,0x3a3e42,{rough:.8})
      box(g,u,CEILING_Y-.55,0,1.6,.09,.42,0xffe9bb,{emissive:0xffd98a})
    }
    const light = new T.PointLight(0xffd9a0,0,52,1.6)
    light.position.set(cu,CEILING_Y-.9,0); g.add(light); seg.light = light
    for (let i=0;i<2;i++) rats.push(makeRat(rand(u0+6,u1-6),pick([-5.9,5.9])))
    drips.push({u:rand(u0+8,u1-8),v:rand(-4,4),y:CEILING_Y-.3,floor:TRACK_Y,phase:Math.random()})
  }
  // Emergency exits: side passage + stair to a street hatch kiosk.
  for (const eu of EMERGENCY_U) {
    const seg = segment(eu,16), g = seg.group
    box(g,eu,-31.0,13,5,.5,13,0x5f646a,{collide:true,rough:.92})
    for (const side of [-1,1])
      wallRun(g,eu+side*2.8,-28.2,13,.55,6.4,13,0x565b60)
    box(g,eu,-24.9,13,6.2,.5,13.6,0x42464a,{collide:true,rough:.95})
    flight(g,eu,18.5,-30.75,eu,26,-24.6,4.2)
    box(g,eu,-24.85,27.2,4.8,.5,2.6,0x6d7278,{collide:true,rough:.9})
    flight(g,eu,28.4,-24.6,eu,34.5,SIDEWALK_Y,4.2)
    for (const side of [-1,1])
      wallRun(g,eu+side*2.4,-22.6,27,.5,7.6,15,0x565b60)
    const tex = signTexture(['EMERGENCY EXIT ↑','to street'],{accent:'#f2c230'})
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,0)
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,Math.PI)
    const light = new T.PointLight(0xffe6c0,0,36,1.6)
    light.position.set(eu,-26,14); g.add(light); seg.light = light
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
    const made = makePerson(false)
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

  const ambient = new T.AmbientLight(0xcfd8e6,0)
  root.add(ambient)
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
    ambient.intensity = underground ? .38 : 0
    // Culling: underground segments only draw near / below ground;
    // surface kiosks always draw (they are the way in).
    for (const seg of segments) {
      const p = localToWorld(net,seg.u,seg.v)
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      seg.group.visible = underground ? dist < 240 : dist < 120
      if (seg.light) seg.light.intensity = underground && dist < 150 ? 95 : 0
    }
    for (const train of trains) {
      train.state = trainState(elapsed,train.dir)
      train.group.position.set(train.state.u,0,0)
      train.group.visible = underground ||
        Math.abs(local.u-train.state.u) < 160
    }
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
      if (c.seated && c.y === PLATFORM_Y) {
        c.group.position.set(c.homeU,PLATFORM_Y+.52,Math.sign(c.v)*9.3)
        c.group.rotation.y = c.v>0?Math.PI:0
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
        c.group.position.y = c.y+Math.abs(Math.sin(elapsed*7+c.phase))*.04
      } else c.group.position.y = c.y
      c.group.position.x = c.u
      c.group.position.z = c.v
      if (c.legs) for (const [i,leg] of c.legs.entries())
        leg.hip.rotation.x = Math.sin(elapsed*7+c.phase+(i?Math.PI:0))*.55
      if (c.arms) for (const [i,arm] of c.arms.entries())
        arm.shoulder.rotation.x = Math.sin(elapsed*7+c.phase+(i?0:Math.PI))*.4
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

  return {step,shapes,net,stations,entrances,trains,
    get elapsed() { return elapsed }}
}

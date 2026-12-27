import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {rigLight} from '../render/light-rig.js'
import {releaseStatic} from '../render/release.js'

// A small fleet (capped at three) of helicopters: a news ship on a
// varied orbit, a police ship working hover/search stations, and an
// air-EMS ship flying cross-city transits with rooftop-pad landing
// approaches. Each has designated, ring-marked swing anchors under
// the belly, both skids and the tail boom; its fuselage, tail,
// stabilizer, steps and skid rails are exact dynamic colliders
// (land/ride), and its main and tail rotor discs are lethal. The
// fleet shares ONE real spotlight (search/landing, assigned to the
// nearest ship that needs it) and one pooled spatial-audio rig;
// every other light is an emissive lens + glow sprite, so the light
// budget does not grow with the fleet.
//
// The airframe is a real sourced model, not primitives: "Helicopter" by
// Polyfork (https://polyfork.dev/asset/helicopter-9d1986), CC BY 4.0,
// embedded below as a meshopt-compressed GLB (quantized, recoloured,
// rescaled; see ASSET-LICENCES.md). Its rotor-main / rotor-tail nodes
// keep their own pivots and spin. A procedural fallback flies until the
// GLB parses (and if it ever fails), so the helicopter is never absent.
//
// Frames: LOCAL coordinates are the model frame before the group scale
// (HELI_SCALE_XZ across/along, HELI_SCALE_Y tall). Nose is +Z, port
// (red nav light) is +X. Every collider and hazard below is stated in
// local metres and converted with the same scale, so the boxes the
// motor collides with are the boxes you see. Bank/pitch are visual
// only (a few degrees); colliders are yaw-only OBBs, which is the
// motor's shape language.
export const HELI_SCALE_XZ = 1.5
export const HELI_SCALE_Y = 1.22
export const ROTOR_LOCAL_RADIUS = 7.6
export const ROTOR_RADIUS = ROTOR_LOCAL_RADIUS*HELI_SCALE_XZ // 11.4 m
export const ROTOR_Y_LOCAL = 2.35
export const ROTOR_Y = ROTOR_Y_LOCAL*HELI_SCALE_Y
export const MAST_Z_LOCAL = -1.23 // mast sits over the rear cabin
export const SKID_Y_LOCAL = -2.35
export const SKID_Y = SKID_Y_LOCAL*HELI_SCALE_Y
export const ANCHOR_RANGE = 205
export const TAIL_ROTOR_LOCAL = {x:.41,y:.23,z:-9.35,ry:1.18,rz:1.20}
// Lifecycle: every ship begins and ends its present window landed
// on its own helipad. It appears on the pad with rotors stopped,
// spools up, lifts vertically to a hover, transits to its mission
// (news orbit / police hover-search stations / EMS pad-to-pad),
// returns, descends vertically onto the pad, spools down to a stop,
// and only then despawns. It stays absent a couple of minutes
// before the next appearance spawns landed on the same pad, so
// nothing ever pops in or out of the sky. At t=0 the offsets put
// the news ship mid-orbit, the police ship spooling up on its pad
// and the EMS ship mid-transit: a plausible sky on load, with no
// ship caught mid-spawn.
export const HELI_ABSENT = 120
const SPOOL_UP = 13, TAKEOFF = 9, LANDING = 9, SPOOL_DOWN = 11,
  STOPPED = 5, HOVER_RISE = 48
// Fleet roster. One sourced airframe (below) in three liveries with
// role equipment, slightly different scales and rotor speeds; the
// scale is folded into colliders, rotor discs and anchors, so what
// you see is what you hit. `clearance` is the extra building-
// avoidance height per ship, keeping the fleet in stacked bands
// when several ships climb over the same tower.
export const HELI_FLEET = [
  {index:0,id:'news',role:'orbit',label:'NEWS 7',sub:'SKY NEWS',
   reg:'N7NEWS',scale:1,cycle:420,present:300,offset:70,
   depart:30,return:30,padOffset:[-480,120],clearance:28,
   rotor:23,body:0xf2f3f5,accent:0xc8102e,secondary:0x1d4e89,
   tip:[.72,.08,.1]},
  {index:1,id:'police',role:'hover-search',label:'POLICE',
   sub:'AIR SUPPORT',reg:'NPD-2',scale:1.07,cycle:380,present:260,
   offset:10,depart:22,return:22,padOffset:[560,-140],clearance:0,
   rotor:21.5,body:0x14264d,accent:0xf4f6f8,
   secondary:0x0b1220,tip:[.92,.92,.9]},
  {index:2,id:'ems',role:'transit-landing',label:'AIR EMS',
   sub:'RESCUE',reg:'N911EM',scale:.94,cycle:328,present:208,
   offset:46,depart:0,return:0,padOffset:[-365,-265],clearance:14,
   rotor:24.5,body:0xf6f4ef,accent:0xe85d10,
   secondary:0xb81f24,tip:[.9,.36,.05]},
]
export const heliDef = def => typeof def === 'number'
  ? HELI_FLEET[def] : typeof def === 'string'
  ? HELI_FLEET.find(d => d.id === def) ?? HELI_FLEET[0]
  : def ?? HELI_FLEET[0]
// Designated swing attachment points (local metres), each with a
// pulsing amber ring marker in the world. Belly hook is the classic
// catch; skid rings reward a precise throw; the boom ring hangs
// clear of the tail rotor (z -7.2 vs the disc at -9.35).
export const HELI_ANCHORS = [
  {kind:'belly',at:[0,-2.43,0]},
  {kind:'skid-left',at:[1.6,-2.42,-.75]},
  {kind:'skid-right',at:[-1.6,-2.42,-.75]},
  {kind:'tail-boom',at:[0,-.62,-7.2]},
]
// Cruise altitude for a city whose summit roof is summitY: well above
// ordinary rooftops, still within ANCHOR_RANGE of a tall one.
export const cruiseAltitude = summitY => Math.min(315,Math.max(245,summitY*.62))

const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const smooth = v => { v = clamp(v,0,1); return v*v*(3-2*v) }
const smoother = v => { v = clamp(v,0,1)
  return v*v*v*(v*(v*6-15)+10) }

// Exact local collision boxes, measured from the scaled model:
// fuselage cabin z -4.35..4.35 x +-1.70 belly -1.76 roof 1.04; engine
// deck to 1.87; tail boom z -10.05..-4.35; fin and stabilizer at the
// tail; skid rails x +-1.60, tops at -2.10, z -3.82..2.33; boarding
// steps outboard of the rails. `damage` boxes hurt on a body impact;
// rideable surfaces (skids, steps, cross tubes) only collide.
export const HELI_BOXES = [
  {name:'fuselage',tag:'helicopter',cx:0,cy:-.36,cz:0,w:3.4,h:2.8,d:8.7,roof:true,damage:true},
  {name:'engine',tag:'helicopter',cx:0,cy:1.34,cz:-1.85,w:2.3,h:1.06,d:4.7,roof:true,damage:true},
  {name:'mast',tag:'helicopter',cx:0,cy:2.05,cz:MAST_Z_LOCAL,w:.55,h:.8,d:.55,roof:false,damage:true},
  {name:'boom',tag:'helicopter-tail',cx:0,cy:.06,cz:-7.2,w:.95,h:.9,d:5.7,roof:true,damage:true},
  {name:'fin',tag:'helicopter-tail',cx:0,cy:.22,cz:-9.56,w:.3,h:2.3,d:.98,roof:false,damage:true},
  {name:'stabilizer',tag:'helicopter-tail',cx:0,cy:.12,cz:-7.85,w:3.05,h:.22,d:.85,roof:true,damage:true},
  {name:'skid-left',tag:'helicopter-skid',cx:1.6,cy:-2.22,cz:-.75,w:.34,h:.25,d:6.15,roof:true,damage:false},
  {name:'skid-right',tag:'helicopter-skid',cx:-1.6,cy:-2.22,cz:-.75,w:.34,h:.25,d:6.15,roof:true,damage:false},
  {name:'step-left',tag:'helicopter-skid',cx:1.98,cy:-1.95,cz:.55,w:.55,h:.16,d:1.7,roof:true,damage:false},
  {name:'step-right',tag:'helicopter-skid',cx:-1.98,cy:-1.95,cz:.55,w:.55,h:.16,d:1.7,roof:true,damage:false},
  {name:'crosstube-front',tag:'helicopter-skid',cx:0,cy:-1.98,cz:1.75,w:3.3,h:.18,d:.24,roof:true,damage:false},
  {name:'crosstube-rear',tag:'helicopter-skid',cx:0,cy:-1.98,cz:-2.75,w:3.3,h:.18,d:.24,roof:true,damage:false},
]

// Helipads: one home pad per ship plus the EMS destination pad.
// Offsets are desired spots relative to the city centre; when the
// caller supplies building data (ctx.shapes in Sunset, ctx.towers
// in Manhattan) each pad is resolved onto a real, clear rooftop
// near its offset, and a visible pad deck is built there. Without
// building data the pad sits at the offset on a pylon platform.
export const HELI_PADS = [
  {id:'news',offset:HELI_FLEET[0].padOffset},
  {id:'police',offset:HELI_FLEET[1].padOffset},
  {id:'ems',offset:HELI_FLEET[2].padOffset},
  {id:'ems-b',offset:[385,305]},
]
// Deck disc radius, and the obstruction-free cylinder around a pad
// centre: the tail fin reaches ~16.1 m astern on the largest ship,
// past the deck edge, so anything poking above deck level inside
// 17 m (rooftop plant, a penthouse tier, a taller neighbour) would
// be clipped by the deck, the skids, the boom or the fin on landing.
export const HELI_PAD_RADIUS = 13.5
export const HELI_PAD_CLEAR_RADIUS = 17
const shapeTop = s => s.top ?? (s.y ?? 0)+(s.h ?? 0)/2+
  Math.abs(s.slope ?? 0)*(s.d ?? 0)/2
const shapeW = s => s.w ?? (s.r ? s.r*2 : 0)
const shapeD = s => s.d ?? (s.r ? s.r*2 : 0)
// Point-to-rotated-rectangle distance in plan view.
function rectDist(s,x,z) {
  const c = Math.cos(s.yaw ?? 0), q = Math.sin(s.yaw ?? 0)
  const u = (x-s.x)*c-(z-s.z)*q, v = (x-s.x)*q+(z-s.z)*c
  return Math.hypot(Math.max(Math.abs(u)-shapeW(s)/2,0),
    Math.max(Math.abs(v)-shapeD(s)/2,0))
}
export function resolveHeliPads(centre = [0,0], altitude = 272,
    buildings = [], opts = {}) {
  // Wrapped once with precomputed top/trig: the city may hand over
  // tens of thousands of shapes and this runs during loading.
  const near = []
  for (const s of buildings ?? []) {
    if (!Number.isFinite(s?.x) || !Number.isFinite(s?.z)) continue
    const top = shapeTop(s)
    if (top <= 38 ||
        Math.hypot(s.x-centre[0],s.z-centre[1]) >= 1250) continue
    const yaw = s.yaw ?? 0
    near.push({x:s.x,z:s.z,top,w:shapeW(s),d:shapeD(s),tag:s.tag,
      slope:s.slope ?? 0,cos:Math.cos(yaw),sin:Math.sin(yaw)})
  }
  const rectD = (b,x,z) => {
    const u = (x-b.x)*b.cos-(z-b.z)*b.sin
    const v = (x-b.x)*b.sin+(z-b.z)*b.cos
    return Math.hypot(Math.max(Math.abs(u)-b.w/2,0),
      Math.max(Math.abs(v)-b.d/2,0))
  }
  const cell = 200, grid = new Map()
  for (const b of near) {
    const key = Math.floor(b.z/cell)*8192+Math.floor(b.x/cell)
    if (!grid.has(key)) grid.set(key,[])
    grid.get(key).push(b)
  }
  const around = (x,z,r) => {
    const out = []
    for (let j = Math.floor((z-r)/cell);j <= Math.floor((z+r)/cell);j++)
      for (let i = Math.floor((x-r)/cell);i <= Math.floor((x+r)/cell);i++) {
        const bucket = grid.get(j*8192+i)
        if (bucket) out.push(...bucket)
      }
    return out
  }
  // Relax in tiers: a wide, clear, mid-height roof first; only a
  // sparse city falls through to smaller/lower/closer roofs, and
  // only a city with no usable roof at all gets a pylon platform.
  const tiers = [
    {minDim:38,topMin:72,topMax:Math.min(305,altitude-28),
     search:310,clear:78,above:20,minCentre:405,minStation:115,cone:.8},
    {minDim:32,topMin:52,topMax:Math.min(335,altitude-10),
     search:450,clear:62,above:34,minCentre:365,minStation:85,cone:1},
    {minDim:26,topMin:40,topMax:altitude+45,
     search:650,clear:46,above:55,minCentre:300,minStation:55,cone:1.35},
  ]
  // Police search stations: its pad must not sit under the hover
  // pattern, where the avoidance cap near the pad could let the
  // ship clip its own pad building mid-mission.
  const stations = POLICE_STATIONS.map(([x,z]) =>
    [centre[0]+295+x,centre[1]-215+z])
  const pads = {}, taken = []
  for (const spec of HELI_PADS) {
    const want = [centre[0]+spec.offset[0],centre[1]+spec.offset[1]]
    let pad = null
    for (const tier of tiers) {
      const candidates = []
      for (const b of around(want[0],want[1],tier.search+80)) {
        if (b.tag && b.tag !== 'building') continue
        if (b.slope) continue // a flat deck cannot sit on a pitched roof
        if (b.top < tier.topMin || b.top > tier.topMax) continue
        if (b.w < tier.minDim || b.d < tier.minDim) continue
        const dist = Math.hypot(b.x-want[0],b.z-want[1])
        if (dist > tier.search) continue
        if (Math.hypot(b.x-centre[0],b.z-centre[1]) < tier.minCentre)
          continue
        if (spec.id === 'police' && stations.some(([x,z]) =>
            Math.hypot(b.x-x,b.z-z) < tier.minStation)) continue
        if (taken.some(p => Math.hypot(p.x-b.x,p.z-b.z) < 190))
          continue
        candidates.push({b,score:dist+Math.abs(b.top-168)*.6})
      }
      // Best first: the first candidate with a clear approach cone
      // wins, so blocker checks rarely run over the whole list.
      candidates.sort((a,b) => a.score-b.score)
      // Bounded work during loading: only the best few dozen
      // candidates per tier get cone checks.
      for (const {b} of candidates.slice(0,160)) {
        // Two clearances: nothing at all may poke above deck level
        // inside the pad's clear cylinder (rooftop plant and
        // penthouse tiers on the candidate roof itself included —
        // the old cone check ignored anything under 6 m over the
        // roof, so a bulkhead at the pad centre clipped straight
        // through the deck and the landing ship), and no neighbour
        // may poke through the approach cone rising from the pad,
        // which is the column the ship climbs/descends in (see the
        // avoidance cap).
        let blocked = false
        const j0 = Math.floor((b.z-560)/cell),
          j1 = Math.floor((b.z+560)/cell)
        const i0 = Math.floor((b.x-560)/cell),
          i1 = Math.floor((b.x+560)/cell)
        outer:
        for (let j = j0;j <= j1;j++)
          for (let i = i0;i <= i1;i++) {
            const bucket = grid.get(j*8192+i)
            if (!bucket) continue
            for (const o of bucket) {
              // Deck top is roof+1.1; anything at or below it is
              // buried in the deck and cannot clip the ship.
              if (o === b || o.top <= b.top+1.1) continue
              const half = Math.hypot(o.w,o.d)/2
              const dx = Math.abs(o.x-b.x), dz = Math.abs(o.z-b.z)
              if (dx <= HELI_PAD_CLEAR_RADIUS+half &&
                  dz <= HELI_PAD_CLEAR_RADIUS+half &&
                  rectD(o,b.x,b.z) < HELI_PAD_CLEAR_RADIUS) {
                blocked = true; break outer }
              if (o.top <= b.top+6) continue
              const reach = (o.top-b.top-6)/tier.cone+half
              if (dx > reach || dz > reach) continue
              const d = rectD(o,b.x,b.z)
              if ((d < tier.clear && o.top > b.top+tier.above) ||
                  o.top > b.top+d*tier.cone+6) {
                blocked = true; break outer }
            }
          }
        if (!blocked) {
          pad = {x:b.x,z:b.z,surfaceY:b.top+1.1,roof:true,top:b.top}
          break
        }
      }
      if (pad) break
    }
    if (!pad) {
      // Pylon platform fallback; deck above anything standing
      // inside the clear cylinder, not just at the exact spot, so
      // the deck and the landing ship never sit in a tower or clip
      // a rooftop object beside the centre.
      let surfaceY = opts.padY ?? altitude-92
      for (const o of around(want[0],want[1],300))
        if (rectD(o,want[0],want[1]) < HELI_PAD_CLEAR_RADIUS)
          surfaceY = Math.max(surfaceY,o.top+1.1)
      pad = {x:want[0],z:want[1],roof:false,surfaceY}
    }
    pad.id = spec.id
    pad.yaw = Math.atan2(pad.x-centre[0],pad.z-centre[1])
    pads[spec.id] = pad
    taken.push(pad)
  }
  return pads
}
function padFor(def,centre,altitude,opts,which = 'home') {
  const id = which === 'b' ? 'ems-b' : def.id
  if (opts?.pads?.[id]) return opts.pads[id]
  const spec = HELI_PADS.find(p => p.id === id)
  const x = centre[0]+spec.offset[0], z = centre[1]+spec.offset[1]
  return {id,x,z,roof:false,surfaceY:opts?.padY ?? altitude-92,
    yaw:Math.atan2(spec.offset[0],spec.offset[1])}
}
const landedY = (pad,def) => pad.surfaceY-SKID_Y*def.scale
const hoverPos = (pad,def) =>
  new T.Vector3(pad.x,landedY(pad,def)+HOVER_RISE,pad.z)
const landedPos = (pad,def) =>
  new T.Vector3(pad.x,landedY(pad,def),pad.z)

// Building avoidance. The fleet flies pure functions of time, so
// avoidance is a smooth altitude field, not steering: over a
// building's footprint (expanded by the rotor radius, so blade
// tips clear too) the ship is lifted to roof+14 m of skid
// clearance, and the lift fades in over an approach distance that
// grows with the climb needed, bounding the climb gradient to
// roughly 1.1 m per metre travelled. The result is continuous in
// time (no pops, no phase-through) and the finite-difference
// velocity/bank/pitch downstream see the climb honestly.
export function prepareBuildingAvoidance(buildings = [],
    centre = [0,0], altitude = 272) {
  const list = []
  for (const s of buildings ?? []) {
    if (!Number.isFinite(s?.x) || !Number.isFinite(s?.z)) continue
    const top = shapeTop(s), w = shapeW(s), d = shapeD(s)
    if (!Number.isFinite(top) || top < altitude-155 || w < 2 || d < 2) continue
    if (Math.hypot(s.x-centre[0],s.z-centre[1]) >
        1180+Math.max(w,d)/2) continue
    const yaw = s.yaw ?? 0
    list.push({x:s.x,z:s.z,hw:w/2,hd:d/2,cos:Math.cos(yaw),
      sin:Math.sin(yaw),need:top+14})
  }
  const cell = 160, grid = new Map()
  list.forEach((b,k) => {
    const reach = Math.hypot(b.hw,b.hd)
    const i0 = Math.floor((b.x-reach)/cell),
      i1 = Math.floor((b.x+reach)/cell)
    const j0 = Math.floor((b.z-reach)/cell),
      j1 = Math.floor((b.z+reach)/cell)
    for (let j = j0;j <= j1;j++) for (let i = i0;i <= i1;i++) {
      const key = j*8192+i
      if (!grid.has(key)) grid.set(key,[])
      grid.get(key).push(k)
    }
  })
  return {list,grid,cell,
    maxNeed:list.reduce((m,b) => Math.max(m,b.need),-Infinity),
    stamp:new Int32Array(list.length),mark:0}
}
export function buildingClearanceY(avoid,x,z,rawY,extra = 0) {
  if (!avoid?.list?.length) return -Infinity
  const radius = 70+1.75*Math.max(0,avoid.maxNeed+extra-rawY)
  if (radius <= 70) return -Infinity
  const cell = avoid.cell, mark = ++avoid.mark
  let required = -Infinity
  const i0 = Math.floor((x-radius)/cell),
    i1 = Math.floor((x+radius)/cell)
  const j0 = Math.floor((z-radius)/cell),
    j1 = Math.floor((z+radius)/cell)
  for (let j = j0;j <= j1;j++) for (let i = i0;i <= i1;i++) {
    const bucket = avoid.grid.get(j*8192+i)
    if (!bucket) continue
    for (const k of bucket) {
      if (avoid.stamp[k] === mark) continue
      avoid.stamp[k] = mark
      const b = avoid.list[k]
      const deficit = b.need+extra-rawY
      if (deficit <= 0) continue
      const reach = 70+1.75*deficit
      const dx = x-b.x, dz = z-b.z
      if (Math.abs(dx) > reach+b.hw+b.hd ||
          Math.abs(dz) > reach+b.hw+b.hd) continue
      const u = dx*b.cos-dz*b.sin, v = dx*b.sin+dz*b.cos
      const du = Math.max(Math.abs(u)-b.hw-13,0)
      const dv = Math.max(Math.abs(v)-b.hd-13,0)
      const dist = Math.hypot(du,dv)
      if (dist >= reach) continue
      const req = rawY+deficit*smoother(1-dist/reach)
      if (req > required) required = req
    }
  }
  return required
}
const avoidanceCache = new WeakMap()
function avoidanceFor(opts,centre,altitude) {
  if (opts?.avoidance) return opts.avoidance
  if (!opts?.buildings?.length) return null
  const key = `${centre[0]},${centre[1]},${altitude}`
  let byKey = avoidanceCache.get(opts.buildings)
  if (!byKey) avoidanceCache.set(opts.buildings,byKey = new Map())
  if (!byKey.has(key))
    byKey.set(key,prepareBuildingAvoidance(opts.buildings,centre,altitude))
  return byKey.get(key)
}

// Phase timeline for one appearance. EMS flies pad-to-pad as its
// whole mission; news/police blend from pad hover to their mission
// path and back (smoothstep blends are C1: zero blend velocity at
// both ends, mission velocity matched on arrival/departure).
const phaseOf = (t,def) => ((t+def.offset)%def.cycle+def.cycle)%def.cycle
function timeline(def) {
  const takeoffEnd = SPOOL_UP+TAKEOFF
  if (def.role === 'transit-landing') {
    const transit = 34, dwell = 75
    const landB = takeoffEnd+transit
    const dwellB = landB+LANDING
    const takeoffB = dwellB+dwell
    const transitBack = takeoffB+TAKEOFF
    const landA = transitBack+transit
    const touchdown = landA+LANDING
    return {takeoffEnd,landB,dwellB,takeoffB,transitBack,landA,
      touchdown,transit,dwell}
  }
  const departEnd = takeoffEnd+def.depart
  const returnStart = def.present-(def.return+LANDING+SPOOL_DOWN+STOPPED)
  const landStart = returnStart+def.return
  return {takeoffEnd,departEnd,returnStart,landStart,
    touchdown:landStart+LANDING}
}
function phaseInfo(def,phase) {
  const tl = timeline(def)
  const info = (segment,mode,landed,rotorFactor,pad = 'home') =>
    ({segment,mode,landed,rotorFactor,pad})
  if (phase >= def.present)
    return info('absent','absent',true,0)
  if (phase < SPOOL_UP)
    return info('spool-up','landed',true,smooth(phase/SPOOL_UP))
  if (phase < tl.takeoffEnd)
    return info('takeoff','takeoff',false,1)
  if (phase >= tl.touchdown+SPOOL_DOWN)
    return info('stopped','landed',true,0)
  if (phase >= tl.touchdown)
    return info('spool-down','landed',true,
      1-smooth((phase-tl.touchdown)/SPOOL_DOWN))
  if (def.role === 'transit-landing') {
    if (phase < tl.landB)
      return info('transit-out','transit',false,1)
    if (phase < tl.dwellB)
      return info('landing-b','landing-approach',false,.97,'b')
    if (phase < tl.takeoffB) {
      // Hospital-pad dwell: rotor spools down to idle, holds, then
      // spools back up for departure.
      const into = phase-tl.dwellB, left = tl.takeoffB-phase
      const f = into < 10 ? 1-.55*smooth(into/10)
        : left < 10 ? .45+.55*smooth((10-left)/10) : .45
      return info('dwell-b','landed',true,f,'b')
    }
    if (phase < tl.transitBack)
      return info('takeoff-b','takeoff',false,1,'b')
    if (phase < tl.landA)
      return info('transit-back','transit',false,1)
    return info('landing','landing-approach',false,.97)
  }
  if (phase < tl.departEnd)
    return info('depart','transit',false,1)
  if (phase < tl.returnStart)
    return info('mission',
      def.role === 'hover-search' ? 'hover-search' : 'orbit',false,1)
  if (phase < tl.landStart)
    return info('return','transit',false,1)
  return info('landing','landing-approach',false,.97)
}

// Varied circuit: the orbit centre drifts on a slow Lissajous, the
// radius and altitude breathe on incommensurate harmonics, so no
// two passes trace the same line. Angular rate .065 rad/s at a
// ~238 m radius is ~15-19 m/s cruise, ~40% faster than the old
// .045 orbit.
function orbitPosition(t,centre,altitude) {
  const angle = t*.065+.35*Math.sin(t*.011)
  const radius = 238+48*Math.sin(t*.021+1.3)+24*Math.sin(t*.0073)
  const cx = centre[0]+38*Math.sin(t*.0051)
  const cz = centre[1]+38*Math.cos(t*.0043)
  return new T.Vector3(
    cx+Math.cos(angle)*radius,
    altitude+13*Math.sin(t*.13)+5*Math.sin(t*.047)+
      7*Math.sin(t*.019+2),
    cz+Math.sin(angle)*radius)
}

// Police hover/search: hold a station over a district for ~10 s
// (slow scan yaw, gentle hover sway), then reposition to the next
// station over ~8 s (peak ~28 m/s, ~50% faster than the old 12 s
// legs). Stations ring a base offset from the centre.
const POLICE_STATIONS = [[0,0],[112,-52],[45,112],[-98,45],[-30,-112]]
function policePosition(t,centre,altitude) {
  const base = [centre[0]+295,centre[1]-215]
  const leg = 18.5, idx = Math.floor(t/leg)
  const legT = ((t%leg)+leg)%leg
  const u = smooth(clamp((legT-10)/8,0,1))
  const a = POLICE_STATIONS[((idx%5)+5)%5]
  const b = POLICE_STATIONS[(((idx+1)%5)+5)%5]
  return new T.Vector3(
    base[0]+a[0]+(b[0]-a[0])*u+2.2*Math.sin(t*.53),
    altitude-48+7*Math.sin(t*.09+1)+3*Math.sin(t*.31),
    base[1]+a[1]+(b[1]-a[1])*u+2.2*Math.cos(t*.47))
}
function missionPosition(def,t,centre,altitude) {
  return def.role === 'hover-search'
    ? policePosition(t,centre,altitude)
    : orbitPosition(t,centre,altitude)
}
// EMS pad-to-pad transit: one smoothstep leg (~950 m in 34 s, peak
// ~42 m/s) with a plateau altitude bump to the transit band, so
// climb and descent blend into the leg instead of stopping at keys.
function emsTransit(from,to,u,altitude) {
  const e = smooth(u)
  const pos = from.clone().lerp(to,e)
  const cruise = altitude-22
  const bump = smooth(clamp(u/.22,0,1))*smooth(clamp((1-u)/.22,0,1))
  pos.y += bump*Math.max(0,cruise-pos.y)
  pos.y += 1.4*Math.sin(u*Math.PI*7)*Math.sin(u*Math.PI)
  return pos
}
function rawPosition(def,t,centre,altitude,opts) {
  const phase = phaseOf(t,def), tl = timeline(def)
  const info = phaseInfo(def,phase)
  const home = padFor(def,centre,altitude,opts)
  const seg = info.segment
  if (seg === 'absent' || seg === 'spool-up' ||
      seg === 'spool-down' || seg === 'stopped')
    return landedPos(home,def)
  if (seg === 'takeoff') {
    const u = smooth((phase-SPOOL_UP)/TAKEOFF)
    return landedPos(home,def).lerp(hoverPos(home,def),u)
  }
  if (def.role === 'transit-landing') {
    const padB = padFor(def,centre,altitude,opts,'b')
    if (seg === 'transit-out')
      return emsTransit(hoverPos(home,def),hoverPos(padB,def),
        (phase-tl.takeoffEnd)/tl.transit,altitude)
    if (seg === 'landing-b') {
      const u = smooth((phase-tl.landB)/LANDING)
      return hoverPos(padB,def).lerp(landedPos(padB,def),u)
    }
    if (seg === 'dwell-b') return landedPos(padB,def)
    if (seg === 'takeoff-b') {
      const u = smooth((phase-tl.takeoffB)/TAKEOFF)
      return landedPos(padB,def).lerp(hoverPos(padB,def),u)
    }
    if (seg === 'transit-back')
      return emsTransit(hoverPos(padB,def),hoverPos(home,def),
        (phase-tl.transitBack)/tl.transit,altitude)
    const u = smooth((phase-tl.landA)/LANDING) // landing at home
    return hoverPos(home,def).lerp(landedPos(home,def),u)
  }
  if (seg === 'depart') {
    const u = smooth((phase-tl.takeoffEnd)/def.depart)
    return hoverPos(home,def)
      .lerp(missionPosition(def,t,centre,altitude),u)
  }
  if (seg === 'mission') return missionPosition(def,t,centre,altitude)
  if (seg === 'return') {
    const u = smooth((phase-tl.returnStart)/def.return)
    return missionPosition(def,t,centre,altitude)
      .lerp(hoverPos(home,def),u)
  }
  const u = smooth((phase-tl.landStart)/LANDING) // landing
  return hoverPos(home,def).lerp(landedPos(home,def),u)
}
function positionFor(def,t,centre,altitude,opts) {
  const pos = rawPosition(def,t,centre,altitude,opts)
  const avoid = avoidanceFor(opts,centre,altitude)
  if (!avoid?.list?.length) return pos
  const required = buildingClearanceY(avoid,pos.x,pos.z,pos.y,
    def.clearance ?? 0)
  if (required <= pos.y) return pos
  // Near its own pad the ship is in the pad's cleared approach
  // cone: cap the avoidance lift to a 1.0-slope cone rising from
  // the pad deck, so the pad roof itself does not lift the ship
  // off its landing and a taller neighbour does not yank it up
  // (or drop it) as it crosses the column boundary. Pad selection
  // rejects roofs whose cone a neighbour pokes through, so the
  // capped path still clears every building; far from the pad
  // the cone is above any requirement and avoidance is full.
  const ownPads = def.id === 'ems' ? ['home','b'] : ['home']
  let cap = Infinity
  for (const which of ownPads) {
    const pad = padFor(def,centre,altitude,opts,which)
    cap = Math.min(cap,landedY(pad,def)+
      Math.hypot(pos.x-pad.x,pos.z-pad.z))
  }
  pos.y = Math.max(pos.y,Math.min(required,cap))
  return pos
}
const lerpAngle = (a,b,u) => {
  let d = b-a
  while (d > Math.PI) d -= 2*Math.PI
  while (d < -Math.PI) d += 2*Math.PI
  return a+d*u
}

export function helicopterAt(t, centre = [0,0], altitude = 272,
    defOrId = 0, opts = {}) {
  const def = heliDef(defOrId)
  const phase = phaseOf(t,def)
  const present = phase < def.present
  const info = phaseInfo(def,phase)
  const pad = padFor(def,centre,altitude,opts,info.pad)
  const dt = .12
  const cache = new Map()
  const posAt = tt => {
    const key = Math.round(tt/dt)
    if (!cache.has(key))
      cache.set(key,positionFor(def,tt,centre,altitude,opts))
    return cache.get(key)
  }
  const pos = posAt(t)
  const ahead = posAt(t+dt)
  const behind = posAt(t-dt)
  const velocity = ahead.clone().sub(behind).multiplyScalar(1/(2*dt))
  const speed = Math.hypot(velocity.x,velocity.z)
  // Heading: face travel when moving; on the pad, in the vertical
  // climb/descent, or on a search station, hold the pad/scan
  // heading instead of snapping to noise velocity. The speed blend
  // turns the ship onto the pad heading as the return leg decays.
  const holdYawAt = tt => {
    const inf = phaseInfo(def,phaseOf(tt,def))
    if (inf.segment === 'mission' && def.role === 'hover-search')
      return .9*Math.sin(tt*.11)+.5*Math.sin(tt*.043+2)
    if (inf.segment === 'mission' || inf.segment.startsWith('transit'))
      return null // face travel
    return padFor(def,centre,altitude,opts,inf.pad).yaw
  }
  const yawAt = tt => {
    const p0 = posAt(tt-dt)
    const p1 = posAt(tt+dt)
    const vx = p1.x-p0.x, vz = p1.z-p0.z
    const sp = Math.hypot(vx,vz)/(2*dt)
    const travel = Math.atan2(vx,vz)
    const hold = holdYawAt(tt)
    if (hold === null) return travel
    return lerpAngle(hold,travel,smooth(clamp((sp-1.6)/6,0,1)))
  }
  const yaw = yawAt(t)
  let dyaw = yawAt(t+dt)-yawAt(t-dt)
  if (dyaw > Math.PI) dyaw -= 2*Math.PI
  if (dyaw < -Math.PI) dyaw += 2*Math.PI
  const yawRate = dyaw/(2*dt)
  const landed = info.landed
  const landing = info.mode === 'landing-approach'
  const mode = !present ? 'absent'
    : info.segment === 'mission' && def.role === 'hover-search'
    ? (speed < 3.2 ? 'hover-search' : 'reposition')
    : info.mode
  // Coordinated-turn bank and a speed/climb pitch, both clamped to
  // what a light helicopter actually shows. Sign: rotation.z < 0
  // drops the starboard (-X) side, i.e. banks right in a right turn.
  const bank = landed ? 0
    : clamp(-Math.atan2(speed*yawRate,9.81)*1.35,-.34,.34)
  const pitch = landed ? 0
    : clamp(.03+speed*.004-velocity.y*.012,-.07,.18)*
      clamp(speed/3,0,1)
  return {present, phase, position:pos, velocity, yaw, yawRate, speed,
    bank, pitch, segment:info.segment, pad,
    absentFor:present ? 0 : def.cycle-phase,
    id:def.id, role:def.role, scale:def.scale, mode, landed,
    rotorFactor:mode === 'hover-search' ? 1.04 : info.rotorFactor}
}

// World point -> helicopter local frame (unscaled model metres).
// Player positions are feet; callers add their own centre offset.
// Full airframe transform (group rotation order YXZ: yaw, pitch,
// bank+sway, then the non-uniform local scale). Anchors, markers,
// colliders and rotor discs must all use this: yaw-only maths put
// the tail anchor ~2 m from its ring and the lethal disc metres
// from the visible tilted blades at the rim.
function rotateLocal(x,y,z,heli,inverse=false) {
  const yaw = heli.yaw ?? 0, pitch = heli.pitch ?? 0
  const bank = (heli.bank ?? 0)+(heli.sway ?? 0)
  const rot = (a,b,ang) => {
    const c = Math.cos(ang), s = Math.sin(ang)
    return [a*c-b*s,a*s+b*c]
  }
  if (!inverse) {
    ;[x,y] = rot(x,y,bank)          // Rz
    ;[y,z] = rot(y,z,pitch)         // Rx
    ;[x,z] = rot(x,z,-yaw)          // Ry
  } else {
    ;[x,z] = rot(x,z,yaw)
    ;[y,z] = rot(y,z,-pitch)
    ;[x,y] = rot(x,y,-bank)
  }
  return [x,y,z]
}
export function helicopterLocal(point, heli) {
  const sc = heli.scale ?? 1
  const [x,y,z] = rotateLocal(point.x-heli.position.x,
    point.y-heli.position.y,point.z-heli.position.z,heli,true)
  return {x:x/(HELI_SCALE_XZ*sc),y:y/(HELI_SCALE_Y*sc),
    z:z/(HELI_SCALE_XZ*sc)}
}
function localToWorld(lx,ly,lz,heli,out) {
  const sc = heli.scale ?? 1
  const [x,y,z] = rotateLocal(lx*HELI_SCALE_XZ*sc,ly*HELI_SCALE_Y*sc,
    lz*HELI_SCALE_XZ*sc,heli)
  out.set(heli.position.x+x,heli.position.y+y,heli.position.z+z)
  return out
}
export {localToWorld as helicopterWorld}

// Main rotor: lethal inside the exact disc (radius ROTOR_RADIUS about
// the mast, not the fuselage centre) when the player's body segment
// (feet..feet+1.7) crosses the blade plane. Blade droop/coning gives
// the plane a -0.45..+0.35 m band. The hub itself is bodyHit's mast.
export function mainRotorHit(player, heli) {
  if (!heli?.present || (heli.rotorFactor ?? 1) < .38) return false
  const sc = heli.scale ?? 1
  // In the airframe frame the disc is exact even banked/pitched:
  // radius about the mast, blade plane at ROTOR_Y_LOCAL, player
  // body segment feet..feet+1.7 crossing the droop/coning band.
  const l = helicopterLocal(player,heli)
  const dx = l.x*HELI_SCALE_XZ*sc, dz = (l.z-MAST_Z_LOCAL)*HELI_SCALE_XZ*sc
  const r2 = dx*dx+dz*dz, radius = ROTOR_RADIUS*sc
  if (r2 > radius*radius || r2 < .36*sc*sc) return false
  const band = .45/(HELI_SCALE_Y*sc), head = 1.7/(HELI_SCALE_Y*sc)
  return l.y < ROTOR_Y_LOCAL+band && l.y+head > ROTOR_Y_LOCAL-band
}
// Swept rotor check: at swing speed the body crosses the thin disc
// band inside one frame, so sample the frame's travel segment.
export function rotorSweepHit(prev, player, heli) {
  if (!prev) return rotorHit(player,heli)
  const steps = 16
  for (let i=1;i<=steps;i++) {
    const u = i/steps
    if (rotorHit({x:prev.x+(player.x-prev.x)*u,
        y:prev.y+(player.y-prev.y)*u,
        z:prev.z+(player.z-prev.z)*u},heli)) return true
  }
  return false
}
// Tail rotor: a vertical disc on the port side of the fin. Lethal in
// its exact ellipse; the player centre must be in the disc's slab.
export function tailRotorHit(player, heli) {
  if (!heli?.present || (heli.rotorFactor ?? 1) < .38) return false
  const l = helicopterLocal({x:player.x,y:player.y+.9,z:player.z},heli)
  const t = TAIL_ROTOR_LOCAL
  if (Math.abs(l.x-t.x) > .38) return false
  const ey = (l.y-t.y)/t.ry, ez = (l.z-t.z)/t.rz
  return ey*ey+ez*ez < 1
}
export function rotorHit(player, heli) {
  // A stopped or idling rotor on the pad is not lethal; it becomes
  // so as the spool-up passes flight idle.
  if ((heli?.rotorFactor ?? 1) < .38) return false
  return mainRotorHit(player,heli) || tailRotorHit(player,heli)
}

// Body impact: penetration 0..1 of the player centre into the exact
// damage boxes, expanded by the player radius. Underside contact
// (centre below a box) never damages: that is boarding the skids,
// hanging from the hook, or bumping the belly, all handled by the
// colliders. Standing on the boom/stabilizer/step puts the centre
// above the expanded box, so riding is safe too.
export function bodyHit(player, heli) {
  if (!heli?.present) return 0
  const l = helicopterLocal({x:player.x,y:player.y+.9,z:player.z},heli)
  let best = 0
  for (const b of HELI_BOXES) {
    if (!b.damage) continue
    if (l.y < b.cy-b.h/2-.18) continue
    const px = b.w/2+.28-Math.abs(l.x-b.cx)
    const py = b.h/2+.62-Math.abs(l.y-b.cy)
    const pz = b.d/2+.28-Math.abs(l.z-b.cz)
    if (px > 0 && py > 0 && pz > 0)
      best = Math.max(best,clamp(Math.min(px,py,pz),0,1))
  }
  return best
}

// Full impact verdict for the health system: rotor discs kill, body
// impact damage scales with relative speed and penetration. Accepts
// a single ship state or the fleet state (primary + .fleet).
export function helicopterImpact(player, heli, playerVelocity = null, prevPlayer = null) {
  // Fleet state (primary state with .fleet attached by the wrapper):
  // verdict is the worst impact across every ship in the sky.
  if (heli?.fleet?.length) {
    let worst = null
    for (const ship of heli.fleet) {
      const hit = helicopterImpact(player,
        ship === heli ? {...ship,fleet:undefined} : ship,playerVelocity,prevPlayer)
      if (hit?.lethal) return hit
      if (hit && (!worst || hit.damage > worst.damage)) worst = hit
    }
    return worst
  }
  if (!heli?.present) return null
  if (rotorSweepHit(prevPlayer,player,heli)) {
    const tail = !mainRotorHit(player,heli) && tailRotorHit(player,heli)
    return {kind:tail ? 'tail-rotor' : 'rotor',damage:100,lethal:true,
      heliId:heli.id ?? 'news',
      source:{x:heli.position.x,z:heli.position.z}}
  }
  if (heli.landed) return null // parked on the pad: solid, not harmful
  const penetration = bodyHit(player,heli)
  if (!penetration) return null
  const rel = playerVelocity
    ? Math.hypot(playerVelocity.x-heli.velocity.x,
        playerVelocity.y-heli.velocity.y,
        playerVelocity.z-heli.velocity.z)
    : 12
  const away = new T.Vector3(player.x-heli.position.x,0,
    player.z-heli.position.z)
  if (away.lengthSq() < .01) away.set(Math.sin(heli.yaw),0,Math.cos(heli.yaw))
  away.normalize()
  return {kind:'helicopter',lethal:false,penetration,heliId:heli.id ?? 'news',
    damage:clamp((6+rel*1.15)*(.55+penetration),8,60),
    source:{x:heli.position.x,z:heli.position.z},
    push:{x:away.x*17,y:6,z:away.z*17}}
}

// Rotor-wash reaction: the downwash the dust/audio already show,
// as a bounded acceleration (m/s^2) on the player. Pure and
// player-centric (the unit's state.wash is surface-centric), so
// tests and the motor share one verdict. Shape: full-strength
// core inside the disc pushing down, an outwash ring peaking at
// the disc edge pushing away, both fading to nothing 60 m below
// the ship or 1.9 disc radii out. Excluded: absent/idling ships
// (same .38 spool threshold as the lethal discs) and anyone at
// skid height or above, so riding the skids, steps or boom is
// never pushed off. Caps by construction: |down| <= 13,
// |outward| <= 9, scaled by rotorFactor^2. Fleet state: the
// strongest ship wins, so two ships cannot sum past the caps.
export function rotorWashForce(player, heli) {
  if (heli?.fleet?.length) {
    let best = null
    for (const ship of heli.fleet) {
      const f = rotorWashForce(player,
        ship === heli ? {...ship,fleet:undefined} : ship)
      if (f && (!best || f.strength > best.strength)) best = f
    }
    return best
  }
  if (!heli?.present || (heli.rotorFactor ?? 1) < .38) return null
  const below = heli.position.y-player.y
  if (below <= 3 || below >= 60) return null
  const dx = player.x-heli.position.x, dz = player.z-heli.position.z
  const horiz = Math.hypot(dx,dz)
  const radius = ROTOR_RADIUS*(heli.scale ?? 1)
  const r = horiz/radius
  if (r >= 1.9) return null
  const vert = (1-below/60)**.8
  const strength = clamp(heli.rotorFactor,0,1)**2*vert
  if (strength < .02) return null
  const core = r < 1 ? 1-.25*r*r : .75*smoother(1-(r-1)/.9)
  const ring = Math.sin(Math.PI*Math.min(r,1.9)/1.9)
  const out = horiz > .01 ? 9*strength*ring/horiz : 0
  return {x:dx*out,y:-13*strength*core,z:dz*out,
    strength,heliId:heli.id ?? 'news'}
}

// The shared Sound switch (sound.js), as the expansion's own audio
// rigs must read it: off under either its key or the legacy music
// key, on where storage cannot be read (sound.js defaults on there
// too). Read afresh wherever it gates sound, never only when a rig
// is created: the rotor is continuous, so a rig created while Sound
// was on kept sounding after the player turned Sound off.
export function soundSwitchOff(read = key => localStorage.getItem(key)) {
  try { return read('swing-sound') === 'off' || read('swing-music') === 'off' }
  catch { return false }
}

// Spatial rotor/engine mix for one ship: distance gain + air
// absorption (lowpass), blade-pass rate and turbine pitch with
// Doppler from radial velocity (positive = receding). Pure, so the
// pooled audio rig and tests share the same numbers. `muted` is the
// Sound switch off: silent at any distance, wash or rotor speed.
export function helicopterAudioMix({distance=999,radialVelocity=0,
    wash=0,present=true,rotorFactor=1,muted=false} = {}) {
  if (muted || !present || distance > 680)
    return {gain:0,filterHz:280,bladeRate:11.5,toneHz:610,doppler:1}
  const doppler = clamp(343/(343+clamp(radialVelocity,-60,60)),.85,1.18)
  const near = Math.exp(-distance/190)
  return {
    gain:Math.min(.11,.085/(1+(distance/95)**1.55)*(1+wash*1.5))*
      clamp(rotorFactor*1.35,0,1),
    filterHz:270+1150*near+420*wash,
    bladeRate:11.5*rotorFactor*doppler,
    toneHz:615*rotorFactor*doppler,
    doppler,
  }
}

// Pick the best designated anchor for a throw: aim alignment first,
// distance as a tiebreak, so a belly catch is never stolen by a
// skid ring a metre away, and nothing beyond ANCHOR_RANGE or below
// the thrower is offered. Candidates: {point,kind,heliId}.
export function pickSwingAnchor(candidates,origin,aim) {
  let best = null
  for (const cand of candidates) {
    const to = cand.point.clone().sub(origin)
    const dist = to.length()
    if (dist < 10 || dist > ANCHOR_RANGE || to.y < 2.5) continue
    const dot = to.normalize().dot(aim)
    if (dot <= .22) continue
    const score = dot-dist/ANCHOR_RANGE*.06-
      (cand.kind === 'belly' ? 0 : .002)
    if (!best || score > best.score)
      best = {point:cand.point,dist,dot,kind:cand.kind,
        heliId:cand.heliId,score}
  }
  if (best) delete best.score
  return best
}

// Tiny generated equirect sky as envMap (same trick as props.js):
// the scene has no environment map, so paint/glass/metal otherwise
// shade flat and metalness just goes black.
let skyEnv = null
function envTexture() {
  if (skyEnv) return skyEnv
  const w = 128, h = 64, data = new Uint8Array(w*h*4)
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const v = y/(h-1)
    let r,g,b
    if (v < .48) { const k = v/.48
      r = .34+.5*k; g = .47+.38*k; b = .68+.24*k }
    else if (v < .54) { r = 1.15; g = .92; b = .68 }
    else { const k = (v-.54)/.46
      r = .30-.16*k; g = .27-.14*k; b = .24-.11*k }
    const dx = Math.min(Math.abs(x/w-.72),1-Math.abs(x/w-.72))
    const sun = Math.exp(-(dx*dx*90+(v-.42)**2*260))*1.6
    const i = (y*w+x)*4
    data[i] = Math.min(255,(r+sun)*255)
    data[i+1] = Math.min(255,(g+sun*.82)*255)
    data[i+2] = Math.min(255,(b+sun*.55)*255)
    data[i+3] = 255
  }
  skyEnv = new T.DataTexture(data,w,h)
  skyEnv.mapping = T.EquirectangularReflectionMapping
  skyEnv.colorSpace = T.SRGBColorSpace
  skyEnv.needsUpdate = true
  return skyEnv
}
const matCache = new Map()
function mat(color,rough=.5,metal=.08) {
  const key = `${color}|${rough}|${metal}`
  if (!matCache.has(key))
    matCache.set(key,new T.MeshStandardMaterial({color,roughness:rough,
      metalness:metal,envMap:envTexture(),
      envMapIntensity:metal > .25 ? .95 : .55}))
  return matCache.get(key)
}
function box(w,h,d,color,x=0,y=0,z=0,rough=.55) {
  const mesh = new T.Mesh(new T.BoxGeometry(w,h,d),mat(color,rough,.06))
  mesh.position.set(x,y,z)
  return mesh
}
function capsule(r,len,color,x,y,z,rx=0,rz=0) {
  const mesh = new T.Mesh(new T.CapsuleGeometry(r,len,6,14),mat(color,.38,.05))
  mesh.position.set(x,y,z)
  mesh.rotation.set(rx,0,rz)
  return mesh
}
function tube(a,b,r,color) {
  const dir = new T.Vector3().subVectors(b,a)
  const mesh = new T.Mesh(new T.CylinderGeometry(r,r,dir.length(),8),
    mat(color,.45,.45))
  mesh.position.copy(a).addScaledVector(dir,.5)
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize())
  return mesh
}
const V3 = (x,y,z) => new T.Vector3(x,y,z)

// Procedural stand-in flown until the GLB parses: same local extents
// as the colliders, so nothing pops when the real model swaps in.
function buildFallback(def = HELI_FLEET[0]) {
  const g = new T.Group()
  const white = def.body, red = def.accent, blue = def.secondary, dark = 0x171a20
  const body = capsule(1.55,4.9,white,0,-.3,.35,Math.PI/2)
  body.scale.set(1.1,.95,1)
  g.add(body)
  g.add(box(3.42,.62,6.4,blue,0,-1.05,.2))
  g.add(box(3.42,.3,6.4,red,0,-.62,.2))
  const cabin = capsule(1.3,1.9,0x0e1c28,0,.25,2.75,Math.PI/2)
  cabin.material = new T.MeshStandardMaterial({color:0x0e1c28,
    roughness:.1,metalness:.4,transparent:true,opacity:.94})
  cabin.scale.set(1.12,.92,1)
  g.add(cabin)
  g.add(box(2.2,.95,4.4,dark,0,1.35,-1.8))
  const tail = capsule(.4,5.6,white,0,.15,-7.1,Math.PI/2)
  tail.scale.set(1,.9,1)
  g.add(tail)
  g.add(box(.16,2.25,1.0,blue,0,.3,-9.6))
  g.add(box(3.05,.14,.8,dark,0,.15,-7.85))
  for (const side of [-1,1]) {
    g.add(capsule(.1,5.7,dark,side*1.6,-2.22,-.75,Math.PI/2))
    for (const z of [-2.6,1.6])
      g.add(tube(V3(side*1.15,-1.55,z),V3(side*1.6,-2.18,z+.15),.07,dark))
  }
  g.add(box(.3,.85,.3,dark,0,2.0,MAST_Z_LOCAL))
  return g
}
function fallbackBlades() {
  const g = new T.Group()
  for (let i=0;i<4;i++) {
    const blade = box(ROTOR_LOCAL_RADIUS*2,.06,.4,0x14161a,0,0,0,.4)
    blade.rotation.y = i*Math.PI/4
    g.add(blade)
  }
  g.add(new T.Mesh(new T.SphereGeometry(.34,12,8),mat(0x22262e,.4,.4)))
  return g
}
function fallbackTailBlades() {
  const g = new T.Group()
  for (let i=0;i<2;i++) {
    const blade = box(.06,TAIL_ROTOR_LOCAL.ry*2,.26,0x14161a,0,0,0,.4)
    blade.rotation.x = i*Math.PI/2
    g.add(blade)
  }
  return g
}

// Radial glow sprite texture, generated (no canvas needed).
function glowTexture() {
  const n = 64, data = new Uint8Array(n*n*4)
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const d = Math.hypot(x-n/2,y-n/2)/(n/2)
    const a = Math.max(0,1-d)**2.2
    const i = (y*n+x)*4
    data[i] = data[i+1] = data[i+2] = 255
    data[i+3] = a*255
  }
  const tex = new T.DataTexture(data,n,n)
  tex.needsUpdate = true
  return tex
}
function decalTexture(text,sub,color) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0,0,512,128)
  ctx.font = '900 74px system-ui,sans-serif'
  try { ctx.letterSpacing = '6px' } catch {}
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(8,18,34,.55)'
  ctx.strokeText(text,256,sub ? 46 : 64)
  ctx.fillStyle = color
  ctx.fillText(text,256,sub ? 46 : 64)
  if (sub) {
    ctx.font = '700 34px system-ui,sans-serif'
    ctx.fillText(sub,256,98)
  }
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 4
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
function decal(text,sub,color,w,h,x,y,z,side) {
  const tex = decalTexture(text,sub,color)
  if (!tex) return null
  // Lit, not MeshBasic: unlit decals glowed white at night.
  const mesh = new T.Mesh(new T.PlaneGeometry(w,h),
    new T.MeshStandardMaterial({map:tex,transparent:true,roughness:.42,
      metalness:0,envMap:envTexture(),envMapIntensity:.5,
      polygonOffset:true,polygonOffsetFactor:-2,depthWrite:false}))
  mesh.position.set(x,y,z)
  mesh.rotation.y = side*Math.PI/2
  mesh.renderOrder = 2
  return mesh
}

// Spinning-rotor blur: alpha rises toward the tips (where the blade
// spends its visual density), with faint arc streaks. A flat disc +
// torus ring read as a solid ellipse outline from the side.
let rotorBlurTex = null
function rotorBlur() {
  if (rotorBlurTex) return rotorBlurTex
  const n = 256, data = new Uint8Array(n*n*4)
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const dx = x-n/2, dy = y-n/2
    const r = Math.hypot(dx,dy)/(n/2)
    const ang = Math.atan2(dy,dx)
    let a = 0
    if (r < 1) {
      a = .05+.30*Math.max(0,(r-.55)/.45)**1.6
      a *= .82+.18*Math.sin(ang*4+r*22) // blade-pass streaks
      if (r > .965) a *= (1-r)/.035 // soft tip edge, no hard ring
      if (r < .09) a *= r/.09
    }
    const i = (y*n+x)*4
    data[i] = 24; data[i+1] = 27; data[i+2] = 33
    data[i+3] = Math.min(255,a*255)
  }
  rotorBlurTex = new T.DataTexture(data,n,n)
  rotorBlurTex.needsUpdate = true
  return rotorBlurTex
}

let modelTemplate = null
function loadModelTemplate() {
  modelTemplate ??= (async () => {
    const binary = atob(MODEL_B64)
    const bytes = new Uint8Array(binary.length)
    for (let i=0;i<binary.length;i++) bytes[i] = binary.charCodeAt(i)
    const gltf = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(bytes.buffer,'')
    return gltf.scene
  })()
  return modelTemplate
}

// Visible helipad deck: asphalt disc with a painted ring and H,
// amber edge lights, on the resolved rooftop (or a pylon platform
// when no roof was usable). Deck top is pad.surfaceY, exactly
// where the skids rest when landed.
function buildPadMesh(pad,def) {
  const g = new T.Group()
  g.name = `helipad-${pad.id}`
  g.position.set(pad.x,0,pad.z)
  g.rotation.y = pad.yaw
  const deck = new T.Mesh(
    new T.CylinderGeometry(HELI_PAD_RADIUS,HELI_PAD_RADIUS,1.1,36),
    mat(0x2b2f36,.92,.02))
  deck.position.y = pad.surfaceY-.55
  deck.castShadow = deck.receiveShadow = true
  g.add(deck)
  const rim = new T.Mesh(new T.TorusGeometry(13.1,.2,8,48),
    mat(def.accent,.55,.05))
  rim.rotation.x = Math.PI/2
  rim.position.y = pad.surfaceY+.03
  g.add(rim)
  // Paint, not geometry the skids rest on: keep the ring and H
  // effectively flush so they never protrude through a skid.
  const ring = new T.Mesh(new T.TorusGeometry(10,.05,8,48),
    mat(0xf4f6f8,.6,.02))
  ring.rotation.x = Math.PI/2
  ring.position.y = pad.surfaceY+.01
  g.add(ring)
  for (const side of [-1,1]) {
    const bar = box(.95,.03,5.2,0xf4f6f8,side*1.65,pad.surfaceY+.015,0,.6)
    g.add(bar)
  }
  g.add(box(3.3,.03,.95,0xf4f6f8,0,pad.surfaceY+.015,0,.6))
  const lampMat = new T.MeshBasicMaterial({color:0xffb02e})
  for (let i = 0;i < 10;i++) {
    const a = i/10*Math.PI*2
    const lamp = new T.Mesh(new T.SphereGeometry(.22,10,8),lampMat)
    lamp.position.set(Math.cos(a)*12.6,pad.surfaceY+.28,Math.sin(a)*12.6)
    g.add(lamp)
  }
  if (!pad.roof) {
    const height = pad.surfaceY+25
    const pylon = new T.Mesh(
      new T.CylinderGeometry(4.2,6.2,height,18),mat(0x8b9096,.85,.03))
    pylon.position.y = pad.surfaceY-1.1-height/2
    pylon.castShadow = pylon.receiveShadow = true
    g.add(pylon)
    for (let i = 0;i < 4;i++) {
      const a = i/4*Math.PI*2+Math.PI/4
      g.add(tube(V3(0,pad.surfaceY-16,0),
        V3(Math.cos(a)*11.5,pad.surfaceY-1.2,Math.sin(a)*11.5),
        .32,0x565d66))
    }
  }
  g.userData.pad = pad
  return g
}

function createHelicopterUnit(ctx,def,shared = null) {
  const summit = ctx.summit?.position ?? [0,420,0]
  const centre = [summit[0],summit[2]]
  const altitude = cruiseAltitude(summit[1])
  // Building data for pad placement + collision avoidance: the
  // static shape list in Sunset (still on ctx at expansion
  // creation; the motor has already copied it), the far-tier
  // tower list in Manhattan.
  const buildings = ctx.towers ?? ctx.shapes ?? []
  const avoidance = shared?.avoidance ??
    prepareBuildingAvoidance(buildings,centre,altitude)
  const pads = shared?.pads ??
    resolveHeliPads(centre,altitude,buildings,{padY:ctx.heliPadY})
  const atTime = t => helicopterAt(t,centre,altitude,def,{pads,avoidance})
  const padMeshes = [buildPadMesh(pads[def.id],def)]
  if (def.id === 'ems') padMeshes.push(buildPadMesh(pads['ems-b'],def))
  for (const mesh of padMeshes) {
    ctx.scene.add(mesh); ctx.freezeStatic?.(mesh); releaseStatic(mesh)
  }
  const group = new T.Group()
  group.name = `${def.label} helicopter`
  group.rotation.order = 'YXZ'
  const dark = 0x171a20

  const fallback = buildFallback(def)
  group.add(fallback)

  // Rotor mounts live in local space so the disc radius is exact;
  // fallback blades spin there until the model's own rotor arrives.
  const mainRotor = new T.Group()
  mainRotor.name = 'main-rotor'
  mainRotor.userData.dynamic = true
  mainRotor.position.set(0,ROTOR_Y_LOCAL,MAST_Z_LOCAL)
  const fallbackMain = fallbackBlades()
  mainRotor.add(fallbackMain)
  const disc = new T.Mesh(new T.CircleGeometry(ROTOR_LOCAL_RADIUS,48),
    new T.MeshBasicMaterial({map:rotorBlur(),transparent:true,
      side:T.DoubleSide,depthWrite:false}))
  disc.rotation.x = -Math.PI/2
  disc.name = 'rotor-blur'
  mainRotor.add(disc)
  group.add(mainRotor)

  const tailRotor = new T.Group()
  tailRotor.name = 'tail-rotor'
  tailRotor.userData.dynamic = true
  tailRotor.position.set(TAIL_ROTOR_LOCAL.x,TAIL_ROTOR_LOCAL.y,TAIL_ROTOR_LOCAL.z)
  const fallbackTail = fallbackTailBlades()
  tailRotor.add(fallbackTail)
  const tailDisc = new T.Mesh(
    new T.CircleGeometry(TAIL_ROTOR_LOCAL.ry,32),
    new T.MeshBasicMaterial({map:rotorBlur(),transparent:true,
      opacity:.85,side:T.DoubleSide,depthWrite:false}))
  tailDisc.rotation.y = Math.PI/2
  tailDisc.scale.set(1,1,TAIL_ROTOR_LOCAL.rz/TAIL_ROTOR_LOCAL.ry)
  tailRotor.add(tailDisc)
  group.add(tailRotor)

  // Details the base model lacks: news decals, camera ball, search-
  // light housing, boarding steps, belly hook + hoist cable, nav
  // light lenses, antennas and wire cutters.
  const details = new T.Group()
  for (const side of [1,-1]) {
    const boomDecal = decal(def.label,null,'#ffffff',2.7,.58,
      side*.44,.08,-6.85,side)
    if (boomDecal) details.add(boomDecal)
    const doorDecal = decal(def.sub,null,'#ffffff',2.1,.42,
      side*1.72,-1.02,.75,side)
    if (doorDecal) details.add(doorDecal)
    const finDecal = decal(def.reg,null,'#ffffff',.95,.34,
      side*.17,.78,-9.56,side)
    if (finDecal) details.add(finDecal)
    // Boarding step + struts (collider in HELI_BOXES). Visual tread
    // is a touch smaller than the collider and ribbed metal, not the
    // old solid black paddle.
    const step = new T.Mesh(new T.BoxGeometry(.44,.09,1.4),
      mat(0x3a4048,.5,.55))
    step.position.set(side*1.98,-1.95,.55)
    details.add(step)
    for (let i=0;i<5;i++)
      details.add(box(.4,.025,.07,0x22262c,side*1.98,-1.9,.02+i*.27,.6))
    details.add(tube(V3(side*1.6,-2.2,-.05),V3(side*1.95,-1.98,-.05),.045,dark))
    details.add(tube(V3(side*1.6,-2.2,1.15),V3(side*1.95,-1.98,1.15),.045,dark))
    // Exhaust stack on the engine deck + soot streak down the boom.
    details.add(tube(V3(side*.8,1.34,-2.95),V3(side*1.1,1.46,-3.45),.1,0x2c2622))
    details.add(tube(V3(side*1.1,1.46,-3.45),V3(side*1.16,1.49,-3.64),.105,0x17130f))
    if (typeof document !== 'undefined') {
      const soot = decal('',null,'#000',2.4,.55,side*.47,.32,-5.1,side)
      if (soot) {
        const c = document.createElement('canvas')
        c.width = 256; c.height = 64
        const ctx2 = c.getContext('2d')
        const grad = ctx2.createLinearGradient(0,0,256,0)
        grad.addColorStop(0,'rgba(18,14,10,.5)')
        grad.addColorStop(1,'rgba(18,14,10,0)')
        ctx2.fillStyle = grad
        ctx2.beginPath()
        ctx2.ellipse(70,32,120,26,0,0,7)
        ctx2.fill()
        soot.material.map = new T.CanvasTexture(c)
        soot.material.roughness = .9
        details.add(soot)
      }
    }
  }
  const cameraBall = new T.Group()
  cameraBall.userData.dynamic = true // tracks in update
  cameraBall.position.set(.62,-1.8,3.05)
  cameraBall.add(tube(V3(0,.45,-.2),V3(0,.05,0),.09,dark))
  const ball = new T.Mesh(new T.SphereGeometry(.36,20,14),mat(0xf0f1f3,.35,.1))
  cameraBall.add(ball)
  const lens = new T.Mesh(new T.SphereGeometry(.17,16,12),
    new T.MeshStandardMaterial({color:0x06121e,roughness:.05,metalness:0,
      envMap:envTexture(),envMapIntensity:1.6}))
  lens.position.set(0,-.05,.27)
  cameraBall.add(lens)
  details.add(cameraBall)
  const searchHousing = new T.Group()
  searchHousing.position.set(-.85,-1.82,1.85)
  const housing = new T.Mesh(new T.CylinderGeometry(.3,.36,.55,16),
    mat(dark,.45,.3))
  housing.rotation.x = .5
  searchHousing.add(housing)
  const searchLens = new T.Mesh(new T.CircleGeometry(.27,20),
    new T.MeshBasicMaterial({color:0xfff3cf}))
  searchLens.position.set(0,-.24,.14)
  searchLens.rotation.x = -Math.PI/2+.5
  searchHousing.add(searchLens)
  details.add(searchHousing)
  // Belly hook and hoist cable down to the swing anchor point.
  // The hook hangs below skid level in flight, so it retracts as
  // the ship settles onto a pad (update lifts this group) instead
  // of sinking through the deck.
  details.add(box(.22,.3,.22,dark,0,-1.88,.05))
  const bellyHook = new T.Group()
  bellyHook.name = 'belly-hook'
  bellyHook.userData.dynamic = true // retracted on the pad in update
  bellyHook.add(tube(V3(0,-1.95,.05),V3(0,-2.43,0),.035,0x333842))
  const hook = new T.Mesh(new T.TorusGeometry(.13,.04,8,16),mat(0x8a8f98,.35,.7))
  hook.position.set(0,-2.43,0)
  bellyHook.add(hook)
  details.add(bellyHook)
  // Wire cutters, pitot, antennas.
  // (No upper wire cutter: at this model's roof line it read as a
  // floating black square from the side.)
  details.add(box(.05,.45,.28,dark,0,-1.75,3.4))
  details.add(tube(V3(.9,-.5,4.25),V3(.9,-.5,4.85),.025,dark))
  details.add(box(.04,.42,.2,dark,0,-1.95,-1.6))
  details.add(tube(V3(0,1.9,-3.4),V3(0,2.35,-3.75),.02,dark))
  // Aerial wire cabin -> fin, with a slight sag.
  details.add(tube(V3(0,1.18,2.7),V3(0,1.72,-3.6),.012,dark))
  details.add(tube(V3(0,1.72,-3.6),V3(0,1.32,-9.45),.012,dark))
  // Role equipment that separates the silhouettes: police FLIR +
  // boom band, EMS side hoist arm over the skid anchor + rescue
  // band, news camera ball (above). All inside existing colliders.
  if (def.id === 'police') {
    cameraBall.scale.setScalar(1.3)
    const band = new T.Mesh(new T.CylinderGeometry(.5,.5,.62,18),
      mat(def.accent,.42,.05))
    band.rotation.x = Math.PI/2
    band.position.set(0,.08,-5.35)
    details.add(band)
    details.add(box(1.5,.16,.5,def.accent,0,-1.62,3.55))
  } else if (def.id === 'ems') {
    cameraBall.scale.setScalar(.72)
    const band = new T.Mesh(new T.CylinderGeometry(.5,.5,.8,18),
      mat(def.accent,.42,.05))
    band.rotation.x = Math.PI/2
    band.position.set(0,.08,-5.35)
    details.add(band)
    // Rescue hoist: arm out over the port skid, winch drum, cable
    // down to the skid anchor ring.
    details.add(tube(V3(1.15,-.35,-.75),V3(2.05,-.5,-.75),.07,dark))
    details.add(box(.34,.4,.5,def.accent,1.95,-.72,-.75))
    details.add(tube(V3(1.9,-.92,-.75),V3(1.62,-2.36,-.75),.022,0x333842))
    details.add(box(.5,.5,.08,def.secondary,0,.35,-10.08))
  }
  // Designated anchor markers: amber rings at every swing point,
  // pulsed in update; belly hook already modelled above.
  const anchorMarkers = []
  for (const a of HELI_ANCHORS) {
    const ring = new T.Mesh(new T.TorusGeometry(.24,.038,8,20),
      new T.MeshBasicMaterial({color:0xffb02e,transparent:true,
        opacity:.9,depthWrite:false}))
    ring.position.set(a.at[0],a.at[1],a.at[2])
    ring.rotation.x = Math.PI/2 // flat, readable from below
    ring.renderOrder = 3
    ring.userData.dynamic = true // pulsed in update
    ring.name = `anchor-${a.kind}`
    details.add(ring)
    anchorMarkers.push(ring)
    if (a.kind !== 'belly')
      details.add(tube(V3(a.at[0],a.at[1]+.42,a.at[2]),
        V3(a.at[0],a.at[1]+.05,a.at[2]),.028,0x8a8f98))
  }
  group.add(details)

  // Nav/beacon/strobe lenses (glows are scene-level sprites below).
  const NAV = [
    {name:'port',color:0xff2233,at:[2.28,-1.92,.55],kind:'steady'},
    {name:'starboard',color:0x22ff66,at:[-2.28,-1.92,.55],kind:'steady'},
    {name:'tail',color:0xffffff,at:[0,.3,-10.12],kind:'strobe'},
    {name:'strobe-left',color:0xffffff,at:[1.56,.16,-7.85],kind:'strobe'},
    {name:'strobe-right',color:0xffffff,at:[-1.56,.16,-7.85],kind:'strobe'},
    {name:'beacon-top',color:0xff2233,at:[0,1.94,-1.9],kind:'beacon'},
    {name:'beacon-belly',color:0xff2233,at:[0,-1.84,-.5],kind:'beacon'},
    {name:'landing-left',color:0xfff6da,at:[1.08,-1.98,3.05],kind:'landing'},
    {name:'landing-right',color:0xfff6da,at:[-1.08,-1.98,3.05],kind:'landing'},
    {name:'taxi',color:0xfff6da,at:[0,-1.7,4.28],kind:'landing'},
  ]
  for (const nav of NAV) {
    const lensMesh = new T.Mesh(new T.SphereGeometry(.09,10,8),
      new T.MeshBasicMaterial({color:nav.color}))
    lensMesh.position.set(...nav.at)
    group.add(lensMesh)
    nav.lens = lensMesh
  }

  group.scale.set(HELI_SCALE_XZ*def.scale,HELI_SCALE_Y*def.scale,
    HELI_SCALE_XZ*def.scale)
  group.traverse(o => { if (o.isMesh) {
    o.castShadow = true; o.receiveShadow = true } })
  disc.castShadow = tailDisc.castShadow = false
  disc.receiveShadow = tailDisc.receiveShadow = false
  for (const ring of anchorMarkers)
    ring.castShadow = ring.receiveShadow = false
  for (const nav of NAV) nav.lens.castShadow = false
  ctx.scene.add(group)
  ctx.freezeStatic?.(group)
  // Fallback/detail geometry and the rotor-blur plate drop their CPU
  // copies on upload (not the FX below: wash particles rewrite theirs).
  releaseStatic(group)

  // Scene-level FX (unscaled): searchlight spot + volumetric-ish beam,
  // nav glows, rotor-wash dust. Positioned from the state each frame.
  const fx = new T.Group()
  fx.name = 'Helicopter FX'
  // Fleet units share the wrapper's single spotlight; a standalone
  // unit (tests/tools) owns its own. Either way: one real light.
  const ownLamp = !shared?.fleet
  const spot = ownLamp ? rigLight(ctx,'spot',()=>new T.SpotLight(),l=>{
    l.color.set(0xfff1cf); l.intensity=0; l.distance=950; l.angle=.17; l.penumbra=.55; l.decay=1.5 }) : null
  if (spot) fx.add(spot,spot.target)
  const beamGeo = new T.CylinderGeometry(.03,1,1,24,1,true)
  beamGeo.translate(0,-.5,0) // apex at origin, base at y=-1
  const beam = new T.Mesh(beamGeo,new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:T.AdditiveBlending,
    uniforms:{uOpacity:{value:0},uColor:{value:new T.Color(0xfff2c4)}},
    vertexShader:`varying float vY; void main(){ vY=position.y;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`uniform float uOpacity; uniform vec3 uColor;
      varying float vY;
      void main(){ float d=-vY;
        float a=uOpacity*smoothstep(0.,.16,d)*pow(1.-d,2.6);
        gl_FragColor=vec4(uColor,a); }`,
  }))
  beam.frustumCulled = false
  if (ownLamp) fx.add(beam)
  // Ground shadow: the city's sun has no shadow camera for standard
  // materials, so a soft blob (plus castShadow above, ready if one
  // appears) grounds the ship, strongest low over a surface.
  const blob = new T.Mesh(new T.CircleGeometry(1,36),
    new T.MeshBasicMaterial({color:0x06080c,transparent:true,
      opacity:0,depthWrite:false}))
  blob.rotation.x = -Math.PI/2
  blob.renderOrder = 1
  blob.name = 'heli-shadow'
  fx.add(blob)
  const glowTex = glowTexture()
  for (const nav of NAV) {
    const sprite = new T.Sprite(new T.SpriteMaterial({map:glowTex,
      color:nav.color,transparent:true,opacity:0,
      blending:T.AdditiveBlending,depthWrite:false}))
    sprite.scale.setScalar(1.6)
    fx.add(sprite)
    nav.sprite = sprite
  }
  // Rotor-wash dust: particles shed from the disc, driven down and
  // outward, visible when the helicopter is low over a surface or the
  // player is hanging/riding in the downwash.
  const WASH_N = 260
  const washPos = new Float32Array(WASH_N*3)
  const washSeed = new Float32Array(WASH_N*3)
  for (let i=0;i<WASH_N;i++) {
    washSeed[i*3] = Math.random()*Math.PI*2
    washSeed[i*3+1] = Math.sqrt(Math.random())
    washSeed[i*3+2] = Math.random()
  }
  const washGeo = new T.BufferGeometry()
  washGeo.setAttribute('position',new T.BufferAttribute(washPos,3))
  const washPoints = new T.Points(washGeo,new T.PointsMaterial({
    color:0xd8c9a8,size:3.4,map:glowTex,transparent:true,opacity:0,
    depthWrite:false,sizeAttenuation:true}))
  washPoints.frustumCulled = false
  fx.add(washPoints)
  ctx.scene.add(fx)

  // Load the sourced model. The airframe is wrapped with the measured
  // non-uniform scale that maps it onto the local frame (skids at
  // SKID_Y_LOCAL, nose z 4.35, tail z -10.05, half-width 1.70); the
  // rotor nodes are reparented to the exact mounts above.
  let modelLoaded = false
  const ready = (async () => {
    try {
      // Parsed once for the whole fleet, cloned per ship (geometry
      // is cloned again in gradeMesh before the livery regrade).
      const scene = (await loadModelTemplate()).clone(true)
      const main = scene.getObjectByName('rotor-main')
      const tail = scene.getObjectByName('rotor-tail')
      if (main) {
        main.removeFromParent()
        main.position.set(0,0,0)
        // Native blade radius 3.98 -> exact local disc radius.
        main.scale.set(ROTOR_LOCAL_RADIUS/3.98,1.23,ROTOR_LOCAL_RADIUS/3.98)
        mainRotor.add(main)
        fallbackMain.removeFromParent()
      }
      if (tail) {
        tail.removeFromParent()
        tail.position.set(0,0,0)
        tail.scale.set(1,TAIL_ROTOR_LOCAL.ry/.76,TAIL_ROTOR_LOCAL.rz/.76)
        tailRotor.add(tail)
        fallbackTail.removeFromParent()
      }
      const wrap = new T.Group()
      wrap.scale.set(1.36,1.24,1.263)
      wrap.position.set(0,-2.412,-1.233)
      wrap.add(scene)
      // News-livery regrade of the vertex colours. The source palette
      // is mostly flat greys (dark .2 / mid .4 / light .8, blue-grey
      // glass+cheatline), so map by luminance band to a real livery:
      // warm white body, deep navy glass/cheatline, light grey-blue
      // secondary panels, charcoal mechanicals. A normal-based shade
      // bakes in soft AO (undersides darker, belly grime tint), and
      // the material shader picks roughness from the same vertex
      // colour: glass glossy, paint satin, mechanicals rough. The
      // model has no UVs, so vertex colour is the only texture route.
      const gradeMesh = (o,tipAxis=null) => {
        o.castShadow = true; o.receiveShadow = true
        if (o.geometry) {
          // Only the vertex colours are regraded per livery: share the
          // template's position/normal/index across the fleet instead
          // of cloning (and uploading) them per ship.
          const source = o.geometry
          o.geometry = source.clone()
          for (const name of Object.keys(source.attributes))
            if (name !== 'color')
              o.geometry.setAttribute(name, source.getAttribute(name))
          o.geometry.setIndex(source.index)
        }
        if (o.material) {
          o.material = o.material.clone()
          o.material.roughness = .4
          o.material.metalness = .04
          o.material.envMap = envTexture()
          o.material.envMapIntensity = .62
          o.material.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
               float heliLum = dot(vColor,vec3(.299,.587,.114));
               float heliBlue = vColor.b-max(vColor.r,vColor.g);
               roughnessFactor = heliBlue > .05 && heliLum < .32 ? .07
                 : heliLum > .62 ? .3
                 : heliLum > .34 ? .44 : .6;`)
          }
        }
        const color = o.geometry?.getAttribute?.('color')
        const normal = o.geometry?.getAttribute?.('normal')
        const pos = o.geometry?.getAttribute?.('position')
        if (!color) return
        // Blade tip bands: white, then red at the very tip.
        let rMax = 0
        if (tipAxis && pos) for (let i=0;i<pos.count;i++) {
          const r = tipAxis === 'y'
            ? Math.hypot(pos.getX(i),pos.getZ(i))
            : Math.hypot(pos.getY(i),pos.getZ(i))
          if (r > rMax) rMax = r
        }
        for (let i=0;i<color.count;i++) {
          let r = color.getX(i), g = color.getY(i), b = color.getZ(i)
          const lum = .299*r+.587*g+.114*b
          if (def.id === 'police' && !tipAxis) {
            if (b > r+.05 && lum < .26) { r=.02; g=.04; b=.09 } // glass
            else if (b > r+.05 && lum < .385) { r=.1; g=.16; b=.3 } // glass surround
            else if (b > r+.05 && lum < .42) { r=.9; g=.92; b=.94 } // stripe
            else if (lum > .6) { r=.08; g=.14; b=.32 } // navy body
            else if (lum > .34) { r=.16; g=.2; b=.3 }
            else if (lum > .1) { const v=lum*.8; r=v; g=v; b=v*1.15 }
          } else if (def.id === 'ems' && !tipAxis) {
            if (b > r+.05 && lum < .26) { r=.02; g=.07; b=.09 } // glass
            else if (b > r+.05 && lum < .42) { r=.88; g=.34; b=.05 } // cheatline
            else if (lum > .6) { r=.97; g=.95; b=.92 } // white body
            else if (lum > .34) { r=.9; g=.38; b=.07 } // rescue orange
            else if (lum > .1) { const v=lum*.9; r=v*1.05; g=v; b=v*.95 }
          } else if (b > r+.05 && lum < .42) { // glass / cheatline: deep navy
            r *= .48; g *= .64; b = Math.min(1,b*1.16+.02)
          } else if (lum > .6) { // body: warm white
            r = Math.min(1,r*1.24+.05)
            g = Math.min(1,g*1.2+.035)
            b = Math.min(1,b*1.1+.01)
          } else if (lum > .34) { // secondary panels: grey-blue
            const v = lum*1.14
            r = v*.97; g = v; b = v*1.04
          } else if (lum > .1) { // mechanicals: charcoal
            const v = lum*.92
            r = v; g = v*1.02; b = v*1.1
          }
          if (tipAxis && pos && rMax > 0) {
            const rad = (tipAxis === 'y'
              ? Math.hypot(pos.getX(i),pos.getZ(i))
              : Math.hypot(pos.getY(i),pos.getZ(i)))/rMax
            if (rad > .955) { [r,g,b] = def.tip }
            else if (rad > .87) { r = .92; g = .92; b = .9 }
          }
          if (normal) {
            const ny = normal.getY(i)
            const shade = .86+.14*(ny*.5+.5)
            r *= shade; g *= shade; b *= shade
            if (ny < -.55) { r *= 1.04; g *= .97; b *= .9 } // belly grime
          }
          color.setXYZ(i,r,g,b)
        }
        color.needsUpdate = true
      }
      scene.traverse(o => { if (o.isMesh) gradeMesh(o) })
      // Rotors were reparented out of the scene above; grade them too
      // (they previously kept the source rough=.85 flat material).
      main?.traverse(o => { if (o.isMesh) gradeMesh(o,'y') })
      tail?.traverse(o => { if (o.isMesh) gradeMesh(o,'x') })
      // Model arrays/bitmaps drop on upload; shared fleet attributes
      // register once, per-livery colours per ship.
      releaseStatic(wrap)
      if (main) releaseStatic(main)
      if (tail) releaseStatic(tail)
      group.add(wrap); ctx.freezeStatic?.(wrap,{includeRoot:true})
      fallback.removeFromParent()
      modelLoaded = true
      return true
    } catch {
      return false // procedural fallback keeps flying
    }
  })()

  const anchors = HELI_ANCHORS.map(a => {
    const point = new T.Vector3()
    point.moving = true
    return {kind:a.kind,at:a.at,point,heliId:def.id}
  })
  const anchor = anchors[0].point
  let state = atTime(0)
  let rotorAngle = def.index*2.1, tailAngle = def.index*1.3
  let audio = null
  let lastT = 0

  function ensureAudio() {
    if (audio) { audio.ac.resume?.(); return }
    if (shared?.fleet || typeof AudioContext === 'undefined') return
    if (soundSwitchOff()) return
    const ac = new AudioContext()
    const buffer = ac.createBuffer(1,ac.sampleRate,ac.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i=0;i<data.length;i++) data[i] = Math.random()*2-1
    const noise = ac.createBufferSource()
    noise.buffer = buffer; noise.loop = true
    const filter = ac.createBiquadFilter()
    filter.type = 'lowpass'; filter.frequency.value = 420
    const gain = ac.createGain(); gain.gain.value = 0
    const lfo = ac.createOscillator(); lfo.frequency.value = 11
    const lfoGain = ac.createGain(); lfoGain.gain.value = .012
    lfo.connect(lfoGain).connect(gain.gain)
    noise.connect(filter).connect(gain).connect(ac.destination)
    noise.start(); lfo.start()
    audio = {ac,gain,filter,lfoGain}
  }
  if (typeof addEventListener !== 'undefined') {
    addEventListener('pointerdown',ensureAudio)
    addEventListener('keydown',ensureAudio)
  }

  const tmpA = new T.Vector3(), tmpB = new T.Vector3(), tmpC = new T.Vector3()
  function update(t, player) {
    const dt = clamp(t-lastT,0,.1)
    lastT = t
    state = atTime(t)
    const night = clamp(ctx.u?.night?.value ?? 0,0,1)
    const playerDist = player?.distanceTo
      ? player.distanceTo(state.position) : null
    // LOD/cull: whole ship beyond 1.8 km, detail kit (decals,
    // steps, markers, equipment) beyond 780 m. Colliders/anchors
    // are pure functions of t and unaffected.
    const culled = playerDist !== null && playerDist > 1800
    group.visible = state.present && !culled
    fx.visible = state.present && !culled
    details.visible = playerDist === null || playerDist < 780
    group.position.copy(state.position)
    const sway = state.landed ? 0 : .012*Math.sin(t*1.7+def.index*2)
    state.sway = sway
    group.rotation.set(state.pitch,state.yaw,state.bank+sway)
    // Integrated rotor angle so spool-down on the pad and hover
    // overspeed never snap the blades; blur disc stays exact.
    rotorAngle += dt*def.rotor*state.rotorFactor
    tailAngle += dt*def.rotor*1.48*state.rotorFactor
    mainRotor.rotation.y = rotorAngle
    tailRotor.rotation.x = tailAngle
    const blur = clamp(state.rotorFactor*1.5,0,1)
    disc.material.opacity = blur*(.5+.5*state.rotorFactor)
    tailDisc.material.opacity = blur*(.42+.45*state.rotorFactor)
    cameraBall.rotation.y = .7*Math.sin(t*.43+def.index)
    cameraBall.rotation.x = .25+.18*Math.sin(t*.61+1)
    for (const a of anchors) {
      localToWorld(a.at[0],a.at[1],a.at[2],state,a.point)
      // Anchor velocity (ship velocity + yaw-rate at the offset) so
      // the rope constraint can carry the player with the ship.
      a.point.velocity ??= new T.Vector3()
      const ox = a.point.x-state.position.x, oz = a.point.z-state.position.z
      a.point.velocity.set(state.velocity.x+state.yawRate*oz,
        state.velocity.y,state.velocity.z-state.yawRate*ox)
    }
    // On (or settling onto) its pad the anchor rings and belly
    // hook hang below skid level: fade the rings out and retract
    // the hook over the last stretch of descent so neither clips
    // through the deck, and a parked ship offers no swing anchor.
    const padDist = Math.hypot(state.position.x-state.pad.x,
      state.position.z-state.pad.z)
    const skidClear = state.position.y+SKID_Y*def.scale-
      state.pad.surfaceY
    const settling = padDist < 20 ? clamp(1-skidClear/.4,0,1) : 0
    bellyHook.position.y = settling*.22
    const markerPulse = (.82+.3*Math.sin(t*4.2+def.index*1.7))*
      clamp((playerDist ?? 160)/160,1,2.4)
    for (const ring of anchorMarkers) {
      ring.scale.setScalar(markerPulse)
      ring.material.opacity = state.present && !state.landed
        ? .95*(1-settling) : 0
      ring.visible = ring.material.opacity > .01
    }

    // Nav lights: steady port/starboard, double-flash strobes,
    // pulsing anti-collision beacons. Brighter at night.
    const strobePhase = t%1.4
    const strobe = !state.landed &&
      (strobePhase < .05 || (strobePhase > .12 && strobePhase < .17)) ? 1 : 0
    const beaconPulse = Math.max(0,Math.sin(t*4.4+def.index*2.1))**3*
      clamp(state.rotorFactor*3,0,1)
    // Landing/taxi lights: full on approach, hover-search and pad,
    // a dim recognition glow in night cruise, off in daylight.
    const working = (state.landed && state.rotorFactor > .04) ||
      state.mode === 'landing-approach' || state.mode === 'hover-search'
    const landingLevel = working ? Math.max(.85,night) : night*.45
    state.landingLights = landingLevel
    for (const nav of NAV) {
      const level = nav.kind === 'strobe' ? strobe
        : nav.kind === 'beacon' ? beaconPulse
        : nav.kind === 'landing' ? landingLevel : .75
      nav.lens.material.color.setHex(nav.color)
        .multiplyScalar(.25+.75*level)
      localToWorld(nav.at[0],nav.at[1],nav.at[2],state,nav.sprite.position)
      nav.sprite.material.opacity = level*(.25+.75*night)
      nav.sprite.visible = nav.sprite.material.opacity > .01 &&
        state.present
      nav.sprite.scale.setScalar((nav.kind === 'landing' ? 2.6
        : nav.kind === 'steady' ? 1.4 : 2.1)*
        clamp((playerDist ?? 220)/220,1,3.2))
    }

    // Night search/landing lamp: this unit only *requests* the
    // fleet's one real spotlight (level + lens + target on state);
    // the wrapper grants it to the nearest requester. Search ships
    // scan the ground ahead; EMS on approach aims at the pad ahead.
    const lamp = smooth((night-.18)/.5)
    const groundY = ctx.groundHeight?.(state.position.x,state.position.z) ?? 0
    localToWorld(-.85,-1.95,1.95,state,tmpA) // searchlight lens
    const searching = state.mode === 'hover-search' || def.id === 'news'
    const ahead = state.landed ? 26
      : searching ? 58+38*Math.sin(t*.23+def.index*2) : 64
    const lateral = searching ? 48*Math.sin(t*.31+1+def.index) : 0
    const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw)
    tmpB.set(
      state.position.x+sin*ahead+cos*lateral,
      state.landed ? state.position.y+SKID_Y*def.scale : groundY,
      state.position.z+cos*ahead-sin*lateral)
    const lampLevel = state.present ? lamp*clamp(state.rotorFactor*1.6,0,1) : 0
    state.lamp = {level:lampLevel,
      angle:state.landed || state.mode === 'landing-approach' ? .34 : .17,
      position:tmpA.clone(),target:tmpB.clone()}
    state.searchlight = {on:lampLevel > .05,target:tmpB.clone(),
      level:lampLevel}
    searchLens.material.color.setHex(lampLevel > .05 ? 0xfff6da : 0x8a8f98)
    if (spot) {
      spot.position.copy(tmpA)
      spot.target.position.copy(tmpB)
      spot.angle = state.lamp.angle
      spot.intensity = lampLevel*9500
      const beamDir = tmpC.subVectors(tmpB,tmpA)
      const beamLen = beamDir.length()
      beam.position.copy(tmpA)
      beam.quaternion.setFromUnitVectors(V3(0,-1,0),beamDir.normalize())
      const beamR = Math.tan(state.lamp.angle)*beamLen
      beam.scale.set(beamR,beamLen,beamR)
      beam.material.uniforms.uOpacity.value = lampLevel*.12
      beam.visible = lampLevel > .02
    }
    // Blob shadow on the surface below (daylight, fades with
    // height); on the pad the surface is the pad itself.
    const surfaceBase = state.landed
      ? state.position.y+SKID_Y*def.scale : groundY
    const heightAbove = state.position.y-surfaceBase
    blob.position.set(state.position.x,surfaceBase+.3,state.position.z)
    blob.rotation.z = state.yaw
    const blobScale = ROTOR_RADIUS*def.scale*(1+heightAbove/260)
    blob.scale.set(blobScale*.62,blobScale,1)
    blob.material.opacity = state.present
      ? (1-night)*.34*clamp(1-heightAbove/300,0,1) : 0
    blob.visible = blob.material.opacity > .01
    state.shadow = {opacity:blob.material.opacity,heightAbove}

    // Rotor wash: strength from height over the surface, boosted when
    // the player is in the downwash (hanging, riding, on a roof the
    // helicopter is passing). Exposed on the state for the motor /
    // health integration to apply as a force; dust shows it here.
    let surfaceY = surfaceBase
    let wash = clamp(1-(state.position.y-surfaceY)/115,0,1)**1.5
    if (player) {
      const dx = player.x-state.position.x, dz = player.z-state.position.z
      const horiz = Math.hypot(dx,dz)
      const below = state.position.y-player.y
      if (horiz < ROTOR_RADIUS+8 && below > 0 && below < 55) {
        surfaceY = Math.max(surfaceY,player.y)
        wash = Math.max(wash,clamp(1-below/60,0,1)*.85)
      }
    }
    wash = clamp(wash*state.rotorFactor**2,0,1)
    if (!state.present) wash = 0
    state.wash = {strength:wash,radius:ROTOR_RADIUS*def.scale,surfaceY,
      downSpeed:5+15*wash}
    washPoints.visible = wash > .03 && (playerDist === null || playerDist < 560)
    if (washPoints.visible) {
      washPoints.material.opacity = .3*wash
      const top = state.position.y+SKID_Y*def.scale
      for (let i=0;i<WASH_N;i++) {
        const age = (washSeed[i*3+2]+t*.55)%1
        const angle = washSeed[i*3]+age*2.4
        const radius = ROTOR_RADIUS*def.scale*(.25+.95*age)*washSeed[i*3+1]+age*9
        const y = Math.max(surfaceY+.4,top-age*(top-surfaceY))
        washPos[i*3] = state.position.x+Math.cos(angle)*radius
        washPos[i*3+1] = y
        washPos[i*3+2] = state.position.z+Math.sin(angle)*radius
      }
      washGeo.attributes.position.needsUpdate = true
    }

    if (audio) {
      const dist = playerDist ?? 999
      const mix = helicopterAudioMix({distance:dist,wash,
        present:state.present,rotorFactor:state.rotorFactor,
        muted:soundSwitchOff()})
      audio.gain.gain.setTargetAtTime(mix.gain,audio.ac.currentTime,.18)
      // The blade chop rides on the gain param, so its depth must
      // fall with the gain: fixed, it kept the noise audible at
      // gain 0 (muted, absent or far), swinging the param ±.012.
      audio.lfoGain.gain.setTargetAtTime(Math.min(.012,mix.gain),
        audio.ac.currentTime,.18)
      audio.filter.frequency.setTargetAtTime(mix.filterHz,
        audio.ac.currentTime,.2)
    }
    return state
  }

  // Exact dynamic colliders: one yaw-only OBB per HELI_BOXES entry,
  // world-scaled, centred on the rotated local centre, carrying the
  // helicopter's velocity plus the yaw-rate velocity at that offset
  // (and omega, which the motor's sweep already understands).
  // Pooled: shapes() runs every physics tick, pads never move, and
  // the airframe boxes only change transform. geometry.update copies
  // what it needs synchronously, so reuse is safe.
  // Deck collider is the deck disc itself (r), not a square: the
  // old 23x23 box left the visible rim unsupported (falling
  // through the deck edge) and floored invisible corners.
  const padShapes = padMeshes.map((mesh,i) => {
    const pad = mesh.userData.pad
    return {id:910000+def.index*10+i,x:pad.x,y:pad.surfaceY-.55,
      z:pad.z,r:HELI_PAD_RADIUS,w:HELI_PAD_RADIUS*2,h:1.1,
      d:HELI_PAD_RADIUS*2,yaw:pad.yaw,omega:0,
      vx:0,vy:0,vz:0,tag:'helipad',grip:true,roof:true,
      heliId:def.id,name:'helipad',damage:false}
  })
  const boxShapes = HELI_BOXES.map((b,i) => ({
    id:900001+def.index*100+i,x:0,y:0,z:0,
    w:b.w*HELI_SCALE_XZ*def.scale,h:b.h*HELI_SCALE_Y*def.scale,
    d:b.d*HELI_SCALE_XZ*def.scale,yaw:0,omega:0,vx:0,vy:0,vz:0,
    tag:b.tag,grip:false,roof:b.roof,heliId:def.id,name:b.name,
    damage:b.damage}))
  const shapesOut = [], shapeTmp = new T.Vector3()
  function shapes(t) {
    const s = t === lastT && state ? state : atTime(t)
    shapesOut.length = 0
    if (s.present) {
      HELI_BOXES.forEach((b,i) => {
        const c = localToWorld(b.cx,b.cy,b.cz,s,shapeTmp)
        const dx = c.x-s.position.x, dz = c.z-s.position.z
        const sh = boxShapes[i]
        sh.x=c.x; sh.y=c.y; sh.z=c.z; sh.yaw=s.yaw; sh.omega=s.yawRate
        sh.vx=s.velocity.x+s.yawRate*dz; sh.vy=s.velocity.y
        sh.vz=s.velocity.z-s.yawRate*dx
        shapesOut.push(sh)
      })
    }
    for (const sh of padShapes) shapesOut.push(sh)
    return shapesOut
  }

  function swingAnchor(origin, aim) {
    if (!state.present || state.landed) return null
    return pickSwingAnchor(anchors,origin,aim)
  }

  if (!shared?.fleet) ctx.tick?.((t,dt,camera,p) => update(t,p))
  update(0)
  return {group,fx,details,anchor,anchors,anchorMarkers,bellyHook,blob,def,
    pad:pads[def.id],pads,padMeshes,avoidance,
    update,shapes,swingAnchor,ready,
    get state(){ return state },
    get present(){ return state.present },
    get modelLoaded(){ return modelLoaded }}
}
export {createHelicopterUnit}

// Fleet wrapper: three ships, one spotlight, one pooled spatial
// audio rig (three voices, nearest two audible), shared tick.
// The returned state is the news ship's (existing callers read
// .position/.present for flee/searchlight) with .fleet attached so
// helicopterImpact verdicts cover every ship; shapes() and
// swingAnchor() likewise span the fleet.
export async function createHelicopter(ctx,tick=async()=>{}) {
  const summit = ctx.summit?.position ?? [0,420,0]
  const centre = [summit[0],summit[2]]
  const altitude = cruiseAltitude(summit[1])
  const buildings = ctx.towers ?? ctx.shapes ?? []
  const shared = {fleet:true,
    avoidance:prepareBuildingAvoidance(buildings,centre,altitude),
    pads:resolveHeliPads(centre,altitude,buildings,{padY:ctx.heliPadY})}
  const units = []
  for (const def of HELI_FLEET) { units.push(createHelicopterUnit(ctx,def,shared)); await tick('helicopter:'+def.id) }
  const primary = units[0]
  const fx = new T.Group()
  fx.name = 'Helicopter fleet FX'
  const spot = rigLight(ctx,'spot',()=>new T.SpotLight(),l=>{
    l.color.set(0xfff1cf); l.intensity=0; l.distance=950; l.angle=.17; l.penumbra=.55; l.decay=1.5 })
  fx.add(spot,spot.target)
  const beamGeo = new T.CylinderGeometry(.03,1,1,24,1,true)
  beamGeo.translate(0,-.5,0)
  const beam = new T.Mesh(beamGeo,new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:T.AdditiveBlending,
    uniforms:{uOpacity:{value:0},uColor:{value:new T.Color(0xfff2c4)}},
    vertexShader:`varying float vY; void main(){ vY=position.y;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`uniform float uOpacity; uniform vec3 uColor;
      varying float vY;
      void main(){ float d=-vY;
        float a=uOpacity*smoothstep(0.,.16,d)*pow(1.-d,2.6);
        gl_FragColor=vec4(uColor,a); }`,
  }))
  beam.frustumCulled = false
  beam.visible = false
  fx.add(beam)
  ctx.scene.add(fx)

  // Pooled spatial audio: one context, one noise buffer, a voice
  // per ship (filtered noise chopped at blade-pass rate + turbine
  // tone, stereo-panned by bearing). Only the nearest two voices
  // are ever gained up; the rest sit at zero.
  let audio = null, prevPlayer = null, prevT = 0
  function ensureAudio() {
    if (audio) { audio.ac.resume?.(); return }
    if (typeof AudioContext === 'undefined') return
    if (soundSwitchOff()) return
    try {
      const ac = new AudioContext()
      const buffer = ac.createBuffer(1,ac.sampleRate,ac.sampleRate)
      const data = buffer.getChannelData(0)
      let last = 0
      for (let i=0;i<data.length;i++) { // pinkish, less hiss
        const white = Math.random()*2-1
        last = last*.72+white*.28
        data[i] = last*2.4
      }
      const voices = units.map(() => {
        const noise = ac.createBufferSource()
        noise.buffer = buffer; noise.loop = true
        const filter = ac.createBiquadFilter()
        filter.type = 'lowpass'; filter.frequency.value = 420
        const gain = ac.createGain(); gain.gain.value = 0
        const pan = ac.createStereoPanner
          ? ac.createStereoPanner() : ac.createGain()
        const lfo = ac.createOscillator(); lfo.frequency.value = 11.5
        const lfoGain = ac.createGain(); lfoGain.gain.value = 0
        lfo.connect(lfoGain).connect(gain.gain)
        const tone = ac.createOscillator()
        tone.type = 'sine'; tone.frequency.value = 615
        const toneGain = ac.createGain(); toneGain.gain.value = 0
        tone.connect(toneGain).connect(pan)
        noise.connect(filter).connect(gain).connect(pan)
        pan.connect(ac.destination)
        noise.start(); lfo.start(); tone.start()
        return {gain,filter,pan,lfo,lfoGain,tone,toneGain}
      })
      audio = {ac,voices}
    } catch { audio = null }
  }
  if (typeof addEventListener !== 'undefined') {
    addEventListener('pointerdown',ensureAudio)
    addEventListener('keydown',ensureAudio)
  }

  let state = primary.state, lastUpdateT = -Infinity, lastUpdateP = null
  function update(t,player) {
    if (t === lastUpdateT && player && lastUpdateP &&
        player.x===lastUpdateP.x && player.y===lastUpdateP.y && player.z===lastUpdateP.z)
      return state
    lastUpdateT = t
    lastUpdateP = player ? {x:player.x,y:player.y,z:player.z} : null
    const states = units.map(u => u.update(t,player))
    state = states[0]
    state.fleet = states
    state.presentCount = states.filter(s => s.present).length
    // Grant the single spotlight to the nearest ship requesting it.
    let lampUnit = null, lampDist = Infinity
    for (const s of states) {
      if (!s.present || !(s.lamp?.level > .02)) continue
      const d = player?.distanceTo ? player.distanceTo(s.position) : 0
      if (d < lampDist) { lampDist = d; lampUnit = s }
    }
    if (lampUnit) {
      spot.position.copy(lampUnit.lamp.position)
      spot.target.position.copy(lampUnit.lamp.target)
      spot.intensity = lampUnit.lamp.level*9500
      spot.angle = lampUnit.lamp.angle ?? .17
      const dir = lampUnit.lamp.target.clone()
        .sub(lampUnit.lamp.position)
      const len = dir.length()
      beam.position.copy(lampUnit.lamp.position)
      beam.quaternion.setFromUnitVectors(V3(0,-1,0),dir.normalize())
      const beamR = Math.tan(lampUnit.lamp.angle ?? .17)*len
      beam.scale.set(beamR,len,beamR)
      beam.material.uniforms.uOpacity.value = lampUnit.lamp.level*.12
      beam.visible = true
      state.lampOwner = lampUnit.id
    } else {
      spot.intensity = 0
      beam.visible = false
      state.lampOwner = null
    }
    if (audio && player) {
      const dt = clamp(t-prevT,.001,.25)
      const playerVel = prevPlayer
        ? {x:(player.x-prevPlayer.x)/dt,y:(player.y-prevPlayer.y)/dt,
           z:(player.z-prevPlayer.z)/dt}
        : {x:0,y:0,z:0}
      const ranked = states.map((s,i) => ({
        s,i,dist:player.distanceTo ? player.distanceTo(s.position) : 999,
      })).sort((a,b) => a.dist-b.dist)
      const right = ctx.camera?.matrixWorld?.elements
      // The Sound switch, read once for the fleet each update, so
      // turning it off silences a rig created while it was on.
      const muted = soundSwitchOff()
      const mixes = ranked.map(({s,dist},rank) => {
        const to = s.position.clone().sub(player)
        const radial = dist > 1
          ? ((s.velocity.x-playerVel.x)*to.x+
             (s.velocity.y-playerVel.y)*to.y+
             (s.velocity.z-playerVel.z)*to.z)/dist : 0
        return helicopterAudioMix({distance:dist,
          radialVelocity:radial,wash:s.wash?.strength ?? 0,
          present:s.present && rank < 2,rotorFactor:s.rotorFactor,muted})
      })
      // Fleet loudness cap: two close ships duck each other instead
      // of summing into clipping over the rest of the mix.
      const totalGain = mixes.reduce((sum,m) => sum+m.gain,0)
      const duck = totalGain > .09 ? .09/totalGain : 1
      ranked.forEach(({s,i,dist},rank) => {
        const voice = audio.voices[i]
        const to = s.position.clone().sub(player)
        const mix = {...mixes[rank],gain:mixes[rank].gain*duck}
        const now = audio.ac.currentTime
        voice.gain.gain.setTargetAtTime(mix.gain,now,.16)
        voice.lfoGain.gain.setTargetAtTime(mix.gain*.55,now,.16)
        voice.lfo.frequency.setTargetAtTime(mix.bladeRate,now,.2)
        voice.filter.frequency.setTargetAtTime(mix.filterHz,now,.2)
        voice.tone.frequency.setTargetAtTime(mix.toneHz,now,.2)
        voice.toneGain.gain.setTargetAtTime(mix.gain*.16,now,.2)
        if (voice.pan.pan) {
          const pan = right && dist > 1
            ? clamp((to.x*right[0]+to.y*right[1]+to.z*right[2])/dist,-1,1)
            : clamp(to.x/Math.max(60,dist),-1,1)
          voice.pan.pan.setTargetAtTime(pan*.75,now,.2)
        }
        s.audio = {...mix,pan:voice.pan.pan?.value ?? 0}
      })
    }
    prevPlayer = player ? {x:player.x,y:player.y,z:player.z} : null
    prevT = t
    return state
  }
  const fleetShapes = []
  const shapes = t => { fleetShapes.length = 0
    for (const u of units) for (const sh of u.shapes(t)) fleetShapes.push(sh)
    return fleetShapes }
  const swingAnchor = (origin,aim) => pickSwingAnchor(
    units.filter(u => u.present && !u.state.landed)
      .flatMap(u => u.anchors),origin,aim)
  ctx.tick?.((t,dt,camera,p) => update(t,p))
  update(0)
  return {group:primary.group,fx,anchor:primary.anchor,
    pads:shared.pads,avoidance:shared.avoidance,
    anchors:units.flatMap(u => u.anchors),fleet:units,spot,beam,
    update,shapes,swingAnchor,
    ready:Promise.all(units.map(u => u.ready))
      .then(results => results.every(Boolean)),
    get state(){ return state },
    get present(){ return units.some(u => u.present) },
    get modelLoaded(){ return units.every(u => u.modelLoaded) }}
}

// "Helicopter" by Polyfork, CC BY 4.0 (see ASSET-LICENCES.md):
// meshopt-compressed, quantized GLB, base64-embedded so it ships in
// this one file with no extra asset route.
const MODEL_B64 = [
'Z2xURgIAAABQOwEAxB8AAEpTT057ImFzc2V0Ijp7ImdlbmVyYXRvciI6ImdsVEYtVHJhbnNmb3JtIHY0LjUuMSIsInZlcnNpb24iOiIyLjAiLCJjb3B5cmlnaHQiOiJIZWxpY29wdGVyIGJ5IFBvbHlmb3JrICho',
'dHRwczovL3BvbHlmb3JrLmRldi9hc3NldC9oZWxpY29wdGVyLTlkMTk4NiksIENDIEJZIDQuMCIsImV4dHJhcyI6eyJsaWNlbnNlIjoiQ0MtQlktNC4wIE9SIExpY2Vuc2VSZWYtUG9seWZvcmsiLCJsaWNlbnNl',
'VXJsIjoiaHR0cHM6Ly9jcmVhdGl2ZWNvbW1vbnMub3JnL2xpY2Vuc2VzL2J5LzQuMC8iLCJwb2x5Zm9ya0xpY2Vuc2UiOiJodHRwczovL3BvbHlmb3JrLmRldi9saWNlbnNpbmciLCJzb3VyY2UiOiJodHRwczov',
'L3BvbHlmb3JrLmRldi9hc3NldC9oZWxpY29wdGVyLTlkMTk4NiJ9fSwiYWNjZXNzb3JzIjpbeyJ0eXBlIjoiU0NBTEFSIiwiY29tcG9uZW50VHlwZSI6NTEyMywiY291bnQiOjEwMTU1LCJub3JtYWxpemVkIjpm',
'YWxzZSwiYnl0ZU9mZnNldCI6MCwiYnVmZmVyVmlldyI6MH0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVudFR5cGUiOjUxMjEsImNvdW50Ijo4NjU0LCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0IjowLCJi',
'dWZmZXJWaWV3IjoxfSx7InR5cGUiOiJWRUMzIiwiY29tcG9uZW50VHlwZSI6NTEyMCwiY291bnQiOjg2NTQsIm5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZzZXQiOjAsImJ1ZmZlclZpZXciOjJ9LHsidHlwZSI6',
'IlNDQUxBUiIsImNvbXBvbmVudFR5cGUiOjUxMjMsImNvdW50IjoyMDQsIm5vcm1hbGl6ZWQiOmZhbHNlLCJieXRlT2Zmc2V0IjoyMDMxMCwiYnVmZmVyVmlldyI6MH0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVu',
'dFR5cGUiOjUxMjEsImNvdW50IjoxNjIsIm5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZzZXQiOjAsImJ1ZmZlclZpZXciOjN9LHsidHlwZSI6IlZFQzMiLCJjb21wb25lbnRUeXBlIjo1MTIwLCJjb3VudCI6MTYy',
'LCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0IjowLCJidWZmZXJWaWV3Ijo0fSx7InR5cGUiOiJTQ0FMQVIiLCJjb21wb25lbnRUeXBlIjo1MTIzLCJjb3VudCI6MjA0LCJub3JtYWxpemVkIjpmYWxzZSwi',
'Ynl0ZU9mZnNldCI6MjA3MTgsImJ1ZmZlclZpZXciOjB9LHsidHlwZSI6IlZFQzMiLCJjb21wb25lbnRUeXBlIjo1MTIwLCJjb3VudCI6MTU3LCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0IjowLCJidWZm',
'ZXJWaWV3Ijo1fSx7InR5cGUiOiJWRUMzIiwiY29tcG9uZW50VHlwZSI6NTEyMSwiY291bnQiOjE1Nywibm9ybWFsaXplZCI6dHJ1ZSwiYnl0ZU9mZnNldCI6MCwiYnVmZmVyVmlldyI6Nn0seyJ0eXBlIjoiU0NB',
'TEFSIiwiY29tcG9uZW50VHlwZSI6NTEyMywiY291bnQiOjIxNDgsIm5vcm1hbGl6ZWQiOmZhbHNlLCJieXRlT2Zmc2V0IjoyMTEyNiwiYnVmZmVyVmlldyI6MH0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVudFR5',
'cGUiOjUxMjEsImNvdW50IjoxOTA1LCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0IjowLCJidWZmZXJWaWV3Ijo3fSx7InR5cGUiOiJWRUMzIiwiY29tcG9uZW50VHlwZSI6NTEyMCwiY291bnQiOjE5MDUs',
'Im5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZzZXQiOjAsImJ1ZmZlclZpZXciOjh9LHsidHlwZSI6IlNDQUxBUiIsImNvbXBvbmVudFR5cGUiOjUxMjMsImNvdW50Ijo1NzYsIm5vcm1hbGl6ZWQiOmZhbHNlLCJi',
'eXRlT2Zmc2V0IjoyNTQyMiwiYnVmZmVyVmlldyI6MH0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVudFR5cGUiOjUxMjEsImNvdW50Ijo1MjgsIm5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZzZXQiOjAsImJ1ZmZl',
'clZpZXciOjl9LHsidHlwZSI6IlZFQzMiLCJjb21wb25lbnRUeXBlIjo1MTIwLCJjb3VudCI6NTI4LCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0IjowLCJidWZmZXJWaWV3IjoxMH0seyJ0eXBlIjoiVkVD',
'MyIsImNvbXBvbmVudFR5cGUiOjUxMjIsImNvdW50Ijo4NjU0LCJtYXgiOls3MTg0LDk3ODEsMzI3NjddLCJtaW4iOlstNzE4NCwtOTc4MSwtMzI3NjddLCJub3JtYWxpemVkIjp0cnVlLCJieXRlT2Zmc2V0Ijow',
'LCJidWZmZXJWaWV3IjoxMX0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVudFR5cGUiOjUxMjIsImNvdW50IjoxNjIsIm1heCI6WzEyMTYsMzI3NjcsMjU0NjNdLCJtaW4iOlstMTIxNiwtMzI3NjcsLTI1NDYzXSwi',
'bm9ybWFsaXplZCI6dHJ1ZSwiYnl0ZU9mZnNldCI6MCwiYnVmZmVyVmlldyI6MTJ9LHsidHlwZSI6IlZFQzMiLCJjb21wb25lbnRUeXBlIjo1MTIyLCJjb3VudCI6MTU3LCJtYXgiOlsxMjE2LDMyNzY3LDI1NDYz',
'XSwibWluIjpbLTEyMTYsLTMyNzY3LC0yNTQ2M10sIm5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZzZXQiOjAsImJ1ZmZlclZpZXciOjEzfSx7InR5cGUiOiJWRUMzIiwiY29tcG9uZW50VHlwZSI6NTEyMiwiY291',
'bnQiOjE5MDUsIm1heCI6WzMyNzY3LDM2MjAsMzI3NjddLCJtaW4iOlstMzI3NjcsLTM2MjAsLTMyNzY3XSwibm9ybWFsaXplZCI6dHJ1ZSwiYnl0ZU9mZnNldCI6MCwiYnVmZmVyVmlldyI6MTR9LHsidHlwZSI6',
'IlZFQzMiLCJjb21wb25lbnRUeXBlIjo1MTIyLCJjb3VudCI6NTI4LCJtYXgiOlszMzU2LDMyNzY3LDIwNzk0XSwibWluIjpbLTMzNTYsLTMyNzY3LC0yMDc5NF0sIm5vcm1hbGl6ZWQiOnRydWUsImJ5dGVPZmZz',
'ZXQiOjAsImJ1ZmZlclZpZXciOjE1fV0sImJ1ZmZlclZpZXdzIjpbeyJidWZmZXIiOjEsImJ5dGVPZmZzZXQiOjAsImJ5dGVMZW5ndGgiOjI2NTc0LCJ0YXJnZXQiOjM0OTYzLCJleHRlbnNpb25zIjp7IkVYVF9t',
'ZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6MCwiYnl0ZUxlbmd0aCI6NDU0OSwibW9kZSI6IlRSSUFOR0xFUyIsImJ5dGVTdHJpZGUiOjIsImNvdW50IjoxMzI4N319fSx7ImJ1',
'ZmZlciI6MSwiYnl0ZU9mZnNldCI6MjY1NzYsImJ5dGVMZW5ndGgiOjM0NjE2LCJ0YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo0LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1',
'ZmZlciI6MCwiYnl0ZU9mZnNldCI6NDU1MiwiYnl0ZUxlbmd0aCI6NTIzOCwibW9kZSI6IkFUVFJJQlVURVMiLCJieXRlU3RyaWRlIjo0LCJjb3VudCI6ODY1NH19fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6',
'NjExOTIsImJ5dGVMZW5ndGgiOjM0NjE2LCJ0YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo0LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6',
'OTc5MiwiYnl0ZUxlbmd0aCI6NzgzNiwibW9kZSI6IkFUVFJJQlVURVMiLCJmaWx0ZXIiOiJPQ1RBSEVEUkFMIiwiYnl0ZVN0cmlkZSI6NCwiY291bnQiOjg2NTR9fX0seyJidWZmZXIiOjEsImJ5dGVPZmZzZXQi',
'Ojk1ODA4LCJieXRlTGVuZ3RoIjo2NDgsInRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUiOjQsImV4dGVuc2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0Ijox',
'NzYyOCwiYnl0ZUxlbmd0aCI6MTY4LCJtb2RlIjoiQVRUUklCVVRFUyIsImJ5dGVTdHJpZGUiOjQsImNvdW50IjoxNjJ9fX0seyJidWZmZXIiOjEsImJ5dGVPZmZzZXQiOjk2NDU2LCJieXRlTGVuZ3RoIjo2NDgs',
'InRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUiOjQsImV4dGVuc2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0IjoxNzc5NiwiYnl0ZUxlbmd0aCI6MTQzLCJt',
'b2RlIjoiQVRUUklCVVRFUyIsImZpbHRlciI6Ik9DVEFIRURSQUwiLCJieXRlU3RyaWRlIjo0LCJjb3VudCI6MTYyfX19LHsiYnVmZmVyIjoxLCJieXRlT2Zmc2V0Ijo5NzEwNCwiYnl0ZUxlbmd0aCI6NjI4LCJ0',
'YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo0LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6MTc5NDAsImJ5dGVMZW5ndGgiOjE0MywibW9k',
'ZSI6IkFUVFJJQlVURVMiLCJmaWx0ZXIiOiJPQ1RBSEVEUkFMIiwiYnl0ZVN0cmlkZSI6NCwiY291bnQiOjE1N319fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6OTc3MzIsImJ5dGVMZW5ndGgiOjYyOCwidGFy',
'Z2V0IjozNDk2MiwiYnl0ZVN0cmlkZSI6NCwiZXh0ZW5zaW9ucyI6eyJFWFRfbWVzaG9wdF9jb21wcmVzc2lvbiI6eyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjE4MDg0LCJieXRlTGVuZ3RoIjoxNTYsIm1vZGUi',
'OiJBVFRSSUJVVEVTIiwiYnl0ZVN0cmlkZSI6NCwiY291bnQiOjE1N319fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6OTgzNjAsImJ5dGVMZW5ndGgiOjc2MjAsInRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUi',
'OjQsImV4dGVuc2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0IjoxODI0MCwiYnl0ZUxlbmd0aCI6MzAzLCJtb2RlIjoiQVRUUklCVVRFUyIsImJ5dGVTdHJp',
'ZGUiOjQsImNvdW50IjoxOTA1fX19LHsiYnVmZmVyIjoxLCJieXRlT2Zmc2V0IjoxMDU5ODAsImJ5dGVMZW5ndGgiOjc2MjAsInRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUiOjQsImV4dGVuc2lvbnMiOnsiRVhU',
'X21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0IjoxODU0NCwiYnl0ZUxlbmd0aCI6MTkzMSwibW9kZSI6IkFUVFJJQlVURVMiLCJmaWx0ZXIiOiJPQ1RBSEVEUkFMIiwiYnl0ZVN0',
'cmlkZSI6NCwiY291bnQiOjE5MDV9fX0seyJidWZmZXIiOjEsImJ5dGVPZmZzZXQiOjExMzYwMCwiYnl0ZUxlbmd0aCI6MjExMiwidGFyZ2V0IjozNDk2MiwiYnl0ZVN0cmlkZSI6NCwiZXh0ZW5zaW9ucyI6eyJF',
'WFRfbWVzaG9wdF9jb21wcmVzc2lvbiI6eyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjIwNDc2LCJieXRlTGVuZ3RoIjoyMDQsIm1vZGUiOiJBVFRSSUJVVEVTIiwiYnl0ZVN0cmlkZSI6NCwiY291bnQiOjUyOH19',
'fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6MTE1NzEyLCJieXRlTGVuZ3RoIjoyMTEyLCJ0YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo0LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9u',
'Ijp7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6MjA2ODAsImJ5dGVMZW5ndGgiOjQ4NywibW9kZSI6IkFUVFJJQlVURVMiLCJmaWx0ZXIiOiJPQ1RBSEVEUkFMIiwiYnl0ZVN0cmlkZSI6NCwiY291bnQiOjUyOH19',
'fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6MTE3ODI0LCJieXRlTGVuZ3RoIjo2OTIzMiwidGFyZ2V0IjozNDk2MiwiYnl0ZVN0cmlkZSI6OCwiZXh0ZW5zaW9ucyI6eyJFWFRfbWVzaG9wdF9jb21wcmVzc2lv',
'biI6eyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjIxMTY4LCJieXRlTGVuZ3RoIjozNzU5NSwibW9kZSI6IkFUVFJJQlVURVMiLCJieXRlU3RyaWRlIjo4LCJjb3VudCI6ODY1NH19fSx7ImJ1ZmZlciI6MSwiYnl0',
'ZU9mZnNldCI6MTg3MDU2LCJieXRlTGVuZ3RoIjoxMjk2LCJ0YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo4LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1ZmZlciI6MCwiYnl0',
'ZU9mZnNldCI6NTg3NjQsImJ5dGVMZW5ndGgiOjczMiwibW9kZSI6IkFUVFJJQlVURVMiLCJieXRlU3RyaWRlIjo4LCJjb3VudCI6MTYyfX19LHsiYnVmZmVyIjoxLCJieXRlT2Zmc2V0IjoxODgzNTIsImJ5dGVM',
'ZW5ndGgiOjEyNTYsInRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUiOjgsImV4dGVuc2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0Ijo1OTQ5NiwiYnl0ZUxl',
'bmd0aCI6NzAzLCJtb2RlIjoiQVRUUklCVVRFUyIsImJ5dGVTdHJpZGUiOjgsImNvdW50IjoxNTd9fX0seyJidWZmZXIiOjEsImJ5dGVPZmZzZXQiOjE4OTYwOCwiYnl0ZUxlbmd0aCI6MTUyNDAsInRhcmdldCI6',
'MzQ5NjIsImJ5dGVTdHJpZGUiOjgsImV4dGVuc2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0Ijo2MDIwMCwiYnl0ZUxlbmd0aCI6OTU0NiwibW9kZSI6IkFU',
'VFJJQlVURVMiLCJieXRlU3RyaWRlIjo4LCJjb3VudCI6MTkwNX19fSx7ImJ1ZmZlciI6MSwiYnl0ZU9mZnNldCI6MjA0ODQ4LCJieXRlTGVuZ3RoIjo0MjI0LCJ0YXJnZXQiOjM0OTYyLCJieXRlU3RyaWRlIjo4',
'LCJleHRlbnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6Njk3NDgsImJ5dGVMZW5ndGgiOjI4MTAsIm1vZGUiOiJBVFRSSUJVVEVTIiwiYnl0ZVN0cmlk',
'ZSI6OCwiY291bnQiOjUyOH19fV0sImJ1ZmZlcnMiOlt7ImJ5dGVMZW5ndGgiOjcyNTYwfSx7ImJ5dGVMZW5ndGgiOjIwOTA3MiwiZXh0ZW5zaW9ucyI6eyJFWFRfbWVzaG9wdF9jb21wcmVzc2lvbiI6eyJmYWxs',
'YmFjayI6dHJ1ZX19fV0sIm1hdGVyaWFscyI6W3sicGJyTWV0YWxsaWNSb3VnaG5lc3MiOnsicm91Z2huZXNzRmFjdG9yIjowLjg1LCJtZXRhbGxpY0ZhY3RvciI6MH19XSwibWVzaGVzIjpbeyJwcmltaXRpdmVz',
'IjpbeyJhdHRyaWJ1dGVzIjp7IkNPTE9SXzAiOjEsIk5PUk1BTCI6MiwiUE9TSVRJT04iOjE1fSwibW9kZSI6NCwibWF0ZXJpYWwiOjAsImluZGljZXMiOjB9XX0seyJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVz',
'Ijp7IkNPTE9SXzAiOjQsIk5PUk1BTCI6NSwiUE9TSVRJT04iOjE2fSwibW9kZSI6NCwibWF0ZXJpYWwiOjAsImluZGljZXMiOjN9XX0seyJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVzIjp7Ik5PUk1BTCI6Nywi',
'Q09MT1JfMCI6OCwiUE9TSVRJT04iOjE3fSwibW9kZSI6NCwibWF0ZXJpYWwiOjAsImluZGljZXMiOjZ9XX0seyJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVzIjp7IkNPTE9SXzAiOjEwLCJOT1JNQUwiOjExLCJQ',
'T1NJVElPTiI6MTh9LCJtb2RlIjo0LCJtYXRlcmlhbCI6MCwiaW5kaWNlcyI6OX1dfSx7InByaW1pdGl2ZXMiOlt7ImF0dHJpYnV0ZXMiOnsiQ09MT1JfMCI6MTMsIk5PUk1BTCI6MTQsIlBPU0lUSU9OIjoxOX0s',
'Im1vZGUiOjQsIm1hdGVyaWFsIjowLCJpbmRpY2VzIjoxMn1dfV0sIm5vZGVzIjpbeyJuYW1lIjoidXRpbGl0eS1oZWxpY29wdGVyIiwiY2hpbGRyZW4iOlsxLDIsNCw2LDhdfSx7Im5hbWUiOiJhaXJmcmFtZSIs',
'InRyYW5zbGF0aW9uIjpbMCwxLjc1MjE1Nzk1MDc3MzgzNTIsLTEuMjgxNzE5OTIzMDE5NDA5Ml0sInNjYWxlIjpbNS43MDE3MTk5OTkzMTMzNTQ1LDUuNzAxNzE5OTk5MzEzMzU0NSw1LjcwMTcxOTk5OTMxMzM1',
'NDVdLCJtZXNoIjowfSx7Im5hbWUiOiJkb29yLWxlZnQiLCJjaGlsZHJlbiI6WzNdfSx7InRyYW5zbGF0aW9uIjpbMC44MzA0OTk5NzY4NzMzOTc4LDEuNDQwMDAwMDI3NDE4MTM2NiwtMC4xNTUwMDAwMTYwOTMy',
'NTQxXSwic2NhbGUiOlswLjc0MDAwMDAzOTMzOTA2NTYsMC43NDAwMDAwMzkzMzkwNjU2LDAuNzQwMDAwMDM5MzM5MDY1Nl0sIm1lc2giOjF9LHsibmFtZSI6ImRvb3ItcmlnaHQiLCJjaGlsZHJlbiI6WzVdfSx7',
'InRyYW5zbGF0aW9uIjpbLTAuODMwNDk5OTc2ODczMzk3OCwxLjQ0MDAwMDAyNzQxODEzNjYsLTAuMTU1MDAwMDE2MDkzMjU0MV0sInNjYWxlIjpbMC43NDAwMDAwMzkzMzkwNjU2LDAuNzQwMDAwMDM5MzM5MDY1',
'NiwwLjc0MDAwMDAzOTMzOTA2NTZdLCJtZXNoIjoyfSx7Im5hbWUiOiJyb3Rvci1tYWluIiwidHJhbnNsYXRpb24iOlswLDMuOCwwXSwiY2hpbGRyZW4iOls3XX0seyJ0cmFuc2xhdGlvbiI6WzAsLTAuMzAwMDAw',
'MDA0NDcwMzQ4MzYsMF0sInNjYWxlIjpbMy45ODQ1NDY2NjEzNzY5NTMsMy45ODQ1NDY2NjEzNzY5NTMsMy45ODQ1NDY2NjEzNzY5NTNdLCJtZXNoIjozfSx7Im5hbWUiOiJyb3Rvci10YWlsIiwidHJhbnNsYXRp',
'b24iOlswLjMsMi4xMywtNi40M10sImNoaWxkcmVuIjpbOV19LHsidHJhbnNsYXRpb24iOlswLjAwMjQ5OTk5NzYxNTgxNDIwOSwwLDBdLCJzY2FsZSI6WzAuNzU2MzAxMTA1MDIyNDMwNCwwLjc1NjMwMTEwNTAy',
'MjQzMDQsMC43NTYzMDExMDUwMjI0MzA0XSwibWVzaCI6NH1dLCJzY2VuZXMiOlt7Im5hbWUiOiJBdXhTY2VuZSIsIm5vZGVzIjpbMF19XSwic2NlbmUiOjAsImV4dGVuc2lvbnNVc2VkIjpbIkVYVF9tZXNob3B0',
'X2NvbXByZXNzaW9uIiwiS0hSX21lc2hfcXVhbnRpemF0aW9uIl0sImV4dGVuc2lvbnNSZXF1aXJlZCI6WyJFWFRfbWVzaG9wdF9jb21wcmVzc2lvbiIsIktIUl9tZXNoX3F1YW50aXphdGlvbiJdfXAbAQBCSU4A',
'4fDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PAA8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwAPDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw/vDw8ADw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw/vD+8P7w8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PAAMBAAEAAQABAAEAAQABAAEPDw8PDw8PDw8PDw8PDw8PAA8BAg8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PD+/v7w8PDw8PAA8AAwEAAQABAAEAAQABAAEPAAMBAAEAAQ8AAwEAAQABAAEAAQABAAEPD+/v7+/v7+8P78/Pz8/Pzw8PDw8BAQ',
'EAAQEP4g8ADw8ADw8PDw8ADwAPAA8PDw8PDw8ADwAPD+/vD+/PD+/vD+/PD8/gAAABAACv7w8ADw/vAA8ADwAPAA8ADwAPDw8ADw8AAA8ADwAPDwADAQABDw8PDw8PDw8PDw8PDw8ADw8PDw8PDw8ADwAPAA8ADw',
'APAA8ADwAPDw8PDwAPAA8PDw8PDw8ADwAPDw8PD8IPDw8PDw8PAA8ADw8PAAEP7w8PDw8PDwAPDw8PDwABAAEADw8PDw8PDw8PDw8PAQAPAA8PDw8PDw8ADw8PAAEAAQAPDw8PDwEBDw8ADw8PAAEAAQ8PDw8PDw',
'APAA8PDw8PD+8PzwIPAA8CDwIPAA8ADwAPAgMAAQAPAAMBAAEPD+8PzwIPAgMAAQAPAAMBAAEPDw8CDw8PDw8AD+8CAQEPDwIBDw8AAA8CDw8CDwIPDw8PDw8ADw8PDw8BDw8PDw8ADw8PDw8BDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PAg8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwIPDw8PDw8PDw8CDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8CDw8PDw8PDw8PAg8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8CDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8CDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8CDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8CDwIPDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw/PD+8Pzw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PAQABAAEAAQABAAEAAQABAA8PDw8PDw8PDw8PDw8PDw8PAg8CDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw/Pz8/Pz8/PD+/v7+/v7+8CAwABAAEADwIDAAEAAQABAAEAAQABAA8CAwABAAEAAQABAAEAAQAPDw8PDw/vDwAADwAAAQAADwIPDw',
'8PDwIPAg8CDw8PDw8CDw8CDw8Pz88P7+8Pz88P7+8BAQEBAAEPDw/vDwAADwIPAg8PDwIPAg8CDw8PAg8CDw8PAg8CDw8PAgMAAQAPDw8PDw8PDw8PDw8PDwIPDw8PDw8PDwIPAg8PDwIPAg8CDw8PAg8PDw8PAg',
'8CDw8PDw8PDwIPAg8PDw8PDwEPDw8PDw8CDwIPDw8CAA/PDw8PDw8PAg8PDw8PAgABAAEPDw8PDw8PDw8PDw8BAQ8CDw8PDw8PDwIPDw8CAAEAAQ8PDw8PAQAPDwIPDw8CAAEADw8PDw8PAg8CDw8PDw8P7w/vAA',
'8CDwAPAA8CDwIPAg8AD+/vD8/PD+/vD+8P7w/vAA8P7+8P788Pz88P7+8CDwAPDw8PDw8ADw8PDw8BDw8PDw8ADw8PDw8BDw8PDw8ADw8PDw8BDw8PDw8P4QAAAAAAAA8CAQEBDw/vD88PDwAPDw8PDw8ADw8PDw',
'8ADw8PDwAPAA8ADw8PAA8PDwAPDw8PDw8PDw8PDw/v7+8P7+/vAAMBDw/vD+8ADw8PDwAPDw8PDwAPDw8PDw8ADwAPDw8PDw8PDw8PDw8PAA8BDwAPDwAPDwEPAA8PAA8PAQ8ADw8ADw8BDwAPDwAPDwEPAA8PAA',
'8PAQ8ADw8CDw8BDwAPDwAPDwEPAA8PAA8PAQ8ADw8ADw8PDwAPDwEPDw8PDw8AAQ8PDw8ADwABDw8PDwAPAA8PAg8PDw8PDw8PAQ8ADw8PDw8CAAEPDw8CDwIPDw8PAg8PDw8PAg8PDw8CDw8PAg8PDwIPDw8CDw',
'8PDw8PDw8PDw8P7+/vD+/v7wIDAA8CAwAPAg8PDw8CDw8PDw8PDw8PDw8PDw8CDw8PDw8PDw8PDw8PDwIPAQ8CDw8CDw8BDwIPDwIPDwEPAg8PAg8PAQ8CDw8CDw8BDwIPDwIPDwEPAg8PAA8PAQ8CDw8CDw8BDw',
'IPDwIPDwEPAg8PAg8PDw8CDw8BDw8PDw8PAgAPDw8PAg8CAA8PDw8CDwIPDwAPAQ8BDw8PDwEPAg8PAg8PAAAAAAAPAgEBAQEPDwIDAQ8CDw8BDw/v7w8PDwEPAQ8PDw8PAA8ADwAPDw8PDwAPDw8ADw8PAA8PDw',
'APDw8ADw8PAA8PDwAPDw8ADw8PAA8AD+APAA8ADw8PDw8BDw8PDw8PAg/v7w8PDw8PDw8PDw8PDwIBBQECDw8PDw8PAg8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwEPDw8PAA8PAA8PDwAPAAEADw',
'ABAA8PDw/vD88ADw8PDw8PAA8AAQAPAAEADw8PD+8PzwAPDw8PDw8ADwAPD+/vD8/PAA8PDw/v7w/PzwABAAEPAAEADwABAAEPD+8Pzw8PDwAPDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw',
'8PAA8CDw8PDw8PDwAPAA8ADw8PAA8ADwIPAg8PAAAPAA8PDw8PAQ8PDw8PAA8PDw8PAQ8PDw8PAA8PDw8PAQ8PDw8PAA8PDw8PAQ8PDw8PAA8ADw/v7w/PzwAPDw8P7+8Pz88AAQABDwABAA8AAQABDw/vD88PDw',
'8ADw8PDwAPDw8PDwAPDw8PDwAPDw8PDwAPDw8PDwAPDw8PDwAPDw8PDwAPAg8PDw8PDw8ADwAPAA8PDwAPAA8CDwIPDwAADwAPDw8PDwEPDw8PDwAPDw8PDwEPDw8PDwAPDw8PDwEPDw8PDwAPDw8PDwEPDw8PDw',
'8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDwAPDw8ADw8PDw8ADw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw',
'8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PDw8ADw8PDw8ADw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw',
'8PAA8PDw8PAA8PDw8PAA8PDw8PAA8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwIBAQ8ADwAPDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDw8PDwAAAA8CDwIPAA8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwIBAQ8ADwAPDw8PDw8PDw8P7+APD88PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDwEPDw8PAg8PAA8ADwEPDw8PDw8PD+8PDw8BAQEAAQEPzwAPD+8PDwAPAA8ADw8PDw8ADwAPDwAADwAPAA8CDw8PDw8PDw8PDw8PDw8PAg8PAg8CDw8PDw8P7w8PDw/vDwAADwAAAQAADwIPAg8PDwIPDw',
'8CDw8PAg8CDw8PAg8PDwAPAg8CDwIPAA8ADwAPDw8ADw8PDw8BDw8PDw/iDwIPAg8CDwIPAg8CDw8PAg8CDwECAQ/rAAMADw8PDw8PDw8PDw8PDw8PDw8PDwIBBAAJAQ/v7w8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PAgIAAw8BAAQADwAPDw8PAg8PDwAPAQ8PDwAPDw8BDw8PAQ8BDw8PDw8BDwEPDwEPDw8PDw8PDw8ADw8PAQIAD+EP7w8PDw8PAgIBBwECAA8PAQ8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwEPDw',
'8PDw8PDw8PDw8PDwAPDwAPDwEPDw8PDw8PDwAPDw8PDw8PAQ8BDw8PAQ8BDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDwIPDw8ADw8ADw8PDw',
'8PDw8PAA8PDw8PAAAADwEPDw8ADwAPDwAPDw8PDw8PDw8PAA8PDw8PDw8BDwEPDwEPDw8BDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PAg8PDw',
'APDwAPDw8PDw8PDw8ADw8PDw8AAAAPDw8PDwAPAA8PAA8PAQ8PDw8PDw8ADw8PDw8PDw8BDwEPDwEPAQ8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8CDw8PAA8PAA8PDw8PDw8PDwAPDw8PDwAAAA8BDw8PAA8ADw8ADw8PDw8PDw8PDwAPDw8PDw8PAQ8PAQ8BDw8PAQ8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw',
'8PDw8PDw8PDw8PDwIPDw8ADw8ADw8PDw8PDw8PAA8PDw8PAAAAD+8PDw8ADwAPDw8ADwICBQADDw8PDw8PDw8PAQ8BDw8PAAMAAw8CDwAPAg8BDw8PDw8BDwAPDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PDw8PAg',
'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',
'IaQcSQR+F+BKBAMEA0GuTM0DBAMEfJfgSgQDBAMQASA0MEAwQDQwQTZSIDBCMhEgVlBgUGBWUGE2UEAwQlVVVVU/8/wD+Pf49/j3+Pf4+D/z/AP3+Pf49/j3+Pf3P/P8A/j3+Pf49/j3+Pg/8/wD9/j3+Pf49/j3',
'9z/z/AP49/j3+Pf49/j4P/P8A/f49/j3+Pf49/c/8/wA+Pf49/j3+Pf4M/P8APj3+Pf49/j3M/P8A/f49/j3+Pf4+D/z/AP3+Pf49/j3+Pf3P/P8A/j3+Pf49/j3+Pg/8/wD9/j3+Pf49/j39z/z/AP49/j3+Pf4',
'9/j4P/P8A/f49/j3+Pf49/c/8/wD+Pf49/j3+Pf4+D/z/AP3+Pf49/j3+Pf3VVVVVQAAASUmYZoYAAABJSZhmhgAAAElJmGaGAAAASZSYZoZgAABJSZhmhgAAAElJmGaGAAAASUmYZoYAAABJSZhmhgAAAAAAAAA',
'AH9V1f8/R0hHSFB/MC8/wAB/AIBPb8C/QDBHZ7CvQCgAZwBoSG8oJz+IP0AAPwBAP0AAPwD8z8z8QD9AP0A/QD9AP0DPzDzPP0A/QD/w7/Dv8Mz8z8zv8O/w7/Dv8O/w/M/MPO/w7/Dv8O/w8O/PzPzP8O/w7/Dv',
'8O/w7/DM/M/M7/Dv8O/w7/Dv8DzPzPw/QD9AP0A/QD9Az8z8zz9AP0A/QD9AP0A/QAA/AN/HAMjHyMcvADAvMC/4APf49/j4APf49/g3ADg3ODe/AMC/wL/HAMjHyMcvADAvMC/4APf49/j4APf49/g3ADg3ODe/',
'AMC/wL/3MMhVVVVVflJkAgQDGaGYASb8z8wEFBMUExQTFPzPzPwTFBMUExQTFBMUE8/MPM8UExQTFBwbHBsczPzPzBscGxwbHBscGxz8z8w8GxwbHBscGxwaGc/M/M8aGRoZGhkaGRoZGsz8z8wZGhkaGRoZGhka',
'PM/M/BQTFBMUExQTFBPPzPzPFBMUExQTFBMUExTMIZgAExQSZAAAAAAhmAASZAAAAAAh9/9/pZZycWdoaI8oJx+wAI8AkGf/8/wDR7CvIChnaGcgH2hHHyAfwp8/4ACfPwg3MEA3N+8A8DjYAOAw8ADgMGc4MC83',
'ON8A4DenAE9PoABPTwg/OFBHP9gA10CYAJhI3wCYSI9YOEdHWKcAqFdPAJ9QUACfUIdASE83QJgAlz/YAOBHlwDgRxBXSEg3V08AUFinAN9AoADfQG84OD8vONgA1zfvAO8v3wDvLwA3ODAvN6c/z8z8qDjfx5CP',
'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',
].join('')

// Our own cars, driving the native route data. The native fleet
// (world/street/fleet.js) poses every car as a pure function of time on
// proven roads: Sunset's circuits (./routes.js) and Manhattan's grid
// queues. That solver stays — it is the route, signal and spacing
// authority — but its models are hidden and these cars are drawn and
// collided instead (./own-cars-view.js renders what this file poses).
//
// A car that must react is posed at an earlier time on its own route:
// a per-car lag grows while the driver brakes for the player (or a
// queue, or crossing traffic at a junction), holds while they wait,
// and shrinks as they pull away and catch their queue back up. On top
// of the lagged pose a driver may swerve a little sideways (only into
// clear space, indicating) or reverse a short way from a player who
// will not move (only with clear space behind, reverse lights on).
// Nobody leaves their route, nobody spawns: every car is a native car,
// admitted to the detailed pool dispersed and with hysteresis, the
// rest drawn as far silhouettes. Pure arithmetic: no three.js, so the
// conflicts, headway and dispersion are unit-testable headless.
import {nativeReaction,pedObstacle,densityKeep,stepHeldCar,newHeldCar,
  STOP_GAP,STREET_Y} from './react.js'

export {STOP_GAP,STREET_Y}
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))

// Exact envelopes, matching the native colliders type for type so a
// roof, hood and cabin are where the model says they are. hood is the
// lower body's top; cabinW/cabinLen/cabinOff the upper body (zero for
// buses/coaches, one tall body). wheelR/axle place the wheels.
export const OWN_DIMS = {
  sedan:   {w:1.88,h:1.46,len:4.6, hood:.946,cabinW:1.53,cabinLen:2.19,cabinOff:-.283,wheelR:.335,axle:1.42},
  taxi:    {w:1.88,h:1.52,len:4.6, hood:.934,cabinW:1.55,cabinLen:2.12,cabinOff:-.263,wheelR:.335,axle:1.42},
  wagon:   {w:1.88,h:1.64,len:4.6, hood:.981,cabinW:1.52,cabinLen:2.63,cabinOff:-.595,wheelR:.35, axle:1.45},
  van:     {w:2.12,h:2.27,len:5.5, hood:1.046,cabinW:1.805,cabinLen:4.18,cabinOff:-.376,wheelR:.36,axle:1.75},
  truck:   {w:2.2, h:3.04,len:6.55,hood:2.37,cabinW:2.2, cabinLen:4.66,cabinOff:-.875,wheelR:.46,axle:2.04},
  bus:     {w:2.27,h:3.13,len:10.66,hood:3.13,cabinW:0,cabinLen:0,cabinOff:0,wheelR:.48,axle:3.05},
  coach:   {w:2.403,h:3.066,len:10.24,hood:3.066,cabinW:0,cabinLen:0,cabinOff:0,wheelR:.48,axle:2.73},
  brougham:{w:1.943,h:1.627,len:5.12,hood:.972,cabinW:1.602,cabinLen:2.273,cabinOff:-.333,wheelR:.35,axle:1.58}
}
export const dimsOf = type => OWN_DIMS[type] ?? OWN_DIMS.sedan

// Deterministic per-car variety from the native id: the same car keeps
// its body style, paint, driver and plate every time it is admitted.
export const hash01 = (id,salt=0) =>
  (((id+1)*2654435761 ^ (salt+1)*40503)>>>0)%10000/10000
const pick = (list,id,salt) => list[Math.floor(hash01(id,salt)*list.length)%list.length]

// No near-black paints: at dusk they read as silhouettes however
// they are lit, so the darkest colours keep a readable value.
const PAINTS = [0xd8dade,0x9aa0a8,0x454b55,0x262a31,0x7a1f24,0xb3272d,
  0x1d4e89,0x2b6cb0,0x1a5c34,0x2f7d5b,0xc0c6ce,0xe8e6df,0x8a6d3b,
  0xd97706,0x5b3a8e,0x0e7490,0x9d2c4a,0x4b5563,0x2e3c58,0x6b7f59]
const SKIN = [0x5c3a21,0x8d5524,0xa0663a,0xc68642,0xe0ac69,0xf1c27d,0xffdbac]
const SHIRTS = [0x334155,0x7f1d1d,0x14532d,0x1e3a5f,0xe5e7eb,0x111827,
  0xb45309,0x0f766e,0x9d174d,0xf59e0b,0x475569,0x7c2d12]
const HAIR = [0x111111,0x2a1a12,0x3b2314,0x6b4423,0x9a6b3f,0xc9a86a,0xb8b0a4]

// What a native car looks like as one of ours. Body styles vary inside
// the native envelope (a sedan may be a hatch or coupe, a wagon an
// SUV); paint is the native paint unless variety repaints it, taxis
// stay yellow, buses/coaches keep fleet colours. Parked cars have no
// driver and their lights are off.
export function carSpec(car,id,{parked=false}={}) {
  const type = OWN_DIMS[car.type] ? car.type : 'sedan'
  const style = type === 'sedan' || type === 'brougham'
      ? pick(['sedan','sedan','hatch','coupe','sedan'],id,1)
    : type === 'wagon' ? pick(['wagon','suv','suv','wagon'],id,1)
    : type === 'van' ? pick(['van','minivan','van'],id,1)
    : type === 'truck' ? 'boxTruck'
    : type === 'coach' ? 'coach' : type
  let paint = car.paint ?? pick(PAINTS,id,2)
  if (type === 'taxi') paint = pick([0xf7b500,0xffae1a,0xfbc52f],id,2)
  else if (type === 'bus' || type === 'coach')
    paint = pick([0xe8e2d2,0xd8dde2,0x2b6cb0,0x2f7d5b],id,2)
  else if (hash01(id,3) < .45) paint = pick(PAINTS,id,2)
  return {
    type,style,paint,parked,dims:dimsOf(type),
    driver:parked ? null : {
      skin:pick(SKIN,id,4),shirt:pick(SHIRTS,id,5),hair:pick(HAIR,id,6),
      passenger:hash01(id,7) < .34,
      passengerSkin:pick(SKIN,id,8),passengerShirt:pick(SHIRTS,id,9)
    },
    plate:Math.floor(hash01(id,10)*16),
    wheelStyle:Math.floor(hash01(id,11)*3),
    spoiler:style === 'coupe' || (style === 'sedan' && hash01(id,12) < .08),
    roofRails:style === 'suv' || style === 'wagon',
    taxiSign:type === 'taxi',
    parkedWheelTurn:parked ? (hash01(id,13)-.5)*.7 : 0
  }
}

// Bumper gap a driver keeps behind the car ahead at a speed: a stop
// gap at rest, opening with pace so queues flow without tailgating.
export const headwayGap = speed => 1.7+Math.max(0,speed)*.55

// Swerve target (metres to the car's right) for a player in the lane
// but off to one side: shift away from them, early and gently, only
// while there is room to do it and the side is clear. A centred player
// is stopped for, never swerved round. `across` is nativeReaction's:
// positive means the player is on the car's left.
export function swerveTarget({gap,across,speed,clearLeft=true,clearRight=true}) {
  if (speed < 2.5 || gap < 9 || gap > 36) return 0
  const side = Math.abs(across)
  if (side < .35 || side > 1.8) return 0
  const away = across > 0 ? 1 : -1 // player left -> move right
  if (away > 0 ? !clearRight : !clearLeft) return 0
  return away*.85
}

// Intersection yield: two cars whose paths cross ahead. Whoever is
// already in, or plainly closer to, the conflict zone goes first; the
// other stops short of it. Same-direction traffic is the leader rule's
// business, not this one's. Returns {gap} (bumper distance to the
// zone) when `a` must yield to `b`, else null.
export function conflictYield(a,b) {
  const dot = a.dx*b.dx+a.dz*b.dz
  if (dot > .82) return null // same way: queueing, not crossing
  const den = a.dx*b.dz-a.dz*b.dx
  if (Math.abs(den) < .18) return null // near-parallel paths
  const rx = b.x-a.x, rz = b.z-a.z
  const ta = (rx*b.dz-rz*b.dx)/den  // along a to the crossing point
  const tb = (rx*a.dz-rz*a.dx)/den  // along b to the crossing point
  const gapA = ta-a.len/2-b.wid/2, gapB = tb-b.len/2-a.wid/2
  if (gapA < -a.len || gapA > 42) return null // past it, or too far to matter
  if (tb < -b.len/2-a.wid/2) return null // b has cleared the zone
  const bInside = Math.abs(tb) < b.len/2+a.wid/2
  if (bInside) return {gap:Math.max(0,gapA)}
  if (gapB < -1) return null
  // Closer car proceeds; id breaks exact ties so both do not creep.
  if (gapB < gapA-1.5 || (Math.abs(gapB-gapA) <= 1.5 && (b.id??0) < (a.id??0)))
    return {gap:Math.max(0,gapA)}
  return null
}

// Detailed-pool admission, dispersed: nearest first (cars already
// detailed get a distance credit, so the pool does not churn), but
// beyond the near field no two detailed cars crowd within `spacing` —
// a signal queue thins to every other car instead of a solid cluster,
// while cars close to the player are all admitted so the queue behind
// a stopped car is really there. Candidates: [{id,x,z,dist}].
export function selectDetailed(candidates,cap,{near=58,spacing=6.8,keep=new Set()}={}) {
  const sorted = [...candidates].sort((a,b) =>
    (a.dist-(keep.has(a.id)?26:0))-(b.dist-(keep.has(b.id)?26:0)))
  const out = []
  for (const c of sorted) {
    if (out.length >= cap) break
    if (c.dist >= near && !keep.has(c.id)) {
      let crowded = false
      for (const o of out) {
        const dx = o.x-c.x, dz = o.z-c.z
        if (dx*dx+dz*dz < spacing*spacing) { crowded = true; break }
      }
      if (crowded) continue
    }
    out.push(c)
  }
  return out
}

// Parked cars by 48 m cells, for admission near the camera without
// scanning a hundred thousand kerbside cars a frame.
export function buildParkedIndex(parked) {
  const cells = new Map(), CELL = 48
  parked.forEach((car,i) => {
    const key = Math.floor(car.x/CELL)+','+Math.floor(car.z/CELL)
    let list = cells.get(key)
    if (!list) cells.set(key,list = [])
    list.push(i)
  })
  return {parked,cells,CELL}
}
export function parkedNear(index,x,z,radius) {
  const {parked,cells,CELL} = index, out = []
  for (let i = Math.floor((x-radius)/CELL);i <= Math.floor((x+radius)/CELL);i++)
    for (let j = Math.floor((z-radius)/CELL);j <= Math.floor((z+radius)/CELL);j++) {
      const list = cells.get(i+','+j)
      if (list) for (const k of list) {
        const c = parked[k], dist = Math.hypot(c.x-x,c.z-z)
        if (dist < radius) out.push({id:k,car:c,x:c.x,z:c.z,dist})
      }
    }
  return out
}

const newOwnState = speed => ({...newHeldCar(speed),
  lateral:0,lateralVel:0,reverse:0,reversing:false,reverseLight:false,
  stoppedFor:0,hazards:false,indicator:0,steer:0,wheel:0,yawRate:0,
  prevDx:0,prevDz:1,laggedSpeed:speed,seen:-9})

// One dynamics step beyond the held-car lag: lateral swerve spring,
// reversing away from an immovable player, hazards/indicators, wheel
// roll. env carries the obstacle the lag solver brakes for plus the
// driver's intentions this step. Pure given the state.
export function stepOwnCar(state,env,dt) {
  const {nativeSpeed=0,laggedSpeed,obstacleGap=Infinity,obstacleSpeed=0,
    stopGap,speedCap=Infinity,swerve=0,playerInFront=false,
    clearBehind=Infinity,turnSignal=0,wheelR=.335} = env
  stepHeldCar(state,{dt,nativeSpeed,laggedSpeed,obstacleGap,obstacleSpeed,
    speedCap,stopGap})
  // Swerve: a damped spring, rate-limited so the car shifts, not jumps,
  // and only at pace — a stopped car stays centred in its lane.
  const target = state.speed > 1.2 ? swerve : 0
  const wantVel = clamp((target-state.lateral)*1.6,-.62,.62)
  state.lateralVel += clamp(wantVel-state.lateralVel,-1.8*dt,1.8*dt)
  state.lateral = clamp(state.lateral+state.lateralVel*dt,-.95,.95)
  // A player who will not move: honk, hazards, then reverse a short
  // way if — and only if — the space behind is clear. Pulling forward
  // again once they leave is the lag solver's catch-up.
  if (playerInFront && state.speed < .06) state.stoppedFor += dt
  else state.stoppedFor = Math.max(0,state.stoppedFor-dt*2)
  state.hazards = state.stoppedFor > 2.6
  state.reversing = state.stoppedFor > 4.2 && state.reverse < 1.8 &&
    clearBehind > state.reverse+3.4
  if (state.reversing) state.reverse = Math.min(1.8,state.reverse+.45*dt)
  else if (!playerInFront && state.reverse > 0)
    state.reverse = Math.max(0,state.reverse-.9*dt)
  state.reverseLight = state.reversing ||
    (state.stoppedFor > 4.2 && state.reverse > .05)
  // Indicators: the swerve side while shifting, the turn side at a
  // junction, hazards override both (the view blinks them).
  state.indicator = Math.abs(state.lateralVel) > .12
    ? Math.sign(state.lateralVel) : turnSignal
  state.wheel += (state.speed-(state.reversing?.45:0))/wheelR*dt
  return state
}

// The simulation: native poses in, our poses out. `shared` is the
// expansion wiring {player:{x,y,z,vy}|null,density,honk} read live;
// with no player (races, menus) cars run exactly on native timing.
export function createOwnSim({cars,positions,shared,detailedCap=64,
    farCap=640,simCap=190}) {
  const n = cars.length
  const out = new Float32Array(n*4), speed = new Float32Array(n)
  const motion = new Float32Array(n*2), active = []
  const scratchOut = new Float32Array(n*4)
  const scratchSpeed = new Float32Array(n), scratchActive = []
  const near = positions.narrow?.()
  const states = new Map()       // id -> own state (simulated cars)
  let detailed = new Set(), far = [], candidates = []
  // Pooled per-frame scratch (update runs every frame; fresh Maps,
  // Sets and pose objects over hundreds of cars were GC pressure).
  const poses = new Map(), poseCells = new Map(), simIds = []
  const simSet = new Set(), heldList = []
  let lastTime = null, honkCd = 0, centre = {x:0,z:0}
  let playerPrev = null, playerVel = {x:0,z:0}
  let allBodies = null, allScale = null
  let selectAt = -9, selectCentre = {x:1e9,z:1e9}
  // Collider bodies, made once per car and kept, numbered as the native
  // fleet numbers them: hood as its car, cabins after every hood.
  const hoods = new Array(n), tops = new Array(n), topId = new Int32Array(n)
  let numbered = n
  for (let i = 0;i < n;i++) topId[i] = dimsOf(cars[i].type).cabinLen ? numbered++ : -1
  const body = (id,y,w,h,d) => ({id,x:0,y:STREET_Y+y,z:0,w,h,d,vx:0,vz:0,
    omega:0,camera:true,player:true,roof:true,grip:false,r:0,yaw:0,tag:'car'})
  function hoodOf(i) {
    const d = dimsOf(cars[i].type)
    return hoods[i] ??= body(i,d.hood/2,d.w,d.hood,d.len)
  }
  function topOf(i) {
    const d = dimsOf(cars[i].type)
    return tops[i] ??= body(topId[i],(d.h+d.hood)/2,d.cabinW,d.h-d.hood,d.cabinLen)
  }

  // Rendered pose from the last sample (held cars already re-posed at
  // their lag in `out`) plus the sideways/reverse offsets.
  function poseOf(id) {
    const s = states.get(id)
    const x = out[4*id], z = out[4*id+1], dx = out[4*id+2], dz = out[4*id+3]
    if (!s || (!s.lateral && !s.reverse)) return {x,z,dx,dz}
    // Right vector is (dz,-dx); reverse is back along the heading.
    return {x:x+dz*s.lateral-dx*s.reverse,z:z-dx*s.lateral-dz*s.reverse,dx,dz}
  }
  const speedOf = id => states.get(id)?.speed ?? speed[id]

  // Pose held cars at (time - lag) on their own route, grouped by
  // quantised lag so a queue costs a handful of narrowed samples.
  function applyHeld(time) {
    const player = shared.player ?? centre
    const held = [...states.keys()].filter(id => states.get(id).lag > .02)
    if (!held.length) return
    const groups = new Map()
    for (const id of held) {
      const key = Math.round(states.get(id).lag*20)/20
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(id)
    }
    for (const [lag,ids] of groups) {
      positions(scratchOut,time-lag,null,scratchSpeed,null,
        player,165,scratchActive,near)
      const sampled = new Set(scratchActive)
      for (const id of ids) {
        if (!sampled.has(id)) continue
        const s = states.get(id)
        // Residual correction for the quantised lag: without it a car
        // stopped for the player creeps forward at native speed then
        // snaps back every 0.05 s bucket — the back-and-forth glitch.
        const back = (s.lag-lag)*scratchSpeed[id]
        out[4*id] = scratchOut[4*id]-scratchOut[4*id+2]*back
        out[4*id+1] = scratchOut[4*id+1]-scratchOut[4*id+3]*back
        out[4*id+2] = scratchOut[4*id+2]; out[4*id+3] = scratchOut[4*id+3]
        s.laggedSpeed = scratchSpeed[id]; s.seen = time
      }
    }
  }

  function update(time,around) {
    if (time === lastTime && candidates.length &&
        (!around || Math.hypot(around.x-centre.x,around.z-centre.z) < 40))
      return
    if (lastTime !== null && time < lastTime-1) states.clear()
    if (around && Number.isFinite(around.x+around.z)) centre = around
    const scale = shared.density ?? 1
    const dt = lastTime === null ? 0 : clamp(time-lastTime,0,.1)
    if (time > (lastTime ?? -Infinity)) lastTime = time
    honkCd = Math.max(0,honkCd-dt)
    positions(out,time,null,speed,motion,centre,352,active,near)
    // Candidate records are pooled: this runs every frame over
    // hundreds of cars and fresh objects were pure GC pressure.
    let candCount = 0
    active.forEach((id,order) => {
      if (!densityKeep(id,scale)) return
      const x = out[4*id], z = out[4*id+1]
      const dx = x-centre.x, dz = z-centre.z
      const c = candidates[candCount] ??= {id:0,x:0,z:0,order:0,dist:0}
      c.id = id; c.x = x; c.z = z; c.order = order
      c.dist = Math.sqrt(dx*dx+dz*dz)
      candCount++
    })
    candidates.length = candCount
    candidates.sort((a,b) => a.dist-b.dist)
    const reselect = time-selectAt > 1/30 ||
      Math.hypot(centre.x-selectCentre.x,centre.z-selectCentre.z) > 25
    if (reselect) {
    selectAt = time; selectCentre = {x:centre.x,z:centre.z}
    detailed = new Set(selectDetailed(
      candidates.filter(c => c.dist < 150),detailedCap,{keep:detailed})
      .map(c => c.id))
    // Far silhouettes: everyone else in range, thinned where queues
    // would read as one solid block, nearest kept.
    // Far entries are their own pooled {id} records: candidate
    // records are reused next frame, so far must not alias them.
    let farCount = 0
    const farCells = new Map()
    for (const c of candidates) {
      if (farCount >= farCap || detailed.has(c.id)) continue
      if (c.dist > 125) {
        let crowded = false
        const ci = Math.floor(c.x/4.4), cj = Math.floor(c.z/4.4)
        for (let i = ci-1;i <= ci+1 && !crowded;i++)
          for (let j = cj-1;j <= cj+1 && !crowded;j++) {
            const list = farCells.get((i+2048)*4096+j+2048)
            if (list) for (const o of list) {
              const dx = o.x-c.x, dz = o.z-c.z
              if (dx*dx+dz*dz < 4.4*4.4) { crowded = true; break }
            }
          }
        if (crowded) continue
        const key = (ci+2048)*4096+cj+2048
        let list = farCells.get(key)
        if (!list) farCells.set(key,list = [])
        list.push(c)
      }
      const entry = far[farCount] ??= {id:0}
      entry.id = c.id; farCount++
    }
    far.length = farCount
    }
    const player = shared.player
    if (!player || scale <= 0) {
      if (!player) { states.clear(); playerPrev = null }
      return
    }
    if (dt <= 0) { applyHeld(time); return }
    if (player.y-STREET_Y > 42 && !states.size) { playerPrev = null; return }
    if (playerPrev) {
      playerVel = {x:clamp((player.x-playerPrev.x)/dt,-30,30),
        z:clamp((player.z-playerPrev.z)/dt,-30,30)}
    }
    playerPrev = {x:player.x,y:player.y,z:player.z}
    const playerHeight = player.y-STREET_Y
    // Simulate the nearest cars to the player (detailed or not), so a
    // queue never drives through a held leader just out of detail.
    // The radius must reach a car still far enough behind a held
    // queue to stop for it: at 125 m a car at pace entered the sim
    // already inside its braking distance and drove into the queue.
    simIds.length = 0
    for (const c of candidates) {
      if (c.dist > 165 || simIds.length >= simCap) break
      const dx = c.x-player.x, dz = c.z-player.z
      if (dx*dx+dz*dz < 165*165) simIds.push(c.id)
    }
    simSet.clear()
    for (const id of simIds) simSet.add(id)
    for (const id of states.keys())
      if (!simSet.has(id)) {
        const dx = out[4*id]-player.x, dz = out[4*id+1]-player.z
        if (dx*dx+dz*dz > 170*170) states.delete(id)
      }
    // Rendered poses before this step, for obstacle tests. Held cars
    // still carry last step's lagged pose in `out` only until the
    // native sample above overwrote it, so use their stored pose.
    for (const list of poseCells.values()) list.length = 0
    for (const c of candidates) {
      if (c.dist > 175 && !states.has(c.id)) continue
      const s = states.get(c.id)
      let pose = poses.get(c.id)
      if (!pose) poses.set(c.id,pose = {x:0,z:0,dx:0,dz:1})
      if (s && s.seen > 0 && (s.lag > .02 || s.hold > .05)) {
        pose.x = s.x; pose.z = s.z; pose.dx = s.dx; pose.dz = s.dz
      } else {
        const p = poseOf(c.id)
        pose.x = p.x; pose.z = p.z; pose.dx = p.dx; pose.dz = p.dz
      }
      const key = (Math.floor(pose.x/28)+2048)*4096+Math.floor(pose.z/28)+2048
      let list = poseCells.get(key)
      if (!list) poseCells.set(key,list = [])
      list.push(c.id)
    }
    heldList.length = 0
    for (const held of states.values()) heldList.push(held)
    const steps = dt > 1/34 ? 2 : 1, sub = dt/steps
    for (let k = 0;k < steps;k++) {
      heldList.length = 0
      for (const held of states.values()) heldList.push(held)
      for (const id of simIds) {
        const pose = poses.get(id) ?? poseOf(id)
        const distP = Math.hypot(pose.x-player.x,pose.z-player.z)
        let s = states.get(id)
        // Far, unheld, and no held car near enough to queue behind or
        // yield to: native timing already keeps this car safe.
        if (!s && distP > 68) {
          let heldNear = false
          for (const held of heldList) {
            const hx = held.x-pose.x, hz = held.z-pose.z
            if (hx*hx+hz*hz < 2500) { heldNear = true; break }
          }
          if (!heldNear) continue
        }
        const dims = dimsOf(cars[id].type)
        const relX = player.x-pose.x, relZ = player.z-pose.z
        const gap = relX*pose.dx+relZ*pose.dz-dims.len/2
        const across = relX*-pose.dz+relZ*pose.dx
        const nativeSpeed = speed[id]
        const react = nativeReaction({gap,across,
          speed:s ? s.speed : nativeSpeed,playerHeight,
          wid:dims.w,len:dims.len,wasInLane:!!s?.inLane,
          playerVy:player.vy||0})
        if (s) s.inLane = react.inLane
        let obstacleGap = react.obstacleGap, obstacleSpeed = 0
        let stopGap = STOP_GAP, clearBehind = Infinity
        let clearLeft = true, clearRight = true
        // A player crossing into the lane is braked for where they
        // will be in a third of a second, not only where they are.
        if (playerHeight < 1.1 && Math.hypot(playerVel.x,playerVel.z) > 1.6) {
          const px = player.x+playerVel.x*.34-pose.x
          const pz = player.z+playerVel.z*.34-pose.z
          const pGap = px*pose.dx+pz*pose.dz-dims.len/2
          const pAcross = px*-pose.dz+pz*pose.dx
          if (Math.abs(pAcross) < dims.w/2+.85 && pGap > -1 && pGap < obstacleGap)
            obstacleGap = Math.max(0,pGap)
        }
        // Yield to pedestrians on the zebra: the expansion publishes
        // who is in the road (shared.crossers, usually empty), and a
        // driver brakes to a stop short of them like for the player,
        // minus the honking. Followers queue behind via the leader
        // rule once this car is held.
        const pedGap = pedObstacle({x:pose.x,z:pose.z,dx:pose.dx,
          dz:pose.dz,len:dims.len,wid:dims.w,
          speed:s ? s.speed : nativeSpeed},shared.crossers)
        if (pedGap < obstacleGap) {
          obstacleGap = pedGap; obstacleSpeed = 0; stopGap = 2.4
        }
        const me = {id,x:pose.x,z:pose.z,dx:pose.dx,dz:pose.dz,
          len:dims.len,wid:dims.w,speed:s ? s.speed : nativeSpeed}
        const cellI = Math.floor(pose.x/28), cellJ = Math.floor(pose.z/28)
        for (let ci = cellI-2;ci <= cellI+2;ci++)
        for (let cj = cellJ-2;cj <= cellJ+2;cj++)
        for (const otherId of poseCells.get((ci+2048)*4096+cj+2048) ?? []) {
          if (otherId === id) continue
          const op = poses.get(otherId)
          const rx = op.x-pose.x, rz = op.z-pose.z
          if (rx*rx+rz*rz > 55*55) continue
          const od = dimsOf(cars[otherId].type)
          const ahead = rx*pose.dx+rz*pose.dz
          const side = rx*-pose.dz+rz*pose.dx // + = other on our left
          const dot = pose.dx*op.dx+pose.dz*op.dz
          // The leader's rendered pace, not its state speed: a held
          // car whose lagged pose still waits at a stop bar is not
          // moving, however fast its catch-up speed reads, and a
          // follower allowed that speed drives into it.
          const os = states.get(otherId)
          const oSpeed = os
            ? Math.min(os.speed,(os.laggedSpeed ?? os.speed)*1.45)
            : speedOf(otherId)
          if (dot > .72 && Math.abs(side) < 1.7) {
            const leaderGap = ahead-(dims.len+od.len)/2
            // A held leader is braked for, and so is any leader of a
            // held follower: native spacing is safe only while both
            // keep native timing, and a follower catching its queue
            // back up otherwise overshoots into the car ahead.
            // Re-spacing unheld queues would fight the route solver.
            if (leaderGap > -6 && leaderGap < 44 && leaderGap < obstacleGap &&
                (states.has(otherId) || s)) {
              obstacleGap = Math.max(0,leaderGap)
              obstacleSpeed = oSpeed
              stopGap = headwayGap(oSpeed)
            }
            if (ahead < 0)
              clearBehind = Math.min(clearBehind,
                Math.max(0,-ahead-(dims.len+od.len)/2))
          }
          // Side clearance for a swerve: nobody alongside within a
          // lane's width on that side.
          if (Math.abs(ahead) < (dims.len+od.len)/2+1.2) {
            if (side > .4 && side < 3.1) clearLeft = false
            if (side < -.4 && side > -3.1) clearRight = false
          }
          // Junction yield, but only once somebody is off native
          // timing: native signal phases already separate unheld
          // traffic, and yielding to all of it would gridlock.
          if ((s && (s.lag > .04 || s.hold > .1)) || states.has(otherId)) {
            const y = conflictYield(me,{id:otherId,x:op.x,z:op.z,
              dx:op.dx,dz:op.dz,len:od.len,wid:od.w,speed:oSpeed})
            if (y && y.gap < obstacleGap) {
              obstacleGap = y.gap; obstacleSpeed = 0; stopGap = 1.4
            }
          }
        }
        // New states only near the player, except a queue forming
        // behind a held leader, which may stretch further back.
        if (!s && distP > 68 && !(distP < 165 && obstacleGap < 44)) continue
        const engaged = obstacleGap < 52 || react.speedCap < Infinity ||
          (s && (s.hold > .05 || s.lag > .02 || s.lateral || s.reverse))
        if (!engaged) { if (s) states.delete(id); continue }
        if (!s) {
          s = newOwnState(nativeSpeed)
          s.x = pose.x; s.z = pose.z; s.dx = pose.dx; s.dz = pose.dz
          s.prevDx = pose.dx; s.prevDz = pose.dz
          states.set(id,s)
        }
        s.honkCd = Math.max(0,s.honkCd-sub)
        const turnSignal = motion[2*id+1] ? Math.sign(motion[2*id+1])
          : Math.abs(s.yawRate) > .22 && me.speed > 1.5
            ? -Math.sign(s.yawRate) : 0 // +1 = right indicator
        stepOwnCar(s,{nativeSpeed,laggedSpeed:s.laggedSpeed,
          obstacleGap,obstacleSpeed,stopGap,speedCap:react.speedCap,
          swerve:swerveTarget({gap,across,speed:me.speed,clearLeft,clearRight}),
          // Only the car actually stopped by the player reverses for
          // them; a queued follower has a leader as its obstacle.
          playerInFront:react.inLane && gap < 11 && obstacleGap >= gap-.01,
          clearBehind,turnSignal,wheelR:dims.wheelR},sub)
        if (react.honk && s.honkCd <= 0 && honkCd <= 0) {
          shared.honk?.(); s.honkCd = 4.5; honkCd = 1.8
        }
        if (s.lag < .03 && s.hold < .08 && !s.lateral && !s.reverse &&
            obstacleGap >= 52 && react.speedCap === Infinity)
          states.delete(id)
      }
    }
    applyHeld(time)
    // Heading rate and steer from the rendered heading's change.
    for (const [id,s] of states) {
      const p = poseOf(id)
      const cross = s.prevDx*p.dz-s.prevDz*p.dx
      const dot = s.prevDx*p.dx+s.prevDz*p.dz
      if (dt > 0) s.yawRate = clamp(Math.atan2(cross,dot)/dt,-1.6,1.6)
      s.prevDx = p.dx; s.prevDz = p.dz
      s.x = p.x; s.z = p.z; s.dx = p.dx; s.dz = p.dz
      const dims = dimsOf(cars[id].type)
      const wantSteer = clamp(Math.atan2(dims.axle*2*s.yawRate,
        Math.max(2.2,s.speed)),-.58,.58)
      s.steer += clamp(wantSteer-s.steer,-2.4*dt,2.4*dt)
    }
  }

  // Colliders for physics: hood + cabin per car near `p` (every car
  // when p is null), exact to the model, velocity and turn included so
  // a roof rider is carried and crawled with, not left behind.
  function movers(time,p,radius=100) {
    update(time,p && Number.isFinite(p.x+p.z) ? p : centre)
    const scale = shared.density ?? 1
    const list = []
    const emit = id => {
      if (!densityKeep(id,scale)) return
      const pose = poseOf(id), dims = dimsOf(cars[id].type)
      const s = states.get(id), v = speedOf(id)
      const box = hoodOf(id)
      const onX = pose.dz === 0, turning = !onX && pose.dx !== 0
      const offset = s && (s.lateral || s.reverse)
      box.x = pose.x; box.z = pose.z
      if (offset || turning) {
        box.w = dims.w; box.d = dims.len; box.yaw = Math.atan2(pose.dx,pose.dz)
      } else {
        box.w = onX ? dims.len : dims.w; box.d = onX ? dims.w : dims.len
        box.yaw = 0
      }
      const latVel = s ? s.lateralVel : 0, revVel = s?.reversing ? .45 : 0
      box.vx = v*pose.dx+latVel*pose.dz-revVel*pose.dx
      box.vz = v*pose.dz-latVel*pose.dx-revVel*pose.dz
      box.omega = turning || offset
        ? (s ? s.yawRate : v*(cars[id].curve ?? 0)) : 0
      list.push(box)
      if (topId[id] < 0) return
      const cab = topOf(id), off = dims.cabinOff
      cab.x = pose.x+pose.dx*off; cab.z = pose.z+pose.dz*off
      if (offset || turning) {
        cab.w = dims.cabinW; cab.d = dims.cabinLen; cab.yaw = box.yaw
      } else {
        cab.w = onX ? dims.cabinLen : dims.cabinW
        cab.d = onX ? dims.cabinW : dims.cabinLen; cab.yaw = 0
      }
      cab.omega = box.omega
      const drift = box.omega*off
      cab.vx = box.vx+drift*pose.dz; cab.vz = box.vz-drift*pose.dx
      list.push(cab)
    }
    if (!p || !Number.isFinite(p.x+p.z)) {
      // The whole map, hoods then cabins in id order, sampled into
      // scratch so the live poses survive; held cars at their lag.
      positions(scratchOut,time,null,scratchSpeed,null)
      for (const [id,st] of states) {
        if (st.lag <= .02) continue
        positions(scratchOut,time-st.lag,null,null,null,
          {x:st.x,z:st.z},4,scratchActive,near)
      }
      const liveOut = out.slice(), liveSpeed = speed.slice()
      out.set(scratchOut); speed.set(scratchSpeed)
      for (let i = 0;i < n;i++) emit(i)
      out.set(liveOut); speed.set(liveSpeed)
      if (!allBodies || allScale !== scale) {
        allBodies = []; allScale = scale
        for (let i = 0;i < n;i++) if (densityKeep(i,scale)) allBodies.push(hoodOf(i))
        for (let i = 0;i < n;i++)
          if (topId[i] >= 0 && densityKeep(i,scale)) allBodies.push(topOf(i))
      }
      return allBodies
    }
    const emitted = new Set()
    // Bodies in the native fleet's own order, as physics expects.
    for (const c of [...candidates].sort((a,b) => a.order-b.order))
      if (Math.hypot(c.x-p.x,c.z-p.z) < radius+8) {
        emit(c.id); emitted.add(c.id)
      }
    // Held cars whose native pose has left the sample but whose
    // rendered pose is still beside the player.
    for (const [id,s] of states)
      if (!emitted.has(id) && Math.hypot(s.x-p.x,s.z-p.z) < radius+8)
        emit(id)
    return list
  }

  return {update,movers,states,poseOf,speedOf,
    get detailed(){ return detailed },get far(){ return far },
    get candidates(){ return candidates },
    nativeMotion:id => motion[2*id],nativeSpeed:id => speed[id]}
}

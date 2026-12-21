import * as T from 'three'
import {densityScale} from './settings.js'

// Interactive street life layered over the cities' ambient crowds/traffic:
// pedestrians who walk, cross, flinch, gather and take photos, and
// vehicles (car/taxi/police/bus) that follow lanes, stop at lights, brake
// and honk for the player, and can be landed on / ridden (dynamic
// colliders, tag 'car' so health applies). Density settings scale counts.
//
// Ground truth for BOTH cities (Manhattan and Sunset City): the street
// surface is y = -19.2 (game/motion/body.js STREET, world/street/map.js
// asphalt, island/build.js STREET) and pavements sit 15 cm above it
// (walkY / WALK = -19.05). The first version of this file placed agents
// at y = 0 on an invented 6 m grid, so everyone spawned ~19 m in the air
// and often inside blocks, and every player-height check was measured
// from the wrong datum. Lanes are now searched for and validated against
// the real colliders: a pedestrian lane must run along pavement slabs, a
// vehicle lane along clear asphalt between pavements/buildings, in
// whichever city is loaded. No lane found => the agent stays hidden and
// retries, rather than spawning in the air or inside a building.
export const STREET_Y = -19.2
export const ROAD_Y = STREET_Y
export const SIDEWALK_Y = -19.05
export const heightAboveStreet = y => y-STREET_Y

export const lifeCounts = (settings,low=false) => ({
  people:Math.round((low?18:38)*densityScale(settings.people)),
  traffic:Math.round((low?8:15)*densityScale(settings.traffic))
})
export function brakeTarget({gap,speed,red}) {
  if (red) return 0
  if (gap < 9) return 0
  if (gap < 24) return Math.min(speed,Math.max(0,(gap-9)*.55))
  return speed
}
export const shouldHonk = (gap,closing,cooldown) => gap < 20 && closing > 2 && cooldown <= 0

// Where a lane puts an agent: axis 'x' runs along x at z = coord, axis
// 'z' runs along z at x = coord. `offset` is a lateral shift (car swerve,
// pedestrian sidestep) across the lane. Height is the road or pavement
// surface, never 0.
export function lanePosition(lane) {
  const off = lane.offset || 0
  return lane.axis === 'x'
    ? {x:lane.along, y:lane.sidewalk?SIDEWALK_Y:ROAD_Y, z:lane.coord+off}
    : {x:lane.coord+off, y:lane.sidewalk?SIDEWALK_Y:ROAD_Y, z:lane.along}
}
export const laneYaw = lane => lane.axis === 'x'
  ? (lane.dir>0?Math.PI/2:-Math.PI/2)
  : (lane.dir>0?0:Math.PI)

// Classify a collider for street-level placement. Pavement is either
// tagged 'sidewalk' (Sunset City, Manhattan's granite walks) or an
// untagged thin slab whose top sits just above the asphalt (Manhattan's
// streamed kerb lids at STREET+.11). A blocker rises from street level
// (building, column, wall); overhead decks/rails and low props are not.
export function classifyGroundShape(s) {
  if (!s || s.dynamic || s.player === false) return null
  const top = s.maxY-STREET_Y
  if (top > .02 && top < .5 && s.minY < STREET_Y+.12 &&
      (s.tag === 'sidewalk' || (s.w||0)*(s.d||0) > 6)) return 'sidewalk'
  if (top > 2.2 && s.minY < STREET_Y+2.2) return 'blocker'
  return null
}

// Judge a sampled corridor. samples: [{blocked, sidewalk, street}]
// where `street` means pavement/building evidence within ~10 m across,
// so a lane over water or open ground does not pass as a road. The
// middle of the corridor (around the spawn point) must be fully clear;
// a couple of blocked far samples are tolerated where a street bends.
export function corridorVerdict(samples,sidewalk) {
  if (!samples.length) return false
  const mid = Math.floor(samples.length/2)
  let blocked = 0, paved = 0, street = 0
  for (let i=0;i<samples.length;i++) {
    const s = samples[i]
    if (s.blocked) { blocked++; if (Math.abs(i-mid) <= 3) return false }
    if (s.sidewalk) paved++
    if (s.street) street++
  }
  if (blocked > 2) return false
  const pavedShare = paved/samples.length
  if (sidewalk) return pavedShare >= .55
  return pavedShare <= .3 && street/samples.length >= .4
}

// What a pedestrian does about the player this frame. Heights are metres
// above the street. Pure so the triggers are unit-testable.
export function pedReaction({dist,playerHeight,mode,landed=false,personality=0}) {
  if (dist < 5.5 && playerHeight < 4 && (landed || mode === 'land' || mode === 'ground' || mode === 'air'))
    return 'dodge'
  if (landed && dist < 26 && playerHeight < 10)
    return personality > .45 ? 'gather' : 'cheer'
  if (mode === 'swing' && dist < 38 && playerHeight > 7 && playerHeight < 42)
    return personality > .72 ? 'wave' : personality > .4 ? 'photo' : 'look'
  if (dist < 20 && playerHeight < 16) return 'look'
  return 'walk'
}

// What a vehicle does about the player ahead of it. Pure; step() applies
// the braking/honking/swerving.
export function carReaction({gap,across,speed,playerHeight,red=false,wid=1.95}) {
  // In the lane means within the car's width plus a margin: a player on
  // the pavement beside an edge lane must not stop traffic forever.
  const inLane = Math.abs(across) < wid/2+1 && playerHeight < 3.4
  const effGap = inLane && gap > 0 ? gap : Infinity
  return {
    gap:effGap,
    target:brakeTarget({gap:effGap,speed,red}),
    honk:effGap < 20 && speed > 2,
    swerve:Math.abs(across) < 3.4 && gap > 5 && gap < 28 &&
      speed > 6 && playerHeight < 3.4 ? (across >= 0?-1:1) : 0
  }
}

// Is the player standing/landing on this vehicle's roof?
export function roofContact(player,veh) {
  const h = heightAboveStreet(player.y)
  if (h < veh.height-.45 || h > veh.height+1.3) return false
  const dx = Math.abs(player.x-veh.x), dz = Math.abs(player.z-veh.z)
  return veh.axis === 'x'
    ? dx < veh.len/2+.3 && dz < veh.wid/2+.3
    : dx < veh.wid/2+.3 && dz < veh.len/2+.3
}

// ---- Traffic flow -----------------------------------------------------
// Car-following, not platooning: every driver has their own cruise speed,
// headway, reaction time and accel/brake limits (by vehicle type), follows
// the vehicle ahead at a speed-dependent gap, queues at lights with a
// stopped gap, and pulls away after a reaction delay so a queue discharges
// one car at a time. All pure so the behaviour is unit-testable; step()
// only wires these to lanes, lights and the player.
export const MAX_PER_LANE = 4 // per validated road+direction; forces spread
export const SPAWN_OFFSETS = [0,-30,30,-60,60,-90,90,-120,120,-150,150,
  -180,180,-15,15,-45,45,-75,75,-105,105,-135,135,-165,165]
const lerp = (a,b,t) => a+(b-a)*Math.min(1,Math.max(0,t))

// u picks where in the type's cruise band this driver sits, v how assertive
// they are (shorter headway/reaction, brisker accel). Buses are slower and
// gentler, taxis/police brisker; no two drivers share a cruise speed, so
// free traffic does not move as one platoon.
export function vehicleProfile(kind,u=.5,v=.5) {
  const band = {
    car:   {cruise:[8.5,13.5],accel:[2.1,3.1],brake:[2.4,3.4],emerg:[5.5,7],
            headway:[1.55,1.1],minGap:[3.1,2.2],reaction:[.65,.3],jerk:[4,6.5]},
    taxi:  {cruise:[9,14],accel:[2.4,3.4],brake:[2.6,3.6],emerg:[5.8,7.2],
            headway:[1.35,.95],minGap:[2.9,2.1],reaction:[.55,.25],jerk:[4.5,7]},
    police:{cruise:[10,15],accel:[2.8,3.8],brake:[2.8,3.8],emerg:[6,7.5],
            headway:[1.4,1],minGap:[3,2.2],reaction:[.5,.25],jerk:[5,7.5]},
    bus:   {cruise:[7,10],accel:[1.15,1.75],brake:[1.9,2.6],emerg:[4.2,5.2],
            headway:[1.9,1.4],minGap:[4,3],reaction:[.7,.4],jerk:[2.6,4]}
  }[kind] || {}
  const pick2 = (pair,t) => pair?lerp(pair[0],pair[1],t):undefined
  return {kind,cruise:pick2(band.cruise,u)??11,
    maxAccel:pick2(band.accel,v)??2.6,comfortBrake:pick2(band.brake,v)??3,
    emergencyBrake:pick2(band.emerg,v)??6.2,headway:pick2(band.headway,v)??1.35,
    minGap:pick2(band.minGap,v)??2.6,reaction:pick2(band.reaction,v)??.45,
    jerk:pick2(band.jerk,v)??5}
}

// Bumper-to-bumper gap a driver wants at a speed: stopped queue gap plus a
// time headway. This is the anti-tailgating rule everything else serves.
export const desiredGap = (speed,profile={}) =>
  (profile.minGap??2.6)+(profile.headway??1.35)*Math.max(0,speed)

// Speed that keeps the desired gap behind a leader/obstacle: closing speed
// is limited by comfortable braking over the excess gap (a sqrt profile, so
// braking is early and gentle, firming only as the gap closes), and a gap
// already inside the desired one targets below leader speed so it reopens.
export function followTargetSpeed({gap,leaderSpeed=0,cruise,profile={},minGap}) {
  if (!Number.isFinite(gap)) return cruise
  const mg = minGap??profile.minGap??2.6
  const desired = mg+(profile.headway??1.35)*Math.max(0,leaderSpeed)
  const excess = gap-desired
  const closing = excess > 0
    ? Math.sqrt(2*(profile.comfortBrake??3)*.72*excess)
    : excess*.4 // inside the desired gap: fall back until it reopens
  return Math.max(0,Math.min(cruise,leaderSpeed+closing))
}
export function followAccel({speed,cruise,gap=Infinity,leaderSpeed=0,
    profile={},minGap}) {
  const target = followTargetSpeed({gap,leaderSpeed,cruise,profile,minGap})
  let accel = (target-speed)*(target < speed?1.25:.9)
  if (Number.isFinite(gap)) {
    // Feedforward: the constant deceleration that would match the leader
    // exactly at the desired gap. Once that is a meaningful brake, apply
    // it now (early and gentle) instead of arriving fast and braking hard.
    const mg = minGap??profile.minGap??2.6
    const excess = gap-(mg+(profile.headway??1.35)*Math.max(0,leaderSpeed))
    const closing = speed-leaderSpeed
    if (closing > 0) {
      // Damped near the desired gap so following settles instead of
      // oscillating around it; firmer once already inside it.
      const required = excess > 0?-closing*closing/(2*(excess+.6))
        : -(.6+closing*1.4-excess*.25)
      if (required < -.8) accel = Math.min(accel,required)
    }
  }
  return Math.min(profile.maxAccel??2.6,
    Math.max(-(profile.emergencyBrake??6.2),accel))
}

// One dynamics step: desired accel from the tightest constraint (leader,
// obstacle such as a red light / player / crossing traffic, speed cap),
// jerk-limited so accel/braking build and release smoothly, plus the
// stopped-queue launch delay. `holdTime` accumulates while held by a
// constraint; when it clears, the driver waits reaction + a per-place
// discharge increment before pulling away.
export function stepVehicleDynamics({speed,accel=0,cruise,gap=Infinity,
    leaderSpeed=0,obstacleGap=Infinity,obstacleMinGap=1.4,speedCap=Infinity,
    profile={},dt,holdTime=0,launchTimer=null,queueIndex=0}) {
  const mg = profile.minGap??2.6
  const target = Math.min(cruise,speedCap,
    followTargetSpeed({gap,leaderSpeed,cruise,profile}),
    followTargetSpeed({gap:obstacleGap,leaderSpeed:0,cruise,profile,
      minGap:obstacleMinGap}))
  let desired = Math.min(
    followAccel({speed,cruise,gap,leaderSpeed,profile}),
    followAccel({speed,cruise,gap:obstacleGap,leaderSpeed:0,profile,
      minGap:obstacleMinGap}),
    Math.min(profile.maxAccel??2.6,
      Math.max(-(profile.emergencyBrake??6.2),
        (Math.min(cruise,speedCap)-speed)*(speedCap < speed?1.4:.9))))
  const constraint = Math.min(gap,obstacleGap)
  const held = speed < .4 && constraint < mg+7
  const clear = obstacleGap > 14 &&
    (gap > mg+2.2 || leaderSpeed > .8 || !Number.isFinite(gap))
  if (speed > 1) { holdTime = 0; launchTimer = null }
  else if (held && !clear) { holdTime += dt; launchTimer = null }
  else if (holdTime > .35 && launchTimer === null && clear)
    launchTimer = (profile.reaction??.45)+queueIndex*.18
  if (launchTimer !== null && launchTimer > 0) {
    launchTimer -= dt
    desired = Math.min(desired,0)
    if (launchTimer <= 0) { launchTimer = null; holdTime = 0 }
  }
  if (target <= 0 && speed < .15) desired = Math.min(desired,0)
  // Taper braking as the car comes to rest (brake release, no snap).
  if (speed < 1.2 && target < speed)
    desired = Math.max(desired,-speed*3)
  // Jerk limit: gentler building acceleration, faster (but still ramped)
  // reaching hard braking when something steps out.
  const jerk = (profile.jerk??5)*
    (desired < accel?(desired < -(profile.comfortBrake??3)?2.2:1.4):1)
  accel += Math.min(jerk*dt,Math.max(-jerk*dt,desired-accel))
  accel = Math.min(profile.maxAccel??2.6,
    Math.max(-(profile.emergencyBrake??6.2),accel))
  speed = Math.max(0,speed+accel*dt)
  if (speed < .04 && target < .1) { // stopped: no queue creep, ramp accel out
    speed = 0
    if (accel < 0) accel = Math.min(0,accel+(profile.jerk??5)*dt)
  }
  return {speed,accel,target,holdTime,launchTimer,braking:accel < -.55}
}

// Right-hand traffic: the driving lane sits this far to the right of the
// validated road centre for the direction of travel, so opposite flows are
// separated instead of meeting head-on on the same line.
export const rightHandOffset = (axis,dir,laneWidth=1.7) =>
  axis === 'x'?dir*laneWidth:-dir*laneWidth

// Swerve out and back at a limited lateral rate, easing into the lane
// centre rather than snapping (lane discipline between avoidances).
export function stepSwerve(current,target,dt) {
  const rate = target !== 0?1.15:.75
  const delta = (target-current)*2.2*dt
  return current+Math.min(rate*dt,Math.max(-rate*dt,delta))
}

// Grid lights: x-axis and z-axis flows alternate with an amber and a short
// all-red clearance. `dist` is metres to the next stop line ahead.
export function trafficLight({along,dir,axis,elapsed,spacing=84}) {
  const t = (((elapsed+(axis==='z'?13:0))%26)+26)%26
  const raw = ((along%spacing)+spacing)%spacing
  let dist = dir > 0?spacing-raw:raw
  if (dist < .01) dist = spacing
  return {state:t < 11?'green':t < 12.5?'amber':'red',dist}
}
// Bumper gap to the stop line if the driver must stop, else Infinity.
// Amber (and a red met too close/fast to stop safely) is a dilemma zone:
// proceed and clear rather than stopping in the junction.
export function lightObstacleGap(light,speed,profile={}) {
  if (light.state === 'green' || light.dist > 60) return Infinity
  const stopping = speed*speed/(2*(profile.comfortBrake??3))+
    speed*(profile.reaction??.45)
  if (light.state === 'amber' && light.dist < stopping) return Infinity
  if (light.state === 'red' && speed > 4 &&
      light.dist < Math.min(3,stopping*.35)) return Infinity
  return Math.max(0,light.dist-1.3)
}

// Nearest vehicle ahead in the same lane (same axis/direction, lateral
// centres within a lane width): the leader for car-following.
export function leaderAhead(self,vehicles) {
  let best = null
  for (const other of vehicles) {
    if (other === self || !other.lane) continue
    const l = self.lane, o = other.lane
    if (o.axis !== l.axis || o.dir !== l.dir ||
        Math.abs(o.coord-l.coord) > 2.4) continue
    const gap = (o.along-l.along)*l.dir-(self.len+other.len)/2
    if (gap > -self.len && (!best || gap < best.gap))
      best = {vehicle:other,gap}
  }
  return best
}
// Stopped/slow vehicles ahead in this lane: this car's place in the queue.
export function queueIndexAhead(self,vehicles) {
  let n = 0
  for (const other of vehicles) {
    if (other === self || !other.lane || other.speed >= 1.5) continue
    const l = self.lane, o = other.lane
    if (o.axis !== l.axis || o.dir !== l.dir ||
        Math.abs(o.coord-l.coord) > 2.4) continue
    const ahead = (o.along-l.along)*l.dir
    if (ahead > 0 && ahead < 70) n++
  }
  return n
}
// Yield to crossing traffic already in / nearer the junction box. Priority
// to whoever is closer (id breaks a stopped tie) so it cannot deadlock.
export function crossingObstacleGap(self,other) {
  if (self.axis === other.axis) return Infinity
  const selfDist = (other.coord-self.along)*self.dir
  const otherDist = (self.coord-other.along)*other.dir
  if (selfDist <= other.wid/2+.5 || selfDist > 22) return Infinity
  if (otherDist < -(other.len/2+1) || otherDist > 9) return Infinity
  const priority = otherDist < selfDist-1 ||
    Math.abs(otherDist) < other.len/2 ||
    (Math.abs(otherDist-selfDist) <= 1 && other.id < self.id)
  return priority?Math.max(0,selfDist-other.wid/2-self.len/2):Infinity
}

export const laneKey = lane =>
  `${lane.axis}:${Math.round((lane.roadCoord??lane.coord)/4)}:${lane.dir}`
export function laneOccupancy(vehicles) {
  const counts = new Map()
  for (const v of vehicles)
    if (v.lane) counts.set(laneKey(v.lane),(counts.get(laneKey(v.lane))||0)+1)
  return counts
}
// Rank every (validated road, direction) by load so spawns spread across
// roads and both directions instead of piling onto one corridor; lanes at
// the cap are excluded entirely.
export function rankSpawnLanes(pool,vehicles,player=null) {
  const occupancy = laneOccupancy(vehicles)
  const ranked = []
  pool.forEach((road,index) => {
    const roadLoad = [-1,1].reduce((sum,dir) => sum+
      (occupancy.get(laneKey({...road,roadCoord:road.coord,dir}))||0),0)
    const centre = lanePosition({...road,along:road.centre})
    const dist = player?Math.hypot(centre.x-player.x,centre.z-player.z):0
    for (const dir of [-1,1]) {
      const load = occupancy.get(
        laneKey({...road,roadCoord:road.coord,dir}))||0
      if (load < MAX_PER_LANE) ranked.push({road,dir,load,roadLoad,dist,index})
    }
  })
  return ranked.sort((a,b) => a.load-b.load || a.roadLoad-b.roadLoad ||
    a.dist-b.dist || a.index-b.index)
}
export const chooseSpawnLane = (pool,vehicles,player=null) =>
  rankSpawnLanes(pool,vehicles,player)[0] ?? null

// A spawn point is clear only with a full desired headway (plus stagger)
// from the nearest same-lane vehicle, real separation from oncoming and
// crossing traffic, and far enough from the player not to pop in.
export function spawnPositionClear(candidate,others,player=null) {
  const pos = lanePosition(candidate)
  if (player) {
    const d = Math.hypot(pos.x-player.x,pos.z-player.z)
    if (d < 42 || d > 290) return false
  }
  for (const other of others) {
    if (!other.lane) continue
    const o = other.lane, oPos = lanePosition(o)
    if (Math.hypot(pos.x-oPos.x,pos.z-oPos.z) < 13) return false
    if (o.axis !== candidate.axis ||
        Math.abs(o.coord-candidate.coord) > 2.4) continue
    const sep = Math.abs(candidate.along-o.along)
    const required = (candidate.len+other.len)/2+(o.dir === candidate.dir
      ? desiredGap(candidate.cruise,candidate.profile)+5:9)
    if (sep < required) return false
  }
  return true
}
// Stagger along the lane: try evenly spread offsets from the validated
// centre (jittered per vehicle) and take the first clear one, or none —
// the vehicle stays hidden and retries rather than spawning in a cluster.
export function findSpawnAlong(base,others,player=null,clearAt=()=>true,
    jitter=0) {
  for (const offset of SPAWN_OFFSETS) {
    const along = base.centre+offset+jitter
    if (clearAt(along) &&
        spawnPositionClear({...base,along},others,player)) return along
  }
  return null
}
// Enter already rolling at a speed the gap ahead allows, not from a
// standstill that the next spawn then bunches up behind.
export function spawnSpeed(cruise,gapAhead=Infinity,leaderSpeed=0,profile={}) {
  return Math.min(cruise*.92,
    followTargetSpeed({gap:gapAhead,leaderSpeed,cruise,profile}))
}

const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const coatColours = [0x334155,0x7f1d1d,0x14532d,0x713f12,0x1e3a5f,0x581c87,0x0f766e,0x9a3412,0xe5e7eb,0x111827]
const carColours = [0xd6d9de,0x1f2937,0x7f1d1d,0x1d4ed8,0x065f46,0x9ca3af,0x78350f,0x111827]

function box(w,h,d,color,x=0,y=0,z=0) {
  const m = new T.Mesh(new T.BoxGeometry(w,h,d),
    new T.MeshStandardMaterial({color,roughness:.5,metalness:.15}))
  m.position.set(x,y,z); return m
}

function makePerson() {
  const g = new T.Group()
  const coat = pick(coatColours), skin = pick([0x8d5524,0xc68642,0xe0ac69,0xf1c27d,0x5c3a21])
  const torso = box(.46,.72,.27,coat,0,1.08,0); g.add(torso)
  const head = new T.Mesh(new T.SphereGeometry(.17,12,10),
    new T.MeshStandardMaterial({color:skin,roughness:.65}))
  head.position.y = 1.66; g.add(head)
  const hair = new T.Mesh(new T.SphereGeometry(.175,12,8,0,Math.PI*2,0,Math.PI*.55),
    new T.MeshStandardMaterial({color:pick([0x111111,0x3b2314,0x6b4423,0xb8b0a4]),roughness:.9}))
  hair.position.y = 1.69; g.add(hair)
  const legs = [], arms = []
  for (const side of [-1,1]) {
    const leg = box(.16,.78,.19,0x1f2937,side*.13,.42,0)
    leg.geometry.translate(0,-.34,0); leg.position.y = .78; g.add(leg); legs.push(leg)
    const arm = box(.13,.62,.15,coat,side*.32,1.18,0)
    arm.geometry.translate(0,-.26,0); arm.position.y = 1.36; g.add(arm); arms.push(arm)
  }
  const phone = box(.09,.16,.03,0x0a0a0a,.32,1.52,.22)
  phone.visible = false; g.add(phone)
  const flash = new T.Mesh(new T.SphereGeometry(.09,8,6),
    new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0}))
  flash.position.set(.32,1.58,.3); g.add(flash)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,legs,arms,phone,flash}
}

function makeVehicle(kind) {
  const g = new T.Group()
  const bus = kind === 'bus'
  const len = bus?10.5:4.7, wid = bus?2.55:1.95, bodyY = bus?1.55:.78
  const colour = kind==='taxi'?0xf7b500:kind==='police'?0xf3f4f6:kind==='bus'?0x2563eb:pick(carColours)
  g.add(box(wid,bus?2.5:.72,len,colour,0,bodyY,0))
  if (!bus) g.add(box(wid*.88,.62,len*.48,0x101820,0,1.28,-.15))
  else g.add(box(wid+.04,.85,len*.9,0x0f2233,0,2.05,0))
  if (kind === 'taxi') g.add(box(.72,.24,.34,0x111111,0,1.78,-.15))
  let lightBar = null
  if (kind === 'police') {
    g.add(box(wid*.96,.34,len*.2,0x111827,0,.82,-len*.28))
    lightBar = new T.Group()
    const red = box(.5,.18,.34,0xff2233,-.3,1.72,-.15)
    const blue = box(.5,.18,.34,0x2244ff,.3,1.72,-.15)
    red.material = new T.MeshBasicMaterial({color:0xff2233})
    blue.material = new T.MeshBasicMaterial({color:0x2244ff})
    lightBar.add(red,blue); g.add(lightBar)
  }
  const wheelGeo = new T.CylinderGeometry(bus?.52:.36,bus?.52:.36,.28,14)
  const wheelMat = new T.MeshStandardMaterial({color:0x0a0a0c,roughness:.9})
  const wheels = []
  for (const x of [-wid/2,wid/2]) for (const z of [-len*.34,len*.34]) {
    const w = new T.Mesh(wheelGeo,wheelMat)
    w.rotation.z = Math.PI/2; w.position.set(x,bus?.52:.36,z); g.add(w); wheels.push(w)
  }
  const lamps = [], tails = []
  for (const side of [-1,1]) {
    const lamp = new T.Mesh(new T.SphereGeometry(.13,8,6),
      new T.MeshBasicMaterial({color:0xfff3c4}))
    lamp.position.set(side*wid*.34,bus?1:.78,len/2+.03); g.add(lamp); lamps.push(lamp)
    const tail = new T.Mesh(new T.BoxGeometry(.3,.13,.05),
      new T.MeshBasicMaterial({color:0xaa1122}))
    tail.position.set(side*wid*.34,bus?1:.82,-len/2-.03); g.add(tail); tails.push(tail)
  }
  const beam = new T.Mesh(new T.ConeGeometry(2.6,15,18,1,true),
    new T.MeshBasicMaterial({color:0xffedb8,transparent:true,opacity:0,
      blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
  beam.rotation.x = -Math.PI/2+.06
  beam.position.set(0,.75,len/2+7.2); g.add(beam)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,wheels,beam,lightBar,lamps,tails,kind,len,wid,height:bus?2.9:1.62}
}

export function createStreetLife(ctx,{motor,settings}) {
  const geo = motor.geo, nearby = []
  const people = [], vehicles = []
  let honkCooldown = 0, audio = null, elapsed = 0, searches = 0
  let lastCarSearch = -9
  let prevPlayer = null, playerVel = {x:0,y:0,z:0}
  // Validated streets near the player, reused so spawning 50 agents does
  // not mean 50 corridor searches. A lane records the along-coordinate
  // its corridor was validated around; agents start near it.
  const pools = {ped:[],car:[]}

  // Sample one point: is it inside a blocker / on pavement, and is there
  // street evidence (pavement or building) within 10 m across the lane?
  function sample(axis,coord,along) {
    const x = axis==='x'?along:coord, z = axis==='x'?coord:along
    const shapes = geo.query(
      axis==='x'?x-1:x-10, axis==='x'?z-10:z-1,
      axis==='x'?x+1:x+10, axis==='x'?z+10:z+1,
      nearby,STREET_Y-1,STREET_Y+6)
    let blocked = false, sidewalk = false, street = false
    for (const s of shapes) {
      const kind = classifyGroundShape(s)
      if (!kind) continue
      street = true
      if (geo.overlap(s,x,z,.45)) {
        if (kind === 'blocker') blocked = true
        else sidewalk = true
      }
    }
    return {blocked,sidewalk,street}
  }
  function corridor(axis,coord,along,sidewalk) {
    const samples = []
    for (let d=-54;d<=54;d+=9) samples.push(sample(axis,coord,along+d))
    return corridorVerdict(samples,sidewalk)
  }
  // Find a real street/pavement near the player. Candidate lanes step
  // outward across the player's position on both axes; each must pass
  // the corridor check against the loaded colliders.
  function findLane(player,sidewalk) {
    searches++
    for (let tries=0;tries<36;tries++) {
      const axis = Math.random()<.5?'x':'z'
      const baseAcross = axis==='x'?player.z:player.x
      const baseAlong = axis==='x'?player.x:player.z
      const step = Math.floor(tries/2)
      const across = (step%2?1:-1)*Math.ceil(step/2)*4+rand(-1.6,1.6)
      const coord = baseAcross+across
      const along = baseAlong+(Math.random()<.5?-1:1)*rand(55,185)
      if (!corridor(axis,coord,along,sidewalk)) continue
      const lane = {axis,coord,along,centre:along,sidewalk,
        dir:Math.random()<.5?-1:1,offset:0}
      const pool = pools[sidewalk?'ped':'car']
      // Keep distinct roads only: rediscovering the same corridor must not
      // crowd out other streets traffic could spread across.
      const known = !sidewalk && pool.some(l => l.axis === lane.axis &&
        Math.abs(l.coord-lane.coord) < 4 && Math.abs(l.centre-lane.centre) < 50)
      if (!known) {
        pool.push({...lane})
        if (pool.length > (sidewalk?10:14)) pool.shift()
      }
      return lane
    }
    return null
  }
  function getLane(player,sidewalk) {
    const pool = pools[sidewalk?'ped':'car']
    // Reuse a validated street still near the player most of the time.
    for (let i=pool.length-1;i>=0;i--) {
      const l = pool[i]
      const p = lanePosition({...l,along:l.centre})
      if (Math.hypot(p.x-player.x,p.z-player.z) > 260) { pool.splice(i,1); continue }
      if (Math.random() < .75) {
        return {...l,along:l.centre+rand(-38,38),
          dir:Math.random()<.5?-1:1,offset:0}
      }
      break
    }
    return findLane(player,sidewalk)
  }
  // Is the way ahead still street? Streets bend and end; an agent that
  // reaches a building turns back (pedestrian) or is recycled (vehicle).
  function aheadBlocked(agent,dist) {
    const l = agent.lane
    const along = l.along+l.dir*dist
    return sample(l.axis,l.coord+(l.offset||0),along).blocked
  }
  function place(agent) {
    const p = lanePosition(agent.lane)
    agent.group.position.set(
      agent.free?agent.free.x:p.x,
      p.y+(agent.hop||0)+(agent.dip||0),
      agent.free?agent.free.z:p.z)
    agent.group.rotation.y = agent.yaw ?? laneYaw(agent.lane)
  }
  function spawnPerson(player) {
    const made = makePerson()
    const agent = {...made,lane:null,speed:rand(1.1,1.9),phase:rand(0,9),
      react:0,photo:0,gather:0,wave:0,dodge:0,cheer:0,look:0,hop:0,
      personality:Math.random(),slot:rand(0,Math.PI*2),scale:rand(.92,1.05),
      yaw:0,free:null,retry:0,check:rand(.2,.9),dodgeDir:1}
    agent.group.scale.setScalar(agent.scale)
    agent.group.visible = false
    ctx.scene.add(agent.group); people.push(agent)
    assign(agent,player,true)
  }
  function spawnVehicle(player) {
    const kind = pick(['car','car','car','taxi','taxi','police','bus'])
    const made = makeVehicle(kind)
    const profile = vehicleProfile(kind,Math.random(),Math.random())
    const agent = {...made,lane:null,speed:0,accel:0,profile,
      cruise:profile.cruise,phase:rand(0,9),holdTime:0,launchTimer:null,yaw:0,
      swerve:0,swerveTarget:0,alarm:0,dip:0,dipVel:0,flash:0,onRoof:false,
      // Stagger first entry so the fleet does not materialise at once.
      retry:vehicles.length*.22+rand(0,.3),check:rand(.2,.9),
      id:910000+vehicles.length*7+Math.floor(rand(0,5))}
    agent.group.visible = false
    ctx.scene.add(agent.group); vehicles.push(agent)
  }
  // Put a vehicle on the least-loaded validated road/direction, in its
  // right-hand lane, at a staggered clear position — or leave it hidden to
  // retry. Searching for fresh roads is throttled and budgeted (searches)
  // so spreading traffic never hitches a frame.
  function assignVehicle(agent,player) {
    const pool = pools.car
    for (let i=pool.length-1;i>=0;i--) {
      const p = lanePosition({...pool[i],along:pool[i].centre})
      if (Math.hypot(p.x-player.x,p.z-player.z) > 320) pool.splice(i,1)
    }
    const ranked = rankSpawnLanes(pool,vehicles,player)
    const wantRoad = !pool.length || !ranked.length || ranked[0].load >= 3 ||
      (pool.length < 4 && Math.random() < .5)
    if (wantRoad && searches < 2 && elapsed-lastCarSearch > .7) {
      lastCarSearch = elapsed
      findLane(player,false)
    }
    // A new driver each time a vehicle (re)enters the area.
    agent.profile = vehicleProfile(agent.kind,Math.random(),Math.random())
    agent.cruise = agent.profile.cruise
    agent.phase = rand(0,9)
    const others = vehicles.filter(v => v !== agent && v.lane && v.group.visible)
    for (const {road,dir} of rankSpawnLanes(pool,vehicles,player).slice(0,6)) {
      // Widest right-hand lane whose corridor still validates as asphalt;
      // narrow roads fall back toward the centre line.
      road.laneOffset ??= {}
      let offset = road.laneOffset[dir]
      if (offset === undefined) {
        // The lane's outer edge must still be asphalt, not pavement: a
        // corridor validated near the kerb cannot host a lane beyond it.
        const side = Math.sign(rightHandOffset(road.axis,dir,1))
        offset = [1.7,1.3,.9,.5,0].find(w => {
          const eff = road.coord+rightHandOffset(road.axis,dir,w)
          return corridor(road.axis,eff,road.centre,false) &&
            corridor(road.axis,eff+side*1.05,road.centre,false)
        }) ?? null
        road.laneOffset[dir] = offset
      }
      if (offset === null) continue
      // If the two directions would not clear each other, run one-way here
      // rather than meeting head-on.
      const oncoming = others.filter(v => v.lane.axis === road.axis &&
        v.lane.dir !== dir && Math.abs((v.lane.roadCoord??v.lane.coord)-road.coord) < 4)
      if (oncoming.some(v => (v.lane.laneOffset||0)+offset < 2.15)) continue
      const coord = road.coord+rightHandOffset(road.axis,dir,offset)
      // Distinct corridors on one street must not create a second lane
      // half-overlapping an existing one (parallel or oncoming).
      if (others.some(v => v.lane.axis === road.axis &&
          Math.abs(v.lane.coord-coord) > .3 &&
          Math.abs(v.lane.coord-coord) < 2.15)) continue
      const base = {axis:road.axis,coord,dir,centre:road.centre,
        len:agent.len,cruise:agent.cruise,profile:agent.profile}
      const along = findSpawnAlong(base,others,player,
        at => !sample(road.axis,coord,at).blocked &&
              !sample(road.axis,coord,at+dir*agent.len/2).blocked,
        rand(-6,6))
      if (along === null) continue
      agent.lane = {axis:road.axis,coord,roadCoord:road.coord,along,
        centre:road.centre,sidewalk:false,dir,offset:0,laneOffset:offset}
      const leader = leaderAhead(agent,others)
      const lightGap = lightObstacleGap(trafficLight(
        {along,dir,axis:road.axis,elapsed}),agent.cruise,agent.profile)
      agent.speed = Math.min(spawnSpeed(agent.cruise,
        leader?leader.gap:Infinity,leader?leader.vehicle.speed:0,agent.profile),
        followTargetSpeed({gap:lightGap,leaderSpeed:0,
          cruise:agent.cruise,profile:agent.profile,minGap:1.3}))
      agent.accel = 0; agent.holdTime = 0; agent.launchTimer = null
      agent.swerve = agent.swerveTarget = agent.alarm = 0
      agent.onRoof = false; agent.free = null
      agent.yaw = laneYaw(agent.lane)
      place(agent)
      return true
    }
    agent.lane = null; agent.retry = rand(.5,1.3)
    return false
  }
  // Put an agent on a validated lane, or leave it hidden to retry.
  // Searches are budgeted per frame so first spawn / teleport does not
  // hitch: at most two corridor searches per step.
  function assign(agent,player,sidewalk) {
    if (searches >= 2) { agent.retry = rand(.05,.3); return false }
    const lane = getLane(player,sidewalk)
    if (!lane) { agent.retry = rand(.6,1.4); agent.lane = null; return false }
    agent.lane = lane
    agent.free = null; agent.react = agent.gather = agent.dodge = 0
    if (!sidewalk) { agent.speed = 0; agent.swerve = agent.alarm = 0; agent.onRoof = false }
    agent.yaw = laneYaw(lane)
    place(agent)
    return true
  }
  function honk(chirp=false) {
    if (typeof AudioContext === 'undefined') return
    try {
      if (localStorage.getItem('swing-sound') === 'off') return
      audio ??= new AudioContext()
      if (audio.state === 'suspended') return
      const t = audio.currentTime
      for (const f of [370,466]) {
        const o = audio.createOscillator(), g = audio.createGain()
        o.type = 'square'; o.frequency.value = f
        g.gain.setValueAtTime(chirp?.02:.035,t)
        g.gain.exponentialRampToValueAtTime(.0001,t+(chirp?.12:.28))
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t+(chirp?.14:.3))
      }
    } catch {}
  }
  const turnToward = (a,target,rate,dt) => {
    let d = target-a.yaw
    while (d > Math.PI) d -= Math.PI*2
    while (d < -Math.PI) d += Math.PI*2
    a.yaw += clamp(d,-rate*dt,rate*dt)
  }

  function step(dt,player,action,lamp=0) {
    elapsed += dt; honkCooldown -= dt; searches = 0
    if (prevPlayer && dt > 0) {
      playerVel = {x:(player.x-prevPlayer.x)/dt,
        y:(player.y-prevPlayer.y)/dt,z:(player.z-prevPlayer.z)/dt}
    }
    prevPlayer = {x:player.x,y:player.y,z:player.z}
    const playerHeight = heightAboveStreet(player.y)
    const counts = lifeCounts(settings,ctx.low)
    while (people.length < counts.people) spawnPerson(player)
    while (vehicles.length < counts.traffic) spawnVehicle(player)
    const landed = action.mode === 'land' && action.age < .25 && action.impact > 7
    // Landing on a car: thump, alarm, hazards, and the crowd notices.
    let roofCar = null
    for (let vi=0;vi<vehicles.length;vi++) {
      const a = vehicles[vi]
      if (!a.lane || vi >= counts.traffic) continue
      const p = a.group.position
      const on = roofContact(player,{x:p.x,z:p.z,axis:a.lane.axis,
        len:a.len,wid:a.wid,height:a.height})
      if (on) roofCar = a
      if (on && !a.onRoof && (landed || playerVel.y < -5 || action.impact > 4)) {
        a.alarm = 2.4; a.dipVel -= 2.6; a.flash = .5
        honk(true); honkCooldown = Math.max(honkCooldown,.8)
        for (const person of people) {
          if (!person.lane) continue
          const q = person.group.position
          if (Math.hypot(q.x-player.x,q.z-player.z) < 26) {
            person.react = Math.max(person.react,1.4)
            if (person.personality > .4) person.photo = 1.4
          }
        }
      }
      a.onRoof = on
    }

    for (let i=0;i<people.length;i++) {
      const a = people[i]
      const want = i < counts.people
      if (!want) { a.group.visible = false; continue }
      if (!a.lane) {
        a.group.visible = false
        a.retry -= dt
        if (a.retry <= 0) assign(a,player,true)
        continue
      }
      a.group.visible = true
      const p = a.group.position
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      if (dist > 300 || playerHeight > 110 && dist > 220) {
        a.lane = null; a.retry = 0; a.group.visible = false; continue
      }
      const reaction = pedReaction({dist,playerHeight,mode:action.mode,
        landed,personality:a.personality})
      if (reaction === 'dodge' && a.dodge <= 0) {
        a.dodge = .55
        // Step away from the player's line, not just away from them.
        const side = (p.x-player.x)*playerVel.z-(p.z-player.z)*playerVel.x
        a.dodgeDir = side >= 0?1:-1
        a.react = Math.max(a.react,.7)
      }
      if (reaction === 'gather') a.gather = Math.max(a.gather,rand(2.5,5))
      if (reaction === 'cheer') a.cheer = Math.max(a.cheer,1.6)
      if (reaction === 'wave' && Math.random() < dt*1.5) a.wave = 1.8
      if (reaction === 'photo' && Math.random() < dt*.5) a.photo = 1.4
      if (reaction === 'look' || reaction === 'wave' || reaction === 'photo')
        a.look = Math.max(a.look,.4)
      a.react = Math.max(0,a.react-dt); a.photo = Math.max(0,a.photo-dt)
      a.gather = Math.max(0,a.gather-dt); a.wave = Math.max(0,a.wave-dt)
      a.dodge = Math.max(0,a.dodge-dt); a.cheer = Math.max(0,a.cheer-dt)
      a.look = Math.max(0,a.look-dt)
      let speed = a.speed, desiredYaw = laneYaw(a.lane)
      const toPlayer = Math.atan2(player.x-p.x,player.z-p.z)
      if (a.dodge > 0) {
        // Sidestep perpendicular to the lane, arms up, watching player.
        const away = Math.atan2(p.x-player.x,p.z-player.z)
        a.free = {x:p.x+Math.sin(away)*2.6*dt,z:p.z+Math.cos(away)*2.6*dt}
        desiredYaw = toPlayer; speed = 2.6
      } else if (a.gather > 0 && dist > 4.2) {
        // Gather to a ring slot around where the player landed.
        const tx = player.x+Math.sin(a.slot)*5.2, tz = player.z+Math.cos(a.slot)*5.2
        const dx = tx-p.x, dz = tz-p.z, d = Math.max(.001,Math.hypot(dx,dz))
        a.free = {x:p.x+dx/d*2.3*dt,z:p.z+dz/d*2.3*dt}
        desiredYaw = Math.atan2(dx,dz); speed = 2.3
      } else if (a.cheer > 0 || a.react > 0) {
        desiredYaw = toPlayer; speed = 0
      } else if (a.free) {
        // Walk back to the pavement lane after dodging/gathering.
        const home = lanePosition(a.lane)
        const dx = home.x-p.x, dz = home.z-p.z, d = Math.hypot(dx,dz)
        if (d < .35) a.free = null
        else {
          a.free = {x:p.x+dx/d*1.9*dt,z:p.z+dz/d*1.9*dt}
          desiredYaw = Math.atan2(dx,dz); speed = 1.9
        }
      } else {
        a.lane.along += a.lane.dir*speed*dt
        if (Math.random() < dt*.015) a.lane.dir *= -1 // cross / turn back
        a.check -= dt
        if (a.check <= 0) {
          a.check = rand(.5,1)
          if (aheadBlocked(a,4.5)) a.lane.dir *= -1
        }
        if (a.look > 0 || a.wave > 0 || a.photo > 0) {
          // Keep walking, head/body turned toward the player (capped so
          // they do not walk backwards).
          let d = toPlayer-desiredYaw
          while (d > Math.PI) d -= Math.PI*2
          while (d < -Math.PI) d += Math.PI*2
          desiredYaw += clamp(d,-1.15,1.15)
          speed *= .55
        }
      }
      if (a.gather > 0 && dist <= 4.2) { desiredYaw = toPlayer; speed = 0 }
      turnToward(a,desiredYaw,7,dt)
      a.phase += dt*(2+speed*2.4)
      const swing = Math.sin(a.phase)*Math.min(1,speed)*.55
      a.legs[0].rotation.x = swing; a.legs[1].rotation.x = -swing
      const waveArm = a.wave > 0 || a.cheer > 0
      a.arms[0].rotation.x = a.photo>0?-2.4:a.dodge>0?-2.2:-swing*.8
      a.arms[1].rotation.x = a.photo>0?-2.4:a.dodge>0?-2.2:swing*.8
      a.arms[0].rotation.z = a.cheer>0?-2.7+Math.sin(elapsed*9+a.phase)*.35:0
      a.arms[1].rotation.z = waveArm?2.7+Math.sin(elapsed*10+a.phase)*.5:0
      a.hop = a.cheer>0?Math.abs(Math.sin(a.cheer*8))*.16
        : a.react>0?Math.abs(Math.sin(a.react*9))*.1:0
      a.phone.visible = a.photo > 0
      a.flash.material.opacity = a.photo>1.25?.95:0
      place(a)
    }

    // Cap the dynamics step so a frame hitch cannot tunnel a car through
    // the vehicle ahead; lights/timers still run on real elapsed time.
    const vdt = Math.min(dt,1/20)
    for (let i=0;i<vehicles.length;i++) {
      const a = vehicles[i]
      const want = i < counts.traffic
      if (!want) { // release the lane so a density rise respawns cleanly
        a.group.visible = false
        if (a.lane) { a.lane = null; a.retry = rand(.2,1.2) }
        continue
      }
      if (!a.lane) {
        a.group.visible = false
        a.retry -= dt
        if (a.retry <= 0) assignVehicle(a,player)
        continue
      }
      a.group.visible = true
      const p = a.group.position
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      if (dist > 340) {
        a.lane = null; a.retry = rand(.4,1.6); a.group.visible = false; continue
      }
      const active = vehicles.slice(0,counts.traffic)
        .filter(v => v.lane && v.group.visible)
      const alongPlayer = a.lane.axis==='x'?player.x:player.z
      const acrossPlayer = a.lane.axis==='x'?player.z:player.x
      const ahead = (alongPlayer-a.lane.along)*a.lane.dir-a.len/2
      const across = acrossPlayer-(a.lane.coord+a.swerve)
      const react = carReaction({gap:ahead,across,speed:a.cruise,
        playerHeight,red:false,wid:a.wid})
      // Tightest obstacle wins, each with its own stopping gap: the player
      // (stop well short), a red/amber stop line (queue at the line),
      // crossing traffic in the junction. (An oncoming car in a lane too
      // narrow to separate is handled below as a slow squeeze-past.)
      let obstacle = {gap:react.gap,minGap:3.6}
      const light = trafficLight({along:a.lane.along,dir:a.lane.dir,
        axis:a.lane.axis,elapsed})
      const lightGap = lightObstacleGap(light,a.speed,a.profile)
      if (lightGap < obstacle.gap) obstacle = {gap:lightGap,minGap:1.3}
      const self = {...a.lane,len:a.len,wid:a.wid,id:a.id}
      let oncomingAvoid = 0, oncomingCrawl = Infinity
      for (const other of active) {
        if (other === a) continue
        const cross = crossingObstacleGap(self,
          {...other.lane,len:other.len,wid:other.wid,id:other.id})
        if (cross < obstacle.gap) obstacle = {gap:cross,minGap:2}
        const o = other.lane
        if (o.axis === a.lane.axis && o.dir !== a.lane.dir &&
            Math.abs(o.coord-a.lane.coord) < 2) {
          const gap = (o.along-a.lane.along)*a.lane.dir-(a.len+other.len)/2
          if (gap > -other.len && gap < 35) {
            // Narrow street squeeze-past: slow and shift over, never a
            // head-on standstill neither driver can resolve.
            oncomingCrawl = 2.5
            oncomingAvoid = o.coord >= a.lane.coord?-1:1
          }
        }
      }
      const leader = leaderAhead(a,active)
      // A whisper of cruise drift per driver breaks up lock-step platoons;
      // following itself is governed by the headway rule.
      const cruise = a.cruise*(1+.035*Math.sin(elapsed*.07+a.phase))
      const dyn = stepVehicleDynamics({speed:a.speed,accel:a.accel,cruise,
        gap:leader?leader.gap:Infinity,
        leaderSpeed:leader?leader.vehicle.speed:0,
        obstacleGap:obstacle.gap,obstacleMinGap:obstacle.minGap,
        speedCap:a.alarm > 0?0:Math.min(a === roofCar?3.5:Infinity,oncomingCrawl),
        profile:a.profile,dt:vdt,holdTime:a.holdTime,
        launchTimer:a.launchTimer,
        queueIndex:a.speed < 1?queueIndexAhead(a,active):0})
      a.speed = dyn.speed; a.accel = dyn.accel
      a.holdTime = dyn.holdTime; a.launchTimer = dyn.launchTimer
      const braking = dyn.braking
      if (react.honk && shouldHonk(react.gap,a.speed,honkCooldown)) {
        honk(); honkCooldown = 2.5; a.flash = .45
      }
      if (landed && dist < 9 && playerHeight < 4 && honkCooldown <= 0) {
        honk(); honkCooldown = 2.5; a.flash = .45
      }
      // Swerve away from the player (or an oncoming car), then ease back
      // to the lane centre at a limited lateral rate.
      a.swerveTarget = react.swerve?react.swerve*1.15:oncomingAvoid
      a.swerve = stepSwerve(a.swerve,a.swerveTarget,vdt)
      a.lane.offset = a.swerve
      a.alarm = Math.max(0,a.alarm-dt); a.flash = Math.max(0,a.flash-dt)
      // Suspension dip from a landing, springing back.
      a.dipVel += (-90*a.dip-11*a.dipVel)*dt
      a.dip = clamp(a.dip+a.dipVel*dt,-.22,.08)
      a.lane.along += a.lane.dir*a.speed*vdt
      // Hard floor under the following gap: whatever the frame rate, a car
      // never overlaps the one ahead.
      const after = leaderAhead(a,active)
      if (after && after.gap < 1.25) {
        a.lane.along -= a.lane.dir*(1.25-after.gap)
        a.speed = Math.min(a.speed,after.vehicle.speed)
      }
      a.check -= dt
      if (a.check <= 0) {
        a.check = rand(.6,1.1)
        if (a.speed > 1 && aheadBlocked(a,a.len/2+7)) {
          a.lane = null; a.retry = rand(.4,1.6); a.group.visible = false; continue
        }
      }
      a.yaw = laneYaw(a.lane)+a.swerve*.06*a.lane.dir
      place(a)
      for (const w of a.wheels)
        w.rotation.x += a.speed*vdt/(a.kind==='bus'?.52:.36)
      a.beam.material.opacity = .16*lamp
      const hazard = a.alarm > 0 && Math.sin(elapsed*13) > 0
      for (const tail of a.tails)
        tail.material.color.setHex(hazard||braking?0xff2233:0xaa1122)
      for (const lampMesh of a.lamps)
        lampMesh.material.color.setHex(hazard||a.flash>0?0xffffff:0xfff3c4)
      if (a.lightBar) {
        const on = Math.sin(elapsed*11) > 0
        a.lightBar.children[0].material.color.setHex(on?0xff2233:0x550008)
        a.lightBar.children[1].material.color.setHex(on?0x110044:0x3355ff)
      }
    }
  }
  function shapes() {
    return vehicles.filter(a => a.lane && a.group.visible).map(a => {
      const p = a.group.position, axisX = a.lane.axis==='x'
      return {id:a.id,x:p.x,y:ROAD_Y+a.height/2+(a.dip||0),z:p.z,
        w:axisX?a.len:a.wid,h:a.height,d:axisX?a.wid:a.len,yaw:0,
        vx:axisX?a.lane.dir*a.speed:0,vy:0,vz:axisX?0:a.lane.dir*a.speed,
        tag:'car',grip:false,roof:true}
    })
  }
  return {step,shapes,people,vehicles}
}

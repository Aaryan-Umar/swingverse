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
  let blocked = 0, paved = 0, street = 0, left = 0, right = 0
  for (let i=0;i<samples.length;i++) {
    const s = samples[i]
    if (s.blocked) { blocked++; if (Math.abs(i-mid) <= 3) return false }
    if (s.sidewalk) paved++
    if (s.street) street++
    // Older/sampled-elsewhere corridors may not record sides; treat a
    // missing side as evidenced rather than rejecting the road.
    if (s.left ?? s.street) left++
    if (s.right ?? s.street) right++
  }
  if (blocked > 2) return false
  const pavedShare = paved/samples.length
  if (sidewalk) return pavedShare >= .55
  // A road has street furniture/buildings on BOTH sides along most of
  // its length; open ground/water beside a pavement strip does not,
  // and must not validate as a road leading to nowhere.
  return pavedShare <= .3 && street/samples.length >= .4 &&
    left/samples.length >= .35 && right/samples.length >= .35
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

// Comfortable stopping distance from a speed, reaction time included:
// how far ahead a driver must start braking for something in the road.
export const brakingDistance = (speed,profile={}) =>
  speed*(profile.reaction??.45)+speed*speed/(2*(profile.comfortBrake??3))

// What a vehicle does about the player ahead of it. Pure; step() applies
// the braking/honking/swerving. Braking starts a full comfortable
// stopping distance (plus margin) out, so it reads as a driver reacting,
// not a last-second save; a player standing in front holds the car
// stopped, honking and flashing, rather than being crept into.
export function carReaction({gap,across,speed,cruise=speed,playerHeight,
    red=false,wid=1.95,profile={}}) {
  // In the lane means within the car's width plus a margin: a player on
  // the pavement beside an edge lane must not stop traffic forever.
  const inLane = Math.abs(across) < wid/2+1 && playerHeight < 3.4
  const effGap = inLane && gap > -1 ? Math.max(0,gap) : Infinity
  const brakeZone = brakingDistance(Math.max(speed,cruise*.8),profile)+16
  const standing = inLane && effGap < 10
  return {
    gap:effGap,
    inLane,
    target:red||standing?0
      : effGap < brakeZone
        ? Math.min(cruise,Math.max(0,(effGap-4)*.5))
        : cruise,
    // Honk while closing, and keep honking (rate-limited by the caller)
    // at a player standing in front of a stopped car.
    honk:inLane && effGap < 30 && (speed > 2 || effGap < 11),
    flash:inLane && effGap < 34 && speed > 3,
    stop:standing,
    // Swerve only around a player actually in/near the lane, with room
    // to complete it; step() checks the adjacent space is really clear.
    swerve:Math.abs(across) < 2.3 && gap > 6 && gap < 30 &&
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
export const MAX_PER_LANE = 3 // per validated road+direction; forces spread
export const MAX_PER_AREA = 5 // vehicles within AREA_RADIUS of a spawn
export const AREA_RADIUS = 48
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
// Distances (bumper-agnostic, centre to conflict centreline) for two
// vehicles on crossing axes. Null when they cannot conflict.
export function conflictDistances(self,other) {
  if (self.axis === other.axis) return null
  return {
    selfDist:(other.coord-self.along)*self.dir,
    otherDist:(self.coord-other.along)*other.dir
  }
}
// Intersection right-of-way as a stopping gap to the junction box.
// Lights at real crossings separate the axes in the normal case; this is
// the safety net for turning traffic, amber runners and queues spilling
// through: never enter a box another vehicle is in or is committed to,
// whoever has the light. Priority: already in the box, then earlier
// arrival (ETA), then lower id — so two stopped cars cannot deadlock,
// and a car that has committed is never asked to stop inside the box.
export function intersectionYield(self,other) {
  const c = conflictDistances(self,other)
  if (!c) return Infinity
  const {selfDist,otherDist} = c
  const selfSpeed = self.speed??8, otherSpeed = other.speed??8
  if (selfDist < -(other.wid/2+1.5) || selfDist > 34) return Infinity
  if (otherDist < -(other.len/2+2.5) || otherDist > 46) return Infinity
  const otherInBox = Math.abs(otherDist) < other.len/2+3.2
  const selfInBox = Math.abs(selfDist) < self.len/2+3.2
  if (selfInBox && !otherInBox) return Infinity // committed: clear the box
  const eta = (dist,speed) => dist <= 0?0:dist/Math.max(speed,2.2)
  const etaSelf = eta(selfDist,selfSpeed), etaOther = eta(otherDist,otherSpeed)
  // With a green light, only a vehicle already in the box (or arriving
  // within a blink, i.e. running its red) makes us yield; traffic braking
  // for its own red must not freeze the green flow.
  if (self.lightState === 'green' && !otherInBox && etaOther > .8)
    return Infinity
  const committed = otherInBox ||
    (otherDist < 17 && otherSpeed > 2.5 && etaOther < etaSelf+.25)
  const stoppedTie = selfSpeed < 1.2 && otherSpeed < 1.2 &&
    otherDist < 15 && (otherDist < selfDist-1 ||
      (Math.abs(otherDist-selfDist) <= 1 && other.id < self.id))
  if (!committed && !stoppedTie) return Infinity
  // Bumper gap to the near edge of the box.
  return Math.max(0,selfDist-(other.wid/2+2.4)-self.len/2)
}
export const crossingObstacleGap = intersectionYield

// Left-turn yield: an oncoming vehicle approaching the junction (or the
// player standing in the exit) has right of way over a left turn across
// its path. Returns the stopping gap to the turn entry, or Infinity.
export function leftTurnYield(self,other) {
  if (other.axis !== self.axis || other.dir === self.dir) return Infinity
  if (Math.abs((other.roadCoord??other.coord)-(self.roadCoord??self.coord)) > 6)
    return Infinity
  const dist = (other.along-self.along)*self.dir // oncoming centre ahead
  if (dist < 2 || dist > 46) return Infinity
  const speed = other.speed??8
  if (speed < 1 && dist > 14) return Infinity // queued/stopped clear
  if (dist/Math.max(speed,2.2) > 4.2 && dist > 30) return Infinity
  return 0 // hold at the entry (caller maps this to its stop line)
}

// Lights belong to real crossings, not a fixed 84 m grid: the phase is
// hashed from the node's coordinates so neighbouring junctions are not
// synchronised, and the two axes at one node always alternate with an
// amber + all-red clearance. `dist` is metres to the stop line.
// Not every crossing is signalised: ~65% (hashed from the node) have
// lights; the rest run on intersectionYield right-of-way.
export function nodeSignalised(coord,node) {
  const a = Math.min(coord,node), b = Math.max(coord,node)
  return Math.abs(Math.sin(a*3.7+b*9.1)*24634.63)%1 < .65
}
export function nodeLight({axis,coord,node,elapsed}) {
  // Symmetric in (coord,node) so both axes at one physical junction hash
  // to the same cycle and genuinely alternate.
  const a = Math.min(coord,node), b = Math.max(coord,node)
  const hash = Math.abs(Math.sin(a*12.9898+b*78.233)*43758.5453)%1
  const offset = hash*26+(axis === 'z'?13:0)
  const t = (((elapsed+offset)%26)+26)%26
  return {state:t < 11?'green':t < 12.5?'amber':'red',phase:t}
}

// ---- Lane graph: turns at discovered crossings -------------------------
// Roads are probed against the colliders (see createStreetLife): each
// pooled road records its validated extent and the along-coordinates
// where a cross street was found. That is the lane graph — edges are
// validated road segments, nodes are real crossings — and it is built
// the same way in both cities, whose street plans are not exposed to the
// expansion (Sunset's is a 2.4 MB plan file the island loads privately;
// Manhattan's grid constants live in world/street/map.js). Cars choose
// straight/left/right at nodes, U-turn at dead ends, and never drive
// past a validated extent into a block.
export function chooseTurn(options,u=Math.random()) {
  const weights = {straight:.52,right:.27,left:.21,uturn:0}
  const avail = options.filter(o => weights[o] > 0)
  if (!avail.length) return options.includes('uturn')?'uturn':null
  const total = avail.reduce((s,o) => s+weights[o],0)
  let pickAt = u*total
  for (const o of avail) { pickAt -= weights[o]; if (pickAt <= 0) return o }
  return avail[avail.length-1]
}
const headingVec = (axis,dir) => axis === 'x'?{x:dir,z:0}:{x:0,z:dir}
// Right-hand side of travel (matches rightHandOffset's sign convention).
const rightVec = (axis,dir) => axis === 'x'?{x:0,z:dir}:{x:-dir,z:0}
// Plan a turn as a cubic Bezier from the entry lane to the outgoing
// right-hand lane, with an arc-length sample table. `node` is the
// along-coordinate of the crossing centre on the entry road (for a
// U-turn, where the turn starts). Pure geometry, unit-testable.
export function planTurn({axis,coord,dir,node,turn,laneOffset=1.7}) {
  const h = headingVec(axis,dir), r = rightVec(axis,dir)
  const outHeading = turn === 'right'?r:turn === 'left'?{x:-r.x,z:-r.z}
    : turn === 'uturn'?{x:-h.x,z:-h.z}:h
  const outAxis = outHeading.x !== 0?'x':'z'
  const outDir = outAxis === 'x'?Math.sign(outHeading.x):Math.sign(outHeading.z)
  const radius = turn === 'right'?7.5:turn === 'left'?10.5:6
  let p0,p3,outCoord
  if (turn === 'uturn') {
    outCoord = coord-2*rightHandOffset(axis,dir,laneOffset)
    const start = axis === 'x'?{x:node,z:coord}:{x:coord,z:node}
    p0 = start
    p3 = axis === 'x'?{x:node,z:outCoord}:{x:outCoord,z:node}
  } else if (turn === 'straight') {
    outCoord = coord
    const corner = axis === 'x'?{x:node,z:coord}:{x:coord,z:node}
    p0 = {x:corner.x-h.x*radius,z:corner.z-h.z*radius}
    p3 = {x:corner.x+outHeading.x*radius,z:corner.z+outHeading.z*radius}
  } else {
    outCoord = node+rightHandOffset(outAxis,outDir,laneOffset)
    const corner = axis === 'x'?{x:outCoord,z:coord}:{x:coord,z:outCoord}
    p0 = {x:corner.x-h.x*radius,z:corner.z-h.z*radius}
    p3 = {x:corner.x+outHeading.x*radius,z:corner.z+outHeading.z*radius}
  }
  const p1 = {x:p0.x+h.x*radius*.72,z:p0.z+h.z*radius*.72}
  const p2 = {x:p3.x-outHeading.x*radius*.72,z:p3.z-outHeading.z*radius*.72}
  const samples = []
  let length = 0, prev = null
  for (let i=0;i<=20;i++) {
    const t = i/20, s = 1-t
    const x = s*s*s*p0.x+3*s*s*t*p1.x+3*s*t*t*p2.x+t*t*t*p3.x
    const z = s*s*s*p0.z+3*s*s*t*p1.z+3*s*t*t*p2.z+t*t*t*p3.z
    const dx = 3*s*s*(p1.x-p0.x)+6*s*t*(p2.x-p1.x)+3*t*t*(p3.x-p2.x)
    const dz = 3*s*s*(p1.z-p0.z)+6*s*t*(p2.z-p1.z)+3*t*t*(p3.z-p2.z)
    if (prev) length += Math.hypot(x-prev.x,z-prev.z)
    samples.push({x,z,yaw:Math.atan2(dx,dz),s:length})
    prev = {x,z}
  }
  return {turn,samples,length,laneOffset,
    speedCap:turn === 'right'?4.6:turn === 'left'?5.4:3.2,
    out:{axis:outAxis,coord:outCoord,dir:outDir,
      along:outAxis === 'x'?p3.x:p3.z,roadCoord:node}}
}
export function sampleTurn(path,dist) {
  const d = Math.min(path.length,Math.max(0,dist))
  const samples = path.samples
  let i = 1
  while (i < samples.length-1 && samples[i].s < d) i++
  const a = samples[i-1], b = samples[i]
  const t = b.s > a.s?(d-a.s)/(b.s-a.s):0
  let dyaw = b.yaw-a.yaw
  while (dyaw > Math.PI) dyaw -= Math.PI*2
  while (dyaw < -Math.PI) dyaw += Math.PI*2
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+dyaw*t}
}
// Oriented-box overlap (SAT) with penetration depth/axis: the hard
// no-clipping guarantee at junctions, whatever the yield logic decided.
export function obbPenetration(a,b,margin=.12) {
  const axesOf = o => {
    const s = Math.sin(o.yaw), c = Math.cos(o.yaw)
    return [{x:c,z:-s},{x:s,z:c}] // lateral, longitudinal
  }
  const extents = o => [o.wid/2+margin,o.len/2+margin]
  let best = null
  for (const axis of [...axesOf(a),...axesOf(b)]) {
    const proj = (o,ax) => {
      const [lat,lon] = axesOf(o), [ew,el] = extents(o)
      return ew*Math.abs(lat.x*ax.x+lat.z*ax.z)+
        el*Math.abs(lon.x*ax.x+lon.z*ax.z)
    }
    const centreDist = (b.x-a.x)*axis.x+(b.z-a.z)*axis.z
    const overlap = proj(a,axis)+proj(b,axis)-Math.abs(centreDist)
    if (overlap <= 0) return null
    if (!best || overlap < best.depth)
      best = {depth:overlap,nx:axis.x*Math.sign(centreDist||1),
        nz:axis.z*Math.sign(centreDist||1)}
  }
  return best
}
// Headlight intensity from the atmosphere's lamp level (which already
// folds in night, rain and fog): off/subtle DRL in bright day, ramping
// to full beams + ground pool as it darkens. Flash overrides to full.
export function headlightLevel(lamp,flash=0) {
  const t = Math.min(1,Math.max(0,(lamp-.12)/.55))
  const beam = t*t*(3-2*t)
  return {
    beam:flash > 0?1:beam,
    pool:flash > 0?.9:beam*.85,
    glow:flash > 0?1:.25+.75*beam // lamp lens: dim DRL by day
  }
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
// the cap are excluded entirely. `jitter` (0 in tests) shuffles equally
// loaded lanes so the fleet does not deterministically fill the nearest
// road first; distance only breaks ties within a load band, so traffic
// uses the whole discovered network, not just the player's street.
export function rankSpawnLanes(pool,vehicles,player=null,jitter=0) {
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
      if (load < MAX_PER_LANE) ranked.push({road,dir,load,roadLoad,dist,index,
        shuffle:jitter?Math.random()*jitter:0})
    }
  })
  return ranked.sort((a,b) => a.load-b.load || a.roadLoad-b.roadLoad ||
    (a.dist+a.shuffle)-(b.dist+b.shuffle) || a.index-b.index)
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
  let inArea = 0
  for (const other of others) {
    if (!other.lane) continue
    const o = other.lane, oPos = lanePosition(o)
    const sep2d = Math.hypot(pos.x-oPos.x,pos.z-oPos.z)
    if (sep2d < 13) return false
    if (sep2d < AREA_RADIUS && ++inArea >= MAX_PER_AREA) return false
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
// Best clear spawn along a lane, not the first: maximise the distance to
// the nearest other vehicle (capped, so far-away emptiness does not beat
// a good mid-network spot), with a mild preference for the 70-220 m band
// around the player where traffic is actually seen. This is what stops
// the fleet materialising as one platoon on one street.
export function chooseSpawnAlong(base,others,player=null,clearAt=()=>true,
    jitter=0) {
  let best = null, bestScore = -Infinity
  for (const offset of SPAWN_OFFSETS) {
    const along = base.centre+offset+jitter
    if (!clearAt(along) ||
        !spawnPositionClear({...base,along},others,player)) continue
    const pos = lanePosition({...base,along})
    let nearest = 110
    for (const other of others) {
      if (!other.lane) continue
      const o = lanePosition(other.lane)
      nearest = Math.min(nearest,Math.hypot(pos.x-o.x,pos.z-o.z))
    }
    const playerDist = player?Math.hypot(pos.x-player.x,pos.z-player.z):120
    const band = playerDist < 70?playerDist-70
      : playerDist > 220?220-playerDist:0
    const score = nearest+band*.35+Math.random()*6
    if (score > bestScore) { bestScore = score; best = along }
  }
  return best
}
// How clustered a vehicle is: neighbours within a radius. step() recycles
// a clustered car that is far from the player so dispersion is maintained
// over time, not just at spawn.
export function clusterCount(pos,others,radius=42) {
  let n = 0
  for (const other of others) {
    if (!other.lane) continue
    const o = other.group?.position ?? lanePosition(other.lane)
    if (Math.hypot(pos.x-o.x,pos.z-o.z) < radius) n++
  }
  return n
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

// Shared geometries/materials: 38 people and 15 vehicles must not mean
// hundreds of unique geometries. Every part is a unit shape scaled per
// mesh, and materials are cached by colour/finish, so variety is free.
const unitBox = new T.BoxGeometry(1,1,1)
const unitSphere = new T.SphereGeometry(1,14,10)
const unitCyl = new T.CylinderGeometry(1,1,1,12)
const matCache = new Map()
function mat(color,roughness=.6,metalness=0) {
  const key = `${color}/${roughness}/${metalness}`
  if (!matCache.has(key)) matCache.set(key,
    new T.MeshStandardMaterial({color,roughness,metalness}))
  return matCache.get(key)
}
function part(geo,w,h,d,color,x=0,y=0,z=0,roughness=.6,metalness=0) {
  const m = new T.Mesh(geo,mat(color,roughness,metalness))
  m.scale.set(w,h,d); m.position.set(x,y,z); return m
}
const box = (w,h,d,color,x=0,y=0,z=0) => part(unitBox,w,h,d,color,x,y,z,.5,.12)

// A pedestrian's appearance as data: human proportions and variety
// (height/build, skin, hair style/colour, top/bottom/shoe colours,
// dress/hat/bag) chosen from seeded rolls so it is unit-testable and
// every civilian reads as a person, not a capsule.
const skinTones = [0x5c3a21,0x8d5524,0xa0663a,0xc68642,0xe0ac69,0xf1c27d,0xffdbac]
const hairColours = [0x111111,0x2a1a12,0x3b2314,0x6b4423,0x9a6b3f,0xc9a86a,0xb8b0a4,0x7a2e1d]
const topColours = [0x334155,0x7f1d1d,0x14532d,0x713f12,0x1e3a5f,0x581c87,
  0x0f766e,0x9a3412,0xe5e7eb,0x111827,0xb45309,0x065f46,0x9d174d,0x1d4ed8]
const bottomColours = [0x1f2937,0x111827,0x374151,0x1e3a5f,0x44403c,0x292524,0x713f12]
export function personSpec(rolls) {
  const r = i => rolls[i%rolls.length]
  const pickFrom = (list,i) => list[Math.floor(r(i)*list.length)%list.length]
  return {
    height:1.58+r(0)*.3,          // 1.58-1.88 m
    build:.88+r(1)*.34,           // slim to broad
    skin:pickFrom(skinTones,2),
    hair:pickFrom(hairColours,3),
    hairStyle:['crop','crop','long','bun','bald','hat','cap'][Math.floor(r(4)*7)%7],
    top:pickFrom(topColours,5),
    bottom:pickFrom(bottomColours,6),
    shoes:pickFrom([0x111111,0xe5e7eb,0x7f1d1d,0x1d4ed8,0x44403c],7),
    dress:r(8) < .22,
    bag:r(9) < .35,
    stoop:r(10) < .14?.12:0       // a few older walkers
  }
}

export function makePerson(detailed=true) {
  const spec = personSpec(Array.from({length:11},()=>Math.random()))
  const g = new T.Group(), b = spec.build
  const hipY = .88, shoulderY = 1.4
  // Hips + tapered torso + shoulders: a clothed human trunk, not a slab.
  g.add(part(unitBox,.34*b,.2,.22,spec.dress?spec.top:spec.bottom,0,hipY,0,.75))
  const torso = part(unitCyl,.44*b,.56,.27,spec.top,0,1.16,0,.8)
  g.add(torso)
  if (spec.dress) { // skirt flare to the knees
    const skirt = new T.Mesh(new T.CylinderGeometry(.2*b,.34*b,.5,12),
      mat(spec.top,.85))
    skirt.position.y = .66; g.add(skirt)
  }
  if (spec.bag && detailed)
    g.add(part(unitBox,.3,.36,.12,pick(topColours),.3*b,1.02,-.05,.85))
  // Head group so it can look at the player independently of the body.
  const head = new T.Group(); head.position.y = 1.46; g.add(head)
  head.add(part(unitCyl,.09,.12,.09,spec.skin,0,.01,0,.65)) // neck
  head.add(part(unitSphere,.21,.26,.23,spec.skin,0,.17,0,.6)) // skull/face
  if (detailed) // eyes as one dark strip (reads as eyes/sunglasses)
    head.add(part(unitBox,.11,.03,.02,0x14100c,0,.19,.105,.4))
  const hairMat = mat(spec.hair,.92)
  if (spec.hairStyle === 'crop' || spec.hairStyle === 'bun' ||
      spec.hairStyle === 'long') {
    const cap = new T.Mesh(
      new T.SphereGeometry(.118,14,9,0,Math.PI*2,0,Math.PI*.58),hairMat)
    cap.scale.set(1,1.22,1.08); cap.position.set(0,.185,-.012); head.add(cap)
  }
  if (spec.hairStyle === 'bun')
    head.add(part(unitSphere,.11,.11,.11,spec.hair,0,.3,-.1,.92))
  if (spec.hairStyle === 'long')
    head.add(part(unitBox,.2,.42,.07,spec.hair,0,-.02,-.105,.92))
  if (spec.hairStyle === 'hat') {
    head.add(part(unitCyl,.3,.03,.3,spec.top,0,.27,0,.85))
    head.add(part(unitCyl,.2,.13,.2,spec.top,0,.33,0,.85))
  }
  if (spec.hairStyle === 'cap') {
    const cap = new T.Mesh(
      new T.SphereGeometry(.12,14,8,0,Math.PI*2,0,Math.PI*.5),mat(spec.top,.85))
    cap.scale.set(1,1.1,1.05); cap.position.y = .2; head.add(cap)
    head.add(part(unitBox,.16,.02,.14,spec.top,0,.24,.15,.85)) // brim
  }
  // Jointed limbs: thigh+shin+shoe, upper arm+forearm+hand. Low quality
  // drops the second segment (and face/bag) to save draw calls.
  const legs = [], arms = []
  for (const side of [-1,1]) {
    const hip = new T.Group(); hip.position.set(side*.1*b,hipY,0); g.add(hip)
    hip.add(part(unitBox,.15*b,.46,.17,spec.dress?spec.skin:spec.bottom,
      0,-.22,0,.8))
    let knee = null
    if (detailed) {
      knee = new T.Group(); knee.position.y = -.44; hip.add(knee)
      knee.add(part(unitBox,.12*b,.42,.14,spec.dress?spec.skin:spec.bottom,
        0,-.2,0,.8))
      knee.add(part(unitBox,.12,.07,.26,spec.shoes,0,-.42,.05,.55))
    } else {
      hip.add(part(unitBox,.12,.07,.26,spec.shoes,0,-.85,.05,.55))
    }
    legs.push({hip,knee})
    const shoulder = new T.Group()
    shoulder.position.set(side*.25*b,shoulderY-.04,0); g.add(shoulder)
    shoulder.add(part(unitBox,.11*b,.32,.13,spec.top,0,-.15,0,.8))
    let elbow = null
    if (detailed) {
      elbow = new T.Group(); elbow.position.y = -.31; shoulder.add(elbow)
      elbow.add(part(unitBox,.095*b,.28,.11,spec.skin,0,-.13,0,.65))
      elbow.add(part(unitSphere,.09,.11,.09,spec.skin,0,-.3,0,.65))
    } else {
      shoulder.add(part(unitSphere,.09,.11,.09,spec.skin,0,-.36,0,.65))
    }
    arms.push({shoulder,elbow})
  }
  const phone = box(.09,.16,.03,0x0a0a0a,.3,1.52,.24)
  phone.visible = false; g.add(phone)
  const flash = new T.Mesh(new T.SphereGeometry(.09,8,6),
    new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0}))
  flash.position.set(.3,1.58,.32); g.add(flash)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,legs,arms,head,torso,phone,flash,spec}
}

// Headlight beam: a cone along +z from the lamp, vertex-colour faded to
// black at the far end (additive blending turns that into falloff, no
// hard-edged solid cone), plus a radial-faded ground pool ellipse where
// the beams land. One shared geometry/material for the whole fleet;
// intensity is set once per frame from headlightLevel().
function fadedCone() {
  const geo = new T.CylinderGeometry(1.6,.15,11,14,6,true)
  geo.rotateX(Math.PI/2) // +y (wide end) -> +z, away from the lamp
  geo.translate(0,0,5.5)
  const pos = geo.attributes.position, colours = []
  for (let i=0;i<pos.count;i++) {
    const t = Math.min(1,Math.max(0,pos.getZ(i)/11))
    const fade = Math.pow(1-t,1.6)*.55
    colours.push(fade,fade*.92,fade*.72)
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colours,3))
  return geo
}
function fadedDisc() {
  const geo = new T.CircleGeometry(1,22)
  const pos = geo.attributes.position, colours = []
  for (let i=0;i<pos.count;i++) {
    const r = Math.min(1,Math.hypot(pos.getX(i),pos.getY(i)))
    const fade = Math.pow(1-r,1.8)*.8
    colours.push(fade,fade*.92,fade*.7)
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colours,3))
  geo.rotateX(-Math.PI/2)
  return geo
}
const beamGeo = fadedCone(), poolGeo = fadedDisc()
const beamMat = new T.MeshBasicMaterial({vertexColors:true,transparent:true,
  opacity:0,blending:T.AdditiveBlending,depthWrite:false,
  side:T.DoubleSide,fog:false})
const poolMat = new T.MeshBasicMaterial({vertexColors:true,transparent:true,
  opacity:0,blending:T.AdditiveBlending,depthWrite:false,fog:false})
const glassMat = new T.MeshStandardMaterial({color:0x101820,roughness:.25,
  metalness:.3,transparent:true,opacity:.82})

export function makeVehicle(kind) {
  const g = new T.Group()
  const bus = kind === 'bus'
  const len = bus?10.5:4.7, wid = bus?2.55:1.95, bodyY = bus?1.55:.78
  const colour = kind==='taxi'?0xf7b500:kind==='police'?0xf3f4f6:kind==='bus'?0x2563eb:pick(carColours)
  g.add(box(wid,bus?2.5:.72,len,colour,0,bodyY,0))
  const cabin = new T.Mesh(unitBox,glassMat)
  if (!bus) { cabin.scale.set(wid*.88,.62,len*.48); cabin.position.set(0,1.28,-.15) }
  else { cabin.scale.set(wid+.04,.85,len*.9); cabin.position.set(0,2.05,0) }
  g.add(cabin)
  // A driver behind the glass, head free to turn toward the player.
  const driverHead = new T.Group()
  const seatX = bus?.62:.44, seatY = bus?1.95:1.18, seatZ = bus?len*.36:.42
  g.add(part(unitBox,.42,.5,.24,pick(topColours),seatX,seatY-.32,seatZ,.85))
  driverHead.position.set(seatX,seatY,seatZ)
  driverHead.add(part(unitSphere,.2,.25,.22,pick(skinTones),0,.12,0,.6))
  driverHead.add(part(unitSphere,.21,.14,.23,pick(hairColours),0,.22,-.02,.92))
  g.add(driverHead)
  if (kind === 'taxi') g.add(box(.72,.24,.34,0x111111,0,1.78,-.15))
  let lightBar = null
  if (kind === 'police') {
    g.add(box(wid*.96,.34,len*.2,0x111827,0,.82,-len*.28))
    lightBar = new T.Group()
    const red = new T.Mesh(unitBox,new T.MeshBasicMaterial({color:0xff2233}))
    red.scale.set(.5,.18,.34); red.position.set(-.3,1.72,-.15)
    const blue = new T.Mesh(unitBox,new T.MeshBasicMaterial({color:0x2244ff}))
    blue.scale.set(.5,.18,.34); blue.position.set(.3,1.72,-.15)
    lightBar.add(red,blue); g.add(lightBar)
  }
  const wheels = []
  for (const x of [-wid/2,wid/2]) for (const z of [-len*.34,len*.34]) {
    const w = part(unitCyl,bus?1.04:.72,.28,bus?1.04:.72,0x0a0a0c,x,bus?.52:.36,z,.92)
    w.rotation.z = Math.PI/2; g.add(w); wheels.push(w)
  }
  const lamps = [], tails = [], beams = []
  for (const side of [-1,1]) {
    const lamp = new T.Mesh(unitSphere,
      new T.MeshBasicMaterial({color:0xfff3c4}))
    lamp.scale.set(.26,.2,.14)
    lamp.position.set(side*wid*.34,bus?1:.78,len/2+.02); g.add(lamp); lamps.push(lamp)
    const tail = new T.Mesh(unitBox,new T.MeshBasicMaterial({color:0xaa1122}))
    tail.scale.set(.3,.13,.05)
    tail.position.set(side*wid*.34,bus?1:.82,-len/2-.02); g.add(tail); tails.push(tail)
    // Beam starts at the lamp lens, tilted down so its far end meets the
    // ground pool; as a child of the car it follows yaw through turns.
    const beam = new T.Mesh(beamGeo,beamMat.clone())
    beam.position.set(side*wid*.34,bus?1:.78,len/2)
    beam.rotation.x = .048
    g.add(beam); beams.push(beam)
  }
  const pool = new T.Mesh(poolGeo,poolMat.clone())
  pool.scale.set(wid*1.5,1,6.2)
  pool.position.set(0,.045,len/2+4.9)
  pool.renderOrder = 2
  g.add(pool)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,wheels,beams,pool,driverHead,lightBar,lamps,tails,kind,
    beamMat:beams[0].material,poolMat:pool.material,
    len,wid,height:bus?2.9:1.62}
}

export function createStreetLife(ctx,{motor,settings}) {
  const geo = motor.geo, nearby = []
  const people = [], vehicles = []
  let honkCooldown = 0, audio = null, elapsed = 0, searches = 0
  let lastCarSearch = -9, probeBudget = 0, dispersionTimer = 0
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
    let left = false, right = false
    for (const s of shapes) {
      const kind = classifyGroundShape(s)
      if (!kind) continue
      street = true
      const centreAcross = axis==='x'?s.z:s.x
      if (centreAcross < coord-1) left = true
      if (centreAcross > coord+1) right = true
      if (geo.overlap(s,x,z,.45)) {
        if (kind === 'blocker') blocked = true
        else sidewalk = true
      }
    }
    return {blocked,sidewalk,street,left,right}
  }
  function corridor(axis,coord,along,sidewalk) {
    const samples = []
    for (let d=-54;d<=54;d+=9) samples.push(sample(axis,coord,along+d))
    return corridorVerdict(samples,sidewalk)
  }
  // ---- Lane graph probing ---------------------------------------------
  // A pooled car road is a graph edge: its validated extent along its
  // axis and the crossings (nodes) found along it, probed incrementally
  // against the colliders within a per-frame sample budget. A crossing
  // is where asphalt continues on BOTH sides across the road (points
  // 12-18 m out along the cross street); inside a block those points
  // are buildings/pavement. Turn targets are corridor-validated before
  // use, so a false node can cause at most a straight-on, never a drive
  // into a block. Diagonal/bending streets end the probed extent where
  // the axis corridor stops validating: the car turns at the last node
  // or U-turns there instead of leaving the road.
  function newRoad(axis,coord,centre) {
    return {axis,coord,centre,sidewalk:false,crossings:[],
      probedMin:centre,probedMax:centre,extentMin:centre,extentMax:centre,
      endMin:false,endMax:false,missMin:0,missMax:0,
      clearMin:centre,clearMax:centre,
      laneOffset:{},turnCache:new Map()}
  }
  function roadInUse(road) {
    return vehicles.some(v => v.lane?.road === road)
  }
  function getOrCreateRoad(axis,coord,centre) {
    const pool = pools.car
    let road = pool.find(l => l.axis === axis &&
      Math.abs(l.coord-coord) < 4 && Math.abs(l.centre-centre) < 90)
    if (road) return road
    road = newRoad(axis,coord,centre)
    pool.push(road)
    while (pool.length > 22) {
      const i = pool.findIndex(l => l !== road && !roadInUse(l))
      if (i < 0) break
      pool.splice(i,1)
    }
    return road
  }
  function crossClearAt(road,along) {
    // Points along the would-be cross street must be clear asphalt WITH
    // street evidence beside them: empty ground beyond the city edge is
    // clear too, and must not invent crossings.
    const crossAxis = road.axis === 'x'?'z':'x'
    for (const side of [-1,1]) {
      let clear = false
      for (const d of [12,18]) {
        if (probeBudget-- <= 0) return false
        const s = sample(crossAxis,along,road.coord+side*d)
        if (!s.blocked && !s.sidewalk && s.street &&
            (s.left || s.right)) { clear = true; break }
      }
      if (!clear) return false
    }
    return true
  }
  function probeRoad(road,dir,target) {
    // Probe from the known frontier toward target (an along-coordinate).
    let guard = 0
    while (probeBudget > 10 && guard++ < 40) {
      const frontier = dir > 0?road.probedMax:road.probedMin
      if ((target-frontier)*dir <= 0) return
      if (dir > 0?road.endMax:road.endMin) return
      const next = frontier+dir*5
      probeBudget--
      const s = sample(road.axis,road.coord,next)
      const isRoad = !s.blocked && !s.sidewalk && s.street
      if (dir > 0) road.probedMax = next; else road.probedMin = next
      if (!isRoad) {
        const miss = dir > 0?++road.missMax:++road.missMin
        if (miss >= 2) { // road really ends/bends away here; the extent
          // is the last point proven clear, never the first missed one
          if (dir > 0) { road.endMax = true; road.extentMax = road.clearMax }
          else { road.endMin = true; road.extentMin = road.clearMin }
        }
        continue
      }
      if (dir > 0) { road.missMax = 0; road.extentMax = road.clearMax = next }
      else { road.missMin = 0; road.extentMin = road.clearMin = next }
      if (!road.crossings.some(c => Math.abs(c-next) < 10) &&
          crossClearAt(road,next)) {
        // Refine the node centre: mean of the clear scan window.
        let sum = 0, n = 0
        for (let d=-7.5;d<=7.5;d+=2.5)
          if (crossClearAt(road,next+d)) { sum += next+d; n++ }
        road.crossings.push(n?sum/n:next)
        road.crossings.sort((a,b) => a-b)
      }
    }
  }
  // Next node ahead of a car: nearest crossing, or the validated end of
  // the road (dead end) if that comes first / there is no crossing.
  function nextNode(agent) {
    const lane = agent.lane, road = lane.road
    if (!road) return null
    let best = null
    for (const c of road.crossings) {
      const dist = (c-lane.along)*lane.dir
      if (dist > 3 && (!best || dist < best.dist))
        best = {along:c,dist,crossing:true}
    }
    const endKnown = lane.dir > 0?road.endMax:road.endMin
    if (endKnown) {
      const end = lane.dir > 0?road.extentMax:road.extentMin
      const dist = (end-lane.along)*lane.dir
      if (!best || dist < best.dist+6)
        best = {along:end,dist:Math.max(0,dist),crossing:false}
    }
    return best
  }
  // Is a turn at this node onto a real road? Corridor-validate the
  // outgoing lane (and its outer edge) around the junction; cached.
  function validateTurn(agent,node,turn) {
    const lane = agent.lane, road = lane.road
    const key = `${Math.round(node)}:${turn}`
    if (road?.turnCache.has(key)) return road.turnCache.get(key)
    let result = null
    for (const offset of [lane.laneOffset||1.7,1.3,.9]) {
      const path = planTurn({axis:lane.axis,coord:lane.coord,dir:lane.dir,
        node,turn,laneOffset:offset})
      if (turn === 'uturn') { result = path; break }
      const side = Math.sign(rightHandOffset(path.out.axis,path.out.dir,1))
      const centre = lane.roadCoord??lane.coord
      if (corridor(path.out.axis,path.out.coord,centre,false) &&
          corridor(path.out.axis,path.out.coord+side*1.05,centre,false)) {
        result = path; break
      }
    }
    road?.turnCache.set(key,result)
    return result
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
      const across = (step%2?1:-1)*Math.ceil(step/2)*5+rand(-1.6,1.6)
      const coord = baseAcross+across
      const along = baseAlong+(Math.random()<.5?-1:1)*rand(55,240)
      if (!corridor(axis,coord,along,sidewalk)) continue
      const lane = {axis,coord,along,centre:along,sidewalk,
        dir:Math.random()<.5?-1:1,offset:0}
      if (sidewalk) {
        const pool = pools.ped
        pool.push({...lane})
        if (pool.length > 10) pool.shift()
      } else {
        // Register as a graph edge (deduplicated) for probing/routing.
        lane.road = getOrCreateRoad(lane.axis,lane.coord,lane.centre)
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
      if (Math.hypot(p.x-player.x,p.z-player.z) > 260 &&
          !roadInUse(l)) { pool.splice(i,1); continue }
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
    const made = makePerson(!ctx.low && people.length < 20)
    const agent = {...made,lane:null,speed:rand(1.1,1.9),phase:rand(0,9),
      react:0,photo:0,gather:0,wave:0,dodge:0,cheer:0,look:0,hop:0,
      personality:Math.random(),slot:rand(0,Math.PI*2),
      scale:made.spec.height/1.72,
      yaw:0,headYaw:0,free:null,retry:0,check:rand(.2,.9),dodgeDir:1}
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
      turn:null,plan:null,stuck:0,honkCd:rand(0,2),startle:0,swerveClear:0,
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
      if (Math.hypot(p.x-player.x,p.z-player.z) > 380 &&
          !roadInUse(pool[i])) pool.splice(i,1)
    }
    const ranked = rankSpawnLanes(pool,vehicles,player,160)
    const wantRoad = !pool.length || !ranked.length || ranked[0].load >= 2 ||
      (pool.length < 8 && Math.random() < .6)
    if (wantRoad && searches < 2 && elapsed-lastCarSearch > .7) {
      lastCarSearch = elapsed
      findLane(player,false)
    }
    // A new driver each time a vehicle (re)enters the area.
    agent.profile = vehicleProfile(agent.kind,Math.random(),Math.random())
    agent.cruise = agent.profile.cruise
    agent.phase = rand(0,9)
    const others = vehicles.filter(v => v !== agent && v.lane && v.group.visible)
    for (const {road,dir} of rankSpawnLanes(pool,vehicles,player,160).slice(0,8)) {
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
      const along = chooseSpawnAlong(base,others,player,
        at => { const s = sample(road.axis,coord,at)
          const ahead = sample(road.axis,coord,at+dir*agent.len/2)
          const behind = sample(road.axis,coord,at-dir*agent.len/2)
          return !s.blocked && !s.sidewalk && s.street &&
            !ahead.blocked && !behind.blocked },
        rand(-6,6))
      if (along === null) continue
      agent.lane = {axis:road.axis,coord,roadCoord:road.coord,along,
        centre:road.centre,sidewalk:false,dir,offset:0,laneOffset:offset,road}
      const leader = leaderAhead(agent,others)
      agent.speed = spawnSpeed(agent.cruise,
        leader?leader.gap:Infinity,leader?leader.vehicle.speed:0,agent.profile)
      agent.accel = 0; agent.holdTime = 0; agent.launchTimer = null
      agent.turn = agent.plan = null; agent.stuck = 0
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
    elapsed += dt; honkCooldown -= dt; searches = 0; probeBudget = 130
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
      const on = roofContact(player,{x:p.x,z:p.z,
        axis:Math.abs(Math.sin(a.yaw)) > Math.abs(Math.cos(a.yaw))?'x':'z',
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
          const blocked = aheadBlocked(a,4.5)
          // At a corner, turn onto the cross pavement if it validates
          // (sometimes even when not blocked, for natural routes);
          // otherwise turn back. Never walk into a building.
          if ((blocked || Math.random() < .22) && probeBudget > 30) {
            probeBudget -= 26
            const newAxis = a.lane.axis === 'x'?'z':'x'
            let turned = false
            for (const shift of [0,3,-3,6,-6]) {
              const coord = a.lane.along+shift
              if (corridor(newAxis,coord,a.lane.coord,true)) {
                a.lane = {axis:newAxis,coord,along:a.lane.coord,
                  centre:a.lane.coord,sidewalk:true,
                  dir:Math.random() < .5?-1:1,offset:0}
                turned = true; break
              }
            }
            if (!turned && blocked) a.lane.dir *= -1
          } else if (blocked) a.lane.dir *= -1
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
      a.phase += dt*(1.6+speed*2.6)
      const stride = Math.min(1,speed/1.4)
      const swing = Math.sin(a.phase)*stride*.52
      a.legs[0].hip.rotation.x = swing; a.legs[1].hip.rotation.x = -swing
      if (a.legs[0].knee) { // knees bend as the leg swings through
        a.legs[0].knee.rotation.x = Math.max(0,-Math.cos(a.phase))*stride*.75
        a.legs[1].knee.rotation.x = Math.max(0,Math.cos(a.phase))*stride*.75
      }
      const waveArm = a.wave > 0 || a.cheer > 0
      a.arms[0].shoulder.rotation.x = a.photo>0?-2.35:a.dodge>0?-2.2:-swing*.78
      a.arms[1].shoulder.rotation.x = a.photo>0?-2.35:a.dodge>0?-2.2:swing*.78
      if (a.arms[0].elbow) {
        a.arms[0].elbow.rotation.x = a.photo>0?-.25:-.32-Math.max(0,swing)*.55
        a.arms[1].elbow.rotation.x = a.photo>0?-.25:-.32-Math.max(0,-swing)*.55
        if (waveArm) a.arms[1].elbow.rotation.z =
          Math.sin(elapsed*10+a.phase)*.55
        else a.arms[1].elbow.rotation.z = 0
      }
      a.arms[0].shoulder.rotation.z = a.cheer>0?-2.65+Math.sin(elapsed*9+a.phase)*.3:.07
      a.arms[1].shoulder.rotation.z = waveArm?2.65:-.07
      // Head tracks the player when interested, else faces travel with
      // the body's slight bob/roll and any stoop.
      let headTarget = 0
      if (a.look > 0 || a.dodge > 0 || a.photo > 0 || a.react > 0 ||
          a.gather > 0 || a.cheer > 0) {
        let d = toPlayer-a.yaw
        while (d > Math.PI) d -= Math.PI*2
        while (d < -Math.PI) d += Math.PI*2
        headTarget = clamp(d,-1.05,1.05)
      }
      a.headYaw += clamp(headTarget-a.headYaw,-5*dt,5*dt)
      a.head.rotation.y = a.headYaw
      a.head.rotation.x = a.spec.stoop*.6
      a.torso.rotation.x = a.spec.stoop+speed*.035
      a.group.rotation.z = Math.sin(a.phase)*stride*.035
      a.hop = (a.cheer>0?Math.abs(Math.sin(a.cheer*8))*.16
        : a.react>0?Math.abs(Math.sin(a.react*9))*.1:0)
        +Math.abs(Math.cos(a.phase))*stride*.008
      a.phone.visible = a.photo > 0
      a.flash.visible = a.photo > 1.25
      a.flash.material.opacity = a.photo>1.25?.95:0
      place(a)
    }

    // Cap the dynamics step so a frame hitch cannot tunnel a car through
    // the vehicle ahead; lights/timers still run on real elapsed time.
    const vdt = Math.min(dt,1/20)
    const active = vehicles.slice(0,counts.traffic)
      .filter(v => v.lane && v.group.visible)
    // Dispersion maintained over time: a clustered car far from the
    // player is recycled to a quieter road (out of sight, so no pop).
    dispersionTimer -= dt
    if (dispersionTimer <= 0) {
      dispersionTimer = 1.6
      for (const a of active) {
        const p = a.group.position
        if (Math.hypot(p.x-player.x,p.z-player.z) > 150 &&
            clusterCount(p,active.filter(v => v !== a)) >= 4) {
          a.lane = null; a.turn = a.plan = null
          a.retry = rand(.2,.9); a.group.visible = false
          break
        }
      }
    }
    // A car past halfway through a turn belongs to its outgoing lane for
    // following/yield purposes, so traffic on the exit road brakes for
    // it instead of driving into it.
    const effectiveLane = v => {
      if (!v.turn || v.turn.dist < v.turn.path.length*.45) return v.lane
      const out = v.turn.path.out, p = v.group.position
      return {...v.lane,axis:out.axis,coord:out.coord,dir:out.dir,
        along:out.axis === 'x'?p.x:p.z}
    }
    const activeEff = active.map(v => ({...v,lane:effectiveLane(v)}))
    for (let i=0;i<vehicles.length;i++) {
      const a = vehicles[i]
      const want = i < counts.traffic
      if (!want) { // release the lane so a density rise respawns cleanly
        a.group.visible = false
        if (a.lane) { a.lane = null; a.turn = a.plan = null; a.retry = rand(.2,1.2) }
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
      if (dist > 360) { // only ever despawn far out of sight
        a.lane = null; a.turn = a.plan = null
        a.retry = rand(.4,1.6); a.group.visible = false; continue
      }
      const lane = a.lane, road = lane.road
      // Keep the graph probed well ahead of this car, and the road's
      // spawn centre roughly where its traffic is.
      if (road && !a.turn) {
        // Spawned beyond the probed frontier: start probing from here,
        // not from wherever the road was first validated.
        if (lane.dir > 0 && road.probedMax < lane.along-15) {
          road.probedMax = lane.along-15
          road.extentMax = Math.max(road.extentMax,lane.along)
        }
        if (lane.dir < 0 && road.probedMin > lane.along+15) {
          road.probedMin = lane.along+15
          road.extentMin = Math.min(road.extentMin,lane.along)
        }
        probeRoad(road,lane.dir,lane.along+lane.dir*150)
        if (Math.abs(lane.along-road.centre) > 220) road.centre = lane.along
      }
      const node = a.turn?null:nextNode(a)
      // Decide the manoeuvre at the next node once it is in range:
      // straight/left/right at a crossing (validated exits only),
      // U-turn at a dead end. Never drive past the validated extent.
      if (node && node.dist < 62 &&
          (!a.plan || Math.abs(a.plan.node-node.along) > 1)) {
        a.plan = null
        if (node.crossing) {
          const options = [], paths = {}
          const endKnown = lane.dir > 0?road.endMax:road.endMin
          const endDist = endKnown
            ? ((lane.dir > 0?road.extentMax:road.extentMin)-lane.along)*lane.dir
            : Infinity
          if (endDist > node.dist+20) options.push('straight')
          for (const turn of ['right','left']) {
            paths[turn] = validateTurn(a,node.along,turn)
            if (paths[turn]) options.push(turn)
          }
          const choice = chooseTurn(options)
          if (choice === 'straight')
            a.plan = {node:node.along,crossing:true,turn:choice,path:null}
          else if (choice)
            a.plan = {node:node.along,crossing:true,turn:choice,
              path:paths[choice]}
          else { // no validated exit: U-turn before the junction
            const at = lane.along+lane.dir*6
            a.plan = {node:node.along,crossing:true,turn:'uturn',
              path:planTurn({axis:lane.axis,coord:lane.coord,dir:lane.dir,
                node:at,turn:'uturn',laneOffset:lane.laneOffset||1.7})}
          }
        } else {
          const at = node.along-lane.dir*(a.len/2+3.5)
          a.plan = {node:node.along,crossing:false,turn:'uturn',
            path:planTurn({axis:lane.axis,coord:lane.coord,dir:lane.dir,
              node:at,turn:'uturn',laneOffset:lane.laneOffset||1.7})}
        }
        if (a.plan?.path) {
          const s0 = a.plan.path.samples[0]
          a.plan.entryAlong = lane.axis === 'x'?s0.x:s0.z
        }
      }
      if (a.plan?.turn === 'straight' && node && node.dist < -12) a.plan = null
      // Player reaction from the car's actual position/heading, so it
      // works mid-turn too. `across` is converted to lane-offset units.
      const heading = {x:Math.sin(a.yaw),z:Math.cos(a.yaw)}
      const dxp = player.x-p.x, dzp = player.z-p.z
      const ahead = dxp*heading.x+dzp*heading.z-a.len/2
      const acrossRight = dxp*-heading.z+dzp*heading.x
      const across = acrossRight*
        Math.sign(rightHandOffset(lane.axis,lane.dir,1))-(a.swerve||0)
      const react = carReaction({gap:ahead,across,speed:a.speed,
        cruise:a.cruise,playerHeight,wid:a.wid,profile:a.profile})
      // Tightest obstacle wins, each with its own stopping gap: player,
      // node light, crossing traffic, left-turn/U-turn yield, blocked
      // exit, pedestrian in the road.
      let obstacle = {gap:react.gap,minGap:3.8}
      const consider = (gap,minGap) => {
        if (gap < obstacle.gap) obstacle = {gap,minGap}
      }
      let lightState = null, holdTurn = false
      if (node?.crossing && node.dist < 75 &&
          nodeSignalised(lane.roadCoord??lane.coord,node.along)) {
        const light = nodeLight({axis:lane.axis,
          coord:lane.roadCoord??lane.coord,node:node.along,elapsed})
        lightState = light.state
        const gap = lightObstacleGap(
          {state:light.state,dist:Math.max(0,node.dist-8.5)},
          a.speed,a.profile)
        if (gap < 7) holdTurn = true
        consider(gap,1.3)
      }
      const self = {...lane,len:a.len,wid:a.wid,id:a.id,speed:a.speed,lightState}
      let oncomingAvoid = 0, oncomingCrawl = Infinity
      for (const other of activeEff) {
        if (other.id === a.id || !other.lane) continue
        const o = other.lane
        if (!a.turn) {
          const otherLight = o.axis !== lane.axis &&
              nodeSignalised(o.roadCoord??o.coord,lane.roadCoord??lane.coord)
            ? nodeLight({axis:o.axis,coord:o.roadCoord??o.coord,
                node:lane.roadCoord??lane.coord,elapsed}).state : null
          const cross = intersectionYield(self,
            {...o,len:other.len,wid:other.wid,id:other.id,
             speed:other.speed,lightState:otherLight})
          if (cross < 7) holdTurn = true
          consider(cross,1.6)
          // Left turn across oncoming traffic: yield at the entry.
          if (a.plan?.turn === 'left' && node && node.dist < 42 &&
              leftTurnYield(self,{...o,speed:other.speed}) !== Infinity) {
            holdTurn = true
            consider(Math.max(0,node.dist-9.5),1.2)
          }
          // U-turn: only into a clear opposite lane.
          if (a.plan?.turn === 'uturn' && o.axis === lane.axis &&
              o.dir !== lane.dir &&
              Math.abs((o.roadCoord??o.coord)-(lane.roadCoord??lane.coord)) < 6) {
            const gap = (o.along-lane.along)*lane.dir
            if (gap > -4 && gap < 34 && other.speed > 1) {
              holdTurn = true
              consider(Math.max(0,(a.plan.entryAlong-lane.along)*lane.dir),1.2)
            }
          }
          // Blocked exit: do not enter the junction if the outgoing
          // lane is queued back to the exit point.
          if (a.plan?.path && a.plan.turn !== 'uturn' && node &&
              node.dist < 42) {
            const out = a.plan.path.out
            if (o.axis === out.axis && o.dir === out.dir &&
                Math.abs(o.coord-out.coord) < 2.4) {
              const exitGap = (o.along-out.along)*out.dir-
                (a.len+other.len)/2
              if (exitGap > -a.len && exitGap < 4) {
                holdTurn = true
                consider(Math.max(0,node.dist-9.5),1.2)
              }
            }
          }
        }
        if (o.axis === lane.axis && o.dir !== lane.dir &&
            Math.abs(o.coord-lane.coord) < 2) {
          const gap = (o.along-lane.along)*lane.dir-(a.len+other.len)/2
          if (gap > -other.len && gap < 35) {
            // Narrow street squeeze-past: slow and shift over, never a
            // head-on standstill neither driver can resolve.
            oncomingCrawl = 2.5
            oncomingAvoid = o.coord >= lane.coord?-1:1
          }
        }
      }
      // Pedestrians in the road (gathering crowd, dodging) stop traffic.
      for (const person of people) {
        if (!person.lane || !person.group.visible) continue
        const q = person.group.position
        const pAhead = (q.x-p.x)*heading.x+(q.z-p.z)*heading.z-a.len/2
        if (pAhead < 0 || pAhead > 24) continue
        const pAcross = (q.x-p.x)*-heading.z+(q.z-p.z)*heading.x
        if (Math.abs(pAcross) < 1.7) consider(pAhead,2.4)
      }
      const leader = leaderAhead(a.turn
        ? {...a,lane:effectiveLane(a)} : a,activeEff)
      const cruise = a.cruise*(1+.035*Math.sin(elapsed*.07+a.phase))
      // Speed caps: turn approach/execution, alarm/startle stop, roof
      // rider crawl, narrow-street squeeze.
      let speedCap = Math.min(oncomingCrawl,a === roofCar?3.5:Infinity)
      if (a.alarm > 0 || a.startle > 0) speedCap = 0
      if (a.turn) speedCap = Math.min(speedCap,a.turn.path.speedCap)
      else if (a.plan?.path) {
        const toEntry = Math.max(0,(a.plan.entryAlong-lane.along)*lane.dir)
        speedCap = Math.min(speedCap,Math.sqrt(
          a.plan.path.speedCap**2+2*2.1*toEntry))
        // Too fast to make the turn entry (late discovery): brake to a
        // stop at the entry rather than overshooting into the junction
        // or the dead-end wall; the turn then starts from rest.
        if (a.speed > a.plan.path.speedCap+2.5 &&
            toEntry < brakingDistance(a.speed,a.profile))
          consider(toEntry,1)
      }
      const dyn = stepVehicleDynamics({speed:a.speed,accel:a.accel,cruise,
        gap:leader?leader.gap:Infinity,
        leaderSpeed:leader?leader.vehicle.speed:0,
        obstacleGap:obstacle.gap,obstacleMinGap:obstacle.minGap,
        speedCap,profile:a.profile,dt:vdt,holdTime:a.holdTime,
        launchTimer:a.launchTimer,
        queueIndex:a.speed < 1?queueIndexAhead(a,activeEff):0})
      a.speed = dyn.speed; a.accel = dyn.accel
      a.holdTime = dyn.holdTime; a.launchTimer = dyn.launchTimer
      a.braking = dyn.braking || react.stop ||
        (a.speed < .3 && obstacle.gap < 9)
      // Obvious reactions: honk + flash closing on the player, keep
      // honking at a player standing in front, startle-stop + honk for
      // a landing beside the car, chirp at a player alongside.
      a.honkCd -= dt; a.startle = Math.max(0,a.startle-dt)
      if (landed && dist < 10 && playerHeight < 4.5) {
        a.startle = Math.max(a.startle,1.1); a.flash = .55
        if (honkCooldown <= 0) { honk(); honkCooldown = 1.2 }
      } else if (react.honk && a.honkCd <= 0 && honkCooldown <= 0) {
        honk(); a.honkCd = rand(2.2,4.2); honkCooldown = .85; a.flash = .5
      } else if (dist < 4.5 && playerHeight < 3 && a.speed > 2.5 &&
          a.honkCd <= 0 && honkCooldown <= 0) {
        honk(true); a.honkCd = rand(2.5,4.5); honkCooldown = .85; a.flash = .4
      }
      if (react.flash) a.flash = Math.max(a.flash,.3)
      // Swerve around the player only if the adjacent space is clear
      // asphalt with no vehicle in it; then ease back to lane centre.
      a.swerveClear -= dt
      let swerveTarget = oncomingAvoid
      if (react.swerve && !a.turn) {
        if (a.swerveClear <= 0) {
          a.swerveClear = .5
          const targetCoord = lane.coord+react.swerve*1.15
          const s = sample(lane.axis,targetCoord,
            lane.along+lane.dir*(a.len/2+5))
          a.swerveOk = !s.blocked && !s.sidewalk && !active.some(other =>
            other !== a && other.lane?.axis === lane.axis &&
            Math.abs(other.lane.coord-targetCoord) < 2.1 &&
            Math.abs(other.lane.along-lane.along) < 10)
        }
        if (a.swerveOk) swerveTarget = react.swerve*1.15
      }
      a.swerve = stepSwerve(a.swerve,swerveTarget,vdt)
      lane.offset = a.swerve
      a.alarm = Math.max(0,a.alarm-dt); a.flash = Math.max(0,a.flash-dt)
      a.dipVel += (-90*a.dip-11*a.dipVel)*dt
      a.dip = clamp(a.dip+a.dipVel*dt,-.22,.08)
      // Start the planned turn at its entry point, unless held by a
      // light/yield/blocked exit; finish it onto the outgoing lane.
      if (!a.turn && a.plan?.path && !holdTurn &&
          (lane.along-a.plan.entryAlong)*lane.dir >= -.4 &&
          (a.speed > .4 || a.plan.turn === 'uturn' ||
           (lane.along-a.plan.entryAlong)*lane.dir > 3)) {
        a.turn = {path:a.plan.path,dist:0,turn:a.plan.turn,node:a.plan.node}
        a.plan = null; a.swerve = 0; lane.offset = 0
      }
      if (a.turn) {
        a.turn.dist += a.speed*vdt
        const pos = sampleTurn(a.turn.path,a.turn.dist)
        a.free = {x:pos.x,z:pos.z}; a.yaw = pos.yaw
        lane.along = lane.axis === 'x'?pos.x:pos.z
        if (a.turn.dist >= a.turn.path.length) {
          const out = a.turn.path.out
          const outRoad = a.turn.turn === 'uturn'?road
            : getOrCreateRoad(out.axis,a.turn.node,lane.roadCoord??lane.coord)
          a.lane = {axis:out.axis,coord:out.coord,
            roadCoord:a.turn.turn === 'uturn'
              ? (lane.roadCoord??lane.coord) : a.turn.node,
            along:out.along,centre:out.along,sidewalk:false,dir:out.dir,
            offset:0,laneOffset:a.turn.path.laneOffset||lane.laneOffset||1.7,road:outRoad}
          a.turn = null; a.free = null
          a.yaw = laneYaw(a.lane)
        }
      } else {
        lane.along += lane.dir*a.speed*vdt
        a.yaw = laneYaw(lane)+a.swerve*.06*lane.dir
        // Hard floor under the following gap: never overlap the leader.
        const after = leaderAhead(a,activeEff)
        if (after && after.gap < 1.25) {
          lane.along -= lane.dir*(1.25-after.gap)
          a.speed = Math.min(a.speed,after.vehicle.speed)
        }
        // Road bends/ends where probing has not reached: mark the end
        // and re-plan (U-turn) instead of driving into a block or
        // vanishing in view.
        a.check -= dt
        if (a.check <= 0) {
          a.check = rand(.45,.8)
          if (a.speed > 1 && !a.plan && aheadBlocked(a,a.len/2+9)) {
            if (road) {
              // Conservative: the blocker is somewhere before the
              // sampled point, so the extent ends just past the bumper.
              const end = lane.along+lane.dir*(a.len/2+1)
              if (lane.dir > 0) { road.endMax = true; road.extentMax = end }
              else { road.endMin = true; road.extentMin = end }
            } else if (dist > 220) {
              a.lane = null; a.retry = rand(.4,1.6)
              a.group.visible = false; continue
            }
          }
        }
      }
      // Stuck somewhere inexplicable for a long time, far away: recycle.
      if (a.speed < .3 && obstacle.gap > 16 && lightState !== 'red')
        a.stuck += dt
      else a.stuck = 0
      if (a.stuck > 22 && dist > 85) {
        a.lane = null; a.turn = a.plan = null; a.stuck = 0
        a.retry = rand(.3,1.2); a.group.visible = false; continue
      }
      place(a)
    }
    // Hard no-overlap pass: oriented-box separation at junctions,
    // whatever the yield logic decided. The slower/lower-priority car
    // backs up along its path; two passes settle a queue.
    for (let pass=0;pass<4;pass++) {
      for (let i=0;i<active.length;i++) for (let j=i+1;j<active.length;j++) {
        const a = active[i], b = active[j]
        if (!a.lane || !b.lane || !a.group.visible || !b.group.visible)
          continue
        const pa = a.group.position, pb = b.group.position
        if (Math.hypot(pa.x-pb.x,pa.z-pb.z) > 13) continue
        const pen = obbPenetration(
          {x:pa.x,z:pa.z,yaw:a.yaw,len:a.len,wid:a.wid},
          {x:pb.x,z:pb.z,yaw:b.yaw,len:b.len,wid:b.wid})
        if (!pen) continue
        const mover = a.speed < b.speed-.4?a:b.speed < a.speed-.4?b
          : a.id > b.id?a:b
        const other = mover === a?b:a
        const back = Math.min(1.6,pen.depth)
        if (mover.turn) {
          mover.turn.dist = Math.max(0,mover.turn.dist-back)
          const pos = sampleTurn(mover.turn.path,mover.turn.dist)
          mover.free = {x:pos.x,z:pos.z}; mover.yaw = pos.yaw
        } else {
          mover.lane.along -= mover.lane.dir*back*.7
          // Lateral component too: oncoming squeeze-past overlap is
          // sideways, backing up alone never resolves it.
          const sign = mover === a?-1:1
          const lateral = mover.lane.axis === 'x'?pen.nz:pen.nx
          mover.swerve = clamp((mover.swerve||0)+sign*lateral*back*.6,
            -1.7,1.7)
          mover.lane.offset = mover.swerve
        }
        mover.speed = Math.min(mover.speed,other.speed)
        place(mover)
      }
    }
    // Visuals: headlights from the atmosphere lamp level (night/rain/
    // fog), brake/hazard/indicator lights, driver looking at the player.
    const levels = headlightLevel(lamp)
    for (const a of active) {
      if (!a.lane || !a.group.visible) continue
      const p = a.group.position
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      for (const w of a.wheels)
        w.rotation.x += a.speed*vdt/(a.kind==='bus'?.52:.36)
      const flashLevel = a.flash > 0?1:levels.beam
      a.beamMat.opacity = .8*flashLevel
      a.poolMat.opacity = .5*(a.flash > 0?.9:levels.pool)
      const beamsOn = flashLevel > .02
      for (const beam of a.beams) beam.visible = beamsOn
      a.pool.visible = a.poolMat.opacity > .01
      const hazard = a.alarm > 0 && Math.sin(elapsed*13) > 0
      const indicating = a.plan && a.plan.turn !== 'straight' &&
        Math.sin(elapsed*7) > 0
      const indicatorSide = a.plan?.turn === 'right'?0:1
      a.tails.forEach((tail,side) => tail.material.color.setHex(
        hazard||a.braking?0xff2233
        : indicating && side === indicatorSide?0xff9500:0xaa1122))
      a.lamps.forEach((lampMesh,side) => lampMesh.material.color.setHex(
        hazard||a.flash > 0?0xffffff
        : indicating && side === indicatorSide?0xff9500
        : levels.glow > .6?0xfff3c4
        : levels.glow > .35?0xd8cf9f:0x8a8f96))
      if (a.lightBar) {
        const on = Math.sin(elapsed*11) > 0
        a.lightBar.children[0].material.color.setHex(on?0xff2233:0x550008)
        a.lightBar.children[1].material.color.setHex(on?0x110044:0x3355ff)
      }
      let lookTarget = 0
      if (dist < 38 && playerHeight < 14) {
        let d = Math.atan2(player.x-p.x,player.z-p.z)-a.yaw
        while (d > Math.PI) d -= Math.PI*2
        while (d < -Math.PI) d += Math.PI*2
        lookTarget = clamp(d,-.95,.95)
      }
      a.lookYaw = (a.lookYaw||0)+
        clamp(lookTarget-(a.lookYaw||0),-4*dt,4*dt)
      a.driverHead.rotation.y = a.lookYaw
    }
  }
  function shapes() {
    return vehicles.filter(a => a.lane && a.group.visible).map(a => {
      const p = a.group.position
      const axisX = Math.abs(Math.sin(a.yaw)) > Math.abs(Math.cos(a.yaw))
      return {id:a.id,x:p.x,y:ROAD_Y+a.height/2+(a.dip||0),z:p.z,
        w:axisX?a.len:a.wid,h:a.height,d:axisX?a.wid:a.len,yaw:0,
        vx:Math.sin(a.yaw)*a.speed,vy:0,vz:Math.cos(a.yaw)*a.speed,
        tag:'car',grip:false,roof:true}
    })
  }
  return {step,shapes,people,vehicles}
}

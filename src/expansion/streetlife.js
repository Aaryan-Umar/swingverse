import * as T from 'three'
import {densityScale} from './settings.js'
import {nativeReaction,pedObstacle,desiredSpeed,stepHeldCar,newHeldCar,
  densityKeep,carSize,STOP_GAP} from '../island/traffic/react.js'
import {createStreetProps,propCounts} from './props.js'
import {makeFigure,poseFigure,figureSpec} from './npc-figure.js'

export {propCounts}

export {nativeReaction,desiredSpeed,stepHeldCar,densityKeep,STOP_GAP}

// Interactive street life layered over the cities' ambient crowds and
// NATIVE traffic. There are no expansion cars: both cities already have
// a full fleet (world/street/fleet.js — Manhattan's grid queues, Sunset's
// circuits from island/traffic/routes.js) with its own models, routes,
// headlights and colliders, and the expansion fleet only duplicated it.
// Native drivers now brake, honk and stop for the player instead:
// Sunset wraps the fleet's positions function (island/traffic/react.js,
// wired in island/traffic/index.js); Manhattan's positions function is
// private to the fleet, so here the same reaction state machine is
// applied as a holdback offset to the native car colliders
// (offsetNativeCars, called from expansion/index.js's movers wrapper)
// and to the drawn instances/headlights/shadows in a late tick.
//
// Pedestrians are the expansion's own: they walk validated pavements in
// either city and react to the player (look, wave, photograph overhead,
// dodge, flinch/gather/cheer on landing, stop and step back in front).
//
// Ground truth for BOTH cities: the street surface is y = -19.2 and
// pavements sit 15 cm above it (SIDEWALK_Y = -19.05). Pedestrian lanes
// are searched for and validated against the real colliders; no lane
// found => the agent stays hidden and retries, rather than spawning in
// the air or inside a building.
export const STREET_Y = -19.2
export const SIDEWALK_Y = -19.05
export const heightAboveStreet = y => y-STREET_Y

// People count by density setting (perf-capped, fewer on low); traffic
// density is a scale applied to the native fleet, not a car count.
export const lifeCounts = (settings,low=false) => ({
  people:Math.round((low?18:38)*densityScale(settings.people)),
  traffic:densityScale(settings.traffic)
})

// Where a pavement lane puts a pedestrian: axis 'x' runs along x at
// z = coord, axis 'z' runs along z at x = coord.
export function lanePosition(lane) {
  const off = lane.offset || 0
  return lane.axis === 'x'
    ? {x:lane.along,y:SIDEWALK_Y,z:lane.coord+off}
    : {x:lane.coord+off,y:SIDEWALK_Y,z:lane.along}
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
// so a lane over water or open ground does not pass as a pavement. The
// middle of the corridor (around the spawn point) must be fully clear;
// a couple of blocked far samples are tolerated where a street bends.
export function corridorVerdict(samples) {
  if (!samples.length) return false
  const mid = Math.floor(samples.length/2)
  let blocked = 0, paved = 0
  for (let i=0;i<samples.length;i++) {
    const s = samples[i]
    if (s.blocked) { blocked++; if (Math.abs(i-mid) <= 3) return false }
    if (s.sidewalk) paved++
  }
  return blocked <= 2 && paved/samples.length >= .55
}

// What a pedestrian does about the player this frame. Heights are metres
// above the street. Pure so the triggers are unit-testable. Ordered by
// urgency: get out of the way, stop for someone right in front, flinch
// at a landing, then the social reactions (gather/cheer/wave/photo/look).
export function pedReaction({dist,playerHeight,mode,landed=false,personality=0,
    playerSpeed=0}) {
  if (dist < 5.5 && playerHeight < 4 &&
      (landed || mode === 'land' || mode === 'air'))
    return 'dodge'
  // A low, fast pass is a dodge too, not a photo opportunity: swinging
  // or falling through head height, or sprinting straight through a
  // crowd on foot. Slow overhead swings still get waved at below.
  if (playerHeight < 4.5 && playerSpeed > 7 &&
      (mode === 'swing' || mode === 'air') && dist < 7)
    return 'dodge'
  if (mode === 'ground' && playerSpeed > 6 && dist < 5 &&
      playerHeight < 3)
    return 'dodge'
  if (dist < 3.4 && playerHeight < 3 && (mode === 'ground' || mode === 'land'))
    return 'stop' // player right in front: stop and step back
  if (landed && dist < 10 && playerHeight < 6) return 'flinch'
  // Social reactions notice at personality-scaled range: the keen
  // spot a landing/swing far off, the oblivious only close up, so a
  // crowd never all reacts on the same ring in the same frame.
  const noticed = dist/(.8+.45*personality)
  if (landed && noticed < 28 && playerHeight < 10)
    return personality > .5 ? 'gather'
      : personality > .28 ? 'clap' : 'cheer'
  if (mode === 'swing' && noticed < 42 && playerHeight > 6 &&
      playerHeight < 46)
    return personality > .68 ? 'wave' : personality > .45 ? 'photo'
      : personality > .28 ? 'point' : 'look'
  if (noticed < 22 && playerHeight < 18) return 'look'
  return 'walk'
}

// Walk-cycle phase rate (rad/s) whose foot speed matches ground
// speed: cycle distance is two steps of 2*leg*sin(swing), swing
// amplitude grows with pace (shorter in a dress, as poseFigure
// poses it). The old fixed 1.7+2.7*speed skated ~14% at a brisk
// walk and dragged when fleeing.
export function gaitRate(speed,height=1.72,dress=false) {
  if (speed <= .05) return 1.7
  let amp = Math.min(1,speed/1.35)
  if (dress) amp *= .58
  const leg = .5*height
  const cycle = 4*leg*Math.sin(.56*amp)
  return Math.min(13,2*Math.PI*speed/Math.max(.3,cycle))
}

// What a pedestrian does about the news helicopter passing overhead
// (horizontal distance to the point under it). Close: scatter out from
// under it, shielding their face; nearer ring: look up / photograph.
export function heliReaction({dist,personality=0}) {
  if (dist < 42) return 'flee'
  if (dist < 90) return personality > .45 ? 'photo' : 'look'
  return 'walk'
}

// What a pedestrian does about a fight nearby (ctx.combatDanger).
// Close in, everyone runs. In the outer ring the bold back away slowly
// still facing it (watching, phone probably out) while everyone else
// runs — a whole pavement sprinting in lockstep reads as scripted.
export function combatReaction({dist,personality=0}) {
  if (dist < 13) return 'flee'
  if (dist < 26) return personality > .62 ? 'back' : 'flee'
  return 'walk'
}

// Which way to dodge a fast player: sidestep across their line of
// travel, to whichever side the pedestrian already stands, instead of
// running straight away along the line and staying in the path.
// dx,dz is pedestrian-minus-player; vx,vz the player's velocity.
// Slow player (a landing): straight away, as before. Unit vector.
export function dodgeDirection({dx,dz,vx=0,vz=0}) {
  const speed = Math.hypot(vx,vz), dist = Math.hypot(dx,dz)
  if (speed < 3 || dist < .01)
    return dist < .01 ? {x:1,z:0} : {x:dx/dist,z:dz/dist}
  // Perpendicular to travel; flip it to the pedestrian's side.
  let px = -vz/speed, pz = vx/speed
  if (px*dx+pz*dz < 0) { px = -px; pz = -pz }
  // Blend in a little away-from-player so the step also opens range.
  const bx = px+dx/dist*.45, bz = pz+dz/dist*.45
  const len = Math.hypot(bx,bz) || 1
  return {x:bx/len,z:bz/len}
}

const SOLID_PROP_RADII = [['carts',1.15],['newsstands',1.25],
  ['dumpsters',1.05],['hydrants',.42],['trashcans',.55],
  ['lamps',.32],['busStops',1.5],['steamVents',.55]]
const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
// Pedestrian appearance + figure: the shared skinned MPFB figure in
// npc-figure.js (real proportions/face/hair, clothing shader, merged
// accessories, hi/low LOD). personSpec/makePerson keep their old
// signatures for props.js waiters and tests.
export {HAIR_STYLES} from './npc-figure.js'
export const personSpec = rolls => figureSpec(rolls)
let personSeed = 1
export function makePerson(detailed = true) {
  return makeFigure({detailed, seed: personSeed++ * 7919 + 13})
}


export function createStreetLife(ctx,{motor,settings}) {
  const geo = motor.geo, nearby = []
  const people = [], solidProps = []
  let audio = null, elapsed = 0, searches = 0
  let prevPlayer = null, playerVel = {x:0,y:0,z:0}
  // Validated pavements near the player, reused so spawning ~38 people
  // does not mean 38 corridor searches.
  const pool = []

  // Sample one point: inside a blocker / on pavement?
  function sample(axis,coord,along) {
    const x = axis==='x'?along:coord, z = axis==='x'?coord:along
    const shapes = geo.query(x-1,z-1,x+1,z+1,nearby,STREET_Y-1,STREET_Y+6)
    let blocked = false, sidewalk = false
    for (const s of shapes) {
      const kind = classifyGroundShape(s)
      if (!kind || !geo.overlap(s,x,z,.45)) continue
      if (kind === 'blocker') blocked = true
      else sidewalk = true
    }
    return {blocked,sidewalk}
  }
  function corridor(axis,coord,along) {
    const samples = []
    for (let d=-54;d<=54;d+=9) samples.push(sample(axis,coord,along+d))
    return corridorVerdict(samples)
  }
  // Find a real pavement near the player. Candidate lanes step outward
  // across the player's position on both axes; each must pass the
  // corridor check against the loaded colliders (either city).
  function findLane(player) {
    searches++
    for (let tries=0;tries<36;tries++) {
      const axis = Math.random()<.5?'x':'z'
      const baseAcross = axis==='x'?player.z:player.x
      const baseAlong = axis==='x'?player.x:player.z
      const step = Math.floor(tries/2)
      const across = (step%2?1:-1)*Math.ceil(step/2)*5+rand(-1.6,1.6)
      const coord = baseAcross+across
      const along = baseAlong+(Math.random()<.5?-1:1)*rand(55,240)
      if (!corridor(axis,coord,along)) continue
      const lane = {axis,coord,along,centre:along,sidewalk:true,
        dir:Math.random()<.5?-1:1,offset:0}
      pool.push({...lane})
      if (pool.length > 10) pool.shift()
      return lane
    }
    return null
  }
  function getLane(player) {
    for (let i=pool.length-1;i>=0;i--) {
      const l = pool[i]
      const p = lanePosition({...l,along:l.centre})
      if (Math.hypot(p.x-player.x,p.z-player.z) > 260) {
        pool.splice(i,1); continue
      }
      if (Math.random() < .75)
        return {...l,along:l.centre+rand(-38,38),
          dir:Math.random()<.5?-1:1,offset:0}
      break
    }
    return findLane(player)
  }
  function aheadBlocked(agent,dist) {
    const l = agent.lane
    return sample(l.axis,l.coord+(l.offset||0),l.along+l.dir*dist).blocked
  }
  // Which side of a pavement lane is the road: sample across both
  // ways; the road side is neither pavement nor building within ~6 m.
  function roadSide(lane,along=lane.along) {
    for (const side of [-1,1]) {
      const near = sample(lane.axis,lane.coord+side*3.6,along)
      const far = sample(lane.axis,lane.coord+side*6,along)
      if (!near.blocked && !near.sidewalk && !far.blocked) return side
    }
    return 0
  }
  const acrossPoint = (lane,off,along=lane.along) => lane.axis === 'x'
    ? {x:along,z:lane.coord+off} : {x:lane.coord+off,z:along}
  const facingAcross = (lane,side) => lane.axis === 'x'
    ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI/2 : -Math.PI/2)

  // Validated prop placement for props.js, on/near real pavements.
  // Returns {x,y,z,yaw} or null (the prop retries later, hidden).
  function placeProp(kind,player) {
    if (searches >= 3) return null
    const lane = getLane(player)
    if (!lane) return null
    // Anchor to real pavement here (a pooled lane can extend past the
    // end of a streamed pavement, where everything reads as road).
    const here = sample(lane.axis,lane.coord,lane.along)
    if (!here.sidewalk || here.blocked) return null
    const side = roadSide(lane)
    if (!side) return null
    const at = (off,y=SIDEWALK_Y,yaw=laneYaw(lane)) => {
      const p = acrossPoint(lane,off)
      return {x:p.x,y,z:p.z,yaw}
    }
    if (kind === 'busstop') {
      const spot = sample(lane.axis,lane.coord-side*.9,lane.along)
      return spot.sidewalk && !spot.blocked
        ? at(-side*.9,SIDEWALK_Y,facingAcross(lane,side)) : null
    }
    if (kind === 'parked') {
      // Kerbside on the asphalt, clear of buildings/pavement, aligned
      // with the street. Static: never enters the traffic system.
      for (const off of [3.1,3.8,4.5]) {
        const c = lane.coord+side*off
        const mid = sample(lane.axis,c,lane.along)
        const ends = [sample(lane.axis,c,lane.along-2.4),
          sample(lane.axis,c,lane.along+2.4)]
        if (!mid.blocked && !mid.sidewalk &&
            ends.every(e => !e.blocked && !e.sidewalk))
          return at(side*off,STREET_Y,
            laneYaw({...lane,dir:Math.random()<.5?-1:1}))
      }
      return null
    }
    if (kind === 'cones') {
      const spot = sample(lane.axis,lane.coord+side*1.9,lane.along)
      return !spot.blocked ? at(side*1.9,STREET_Y+.02) : null
    }
    if (kind === 'lamp') {
      const spot = sample(lane.axis,lane.coord+side*1.1,lane.along)
      return spot.sidewalk && !spot.blocked
        ? at(side*1.1,SIDEWALK_Y,facingAcross(lane,side)) : null
    }
    if (kind === 'pigeons') return at(rand(-.8,.8))
    // Sourced NYC props on the pavement, facing the road. Scaffold
    // runs need a long clear stretch along the lane.
    if (kind === 'cart' || kind === 'newsstand' || kind === 'dumpster') {
      // Against the building line, out of the walking stream.
      const spot = sample(lane.axis,lane.coord-side*.4,lane.along)
      return spot.sidewalk && !spot.blocked
        ? at(-side*.4,SIDEWALK_Y,facingAcross(lane,side)) : null
    }
    if (kind === 'hydrant' || kind === 'trashcan') {
      // Kerbside furniture sits at the pavement edge by the road,
      // not mid-pavement where the cart placement put it.
      for (const off of [1.15,.8]) {
        const spot = sample(lane.axis,lane.coord+side*off,lane.along)
        if (spot.sidewalk && !spot.blocked)
          return at(side*off,SIDEWALK_Y,facingAcross(lane,side))
      }
      return null
    }
    if (kind === 'scaffold') {
      for (const along of [-6,-3,0,3,6]) {
        const s = sample(lane.axis,lane.coord-side*.6,lane.along+along)
        if (!s.sidewalk || s.blocked) return null
      }
      return at(-side*.6,SIDEWALK_Y,laneYaw(lane))
    }
    if (kind === 'steam') {
      // Steam stacks sit in the roadway by the kerb.
      const spot = sample(lane.axis,lane.coord+side*2.2,lane.along)
      return !spot.blocked && !spot.sidewalk
        ? at(side*2.2,STREET_Y) : null
    }
    return null
  }
  const props = createStreetProps(ctx,{settings,makePerson,place:placeProp})

  // A road crossing from this lane: scan across the road for the far
  // pavement with no blocker in between. Returns the far lane + the
  // crossing geometry, or null where there is no far pavement.
  function findCrossing(agent) {
    const lane = agent.lane, side = roadSide(lane)
    if (!side) return null
    for (let off=5;off<=22;off+=1.7) {
      const c = lane.coord+side*off
      const far = sample(lane.axis,c,lane.along)
      if (far.blocked) return null
      if (!far.sidewalk) continue
      for (let mid=2.5;mid<off;mid+=2.5)
        if (sample(lane.axis,lane.coord+side*mid,lane.along).blocked)
          return null
      const from = acrossPoint(lane,0), to = acrossPoint(lane,side*off)
      return {from,to,side,wait:rand(.7,1.4),t:0,
        length:off,
        farLane:{axis:lane.axis,coord:c,along:lane.along,
          centre:lane.along,sidewalk:true,
          dir:Math.random()<.5?-1:1,offset:0}}
    }
    return null
  }
  function place(agent) {
    const p = lanePosition(agent.lane)
    agent.group.position.set(
      agent.free?agent.free.x:p.x,
      p.y+(agent.hop||0)-(agent.dip||0),
      agent.free?agent.free.z:p.z)
    agent.group.rotation.y = agent.yaw ?? laneYaw(agent.lane)
  }
  function spawnPerson(player) {
    // Detail (face, second limb segments, accessories) is capped: the
    // first 20 people on a full GPU, nobody on low.
    const made = makePerson(!ctx.low && people.length < 20)
    const agent = {...made,lane:null,
      speed:made.spec.age === 'child' ? rand(1.2,2.1) : rand(1.05,1.95),
      phase:rand(0,9),
      react:0,photo:0,gather:0,wave:0,dodge:0,cheer:0,look:0,flinch:0,
      point:0,clap:0,
      stopFor:0,hop:0,personality:Math.random(),slot:rand(0,Math.PI*2),
      scale:made.spec.height/1.72,cool:rand(0,2),
      yaw:0,headYaw:0,headPitch:0,free:null,retry:0,check:rand(.2,.9),
      // Social/idle life: some people stop to talk in pairs, some check
      // a phone, some cross the road at corners; everyone flees the
      // helicopter when it passes low overhead.
      // Every fourth person is a talker (plus random extras), so
      // conversations form at any density, not just on lucky rolls.
      talker:people.length%4 === 1 || Math.random() < .15,
      talk:null,talkCool:rand(2,10),
      idle:0,idleCool:rand(6,26),cross:null,crossCool:rand(4,30),
      flee:0,dip:0,
      detailShown:true,lookPoint:null}
    // Group scale (height/build) is set by makeFigure.
    agent.group.visible = false
    ctx.scene.add(agent.group); people.push(agent)
    assign(agent,player)
  }
  // Put a person on a validated pavement, or leave them hidden to retry.
  // Searches are budgeted per frame so first spawn / teleport does not
  // hitch: at most two corridor searches per step.
  function assign(agent,player) {
    if (searches >= 2) { agent.retry = rand(.05,.3); return false }
    let lane = getLane(player)
    if (!lane) { agent.retry = rand(.6,1.4); agent.lane = null; return false }
    // Talkers spawn near another talker on the same pavement, so
    // conversations actually form instead of relying on chance meetings
    // across a whole district.
    if (agent.talker && Math.random() < .65) {
      const other = people.find(o => o !== agent && o.talker && o.lane &&
        o.group.visible)
      if (other) lane = {...other.lane,
        along:other.lane.along+rand(-5,5),
        dir:Math.random()<.5?-1:1,offset:0}
    }
    // Keep-right lateral offset so opposing walkers pass instead of
    // walking through each other on one centreline.
    const off = (lane.axis==='x' ? lane.dir : -lane.dir)*.55 + rand(-.18,.18)
    const probe = sample(lane.axis,lane.coord+off,lane.along)
    lane = {...lane,offset:probe.sidewalk&&!probe.blocked?off:0}
    agent.lane = lane
    agent.free = null
    agent.react = agent.gather = agent.dodge = agent.flinch = 0
    agent.talk = agent.cross = null; agent.flee = agent.idle = agent.dip = 0
    agent.yaw = laneYaw(lane)
    place(agent)
    return true
  }
  // The native drivers' horn (Sunset's wrapper calls this through
  // ctx.streetLifeTraffic.honk; the Manhattan overlay calls it directly).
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

  // ---- Manhattan native-traffic overlay -------------------------------
  // Sunset's fleet positions are wrapped in island/traffic/react.js.
  // Manhattan's are private to fleet(), so the same held-car state is
  // applied here: colliders are offset back along their heading by the
  // holdback, and a late tick offsets the drawn instances, headlight
  // rig and contact shadows to match. Bridge cars (ids >= 250000, deck
  // height) and parked cars (never in movers) are untouched.
  const trafficStates = new Map() // id -> held-car state + heading/pose
  const seenMoving = new Set()
  let trafficTime = null, honkCd = 0
  let carMeshes = null, lightRigs = null, shadowGeos = null
  const overlay = !ctx.mapTraffic

  function offsetNativeCars(shapes,t,player) {
    // Parked prop cars ride along as static colliders in both cities.
    const parked = props.shapes()
    // Own cars (own-cars.js) already react and collide; the native
    // overlay must not hold them back a second time.
    if (!overlay || ctx.ownTraffic) return parked.length ? [...shapes,...parked] : shapes
    if (!player) trafficStates.clear() // races: native traffic runs free
    const scale = densityScale(settings.traffic)
    const hoods = [], cabins = []
    for (const s of shapes) {
      if (s.tag !== 'car' || s.id == null || s.id >= 250000) continue
      const base = s.y-s.h/2
      if (Math.abs(base-STREET_Y) < .06) hoods.push(s)
      else if (base > STREET_Y+.7 && base < STREET_Y+2.6) cabins.push(s)
    }
    if (!hoods.length && !trafficStates.size)
      return parked.length ? [...shapes,...parked] : shapes
    const dt = trafficTime === null ? 0
      : Math.min(.1,Math.max(0,t-trafficTime))
    if (t > (trafficTime ?? -Infinity)) trafficTime = t
    honkCd = Math.max(0,honkCd-dt)
    const playerHeight = player ? heightAboveStreet(player.y) : 99
    // Native pose/heading/speed per hood, before any offset.
    const native = new Map()
    for (const s of hoods) {
      seenMoving.add(s.id)
      const speed = Math.hypot(s.vx||0,s.vz||0)
      const prev = trafficStates.get(s.id)
      const heading = speed > .3
        ? {dx:s.vx/speed,dz:s.vz/speed}
        : prev ? {dx:prev.dx,dz:prev.dz}
        : {dx:s.w > s.d ? 1 : 0,dz:s.w > s.d ? 0 : 1}
      const len = Math.max(s.w,s.d), wid = Math.min(s.w,s.d)
      native.set(s.id,{shape:s,x:s.x,z:s.z,speed,len,wid,...heading})
    }
    if (dt > 0 && player && scale > 0) {
      for (const [id,n] of native) {
        if (!densityKeep(id,scale)) continue
        const dist = Math.hypot(n.x-player.x,n.z-player.z)
        let s = trafficStates.get(id)
        if (!s && dist > 62) continue
        // Rendered pose is the native pose held back along the heading.
        const rx = n.x-n.dx*(s?.hold||0), rz = n.z-n.dz*(s?.hold||0)
        const relX = player.x-rx, relZ = player.z-rz
        const gap = relX*n.dx+relZ*n.dz-n.len/2
        const across = relX*-n.dz+relZ*n.dx
        const react = nativeReaction({gap,across,
          speed:s ? s.speed : n.speed,playerHeight,wid:n.wid,len:n.len,
          playerVy:ctx.streetLifeTraffic?.player?.vy||0})
        let obstacleGap = react.obstacleGap, obstacleSpeed = 0, stopGap = STOP_GAP
        // Yield at zebras here too (Sunset's own sim does the same).
        const pedGap = pedObstacle({x:rx,z:rz,dx:n.dx,dz:n.dz,
          len:n.len,wid:n.wid,speed:s ? s.speed : n.speed},
          ctx.streetLifeTraffic?.crossers)
        if (pedGap < obstacleGap) {
          obstacleGap = pedGap; stopGap = 2.4
        }
        for (const [otherId,o] of trafficStates) {
          if (otherId === id || (o.hold < .05 && o.lag < .02 && !o.braking)) continue
          const on = native.get(otherId)
          if (!on) continue
          const ox = on.x-on.dx*o.hold, oz = on.z-on.dz*o.hold
          const ahead = (ox-rx)*n.dx+(oz-rz)*n.dz
          const side = (ox-rx)*-n.dz+(oz-rz)*n.dx
          const leaderGap = ahead-(n.len+on.len)/2
          if (leaderGap > -1 && leaderGap < 36 && Math.abs(side) < 1.65 &&
              leaderGap < obstacleGap) {
            obstacleGap = Math.max(0,leaderGap)
            obstacleSpeed = o.speed; stopGap = 2
          }
        }
        const engaged = Number.isFinite(obstacleGap) ||
          react.speedCap < Infinity || (s && (s.hold > .05 || s.lag > .02))
        if (!engaged) { if (s) trafficStates.delete(id); continue }
        if (!s) {
          s = newHeldCar(n.speed)
          s.x = n.x; s.z = n.z; s.dx = n.dx; s.dz = n.dz
          trafficStates.set(id,s)
        }
        s.honkCd = Math.max(0,s.honkCd-dt)
        stepHeldCar(s,{dt,nativeSpeed:n.speed,obstacleGap,obstacleSpeed,
          speedCap:react.speedCap,stopGap})
        if (react.honk && s.honkCd <= 0 && honkCd <= 0) {
          honk(); s.honkCd = 2.6; honkCd = .9
        }
        if (s.hold < .08 && !Number.isFinite(obstacleGap) &&
            react.speedCap === Infinity)
          trafficStates.delete(id)
      }
      for (const [id,s] of trafficStates)
        if (Math.hypot(s.x-player.x,s.z-player.z) > 150)
          trafficStates.delete(id)
    }
    // Apply density + holdback to the colliders. Cabin shapes belong to
    // the hood whose native centre they sit over.
    const drop = new Set()
    for (const [id,n] of native) {
      const s = trafficStates.get(id)
      if (s) { s.dx = n.dx; s.dz = n.dz; s.x = n.x; s.z = n.z; s.seen = t }
      if (!densityKeep(id,scale)) { drop.add(n.shape); continue }
      if (s && s.hold > .02) {
        n.shape.x -= n.dx*s.hold; n.shape.z -= n.dz*s.hold
        n.shape.vx = n.dx*s.speed; n.shape.vz = n.dz*s.speed
      }
    }
    for (const cab of cabins) {
      let best = null, bestDist = 1.7
      for (const n of native.values()) {
        const d = Math.hypot(cab.x-n.x,cab.z-n.z)
        if (d < bestDist) { bestDist = d; best = n }
      }
      if (!best) continue
      if (!densityKeep(best.shape.id,scale)) { drop.add(cab); continue }
      const s = trafficStates.get(best.shape.id)
      if (s && s.hold > .02) {
        cab.x -= best.dx*s.hold; cab.z -= best.dz*s.hold
        cab.vx = best.dx*s.speed; cab.vz = best.dz*s.speed
      }
    }
    const kept = drop.size ? shapes.filter(s => !drop.has(s)) : shapes
    return parked.length ? [...kept,...parked] : kept
  }

  // Drawn side of the overlay: shift instanced native cars (and their
  // headlight rig / contact shadows) back by the same holdback. Runs as
  // a ctx tick registered after the fleet's, so instances are already
  // written for this frame; ids ride in the movement/chassis attributes.
  function findTrafficMeshes() {
    carMeshes = []; lightRigs = []; shadowGeos = []
    ctx.scene.traverse?.(o => {
      const a = o.geometry?.attributes
      if (!a) return
      if (o.isInstancedMesh && a.movement && a.travel && a.coat)
        carMeshes.push(o)
      else if (a.car && a.chassis && a.state) lightRigs.push(o.geometry)
      else if (a.pose && a.footprint && a.grade) shadowGeos.push(o.geometry)
    })
  }
  function shiftInstances() {
    if (!overlay || ctx.ownTraffic) return // native models already hidden
    const scale = densityScale(settings.traffic)
    if (scale >= 1 && !trafficStates.size) return
    if (!carMeshes) findTrafficMeshes()
    const info = id => {
      const s = trafficStates.get(id)
      const hidden = seenMoving.has(id) && !densityKeep(id,scale)
      return s || hidden ? {s,hidden} : null
    }
    for (const mesh of carMeshes) {
      const movement = mesh.geometry.attributes.movement
      const travel = mesh.geometry.attributes.travel
      let touched = false
      for (let i=0;i<mesh.count;i++) {
        const id = movement.getZ(i), found = info(id)
        if (!found) continue
        const e = mesh.instanceMatrix.array, o = i*16
        if (found.hidden) { e[o] = e[o+5] = e[o+10] = 0; touched = true; continue }
        const s = found.s
        if (!s || s.hold <= .02) continue
        e[o+12] -= s.dx*s.hold; e[o+14] -= s.dz*s.hold
        travel.setX(i,travel.getX(i)-s.hold)
        if (s.braking) movement.setX(i,Math.max(movement.getX(i),1))
        touched = true
      }
      if (touched) {
        mesh.instanceMatrix.needsUpdate = true
        travel.needsUpdate = true; movement.needsUpdate = true
      }
    }
    for (const geo of lightRigs) {
      const {car,chassis,state} = geo.attributes
      let touched = false
      for (let i=0;i<geo.instanceCount;i++) {
        const found = info(chassis.getW(i))
        if (!found) continue
        if (found.hidden) { car.setX(i,1e6); touched = true; continue }
        const s = found.s
        if (!s || s.hold <= .02) continue
        car.setX(i,car.getX(i)-s.dx*s.hold)
        car.setY(i,car.getY(i)-s.dz*s.hold)
        if (s.braking) state.setX(i,Math.max(state.getX(i),1))
        touched = true
      }
      if (touched) { car.needsUpdate = true; state.needsUpdate = true }
    }
    for (const geo of shadowGeos) {
      const pose = geo.attributes.pose
      let touched = false
      for (const [id,s] of trafficStates) {
        if (s.hold <= .02 || trafficTime === null ||
            trafficTime-(s.seen ?? -9) > .25) continue
        for (let i=0;i<geo.instanceCount;i++) {
          if (Math.hypot(pose.getX(i)-s.x,pose.getY(i)-s.z) > 1) continue
          pose.setX(i,pose.getX(i)-s.dx*s.hold)
          pose.setY(i,pose.getY(i)-s.dz*s.hold)
          touched = true; break
        }
      }
      if (touched) pose.needsUpdate = true
    }
  }
  if (overlay && ctx.tick) ctx.tick(shiftInstances)

  function step(dt,player,action) {
    elapsed += dt; searches = 0
    // The helicopter is a sibling system; read its state lazily (it is
    // published on ctx.expansion after both are created).
    const heli = ctx.expansion?.helicopter?.state ?? null
    if (prevPlayer && dt > 0)
      playerVel = {x:(player.x-prevPlayer.x)/dt,
        y:(player.y-prevPlayer.y)/dt,z:(player.z-prevPlayer.z)/dt}
    prevPlayer = {x:player.x,y:player.y,z:player.z}
    const playerHeight = heightAboveStreet(player.y)
    const counts = lifeCounts(settings,ctx.low)
    for (let spawned=0; people.length < counts.people && spawned<2; spawned++) spawnPerson(player) // cap first-frame burst; population ramps over ~1s
    const landed = action.mode === 'land' && action.age < .3 && action.impact > 6
    // Horizontal player speed for the low/fast dodge. Capped so a
    // teleport/respawn frame does not read as a sonic pass.
    const playerSpeed = Math.min(60,Math.hypot(playerVel.x,playerVel.z))

    for (let i=0;i<people.length;i++) {
      const a = people[i]
      if (i >= counts.people) { a.group.visible = false; continue }
      if (!a.lane) {
        a.group.visible = false
        a.retry -= dt
        if (a.retry <= 0) assign(a,player)
        continue
      }
      a.group.visible = true
      const p = a.group.position
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      if (dist > 300 || playerHeight > 110 && dist > 220) {
        a.lane = null; a.retry = 0; a.group.visible = false; continue
      }
      // Reactions trigger deterministically (personality decides who),
      // with a cooldown so a long swing past does not retrigger every
      // frame — earlier random gating made wave/photo unreliable.
      const reaction = pedReaction({dist,playerHeight,mode:action.mode,
        landed,personality:a.personality,playerSpeed})
      a.cool = Math.max(0,a.cool-dt)
      if (reaction === 'dodge' && a.dodge <= 0) {
        a.dodge = .6; a.react = Math.max(a.react,.8); a.cool = 2
      }
      if (reaction === 'stop') a.stopFor = Math.max(a.stopFor,.45)
      if (reaction === 'flinch' && a.flinch <= 0) {
        a.flinch = .7; a.react = Math.max(a.react,1.1)
      }
      if (reaction === 'gather') a.gather = Math.max(a.gather,rand(3,5.5))
      if (reaction === 'cheer') a.cheer = Math.max(a.cheer,1.8)
      if (reaction === 'clap') a.clap = Math.max(a.clap,2.2)
      if (reaction === 'wave' && a.cool <= 0) { a.wave = 2.4; a.cool = 5 }
      if (reaction === 'photo' && a.cool <= 0) { a.photo = 2; a.cool = 5 }
      if (reaction === 'point' && a.cool <= 0) { a.point = 2.2; a.cool = 5 }
      // Close overhead swing: even shy lookers get a phone out, so a
      // pass overhead always reads (personality only picks wave/photo).
      if (reaction === 'look' && action.mode === 'swing' && dist < 26 &&
          a.cool <= 0) {
        if (a.personality > .5) a.wave = 2.4; else a.photo = 2
        a.cool = 5
      }
      if (reaction === 'look' || reaction === 'wave' ||
          reaction === 'photo' || reaction === 'point')
        a.look = Math.max(a.look,.5)
      // While gathered round a landing, some keep photographing/cheering.
      if (a.gather > 0 && dist < 9 && a.cool <= 0) {
        if (a.personality > .55) a.photo = 1.8
        else if (a.personality > .3) a.clap = 1.8
        else a.cheer = 1.6
        a.cool = 4
      }
      a.react = Math.max(0,a.react-dt); a.photo = Math.max(0,a.photo-dt)
      a.gather = Math.max(0,a.gather-dt); a.wave = Math.max(0,a.wave-dt)
      a.dodge = Math.max(0,a.dodge-dt); a.cheer = Math.max(0,a.cheer-dt)
      a.look = Math.max(0,a.look-dt); a.flinch = Math.max(0,a.flinch-dt)
      a.point = Math.max(0,a.point-dt); a.clap = Math.max(0,a.clap-dt)
      a.stopFor = Math.max(0,a.stopFor-dt)
      a.flee = Math.max(0,a.flee-dt); a.idle = Math.max(0,a.idle-dt)
      a.talkCool = Math.max(0,a.talkCool-dt)
      a.idleCool = Math.max(0,a.idleCool-dt)
      a.crossCool = Math.max(0,(a.crossCool||0)-dt)
      a.lookPoint = null
      // A fight nearby overrides everything social: conversations and
      // crossings break up, gathering/cheering stops, and the movement
      // branch below actually runs people away from it. (This used to
      // be applied after movement had already been decided, so people
      // turned and ran on the spot without going anywhere.)
      const danger = ctx.combatDanger
      let dangerMode = 'walk'
      if (danger) {
        const dangerDist = Math.hypot(p.x-danger.x,p.z-danger.z)
        dangerMode = combatReaction({dist:dangerDist,
          personality:a.personality})
      }
      if (dangerMode !== 'walk') {
        a.flee = Math.max(a.flee,.5)
        if (a.talk?.partner) a.talk.partner.talk = null
        a.talk = null; a.cross = null; a.dip = 0; a.idle = 0
        a.gather = a.cheer = a.clap = a.wave = a.photo = a.point = 0
        a.stopFor = 0
        a.lookPoint = {x:danger.x,z:danger.z,height:1.6}
      }
      if (heli?.present && dangerMode === 'walk') {
        const heliDist = Math.hypot(p.x-heli.position.x,p.z-heli.position.z)
        const hr = heliReaction({dist:heliDist,personality:a.personality})
        if (hr === 'flee') {
          a.flee = Math.max(a.flee,.9); a.talk = null; a.idle = 0
          a.lookPoint = {x:heli.position.x,z:heli.position.z,height:55}
        } else if (hr !== 'walk' && dist < 130) {
          a.look = Math.max(a.look,.6)
          a.lookPoint = {x:heli.position.x,z:heli.position.z,height:55}
          if (hr === 'photo' && a.cool <= 0) { a.photo = 2; a.cool = 6 }
        }
      }
      // Strong reactions break up conversations and phone checks.
      if (a.dodge > 0 || a.gather > 0 || a.flinch > 0) {
        if (a.talk?.partner) a.talk.partner.talk = null
        a.talk = null; a.idle = 0
      }
      // Start a conversation: a talker whose cooldown elapsed pairs
      // with the nearest free talker; they meet and chat face to face.
      if (a.talker && !a.talk && !a.cross && !a.free && a.talkCool <= 0 &&
          a.gather <= 0 && a.flee <= 0 && dist < 270) {
        let best = null, bestD = 80
        for (const other of people) {
          if (other === a || !other.talker || other.talk || !other.lane ||
              other.cross || other.free || !other.group.visible) continue
          const d = Math.hypot(other.group.position.x-p.x,
            other.group.position.z-p.z)
          // Same pavement only: nobody meets for a chat in the road.
          const sameSide = other.lane.axis === a.lane.axis
            ? Math.abs(other.lane.coord-a.lane.coord) < 7 : d < 18
          if (sameSide && d < bestD) { bestD = d; best = other }
        }
        if (best) {
          const meet = {x:(p.x+best.group.position.x)/2,
            z:(p.z+best.group.position.z)/2}
          a.talk = {partner:best,meet,phase:'meet',t:rand(10,22)}
          best.talk = {partner:a,meet,phase:'meet',t:a.talk.t}
        } else a.talkCool = rand(3,8)
      }
      // Idle phone check while walking an unhurried stretch.
      if (!a.talk && !a.cross && !a.free && a.idleCool <= 0 &&
          a.look <= 0 && dist > 14 && dangerMode === 'walk') {
        a.idle = rand(2.2,4.5); a.idleCool = rand(14,34)
      }

      let speed = a.speed, desiredYaw = laneYaw(a.lane)
      const toPlayer = Math.atan2(player.x-p.x,player.z-p.z)
      const awayYaw = Math.atan2(p.x-player.x,p.z-player.z)
      if (dangerMode !== 'walk') {
        // Run (or, for the bold outer ring, back away facing it).
        // Probe ahead so nobody flees through a building: if the way
        // out is blocked, slide along the wall instead. Bounded —
        // only people inside the danger ring pay the samples.
        let fx = p.x-danger.x, fz = p.z-danger.z
        const fd = Math.hypot(fx,fz)
        if (fd < .01) { fx = Math.sin(a.slot); fz = Math.cos(a.slot) }
        else { fx /= fd; fz /= fd }
        const clear = (ux,uz) =>
          !sample('x',p.z+uz*1.3,p.x+ux*1.3).blocked
        if (!clear(fx,fz)) {
          const side = a.slot > Math.PI ? 1 : -1
          if (clear(-fz*side,fx*side)) { const t = fx; fx = -fz*side; fz = t*side }
          else if (clear(fz*side,-fx*side)) { const t = fx; fx = fz*side; fz = -t*side }
          else { fx = 0; fz = 0 }
        }
        speed = dangerMode === 'flee' ? 3.45 : 1.25
        if (!fx && !fz) speed = 0 // cornered: stay, facing the fight
        a.free = {x:p.x+fx*speed*dt,z:p.z+fz*speed*dt}
        desiredYaw = dangerMode === 'flee'
          ? Math.atan2(fx,fz)
          : Math.atan2(danger.x-p.x,danger.z-p.z)
      } else if (a.dodge > 0) {
        // Sidestep across the player's line of travel, arms up.
        const dir = dodgeDirection({dx:p.x-player.x,dz:p.z-player.z,
          vx:playerVel.x,vz:playerVel.z})
        a.free = {x:p.x+dir.x*3*dt,z:p.z+dir.z*3*dt}
        desiredYaw = toPlayer; speed = 3
      } else if (a.stopFor > 0) {
        // Player right in front: stop, step back, hands half-raised.
        a.free = {x:p.x+Math.sin(awayYaw)*1.1*dt,
          z:p.z+Math.cos(awayYaw)*1.1*dt}
        desiredYaw = toPlayer; speed = dist < 2.2 ? 1.1 : 0
      } else if (a.flee > 0 && heli?.present) {
        // Scatter out from under the helicopter, glancing up at it.
        const away = Math.atan2(p.x-heli.position.x,p.z-heli.position.z)
        a.free = {x:p.x+Math.sin(away)*3.3*dt,z:p.z+Math.cos(away)*3.3*dt}
        desiredYaw = away; speed = 3.3
      } else if (a.flinch > 0) {
        desiredYaw = toPlayer; speed = 0
      } else if (a.cross) {
        // Cross the road: wait at the kerb looking both ways, then
        // walk the zebra to the far pavement and resume there.
        const c = a.cross
        if (c.wait > 0) {
          c.wait -= dt; speed = 0
          desiredYaw = Math.atan2(c.to.x-p.x,c.to.z-p.z)+
            Math.sin(elapsed*2.2+a.phase)*.85
        } else {
          c.t += dt*1.65/Math.max(1,c.length)
          const k = Math.min(1,c.t)
          a.free = {x:c.from.x+(c.to.x-c.from.x)*k,
            z:c.from.z+(c.to.z-c.from.z)*k}
          a.dip = .15*Math.sin(k*Math.PI)
          desiredYaw = Math.atan2(c.to.x-c.from.x,c.to.z-c.from.z)
          speed = 1.65
          if (k >= 1) {
            a.lane = c.farLane; a.free = null; a.cross = null; a.dip = 0
          }
        }
      } else if (a.talk) {
        const partner = a.talk.partner
        if (!partner?.lane || !partner.group.visible) {
          a.talk = null; a.talkCool = rand(6,16)
        } else {
          const side = a.slot > Math.PI ? .55 : -.55
          const tx = a.talk.meet.x+side, tz = a.talk.meet.z+side*.4
          const dx = tx-p.x, dz = tz-p.z, d = Math.hypot(dx,dz)
          if (a.talk.phase === 'meet' && d > .8) {
            a.free = {x:p.x+dx/d*1.7*dt,z:p.z+dz/d*1.7*dt}
            desiredYaw = Math.atan2(dx,dz); speed = 1.7
          } else {
            a.talk.phase = 'chat'; speed = 0
            desiredYaw = Math.atan2(partner.group.position.x-p.x,
              partner.group.position.z-p.z)
            a.talk.t -= dt
            if (a.talk.t <= 0) {
              partner.talk = null; partner.talkCool = rand(14,34)
              a.talk = null; a.talkCool = rand(14,34)
            }
          }
        }
      } else if (a.idle > 0) {
        desiredYaw = a.yaw; speed = 0 // stopped, checking a phone
      } else if (a.gather > 0 && dist > 4.6) {
        // Gather to a ring slot around where the player landed.
        const tx = player.x+Math.sin(a.slot)*5.4, tz = player.z+Math.cos(a.slot)*5.4
        const dx = tx-p.x, dz = tz-p.z, d = Math.max(.001,Math.hypot(dx,dz))
        a.free = {x:p.x+dx/d*2.4*dt,z:p.z+dz/d*2.4*dt}
        desiredYaw = Math.atan2(dx,dz); speed = 2.4
      } else if (a.cheer > 0 || a.clap > 0 || a.react > 0) {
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
        if (Math.random() < dt*.015) a.lane.dir *= -1 // turn back
        a.check -= dt
        if (a.check <= 0) {
          a.check = rand(.5,1)
          const blocked = aheadBlocked(a,4.5)
          // Sometimes cross the road here instead of turning: only
          // where a far pavement validates, zebra stripes laid down.
          // A long per-person cooldown after each crossing: at a 16%
          // roll per ~0.75 s check with none, a mock-street census
          // had each person crossing every ~27 s and ~31% of all
          // pedestrian-time spent in the road, drivers yielding
          // constantly. Now a crossing is an occasional choice
          // (next one 50-110 s later), still frequent across a
          // whole pavement of people.
          if (!blocked && a.crossCool <= 0 && Math.random() < .16) {
            const crossing = findCrossing(a)
            if (crossing) {
              a.cross = crossing
              a.crossCool = rand(50,110)
              const mid = {x:(crossing.from.x+crossing.to.x)/2,
                z:(crossing.from.z+crossing.to.z)/2}
              props.addCrosswalk(mid.x,STREET_Y+.02,mid.z,
                Math.atan2(crossing.to.x-crossing.from.x,
                  crossing.to.z-crossing.from.z),crossing.length)
            }
          }
          // At a corner, turn onto the cross pavement if it validates
          // (sometimes even when not blocked, for natural routes);
          // otherwise turn back. Never walk into a building.
          if (blocked || Math.random() < .22) {
            const newAxis = a.lane.axis === 'x'?'z':'x'
            let turned = false
            for (const shift of [0,3,-3,6,-6]) {
              const coord = a.lane.along+shift
              if (corridor(newAxis,coord,a.lane.coord)) {
                a.lane = {axis:newAxis,coord,along:a.lane.coord,
                  centre:a.lane.coord,sidewalk:true,
                  dir:Math.random() < .5?-1:1,offset:0}
                turned = true; break
              }
            }
            if (!turned && blocked) a.lane.dir *= -1
          }
        }
        if (a.look > 0 || a.wave > 0 || a.photo > 0 || a.point > 0) {
          // Keep walking, turned toward the player (capped so they do
          // not walk backwards), slower while watching.
          let d = toPlayer-desiredYaw
          while (d > Math.PI) d -= Math.PI*2
          while (d < -Math.PI) d += Math.PI*2
          desiredYaw += clamp(d,-1.15,1.15)
          speed *= .5
        }
      }
      if (a.gather > 0 && dist <= 4.6 && dangerMode === 'walk') { desiredYaw = toPlayer; speed = 0 }
      a.speedNow = speed
      turnToward(a,desiredYaw,7,dt)
      // Pose via the shared figure's modes: walk cycle with counter-
      // swinging arms/shoulders, idle breathing/look-about, talk
      // gestures, phone, and the player reactions (wave/photo/dodge/
      // flinch/cheer/guard). Head tracking overrides the pose below.
      a.phase += dt*gaitRate(speed,a.spec.height,a.spec.dress)
      const stride = Math.min(1,speed/1.35)
      const chatting = a.talk?.phase === 'chat'
      const speaking = chatting &&
        Math.sin(elapsed*.55+a.phase) > -.2 // turns at talking
      let mode = 'walk', posePhase = a.phase, amount = stride
      if (a.dodge > 0) { mode = 'dodge'; posePhase = elapsed+a.phase }
      else if (a.flee > 0) { mode='walk'; amount=Math.min(1,speed/1.35) }
      else if (a.flinch > 0) mode = 'flinch'
      else if (a.cheer > 0) { mode = 'cheer'; posePhase = elapsed+a.phase }
      else if (a.clap > 0) { mode = 'clap'; posePhase = elapsed+a.phase }
      else if (a.photo > 0) mode = 'photo'
      else if (a.point > 0) { mode = 'point'; posePhase = elapsed+a.phase }
      else if (a.wave > 0) { mode = 'wave'; posePhase = elapsed+a.phase }
      else if (a.stopFor > 0) mode = 'guard'
      else if (a.idle > 0) mode = 'phone'
      else if (chatting) { mode = 'talk'; posePhase = elapsed+a.phase }
      else if (speed < .08) { mode = 'idle'; posePhase = elapsed*.9+a.phase }
      poseFigure(a,mode,posePhase,amount)
      // Head tracks the player when interested — yaw and pitch, so
      // overhead swings are watched/photographed looking up — else it
      // keeps the pose's own look-about.
      let headTarget = a.head.rotation.y, pitchTarget = a.head.rotation.x
      if (a.idle > 0) pitchTarget = .48 // down at the phone
      else if (chatting) { // face partner, nod along
        pitchTarget = .06+Math.sin(elapsed*2.4+a.phase)*
          (speaking?.05:.11)
        headTarget = Math.sin(elapsed*.8+a.phase)*.16
      } else if (a.cross?.wait > 0) {
        headTarget = Math.sin(elapsed*2.2+a.phase)*.8 // look both ways
      } else if (a.look > 0 || a.dodge > 0 || a.photo > 0 || a.react > 0 ||
          a.gather > 0 || a.cheer > 0 || a.clap > 0 || a.point > 0 ||
          a.flinch > 0 || a.stopFor > 0 || a.flee > 0) {
        const lp = a.lookPoint
        const lookYaw = lp ? Math.atan2(lp.x-p.x,lp.z-p.z) : toPlayer
        const lookDist = lp ? Math.hypot(lp.x-p.x,lp.z-p.z) : dist
        const lookHeight = lp ? lp.height : playerHeight
        let d = lookYaw-a.yaw
        while (d > Math.PI) d -= Math.PI*2
        while (d < -Math.PI) d += Math.PI*2
        headTarget = clamp(d,-1.05,1.05)
        pitchTarget = clamp(-Math.atan2(lookHeight-1.6,Math.max(2,lookDist)),
          -.85,.45)
      }
      a.headYaw += clamp(headTarget-a.headYaw,-5*dt,5*dt)
      a.headPitch += clamp(pitchTarget-a.headPitch,-4*dt,4*dt)
      a.head.rotation.y = a.headYaw
      a.head.rotation.x = a.headPitch
      a.group.rotation.x = 0; a.group.rotation.z = 0
      a.hop = (a.flinch > 0 ? Math.abs(Math.sin(a.flinch*11))*.07
        : a.react > 0 && a.cheer <= 0 ? Math.abs(Math.sin(a.react*9))*.08 : 0)
      a.phone.visible = a.photo > 0 || a.idle > 0
      if (a.idle > 0) { a.phone.position.set(.07,1.21,.3); a.phone.rotation.x = .5 }
      else { a.phone.position.set(0,1.60,.42); a.phone.rotation.x = -.25 }
      // LOD: detailed body + accessories within 42 m, low body beyond
      // (setDetail swaps the skinned geometry and hides accessories).
      // At 60 m the detailed skinned bodies were a measurable slice
      // of the frame; 42 m is past where the swap reads.
      const showDetail = a.detailShown ? dist < 48 : dist < 42
      if (showDetail !== a.detailShown) {
        a.detailShown = showDetail
        a.setDetail(showDetail)
      }
      // Repeated flash while photographing, not one blink.
      const flashing = a.photo > 0 && (a.photo%0.55) > .42
      a.flash.visible = flashing
      a.flash.material.opacity = flashing ? .95 : 0
      place(a)
    }
    // Step around solid street furniture instead of through it:
    // carts/newsstands/dumpsters/hydrants/trashcans/lamps/bus stops
    // sit on the pavement lanes people walk. Visual push recomputed
    // each frame (like separation below), so walkers slide round.
    let solidCount = 0
    for (const [kind,r] of SOLID_PROP_RADII)
      for (const item of props.pools[kind] || [])
        if (item.placed && item.group.visible) {
          const entry = solidProps[solidCount] ??= {x:0,z:0,r:0}
          entry.x = item.group.position.x
          entry.z = item.group.position.z; entry.r = r
          solidCount++
        }
    solidProps.length = solidCount
    if (solidCount) for (const a of people) {
      if (!a.group.visible || a.cross || !(a.speedNow > .1)) continue
      for (const o of solidProps) {
        const dx = a.group.position.x-o.x, dz = a.group.position.z-o.z
        const min = o.r+.34, d2 = dx*dx+dz*dz
        if (d2 > .0001 && d2 < min*min) {
          const d = Math.sqrt(d2)
          a.group.position.x += dx/d*(min-d)
          a.group.position.z += dz/d*(min-d)
        }
      }
    }
    // Publish who is in the road so drivers yield at zebras (own
    // sim reads shared.crossers; the Manhattan overlay below reads
    // the same pooled list). Objects are reused, never reallocated.
    const shared = ctx.streetLifeTraffic
    if (shared) {
      shared.crossers ??= []
      let n = 0
      for (const a of people) {
        const inRoad = a.group.visible &&
          ((a.cross && a.cross.wait <= 0) || a.dodge > 0 || a.flee > 0)
        if (!inRoad) continue
        const entry = shared.crossers[n] ??= {x:0,z:0,vx:0,vz:0}
        entry.x = a.group.position.x; entry.z = a.group.position.z
        if (a.cross) {
          const dx = a.cross.to.x-a.cross.from.x
          const dz = a.cross.to.z-a.cross.from.z
          const len = Math.max(1,Math.hypot(dx,dz))
          entry.vx = dx/len*1.65; entry.vz = dz/len*1.65
        } else { entry.vx = 0; entry.vz = 0 }
        n++
      }
      shared.crossers.length = n
    }
    for (let i=0;i<people.length;i++) {
      const a=people[i]; if(!a.group.visible) continue
      for (let j=i+1;j<people.length;j++) {
        const b=people[j]; if(!b.group.visible) continue
        const dx=b.group.position.x-a.group.position.x
        const dz=b.group.position.z-a.group.position.z
        const d=Math.hypot(dx,dz)
        if (d>0.01&&d<.72) {
          const push=(.72-d)*.5
          a.group.position.x-=dx/d*push; a.group.position.z-=dz/d*push
          b.group.position.x+=dx/d*push; b.group.position.z+=dz/d*push
        }
      }
    }
    props.step(dt,player,action,heli)
  }
  return {step,people,honk,offsetNativeCars,trafficStates,props}
}

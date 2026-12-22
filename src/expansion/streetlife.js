import * as T from 'three'
import {densityScale} from './settings.js'
import {nativeReaction,desiredSpeed,stepHeldCar,newHeldCar,densityKeep,
  carSize,STOP_GAP} from '../island/traffic/react.js'
import {createStreetProps,propCounts} from './props.js'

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
export function pedReaction({dist,playerHeight,mode,landed=false,personality=0}) {
  if (dist < 5.5 && playerHeight < 4 &&
      (landed || mode === 'land' || mode === 'air'))
    return 'dodge'
  if (dist < 3.4 && playerHeight < 3 && (mode === 'ground' || mode === 'land'))
    return 'stop' // player right in front: stop and step back
  if (landed && dist < 10 && playerHeight < 6) return 'flinch'
  if (landed && dist < 28 && playerHeight < 10)
    return personality > .45 ? 'gather' : 'cheer'
  if (mode === 'swing' && dist < 42 && playerHeight > 6 && playerHeight < 46)
    return personality > .68 ? 'wave' : personality > .34 ? 'photo' : 'look'
  if (dist < 22 && playerHeight < 18) return 'look'
  return 'walk'
}

// What a pedestrian does about the news helicopter passing overhead
// (horizontal distance to the point under it). Close: scatter out from
// under it, shielding their face; nearer ring: look up / photograph.
export function heliReaction({dist,personality=0}) {
  if (dist < 42) return 'flee'
  if (dist < 90) return personality > .45 ? 'photo' : 'look'
  return 'walk'
}

const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const topColours = [0x334155,0x7f1d1d,0x14532d,0x713f12,0x1e3a5f,0x581c87,
  0x0f766e,0x9a3412,0xe5e7eb,0x111827,0xb45309,0x065f46,0x9d174d,0x1d4ed8,
  0xf59e0b,0x0ea5e9,0xec4899,0x84cc16]
const bottomColours = [0x1f2937,0x111827,0x374151,0x1e3a5f,0x44403c,
  0x292524,0x713f12,0x7c2d12,0x365314]

// Shared geometries/materials: ~38 people must not mean hundreds of
// unique geometries. Every part is a unit shape scaled per mesh, and
// materials are cached by colour/finish, so variety is free.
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

// A pedestrian's appearance as data: human proportions and variety
// (height/build, skin, hair style/colour, clothing layers, dress/shorts,
// hat/glasses/beard/bag/backpack) chosen from seeded rolls so it is
// unit-testable and every civilian reads as a person, not a capsule.
const skinTones = [0x5c3a21,0x8d5524,0xa0663a,0xc68642,0xe0ac69,0xf1c27d,0xffdbac]
const hairColours = [0x111111,0x2a1a12,0x3b2314,0x6b4423,0x9a6b3f,0xc9a86a,
  0xb8b0a4,0x7a2e1d,0xd6d3d1,0x991b1b]
export const HAIR_STYLES = ['crop','crop','long','bun','ponytail','bob',
  'curly','buzz','bald','hat','cap']
export function personSpec(rolls) {
  const r = i => rolls[i%rolls.length]
  const pickFrom = (list,i) => list[Math.floor(r(i)*list.length)%list.length]
  const dress = r(8) < .2
  const child = r(19) < .07
  const older = !child && r(20) < .12
  return {
    age:child?'child':older?'older':'adult',
    height:child?1.14+r(0)*.24:1.56+r(0)*.32, // children 1.14-1.38 m
    build:.86+r(1)*.36,           // slim to broad
    skin:pickFrom(skinTones,2),
    hair:older?pickFrom([0xb8b0a4,0xd6d3d1,0x9a6b3f],3):pickFrom(hairColours,3),
    hairStyle:pickFrom(HAIR_STYLES,4),
    top:pickFrom(topColours,5),
    bottom:pickFrom(bottomColours,6),
    shoes:pickFrom([0x111111,0xe5e7eb,0x7f1d1d,0x1d4ed8,0x44403c,0xf59e0b],7),
    dress,
    bag:r(9) < .3,
    stoop:older?.14:r(10) < .05?.1:0,
    jacket:r(11) < .45,           // open jacket over a shirt
    shirt:pickFrom(topColours,12),
    shorts:!dress && r(13) < .22,
    sleeves:r(14) < .55,          // long sleeves vs bare forearms
    glasses:r(15) < .18,
    beard:r(16) < .16,
    backpack:r(17) < .24,
    scarf:r(18) < .12,
    headphones:!child && r(21) < .14,
    coffee:!child && r(22) < .16,     // takeaway cup in hand
    shopping:r(23) < .15,             // carrier bags
    hood:r(24) < .13,                 // hoodie hood up
    headscarf:!child && r(25) < .07,
    hivis:!child && r(26) < .06,      // worker vest + hard hat
    tie:!child && r(27) < .1
  }
}

export function makePerson(detailed=true) {
  const spec = personSpec(Array.from({length:28},()=>Math.random()))
  const detailParts = [] // face/accessories, LOD-hidden at distance
  const detail = mesh => { detailParts.push(mesh); return mesh }
  const g = new T.Group(), b = spec.build
  // Accessory mesh budget: variety must not stack into draw calls.
  const room = () => {
    let n = 0; g.traverse(o => { if (o.isMesh) n++ }); return n < 32
  }
  const hipY = .88, shoulderY = 1.4
  // Hips + tapered torso + shoulders: a clothed human trunk, not a slab.
  // A jacket is two side panels over a contrasting shirt front.
  g.add(part(unitBox,.34*b,.2,.22,spec.dress?spec.top:spec.bottom,0,hipY,0,.75))
  if (spec.jacket && detailed) {
    g.add(part(unitCyl,.42*b,.56,.26,spec.shirt,0,1.16,0,.85))
    for (const side of [-1,1])
      g.add(part(unitBox,.15*b,.54,.27,spec.top,side*.16*b,1.16,.01,.8))
  } else {
    g.add(part(unitCyl,.44*b,.56,.27,spec.top,0,1.16,0,.8))
    if (detailed) // shirt placket / zip line down the front
      g.add(part(unitBox,.05,.5,.02,spec.shirt,0,1.16,.135,.85))
  }
  if (detailed) // belt line where top meets bottoms
    g.add(part(unitCyl,.4*b,.06,.25,0x1c1917,0,.97,0,.7))
  if (spec.dress) { // skirt flare to the knees
    const skirt = new T.Mesh(new T.CylinderGeometry(.2*b,.35*b,.52,12),
      mat(spec.top,.85))
    skirt.position.y = .64; g.add(skirt)
  }
  if (spec.hivis && detailed && room()) { // worker: fluorescent vest, silver bands
    g.add(detail(part(unitCyl,.46*b,.5,.29,0xa3e635,0,1.16,0,.75)))
    g.add(detail(part(unitCyl,.47*b,.07,.3,0xd4d4d8,0,1.06,0,.4,.3)))
  }
  if (spec.tie && detailed && !spec.hivis && room())
    g.add(detail(part(unitBox,.07,.42,.02,pick(topColours),0,1.18,.145,.7)))
  if (spec.scarf && detailed)
    g.add(part(unitCyl,.24,.12,.24,pick(topColours),0,1.43,0,.95))
  if (spec.backpack && detailed) {
    g.add(part(unitBox,.34*b,.44,.17,pick(topColours),0,1.18,-.2,.9))
    g.add(part(unitBox,.26*b,.2,.05,pick(bottomColours),0,1.06,-.29,.9))
  } else if (spec.bag && detailed)
    g.add(part(unitBox,.3,.36,.12,pick(topColours),.3*b,1.0,-.05,.85))
  // Head group so it can look at the player independently of the body.
  const head = new T.Group(); head.position.y = 1.46; g.add(head)
  if (spec.age === 'child') head.scale.setScalar(1.16)
  head.add(part(unitCyl,.09,.12,.09,spec.skin,0,.01,0,.65)) // neck
  head.add(part(unitSphere,.205,.26,.225,spec.skin,0,.17,0,.6)) // skull/face
  head.add(part(unitSphere,.07,.09,.07,spec.skin,0,.1,.1,.6)) // jaw/chin
  if (detailed) {
    // Eyes, brows, nose, mouth: small dark marks that read as a face
    // at street distance without a texture.
    for (const side of [-1,1]) {
      head.add(part(unitSphere,.032,.04,.02,0x14100c,side*.045,.2,.105,.35))
      head.add(part(unitBox,.055,.014,.015,spec.hair,side*.045,.245,.105,.9))
      head.add(part(unitSphere,.035,.06,.03,spec.skin,side*.105,.17,0,.65)) // ear
    }
    head.add(part(unitBox,.035,.07,.04,spec.skin,0,.15,.115,.6)) // nose
    head.add(part(unitBox,.06,.016,.015,0x7c4a3a,0,.075,.1,.7)) // mouth
    if (spec.glasses)
      head.add(part(unitBox,.17,.055,.02,0x111111,0,.2,.115,.3))
    if (spec.beard)
      head.add(part(unitSphere,.17,.16,.14,spec.hair,0,.06,.045,.95))
  }
  const hairMat = mat(spec.hair,.92)
  const hairCap = (arc,scaleY=1.22,y=.185,z=-.012) => {
    const cap = new T.Mesh(
      new T.SphereGeometry(.118,14,9,0,Math.PI*2,0,Math.PI*arc),hairMat)
    cap.scale.set(1,scaleY,1.08); cap.position.set(0,y,z); head.add(cap)
  }
  if (['crop','bun','long','ponytail','bob'].includes(spec.hairStyle))
    hairCap(.58)
  if (spec.hairStyle === 'buzz') hairCap(.52,1.16,.19)
  if (spec.hairStyle === 'curly') { // afro/curls: a bigger rough sphere
    const afro = part(unitSphere,.27,.3,.27,spec.hair,0,.24,-.02,.98)
    head.add(afro)
  }
  if (spec.hairStyle === 'bun')
    head.add(part(unitSphere,.11,.11,.11,spec.hair,0,.31,-.1,.92))
  if (spec.hairStyle === 'ponytail')
    head.add(part(unitCyl,.07,.4,.07,spec.hair,0,.08,-.14,.92))
  if (spec.hairStyle === 'long')
    head.add(part(unitBox,.21,.46,.07,spec.hair,0,-.04,-.105,.92))
  if (spec.hairStyle === 'bob')
    head.add(part(unitBox,.23,.3,.2,spec.hair,0,.08,-.035,.92))
  if (spec.hairStyle === 'hat') {
    head.add(part(unitCyl,.31,.03,.31,spec.top,0,.27,0,.85))
    head.add(part(unitCyl,.2,.13,.2,spec.top,0,.33,0,.85))
  }
  if (spec.hairStyle === 'cap') {
    const cap = new T.Mesh(
      new T.SphereGeometry(.12,14,8,0,Math.PI*2,0,Math.PI*.5),mat(spec.top,.85))
    cap.scale.set(1,1.1,1.05); cap.position.y = .2; head.add(cap)
    head.add(part(unitBox,.16,.02,.15,spec.top,0,.24,.16,.85)) // brim
  }
  if (detailed && spec.headscarf && room()) { // wraps hair, drapes to shoulders
    const wrap = part(unitSphere,.25,.3,.26,pick(topColours),0,.19,-.03,.9)
    head.add(detail(wrap))
    head.add(detail(part(unitBox,.24,.3,.06,wrap.material.color.getHex(),
      0,-.08,-.1,.9)))
  } else if (detailed && spec.hood && room()) { // hoodie hood up around the head
    const hood = part(unitSphere,.27,.32,.28,spec.top,0,.18,-.055,.9)
    head.add(detail(hood))
  }
  if (detailed && spec.hivis && room()) { // hard hat over whatever hair
    head.add(detail(part(unitCyl,.3,.035,.3,0xfacc15,0,.285,0,.5)))
    head.add(detail(part(unitSphere,.22,.16,.22,0xfacc15,0,.3,0,.5)))
  }
  if (detailed && spec.headphones && !spec.headscarf && !spec.hood && room()) {
    head.add(detail(part(unitBox,.05,.22,.05,0x111111,0,.33,0,.5)))
    for (const side of [-1,1])
      head.add(detail(part(unitCyl,.09,.05,.09,0x1f2937,side*.115,.19,0,.5)))
  }
  // Jointed limbs: thigh+shin+shoe, upper arm+forearm+hand. Shorts and
  // short sleeves show skin; low quality drops the second segment (and
  // face/bag) to save draw calls.
  const legs = [], arms = []
  const legTop = spec.dress ? spec.skin : spec.bottom
  const legLow = spec.dress || spec.shorts ? spec.skin : spec.bottom
  for (const side of [-1,1]) {
    const hip = new T.Group(); hip.position.set(side*.1*b,hipY,0); g.add(hip)
    hip.add(part(unitBox,.15*b,.46,.17,legTop,0,-.22,0,.8))
    let knee = null
    if (detailed) {
      knee = new T.Group(); knee.position.y = -.44; hip.add(knee)
      knee.add(part(unitBox,.12*b,.42,.14,legLow,0,-.2,0,.8))
      knee.add(part(unitBox,.12,.07,.27,spec.shoes,0,-.42,.055,.55))
    } else {
      hip.add(part(unitBox,.12,.07,.27,spec.shoes,0,-.85,.055,.55))
    }
    legs.push({hip,knee})
    const shoulder = new T.Group()
    shoulder.position.set(side*.25*b,shoulderY-.04,0); g.add(shoulder)
    shoulder.add(part(unitBox,.11*b,.32,.13,spec.top,0,-.15,0,.8))
    let elbow = null
    if (detailed) {
      elbow = new T.Group(); elbow.position.y = -.31; shoulder.add(elbow)
      elbow.add(part(unitBox,.095*b,.28,.11,
        spec.sleeves?spec.top:spec.skin,0,-.13,0,.7))
      elbow.add(part(unitSphere,.09,.11,.09,spec.skin,0,-.3,0,.65))
    } else {
      shoulder.add(part(unitSphere,.09,.11,.09,spec.skin,0,-.36,0,.65))
    }
    arms.push({shoulder,elbow})
  }
  if (detailed && spec.coffee && !spec.shopping && room()) {
    const cup = part(unitCyl,.07,.13,.07,0xf5f5f4,.3,.78,.14,.7)
    g.add(detail(cup))
    g.add(detail(part(unitCyl,.075,.04,.075,0x713f12,.3,.82,.14,.8)))
  }
  if (detailed && spec.shopping && room()) {
    g.add(detail(part(unitBox,.24,.34,.13,pick(topColours),-.34,.62,.05,.9)))
    if (!spec.bag)
      g.add(detail(part(unitBox,.2,.28,.11,pick(topColours),.34,.66,-.03,.9)))
  }
  const phone = part(unitBox,.09,.17,.03,0x0a0a0a,.3,1.54,.26,.35)
  phone.visible = false; g.add(phone)
  const flash = new T.Mesh(new T.SphereGeometry(.1,8,6),
    new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0}))
  flash.position.set(.3,1.62,.34); g.add(flash)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,legs,arms,head,phone,flash,spec,detailParts}
}

export function createStreetLife(ctx,{motor,settings}) {
  const geo = motor.geo, nearby = []
  const people = []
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
      idle:0,idleCool:rand(6,26),cross:null,flee:0,dip:0,
      detailShown:true,lookPoint:null}
    agent.group.scale.setScalar(agent.scale)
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
          speed:s ? s.speed : n.speed,playerHeight,wid:n.wid,len:n.len})
        let obstacleGap = react.obstacleGap, obstacleSpeed = 0, stopGap = STOP_GAP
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
    while (people.length < counts.people) spawnPerson(player)
    const landed = action.mode === 'land' && action.age < .3 && action.impact > 6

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
        landed,personality:a.personality})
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
      if (reaction === 'wave' && a.cool <= 0) { a.wave = 2.4; a.cool = 5 }
      if (reaction === 'photo' && a.cool <= 0) { a.photo = 2; a.cool = 5 }
      // Close overhead swing: even shy lookers get a phone out, so a
      // pass overhead always reads (personality only picks wave/photo).
      if (reaction === 'look' && action.mode === 'swing' && dist < 26 &&
          a.cool <= 0) {
        if (a.personality > .5) a.wave = 2.4; else a.photo = 2
        a.cool = 5
      }
      if (reaction === 'look' || reaction === 'wave' || reaction === 'photo')
        a.look = Math.max(a.look,.5)
      // While gathered round a landing, some keep photographing/cheering.
      if (a.gather > 0 && dist < 9 && a.cool <= 0) {
        if (a.personality > .55) a.photo = 1.8; else a.cheer = 1.6
        a.cool = 4
      }
      a.react = Math.max(0,a.react-dt); a.photo = Math.max(0,a.photo-dt)
      a.gather = Math.max(0,a.gather-dt); a.wave = Math.max(0,a.wave-dt)
      a.dodge = Math.max(0,a.dodge-dt); a.cheer = Math.max(0,a.cheer-dt)
      a.look = Math.max(0,a.look-dt); a.flinch = Math.max(0,a.flinch-dt)
      a.stopFor = Math.max(0,a.stopFor-dt)
      a.flee = Math.max(0,a.flee-dt); a.idle = Math.max(0,a.idle-dt)
      a.talkCool = Math.max(0,a.talkCool-dt)
      a.idleCool = Math.max(0,a.idleCool-dt)
      a.lookPoint = null
      if (heli?.present) {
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
          a.look <= 0 && dist > 14) {
        a.idle = rand(2.2,4.5); a.idleCool = rand(14,34)
      }

      let speed = a.speed, desiredYaw = laneYaw(a.lane)
      const toPlayer = Math.atan2(player.x-p.x,player.z-p.z)
      const awayYaw = Math.atan2(p.x-player.x,p.z-player.z)
      if (a.dodge > 0) {
        // Sidestep/jump away from the player's line, arms up.
        a.free = {x:p.x+Math.sin(awayYaw)*3*dt,z:p.z+Math.cos(awayYaw)*3*dt}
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
        if (Math.random() < dt*.015) a.lane.dir *= -1 // turn back
        a.check -= dt
        if (a.check <= 0) {
          a.check = rand(.5,1)
          const blocked = aheadBlocked(a,4.5)
          // Sometimes cross the road here instead of turning: only
          // where a far pavement validates, zebra stripes laid down.
          if (!blocked && Math.random() < .16) {
            const crossing = findCrossing(a)
            if (crossing) {
              a.cross = crossing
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
        if (a.look > 0 || a.wave > 0 || a.photo > 0) {
          // Keep walking, turned toward the player (capped so they do
          // not walk backwards), slower while watching.
          let d = toPlayer-desiredYaw
          while (d > Math.PI) d -= Math.PI*2
          while (d < -Math.PI) d += Math.PI*2
          desiredYaw += clamp(d,-1.15,1.15)
          speed *= .5
        }
      }
      if (a.gather > 0 && dist <= 4.6) { desiredYaw = toPlayer; speed = 0 }
      turnToward(a,desiredYaw,7,dt)
      // Walk cycle: stride, knee bend on swing-through, counter-swinging
      // arms with elbow bend, shoulder/hip counter-rotation and bob.
      a.phase += dt*(1.7+speed*2.7)
      const stride = Math.min(1,speed/1.35)
      const swing = Math.sin(a.phase)*stride*.55
      a.legs[0].hip.rotation.x = swing; a.legs[1].hip.rotation.x = -swing
      a.legs[0].hip.rotation.z = .03; a.legs[1].hip.rotation.z = -.03
      if (a.legs[0].knee) {
        a.legs[0].knee.rotation.x = Math.max(0,-Math.cos(a.phase))*stride*.8
        a.legs[1].knee.rotation.x = Math.max(0,Math.cos(a.phase))*stride*.8
      }
      const chatting = a.talk?.phase === 'chat'
      const speaking = chatting &&
        Math.sin(elapsed*.55+a.phase) > -.2 // turns at talking
      const waveArm = a.wave > 0 || a.cheer > 0
      const armsUp = a.photo > 0 ? -2.5 : a.dodge > 0 || a.flinch > 0 ? -2.3
        : a.flee > 0 ? -2.75 // shielding face from the downdraft
        : a.stopFor > 0 ? -1.15
        : a.idle > 0 ? -1.05 // phone held up in front
        : speaking ? -.85+Math.sin(elapsed*3.1+a.phase)*.35 // gesturing
        : null
      a.arms[0].shoulder.rotation.x = armsUp ?? -swing*.8
      a.arms[1].shoulder.rotation.x = armsUp ?? swing*.8
      a.arms[0].shoulder.rotation.y = Math.sin(a.phase)*stride*.18
      a.arms[1].shoulder.rotation.y = -Math.sin(a.phase)*stride*.18
      if (a.arms[0].elbow) {
        const bend = a.photo > 0 ? -.2 : a.dodge > 0 || a.flinch > 0 ? -.5
          : a.flee > 0 ? -1.15 : a.stopFor > 0 ? -.7
          : a.idle > 0 ? -.8 : speaking ? -.55 : null
        a.arms[0].elbow.rotation.x = bend ?? -.3-Math.max(0,swing)*.6
        a.arms[1].elbow.rotation.x = bend ?? -.3-Math.max(0,-swing)*.6
        a.arms[1].elbow.rotation.z = waveArm
          ? Math.sin(elapsed*10+a.phase)*.6 : 0
        a.arms[0].elbow.rotation.z = a.cheer > 0
          ? -Math.sin(elapsed*10+a.phase)*.6 : 0
      }
      a.arms[0].shoulder.rotation.z =
        a.cheer > 0 ? -2.65+Math.sin(elapsed*9+a.phase)*.3
        : a.dodge > 0 || a.flinch > 0 ? -.55 : .08
      a.arms[1].shoulder.rotation.z =
        waveArm ? 2.65 : a.dodge > 0 || a.flinch > 0 ? .55 : -.08
      // Head tracks the player when interested — yaw and pitch, so
      // overhead swings are watched/photographed looking up — else it
      // faces travel with a slight bob and any stoop.
      let headTarget = 0, pitchTarget = a.spec.stoop*.6
      if (a.idle > 0) pitchTarget = .48 // down at the phone
      else if (chatting) { // face partner, nod along
        pitchTarget = .06+Math.sin(elapsed*2.4+a.phase)*
          (speaking?.05:.11)
        headTarget = Math.sin(elapsed*.8+a.phase)*.16
      } else if (a.cross?.wait > 0) {
        headTarget = Math.sin(elapsed*2.2+a.phase)*.8 // look both ways
      } else if (a.look > 0 || a.dodge > 0 || a.photo > 0 || a.react > 0 ||
          a.gather > 0 || a.cheer > 0 || a.flinch > 0 || a.stopFor > 0 ||
          a.flee > 0) {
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
      a.head.rotation.x = a.headPitch+Math.sin(a.phase*2)*stride*.03
      a.group.rotation.z = Math.sin(a.phase)*stride*.04
      a.group.rotation.x = a.spec.stoop+speed*.03
      a.hop = (a.cheer > 0 ? Math.abs(Math.sin(a.cheer*8))*.17
        : a.flinch > 0 ? Math.abs(Math.sin(a.flinch*11))*.09
        : a.react > 0 ? Math.abs(Math.sin(a.react*9))*.1 : 0)
        +Math.abs(Math.cos(a.phase))*stride*.012
      a.phone.visible = a.photo > 0 || a.idle > 0
      if (a.idle > 0) a.phone.position.set(0,1.22,.3)
      else a.phone.position.set(.3,1.54,.26)
      // LOD: face/accessory detail only within 75 m.
      const showDetail = dist < 75
      if (showDetail !== a.detailShown) {
        a.detailShown = showDetail
        for (const m of a.detailParts || []) m.visible = showDetail
      }
      // Repeated flash while photographing, not one blink.
      const flashing = a.photo > 0 && (a.photo%0.55) > .42
      a.flash.visible = flashing
      a.flash.material.opacity = flashing ? .95 : 0
      place(a)
    }
    props.step(dt,player,action,heli)
  }
  return {step,people,honk,offsetNativeCars,trafficStates,props}
}

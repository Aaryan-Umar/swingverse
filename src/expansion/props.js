import * as T from 'three'
import {densityScale} from './settings.js'

// Street props layered over the native cities: bus stops with waiting
// people, simple parked cars (static, deliberately outside the native
// traffic system — no routes, no reactions, just a collider so the
// player can land on one), cone clusters, varied streetlights, zebra
// crossings where pedestrians actually cross, and pigeons/birds that
// scatter. Placement is validated by streetlife.js against the real
// colliders (the `place` callback); this module only builds, pools,
// recycles and animates. Everything is pooled and density-capped so
// props never become a per-frame allocation or draw-call problem.

const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))

// Caps by density setting. Structures follow the people setting,
// parked cars/cones the traffic setting; lamps are environment and
// stay (capped) even at low density. `low` is the phone/low-GPU cap.
export function propCounts(settings,low=false) {
  const people = densityScale(settings.people)
  const traffic = densityScale(settings.traffic)
  const cap = n => Math.round(n*(low?.45:1))
  return {
    busStops:cap(4*people),
    parked:cap(10*traffic),
    coneClusters:cap(5*traffic),
    lamps:cap(14),
    pigeonFlocks:cap(3*people),
    birds:cap(7*people),
    crosswalks:6
  }
}

const unitBox = new T.BoxGeometry(1,1,1)
const unitSphere = new T.SphereGeometry(1,12,9)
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
const carColours = [0x9ca3af,0x1f2937,0xe5e7eb,0x7f1d1d,0x1e3a5f,0x14532d,
  0x713f12,0x581c87,0x0f766e,0xb45309,0x334155,0x991b1b,0x065f46,0xf59e0b]

// A simple parked car as data + mesh. Types vary the silhouette
// (sedan/hatch/van/pickup); wheels, glass, lights and mirrors sell it
// at street distance. Forward is +z, footprint ~1.85 x 4.4 m.
export const CAR_TYPES = ['sedan','sedan','hatch','van','pickup','estate']
export function parkedCarSpec(rolls) {
  const r = i => rolls[i%rolls.length]
  const pickFrom = (list,i) => list[Math.floor(r(i)*list.length)%list.length]
  return {type:pickFrom(CAR_TYPES,0),color:pickFrom(carColours,1),
    length:4.1+r(2)*.7,width:1.78+r(3)*.16,roofRack:r(4)<.18,
    dirty:r(5)<.3}
}
export function makeParkedCar(spec=parkedCarSpec(
    Array.from({length:6},()=>Math.random()))) {
  const g = new T.Group(), L = spec.length, W = spec.width
  const paint = spec.dirty ? .72 : .32
  const bodyH = spec.type === 'van' ? .95 : .62
  g.add(part(unitBox,W,bodyH,L,spec.color,0,.38+bodyH/2,0,paint,.25))
  g.add(part(unitBox,W*.96,.22,L*.94,0x111827,0,.3,0,.8)) // shadow skirt
  if (spec.type === 'van') {
    g.add(part(unitBox,W*.94,.85,L*.82,spec.color,0,1.35,-.15,paint,.25))
    g.add(part(unitBox,W*.9,.5,.06,0x0f172a,0,1.42,L*.27,.15,.4)) // windscreen
    g.add(part(unitBox,W*.9,.42,.06,0x0f172a,0,1.45,-L*.47,.15,.4))
  } else if (spec.type === 'pickup') {
    g.add(part(unitBox,W*.92,.62,L*.34,0x0f172a,0,1.18,L*.16,.15,.4))
    g.add(part(unitBox,W*.94,.1,L*.34,spec.color,0,1.52,L*.16,paint,.25))
    g.add(part(unitBox,W*.9,.34,L*.4,0x1c1917,0,.98,-L*.26,.9)) // open bed
  } else {
    const cabL = spec.type === 'hatch' || spec.type === 'estate'
      ? L*.58 : L*.46
    const cabZ = spec.type === 'sedan' ? -.12 : -.3
    g.add(part(unitBox,W*.88,.55,cabL,0x0f172a,0,1.16,cabZ,.15,.4)) // glass
    g.add(part(unitBox,W*.9,.09,cabL*.92,spec.color,0,1.47,cabZ,paint,.25))
    for (const side of [-1,1]) // pillars
      g.add(part(unitBox,.07,.55,.09,spec.color,side*W*.44,1.16,
        cabZ+cabL/2-.05,paint,.25))
  }
  if (spec.roofRack && spec.type !== 'pickup')
    g.add(part(unitBox,W*.7,.12,L*.4,0x292524,0,1.6,-.2,.85))
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    const wheel = part(unitCyl,.62,.24,.62,0x0a0a0a,
      sx*(W/2-.05),.31,sz*(L/2-.85),.9)
    wheel.rotation.z = Math.PI/2; g.add(wheel)
    const hub = part(unitCyl,.3,.26,.3,0x9ca3af,
      sx*(W/2-.05),.31,sz*(L/2-.85),.35,.6)
    hub.rotation.z = Math.PI/2; g.add(hub)
  }
  for (const side of [-1,1]) {
    g.add(part(unitBox,.42,.14,.06,0xfde68a,side*W*.3,.72,L/2+.01,.25))
    g.add(part(unitBox,.42,.13,.06,0xb91c1c,side*W*.3,.74,-L/2-.01,.25))
    g.add(part(unitBox,.16,.1,.05,spec.color,side*(W/2+.07),1.12,L*.24,paint,.25))
  }
  g.add(part(unitBox,W*.7,.16,.05,0xe5e7eb,0,.48,L/2+.02,.5)) // plate
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,spec}
}

// Bus stop: shelter, bench, sign and ad panel. Faces +z (the road);
// waiting spots are along the bench/back panel.
export function makeBusStop() {
  const g = new T.Group()
  const frame = 0x1f2937
  for (const x of [-1.9,1.9]) {
    g.add(part(unitCyl,.09,2.5,.09,frame,x,1.25,-.55,.45,.5))
    g.add(part(unitCyl,.09,2.5,.09,frame,x,1.25,.55,.45,.5))
  }
  g.add(part(unitBox,4.3,.1,1.5,0x334155,0,2.56,0,.5,.3)) // roof
  g.add(part(unitBox,4.3,.16,.08,0x0ea5e9,0,2.42,.72,.5)) // route stripe
  const glass = new T.MeshStandardMaterial({color:0xbae6fd,transparent:true,
    opacity:.28,roughness:.12,metalness:.1})
  const back = new T.Mesh(unitBox,glass)
  back.scale.set(3.9,1.7,.04); back.position.set(0,1.35,-.55); g.add(back)
  const side = new T.Mesh(unitBox,glass)
  side.scale.set(.04,1.7,1.1); side.position.set(-1.9,1.35,0); g.add(side)
  g.add(part(unitBox,3.4,.08,.45,0x713f12,0,.62,-.3,.8)) // bench
  for (const x of [-1.4,0,1.4])
    g.add(part(unitBox,.08,.62,.4,frame,x,.31,-.3,.5,.4))
  // Ad panel with a bright poster, and the stop sign on its own pole.
  g.add(part(unitBox,1.1,1.7,.12,frame,2.55,1.15,-.2,.5,.3))
  g.add(part(unitBox,.95,1.5,.03,pick([0xec4899,0xf59e0b,0x0ea5e9,0x84cc16]),
    2.55,1.15,-.13,.7))
  g.add(part(unitBox,.8,.35,.035,0xffffff,2.55,1.62,-.13,.7))
  g.add(part(unitCyl,.06,3,.06,frame,-2.7,1.5,.4,.45,.5))
  g.add(part(unitBox,.62,.8,.05,0x1d4ed8,-2.7,2.75,.4,.45))
  g.add(part(unitBox,.5,.22,.055,0xffffff,-2.7,2.92,.4,.45))
  g.add(part(unitBox,.5,.14,.055,0xfde68a,-2.7,2.55,.4,.45))
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

export function makeConeCluster(n=4) {
  const g = new T.Group()
  for (let i=0;i<n;i++) {
    const cone = new T.Group()
    cone.position.set(rand(-.35,.35),0,i*1.7+rand(-.3,.3))
    if (Math.random() < .18) { // one knocked over
      cone.rotation.z = Math.PI/2.1; cone.position.y = .16
    }
    cone.add(part(unitBox,.42,.05,.42,0x9a3412,0,.025,0,.85))
    const body = new T.Mesh(new T.CylinderGeometry(.035,.19,.62,12),
      mat(0xea580c,.7))
    body.position.y = .36; cone.add(body)
    const band = new T.Mesh(new T.CylinderGeometry(.105,.135,.16,12),
      mat(0xf8fafc,.5))
    band.position.y = .38; cone.add(band)
    g.add(cone)
  }
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

// Streetlight variants: single arm, double arm, lantern post, modern
// blade. Head material is per-lamp so a few can flicker and all can
// follow the night factor; there are no real lights (perf).
export const LAMP_VARIANTS = ['arm','arm','double','lantern','modern']
export function makeStreetlight(variant=pick(LAMP_VARIANTS)) {
  const g = new T.Group()
  const pole = 0x27272a, warm = Math.random() < .72
  const headMat = new T.MeshStandardMaterial({
    color:warm?0xffd9a0:0xdbeafe,emissive:warm?0xffb45e:0x9fc4ff,
    emissiveIntensity:.25,roughness:.4})
  const head = (x,y,z,w=.62) => {
    const m = new T.Mesh(unitBox,headMat)
    m.scale.set(w,.09,.24); m.position.set(x,y,z); g.add(m); return m
  }
  const height = variant === 'lantern' ? 4.2 : rand(5.6,7.4)
  g.add(part(unitCyl,.16,.5,.16,0x3f3f46,0,.25,0,.6,.4)) // base
  g.add(part(unitCyl,.09,height,.09,pole,0,height/2,0,.45,.55))
  if (variant === 'arm' || variant === 'double') {
    for (const dir of variant === 'double' ? [1,-1] : [1]) {
      const arm = part(unitBox,.07,.07,1.9,pole,0,height-.25,dir*.9,.45,.55)
      arm.rotation.x = dir*-.1; g.add(arm)
      g.add(part(unitBox,.3,.12,.7,pole,0,height-.08,dir*1.75,.45,.55))
      head(0,height-.16,dir*1.75)
    }
  } else if (variant === 'lantern') {
    g.add(part(unitBox,.34,.44,.34,0x18181b,0,height+.18,0,.5,.4))
    const globe = new T.Mesh(unitSphere,headMat)
    globe.scale.set(.24,.3,.24); globe.position.y = height+.16; g.add(globe)
    g.add(part(unitCyl,.3,.14,.3,pole,0,height+.48,0,.5,.4))
    if (Math.random() < .5) // hanging basket
      g.add(part(unitSphere,.42,.3,.42,0x365314,.3,height-.7,0,.95))
  } else { // modern blade, cool LED
    g.add(part(unitBox,.08,.08,1.4,pole,0,height-.05,.65,.4,.6))
    head(0,height-.12,1.3,.9)
  }
  if (Math.random() < .3) // banner on some poles
    g.add(part(unitBox,.05,1.5,.62,pick([0x7f1d1d,0x1e3a5f,0x065f46]),
      .32,height-1.5,0,.85))
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,headMat,variant,flicker:Math.random() < .12,
    phase:rand(0,20)}
}

// Zebra crossing stripes laid across a road. Local +z is the walking
// direction; stripes run across it.
export function makeCrosswalk(width=3.4,length=12) {
  const g = new T.Group()
  const n = Math.max(3,Math.floor(length/1.15))
  for (let i=0;i<n;i++) {
    const stripe = part(unitBox,width,.025,.62,
      i%2?0xe7e5e4:0xf5f5f4,0,.015,-length/2+.7+i*(length-1.4)/(n-1),.9)
    g.add(stripe)
  }
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

// A pigeon: body, head that pecks, tail, wing pivots for the scatter
// flight. Forward +z.
export function makePigeon() {
  const g = new T.Group()
  const tone = pick([0x6b7280,0x4b5563,0x9ca3af,0x78716c,0xe7e5e4,0x374151])
  g.add(part(unitSphere,.17,.15,.26,tone,0,.16,0,.9))
  g.add(part(unitSphere,.13,.12,.13,0x0f766e,0,.22,.1,.55,.25)) // iridescent neck
  const head = new T.Group(); head.position.set(0,.26,.16); g.add(head)
  head.add(part(unitSphere,.1,.1,.1,tone,0,.03,0,.9))
  head.add(part(unitBox,.03,.025,.07,0x292524,0,.01,.08,.7)) // beak
  const tail = part(unitBox,.13,.02,.2,tone,0,.17,-.2,.9)
  tail.rotation.x = .35; g.add(tail)
  const wings = []
  for (const side of [-1,1]) {
    const wing = new T.Group(); wing.position.set(side*.07,.22,0); g.add(wing)
    wing.add(part(unitBox,.3,.015,.2,tone,side*.16,0,-.02,.9))
    wings.push(wing)
  }
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,head,wings}
}

// What a pigeon does about a threat (player landing/running close, a
// helicopter overhead). Pure for tests.
export function birdReaction({dist,threatHeight=0,landed=false}) {
  if (landed && dist < 16) return 'scatter'
  if (dist < 4.5 && threatHeight < 3) return 'scatter'
  if (dist < 8 && threatHeight < 3) return 'hop'
  return 'peck'
}

export function createStreetProps(ctx,{settings,makePerson,place}) {
  const pools = {busStops:[],parked:[],coneClusters:[],lamps:[],
    pigeonFlocks:[],crosswalks:[]}
  const birds = []
  let elapsed = 0, placeBudget = 0
  const night = () => clamp(ctx.u?.night?.value ?? .55,0,1)

  function addItem(kind,group,extra={}) {
    group.visible = false
    // Static props frustum-cull normally (people/pigeons do not: their
    // parts move around the group origin).
    group.traverse(o => { if (o.isMesh) o.frustumCulled = true })
    ctx.scene.add(group)
    const item = {kind,group,placed:false,retry:rand(0,1.5),...extra}
    pools[kind].push(item)
    return item
  }
  function ensure(counts) {
    while (pools.busStops.length < counts.busStops) {
      const item = addItem('busStops',makeBusStop(),{waiters:[]})
      const n = 1+Math.floor(Math.random()*3)
      for (let i=0;i<n;i++) {
        const made = makePerson(!ctx.low)
        made.group.visible = false
        ctx.scene.add(made.group)
        item.waiters.push({...made,sitting:i === 0 && Math.random() < .5,
          phase:rand(0,9),usesPhone:Math.random() < .45,look:rand(0,6),
          slotX:-1.3+i*1.25})
      }
    }
    while (pools.parked.length < counts.parked)
      addItem('parked',makeParkedCar().group,{})
    while (pools.coneClusters.length < counts.coneClusters)
      addItem('coneClusters',makeConeCluster(3+Math.floor(Math.random()*3)))
    while (pools.lamps.length < counts.lamps) {
      const lamp = makeStreetlight()
      addItem('lamps',lamp.group,{lamp})
    }
    while (pools.pigeonFlocks.length < counts.pigeonFlocks) {
      const flock = {birds:[],centre:null,scatter:0}
      const n = ctx.low ? 5 : 8
      for (let i=0;i<n;i++) {
        const p = makePigeon()
        p.group.visible = false
        ctx.scene.add(p.group)
        flock.birds.push({...p,home:{x:rand(-2.4,2.4),z:rand(-2.4,2.4)},
          phase:rand(0,9),yaw:rand(0,6.28),fly:0,orbit:rand(6,15),
          height:rand(5,11),speed:rand(.7,1.15)})
      }
      pools.pigeonFlocks.push({kind:'pigeonFlocks',flock,placed:false,
        retry:rand(0,2),group:{visible:false,position:new T.Vector3()}})
    }
    while (pools.crosswalks.length < counts.crosswalks)
      addItem('crosswalks',makeCrosswalk())
    while (birds.length < counts.birds) {
      const p = makePigeon()
      p.group.scale.setScalar(1.7); p.group.visible = false
      ctx.scene.add(p.group)
      birds.push({...p,angle:rand(0,6.28),radius:rand(45,130),
        height:rand(28,60),speed:rand(.05,.11)*(Math.random()<.5?-1:1),
        phase:rand(0,9),centre:null})
    }
  }

  // Parked-car colliders for the movers list (static, tag 'parked-car'
  // so native traffic reactions and car-damage never touch them; the
  // player can still land/stand on the roof).
  function shapes() {
    const out = []
    pools.parked.forEach((item,i) => {
      if (!item.placed || !item.group.visible) return
      const p = item.group.position
      out.push({id:810000+i,x:p.x,y:p.y+.62,z:p.z,w:1.85,h:1.24,d:4.4,
        yaw:item.group.rotation.y,vx:0,vz:0,tag:'parked-car',
        roof:true,grip:false})
    })
    return out
  }

  function addCrosswalk(x,y,z,yaw,length) {
    const item = pools.crosswalks.find(c => !c.placed) ||
      pools.crosswalks[0]
    if (!item) return
    item.group.position.set(x,y,z)
    item.group.rotation.y = yaw
    item.group.scale.z = clamp(length/12,.5,1.8)
    item.group.visible = true
    item.placed = true
    item.age = 0
  }

  function tryPlace(item,player) {
    if (placeBudget <= 0) return
    placeBudget--
    const kind = {busStops:'busstop',parked:'parked',
      coneClusters:'cones',lamps:'lamp',pigeonFlocks:'pigeons'}[item.kind]
    const spot = place(kind,player)
    if (!spot) { item.retry = rand(.8,2.2); return }
    item.placed = true
    item.spot = spot
    if (item.kind === 'pigeonFlocks') {
      item.flock.centre = spot
      item.group.position.set(spot.x,spot.y,spot.z)
      for (const b of item.flock.birds) b.fly = 0
    } else {
      item.group.position.set(spot.x,spot.y,spot.z)
      item.group.rotation.y = spot.yaw
      item.group.visible = true
    }
  }

  function stepWaiters(item,dt,player) {
    const spot = item.spot
    const cos = Math.cos(spot.yaw), sin = Math.sin(spot.yaw)
    for (const w of item.waiters) {
      w.group.visible = true
      const localZ = w.sitting ? -.3 : .15
      w.group.position.set(
        spot.x+w.slotX*cos+localZ*sin,
        spot.y+(w.sitting?.34:0),
        spot.z-w.slotX*sin+localZ*cos)
      w.group.rotation.y = spot.yaw+Math.sin(elapsed*.24+w.phase)*.14
      w.group.rotation.z = Math.sin(elapsed*.7+w.phase)*.022 // weight shift
      w.group.scale.setScalar(w.spec.height/1.72)
      const dist = Math.hypot(w.group.position.x-player.x,
        w.group.position.z-player.z)
      const showDetail = dist < 75
      if (showDetail !== w.detailShown) {
        w.detailShown = showDetail
        for (const m of w.detailParts || []) m.visible = showDetail
      }
      const watching = dist < 20
      // Idle life: phone, looking down the road for the bus, head turns;
      // a close player gets looked at instead.
      w.look -= dt
      if (w.look <= 0) w.look = rand(2.5,6)
      const headYaw = watching
        ? clamp(Math.atan2(player.x-w.group.position.x,
            player.z-w.group.position.z)-spot.yaw,-1,1)
        : Math.sin(elapsed*.35+w.phase)*.55
      w.head.rotation.y += clamp(headYaw-w.head.rotation.y,-3*dt,3*dt)
      w.head.rotation.x = w.usesPhone && !watching ? .42 : watching ? -.08 : .04
      const armBend = w.usesPhone && !watching ? -1.15 : -.18
      for (const arm of w.arms) {
        arm.shoulder.rotation.x +=
          clamp(armBend-arm.shoulder.rotation.x,-4*dt,4*dt)
        if (arm.elbow) arm.elbow.rotation.x = w.usesPhone && !watching ? -.75 : -.25
      }
      if (w.sitting) for (const leg of w.legs) {
        leg.hip.rotation.x = -1.45
        if (leg.knee) leg.knee.rotation.x = 1.4
      } else {
        for (const leg of w.legs) {
          leg.hip.rotation.x = Math.sin(elapsed*.7+w.phase)*.03
          if (leg.knee) leg.knee.rotation.x = .04
        }
      }
      if (w.phone) {
        w.phone.visible = !!w.usesPhone && !watching
        w.phone.position.set(0,1.22,.3)
      }
    }
  }

  function stepFlock(item,dt,player,action,heli) {
    const flock = item.flock, c = flock.centre
    if (!c) return
    const dist = Math.hypot(c.x-player.x,c.z-player.z)
    const landed = action?.mode === 'land' && action.age < .3 &&
      action.impact > 6
    const heliDist = heli?.present
      ? Math.hypot(c.x-heli.position.x,c.z-heli.position.z) : Infinity
    const react = birdReaction({dist,
      threatHeight:player.y-c.y,landed})
    if (react === 'scatter' || heliDist < 40) flock.scatter = 6
    flock.scatter = Math.max(0,flock.scatter-dt)
    for (const b of flock.birds) {
      b.group.visible = true
      if (flock.scatter > 0) b.fly = Math.min(1,b.fly+dt*.9)
      else b.fly = Math.max(0,b.fly-dt*.35)
      if (b.fly > .02) {
        // Burst up, circle the spot, then drop back as fly eases out.
        const a = elapsed*b.speed*1.6+b.phase
        const r = b.orbit*b.fly
        b.group.position.set(c.x+Math.cos(a)*r+b.home.x*(1-b.fly),
          c.y+.1+Math.sin(b.fly*Math.PI*.62)*b.height,
          c.z+Math.sin(a)*r+b.home.z*(1-b.fly))
        b.group.rotation.y = -a+(b.speed > 0 ? 0 : Math.PI)
        const flap = Math.sin(elapsed*17+b.phase)*.95
        b.wings[0].rotation.z = flap; b.wings[1].rotation.z = -flap
        b.head.rotation.x = 0
      } else {
        // Peck, strut a few steps, head-bob; hop away if crowded.
        const hop = react === 'hop'
          ? Math.abs(Math.sin(elapsed*6+b.phase))*.22 : 0
        const wander = Math.sin(elapsed*.22+b.phase)*.8
        b.yaw += Math.sin(elapsed*.5+b.phase*2)*dt*.7
        b.group.position.set(c.x+b.home.x+Math.sin(b.yaw)*wander,
          c.y+.02+hop,c.z+b.home.z+Math.cos(b.yaw)*wander)
        b.group.rotation.y = b.yaw
        b.wings[0].rotation.z = b.wings[1].rotation.z = .08
        b.head.rotation.x = Math.max(0,Math.sin(elapsed*2.6+b.phase*3))*.85
      }
    }
  }

  function step(dt,player,action={},heli=null) {
    elapsed += dt
    placeBudget = 2
    const counts = propCounts(settings,ctx.low)
    ensure(counts)
    const glow = .18+night()*1.5
    for (const [kind,items] of Object.entries(pools)) {
      const target = counts[kind] ?? items.length
      items.forEach((item,i) => {
        const active = i < target
        if (!active) {
          item.group.visible = false
          item.waiters?.forEach(w => w.group.visible = false)
          item.flock?.birds.forEach(b => b.group.visible = false)
          return
        }
        if (kind === 'crosswalks') {
          if (item.placed) {
            item.age = (item.age||0)+dt
            const d = Math.hypot(item.group.position.x-player.x,
              item.group.position.z-player.z)
            if (d > 300 || item.age > 240) {
              item.placed = false; item.group.visible = false
            }
          }
          return
        }
        if (!item.placed) {
          item.retry -= dt
          if (item.retry <= 0) tryPlace(item,player)
          return
        }
        const p = item.group.position
        const dist = Math.hypot(p.x-player.x,p.z-player.z)
        if (dist > 300) { // recycle near wherever the player went
          item.placed = false; item.group.visible = false
          item.waiters?.forEach(w => w.group.visible = false)
          item.flock?.birds.forEach(b => b.group.visible = false)
          item.retry = rand(0,.8)
          return
        }
        if (kind === 'busStops') stepWaiters(item,dt,player)
        else if (kind === 'pigeonFlocks') stepFlock(item,dt,player,action,heli)
        else if (kind === 'lamps') {
          const lamp = item.lamp
          lamp.headMat.emissiveIntensity = lamp.flicker &&
            Math.sin(elapsed*31+lamp.phase) > .86
            ? glow*.15 : glow
        }
      })
    }
    // Sky birds circle a centre that follows the player loosely, so
    // there is usually something moving overhead; they veer off when
    // the helicopter is near.
    birds.forEach((b,i) => {
      if (i >= counts.birds) { b.group.visible = false; return }
      b.centre ??= {x:player.x,z:player.z}
      b.centre.x += clamp(player.x-b.centre.x,-dt*6,dt*6)
      b.centre.z += clamp(player.z-b.centre.z,-dt*6,dt*6)
      let cx = b.centre.x, cz = b.centre.z
      if (heli?.present) {
        const d = Math.hypot(cx-heli.position.x,cz-heli.position.z)
        if (d < 160) {
          cx += (cx-heli.position.x)/(d||1)*90
          cz += (cz-heli.position.z)/(d||1)*90
        }
      }
      b.angle += dt*b.speed*(heli?.present ? 1.8 : 1)
      b.group.visible = true
      b.group.position.set(cx+Math.cos(b.angle)*b.radius,
        player.y+b.height+Math.sin(elapsed*.7+b.phase)*3,
        cz+Math.sin(b.angle)*b.radius)
      b.group.rotation.y = -b.angle+(b.speed > 0 ? Math.PI : 0)
      const flap = Math.sin(elapsed*9+b.phase)*.8
      b.wings[0].rotation.z = flap; b.wings[1].rotation.z = -flap
    })
  }
  return {step,shapes,addCrosswalk,pools,birds}
}

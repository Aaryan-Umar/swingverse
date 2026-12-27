import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  lifeCounts, createStreetLife, STREET_Y, SIDEWALK_Y, heightAboveStreet,
  lanePosition, classifyGroundShape, corridorVerdict, pedReaction,
  combatReaction, dodgeDirection,
  gaitRate, personSpec, makePerson, HAIR_STYLES
} from '../src/expansion/streetlife.js'
import {
  nativeReaction, pedObstacle, desiredSpeed, stepHeldCar, newHeldCar,
  densityKeep, createNativeTraffic, STOP_GAP
} from '../src/island/traffic/react.js'
import {
  createHelicopter, helicopterAt, helicopterWorld, rotorHit, bodyHit,
  cruiseAltitude,
  ROTOR_RADIUS, ROTOR_Y, ANCHOR_RANGE, HELI_SCALE_XZ, HELI_SCALE_Y
} from '../src/expansion/helicopter.js'

test('density settings scale people; traffic density is a native scale', () => {
  assert.ok(lifeCounts({people:'full',traffic:'full'}).people >
    lifeCounts({people:'low',traffic:'low'}).people)
  assert.deepEqual(lifeCounts({people:'off',traffic:'off'}),
    {people:0,traffic:0})
  assert.equal(lifeCounts({people:'full',traffic:'medium'}).traffic,.6)
  assert.ok(lifeCounts({people:'full',traffic:'full'},true).people <
    lifeCounts({people:'full',traffic:'full'}).people)
  // Density thinning is deterministic and monotonic in the setting.
  const kept = scale => Array.from({length:200},(_,i) => i)
    .filter(i => densityKeep(i,scale)).length
  assert.equal(kept(1),200); assert.equal(kept(0),0)
  assert.ok(kept(.6) > kept(.3) && kept(.3) > 20 && kept(.6) < 160)
})

// Regression: agents used to spawn at y=0, ~19 m above the street in both
// cities (street surface is y=-19.2, pavement -19.05).
test('spawn heights are the pavement surface, not y=0', () => {
  assert.equal(STREET_Y,-19.2)
  assert.equal(SIDEWALK_Y,-19.05)
  assert.equal(heightAboveStreet(STREET_Y),0)
  assert.deepEqual(
    lanePosition({axis:'z',coord:8,along:120,sidewalk:true}),
    {x:8,y:SIDEWALK_Y,z:120})
  assert.deepEqual(
    lanePosition({axis:'x',coord:-40,along:120,sidewalk:true}),
    {x:120,y:SIDEWALK_Y,z:-40})
})

test('ground shapes classify the same in both cities', () => {
  const shape = over => ({dynamic:false,player:true,w:4,d:60,...over})
  // Sunset City pavement: tagged slab, top at walkY.
  assert.equal(classifyGroundShape(shape(
    {tag:'sidewalk',minY:SIDEWALK_Y-.2,maxY:SIDEWALK_Y})),'sidewalk')
  // Manhattan streamed kerb lid: untagged thin slab at STREET+.11.
  assert.equal(classifyGroundShape(shape(
    {minY:STREET_Y-.1,maxY:STREET_Y+.11})),'sidewalk')
  // Building rising from street level blocks a lane.
  assert.equal(classifyGroundShape(shape(
    {tag:'building',w:40,d:40,minY:STREET_Y-1,maxY:60})),'blocker')
  // Elevated rail / bridge deck overhead does not.
  assert.equal(classifyGroundShape(shape(
    {tag:'rail',minY:STREET_Y+9,maxY:STREET_Y+11})),null)
  // Low props and dynamic vehicles are neither.
  assert.equal(classifyGroundShape(shape(
    {tag:'prop',w:.4,d:.4,minY:STREET_Y,maxY:STREET_Y+.4})),null)
  assert.equal(classifyGroundShape(shape(
    {tag:'car',dynamic:true,minY:STREET_Y,maxY:STREET_Y+1.6})),null)
})

test('corridor verdict: peds on pavement, none over water or in blocks', () => {
  const run = (n,make) => Array.from({length:n},(_,i)=>make(i))
  const pavement = run(13,()=>({blocked:false,sidewalk:true}))
  const asphalt = run(13,()=>({blocked:false,sidewalk:false}))
  assert.equal(corridorVerdict(pavement),true)
  assert.equal(corridorVerdict(asphalt),false)
  const intoBuilding = run(13,i=>({blocked:i===6,sidewalk:true}))
  assert.equal(corridorVerdict(intoBuilding),false)
  const bendsAtEnd = run(13,i=>({blocked:i===12,sidewalk:true}))
  assert.equal(corridorVerdict(bendsAtEnd),true)
})

test('pedestrian reactions: dodge, stop, flinch, gather, overhead', () => {
  // Landing on/next to a pedestrian: dodge; near landing: flinch/gather.
  assert.equal(pedReaction({dist:4,playerHeight:1,mode:'land',landed:true}),'dodge')
  assert.equal(pedReaction({dist:8,playerHeight:1,mode:'land',landed:true}),'flinch')
  assert.equal(pedReaction({dist:15,playerHeight:1,mode:'land',landed:true,personality:.9}),'gather')
  assert.equal(pedReaction({dist:15,playerHeight:1,mode:'land',landed:true,personality:.1}),'cheer')
  // Player right in front on the ground: stop and step back.
  assert.equal(pedReaction({dist:2.5,playerHeight:1,mode:'ground'}),'stop')
  assert.equal(pedReaction({dist:6,playerHeight:1,mode:'ground'}),'look')
  // Swinging overhead: wave/photo/look by personality; far above: ignored.
  assert.equal(pedReaction({dist:20,playerHeight:18,mode:'swing',personality:.9}),'wave')
  assert.equal(pedReaction({dist:20,playerHeight:18,mode:'swing',personality:.5}),'photo')
  assert.equal(pedReaction({dist:20,playerHeight:18,mode:'swing',personality:.1}),'look')
  assert.equal(pedReaction({dist:20,playerHeight:80,mode:'swing',personality:.9}),'walk')
  assert.equal(pedReaction({dist:12,playerHeight:1,mode:'ground'}),'look')
  assert.equal(pedReaction({dist:60,playerHeight:1,mode:'ground'}),'walk')
})

// A minimal street: road along z at x in [-6,6], pavements at |x| in
// [6,10], buildings beyond. Same heights/tags as both real cities.
function mockWorld() {
  const slab = x => ({x,z:-125,y:SIDEWALK_Y-.075,w:4,h:.15,d:650,tag:'sidewalk',
    dynamic:false,player:true,minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  const building = x => ({x,z:-125,y:20,w:40,h:82,d:650,tag:'building',
    dynamic:false,player:true,minY:STREET_Y-1,maxY:61})
  const shapes = [slab(-8),slab(8),building(-30),building(30)]
  return {
    query(x0,z0,x1,z1,result,y0=-Infinity,y1=Infinity) {
      result.length = 0
      for (const s of shapes)
        if (s.x+s.w/2>=x0 && s.x-s.w/2<=x1 && s.z+s.d/2>=z0 && s.z-s.d/2<=z1 &&
            s.minY<=y1 && s.maxY>=y0) result.push(s)
      return result
    },
    overlap(s,x,z,r) {
      return Math.abs(x-s.x) < s.w/2+r && Math.abs(z-s.z) < s.d/2+r
        ? {nx:1,nz:0,depth:1} : null
    }
  }
}
function mockLife(geo,settings={people:'full',traffic:'full'},ctx={}) {
  return createStreetLife({scene:{add(){}},low:true,...ctx},
    {motor:{geo},settings})
}

test('pedestrians spawn on pavement at ground level; no expansion cars', () => {
  const life = mockLife(mockWorld())
  const player = {x:0,y:STREET_Y,z:0}
  const action = {mode:'ground',age:1,impact:0}
  for (let i=0;i<600;i++) life.step(1/30,player,action)
  const people = life.people.filter(a=>a.group.visible)
  assert.ok(people.length >= 10,`only ${people.length} people placed`)
  for (const a of people) {
    const p = a.group.position
    assert.ok(Math.abs(p.y-SIDEWALK_Y) < .2,`person y=${p.y}`)
    // On the pavement, unless legitimately crossing the road / dodging.
    if (!a.cross && !a.free)
      assert.ok(Math.abs(p.x) > 4.5 && Math.abs(p.x) < 11.5,
        `person off pavement x=${p.x}`)
  }
  // The expansion vehicle system is gone: no cars, no car colliders.
  assert.equal(life.vehicles,undefined)
  assert.equal(life.shapes,undefined)
})

test('no pavement under the player: people stay hidden, never in air', () => {
  const empty = {query:(x0,z0,x1,z1,result)=>(result.length=0,result),
    overlap:()=>null}
  const life = mockLife(empty)
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<240;i++) life.step(1/30,player,{mode:'ground',age:1,impact:0})
  assert.equal(life.people.filter(a=>a.group.visible).length,0)
})

test('pedestrians are varied people with human proportions and faces', () => {
  const specs = Array.from({length:80},(_,i) =>
    personSpec(Array.from({length:19},(_,j) => ((i*37+j*17)%97)/97)))
  for (const s of specs) {
    // Adults 1.56-1.88 m; children shorter.
    assert.ok(s.height > 1.1 && s.height < 1.95,`height ${s.height}`)
    if (s.age !== 'child') assert.ok(s.height > 1.5)
    assert.ok(s.build > .8 && s.build < 1.3)
    assert.ok(HAIR_STYLES.includes(s.hairStyle))
  }
  assert.ok(new Set(specs.map(s => s.top)).size > 5)
  assert.ok(new Set(specs.map(s => s.skin)).size > 3)
  assert.ok(new Set(specs.map(s => s.hairStyle)).size > 5)
  assert.ok(specs.some(s => s.dress) && specs.some(s => s.bag))
  assert.ok(specs.some(s => s.jacket) && specs.some(s => s.shorts))
  assert.ok(specs.some(s => s.glasses) && specs.some(s => s.backpack))
  const person = makePerson(true)
  assert.ok(person.head && person.legs[0].knee && person.arms[0].elbow,
    'jointed limbs and a head that can look')
  let meshes = 0, tris = 0
  person.group.traverse(o => { if (o.isMesh && o.visible) {
    meshes++; tris += (o.geometry.index?.count ?? 0) / 3 } })
  // One skinned body + hair + merged accessories, not 20+ primitives.
  assert.ok(meshes >= 2 && meshes <= 12,`mesh count ${meshes}`)
  const low = makePerson(false)
  let lowTris = 0
  low.group.traverse(o => { if (o.isMesh && o.visible)
    lowTris += (o.geometry.index?.count ?? 0) / 3 })
  assert.ok(lowTris < tris,'low quality drops triangles')
})

test('live pedestrians react: overhead photo/wave, landing gather', () => {
  const life = mockLife(mockWorld())
  const action = {mode:'ground',age:1,impact:0}
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<300;i++) life.step(1/30,player,action)
  const placed = life.people.filter(a => a.group.visible && a.lane)
  assert.ok(placed.length >= 8)
  // Swing overhead beside the pavement: somebody waves or photographs,
  // heads pitched up, deterministically (no random gating).
  const overhead = {x:8,y:STREET_Y+16,z:placed[0].group.position.z}
  let sawReaction = false, sawPitch = false
  for (let i=0;i<90;i++) {
    life.step(1/30,overhead,{mode:'swing',age:1,impact:0})
    for (const a of life.people) {
      if (a.wave > 0 || a.photo > 0) sawReaction = true
      if (a.headPitch < -.25) sawPitch = true
    }
  }
  assert.ok(sawReaction,'nobody waved/photographed the overhead swing')
  assert.ok(sawPitch,'nobody looked up')
  // Land hard on the pavement: nearby people flinch/gather/cheer/dodge.
  const spot = placed[0].group.position
  const landing = {x:spot.x,y:STREET_Y+1,z:spot.z}
  let sawLanding = false
  for (let i=0;i<30;i++) {
    life.step(1/30,landing,{mode:'land',age:.1,impact:12})
    for (const a of life.people)
      if (a.dodge > 0 || a.flinch > 0 || a.gather > 0 || a.cheer > 0)
        sawLanding = true
  }
  assert.ok(sawLanding,'nobody reacted to the landing')
})

test('native drivers brake, honk and stop for a player in the lane', () => {
  const closing = nativeReaction({gap:24,across:.3,speed:9,playerHeight:1})
  assert.ok(closing.inLane && closing.brake && closing.honk)
  assert.equal(closing.obstacleGap,24)
  const standing = nativeReaction({gap:6,across:0,speed:0,playerHeight:1})
  assert.ok(standing.stop && standing.honk)
  // On the pavement beside the lane, overhead, or already past: flow.
  for (const args of [
    {gap:10,across:3.2,speed:9,playerHeight:1},
    {gap:10,across:0,speed:9,playerHeight:30},
    {gap:-4,across:0,speed:9,playerHeight:1}]) {
    const r = nativeReaction(args)
    assert.equal(r.inLane,false); assert.equal(r.honk,false)
    assert.equal(r.obstacleGap,Infinity)
  }
  // Roof rider: crawl, do not brake for the player as an obstacle.
  const roof = nativeReaction({gap:-2.3,across:0,speed:9,playerHeight:1.7})
  assert.ok(roof.onRoof && roof.speedCap === 3.5)
  // Desired speed: stops at the stop gap, catches up when behind.
  assert.equal(desiredSpeed({obstacleGap:STOP_GAP,nativeSpeed:9}),0)
  assert.ok(desiredSpeed({obstacleGap:30,nativeSpeed:9}) < 9)
  assert.ok(desiredSpeed({nativeSpeed:9,hold:20}) > 10)
  assert.equal(desiredSpeed({nativeSpeed:9}),9)
})

test('held-car dynamics stop short, wait, then catch their queue up', () => {
  const dt = 1/60
  const s = newHeldCar(9)
  let gap = 42, minGap = Infinity
  // Native pace 9 m/s; rendered car brakes for a standing player.
  for (let i=0;i<60*10;i++) {
    stepHeldCar(s,{dt,nativeSpeed:9,laggedSpeed:9,obstacleGap:gap})
    gap -= s.speed*dt; minGap = Math.min(minGap,gap)
    assert.ok(s.accel >= -5.6-.001 && s.accel <= 2.3+.001)
  }
  assert.equal(s.speed,0)
  assert.ok(minGap > STOP_GAP-.6,`overshot: min gap ${minGap}`)
  assert.ok(gap < STOP_GAP+2,`stopped too far back: gap ${gap}`)
  assert.ok(s.hold > 20 && s.lag > 2,'lag/hold grew while waiting')
  assert.ok(s.braking,'brake lights on while stopped in front')
  // Player leaves: pull away, catch up, lag and hold clear.
  for (let i=0;i<60*30 && (s.hold > .1 || s.lag > .05);i++)
    stepHeldCar(s,{dt,nativeSpeed:9,laggedSpeed:9})
  assert.ok(s.hold <= .1 && s.lag <= .05,
    `never caught up: hold ${s.hold} lag ${s.lag}`)
  assert.ok(Math.abs(s.speed-9) < 1.5,`speed ${s.speed}`)
})

// A fake native fleet: cars drive +z at a constant pace on lanes x=0 and
// x=7, posed purely by time, like fleet drive().
function fakeFleet() {
  const cars = [{type:'sedan'},{type:'sedan'},{type:'bus'}]
  const starts = [-46,-58,-40], lanes = [0,0,7], pace = 8
  const positions = (out,time,meters,speed,motion,around,radius=120,active) => {
    if (active) active.length = 0
    cars.forEach((car,i) => {
      const z = starts[i]+pace*time
      out.set([lanes[i],z,0,1],4*i)
      if (meters) meters[i] = pace*time
      if (speed) speed[i] = pace
      if (motion) { motion[2*i] = 0; motion[2*i+1] = 0 }
      if (active && around &&
          Math.hypot(lanes[i]-around.x,z-around.z) < radius) active.push(i)
    })
  }
  return {cars,positions}
}

test('Sunset wrapper: native cars stop, honk, queue, then resume', () => {
  const {cars,positions} = fakeFleet()
  let honks = 0
  const shared = {player:{x:0,y:STREET_Y,z:0},density:1,
    honk:() => honks++}
  const {positions:wrapped,states} =
    createNativeTraffic({cars,positions,shared})
  const out = new Float32Array(cars.length*4)
  const speed = new Float32Array(cars.length)
  const motion = new Float32Array(cars.length*2)
  const active = []
  let minGap = Infinity, queueGap = Infinity
  for (let step=0;step<60*12;step++) {
    const t = step/60
    wrapped(out,t,null,speed,motion,shared.player,140,active)
    // Leader (car 0) bumper gap to the player at z=0.
    minGap = Math.min(minGap,-(out[1]+2.3))
    queueGap = Math.min(queueGap,(out[1]-2.3)-(out[5]+2.3))
    // Adjacent-lane bus is never held.
    assert.ok(Math.abs(out[9]-(-40+8*t)) < .01,'bus in next lane held')
  }
  assert.ok(minGap > 2.4,`leader hit the player: gap ${minGap}`)
  assert.ok(out[1] < -4 && out[1] > -9,`leader stopped at z=${out[1]}`)
  assert.ok(queueGap > 1,`follower overlapped leader: gap ${queueGap}`)
  assert.ok(honks >= 1,'nobody honked')
  assert.ok(motion[0] > .5,'brake lights on the stopped leader')
  assert.ok(states.size >= 1)
  // Player steps onto the pavement: traffic pulls away and rejoins.
  shared.player = {x:9,y:STREET_Y,z:0}
  for (let step=0;step<60*25;step++) {
    const t = 12+step/60
    wrapped(out,t,null,speed,motion,shared.player,200,active)
  }
  assert.ok(out[1] > 20,`leader never resumed: z=${out[1]}`)
  assert.equal(states.size,0,'lag never cleared')
})

test('Sunset wrapper: density setting thins only the moving fleet', () => {
  const {cars,positions} = fakeFleet()
  const shared = {player:{x:0,y:STREET_Y+80,z:0},density:0,honk:null}
  const {positions:wrapped} = createNativeTraffic({cars,positions,shared})
  const out = new Float32Array(cars.length*4), active = []
  wrapped(out,5,null,null,null,shared.player,300,active)
  assert.deepEqual(active,[],'density off still draws moving cars')
  shared.density = 1
  wrapped(out,5,null,null,null,shared.player,300,active)
  assert.equal(active.length,3)
})

test('Manhattan overlay: native colliders brake/stop, density drops', () => {
  const life = mockLife(mockWorld())
  const player = {x:0,y:STREET_Y,z:0}
  // Native hood + cabin shapes as fleet colliders() makes them, driving
  // +z toward the player at 8 m/s from z=-46 (native pose by time).
  const hood = () => ({id:7,x:0,y:STREET_Y+.473,z:0,w:1.88,h:.946,d:4.6,
    vx:0,vz:8,yaw:0,tag:'car',roof:true,grip:false})
  const cabin = () => ({id:900,x:0,y:STREET_Y+1.2,z:-.28,w:1.53,h:.51,
    d:2.19,vx:0,vz:8,yaw:0,tag:'car',roof:true,grip:false})
  const bridge = {id:250001,x:0,y:30,z:-10,w:1.88,h:.946,d:4.6,
    vx:0,vz:13,yaw:0,tag:'car',roof:true,grip:false}
  let minGap = Infinity, last = null
  for (let step=0;step<60*12;step++) {
    const t = step/60, z = -46+8*t
    const h = hood(); h.z = z
    const c = cabin(); c.z = z-.28
    const shapes = life.offsetNativeCars([h,c,bridge],t,player)
    assert.equal(shapes.length,3)
    assert.equal(bridge.z,-10,'bridge car touched')
    minGap = Math.min(minGap,-(h.z+2.3))
    assert.ok(Math.abs((h.z-c.z)-.28) < .01,'cabin left its hood')
    last = h
  }
  assert.ok(minGap > 2.4,`overlay car hit the player: gap ${minGap}`)
  assert.ok(last.z < -4 && last.z > -9,`stopped at z=${last.z}`)
  assert.ok(Math.abs(last.vz) < .4,`still moving at ${last.vz}`)
  assert.ok(life.trafficStates.get(7)?.hold > 10)
  // Density off drops the native car (hood and cabin), not the bridge.
  const off = mockLife(mockWorld(),{people:'full',traffic:'off'})
  const h = hood(); h.z = -20
  const c = cabin(); c.z = -20.28
  const shapes = off.offsetNativeCars([h,c,bridge],1,player)
  assert.deepEqual(shapes,[bridge])
  // Sunset (mapTraffic present) never double-applies the overlay.
  const sunset = mockLife(mockWorld(),{people:'full',traffic:'off'},
    {mapTraffic:{}})
  const h2 = hood(); h2.z = -20
  assert.deepEqual(sunset.offsetNativeCars([h2],1,player),[h2])
  assert.equal(h2.z,-20)
})

test('helicopter is bigger, higher, and still catchable from rooftops', async () => {
  assert.equal(HELI_SCALE_XZ,1.5)
  assert.ok(ROTOR_RADIUS > 11)
  assert.ok(cruiseAltitude(460) > 260) // Sunset summit; was capped at 215
  assert.ok(cruiseAltitude(200) >= 245) // floor; was 165-215
  assert.ok(helicopterAt(0).position.y > 240)
  const ctx = {scene:{add(){}},summit:{position:[0,460,0]},
    u:{night:{value:0}}}
  const heli = await createHelicopter(ctx)
  const state = heli.update(0)
  assert.equal(state.present,true)
  assert.ok(state.position.y > 260,`cruise y=${state.position.y}`)
  assert.equal(heli.group.scale.x,HELI_SCALE_XZ)
  // Belly anchor follows the full pitched/banked airframe transform,
  // so it stays on its ring marker instead of a yaw-only height.
  assert.ok(heli.anchor.distanceTo(
    helicopterWorld(0,-2.43,0,state,new T.Vector3())) < .01)
  // Disc point in the airframe frame, just inside the rim.
  const discPoint = r => helicopterWorld(r/HELI_SCALE_XZ,
    ROTOR_Y/HELI_SCALE_Y-.75,-1.23,state,new T.Vector3())
  assert.equal(rotorHit(discPoint(ROTOR_RADIUS-1),state),true)
  assert.equal(rotorHit(discPoint(ROTOR_RADIUS+2),state),false)
  // Exact airframe colliders (sourced model): fuselage box first,
  // skid rails among the helicopter-skid shapes, tops landable.
  assert.ok(bodyHit({x:state.position.x,y:state.position.y-1,
    z:state.position.z},state) > 0)
  const shapes = heli.shapes(0)
  const body = shapes[0]
  const skid = shapes.find(s => s.tag === 'helicopter-skid')
  assert.ok(body.d > 12 && body.w > 4.8 && skid.d > 9)
  // Skid collider centre is the pitched/banked rail point, landable.
  const railCentre = helicopterWorld(1.6,-2.22,-.75,state,new T.Vector3())
  assert.ok(Math.abs(skid.y-railCentre.y) < .05 && skid.roof)
  const up = new T.Vector3(0,1,0)
  const roof = new T.Vector3(heli.anchor.x,heli.anchor.y-180,heli.anchor.z)
  assert.ok(heli.swingAnchor(roof,up))
  const far = new T.Vector3(heli.anchor.x,heli.anchor.y-ANCHOR_RANGE-25,heli.anchor.z)
  assert.equal(heli.swingAnchor(far,up),null)
})

test('reaction variety: point/clap bands and personality notice range', () => {
  // Mid-personality overhead watchers point; keen wave, others photo.
  assert.equal(pedReaction({dist:18,playerHeight:16,mode:'swing',
    personality:.38}),'point')
  assert.equal(pedReaction({dist:18,playerHeight:16,mode:'swing',
    personality:.55}),'photo')
  // Landing ring: gather / clap / cheer by personality.
  assert.equal(pedReaction({dist:15,playerHeight:1,mode:'land',
    landed:true,personality:.4}),'clap')
  // Notice range scales: the keen react to a swing the oblivious
  // have not registered yet, so crowds do not react as one ring.
  assert.equal(pedReaction({dist:44,playerHeight:16,mode:'swing',
    personality:.95}),'wave')
  assert.equal(pedReaction({dist:44,playerHeight:16,mode:'swing',
    personality:.05}),'walk')
  // Safety reactions ignore personality: dodge is dodge.
  assert.equal(pedReaction({dist:4,playerHeight:1,mode:'land',
    landed:true,personality:0}),'dodge')
})

test('gait rate matches foot speed to ground speed', () => {
  // Cycle distance from the posed swing must cover the ground the
  // phase rate implies, at stroll, brisk and fleeing pace.
  for (const speed of [.7,1.05,1.4,1.95,3.3]) {
    const amp = Math.min(1,speed/1.35)
    const cycle = 4*.86*Math.sin(.56*amp)
    const implied = gaitRate(speed,1.72)/(2*Math.PI)*cycle
    assert.ok(Math.abs(implied-speed) < .02,
      `speed ${speed} implied ${implied}`)
  }
  // Shorter legs / dress stride: faster cadence for the same pace.
  assert.ok(gaitRate(1.4,1.3) > gaitRate(1.4,1.85))
  assert.ok(gaitRate(1.4,1.72,true) > gaitRate(1.4,1.72))
  assert.equal(gaitRate(0),1.7)
})

test('drivers yield to pedestrians crossing ahead', () => {
  const car = {x:0,z:0,dx:0,dz:1,len:4.6,wid:1.9}
  // Crosser in the lane 20 m ahead: brake obstacle at that gap.
  assert.ok(Math.abs(pedObstacle(car,[{x:.4,z:22.3,vx:1.6,vz:0}])-20) < .01)
  // About to step into the lane within half a second: also yielded to.
  assert.ok(pedObstacle(car,[{x:-1.9,z:18,vx:1.65,vz:0}]) < 16)
  // Stepping off the kerb 12 m ahead of a car at pace: yielded to
  // now, while there is still room to stop short. The old
  // half-second lookahead only braked once they reached the lane
  // band and the car nosed into them (sim-measured gap -0.9 m).
  assert.ok(Math.abs(pedObstacle({...car,speed:8},
    [{x:-3.2,z:14.3,vx:1.65,vz:0}])-12) < .01)
  // Walking away from the lane, clearing it before the car arrives,
  // or only stepping in after it has passed: no phantom braking.
  assert.equal(pedObstacle({...car,speed:8},
    [{x:-3.2,z:14.3,vx:-1.65,vz:0}]),Infinity)
  assert.equal(pedObstacle({...car,speed:8},
    [{x:-2,z:24.3,vx:1.65,vz:0}]),Infinity)
  assert.equal(pedObstacle({...car,speed:8},
    [{x:-5.5,z:11.3,vx:1.65,vz:0}]),Infinity)
  // A stopped car still holds for someone stepping in just ahead,
  // but pulls away when the crosser is far up the road.
  assert.ok(Math.abs(pedObstacle({...car,speed:0},
    [{x:-3.2,z:5.3,vx:1.65,vz:0}])-3) < .01)
  assert.equal(pedObstacle({...car,speed:0},
    [{x:-2,z:27.3,vx:1.65,vz:0}]),Infinity)
  // On the pavement, behind, or far away: traffic flows.
  assert.equal(pedObstacle(car,[{x:4,z:18,vx:0,vz:0}]),Infinity)
  assert.equal(pedObstacle(car,[{x:0,z:-8,vx:0,vz:0}]),Infinity)
  assert.equal(pedObstacle(car,[{x:0,z:90,vx:0,vz:0}]),Infinity)
  assert.equal(pedObstacle(car,[]),Infinity)
  assert.equal(pedObstacle(car,undefined),Infinity)
  // A held car braking for that gap stops short of the zebra.
  const s = newHeldCar(9); let gap = 34, minGap = Infinity
  for (let i = 0;i < 60*8;i++) {
    stepHeldCar(s,{dt:1/60,nativeSpeed:9,laggedSpeed:9,
      obstacleGap:gap,stopGap:2.4})
    gap -= s.speed/60; minGap = Math.min(minGap,gap)
  }
  assert.equal(s.speed,0)
  assert.ok(minGap > 1.8 && gap < 4.4,`zebra stop gap ${gap}`)
})

test('low fast pass dodges; slow overhead still gets waved at', () => {
  // Swinging through head height at pace: get out of the way.
  assert.equal(pedReaction({dist:6,playerHeight:2,mode:'swing',
    playerSpeed:14,personality:.9}),'dodge')
  assert.equal(pedReaction({dist:6,playerHeight:3,mode:'air',
    playerSpeed:9}),'dodge')
  // Same height, slow: social reaction, no dodge.
  assert.notEqual(pedReaction({dist:6,playerHeight:2,mode:'swing',
    playerSpeed:3,personality:.9}),'dodge')
  // Fast but well overhead: wave/photo as before.
  assert.equal(pedReaction({dist:18,playerHeight:16,mode:'swing',
    playerSpeed:20,personality:.9}),'wave')
  // Sprinting on foot through a crowd sidesteps; jogging does not.
  assert.equal(pedReaction({dist:4,playerHeight:1,mode:'ground',
    playerSpeed:8}),'dodge')
  assert.equal(pedReaction({dist:4,playerHeight:1,mode:'ground',
    playerSpeed:3}),'look')
  // Dodge steps across the line of travel, to the pedestrian's side,
  // not straight away along it.
  const side = dodgeDirection({dx:.4,dz:5,vx:0,vz:14})
  assert.ok(Math.abs(side.x) > .8 && side.x > 0,
    `sidestep ${JSON.stringify(side)}`)
  const other = dodgeDirection({dx:-.4,dz:5,vx:0,vz:14})
  assert.ok(other.x < -.8)
  // Slow player (landing): straight away.
  const away = dodgeDirection({dx:3,dz:4,vx:0,vz:0})
  assert.ok(Math.abs(away.x-.6) < .01 && Math.abs(away.z-.8) < .01)
})

test('combat nearby: graded reaction, and people actually scatter', () => {
  assert.equal(combatReaction({dist:5,personality:.95}),'flee')
  assert.equal(combatReaction({dist:20,personality:.9}),'back')
  assert.equal(combatReaction({dist:20,personality:.2}),'flee')
  assert.equal(combatReaction({dist:40,personality:.2}),'walk')
  // Shared ctx object, as in game: combat publishes combatDanger on it.
  const ctx = {scene:{add(){}},low:true,combatDanger:null}
  const life = createStreetLife(ctx,{motor:{geo:mockWorld()},
    settings:{people:'full',traffic:'full'}})
  const action = {mode:'ground',age:1,impact:0}
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<300;i++) life.step(1/30,player,action)
  const placed = life.people.filter(a => a.group.visible && a.lane)
  assert.ok(placed.length >= 8)
  const spot = {...placed[0].group.position}
  ctx.combatDanger = {x:spot.x,z:spot.z}
  const near = placed.filter(a =>
    Math.hypot(a.group.position.x-spot.x,
      a.group.position.z-spot.z) < 13)
  assert.ok(near.length >= 1)
  const before = near.map(a => Math.hypot(a.group.position.x-spot.x,
    a.group.position.z-spot.z))
  const watcher = {x:0,y:STREET_Y,z:spot.z}
  for (let i=0;i<90;i++) life.step(1/30,watcher,action)
  // Regression: flee used to set speed/yaw after movement was decided,
  // so people ran on the spot. Distance from the fight must grow.
  near.forEach((a,i) => {
    const d = Math.hypot(a.group.position.x-spot.x,
      a.group.position.z-spot.z)
    assert.ok(d > before[i]+3,
      `person ${i} barely moved: ${before[i].toFixed(1)} -> ${d.toFixed(1)}`)
    // And nobody flees through the buildings flanking the pavement.
    assert.ok(Math.abs(a.group.position.x) < 12,
      `person fled into a building x=${a.group.position.x}`)
    assert.equal(a.talk,null)
    assert.equal(a.gather,0)
  })
})

test('live low swing past the pavement makes people dodge', () => {
  const life = mockLife(mockWorld())
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<300;i++)
    life.step(1/30,player,{mode:'ground',age:1,impact:0})
  const placed = life.people.filter(a => a.group.visible && a.lane)
  assert.ok(placed.length >= 8)
  const target = placed[0].group.position
  const swing = {x:target.x-6,y:STREET_Y+2,z:target.z}
  // Settle velocity, then sweep past at ~13 m/s at head height.
  for (let i=0;i<3;i++)
    life.step(1/30,swing,{mode:'swing',age:1,impact:0})
  let sawDodge = false
  for (let i=0;i<20;i++) {
    swing.x += .45
    life.step(1/30,swing,{mode:'swing',age:1,impact:0})
    if (life.people.some(a => a.dodge > 0)) sawDodge = true
  }
  assert.ok(sawDodge,'nobody dodged the low fast swing')
})

test('drivers brake early for a player dropping into the lane', () => {
  // Falling fast toward the lane from 8 m: brake now, honk on arrival.
  const dropping = nativeReaction({gap:22,across:0,speed:9,
    playerHeight:8,playerVy:-14})
  assert.ok(dropping.droppingIn && dropping.inLane && dropping.brake)
  assert.equal(dropping.obstacleGap,22)
  assert.equal(dropping.honk,false)
  // Rising through the same height (swing pendulum): traffic flows.
  const rising = nativeReaction({gap:22,across:0,speed:9,
    playerHeight:8,playerVy:12})
  assert.equal(rising.inLane,false)
  assert.equal(rising.obstacleGap,Infinity)
  // Falling, but still too high to reach the lane imminently, or
  // beside the lane: no braking.
  assert.equal(nativeReaction({gap:22,across:0,speed:9,
    playerHeight:20,playerVy:-14}).inLane,false)
  assert.equal(nativeReaction({gap:22,across:4,speed:9,
    playerHeight:8,playerVy:-14}).inLane,false)
  // Once low, the usual honk applies.
  assert.ok(nativeReaction({gap:22,across:0,speed:9,
    playerHeight:2,playerVy:-14}).honk)
})

// Crossing the road is an occasional choice, not a habit: at a 16%
// roll per ~0.75 s lane check with no cooldown, a census of this
// mock street had each person crossing every ~27 s and ~31% of all
// pedestrian-time spent in the road. With the per-person cooldown
// crossings still happen across the crowd, nobody re-crosses soon
// after, and the in-road share drops under a fifth.
test('pedestrians cross occasionally, not constantly', () => {
  const life = mockLife(mockWorld())
  // Overhead and far above reaction range: people just live.
  const player = {x:0,y:STREET_Y+80,z:0}
  const action = {mode:'air',age:1,impact:0}
  const lastStart = new Map()
  let starts = 0, personFrames = 0, crossFrames = 0, minInterval = Infinity
  for (let i=0;i<150*30;i++) {
    life.step(1/30,player,action)
    for (const a of life.people) {
      if (!a.group.visible) continue
      personFrames++
      if (a.cross) {
        crossFrames++
        if (!a.wasCrossing) {
          starts++
          if (lastStart.has(a))
            minInterval = Math.min(minInterval,i/30-lastStart.get(a))
          lastStart.set(a,i/30)
        }
      }
      a.wasCrossing = !!a.cross
    }
  }
  assert.ok(starts >= 3,`only ${starts} crossings in 150 s`)
  assert.ok(minInterval >= 45,
    `same person re-crossed after ${minInterval} s`)
  assert.ok(crossFrames/personFrames < .18,
    `in-road share ${(100*crossFrames/personFrames).toFixed(1)}%`)
})

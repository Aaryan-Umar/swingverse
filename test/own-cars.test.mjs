import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  carSpec,dimsOf,headwayGap,swerveTarget,conflictYield,selectDetailed,
  buildParkedIndex,parkedNear,stepOwnCar,createOwnSim,STREET_Y
} from '../src/island/traffic/own-cars.js'
import {createOwnTraffic,carSky} from '../src/island/traffic/own-cars-view.js'
import {fleet,traffic as cityTraffic} from '../src/world/street/fleet.js'
import {optics} from '../src/world/street/light.js'

// A fake native fleet: cars drive +z at a constant pace on lanes x=0
// and x=7, posed purely by time, like fleet drive().
function fakeFleet() {
  const cars = [{type:'sedan',paint:0x3366aa},{type:'sedan',paint:0xaa3333},
    {type:'bus',paint:0xeeeeee}]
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

test('own car specs: varied styles and paints, drivers, plates, exact dims', () => {
  const styles = new Set(), paints = new Set()
  for (let id = 0;id < 240;id++) {
    const spec = carSpec({type:'sedan',paint:0x808080},id)
    styles.add(spec.style); paints.add(spec.paint)
    assert.ok(spec.driver && spec.driver.skin && spec.driver.shirt)
    assert.ok(spec.plate >= 0 && spec.plate < 16)
    assert.deepEqual(spec.dims,dimsOf('sedan'))
    // Same id, same car every time it is admitted.
    assert.deepEqual(carSpec({type:'sedan',paint:0x808080},id),spec)
  }
  assert.ok(styles.size >= 3,[...styles].join())
  assert.ok(paints.size >= 8)
  const wagonStyles = new Set(Array.from({length:60},(_,id) =>
    carSpec({type:'wagon'},id).style))
  assert.ok(wagonStyles.has('suv') && wagonStyles.has('wagon'))
  // Taxis stay yellow with a sign; buses are one tall body; parked
  // cars have no driver.
  const taxi = carSpec({type:'taxi',paint:0x123456},5)
  assert.ok(taxi.taxiSign && (taxi.paint>>16) > 200)
  assert.equal(dimsOf('bus').cabinLen,0)
  assert.equal(carSpec({type:'sedan'},5,{parked:true}).driver,null)
  assert.ok(dimsOf('coach').len > 10 && dimsOf('brougham').cabinLen > 0)
})

test('headway opens with speed; swerve only into clear space, never centred', () => {
  assert.ok(headwayGap(0) < headwayGap(4) && headwayGap(4) < headwayGap(9))
  assert.ok(headwayGap(9) > 6)
  // Player off to the left (across > 0): shift right, indicating.
  assert.ok(swerveTarget({gap:20,across:1,speed:8}) > .5)
  assert.ok(swerveTarget({gap:20,across:-1,speed:8}) < -.5)
  // Centred player, blocked side, slow, too close or too far: no swerve.
  assert.equal(swerveTarget({gap:20,across:0,speed:8}),0)
  assert.equal(swerveTarget({gap:20,across:1,speed:8,clearRight:false}),0)
  assert.equal(swerveTarget({gap:20,across:1,speed:1}),0)
  assert.equal(swerveTarget({gap:4,across:1,speed:8}),0)
  assert.equal(swerveTarget({gap:60,across:1,speed:8}),0)
})

test('intersection yield: closer or inside goes first, same way never yields', () => {
  const a = {id:1,x:0,z:0,dx:0,dz:1,len:4.6,wid:1.88,speed:8}
  // b crosses at (0,18) heading +x. Far b: a is closer, a proceeds.
  const far = {id:2,x:-30,z:18,dx:1,dz:0,len:4.6,wid:1.88,speed:8}
  assert.equal(conflictYield(a,far),null)
  assert.ok(conflictYield(far,a).gap > 10,'far car yields to a')
  // Near b reaches the zone first: a yields, stopping short of it.
  const near = {...far,x:-9}
  const y = conflictYield(a,near)
  assert.ok(y && y.gap > 12 && y.gap < 17,`yield gap ${y?.gap}`)
  // b already in the junction: a yields however close it is.
  assert.ok(conflictYield({...a,z:12},{...far,x:-1}))
  // b has cleared, or travels the same way: no yield.
  assert.equal(conflictYield(a,{...far,x:14}),null)
  assert.equal(conflictYield(a,{...a,id:3,z:9}),null)
  assert.equal(conflictYield(a,{...a,id:4,x:3.2,dx:0,dz:-1}),null)
})

test('detailed admission is dispersed beyond the near field, queued within it', () => {
  const queue = Array.from({length:40},(_,i) =>
    ({id:i,x:0,z:-i*5,dist:70+i*5}))
  const picked = selectDetailed(queue,12)
  assert.equal(picked.length,12)
  for (let i = 0;i < picked.length;i++)
    for (let j = i+1;j < picked.length;j++)
      assert.ok(Math.hypot(picked[i].x-picked[j].x,
        picked[i].z-picked[j].z) >= 6.8,'detailed cars clustered')
  // Near the player the whole queue is admitted, spacing or not.
  const nearQueue = queue.map(c => ({...c,dist:20+c.id}))
  assert.equal(selectDetailed(nearQueue,12).length,12)
  assert.ok(selectDetailed(nearQueue,40).length > 30)
  // Hysteresis: an already-detailed car is kept over a nearer newcomer
  // crowding it, so the pool does not churn frame to frame.
  const kept = selectDetailed(
    [{id:1,x:0,z:0,dist:90},{id:2,x:0,z:3,dist:80}],1,{keep:new Set([1])})
  assert.deepEqual(kept.map(c => c.id),[1])
})

test('parked index finds kerbside cars near a point only', () => {
  const parked = [{x:0,z:0},{x:30,z:0},{x:500,z:500},{x:-40,z:20}]
  const index = buildParkedIndex(parked)
  assert.deepEqual(parkedNear(index,0,0,45).map(c => c.id).sort(),[0,1,3])
  assert.equal(parkedNear(index,500,500,10).length,1)
})

test('stepOwnCar: hazards then reverse only with clear space behind', () => {
  const mk = () => ({lag:2,hold:10,speed:0,accel:0,braking:true,honkCd:0,
    x:0,z:0,dx:0,dz:1,nativeSpeed:8,seen:0,lateral:0,lateralVel:0,
    reverse:0,reversing:false,reverseLight:false,stoppedFor:0,
    hazards:false,indicator:0,steer:0,wheel:0,yawRate:0,
    prevDx:0,prevDz:1,laggedSpeed:8})
  const s = mk()
  for (let i = 0;i < 60*7;i++)
    stepOwnCar(s,{nativeSpeed:8,laggedSpeed:8,obstacleGap:3.6,
      playerInFront:true,clearBehind:12},1/60)
  assert.ok(s.hazards,'hazards on for an immovable player')
  assert.ok(s.reverse > .8 && s.reverseLight,`reversed ${s.reverse}`)
  assert.ok(s.speed < .1)
  const blocked = mk()
  for (let i = 0;i < 60*7;i++)
    stepOwnCar(blocked,{nativeSpeed:8,laggedSpeed:8,obstacleGap:3.6,
      playerInFront:true,clearBehind:1},1/60)
  assert.equal(blocked.reverse,0,'reversed into the queue behind')
  assert.equal(blocked.reverseLight,false)
  // Swerve spring moves sideways and indicates that way; wheels roll.
  const sw = mk(); sw.speed = 8; sw.lag = 0; sw.hold = 0
  for (let i = 0;i < 60;i++)
    stepOwnCar(sw,{nativeSpeed:8,laggedSpeed:8,swerve:.85},1/60)
  assert.ok(sw.lateral > .4 && sw.indicator === 1,`lateral ${sw.lateral}`)
  assert.ok(sw.wheel > 10,'wheels roll with speed')
})

test('own sim: leader brakes, honks, stops; follower queues; then resume', () => {
  const {cars,positions} = fakeFleet()
  let honks = 0
  const shared = {player:{x:0,y:STREET_Y,z:0},density:1,
    honk:() => honks++}
  const sim = createOwnSim({cars,positions,shared})
  let minGap = Infinity, queueGap = Infinity
  for (let step = 0;step < 60*12;step++) {
    const t = step/60
    sim.update(t,shared.player)
    const lead = sim.poseOf(0), follow = sim.poseOf(1), bus = sim.poseOf(2)
    minGap = Math.min(minGap,-(lead.z+2.3))
    queueGap = Math.min(queueGap,(lead.z-2.3)-(follow.z+2.3))
    assert.ok(Math.abs(bus.z-(-40+8*t)) < .01,'adjacent-lane bus held')
    assert.ok(Math.abs(lead.x) < 1,'leader left its lane')
  }
  assert.ok(minGap > 2.4,`leader hit the player: gap ${minGap}`)
  const lead = sim.poseOf(0)
  assert.ok(lead.z < -4 && lead.z > -9,`leader stopped at z=${lead.z}`)
  assert.ok(queueGap > 1,`follower overlapped leader: gap ${queueGap}`)
  assert.ok(honks >= 1,'nobody honked')
  assert.ok(sim.states.get(0)?.braking,'brake lights on the stopped leader')
  // Colliders are exact: hood and cabin, roof-rideable, native ids.
  const bodies = sim.movers(12,shared.player,100)
  const hood = bodies.find(b => b.id === 0), cabin = bodies.find(b => b.id === 3)
  assert.ok(hood && cabin && hood.tag === 'car' && hood.roof && cabin.roof)
  assert.equal(hood.y-hood.h/2,STREET_Y)
  assert.ok(Math.abs(cabin.y+cabin.h/2-(STREET_Y+dimsOf('sedan').h)) < 1e-9)
  // Player steps onto the pavement: traffic pulls away and rejoins.
  shared.player = {x:9,y:STREET_Y,z:0}
  for (let step = 0;step < 60*25;step++)
    sim.update(12+step/60,shared.player)
  assert.ok(sim.poseOf(0).z > 20,`leader never resumed: z=${sim.poseOf(0).z}`)
  assert.equal(sim.states.size,0,'lag never cleared')
})

test('own sim: drivers stop for a pedestrian on the zebra, then resume', () => {
  const {cars,positions} = fakeFleet()
  // Player watches from the pavement; a crosser stands in lane x=0.
  const shared = {player:{x:9,y:STREET_Y,z:0},density:1,honk:null,
    crossers:[{x:0,z:0,vx:0,vz:0}]}
  const sim = createOwnSim({cars,positions,shared})
  let minGap = Infinity
  for (let step = 0;step < 60*12;step++) {
    const t = step/60
    sim.update(t,shared.player)
    minGap = Math.min(minGap,-(sim.poseOf(0).z+2.3))
    assert.ok(Math.abs(sim.poseOf(2).z-(-40+8*t)) < .01,
      'adjacent-lane bus held for a crosser not in its lane')
  }
  assert.ok(minGap > 1.6,`leader drove through the crosser: gap ${minGap}`)
  assert.ok(sim.poseOf(0).z < -4,'leader never stopped at the zebra')
  assert.ok(sim.states.get(0)?.braking,'no brake lights at the zebra')
  // Crosser reaches the pavement: traffic pulls away and rejoins.
  shared.crossers = []
  for (let step = 0;step < 60*25;step++)
    sim.update(12+step/60,shared.player)
  assert.ok(sim.poseOf(0).z > 20,`leader never resumed: z=${sim.poseOf(0).z}`)
})

test('own sim: driver anticipates a crosser stepping off the kerb', () => {
  const {cars,positions} = fakeFleet()
  // Crosser steps off the kerb (x=-3.2) 12 m ahead of the leader
  // (z=-46 at 8 m/s) and walks the zebra at 1.65 m/s. Braking only
  // once they reached the lane band nosed the car into them
  // (measured gap -0.9 m); anticipating the step-in stops it short.
  const crossZ = -46+2.3+12
  const shared = {player:{x:9,y:STREET_Y,z:crossZ},density:1,honk:null,
    crossers:[{x:-3.2,z:crossZ,vx:1.65,vz:0}]}
  const sim = createOwnSim({cars,positions,shared})
  let minGap = Infinity, hit = false
  for (let step = 0;step < 60*10;step++) {
    const ped = shared.crossers[0]
    if (ped) {
      ped.x += 1.65/60
      if (ped.x > 6) shared.crossers = []
    }
    sim.update(step/60,shared.player)
    const pose = sim.poseOf(0), gap = crossZ-pose.z-2.3
    if (ped && Math.abs(ped.x) < 1.4) minGap = Math.min(minGap,gap)
    if (ped && Math.abs(ped.x) < .94 && Math.abs(crossZ-pose.z) < 2.3)
      hit = true
  }
  assert.ok(!hit,'leader drove through the stepping-in crosser')
  assert.ok(minGap > 1.6,`leader stopped too close: gap ${minGap}`)
  // And once the zebra is clear it pulls away through it.
  assert.ok(sim.poseOf(0).z > crossZ+4,
    `leader never resumed: z=${sim.poseOf(0).z}`)
})

test('own sim: junction yield stops clear of a held crossing car', () => {
  // a drives +z on x=0, b drives +x on z=0; the player stops b inside
  // the junction and a must yield rather than drive through it.
  const cars = [{type:'sedan'},{type:'sedan'}]
  const positions = (out,time,meters,speed,motion,around,radius=200,active) => {
    if (active) active.length = 0
    out.set([0,-60+8*time,0,1,-46+8*time,0,1,0])
    if (speed) speed.set([8,8])
    if (motion) motion.fill(0)
    if (active && around) {
      if (Math.hypot(0-around.x,-60+8*time-around.z) < radius) active.push(0)
      if (Math.hypot(-46+8*time-around.x,0-around.z) < radius) active.push(1)
    }
  }
  const shared = {player:{x:7,y:STREET_Y,z:0},density:1,honk:null}
  const sim = createOwnSim({cars,positions,shared})
  let minClear = Infinity
  for (let step = 0;step < 60*16;step++) {
    sim.update(step/60,shared.player)
    const a = sim.poseOf(0), b = sim.poseOf(1)
    if (Math.abs(b.x) < 4) minClear = Math.min(minClear,(-.94)-(a.z+2.3))
  }
  const a = sim.poseOf(0), b = sim.poseOf(1)
  assert.ok(Math.abs(b.x) < 4,`crossing car not held in junction x=${b.x}`)
  assert.ok(a.z < -3.4,`yielding car entered the junction z=${a.z}`)
  assert.ok(minClear > .2,`yielding car clipped the crossing car ${minClear}`)
  shared.player = {x:40,y:STREET_Y,z:40}
  for (let step = 0;step < 60*20;step++)
    sim.update(16+step/60,shared.player)
  assert.ok(sim.poseOf(0).z > 10,'yielding car never proceeded')
})

test('own sim: roof rider is crawled with, then traffic resumes', () => {
  const {cars,positions} = fakeFleet()
  const shared = {player:{x:0,y:STREET_Y+80,z:0},density:1,honk:null}
  const sim = createOwnSim({cars,positions,shared})
  for (let step = 0;step < 60*3;step++) sim.update(step/60,{x:0,z:0})
  // Land on the leader's roof and ride it.
  let maxSpeed = 0
  for (let step = 0;step < 60*6;step++) {
    const t = 3+step/60, lead = sim.poseOf(0)
    shared.player = {x:lead.x,y:STREET_Y+dimsOf('sedan').h,z:lead.z}
    sim.update(t,shared.player)
    if (t > 5.5) maxSpeed = Math.max(maxSpeed,sim.speedOf(0)) // settled crawl
  }
  assert.ok(sim.states.has(0),'driver unaware of the roof rider')
  assert.ok(maxSpeed <= 3.65,`crawled at ${maxSpeed} with a rider`)
  assert.ok(sim.speedOf(0) > .5,'car stopped dead under the rider')
  const bodies = sim.movers(9,shared.player,60)
  const cabin = bodies.find(b => b.id === 3)
  assert.ok(cabin && Math.hypot(cabin.vx,cabin.vz) > .5,
    'rider not carried by the cabin body')
})

test('own sim on native Manhattan routes: dispersed, capped, density obeyed', () => {
  const {cars,positions} = cityTraffic(true)
  const out = new Float32Array(cars.length*4)
  positions(out,40,null,null,null)
  const centre = {x:out[0],z:out[1]}
  const shared = {player:{x:centre.x,y:STREET_Y+60,z:centre.z},
    density:1,honk:null}
  const sim = createOwnSim({cars,positions,shared})
  sim.update(40,centre)
  assert.ok(sim.detailed.size > 8 && sim.detailed.size <= 64,
    `detailed ${sim.detailed.size}`)
  assert.ok(sim.far.length > 40,'no far traffic')
  const detailedIds = sim.detailed
  for (const f of sim.far) assert.ok(!detailedIds.has(f.id),'car drawn twice')
  const detailed = sim.candidates.filter(c => detailedIds.has(c.id))
  for (let i = 0;i < detailed.length;i++)
    for (let j = i+1;j < detailed.length;j++) {
      const a = detailed[i], b = detailed[j]
      if (a.dist >= 58 && b.dist >= 58)
        assert.ok(Math.hypot(a.x-b.x,a.z-b.z) >= 6.7,
          'detailed cars clustered beyond the near field')
    }
  // No two candidate cars overlap: native spacing is preserved.
  const near = sim.candidates.filter(c => c.dist < 90)
  for (let i = 0;i < near.length;i++)
    for (let j = i+1;j < near.length;j++) {
      const a = near[i], b = near[j]
      const da = dimsOf(cars[a.id].type), db = dimsOf(cars[b.id].type)
      const pa = sim.poseOf(a.id), pb = sim.poseOf(b.id)
      if (Math.abs(pa.dx*pb.dx+pa.dz*pb.dz) > .9) {
        const rx = pb.x-pa.x, rz = pb.z-pa.z
        const ahead = Math.abs(rx*pa.dx+rz*pa.dz)
        const side = Math.abs(rx*-pa.dz+rz*pa.dx)
        assert.ok(!(ahead < (da.len+db.len)/2-.25 && side < (da.w+db.w)/2-.15),
          'same-direction cars overlap')
      }
    }
  shared.density = 0
  sim.update(41,centre)
  assert.equal(sim.detailed.size,0,'density off still details cars')
  assert.equal(sim.movers(41,centre,100).length,0,'density off still collides')
})

test('carSky ambient floor never goes black, warm at sunset', () => {
  for (const [elev,lamp] of [[.7,0],[.05,.8],[-.3,1],[0,.5]]) {
    const sky = carSky(elev,lamp)
    assert.ok(Math.min(...sky) > .04,`black sky at ${elev}/${lamp}: ${sky}`)
  }
  const day = carSky(.7,0), dusk = carSky(.03,.8), night = carSky(-.3,1)
  assert.ok(day[2] > day[0],'day sky not blue-grey')
  assert.ok(dusk[0] > dusk[2],'sunset not warm')
  assert.ok(night[2] >= night[0] && night[0] < day[0],'night not low blue')
})

test('view (procedural fallback): parts, beams by lamp, parked pool', () => {
  const {cars,positions} = fakeFleet()
  const ticks = []
  const ctx = {scene:new T.Scene(),low:false,ownCarsProcedural:true,
    u:{day:{value:{y:1}}},tick:fn => ticks.push(fn)}
  const shared = {player:{x:0,y:STREET_Y,z:0},density:1,honk:null}
  const parked = [{x:4,z:-6,dx:0,dz:1,type:'wagon',paint:0x224466},
    {x:-4,z:8,dx:0,dz:-1,type:'sedan',paint:0x882222}]
  const own = createOwnTraffic(ctx,{cars,positions,parked,shared})
  const camera = new T.PerspectiveCamera()
  camera.position.set(0,STREET_Y+4,-30)
  for (let step = 0;step < 30;step++)
    own.tick(step/30,1/30,camera,shared.player)
  assert.ok(own.detailedCount >= 2,`detailed ${own.detailedCount}`)
  const instanced = []
  ctx.scene.traverse(o => { if (o.isInstancedMesh) instanced.push(o) })
  assert.ok(instanced.length >= 30,`only ${instanced.length} instanced parts`)
  const bodies = instanced.filter(o => o.name.startsWith('Own car body:'))
  const drawn = bodies.some(mesh => {
    const m = new T.Matrix4()
    for (let i = 0;i < mesh.instanceMatrix.count;i++) {
      mesh.getMatrixAt(i,m)
      if (Math.abs(m.elements[0]) > .1) return true
    }
    return false
  })
  assert.ok(drawn,'no detailed body drawn')
  const beam = instanced.find(o => o.name === 'Own car beam')
  // Beam/glow/shadow edges fade to nothing: no hard cone/disc rims.
  const beamCol = beam.geometry.attributes.color
  const beamPos = beam.geometry.attributes.position
  let apex = 0, base = 1
  for (let i = 0;i < beamPos.count;i++) {
    if (beamPos.getZ(i) < .1) apex = Math.max(apex,beamCol.getX(i))
    if (beamPos.getZ(i) > 6.4) base = Math.min(base,beamCol.getX(i))
  }
  assert.ok(apex > .9 && base < .02,`beam fade apex ${apex} base ${base}`)
  for (const name of ['Own car glow','Own car shadow']) {
    const mesh = instanced.find(o => o.name === name)
    const fade = name.endsWith('glow')
      ? mesh.geometry.attributes.color : mesh.geometry.attributes.aFade
    const vals = Array.from({length:fade.count},(_,i) => fade.getX(i))
    assert.ok(Math.max(...vals) > .9 && Math.min(...vals) < .02,
      `${name} does not fade at its rim`)
  }
  const nightOpacity = beam.material.opacity
  ctx.u.day.value.y = 0
  own.tick(2,1/30,camera,shared.player)
  assert.ok(beam.material.opacity < nightOpacity,'beams ignore the lamp factor')
  assert.ok(own.movers(2,shared.player,100).length >= 4)
  // No part instance may collapse on one axis only: that leaves a
  // full-area plane with degenerate normals — the black slab that
  // stood through every cabin in Nathan's screenshot.
  const m = new T.Matrix4(), pos = new T.Vector3(),
    quat = new T.Quaternion(), scale = new T.Vector3()
  for (const mesh of instanced) {
    if (mesh.name.startsWith('Own far')) continue
    for (let i = 0;i < mesh.count;i++) {
      mesh.getMatrixAt(i,m); m.decompose(pos,quat,scale)
      const axes = [scale.x,scale.y,scale.z].map(Math.abs)
      const zero = axes.filter(a => a < 1e-6).length
      assert.ok(zero === 0 || zero === 3,
        `${mesh.name}[${i}] scale ${axes} is a black-slab plane`)
    }
  }
  // Far models split paint body from fixed-colour glass/wheel trim.
  assert.ok(instanced.some(o => o.name === 'Own far carTrim'))
  assert.ok(instanced.some(o => o.name === 'Own far parkedTallTrim'))
})

test('view (native default): sim only, no procedural parts', () => {
  const {cars,positions} = fakeFleet()
  const ticks = []
  const ctx = {scene:new T.Scene(),low:false,
    u:{day:{value:{x:.1,y:.7}}},tick:fn => ticks.push(fn)}
  const shared = {player:{x:0,y:STREET_Y,z:0},density:1,honk:null}
  const own = createOwnTraffic(ctx,{cars,positions,parked:[],shared})
  assert.equal(own.native,true)
  const camera = new T.PerspectiveCamera()
  camera.position.set(0,STREET_Y+4,-30)
  for (let step = 0;step < 30;step++)
    own.tick(step/30,1/30,camera,shared.player)
  let instanced = 0
  ctx.scene.traverse(o => { if (o.isInstancedMesh) instanced++ })
  assert.equal(instanced,0,'procedural parts drawn in native mode')
  assert.ok(own.detailedCount >= 2)
  assert.ok(own.movers(1,shared.player,100).length >= 4)
})

test('fleet draws native models at sim poses, brake state carried', () => {
  const {cars,positions} = fakeFleet()
  const ticks = []
  const ctx = {scene:new T.Scene(),u:{time:{value:0},day:{value:{y:.6}}},
    tick:fn => ticks.push(fn),material:() => new T.ShaderMaterial(),
    solid() {},low:false,
    mapTraffic:{cars:[...cars],positions,lent:true,
      parked:[{x:3,z:0,dx:0,dz:1,type:'sedan',paint:0x123456}]}}
  const movers = fleet(ctx,[],optics())
  assert.ok(ctx.ownTraffic?.native,'own sim not created in native mode')
  ctx.streetLifeTraffic.player = {x:0,y:STREET_Y,z:0}
  const camera = new T.PerspectiveCamera(50,1,.1,500)
  camera.position.set(0,STREET_Y+5,-40); camera.lookAt(0,STREET_Y,0)
  camera.updateMatrixWorld()
  // Player in the leader's lane: it brakes and stops short, and the
  // native instance must sit at that lagged pose with brake lights.
  for (let step = 0;step < 60*8;step++)
    for (const fn of ticks) fn(step/60,1/60,camera,{x:0,y:STREET_Y,z:0})
  let nativeDrawn = 0, ownDrawn = 0, braking = 0, leaderZ = null
  ctx.scene.traverse(o => {
    if (!o.isInstancedMesh) return
    if (o.name.startsWith('Own')) ownDrawn += o.count
    else if (o.geometry.attributes.movement) {
      nativeDrawn += o.count
      const move = o.geometry.attributes.movement
      const m = new T.Matrix4()
      for (let i = 0;i < o.count;i++) {
        if (move.getX(i) === 1) braking++
        if (move.getZ(i) === 0) {
          o.getMatrixAt(i,m); leaderZ = m.elements[14]
        }
      }
    }
  })
  assert.ok(nativeDrawn > 0,'native car models not drawn')
  assert.equal(ownDrawn,0,'procedural parts drawn beside native models')
  assert.ok(braking > 0,'brake state never reached the native model')
  // Native pose at t=8 would be z=18 (through the player); the drawn
  // leader must be the stopped, lagged one.
  assert.ok(leaderZ !== null && leaderZ < -4 && leaderZ > -10,
    `leader drawn at z=${leaderZ}, not the held pose`)
  const bodies = movers(8,{x:0,y:STREET_Y,z:0},100)
  assert.ok(bodies.some(b => b.id === 0 && b.tag === 'car'))
})

test('fleet procedural fallback hides native models again', () => {
  const {cars,positions} = fakeFleet()
  const ticks = []
  const ctx = {scene:new T.Scene(),u:{time:{value:0},day:{value:{y:.6}}},
    tick:fn => ticks.push(fn),material:() => new T.ShaderMaterial(),
    solid() {},low:false,ownCarsProcedural:true,
    mapTraffic:{cars:[...cars],positions,lent:true,
      parked:[{x:3,z:0,dx:0,dz:1,type:'sedan',paint:0x123456}]}}
  fleet(ctx,[],optics())
  const camera = new T.PerspectiveCamera(50,1,.1,500)
  camera.position.set(0,STREET_Y+5,-40); camera.lookAt(0,STREET_Y,0)
  camera.updateMatrixWorld()
  for (const fn of ticks) fn(3,1/30,camera,{x:0,y:STREET_Y,z:0})
  let nativeDrawn = 0, ownDrawn = 0
  ctx.scene.traverse(o => {
    if (!o.isInstancedMesh) return
    if (o.name.startsWith('Own')) ownDrawn += o.count
    else if (o.geometry.attributes.movement) nativeDrawn += o.count
  })
  assert.equal(nativeDrawn,0,'native models drawn in procedural mode')
  assert.ok(ownDrawn > 0,'procedural cars not drawn')
})

test('own sim: stopped cars sit still, no lag-quantisation sawtooth', () => {
  for (const fps of [60,30]) {
    const {cars,positions} = fakeFleet()
    const shared = {player:{x:0,y:STREET_Y,z:0},density:1,honk:null}
    const sim = createOwnSim({cars,positions,shared})
    let prevLead = null, prevFollow = null, worst = 0
    for (let step = 0;step < fps*14;step++) {
      const t = step/fps
      sim.update(t,shared.player)
      const lead = sim.poseOf(0), follow = sim.poseOf(1)
      if (t > 11 && prevLead !== null) {
        worst = Math.max(worst,Math.abs(lead.z-prevLead),
          Math.abs(follow.z-prevFollow))
      }
      prevLead = lead.z; prevFollow = follow.z
    }
    assert.ok(worst < .01,
      `${fps}fps stopped pose moved ${worst.toFixed(3)}m in a frame`)
  }
})

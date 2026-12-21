import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  lifeCounts, brakeTarget, shouldHonk, createStreetLife,
  STREET_Y, ROAD_Y, SIDEWALK_Y, heightAboveStreet, lanePosition,
  classifyGroundShape, corridorVerdict, pedReaction, carReaction, roofContact,
  vehicleProfile, desiredGap, followTargetSpeed, followAccel,
  stepVehicleDynamics, rightHandOffset, stepSwerve, trafficLight,
  lightObstacleGap, leaderAhead, queueIndexAhead, crossingObstacleGap,
  rankSpawnLanes, chooseSpawnLane, spawnPositionClear, findSpawnAlong,
  spawnSpeed, MAX_PER_LANE
} from '../src/expansion/streetlife.js'
import {
  createHelicopter, helicopterAt, rotorHit, bodyHit, cruiseAltitude,
  ROTOR_RADIUS, ROTOR_Y, SKID_Y, ANCHOR_RANGE, HELI_SCALE_XZ
} from '../src/expansion/helicopter.js'

test('density settings scale street life', () => {
  assert.ok(lifeCounts({people:'full',traffic:'full'}).people > lifeCounts({people:'low',traffic:'low'}).people)
  assert.deepEqual(lifeCounts({people:'off',traffic:'off'}),{people:0,traffic:0})
  assert.ok(lifeCounts({people:'full',traffic:'full'},true).traffic < lifeCounts({people:'full',traffic:'full'}).traffic)
})
test('vehicles brake for player and red lights, honk when closing', () => {
  assert.equal(brakeTarget({gap:5,speed:12,red:false}),0)
  assert.ok(brakeTarget({gap:18,speed:12,red:false}) < 12)
  assert.equal(brakeTarget({gap:100,speed:12,red:true}),0)
  assert.equal(brakeTarget({gap:100,speed:12,red:false}),12)
  assert.equal(shouldHonk(12,8,0),true)
  assert.equal(shouldHonk(12,8,1),false)
})

// Regression: agents used to spawn at y=0, ~19 m above the street in both
// cities (street surface is y=-19.2, pavement -19.05).
test('spawn heights are the road/pavement surface, not y=0', () => {
  assert.equal(STREET_Y,-19.2)
  assert.equal(ROAD_Y,-19.2)
  assert.equal(SIDEWALK_Y,-19.05)
  assert.equal(heightAboveStreet(STREET_Y),0)
  assert.deepEqual(
    lanePosition({axis:'z',coord:8,along:120,sidewalk:true}),
    {x:8,y:SIDEWALK_Y,z:120})
  assert.deepEqual(
    lanePosition({axis:'x',coord:-40,along:120,sidewalk:false}),
    {x:120,y:ROAD_Y,z:-40})
  // Lateral offset (swerve/sidestep) never changes height.
  assert.equal(lanePosition({axis:'x',coord:0,along:0,sidewalk:false,offset:1.2}).y,ROAD_Y)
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

test('corridor verdict: peds on pavement, cars on asphalt, none over water', () => {
  const run = (n,make) => Array.from({length:n},(_,i)=>make(i))
  const pavement = run(13,()=>({blocked:false,sidewalk:true,street:true}))
  const asphalt = run(13,()=>({blocked:false,sidewalk:false,street:true}))
  const water = run(13,()=>({blocked:false,sidewalk:false,street:false}))
  assert.equal(corridorVerdict(pavement,true),true)
  assert.equal(corridorVerdict(asphalt,true),false) // peds not in the road
  assert.equal(corridorVerdict(asphalt,false),true)
  assert.equal(corridorVerdict(pavement,false),false) // cars not on pavement
  assert.equal(corridorVerdict(water,false),false)
  const intoBuilding = run(13,i=>({blocked:i===6,sidewalk:true,street:true}))
  assert.equal(corridorVerdict(intoBuilding,true),false)
  const bendsAtEnd = run(13,i=>({blocked:i===12,sidewalk:false,street:true}))
  assert.equal(corridorVerdict(bendsAtEnd,false),true)
})

test('player reactions use height above street', () => {
  // Landing next to a pedestrian: dodge/gather/cheer by personality.
  assert.equal(pedReaction({dist:4,playerHeight:1,mode:'land',landed:true}),'dodge')
  assert.equal(pedReaction({dist:15,playerHeight:1,mode:'land',landed:true,personality:.9}),'gather')
  assert.equal(pedReaction({dist:15,playerHeight:1,mode:'land',landed:true,personality:.1}),'cheer')
  // Swinging overhead: wave/photo/look; far above: ignored.
  assert.equal(pedReaction({dist:20,playerHeight:18,mode:'swing',personality:.9}),'wave')
  assert.equal(pedReaction({dist:20,playerHeight:18,mode:'swing',personality:.5}),'photo')
  assert.equal(pedReaction({dist:20,playerHeight:80,mode:'swing',personality:.9}),'walk')
  assert.equal(pedReaction({dist:12,playerHeight:1,mode:'ground'}),'look')
  // Cars brake/honk/swerve for a player in the road, not on a rooftop.
  const near = carReaction({gap:14,across:.5,speed:12,playerHeight:1})
  assert.ok(near.target < 12 && near.honk && near.swerve === -1)
  // On the pavement beside the lane: traffic keeps flowing.
  const pavement = carReaction({gap:14,across:2.6,speed:12,playerHeight:1})
  assert.equal(pavement.target,12)
  assert.equal(pavement.honk,false)
  const rooftop = carReaction({gap:14,across:.5,speed:12,playerHeight:30})
  assert.equal(rooftop.target,12)
  assert.equal(rooftop.honk,false)
  assert.equal(rooftop.swerve,0)
  // Roof contact is measured from the road surface.
  const veh = {x:0,z:0,axis:'z',len:4.7,wid:1.95,height:1.62}
  assert.equal(roofContact({x:0,y:ROAD_Y+1.62,z:0},veh),true)
  assert.equal(roofContact({x:0,y:ROAD_Y+.2,z:0},veh),false)
  assert.equal(roofContact({x:5,y:ROAD_Y+1.62,z:0},veh),false)
})

// A minimal street: road along z at x in [-6,6], pavements at |x| in
// [6,10], buildings beyond. Same heights/tags as both real cities.
function mockWorld() {
  const slab = x => ({x,z:0,y:SIDEWALK_Y-.075,w:4,h:.15,d:900,tag:'sidewalk',
    dynamic:false,player:true,minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  const building = x => ({x,z:0,y:20,w:40,h:82,d:900,tag:'building',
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
function mockLife(geo) {
  const ctx = {scene:{add(){}},low:true}
  return createStreetLife(ctx,{motor:{geo},
    settings:{people:'full',traffic:'full'}})
}

test('agents spawn on pavement/road at ground level in a real street', () => {
  const life = mockLife(mockWorld())
  const player = {x:0,y:STREET_Y,z:0}
  const action = {mode:'ground',age:1,impact:0}
  for (let i=0;i<600;i++) life.step(1/30,player,action,0)
  const people = life.people.filter(a=>a.group.visible)
  const vehicles = life.vehicles.filter(a=>a.group.visible)
  assert.ok(people.length >= 10,`only ${people.length} people placed`)
  assert.ok(vehicles.length >= 4,`only ${vehicles.length} vehicles placed`)
  for (const a of people) {
    const p = a.group.position
    assert.ok(Math.abs(p.y-SIDEWALK_Y) < .01,`person y=${p.y}`)
    assert.ok(Math.abs(p.x) > 5.4 && Math.abs(p.x) < 10.6,
      `person off pavement x=${p.x}`)
  }
  for (const a of vehicles) {
    const p = a.group.position
    assert.ok(Math.abs(p.y-ROAD_Y) < .25,`vehicle y=${p.y}`)
    assert.ok(Math.abs(p.x) < 6.6,`vehicle off road x=${p.x}`)
  }
  // Colliders sit on the road too, so the player can land on/ride them.
  for (const s of life.shapes()) {
    assert.ok(Math.abs((s.y-s.h/2)-ROAD_Y) < .25,`car collider base ${s.y-s.h/2}`)
    assert.equal(s.tag,'car')
  }
})

test('no street under the player: agents stay hidden, never spawn in air', () => {
  const empty = {query:(x0,z0,x1,z1,result)=>(result.length=0,result),
    overlap:()=>null}
  const life = mockLife(empty)
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<240;i++) life.step(1/30,player,{mode:'ground',age:1,impact:0},0)
  assert.equal(life.people.filter(a=>a.group.visible).length,0)
  assert.equal(life.vehicles.filter(a=>a.group.visible).length,0)
  assert.deepEqual(life.shapes(),[])
})


test('driver profiles vary by type and driver, buses gentlest', () => {
  const slow = vehicleProfile('car',0,0), fast = vehicleProfile('car',1,1)
  assert.ok(fast.cruise > slow.cruise+3) // no single platoon speed
  assert.ok(fast.headway < slow.headway && fast.reaction < slow.reaction)
  assert.ok(fast.maxAccel > slow.maxAccel)
  const bus = vehicleProfile('bus',1,1), taxi = vehicleProfile('taxi',.5,.5)
  assert.ok(bus.cruise < taxi.cruise && bus.maxAccel < slow.maxAccel)
  assert.ok(bus.minGap > fast.minGap && bus.headway > fast.headway)
  for (const kind of ['car','taxi','police','bus']) {
    const p = vehicleProfile(kind,.37,.62)
    assert.ok(p.cruise > 6 && p.cruise < 16 && p.emergencyBrake > p.comfortBrake)
  }
})

test('desired gap grows with speed; following never tailgates', () => {
  const profile = vehicleProfile('car',.5,.5)
  assert.equal(desiredGap(0,profile),profile.minGap)
  assert.ok(desiredGap(12,profile) > desiredGap(6,profile)+5)
  // Closer gap or slower leader => lower target / harder braking.
  const far = followTargetSpeed({gap:40,leaderSpeed:9,cruise:13,profile})
  const near = followTargetSpeed({gap:12,leaderSpeed:9,cruise:13,profile})
  assert.ok(far > near && near <= 9) // inside desired gap: fall back
  assert.ok(followAccel({speed:12,cruise:13,gap:12,leaderSpeed:9,profile}) < 0)
  assert.ok(followAccel({speed:8,cruise:13,gap:60,leaderSpeed:9,profile}) > 0)
  // Simulate catching a slower leader: gap settles near the desired
  // headway, speed matches, and the cars never overlap or tailgate.
  let speed = 12.5, accel = 0, gap = 45, minGapSeen = Infinity
  const dt = 1/60
  for (let i=0;i<60*25;i++) {
    const dyn = stepVehicleDynamics({speed,accel,cruise:13,gap,
      leaderSpeed:9,profile,dt})
    speed = dyn.speed; accel = dyn.accel
    gap += (9-speed)*dt; minGapSeen = Math.min(minGapSeen,gap)
  }
  assert.ok(minGapSeen > profile.minGap,`min gap ${minGapSeen}`)
  assert.ok(Math.abs(speed-9) < .3,`settled speed ${speed}`)
  assert.ok(Math.abs(gap-desiredGap(9,profile)) < 3,`settled gap ${gap}`)
})

test('accel and braking are jerk-limited and stop short of an obstacle', () => {
  const profile = vehicleProfile('car',.5,.5), dt = 1/60
  // Pulling away: no instant jump, accel capped, smooth approach to cruise.
  let state = {speed:0,accel:0}
  for (let i=0;i<6;i++)
    state = stepVehicleDynamics({...state,cruise:12,profile,dt})
  assert.ok(state.speed < .5,`speed after .1s ${state.speed}`)
  let prevAccel = state.accel
  for (let i=0;i<60*10;i++) {
    state = stepVehicleDynamics({...state,cruise:12,profile,dt})
    assert.ok(state.accel <= profile.maxAccel+.001)
    assert.ok(Math.abs(state.accel-prevAccel) <= profile.jerk*dt+.001)
    prevAccel = state.accel
  }
  assert.ok(state.speed > 11.5)
  // Braking for a stopped obstacle (player / red line): firm but ramped,
  // and the car stops at its stopping gap without overshooting.
  let speed = 12, accel = 0, gap = 42
  prevAccel = 0
  for (let i=0;i<60*12;i++) {
    const dyn = stepVehicleDynamics({speed,accel,cruise:12,
      obstacleGap:gap,obstacleMinGap:3.6,profile,dt})
    assert.ok(dyn.accel >= -profile.emergencyBrake-.001)
    assert.ok(Math.abs(dyn.accel-prevAccel) <= profile.jerk*2.2*dt+.001,
      `jerk ${dyn.accel-prevAccel}`)
    prevAccel = dyn.accel; speed = dyn.speed; accel = dyn.accel
    gap -= speed*dt
    assert.ok(gap > 2.8,`overshot obstacle, gap ${gap}`)
  }
  assert.equal(speed,0)
  assert.ok(gap < 5.5,`stopped too far back, gap ${gap}`)
})

test('queue at a red light discharges one car at a time', () => {
  const profile = vehicleProfile('car',.5,.5), len = 4.7, dt = 1/60
  const cars = Array.from({length:5},(_,i) => ({
    x:-1.3-len/2-i*(len+profile.minGap),speed:0,accel:0,
    holdTime:0,launchTimer:null,start:null}))
  const stepAll = (green,t) => {
    const xs = cars.map(c => c.x)
    cars.forEach((car,i) => {
      const gap = i === 0?Infinity:xs[i-1]-xs[i]-len
      assert.ok(i === 0 || gap > 1.2,`queue overlap gap ${gap}`)
      const dyn = stepVehicleDynamics({speed:car.speed,accel:car.accel,
        cruise:profile.cruise,gap,
        leaderSpeed:i === 0?0:cars[i-1].speed,
        obstacleGap:i === 0 && !green?-(xs[0]+len/2):Infinity,
        obstacleMinGap:1.3,profile,dt,holdTime:car.holdTime,
        launchTimer:car.launchTimer,queueIndex:i})
      car.speed = dyn.speed; car.accel = dyn.accel
      car.holdTime = dyn.holdTime; car.launchTimer = dyn.launchTimer
      if (green && car.start === null && car.speed > .5) car.start = t
      car.x += car.speed*dt
    })
  }
  for (let i=0;i<60*3;i++) stepAll(false,i*dt) // held at the red
  assert.ok(cars.every(c => c.speed === 0))
  for (let i=0;i<60*14;i++) stepAll(true,i*dt)
  const starts = cars.map(c => c.start)
  assert.ok(starts.every(t => t !== null),`starts ${starts}`)
  assert.ok(starts[0] > .2,`leader jumped the green at ${starts[0]}`)
  for (let i=1;i<starts.length;i++) {
    const headway = starts[i]-starts[i-1]
    assert.ok(headway > .3 && headway < 2.2,
      `discharge headway car ${i}: ${headway}`)
  }
  assert.ok(cars.every(c => c.speed > 5))
})

test('lights alternate by axis, with an amber dilemma zone', () => {
  const profile = vehicleProfile('car',.5,.5)
  const at = (axis,elapsed,along=40,dir=1) =>
    trafficLight({along,dir,axis,elapsed})
  assert.equal(at('x',2).state,'green')
  assert.equal(at('z',2).state,'red')
  assert.equal(at('z',15).state,'green')
  assert.equal(at('x',15).state,'red')
  assert.equal(at('x',2).dist,44) // next line at 84
  assert.equal(at('x',2,40,-1).dist,40)
  // Red ahead: stop at the line; green or far away: no obstacle.
  assert.equal(lightObstacleGap(at('x',15,70),10,profile),12.7)
  assert.equal(lightObstacleGap(at('x',2,70),10,profile),Infinity)
  assert.equal(lightObstacleGap(at('x',15,0),10,profile),Infinity) // 84 m off
  // Amber too close to stop comfortably: proceed; with room: stop.
  assert.equal(lightObstacleGap(at('x',11.5,78),12,profile),Infinity)
  assert.ok(Number.isFinite(lightObstacleGap(at('x',11.5,55),8,profile)))
})

test('right-hand lanes separate opposite flows; swerve returns smoothly', () => {
  assert.equal(rightHandOffset('z',1),-1.7)
  assert.equal(rightHandOffset('z',-1),1.7)
  assert.equal(rightHandOffset('x',1),1.7)
  assert.equal(rightHandOffset('x',-1),-1.7)
  // Lateral rate is capped both out and back to the lane centre.
  assert.ok(Math.abs(stepSwerve(0,1.15,1/60)) <= 1.15/60+.001)
  let swerve = 1.15
  for (let i=0;i<60*3;i++) swerve = stepSwerve(swerve,0,1/60)
  assert.ok(Math.abs(swerve) < .02)
  // Crossing traffic in the junction has priority; clear road does not.
  const self = {axis:'z',coord:0,along:0,dir:1,len:4.7,wid:1.95,id:2}
  const crossing = {axis:'x',coord:14,along:-2,dir:1,len:4.7,wid:1.95,id:1}
  assert.ok(Number.isFinite(crossingObstacleGap(self,crossing)))
  assert.equal(crossingObstacleGap(self,{...crossing,along:-40}),Infinity)
  assert.equal(crossingObstacleGap(self,{...crossing,axis:'z'}),Infinity)
})

test('leader and queue place come from the same lane only', () => {
  const car = (along,dir=1,coord=-1.7,speed=0) => ({
    len:4.7,speed,lane:{axis:'z',coord,along,dir}})
  const self = car(0)
  const others = [car(20),car(11),car(-15),car(8,-1,1.7),car(9,1,6)]
  const leader = leaderAhead(self,others)
  assert.equal(leader.vehicle,others[1])
  assert.ok(Math.abs(leader.gap-(11-4.7)) < .001)
  assert.equal(queueIndexAhead(self,others),2) // stopped cars ahead, same lane
  assert.equal(queueIndexAhead(self,others.map(o => ({...o,speed:8}))),0)
})

test('spawns stagger along the lane and spread across roads', () => {
  const profile = vehicleProfile('car',.5,.5)
  const base = {axis:'z',coord:-1.7,dir:1,centre:100,len:4.7,
    cruise:profile.cruise,profile}
  const player = {x:0,z:0}
  const placed = []
  const vehicleAt = along => ({len:4.7,speed:8,
    lane:{axis:'z',coord:-1.7,roadCoord:0,along,dir:1}})
  for (let i=0;i<4;i++) {
    const along = findSpawnAlong(base,placed,player)
    assert.notEqual(along,null)
    for (const other of placed)
      assert.ok(Math.abs(along-other.lane.along) >=
        4.7+desiredGap(profile.cruise,profile)+5-.001,
        `spawn cluster at ${along} vs ${other.lane.along}`)
    placed.push(vehicleAt(along))
  }
  // Too close to the player, or boxed in by traffic: no spawn, no cluster.
  assert.equal(spawnPositionClear({...base,along:20},[],player),false)
  assert.ok(Math.abs(findSpawnAlong({...base,centre:0},[],player)) >= 42)
  assert.equal(findSpawnAlong(base,placed,player,()=>false),null)
  // Rolling entry speed respects the gap ahead.
  assert.ok(spawnSpeed(12) > 9 && spawnSpeed(12) <= 12)
  assert.ok(spawnSpeed(12,8,0,profile) < 6)
  // Least-loaded road/direction first; a lane at the cap is excluded.
  const pool = [{axis:'z',coord:0,centre:100,sidewalk:false},
    {axis:'x',coord:60,centre:100,sidewalk:false},
    {axis:'z',coord:90,centre:-100,sidewalk:false}]
  const busy = Array.from({length:MAX_PER_LANE},(_,i) => vehicleAt(60+i*30))
  const ranked = rankSpawnLanes(pool,busy,player)
  assert.ok(ranked.every(r => !(r.road === pool[0] && r.dir === 1)))
  assert.equal(ranked[0].load,0)
  const oneEach = [vehicleAt(100),
    {len:4.7,speed:8,lane:{axis:'x',coord:61.7,roadCoord:60,along:100,dir:1}}]
  assert.equal(chooseSpawnLane(pool,oneEach,player).road,pool[2])
})

test('live traffic keeps same-lane gaps and profile speed/accel limits', () => {
  const life = mockLife(mockWorld())
  const player = {x:0,y:STREET_Y,z:0}
  const action = {mode:'ground',age:1,impact:0}
  for (let i=0;i<900;i++) life.step(1/30,player,action,0)
  const vehicles = life.vehicles.filter(a => a.group.visible && a.lane)
  assert.ok(vehicles.length >= 4,`only ${vehicles.length} vehicles placed`)
  for (const a of vehicles) {
    assert.ok(a.speed >= 0 && a.speed <= a.cruise*1.1+.5,
      `speed ${a.speed} vs cruise ${a.cruise}`)
    assert.ok(Math.abs(a.accel) <=
      Math.max(a.profile.maxAccel,a.profile.emergencyBrake)+.01)
    for (const b of vehicles) {
      if (b === a || b.lane.axis !== a.lane.axis ||
          b.lane.dir !== a.lane.dir ||
          Math.abs(b.lane.coord-a.lane.coord) > 2.4) continue
      const gap = Math.abs(b.lane.along-a.lane.along)-(a.len+b.len)/2
      assert.ok(gap >= 1.2,`same-lane overlap gap ${gap}`)
    }
  }
})

test('helicopter is bigger, higher, and still catchable from rooftops', () => {
  assert.equal(HELI_SCALE_XZ,1.5)
  assert.ok(ROTOR_RADIUS > 11)
  assert.ok(cruiseAltitude(460) > 260) // Sunset summit; was capped at 215
  assert.ok(cruiseAltitude(200) >= 245) // floor; was 165-215
  assert.ok(helicopterAt(0).position.y > 240)
  const ctx = {scene:{add(){}},summit:{position:[0,460,0]},
    u:{night:{value:0}}}
  const heli = createHelicopter(ctx)
  const state = heli.update(0)
  assert.equal(state.present,true)
  assert.ok(state.position.y > 260,`cruise y=${state.position.y}`)
  assert.equal(heli.group.scale.x,HELI_SCALE_XZ)
  // Anchor hangs at the (scaled) skids.
  assert.ok(Math.abs(heli.anchor.y-(state.position.y+SKID_Y-.1)) < .01)
  // Rotor disc matches the scaled model.
  const atDisc = {x:state.position.x+ROTOR_RADIUS-1,
    y:state.position.y+ROTOR_Y-.95,z:state.position.z}
  assert.equal(rotorHit(atDisc,state),true)
  assert.equal(rotorHit({...atDisc,x:state.position.x+ROTOR_RADIUS+2},state),false)
  assert.ok(bodyHit({x:state.position.x+4.5,y:state.position.y,
    z:state.position.z},state) > 0)
  // Colliders scaled with the model.
  const [body,skid] = heli.shapes(0)
  assert.ok(body.d > 16 && body.w > 6 && skid.d > 11)
  assert.ok(Math.abs(skid.y-(state.position.y+SKID_Y)) < .01)
  // A throw from a tall rooftop ~180 m below the skids still connects;
  // beyond ANCHOR_RANGE it does not.
  const up = new T.Vector3(0,1,0)
  const roof = new T.Vector3(heli.anchor.x,heli.anchor.y-180,heli.anchor.z)
  assert.ok(heli.swingAnchor(roof,up))
  const far = new T.Vector3(heli.anchor.x,heli.anchor.y-ANCHOR_RANGE-25,heli.anchor.z)
  assert.equal(heli.swingAnchor(far,up),null)
})

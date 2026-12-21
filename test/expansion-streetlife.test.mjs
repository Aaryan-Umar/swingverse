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
  spawnSpeed, MAX_PER_LANE, intersectionYield, leftTurnYield, nodeLight,
  nodeSignalised, chooseTurn, planTurn, sampleTurn, obbPenetration,
  headlightLevel, personSpec, makePerson, makeVehicle, brakingDistance,
  chooseSpawnAlong, clusterCount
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

// ---- Nathan's traffic/pedestrian round --------------------------------

test('intersection yield: in-box and committed traffic has right of way', () => {
  const self = {axis:'z',coord:-1.7,along:0,dir:1,len:4.7,wid:1.95,id:2,speed:9}
  // Crossing car in the box ahead: stop before the box edge.
  const inBox = {axis:'x',coord:18,along:-1,dir:1,len:4.7,wid:1.95,id:1,speed:6}
  const gap = intersectionYield(self,inBox)
  assert.ok(Number.isFinite(gap) && gap > 8 && gap < 16,`gap ${gap}`)
  // Crossing car far away / already passed: no yield.
  assert.equal(intersectionYield(self,{...inBox,along:-60}),Infinity)
  assert.equal(intersectionYield(self,{...inBox,along:14}),Infinity)
  // Same axis never yields here (car-following handles it).
  assert.equal(intersectionYield(self,{...inBox,axis:'z'}),Infinity)
  // Committed to the box myself: clear it, do not stop inside.
  const committedSelf = {...self,along:16}
  assert.equal(intersectionYield(committedSelf,{...inBox,coord:18,along:-16,speed:9}),Infinity)
  // On green, traffic braking for its red does not freeze me; a car
  // already in the box still does.
  const braking = {axis:'x',coord:20,along:-11,dir:1,len:4.7,wid:1.95,id:1,speed:4}
  assert.equal(intersectionYield({...self,lightState:'green'},braking),Infinity)
  assert.ok(Number.isFinite(intersectionYield(
    {...self,lightState:'green'},{...braking,along:-1})))
  // Two stopped cars at an unsignalised node: closer (then lower id)
  // goes, the other yields — no deadlock, no both-go.
  const stoppedSelf = {...self,speed:0,along:8} // 10 m from conflict
  const stoppedOther = {axis:'x',coord:18,along:-12,dir:1,len:4.7,wid:1.95,id:1,speed:0}
  assert.ok(Number.isFinite(intersectionYield(stoppedSelf,stoppedOther)))
  assert.equal(intersectionYield(
    {axis:'x',coord:18,along:-12,dir:1,len:4.7,wid:1.95,id:1,speed:0},
    {axis:'z',coord:-1.7,along:8,dir:1,len:4.7,wid:1.95,id:2,speed:0}),
    Infinity)
  // Left turn yields to oncoming traffic, not to queued-clear traffic.
  const oncoming = {axis:'z',coord:1.7,roadCoord:0,along:30,dir:-1,speed:9}
  assert.equal(leftTurnYield({...self,roadCoord:0},oncoming),0)
  assert.equal(leftTurnYield({...self,roadCoord:0},{...oncoming,speed:0,along:40}),Infinity)
  assert.equal(leftTurnYield({...self,roadCoord:0},{...oncoming,dir:1}),Infinity)
})

test('node lights alternate at a real crossing; some nodes unsignalised', () => {
  // Same physical node seen from both axes: opposite states all cycle.
  for (let t=0;t<26;t+=.7) {
    const z = nodeLight({axis:'z',coord:53,node:109,elapsed:t}).state
    const x = nodeLight({axis:'x',coord:109,node:53,elapsed:t}).state
    assert.ok(!(z === 'green' && x === 'green'),`both green at ${t}`)
  }
  let greens = 0
  for (let t=0;t<26;t+=.5)
    if (nodeLight({axis:'z',coord:53,node:109,elapsed:t}).state === 'green') greens++
  assert.ok(greens > 14 && greens < 30,`green share ${greens}/52`)
  // Neighbouring nodes are not synchronised, and a share is unsignalised.
  const phases = new Set(), signalised = []
  for (let i=0;i<40;i++) {
    phases.add(nodeLight({axis:'z',coord:i*82,node:109,elapsed:0}).phase.toFixed(1))
    signalised.push(nodeSignalised(i*82,109))
  }
  assert.ok(phases.size > 8,`only ${phases.size} distinct phases`)
  assert.ok(signalised.some(Boolean) && signalised.some(s => !s))
})

test('turn plans land in the outgoing right-hand lane, facing travel', () => {
  const entry = {axis:'z',coord:-1.7,dir:1,node:100,laneOffset:1.7}
  const right = planTurn({...entry,turn:'right'})
  assert.equal(right.out.axis,'x'); assert.equal(right.out.dir,-1)
  assert.ok(Math.abs(right.out.coord-98.3) < .01) // right-hand lane
  const rEnd = sampleTurn(right,right.length)
  assert.ok(Math.abs(rEnd.z-98.3) < .01 && rEnd.x < -4)
  assert.ok(Math.abs(rEnd.yaw+Math.PI/2) < .05,`right yaw ${rEnd.yaw}`)
  const rStart = sampleTurn(right,0)
  assert.ok(Math.abs(rStart.x+1.7) < .01 && Math.abs(rStart.yaw) < .05)
  assert.ok(right.speedCap < 6 && right.length > 8 && right.length < 20)
  const left = planTurn({...entry,turn:'left'})
  assert.equal(left.out.axis,'x'); assert.equal(left.out.dir,1)
  assert.ok(Math.abs(left.out.coord-101.7) < .01)
  const lEnd = sampleTurn(left,left.length)
  assert.ok(Math.abs(lEnd.yaw-Math.PI/2) < .05,`left yaw ${lEnd.yaw}`)
  assert.ok(left.length > right.length) // wider arc across the junction
  const uturn = planTurn({...entry,turn:'uturn'})
  assert.equal(uturn.out.axis,'z'); assert.equal(uturn.out.dir,-1)
  assert.ok(Math.abs(uturn.out.coord-1.7) < .01) // opposite right-hand lane
  const uEnd = sampleTurn(uturn,uturn.length)
  assert.ok(Math.abs(Math.abs(uEnd.yaw)-Math.PI) < .08,`uturn yaw ${uEnd.yaw}`)
  assert.ok(uturn.speedCap < right.speedCap)
  // Sampled path never jumps: arc-length table is monotonic and dense.
  for (const path of [right,left,uturn]) {
    let prev = sampleTurn(path,0)
    for (let d=1;d<=path.length;d+=1) {
      const pos = sampleTurn(path,d)
      assert.ok(Math.hypot(pos.x-prev.x,pos.z-prev.z) < 1.6)
      prev = pos
    }
  }
  // Turn choice respects availability; dead end means U-turn.
  assert.equal(chooseTurn(['uturn'],.5),'uturn')
  assert.equal(chooseTurn(['right'],.99),'right')
  assert.equal(chooseTurn(['straight','right','left'],0),'straight')
  assert.equal(chooseTurn([],.5),null)
  const counts = {straight:0,right:0,left:0}
  for (let i=0;i<100;i++) counts[chooseTurn(['straight','right','left'],i/100)]++
  assert.ok(counts.straight > counts.right && counts.right > 12 && counts.left > 8,
    JSON.stringify(counts))
})

test('obb separation detects junction overlap, ignores adjacent lanes', () => {
  const a = {x:0,z:0,yaw:0,len:4.7,wid:1.95}
  assert.equal(obbPenetration(a,{...a,x:3.4}),null) // adjacent lane
  assert.equal(obbPenetration(a,{...a,z:8}),null) // queued behind
  const hit = obbPenetration(a,{x:.5,z:3,yaw:Math.PI/2,len:4.7,wid:1.95})
  assert.ok(hit && hit.depth > 0)
  assert.ok(obbPenetration(a,{...a,z:4.4}))
})

test('headlights: beams forward from lamps, pool ahead, day/night levels', () => {
  assert.equal(headlightLevel(0).beam,0) // bright day: beams off
  assert.ok(headlightLevel(0).glow < .4) // subtle DRL only
  assert.ok(headlightLevel(1).beam > .95 && headlightLevel(1).pool > .8)
  assert.ok(headlightLevel(.5).beam > headlightLevel(.25).beam)
  assert.equal(headlightLevel(0,1).beam,1) // flash overrides
  const car = makeVehicle('car')
  assert.equal(car.beams.length,2)
  for (const beam of car.beams) {
    assert.ok(beam.position.z > 2 && Math.abs(beam.position.x) > .4,
      'beam starts at a front lamp')
    beam.geometry.computeBoundingBox()
    const bb = beam.geometry.boundingBox
    assert.ok(bb.min.z > -1 && bb.max.z > 9 && bb.max.z < 12,
      `beam extends forward only: ${bb.min.z}..${bb.max.z}`)
    assert.ok(beam.rotation.x > 0 && beam.rotation.x < .12,
      'beam tilts down toward the road')
  }
  assert.ok(car.pool.position.z > car.len/2+2,'pool lands ahead of the car')
  assert.ok(car.pool.position.y > 0 && car.pool.position.y < .12)
  assert.ok(car.driverHead,'driver present to look at the player')
})

test('pedestrians are varied people with human proportions', () => {
  const specs = Array.from({length:60},(_,i) =>
    personSpec(Array.from({length:11},(_,j) => ((i*37+j*17)%97)/97)))
  for (const s of specs) {
    assert.ok(s.height > 1.5 && s.height < 1.95,`height ${s.height}`)
    assert.ok(s.build > .8 && s.build < 1.3)
  }
  assert.ok(new Set(specs.map(s => s.top)).size > 5)
  assert.ok(new Set(specs.map(s => s.skin)).size > 3)
  assert.ok(new Set(specs.map(s => s.hairStyle)).size > 3)
  assert.ok(specs.some(s => s.dress) && specs.some(s => s.bag))
  const person = makePerson(true)
  assert.ok(person.head && person.legs[0].knee && person.arms[0].elbow,
    'jointed limbs and a head that can look')
  let meshes = 0
  person.group.traverse(o => { if (o.isMesh) meshes++ })
  assert.ok(meshes >= 14 && meshes <= 23,`mesh count ${meshes}`)
  const low = makePerson(false)
  let lowMeshes = 0
  low.group.traverse(o => { if (o.isMesh) lowMeshes++ })
  assert.ok(lowMeshes < meshes,'low quality drops detail')
})

test('car reactions: brake early, stop and honk for a standing player', () => {
  const profile = vehicleProfile('car',.5,.5)
  assert.ok(brakingDistance(12,profile) > 18)
  // In-lane player a braking distance ahead: already slowing + honking.
  const early = carReaction({gap:26,across:.3,speed:12,cruise:12,
    playerHeight:1,profile})
  assert.ok(early.target < 12 && early.honk && early.flash)
  // Standing in front of a stopped car: hold stopped, keep honking.
  const standing = carReaction({gap:6,across:0,speed:0,cruise:12,
    playerHeight:1,profile})
  assert.equal(standing.target,0); assert.equal(standing.stop,true)
  assert.equal(standing.honk,true)
  // Far ahead / on the pavement / overhead: traffic flows.
  assert.equal(carReaction({gap:80,across:0,speed:12,cruise:12,
    playerHeight:1,profile}).target,12)
  const pavement = carReaction({gap:10,across:3.2,speed:12,cruise:12,
    playerHeight:1,profile})
  assert.equal(pavement.honk,false); assert.equal(pavement.swerve,0)
  // Swerve only around a player in the lane with room to complete it.
  assert.equal(carReaction({gap:18,across:.8,speed:11,cruise:12,
    playerHeight:1,profile}).swerve,-1)
  assert.equal(carReaction({gap:4,across:.8,speed:11,cruise:12,
    playerHeight:1,profile}).swerve,0)
})

test('spawn choice maximises dispersion; area cap and cluster count', () => {
  const profile = vehicleProfile('car',.5,.5)
  const base = {axis:'z',coord:-1.7,dir:1,centre:160,len:4.7,
    cruise:profile.cruise,profile}
  const player = {x:0,z:0}
  const crowded = [130,160,190].map(along => ({len:4.7,speed:8,
    lane:{axis:'z',coord:-1.7,roadCoord:0,along,dir:1}}))
  const along = chooseSpawnAlong(base,crowded,player)
  assert.notEqual(along,null)
  for (const other of crowded)
    assert.ok(Math.abs(along-other.lane.along) > 55,
      `spawn ${along} too close to ${other.lane.along}`)
  // Five vehicles already in the area: no sixth spawn among them.
  const ring = Array.from({length:5},(_,i) => ({len:4.7,speed:8,
    lane:{axis:'z',coord:-1.7+i*7,roadCoord:i*7,along:160+(i-2)*9,dir:1}}))
  assert.equal(spawnPositionClear({...base,along:160},ring,player),false)
  assert.equal(clusterCount({x:-1.7,z:160},crowded),3)
  assert.equal(clusterCount({x:-1.7,z:400},crowded),0)
})

// A grid city: avenues every 82 m (x), crossings every 74 m (z), blocks
// between, pavement strips along every road edge. Same heights as both
// real cities, so probing/routing/yield run against real geometry.
function gridWorld() {
  const shapes = []
  const avenues = [-164,-82,0,82,164], crossings = [-148,-74,0,74,148]
  for (const x of avenues) for (const side of [-1,1])
    shapes.push({x:x+side*8,z:0,y:SIDEWALK_Y-.075,w:4,h:.15,d:520,
      tag:'sidewalk',dynamic:false,player:true,
      minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  for (const z of crossings) for (const side of [-1,1])
    shapes.push({x:0,z:z+side*8,y:SIDEWALK_Y-.075,w:520,h:.15,d:4,
      tag:'sidewalk',dynamic:false,player:true,
      minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  const blocks = []
  for (let i=0;i<avenues.length-1;i++) for (let j=0;j<crossings.length-1;j++) {
    const x0 = avenues[i]+10, x1 = avenues[i+1]-10
    const z0 = crossings[j]+10, z1 = crossings[j+1]-10
    blocks.push({x0,x1,z0,z1})
    shapes.push({x:(x0+x1)/2,z:(z0+z1)/2,y:20,w:x1-x0,h:82,d:z1-z0,
      tag:'building',dynamic:false,player:true,minY:STREET_Y-1,maxY:61})
  }
  return {blocks,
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
    }}
}

test('live grid traffic turns at intersections, never enters blocks', () => {
  const world = gridWorld()
  const life = mockLife(world)
  const player = {x:14,y:STREET_Y+34,z:14} // rooftop: observe, don't block
  const action = {mode:'ground',age:1,impact:0}
  const axesSeen = new Map()
  let maxPenetration = 0, placedPeak = 0
  for (let i=0;i<30*100;i++) {
    life.step(1/30,player,action,0)
    const vehicles = life.vehicles.filter(a => a.group.visible && a.lane)
    placedPeak = Math.max(placedPeak,vehicles.length)
    for (const a of vehicles) {
      if (!axesSeen.has(a.id)) axesSeen.set(a.id,new Set())
      axesSeen.get(a.id).add(a.lane.axis)
      const p = a.group.position
      for (const b of world.blocks)
        assert.ok(!(p.x > b.x0+1.5 && p.x < b.x1-1.5 &&
                    p.z > b.z0+1.5 && p.z < b.z1-1.5),
          `vehicle inside block at ${p.x.toFixed(1)},${p.z.toFixed(1)}`)
    }
    if (i%3 === 0) for (let x=0;x<vehicles.length;x++)
      for (let y=x+1;y<vehicles.length;y++) {
        const a = vehicles[x], b = vehicles[y]
        const pen = obbPenetration(
          {x:a.group.position.x,z:a.group.position.z,yaw:a.yaw,
           len:a.len,wid:a.wid},
          {x:b.group.position.x,z:b.group.position.z,yaw:b.yaw,
           len:b.len,wid:b.wid},0)
        if (pen) maxPenetration = Math.max(maxPenetration,pen.depth)
      }
  }
  assert.ok(placedPeak >= 5,`only ${placedPeak} vehicles placed`)
  const turned = [...axesSeen.values()].filter(s => s.size > 1).length
  assert.ok(turned >= 2,`only ${turned} vehicles turned at intersections`)
  assert.ok(maxPenetration < .35,`vehicle overlap depth ${maxPenetration}`)
})

test('dead-end road: cars U-turn instead of driving into the block', () => {
  // One road along z, walled across at z=200.
  const slab = x => ({x,z:-125,y:SIDEWALK_Y-.075,w:4,h:.15,d:650,tag:'sidewalk',
    dynamic:false,player:true,minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  const building = x => ({x,z:-125,y:20,w:40,h:82,d:650,tag:'building',
    dynamic:false,player:true,minY:STREET_Y-1,maxY:61})
  const wall = {x:0,z:220,y:20,w:80,h:82,d:40,tag:'building',
    dynamic:false,player:true,minY:STREET_Y-1,maxY:61}
  const shapes = [slab(-8),slab(8),building(-30),building(30),wall]
  const geo = {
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
    }}
  const life = mockLife(geo)
  const player = {x:0,y:STREET_Y+30,z:40}
  const action = {mode:'ground',age:1,impact:0}
  let reachedEnd = false, turnedBack = false
  const maxZ = new Map()
  for (let i=0;i<30*110;i++) {
    life.step(1/30,player,action,0)
    for (const a of life.vehicles) {
      if (!a.group.visible || !a.lane) continue
      const p = a.group.position
      assert.ok(p.z < 199,`vehicle drove into dead-end wall z=${p.z}`)
      maxZ.set(a.id,Math.max(maxZ.get(a.id)??-Infinity,p.z))
      if (p.z > 165) reachedEnd = true
      if ((maxZ.get(a.id)??0) > 165 && a.lane.dir < 0 && p.z < 150)
        turnedBack = true
    }
  }
  assert.ok(reachedEnd,'no vehicle reached the dead end to test the U-turn')
  assert.ok(turnedBack,'vehicle did not U-turn at the dead end')
})

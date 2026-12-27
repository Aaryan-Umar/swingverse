import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseNetwork, entrancePlacement, auditEntrances,
  ENTRANCE_FOOTPRINT, ENTRANCE_EXTENT, trainState,
  entrancesLocal, localToWorld, worldToLocal,
  STATION_U, STATION_NAMES, PLATFORM_Y, TRACK_Y, CEILING_Y,
  boardingTrain, rideLocal, trainCarSpan, trainPrompt, surfacePrompt,
  PLATFORM_LEN} from '../src/expansion/subway.js'
import {setUndergroundZones, undergroundAt} from '../src/expansion/subway-zones.js'
import {geometry} from '../src/game/motion/geometry.js'
import {body} from '../src/game/motion/body.js'
import {Vector3} from 'three'

test('subway network places entrances on clear pavement near summit', () => {
  // Pavement everywhere except a building block east of the summit:
  // the search must keep every entrance footprint out of it.
  const sample = (x,z) => ({blocked:x>180&&x<420&&Math.abs(z-294)<90,sidewalk:true})
  const net = chooseNetwork(sample,[94,460,294])
  for (const e of entrancesLocal()) {
    const p = localToWorld(net,e.u,e.v)
    assert.equal(sample(p.x,p.z).blocked,false,`${e.name} entrance blocked`)
  }
  assert.ok(Math.hypot(net.x-94,net.z-294) < 420)
  assert.equal(entrancesLocal().length,5)
  assert.equal(STATION_NAMES.length,3)
})

test('local/world transforms round-trip at every quarter turn', () => {
  for (let i=0;i<4;i++) {
    const net = {x:120,z:-40,yaw:i*Math.PI/2}
    const p = localToWorld(net,230,37)
    const back = worldToLocal(net,p.x,p.z)
    assert.ok(Math.abs(back.u-230)<1e-9 && Math.abs(back.v-37)<1e-9)
  }
})

test('trains stop at every station and never exceed line speed', () => {
  for (const dir of [1,-1]) {
    const seen = new Set()
    let maxSpeed = 0
    for (let t=0;t<240;t+=.25) {
      const st = trainState(t,dir)
      if (st.doors) {
        assert.ok(STATION_U.includes(st.u))
        seen.add(st.u)
        assert.equal(st.speed,0)
      }
      maxSpeed = Math.max(maxSpeed,Math.abs(st.speed))
      assert.ok(st.u>=-320 && st.u<=320)
    }
    assert.equal(seen.size,3)
    assert.ok(maxSpeed>12 && maxSpeed<26,`max speed ${maxSpeed}`)
  }
  // Opposite tracks run out of phase.
  assert.notEqual(trainState(3,1).u,trainState(3,-1).u)
})

test('underground zone only claims below-street points inside it', () => {
  setUndergroundZones([{x:0,z:0,yaw:0,hu:330,hv:46,y0:-34,y1:-17}])
  assert.equal(undergroundAt({x:0,y:PLATFORM_Y,z:0}),true)
  assert.equal(undergroundAt({x:0,y:-10,z:0}),false)
  assert.equal(undergroundAt({x:900,y:PLATFORM_Y,z:0}),false)
  assert.equal(undergroundAt({x:0,y:PLATFORM_Y,z:200}),false)
  setUndergroundZones([])
  assert.equal(undergroundAt({x:0,y:PLATFORM_Y,z:0}),false)
})

test('walking down the entrance stair reaches the mezzanine, and back up', () => {
  // The Summit Central entrance as placed in Sunset City: two slope
  // flights and a landing from the street to the mezzanine floor.
  setUndergroundZones([
    {x:100,z:300,yaw:0,hu:339,hv:46,y0:-34,y1:-17},
    {x:100,z:336.85,yaw:0,hu:1.6,hv:3.65,y0:-34,y1:-17,kind:'shaft'}])
  const shapes = [
    {id:1,x:100,y:-21.35,z:337.05,w:5.2,h:.44,d:6.9,yaw:0,slope:.601,tag:'subway'},
    {id:2,x:100,y:-23.45,z:332.6,w:5.6,h:.5,d:2.4,yaw:0,tag:'subway'},
    {id:3,x:100,y:-25.47,z:327.65,w:5.2,h:.44,d:7.7,yaw:0,slope:.532,tag:'subway'},
    {id:4,x:100,y:-27.55,z:317,w:44,h:.5,d:15,yaw:0,tag:'subway'},
    {id:5,x:100,y:-32.6,z:308,w:670,h:.5,d:92,yaw:0,tag:'subway'}]
  const geo = geometry({shapes:[],movers:()=>shapes})
  const feet = body(geo,null)
  const walk = (p,dir,seconds) => {
    const v = new Vector3(0,0,dir*5)
    let walking = {s:null,y:p.y,vx:0,vz:0}
    for (let i=0;i<60*seconds;i++) {
      geo.update(i/60,p,1/60)
      v.y -= 22/60; v.x = 0; v.z = dir*5
      walking = feet.move(p,v,1/60,walking,{x:0,z:dir}).support
    }
    return p
  }
  const down = walk(new Vector3(100,-19.05,342),-1,5)
  assert.ok(Math.abs(down.y-(-27.3))<.05,`down to ${down.y}`)
  const up = walk(new Vector3(100,-27.3,320),1,6)
  assert.ok(up.y>-19.6,`up to ${up.y}`)
  setUndergroundZones([])
})

test('street above the line holds: no falling through beside entrances', () => {
  // The underground volume spans the whole line; it must not exempt
  // the street clamp, and the shaft zone is only the railed opening.
  setUndergroundZones([
    {x:100,z:300,yaw:0,hu:339,hv:46,y0:-34,y1:-17},
    {x:100,z:336.85,yaw:0,hu:1.6,hv:3.65,y0:-34,y1:-17,kind:'shaft'}])
  const geo = geometry({shapes:[],movers:()=>[]})
  const feet = body(geo,null)
  const drop = (x,z) => {
    const p = new Vector3(x,-10,z), v = new Vector3(0,0,0)
    let walking = null
    for (let i=0;i<180;i++) {
      geo.update(i/60,p,1/60)
      v.y -= 22/60
      walking = feet.move(p,v,1/60,walking,{x:0,z:0}).support
    }
    return p.y
  }
  // On the road above the tunnel, and on pavement beside the shaft.
  assert.ok(Math.abs(drop(100,300)-(-19.2))<.05,'road above line holds')
  assert.ok(Math.abs(drop(102.5,337)-(-19.2))<.05,'pavement beside shaft holds')
  assert.ok(Math.abs(drop(90,340.5)-(-19.2))<.05,'street by stair head holds')
  setUndergroundZones([])
})

test('separation out of a solid cannot shove the body under the street', () => {
  setUndergroundZones([
    {x:100,z:300,yaw:0,hu:339,hv:46,y0:-34,y1:-17}])
  const shapes = [{id:1,x:110,y:10,z:300,w:56,h:58,d:54,yaw:0,tag:'building'}]
  const geo = geometry({shapes:[],movers:()=>shapes})
  const feet = body(geo,null)
  const p = new Vector3(100,-19.05,300), v = new Vector3(0,0,0)
  let walking = null
  for (let i=0;i<180;i++) {
    geo.update(i/60,p,1/60)
    v.y -= 22/60
    walking = feet.move(p,v,1/60,walking,{x:0,z:0}).support
  }
  assert.ok(p.y>=-19.25,`stays at street level, got ${p.y}`)
  setUndergroundZones([])
})

test('station geometry depths leave headroom and a platform drop', () => {
  assert.ok(CEILING_Y-PLATFORM_Y>4.4)
  assert.ok(PLATFORM_Y-TRACK_Y>.9 && PLATFORM_Y-TRACK_Y<1.4)
})

test('signals are red only while their train approaches or passes', async () => {
  const {signalRed} = await import('../src/expansion/subway.js')
  assert.equal(signalRed(0,1,50),true) // approaching
  assert.equal(signalRed(60,1,50),true) // just passed, still clearing
  assert.equal(signalRed(200,1,50),false) // cleared
  assert.equal(signalRed(-200,1,50),false) // far behind
  assert.equal(signalRed(0,-1,-50),true) // opposite direction
  assert.equal(signalRed(-200,-1,50),false) // cleared, opposite direction
})

test('depth fade only claims the subway footprint below street', async () => {
  const {depthFade,PLATFORM_Y} = await import('../src/expansion/subway.js')
  const {STREET_Y} = await import('../src/expansion/streetlife.js')
  assert.equal(depthFade(STREET_Y,0,0),0)
  assert.equal(depthFade(PLATFORM_Y,0,0),1)
  assert.equal(depthFade(PLATFORM_Y,900,0),0)
  assert.equal(depthFade(PLATFORM_Y,0,200),0)
  const mid = depthFade(STREET_Y-4.5,0,0)
  assert.ok(mid>0 && mid<1)
})

test('trains never reach the buffer stops or end walls', async () => {
  const {BUFFER_U,END_WALL_U,TRAIN_LEN} =
    await import('../src/expansion/subway.js')
  for (const dir of [1,-1])
    for (let t=0;t<240;t+=.25) {
      // state.u is the train centre; the front end is half a train on.
      const front = Math.abs(trainState(t,dir).u)+TRAIN_LEN/2
      assert.ok(front<BUFFER_U-4,`front ${front} vs buffer ${BUFFER_U}`)
    }
  assert.ok(END_WALL_U>BUFFER_U)
})

test('placement hard-rejects road: all-pavement beats near-summit carriageway', () => {
  // Carriageway everywhere near the summit; the only pavement is a
  // band 120 m north. The old scorer sat entrances in the road for
  // centrality; the footprint must now land wholly on sidewalk.
  const sample = (x,z) => ({blocked:false,sidewalk:z>104&&z<132})
  const net = chooseNetwork(sample,[94,460,0])
  const placed = entrancePlacement(sample,net)
  assert.equal(placed.road,0,`road samples ${placed.road}`)
  assert.equal(placed.blocked,0)
  assert.equal(placed.valid,true)
})

test('placement prefers stairwells aligned along the street', () => {
  // Same footprint coverage either way; only the street direction
  // differs. Pavement running along the stair axis (v) must outscore
  // pavement running across it, where the stairwell would straddle
  // kerb and building line.
  const net = {x:0,z:0,yaw:0}
  const alongStreet = (x,z) => ({
    blocked:false,
    sidewalk:Math.abs(((x+41)%82+82)%82-41)<4})
  const acrossStreet = (x,z) => ({blocked:false,sidewalk:z>24&&z<48})
  const a = entrancePlacement(alongStreet,net)
  const b = entrancePlacement(acrossStreet,net)
  assert.equal(a.road,0); assert.equal(b.road,0)
  assert.ok(a.align>b.align,`align ${a.align} vs ${b.align}`)
  assert.ok(a.score>b.score)
})

test('entrance footprint covers the whole built extent, frame included', () => {
  // The frame/rails/pole reach u ±1.72, v -8.3 (far frame strip)
  // to +1.5 (head strip). Sampling only the railed opening let the
  // frame overhang the kerb into the carriageway while the scorer
  // reported road=0; the footprint must reach every built edge.
  for (const [du,dv] of ENTRANCE_FOOTPRINT) {
    assert.ok(Math.abs(du)<=ENTRANCE_EXTENT.halfU,`du ${du}`)
    assert.ok(dv>=ENTRANCE_EXTENT.vMin&&dv<=ENTRANCE_EXTENT.vMax,`dv ${dv}`)
  }
  assert.equal(Math.max(...ENTRANCE_FOOTPRINT.map(([du])=>Math.abs(du))),
    ENTRANCE_EXTENT.halfU)
  assert.equal(Math.min(...ENTRANCE_FOOTPRINT.map(([,dv])=>dv)),
    ENTRANCE_EXTENT.vMin)
  assert.equal(Math.max(...ENTRANCE_FOOTPRINT.map(([,dv])=>dv)),
    ENTRANCE_EXTENT.vMax)
  // Narrow enough for Sunset's 4 m pavements with clearance both sides.
  assert.ok(ENTRANCE_EXTENT.halfU*2<4)
})

test('all five entrances fit Sunset avenue pavements, none on road', () => {
  // Sunset ground truth: avenues every 82 m, 4 m pavement strips
  // centred 8 m from the avenue centreline, cross streets every
  // 74 m cutting the strips. Entrances repeat every 82 m, so all
  // five can sit flush in successive avenue pavements.
  const sample = (x,z) => {
    const avenue = Math.abs(((x-8)%82+82)%82-41)-41 // 0 at strip centre
    const cross = Math.abs(((z%74)+74)%74-37)-37    // 0 at cross centre
    return {blocked:false,sidewalk:Math.abs(avenue)<2&&Math.abs(cross)>6}
  }
  const net = chooseNetwork(sample,[94,460,294])
  const placed = entrancePlacement(sample,net)
  assert.equal(placed.road,0,`road samples ${placed.road}`)
  assert.equal(placed.blocked,0)
  assert.equal(placed.valid,true)
  assert.equal(placed.perEntrance.length,5)
  for (const e of placed.perEntrance)
    assert.equal(e.valid,true,`${e.name} ${JSON.stringify(e)}`)
  // Dense audit over the whole built extent, finer than the search
  // footprint: still no carriageway under any entrance, and each
  // sits in a ~4 m pavement strip centred on the stair.
  for (const e of auditEntrances(sample,net)) {
    assert.equal(e.road,0,`${e.name} dense road ${e.road}/${e.samples}`)
    assert.equal(e.blocked,0)
    for (const p of e.pavement) {
      assert.ok(p.span!==null&&p.width>=3.8&&p.width<=4.2,
        `${e.name} pavement ${JSON.stringify(p)}`)
      assert.ok(Math.abs(p.centre)<=.3,`${e.name} centre ${p.centre}`)
    }
  }
})

test('trains never teleport: centre and track are continuous all cycle', () => {
  // The old timetable jumped from the terminus to a siding 55 m past
  // it, then to the other end of the line; the ride guard read that
  // as a respawn and stranded the rider on the tracks. Sample two
  // full cycles finely: no step may exceed what the speed allows.
  for (const dir of [1,-1]) {
    let prev = trainState(0,dir)
    for (let t=.1;t<=220;t+=.1) {
      const st = trainState(t,dir)
      assert.ok(Math.abs(st.u-prev.u)<2,
        `dir ${dir} t ${t.toFixed(1)} u ${prev.u} -> ${st.u}`)
      assert.ok(Math.abs(st.trackV-prev.trackV)<.2,
        `dir ${dir} t ${t.toFixed(1)} track ${prev.trackV} -> ${st.trackV}`)
      if (st.doors) {
        // Stopped centred on the station, every car alongside the
        // platform — rear car included.
        assert.equal(st.u,STATION_U[st.station])
        const span = trainCarSpan(st)
        assert.ok(span.min>=st.u-PLATFORM_LEN/2&&span.max<=st.u+PLATFORM_LEN/2,
          `span ${span.min}..${span.max} vs platform at ${st.u}`)
      }
      prev = st
    }
  }
})

test('rider stays aboard through the terminus turnaround', () => {
  // Board the rear car at Harbor, eastbound; ride past Foundry's
  // terminus dwell, through the crossover, and back to Summit.
  const ride = boardingTrain({u:STATION_U[0]-30,v:-6.4},PLATFORM_Y,
    [{state:trainState(1,1),dir:1}])
  assert.ok(ride,'rear car boards from the platform')
  let prev = rideLocal(ride,trainState(42,1))
  assert.equal(prev.station,2); assert.equal(prev.terminus,true)
  for (let t=42.1;t<=82;t+=.1) {
    const at = rideLocal(ride,trainState(t,1))
    assert.ok(Math.hypot(at.u-prev.u,at.v-prev.v)<2,
      `rider jump at t ${t.toFixed(1)}: ${prev.u},${prev.v} -> ${at.u},${at.v}`)
    prev = at
  }
  // Doors reopen at Foundry on the opposite platform after crossing.
  const reopened = rideLocal(ride,trainState(56,1))
  assert.equal(reopened.doors,true); assert.equal(reopened.station,2)
  assert.equal(reopened.platformV,6.4,'exit onto the opposite platform')
  assert.ok(Math.abs(reopened.exitU-STATION_U[2])<=PLATFORM_LEN/2-4)
  // Then westbound, next stop Summit, exit beside the rear car there.
  assert.match(trainPrompt({ride,state:trainState(51,1),nearest:'Foundry'}),
    /Turning around at Foundry · Next stop: Foundry \(opposite platform\)/)
  assert.match(trainPrompt({ride,state:trainState(68,1),nearest:'Foundry'}),
    /Riding toward Harbor · Next stop: Summit Central/)
  const summit = rideLocal(ride,trainState(77,1))
  assert.equal(summit.doors,true); assert.equal(summit.station,1)
  assert.ok(Math.abs(summit.exitU-STATION_U[1])<PLATFORM_LEN/2)
})

test('boarding and exit stay on the platform, rear car included', () => {
  // Even if a train stopped with cars past the platform end, only
  // the overlap boards, and the exit is clamped back onto it.
  const skewed = {u:40,speed:0,doors:true,at:1,station:1,next:2,
    dir:1,trackV:-3.2,terminus:false,turning:false}
  assert.equal(boardingTrain({u:55,v:-6.4},PLATFORM_Y,
    [{state:skewed,dir:1}]),null,'past the platform end does not board')
  assert.ok(boardingTrain({u:47,v:-6.4},PLATFORM_Y,
    [{state:skewed,dir:1}]),'platform overlap boards')
  const at = rideLocal({dir:1,offset:60,trackV:-3.2},skewed)
  assert.ok(at.exitU<=PLATFORM_LEN/2-4,`exit ${at.exitU} on the platform`)
})

test('prompt names the actual station, not the nearest centre', () => {
  // In the last metres before Summit the centre is already past it;
  // the next stop is still Summit until the doors open there.
  const ride = boardingTrain({u:STATION_U[0]-10,v:-6.4},PLATFORM_Y,
    [{state:trainState(1,1),dir:1}])
  assert.match(trainPrompt({ride,state:trainState(20.5,1),nearest:'Summit Central'}),
    /Now arriving: Summit Central/)
  // A boardable terminus train names its own station (however wrong
  // the nearest-centre label is) and the direction it turns for,
  // never "toward" the terminus it is already at.
  const terminus = boardingTrain({u:STATION_U[2],v:-6.4},PLATFORM_Y,
    [{state:trainState(43,1),dir:1}])
  assert.ok(terminus,'terminus train can be boarded for the return trip')
  const prompt = trainPrompt({boardable:terminus,nearest:'Harbor'})
  assert.match(prompt,/Train stopped at Foundry/)
  assert.match(prompt,/Terminus — turns around for Harbor/)
  assert.doesNotMatch(prompt,/toward Foundry/)
  assert.match(trainPrompt({boardable:ride,nearest:'Foundry'}),
    /Train stopped at Harbor · Press Jump \(Space\) to BOARD · toward Foundry · Next stop: Summit Central/)
})

test('announcements warn doors closing and now arriving, on timetable time', () => {
  // Timing fields ride the same clock that moves the train: dwell
  // counts down with doors open, arriveIn counts down to doors next
  // opening (travel and terminus crossover alike), never negative.
  assert.equal(trainState(1,1).dwellLeft,5)
  assert.equal(trainState(13,1).arriveIn,8)
  assert.equal(trainState(51,1).turning,true)
  assert.equal(trainState(51,1).arriveIn,4)
  for (const dir of [1,-1]) for (let t=0;t<220;t+=.37) {
    const st=trainState(t,dir)
    if (st.doors) assert.ok(st.dwellLeft>0&&st.dwellLeft<=6&&st.arriveIn===0,
      `dir ${dir} t ${t} dwellLeft ${st.dwellLeft}`)
    else assert.ok(st.arriveIn>0&&st.arriveIn<=15&&st.dwellLeft===0,
      `dir ${dir} t ${t} arriveIn ${st.arriveIn}`)
  }
  const boardAt=t=>boardingTrain({u:STATION_U[0]-10,v:-6.4},PLATFORM_Y,
    [{state:trainState(t,1),dir:1}])
  const ride=boardAt(1)
  assert.equal(ride.dwellLeft,5)
  // Boarding: plain while there is time, urgent in the last 2 s.
  assert.match(trainPrompt({boardable:boardAt(3.9),nearest:'Harbor'}),
    /Train stopped at Harbor · Press Jump \(Space\) to BOARD/)
  assert.match(trainPrompt({boardable:boardAt(4),nearest:'Harbor'}),
    /Doors closing at Harbor — Press Jump \(Space\) to BOARD now · toward Foundry/)
  assert.match(trainPrompt({boardable:boardAt(5),nearest:'Harbor',device:'gamepad'}),
    /Doors closing at Harbor — Press Jump \(A\) to BOARD now/)
  // Alighting gets the same warning; the terminus stay-on note stays.
  assert.match(trainPrompt({ride,state:trainState(5,1),nearest:'Harbor'}),
    /Doors closing at Harbor — Press Jump \(Space\) to EXIT now · Stay on for Summit Central/)
  assert.match(trainPrompt({ride,state:trainState(47,1),nearest:'Foundry'}),
    /Doors closing at Foundry — Press Jump \(Space\) to EXIT now · Terminus/)
  // Arrival is announced in the last 3 s of the leg, not before.
  assert.match(trainPrompt({ride,state:trainState(17.9,1),nearest:'Harbor'}),
    /Next stop: Summit Central/)
  assert.match(trainPrompt({ride,state:trainState(18,1),nearest:'Harbor'}),
    /Now arriving: Summit Central — Press Jump \(Space\) when doors open to EXIT/)
  // Crossover: doors-reopening replaces the generic turning note late.
  assert.match(trainPrompt({ride,state:trainState(51,1),nearest:'Foundry'}),
    /Turning around at Foundry/)
  assert.match(trainPrompt({ride,state:trainState(53,1),nearest:'Foundry'}),
    /Doors reopening at Foundry \(opposite platform\) — Press Jump \(Space\) when they open to EXIT/)
  // rideLocal carries the timing through; a hand-built state without
  // it keeps the plain wording instead of warning forever.
  assert.equal(rideLocal(ride,trainState(5,1)).dwellLeft,1)
  assert.equal(rideLocal(ride,trainState(18,1)).arriveIn,3)
  assert.match(trainPrompt({boardable:{station:0,next:1,dir:1,terminus:false},
    nearest:'Harbor'}),/Train stopped at Harbor/)
})

test('detailed interior wears only the boarded/ridden car', async () => {
  const {trainInteriorPlacement,TRAIN_CARS,TRAIN_CAR_LEN} =
    await import('../src/expansion/subway.js')
  const trains = [1,-1].map(dir => ({dir,state:trainState(1,dir)}))
  // Nobody boarding or riding: no car wears it (passing trains keep
  // the Dekogon interior, the 32k shell is never fleet-instanced).
  assert.equal(trainInteriorPlacement({trains,local:{u:0,v:-6.4}}),null)
  // Boarding at the rear car of the eastbound train at Harbor.
  const boardable = boardingTrain({u:STATION_U[0]-30,v:-6.4},
    PLATFORM_Y,trains)
  assert.ok(boardable)
  const at = trainInteriorPlacement(
    {boardable,trains,local:{u:STATION_U[0]-30,v:-6.4}})
  assert.equal(at.train,1)
  assert.equal(at.car,TRAIN_CARS-1,'rear car')
  assert.ok(Math.abs(at.u-(STATION_U[0]-1.5*TRAIN_CAR_LEN))<.01)
  assert.equal(at.v,-3.2)
  // Riding: the shell stays on the rider's car through the
  // terminus crossover onto the other track.
  const ride = boardable
  for (const t of [10,25,43,51,56,68,77]) {
    const state = trainState(t,1)
    const p = trainInteriorPlacement(
      {ride,trains:[{dir:1,state},{dir:-1,state:trainState(t,-1)}]})
    assert.ok(p,`placement at t=${t}`)
    assert.ok(Math.abs((state.u+ride.offset)-p.u)<=TRAIN_CAR_LEN/2,
      `rider inside the detailed car at t=${t}`)
    assert.equal(p.v,state.trackV)
  }
  // The lazy chunk stays inside its perf budget.
  const {TRAIN_INTERIOR_STATS} =
    await import('../src/expansion/train-interior-assets.js')
  assert.ok(TRAIN_INTERIOR_STATS.interiorTris+
    TRAIN_INTERIOR_STATS.doorTris<=34000,
    `interior ${TRAIN_INTERIOR_STATS.interiorTris} tris`)
  assert.ok(TRAIN_INTERIOR_STATS.bytes<900_000,
    `chunk ${TRAIN_INTERIOR_STATS.bytes} bytes`)
  for (const kind of ['sliceBench','sliceWetSign','sliceCone',
      'sliceTrashcan'])
    assert.ok(TRAIN_INTERIOR_STATS.sliceTris[kind]>0,`${kind} shipped`)
})

test('surface prompt guides to a station entrance, never an emergency exit', () => {
  const entrances = [
    {kind: 'station', name: 'Harbor', x: 0, z: 0},
    {kind: 'emergency', name: 'Emergency exit', x: 30, z: 0},
    {kind: 'station', name: 'Summit Central', x: 164, z: 0}]
  // Standing on the emergency exit: guidance still names the
  // nearest station, with the action, not "Emergency exit entrance".
  const atExit = surfacePrompt(entrances, {x: 30, y: -19.2, z: 0})
  assert.match(atExit, /Harbor entrance 30 m/)
  assert.doesNotMatch(atExit, /Emergency/)
  // At the stair head it says what to do there.
  assert.match(surfacePrompt(entrances, {x: 5, y: -19.2, z: 0}),
    /Harbor entrance here — walk down the stairs between the green globes/)
  // Mid-range names the landmark to look for; far names the map mark.
  assert.match(surfacePrompt(entrances, {x: 45, y: -19.2, z: 0}),
    /green globes and SUBWAY sign/)
  assert.match(surfacePrompt(entrances, {x: -120, y: -19.2, z: 0}),
    /Harbor entrance 120 m · green M on the map/)
  // Out of range, or high above the street: no chip.
  assert.equal(surfacePrompt(entrances, {x: -400, y: -19.2, z: 0}), null)
  assert.equal(surfacePrompt(entrances, {x: 5, y: 90, z: 0}), null)
  assert.equal(surfacePrompt([], {x: 0, y: -19.2, z: 0}), null)
})

test('sourced subway stages wait for a low approach, not the summit spawn', async () => {
  const {subwayLoadDue} = await import('../src/expansion/subway.js')
  // Summit rooftop: horizontally over the line, far above street.
  // Only the surface entrance dressing is due.
  assert.deepEqual(subwayLoadDue({nearEntrance:60,y:120,underground:false}),
    {entrance:true,assets:false,metro:false,interior:false})
  // Descending to street level near an entrance arms every stage.
  assert.deepEqual(subwayLoadDue({nearEntrance:100,y:-19.2,underground:false}),
    {entrance:true,assets:true,metro:true,interior:true})
  // Low but still far: entrance dressing only, until closer.
  assert.deepEqual(subwayLoadDue({nearEntrance:500,y:-19.2,underground:false}),
    {entrance:true,assets:false,metro:false,interior:false})
  // Underground always arms everything, wherever the player is.
  assert.deepEqual(subwayLoadDue({nearEntrance:900,y:-30,underground:true}),
    {entrance:false,assets:true,metro:true,interior:true})
})

test('subway asset fetch rejects non-OK responses instead of parsing them', async () => {
  const {fetchSubwayBytes} = await import('../src/expansion/subway.js')
  const bytes = new ArrayBuffer(4)
  assert.equal(await fetchSubwayBytes('glb/subway-train.bin',
    async () => ({ok:true,status:200,arrayBuffer:async () => bytes})),bytes)
  // A 404 error page is not a GLB: it must fail the stage (and so
  // be retryable), never reach the parser as a payload.
  let read = false
  await assert.rejects(fetchSubwayBytes('glb/subway-train.bin',
    async () => ({ok:false,status:404,
      arrayBuffer:async () => { read = true; return bytes }})),
    /subway asset glb\/subway-train\.bin 404/)
  assert.equal(read,false,'error body is not read as asset bytes')
  await assert.rejects(fetchSubwayBytes('glb/subway-train.bin',
    async () => { throw new TypeError('network down') }),/network down/)
})

test('failed subway stage retries after backoff, then stays ready', async () => {
  const {createSubwayStage,subwayRetryDelay} =
    await import('../src/expansion/subway.js')
  assert.deepEqual([1,2,3,4,5,9].map(subwayRetryDelay),
    [5,15,45,120,120,120],'backoff grows, then caps')
  let now = 100, attempts = 0
  const warnings = []
  const stage = createSubwayStage(async () => {
    attempts++
    if (attempts < 3) throw new Error(`boom ${attempts}`)
  },{clock:() => now,label:'stage failed',
    warn:(label,err) => warnings.push([label,err.message])})
  assert.equal(stage.state,'idle')
  assert.equal(stage.canStart(),true)
  await stage.start()
  assert.equal(stage.state,'failed')
  assert.equal(stage.failures,1)
  assert.equal(stage.retryAt,105)
  assert.deepEqual(warnings,[['stage failed','boom 1']])
  // Inside the backoff, start() is a no-op returning the settled
  // attempt -- step() polling every frame cannot hammer the fetch.
  assert.equal(stage.canStart(),false)
  assert.equal(stage.start(),stage.promise)
  assert.equal(attempts,1)
  now = 104.9
  assert.equal(stage.canStart(),false)
  now = 105
  assert.equal(stage.canStart(),true)
  await stage.start()
  assert.equal(stage.state,'failed')
  assert.equal(stage.retryAt,120,'second failure backs off further')
  now = 120
  await stage.start()
  assert.equal(stage.state,'ready')
  assert.equal(stage.failures,0)
  assert.equal(attempts,3)
  // Ready is terminal: no re-download, even forced.
  await stage.start(true)
  assert.equal(attempts,3)
  assert.equal(stage.canStart(),false)
})

test('subway stage dedupes in-flight starts and force retries now', async () => {
  const {createSubwayStage} = await import('../src/expansion/subway.js')
  let now = 0, attempts = 0, release
  const stage = createSubwayStage(() => {
    attempts++
    if (attempts === 1) return Promise.reject(new Error('dropped'))
    return new Promise(resolve => { release = resolve })
  },{clock:() => now,label:'stage failed',warn:() => {}})
  await stage.start()
  assert.equal(stage.state,'failed')
  // An explicit caller can retry inside the backoff; concurrent
  // starts share that one attempt.
  const first = stage.start(true)
  assert.equal(stage.state,'loading')
  assert.equal(stage.start(),first)
  assert.equal(stage.start(true),first)
  assert.equal(attempts,2)
  release()
  await first
  assert.equal(stage.state,'ready')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseNetwork, entrancePlacement, auditEntrances,
  ENTRANCE_FOOTPRINT, ENTRANCE_EXTENT, trainState,
  entrancesLocal, localToWorld, worldToLocal,
  STATION_U, STATION_NAMES, PLATFORM_Y, TRACK_Y, CEILING_Y} from '../src/expansion/subway.js'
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
    {x:100,z:334.8,yaw:0,hu:3.4,hv:5.8,y0:-34,y1:-17,kind:'shaft'}])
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
  const {BUFFER_U,END_WALL_U,TRAIN_CAR_LEN} =
    await import('../src/expansion/subway.js')
  for (const dir of [1,-1])
    for (let t=0;t<240;t+=.25) {
      const front = Math.abs(trainState(t,dir).u)+TRAIN_CAR_LEN/2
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

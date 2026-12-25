import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createStreetLife, STREET_Y, SIDEWALK_Y, personSpec, makePerson,
  heliReaction, propCounts
} from '../src/expansion/streetlife.js'
import {
  makeParkedCar, parkedCarSpec, makeBusStop, makeConeCluster,
  makeStreetlight, makeCrosswalk, makePigeon, birdReaction,
  LAMP_VARIANTS, CAR_TYPES
} from '../src/expansion/props.js'
import {PHONE} from '../src/island/traffic/people.js'

const meshCount = g => {
  let n = 0; g.traverse(o => { if (o.isMesh) n++ }); return n
}

test('prop counts follow density settings and low caps', () => {
  const full = propCounts({people:'full',traffic:'full'})
  const low = propCounts({people:'low',traffic:'low'})
  const off = propCounts({people:'off',traffic:'off'})
  const phone = propCounts({people:'full',traffic:'full'},true)
  assert.ok(full.busStops > low.busStops && full.parked > low.parked)
  assert.equal(off.busStops,0); assert.equal(off.parked,0)
  assert.equal(off.pigeonFlocks,0)
  assert.ok(off.lamps > 0,'lamps are environment, stay when people off')
  assert.ok(phone.parked < full.parked && phone.lamps < full.lamps)
  assert.ok(full.lamps <= 14 && full.parked <= 10,'hard perf caps')
})

test('parked cars are simple varied silhouettes outside traffic', () => {
  const specs = Array.from({length:60},(_,i) =>
    parkedCarSpec(Array.from({length:6},(_,j) => ((i*31+j*17)%89)/89)))
  assert.ok(new Set(specs.map(s => s.type)).size >= 4)
  assert.ok(specs.every(s => CAR_TYPES.includes(s.type)))
  for (const type of CAR_TYPES) {
    const car = makeParkedCar({type,color:0x334155,length:4.4,width:1.85,
      roofRack:false,dirty:false})
    const n = meshCount(car.group)
    assert.ok(n >= 14 && n <= 26,`${type} meshes ${n}`)
  }
})

test('bus stop, cones, lamps, crosswalk, pigeon builders', () => {
  assert.ok(meshCount(makeBusStop()) >= 18)
  assert.ok(meshCount(makeConeCluster(4)) >= 12)
  for (const variant of LAMP_VARIANTS) {
    const lamp = makeStreetlight(variant)
    assert.ok(meshCount(lamp.group) >= 4,variant)
    assert.ok(lamp.headMat.emissiveIntensity >= 0)
  }
  assert.ok(meshCount(makeCrosswalk(3.4,14)) >= 8)
  const pigeon = makePigeon()
  assert.equal(pigeon.wings.length,2)
  assert.ok(pigeon.head)
})

test('bird and helicopter reactions', () => {
  assert.equal(birdReaction({dist:10,landed:true}),'scatter')
  assert.equal(birdReaction({dist:3,threatHeight:1}),'scatter')
  assert.equal(birdReaction({dist:6,threatHeight:1}),'hop')
  assert.equal(birdReaction({dist:6,threatHeight:20}),'peck')
  assert.equal(heliReaction({dist:20}),'flee')
  assert.equal(heliReaction({dist:60,personality:.9}),'photo')
  assert.equal(heliReaction({dist:60,personality:.1}),'look')
  assert.equal(heliReaction({dist:200}),'walk')
})

test('people variety: ages and accessories', () => {
  const specs = Array.from({length:400},(_,i) =>
    personSpec(Array.from({length:28},(_,j) => ((i*37+j*13)%101)/101)))
  assert.ok(specs.some(s => s.age === 'child' && s.height < 1.45))
  assert.ok(specs.some(s => s.age === 'older' && s.stoop > 0))
  for (const key of ['headphones','coffee','shopping','hood',
      'headscarf','hivis','tie'])
    assert.ok(specs.some(s => s[key]),`no ${key} in cast`)
  const person = makePerson(true)
  assert.ok(Array.isArray(person.detailParts))
})

// Same minimal street as the streetlife tests: road x in [-6,6],
// pavements |x| in [6,10], buildings beyond.
function mockWorld() {
  const slab = x => ({x,z:-125,y:SIDEWALK_Y-.075,w:4,h:.15,d:650,
    tag:'sidewalk',dynamic:false,player:true,
    minY:SIDEWALK_Y-.15,maxY:SIDEWALK_Y})
  const building = x => ({x,z:-125,y:20,w:40,h:82,d:650,tag:'building',
    dynamic:false,player:true,minY:STREET_Y-1,maxY:61})
  const shapes = [slab(-8),slab(8),building(-30),building(30)]
  return {
    query(x0,z0,x1,z1,result,y0=-Infinity,y1=Infinity) {
      result.length = 0
      for (const s of shapes)
        if (s.x+s.w/2>=x0 && s.x-s.w/2<=x1 && s.z+s.d/2>=z0 &&
            s.z-s.d/2<=z1 && s.minY<=y1 && s.maxY>=y0) result.push(s)
      return result
    },
    overlap(s,x,z,r) {
      return Math.abs(x-s.x) < s.w/2+r && Math.abs(z-s.z) < s.d/2+r
        ? {nx:1,nz:0,depth:1} : null
    }
  }
}
function mockLife(settings={people:'full',traffic:'full'}) {
  const ctx = {scene:{add(){}},low:true,u:{night:{value:.8}}}
  const life = createStreetLife(ctx,{motor:{geo:mockWorld()},settings})
  return {ctx,life}
}

test('props place on validated ground; parked cars get colliders', () => {
  const {life} = mockLife()
  const player = {x:0,y:STREET_Y,z:0}
  const pools = life.props.pools
  const placed = kind => pools[kind].filter(i => i.placed)
  // Placement is randomised with a 2-per-step budget and retry
  // timers, so a fixed step count flakes (lamps especially, with
  // their 30 m spacing rule). Step until the minima below are met,
  // with a generous cap so a real placement break still fails.
  for (let i=0;i<7200;i++) {
    life.step(1/30,player,{mode:'ground',age:1,impact:0})
    if (i >= 900 && placed('busStops').length >= 1 &&
        placed('parked').length >= 2 && placed('lamps').length >= 2 &&
        placed('coneClusters').length >= 1 &&
        placed('pigeonFlocks').length >= 1) break
  }
  assert.ok(placed('busStops').length >= 1,'no bus stop placed')
  assert.ok(placed('parked').length >= 2,'no parked cars placed')
  assert.ok(placed('lamps').length >= 2,'no lamps placed')
  assert.ok(placed('coneClusters').length >= 1,'no cones placed')
  assert.ok(placed('pigeonFlocks').length >= 1,'no pigeons placed')
  // Waiting people stand/sit at the stop, on the pavement.
  const stop = placed('busStops')[0]
  assert.ok(Math.abs(stop.group.position.x) > 5.5 &&
    Math.abs(stop.group.position.x) < 11,'bus stop off pavement')
  assert.ok(stop.waiters.some(w => w.group.visible),'nobody waiting')
  // Parked cars sit on the asphalt at the kerb, never on pavement,
  // and ride the movers list as static colliders in both cities.
  for (const car of placed('parked')) {
    assert.ok(Math.abs(car.group.position.y-STREET_Y) < .01)
    assert.ok(Math.abs(car.group.position.x) < 6.2,
      `parked on pavement x=${car.group.position.x}`)
  }
  const shapes = life.offsetNativeCars([],1,player)
  const parked = shapes.filter(s => s.tag === 'parked-car')
  assert.ok(parked.length >= 2,'parked colliders missing')
  assert.ok(parked.every(s => s.roof && !s.vx && !s.vz))
  // Lamps glow at night.
  assert.ok(placed('lamps').some(i => i.lamp.headMat.emissiveIntensity > .8))
})

test('pigeons scatter on a landing and resettle', () => {
  const {life} = mockLife()
  const player = {x:0,y:STREET_Y,z:0}
  for (let i=0;i<900;i++)
    life.step(1/30,player,{mode:'ground',age:1,impact:0})
  const flock = life.props.pools.pigeonFlocks.find(i => i.placed)?.flock
  assert.ok(flock?.centre,'no flock')
  const at = {x:flock.centre.x,y:STREET_Y+1,z:flock.centre.z}
  let scattered = false
  for (let i=0;i<60;i++) {
    life.step(1/30,at,{mode:'land',age:.1,impact:12})
    if (flock.birds.some(b => b.fly > .3)) scattered = true
  }
  assert.ok(scattered,'pigeons did not scatter')
  const away = {x:flock.centre.x,y:STREET_Y+90,z:flock.centre.z+160}
  for (let i=0;i<600;i++)
    life.step(1/30,away,{mode:'swing',age:1,impact:0})
  assert.ok(flock.birds.every(b => b.fly < .1),'pigeons never resettled')
})

test('talking pairs, road crossing, helicopter flee', () => {
  const {ctx,life} = mockLife()
  const player = {x:0,y:STREET_Y+30,z:0}
  let sawTalk = false, sawCross = false, sawIdle = false
  for (let i=0;i<5400;i++) {
    life.step(1/30,player,{mode:'swing',age:1,impact:0})
    for (const a of life.people) {
      if (a.talk?.phase === 'chat') sawTalk = true
      if (a.cross) sawCross = true
      if (a.idle > 0) sawIdle = true
    }
    if (sawTalk && sawCross && sawIdle) break
  }
  assert.ok(sawTalk,'nobody stopped to talk')
  assert.ok(sawCross,'nobody crossed the road')
  assert.ok(sawIdle,'nobody checked a phone')
  assert.ok(life.props.pools.crosswalks.some(c => c.placed),
    'crossing left no zebra stripes')
  // Helicopter overhead: people under it flee, look point is the heli.
  const placed = life.people.find(a => a.group.visible && a.lane)
  assert.ok(placed)
  ctx.expansion = {helicopter:{state:{present:true,
    position:{x:placed.group.position.x,y:STREET_Y+80,
      z:placed.group.position.z}}}}
  let sawFlee = false
  for (let i=0;i<30;i++) {
    life.step(1/30,player,{mode:'swing',age:1,impact:0})
    if (life.people.some(a => a.flee > 0)) sawFlee = true
  }
  assert.ok(sawFlee,'nobody fled the helicopter')
})

test('island crowd keeps talking knots and sitters on low', () => {
  assert.ok(PHONE.knots > 0 && PHONE.seats > 0)
})

test('NYC sourced props: counts, steam vent, data sizes', async () => {
  const full = propCounts({people:'full',traffic:'full'})
  assert.ok(full.carts >= 2 && full.newsstands >= 1)
  assert.ok(full.scaffolds >= 2 && full.steamVents >= 2)
  const off = propCounts({people:'off',traffic:'off'})
  assert.equal(off.carts,0)
  const {makeSteamVent} = await import('../src/expansion/props.js')
  const vent = makeSteamVent()
  assert.equal(vent.steam.length,7)
  assert.ok(meshCount(vent.group) >= 5)
  const {NYC_PROPS} = await import('../src/expansion/nyc-props-data.js')
  for (const name of ['cart','newsstand','scaffold','waterTower',
      'fireEscape']) {
    const d = NYC_PROPS[name]
    assert.ok(d && d.tris > 300 && d.tris < 1200,name)
    assert.ok(d.size.every(v => v > .5 && v < 6),name+' size')
  }
})

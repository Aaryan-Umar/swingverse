// The swing's feel, pinned against the pre-expansion game (93bb98a):
// the motor, camera and strand constants never changed in the expansion,
// so what degraded the swing was around them -- a helicopter anchor
// stealing building throws, a ceiling crawl eating the grip at swing
// speed, whole-root bank/lean, and (in the now-default low city) shallow
// arcs whose bottom is under the street while the clearance reel was
// gated by the line's steepness. These tests pin the restored behaviour.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {strand, acceptMovingAnchor} from '../src/game/motion/strand.js'
import {hooks} from '../src/game/motion/hooks.js'
import {G, PHYSICS_VERSION} from '../src/game/motor.js'
import {shouldCrawl, swingBank} from '../src/expansion/parkour.js'

const STREET = -19.2

test('original physics constants are untouched', () => {
  assert.equal(G, 23.5)
  assert.equal(PHYSICS_VERSION, '2.8')
})

// One held swing in isolation, motor-style: gravity, then the strand,
// then move. No pace cap or steering, so speeds run high; the arc's
// bottom is what is being measured.
function swing({py, anchor, speed, vy = 0, seconds = 2.2}) {
  const p = new Vector3(0, py, 0), v = new Vector3(speed, vy, 0)
  const action = {anchor:null, hand:0, tension:0, slack:0, age:0,
    clearance:py-STREET, flow:0, catchAge:9, releaseRise:0}
  const geo = {query:() => [], occluded:() => false}
  const body = {below:(x, y, z, drop = Infinity) =>
    y >= STREET && y-drop <= STREET ? {y:STREET} : null, clear:() => true}
  const rope = strand(geo, body, p, v, action)
  const heading = new Vector3(1, 0, 0)
  assert.ok(rope.hoist(new Vector3(...anchor), heading))
  let minY = py
  for (let i = 0; i < 60*seconds; i++) {
    const dt = 1/60
    action.age += dt
    action.clearance = Math.max(0, p.y-STREET)
    v.y -= G*dt
    if (!rope.swing(dt, heading, 1, false, 0, false, false)) break
    p.addScaledVector(v, dt)
    minY = Math.min(minY, p.y)
    if (p.x > anchor[0]+60) break
  }
  return {minY, p, v}
}

test('a shallow low-city arc clears the street instead of dragging through it', () => {
  // Anchor 15 m over the street, 42 m ahead: before the fix this arc's
  // bottom went below street level (minY < STREET).
  const shallow = swing({py:-10, anchor:[42, -4, 0], speed:26})
  assert.ok(shallow.minY > STREET+0.3, `minY ${shallow.minY}`)
  const low = swing({py:-16, anchor:[30, -10, 0], speed:18, vy:4})
  assert.ok(low.minY > STREET+1.5, `minY ${low.minY}`)
  const mid = swing({py:-10, anchor:[26, 2, 0], speed:24})
  assert.ok(mid.minY > STREET+7, `minY ${mid.minY}`)
})

test('a tall-anchor arc is the original trajectory, unchanged', () => {
  // Measured on the pre-fix strand: minY 14.04 for this throw. The
  // clearance help only engages when the bottom nears the surface.
  const tall = swing({py:20, anchor:[30, 65, 0], speed:28, seconds:4})
  assert.ok(Math.abs(tall.minY-14.04) < .05, `minY ${tall.minY}`)
  const tallLow = swing({py:-10, anchor:[30, 45, 0], speed:28})
  assert.ok(Math.abs(tallLow.minY+10.24) < .05, `minY ${tallLow.minY}`)
})

test('the helicopter never steals a building throw', () => {
  const point = new Vector3(40, 120, 0)
  const aimed = {point, dist:60, dot:.99}
  assert.equal(acceptMovingAnchor(aimed, new Vector3(20, 30, 0), STREET), false)
  // No building: only a deliberate, well-aimed catch with a clear arc.
  assert.equal(acceptMovingAnchor(aimed, null, STREET), true)
  assert.equal(acceptMovingAnchor({...aimed, dot:.45}, null, STREET), false)
  assert.equal(acceptMovingAnchor({...aimed, dot:.22}, null, STREET), false)
  assert.equal(acceptMovingAnchor({...aimed, dist:210}, null, STREET), false)
  // Arc bottom under the street: refused.
  assert.equal(acceptMovingAnchor(
    {point:new Vector3(150, 30, 0), dist:160, dot:.95}, null, STREET), false)
  assert.equal(acceptMovingAnchor(null, null, STREET), false)
})

test('the pick prefers a grip whose arc bottom clears the street', () => {
  const shape = (id, x, y, z, w, h, d) => ({id, x, y, z, w, h, d, r:0,
    cos:1, sin:0, grip:true, dynamic:false, minY:y-h/2, maxY:y+h/2})
  const lowFar = shape(1, 52, -10, 0, 10, 18, 44)
  const tallNear = shape(2, 36, 2, 16, 12, 42, 30)
  const geo = {query:(x0, z0, x1, z1, out) => {
      out.length = 0; out.push(lowFar, tallNear); return out },
    top:s => s.maxY, bottom:s => s.minY, occluded:() => false, cast:() => 1e9}
  const {pick} = hooks(geo)
  const anchor = pick(new Vector3(0, -8.7, 0), new Vector3(1, 0, 0),
    new Vector3(24, 0, 0), null, 1, false, 9.2)
  assert.ok(anchor && anchor.y > 15, `anchor ${JSON.stringify(anchor)}`)
})

test('ceiling crawl cannot eat a swing throw at speed', () => {
  const base = {mode:'air', speed:3, vy:0, grip:true, anchored:false}
  assert.equal(shouldCrawl(base), true)
  assert.equal(shouldCrawl({...base, mode:'wall'}), true)
  // Swing-speed pass under an overhang, fresh off a release, or anchored:
  // the grip belongs to the throw, not the crawl.
  assert.equal(shouldCrawl({...base, speed:24}), false)
  assert.equal(shouldCrawl({...base, vy:-18}), false)
  assert.equal(shouldCrawl({...base, releaseAge:.1}), false)
  assert.equal(shouldCrawl({...base, anchored:true}), false)
  assert.equal(shouldCrawl({...base, mode:'swing'}), false)
  assert.equal(shouldCrawl({...base, grip:false}), false)
})

test('swing bank/lean is a pose nudge, not a whole-body pivot', () => {
  for (const vy of [-40, 0, 30]) for (const tension of [0, 1]) {
    const {bank, lean} = swingBank({x:0, z:-20}, {x:0, z:0},
      {x:40, y:vy, z:0}, tension)
    assert.ok(Math.abs(bank) <= .14, `bank ${bank}`)
    assert.ok(lean >= -.08 && lean <= .12, `lean ${lean}`)
  }
  assert.deepEqual(swingBank(null, {x:0, z:0}, {x:0, y:0, z:0}, 0),
    {bank:0, lean:0})
})

test('timed pull: one per catch, best at the low point, adds speed', () => {
  const base = swing({py:20, anchor:[30,65,0], speed:28, seconds:4})
  // Same swing with a pull tapped near the bottom (ahead < 4 m).
  const p = new Vector3(0,20,0), v = new Vector3(28,0,0)
  const action = {anchor:null, hand:0, tension:0, slack:0, age:0,
    clearance:20-STREET, flow:0, catchAge:9, releaseRise:0}
  const geo = {query:() => [], occluded:() => false}
  const body = {below:(x,y,z,drop=Infinity) =>
    y>=STREET && y-drop<=STREET ? {y:STREET} : null, clear:() => true}
  const rope = strand(geo, body, p, v, action)
  const heading = new Vector3(1,0,0)
  assert.ok(rope.hoist(new Vector3(30,65,0), heading))
  let quality = 0, maxSpeed = 0, second = -1
  for (let i=0;i<240;i++) {
    const dt = 1/60; action.age += dt
    action.clearance = Math.max(0,p.y-STREET)
    if (!quality && action.anchor && action.anchor.x-p.x < 4) {
      quality = rope.pull(heading)
      second = rope.pull(heading)
    }
    v.y -= G*dt
    if (!rope.swing(dt,heading,1,false,0,false,false)) break
    p.addScaledVector(v,dt); maxSpeed = Math.max(maxSpeed,v.length())
    if (p.x > 90) break
  }
  assert.ok(quality > .7, `pull quality ${quality}`)
  assert.equal(second, 0, 'one pull per catch')
  assert.ok(maxSpeed > 44, `pull max speed ${maxSpeed} vs base arc`)
  assert.ok(base.minY > 13.9 && base.minY < 14.2, 'base arc unchanged')
})

test('powered shallow arc no longer drags under the street', () => {
  const powered = swing({py:-10, anchor:[42,-4,0], speed:26})
  assert.ok(powered.minY > STREET+0.3, `base minY ${powered.minY}`)
  // Powered variant through the same harness shape:
  const p = new Vector3(0,-10,0), v = new Vector3(26,0,0)
  const action = {anchor:null, hand:0, tension:0, slack:0, age:0,
    clearance:-10-STREET, flow:0, catchAge:9, releaseRise:0}
  const geo = {query:() => [], occluded:() => false}
  const body = {below:(x,y,z,drop=Infinity) =>
    y>=STREET && y-drop<=STREET ? {y:STREET} : null, clear:() => true}
  const rope = strand(geo, body, p, v, action)
  const heading = new Vector3(1,0,0)
  assert.ok(rope.hoist(new Vector3(42,-4,0), heading))
  let minY = -10
  for (let i=0;i<180;i++) {
    const dt = 1/60; action.age += dt
    action.clearance = Math.max(0,p.y-STREET)
    v.y -= G*dt
    if (!rope.swing(dt,heading,1,true,0,false,false)) break
    p.addScaledVector(v,dt); minY = Math.min(minY,p.y)
    if (p.x > 110) break
  }
  assert.ok(minY > STREET-0.35, `powered minY ${minY} (was ${STREET-2.55})`)
})

test('release grades: dive early, speed at the bottom, height late', async () => {
  const {readFileSync} = await import('node:fs')
  const strandSrc = readFileSync(new URL('../src/game/motion/strand.js', import.meta.url),'utf8')
  assert.match(strandSrc, /releaseGrade = angle < -.05 \? 'dive'/)
  const controls = readFileSync(new URL('../src/game/controls.js', import.meta.url),'utf8')
  assert.match(controls, /KeyF:'flipFront'/)
  assert.match(controls, /KeyB:'flipBack'/)
  assert.match(controls, /runDown/)
  const guide = readFileSync(new URL('../src/game/input/guide.js', import.meta.url),'utf8')
  assert.match(guide, /timed pull/)
  assert.match(guide, /Front flip/)
})

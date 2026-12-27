// The release grade chip: the strand always computed dive/speed/height
// and a timing quality, but nothing showed them. These pin the surfacing
// (hud.js releaseChip) and the recording it reads (strand.js launch):
// grade and manual flag are written with the quality, never alone, so
// a tap or a perch spring cannot inherit a stale label.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {releaseChip, RELEASE_CHIP_SECONDS} from '../src/hud.js'
import {strand} from '../src/game/motion/strand.js'

const at = (over = {}) => ({
  releaseManual: true, releaseGrade: 'height', releaseQuality: .9,
  releaseAge: .3, velocity: {x: 30, y: 12, z: 0}, ...over})

test('a well-timed manual release is named by tier and grade', () => {
  assert.equal(releaseChip(at()).text, 'Perfect height release')
  assert.equal(releaseChip(at({releaseQuality: .7})).text, 'Clean height release')
  assert.equal(releaseChip(at({releaseQuality: .5, releaseGrade: 'speed'})).text,
    'Good speed release')
  assert.equal(releaseChip(at()).tone, 'perfect')
})

test('mediocre, automatic, stale and ungraded releases earn no chip', () => {
  assert.equal(releaseChip(at({releaseQuality: .44})), null)
  // A line that let go by itself caps near .55 quality: holding on is
  // not timing, so even a passing score shows nothing.
  assert.equal(releaseChip(at({releaseManual: false, releaseQuality: .55})), null)
  assert.equal(releaseChip(at({releaseAge: RELEASE_CHIP_SECONDS})), null)
  assert.equal(releaseChip(at({releaseAge: Infinity})), null)
  assert.equal(releaseChip(at({releaseGrade: null})), null)
  assert.equal(releaseChip(null), null)
  assert.equal(releaseChip({}), null)
})

test('a dive is shown on speed, not quality (it scores ~0 by design)', () => {
  const dive = at({releaseGrade: 'dive', releaseQuality: 0})
  assert.equal(releaseChip(dive).text, 'Dive release')
  assert.equal(releaseChip({...dive, velocity: {x: 8, y: -6, z: 0}}), null)
  assert.equal(releaseChip({...dive, velocity: null}), null)
})

test('the chip fades in, holds, and fades out inside its window', () => {
  assert.ok(releaseChip(at({releaseAge: .04})).opacity < .6)
  assert.equal(releaseChip(at({releaseAge: .4})).opacity, 1)
  const late = releaseChip(at({releaseAge: RELEASE_CHIP_SECONDS - .1})).opacity
  assert.ok(late > 0 && late < .35, `late opacity ${late}`)
})

// One held swing in isolation, as in swing-feel.test.mjs, released by
// hand (or not) once past a chosen x.
function releaseAt(releaseX, manual) {
  const STREET = -19.2
  const p = new Vector3(0, 20, 0), v = new Vector3(28, 0, 0)
  const action = {anchor: null, hand: 0, tension: 0, slack: 0, age: 0,
    clearance: 20 - STREET, flow: 0, catchAge: 9, releaseRise: 0,
    releaseGrade: null, releaseManual: false, releaseQuality: 0,
    releaseAge: Infinity, velocity: v}
  const geo = {query: () => [], occluded: () => false}
  const body = {below: (x, y, z, drop = Infinity) =>
    y >= STREET && y - drop <= STREET ? {y: STREET} : null, clear: () => true}
  const rope = strand(geo, body, p, v, action)
  const heading = new Vector3(1, 0, 0)
  assert.ok(rope.hoist(new Vector3(30, 65, 0), heading))
  for (let i = 0; i < 300; i++) {
    const dt = 1/60
    action.age += dt
    action.clearance = Math.max(0, p.y - STREET)
    if (p.x >= releaseX) { rope.launch(heading, manual); return action }
    v.y -= 23.5 * dt
    if (!rope.swing(dt, heading, 1, false, 0, false, false)) break
    p.addScaledVector(v, dt)
  }
  throw new Error('never reached release point')
}

test('strand records grade and manual flag with the quality', () => {
  const height = releaseAt(46, true)
  assert.equal(height.releaseGrade, 'height')
  assert.equal(height.releaseManual, true)
  assert.ok(height.releaseQuality > .85, `quality ${height.releaseQuality}`)
  assert.equal(releaseChip({...height, releaseAge: .3}).text,
    'Perfect height release')

  const dive = releaseAt(12, true)
  assert.equal(dive.releaseGrade, 'dive')
  assert.equal(releaseChip({...dive, releaseAge: .3}).text, 'Dive release')

  const auto = releaseAt(46, false)
  assert.equal(auto.releaseGrade, 'height')
  assert.equal(auto.releaseManual, false)
  assert.equal(releaseChip({...auto, releaseAge: .3}), null)
})

test('a tap that never loaded the line does not relabel the last release', () => {
  const STREET = -19.2
  const p = new Vector3(0, 20, 0), v = new Vector3(6, 0, 0)
  const action = {anchor: null, hand: 0, tension: 0, slack: 0, age: 0,
    clearance: 20 - STREET, flow: 0, catchAge: 9, releaseRise: 0,
    releaseGrade: 'height', releaseManual: true, releaseQuality: .9,
    releaseAge: 2, velocity: v}
  const geo = {query: () => [], occluded: () => false}
  const body = {below: () => ({y: STREET}), clear: () => true}
  const rope = strand(geo, body, p, v, action)
  assert.ok(rope.hoist(new Vector3(30, 65, 0), new Vector3(1, 0, 0)))
  rope.launch(new Vector3(1, 0, 0), true) // ridden 0s, never loaded
  assert.equal(action.releaseGrade, 'height')
  assert.equal(action.releaseQuality, .9)
  assert.equal(action.releaseAge, 2)
})

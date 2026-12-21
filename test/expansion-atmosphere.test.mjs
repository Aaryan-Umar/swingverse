import test from 'node:test'
import assert from 'node:assert/strict'
import {createAtmosphereState, sunAt, DAY_SECONDS} from '../src/expansion/atmosphere.js'

test('day cycle starts at sunset and runs 15 minutes', () => {
  assert.equal(DAY_SECONDS,900)
  const sunset = sunAt(0), midnight = sunAt(.25), noon = sunAt(.75)
  assert.ok(Math.abs(sunset.elevation) < .05)
  assert.ok(midnight.night > .95 && midnight.lamp > .95)
  assert.ok(noon.day > .95 && noon.elevation > .8)
  const s = createAtmosphereState(1)
  const a = s.step(225,{sky:'cycle',weather:'clear'})
  assert.ok(Math.abs(a.phase-.25) < .001)
  assert.ok(a.night > .9)
})

test('manual weather pins and intensities ease', () => {
  const s = createAtmosphereState(2)
  let a
  for (let i=0;i<40;i++) a = s.step(1,{sky:'sunset',weather:'storm'})
  assert.equal(a.kind,'storm')
  assert.ok(a.rain > .9 && a.wind > .8 && a.wet > .5)
  for (let i=0;i<40;i++) a = s.step(1,{sky:'sunset',weather:'snow'})
  assert.ok(a.snow > .9 && a.snowCover > .2)
})

test('auto weather eventually changes deterministically', () => {
  const run = () => {
    const s = createAtmosphereState(42), kinds = new Set()
    for (let i=0;i<2400;i++) kinds.add(s.step(1,{sky:'cycle',weather:'auto'}).kind)
    return [...kinds].sort()
  }
  assert.deepEqual(run(),run())
  assert.ok(run().length > 2)
})

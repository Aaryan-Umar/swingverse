// Predicted fall-damage warning (expansion/fall-warning.js): the cue
// must predict exactly the damage health.js would deal on touchdown
// (no second balance), open about a second before impact, and stay
// silent whenever the fall is safe, distant, on a line, or committed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {predictFallWarning, createFallWarning, FALL_WARNING_LEAD}
  from '../src/expansion/fall-warning.js'
import {fallDamage} from '../src/expansion/health.js'

const G = 23.5 // motor gravity, as fall-warning.js mirrors it
const air = (vy, clearance, extra = {}) => predictFallWarning({
  mode:'air', velocity:{x:0, y:vy, z:0}, clearance, ...extra})
const near = (a,b,eps=1e-9) => Math.abs(a-b) < eps

test('prediction is fallDamage() at the ballistic impact: no drift', () => {
  for (const [vy, clearance, vx, vz] of
      [[-20,10,0,0],[-30,20,12,-5],[0,12,40,0],[-8,4,30,30]]) {
    const p = predictFallWarning({mode:'air',
      velocity:{x:vx,y:vy,z:vz}, clearance})
    const impact = Math.sqrt(vy*vy+2*G*clearance)
    assert.ok(near(p.impact,impact), `impact at vy=${vy} c=${clearance}`)
    assert.ok(near(p.slide,Math.hypot(vx,vz)))
    assert.equal(p.damage,fallDamage(impact,Math.hypot(vx,vz)),
      'cue damage is the dealt damage, not a retuning')
    assert.ok(near(p.eta,(vy+impact)/G))
  }
})

test('safe falls stay silent; damaging falls warn inside the lead', () => {
  // Impact under the forgiving threshold: no damage, no cue.
  const safe = air(-10,2)
  assert.equal(safe.damage,0); assert.equal(safe.level,0)
  assert.equal(safe.label,'')
  // A hard fall, ground close: cue up and named.
  const hard = air(-20,10)
  assert.ok(hard.damage > 10)
  assert.ok(hard.level > .3 && hard.level <= 1)
  assert.equal(hard.label,'HARD LANDING')
  // Slide alone can hurt (fast flat landing): predicted too.
  const slide = predictFallWarning({mode:'air',
    velocity:{x:50,y:-5,z:0}, clearance:2})
  assert.ok(slide.damage > 0 && slide.level > 0)
})

test('distant falls do not warn yet, however bad they will be', () => {
  // From rest 60 m up the eventual damage is huge, but touchdown is
  // over two seconds away: warning now would be constant noise in
  // normal high flight. The same fall warns once inside the lead.
  const distant = air(0,60)
  assert.ok(distant.damage > 50)
  assert.ok(distant.eta > FALL_WARNING_LEAD)
  assert.equal(distant.level,0); assert.equal(distant.label,'')
  const closing = air(-38,25)
  assert.ok(closing.eta <= FALL_WARNING_LEAD && closing.level > 0)
  // Rising after a release, long way from the ground: silent.
  assert.equal(air(14,40).level,0)
})

test('only free flight warns: line, wall, ground, slam suppressed', () => {
  const fall = {velocity:{x:0,y:-30,z:0}, clearance:15}
  assert.ok(predictFallWarning({mode:'air',...fall}).level > 0)
  assert.ok(predictFallWarning({mode:'jump',...fall}).level > 0)
  for (const mode of ['swing','wall','vault','ground','land','swim'])
    assert.equal(predictFallWarning({mode,...fall}).level,0,mode)
  // Anchored in air (zip/corner line): trajectory is not ballistic.
  assert.equal(predictFallWarning(
    {mode:'air',anchored:true,...fall}).level,0)
  // Committed ground pound / meteor: no cancel, so no warning.
  assert.equal(predictFallWarning(
    {mode:'air',committed:true,...fall}).level,0)
})

test('dive predicts harder, water softer, lethal is full strength', () => {
  const plain = air(-20,20)
  const dive = air(-20,20,{dive:true})
  assert.ok(dive.impact > plain.impact && dive.damage > plain.damage,
    'held dive gravity is in the prediction')
  assert.ok(dive.eta < plain.eta)
  const wet = air(-30,20,{wet:true})
  const dry = air(-30,20)
  assert.equal(wet.damage,fallDamage(dry.impact*.72,0)*.6,
    'splash uses the damage path water formula')
  assert.ok(wet.level < dry.level)
  // Same fall at low HP is lethal: named, and stronger than at full HP.
  const lethal = air(-30,20,{hp:20})
  assert.equal(lethal.lethal,true)
  assert.equal(lethal.label,'LETHAL FALL')
  assert.ok(lethal.level > dry.level)
  assert.equal(air(-30,20,{hp:100}).lethal,false)
})

test('level ramps with damage and with imminence', () => {
  assert.ok(air(-30,15).level > air(-20,10).level)
  assert.ok(air(-20,10).level > air(-14,6).level)
  // Same impact speed, less time left: stronger cue.
  const far = air(0,12)     // eta ~1.01 s, inside the lead
  const nearGround = air(-23,1)
  assert.ok(Math.abs(far.impact-nearGround.impact) < 1.5)
  assert.ok(nearGround.level > far.level)
  assert.ok(far.level > 0 && far.level < .45,
    'opens readable but not at full strength a second out')
})

test('bad samples never warn and never throw', () => {
  for (const sample of [undefined,{}, {mode:'air'},
      {mode:'air',velocity:{x:0,y:NaN,z:0},clearance:10},
      {mode:'air',velocity:{x:0,y:-30,z:0},clearance:NaN},
      {mode:'air',velocity:{x:0,y:-30,z:0},clearance:-1},
      {mode:'air',velocity:{x:Infinity,y:-30,z:0},clearance:10}]) {
    const p = predictFallWarning(sample)
    assert.equal(p.level,0); assert.equal(p.label,'')
  }
})

test('smoothed cue: fast attack, fade on save, instant off on landing', () => {
  const warn = createFallWarning()
  const falling = {mode:'air',velocity:{x:0,y:-30,z:0},clearance:15}
  // Attack reaches most of the target within a few frames, not after
  // the ground does.
  for (let i = 0; i < 6; i++) warn.step(1/60,falling)
  assert.ok(warn.level > .5,`attacked to ${warn.level.toFixed(2)}`)
  assert.equal(warn.label,'HARD LANDING')
  // A web catch fades the cue instead of blinking it off, and the
  // label is held while the pill is still visibly fading.
  const caught = {...falling,anchored:true}
  warn.step(1/60,caught)
  assert.ok(warn.level > .4,'one saved frame does not strobe it off')
  for (let i = 0; i < 60; i++) warn.step(1/60,caught)
  assert.equal(warn.level,0); assert.equal(warn.label,'')
  // Touchdown clears instantly: the damage flash owns that frame.
  for (let i = 0; i < 30; i++) warn.step(1/60,falling)
  assert.ok(warn.level > .5)
  warn.step(1/60,{...falling,mode:'land'})
  assert.equal(warn.level,0); assert.equal(warn.label,'')
  // Clear (teleport/revive/health off) is immediate too.
  for (let i = 0; i < 30; i++) warn.step(1/60,falling)
  warn.clear()
  assert.equal(warn.level,0); assert.equal(warn.damage,0)
})

test('wiring: cue lives in the damage HUD and reads the motor', () => {
  const index = readFileSync(
    new URL('../src/expansion/index.js',import.meta.url),'utf8')
  assert.match(index,/createFallWarning\(\)/)
  // Inside #expansion-damage, so pause / hide-HUD step it back with
  // the arcs and low-health cue (hud-visibility.test.mjs).
  assert.match(index,/damageEl\.append\(lowCue,fallCue,ring,fallPill\)/)
  // Fed motor velocity + clearance, suppressed for committed slams.
  assert.match(index,/velocity:motor\.velocity, clearance:action\.clearance/)
  assert.match(index,/combat\.attack\?\.name === 'groundPound'/)
  // No balance change: the landing damage path is untouched.
  assert.match(index,/hurt\(fallDamage\(action\.impact,action\.landSpeed\),'fall'/)
})

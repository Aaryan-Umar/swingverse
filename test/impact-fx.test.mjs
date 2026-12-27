import test from 'node:test'
import assert from 'node:assert/strict'
import {punchEnvelope,punchDuration,flashEnvelope,flashOpacity,
  slowMoDepth,slowMoTimeScale,slowMoAttackScale,ringEnvelope,
  impactProfile,IMPACT_KINDS,carriageFor,createParticlePool,
  createImpactFx} from '../src/expansion/impact-fx.js'
import {combatCameraOffset,shakeOffset} from '../src/expansion/combat.js'
import * as T from 'three'

// Deterministic rng for pool tests.
const lcg = (seed = 42) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}

test('punch envelope eases in, holds, and follow-through decays', () => {
  assert.equal(punchEnvelope(0), 0)
  assert.equal(punchEnvelope(-1), 0)
  // Rise is monotonic and reaches peak by the attack+hold window.
  let prev = 0
  for (let age = 0; age <= .046; age += .002) {
    const v = punchEnvelope(age)
    assert.ok(v >= prev - 1e-9, 'rise monotonic at ' + age)
    prev = v
  }
  assert.equal(punchEnvelope(.03), 1, 'peak through hit-stop hold')
  // Decay: monotonic down, no linear kink (slope shrinks at tail),
  // exactly 0 at the end and after.
  prev = 1
  for (let age = .046; age < punchDuration(); age += .01) {
    const v = punchEnvelope(age)
    assert.ok(v <= prev + 1e-9 && v >= 0, 'decay monotonic')
    prev = v
  }
  assert.ok(punchEnvelope(punchDuration()) < 1e-9)
  assert.equal(punchEnvelope(5), 0)
  const earlySlope = punchEnvelope(.17) - punchEnvelope(.2)
  const lateSlope = punchEnvelope(.32) - punchEnvelope(.346)
  assert.ok(lateSlope < earlySlope, 'tail settles softer than mid-decay')
})

test('dodge flash is capped, eased, and reduced-aware', () => {
  assert.equal(flashEnvelope(0), 0)
  assert.equal(flashOpacity('perfect', 0), 0, 'no first-frame strobe')
  let peak = 0
  for (let age = 0; age < .6; age += .01)
    peak = Math.max(peak, flashOpacity('perfect', age))
  assert.ok(peak <= .34 && peak > .3, 'perfect peak capped: ' + peak)
  let goodPeak = 0, reducedPeak = 0
  for (let age = 0; age < .6; age += .01) {
    goodPeak = Math.max(goodPeak, flashOpacity('good', age))
    reducedPeak = Math.max(reducedPeak,
      flashOpacity('perfect', age, {reduced: true}))
  }
  assert.ok(goodPeak < peak, 'good dodge flashes less')
  assert.ok(reducedPeak <= peak * .5, 'reduced halves the flash')
  assert.equal(flashOpacity(null, .1), 0)
  assert.equal(flashOpacity('perfect', 2), 0, 'flash ends')
})

test('slow-mo depth eases in and out; short beats dip, not slam', () => {
  assert.equal(slowMoDepth(0, 1.3), 0)
  assert.equal(slowMoTimeScale(0, 1.3), 1, 'no binary switch on')
  assert.ok(Math.abs(slowMoDepth(.65, 1.3) - 1) < 1e-9, 'full depth mid')
  assert.ok(Math.abs(slowMoTimeScale(.65, 1.3) - .3) < 1e-9, 'floor .3x')
  assert.ok(slowMoTimeScale(1.29, 1.3) > .9, 'eases back out')
  assert.equal(slowMoTimeScale(1.3, 1.3), 1)
  assert.equal(slowMoTimeScale(.1, 0), 1, 'no slow-mo, no scale')
  // A .12 s hook beat never reaches full depth.
  let deepest = 0
  for (let age = 0; age < .12; age += .005)
    deepest = Math.max(deepest, slowMoDepth(age, .12))
  assert.ok(deepest < .85, 'short beat partial depth: ' + deepest)
  assert.ok(Math.abs(slowMoAttackScale(.65, 1.3) - .8) < 1e-9, 'attack .8x')
  assert.equal(slowMoAttackScale(0, 1.3), 1)
})

test('ring envelope races out, settles, and stays muted', () => {
  assert.deepEqual(ringEnvelope(0), {radius: 0, opacity: .5})
  assert.ok(ringEnvelope(.25).radius > .5, 'fast initial expansion')
  assert.equal(ringEnvelope(1).radius, 1)
  assert.equal(ringEnvelope(1).opacity, 0)
  assert.ok(ringEnvelope(.5).opacity < .2, 'muted mid-fade')
})

test('impact profiles are capped, muted, and reduced-aware', () => {
  for (const kind of IMPACT_KINDS) {
    const p = impactProfile(kind, {intensity: 99})
    assert.ok(p.sparks <= 26 && p.dust <= 44, kind + ' capped')
    for (const rgb of [p.spark, p.dustCol])
      assert.ok(rgb.every(v => v >= 0 && v <= .95),
        kind + ' no pure-white channel')
    const calm = impactProfile(kind, {intensity: 1, reduced: true})
    const full = impactProfile(kind, {intensity: 1})
    assert.ok(calm.sparks + calm.dust <= full.sparks + full.dust,
      kind + ' reduced spawns fewer')
    assert.ok(calm.alpha < full.alpha, kind + ' reduced fainter')
  }
  // Finisher (dmg 999 -> intensity capped by caller, profile caps too)
  const fin = impactProfile('finisher', {intensity: 50})
  assert.ok(fin.sparks + fin.dust <= 70, 'finisher cannot flush pool')
  assert.ok(impactProfile('groundPound').dust >
    impactProfile('strike').dust, 'pound is mostly dust ring')
  assert.equal(impactProfile('dodge').sparks, 0, 'dodge is dust only')
  assert.equal(impactProfile('nonsense').dust,
    impactProfile('strike').dust, 'unknown kind falls back to strike')
})

test('carriage carries air/wall hands in and keeps the guard up', () => {
  assert.deepEqual(carriageFor(null),
    {inward: 0, lift: 0, guard: 0, forward: 0})
  const air = carriageFor({name: 'airKick', strike: 1, wind: 0, recover: 0})
  const ground = carriageFor({name: 'jab', strike: 1, wind: 0, recover: 0})
  assert.ok(air.inward > ground.inward, 'air strike carried inward')
  assert.ok(air.lift > ground.lift, 'air hands lifted into frame')
  const wall = carriageFor({name: 'wallKick', strike: 1, wind: 0, recover: 0})
  assert.ok(wall.lift >= air.lift, 'wall hand highest')
  assert.ok(ground.guard > .9, 'guard hand up through the strike')
  const recovering = carriageFor(
    {name: 'jab', strike: .2, wind: 0, recover: 1})
  assert.ok(recovering.guard < ground.guard, 'guard settles in recovery')
  for (const c of [air, ground, wall, recovering])
    assert.ok(Object.values(c).every(v => v >= 0 && v <= 1), 'bounded')
})

test('camera offset folds carriage in without breaking bounds', () => {
  const air = {name: 'airKick', side: 1, twist: .95, lean: .3, dip: 0,
    strike: 1, wind: 0, recover: 0}
  const o = combatCameraOffset(air, {firstPerson: true})
  const bare = combatCameraOffset({...air, name: 'jab'},
    {firstPerson: true})
  assert.ok(o.up > bare.up, 'air strike lifts the lens toward hands')
  assert.ok(Math.abs(o.side) < .12 && Math.abs(o.forward) < .12,
    'still capped small')
  // Guard punch shoves backward, strike punch forward.
  assert.ok(shakeOffset(1, 0, .5, 1, 1).forward > 0)
  assert.ok(shakeOffset(1, 0, .5, 1, -.6).forward < 0)
})

test('particle pool: spawn counts, bias, life, overwrite-oldest', () => {
  const pool = createParticlePool(120)
  const rng = lcg()
  const n = pool.spawn(impactProfile('strike'), 0, 1, 0,
    {dir: {x: 1, y: .3, z: 0}, rng})
  assert.equal(n, impactProfile('strike').sparks +
    impactProfile('strike').dust)
  assert.equal(pool.alive, n)
  // Sparks/dust biased along +x blow direction on average.
  let meanVx = 0
  for (let j = 0; j < pool.capacity; j++)
    if (pool.life[j] > 0) meanVx += pool.vel[j * 3]
  assert.ok(meanVx / n > .2, 'biased along blow: ' + meanVx / n)
  // Dust alpha fades in (0 at birth), sparks start bright.
  for (let j = 0; j < pool.capacity; j++) {
    if (pool.life[j] <= 0) continue
    if (pool.kind[j] === 0) assert.ok(pool.alphaAt(j) < .01, 'dust in')
    else assert.ok(pool.alphaAt(j) > .1, 'spark bright at birth')
  }
  // Everything dies within the profile life; step is then a no-op.
  for (let t = 0; t < 2; t += 1 / 60) pool.step(1 / 60)
  assert.equal(pool.alive, 0)
  assert.equal(pool.step(1 / 60), 0)
  // Overfill: alive never exceeds capacity, no allocation growth.
  for (let i = 0; i < 30; i++)
    pool.spawn(impactProfile('finisher', {intensity: 1.6}), 0, 0, 0,
      {rng})
  assert.ok(pool.alive <= 120, 'pool capped: ' + pool.alive)
  pool.clear()
  assert.equal(pool.alive, 0)
})

test('radial ground-pound dust stays low and spreads in a ring', () => {
  const pool = createParticlePool(200)
  pool.spawn(impactProfile('groundPound'), 0, 0, 0, {rng: lcg(7)})
  let dust = 0, maxVy = 0, spread = 0
  for (let j = 0; j < pool.capacity; j++) {
    if (pool.life[j] <= 0 || pool.kind[j] !== 0) continue
    dust++
    maxVy = Math.max(maxVy, pool.vel[j * 3 + 1])
    spread += Math.hypot(pool.vel[j * 3], pool.vel[j * 3 + 2])
  }
  assert.ok(dust >= 30, 'dust ring count ' + dust)
  assert.ok(maxVy < 1.1, 'dust hugs ground, vy ' + maxVy)
  assert.ok(spread / dust > 1.5, 'ring expands outward')
})

test('THREE layer: two pooled draws, spawn/step/clear lifecycle', () => {
  const group = new T.Group()
  const fx = createImpactFx(T, group, {capacity: 90})
  assert.equal(group.children.length, 2, 'dust + spark draws only')
  assert.ok(group.children.every(c => !c.visible), 'hidden when idle')
  fx.spawn('finisher', 0, 1, 0, {intensity: 1.6})
  assert.ok(fx.alive > 0)
  fx.step(1 / 60)
  assert.ok(group.children.some(c => c.visible), 'visible while alive')
  for (let t = 0; t < 3; t += 1 / 60) fx.step(1 / 60)
  assert.equal(fx.alive, 0)
  assert.ok(group.children.every(c => !c.visible), 'hidden after death')
  fx.setViewport(1080, 70)
  fx.spawn('strike', 0, 1, 0)
  fx.clear()
  assert.equal(fx.alive, 0)
})

test('sim: strike spawns impact, punch decays eased, dodge flash capped', async () => {
  const {createCombat} = await import('../src/expansion/combat.js')
  const motor = {position: new T.Vector3(0, -19.05, 0),
    velocity: new T.Vector3(), yaw: 0, action: {mode: 'ground'}}
  const ctx = {scene: new T.Scene(), camera: new T.PerspectiveCamera()}
  const c = createCombat(ctx, {motor, settings: {}, hurt: () => {}})
  const step = (input = {}, n = 1) => { for (let i = 0; i < n; i++) {
    c.before(1 / 60, input, true)
    motor.position.addScaledVector(motor.velocity, 1 / 60)
    if (motor.action.mode === 'ground') motor.position.y = -19.05
    c.step(1 / 60, motor.position, true) } }
  c.spawnNow({x: 0, y: -19.05, z: 1.7}, 'mugging')
  const e = c.enemies[0]
  c.enemies.forEach((o, i) => { o.cooldown = 99
    if (i) { o.x = o.homeX = 60; o.z = o.homeZ = 60 } })
  e.kind = 'brawler'; e.hp = e.maxHp = 500; e.x = 0; e.z = 1.7
  step({attackDown: true, attack: true})
  let sawImpact = 0
  for (let i = 0; i < 20 && !sawImpact; i++) {
    step({}); e.x = 0; e.z = 1.7; sawImpact = c.impactAlive }
  assert.ok(sawImpact > 0, 'landed jab spawned dust/sparks')
  assert.ok(c.pose.carriage, 'pose publishes carriage data')
  // Punch decay after the peak is monotonic and reaches 0 smoothly.
  const kicks = []
  for (let i = 0; i < 40; i++) { step({}); kicks.push(c.kick) }
  const peakAt = kicks.indexOf(Math.max(...kicks))
  for (let i = peakAt + 1; i < kicks.length; i++)
    assert.ok(kicks[i] <= kicks[i - 1] + 1e-9, 'kick decays monotonic')
  assert.equal(kicks[kicks.length - 1], 0, 'punch fully settles')
  // Perfect dodge: pale flash capped, red danger flash untouched.
  e.state = 'windup'; e.attackName = 'jab'; e.windup = .1
  e.x = 0; e.z = 2
  const senseBefore = c.senseFlash
  step({dodge: true})
  assert.equal(c.counterGrade, 'perfect')
  assert.ok(c.slowMo > .8, 'perfect dodge slow-mo')
  let flashPeak = 0
  for (let i = 0; i < 40; i++) { step({}); flashPeak =
    Math.max(flashPeak, c.dodgeFlash) }
  assert.ok(flashPeak > .1 && flashPeak <= .34,
    'dodge flash capped: ' + flashPeak)
  assert.ok(c.senseFlash <= senseBefore + .01,
    'dodge does not fire the red danger vignette')
  c.clear()
  assert.equal(c.impactAlive, 0, 'clear empties the impact pool')
})

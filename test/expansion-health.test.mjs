import test from 'node:test'
import assert from 'node:assert/strict'
import {createHealth, fallDamage, impactDamage, carDamage, deathFeedback} from '../src/expansion/health.js'
import {helicopterAt, rotorHit, bodyHit} from '../src/expansion/helicopter.js'
import {createExpansionSettings} from '../src/expansion/settings.js'

test('fall damage is forgiving then scales', () => {
  assert.equal(fallDamage(12),0)
  assert.equal(fallDamage(18),0)
  assert.ok(fallDamage(30) > 5 && fallDamage(30) < 20)
  assert.ok(fallDamage(60) > fallDamage(40))
  assert.ok(fallDamage(200) <= 70)
})

test('health regenerates after quiet and death sticks', () => {
  const h = createHealth()
  h.hurt(40,'fall')
  assert.equal(h.hp,60)
  h.step(2); assert.equal(h.hp,60)
  h.step(3); assert.ok(h.hp > 60)
  const before=h.hp
  assert.equal(h.heal(5),5); assert.equal(h.hp,before+5)
  assert.equal(h.heal(40),100-before-5,'heal caps at full')
  assert.equal(h.heal(10),0,'no overheal to spend focus on')
  h.hurt(60,'fall')
  h.kill('rotor')
  assert.equal(h.hp,0); assert.equal(h.dead,true)
  assert.equal(h.heal(50),0,'dead stays dead')
  h.step(10); assert.equal(h.hp,0)
  h.revive(); assert.equal(h.hp,100)
})

test('every death kind gets a cause title and respawn guidance', () => {
  // Kinds dealt across expansion/index.js, combat.js, subway.js and
  // helicopter.js (lethal hurt and direct kill alike).
  const kinds = ['fall','water','building','car','train','combat',
    'helicopter','rotor','tail-rotor']
  for (const kind of kinds) {
    const f = deathFeedback(kind)
    assert.ok(f.title.length > 0, kind)
    assert.match(f.guidance,/Respawning/,kind)
  }
  assert.equal(deathFeedback('rotor').title,'ROTOR KILL')
  assert.equal(deathFeedback('tail-rotor').title,'ROTOR KILL')
  assert.notEqual(deathFeedback('fall').title,deathFeedback('car').title,
    'cause is named, not one generic banner')
  assert.equal(deathFeedback('impact').title,'WASTED','unknown kind falls back')
  assert.equal(deathFeedback(undefined).title,'WASTED')
})

test('impact and car damage thresholds', () => {
  assert.equal(impactDamage(10),0)
  assert.ok(impactDamage(30) > 10)
  assert.equal(carDamage(5),0)
  assert.ok(carDamage(20) > 20)
})

test('helicopter route is present, moves, and rotor is lethal geometry', () => {
  const a = helicopterAt(0,[0,0],195), b = helicopterAt(5,[0,0],195)
  assert.equal(a.present,true)
  assert.ok(a.position.distanceTo(b.position) > 20)
  assert.equal(helicopterAt(280,[0,0],195).present,false)
  const under = {x:a.position.x,y:a.position.y+1.4,z:a.position.z}
  assert.equal(rotorHit(under,a),true)
  assert.equal(rotorHit({x:a.position.x,y:a.position.y-8,z:a.position.z},a),false)
  assert.ok(bodyHit({x:a.position.x,y:a.position.y,z:a.position.z},a) > 0)
})

test('expansion settings persist and cycle', () => {
  const store = {v:{},getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s = createExpansionSettings(store)
  assert.equal(s.health,true)
  assert.equal(s.weather,'auto')
  assert.equal(s.devMode,false)
  s.toggleHealth(); s.cycle('weather'); s.cycle('sky'); s.toggleDevMode()
  const again = createExpansionSettings(store)
  assert.equal(again.health,false)
  assert.equal(again.weather,'clear')
  assert.equal(again.sky,'day')
  assert.equal(again.devMode,true)
})

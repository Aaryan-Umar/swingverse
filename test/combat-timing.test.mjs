// Combat timing review sheets: the generated doc stays in step with
// the move tables, and every move passes the sheet rules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { timingFindings, timingSheet } from
  '../scripts/combat-timing-sheets.mjs'
import { ATTACKS, CORE_ATTACKS, ENEMY_ATTACKS, MOVE_NAMES, canChain, chainAt, webStrikeArrived,
  WEB_STRIKE } from '../src/expansion/combat.js'

test('timing sheet is generated from the live tables, not stale', () => {
  const doc = readFileSync(new URL('../docs/combat-timing.md',
    import.meta.url), 'utf8')
  assert.equal(doc, timingSheet())
  for (const name of CORE_ATTACKS)
    assert.ok(doc.includes(MOVE_NAMES[name]), name)
})

test('every move passes the timing sheet rules', () => {
  assert.deepEqual(timingFindings(), [])
  for (const [name, a] of Object.entries(ENEMY_ATTACKS))
    assert.ok(a.windup >= .45, name + ' tell readable')
})

test('heavy commitments cannot be chain-cancelled early', () => {
  assert.equal(chainAt('finisher'), .72)
  assert.equal(canChain('finisher', ATTACKS.finisher.hit + .1), false)
  assert.equal(canChain('finisher', .75), true)
  assert.equal(canChain('groundPound', .5), false)
  assert.equal(canChain('groundPound', .6), true)
  // Ordinary moves still chain .06 s after the hit frame.
  assert.equal(canChain('jab', ATTACKS.jab.hit + .07), true)
})

test('web-strike resolves on arrival, not a fixed clock', () => {
  // From 12 m the old .34 s hit frame fired ~4.5 m short.
  assert.equal(webStrikeArrived(.34, 12 - WEB_STRIKE.speed * .34), false)
  assert.equal(webStrikeArrived(.45, 12 - WEB_STRIKE.speed * .45), true)
  assert.equal(webStrikeArrived(.05, 2), false, 'no instant hit')
  assert.equal(webStrikeArrived(WEB_STRIKE.timeout, 99), true,
    'timeout resolves a whiff')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {lifeCounts, brakeTarget, shouldHonk} from '../src/expansion/streetlife.js'

test('density settings scale street life', () => {
  assert.ok(lifeCounts({people:'full',traffic:'full'}).people > lifeCounts({people:'low',traffic:'low'}).people)
  assert.deepEqual(lifeCounts({people:'off',traffic:'off'}),{people:0,traffic:0})
  assert.ok(lifeCounts({people:'full',traffic:'full'},true).traffic < lifeCounts({people:'full',traffic:'full'}).traffic)
})
test('vehicles brake for player and red lights, honk when closing', () => {
  assert.equal(brakeTarget({gap:5,speed:12,red:false}),0)
  assert.ok(brakeTarget({gap:18,speed:12,red:false}) < 12)
  assert.equal(brakeTarget({gap:100,speed:12,red:true}),0)
  assert.equal(brakeTarget({gap:100,speed:12,red:false}),12)
  assert.equal(shouldHonk(12,8,0),true)
  assert.equal(shouldHonk(12,8,1),false)
})

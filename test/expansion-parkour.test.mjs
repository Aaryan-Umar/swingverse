import test from 'node:test'
import assert from 'node:assert/strict'
import {shouldRoll, shouldFlip, crawlSpeed, swingBank} from '../src/expansion/parkour.js'
test('contextual roll and flip triggers', () => {
  assert.equal(shouldRoll({mode:'ground',speed:8,divePressed:true}),true)
  assert.equal(shouldRoll({mode:'air',speed:8,divePressed:true}),false)
  assert.equal(shouldFlip({mode:'air',speed:20,clearance:30,jumpPressed:true,anchored:false}),true)
  assert.equal(shouldFlip({mode:'air',speed:20,clearance:30,jumpPressed:true,anchored:true}),false)
  // Jump pressed during/just after a swing never flips (awkward pivot).
  assert.equal(shouldFlip({mode:'swing',speed:20,clearance:30,jumpPressed:true,anchored:true,releaseAge:0}),false)
  assert.equal(shouldFlip({mode:'air',speed:20,clearance:30,jumpPressed:true,anchored:false,releaseAge:.2}),false)
  assert.equal(shouldFlip({mode:'air',speed:20,clearance:30,jumpPressed:true,anchored:false,releaseAge:1,vy:-4}),true)
  assert.ok(crawlSpeed({x:1,y:0}) > 3)
})
test('swing bank follows lateral velocity and tension', () => {
  const a = swingBank({x:0,z:-20},{x:0,z:0},{x:10,y:-5,z:0},.8)
  // A pose nudge only (see test/swing-feel.test.mjs): the old .38 rad
  // whole-root bank double-leaned the acrobat's own swing pose.
  assert.ok(Math.abs(a.bank) > .05 && Math.abs(a.bank) <= .14)
  assert.ok(a.lean > 0 && a.lean <= .12)
  assert.deepEqual(swingBank(null,{x:0,z:0},{x:0,y:0,z:0},0),{bank:0,lean:0})
})

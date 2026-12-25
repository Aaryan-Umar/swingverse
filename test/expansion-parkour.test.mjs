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

test('flip pivot keeps body centre on trajectory at any heading', async () => {
  const {pivotOffset,flipEase} = await import('../src/expansion/parkour.js')
  const T = await import('three')
  for (const yaw of [0,.7,2.4,-1.9]) {
    for (let i=0;i<=20;i++) {
      const angle = -flipEase(i/20)*Math.PI*2
      const root = new T.Group()
      root.rotation.order = 'YXZ'
      root.position.set(10,50,-3)
      root.rotation.set(angle,yaw,0)
      const o = pivotOffset(angle,'x')
      const c = Math.cos(yaw), sn = Math.sin(yaw)
      root.position.x += o.x*c+o.z*sn
      root.position.y += o.y
      root.position.z += -o.x*sn+o.z*c
      root.updateMatrixWorld(true)
      const centre = new T.Vector3(0,.85,0).applyMatrix4(root.matrixWorld)
      assert.ok(Math.abs(centre.y-50.85) < 1e-9,`centre y ${centre.y}`)
      assert.ok(Math.hypot(centre.x-10,centre.z+3) < 1e-9,
        `centre drift yaw=${yaw} i=${i}: ${centre.x},${centre.z}`)
    }
  }
  // Easing: monotonic, endpoints exact, faster through the middle.
  assert.equal(flipEase(0),0); assert.equal(flipEase(1),1)
  assert.ok(flipEase(.5) === .5)
  assert.ok(flipEase(.6)-flipEase(.4) > flipEase(.1)-flipEase(0))
})

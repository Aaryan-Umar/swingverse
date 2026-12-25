import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createMarks} from '../src/game/fiber/marks.js'

// Regression: bundle index-B5FJ3ttQ.js threw every frame,
// "Cannot read properties of undefined (reading 'x')" at
// Vector3.copy inside the gesture trail (marks.js), called for a
// foot. A non-finite foot position made the stride NaN, the trail
// length NaN and the ring index NaN, so copy(pos[NaN]) threw and
// kept throwing on every requestAnimationFrame.
function harness() {
  const points = []
  const nib = {face:new Vector3(), begin(){}, end(){},
    point(p){ points.push([p.x,p.y,p.z]) }}
  const marks = createMarks(nib)
  const motor = {position:new Vector3(0,10,0),
    action:{mode:'swing',impact:0,velocity:new Vector3(30,0,0),hand:1}}
  const player = {eyes:new Vector3(0,11.5,0),
    wrists:[new Vector3(1,11,0),new Vector3(-1,11,0)],
    feet:[new Vector3(.2,9.5,0),new Vector3(-.2,9.4,0)]}
  return {marks,motor,player,points}
}

test('marks trail survives a non-finite foot and resumes after it',()=>{
  const {marks,motor,player,points} = harness()
  // Build up trail weight at speed, as in a fast swing.
  for (let i=0;i<12;i++) marks.step(i/60,1/60,motor,player)
  assert.ok(points.length>0,'trails drawn while finite')
  // The reported failure: a foot goes NaN mid-swing, repeatedly.
  player.feet[0].set(NaN,NaN,NaN)
  player.feet[1].set(Infinity,0,0)
  for (let i=12;i<30;i++)
    assert.doesNotThrow(()=>marks.step(i/60,1/60,motor,player),
      'NaN foot must not throw')
  // Missing wrists/feet and a NaN velocity are likewise inert.
  const bare = {eyes:null,wrists:[undefined,undefined],feet:undefined}
  motor.action.velocity.set(NaN,0,0)
  assert.doesNotThrow(()=>marks.step(1,1/60,motor,bare))
  // Finite again: the trail recovers instead of staying poisoned.
  motor.action.velocity.set(30,0,0)
  player.feet[0].set(.2,9.5,0); player.feet[1].set(-.2,9.4,0)
  const before = points.length
  for (let i=30;i<60;i++) marks.step(i/60,1/60,motor,player)
  assert.ok(points.length>before,'trails drawn again after recovery')
  assert.ok(points.every(p=>p.every(Number.isFinite)),
    'no non-finite point ever reaches the nib')
})

test('marks flick ignores non-finite cast/release points',()=>{
  const {marks} = harness()
  assert.doesNotThrow(()=>{
    marks.flick(new Vector3(NaN,0,0),new Vector3(1,2,3),new Vector3(),'cast')
    marks.flick(new Vector3(),undefined,new Vector3(),'release')
  })
})

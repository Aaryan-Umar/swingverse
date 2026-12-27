// Missed checkpoints and the finish's name: every course there is — both
// cities' and a player's orbs — is spheres, so a miss has to be called on
// a sphere gone by, not only on a ring flown by outside its rim. And the
// last sphere is the finish while it is still to reach, in the clock's
// leg and on the arrow that points at it, not only once the run is done.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {note,legName} from '../src/game/routes/hud.js'

// The build names the site; the share module reads it as it loads.
globalThis.__SITE__={origin:'https://example.com',title:'swingverse'}
const {createRoutes}=await import('../src/game/routes.js')

const tick=1/60
// Two spheres due east of a summit start, the second the finish.
function course(){
  const own={version:'missed-test',north:[0,1],margin:3,
    start:{x:0,y:100,z:0,r:16},
    rings:[[100,100,0,13,'sphere'],[200,100,0,13,'sphere']],
    legs:[{name:'Out',end:1}],facing:()=>[1,0]}
  const routes=createRoutes({shapes:[],waterAt:()=>false},own)
  const motor={position:new Vector3(),action:{mode:'air'}}
  let t=0
  const at=(x,y,z)=>{motor.position.set(x,y,z);routes.step(t+=tick,tick,motor,{})}
  // Fly in steps a body could cover in a tick, as play does: a longer
  // step is a teleport, and reads as no flight past anything.
  const fly=(x,y,z)=>{
    const from=motor.position.clone(),steps=Math.max(1,Math.ceil(from.distanceTo(new Vector3(x,y,z))/2))
    for(let i=1;i<=steps;i++)at(from.x+(x-from.x)*i/steps,from.y+(y-from.y)*i/steps,from.z+(z-from.z)*i/steps)
  }
  const news=()=>{const all=[];for(let n;(n=routes.poll());)all.push(n);return all}
  const missed=()=>news().filter(n=>n.type==='missed').length
  // On the summit, then off it: the clock runs, the first sphere ahead.
  // The body's middle is a metre over its feet, so y 99 is its centre.
  at(0,100,0)
  fly(20,99,0)
  assert.equal(routes.state,'run')
  news()
  return {routes,at,fly,missed,get t(){return t}}
}

test('a sphere flown by outside its shell is called missed, once a pass',()=>{
  const c=course()
  // A teleport across its plane is no flight past it, either way.
  c.at(90,99,30);c.at(110,99,30);c.at(90,99,30)
  assert.equal(c.missed(),0,'a warp past the sphere was called a miss')
  // Flown by 30 m to its side: called at once, and the HUD says turn back.
  c.fly(110,99,30)
  assert.equal(c.missed(),1)
  assert.equal(note({state:'run',mark:0,elapsed:9,best:null,t:c.t,missed:c.t,passed:0}),
    'Missed: turn back')
  // Back across its plane and by it again within the note's time is the
  // same miss, not a string of them for the attempt record to count.
  c.fly(90,99,30);c.fly(110,99,30)
  assert.equal(c.missed(),0,'one miss was called over and over')
  // Still chasing it after the note has gone, going by it again is a
  // fresh call.
  for(let i=0;i<180;i++)c.at(110,99,30)
  c.fly(90,99,30)
  assert.equal(c.missed(),1,'a later pass by the sphere was not called')
  // Through its middle at last: the pass, and no miss with it.
  c.fly(100,99,0)
  assert.equal(c.routes.mark,1)
  assert.equal(c.missed(),0)
})

test('a sphere gone by far away is no miss to call',()=>{
  const c=course()
  // Across its plane 150 m to its side: not a pass by it at all.
  c.fly(20,99,150);c.fly(110,99,150)
  assert.equal(c.missed(),0)
  assert.equal(c.routes.mark,0)
})

test('the finish is named while it is still to reach',()=>{
  const c=course()
  // The arrow's label: only the last checkpoint carries one.
  assert.deepEqual(c.routes.way.course.map(r=>r.label),[undefined,'Finish'])
  // The clock's leg: the leg's name until the last sphere, then Finish,
  // however the course's legs are drawn.
  const legs=[{name:'The Bridge',end:16}]
  assert.equal(legName({state:'run',mark:15,course:Array(17),legs}),'The Bridge')
  assert.equal(legName({state:'run',mark:16,course:Array(17),legs}),'Finish')
  assert.equal(legName({state:'run',mark:0,course:Array(1),legs:[{name:'Course',end:0}]}),'Finish',
    'a one-checkpoint course is its finish from the start')
  assert.equal(legName({state:'done',mark:17,course:Array(17),legs}),'Finish')
  assert.equal(legName({state:'done',mark:17,course:Array(17),legs,record:true}),'New best')
  // And a miss on the finish itself is called, like any sphere's.
  c.fly(100,99,0)
  assert.equal(c.routes.mark,1)
  c.missed()
  c.fly(190,99,30);c.fly(210,99,30)
  assert.equal(c.missed(),1,'going by the finish was not called')
})

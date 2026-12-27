import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {rings,start} from '../src/game/routes/course.js'
import {createLens} from '../src/game/camera.js'

// The build names the site; the share module reads it as it loads.
globalThis.__SITE__={origin:'https://example.com',title:'swingverse'}
const {createRoutes}=await import('../src/game/routes.js')

const tick=1/60
// A body for the race to watch: only where it is and how it moves.
function body(){
  const position=new Vector3()
  return {position,velocity:new Vector3(),action:{mode:'air'},cast:(a,b)=>a.distanceTo(b)}
}
function course(){
  const routes=createRoutes({shapes:[],waterAt:()=>false})
  const motor=body()
  let t=0
  const at=(x,y,z)=>{motor.position.set(x,y,z);routes.step(t+=tick,tick,motor,{})}
  const news=()=>{const all=[];for(let n;(n=routes.poll());)all.push(n);return all}
  // Into a sphere and out the far side, through its middle.
  const through=([x,y,z,r])=>{at(x-r-6,y-1,z);at(x,y-1,z);at(x+r+6,y-1,z)}
  return {routes,motor,at,news,through,get t(){return t}}
}
// The whole course, from the roof, at a pace no faster than a person.
function finish(c){
  c.at(start.x,start.y,start.z)
  c.at(start.x,start.y,start.z)
  c.at(start.x+start.r+4,start.y-10,start.z)
  for(const ring of rings)c.through(ring)
}

test('roam: after a finish and free roam, nothing of the course is left until a restart',()=>{
  const c=course(),{routes}=c
  finish(c)
  assert.equal(routes.state,'done')
  c.news()
  routes.roam()
  assert.equal(routes.roaming,true)
  assert.equal(routes.state,'idle')
  assert.equal(routes.ready,false)
  assert.equal(routes.active,false)
  assert.equal(routes.target,null)
  // Through the first sphere, and back on the summit roof and off it: no run, no checkpoint.
  c.through(rings[0])
  c.at(start.x,start.y,start.z)
  c.at(start.x,start.y,start.z)
  c.at(start.x+start.r+4,start.y-10,start.z)
  c.through(rings[0])
  assert.deepEqual([routes.state,routes.mark,routes.target,routes.roaming],['idle',0,null,true])
  assert.deepEqual(c.news(),[])
  // A restart arms the course as a fresh load does, and leaving the roof starts the clock.
  routes.reset()
  assert.equal(routes.roaming,false)
  c.at(start.x,start.y,start.z)
  assert.equal(routes.state,'ready')
  assert.deepEqual(routes.target.toArray(),rings[0].slice(0,3))
  c.at(start.x+start.r+4,start.y-10,start.z)
  assert.equal(routes.state,'run')
  c.through(rings[0])
  assert.equal(routes.mark,1)
  assert.deepEqual(c.news().map(n=>n.type),['start','pass'])
})

// A run called off for straying fades into the same free roam as a finish:
// `roaming` set, so the HUD guides to a picked map waypoint as the corner
// map draws it, and the course stays off until a restart.
test('roam: a run called off fades into free roam, waypoint guidance included',()=>{
  const c=course(),{routes,motor}=c
  c.at(start.x,start.y,start.z)
  c.at(start.x+start.r+4,start.y-10,start.z)
  assert.equal(routes.state,'run')
  // Far past the first checkpoint for longer than the stray time.
  motor.position.set(2000,100,2000)
  routes.step(10,4,motor,{})
  assert.equal(routes.state,'left')
  assert.equal(routes.roaming,false)
  // The fade over, it is free roam, not a bare idle.
  routes.step(13,tick,motor,{})
  assert.deepEqual([routes.state,routes.mark,routes.target,routes.roaming],['idle',0,null,true])
  assert.deepEqual(c.news().map(n=>n.type),['start','left'])
  // Back on the summit roof: still off, as after a finish.
  motor.position.set(start.x,start.y,start.z)
  routes.step(14,tick,motor,{})
  routes.step(15,tick,motor,{})
  assert.deepEqual([routes.state,routes.roaming],['idle',true])
  // A restart arms it again.
  routes.reset()
  routes.step(16,tick,motor,{})
  assert.deepEqual([routes.state,routes.roaming],['ready',false])
})

test('roam: facing the course turns nothing when there is no course',()=>{
  const c=course()
  finish(c)
  c.routes.roam()
  // Two views flying the same way; one is asked to face the race's sphere.
  const fly=face=>{
    const camera=new PerspectiveCamera(50,9/19.5,.1,4000),motor=body()
    motor.position.set(300,120,-400)
    motor.velocity.set(0,-5,-40)
    Object.assign(motor.action,{age:0,velocity:motor.velocity,hand:0,anchor:null,wall:null,support:null,grade:null,
      sample:null,impact:0,tension:0,dive:false,touchdown:Infinity,clearance:120,drop:0,releaseRise:0,catchAge:Infinity,
      catchSpeed:0,ascent:null,hoist:null})
    motor.yaw=Math.PI
    const lens=createLens(camera,motor,{})
    lens.reset({yaw:0,pitch:.3,zoom:6.1})
    if(face)lens.face()
    for(let i=0;i<60;i++){
      motor.position.addScaledVector(motor.velocity,tick)
      lens.update(tick,{},motor.position,c.routes.target)
    }
    return [lens.yaw,lens.pitch,...camera.position.toArray()]
  }
  assert.deepEqual(fly(true),fly(false))
  // Armed again after a restart, the same press turns the view to the first sphere.
  c.routes.reset()
  c.at(start.x,start.y,start.z)
  assert.notDeepEqual(fly(true),fly(false))
})

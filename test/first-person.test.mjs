// First person: the mode and its blend, the capped motions, the eye,
// the kept settings, and the lens putting the camera in the head.
import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createFirstPerson,eyeAt,fpFovOf,fpSensitivityOf,fpNear,FP_NEAR,FP_TRANSITION} from '../src/game/first-person.js'
import {createLens} from '../src/game/camera.js'
import {createExpansionSettings} from '../src/expansion/settings.js'

const tick=1/60
const run=(fp,seconds,sample)=>{let ease=0;for(let t=0;t<seconds;t+=tick)ease=fp.update(tick,sample);return ease}

test('the blend steps smoothly between the boom and the eyes, both ways',()=>{
  const fp=createFirstPerson({})
  assert.equal(fp.mode,'third');assert.equal(fp.blend,0)
  fp.toggle();assert.equal(fp.mode,'first')
  const mid=run(fp,FP_TRANSITION/2,{})
  assert(mid>0&&mid<1,'half way through the step: '+mid)
  assert.equal(run(fp,FP_TRANSITION,{}),1)
  assert.equal(fp.blend,1)
  fp.toggle()
  assert(run(fp,FP_TRANSITION/2,{})<1)
  assert.equal(run(fp,FP_TRANSITION,{}),0)
  assert.equal(fp.state.bobY,0);assert.equal(fp.state.roll,0)
  // A kept first person starts there, with no step to watch.
  const kept=createFirstPerson({view:'first'})
  assert.equal(kept.blend,1);assert.equal(kept.active,true)
  kept.setView('third',{instant:true});assert.equal(kept.blend,0)
  assert.equal(kept.setView('sideways'),'third')
})

test('head bob follows the stride on foot, stays small, and can be turned off',()=>{
  const settings={view:'first',fpBob:true}
  const fp=createFirstPerson(settings)
  let low=0,side=0
  for(let t=0;t<3;t+=tick){
    fp.update(tick,{speed:8,planar:8,mode:'ground',grounded:true})
    low=Math.min(low,fp.state.bobY);side=Math.max(side,Math.abs(fp.state.bobSide))
  }
  assert(low<-0.015&&low>=-0.04,'bob depth '+low)
  assert(side>0.005&&side<=0.02,'sway '+side)
  // In the air there is no bob; neither with the setting off.
  run(fp,1,{speed:30,planar:30,mode:'swing',grounded:false})
  assert(Math.abs(fp.state.bobY)<0.002)
  settings.fpBob=false
  run(fp,2,{speed:8,planar:8,mode:'ground',grounded:true})
  assert(Math.abs(fp.state.bobY)<0.002)
})

test('swing roll, look-ahead and the speed kick are present and capped',()=>{
  const fp=createFirstPerson({view:'first'})
  run(fp,2,{speed:42,planar:40,vy:-18,mode:'swing',grounded:false,tension:1,
    lateral:14,forward:38,lateralAccel:26,handRest:2})
  const s=fp.state
  assert(s.roll<-0.05&&s.roll>=-0.14,'lean into the pull: '+s.roll)
  assert(s.yawAhead<-0.02&&s.yawAhead>=-0.12,'look into the arc: '+s.yawAhead)
  assert(s.pitchAhead>0.02&&s.pitchAhead<=0.1,'eyes down the fall: '+s.pitchAhead)
  assert(s.fovKick>6&&s.fovKick<=10.5,'kick '+s.fovKick)
  // A hand on the view takes the look-ahead back.
  run(fp,1.5,{speed:42,planar:40,vy:-18,mode:'swing',grounded:false,tension:1,
    lateral:14,forward:38,lateralAccel:26,handRest:0})
  assert(Math.abs(s.yawAhead)<0.01&&Math.abs(s.pitchAhead)<0.01)
  // At rest on foot: no kick, no roll worth naming.
  run(fp,2,{speed:0,planar:0,mode:'ground',grounded:true})
  assert(Math.abs(s.fovKick)<0.5&&Math.abs(s.roll)<0.01)
  // A wall-run leans away from the wall, capped.
  run(fp,2,{speed:12,planar:12,mode:'air',move:'wallrun',grounded:false,wallSide:1})
  assert(s.roll>0.05&&s.roll<=0.14)
})

test('a landing and a catch dip the eye, then it recovers',()=>{
  const fp=createFirstPerson({view:'first'})
  run(fp,.5,{speed:20,planar:18,vy:-16,mode:'air',grounded:false})
  fp.update(tick,{speed:6,planar:6,mode:'land',grounded:true,impact:22})
  assert(fp.state.dip<-0.05&&fp.state.dip>=-0.1,'landing dip '+fp.state.dip)
  run(fp,1.5,{speed:6,planar:6,mode:'ground',grounded:true})
  assert(Math.abs(fp.state.dip)<0.01,'recovered')
  run(fp,.5,{speed:30,planar:28,mode:'air',grounded:false})
  fp.update(tick,{speed:34,planar:32,mode:'swing',grounded:false,catchSpeed:55,tension:1,load:1})
  assert(fp.state.dip<-0.02,'catch dip '+fp.state.dip)
})

test('the eye trusts the rig within a band and no further',()=>{
  const out={},base={x:10,y:50,z:-4}
  eyeAt(out,base,{x:10.1,y:51.7,z:-3.8})
  assert.deepEqual([out.x,out.z],[10.1,-3.8])
  assert(Math.abs(out.y-51.7)<1e-9)
  // A flip puts the rig's head metres away and under the body: clamped.
  eyeAt(out,base,{x:14,y:48,z:2})
  assert(Math.hypot(out.x-10,out.z+4)<=0.5+1e-9)
  assert(out.y>=50+1.62-0.72)
  eyeAt(out,base,null)
  assert.equal(out.y,51.62)
  eyeAt(out,base,{x:NaN,y:0,z:0})
  assert.equal(out.y,51.62)
})

test('the near plane clips the whole torso looking down, and only then',()=>{
  // Level or looking up, ahead or over a shoulder: the close plane, so
  // walls, arms and the web keep their detail.
  for(const pitch of [-1.35,0,.2]) for(const turn of [0,Math.PI/2,Math.PI])
    assert.equal(fpNear(pitch,turn),FP_NEAR)
  // Steeply down at the feet: past the waist's hollow inside (~.8 m
  // under the eye), short of the thighs and feet below it.
  assert(fpNear(1.45,0)>.8&&fpNear(1.45,0)<.95,'down ahead: '+fpNear(1.45,0))
  // Turned from the body's facing it reaches further, and sooner: at a
  // moderate tip over a shoulder the shell's inside is already deep.
  assert(fpNear(1.45,Math.PI)>fpNear(1.45,0))
  assert(fpNear(.8,Math.PI)>.85,'down over a shoulder: '+fpNear(.8,Math.PI))
  assert(fpNear(.8,0)<fpNear(.8,Math.PI))
  // A crouch brings the waist nearer the eye, so less leg is clipped.
  assert(fpNear(1.45,0,1.1)<fpNear(1.45,0,1.62))
  assert(fpNear(1.45,0,.6)>=.5)
  // Smooth in both angles: no pop as the head tips or turns.
  for(let pitch=.2;pitch<1.45;pitch+=.05)
    assert(Math.abs(fpNear(pitch+.05,1)-fpNear(pitch,1))<.06)
  for(let turn=0;turn<Math.PI;turn+=.1)
    assert(Math.abs(fpNear(1,turn+.1)-fpNear(1,turn))<.06)
})

test('first-person settings are kept, clamped and cycled',()=>{
  const store={v:{},getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.view,'third');assert.equal(s.fpFov,75)
  assert.equal(s.fpSensitivity,1);assert.equal(s.fpBob,true)
  s.toggleView();s.set('fpFov',140);s.set('fpSensitivity',9);s.toggleFpBob()
  const again=createExpansionSettings(store)
  assert.equal(again.view,'first');assert.equal(again.firstPerson,true)
  assert.equal(again.fpFov,100);assert.equal(again.fpSensitivity,2)
  assert.equal(again.fpBob,false)
  again.set('fpFov',12);assert.equal(again.fpFov,60)
  again.cycle('view');assert.equal(again.view,'third')
  assert.equal(fpFovOf('wide'),75);assert.equal(fpSensitivityOf(null),1)
  assert.equal(fpSensitivityOf(1.234),1.25)
})

// The lens with a body: open sky, a rig whose eyes sit in the head.
function rig(settings){
  const camera=new PerspectiveCamera(50,16/9,.097,4000)
  const position=new Vector3(0,100,0),velocity=new Vector3(0,0,-30)
  const action={mode:'swing',age:0,velocity,hand:1,anchor:new Vector3(0,130,-40),wall:null,
    support:null,grade:null,sample:null,impact:0,tension:.8,dive:false,clearance:100,drop:0,
    releaseRise:0,catchAge:1,catchSpeed:0,ascent:null,hoist:null,move:null}
  const motor={position,velocity,action,yaw:Math.PI,cast:(a,b)=>a.distanceTo(b)}
  const ctx={viewSettings:settings,actor:{eyes:new Vector3(0,101.66,.12)}}
  const lens=createLens(camera,motor,ctx)
  lens.reset({yaw:0,pitch:.1,zoom:5.24})
  return {camera,position,velocity,action,lens,ctx}
}
const step=(r,seconds,input={})=>{
  for(let t=0;t<seconds;t+=tick){
    r.position.addScaledVector(r.velocity,tick)
    r.ctx.actor.eyes.set(r.position.x,r.position.y+1.66,r.position.z+.12)
    r.lens.look({locked:true})
    r.lens.update(tick,input,r.position)
  }
}

test('the lens steps into the head and back, near plane and field with it',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  step(r,1)
  assert.equal(r.lens.view,'third')
  assert(r.camera.position.distanceTo(r.position)>3,'the boom is out')
  assert(Math.abs(r.camera.near-.097)<1e-9)
  const boomFov=r.camera.fov
  r.lens.toggleView()
  assert.equal(settings.view,'first','the choice is kept')
  step(r,FP_TRANSITION/2)
  const mid=r.camera.position.distanceTo(r.position)
  assert(mid>0.5&&mid<4,'mid-step the eye is between boom and head: '+mid)
  step(r,1)
  assert.equal(r.lens.viewBlend,1)
  assert(r.camera.position.distanceTo(r.lens.eye)<1e-6)
  assert(Math.abs(r.camera.position.y-(r.position.y+1.66))<0.05,'at eye height')
  assert(Math.abs(r.camera.near-.24)<1e-9,'the head is clipped by the near plane')
  assert(r.camera.fov>boomFov+15,'first person is wider: '+r.camera.fov+' vs '+boomFov)
  assert.equal(r.ctx.firstPerson.mode,'first','other code can read the state')
  // The wheel narrows first person's lens instead of moving the boom.
  r.lens.look({zoom:-1})
  assert.equal(settings.fpFov,69)
  step(r,1)
  assert(r.camera.fov<82)
  r.lens.toggleView()
  step(r,1.2)
  assert.equal(r.lens.viewBlend,0)
  assert(Math.abs(r.camera.near-.097)<1e-9)
  assert(r.camera.position.distanceTo(r.position)>3,'the boom is back out')
})

test('first person looks further, at its own sensitivity, and the aim is the player\'s',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  settings.set('fpSensitivity',2)
  const r=rig(settings)
  r.lens.setView('first',{instant:true})
  step(r,.5)
  const yaw=r.lens.yaw
  r.lens.look({dx:.1,dy:0,locked:true})
  assert(Math.abs(r.lens.yaw-yaw-.2)<1e-9,'sensitivity doubles the look')
  r.lens.look({dy:9,locked:true})
  assert(Math.abs(r.lens.pitch-1.45)<1e-9,'down at the feet')
  r.lens.look({dy:-9,locked:true})
  assert(Math.abs(r.lens.pitch+1.35)<1e-9,'up at the anchor')
  // No assist turns the view in first person, even asked to.
  r.lens.assist=true
  r.lens.look({dy:1.35,locked:false})
  const held=r.lens.yaw
  for(let t=0;t<2;t+=tick){r.lens.look({locked:false});r.lens.update(tick,{},r.position)}
  assert.equal(r.lens.yaw,held)
  // Back on the boom the pitch is the boom's again.
  r.lens.look({dy:9,locked:true});r.lens.setView('third')
  assert(r.lens.pitch<=1.275)
})

test('the lens reaches the near plane out looking down, further over a shoulder',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  r.lens.setView('first',{instant:true})
  step(r,.5)
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9,'level ahead: the close plane')
  // Down at the feet, body facing the view (the rig's motor.yaw is PI):
  // the torso shell is clipped whole, not sliced open.
  r.lens.look({dy:1.35,locked:true})
  step(r,.5)
  assert(r.camera.near>.8,'down ahead: '+r.camera.near)
  // The same moderate tip turned over a shoulder reaches further.
  r.lens.look({dy:-.65,locked:true})
  step(r,.5)
  const ahead=r.camera.near
  r.lens.look({dx:Math.PI,locked:true})
  step(r,.5)
  assert(r.camera.near>ahead+.2,'over a shoulder: '+ahead+' -> '+r.camera.near)
  // Level again, the close plane returns.
  r.lens.look({dy:-.8,locked:true})
  step(r,.5)
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9)
})

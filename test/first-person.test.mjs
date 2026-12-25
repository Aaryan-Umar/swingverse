// First person: the mode and its blend, the capped motions, the eye,
// the kept settings, and the lens putting the camera in the head.
import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createFirstPerson,eyeAt,fpFovOf,fpSensitivityOf,fpNear,fpBodyVisible,FP_NEAR,FP_TRANSITION} from '../src/game/first-person.js'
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
  assert(low<-0.015&&low>=-0.05,'bob depth '+low)
  assert(side>0.005&&side<=0.025,'sway '+side)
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
  assert(s.roll<-0.05&&s.roll>=-0.24,'lean into the pull: '+s.roll)
  assert(s.yawAhead<-0.02&&s.yawAhead>=-0.16,'look into the arc: '+s.yawAhead)
  assert(s.pitchAhead>0.02&&s.pitchAhead<=0.14,'eyes down the fall: '+s.pitchAhead)
  assert(s.fovKick>6&&s.fovKick<=16,'kick '+s.fovKick)
  assert(s.momentum>.8,'swing momentum: '+s.momentum)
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

test('the near plane stays close; the body clip hides the shell',()=>{
  // Level, up, down, over a shoulder: always close, so walls, webs
  // and hands keep their detail -- the torso is hidden by the
  // shader body clip below, not by slicing it with the near plane.
  for(const pitch of [-1.45,0,.7,1.52]) for(const turn of [0,Math.PI/2,Math.PI])
    assert(fpNear(pitch,turn)>=FP_NEAR&&fpNear(pitch,turn)<=FP_NEAR+.05)
  assert(fpNear(1.52,0)>fpNear(0,0))
  for(let pitch=-1.4;pitch<1.5;pitch+=.05)
    assert(Math.abs(fpNear(pitch+.05,1)-fpNear(pitch,1))<.02)
})

test('first person never draws the real body; viewmodel targets are clamped',async()=>{
  for(const kind of [6,7,8,9,13,15,20,22,35,36,37,38,39,40,41,42,43,44])
    assert.equal(fpBodyVisible(kind,{x:470,y:1080,z:0},2),false,'kind '+kind)
  const {viewmodelPose}=await import('../src/player/viewmodel.js')
  for(const sample of [{mode:'ground',planar:12},{mode:'swing',hand:1},{mode:'swing',hand:-1},
    {mode:'air'},{mode:'swim'},{wall:true},{combat:true},{mode:'ground',pitch:1.4,grounded:true}]){
    const pose=viewmodelPose({time:1.3,...sample})
    for(const a of [pose.L,pose.R]){
      assert(Math.abs(a.x)<=.45&&a.y>=-.48&&a.y<=.38&&a.z<=-.38&&a.z>=-.78,JSON.stringify(a))
    }
  }
  assert.equal(viewmodelPose({pitch:1.4,grounded:true}).feet,1)
  assert.equal(viewmodelPose({pitch:0,grounded:true}).feet,0)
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
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9,'close near plane; body clipped in shader')
  assert(r.camera.fov>boomFov+15,'first person is wider: '+r.camera.fov+' vs '+boomFov)
  assert.equal(r.ctx.firstPerson.mode,'first','other code can read the state')
  // No zoom in first person: the wheel changes neither the kept
  // field of view nor the boom underneath.
  const fovBefore=r.camera.fov
  r.lens.look({zoom:-1});r.lens.look({zoom:2})
  assert.equal(settings.fpFov,75)
  step(r,1)
  assert(Math.abs(r.camera.fov-fovBefore)<3,'fov unmoved by wheel: '+r.camera.fov)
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
  assert(Math.abs(r.lens.pitch-1.52)<1e-9,'down at the feet')
  r.lens.look({dy:-9,locked:true})
  assert(Math.abs(r.lens.pitch+1.45)<1e-9,'up at the anchor')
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

test('the lens keeps a close near plane looking down and over a shoulder',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  const seen=[]
  r.ctx.actor.setFirstPersonBody=on=>seen.push(on)
  r.lens.setView('first',{instant:true})
  step(r,.5)
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9,'level ahead')
  assert(seen.at(-1)>=1,'body clip on in first person: '+seen.at(-1))
  r.lens.look({dy:1.52,locked:true});step(r,.5)
  assert(r.camera.near<=FP_NEAR+.05,'down at the feet, still close: '+r.camera.near)
  r.lens.look({dx:Math.PI,locked:true});step(r,.5)
  assert(r.camera.near<=FP_NEAR+.05,'over a shoulder, still close')
  r.lens.setView('third');step(r,1.2)
  assert.equal(seen.at(-1),0,'body clip off back on the boom')
  assert(Math.abs(r.camera.near-.097)<1e-9)
})

test('a saved first person is held third person until released at handoff',()=>{
  // Saved first person, as a returning player loads with it.
  const store={v:{'swing-expansion':JSON.stringify({view:'first'})},
    getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const settings=createExpansionSettings(store)
  assert.equal(settings.view,'first')
  const r=rig(settings)
  const body=[],viewmodel=[]
  r.ctx.actor.setFirstPersonBody=on=>body.push(on)
  r.ctx.actor.updateViewmodel=(camera,sample,blend)=>viewmodel.push(blend)
  // As loaded: reset has put the camera in the eyes, no step yet.
  r.lens.update(0,{},r.position)
  assert.equal(r.lens.view,'first');assert.equal(r.lens.viewBlend,1)
  assert.equal(body.at(-1),1,'real body hidden in saved first person')
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9)
  const fpFov=r.camera.fov
  // The Eyes Open hold: effective third person at once -- body
  // drawn, viewmodel gone, boom camera, third-person field and
  // near plane -- while the saved choice stays first, untouched.
  assert.equal(r.lens.holdThirdPerson(),'first','the saved view is what waits')
  assert.equal(r.lens.view,'third');assert.equal(r.lens.firstPerson,false)
  assert.equal(r.lens.chosenView,'first','menus show the waiting choice')
  assert.equal(r.lens.viewBlend,0)
  assert.equal(settings.view,'first','saved choice not overwritten')
  assert.equal(JSON.parse(store.v['swing-expansion']).view,'first','nor in storage')
  assert.equal(body.at(-1),0,'real body visible for the animation')
  assert.equal(viewmodel.at(-1),0,'no first-person viewmodel')
  assert(r.camera.position.distanceTo(r.position)>3,'the boom is the arc target')
  assert(Math.abs(r.camera.near-.097)<1e-9,'third-person near plane')
  assert(r.camera.fov<fpFov-10,'third-person field for the lens alignment: '+r.camera.fov)
  // Exactly as a saved-third-person load frames it.
  const tp=rig(createExpansionSettings({v:{},getItem(){return null},setItem(){}}))
  assert(Math.abs(r.camera.fov-tp.camera.fov)<1e-9,'same field as third person')
  assert(r.camera.position.distanceTo(tp.camera.position)<1e-6,'same boom as third person')
  // Holding again keeps the waiting view; stepping, a respawn and
  // a view chosen elsewhere all stay third person on screen.
  assert.equal(r.lens.holdThirdPerson(),'first')
  step(r,1)
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  assert.equal(body.at(-1),0)
  r.lens.reset({yaw:0,pitch:.1,zoom:5.24})
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  assert.equal(settings.view,'first')
  // Toggling during the animation flips only the waiting view.
  assert.equal(r.lens.toggleView(),'third');assert.equal(settings.view,'third')
  assert.equal(r.lens.chosenView,'third')
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  assert.equal(r.lens.toggleView(),'first');assert.equal(settings.view,'first')
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  assert.equal(body.at(-1),0,'still the real body')
  // Release is the handoff: first person engages from the boom
  // with the usual blend, not before and not as a cut.
  assert.equal(r.lens.releaseHeldView(),'first')
  assert.equal(r.lens.view,'first');assert.equal(r.lens.viewBlend,0,'starts on the boom')
  assert(r.camera.position.distanceTo(r.position)>3,'completion frame is third person')
  step(r,FP_TRANSITION/2)
  assert(r.lens.viewBlend>0&&r.lens.viewBlend<1,'blending in as play begins')
  step(r,1)
  assert.equal(r.lens.viewBlend,1)
  assert(r.camera.position.distanceTo(r.lens.eye)<1e-6,'in the eyes')
  assert.equal(body.at(-1),1,'real body hidden again')
  assert(Math.abs(r.camera.near-FP_NEAR)<1e-9)
  assert.equal(settings.view,'first')
  // Releasing with nothing held changes nothing.
  assert.equal(r.lens.releaseHeldView(),'first');assert.equal(r.lens.viewBlend,1)
})

test('holding a saved third person releases back to third person',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  assert.equal(r.lens.holdThirdPerson(),'third')
  step(r,.5)
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  // A first person chosen elsewhere during the hold waits too.
  settings.set('view','first');step(r,.5)
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  settings.set('view','third');step(r,.5)
  assert.equal(r.lens.releaseHeldView(),'third')
  step(r,1)
  assert.equal(r.lens.view,'third');assert.equal(r.lens.viewBlend,0)
  assert(r.camera.position.distanceTo(r.position)>3,'still on the boom')
})

test('the camera goes round with a flip, rocks under reduced shake, rests when off',async()=>{
  const {turnAngle}=await import('../src/game/first-person.js')
  assert(Math.abs(turnAngle(Math.PI,1))>3.1,'half way over is upside down')
  assert(Math.abs(turnAngle(2*Math.PI,1))<1e-9,'a whole flip lands level')
  assert.equal(turnAngle(1.2,0),0)
  assert(Math.abs(turnAngle(Math.PI,.35))<1e-9,'reduced: level at the top, no snap')
  assert(Math.abs(turnAngle(Math.PI/2,.35))<.5,'reduced: a rock, not a flip')
  // Through the state: a front flip pitches the view down and under.
  const fp=createFirstPerson({view:'first'})
  let deepest=0
  for(let i=0;i<=60;i++){
    const u=i/60
    fp.update(tick,{speed:30,mode:'air',grounded:false,
      turn:{pitch:u*2*Math.PI,roll:0,yaw:0,amount:Math.sin(Math.PI*u)**.5,kind:'front'}})
    deepest=Math.max(deepest,Math.abs(fp.state.turnPitch))
  }
  assert(deepest>2.8,'the view went over: '+deepest)
  fp.update(tick,{speed:30,mode:'air',grounded:false,turn:null})
  assert(Math.abs(fp.state.turnPitch)<.01,'and settled level')
  // Barrel and twist ride their own axes.
  run(fp,.1,{speed:30,mode:'air',grounded:false,turn:{pitch:0,roll:Math.PI/2,yaw:0,amount:1,kind:'barrel'}})
  assert(fp.state.turnRoll>1.2,'barrel roll: '+fp.state.turnRoll)
  run(fp,.1,{speed:30,mode:'air',grounded:false,turn:{pitch:0,roll:0,yaw:-Math.PI/2,amount:1,kind:'twist'}})
  assert(fp.state.turnYaw<-1.2,'twist yaw: '+fp.state.turnYaw)
  // The switch off: horizon still through the same flip.
  const off=createFirstPerson({view:'first',fpCameraFlip:false})
  run(off,1,{speed:30,mode:'air',grounded:false})
  for(let i=0;i<=60;i++)off.update(tick,{speed:30,mode:'air',grounded:false,
    turn:{pitch:i/60*2*Math.PI,amount:1,kind:'front'}})
  assert(Math.abs(off.state.turnPitch)<.02,'flip switch off: '+off.state.turnPitch)
})

test('combat shoulders the camera with the strike envelope',()=>{
  const fp=createFirstPerson({view:'first'})
  const strike={name:'hook',side:1,wind:0,strike:1,twist:1.05,lean:.3,dip:.11}
  run(fp,.5,{speed:6,mode:'ground',grounded:true,combat:strike})
  assert(fp.state.turnYaw>.08,'shoulders turn into the hook: '+fp.state.turnYaw)
  assert(fp.state.turnPitch>.03,'drive forward: '+fp.state.turnPitch)
  assert(fp.state.dip<-.03,'hips dip: '+fp.state.dip)
  const fullYaw=fp.state.turnYaw
  const wind={name:'hook',side:1,wind:1,strike:0,twist:-.58,lean:-.12,dip:.11}
  run(fp,.5,{speed:6,mode:'ground',grounded:true,combat:wind})
  assert(fp.state.turnYaw<-.03,'coil back in the windup: '+fp.state.turnYaw)
  // Reduced shake keeps two fifths, not none and not all.
  const calm=createFirstPerson({view:'first',reducedShake:true})
  run(calm,.5,{speed:6,mode:'ground',grounded:true,combat:strike})
  assert(calm.state.turnYaw>0&&calm.state.turnYaw<fullYaw)
  assert(Math.abs(calm.state.turnYaw-.4*.1155)<.02,'calm yaw '+calm.state.turnYaw)
  // No combat, no shoulder.
  run(fp,.5,{speed:6,mode:'ground',grounded:true})
  assert(Math.abs(fp.state.turnYaw)<.01&&Math.abs(fp.state.dip)<.01)
})

test('motion blur asks at speed, on a turn and on a strike; settings govern it',async()=>{
  const {blurAmount}=await import('../src/game/first-person.js')
  assert(blurAmount({speed:45,aerial:true,swinging:true},{})>.7)
  assert(blurAmount({speed:5,aerial:false},{})<.05,'a stroll does not smear')
  assert(blurAmount({speed:5,turnRate:8},{})>.6,'a flip smears at any speed')
  assert(blurAmount({speed:5,strike:1},{})>.5,'a strike smears')
  assert.equal(blurAmount({speed:60,aerial:true},{fpMotionBlur:false}),0)
  const full=blurAmount({speed:45,aerial:true},{}),
    calm=blurAmount({speed:45,aerial:true},{reducedShake:true})
  assert(Math.abs(calm-full*.35)<1e-9,'reduced shake keeps a third')
  // Through the state, and never in third person.
  const fp=createFirstPerson({view:'first'})
  run(fp,1,{speed:44,planar:42,mode:'swing',grounded:false,tension:1})
  assert(fp.state.blur>.6,'swing blur '+fp.state.blur)
  fp.toggle();run(fp,1,{speed:44,planar:42,mode:'swing',grounded:false})
  assert.equal(fp.state.blur,0)
  const off=createFirstPerson({view:'first',fpMotionBlur:false})
  run(off,1,{speed:44,mode:'swing',grounded:false})
  assert.equal(off.state.blur,0)
})

test('blur and flip settings are kept and seeded by reduced motion',()=>{
  const store={v:{},getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.fpMotionBlur,true);assert.equal(s.fpCameraFlip,true)
  s.toggleFpMotionBlur();s.toggleFpCameraFlip()
  const again=createExpansionSettings(store)
  assert.equal(again.fpMotionBlur,false);assert.equal(again.fpCameraFlip,false)
})

test('the web hand reaches for the anchor; combat and flips pose the hands',async()=>{
  const {viewmodelPose,createViewmodel}=await import('../src/player/viewmodel.js')
  // Anchor up-left, right hand on the line: it goes up-left, curled.
  const swing=viewmodelPose({mode:'swing',hand:1,speed:40,tension:.9,
    anchorDir:{x:-.4,y:.8,z:-.45}})
  assert(swing.R.y>.3&&swing.R.x<-.15,'web hand at the line: '+JSON.stringify(swing.R))
  assert.equal(swing.R.grip,1)
  assert(swing.L.y<-.15&&swing.L.grip<.5,'free hand trails open')
  const swingL=viewmodelPose({mode:'swing',hand:-1,speed:40,
    anchorDir:{x:.5,y:.7,z:-.5}})
  assert(swingL.L.y>.3&&swingL.L.x>.15,'left web hand mirrors')
  // A punch coils back, then drives to centre frame as a fist;
  // the guard hand stays up.
  const wind=viewmodelPose({combat:{name:'jab',side:1,wind:1,strike:0}})
  const hit=viewmodelPose({combat:{name:'jab',side:1,wind:0,strike:1}})
  assert(hit.R.z<wind.R.z-.25&&Math.abs(hit.R.x)<Math.abs(wind.R.x),'strike extends to centre')
  assert.equal(hit.R.grip,1);assert(hit.L.y>-.25&&hit.L.grip>.7,'guard up')
  // Web pose: both hands forward, fingers spread.
  const web=viewmodelPose({combat:{name:'webShot',side:1,wind:0,strike:1}})
  assert(web.L.grip===0&&web.R.grip===0&&web.R.z<-.7)
  // Kicks put a boot in frame; flips tuck; barrels spread.
  assert.equal(viewmodelPose({combat:{name:'roundhouse',side:1,strike:1}}).footR,1)
  const tuck=viewmodelPose({mode:'air',turn:{kind:'front',amount:1}})
  assert(Math.abs(tuck.L.x)<.25&&tuck.feet===1&&tuck.L.grip>.7)
  assert(Math.abs(viewmodelPose({mode:'air',turn:{kind:'barrel',amount:1}}).R.x)>.4)
  // Every pose stays in the clamped box.
  for(const sample of [{mode:'swing',hand:1,anchorDir:{x:1,y:1,z:0}},
      {combat:{name:'finisher',side:-1,wind:1,strike:1}},
      {combat:{name:'counter',side:1,wind:0,strike:1}},
      {mode:'air',turn:{kind:'twist',amount:1}}]){
    const pose=viewmodelPose(sample)
    for(const a of [pose.L,pose.R])
      assert(Math.abs(a.x)<=.45&&a.y>=-.48&&a.y<=.38&&a.z<=-.38&&a.z>=-.8,JSON.stringify(a))
  }
  // Damped, not snapped: one tick toward a strike moves part way.
  const {Scene,PerspectiveCamera:Cam}=await import('three')
  const scene=new Scene(),cam=new Cam(75,16/9,.08,100);scene.add(cam)
  const vm=createViewmodel()
  vm.update(cam,{dt:tick,mode:'ground',planar:0},1)
  const before=vm.hands[1].z
  vm.update(cam,{dt:tick,combat:{name:'jab',side:1,wind:0,strike:1}},1)
  const mid=vm.hands[1].z
  assert(mid<before&&mid>-.8,'hand travels: '+before+' -> '+mid)
  for(let i=0;i<30;i++)vm.update(cam,{dt:tick,combat:{name:'jab',side:1,wind:0,strike:1}},1)
  assert(vm.hands[1].z<-.75,'and arrives: '+vm.hands[1].z)
})

test('the lens flips and shoulders with the body, and aims the web hand',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  const samples=[]
  r.ctx.actor.bodyTurn={pitch:0,roll:0,yaw:0,amount:0,kind:null}
  r.ctx.actor.updateViewmodel=(camera,sample,blend)=>samples.push(sample)
  r.lens.setView('first',{instant:true})
  step(r,.5)
  const level=r.camera.rotation.x
  // Half a front flip: the view is upside down (rotation.x past -90°).
  r.ctx.actor.bodyTurn={pitch:Math.PI,roll:0,yaw:0,amount:1,kind:'front'}
  step(r,.2)
  assert(r.camera.rotation.x<level-2.6,'over the top: '+r.camera.rotation.x+' vs '+level)
  r.ctx.actor.bodyTurn={pitch:2*Math.PI,roll:0,yaw:0,amount:0,kind:null}
  step(r,.2)
  assert(Math.abs(r.camera.rotation.x-level)<.35,'lands level again')
  // Combat pose on the action shoulders the lens.
  r.action.combat={name:'hook',side:1,wind:0,strike:1,twist:1.05,lean:.3,dip:.11}
  const yawBefore=r.camera.rotation.y
  step(r,.3)
  assert(Math.abs(r.camera.rotation.y-yawBefore)>.05,'combat yaw in the lens')
  r.action.combat=null
  // The viewmodel is told where the anchor is, in camera space.
  const last=samples.at(-1)
  assert(last.anchorDir&&last.anchorDir.y>0,'anchor above the eye: '+JSON.stringify(last.anchorDir))
  assert(last.turn&&'combat' in last&&last.dt>0)
})

test('quality levels gate the blur taps; the guide offers both switches',async()=>{
  const {levels}=await import('../src/quality.js')
  assert(levels[0].motionBlur>=5)
  assert.equal(levels.at(-1).motionBlur,0,'bare never pays for blur')
  for(let i=1;i<levels.length;i++)
    assert(levels[i].motionBlur<=levels[i-1].motionBlur,'taps only shed')
  const {camera}=await import('../src/game/input/guide.js')
  const html=camera({view:'first',fpFov:75,fpSensitivity:1,fpBob:true,
    fpMotionBlur:false,fpCameraFlip:true})
  assert.match(html,/data-act="fpMotionBlur" aria-pressed="false"[^>]*>Off</)
  assert.match(html,/data-act="fpCameraFlip" aria-pressed="true"[^>]*>On</)
})

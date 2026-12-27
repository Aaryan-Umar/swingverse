// First person: the mode and its blend, the capped motions, the eye,
// the kept settings, and the lens putting the camera in the head.
import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createFirstPerson,eyeAt,fpFovOf,fpSensitivityOf,fpNear,fpBodyVisible,coupleFpYaw,FP_HEAD_YAW,FP_NEAR,FP_TRANSITION} from '../src/game/first-person.js'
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

test('the eye is locked to the rig eyes exactly, flip included',()=>{
  const out={},base={x:10,y:50,z:-4}
  eyeAt(out,base,{x:10.1,y:51.7,z:-3.8})
  assert.deepEqual([out.x,out.y,out.z],[10.1,51.7,-3.8])
  // A flip puts the rig's head metres away and under the body:
  // the eye goes with it, never clamped back toward head height
  // (that clamp left the model drifting in front of the camera).
  eyeAt(out,base,{x:14,y:48,z:2})
  assert.deepEqual([out.x,out.y,out.z],[14,48,2])
  eyeAt(out,base,null)
  assert.equal(out.y,51.62)
  eyeAt(out,base,{x:NaN,y:0,z:0})
  assert.equal(out.y,51.62)
})

test('the near plane stays close; the head clip hides only the head',()=>{
  // Level, up, down, over a shoulder: always close, so walls, webs
  // and the real hands/chest keep their detail -- only the head
  // is hidden, by the shader clip below.
  for(const pitch of [-1.45,0,.7,1.52]) for(const turn of [0,Math.PI/2,Math.PI])
    assert(fpNear(pitch,turn)>=FP_NEAR&&fpNear(pitch,turn)<=FP_NEAR+.025)
  assert(fpNear(1.52,0)<fpNear(0,0),'closest down at the chest')
  for(let pitch=-1.4;pitch<1.5;pitch+=.05)
    assert(Math.abs(fpNear(pitch+.05,1)-fpNear(pitch,1))<.02)
})

test('first person draws the real body minus the head',()=>{
  // Head kinds hidden: coil, face, hood, masks, baked/shell mask.
  for(const kind of [4,6,10,15,16,17,18,34,40,41])
    assert.equal(fpBodyVisible(kind,{x:0,y:1620,z:0}),false,'head kind '+kind)
  // Everything else shows: hand, denim, jacket, suit, glove, leg,
  // emblems, baked and shell torso/arm/leg/glove/boot.
  for(const kind of [7,8,9,13,20,22,23,27,29,30,31,32,33,35,36,37,38,39,42,43,44])
    assert.equal(fpBodyVisible(kind,{x:180,y:1200,z:0}),true,'body kind '+kind)
  // Bound above the jaw line goes with the head, whatever the kind;
  // shoulders (1438mm) and neck seal stay.
  assert.equal(fpBodyVisible(35,{x:0,y:1600,z:0}),false)
  assert.equal(fpBodyVisible(35,{x:178,y:1438,z:0}),true)
  assert.equal(fpBodyVisible(13,{x:0,y:1490,z:0}),true)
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
  assert(r.camera.near>=FP_NEAR&&r.camera.near<=FP_NEAR+.025,'close near plane; head clipped in shader: '+r.camera.near)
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
  assert(Math.abs(r.lens.pitch-1.38)<1e-9,'down at the feet')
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
  assert(r.camera.near>=FP_NEAR&&r.camera.near<=FP_NEAR+.025,'level ahead: '+r.camera.near)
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
  const body=[]
  r.ctx.actor.setFirstPersonBody=on=>body.push(on)
  // As loaded: reset has put the camera in the eyes, no step yet.
  r.lens.update(0,{},r.position)
  assert.equal(r.lens.view,'first');assert.equal(r.lens.viewBlend,1)
  assert.equal(body.at(-1),1,'head hidden, real body drawn in saved first person')
  assert(r.camera.near>=FP_NEAR&&r.camera.near<=FP_NEAR+.025)
  const fpFov=r.camera.fov
  // The Eyes Open hold: effective third person at once -- whole
  // body drawn, boom camera, third-person field and
  // near plane -- while the saved choice stays first, untouched.
  assert.equal(r.lens.holdThirdPerson(),'first','the saved view is what waits')
  assert.equal(r.lens.view,'third');assert.equal(r.lens.firstPerson,false)
  assert.equal(r.lens.chosenView,'first','menus show the waiting choice')
  assert.equal(r.lens.viewBlend,0)
  assert.equal(settings.view,'first','saved choice not overwritten')
  assert.equal(JSON.parse(store.v['swing-expansion']).view,'first','nor in storage')
  assert.equal(body.at(-1),0,'real body visible for the animation')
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
  assert.equal(body.at(-1),1,'head hidden again in first person')
  assert(r.camera.near>=FP_NEAR&&r.camera.near<=FP_NEAR+.025)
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
  // With the OS asking for reduced motion, a first run seeds every
  // comfort switch: reduced shake on, bob, blur and flips off.
  const kept=globalThis.matchMedia
  globalThis.matchMedia=()=>({matches:true})
  try {
    const fresh=createExpansionSettings({getItem:()=>null,setItem(){}})
    assert.equal(fresh.reducedShake,true);assert.equal(fresh.fpBob,false)
    assert.equal(fresh.fpMotionBlur,false);assert.equal(fresh.fpCameraFlip,false)
    // A save from before those switches existed is seeded too, and
    // what it does hold is kept.
    const old={v:{'swing-expansion':JSON.stringify({health:false})},
      getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
    const migrated=createExpansionSettings(old)
    assert.equal(migrated.health,false)
    assert.equal(migrated.reducedShake,true);assert.equal(migrated.fpBob,false)
    assert.equal(migrated.fpMotionBlur,false);assert.equal(migrated.fpCameraFlip,false)
    // But a choice the player saved is theirs: the OS never overrides it,
    // including turning a seeded switch back off.
    migrated.set('reducedShake',false);migrated.set('fpBob',true)
    const chosen=createExpansionSettings(old)
    assert.equal(chosen.reducedShake,false);assert.equal(chosen.fpBob,true)
    assert.equal(chosen.fpMotionBlur,false);assert.equal(chosen.fpCameraFlip,false)
  } finally {
    if (kept === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia=kept
  }
})

test('the lens flips and shoulders with the body',()=>{
  const settings=createExpansionSettings({v:{},getItem(){return null},setItem(){}})
  const r=rig(settings)
  r.ctx.actor.bodyTurn={pitch:0,roll:0,yaw:0,amount:0,kind:null}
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

test('head lag trails a fast look and settles',async()=>{
  const {createFirstPerson}=await import('../src/game/first-person.js')
  const fp=createFirstPerson({view:'first'})
  // Yaw falls turning right: a fast right look leaves the head left.
  for(let i=0;i<20;i++)fp.update(1/60,{mode:'swing',speed:35,tension:.8,
    lookYawRate:-6,lookPitchRate:3})
  assert(fp.state.lagYaw>.02,'head trails right turn: '+fp.state.lagYaw)
  assert(fp.state.lagPitch<-.01,'head trails downward look')
  assert(Math.abs(fp.state.lagYaw)<=.09&&Math.abs(fp.state.lagPitch)<=.06,'lag capped')
  const peak=fp.state.lagYaw
  for(let i=0;i<90;i++)fp.update(1/60,{mode:'ground',planar:0})
  assert(Math.abs(fp.state.lagYaw)<.005,'lag settles at rest')
  const calm=createFirstPerson({view:'first',reducedShake:true})
  for(let i=0;i<20;i++)calm.update(1/60,{mode:'swing',speed:35,lookYawRate:-6})
  assert(calm.state.lagYaw<peak,'reduced shake softens lag')
})

test('expressive lenses setting persists independently of Dev mode',async()=>{
  const {createExpansionSettings}=await import('../src/expansion/settings.js')
  const store={v:{},getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.expressiveLenses,false,'default off')
  s.toggleExpressiveLenses()
  assert.equal(s.expressiveLenses,true)
  assert.equal(s.devMode,false,'independent of Dev mode')
  const again=createExpansionSettings(store)
  assert.equal(again.expressiveLenses,true,'persisted')
  again.toggleDevMode()
  assert.equal(again.expressiveLenses,true,'Dev toggle does not change lenses')
})

test('FP cam variants persist, cycle and label plainly',async()=>{
  const {createExpansionSettings,FP_CAMS}=await import('../src/expansion/settings.js')
  const store={v:{},getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.fpCam,'body','default A, the real body at the eyes')
  assert.deepEqual(FP_CAMS,['body','vr','bodycam'])
  s.cycle('fpCam');assert.equal(s.fpCam,'vr')
  assert.equal(createExpansionSettings(store).fpCam,'vr','persisted')
  s.cycle('fpCam');assert.equal(s.fpCam,'bodycam')
  s.cycle('fpCam');assert.equal(s.fpCam,'body','wraps')
  // Removed primitive-viewmodel values fall back to A.
  for(const legacy of ['viewmodel','hybrid','arms','toString'])
    {store.v['swing-expansion']=JSON.stringify({fpCam:legacy})
     assert.equal(createExpansionSettings(store).fpCam,'body',legacy)}
  const {SETTINGS,fpCamValue}=await import('../src/game/input/menu.js')
  const row=SETTINGS.find(e=>e.do==='cycleFpCam')
  assert(row&&row.name==='FP cam'&&!row.onlyDev,'findable in pause settings')
  assert.equal(row.show({fpCam:'body'}).value,'A · Body')
  assert.equal(row.show({fpCam:'vr'}).value,'B · VR wide')
  assert.equal(row.show({fpCam:'bodycam'}).value,'C · Bodycam')
  assert.equal(fpCamValue('viewmodel'),'A · Body','legacy reads as A')
  // The shader draws the real body, head kinds discarded, with
  // the close clip guards; no primitive viewmodel remains.
  const {readFileSync,existsSync}=await import('node:fs')
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  assert.match(layers,/headKind/,'head discard in shader')
  assert.match(layers,/rest\.y>1505\./,'jaw-line discard')
  assert.match(layers,/viewDepth<\.14/,'close clip guard')
  assert(!existsSync(new URL('../src/player/viewmodel.js',import.meta.url)),
    'primitive viewmodel deleted')
})

test('head/body yaw coupling: body turns on ground, look clamps in air',()=>{
  // Body faces the view when bodyYaw is view yaw + PI.
  const bodyYaw=Math.PI // facing view yaw 0
  // Inside neck range in the air: untouched. On the ground the
  // body faces the camera whole, head centred.
  const cAir=coupleFpYaw(1,bodyYaw,{grounded:false})
  assert.equal(cAir.yaw,1);assert.equal(cAir.bodyYaw,bodyYaw)
  const cGnd=coupleFpYaw(1,bodyYaw,{grounded:true})
  assert.equal(cGnd.yaw,1);assert.equal(cGnd.offset,0)
  assert(Math.abs(cGnd.bodyYaw-(1+Math.PI))<1e-9)
  // A full turn-around attempt in the air clamps at neck range:
  // the eye can never face the back of its own torso.
  const air=coupleFpYaw(Math.PI,bodyYaw,{grounded:false})
  assert(Math.abs(air.offset)<=FP_HEAD_YAW+1e-9)
  assert.equal(air.bodyYaw,bodyYaw)
  const airL=coupleFpYaw(-Math.PI,bodyYaw,{grounded:false})
  assert(Math.abs(airL.offset)<=FP_HEAD_YAW+1e-9)
  // On the ground the body turns with the camera instead, so a
  // 180 turn ends facing the new way, head at neck range.
  const gnd=coupleFpYaw(Math.PI,bodyYaw,{grounded:true})
  assert.equal(gnd.yaw,Math.PI)
  assert(Math.abs(gnd.offset)<=FP_HEAD_YAW+1e-9)
  assert(Math.abs(gnd.bodyYaw-bodyYaw)>1,'body turned with camera')
  // Jacket collar/hood ring hidden above chest; jacket body stays.
  assert.equal(fpBodyVisible(9,{x:0,y:1450,z:0}),false,'jacket collar')
  assert.equal(fpBodyVisible(9,{x:180,y:1200,z:0}),true,'jacket body')
  assert.equal(fpBodyVisible(13,{x:0,y:1450,z:0}),true,'suit chest')
})

test('lens couples FP yaw: swing look clamps, grounded body turns',()=>{
  const mk=mode=>{
    const camera=new PerspectiveCamera(75,16/9,.05,4000)
    const position=new Vector3(0,100,0),velocity=new Vector3(0,0,-30)
    const action={mode,age:0,velocity,hand:0,anchor:null,wall:null,support:null,
      grade:null,sample:null,impact:0,tension:0,dive:false,touchdown:Infinity,
      clearance:100,drop:0,releaseRise:0,catchAge:Infinity,catchSpeed:0,
      ascent:null,hoist:null}
    const motor={position,velocity,action,yaw:Math.PI,cast:(a,b)=>a.distanceTo(b),
      street:()=>-Infinity}
    const ctx={actor:{eyes:new Vector3(0,101.62,0),setFirstPersonBody(){}}}
    const lens=createLens(camera,motor,{...ctx,viewSettings:{view:'first',fpCam:'body'}})
    lens.reset({yaw:0,pitch:0,zoom:5.24})
    return {lens,motor,camera}
  }
  // Swinging: a 180 mouse turn clamps at neck range off facing.
  const swing=mk('swing')
  swing.lens.look({dx:Math.PI,locked:true})
  swing.lens.update(tick,{y:1,grip:true},swing.motor.position)
  const off=Math.atan2(Math.sin(swing.lens.yaw-(swing.motor.yaw-Math.PI)),
    Math.cos(swing.lens.yaw-(swing.motor.yaw-Math.PI)))
  assert(Math.abs(off)<=FP_HEAD_YAW+1e-6,'swing look clamped: '+off)
  // Grounded: the same turn rotates the body with the camera.
  const gnd=mk('ground')
  gnd.lens.look({dx:Math.PI,locked:true})
  assert(Math.abs(gnd.motor.yaw-Math.PI)>1,'body turned: '+gnd.motor.yaw)
  const goff=Math.atan2(Math.sin(gnd.lens.yaw-(gnd.motor.yaw-Math.PI)),
    Math.cos(gnd.lens.yaw-(gnd.motor.yaw-Math.PI)))
  assert(Math.abs(goff)<=FP_HEAD_YAW+1e-6,'grounded offset: '+goff)
})

test('flip timing eases: anticipation, peak mid-flip, settle',async()=>{
  const {flipEase}=await import('../src/player/atelier.js')
  assert.equal(flipEase(0),0);assert.equal(flipEase(1),1)
  assert(flipEase(.06)<0,'anticipation against the turn')
  const rate=u=>(flipEase(u+.01)-flipEase(u-.01))/.02
  assert(rate(.5)>1.6,'peak angular velocity mid-flip: '+rate(.5))
  assert(rate(.02)<.35,'slow start: '+rate(.02))
  assert(rate(.98)<.2,'settles out: '+rate(.98))
  // Monotonic through the turn itself after anticipation.
  let prev=flipEase(.18)
  for(let u=.2;u<=1;u+=.05){const v=flipEase(u);assert(v>=prev);prev=v}
})

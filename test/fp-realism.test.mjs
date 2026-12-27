// FP realism deferred list (2026-12-26): pure helpers and state in
// first-person.js, audio layers in sound/scene.js, lens layer in
// render/finish.*. Eased, capped, reduced-shake aware; TP untouched.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createFirstPerson,springStep,releaseEnvelope,vignetteAmount,
  breathPulse,lookDownLean,landingDip,dodgeLean,strideBob}
  from '../src/game/first-person.js'
import {createScene,creakRate,creakGain,heartbeat,ambienceDuck,surfaceAt}
  from '../src/sound/scene.js'

const tick=1/60
const run=(fp,seconds,sample)=>{for(let t=0;t<seconds;t+=tick)fp.update(tick,sample)}

test('spring overshoots and settles; critically damped does not',()=>{
  const under={x:0,v:0};let peak=0
  for(let t=0;t<1.5;t+=tick){springStep(under,1,13,.5,tick);peak=Math.max(peak,under.x)}
  assert(peak>1.05&&peak<1.35,'overshoot '+peak)
  assert(Math.abs(under.x-1)<.01,'settled '+under.x)
  const crit={x:0,v:0};peak=0
  for(let t=0;t<1.5;t+=tick){springStep(crit,1,13,1,tick);peak=Math.max(peak,crit.x)}
  assert(peak<=1.001,'no overshoot '+peak)
  assert(Math.abs(crit.x-1)<.01)
  // A long frame cannot blow it up.
  const long={x:0,v:0};springStep(long,1,13,.5,.5)
  assert(Number.isFinite(long.x+long.v)&&Math.abs(long.x)<2)
})

test('head lag trails, overshoots past centre on stop, settles',()=>{
  const fp=createFirstPerson({view:'first'})
  run(fp,.4,{speed:30,planar:28,mode:'swing',grounded:false,lookYawRate:4})
  assert(fp.state.lagYaw<-.02,'trailing a right turn: '+fp.state.lagYaw)
  let peak=0
  for(let t=0;t<1.2;t+=tick){
    fp.update(tick,{speed:30,planar:28,mode:'swing',grounded:false,lookYawRate:0})
    peak=Math.max(peak,fp.state.lagYaw)
  }
  assert(peak>.004,'overshoot past centre: '+peak)
  assert(Math.abs(fp.state.lagYaw)<.005,'settled: '+fp.state.lagYaw)
  // Reduced shake: smaller and no overshoot.
  const calm=createFirstPerson({view:'first',reducedShake:true})
  run(calm,.4,{speed:30,planar:28,mode:'swing',grounded:false,lookYawRate:4})
  assert(Math.abs(calm.state.lagYaw)<Math.abs(fp.state.lagYaw)+.02)
  peak=0
  for(let t=0;t<1.2;t+=tick){
    calm.update(tick,{speed:30,planar:28,mode:'swing',grounded:false,lookYawRate:0})
    peak=Math.max(peak,calm.state.lagYaw)
  }
  assert(peak<.002,'calm overshoot: '+peak)
})

test('release envelope: float then gravity bite, then gone',()=>{
  const f=releaseEnvelope(.18),b=releaseEnvelope(.55)
  assert(f.float>.9&&f.bite<.35,JSON.stringify(f))
  assert(b.bite>.9&&b.float<.1,JSON.stringify(b))
  assert.deepEqual(releaseEnvelope(2),{float:0,bite:0})
  assert.deepEqual(releaseEnvelope(-1),{float:0,bite:0})
  // Through the state: swing -> air floats the eye, then bites.
  const fp=createFirstPerson({view:'first'})
  run(fp,1,{speed:35,planar:33,mode:'swing',grounded:false,tension:.6})
  const dipSwing=fp.state.dip
  let floatPeak=0,biteDip=0
  for(let t=0;t<1.1;t+=tick){
    fp.update(tick,{speed:35,planar:33,vy:-4,mode:'air',grounded:false})
    floatPeak=Math.max(floatPeak,fp.state.floatAmt)
    if(t>.35)biteDip=Math.min(biteDip,fp.state.dip)
  }
  assert(floatPeak>.7,'float '+floatPeak)
  assert(biteDip<dipSwing-.01,'bite below swing dip: '+biteDip+' vs '+dipSwing)
})

test('landing knee dip rebounds; depth saturates',()=>{
  assert.equal(landingDip(2),0)
  assert(landingDip(10)>0&&landingDip(60)<=.11)
  const fp=createFirstPerson({view:'first'})
  run(fp,.5,{speed:20,planar:18,mode:'air',grounded:false})
  fp.update(tick,{speed:4,planar:4,mode:'land',grounded:true,impact:22})
  let low=0,rebound=0
  for(let t=0;t<1.2;t+=tick){
    fp.update(tick,{speed:3,planar:3,mode:'land',grounded:true})
    low=Math.min(low,fp.state.dip);rebound=Math.max(rebound,fp.state.dip)
  }
  assert(low<-.05,'dip '+low)
  assert(rebound>.004,'knee rebound past level: '+rebound)
  assert(Math.abs(fp.state.dip)<.01,'settled')
})

test('stride bob is phase-locked with footfall pulses',()=>{
  assert(strideBob(0)===0&&strideBob(Math.PI/2)<-.95)
  assert(strideBob(Math.PI)>-.01)
  const fp=createFirstPerson({view:'first'})
  let falls=0,low=0
  for(let t=0;t<3;t+=tick){
    fp.update(tick,{speed:8,planar:8,mode:'ground',grounded:true})
    falls+=fp.state.footfall;low=Math.min(low,fp.state.bobY)
  }
  assert(falls>=6&&falls<=14,'footfalls in 3s at a run: '+falls)
  assert(low<-.015&&low>=-.05,'bob depth '+low)
})

test('vignette, breath, look-down and dodge helpers are capped',()=>{
  assert.equal(vignetteAmount({speed:5,aerial:true}),0)
  const v=vignetteAmount({speed:55,aerial:true})
  assert(v>.4&&v<=.55)
  assert(vignetteAmount({speed:55,aerial:true},{reducedShake:true})<v*.6)
  assert(vignetteAmount({planar:20})<=.22)
  let peak=0;for(let t=0;t<8;t+=.01)peak=Math.max(peak,breathPulse(t,1))
  assert(peak>.9&&peak<=1)
  peak=0;for(let t=0;t<8;t+=.01)peak=Math.max(peak,breathPulse(t,0))
  assert(peak<=.36,'resting breath shallow: '+peak)
  assert.equal(lookDownLean(0),0);assert.equal(lookDownLean(1.4),1)
  assert(dodgeLean(1,1)<-.1&&dodgeLean(1,-1)>.1)
  assert(Math.abs(dodgeLean(1,1,{reducedShake:true}))<.08)
  // State publishes them blend-scaled; TP publishes nothing.
  const fp=createFirstPerson({view:'first'})
  run(fp,2,{speed:45,planar:42,mode:'swing',grounded:false,lookPitch:1.2,dodge:1,dodgeSide:1})
  assert(fp.state.vignette>.3,'vignette '+fp.state.vignette)
  assert(fp.state.lookDown>.9&&fp.state.dof===1)
  assert(fp.state.roll<-.05,'dodge roll into the evade: '+fp.state.roll)
  const tp=createFirstPerson({})
  run(tp,1,{speed:45,planar:42,mode:'swing',grounded:false})
  assert.equal(tp.state.vignette+tp.state.breath+tp.state.dof,0)
})

test('audio helpers: creak pitch, heartbeat, duck, surfaces',()=>{
  assert(creakRate(0)<creakRate(.5)&&creakRate(.5)<creakRate(1))
  assert(creakGain(0)===0&&creakGain(1)<=.09)
  assert.equal(heartbeat(1),null);assert.equal(heartbeat(.4),null)
  const low=heartbeat(.1),lower=heartbeat(.02)
  assert(low.bpm>90&&lower.bpm>low.bpm&&lower.gain>low.gain)
  assert.equal(ambienceDuck(10),1);assert(ambienceDuck(-20)<.4)
  assert(ambienceDuck(-1.5)>.32&&ambienceDuck(-1.5)<1)
  assert.equal(surfaceAt(0,-20,0),'steel')
  assert.equal(surfaceAt(-1,0,-4),'steel')
  assert.equal(surfaceAt(50,30,50),'roof')
  assert.equal(surfaceAt(50,0,50),'tar')
})

test('cue sheet: creak under tension, duck underground, heartbeat',()=>{
  const cue=createScene()
  const heard=[]
  const submit=(id,name,at,rate,loop,left,right)=>heard.push({id,name,rate,gain:left+right})
  // Swinging under load: creak present, pitched by tension.
  cue({t:10,x:0,y:30,z:0,mode:'swing',age:1,speed:35,tension:.9,hand:1,fp:1},submit)
  const creak=heard.find(h=>h.id==='creak')
  assert(creak&&creak.rate>1.2,'creak '+JSON.stringify(creak))
  heard.length=0
  cue({t:10.1,x:0,y:30,z:0,mode:'swing',age:1.1,speed:35,tension:.25,hand:1,fp:1},submit)
  const slack=heard.find(h=>h.id==='creak')
  assert(slack&&slack.rate<creak.rate,'pitch follows tension')
  // Underground: street bed ducked vs street level.
  const cityAt=y=>{const out=[];createScene()({t:5,x:0,y,z:0,mode:'ground',speed:0},
    (id,name,at,rate,loop,l,r)=>out.push({id,gain:l+r}))
    return out.find(h=>h.id==='sideA').gain}
  assert(cityAt(-20)<cityAt(0)*.6,'ducked underground')
  // Low health heartbeat thumps; full health silent.
  const beats=health=>{const out=[];const c=createScene()
    for(let t=0;t<2;t+=1/60)c({t,x:0,y:0,z:0,mode:'ground',speed:0,health,fp:1},
      (id,name)=>out.push(id))
    return out.filter(id=>id.startsWith('land2')).length}
  assert(beats(.1)>=2,'heartbeat '+beats(.1))
  assert.equal(beats(1),0)
})

test('finish pass carries the FP lens layer, gated off in TP',()=>{
  const frag=readFileSync(new URL('../src/render/finish.frag',import.meta.url),'utf8')
  const js=readFileSync(new URL('../src/render/finish.js',import.meta.url),'utf8')
  assert(frag.includes('uniform vec4 fpLens'))
  assert(frag.includes('fpLens.w')&&frag.includes('fpLens.z'))
  assert(js.includes('fpLens')&&js.includes('ctx.firstPerson'))
  assert(js.includes('blurTaps>0'),'DOF quality-gated')
  const overlay=readFileSync(new URL('../src/player/anim-overlay.js',import.meta.url),'utf8')
  for(const mark of ['fpFlickAge','fpBrace','wallrun','climbPhase','free?.dodge'])
    assert(overlay.includes(mark),'overlay: '+mark)
})

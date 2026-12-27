// Subway speed feel: sway/shake/roll/field and tunnel wind tied to
// the train's timetable speed (expansion/train-feel.js), spent by the
// lens (game/camera.js) and the sound cue (sound/scene.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createTrainFeel,TRAIN_FEEL_CAPS,TRAIN_FEEL_PEAK_SPEED}
  from '../src/expansion/train-feel.js'
import {trainState} from '../src/expansion/subway.js'
import {createLens} from '../src/game/camera.js'
import {createScene} from '../src/sound/scene.js'

const tick=1/60
const settle=(feel,seconds,sample)=>{
  for(let t=0;t<seconds;t+=tick) feel.update(tick,sample)
  return feel.state
}

test('feel follows the timetable: still at a dwell, full at line speed, capped all cycle',()=>{
  for(const dir of [1,-1]){
    const feel=createTrainFeel()
    let peak=0,prevSway=0
    // A whole there-and-back cycle (2 x 55 s), boarding at t=0.
    for(let t=0;t<110;t+=tick){
      const st=trainState(t,dir)
      const s=feel.update(tick,{riding:true,speed:st.speed,
        turning:st.turning,axisX:1,axisZ:0})
      peak=Math.max(peak,s.amount)
      assert(Math.abs(s.sway)<=TRAIN_FEEL_CAPS.sway,'sway cap '+s.sway)
      assert(Math.abs(s.heave)<=TRAIN_FEEL_CAPS.heave,'heave cap '+s.heave)
      assert(Math.abs(s.roll)<=TRAIN_FEEL_CAPS.roll,'roll cap '+s.roll)
      assert(s.fov<=TRAIN_FEEL_CAPS.fov,'fov cap '+s.fov)
      // No pose jumps tick to tick, crossover included (the bound
      // is the shake's own peak velocity, ~0.25 m/s of millimetres).
      assert(Math.abs(s.sway-prevSway)<.0045,
        'sway jump at t='+t.toFixed(2)+': '+(s.sway-prevSway))
      prevSway=s.sway
      if(t<5) assert(s.amount<.01,'still at the dwell, t='+t)
    }
    assert(peak>.9,'reaches near full at line speed: '+peak)
  }
})

test('feel is ordered by speed and settles away after alighting',()=>{
  const at=speed=>settle(createTrainFeel(),4,
    {riding:true,speed,axisX:0,axisZ:-1}).amount
  const slow=at(4),mid=at(8),fast=at(TRAIN_FEEL_PEAK_SPEED)
  assert(slow>0&&slow<mid&&mid<fast&&fast>.99,
    `ordered by speed: ${slow} ${mid} ${fast}`)
  const feel=createTrainFeel()
  settle(feel,4,{riding:true,speed:TRAIN_FEEL_PEAK_SPEED,axisX:0,axisZ:-1})
  const gone=settle(feel,3,{riding:false})
  assert(gone.amount<.01&&Math.abs(gone.sway)<.001&&gone.fov<.05,
    'decays to nothing off the train: '+JSON.stringify(gone))
  // A hitch or a nonsense sample cannot blow the envelope up.
  const s=feel.update(5,{riding:true,speed:NaN})
  assert(Number.isFinite(s.amount)&&s.amount<.1,'guarded: '+s.amount)
})

test('reduced shake keeps a trace of sway and less than half the field',()=>{
  const run=reducedShake=>{
    const feel=createTrainFeel()
    let sway=0,roll=0
    for(let t=0;t<8;t+=tick){
      const s=feel.update(tick,{riding:true,
        speed:TRAIN_FEEL_PEAK_SPEED,reducedShake,axisX:0,axisZ:-1})
      if(t>4){sway=Math.max(sway,Math.abs(s.sway))
        roll=Math.max(roll,Math.abs(s.roll))}
    }
    return {sway,roll,fov:feel.state.fov}
  }
  const full=run(false),calm=run(true)
  assert(full.sway>.01,'full sway is felt: '+full.sway)
  assert(calm.sway>0&&calm.sway<full.sway*.45,
    `calm sway ${calm.sway} vs full ${full.sway}`)
  assert(calm.roll<full.roll*.45,'calm roll')
  assert(Math.abs(calm.fov/full.fov-.4)<.01,'calm field: '+calm.fov)
})

test('tunnel wind rises and pitches up with train speed, silent at a dwell',()=>{
  const collect=train=>{
    const cue=createScene(),out=new Map()
    cue({t:10,x:0,y:-30,z:0,yaw:0,mode:'ground',speed:0,train},
      (id,name,at,rate,loop,left,right)=>
        out.set(id,{name,rate,level:Math.hypot(left,right)}))
    return out
  }
  assert(!collect(0).has('trainRushL'),'no wind at a dwell')
  const mid=collect(.4),fast=collect(1)
  for(const id of ['trainRushL','trainRushR','trainWind']){
    assert(fast.get(id).level>mid.get(id).level*2,
      id+' louder at line speed')
    assert(fast.get(id).rate>mid.get(id).rate,id+' pitched up')
    assert(fast.get(id).level<.3,id+' under the ceiling: '+
      fast.get(id).level)
  }
  // First person hears the hiss at the ear, like the swing's wind.
  const cue=createScene(),levels={}
  for(const fp of [0,1])
    cue({t:10,x:0,y:-30,z:0,yaw:0,mode:'ground',speed:0,train:1,fp},
      (id,name,at,rate,loop,left,right)=>{
        if(id==='trainRushL')levels[fp]=Math.hypot(left,right)})
  assert(Math.abs(levels[1]/levels[0]-1.5)<.02,'fp at the ear')
})

test('the lens spends the feel: sway across the car, signed roll, field opening',()=>{
  const rig=(feel,view,y=-30.35)=>{
    const camera=new PerspectiveCamera(50,16/9,.1,4000)
    const position=new Vector3(0,y,0)
    const velocity=new Vector3(0,0,-TRAIN_FEEL_PEAK_SPEED)
    const action={mode:'ground',age:0,velocity,hand:0,anchor:null,
      wall:null,support:null,grade:null,sample:null,impact:0,
      tension:0,dive:false,clearance:10,drop:0,hoist:null}
    const ctx={trainFeel:feel,
      viewSettings:{view,fpFov:75,fpSensitivity:1,fpBob:true}}
    const lens=createLens(camera,
      {position,velocity,action,yaw:Math.PI,
       cast:(a,b)=>a.distanceTo(b),street:()=>-Infinity},ctx)
    lens.reset({yaw:0,pitch:.1,zoom:5})
    for(let t=0;t<2;t+=tick) lens.update(tick,{},position)
    return camera
  }
  const feel={amount:1,sway:.02,heave:.005,roll:.006,fov:3.6,
    axisX:0,axisZ:-1}
  // Third person: less field than the eyes (the boom already widens
  // with planar speed), the full sway/roll.
  const tp=rig(feel,'third'),tpPlain=rig(null,'third')
  assert(Math.abs(tp.position.x-tpPlain.position.x-.02)<.002,
    'sway across the car: '+(tp.position.x-tpPlain.position.x))
  assert(Math.abs(tp.position.y-tpPlain.position.y-.005)<.002,'heave')
  assert(Math.abs(tp.rotation.z-tpPlain.rotation.z-.006)<.001,
    'roll facing along the car')
  const tpGain=tp.fov-tpPlain.fov
  assert(tpGain>1.2&&tpGain<2,'boom field opening: '+tpGain)
  // First person: the whole 3.6 degrees.
  const fp=rig(feel,'first'),fpPlain=rig(null,'first')
  const fpGain=fp.fov-fpPlain.fov
  assert(Math.abs(fpGain-3.6)<.15,'eye field opening: '+fpGain)
  assert(Math.abs(fp.rotation.z-fpPlain.rotation.z-.006)<.002,
    'fp roll')
  // Looking across the car, its roll is not the view's roll.
  const across=rig({...feel,axisX:1,axisZ:0},'third')
  assert(Math.abs(across.rotation.z-tpPlain.rotation.z)<.001,
    'no roll across the car')
  // On the surface a stale feel never sways the camera (depth gate).
  const surface=rig(feel,'third',0),surfacePlain=rig(null,'third',0)
  assert(Math.abs(surface.position.x-surfacePlain.position.x)<.001,
    'no surface sway')
  assert(Math.abs(surface.fov-surfacePlain.fov)<.01,'no surface field')
})

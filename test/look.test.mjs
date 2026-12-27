import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3,ShaderMaterial,CustomBlending,OneFactor,DstAlphaFactor,
  SrcAlphaFactor,OneMinusSrcAlphaFactor} from 'three'
import {look,levels} from '../src/render/look.js'

function stage(low=false){
  const ticks=[]
  const camera=new PerspectiveCamera(44,16/9,.1,7800)
  camera.position.set(0,2,10)
  camera.lookAt(0,2,0)
  camera.updateMatrixWorld()
  const ctx={low,camera,u:{time:{value:0},paint:{value:1}},tick:fn=>ticks.push(fn)}
  const style=look(ctx)
  const frame=(t,dt=1/60)=>{
    ctx.u.time.value=t
    for(const fn of ticks)fn(t,dt,camera)
  }
  return {ctx,style,frame}
}

test('quality levels scale every effect and low machines start lower',()=>{
  const {ctx,style,frame}=stage()
  assert.equal(style.level,2)
  assert.equal(stage(true).style.level,1)
  frame(0)
  assert.equal(ctx.u.tone.value.x,1)
  assert.equal(ctx.u.press.value.x,1)
  style.quality(0)
  frame(1/60)
  assert.equal(ctx.u.tone.value.x,0,'dots are shed')
  assert.equal(ctx.u.tone.value.y,0,'hatching is shed')
  assert.equal(ctx.u.press.value.z,0,'doubled plates are shed')
  assert.equal(ctx.u.grade.value.z,1,'the mirrored glass stays')
  assert.equal(style.quality(9),levels.length-1)
  for(const level of levels)assert.deepEqual(Object.keys(level),Object.keys(levels[0]))
})

test('no level lifts the shade or veils the far city',()=>{
  for(const level of levels){
    assert.equal(level.group,0,'shade keeps its depth')
    assert.equal(level.layers,0,'the far city keeps its drawing')
  }
  for(const low of [false,true]){
    const {ctx,style,frame}=stage(low)
    for(let n=0;n<levels.length;n++){
      style.quality(n)
      frame(n/60)
      assert.equal(ctx.u.grade.value.x,0)
      assert.equal(ctx.u.grade.value.w,0)
      assert.equal(ctx.u.mist.value.x,0)
    }
    style.set('group',1)
    frame(1)
    assert.equal(ctx.u.grade.value.x,1,'one gain can still be raised alone')
  }
})

test('one gain can be changed alone and the base rendering turns the print off',()=>{
  const {ctx,style,frame}=stage()
  style.set('hatch',.25)
  frame(0)
  assert.equal(ctx.u.tone.value.y,.25)
  assert.equal(ctx.u.tone.value.x,1)
  ctx.u.paint.value=0
  frame(1/60)
  for(const name of ['tone','grade'])assert.equal(ctx.u[name].value.x,0)
  assert.equal(ctx.u.mist.value.x,0)
  assert.equal(ctx.u.extra.value.x,0)
})

test('the layered air carries its gain and the hour of the day',()=>{
  const {ctx,style,frame}=stage()
  frame(0)
  assert.deepEqual(ctx.u.mist.value.toArray(),[0,0],'off until asked for; no hour is given: sunset')
  ctx.u.dusk={value:.4}
  style.set('layers',.5)
  frame(1/60)
  assert.deepEqual(ctx.u.mist.value.toArray(),[.5,.4])
  style.set('layers',0)
  frame(2/60)
  assert.equal(ctx.u.mist.value.x,0,'distance flats and haze steps are shed together')
})

test('a shaft of light adds its colour and marks only the scenery behind it',()=>{
  const {ctx}=stage()
  const material=ctx.beam(new ShaderMaterial())
  assert.equal(material.blending,CustomBlending)
  assert.equal(material.depthWrite,false,'no depth: no line is inked round it')
  assert.deepEqual([material.blendSrc,material.blendDst],[OneFactor,OneFactor],'colour is added')
  // Alpha out is the alpha behind times one plus the strength: the
  // runner, at zero, stays the runner, and scenery, at one, rises above one.
  assert.deepEqual([material.blendSrcAlpha,material.blendDstAlpha],[DstAlphaFactor,OneFactor])
  const sign=ctx.mark(new ShaderMaterial())
  assert.deepEqual([sign.blendSrc,sign.blendDst],[SrcAlphaFactor,OneMinusSrcAlphaFactor],'a painted sign covers')
  assert.deepEqual([sign.blendSrcAlpha,sign.blendDstAlpha],[DstAlphaFactor,OneFactor],'and is marked the same way')
  assert.equal(sign.depthWrite,false)
})

test('a flourish lands on the screen, ages and ends',()=>{
  const {ctx,frame}=stage()
  frame(1)
  ctx.flourish('burst',new Vector3(0,2,0),1)
  frame(1)
  const burst=ctx.u.burst.value
  assert.ok(Math.abs(burst.x-.5)<1e-6&&Math.abs(burst.y-.5)<1e-6,'projected to the middle of the view')
  assert.equal(burst.z,0)
  assert.equal(burst.w,1)
  frame(1.15)
  assert.ok(burst.z>.4&&burst.z<.6)
  frame(1.4)
  assert.equal(burst.w,0)
  ctx.flourish('unknown',null,1)
  ctx.flourish('lines',null,0)
  frame(1.5)
  assert.equal(ctx.u.dash.value.w,0)
})

test('a hard landing draws its frame, then holds it',()=>{
  const {ctx,style,frame}=stage()
  frame(2)
  ctx.flourish('impact',new Vector3(0,0,0),1.2)
  frame(2+1/60)
  assert.equal(style.held(),false,'the impact frame itself is drawn')
  const age=ctx.u.panel.value.z
  const held=[]
  for(let i=2;i<7;i++){
    frame(2+i/60)
    held.push(style.held())
  }
  assert.deepEqual(held,[true,true,true,false,false])
  assert.ok(ctx.u.panel.value.z-age<.12,'the drawing waited with the picture')
  ctx.flourish('impact',null,.4)
  frame(3)
  frame(3+1/60)
  assert.equal(style.held(),false,'a soft landing does not hold')
})

test('the hold lasts a fixed time, so a slow screen holds fewer frames',()=>{
  const {ctx,style,frame}=stage()
  frame(2,1/30)
  ctx.flourish('impact',new Vector3(0,0,0),1.2)
  const held=[]
  for(let i=1;i<5;i++){
    frame(2+i/30,1/30)
    held.push(style.held())
  }
  assert.deepEqual(held,[false,true,false,false])
})

test('a reset drops the hold and every accent in flight',()=>{
  const {ctx,style,frame}=stage()
  frame(4)
  ctx.flourish('impact',null,1.2)
  ctx.flourish('burst',null,1)
  frame(4+1/60)
  style.cut()
  frame(4+2/60)
  assert.equal(style.held(),false)
  assert.equal(ctx.u.panel.value.w,0)
  assert.equal(ctx.u.burst.value.w,0)
})

test('racing pace draws fainter speed strokes than a dive and a slower swing none',()=>{
  const pace=(action,seconds=1)=>{
    const {ctx,frame}=stage()
    ctx.actor={root:{position:new Vector3(0,80,0)}}
    ctx.action={impact:0,...action}
    for(let i=0;i<=seconds*60;i++)frame(1+i/60)
    return ctx.u.dash.value.w
  }
  const dive=pace({mode:'air',dive:true,velocity:new Vector3(0,-70,20)})
  const fast=pace({mode:'swing',velocity:new Vector3(0,-5,72)})
  const slow=pace({mode:'swing',velocity:new Vector3(0,-5,44)})
  assert.ok(dive>.9)
  assert.ok(fast>.3&&fast<.6,'fainter: '+fast)
  assert.equal(slow,0)
  assert.equal(pace({mode:'ground',velocity:new Vector3(0,0,80)}),0)
})

test('a run at its peak draws the speed strokes at any pace, above pace alone and below a dive',()=>{
  const pace=(peak,action)=>{
    const {ctx,frame}=stage()
    ctx.actor={root:{position:new Vector3(0,80,0)},pace:{peak}}
    ctx.action={impact:0,...action}
    for(let i=0;i<=60;i++)frame(1+i/60)
    return ctx.u.dash.value.w
  }
  const swing={mode:'swing',velocity:new Vector3(0,-5,40)}
  const top=pace(1,swing)
  assert.ok(top>.7&&top<.9,'clear of pace alone, under a dive: '+top)
  assert.equal(pace(0,swing),0)
  assert.ok(pace(.5,swing)<top)
  assert.ok(pace(1,{mode:'swing',velocity:new Vector3(0,-5,72)})>=top,'the stronger of the two is drawn')
  assert.ok(pace(1,{mode:'air',dive:true,velocity:new Vector3(0,-70,20)})>.9)
  assert.equal(pace(1,{mode:'ground',velocity:new Vector3(0,0,40)}),0)
  assert.equal(pace(1,{mode:'swing',velocity:new Vector3(0,0,8)}),0)
})

test('the player sets off the accents unless the game takes them over',()=>{
  const {ctx,style,frame}=stage()
  const velocity=new Vector3(0,-50,0)
  ctx.actor={root:{position:new Vector3(0,2,0)}}
  ctx.action={mode:'air',velocity,dive:true,impact:0}
  frame(1)
  frame(1+1/60)
  assert.ok(ctx.u.dash.value.w>0,'a dive draws its lines')
  ctx.action.mode='swing'
  ctx.action.anchor=new Vector3(0,20,0)
  frame(1+2/60)
  assert.ok(ctx.u.burst.value.w>0,'a catch at speed bursts')
  style.cut()
  style.auto(false)
  ctx.action.mode='air'
  for(let i=3;i<30;i++)frame(1+i/60)
  ctx.action.mode='land'
  ctx.action.impact=40
  frame(1.5)
  frame(1.5+1/60)
  assert.equal(ctx.u.panel.value.w,0)
  assert.equal(ctx.u.dash.value.w,0)
})

test('the print is shed as the picture shrinks and returns as it grows back',()=>{
  const {style}=stage()
  const seen=[]
  for(const scale of [1,.9,.81,.75,.66,.75,.85,.9,.97,1])seen.push((style.fit(scale),style.level))
  assert.deepEqual(seen,[2,2,1,1,0,0,1,1,2,2])
  const low=stage(true).style
  low.fit(.66)
  assert.equal(low.level,0)
  low.fit(1)
  assert.equal(low.level,1,'a slow machine never climbs past its own level')
  low.fit(.66)
  low.quality(2)
  assert.equal(low.level,0,'a chosen level waits for the picture to grow back')
})

test('PC grade only at full quality in Real style',()=>{
  const {ctx,style,frame}=stage()
  ctx.u.real={value:1}
  style.quality(2,true);frame(0)
  assert.equal(ctx.u.extra.value.w,1,'full+Real gets PC grade')
  style.quality(1,true);frame(1/60)
  assert.equal(ctx.u.extra.value.w,0,'lower level sheds it')
  style.quality(2,false);frame(2/60)
  assert.equal(ctx.u.extra.value.w,0,'trim (not full) sheds it')
  ctx.u.real.value=0
  style.quality(2,true);frame(3/60)
  assert.equal(ctx.u.extra.value.w,0,'Comic never gets it')
})

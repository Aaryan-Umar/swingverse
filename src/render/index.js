import * as T from 'three'
import {paintStudio,contacts} from './light.js'
import {swatches} from './swatches.js'
import {makeShadows} from './shadows.js'
import {firmament} from './sky.js'
import {planar} from './planar.js'
import {film} from './finish.js'
import {radiance} from './radiance.js'
import {air} from './air.js'
import {look} from './look.js'
import {createQuality} from '../quality.js'
import {perf} from '../perf.js'
import {inPortions} from './portions.js'
import {held} from './held.js'
import {lightRig} from './light-rig.js'
import {freezeStatic} from './static.js'

const prop=value=>({value})
// The renderer on a canvas. Throws when the canvas has no live context.
export const makeRenderer=(canvas,powerPreference='high-performance')=>
  new T.WebGLRenderer({canvas,alpha:false,antialias:false,depth:false,powerPreference,reversedDepthBuffer:true})
// sheets: the painted sheets' shares on this page (render/budget.js).
export function makeStage(renderer,{sky,art={},low=false,portions=false,pads=false,sheets=null,quality=createQuality({tier:low?'low':'high'})}){
  const canvas=renderer.domElement
  renderer.info.autoReset=false
  const camera=new T.PerspectiveCamera(44,1,.097,7800)
  // Keep centimetre details stable at the other end of the river. The
  // driver can use a floating-point reversed Z buffer for the view even
  // though the orthographic light maps use conventional comparison.
  const precision=renderer.capabilities.reversedDepthBuffer
  function lightPass(fn,arg){
    if(!precision)return fn(arg)
    const buffer=renderer.state.buffers.depth
    buffer.setReversed(false)
    buffer.setClear(1)
    try{return fn(arg)}
    finally{buffer.setReversed(true)}
  }
  const scene=new T.Scene(),ticks=[],shapes=[]
  // The camera is in the scene graph so its matrixWorld is always
  // current for the finish pass and audio listener.
  scene.add(camera)
  // The expansion's lights exist from the first compile, dark until
  // claimed, so no program is ever built under a different light count
  // (render/light-rig.js).
  const rig=lightRig(scene)
  const u={time:prop(0),night:prop(0),sun:prop(new T.Vector3(.26,.225,-.94).normalize()),
    focus:prop(4.65),wind:prop(.55),lit:prop(1),paint:prop(1),sunRay:prop(new T.Vector3()),
    dusk:prop(0),vision:prop(0),real:prop(1),weather:prop(new T.Vector4()),
    storm:prop(new T.Vector4()),day:prop(new T.Vector4(0,0,0,1)),weave:prop(swatches(sheets?.shares.weave))}
  const ctx={canvas,renderer,scene,camera,low,portions,pads,sheets,u,art,quality,shapes,ticks,rig,freezeStatic,
    tick(fn){ticks.push(fn)},
    // Taken out once this frame's have run: a tick may take itself out.
    untick(fn){const i=ticks.indexOf(fn);if(i>=0)ticks[i]=null},
    // Called as each big step of the load begins (vitals.js, steps); on an
    // iPhone or iPad it looks for an error of the one before (render/fault.js).
    // remake: a change of size due at that place.
    async step(name,remake){remake?.()},
    // The bytes the page has asked the card to hold, by kind, counted from
    // here on (held.js).
    held:held(renderer.getContext()),
    solid(x,y,z,w,h,d,{yaw=0,r=0,slope=0,tag='building',grip=true,roof=true,camera=true,player=true}={}){
      shapes.push({x,y,z,w,h,d,yaw,r,tag,grip,roof,camera,player,slope})
    },
    movers:()=>[],
    box:(x,y,z,w,h,d,who)=>ctx.solid(x,y,z,w,h,d,{tag:'prop',grip:false,roof:false,camera:who!=='player',player:who!=='camera'}),
    disc:(x,y,z,r,h,who)=>ctx.solid(x,y,z,r*2,h,r*2,{r,tag:'prop',grip:false,roof:false,camera:who!=='player',player:who!=='camera'})
  }
  const style=look(ctx)
  let fresh=true
  const shadow=makeShadows(ctx)
  radiance(ctx)
  paintStudio(ctx)
  planar(ctx)
  const bakeContacts=contacts(ctx)
  firmament(ctx,sky)
  air(ctx)
  const print=film(ctx)
  // Whole features follow the live quality level. Builders read ctx.quality
  // for draw distances (detail, crowd) and may subscribe with quality.on.
  // The printed marks shed with the level: all of them, most, then lines only.
  const marks={full:2,trim:2,lean:1,bare:0}
  function tune(){
    u.solar_low.value=!quality.softShadows
    print.tune(quality)
    style.quality(quality.print??marks[quality.name]??2,quality.name==='full')
  }
  quality.on(tune)
  tune()
  const cutInk=ctx.cut
  ctx.cut=()=>{
    cutInk()
    style.cut()
    print.cut()
  }
  let feet,box=0,full=0,share=1
  ctx.finish=()=>{
    feet=bakeContacts()
    lightPass(shadow.bake)
  }
  // A streamed world bakes its light again as it moves.
  ctx.rebake=part=>lightPass(shadow.bake,part)
  ctx.resize=(w,h)=>{
    ctx.act?.('size')
    w=Math.max(1,Math.round(w));h=Math.max(1,Math.round(h))
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    print.resize(w,h)
    fresh=true
    // The largest picture this window has had is its full size. A new
    // window size arrives at the scale the last one was drawn at.
    const area=canvas.clientWidth*canvas.clientHeight
    if(area!==box){box=area;full=w*h/(share*share)}
    full=Math.max(full,w*h)
    share=Math.sqrt(w*h/full)
    style.fit(share)
  }
  // Geometry and textures reach the GPU the first time they are drawn. A
  // district first seen at speed would upload megabytes in one frame, so
  // draw everything once, hidden or not, into a single pixel while loading.
  function upload(){
    const shown=[],culled=[],drawn=[],target=new T.WebGLRenderTarget(1,1)
    const after=portions?inPortions():null
    scene.traverse(o=>{
      if(!o.visible){o.visible=true;shown.push(o)}
      if(!(o.isMesh||o.isLine||o.isPoints))return
      if(o.frustumCulled){o.frustumCulled=false;culled.push(o)}
      if(after&&!Object.hasOwn(o,'onAfterRender')){o.onAfterRender=after;drawn.push(o)}
    })
    const active=renderer.getRenderTarget()
    try{
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
    }finally{
      renderer.setRenderTarget(active)
      for(const o of shown)o.visible=false
      for(const o of culled)o.frustumCulled=true
      for(const o of drawn)delete o.onAfterRender
      target.dispose()
    }
  }
  // Send vertex buffers to the GPU without drawing: the renderer uploads a
  // mesh's attributes while it lists it, even when its material is hidden.
  // A source registered by release() is dropped as it is sent.
  const unseen=new T.MeshBasicMaterial({visible:false})
  ctx.send=meshes=>{
    if(!meshes.length)return
    const pass=new T.Scene(),sort=renderer.sortObjects,clear=renderer.autoClear
    pass.matrixWorldAutoUpdate=false
    for(const o of meshes){
      const proxy=new T.Mesh(o.geometry,unseen)
      proxy.frustumCulled=false
      pass.add(proxy)
    }
    try{
      renderer.sortObjects=renderer.autoClear=false
      renderer.render(pass,camera)
    }finally{
      renderer.sortObjects=sort
      renderer.autoClear=clear
    }
  }
  // A program's first use asks the driver about it, which waits for its link
  // on the main thread: a hitch of several milliseconds the first time each
  // material comes into view. Ask once for every program compiled so far,
  // while the first frame is drawn under the loading screen.
  let settled=false
  ctx.render=(t,dt,p,actor)=>{
    if(!settled){
      settled=true
      for(const program of renderer.info.programs)program.getUniforms()
      upload()
    }
    renderer.info.reset()
    u.time.value=t
    camera.updateMatrixWorld()
    u.sunRay.value.copy(u.sun.value).transformDirection(camera.matrixWorldInverse)
    const {frame}=perf
    let mark=perf.now()
    for(const fn of ticks)fn?.(t,dt,camera,p)
    if(ticks.includes(null))ticks.splice(0,ticks.length,...ticks.filter(Boolean))
    frame.world=-mark+(mark=perf.now())
    // Hold the drawing of a hard landing. The canvas keeps its last picture.
    if(!fresh&&dt>0&&style.held())return
    fresh=false
    feet?.(actor)
    lightPass(shadow.update,actor)
    frame.shadow=-mark+(mark=perf.now())
    print.expose(actor,dt)
    frame.draw=perf.now()-mark
  }
  return ctx
}

import * as T from 'three'
import frag from './finish.frag?raw'
import dust from './dust.frag?raw'
import wet from './puddles.frag?raw'
import {gesture} from './gesture.js'
import {contactInk,wallShade} from './touch.js'
import {shadowCode} from './shadows.js'
import {scatter as streetLight} from './scatter.js'
import {edgeActor} from '../player/edge.js'
import {detachRoots} from '../perf.js'

const quad=/* glsl */`
varying vec2 point;
void main(){
  point=uv;
  gl_Position=vec4(position.xy,0.,1.);
}
`
const filter=/* glsl */`
uniform sampler2D source;
uniform vec2 footprint;
uniform bool seed;
varying vec2 point;
vec3 fetchLight(vec2 p){
  vec4 lit=texture2D(source,p);
  vec3 x=min(vec3(3.75),lit.rgb);
  if(!seed)return x;
  // A shaft of light keeps its colour and throws half the halo of a lamp.
  float shaft=clamp(lit.a-1.,0.,1.);
  x*=(1.-.5*shaft)/max(1.,mix(1.,max(max(x.x,x.y),x.z)*.9,shaft));
  float br=dot(x,vec3(.27,.55,.18));
  float a=max(max(x.x,x.y),x.z);
  return x*(.39*smoothstep(.66,1.24,a)+.61*smoothstep(.60,1.18,br));
}
void main(){
  vec2 d=footprint;
  vec3 light=fetchLight(point)*.36;
  light+=.16*(fetchLight(point+d)+fetchLight(point-d)+fetchLight(point+vec2(d.x,-d.y))+fetchLight(point+vec2(-d.x,d.y)));
  gl_FragColor=vec4(light,1.);
}
`
const value=value=>({value})

export function film(ctx){
  const {renderer:r,scene,camera,u,low}=ctx
  const half=r.extensions.has('EXT_color_buffer_float')
  const type=half?T.HalfFloatType:T.UnsignedByteType
  const test=typeof __CAPTURE__!=='undefined'&&__CAPTURE__&&new URLSearchParams(location.search)
  const samples=low||test&&test.has('single')?0:Math.min(test&&test.has('two')?2:4,r.capabilities.maxSamples)
  const zType=r.capabilities.reversedDepthBuffer?T.FloatType:T.UnsignedIntType
  const hdr=new T.WebGLRenderTarget(1,1,{type,depthTexture:new T.DepthTexture(1,1,zType),samples})
  const pyramid=[2,4,8,16,32,64].map(()=>new T.WebGLRenderTarget(1,1,{type,depthBuffer:false}))
  const rays=new T.WebGLRenderTarget(1,1,{depthBuffer:false,count:2})
  const lens={...u,depths:value(hdr.depthTexture),nearZ:value(camera.near),farZ:value(camera.far),
    invProj:value(camera.projectionMatrixInverse),world:value(camera.matrixWorld)}
  const scatter=new T.ShaderMaterial({vertexShader:quad,defines:{SOLAR_SHAFT_TAPS:low?7:14,LIGHT_SAMPLES:low?5:10,
    LIGHT_ORIGIN:'vec2(12.,84.)','PLAN(q)':'.5+(q)*(1./5600.)'},
    fragmentShader:dust.replace('/* shadows */',()=>shadowCode),
    depthTest:false,depthWrite:false,uniforms:{...lens,streetLight:streetLight()}})
  const blit=new T.ShaderMaterial({vertexShader:quad,fragmentShader:filter,depthTest:false,depthWrite:false,
    uniforms:{source:value(null),footprint:value(new T.Vector2()),seed:value(false)}})
  ctx.rain=value(null)
  // The light volume sits at a fixed centre unless a world moves it
  // (render/radiance.js): then its centre is read from this uniform.
  ctx.lightOrigin=origin=>{
    scatter.uniforms.lightOrigin=origin
    Object.assign(scatter.defines,{MOVING_LIGHT:1,LIGHT_ORIGIN:'lightOrigin'})
    scatter.needsUpdate=true
  }
  // A world can bring its own plan of coloured light over its streets
  // (render/scatter.js), a texture of size metres centred on centre.
  ctx.lightPlan=(texture,centre,size)=>{
    scatter.uniforms.streetLight={value:texture}
    scatter.uniforms.planCentre={value:new T.Vector2(centre[0],centre[1])}
    scatter.uniforms.planScale={value:new T.Vector2(1/size[0],1/size[1])}
    Object.assign(scatter.defines,{OWN_PLAN:1,'PLAN(q)':'.5+((q)-planCentre)*planScale'})
    scatter.needsUpdate=true
  }
  const gestureLayer=gesture(ctx,hdr,quad)
  const climbing=wallShade()
  const surface=frag.replace('/* actor */',()=>edgeActor).replace('/* water */',()=>wet)
    .replace('/* gesture */',()=>gestureLayer.pigment)
    .replace('/* contact */',()=>contactInk)
  const output=new T.ShaderMaterial({vertexShader:quad,fragmentShader:surface,depthTest:false,depthWrite:false,
    defines:low?{SHORT_TRACE:1}:{},
    uniforms:{...lens,...gestureLayer.uniforms,...climbing.uniforms,film:value(hdr.texture),stepSize:value(new T.Vector2()),
      blur:value(new T.Vector2(0,0)),prevViewProj:value(new T.Matrix4()),
      // FP lens layer: speed vignette, breath fog, rain droplets,
      // foreground DOF (all 0 outside first person).
      fpLens:value(new T.Vector4()),
      rain:ctx.rain,rainy:value(false),
      shafts:value(rays.texture),reflected:value(rays.textures[1]),shaftPx:value(new T.Vector2()),
      aura1:value(pyramid[1].texture),aura2:value(pyramid[2].texture),aura3:value(pyramid[3].texture),aura4:value(pyramid[5].texture)}})
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),blit)
  plane.frustumCulled=false
  const frame=new T.OrthographicCamera(-1,1,1,-1,0,1)
  // Send each district's shader requests to the driver while the next
  // district is being drawn on the CPU. Include hidden and rear-facing
  // objects now so the first turn does not pay for a new batch of links.
  const batch=new T.Group()
  const seen=new WeakSet()
  let started=false
  // A builder's own shader that paints its distance with the shared air
  // takes the shared gain for it too, before the shader is first linked,
  // and reads the facing of its walls where the air is worked out per pixel.
  function adopt(o){
    const list=Array.isArray(o.material)?o.material:[o.material]
    for(const m of list){
      if(!m?.isShaderMaterial||m.uniforms.mist||m.onBeforeCompile===ctx.frame?.compile||
        !m.fragmentShader.includes('uniform vec2 mist'))continue
      m.uniforms.mist=u.mist
      if(!m.vertexShader.includes('uniform vec2 mist')){
        m.defines.FACETS=1
        m.needsUpdate=true
      }
    }
  }
  // The passes that finish each frame, once, compiled for the screen and
  // for an offscreen target: the target's own buffers play no part in
  // which program is chosen.
  function passes(into){
    if(started)return
    plane.material=output
    r.setRenderTarget(null)
    r.compile(plane,frame,scene)
    r.setRenderTarget(into)
    for(const material of [scatter,blit,gestureLayer.exposure]){
      plane.material=material
      r.compile(plane,frame,scene)
    }
    started=true
  }
  // The programs of all the scene holds so far, sent to the driver without
  // asking after any: it builds them while the rest of the city is made,
  // and the first frames, which wait for each, find them done. Each
  // material takes the shared air first, as prime gives it, so that no
  // program is built twice. They are compiled for a one-pixel stand-in, not
  // the scene buffer, so that buffer is made no sooner than it was. Where
  // the load looks for a lost context after each step (an iPhone or iPad,
  // render/fault.js), they are a step of their own, so that a loss in them
  // counts under the programs, and the city's build goes on after them.
  ctx.warm=async()=>{
    await ctx.step('programs')
    const target=r.getRenderTarget()
    const stand=new T.WebGLRenderTarget(1,1,{type})
    passes(stand)
    scene.traverse(adopt)
    r.setRenderTarget(stand)
    r.compile(scene,camera)
    r.getContext().flush()
    r.setRenderTarget(target)
    stand.dispose()
    await ctx.step('made')
  }
  // A one-pixel target in the scene buffer's form: what is first drawn into
  // it uses the same programs and pipelines the frame will, so drawing into
  // the frame later builds nothing more.
  ctx.stand=()=>new T.WebGLRenderTarget(1,1,{type,depthTexture:new T.DepthTexture(1,1,zType),samples:hdr.samples})
  ctx.prime=()=>{
    const target=r.getRenderTarget()
    passes(hdr)
    for(const o of scene.children)if(!seen.has(o)){
      o.traverse(adopt)
      batch.children.push(o)
      seen.add(o)
    }
    if(batch.children.length){
      r.setRenderTarget(hdr)
      // Batch roots still live in the scene; compile would count
      // their lights twice (perf.js detachRoots).
      const restore=detachRoots(batch,[...batch.children])
      r.compile(batch,camera,scene)
      restore()
      r.getContext().flush()
    }
    r.setRenderTarget(target)
  }
  // Loading-screen prime: same programs, compiled a few scene roots at
  // a time with a paint yield between groups, so shader linking cannot
  // turn the last loading percent into one unresponsive task.
  ctx.primeAsync=async(tick=async()=>{})=>{
    const target=r.getRenderTarget()
    passes(hdr)
    await tick('prime:passes')
    const fresh=scene.children.filter(o=>!seen.has(o))
    for(let i=0;i<fresh.length;i+=3){
      batch.children.length=0
      for(const o of fresh.slice(i,i+3)){
        o.traverse(adopt)
        batch.children.push(o)
        seen.add(o)
      }
      r.setRenderTarget(hdr)
      const restore=detachRoots(batch,[...batch.children])
      const pending=r.compileAsync?r.compileAsync(batch,camera,scene):null
      if(!pending)r.compile(batch,camera,scene)
      restore()
      if(pending)await pending
      r.getContext().flush()
      await tick('prime:'+Math.min(fresh.length,i+3)+'/'+fresh.length)
    }
    r.setRenderTarget(target)
  }
  // Live quality: the scene buffer's sample count and the light-shaft
  // buffer's size can change during play. Both reallocate like a resize.
  let shaft=low?5:3,width=1,height=1
  // Motion-blur taps from the quality level (quality.js): the bare
  // level sets 0 and the shader branch never runs there.
  let blurTaps=low?0:6
  // Last frame's view-projection, for reprojection blur; reset on a
  // cut/resize so a respawn never smears across the city.
  const prevViewProj=new T.Matrix4(),viewProj=new T.Matrix4()
  const prevCamPos=new T.Vector3(),prevCamQuat=new T.Quaternion()
  let blurFresh=true
  function tune({samples:count=hdr.samples,shaftDivisor=shaft,motionBlur=blurTaps}){
    blurTaps=motionBlur
    count=test&&(test.has('single')||test.has('two'))?samples:Math.min(count,r.capabilities.maxSamples)
    if(hdr.samples!==count){
      hdr.samples=count
      hdr.dispose()
    }
    if(shaft!==shaftDivisor){
      shaft=shaftDivisor
      resize(width,height)
    }
  }
  function resize(w,h){
    width=w;height=h;blurFresh=true
    gestureLayer.resize(w,h)
    hdr.setSize(w,h)
    pyramid.forEach((a,i)=>{a.setSize(Math.max(1,w>>(i+1)),Math.max(1,h>>(i+1)))})
    const scale=shaft
    rays.setSize(Math.ceil(w/scale),Math.ceil(h/scale))
    output.uniforms.shaftPx.value.set(1/rays.width,1/rays.height)
    output.uniforms.stepSize.value.set(1/w,1/h)
  }
  function expose(actor,dt=0){
    // Motion blur ask: the lens's first-person state (game/camera.js
    // publishes it on ctx), normalised to a 1/60s shutter so the
    // smear is the same at any frame rate, gated by quality taps.
    camera.updateMatrixWorld()
    viewProj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    const cut=blurFresh||camera.position.distanceTo(prevCamPos)>25||
      Math.abs(camera.quaternion.dot(prevCamQuat))<.7
    const ask=cut||dt<=0?0:(ctx.firstPerson?.blur??0)
    output.uniforms.blur.value.set(
      ask*Math.min(2,Math.max(.6,1/(60*dt||1))),blurTaps)
    output.uniforms.prevViewProj.value.copy(cut?viewProj:prevViewProj)
    // FP lens asks from the lens state (game/first-person.js via
    // ctx.firstPerson): vignette and breath are already eased and
    // blend-scaled there; rain droplets ride the weather's rain
    // channel times the FP blend, sheltered underground; foreground
    // DOF only where the quality level already pays for blur taps
    // (bare level: 0, the shader branch never runs).
    const fpState=cut?null:ctx.firstPerson
    const fpBlend=fpState?.blend??0
    output.uniforms.fpLens.value.set(
      fpState?.vignette??0,
      fpState?.breath??0,
      (u.weather?.value.x??0)*fpBlend*(camera.position.y>-2.51?1:0),
      blurTaps>0?(fpState?.dof??0):0)
    prevViewProj.copy(viewProj)
    prevCamPos.copy(camera.position);prevCamQuat.copy(camera.quaternion)
    blurFresh=false
    r.setRenderTarget(hdr)
    r.render(scene,camera)
    let read=hdr
    plane.material=blit
    for(const level of pyramid){
      blit.uniforms.source.value=read.texture
      const seed=blit.uniforms.seed.value=read===hdr
      const R=seed?.86:1.14
      blit.uniforms.footprint.value.set(R/read.width,R/read.height)
      r.setRenderTarget(level)
      r.render(plane,frame)
      read=level
    }
    lens.nearZ.value=camera.near
    lens.farZ.value=camera.far
    if(u.paint.value>.001){
      plane.material=scatter
      r.setRenderTarget(rays)
      r.render(plane,frame)
    }
    gestureLayer.draw(plane,frame)
    climbing.update(actor,camera)
    plane.material=output
    output.uniforms.rainy.value=!!ctx.rain.value&&Math.abs(camera.position.x-12)<66&&
      Math.abs(camera.position.z)<64&&camera.position.y> -2.51&&camera.position.y<29
    r.setRenderTarget(null)
    r.render(plane,frame)
  }
  return {expose,resize,tune,cut(){blurFresh=true}}
}

import * as T from 'three'
import pigment from './gesture.frag?raw'

const prop=value=>({value})
const {smoothstep,clamp}=T.MathUtils

// Hold two small impressions of the silhouette, broken at the same
// rhythm as the accent drawings. They include articulated extremities,
// even when the subject spins in place and the camera follows her.
const collect=/* glsl */`
uniform sampler2D now,old;
uniform bool valid;
varying vec2 point;
void main(){
  float figure=smoothstep(.13,.88,1.-texture2D(now,point).a);
  gl_FragColor=vec4(figure,valid?texture2D(old,point).x:0.,0.,1.);
}
`

export function gesture(ctx,hdr,quad){
  const {u,camera,renderer:r}=ctx
  const ink=[0,1].map(()=>new T.WebGLRenderTarget(1,1,{depthBuffer:false,format:T.RGFormat}))
  const exposure=new T.ShaderMaterial({vertexShader:quad,fragmentShader:collect,depthTest:false,depthWrite:false,
    uniforms:{now:prop(hdr.texture),old:prop(null),valid:prop(false)}})
  const uniforms={
    orbit:prop(0),impression:prop(null),previous:prop(new T.Matrix4()),speed:prop(new T.Vector4()),inkLoad:prop(0),
    slip:prop(new T.Vector4()),echo:prop(new T.Vector4()),footprints:prop([new T.Vector4(),new T.Vector4()])}
  const cameraLast=new T.Matrix4(),pos=new T.Vector3(),filmPos=new T.Vector3()
  const previousView=new T.Quaternion()
  let lastTurn=0
  const last=[0,1].map(()=>new T.Vector3())
  let active=0,bucket=-1,prev=-1,wet=0,history=0,ever=0
  function cut(){
    prev=bucket=-1
    history=0
    for(const f of uniforms.footprints.value)f.set(0,0,-100,0)
  }
  function resize(w,h){
    for(const target of ink)target.setSize(Math.ceil(w/2),Math.ceil(h/2))
    cut()
  }
  function foot(feet,weight,t){
    if(!feet.contact)return
    const f=feet[0].y<feet[1].y?feet[0]:feet[1]
    uniforms.footprints.value[wet].set(f.x,f.z,t,weight)
    wet=1-wet
  }
  ctx.footfall=foot
  ctx.cut=cut
  function draw(plane,frame){
    const a=ctx.action, t=u.time.value
    const dt=t-prev, run=dt>.0001&&dt<.132&&prev>=0
    const speed=uniforms.speed.value
    const slip=uniforms.slip.value
    const echoes=uniforms.echo.value
    if(dt===0&&prev>=0)return
    if(!run)history=0
    const shift=run?camera.quaternion.angleTo(previousView)/dt:0
    const turn=run?smoothstep(shift,.092,.48):0
    lastTurn=run?lastTurn+(turn-lastTurn)*(1-Math.exp(-dt*38)):0
    previousView.copy(camera.quaternion)
    uniforms.orbit.value=ctx.low?0:.55*lastTurn*(1.-smoothstep(u.vision.value,.03,.47))*(1-(u.real?.value??0))
    const p=ctx.actor?.root.position
    const air=a&&(a.mode==='air'||a.mode==='jump'||a.mode==='swing')
    const onImpact=a?.mode==='land'&&a.impact>9
    const v=a?.velocity.length()??0
    const stride=air?smoothstep(v,5,35):0
    const previous=uniforms.inkLoad.value
    const dry=run?Math.exp(-dt*(stride>previous?8:4.7)):0
    uniforms.inkLoad.value=stride+(previous-stride)*dry
    let weight=0
    if(a && (air||onImpact)){
      // An open hand catches the line two or three drawings after the
      // first flick. The impact on the ground reads a beat sooner.
      const jump=a.mode==='jump',cast=a.mode==='swing'
      const center=onImpact?.042:jump?.092:cast?.141:.051
      const width=onImpact?.127:jump?.136:cast?.151:.133
      const q=(a.age-center)/width
      const peak=onImpact?smoothstep(a.impact,9,31):jump?.57:cast?.94:.76
      weight=(1.-smoothstep(Math.abs(q),.19,1))*peak
    }
    if(run)uniforms.previous.value.multiplyMatrices(cameraLast,camera.matrixWorld)
    cameraLast.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    prev=t
    speed.set(run?Math.min(1,.01666667/dt):0,stride*(1-(u.real?.value??0)),weight,a?.hand||1)
    uniforms.impression.value=ink[active].texture
    slip.set(0,0,0,0)
    echoes.set(0,0,0,0)
    if(!a||!p||ctx.low||u.paint.value<.01||(u.real?.value??0)>=.5){
      history=0
      return
    }
    if(air||onImpact)ever=t
    if(t-ever>.25&&!air&&!onImpact){history=0;return}
    const n=Math.floor(t*20+.0001)
    pos.copy(p);pos.y+=1.
    filmPos.copy(pos).project(camera)
    if(history&&run){
      for(let i=0;i<history;i++){
        const back=last[(active+i)%2]
        // A fast fall can carry the camera past a previous drawing.
        // Fade its offset at the eye instead of mirroring it behind us.
        const trace=pos.copy(back).applyMatrix4(camera.matrixWorldInverse)
        const w=Math.max(.82,-trace.z)
        const projection=camera.projectionMatrix.elements
        trace.x=trace.x*projection[0]/w
        trace.y=trace.y*projection[5]/w
        const offset=.117+.027*i
        const near=smoothstep(-trace.z,.08,1.37)
        const dx=clamp((trace.x-filmPos.x)*offset,-.131,.131)*near
        const dy=clamp((trace.y-filmPos.y)*offset,-.179,.179)*near
        if(i===0)slip.set(dx,dy,filmPos.x*.5+.5,filmPos.y*.5+.5)
        else echoes.set(dx,dy,1,0)
      }
      echoes.w=smoothstep(u.focus.value,2.3,5.)*(.073*stride*stride+.808*weight)
    }
    if(n===bucket&&history)return
    exposure.uniforms.valid.value=history>0
    exposure.uniforms.old.value=ink[active].texture
    active=1-active
    last[active].copy(p);last[active].y+=1.
    bucket=n
    history=Math.min(2,history+1)
    plane.material=exposure
    r.setRenderTarget(ink[active])
    r.render(plane,frame)
  }
  return {draw,resize,uniforms,pigment,exposure}
}

import {
  AdditiveBlending, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  Frustum, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute,
  Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Sphere
} from 'three'
import { asphalt } from './map.js'
import { phase } from './fleet.js'
import { passingLight } from './bounce.js'
import { nearby } from './nearby.js'

// Shafts and apertures in mist, and much weaker broken-up light on damp
// asphalt. All vehicles share one twelve-quad rig driven by the fleet poses.
const vertexShader=`
  uniform float time,night,real;
  uniform vec4 day;
  #ifdef VEHICLE
  attribute vec4 car;
  attribute vec4 chassis;
  attribute vec2 state;
  attribute vec2 grade;
  attribute vec2 corner;
  #else
  attribute vec3 source;
  #endif
  attribute vec4 lamp;
  attribute vec3 shape;
  attribute vec3 tint;
  varying vec3 radiance;
  varying vec2 uvLamp,street;
  varying float mode;
  void main(){
    float style=shape.z;
    mode=style;
    vec2 size=shape.xy;
    #ifdef VEHICLE
    vec3 center=position;
    #else
    vec3 center=source;
    vec2 corner=position.xy;
    #endif
    vec2 aim=lamp.xy;
    float deck=${asphalt};
    vec2 slope=vec2(0.);
    float power=lamp.w;
    vec3 rgb=tint;
    bool moving=false;
    bool mirror=style>=9.;
    bool trafficSignal=(style>=4. && style<=6.) || style==10.;
    bool floorLight=mirror || style==2. || style==3. || style==6. || style==7.;
    #ifdef VEHICLE
    moving=true;
    center.x*=chassis.x;
    center.y+=style==2. ? 0. : chassis.y;
    center.z+=chassis.z*lamp.y;
    center.y+=grade.x+grade.y*center.z;
    slope=grade.y*car.zw;
    center.xz=car.xy+mat2(car.w,-car.z,car.z,car.w)*center.xz;
    aim=car.zw*lamp.y;
    if(lamp.y<0.) power*=.53+.72*state.x;
    if(lamp.y>0.) {
      float tone=fract(chassis.w*.618034);
      if(chassis.z>2.6 || tone>.83) rgb=vec3(.77,.919,1.);
      else if(tone<.33) rgb=vec3(1.,.79,.49);
    }
    if(state.y*position.x>.5){
      rgb=mix(rgb,vec3(1.,.34,.025),style==2. ? .41 : .83);
      power*=1.46;
    }
    #endif
    if(trafficSignal){
      float cycle=mod(time+lamp.z,30.);
      float lit=cycle<10.7 ? -1. : cycle<12.9 ? 0. : 1.;
      rgb=lit<0. ? vec3(.12,1.,.45) : lit==0. ? vec3(1.,.57,.055) : vec3(1.,.04,.10);
      if(!floorLight){
        center.y+=.32*lit;
        center.xz+=aim*.04;
      }
    }
    vec3 ray=cameraPosition-center;
    float range=length(ray);
    #ifdef VEHICLE
    deck+=grade.x+dot(slope,center.xz-car.xy);
    // Resolve the reflector facets up close, then let the two lenses
    // merge into the warm glow of a moving car farther down the road.
    if(style==1.){
      float soft=smoothstep(4.,29.,range);
      power*=mix(lamp.y>0. ? .235 : .49,1.,soft);
      size*=mix(.63,1.,soft);
    }
    #endif
    float incidence=dot(ray.xz,aim)/max(1.,range);
    if((!floorLight||mirror) && (moving||trafficSignal))
      power*=trafficSignal ? smoothstep(.04,.71,incidence) : smoothstep(-.12,.49,incidence);
    if(mirror){
      float h=center.y-deck;
      float eye=max(.06,cameraPosition.y-deck-dot(slope,ray.xz));
      // Image of the lamp under the road. Project onto the street exactly
      // until it reaches the edge of its pool, then let the glaze break up.
      vec2 throwVec=ray.xz*h/(eye+h);
      float reach=length(throwVec);
      power*=(1.-smoothstep(6.,20.,eye))*(1.-smoothstep(7.,21.,reach));
      power*=smoothstep(.45,1.38,reach);
      center.xz+=throwVec;
      center.y=deck+.044+dot(slope,throwVec);
      aim=throwVec/max(reach,.01);
      size.y*=.67+.081*reach;
    }
    if(range>305. || (floorLight && range>152.) || power<.001){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    if(style==5. || style==0. || style==1.) center+=ray*min(.39/max(range,.1),.08);
    vec2 side=vec2(aim.y,-aim.x);
    vec2 p=corner*size;
    vec3 world=center;
    if(floorLight){
      world.xz+=p.y*aim+p.x*side;
      world.y+=dot(slope,world.xz-center.xz);
    }else if(style==4.){
      world.xz+=p.x*side;
      world.y+=p.y;
    }else if(style==8.){
      world.y-=p.y+size.y;
      world.xz+=normalize(vec2(ray.z,-ray.x)+.00001)*p.x;
    }else{
      world+=vec3(vec4(p,.0,.0)*viewMatrix);
    }
    float fade=1.-smoothstep(35.,floorLight ? 152. : 303.,range);
    // Street lamps are off in daylight (day.y is the lamp amount from
    // the atmosphere); signals and vehicle lights stay lit. Comic
    // keeps the old permanent-dusk lamps at full strength.
    float lampAmt=mix(1.,clamp(day.y*1.2,0.,1.),real);
    if(style==0. || style==3. || style==8. || style==9.) power*=lampAmt;
    // Daylight: headlight/taillight pools on the asphalt and shop/
    // signal spill all but vanish (the sun outshines them), while
    // the lenses themselves stay on as daytime running lights and
    // brake lights. Without this every car dragged a bright pool
    // down a sunlit street at noon.
    if(style==2. || style==6. || style==7.)
      power*=mix(.06,1.,lampAmt);
    if(style==1.) power*=mix(lamp.y>0. ? .38 : .62,1.,lampAmt);
    radiance=rgb*power*(.49+.51*fade)*fade*(1.+.51*night);
    street=world.xz;
    uvLamp=corner;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`

const fragmentShader=`
  #ifdef BRUSH
  uniform sampler2D strokeSheet;
  #endif
  varying vec3 radiance;
  varying vec2 uvLamp,street;
  varying float mode;
  float broken(vec2 p){
    vec3 h=fract(vec3(p.xyx)*.1093);
    h+=dot(h,h.yzx+29.37);
    return fract((h.x+h.y)*h.z);
  }
  void main(){
    vec2 p=uvLamp;
    float k=floor(mode+.5);
    float r=dot(p,p);
    float f=1.-min(r,1.);
    float v;
    if(k>=9.){
      #ifdef BRUSH
      vec4 dry=clamp((texture2D(strokeSheet,street*vec2(.126,.337))-.5)*2.57+.5,0.,1.);
      float rough=dry.r;
      float stroke=dry.a;
      float sparkle=dry.g;
      #else
      float rough=broken(floor(street*vec2(5.,13.)));
      float stroke=broken(floor(street*vec2(7.5,2.8)));
      float sparkle=broken(floor(street*vec2(24.,33.)));
      #endif
      float hit=abs(p.x+.42*(rough-.5));
      float reflected=1.-smoothstep(.04,.68,hit);
      v=(.6*reflected+.11*f)*f*(.14+.38*stroke+.63*rough+.81*sparkle);
    }else if(k==4.){
      v=1.-smoothstep(.48,1.,r);
    }else if(k==8.){
      p.x/=.075+.925*(.5+.5*p.y);
      v=max(0.,1.-p.x*p.x);
      v=v*v*(1.-smoothstep(-.67,1.,p.y));
    }else if(k==2.||k==3.||k==6.||k==7.){
      #ifdef BRUSH
      vec4 dry=texture2D(strokeSheet,street*vec2(.135,.309));
      float wet=clamp(.97+(dry.r-.5)*.74+(dry.a-.5)*.87,.57,1.33);
      #else
      float flakes=broken(floor(street*vec2(6.,12.)));
      float band=broken(floor(street*vec2(1.4,5.7)));
      float wet=.68+flakes*.4+band*.18;
      #endif
      v=f*f*wet;
      if(k==2.) {
        // A little fan of light broadens and pales in front of each car.
        float s=p.x/(.64+.38*p.y);
        float flare=s*s+(p.y+.38)*(p.y+.38);
        v=(.21*v+.79*max(0.,1.-flare)*f*wet);
      }
    }else{
      v=.21*f*f*f+.37*exp(-18.*r)+.44*exp(-138.*r);
      v+=.074*f*exp(-190.*p.y*p.y);
    }
    gl_FragColor=vec4(radiance*v,0.);
  }
`

function addRig(ctx,geo,vehicle) {
  const {time,night,strokeSheet}=ctx.u
  const real=ctx.u.real??{value:0}, day=ctx.u.day??{value:{x:0,y:1,z:0,w:1}}
  const defines=vehicle ? {VEHICLE:1} : {}
  if(strokeSheet)defines.BRUSH=1
  const material=new ShaderMaterial({
    uniforms:{time,night,real,day,strokeSheet:strokeSheet??{value:null}},
    defines,
    vertexShader,fragmentShader,
    // Add only radiance. Even the clear corners of the bulb quad can
    // pass between the lens and the runner during a low swing.
    transparent:true,depthWrite:false,side:DoubleSide,blending:AdditiveBlending,premultipliedAlpha:true
  })
  material.forceSinglePass=true
  const mesh=new Mesh(geo,material)
  mesh.name=vehicle?'Passing light':'Street glow'
  mesh.frustumCulled=false
  mesh.userData.dynamic=true
  ctx.scene.add(mesh)
}

function vehicleRig() {
  const position=[],shape=[],lamp=[],tint=[],index=[],corner=[]
  function patch(mode,x,y,z,w,d,color,power,dx=0,dz=1) {
    const start=position.length/3
    for (let i=0;i<4;i++) {
      position.push(x,y,z)
      shape.push(w,d,mode)
      lamp.push(dx,dz,0,power)
      tint.push((color>>16)/255,((color>>8)&255)/255,(color&255)/255)
    }
    corner.push(-1,-1,1,-1,1,1,-1,1)
    index.push(start,start+1,start+2,start,start+2,start+3)
  }
  function build(ctx) {
    const geo=new InstancedBufferGeometry().setIndex(index)
    for (const [key,values,size] of [
      ['position',position,3],['shape',shape,3],['lamp',lamp,4],['tint',tint,3],['corner',corner,2]
    ]) geo.setAttribute(key,new Float32BufferAttribute(values,size))
    addRig(ctx,geo,true)
    return geo
  }
  return {patch,build}
}

function headlights(ctx,vehicles,traffic,motion) {
  const {patch,build}=vehicleRig()
  for (const side of [-1,1]) {
    const front=0xffe9bf, back=0xff1425
    patch(1,side,asphalt,.04,1.42,1.06,front,.77)
    patch(1,side,asphalt,-.04,1.12,1.03,back,.97,0,-1)
    patch(9,side,asphalt,.04,.38,2.34,front,.39)
    patch(9,side,asphalt,-.04,.33,1.72,back,.39,0,-1)
    patch(2,side,asphalt+.048,2.72,1.32,3.49,front,.22)
    patch(2,side,asphalt+.049,-1.02,.87,1.62,back,.29,0,-1)
  }
  const geo=build(ctx), {poses,active,onBridge}=traffic
  const chassis=new InstancedBufferAttribute(new Float32Array(4*vehicles.length),4)
  const car=new InstancedBufferAttribute(new Float32Array(4*vehicles.length),4)
  geo.setAttribute('car',car.setUsage(DynamicDrawUsage))
  const state=new InstancedBufferAttribute(new Float32Array(2*vehicles.length),2)
  const grade=new InstancedBufferAttribute(new Float32Array(2*vehicles.length),2)
  geo.setAttribute('grade',grade.setUsage(DynamicDrawUsage))
  geo.setAttribute('chassis',chassis.setUsage(DynamicDrawUsage))
  geo.setAttribute('state',state.setUsage(DynamicDrawUsage))
  geo.instanceCount=0
  return function submit(frustum,sphere,viewer) {
    let count=0
    for(let i=0;i<active.length;i++){
      const id=active[i]
      if(id>=vehicles.length) break
      if(!vehicles[id]) continue // own-cars fleet: native ids have no lamp rig
      const deck=onBridge(id), y=deck?.y??asphalt
      sphere.center.set(poses[id*4],y+1,poses[id*4+1])
      const range=viewer.distanceToSquared(sphere.center)
      if(range>310**2) continue
      sphere.radius=vehicles[id].d+(range<165**2 ? 7.5:2.1)
      if(!frustum.intersectsSphere(sphere)) continue
      const {w,h,d}=vehicles[id]
      car.setXYZW(count,poses[id*4],poses[id*4+1],poses[id*4+2],poses[id*4+3])
      chassis.setXYZW(count,w,h,d,id)
      grade.setXY(count,y-asphalt,deck?.rise??0)
      state.setXY(count,motion[id*2],motion[id*2+1])
      count++
    }
    geo.instanceCount=count
    if(count) for(const attr of [chassis,car,state,grade]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
}

export function optics() {
  const fixtures=nearby(310,14),vehicles=[]
  // Store each source once. Only the marks in the current view are copied
  // into the small, interleaved instance stream sent to the GPU.
  const stride=13
  let packed=new Float32Array(stride*4096),count=0
  function patch(mode,x,y,z,w,d,color,power,dx=0,dz=1,shift=0) {
    if(count===packed.length){
      const next=new Float32Array(Math.max(stride*1024,packed.length*2))
      next.set(packed)
      packed=next
    }
    packed[count++]=x
    packed[count++]=y
    packed[count++]=z
    packed[count++]=w
    packed[count++]=d
    packed[count++]=mode
    packed[count++]=dx
    packed[count++]=dz
    packed[count++]=shift
    packed[count++]=power
    packed[count++]=(color>>16)/255
    packed[count++]=((color>>8)&255)/255
    packed[count++]=(color&255)/255
  }
  let start=0
  function mark(x,y,z) {
    fixtures.add({x,y,z,start,end:count})
    start=count
  }
  return {
    auto(id,w,h,d) {
      vehicles[id]={w,h,d}
    },
    lamp(x,y,z,color) {
      patch(0,x,y,z,1.65,1.62,color,.52)
      patch(3,x,asphalt+.06,z,5.6,5.6,color,.11)
      patch(9,x,y,z,.55,3.2,color,.19)
      patch(8,x,y,z,1.8,.45*(y-asphalt),color,.035)
      mark(x,y,z)
    },
    signal(x,y,z,dx,dz,sx,sz,customPhase) {
      const offset=customPhase??phase(sx,sz,Math.abs(dz)>.5)
      patch(4,x,y,z,.154,.154,0,1.56,dx,dz,offset)
      patch(5,x,y,z,1.7,1.5,0,.8,dx,dz,offset)
      patch(10,x,y,z,.44,3.16,0,.27,dx,dz,offset)
      patch(6,x+dx,asphalt+.067,z+dz,1.32,3.1,0,.18,dx,dz,offset)
      mark(x,y,z)
    },
    shop(x,z,yaw,color,power,y) {
      const curb=y!==asphalt
      patch(7,x,y+.034,z,curb?2.46:1.9,curb?1.43:5.2,color,power,Math.sin(yaw),Math.cos(yaw))
      mark(x,y,z)
    },
    // reserve: room in the stream for this many floats of visible marks,
    // for a world that keeps adding fixtures after it is built (the glow
    // of a later fixture is its caller's to throw).
    build(ctx,{reserve=0}={}) {
      packed=packed.slice(0,count)
      if(ctx.glow)for(let i=0;i<count;i+=stride){
        const type=packed[i+5]
        if(type!==0&&type!==7)continue
        const [x,y,z]=[packed[i],packed[i+1],packed[i+2]]
        if(type===7&&y<asphalt+.1)continue
        const hue=Math.round(packed[i+10]*255)*65536+Math.round(packed[i+11]*255)*256+
          Math.round(packed[i+12]*255)
        if(type===0)ctx.glow(x,y-1.62,z,13,hue,.58)
        else ctx.glow(x,y+2.21,z,9,hue,.7)
      }
      const quad=new PlaneGeometry(2,2),geo=new InstancedBufferGeometry()
      geo.setAttribute('position',quad.attributes.position)
      geo.setIndex(quad.index)
      const stream=new InstancedInterleavedBuffer(new Float32Array(Math.max(count,reserve)),stride)
      stream.setUsage(DynamicDrawUsage)
      for(const [name,n,offset] of [['source',3,0],['shape',3,3],['lamp',4,6],['tint',3,10]])
        geo.setAttribute(name,new InterleavedBufferAttribute(stream,n,offset))
      geo.instanceCount=0
      addRig(ctx,geo,false)
      const cars=vehicles.length && headlights(ctx,vehicles,this.traffic,this.motion)
      const bounce=passingLight(ctx,this.traffic,vehicles,this.motion)
      const sphere=new Sphere(), frustum=new Frustum(), clip=new Matrix4()
      const shown=[]
      ctx.tick((_,dt,camera,player)=>{
        frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
        const viewer=camera.position
        if(cars) cars(frustum,sphere,viewer)
        if(bounce) bounce(frustum,viewer,player)
        // Each light's four marks move together, including shafts and the
        // mirrored filament. The generous near margin keeps the pool whole.
        let count=0,offset=-1,n=0
        for(const group of fixtures.visible(viewer,frustum)) for(const fixture of group){
          const {x,y,z,start,end}=fixture
          sphere.center.set(x,y,z)
          const range=viewer.distanceToSquared(sphere.center)
          sphere.radius=range<165**2 ? 14 : 5
          if(range>=310**2 || !frustum.intersectsSphere(sphere))continue
          if(count+end-start>stream.array.length)break
          // Keep an unchanged prefix on the GPU. Signals animate entirely
          // from the clock even while the camera and its view are still.
          if(offset<0 && shown[n]!==fixture)offset=count
          if(offset<0)count+=end-start
          else for(let i=start;i<end;i++) stream.array[count++]=packed[i]
          shown[n++]=fixture
        }
        shown.length=n
        geo.instanceCount=count/stride
        if(offset>=0){
          if(stream.updateRanges.length)offset=Math.min(offset,stream.updateRanges[0].start)
          stream.clearUpdateRanges()
          stream.addUpdateRange(offset,count-offset)
          stream.needsUpdate=true
        }
      })
    }
  }
}

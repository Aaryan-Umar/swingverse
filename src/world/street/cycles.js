import {BufferAttribute,DataTexture,DynamicDrawUsage,FloatType,Frustum,Matrix4,Mesh,RGBAFormat,Sphere} from 'three'
import {grid} from './map.js'
import {Cut,texels,dyes,scarf} from './cycles/cut.js'
import {prints} from './cycles/print.js'
import {riders,person} from './cycles/people.js'
import {bicycle} from './cycles/bicycle.js'
import {departures,travel} from './cycles/route.js'
import {pose} from './cycles/ride.js'
import {wheelShade} from './cycles/shade.js'

const bendDecl=/* glsl */`
attribute vec3 rig;
uniform highp sampler2D bikePose;
`
const bend=/* glsl */`
ivec2 p=ivec2(rig.y*3.,rig.x);
mat3x4 part=mat3x4(texelFetch(bikePose,p,0),texelFetch(bikePose,p+ivec2(1,0),0),
  texelFetch(bikePose,p+ivec2(2,0),0));
vec3 bind=position;
if(rig.y==${scarf}.) {
  float ripples=sin(6.34*time+position.x*11.8+rig.x);
  bind.yz+=position.x*vec2(.058*ripples,.033*ripples*wind);
}
wp=vec4(bind,1.)*part;
norm=normalize(vec4(normal,0.)*part);
if(rig.z>.5)pigment*=texelFetch(bikePose,ivec2(${dyes-1}.+rig.z,rig.x),0).rgb;
`

function models(){
  const b=new Cut()
  const spans=riders.map((d,id)=>{
    b.id=id
    return [false,true].map(near=>{
      b.near=near
      const start=b.index.length
      bicycle(b,d)
      person(b,d)
      return new Uint16Array(b.index.slice(start))
    })
  })
  return {spans,geometry:b.geometry()}
}

export function cycles(ctx){
  const borough=ctx.borough===true
  const list=departures(borough),{left,right}=grid(borough)
  const near=ctx.low?32:47,far=ctx.low?103:143
  const data=new Float32Array(texels*4*riders.length)
  const texture=new DataTexture(data,texels,riders.length,RGBAFormat,FloatType)
  texture.userData.dynamic=true
  texture.name='Cyclists • poses'
  const {geometry,spans}=models()
  const finish=/* glsl */`
    float feather=max(smoothstep(${far-27}.,${far}.,dist),
      1.-smoothstep(5.,25.,min(p.x-(${left}.),${right}.-p.x)));
    if(feather>fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))))discard;
  `
  const material=ctx.material({map:prints(),name:'Cycle couriers',dynamic:true,alphaTest:.33,
    bendDecl,bend,finish,uniforms:{bikePose:{value:texture}}})
  // Adjacent riders are over 195 m apart within each direction. Thus
  // each lane contributes one close model or at most two distant ones.
  const capacity=2*Math.max(...spans.map(([far,near])=>Math.max(far.length*2,near.length)))
  const index=new BufferAttribute(new Uint16Array(capacity),1).setUsage(DynamicDrawUsage)
  geometry.setIndex(index)
  geometry.setDrawRange(0,0)
  const mesh=new Mesh(geometry,material)
  mesh.name='Greenways • cyclists'
  mesh.userData.dynamic=true
  mesh.frustumCulled=false
  mesh.visible=false
  ctx.scene.add(mesh)
  const shade=wheelShade(ctx)
  const frustum=new Frustum(),matrix=new Matrix4(),sphere=new Sphere(),imprint=new Sphere()
  sphere.radius=1.55
  imprint.radius=5.8
  const seen=[],drawn=[]
  ctx.tick((t,dt,camera,player)=>{
    let size=0,draw=0,changed=false
    drawn.length=0
    const z=camera.position.z
    if(Math.abs(z+132)<far+4||Math.abs(z-405)<far+6||borough&&Math.abs(z-849)<far+6){
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for(const a of list){
        if(Math.abs(z-(a.street||-132))>far+6)continue
        travel(a,t,player,dt)
        if(a.x<left+4||a.x>right-4)continue
        sphere.center.set(a.x,a.ground+.92,a.z)
        const dist=camera.position.distanceToSquared(sphere.center)
        if(dist>far*far)continue
        const visible=frustum.intersectsSphere(sphere)
        if(!visible){
          // The low sun can put the shadow on screen a moment before
          // the front wheel enters the frame.
          if(dist>=73*73)continue
          imprint.center.set(a.x-1.1,a.ground,a.z+4.1)
          if(!frustum.intersectsSphere(imprint))continue
        }
        pose(a,t,data)
        if(dist<73*73)shade.add(a,data)
        if(!visible)continue
        const indices=spans[a.id][dist<near*near?1:0]
        if(indices!==seen[draw])changed=true
        seen[draw++]=indices
        drawn.push(a.id)
      }
    }
    shade.finish()
    seen.length=draw
    mesh.visible=draw>0
    if(!draw)return
    // Only drawn riders' pose rows changed; the full sheet is every
    // rider in the city. Send those rows only.
    texture.clearUpdateRanges()
    for(const id of drawn)texture.addUpdateRange(id*texels*4,texels*4)
    texture.needsUpdate=true
    for(const indices of seen){
      if(changed)index.array.set(indices,size)
      size+=indices.length
    }
    if(changed){
      index.clearUpdateRanges()
      index.addUpdateRange(0,size)
      index.needsUpdate=true
    }
    geometry.setDrawRange(0,size)
  })
}

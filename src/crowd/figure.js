import * as T from 'three'
import {aerial} from '../render/aerial.js'
import {fit,library} from './retarget.js'

// Other players' light figures: everyone not drawn as a full character
// (actors.js). Each is the person's own mesh, at its lightest level of
// detail, in their own outfit, painted by the character's own shader: the
// same face, hair, jacket, print and light as the player's. What it does
// without is an animation of its own. It is posed from frames recorded
// from the player's rig (poses.js), put onto the person's bones once
// (retarget.js) and kept as a texture: a row a frame, three texels a bone.
// So everyone of one person is one instanced draw, at the same cost
// whoever moves, and an instance carries only where it is, which way it
// faces, the two frames it is between and how far, how large it is drawn,
// its outfit and how far it has faded.
//
// A person's colours for every outfit are a texture too, a texel a vertex,
// so the outfit is the instance's and not the draw's. The denim is one
// colour a side of the leg, not its weave: no one at this size shows it.

// Triangles drawn at most for one person's figures, should their lightest
// level be heavier than it is meant to be.
const MOST=300000
// Texels across, of the texture of colours.
const WIDE=1024

function swap(source,from,to,times=1){
  const parts=source.split(from)
  if(times?parts.length-1!==times:parts.length<2)throw new Error('The character\'s shader has changed: '+from)
  return parts.join(to)
}

// The character's vertex shader (player/layers.js), posed from the texture
// of frames and placed by its instance.
export function vertexOf(source,outfits){
  source=swap(source,'attribute vec4 pigment;',/*glsl*/`
uniform highp sampler2D tones, stances;
uniform vec3 denim[${outfits*2}];
attribute float vertex;
attribute vec4 skinIndex, skinWeight;
attribute vec4 spot;     // position, yaw
attribute vec4 pose;     // frame a, frame b, mix, size
attribute vec4 wear;     // outfit, fade
varying float crowdFade;
varying vec3 denimFront, denimBack;
vec4 pigment;
mat4 crowdModel;
mat4 crowdBone(float i){
  int x=int(i+.5)*3;
  ivec2 a=ivec2(x,int(pose.x+.5)), b=ivec2(x,int(pose.y+.5));
  vec4 r0=mix(texelFetch(stances,a,0),texelFetch(stances,b,0),pose.z);
  vec4 r1=mix(texelFetch(stances,a+ivec2(1,0),0),texelFetch(stances,b+ivec2(1,0),0),pose.z);
  vec4 r2=mix(texelFetch(stances,a+ivec2(2,0),0),texelFetch(stances,b+ivec2(2,0),0),pose.z);
  return mat4(r0.x,r1.x,r2.x,0., r0.y,r1.y,r2.y,0., r0.z,r1.z,r2.z,0., r0.w,r1.w,r2.w,1.);
}`)
  source=swap(source,'#include <skinning_pars_vertex>','')
  source=swap(source,'void main(){',/*glsl*/`void main(){
  int crowdOutfit=int(wear.x+.5), crowdVertex=int(vertex+.5);
  pigment=texelFetch(tones,ivec2(crowdVertex%${WIDE},crowdOutfit*(textureSize(tones,0).y/${outfits})+crowdVertex/${WIDE}),0);
  float crowdCos=cos(spot.w)*pose.w, crowdSin=sin(spot.w)*pose.w;
  crowdModel=mat4(crowdCos,0.,-crowdSin,0., 0.,pose.w,0.,0., crowdSin,0.,crowdCos,0., spot.xyz,1.);
  crowdFade=wear.y;
  denimFront=denim[crowdOutfit*2];
  denimBack=denim[crowdOutfit*2+1];`)
  source=swap(source,'#include <skinbase_vertex>',/*glsl*/`mat4 boneMatX=crowdBone(skinIndex.x), boneMatY=crowdBone(skinIndex.y), boneMatZ=crowdBone(skinIndex.z), boneMatW=crowdBone(skinIndex.w);
  mat4 skinMatrix=skinWeight.x*boneMatX+skinWeight.y*boneMatY+skinWeight.z*boneMatZ+skinWeight.w*boneMatW;`)
  source=swap(source,'#include <skinnormal_vertex>','objectNormal=(skinMatrix*vec4(objectNormal,0.)).xyz;')
  source=swap(source,'#include <skinning_vertex>','transformed=(skinMatrix*vec4(transformed,1.)).xyz;')
  return swap(source,'modelMatrix','crowdModel',0)
}

// Its fragment shader: faded as a screen of dots, the denim as one colour
// a side, and taken by the air.
export function fragmentOf(source){
  source=swap(source,'void main(){',/*glsl*/`${aerial}
varying float crowdFade;
varying vec3 denimFront, denimBack;
void main(){
  // Faded figures thin out as a screen of dots, so they stay opaque to the
  // ink pass and never blend over the player.
  vec2 crowdCell=mod(floor(gl_FragCoord.xy),4.);
  if(crowdFade<mod(crowdCell.x*4.+crowdCell.y*7.,16.)/16.+1./32.)discard;`)
  source=swap(source,'texture2D(twill,map).rgb','denimFront')
  source=swap(source,'texture2D(twill,map+vec2(.5,0.)).rgb','denimBack')
  // The air takes them as if a third as far: a person far off stays a
  // person, where a wall that far has long gone into the haze.
  return swap(source,'gl_FragColor=vec4(max(c,vec3(.005)),0.);',
    'c=air(c,cameraPosition-toEye*.3);\n  gl_FragColor=vec4(max(c,vec3(.005)),0.);')
}

// The vertices one level of detail draws, and its index over only those.
export function lightest(geometry,index,{start,count}){
  const total=geometry.getAttribute('position').count
  const place=new Int32Array(total).fill(-1),kept=[]
  const Index=total>65535?Uint32Array:Uint16Array
  const lean=new Index(count)
  for(let i=0;i<count;i++){
    const v=index[start+i]
    if(place[v]<0){place[v]=kept.length;kept.push(v)}
    lean[i]=place[v]
  }
  const attributes={}
  for(const [name,source] of Object.entries(geometry.attributes)){
    if(name==='pigment')continue
    const size=source.itemSize,array=new source.array.constructor(kept.length*size)
    for(let i=0;i<kept.length;i++)for(let k=0;k<size;k++)array[i*size+k]=source.getComponent(kept[i],k)
    attributes[name]=new T.BufferAttribute(array,size,source.normalized)
  }
  return {kept,index:lean,attributes}
}

// The colours of only those vertices (`kept`), from a whole mesh's.
export function worn(kept,whole){
  const lean=new Float32Array(kept.length*4)
  for(let i=0;i<kept.length;i++)for(let k=0;k<4;k++)lean[i*4+k]=whole[kept[i]*4+k]
  return lean
}

// `P` is a person as actors.js prepares them (their mesh, bones, bind
// pose and levels of detail); `pigments[o]` the colours of each outfit,
// a vertex of the whole mesh each; `denim` the two colours of each
// outfit's trousers; `stances` the recorded frames ({joints, names,
// frames}); `limit` how many are drawn at once. `cut` is what lightest()
// made of the person, when the caller has it: `pigments[o]` are then the
// colours of only its vertices (worn()).
export function figures(ctx,P,{pigments,denim,stances,limit,cut=null}){
  const source=P.mesh.geometry,m=P.mesh.material
  const range=P.levels.ranges.at(-1)
  const {kept,index,attributes}=cut??lightest(source,P.levels.index.array,range)
  const triangles=range.count/3
  limit=Math.max(1,Math.min(limit,Math.floor(MOST/triangles)))
  const geometry=new T.InstancedBufferGeometry()
  for(const [name,attribute] of Object.entries(attributes))geometry.setAttribute(name,attribute)
  geometry.setAttribute('vertex',new T.BufferAttribute(Float32Array.from(kept,(_,i)=>i),1))
  geometry.setIndex(new T.BufferAttribute(index,1))
  const stride=12
  const data=new Float32Array(limit*stride)
  const buffer=new T.InstancedInterleavedBuffer(data,stride).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('spot',new T.InterleavedBufferAttribute(buffer,4,0))
  geometry.setAttribute('pose',new T.InterleavedBufferAttribute(buffer,4,4))
  geometry.setAttribute('wear',new T.InterleavedBufferAttribute(buffer,4,8))
  geometry.instanceCount=0

  // Every outfit's colours, a row or more an outfit.
  const outfits=pigments.length,rows=Math.ceil(kept.length/WIDE)
  const colours=new Float32Array(WIDE*rows*outfits*4)
  pigments.forEach((pigment,o)=>{
    if(cut)return colours.set(pigment,o*rows*WIDE*4)
    const from=pigment.array
    for(let i=0;i<kept.length;i++)for(let k=0;k<4;k++)colours[(o*rows*WIDE+i)*4+k]=from[kept[i]*4+k]
  })
  const nearest=texture=>{texture.minFilter=texture.magFilter=T.NearestFilter;texture.needsUpdate=true;return texture}
  const tones=nearest(new T.DataTexture(colours,WIDE,rows*outfits,T.RGBAFormat,T.FloatType))

  // Every frame's bones.
  const seat=P.seat??new T.Matrix4()
  const plan=fit({bones:P.bones,parents:P.parents,rest:P.bind.map(b=>new T.Matrix4().multiplyMatrices(seat,b)),
    inverses:P.mesh.skeleton.boneInverses},stances.names)
  const posed=library(plan,stances.joints,stances.names.length,stances.frames)
  const frames=nearest(new T.DataTexture(posed,plan.n*3,stances.frames,T.RGBAFormat,T.FloatType))

  const u=value=>({value})
  const uniforms={...m.uniforms,time:u(0),look:u(new T.Vector4()),motion:u(new T.Vector4()),recognition:u(new T.Vector3()),
    flow:u(new T.Vector3()),curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0)),fpBody:u(0),
    mist:ctx.u?.mist??u(new T.Vector2()),tones:u(tones),stances:u(frames),denim:u(denim)}
  delete uniforms.twill
  const material=new T.ShaderMaterial({name:'Crowd',uniforms,side:m.side,defines:{...m.defines},
    vertexShader:vertexOf(m.vertexShader,outfits),fragmentShader:fragmentOf(m.fragmentShader)})
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Crowd'
  mesh.frustumCulled=false
  mesh.castShadow=mesh.receiveShadow=false
  mesh.visible=false
  const figure={mesh,data,stride,limit,triangles,count:0,uniforms,
    commit(){
      const n=figure.count
      geometry.instanceCount=n
      mesh.visible=n>0
      if(!n)return
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,n*stride)
      buffer.needsUpdate=true
    },
    dispose(){geometry.dispose();material.dispose();tones.dispose();frames.dispose()}}
  return figure
}

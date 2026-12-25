import { BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute,
  InstancedBufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Mesh, RGBAFormat } from 'three'
import { tailor } from './clothes.js'
import { cast, boroughCount, cloth, jeans, boots, hair, skin } from './wardrobe.js'
import { Pattern, VertexArray, stride, attributes, shoulder, thigh, pelvis, chest, face } from './pattern.js'
import { pose } from './pose.js'
import { printAtlas } from './print.js'
import { frontage } from './shade.js'

const dyes=/* glsl */`
varying float pedestrian, dye, sleeve, eyeLine;
varying vec2 street;
varying vec2 mouth;
`
const bendDecl=dyes+frontage+/* glsl */`
attribute vec4 stitch;
attribute float seat;
uniform highp sampler2D castSheet;
mat3x4 pose(float joint){
  ivec2 p=ivec2(int(joint)*3,int(seat));
  return mat3x4(texelFetch(castSheet,p,0),
                texelFetch(castSheet,p+ivec2(1,0),0),
                texelFetch(castSheet,p+ivec2(2,0),0));
}
`
const bend=/* glsl */`
mat3x4 skinPose=pose(stitch.x);
if(stitch.z>.0001)skinPose=skinPose*(1.-stitch.z)+pose(stitch.y)*stitch.z;
vec3 bindPoint=position;
vec4 lids=texelFetch(castSheet,ivec2(58,int(seat)),0);
pedestrian=lids.w;
eyeLine=(position.y-lids.y)/lids.z;
mouth=vec2(0.);
if(surface.x==11.&&surface.y>.05&&surface.y<.07&&position.z>.044){
  vec4 expression=texelFetch(castSheet,ivec2(59,int(seat)),0);
  float x=abs(position.x)/lids.z;
  if(x>.53&&x<3.94){
    // Lead a glance with the eyes. Leave the frames and cheeks still.
    if(abs(eyeLine)<1.){
      bindPoint.y=mix(position.y,lids.y,lids.x);
      vUv.x-=.0031*expression.z;
    }else if(eyeLine>1.&&eyeLine<2.42){
      bindPoint.y+=.0041*expression.w*(1.+.29*sign(position.x));
    }
  }
  if(eyeLine< -2.184){
    float corner=smoothstep(.16,1.63,x)*(1.-smoothstep(1.73,2.92,x));
    float smile=corner*expression.y;
    float jaw=expression.x*(1.-smoothstep(1.06,3.01,x));
    float lower=step(eyeLine,-3.82);
    bindPoint.y+=.005*smile+jaw*(.001-.013*lower);
    bindPoint.z-=.003*jaw*lower;
    mouth=vec2(expression.x,x);
  }
}
bool elbow=(stitch.x==10.||stitch.x==13.)&&stitch.z>.009&&stitch.z<.991;
if(stitch.x==0.&&position.y<.939){
  // Let the lower corners of the coat lag behind the hips.
  vec4 motion=texelFetch(castSheet,ivec2(60,int(seat)),0);
  float ease=1.-smoothstep(.66,.933,position.y);
  bindPoint.x+=motion.z*ease;
  bindPoint.z+=motion.w*ease*position.x;
}
wp=vec4(bindPoint,1.)*skinPose;
if(elbow){
  // Two blended joint matrices shorten the radius across a tight bend.
  // Restore a little volume at the elbow, keeping a crease on the inside.
  vec2 arm=texelFetch(castSheet,ivec2(60,int(seat)),0).xy;
  vec3 v=vec3(position.x-sign(position.x)*arm.x,0.,position.z);
  vec3 radial=vec4(v,0.)*skinPose;
  float ease=length(v)*arm.y/max(.001,length(radial))-1.;
  wp+=radial*clamp(ease,0.,.614)*(.57-.33*sign(v.z));
}
norm=normalize(vec4(normal,0.)*skinPose);
street=toStreet(wp.xz);
dye=stitch.w;
sleeve=(stitch.x>=9.&&stitch.x<=13.&&stitch.x!=11.)?1.:0.;
pigment*=texelFetch(castSheet,ivec2(48+int(stitch.w),int(seat)),0).rgb;
`

// Read the same pool of coloured air as the film pass, a little above
// head height on the window side of the figure.
const colour=dyes+/* glsl */`
uniform highp sampler3D boroughLight;
vec3 shop(vec3 p){
  vec2 a=p.xz-vec2(12.,84.)-street*1.51;
  vec2 pos=.5+(.1*a+.2125*clamp(a,-224.,224.))/vec2(304.,384.);
  float y=log(1.+max(0.,p.y+29.2)/17.)*(8.25/29.);
  return texture(boroughLight,vec3(pos,y)).rgb;
}
// A fold opens into two tapered planes. Draw in the unposed cutting
// pattern, so the marks bend and turn with the cloth.
vec2 tuck(vec2 q,float nib){
  float taper=smoothstep(-.048,.048,q.x);
  float fold=max(q.y-.48*q.x,-q.y-.238*q.x)-.012+.042*nib;
  float crease=1.-smoothstep(-.019,.007,fold);
  float ridge=1.-smoothstep(.001,.013,abs(fold-.011));
  return vec2(crease,ridge*(.61+.28*sign(q.y)))*taper;
}
`

const finish=/* glsl */`
if((k==9||k==11)&&paint>.001&&dist<35.){
  int fabric=int(dye+.5);
  bool skin=k==11||fabric==${skin};
  bool hair=fabric==${hair};
  float nib=(b.r-.5)*.25+chisel*.23+(b.g-.5)*.11;
  float across=dot(street,n.xz);
  float along=dot(vec2(street.y,-street.x),n.xz);
  float up=n.y+nib;
  vec2 pleat=vec2(0.);
  if(fabric==${jeans} || sleeve>.5){
    vec2 joint=sleeve>.5 ? vec2(vBoard.z,vBoard.y-1.09) : vec2(-vBoard.z,vBoard.y-.516);
    joint.y+=.031*vBoard.x+.254*(abs(vBoard.x)-(sleeve>.5?.186:.092));
    pleat=tuck(joint,nib)*.78+tuck(vec2(joint.x-.019,joint.y+.029+.191*joint.x),-nib)*.43;
  }else if(fabric==${cloth}&&vBoard.y<1.44){
    // Diagonal pull of the coat from the armhole to the side seam.
    vec2 side=vec2(abs(vBoard.x)-.119,vBoard.y-1.233+.042*vBoard.x);
    pleat=tuck(vec2(side.x,side.y-.66*side.x),nib)*.68;
  }
  up+=dot(pleat,vec2(-.19,.31));
  // Two broken planes, one under the awning and one facing the street.
  // A narrow band of lost colour between them describes the arm turn.
  float glassLight=-.82*across+.48*up+.29*along+nib;
  float blueLight=.53*across+.83*up-.31*along;
  float window=smoothstep(.39,.59,glassLight);
  float sky=smoothstep(.33,.63,blueLight);
  float turn=smoothstep(.32,.86,edge+.74*nib);
  float crest=smoothstep(.56,.86,edge+.53*nib);
  float spark=smoothstep(.72,.89,blueLight+.19*turn);
  float sunSide=bright*smoothstep(-.12,.27,sunDot+nib);
  float high=smoothstep(.035,1.35,vBoard.y);
  float value=dot(base,vec3(.28,.56,.16));
  float key=.58+.42*high;
  vec3 ink=lit*(.56+high*.10+.17*sky+.18*window+.28*sunSide);
  ink+=.15*(lit-vec3(dot(lit,vec3(.28,.56,.16))));
  ink-=vec3(.024,.017,.017)*night;
  vec3 signLight=shop(p);
  vec3 amber=vec3(.495,.221,.092)+signLight*vec3(.82,.88,.82);
  vec3 cobalt=mix(vec3(.41,.52,.82),vec3(.23,.42,.906),night);
  float glaze=hair?1.28:skin?.62:1.;
  vec3 shade=amber*window*(.068+.217*base+.083*turn)*(.37+.63*night);
  shade+=cobalt*sky*(.054+.169*base+.074*turn);
  // Slivers of sky skip across knuckles, upturned cuffs and hair.
  vec3 scuff=cobalt*spark*(.046+.116*turn);
  float warmEdge=crest*smoothstep(-.38,.47,glassLight+.22*up);
  scuff+=amber*warmEdge*(.24+.07*value)*(.49+.51*night);
  scuff+=vec3(.28,.14,.055)*sunSide*(crest+.19*turn);
  scuff+=(.092*cobalt+.062*base)*pleat.y*(.43+.57*sky);
  if(hair){
    // The lighter printed locks catch a streak of reflected glass.
    float comb=smoothstep(.59,.95,mark.r+nib);
    float flash=1.-smoothstep(.034,.193,abs(up+.27*across-.52));
    scuff+=mix(cobalt,amber,window)*(.038+.093*comb)*flash;
  }
  if(fabric==${boots}&&vBoard.y<.16){
    // Worn leather holds a short reflection across the toe.
    float polish=1.-smoothstep(.029,.161,abs(up+.31*across-.62));
    scuff+=polish*smoothstep(.064,.164,vBoard.z)*(.157*cobalt+.059*amber);
  }
  if(skin){
    // Lift the cheek and bridge of the nose while keeping the eyes
    // and painted mouth in shadow.
    float cheek=smoothstep(-.24,.11,up+.21*across);
    ink+=base*vec3(.123,.078,.06)*(.63+cheek);
    shade*=.35+.85*value;
    if(k==11){
      float socket=smoothstep(.011,.021,abs(vBoard.x))*(1.-smoothstep(.051,.069,abs(vBoard.x)));
      float blush=1.-smoothstep(.15,1.22,abs(eyeLine+1.86-6.1*abs(vBoard.x)));
      ink+=base*vec3(.103,.049,.027)*blush*socket;
      scuff+=vec3(.273,.205,.149)*smoothstep(.657,.86,mark.g)*socket;
      // The drop of the jaw reveals a narrow warm sliver behind the lip.
      if(mouth.x>.07&&mouth.y<1.47){
        float line=eyeLine+3.811;
        float voice=smoothstep(.069,.54,mouth.x)*(1.-smoothstep(.44,1.38,mouth.y));
        float inside=1.-smoothstep(.039,.096,abs(line+.021));
        ink=mix(ink,vec3(.118,.058,.131),voice*inside);
        float teeth=1.-smoothstep(.008,.038,abs(line-.044));
        ink+=vec3(.572,.394,.296)*voice*teeth;
      }
    }
  }
  vec3 result=ink+(shade+scuff*glaze)*key*grip*(1.-.49*sunSide);
  result*=1.-.21*pleat.x;
  lit=mix(lit,result,paint*(1.-smoothstep(10.,35.,dist)));
}
// A sliver of reflected sky along the top of the spectacles. Leave
// the pupil visible even as the head turns towards the camera.
if(k==5&&glow>.2&&glow<.22&&paint>.001){
  if(eyeLine<mix(-.5,.33,paint))discard;
  lit=mix(lit,vec3(.59,.67,.89),.41*paint);
}
// Keep the opaque pass when the camera passes through a figure.
if(pedestrian<.999){
  float stipple=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.005837))));
  if(pedestrian<stipple)discard;
}
`

// One instanced dress form on distant sidewalks. Keep the separate hands,
// knees and profile of the shoes so the walk still reads at twenty pixels.
function outline(){
  const b=new Pattern(false)
  for(const s of [-1,1]){
    const l=thigh(s),u=shoulder(s),x=s*.094,z=s*.178
    b.loft(jeans,y=>y<.55?l+1:l,4,[
      [.103,.064,.078,0,x],[.528,.082,.091,.013,x],[.82,.105,.111,0,x],[.98,.116,.127,0,x]
    ],{bottom:false,top:false})
    b.loft(boots,l+2,4,[[.012,.07,.158,.067,x],[.136,.066,.091,.011,x]],{bottom:false})
    b.loft(cloth,y=>y<1.12?u+1:u,4,[
      [.77,.047,.058,0,z],[1.09,.072,.078,0,z],[1.405,.088,.088,0,z]
    ],{bottom:false})
  }
  b.loft(cloth,y=>y<1?pelvis:chest,6,[
    [.866,.205,.156],[1.15,.183,.132],[1.378,.218,.156],[1.491,.102,.085]
  ],{bottom:false})
  b.loft(skin,face,6,[[1.47,.06,.058],[1.55,.082,.098,.023],[1.69,.092,.112,.012]],{bottom:false,top:false})
  b.loft(hair,face,6,[
    [1.642,.101,.118,.008],[1.734,.104,.12],[1.786,.063,.073]
  ],{bottom:false,shape(p,i,s,c){if(i===0)p.y+=c*.064}})
  return b.finish()
}

function figures(ctx,material,name,geometry,id,data,instanced){
  const attr=instanced?InstancedBufferAttribute:BufferAttribute
  geometry.setAttribute('seat',new attr(id,1))
  for(const [key,size,offset] of attributes){
    geometry.setAttribute(key,new InterleavedBufferAttribute(data,size,offset))
  }
  const mesh=new Mesh(geometry,material)
  mesh.name='Sidewalk • '+name
  mesh.frustumCulled=false
  mesh.userData.dynamic=true
  mesh.visible=false
  ctx.scene.add(mesh)
  return mesh
}

function paletteRow(a,row,buffer,t){
  const base=row*256
  for(let i=0;i<a.dyes.length;i++){
    const n=a.dyes[i], at=base+192+i*4
    buffer[at]=((n>>16)&255)/255
    buffer[at+1]=((n>>8)&255)/255
    buffer[at+2]=(n&255)/255
  }
  const r=cast[a.design].head
  const blink=1-Math.min(1,Math.abs((t+a.seed*.93)%(3.05+a.seed%16*.104)-.122)*9.75)
  buffer[base+232]=.955*blink
  buffer[base+233]=1.55+.077*r
  buffer[base+234]=.017*r
  buffer[base+235]=a.coverage??1
  const feet=pose(a,t,buffer,base)
  const voice=a.voice??0,seed=a.seed,sin=Math.sin
  const phrase=t*(12.712+seed%3)+seed*3.47
  const rest=sin(seed*1.41+t*1.739)
  buffer[base+236]=voice*Math.max(0,.419+.338*sin(phrase)+.239*sin(phrase*1.551))
  buffer[base+237]=.329+.4*rest+.279*voice
  buffer[base+238]=.51*rest+.381*sin(t*2.93+seed)+(a.notice||0)*(a.lookSide||0)
  buffer[base+239]=.36*sin(t*2.11+seed)+.56*voice+.295*(a.notice||0)
  buffer[base+240]=cast[a.design].shoulder
  buffer[base+241]=a.scale
  const step=a.role==='walk'?sin(6.283185*a.phase-.768):0
  buffer[base+242]=.022*step+.009*rest
  buffer[base+243]=.125*step+.046*sin(t*2.763+seed)
  return feet
}

// Each close-range drawing uses the same interleaved layout but different
// topology. Reserve a few slots and only upload a complete drawing when
// someone enters the frame. Most frames change only the pose texture.
function close(ctx,material,near,start,count){
  const designs=ctx.crossing===true?cast:cast.slice(0,boroughCount)
  const models=designs.map((_,i)=>tailor(i,near))
  const max=Math.max(...models.map(m=>m.data.length/stride))
  const capacity=count*Math.max(...models.map(m=>m.index.length))
  const slots=Array.from({length:count},(_,i)=>({seat:start+i,design:-1,current:null}))
  const seat=new Uint8Array(count*max)
  slots.forEach((s,i)=>seat.fill(s.seat,i*max,(i+1)*max))
  const data=new InterleavedBuffer(new VertexArray(count*max*stride),stride).setUsage(DynamicDrawUsage)
  const geometry=new BufferGeometry()
  const index=new BufferAttribute(new Uint16Array(capacity),1).setUsage(DynamicDrawUsage)
  geometry.setIndex(index)
  geometry.setDrawRange(0,0)
  const mesh=figures(ctx,material,near?'Pedestrians':'Passers-by',geometry,seat,data,false)
  return function update(buffer,t,actors,begin,end,shade){
    mesh.visible=end>begin
    if(!mesh.visible)return
    let changed=false,upload=false
    for(const slot of slots){
      if(!slot.current)continue
      const i=actors.indexOf(slot.current,begin)
      if(i<0||i>=end){
        slot.current=null
        changed=true
      }
    }
    for(let i=begin;i<end;i++){
      const a=actors[i]
      let slot=slots.find(s=>s.current===a)
      if(!slot){
        slot=slots.find(s=>!s.current&&s.design===a.design)??slots.find(s=>!s.current)
        slot.current=a
        changed=true
      }
      if(slot.design!==a.design){
        const offset=(slot.seat-start)*max*stride
        const src=models[a.design].data
        data.array.set(src,offset)
        data.addUpdateRange(offset,src.length)
        slot.design=a.design
        upload=true
      }
      shade(a,paletteRow(a,slot.seat,buffer,t),i)
    }
    if(upload)data.needsUpdate=true
    if(changed||upload){
      let size=0
      for(const slot of slots){
        if(!slot.current)continue
        const pattern=models[slot.design].index,base=(slot.seat-start)*max
        for(let i=0;i<pattern.length;i++)index.array[size++]=pattern[i]+base
      }
      geometry.setDrawRange(0,size)
      index.addUpdateRange(0,size)
      index.needsUpdate=true
    }
  }
}

function distance(ctx,material,start,count) {
  const form=outline(),geometry=new InstancedBufferGeometry()
  const id=Uint8Array.from({length:count},(_,i)=>start+i)
  const data=new InterleavedBuffer(form.data,stride)
  geometry.setIndex(new BufferAttribute(form.index,1))
  geometry.instanceCount=0
  const mesh=figures(ctx,material,'Down the avenue',geometry,id,data,true)
  return function update(buffer,t,actors,begin,end,shade){
    geometry.instanceCount=end-begin
    mesh.visible=end>begin
    for(let i=begin;i<end;i++){
      const a=actors[i]
      shade(a,paletteRow(a,start+i-begin,buffer,t),i)
    }
  }
}

export function company(ctx){
  // A map may draw more of its crowd further off (ctx.crowdTiers).
  const [first,second,third]=ctx.crowdTiers?.(ctx.low)??(ctx.low?[4,13,28]:[6,21,40])
  const count=first+second+third
  const data=new Float32Array(256*count)
  const texture=new DataTexture(data,64,count,RGBAFormat,FloatType)
  texture.name='Sidewalk • gestures and dyes'
  const material=ctx.material({name:'Walking colours',map:printAtlas(),dynamic:true,
    uniforms:{castSheet:{value:texture}},alphaTest:0,bendDecl,bend,finish})
  material.fragmentShader=colour+material.fragmentShader
  const front=close(ctx,material,true,0,first)
  const middle=close(ctx,material,false,first,second)
  const back=distance(ctx,material,first+second,third)
  const near=(ctx.low?9:14)**2,medium=(ctx.low?32:49)**2
  function update(t,actors,shade){
    let a=0,b=0
    while(a<first&&a<actors.length&&actors[a].distance<near)a++
    b=a
    while(b<a+second&&b<actors.length&&actors[b].distance<medium)b++
    const c=Math.min(b+third,actors.length)
    front(data,t,actors,0,a,shade)
    middle(data,t,actors,a,b,shade)
    back(data,t,actors,b,c,shade)
    if(c){
      // Only the first c rows hold actors; the sheet is 64xcount float
      // texels, so a full upload is ~69 KB a frame for a street with a
      // handful of walkers. Send the used rows only.
      texture.clearUpdateRanges()
      if(c<count)for(let row=0;row<c;row++)texture.addUpdateRange(row*256,256)
      texture.needsUpdate=true
    }
    return c
  }
  return {count,update}
}

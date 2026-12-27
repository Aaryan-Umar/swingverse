import * as T from 'three'
import {V,rng,smooth} from './atelier.js'

// A single batch of tiny, two-tone drops, stretched along their velocity.
// World positions keep the spray behind a swimmer turning through the river.
const capacity=84
function batch(root,u) {
  const shape=new T.BufferGeometry()
  const loc=new T.BufferAttribute(new Float32Array(capacity*12),3).setUsage(T.DynamicDrawUsage)
  const arc=new T.BufferAttribute(new Float32Array(capacity*16),4).setUsage(T.DynamicDrawUsage)
  const uv=[],idx=[]
  for(let i=0;i<capacity;i++) {
    const n=i*4
    uv.push(0,-1,-1,.28,0,1,1,.21)
    idx.push(n,n+2,n+1,n,n+3,n+2)
  }
  shape.setAttribute('position',loc)
  shape.setAttribute('arc',arc)
  shape.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  shape.setIndex(idx)
  shape.setDrawRange(0,0)
  const ink=new T.ShaderMaterial({
    name:'River spray',uniforms:{night:u.night},side:T.DoubleSide,
    vertexShader:/* glsl */`
      attribute vec4 arc;
      varying float light;
      void main(){
        vec4 p=viewMatrix*vec4(position,1.);
        vec2 v=(mat3(viewMatrix)*arc.xyz).xy;
        float speed=length(v);
        vec2 d=v/max(speed,.001);
        p.xy+=arc.w*(vec2(d.y,-d.x)*uv.x+uv.y*d*min(3.8,1.+speed*.65));
        light=.46+.42*uv.y-.36*uv.x;
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:/* glsl */`
      uniform float night;
      varying float light;
      void main(){
        vec3 low=mix(vec3(.48,.58,.83),vec3(.23,.28,.53),night);
        vec3 high=mix(vec3(1.15,.97,.88),vec3(.57,.72,.94),night);
        gl_FragColor=vec4(mix(low,high,smoothstep(.36,.48,light)),1.);
      }
    `
  })
  const mesh=new T.Mesh(shape,ink)
  mesh.name='Drops from sleeves and laces'
  mesh.frustumCulled=false
  mesh.visible=false
  root.add(mesh)
  const pool=Array.from({length:capacity},()=>({p:V(),v:V(),age:1}))
  let cursor=0
  function add(p,v,r) {
    const a=pool[cursor]
    cursor=(cursor+1)%capacity
    a.age=0
    a.p.copy(p)
    a.v.copy(v)
    a.r=r
  }
  function step(dt,water,reset) {
    let next=0
    if(reset)cursor=0
    for(const a of pool){
      if(reset) a.age=1
      if(a.age>=.5)continue
      a.age+=dt
      a.p.addScaledVector(a.v,dt)
      a.v.y-=dt*14
      if(a.p.y<water-.006){a.age=1;continue}
      const r=a.r*(1-smooth(.19,.5,a.age))
      for(let i=0;i<4;i++,next++){
        loc.setXYZ(next,a.p.x,a.p.y,a.p.z)
        arc.setXYZW(next,a.v.x,a.v.y,a.v.z,r)
      }
    }
    mesh.visible=next>0
    shape.setDrawRange(0,6*next/4)
    loc.needsUpdate=arc.needsUpdate=true
  }
  return {add,step}
}

export function droplets(root,bones,feet,u) {
  const tap=batch(root,u)
  const damp=u.damp.value
  const points=['middle_03_l','middle_03_r','foot_l','foot_r','head'].map(name=>({
    joint:bones.find(b=>b.name===name),p:V(),v:V(),before:V(),last:-1
  }))
  const speed=V()
  let rand,submerged=false,leave=0,water=0
  const spray={active:false,update}

  function shed(point,n,impulse,drip=false) {
    const {p,v}=point
    for(let i=0;i<n;i++){
      const w=.11+.33*rand()
      speed.set(v.x*w+(rand()-.5)*2.4,.38+rand()*impulse,v.z*w+(rand()-.5)*2.4)
      tap.add(p,speed,(.003+.008*rand())*(drip?.72:1))
    }
  }

  function update(t,dt,reset,action) {
    if(reset||!rand) {
      rand=rng(91213)
      leave=-20
      submerged=false
      for(const q of points) q.last=-2
    }
    const swim=action?.mode==='swim'
    if(swim) water=action.water??root.position.y+.72
    if(submerged && !swim) leave=t
    const drying=t-leave
    // Rain-wet sheen: weather.w is street wetness; the suit takes
    // a partial varnish in rain even without a swim.
    const rainWet=Math.min(.55,(u.weather?.value?.w??0)*.55)
    damp.set(swim ? water : action?.water??-1e4,
      swim ? 1 : Math.max(1-smooth(.15,5.5,drying),rainWet))
    spray.active=swim||drying<5.5
    if(swim||drying<.33) for(const [i,pt] of points.entries()){
      const {p,v,before}=pt
      p.setFromMatrixPosition(pt.joint.matrixWorld)
      if(dt>0 && (submerged||!swim)) {
        v.subVectors(p,before).multiplyScalar(1/dt)
        if(swim) {
          const offset=i<2?0:i<4?.04:0
          const h=water-offset
          const down=before.y>h && p.y<=h
          const up=p.y>h && before.y<=h
          if((down||up) && i!==4 && t-pt.last>.085 && action.age>.16) {
            pt.last=t
            if(i<2 && down)feet.stroke=i===0 ? 1 : -1
            const force=smooth(.32,2.7,Math.abs(v.y))
            p.y=water+.005
            shed(pt,i<2 ? 3+Math.floor(force*(down?9:4)) : 3,.73+1.42*force)
            p.setFromMatrixPosition(pt.joint.matrixWorld)
          }
        } else if(p.y>water && (submerged||rand()<.24*(1-drying/.33))) {
          shed(pt,submerged?4:1,1.04,true)
        }
      }
      before.copy(p)
    }
    if(swim||drying<.9||reset)tap.step(dt,water,reset)
    submerged=swim
  }
  return spray
}

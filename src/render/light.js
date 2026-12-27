import {surfaceOffset} from './offset.js'
import * as T from 'three'
import {aerial} from './aerial.js'
import {shadowCode} from './shadows.js'
import {paper} from './paper.js'
import {frameBlock} from './frame.js'
import vert from './wash.vert?raw'
import frag from './wash.frag?raw'

export function paintStudio(ctx) {
  const u=ctx.u
  // A stage that already has the sheet (a worker's stand-in) keeps it.
  u.strokeSheet??={value:paper()}
  const array=()=>Array.from({length:6},()=>new T.Vector4())
  u.lightCount={value:0}
  u.lantern={value:array()}
  u.flare={value:array()}
  const lights=[]
  ctx.light=(x,y,z,radius,color,intensity=1)=>{
    const c=new T.Color(color).convertLinearToSRGB()
    lights.push({p:new T.Vector3(x,y,z),radius,c,intensity,rank:0})
    ctx.glow(x,y,z,Math.max(6.1,radius*1.78),color,intensity*.57)
  }
  // Only the six nearest lights reach the shader. Keep them in order as the
  // list is read, instead of sorting every light in the city each frame.
  const nearest=[]
  ctx.tick((t,dt,camera,p)=>{
    nearest.length=0
    for(const s of lights){
      const rank=s.rank=s.p.distanceToSquared(p)/(s.radius+.2)
      if(nearest.length===6&&rank>=nearest[5].rank)continue
      let i=Math.min(nearest.length,5)
      while(i>0&&nearest[i-1].rank>rank){nearest[i]=nearest[i-1];i--}
      nearest[i]=s
    }
    const n=u.lightCount.value=nearest.length
    for(let i=0;i<n;i++){
      const {c,intensity,p,radius}=nearest[i]
      u.lantern.value[i].set(p.x,p.y,p.z,1/(radius*radius))
      u.flare.value[i].set(c.r,c.g,c.b,intensity)
    }
  })
  // The values every surface shares go to the graphics card once a frame
  // in one block. A capture build can keep the plain uniforms (?plain) to
  // compare the two pictures; so does a driver that fails the block's test.
  const plain=typeof __CAPTURE__!=='undefined'&&__CAPTURE__&&typeof location!=='undefined'&&
    new URLSearchParams(location.search).has('plain')
  const block=ctx.frame=plain?null:frameBlock(ctx)
  if(ctx.look)ctx.look.shared=block?block.units?2:1:0
  const fragmentShader=frag.replace('/* aerial */',aerial).replace('/* shadows */',shadowCode)
  ctx.material=({side=T.DoubleSide,map,transparent=false,depthWrite=!transparent,aerial:override,
    alphaTest=.42,opacity=1,bendDecl='',bend='',finish='',dynamic=false,uniforms={},name=''}={})=>{
    const defines={FACETS:1}
    if (dynamic)defines.IN_MOTION=1
    if(map){
      defines.CARD=1
      if(transparent)defines.CARD_TRANSPARENT=1
      // Up to 16x anisotropy on oblique surfaces (rendering-skill
      // guidance), capped by the device; streets and facades stay
      // sharp at grazing angles instead of smearing.
      if(map.anisotropy===1)map.anisotropy=ctx.low?2:
        Math.min(16,ctx.renderer.capabilities.getMaxAnisotropy())
    }
    if(u.weave)defines.SURFACES=1
    const mat=new T.ShaderMaterial({
      name,defines,side,depthWrite,transparent,vertexColors:true,
      uniforms:{...u,card:{value:map},cutoff:{value:alphaTest},coverage:{value:opacity},...uniforms},
      vertexShader:vert.replace('/* bend declarations */',bendDecl).replace('/* bend */',bend),
      fragmentShader:(override?frag.replace('/* aerial */',override).replace('/* shadows */',shadowCode):fragmentShader)
        .replace('/* finish */',()=>finish)
    })
    // A surface that brings its own value for a shared name keeps them all.
    if(block&&!Object.keys(uniforms).some(key=>block.names.has(key))){
      mat.onBeforeCompile=block.compile
      mat.onBeforeRender=block.before
    }
    mat.userData.cutoutMap=map
    mat.userData.cutoff=alphaTest
    return mat
  }
}

// Spots of deep shade where soles and ironwork meet the roof.
export function contacts(ctx){
  const spots=[],spotGeo=new T.PlaneGeometry(2,2).rotateX(-Math.PI*.5)
  const cast=new T.ShaderMaterial({
    depthWrite:false, transparent:true, ...surfaceOffset(ctx),
    vertexShader:`
      varying vec2 disc;varying float density;
      attribute float weight;
      void main(){
        density=weight;
        disc=uv*2.-1.;
        gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 disc; varying float density;
      void main(){
        float a=1.-smoothstep(.03,1.,dot(disc,disc));
        gl_FragColor=vec4(.043,.025,.102,density*a*a);
      }`
  })
  ctx.contact=(x,y,z,w,d,alpha=.45,yaw=0)=>{spots.push({x,y,z,w,d,alpha,yaw})}
  const mat=new T.Matrix4(),scale=new T.Vector3()
  function set(mesh,i,x,y,z,w,d,angle){
    mat.makeRotationY(angle).scale(scale.set(w,1,d)).setPosition(x,y+.007,z)
    mesh.setMatrixAt(i,mat)
  }
  // A map that builds its ground in pieces after the load lays each
  // piece's resting shade the same way: seven numbers a spot, x, y, z,
  // w, d, alpha and yaw. The mesh is the caller's to add and dispose.
  ctx.restingShade=list=>{
    const n=list.length/7,geo=new T.PlaneGeometry(2,2).rotateX(-Math.PI*.5)
    const mesh=new T.InstancedMesh(geo,cast,n),weight=new Float32Array(n)
    for(let i=0;i<n;i++){
      const [x,y,z,w,d,alpha,yaw]=list.subarray(7*i,7*i+7)
      set(mesh,i,x,y,z,w,d,yaw)
      weight[i]=alpha
    }
    geo.setAttribute('weight',new T.InstancedBufferAttribute(weight,1))
    mesh.renderOrder=-1
    mesh.computeBoundingSphere()
    return mesh
  }
  return ()=>{
    const feetGeo=spotGeo.clone()
    const mesh=new T.InstancedMesh(spotGeo,cast,spots.length)
    mesh.name='Resting shade'
    const weight=new Float32Array(spots.length)
    spots.forEach(({x,y,z,w,d,alpha,yaw},i)=>{
      set(mesh,i,x,y,z,w,d,yaw)
      weight[i]=alpha
    })
    spotGeo.setAttribute('weight',new T.InstancedBufferAttribute(weight,1))
    mesh.renderOrder=-1
    if(spots.length)ctx.scene.add(mesh)
    spots.length=0
    const prints=new T.InstancedMesh(feetGeo,cast,3)
    prints.name='Foot contacts'
    const pressure=new T.InstancedBufferAttribute(new Float32Array(3),1)
    feetGeo.setAttribute('weight',pressure)
    prints.frustumCulled=false
    ctx.scene.add(prints)
    return actor=>{
      prints.visible=!!actor && actor.root.visible && (actor.action==null || ['land','ground'].includes(actor.action.mode))
      if(!prints.visible)return
      const pos=actor.root.position,angle=actor.root.rotation.y
      set(prints,0,pos.x,pos.y,pos.z,.6,.42,angle)
      pressure.setX(0,.37)
      for(let i=0;i<2;i++){
        const {x,y,z}=actor.feet[i]
        set(prints,1+i,x,pos.y,z,.128,.26,angle)
        pressure.setX(1+i,.84*Math.max(.07,1.-Math.abs(y-pos.y)*7))
      }
      pressure.needsUpdate=prints.instanceMatrix.needsUpdate=true
    }
  }
}

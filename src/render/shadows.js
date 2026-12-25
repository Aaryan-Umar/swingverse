import * as T from 'three'
import {inPortions} from './portions.js'

// All maps share a basis. A point can lie hundreds of metres down a
// ray from its caster. Selecting the map in light space keeps the fixed
// projections stationary through camera cuts.
export const shadowCode = /* glsl */`
uniform highp sampler2DShadow solar_city, solar_core, solar_roofs, solar_actor;
uniform mat3 solar_axes;
uniform vec4 solar_cityEye, solar_coreEye, solar_roofsEye, solar_actorEye;
uniform vec3 solar_cityScale, solar_coreScale, solar_roofsScale, solar_actorScale;
uniform int solar_active;
uniform bool solar_low, solar_expanded;
uniform float solar_skew;

float solar_pcf(highp sampler2DShadow depthMap, vec3 p, float radius) {
  if (solar_low) return texture(depthMap,p);
  // Same four taps as before (no extra cost at any quality tier), but on a
  // grid rotated ~26.6 degrees: an axis-aligned 2x2 box aliases along
  // diagonal shadow edges, the rotated kernel is near-isotropic and reads
  // noticeably smoother on eaves and street furniture.
  vec2 r=vec2(radius)/vec2(textureSize(depthMap,0));
  vec2 a=vec2(.8944,.4472)*r, b=vec2(-.4472,.8944)*r;
  return .25*(texture(depthMap,p+vec3( a,0.))+
              texture(depthMap,p+vec3(-a,0.))+
              texture(depthMap,p+vec3( b,0.))+
              texture(depthMap,p+vec3(-b,0.)));
}

vec3 solar_project(vec3 q, vec3 offset, vec4 eye, vec3 scale) {
  return (q-eye.xyz+offset*eye.w)*scale+vec3(.5,.5,0.);
}

float solar_edge(vec3 p) {
  vec2 e=abs(p.xy-.5);
  return smoothstep(.474,.498,max(e.x,e.y));
}

// The city map covers the air between buildings too. Project a camera
// ray once, then advance in texture space for one depth comparison per tap.
// jitter is a fraction of the first step (.5 samples the midpoints).
#ifndef SOLAR_SHAFT_TAPS
  #define SOLAR_SHAFT_TAPS 8
#endif
vec3 solar_lightSpace(vec3 v) {
  vec3 q=solar_axes*v;
  q.y+=solar_skew*q.x;
  return q;
}

float solar_transmit(vec3 p) {
  vec3 e=abs(p-.5);
  float outside=smoothstep(.474,.498,max(max(e.x,e.y),e.z));
  return mix(texture(solar_city,p),1.,outside);
}

float solar_air(vec3 wp) {
  vec3 p=solar_lightSpace(wp)-solar_cityEye.xyz;
  return solar_transmit(p*solar_cityScale+vec3(.5,.5,0.));
}

float solar_shafts(vec3 eye, vec3 unitRay, float distanceM, float jitter) {
  vec3 p=(solar_lightSpace(eye)-solar_cityEye.xyz)*solar_cityScale+vec3(.5,.5,0.);
  vec3 stride=solar_lightSpace(unitRay)*solar_cityScale*(distanceM/float(SOLAR_SHAFT_TAPS));
  p+=stride*jitter;
  float visible=0.;
  for (int i=0;i<SOLAR_SHAFT_TAPS;i++) {
    visible+=solar_transmit(p);
    p+=stride;
  }
  return visible/float(SOLAR_SHAFT_TAPS);
}

float sunlit(vec3 wp, vec3 worldNormal, out float sky) {
  sky=1.;
  if (solar_active==0) return 1.;
  vec3 q=solar_lightSpace(wp), n=solar_lightSpace(worldNormal);
  if (n.z<0.) n=-n;
  // The polygon offset at bake time accounts for the larger of the two
  // depth slopes. Cover the other axis on diagonal faces here. Leaving the
  // bias tiny on flat roofs keeps the long evening shadows at their feet.
  vec3 offset=n*(.055+1.3*min(abs(n.x),abs(n.y)));
  vec3 p=solar_project(q,offset,solar_roofsEye,solar_roofsScale);
  float edge=solar_edge(p);
  float value=1.;
  if (edge<1. && p.z>0. && p.z<1.) value=solar_pcf(solar_roofs,p,.5);
  if (edge>0. && solar_expanded) {
    p=solar_project(q,offset,solar_coreEye,solar_coreScale);
    float fringe=solar_edge(p);
    if (fringe<1. && p.z>0. && p.z<1.)
      value=mix(value,solar_pcf(solar_core,p,.42),edge);
    edge*=fringe;
  }
  if (edge>0.) {
    p=solar_project(q,offset,solar_cityEye,solar_cityScale);
    float outer=solar_edge(p);
    if (outer<1. && p.z>0. && p.z<1.)
      value=mix(value,mix(solar_pcf(solar_city,p,.42),1.,outer),edge);
  }
  sky=value;
  if (solar_active>1) {
    p=solar_project(q,1.95*n+vec3(0.,0.,.12),solar_actorEye,solar_actorScale);
    if (p.z>0. && p.z<1. && all(lessThan(abs(p.xy-.5),vec2(.497)))) {
      float silhouette=solar_pcf(solar_actor,p,.51);
      value=min(value,silhouette);
    }
  }
  return value;
}

float sunlit(vec3 wp, vec3 worldNormal) {
  float sky;
  return sunlit(wp,worldNormal,sky);
}
`

function makeMap(ctx, name, nx, ny, type=T.UnsignedIntType) {
  const {renderer,u}=ctx
  const limit=renderer.capabilities.maxTextureSize
  const factor=Math.min(ctx.low ? .5 : 1,limit/nx,limit/ny)
  nx=Math.floor(nx*factor)
  ny=Math.floor(ny*factor)
  const depthTexture=new T.DepthTexture(nx,ny,type)
  depthTexture.name=name
  depthTexture.minFilter=depthTexture.magFilter=T.LinearFilter
  depthTexture.compareFunction=T.LessEqualCompare
  const target=new T.WebGLRenderTarget(nx,ny,{depthTexture,format:T.RedFormat})
  const camera=new T.OrthographicCamera()
  const skew=u.solar_skew.value
  const eye=new T.Vector4(), scale=new T.Vector3()
  u[name]={value:depthTexture}
  u[name+'Eye']={value:eye}
  u[name+'Scale']={value:scale}

  function frame(width,height,depth,rows) {
    // World extensions are selected after materials receive their uniform
    // references. Set the final size before the first GPU allocation.
    // Without an explicit row count, fit the rows to the frame's aspect:
    // the roofs map held 2816 rows for a 112x60 m frame (2.1 cm texels
    // against 2.7 across) and the core 3072 for 960x672. Isotropic texels
    // keep the same PCF footprint in both axes for ~12 MB less depth.
    // Explicit rows (the city map's extra vertical samples) and frames
    // taller than the map keep their size.
    const fit=Math.min(ny,Math.round(nx*height/width))
    const h=rows ? Math.floor(rows*factor) : fit
    if (target.height!==h) {
      target.setSize(nx,h)
      depthTexture.dispose()
      depthTexture.image.height=h
    }
    Object.assign(camera,{left:-width/2,right:width/2,top:height/2,bottom:-height/2,near:0,far:depth})
    camera.updateProjectionMatrix()
    camera.projectionMatrix.elements[1]=skew*camera.projectionMatrix.elements[5]
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    scale.set(1/width,1/height,-1/depth)
    eye.w=Math.max(width/nx,height/h)
  }

  function draw(casters,center,distance) {
    camera.position.copy(center).addScaledVector(caster(u),distance)
    camera.lookAt(center)
    camera.updateMatrixWorld()
    // The view translation is the negative light-space eye position.
    const m=camera.matrixWorldInverse.elements
    eye.set(-m[12],-m[13]-skew*m[12],-m[14],eye.w)
    const active=renderer.getRenderTarget()
    const face=renderer.getActiveCubeFace(), mip=renderer.getActiveMipmapLevel()
    const clear=renderer.autoClear
    try {
      renderer.autoClear=false
      if (!target.depthTexture) target.depthTexture=depthTexture
      renderer.setRenderTarget(target)
      renderer.clearDepth()
      renderer.render(casters,camera)
    } finally {
      renderer.setRenderTarget(active,face,mip)
      renderer.autoClear=clear
    }
  }
  // A static bake only needs to retain its depth texture. Detach it before
  // freeing the framebuffer and its otherwise unused colour attachment.
  function releaseTarget() {
    target.depthTexture=null
    target.dispose()
  }
  return {camera,depthTexture,frame,draw,releaseTarget}
}

// Keep references to the real transforms and GPU buffers. This scene never
// updates them itself. In particular the small moving pass reuses the exact
// skeleton and bind matrices without traversing the rest of the scene.
// after: what to call after each draw, if anything.
function casters(root,material,staticOnly,after) {
  const pass=new T.Scene()
  pass.matrixWorldAutoUpdate=false
  root.traverseVisible(o=>{
    if (!o.isMesh || !o.castShadow || (staticOnly && o.userData.dynamic)) return
    const mat=o.customDepthMaterial ??
      (Array.isArray(o.material) ? o.material.map(material) : material(o.material))
    let proxy
    if (o.isSkinnedMesh) {
      // A figure may cast from a lighter geometry of its own (player/shade.js).
      proxy=new T.SkinnedMesh(o.userData.shadow ?? o.geometry,mat)
      proxy.bindMatrix=o.bindMatrix
      proxy.bindMatrixInverse=o.bindMatrixInverse
      proxy.skeleton=o.skeleton
      proxy.frustumCulled=false
      // The render list still asks for a sort centre when culling is off.
      // Avoid a full CPU skin of the character just to sort a single draw.
      proxy.boundingSphere=new T.Sphere()
    } else if (o.isInstancedMesh) {
      proxy=new T.InstancedMesh(o.geometry,mat,0)
      proxy.instanceMatrix=o.instanceMatrix
      proxy.count=o.count
      proxy.boundingSphere=o.boundingSphere
    } else {
      proxy=new T.Mesh(o.geometry,mat)
    }
    proxy.matrixWorld=o.matrixWorld
    if (after) proxy.onAfterRender=after
    pass.add(proxy)
  })
  return pass
}

// Fit the whole playable volume, including the tallest crowns. A larger
// district grows the outer footprint at bake time. The two smaller fixed
// projections keep the same texel density on the starting roofs and towers.
function cityFrame({shapes=[],u,borough,crossing}) {
  const wide=borough===true || crossing===true
  const lo=new T.Vector3(wide ? -931 : -357,-22.2,crossing===true ? -1272 : -135)
  const hi=wide ? new T.Vector3(955,460,1219) : new T.Vector3(381,460,553)
  for (const {tag,x,y,z,w,h,d,yaw=0} of shapes) {
    if (tag!=='building' && tag!=='ground') continue
    const c=.5*Math.abs(Math.cos(yaw)),s=.5*Math.abs(Math.sin(yaw))
    const dx=c*w+s*d, dz=c*d+s*w
    lo.x=Math.min(lo.x,x-dx)
    lo.y=Math.min(lo.y,y-h*.5)
    lo.z=Math.min(lo.z,z-dz)
    hi.x=Math.max(hi.x,x+dx)
    hi.y=Math.max(hi.y,y+h*.5)
    hi.z=Math.max(hi.z,z+dz)
  }
  return fit(lo,hi,u)
}

// The direction the baked shadows are cast from: the sun, unless a world
// sets its own (u.shadowSun) to cast them from higher in the sky while the
// surfaces and the sky keep the hour of the evening.
const caster=u=>(u.shadowSun??u.sun).value

// The light's view of a box of the world, lo to hi.
export function fit(lo,hi,u) {
  const sun=caster(u)
  const right=new T.Vector3(0,1,0).cross(sun).normalize()
  const up=new T.Vector3().crossVectors(sun,right).addScaledVector(right,u.solar_skew.value)
  const span=hi.clone().sub(lo)
  const extent=v=>Math.abs(v.x)*span.x+Math.abs(v.y)*span.y+Math.abs(v.z)*span.z
  const padded=v=>32*Math.ceil(extent(v)/(.94*32))
  return {
    center:hi.add(lo).multiplyScalar(.5),
    width:padded(right), height:padded(up),
    depth:Math.max(1536,extent(sun)+320)
  }
}

export function makeShadows(ctx) {
  const {u,scene}=ctx
  // Align the two busiest city directions with the texture grid. A slight
  // shear keeps the long horizontal eaves on a single row while vertical
  // lines stay on a single column. This removes the visible sawtooth along
  // the ends of shadows without increasing map size or filtering detail.
  const sun=u.sun.value
  u.solar_skew={value:sun.y*sun.x/sun.z}
  // Even at a two-kilometre range the 16-bit city depth increment is much
  // smaller than a city texel. Keep 24-bit depth for foreground contacts.
  const core=makeMap(ctx,'solar_core',4096,3072,T.UnsignedShortType)
  const city=makeMap(ctx,'solar_city',4096,1536,T.UnsignedShortType)
  const roofs=makeMap(ctx,'solar_roofs',4096,2816,T.UnsignedShortType) // 16-bit like core/city: step << texel
  const actor=makeMap(ctx,'solar_actor',1024,1024)
  actor.frame(3.2,3.2,2560)
  u.solar_active={value:0}
  u.solar_axes={value:new T.Matrix3()}
  u.solar_low={value:!!ctx.low}
  u.solar_expanded={value:false}

  const plain=new T.MeshDepthMaterial({
    side:T.DoubleSide,colorWrite:false,
    polygonOffset:true,polygonOffsetFactor:1.52,polygonOffsetUnits:3
  })
  const cutouts=new Map()
  function material(m) {
    const {cutoutMap,cutoff=.42}=m.userData
    if (!cutoutMap || cutoff<=0) return plain
    if (!cutouts.has(m)) {
      const depth=plain.clone()
      depth.map=cutoutMap
      depth.alphaTest=cutoff
      cutouts.set(m,depth)
    }
    return cutouts.get(m)
  }

  // part: a streamed world may bake only its 'core' or its 'roofs' map,
  // to spread the work over two frames. Without it both are baked.
  function bake(part) {
    const sun=caster(u)
    scene.updateMatrixWorld()
    const blocks=casters(scene,material,true,ctx.portions ? inPortions() : null)
    // A streamed world frames its own maps around the player.
    const own=ctx.shadowFrame?.()
    const bounds=own?.core??cityFrame(ctx)
    const front=bounds.depth/2+sun.dot(bounds.center)
    // All detail levels use the same depth interval. Distant towers can
    // still cast through the nearby patch, even at the edge of the city.
    // A streamed world's outer map keeps its own, to reach its far end.
    function capture(map,{center,width,height,depth},rows,alone=false) {
      map.frame(width,height,alone ? depth : bounds.depth,rows)
      map.draw(blocks,center,(alone ? depth/2+sun.dot(center) : front)-sun.dot(center))
      map.releaseTarget()
    }
    const expanded=own ? true : ctx.borough===true || ctx.crossing===true
    if (part!=='roofs') capture(core,expanded && !own ? cityFrame({u}) : bounds)
    if (part!=='core') capture(roofs,own?.roofs??{center:new T.Vector3(12,-5,1.5),width:112,height:60})
    if (own) {
      // The whole of a streamed world is baked once; the near maps follow.
      if (own.city && part!=='roofs') {
        capture(city,own.city,own.city.rows,true)
        u.solar_city.value=city.depthTexture
      }
    } else if (expanded) {
      // The opposite shore and the river share the existing outer pass.
      // Extra vertical samples keep its sunset shadows sharp across water.
      capture(city,bounds,ctx.crossing===true ? 2048 : undefined)
      u.solar_city.value=city.depthTexture
    } else {
      // The inner map covers the entire scene here. Reuse it for rays and
      // surface lighting so the outer framebuffer is never allocated.
      u.solar_city.value=core.depthTexture
      u.solar_cityEye.value.copy(u.solar_coreEye.value)
      u.solar_cityScale.value.copy(u.solar_coreScale.value)
    }
    u.solar_axes.value.setFromMatrix4(core.camera.matrixWorldInverse)
    u.solar_expanded.value=expanded
    u.solar_active.value=1
    // Use an initialized comparison texture even before the player arrives.
    u.solar_actor.value=roofs.depthTexture
  }

  let subject, silhouette
  const center=new T.Vector3()
  function update(player) {
    if (!u.solar_active.value) return
    if (!player?.root.visible || u.night?.value>=.999) {
      u.solar_active.value=1
      return
    }
    if (subject!==player.root) {
      subject=player.root
      silhouette=casters(subject,material,false)
    }
    subject.updateMatrixWorld()
    center.setFromMatrixPosition(subject.matrixWorld)
    center.y+=.9
    actor.draw(silhouette,center,5)
    u.solar_actor.value=actor.depthTexture
    u.solar_active.value=2
  }

  function dispose() {
    for (const pass of [core,city,roofs,actor]) {
      pass.releaseTarget()
      pass.depthTexture.dispose()
    }
    for (const depth of cutouts.values()) depth.dispose()
    plain.dispose()
  }
  return {bake,update,dispose}
}

import * as T from 'three'

// Planar reflection for the PC grade (full quality + Real only, extra.w):
// the actual scene rendered mirrored about the ground plane into a
// quarter-resolution target, sampled screen-space by glass towers and
// wet puddles in wash.frag. The mirrored pass uses a silhouette
// override (flat tint by height, lit-window hash, discard below the
// plane) so it costs one cheap draw of the visible city instead of a
// second full shading pass; it runs every second frame and only while
// the camera is low enough for reflections to read. Lower quality
// levels and Comic never enable it (planarAmt stays 0), and the
// quality governor sheds it with extra.w.
export function planar(ctx){
  const u=ctx.u
  u.planarTex={value:new T.DataTexture(new Uint8Array([0,0,0,0]),1,1)}
  u.planarTex.value.needsUpdate=true
  u.planarAmt={value:0}
  u.viewport={value:new T.Vector2(1,1)}
  const renderer=ctx.renderer
  if(!renderer?.setRenderTarget)return
  const W=512,H=288
  const target=new T.WebGLRenderTarget(W,H)
  target.texture.name='PC grade · planar reflection'
  const mirrorCam=new T.PerspectiveCamera()
  const override=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{planeY:{value:0},night:u.night,day:u.day},
    vertexShader:`
      varying vec3 wp;
      void main(){
        vec4 w=modelMatrix*
          #ifdef USE_INSTANCING
            instanceMatrix*
          #endif
          vec4(position,1.);
        wp=w.xyz;
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader:`
      uniform float planeY,night;
      uniform vec4 day;
      varying vec3 wp;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        if(wp.y<planeY)discard;
        vec3 dx=dFdx(wp),dy=dFdy(wp);
        vec3 n=normalize(cross(dx,dy));
        float dayAmt=smoothstep(-.04,.38,day.x);
        vec3 base=mix(vec3(.16,.18,.30),vec3(.42,.46,.56),dayAmt);
        base=mix(base,vec3(.05,.07,.14),night);
        float hgt=clamp((wp.y-planeY)/160.,0.,1.);
        base*=0.75+0.45*hgt;
        base*=0.7+0.3*abs(n.y);
        // Lit windows on vertical faces, denser after dark.
        if(abs(n.y)<0.5){
          vec2 grid=vec2((wp.x+wp.z)*0.32,wp.y*0.28);
          vec2 cell=floor(grid);
          float lit=step(0.86-0.25*night,hash(cell));
          float pane=step(abs(fract(grid.x)-.5),.3)*step(abs(fract(grid.y)-.5),.32);
          base+=vec3(1.,.72,.42)*lit*pane*(0.10+0.65*night);
        }
        gl_FragColor=vec4(base,1.);
      }`})
  let frame=0
  const size=new T.Vector2()
  ctx.tick((t,dt,camera,p)=>{
    const on=(u.extra?.value?.w??0)>0.001
    if(!on||!camera||camera.position.y>420){u.planarAmt.value=0;return}
    renderer.getDrawingBufferSize(size)
    u.viewport.value.copy(size)
    // Every second frame: reflections tolerate the lag, the frame
    // budget does not tolerate a second city draw at full rate.
    if((frame++&1)===1)return
    const planeY=Math.min(p?.y??camera.position.y,camera.position.y-1.2)
    override.uniforms.planeY.value=planeY
    // Mirror the camera about the horizontal plane: position flips,
    // pitch/roll invert, yaw keeps. Build from the camera's basis.
    camera.updateMatrixWorld()
    const m=camera.matrixWorld.elements
    const pos=new T.Vector3(m[12],2*planeY-m[13],m[14])
    const fwd=new T.Vector3(-m[8],m[9],-m[10]).normalize()
    const up=new T.Vector3(m[4],-m[5],m[6]).normalize()
    mirrorCam.position.copy(pos)
    mirrorCam.up.copy(up)
    mirrorCam.lookAt(pos.clone().add(fwd))
    mirrorCam.fov=camera.fov;mirrorCam.aspect=camera.aspect
    mirrorCam.near=camera.near;mirrorCam.far=camera.far
    mirrorCam.updateProjectionMatrix();mirrorCam.updateMatrixWorld()
    const active=renderer.getRenderTarget()
    const prevOverride=ctx.scene.overrideMaterial
    const prevAmt=u.planarAmt.value
    u.planarAmt.value=0 // never sample the target being written
    try{
      ctx.scene.overrideMaterial=override
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000,0)
      renderer.clear()
      renderer.render(ctx.scene,mirrorCam)
    }finally{
      ctx.scene.overrideMaterial=prevOverride
      renderer.setRenderTarget(active)
    }
    u.planarTex.value=target.texture
    u.planarAmt.value=1
    void prevAmt
  })
}

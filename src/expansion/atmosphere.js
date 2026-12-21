import * as T from 'three'

// Dynamic visual-only weather and a 15-minute day/night cycle starting at
// sunset. Pure state machine (unit-tested) plus precipitation meshes and
// uniform application. No physics coupling: Nathan asked visual-only.
export const DAY_SECONDS = 900
export const PROFILES = {
  clear:{rain:0,snow:0,fog:.04,wind:.16,cloud:.14},
  rain:{rain:.78,snow:0,fog:.24,wind:.36,cloud:.78},
  storm:{rain:1,snow:0,fog:.34,wind:.88,cloud:1},
  fog:{rain:0,snow:0,fog:1,wind:.1,cloud:.62},
  snow:{rain:0,snow:1,fog:.42,wind:.3,cloud:.82},
  wind:{rain:0,snow:0,fog:.07,wind:1,cloud:.34}
}
const clamp01 = v => Math.min(1,Math.max(0,v))
const smooth = (a,b,v) => { const t = clamp01((v-a)/(b-a)); return t*t*(3-2*t) }

export function sunAt(phase) {
  // phase 0 sunset, .25 midnight, .5 sunrise, .75 noon.
  const elevation = -Math.sin(Math.PI*2*phase)*.92
  const azimuth = Math.PI*(.82+phase*1.72)
  const horizontal = Math.sqrt(Math.max(.02,1-elevation*elevation))
  const sun = new T.Vector3(Math.cos(azimuth)*horizontal,elevation,Math.sin(azimuth)*horizontal).normalize()
  const night = smooth(.07,-.2,elevation)
  const day = smooth(-.06,.42,elevation)
  const lamp = clamp01(night+.55*smooth(.16,-.02,elevation))
  return {phase,elevation,sun,night,day,lamp,moon:night}
}

function rng(seed) {
  let s = seed>>>0 || 1
  return () => { s = (s*1664525+1013904223)>>>0; return s/4294967296 }
}

export function createAtmosphereState(seed = 20261220) {
  const random = rng(seed)
  let phase = 0, kind = 'clear', timer = 95+random()*90
  let flash = 0, flashTimer = 5, wet = 0, snowCover = 0
  const now = {...PROFILES.clear}
  const pick = () => {
    const r = random()
    return r<.34?'clear':r<.55?'rain':r<.65?'storm':r<.78?'fog':r<.89?'snow':'wind'
  }
  return {
    get phase(){ return phase },
    get kind(){ return kind },
    step(dt,settings) {
      if (settings.sky === 'cycle') phase = (phase+dt/DAY_SECONDS)%1
      else {
        const target = {day:.75,sunset:0,night:.25}[settings.sky] ?? 0
        let delta = ((target-phase+.5)%1+1)%1-.5
        phase = (phase+Math.sign(delta)*Math.min(Math.abs(delta),dt/24)+1)%1
      }
      if (settings.weather === 'auto') {
        timer -= dt
        if (timer <= 0) { kind = pick(); timer = 150+random()*130 }
      } else kind = settings.weather
      const target = PROFILES[kind] || PROFILES.clear
      const ease = 1-Math.exp(-dt/9)
      for (const k in now) now[k] += (target[k]-now[k])*ease
      wet = clamp01(wet+dt*(now.rain>.25?.025:-.006))
      snowCover = clamp01(snowCover+dt*(now.snow>.25?.012:-.004))
      flash = Math.max(0,flash-dt*3.4)
      if (kind === 'storm') {
        flashTimer -= dt
        if (flashTimer <= 0) { flash = 1; flashTimer = 3.5+random()*10 }
      }
      const sun = sunAt(phase)
      return {...now,kind,phase,wet,snowCover,flash,...sun,
        lamp:clamp01(Math.max(sun.lamp,now.rain*.75,now.fog*.7))}
    }
  }
}

function precipitation(ctx) {
  const make = (count,snow) => {
    const seeds = new Float32Array(count*3), ends = new Float32Array(count)
    const random = rng(snow?777:333)
    for (let i=0;i<count;i++) {
      seeds[i*3] = (random()-.5)*110
      seeds[i*3+1] = random()*62
      seeds[i*3+2] = (random()-.5)*110
      ends[i] = i%2
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(seeds,3))
    geo.setAttribute('aEnd',new T.BufferAttribute(ends,1))
    geo.boundingSphere = new T.Sphere(new T.Vector3(),1e6)
    const uniforms = {uTime:{value:0},uCentre:{value:new T.Vector3()},
      uWind:{value:.2},uAmount:{value:0},uNight:{value:0}}
    const mat = new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
      vertexShader:`
        attribute float aEnd;
        uniform float uTime,uWind;
        uniform vec3 uCentre;
        varying float vFade;
        void main(){
          vec3 box=vec3(110.,62.,110.);
          vec3 p=position;
          ${snow
            ? 'p.y-=uTime*3.6; p.x+=sin(uTime*1.3+position.y)*1.6+uTime*uWind*3.;'
            : 'p.y-=uTime*42.; p.x+=uTime*uWind*9.;'}
          p=mod(p,box)-box*.5;
          vec3 world=uCentre+vec3(p.x,p.y+24.,p.z);
          ${snow ? '' : 'world+=vec3(uWind*.55,1.25,0.)*aEnd;'}
          vFade=1.-smoothstep(34.,58.,length(p.xz));
          vec4 mv=viewMatrix*vec4(world,1.);
          gl_Position=projectionMatrix*mv;
          ${snow ? 'gl_PointSize=clamp(90./max(1.,-mv.z),1.,5.);' : ''}
        }`,
      fragmentShader:`
        uniform float uAmount,uNight;
        varying float vFade;
        void main(){
          ${snow ? 'vec2 q=gl_PointCoord-.5; if(dot(q,q)>.25)discard;' : ''}
          vec3 colour=mix(vec3(.82,.88,.96),vec3(.45,.55,.75),uNight);
          gl_FragColor=vec4(colour,uAmount*vFade*${snow?'.85':'.42'});
        }`})
    const object = snow ? new T.Points(geo,mat) : new T.LineSegments(geo,mat)
    object.frustumCulled = false
    object.renderOrder = 40
    ctx.scene.add(object)
    return {object,uniforms,count}
  }
  const rain = make(ctx.low?5000:14000,false)
  const snow = make(ctx.low?3600:10000,true)
  return {rain,snow}
}

export function createAtmosphere(ctx,settings,lights) {
  const state = createAtmosphereState()
  const precip = precipitation(ctx)
  let current = state.step(0,settings)
  let elapsed = 0
  ctx.renderer.toneMapping = T.ACESFilmicToneMapping
  ctx.scene.fog = new T.FogExp2(0x8fa3b8,0)
  const fogColour = new T.Color(), dayFog = new T.Color(0x9db4c8),
    nightFog = new T.Color(0x10182e), greyFog = new T.Color(0x8b96a2)

  function step(dt) {
    elapsed += dt
    current = state.step(dt,settings)
    return current
  }
  function frame(camera) {
    const a = current, u = ctx.u
    const real = settings.style === 'real' ? 1 : 0
    if (u.real) u.real.value = real
    if (u.weather) u.weather.value.set(a.rain,a.snow,a.fog,a.wet)
    if (u.storm) u.storm.value.set(a.wind,a.cloud,a.flash,a.snowCover)
    if (u.day) u.day.value.set(a.elevation,a.lamp,a.moon,.8+.45*a.day+a.flash*.7)
    u.sun.value.copy(a.sun)
    u.dusk.value = a.night
    // Keep canyon shade at dusk, remove it at noon.
    u.night.value = Math.max(a.night,Math.min(u.night.value,.88)*(1-a.day))
    u.wind.value = Math.min(1.35,u.wind.value+a.wind*.45)
    u.paint.value = real ? .86 : 1
    if (lights) {
      lights.sunLight.position.copy(a.sun).multiplyScalar(600)
      lights.sunLight.intensity = .25+2.1*a.day+a.flash*2.4
      lights.sunLight.color.setHSL(.09+.03*a.day,.55-.3*a.day,.62)
      lights.hemi.intensity = .32+.75*a.day+a.flash*.8
      lights.hemi.color.setHSL(.62,.35,.35+.35*a.day)
    }
    ctx.renderer.toneMappingExposure = .92+.28*a.day+a.flash*.55
    fogColour.copy(dayFog).lerp(nightFog,a.night).lerp(greyFog,Math.max(a.fog,a.cloud*.45))
    ctx.scene.fog.color.copy(fogColour)
    ctx.scene.fog.density = a.fog*.0022+a.rain*.00055+a.snow*.0008
    const qualityScale = {full:1,trim:.72,lean:.45,bare:.25}[ctx.quality?.name] ?? 1
    for (const [system,amount] of [[precip.rain,a.rain],[precip.snow,a.snow]]) {
      system.object.visible = amount > .015
      system.uniforms.uTime.value = elapsed
      system.uniforms.uCentre.value.copy(camera.position)
      system.uniforms.uWind.value = a.wind
      system.uniforms.uAmount.value = amount
      system.uniforms.uNight.value = a.night
      const count = Math.floor(system.count*qualityScale/2)*2
      system.object.geometry.setDrawRange(0,count)
    }
    return a
  }
  return {step,frame,get current(){ return current },state}
}

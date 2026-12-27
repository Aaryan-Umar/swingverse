import * as T from 'three'

// Dynamic visual-only weather and a 15-minute day/night cycle starting at
// sunset. Pure state machine (unit-tested) plus precipitation meshes and
// uniform application. No physics coupling: Nathan asked visual-only.
//
// Realism model, in brief:
// - Every weather channel crossfades on its own time constant (cloud
//   builds first and clears last, rain starts/stops faster, fog is
//   slowest), so no state ever pops, in auto or manual switching.
// - Wind is a gusting signal (lulls and fronts), not a constant, and it
//   slowly veers; precipitation slant/drift follow the gusting wind.
// - Lightning is a schedule of strikes, each 1-4 return strokes a few
//   tens of ms apart (or a soft distant sheet flash), at irregular
//   exponential intervals, gated by how stormy it actually is yet.
// - Wetness and snow cover accumulate/melt at rates that depend on
//   intensity, daylight and cloud, so puddles and snow linger and fade
//   gradually after the weather that made them has gone.
// - Fog colour is the sky's horizon colour (same palette as sky.js),
//   desaturated by cloud/fog and lifted by lightning, so distance,
//   sky and scene fog agree instead of meeting at a grey wall.
export const DAY_SECONDS = 900
export const PROFILES = {
  clear:{rain:0,snow:0,fog:.04,wind:.16,cloud:.14},
  rain:{rain:.78,snow:0,fog:.24,wind:.36,cloud:.78},
  storm:{rain:1,snow:0,fog:.34,wind:.88,cloud:1},
  fog:{rain:0,snow:0,fog:1,wind:.1,cloud:.62},
  snow:{rain:0,snow:1,fog:.42,wind:.3,cloud:.82},
  wind:{rain:0,snow:0,fog:.07,wind:1,cloud:.34}
}
// Per-channel crossfade time constants in seconds, [onset, clearing].
// Cloud leads on the way in and lingers on the way out; fog is slowest
// both ways. Exponential easing: ~63% in one tau, ~95% in three, never
// overshoots, and a mid-transition switch just retargets smoothly.
export const TRANSITION_TAU = {
  rain:[6,9], snow:[7,10], fog:[16,20], wind:[5,8], cloud:[13,22]
}
const clamp01 = v => Math.min(1,Math.max(0,v))
const smooth = (a,b,v) => { const t = clamp01((v-a)/(b-a)); return t*t*(3-2*t) }

export function easeChannel(current,target,dt,tau) {
  const t = target > current ? tau[0] : tau[1]
  return current + (target-current)*(1-Math.exp(-Math.max(0,dt)/t))
}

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

// How much light the hour gives the real lights and the exposure
// (pure, unit-tested). `real` is 1 in Real style, 0 in Comic.
// Sunset is the trap: at elevation 0 the old sun term
// smooth(-.03,.35,elev) is ~0.02, so Real got a ~0.07 directional,
// 0.29 hemisphere and 0.93 exposure — a city lit by almost nothing,
// while Comic's painted ambient carried it. The sun term is now
// shaped (pow .5) so a low sun still rakes, and Real alone gets a
// dusk lift to hemisphere and exposure that fades by mid-morning and
// is gone at midnight, so Real noon and night are unchanged and
// Comic's sunset keeps its painted hemisphere/exposure. The mirror
// problem is Comic noon: the full physical sun (2.1) plus hemisphere
// (1.02) blows standard materials (NPCs, props) out against the
// controlled painted city, so Comic alone trims sun/hemi as the sun
// climbs (comicDay, same .06-.50 elevation ramp as sky/wash) —
// exactly 0 at sunset, so the evening painting is untouched.
export function comicDayAt(elevation=0) {
  return smooth(.06,.50,elevation)
}
export function lightingAt({elevation=0,day=0,night=0,cloud=0,flash=0}={},real=0) {
  const dusk = 1-smooth(.02,.42,Math.abs(elevation+.03))
  const sunAmt = Math.pow(smooth(-.03,.35,elevation),.5)
  const comicDay = comicDayAt(elevation)*(1-real)
  return {
    dusk, sunAmt, comicDay,
    sunIntensity:(.16*night+2.3*sunAmt*(1-cloud*.62)+flash*2.6)
      *(1-.16*comicDay),
    hemiIntensity:(.26+.8*day*(1-cloud*.4)+flash*.95
      +real*dusk*.40*(1-cloud*.5))*(1-.08*comicDay),
    exposure:.92+.28*day+flash*.4+real*dusk*.24
  }
}

// --- Sun -> moon directional handover (pure) ---------------------------
// The one directional light used to swap at elevation -.02: position
// flipped to the opposite azimuth and colour jumped warm orange to
// blue in a single frame, at an intensity (~0.14) still high enough
// for standard-material shadows/highlights to visibly pop. Now the
// handover blends over a twilight band keyed to `night`: moonAmt is
// 0 until night .18 (sun at the horizon, so the sunset painting is
// untouched), 1 by night .92 (elevation ~-.15, before full night),
// smoothstepped between. It is a pure function of state, so sunrise
// unwinds the exact same path and scrubbing the manual sky settings
// back and forth cannot stick or snap. Endpoints are the old values
// exactly: noon/sunset sun, midnight moon (opposite azimuth, .55 up).
// The direction slerps (not nlerps: the raw lerp vector shrinks
// near the crossover, which whips the normalised direction through
// ~30deg/s there; slerp holds a near-constant few deg/s) high
// overhead where the horizontal components cancel, and intensity
// dips at the crossover (neither body dominates; the hemisphere
// carries) to hide what shadow sweep remains.
// Lightning is exempt from the dip: a flash punches through at any
// point in the band. Colour lerps in RGB, not HSL — hue .07 -> .63
// would pass through green at the midpoint.
const hslToRgb = (h,s,l) => {
  const c = (1-Math.abs(2*l-1))*s
  const x = c*(1-Math.abs((h*6)%2-1)), m = l-c/2
  const seg = [[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]]
  return seg[Math.floor(h*6)%6].map(v => v+m)
}
const MOON_COLOUR = hslToRgb(.63,.45,.72)
export function directionalAt({sun={x:0,y:1,z:0},elevation=0,night=0,flash=0}={}) {
  const moonAmt = smooth(.18,.92,clamp01(night))
  const norm = v => { const l = Math.hypot(v[0],v[1],v[2]) || 1
    return [v[0]/l,v[1]/l,v[2]/l] }
  const sunDir = norm([sun.x,sun.y,sun.z])
  const moonDir = norm([-sun.x,.55,-sun.z])
  const dot = Math.min(1,Math.max(-1,
    sunDir[0]*moonDir[0]+sunDir[1]*moonDir[1]+sunDir[2]*moonDir[2]))
  const angle = Math.acos(dot), sin = Math.sin(angle)
  const direction = sin < 1e-6
    ? norm(sunDir.map((v,i) => v+(moonDir[i]-v)*moonAmt))
    : sunDir.map((v,i) => (Math.sin((1-moonAmt)*angle)*v
        +Math.sin(moonAmt*angle)*moonDir[i])/sin)
  const climb = smooth(0,.6,elevation)
  const sunColour = hslToRgb(.07+.05*climb,.72-.45*climb,.60)
  const colour = sunColour.map((v,i) => v+(MOON_COLOUR[i]-v)*moonAmt)
  const dip = 1-.55*4*moonAmt*(1-moonAmt) // .45 at the crossover
  const intensityScale = dip+(1-dip)*clamp01(flash)
  return {moonAmt,direction,colour,intensityScale}
}

function rng(seed) {
  let s = seed>>>0 || 1
  return () => { s = (s*1664525+1013904223)>>>0; return s/4294967296 }
}

// --- Wind: gusts and veer (pure) -------------------------------------
// Multi-octave deterministic gust signal in 0..1. The power shaping
// gives real lulls and occasional fronts instead of a sine wobble
// around a constant; periods run from ~1.3s chop to ~17s fronts.
export function gustAt(t) {
  const n = .5 + .5*(Math.sin(t*.37) + .6*Math.sin(t*.91+1.7)
    + .35*Math.sin(t*2.13+4.1) + .18*Math.sin(t*4.7+.6))/2.13
  return clamp01(Math.pow(clamp01(n),1.6)*1.18)
}
// Effective wind for a profile base (0..1) under a gust (0..1). A calm
// profile barely moves even in a gust; a storm base swings from a
// working breeze in the lull to well past 1 in a front.
export function effectiveWind(base,gust) {
  return Math.min(1.2, clamp01(base)*(.5+.85*clamp01(gust)))
}
// Wind direction slowly veers over minutes (never snaps), so rain
// slant and snow drift wander like a real shifting wind.
export function windDirAt(t) {
  const angle = .8 + .55*Math.sin(t*.013+1.3) + .3*Math.sin(t*.041+.4)
  return {x:Math.cos(angle), z:Math.sin(angle), angle}
}

// --- Lightning (pure) -------------------------------------------------
// One strike: 1-4 return strokes 55-195ms apart, later strokes often
// re-brightening; ~1 in 5 is a distant sheet flash (dim, slow, soft).
export function makeStrike(random,at=0) {
  const roll = random()
  const count = roll<.28 ? 1 : roll<.68 ? 2 : roll<.9 ? 3 : 4
  const sheet = random() < .22
  const pulses = []
  let offset = 0
  for (let i=0;i<count;i++) {
    if (i) offset += .055 + .14*random()
    pulses.push({
      offset,
      amp: sheet ? .16+.22*random()
        : i===0 ? .78+.27*random() : .34+.66*random(),
      width: sheet ? .16+.26*random() : .045+.075*random()
    })
  }
  return {at,sheet,pulses}
}
// Flash brightness t seconds after the strike: near-instant attack
// (~4ms), exponential decay per stroke. Overlapping strokes can sum
// slightly past 1, like a close strike saturating the eye.
export function flashEnvelope(strike,t) {
  let f = 0
  for (const p of strike.pulses) {
    const dt = t - p.offset
    if (dt >= 0) f += p.amp*Math.exp(-dt/p.width)*(1-Math.exp(-dt/.004))
  }
  return Math.min(1.25,f)
}
// Irregular intervals: exponential distribution, so strikes cluster
// and then leave long quiet gaps, instead of a metronome.
export function nextLightningDelay(random) {
  return Math.min(20, 2.2 - Math.log(1-random()*.999)*5.5)
}

// --- Accumulation: wetness and snow cover (pure) ----------------------
// Rates per second. Wetness soaks in faster the harder it rains and
// dries faster in sun than under cloud; snow builds a little slower
// as it deepens and on warm wet ground, and melts faster in daylight
// or warm rain, feeding meltwater back into wetness as it goes.
export function accumulationStep({wet,snowCover},{rain,snow,day=0,cloud=0},dt) {
  let cover = clamp01(snowCover), melt = 0
  if (snow > .04) {
    cover += dt*.011*Math.pow(snow,1.15)*(1-cover*.35)*(1-.45*wet*(1-snow))
  } else if (cover > 0) {
    melt = Math.min(cover,
      dt*(.0016 + .0042*day*(1-cloud*.55) + .0022*rain))
    cover -= melt
  }
  // Net of soaking vs evaporation: drizzle roughly holds wetness
  // where it is instead of soaking, and residual easing rain after a
  // storm does not pin the ground at saturation.
  const soak = .059*Math.pow(rain,1.35)
  const evaporation = (.0032 + .005*day*(1-cloud*.6))
    *(1-clamp01(rain*1.4))*(1-cover)
  const wetRate = soak - evaporation
  return {
    wet: clamp01(wet + dt*wetRate + melt*1.4),
    snowCover: clamp01(cover)
  }
}

// --- Fog (pure) --------------------------------------------------------
// Horizon palette shared with the Real sky in sky.js: keep in sync.
const HORIZON = {dusk:[.98,.52,.28], day:[.74,.82,.90], night:[.05,.08,.17]}
export function horizonColour(elevation) {
  const dayAmt = smooth(-.04,.38,elevation)
  const nightAmt = 1-smooth(-.28,-.05,elevation)
  const c = HORIZON.dusk.map((v,i) => v+(HORIZON.day[i]-v)*dayAmt)
  return c.map((v,i) => v+(HORIZON.night[i]-v)*nightAmt)
}
// Density for THREE FogExp2 (standard materials) and the matching
// exponential density wash.frag applies as height fog, plus the fog
// colour: horizon colour desaturated toward grey by cloud and fog,
// darkened under heavy cloud, whitened by falling snow, lifted
// blue-white during a lightning flash. Colour is display-referred,
// matching the custom shaders; frame() converts for scene fog.
export function fogParams({fog,rain,snow,cloud,flash=0,elevation=0}) {
  const density = .00006 + Math.pow(fog,1.7)*.0065 + rain*.0007 + snow*.0011
  const washDensity = Math.pow(fog,1.6)*.0052 + rain*.00045 + snow*.0013
  let colour = horizonColour(elevation)
  const grey = colour[0]*.3 + colour[1]*.55 + colour[2]*.15
  const desat = clamp01(.22*cloud + .55*fog)
  colour = colour.map(v => v+(grey-v)*desat)
  const darken = 1 - .30*cloud*(1-.5*fog)*smooth(-.15,.3,elevation)
  colour = colour.map(v => v*darken)
  if (snow > .01) { // whiteout: fog goes pale and neutral
    const dayAmt = smooth(-.1,.5,elevation)
    const white = [.30+.52*dayAmt,.33+.53*dayAmt,.40+.52*dayAmt]
    colour = colour.map((v,i) => v+(white[i]-v)*snow*.45)
  }
  if (flash > .01) {
    const lift = Math.min(1,flash)*.55
    colour = colour.map((v,i) => v+([.72,.80,1][i]-v)*lift)
  }
  // Distance at which FogExp2 leaves ~5% of the object visible.
  return {density,washDensity,colour,visibility:Math.sqrt(3)/density}
}

// --- Shelter (pure) ----------------------------------------------------
// Precipitation is a camera-centred box with depth testing only, so
// drops inside a landmark room or a subway tunnel rendered in front
// of the far wall: rain through the ceiling. The caller reports
// whether the player is sheltered (inside a room / underground) and
// the factor eases toward it, so crossing a doorway or descending a
// stair fades precipitation over ~a second instead of popping it,
// and re-emerging fades it back in. Exponential, no overshoot; a
// mid-fade reversal just retargets. At ~1 the systems stop drawing
// entirely, which also saves the draw underground.
export function shelterStep(current,target,dt) {
  const t = clamp01(target)
  return clamp01(current + (t-current)*(1-Math.exp(-Math.max(0,dt)/.45)))
}

// --- Precipitation presentation (pure) ---------------------------------
const qualityFraction = name =>
  ({full:1,trim:.72,lean:.45,bare:.25}[name] ?? 1)

// Rain: amount drives how many drops exist (drawFraction), how fast
// and long their motion-blur streaks are, and how opaque each is, so
// drizzle is sparse and faint rather than a uniform grey curtain.
// Slant is not a free parameter: it is the wind/fall velocity ratio,
// so a streak always lies along the drop's actual path.
export function rainParams(amount,wind,qualityName='full') {
  const a = clamp01(amount), w = Math.min(1.2,Math.max(0,wind))
  const speed = 26 + 16*a + 3*w          // fall speed, m/s
  const windSpeed = 1.5 + 12.5*w         // horizontal drift, m/s
  const length = speed*(.017 + .013*a)   // streak = speed x exposure
  return {
    // Onset ramp: without it the .14 alpha floor meant the first
    // visible drops (amount crossing the .004 draw gate) already
    // rendered at full per-drop opacity — a pop at onset/clearing.
    // Full alpha by amount .15, so established rain is unchanged.
    alpha: (.14 + .48*a)*smooth(0,.15,a),
    speed, windSpeed, length,
    streakTime: length/speed,
    slant: length*windSpeed/speed,
    drawFraction: qualityFraction(qualityName)*Math.pow(a,.65)
  }
}

// Snow: flakes fall slowly, drift and flutter; heavier snow means
// more, slightly larger and brighter flakes. Size is a world diameter
// (exaggerated vs real flakes, which would be sub-pixel) projected to
// pixels in the shader, so near flakes are big and soft, far ones pin
// points. Flutter dies down as wind straightens the fall into drift.
export function snowParams(amount,wind,qualityName='full') {
  const a = clamp01(amount), w = Math.min(1.2,Math.max(0,wind))
  return {
    // Same onset ramp as rain; snow's .34 floor popped harder.
    alpha: (.34 + .52*a)*smooth(0,.15,a),
    fallSpeed: 1.0 + .8*a,
    size: .034 + .05*a,
    flutter: .62*(1-.55*Math.min(1,w))*(.6+.4*a),
    driftSpeed: .8 + 7.5*w,
    drawFraction: qualityFraction(qualityName)*Math.pow(a,.6)
  }
}

// Auto weather moves between neighbouring states (a storm decays to
// rain, fog burns off to clear) rather than teleporting clear->storm,
// and never re-picks the current state. Weights per current kind.
const NEXT = {
  clear:{rain:.30,fog:.18,wind:.22,snow:.18,storm:.12},
  rain:{clear:.35,storm:.20,fog:.15,wind:.18,snow:.12},
  storm:{rain:.45,clear:.25,wind:.20,fog:.10},
  fog:{clear:.45,rain:.20,wind:.20,snow:.15},
  snow:{clear:.40,fog:.25,wind:.20,rain:.15},
  wind:{clear:.40,rain:.25,fog:.15,snow:.10,storm:.10}
}

export function createAtmosphereState(seed = 20261220) {
  const random = rng(seed)
  let phase = 0, kind = 'clear', timer = 95+random()*90
  let clock = 0, wet = 0, snowCover = 0
  let flashTimer = 4+random()*6
  let strikes = []
  const now = {...PROFILES.clear}
  const pick = () => {
    const options = NEXT[kind] || NEXT.clear
    let r = random()
    for (const k in options) { if ((r -= options[k]) <= 0) return k }
    return 'clear'
  }
  return {
    get phase(){ return phase },
    get kind(){ return kind },
    step(dt,settings) {
      clock += dt
      if (settings.sky === 'cycle') phase = (phase+dt/DAY_SECONDS)%1
      else {
        const target = {day:.75,sunset:0,night:.25}[settings.sky] ?? 0
        let delta = ((target-phase+.5)%1+1)%1-.5
        phase = (phase+Math.sign(delta)*Math.min(Math.abs(delta),dt/24)+1)%1
      }
      if (settings.weather === 'auto') {
        timer -= dt
        if (timer <= 0) { kind = pick(); timer = 170+random()*170 }
      } else kind = settings.weather
      const target = PROFILES[kind] || PROFILES.clear
      for (const k in now) now[k] = easeChannel(now[k],target[k],dt,TRANSITION_TAU[k])
      const sun = sunAt(phase)
      ;({wet,snowCover} = accumulationStep({wet,snowCover},
        {rain:now.rain,snow:now.snow,day:sun.day,cloud:now.cloud},dt))
      // Lightning only schedules in a storm, and its brightness is
      // gated by how stormy it has actually become, so switching to
      // storm never opens with a full flash and leaving storm lets
      // the last strike finish instead of cutting it dead.
      if (kind === 'storm') {
        flashTimer -= dt
        let guard = 0
        while (flashTimer <= 0 && guard++ < 8) {
          strikes.push(makeStrike(random,clock+flashTimer))
          flashTimer += nextLightningDelay(random)
        }
        if (flashTimer <= 0) flashTimer = nextLightningDelay(random)
      }
      strikes = strikes.filter(s => clock-s.at < 2.5)
      const stormAmt = smooth(.5,.92,now.rain)*smooth(.62,.94,now.cloud)
      let flash = 0
      for (const s of strikes) flash = Math.max(flash,flashEnvelope(s,clock-s.at))
      flash *= stormAmt
      const gust = gustAt(clock)
      return {...now,kind,phase,wet,snowCover,flash,stormAmt,
        gust,windNow:effectiveWind(now.wind,gust),windDir:windDirAt(clock),
        time:clock,...sun,
        lamp:clamp01(Math.max(sun.lamp,now.rain*.75,now.fog*.7))}
    }
  }
}

function precipitation(ctx) {
  const make = (count,snow) => {
    // Rain vertices come in pairs sharing one seed: a LineSegments
    // segment whose ends had independent seeds would streak between
    // two unrelated points in the box. Snow is one vertex per flake.
    const verts = snow ? count : count*2
    const seeds = new Float32Array(verts*3), ends = new Float32Array(verts)
    const random = rng(snow?777:333)
    for (let i=0;i<count;i++) {
      const x=(random()-.5)*110, y=random()*62, z=(random()-.5)*110
      const copies = snow ? 1 : 2
      for (let c=0;c<copies;c++) {
        const v = i*copies+c
        seeds[v*3]=x; seeds[v*3+1]=y; seeds[v*3+2]=z; ends[v]=c
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(seeds,3))
    geo.setAttribute('aEnd',new T.BufferAttribute(ends,1))
    geo.boundingSphere = new T.Sphere(new T.Vector3(),1e6)
    const uniforms = {uTime:{value:0},uCentre:{value:new T.Vector3()},
      uWindDir:{value:new T.Vector2(1,0)},uCamVel:{value:new T.Vector3()},
      uAmount:{value:0},uNight:{value:0},uFlash:{value:0},uGlow:{value:0},
      uSpeed:{value:42},uWindSpeed:{value:4},uStreakTime:{value:.02},
      uAlpha:{value:.42},uSize:{value:.06},uFlutter:{value:.5},
      uPixelScale:{value:900}}
    const mat = new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
      vertexShader:`
        attribute float aEnd;
        uniform float uTime,uSpeed,uWindSpeed,uStreakTime,uSize,uFlutter,uPixelScale;
        uniform vec2 uWindDir;
        uniform vec3 uCentre,uCamVel;
        varying float vFade,vEnd,vSize;
        float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
        void main(){
          vec3 box=vec3(110.,62.,110.);
          vec3 p=position;
          // Per-drop variation from the seed: size, speed, length and
          // opacity are correlated (big drops fall faster, streak
          // longer, read brighter), no two alike.
          float vary=hash(position.xz);
          float vary2=hash(position.zx+17.31);
          ${snow ? `
          float fall=uSpeed*(.55+.95*vary);
          p.y-=uTime*fall;
          p.xz+=uWindDir*(uTime*uWindSpeed*(.55+.75*vary2));
          p=mod(p,box)-box*.5;
          vec3 world=uCentre+vec3(p.x,p.y+24.,p.z);
          // Flutter/swirl: three incommensurate sines per flake, plus
          // a vertical bob as the flake catches and spills air.
          float ph=vary*39.7;
          world.x+=sin(uTime*(1.1+1.3*vary2)+ph)*uFlutter*(.5+vary)
            +cos(uTime*.63+ph*1.7)*uFlutter*.35;
          world.z+=cos(uTime*(.9+1.1*vary)+ph*2.3)*uFlutter*(.5+vary2);
          world.y+=sin(uTime*(1.7+vary)+ph)*.16;
          float dist=length(world-uCentre);
          vFade=(1.-smoothstep(34.,58.,length(p.xz)))*(.5+.5*vary);
          vFade*=smoothstep(.8,3.5,dist)*(1.-smoothstep(20.,46.,abs(p.y)));
          // World-sized flakes projected to pixels; huge near flakes
          // are out of focus, so they fade as they grow.
          float px=clamp(uSize*(.45+1.2*vary)*uPixelScale/max(dist,1.),1.,18.);
          vSize=px;
          vFade*=clamp(9./px,.32,1.);
          gl_PointSize=px;
          vEnd=0.;
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);` : `
          float fall=uSpeed*(.68+.6*vary);
          vec3 vel=vec3(uWindDir.x*uWindSpeed*(.75+.5*vary2),-fall,
            uWindDir.y*uWindSpeed*(.75+.5*vary2));
          p+=vel*uTime;
          p=mod(p,box)-box*.5;
          vec3 world=uCentre+vec3(p.x,p.y+24.,p.z);
          // The streak lies along the drop's velocity relative to the
          // camera (damped: full relative velocity at swing speed
          // would lay rain horizontal), length = speed x exposure.
          vec3 rel=vel-uCamVel*.45;
          world-=rel*(uStreakTime*(.55+.85*vary))*aEnd;
          float dist=length(world-uCentre);
          vFade=(1.-smoothstep(34.,58.,length(p.xz)))*(.42+.58*vary);
          // Near drops read brighter, far drops thin into the veil;
          // drops crossing the lens fade out instead of flashing.
          vFade*=mix(.36,1.,exp(-dist*.03))*smoothstep(1.1,4.5,dist);
          vFade*=1.-smoothstep(20.,46.,abs(p.y));
          vSize=1.;
          vEnd=aEnd;
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);`}
        }`,
      fragmentShader:`
        uniform float uNight,uAlpha,uFlash,uGlow;
        varying float vFade,vEnd,vSize;
        void main(){
          float alpha=uAlpha*vFade*mix(1.,.28,vEnd);
          ${snow ? `
          vec2 q=gl_PointCoord-.5;
          float r2=dot(q,q);
          if(r2>.25)discard;
          alpha*=1.-smoothstep(.06,.25,r2);` : ''}
          vec3 colour=mix(vec3(.82,.88,.96),vec3(.42,.52,.74),uNight);
          // Backlit precipitation glows warm toward a low sun; a
          // lightning flash lights every drop at once.
          colour+=vec3(.55,.30,.12)*uGlow+vec3(.55,.62,.85)*uFlash;
          alpha*=mix(1.,.6,uNight)+uFlash*.5;
          gl_FragColor=vec4(colour,alpha);
        }`})
    const object = snow ? new T.Points(geo,mat) : new T.LineSegments(geo,mat)
    object.frustumCulled = false
    object.renderOrder = 40
    ctx.scene.add(object)
    return {object,uniforms,count:verts}
  }
  const rain = make(ctx.low?2600:7200,false)
  const snow = make(ctx.low?3600:10000,true)
  return {rain,snow}
}

export function createAtmosphere(ctx,settings,lights) {
  const state = createAtmosphereState()
  const precip = precipitation(ctx)
  let current = state.step(0,settings)
  let elapsed = 0, lastFrameAt = -1, shelter = 0
  const prevCam = new T.Vector3(), camVel = new T.Vector3()
  const camFwd = new T.Vector3(), tmpVel = new T.Vector3()
  const flashColour = new T.Color(.72,.82,1.05)
  let havePrevCam = false
  ctx.renderer.toneMapping = T.ACESFilmicToneMapping
  ctx.scene.fog = new T.FogExp2(0x8fa3b8,0)

  function step(dt) {
    elapsed += dt
    current = state.step(dt,settings)
    return current
  }
  function frame(camera,shelterTarget=0) {
    const a = current, u = ctx.u
    // Shelter fades on the step clock (elapsed only advances in
    // step), so repeat renders of one step are idempotent and a
    // paused tab cannot snap it. dt is clamped for the same reason.
    const shelterDt = lastFrameAt < 0 ? 0
      : Math.min(Math.max(elapsed-lastFrameAt,0),.1)
    shelter = shelterStep(shelter,shelterTarget,shelterDt)
    a.shelter = shelter
    const real = settings.style === 'real' ? 1 : 0
    if (u.real) u.real.value = real
    if (u.weather) u.weather.value.set(a.rain,a.snow,a.fog,a.wet)
    // storm.x is the gusting wind, so anything reading it (wash snow
    // rime, sky) breathes with the gusts, not the profile average.
    if (u.storm) u.storm.value.set(a.windNow,a.cloud,a.flash,a.snowCover)
    if (u.day) u.day.value.set(a.elevation,a.lamp,a.moon,.8+.45*a.day+a.flash*.7)
    u.sun.value.copy(a.sun)
    u.dusk.value = a.night
    // Keep canyon shade at dusk, remove it at noon.
    u.night.value = Math.max(a.night,Math.min(u.night.value,.88)*(1-a.day))
    // The shared wind uniform drives leaves, cloth and spray elsewhere;
    // feeding it the gusting wind makes them gust too.
    u.wind.value = Math.min(1.4,u.wind.value+a.windNow*.5)
    // Real keeps some paint for the finish/player/web shaders that read it
    // as a global amount; wash.frag decouples its own lighting from it.
    // The comic clone/ghost itself is gated via look.js extra.y (finish
    // pass) — lowering paint here only dims it, it cannot remove it.
    u.paint.value = real ? .8 : 1
    const lighting = lightingAt(a,real)
    if (lights) {
      // Sun -> moon handover blends over the twilight band (see
      // directionalAt): no azimuth flip or colour jump at -.02.
      // Colour is sRGB-referred like the old setHSL; convert so
      // standard materials match the previous endpoints exactly.
      const dir = directionalAt(a)
      lights.sunLight.position.set(dir.direction[0],dir.direction[1],
        dir.direction[2]).multiplyScalar(600)
      lights.sunLight.intensity = lighting.sunIntensity*dir.intensityScale
      lights.sunLight.color.setRGB(dir.colour[0],dir.colour[1],
        dir.colour[2],T.SRGBColorSpace)
      // Lightning is blue-white, not warm sunlight.
      if (a.flash > .01) lights.sunLight.color.lerp(
        flashColour,Math.min(1,a.flash)*.85)
      lights.hemi.intensity = lighting.hemiIntensity
      lights.hemi.color.setHSL(.62-.06*a.day,.32,.32+.38*a.day)
      if (lights.hemi.groundColor) lights.hemi.groundColor.setHSL(.08,.25,.16+.14*a.day)
    }
    ctx.renderer.toneMappingExposure = lighting.exposure
    const fog = fogParams(a)
    // fogParams colour is display-referred (matching sky/wash); scene
    // fog mixes in linear space, so convert or standard materials
    // would fog to a brighter colour than the custom-shaded city.
    ctx.scene.fog.color.setRGB(fog.colour[0],fog.colour[1],fog.colour[2],
      T.SRGBColorSpace)
    ctx.scene.fog.density = fog.density
    // Camera velocity for rain streak alignment, smoothed and clamped
    // so a teleport or a paused frame cannot whip the streaks around.
    const dtFrame = elapsed-lastFrameAt
    if (havePrevCam && dtFrame > 0 && dtFrame < .25) {
      tmpVel.copy(camera.position).sub(prevCam).divideScalar(dtFrame)
      if (tmpVel.length() > 20) tmpVel.setLength(20)
      camVel.lerp(tmpVel,.35)
    } else if (dtFrame >= .25) camVel.multiplyScalar(.5)
    prevCam.copy(camera.position); havePrevCam = true; lastFrameAt = elapsed
    camera.getWorldDirection(camFwd)
    const backlit = Math.pow(Math.max(0,camFwd.dot(a.sun)),3)
      *(1-a.night)*(1-a.cloud*.7)*smooth(-.05,.25,a.elevation)
    const rp = rainParams(a.rain,a.windNow,ctx.quality?.name)
    const sp = snowParams(a.snow,a.windNow,ctx.quality?.name)
    const pixelScale = (ctx.renderer.domElement?.height || 900)
      /(2*Math.tan(camera.fov*Math.PI/360))
    for (const [system,amount,params] of
        [[precip.rain,a.rain,rp],[precip.snow,a.snow,sp]]) {
      system.object.visible = amount > .004 && shelter < .98
      system.uniforms.uTime.value = elapsed
      system.uniforms.uCentre.value.copy(camera.position)
      system.uniforms.uWindDir.value.set(a.windDir.x,a.windDir.z)
      system.uniforms.uCamVel.value.copy(camVel)
      system.uniforms.uAmount.value = amount
      system.uniforms.uNight.value = a.night
      system.uniforms.uFlash.value = Math.min(1,a.flash)
      system.uniforms.uGlow.value = backlit
      system.uniforms.uAlpha.value = params.alpha*(1-shelter)
      const count = Math.floor(system.count*params.drawFraction/2)*2
      system.object.geometry.setDrawRange(0,count)
    }
    precip.rain.uniforms.uSpeed.value = rp.speed
    precip.rain.uniforms.uWindSpeed.value = rp.windSpeed
    precip.rain.uniforms.uStreakTime.value = rp.streakTime
    precip.snow.uniforms.uSpeed.value = sp.fallSpeed
    precip.snow.uniforms.uWindSpeed.value = sp.driftSpeed
    precip.snow.uniforms.uSize.value = sp.size
    precip.snow.uniforms.uFlutter.value = sp.flutter
    precip.snow.uniforms.uPixelScale.value = pixelScale
    precip.snow.uniforms.uGlow.value = backlit*.55
    return a
  }
  return {step,frame,get current(){ return current },state}
}

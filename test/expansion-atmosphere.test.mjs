import test from 'node:test'
import assert from 'node:assert/strict'
import {createAtmosphereState, sunAt, DAY_SECONDS, rainParams, snowParams,
  easeChannel, TRANSITION_TAU, gustAt, effectiveWind, windDirAt,
  makeStrike, flashEnvelope, nextLightningDelay, accumulationStep,
  fogParams, horizonColour, lightingAt, shelterStep, directionalAt}
  from '../src/expansion/atmosphere.js'
import {styleGains, levels} from '../src/render/look.js'

test('day cycle starts at sunset and runs 15 minutes', () => {
  assert.equal(DAY_SECONDS,900)
  const sunset = sunAt(0), midnight = sunAt(.25), noon = sunAt(.75)
  assert.ok(Math.abs(sunset.elevation) < .05)
  assert.ok(midnight.night > .95 && midnight.lamp > .95)
  assert.ok(noon.day > .95 && noon.elevation > .8)
  const s = createAtmosphereState(1)
  const a = s.step(225,{sky:'cycle',weather:'clear'})
  assert.ok(Math.abs(a.phase-.25) < .001)
  assert.ok(a.night > .9)
})

test('manual weather pins and intensities ease', () => {
  const s = createAtmosphereState(2)
  let a
  for (let i=0;i<40;i++) a = s.step(1,{sky:'sunset',weather:'storm'})
  assert.equal(a.kind,'storm')
  assert.ok(a.rain > .9 && a.wind > .8 && a.wet > .5)
  for (let i=0;i<40;i++) a = s.step(1,{sky:'sunset',weather:'snow'})
  assert.ok(a.snow > .9 && a.snowCover > .2)
})

test('auto weather eventually changes deterministically', () => {
  const run = () => {
    const s = createAtmosphereState(42), kinds = new Set()
    for (let i=0;i<2400;i++) kinds.add(s.step(1,{sky:'cycle',weather:'auto'}).kind)
    return [...kinds].sort()
  }
  assert.deepEqual(run(),run())
  assert.ok(run().length > 2)
})

test('blue clone/ghost and comic effects are exactly off in Real, on in Comic', () => {
  const gain = {...levels[2]}
  const real = styleGains(gain,.8,1)
  assert.equal(real.press[2],0) // doubled-plate ghost gain
  assert.equal(real.press[0],0) // ink
  assert.equal(real.press[1],0) // plates out of register
  assert.equal(real.extra[0],0) // flourishes
  assert.equal(real.extra[1],0) // comic amount gating impressionInk clone
  assert.equal(real.extra[2],1)
  assert.deepEqual(real.tone.slice(0,2),[0,0])
  const comic = styleGains(gain,1,0)
  assert.ok(comic.press[2] > 0 && comic.extra[1] === 1 && comic.extra[0] > 0)
  // Rooms/glass lighting survives in Real; glow is only reduced.
  assert.ok(real.tone[3] > 0 && real.grade[2] > 0 && real.press[3] > 0)
  // Comic noon: screen/hatch/rim/plates/ghost ease off, ink and
  // flourishes keep full strength; sunset (dayAmt 0) is unchanged
  // and Real is unaffected by dayAmt.
  const noon = styleGains(gain,1,0,0,1)
  assert.ok(noon.tone[0] < comic.tone[0]*.6 && noon.tone[1] < comic.tone[1]*.6)
  assert.ok(noon.grade[1] < comic.grade[1]*.55)
  assert.ok(noon.press[1] < comic.press[1]*.65 && noon.press[2] < comic.press[2])
  assert.equal(noon.press[0],comic.press[0])
  assert.equal(noon.extra[0],comic.extra[0])
  assert.deepEqual(styleGains(gain,1,0,0,0),comic)
  assert.deepEqual(styleGains(gain,.8,1,0,1),real)
})

test('rain params intensify with amount/wind and scale with quality', () => {
  const drizzle = rainParams(.2,.1), storm = rainParams(1,.9)
  assert.ok(storm.alpha > drizzle.alpha)
  assert.ok(storm.speed > drizzle.speed)
  assert.ok(storm.length > drizzle.length)
  assert.ok(storm.slant > drizzle.slant)
  assert.equal(rainParams(1,1,'full').drawFraction,1)
  assert.ok(rainParams(1,1,'bare').drawFraction < rainParams(1,1,'lean').drawFraction)
  assert.equal(rainParams(2,-1,'nope').drawFraction,1) // clamped, unknown quality = full
  assert.ok(rainParams(0,0).alpha < .2)
})

test('wetness builds faster in heavy rain and lingers after it stops', () => {
  const s = createAtmosphereState(3)
  let a
  for (let i=0;i<30;i++) a = s.step(1,{sky:'sunset',weather:'storm'})
  const soaked = a.wet
  assert.ok(soaked > .6)
  for (let i=0;i<30;i++) a = s.step(1,{sky:'sunset',weather:'clear'})
  assert.ok(a.wet > .3 && a.wet < soaked) // puddles linger, then dry
})

test('transitions crossfade over seconds, cloud first and last, no pops', () => {
  // One second into a switch only a small share of the gap has closed.
  for (const k in TRANSITION_TAU) {
    const v = easeChannel(0,1,1,TRANSITION_TAU[k])
    assert.ok(v > 0 && v < .2, `${k} moved ${v} in 1s`)
  }
  // Onset ordering: wind/rain respond before cloud, fog slowest.
  const at = (k,dt) => easeChannel(0,1,dt,TRANSITION_TAU[k])
  assert.ok(at('wind',5) > at('rain',5) && at('rain',5) > at('cloud',5))
  assert.ok(at('cloud',5) > at('fog',5))
  // Clearing is slower than onset for cloud and fog (they linger).
  assert.ok(easeChannel(1,0,10,TRANSITION_TAU.cloud) >
            1-easeChannel(0,1,10,TRANSITION_TAU.cloud))
  // Monotonic, no overshoot, settled within ~a minute.
  let v = 0, prev = 0
  for (let i=0;i<75;i++) { v = easeChannel(v,1,1,TRANSITION_TAU.fog)
    assert.ok(v >= prev && v <= 1); prev = v }
  assert.ok(v > .98)
  // Mid-transition retarget (rain -> snow) crossfades both ways.
  const s = createAtmosphereState(7)
  let a
  for (let i=0;i<60;i++) a = s.step(1,{sky:'day',weather:'rain'})
  for (let i=0;i<6;i++) a = s.step(1,{sky:'day',weather:'snow'})
  assert.ok(a.rain > .2 && a.rain < .7 && a.snow > .2 && a.snow < .8)
})

test('wind gusts: bounded, lulls and fronts, smooth, veers slowly', () => {
  let min = 1, max = 0, sum = 0
  const n = 4000
  for (let i=0;i<n;i++) { const g = gustAt(i*.1)
    assert.ok(g >= 0 && g <= 1); min = Math.min(min,g)
    max = Math.max(max,g); sum += g }
  assert.ok(min < .15 && max > .85)         // real lulls and fronts
  assert.ok(sum/n > .25 && sum/n < .65)     // not pinned at either end
  assert.ok(Math.abs(gustAt(10.05)-gustAt(10)) < .08) // no jumps
  // Effective wind: calm stays calm, storm swings wide.
  assert.ok(effectiveWind(.16,1) < .25)
  assert.ok(effectiveWind(.88,0) > .35 && effectiveWind(.88,1) > 1)
  assert.ok(effectiveWind(1,1) <= 1.2)
  // Direction is a unit vector and veers, never snaps.
  const d0 = windDirAt(0), d1 = windDirAt(120)
  assert.ok(Math.abs(Math.hypot(d0.x,d0.z)-1) < 1e-9)
  assert.ok(Math.abs(d1.angle-d0.angle) > .05)
  assert.ok(Math.abs(windDirAt(10.1).angle-windDirAt(10).angle) < .01)
  // State exposes gusting wind distinct from the profile base.
  const s = createAtmosphereState(9)
  const winds = new Set()
  for (let i=0;i<300;i++) winds.add(s.step(.5,{sky:'day',weather:'wind'}).windNow.toFixed(3))
  assert.ok(winds.size > 50)
})

test('lightning: multi-stroke strikes, irregular gaps, storm-gated', () => {
  // Deterministic pseudo-random source for the pure helpers.
  let seed = 12345
  const random = () => { seed = (seed*1664525+1013904223)>>>0; return seed/4294967296 }
  let multi = 0, sheet = 0
  for (let i=0;i<200;i++) {
    const strike = makeStrike(random)
    assert.ok(strike.pulses.length >= 1 && strike.pulses.length <= 4)
    if (strike.pulses.length > 1) multi++
    if (strike.sheet) sheet++
    for (let j=1;j<strike.pulses.length;j++) {
      const gap = strike.pulses[j].offset-strike.pulses[j-1].offset
      assert.ok(gap >= .05 && gap <= .2) // return strokes tens of ms apart
    }
    // Envelope: dark before, bright at a stroke, decayed after.
    assert.equal(flashEnvelope(strike,-.1),0)
    assert.ok(flashEnvelope(strike,strike.pulses[0].offset+.01) > .1)
    assert.ok(flashEnvelope(strike,2) < .02)
  }
  assert.ok(multi > 100 && sheet > 10 && sheet < 90)
  // A double stroke re-brightens after the first decay.
  const dbl = {at:0,sheet:false,pulses:[
    {offset:0,amp:1,width:.05},{offset:.14,amp:.8,width:.05}]}
  assert.ok(flashEnvelope(dbl,.1) < flashEnvelope(dbl,.15))
  // Delays are irregular with occasional long gaps, never metronomic.
  const delays = Array.from({length:200},() => nextLightningDelay(random))
  assert.ok(Math.min(...delays) >= 2 && Math.max(...delays) > 12)
  assert.ok(new Set(delays.map(d => d.toFixed(2))).size > 150)
  // In state: no flash outside storm, none the instant storm is
  // picked (intensity gate), real flashes once the storm is established.
  const s = createAtmosphereState(11)
  let a
  for (let i=0;i<600;i++) { a = s.step(.1,{sky:'night',weather:'rain'})
    assert.equal(a.flash,0) }
  a = s.step(.05,{sky:'night',weather:'storm'})
  assert.ok(a.flash < .05)
  let peak = 0
  for (let i=0;i<2400;i++) { a = s.step(.05,{sky:'night',weather:'storm'})
    peak = Math.max(peak,a.flash) }
  assert.ok(peak > .5)
})

test('accumulation rates: soak, dry, build and melt all gradual', () => {
  const step = (s,w,dt=1) => accumulationStep(s,w,dt)
  // Heavy rain soaks much faster than drizzle; neither is instant.
  const heavy = step({wet:0,snowCover:0},{rain:1,snow:0})
  const light = step({wet:0,snowCover:0},{rain:.2,snow:0})
  assert.ok(heavy.wet > light.wet*3 && heavy.wet < .1)
  // Drying is faster in sun than under cloud, and slow either way.
  const sunny = step({wet:1,snowCover:0},{rain:0,snow:0,day:1,cloud:0},10)
  const grey = step({wet:1,snowCover:0},{rain:0,snow:0,day:0,cloud:1},10)
  assert.ok(sunny.wet < grey.wet && grey.wet > .9)
  // Snow builds over minutes, slower on warm wet ground.
  let dry = {wet:0,snowCover:0}, wetGround = {wet:1,snowCover:0}
  for (let i=0;i<60;i++) {
    dry = step(dry,{rain:0,snow:1})
    wetGround = step(wetGround,{rain:0,snow:.6})
  }
  assert.ok(dry.snowCover > .4 && dry.snowCover < .85)
  assert.ok(wetGround.snowCover < dry.snowCover)
  // Melt: faster in daylight and warm rain, gradual, wets the ground.
  const meltDay = step({wet:0,snowCover:.8},{rain:0,snow:0,day:1,cloud:0},10)
  const meltNight = step({wet:0,snowCover:.8},{rain:0,snow:0,day:0,cloud:1},10)
  assert.ok(meltDay.snowCover < meltNight.snowCover)
  assert.ok(meltNight.snowCover > .7) // no instant melt
  assert.ok(meltDay.wet > 0)          // meltwater
  // Bounds always hold.
  const maxed = step({wet:1,snowCover:1},{rain:1,snow:1},100)
  assert.ok(maxed.wet <= 1 && maxed.snowCover <= 1)
})

test('fog density and colour track sky horizon and time of day', () => {
  const clear = fogParams({fog:.04,rain:0,snow:0,cloud:.14,elevation:.6})
  const foggy = fogParams({fog:1,rain:0,snow:0,cloud:.62,elevation:.6})
  const storm = fogParams({fog:.34,rain:1,snow:0,cloud:1,elevation:.6})
  assert.ok(clear.visibility > 4000)
  assert.ok(foggy.visibility > 150 && foggy.visibility < 450)
  assert.ok(storm.visibility < clear.visibility/3)
  assert.ok(foggy.washDensity > storm.washDensity &&
            storm.washDensity > clear.washDensity)
  // Horizon colour: warm at sunset, blue by day, dark at night.
  const dusk = horizonColour(0), noon = horizonColour(.8), night = horizonColour(-.6)
  assert.ok(dusk[0] > dusk[2] && noon[2] > noon[0])
  assert.ok(Math.max(...night) < .2)
  // Fog colour follows: dusk fog is warmer than noon fog, night fog dark,
  // and heavy fog desaturates toward grey.
  const fogDusk = fogParams({fog:1,rain:0,snow:0,cloud:.6,elevation:0}).colour
  const fogNoon = fogParams({fog:1,rain:0,snow:0,cloud:.6,elevation:.8}).colour
  assert.ok(fogDusk[0]-fogDusk[2] > fogNoon[0]-fogNoon[2])
  const spread = c => Math.max(...c)-Math.min(...c)
  assert.ok(spread(fogNoon) < spread(noon))
  // Snow whitens fog; lightning lifts it blue-white.
  const snowFog = fogParams({fog:.42,rain:0,snow:1,cloud:.82,elevation:.5}).colour
  const rainFog = fogParams({fog:.42,rain:0,snow:0,cloud:.82,elevation:.5}).colour
  assert.ok(snowFog[0] > rainFog[0])
  const flashFog = fogParams({fog:.34,rain:1,snow:0,cloud:1,flash:1,elevation:-.5}).colour
  const darkFog = fogParams({fog:.34,rain:1,snow:0,cloud:1,elevation:-.5}).colour
  assert.ok(flashFog[2] > darkFog[2]+.2)
})

test('snow params: slow fall, flutter, quality and amount scaling', () => {
  const light = snowParams(.2,.1), heavy = snowParams(1,.1)
  assert.ok(heavy.alpha > light.alpha && heavy.size > light.size)
  assert.ok(heavy.drawFraction > light.drawFraction)
  assert.equal(snowParams(1,.3,'full').drawFraction,1)
  assert.ok(snowParams(1,.3,'bare').drawFraction <
            snowParams(1,.3,'lean').drawFraction)
  // Snow falls far slower than rain and drifts/flutter with wind.
  assert.ok(heavy.fallSpeed < rainParams(1,.1).speed/8)
  assert.ok(snowParams(1,.9).driftSpeed > snowParams(1,.1).driftSpeed)
  assert.ok(snowParams(1,.9).flutter < snowParams(1,.1).flutter)
  // Rain streaks lie along the velocity: slant is the wind/fall ratio.
  const rp = rainParams(.8,.6)
  assert.ok(Math.abs(rp.slant-rp.length*rp.windSpeed/rp.speed) < 1e-9)
  assert.ok(Math.abs(rp.streakTime*rp.speed-rp.length) < 1e-9)
  // Drizzle is sparse, not just faint: count scales with amount.
  assert.ok(rainParams(.15,.2).drawFraction < .35)
  assert.ok(rainParams(.9,.2).drawFraction > .85)
})

test('wash shader avoids GLSL reserved words as identifiers', async () => {
  const {readFileSync} = await import('node:fs')
  const src = readFileSync(new URL('../src/render/wash.frag', import.meta.url), 'utf8')
  // 'patch' is reserved in GLSL ES 3.0; using it broke every wash material.
  assert.doesNotMatch(src, /\b(?:float|int|vec[234])\s+(?:patch|sample|filter|input|output)\b/)
})

test('Real sunset lifted, Comic noon trimmed, sunset painting and night unchanged', () => {
  const sunset = {elevation:0,day:.043,night:.17,cloud:.14,flash:0}
  const real = lightingAt(sunset,1), comic = lightingAt(sunset,0)
  // Was: sun ~0.07, hemi ~0.29, exposure 0.93 in Real at sunset.
  assert.ok(real.sunIntensity > .28, `sun ${real.sunIntensity}`)
  assert.ok(real.hemiIntensity > .62, `hemi ${real.hemiIntensity}`)
  assert.ok(real.exposure > 1.14, `exposure ${real.exposure}`)
  // Comic's painted sunset keeps its old hemisphere/exposure, and
  // the comic-noon trim is exactly 0 at sunset.
  assert.ok(comic.hemiIntensity < .32 && comic.exposure < .96)
  assert.equal(comic.comicDay,0)
  assert.equal(real.sunIntensity,comic.sunIntensity)
  // Midnight: dusk lift and noon trim both gone, styles agree.
  const midnight = {elevation:-.92,day:0,night:1,cloud:.14,flash:0}
  const mr = lightingAt(midnight,1), mc = lightingAt(midnight,0)
  assert.equal(mr.dusk,0)
  assert.deepEqual([mr.sunIntensity,mr.hemiIntensity,mr.exposure],
    [mc.sunIntensity,mc.hemiIntensity,mc.exposure])
  // Noon: Real keeps the full physical sun; Comic trims sun/hemi so
  // standard materials do not blow out against the painted city,
  // exposure (shared) unchanged.
  const noon = {elevation:.92,day:1,night:0,cloud:.14,flash:0}
  const nr = lightingAt(noon,1), nc = lightingAt(noon,0)
  assert.equal(nr.dusk,0)
  assert.ok(nc.sunIntensity < nr.sunIntensity*.86,
    `comic noon sun ${nc.sunIntensity} vs real ${nr.sunIntensity}`)
  assert.ok(nc.hemiIntensity < nr.hemiIntensity)
  assert.equal(nc.exposure,nr.exposure)
  assert.ok(lightingAt({elevation:.92,day:1,night:0,cloud:.14},1).sunIntensity > 2)
  // Cloud still dims the dusk lift; lightning still lifts everything.
  assert.ok(lightingAt({...sunset,cloud:1},1).hemiIntensity < real.hemiIntensity)
  assert.ok(lightingAt({...sunset,flash:1},1).exposure > real.exposure)
})

test('comic daytime and real dusk are keyed to sun elevation in the shaders', async () => {
  const {readFileSync} = await import('node:fs')
  const read = p => readFileSync(new URL(p,import.meta.url),'utf8')
  const sky = read('../src/render/sky.js')
  const wash = read('../src/render/wash.frag')
  const aerial = read('../src/render/aerial.js')
  // Comic noon: daytime sky, disc climbs with the true sun (not y=.156).
  assert.match(sky,/comicDay=smoothstep\(\.06,\.50,day\.x\)/)
  assert.match(sky,/mix\(normalize\(vec3\(sun\.x,\.156,sun\.z\)\),sun,comicDay\)/)
  assert.match(wash,/float comicDay=smoothstep\(\.06,\.50,day\.x\)\*\(1\.-real\)/)
  // Rose aerial haze is a dusk effect, not an azimuth effect.
  assert.match(aerial,/float duskB = 1\.-smoothstep\(\.02,\.42,abs\(sun\.y\+\.03\)\)/)
  assert.match(aerial,/sunsetB = pow\(forwardB,4\.\)\*mix\(\.25,1\.,duskB\)/)
  // Daytime aerial haze leans to the pale noon horizon both skies
  // share, on the same elevation ramp, after the deck branch so the
  // high-altitude palette is lifted too; exactly 0 at sunset/night.
  assert.match(aerial,/float dayB=smoothstep\(\.06,\.50,sun\.y\)\*\(1\.-night\)/)
  assert.match(aerial,/fogB=mix\(fogB,dayHazeB,\.62\*dayB\)/)
  assert.ok(aerial.indexOf('dayHazeB') > aerial.indexOf('sunsetAirB'))
  assert.ok(aerial.indexOf('dayHazeB') < aerial.indexOf('washedB'))
  // Real sunset wash lift.
  assert.match(wash,/float duskAmt=1\.-smoothstep\(\.02,\.42,abs\(day\.x\+\.03\)\)/)
  assert.match(wash,/skyLight\+=vec3\(\.22,\.12,\.05\)\*duskAmt/)
  assert.match(wash,/\+.22\*duskAmt,real\)/)
})

test('shelter fades precipitation in/out, no pop, no overshoot', () => {
  // Entering a room / descending to the subway: most of the fade
  // lands within a second, fully sheltered (draw skipped) by ~2s.
  let s = 0, prev = 0
  for (let i=0;i<60;i++) { s = shelterStep(s,1,1/60)
    assert.ok(s >= prev && s <= 1); prev = s }
  assert.ok(s > .85 && s < 1, `1s in: ${s}`)
  for (let i=0;i<60;i++) s = shelterStep(s,1,1/60)
  assert.ok(s > .98)
  // One frame never jumps: crossing a doorway is a fade, not a pop.
  assert.ok(shelterStep(0,1,1/60) < .05)
  assert.ok(shelterStep(1,0,1/60) > .95)
  // Re-emerging fades back symmetrically; mid-fade reversal retargets.
  let out = s
  for (let i=0;i<120;i++) out = shelterStep(out,0,1/60)
  assert.ok(out < .02)
  const half = shelterStep(0,1,.45)
  assert.ok(half > .55 && half < .7)
  assert.ok(shelterStep(half,0,.45) < half)
  // Degenerate inputs stay in bounds and still.
  assert.equal(shelterStep(.5,1,0),.5)
  assert.equal(shelterStep(.5,7,0),.5)
  assert.ok(shelterStep(0,-3,1) === 0)
})

test('precipitation is shelter-gated in frame and wired from interiors/subway', async () => {
  const {readFileSync} = await import('node:fs')
  const read = p => readFileSync(new URL(p,import.meta.url),'utf8')
  const atmo = read('../src/expansion/atmosphere.js')
  assert.match(atmo,/function frame\(camera,shelterTarget=0\)/)
  assert.match(atmo,/system\.object\.visible = amount > \.004 && shelter < \.98/)
  assert.match(atmo,/uAlpha\.value = params\.alpha\*\(1-shelter\)/)
  const index = read('../src/expansion/index.js')
  assert.match(index,/interiors\.buildings\.some\(b => b\.inside\)/)
  // Depth condition required: the subway zone also covers the street.
  assert.match(index,/p\.y < STREET_Y-1\.2 && undergroundAt\(p\)/)
  assert.match(index,/atmosphere\.frame\(ctx\.camera,sheltered \? 1 : 0\)/)
})

test('sun->moon directional handover blends, endpoints unchanged, no pop', () => {
  const at = phase => directionalAt(sunAt(phase))
  // Endpoints are the old swap values exactly: sunset/noon pure sun
  // (warm, direction = sun, no dip), midnight pure moon (blue,
  // opposite azimuth .55 up, no dip).
  for (const phase of [0,.75]) {
    const s = sunAt(phase), d = directionalAt(s)
    assert.equal(d.moonAmt,0)
    assert.equal(d.intensityScale,1)
    assert.ok(d.colour[0] > d.colour[2], `warm at phase ${phase}`)
    for (let i=0;i<3;i++)
      assert.ok(Math.abs(d.direction[i]-[s.sun.x,s.sun.y,s.sun.z][i]) < 1e-9)
  }
  const mid = sunAt(.25), dm = directionalAt(mid)
  assert.equal(dm.moonAmt,1)
  assert.equal(dm.intensityScale,1)
  assert.ok(dm.colour[2] > dm.colour[0], 'moonlight is blue')
  const ml = Math.hypot(-mid.sun.x,.55,-mid.sun.z)
  assert.ok(Math.abs(dm.direction[0]-(-mid.sun.x/ml)) < 1e-9)
  assert.ok(Math.abs(dm.direction[1]-(.55/ml)) < 1e-9)
  // Continuity sunset -> midnight at ~0.2s steps, straight through
  // the old one-frame swap at elevation -.02: direction, colour and
  // intensity scale all move in small increments, moonAmt monotonic.
  let prev = at(0), prevAmt = 0
  for (let phase=.0002;phase<=.25;phase+=.0002) {
    const d = at(phase)
    assert.ok(d.moonAmt >= prevAmt, `moonAmt fell at ${phase}`)
    for (let i=0;i<3;i++) {
      // ~.003 per rendered frame at 60fps; .04 bounds the 0.2s step.
      assert.ok(Math.abs(d.direction[i]-prev.direction[i]) < .04,
        `direction jump at phase ${phase}`)
      assert.ok(Math.abs(d.colour[i]-prev.colour[i]) < .02,
        `colour jump at phase ${phase}`)
    }
    assert.ok(Math.abs(d.intensityScale-prev.intensityScale) < .02,
      `intensity jump at phase ${phase}`)
    assert.ok(Math.abs(Math.hypot(...d.direction)-1) < 1e-9)
    prev = d; prevAmt = d.moonAmt
  }
  assert.equal(prevAmt,1)
  // Sunrise unwinds the same band: moonAmt falls monotonically back
  // to pure sun, and the pure helper is direction-symmetric (the
  // value at a phase is the same approached from either side).
  prevAmt = 1
  for (let phase=.45;phase<=.5;phase+=.0002) {
    const d = at(phase)
    assert.ok(d.moonAmt <= prevAmt, `moonAmt rose at ${phase}`)
    prevAmt = d.moonAmt
  }
  assert.equal(at(.5).moonAmt,0)
  assert.deepEqual(at(.013),at(.013))
  // Crossover: direction passes high overhead, intensity dips to
  // .45, colour midpoint is desaturated warm-grey, never green
  // (an HSL hue lerp .07->.63 would put green on top).
  const cross = directionalAt({sun:{x:1,y:-.08,z:0},elevation:-.08,night:.55})
  assert.ok(Math.abs(cross.moonAmt-.5) < 1e-9)
  assert.ok(cross.direction[1] > .8, `overhead ${cross.direction}`)
  assert.ok(Math.abs(cross.intensityScale-.45) < 1e-9)
  assert.ok(cross.colour[1] < cross.colour[0], `midpoint ${cross.colour}`)
  // Lightning is exempt from the dip.
  const flash = directionalAt({sun:{x:1,y:-.08,z:0},elevation:-.08,
    night:.55,flash:1})
  assert.equal(flash.intensityScale,1)
})

test('precipitation alpha ramps in from zero at onset, full when established', () => {
  // No alpha floor pop when amount crosses the draw gate (.004) in
  // either direction; established amounts keep their old alpha.
  assert.equal(rainParams(0,.2).alpha,0)
  assert.equal(snowParams(0,.2).alpha,0)
  assert.ok(rainParams(.004,.2).alpha < .01)
  assert.ok(snowParams(.004,.2).alpha < .01)
  let prev = 0
  for (const a of [.01,.03,.06,.1,.15]) {
    assert.ok(rainParams(a,.2).alpha > prev); prev = rainParams(a,.2).alpha
  }
  assert.ok(Math.abs(rainParams(.15,.2).alpha-(.14+.48*.15)) < 1e-9)
  assert.ok(Math.abs(rainParams(.78,.2).alpha-(.14+.48*.78)) < 1e-9)
  assert.ok(Math.abs(snowParams(1,.2).alpha-.86) < 1e-9)
})

test('frame uses the blended directional, old elevation swap is gone', async () => {
  const {readFileSync} = await import('node:fs')
  const atmo = readFileSync(new URL('../src/expansion/atmosphere.js',
    import.meta.url),'utf8')
  assert.match(atmo,/const dir = directionalAt\(a\)/)
  assert.match(atmo,/lighting\.sunIntensity\*dir\.intensityScale/)
  assert.doesNotMatch(atmo,/a\.elevation < -\.02/)
})

// First-person view: the mode, the smooth step between it and the third-
// person boom, and the small motions that sell being inside the body --
// head bob on foot, a lean into a swing or a wall-run, a look a little
// way into the flight, and the lens opening with speed. Pure logic: the
// lens (camera.js) feeds it one sample a tick and blends the pose it
// returns over the boom's. Every amount is capped well short of the
// motion-sickness end of the scale: bob under 4 cm, roll under 8 degrees,
// look-ahead under 7, and the speed kick under 11 degrees of field.
//
// The settings it reads live in expansion/settings.js (`view`, `fpFov`,
// `fpSensitivity`, `fpBob`), so a change on the Controls page or the
// pause menu is felt on the next tick and kept in this browser.

export const VIEWS = ['third','first']
export const FP_FOV = {min:60,max:100,fallback:75}
export const FP_SENSITIVITY = {min:.4,max:2,fallback:1}
// How long the step between the boom and the eyes takes, seconds.
export const FP_TRANSITION = .38
// The near plane in first person. The body itself is no longer clipped
// by this plane: layers.js discards head/neck/chest/shoulders/upper
// arms in the fragment shader (fpBody uniform) and keeps forearms,
// hands, pelvis, legs and feet, so the plane can stay close enough
// for walls, webs and hands to read at arm's length without ever
// slicing a hollow torso shell open in front of the eye.
export const FP_NEAR = .08
export const TP_NEAR = .097

const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v))
const smooth = (v,lo,hi) => { const t = clamp((v-lo)/(hi-lo),0,1); return t*t*(3-2*t) }

// Kept as a function of the look for the lens: a hair further out
// tipped steeply down, where the kept pelvis/legs sit closest, and
// never far enough to eat a hand or a wall at arm's length.
export function fpNear(pitch, turn = 0, eyeHeight = 1.62) {
  return FP_NEAR + .05*smooth(pitch,.7,1.5)
}
// Which parts of the player's own body first person draws, by paint
// kind and bind position in millimetres. This mirrors the discard in
// layers.js (the shader is the authority; this is the testable spec):
// forearms/hands and everything from the pelvis down stay, so looking
// down shows legs and feet and swinging shows the web hand; head,
// mask, hair, neck, chest, shoulders and upper arms go, so turning
// or flipping can never reveal a hollow shell. Fragments closer than
// the guard distance to the eye also go (a thigh swung past the face
// mid-flip), hands excepted until much closer.
export function fpBodyVisible(kind, rest, dist = Infinity, momentum = 0, viewDepth = Infinity, restSpan = 0) {
  const ax = Math.abs(rest.x), y = rest.y
  const hand = kind === 7 || kind === 20 || kind === 32 || kind === 38
  const forearm = ax > 400 && y > 760 && y < 1300 &&
    kind !== 6 && kind !== 5 && !(kind >= 14 && kind <= 18) && kind !== 34 && kind !== 40
  const leg = kind === 8 || kind === 22 || kind === 27 || kind === 43 ||
    kind === 31 || kind === 33 || kind === 37 || kind === 39 ||
    (kind === 12 && y < 280)
  const pelvis = y < 1015 && ax < 235 && kind !== 6 && kind !== 5
  if (!(hand || forearm || leg || pelvis)) return false
  // Momentum (a swing/flight pose driving the body forward into
  // the eye, Nathan's screenshot): the guard widens with speed so
  // thighs/pelvis/forearms swung past the face are dropped whole
  // instead of filling the frame; hands stay -- the web hand is
  // the point of swinging in first person.
  const m = clamp(momentum,0,1)
  if (pelvis && !leg && m > .55) return false
  const guard = hand ? .12 : forearm ? .1+.24*m : .3+.42*m
  if (dist < guard) return false
  // Eye-plane-crossing triangles: interpolated varyings blow up and
  // stretch into wing-like sheets, so view depth and the per-pixel
  // rest span guard them too (layers.js).
  if (viewDepth < guard || restSpan > 6) return false
  return true
}
const approach = (a,b,rate,dt) => b+(a-b)*Math.exp(-rate*dt)
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))

export const fpFovOf = value => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(clamp(n,FP_FOV.min,FP_FOV.max)) : FP_FOV.fallback
}
export const fpSensitivityOf = value => {
  const n = Number(value)
  return Number.isFinite(n) && value !== null && value !== ''
    ? Math.round(clamp(n,FP_SENSITIVITY.min,FP_SENSITIVITY.max)/.05)*.05
    : FP_SENSITIVITY.fallback
}

// `settings` is read live (expansion/settings.js); anything missing
// falls back to the defaults above, so the lens works without it.
export function createFirstPerson(settings = {}) {
  const state = {
    // The chosen view and the blend toward it: 0 the boom, 1 the eyes.
    // Other code (HUD, interiors, the map) may read these; the lens is
    // the only writer.
    mode: VIEWS.includes(settings.view) ? settings.view : 'third',
    blend: 0,
    // This tick's pose, all small and capped (see the head of the file).
    bobY: 0, bobSide: 0, dip: 0, roll: 0, yawAhead: 0, pitchAhead: 0, fovKick: 0, momentum: 0,
    get first(){ return state.mode === 'first' },
    // True while any of the picture is first person, transition included.
    get active(){ return state.mode === 'first' || state.blend > 0 }
  }
  state.blend = state.first ? 1 : 0
  let phase = 0, roll = 0, yawAhead = 0, pitchAhead = 0, kick = 0, bob = 0
  let dip = 0, press = 0, wasMode = null, clock = 0, momentum = 0

  function setView(mode, {instant = false} = {}) {
    if (!VIEWS.includes(mode)) return state.mode
    state.mode = mode
    if (instant) state.blend = state.first ? 1 : 0
    return state.mode
  }
  const toggle = () => setView(state.first ? 'third' : 'first')

  // One tick. `sample` is what the body is doing, in the view's frame:
  // {speed, planar, vy, mode, move, grounded, wall, wallSide, tension,
  //  lateral, forward, lateralAccel, inputX, handRest, impact, load,
  //  catchSpeed, yawRate}. Returns the
  // eased blend, 0..1, for the lens to mix the two poses with.
  function update(dt, sample = {}) {
    const target = state.first ? 1 : 0
    if (dt > 0 && state.blend !== target) {
      const step = dt/FP_TRANSITION
      state.blend = clamp(state.blend + (target > state.blend ? step : -step),0,1)
    }
    const ease = state.blend*state.blend*(3-2*state.blend)
    if (!state.active) {
      state.bobY = state.bobSide = state.dip = state.roll = state.yawAhead = state.pitchAhead = state.fovKick = state.momentum = 0
      return 0
    }
    const {
      speed = 0, planar = 0, vy = 0, mode = 'ground', move = null,
      grounded = mode === 'ground' || mode === 'land',
      wall = false, wallSide = 0, tension = 0,
      lateral = 0, forward = 0, lateralAccel = 0, inputX = 0, handRest = Infinity,
      impact = 0, load = 0, catchSpeed = 0, yawRate = 0
    } = sample
    const aerial = !grounded && mode !== 'swim'
    const swinging = mode === 'swing' || move === 'zip' || move === 'point'
    // How hard momentum is driving the pose into the eye: fast
    // aerial/swing motion. Drives the wider body guard, the eye
    // lead and the stronger swing feel below.
    momentum = approach(momentum,aerial ? smooth(speed,10,38)*(swinging ? 1 : .75) : 0,
      momentum < (aerial ? 1 : 0) ? 6 : 3,dt)
    state.momentum = momentum

    // Head bob: a stride's rise and fall and a smaller sway, at a
    // runner's cadence -- quicker with pace, never a buzz -- and faded
    // out in the air, on a wall and at a standstill. The setting turns
    // it off whole (comfort), never up.
    const bobOn = settings.fpBob !== false
    const stride = grounded && !wall ? smooth(planar,.6,2.2)*(1-smooth(planar,16,24)*.35) : 0
    if (dt > 0 && grounded) phase += dt*Math.PI*Math.min(3.1,1.35+planar*.13)
    bob = approach(bob,bobOn ? stride : 0,6,dt)
    const amp = .044*smooth(planar,1.5,9)
    clock += dt
    // Standing still still breathes, barely: a few millimetres, slow.
    const breath = bobOn && grounded && planar < .5 ? Math.sin(clock*1.6)*.0035 : 0
    state.bobY = -Math.abs(Math.sin(phase))*amp*bob + breath
    state.bobSide = Math.sin(phase)*.021*bob*smooth(planar,1.5,9)

    // The body takes a landing and a catch in the knees, and a loaded
    // line presses the eye down through the bottom of its arc.
    if (mode !== wasMode) {
      if (mode === 'land' && impact > 3) dip = -Math.min(.1,impact*.004)
      if (mode === 'swing' && catchSpeed > 18) dip = Math.min(dip,-.035*smooth(catchSpeed,18,60))
      wasMode = mode
    }
    dip = approach(dip,0,6.5,dt)
    press = approach(press,-.055*clamp(load,0,1)*smooth(speed,8,30),5,dt)
    state.dip = dip+press

    // Roll: lean into the swing's sideways pull, away from a wall-run's
    // wall (feet on it, head out from it),
    // and a touch into a strafe on foot. Signs: a positive rotation.z
    // tips the head left, so leaning right is negative.
    let wantRoll = 0
    if (swinging || aerial) wantRoll += clamp(-lateralAccel*.0075,-.22,.22)*smooth(speed,6,20)
    if (move === 'wallrun' || wall) wantRoll += clamp(wallSide,-1,1)*.11
    if (grounded) wantRoll += -clamp(inputX,-1,1)*.028*smooth(planar,1,6)
    // A turn leans the head a little way into it (yaw falls turning right).
    wantRoll += clamp(yawRate*(grounded ? .022 : .012),-.05,.05)
    wantRoll = clamp(wantRoll,-.24,.24)
    roll = approach(roll,wantRoll,5.5,dt)
    state.roll = roll

    // Look-ahead: in the air the eyes drift a little way toward where
    // the body is actually going -- into the swing's arc, down a fall,
    // up a rise -- and give it straight back to a hand on the view.
    const hand = smooth(handRest,.12,.6)
    let wantYaw = 0, wantPitch = 0
    if (aerial && speed > 7) {
      const drift = smooth(speed,8,26)*hand*(swinging ? 1 : .7)
      // Yaw falls as the view turns right, so a drift right is negative.
      wantYaw = -clamp(Math.atan2(lateral,Math.max(forward,1)),-.5,.5)*.22*drift
      // Pitch is positive looking down: a fall draws the eyes down, the
      // rise out of an arc lifts them, each by a few degrees at most.
      wantPitch = clamp(-vy*.005,-.1,.14)*smooth(speed,8,30)*hand
    }
    yawAhead = approach(yawAhead,clamp(wantYaw,-.16,.16),3.2,dt)
    pitchAhead = approach(pitchAhead,wantPitch,3.2,dt)
    state.yawAhead = yawAhead
    state.pitchAhead = pitchAhead

    // The lens opens with speed and with a loaded line, then settles.
    const wantKick = 13*smooth(speed,12,54) + (swinging ? 3.4*clamp(tension,0,1)*smooth(speed,10,34) : 0)
    kick = approach(kick,Math.min(wantKick,16),kick < wantKick ? 3.8 : 2.2,dt)
    state.fovKick = kick
    return ease
  }

  // The field of view first person wants this tick, before blending.
  const fov = () => fpFovOf(settings.fpFov) + state.fovKick
  // How much a look is scaled by, at this blend: the sensitivity setting
  // is first person's own, on top of the Controls page look speed.
  const sensitivity = blend => 1+(fpSensitivityOf(settings.fpSensitivity)-1)*blend

  return {state,setView,toggle,update,fov,sensitivity,
    get mode(){ return state.mode }, get first(){ return state.first },
    get blend(){ return state.blend }, get active(){ return state.active }}
}

// The eye, from the rig's own eyes where they are sane and from a steady
// head height where they are not (a flip carries the rig's head under
// the body; the view stays with the body and lets the pose pass).
// `out`, `base` and `eyes` are {x,y,z}; returns out.
export function eyeAt(out, base, eyes, {swim = false, wall = false} = {}) {
  out.x = base.x; out.y = base.y+1.62; out.z = base.z
  if (!eyes || !Number.isFinite(eyes.x+eyes.y+eyes.z)) return out
  const dx = eyes.x-out.x, dy = eyes.y-out.y, dz = eyes.z-out.z
  const away = Math.hypot(dx,dz)
  const reach = wall ? .62 : .5
  if (away > reach) { const k = reach/away; out.x += dx*k; out.z += dz*k }
  else { out.x = eyes.x; out.z = eyes.z }
  // Vertically the rig is trusted within a band around head height --
  // a crouch, a climb and a hang all read through it -- and no further.
  const low = swim ? -.75 : -.72, high = wall ? .55 : .38
  out.y += clamp(dy,low,high)
  return out
}

export {wrap as wrapAngle}

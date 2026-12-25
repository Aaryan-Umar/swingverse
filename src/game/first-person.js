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
// `fpSensitivity`, `fpBob`, `fpMotionBlur`, `fpCameraFlip`,
// `reducedShake`), so a change on the Controls page or the pause menu
// is felt on the next tick and kept in this browser.
//
// Immersion beyond the small motions: the camera goes round with the
// body through a flip, barrel roll or twist (the rig reports its turn
// as continuous angles in the sample), shoulders into a combat strike
// with the pose envelope combat already drives the body with, and
// asks the finish pass for peripheral motion blur at swing speed,
// through a turn and on a strike. Each has its own switch; reduced
// shake softens all three (a flip becomes a rock instead of going
// over, so it never snaps back at the end of the turn).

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
export function fpBodyVisible(){ return false } // real body never drawn in FP; viewmodel only
const approach = (a,b,rate,dt) => b+(a-b)*Math.exp(-rate*dt)
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))

// One body-turn angle as the camera takes it. Full comfort goes the
// whole way round (wrapped, so the Euler the lens lerps never spins
// through 2π); none leaves the horizon still; in between -- reduced
// shake -- the view rocks with the turn and settles where it started,
// continuous at both ends of a whole flip.
export function turnAngle(angle,comfort){
  if(!Number.isFinite(angle)||comfort<=0) return 0
  if(comfort>=1) return wrap(angle)
  return Math.sin(angle)*comfort*1.25
}
// How much peripheral motion blur this tick wants, 0..1, before the
// finish pass spends its quality-gated taps on it. Speed alone only
// smears the edges at a real swing pace; a body turn or a combat
// strike asks for it at any speed. The setting turns it off whole;
// reduced shake keeps a third.
export function blurAmount({speed=0,aerial=false,swinging=false,turnRate=0,
    strike=0,lookRate=0}={},settings={}){
  if(settings.fpMotionBlur===false) return 0
  const pace=(aerial||swinging)?smooth(speed,16,52):smooth(speed,20,44)*.45
  const turn=smooth(Math.abs(turnRate),2.2,9.5)
  const hit=smooth(strike,.25,.95)*.8
  const look=smooth(Math.abs(lookRate),3.5,11)*.55
  const want=clamp(Math.max(pace,turn,hit,look)+.25*Math.min(pace,turn),0,1)
  return settings.reducedShake?want*.35:want
}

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
    // Body-turn/combat angles added to the look, and the blur ask.
    turnPitch: 0, turnRoll: 0, turnYaw: 0, blur: 0, turning: 0,
    get first(){ return state.mode === 'first' },
    // True while any of the picture is first person, transition included.
    get active(){ return state.mode === 'first' || state.blend > 0 }
  }
  state.blend = state.first ? 1 : 0
  let phase = 0, roll = 0, yawAhead = 0, pitchAhead = 0, kick = 0, bob = 0
  let dip = 0, press = 0, wasMode = null, clock = 0, momentum = 0, blur = 0, comfort = 1
  let prevTurn = null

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
      state.turnPitch = state.turnRoll = state.turnYaw = state.blur = state.turning = 0
      blur = 0; prevTurn = null
      return 0
    }
    const {
      speed = 0, planar = 0, vy = 0, mode = 'ground', move = null,
      grounded = mode === 'ground' || mode === 'land',
      wall = false, wallSide = 0, tension = 0,
      lateral = 0, forward = 0, lateralAccel = 0, inputX = 0, handRest = Infinity,
      impact = 0, load = 0, catchSpeed = 0, yawRate = 0,
      turn = null, combat = null, lookRate = 0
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

    // The body going round: flips, barrel rolls, twists and the
    // landing tumble arrive as continuous angles (player/acrobat.js
    // bodyTurn), already in camera terms -- pitch down-positive,
    // roll head-left-positive, yaw left-positive. Comfort eases so
    // flipping the switch mid-turn rocks rather than cuts.
    const wantComfort = settings.fpCameraFlip === false ? 0
      : settings.reducedShake ? .35 : 1
    comfort = approach(comfort,wantComfort,7,dt)
    const tp = turn?.pitch ?? 0, tr = turn?.roll ?? 0, ty = turn?.yaw ?? 0
    const amount = clamp(turn?.amount ?? (tp||tr||ty ? 1 : 0),0,1)
    state.turning = amount
    // The amount envelope only guards the ends (a turn cut short by
    // a landing must not snap the horizon); through the turn itself
    // the camera takes the body's angle whole.
    const guard = Math.min(1,amount*1.8)
    state.turnPitch = turnAngle(tp,comfort)*guard
    state.turnRoll = turnAngle(tr,comfort)*guard
    state.turnYaw = turnAngle(ty,comfort)*guard
    // How fast the body is turning, for the blur: the angles are
    // continuous, so a plain difference is the rate (a reset or a
    // new trick restarting near zero is not a spin).
    let turnRate = 0
    if (prevTurn && dt > 0) {
      const dp = tp-prevTurn.pitch, dr = tr-prevTurn.roll, dy = ty-prevTurn.yaw
      if (Math.abs(dp) < 1.2 && Math.abs(dr) < 1.2 && Math.abs(dy) < 1.2)
        turnRate = Math.hypot(dp,dr,dy)/dt
    }
    prevTurn = amount > 0 ? {pitch:tp,roll:tr,yaw:ty} : null

    // Combat shoulders the camera with the body: the same wind/
    // strike/twist/lean/dip envelope that poses the skeleton
    // (expansion/combat.js) turns the head a fraction of the way the
    // shoulders go -- coil back in the windup, drive through the
    // strike, dip with the hips. Reduced shake keeps two fifths;
    // the flip switch does not govern this (it is shake, not a turn).
    if (combat?.name) {
      const calm = settings.reducedShake ? .4 : 1
      const side = combat.side >= 0 ? 1 : -1
      const twist = clamp(combat.twist ?? 0,-1.4,1.4)
      const lean = clamp(combat.lean ?? 0,-.3,.45)
      state.turnYaw += clamp(side*twist*.11,-.16,.16)*calm
      state.turnPitch += clamp(lean*.2,-.07,.1)*calm
      state.turnRoll += clamp(-side*lean*.22,-.09,.09)*calm
      state.dip -= clamp(combat.dip ?? 0,0,.22)*.45*calm
    }

    // Peripheral motion blur, asked for here and spent in the finish
    // pass (render/finish.js) under its quality tap budget. Fast to
    // arrive on a strike or a turn, slower to leave.
    const wantBlur = blurAmount({speed,aerial,swinging,turnRate,
      strike:combat?.strike ?? 0,lookRate},settings)
    blur = approach(blur,wantBlur,blur < wantBlur ? 14 : 5,dt)
    state.blur = blur*ease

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

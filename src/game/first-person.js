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
export const FP_TRANSITION = .45
// The near plane in first person: far enough that the head and mask the
// eye sits inside are clipped away, near enough that the arms, the web
// and the body below stay in the picture. Looking down, though, that
// plane only slices the near side of the torso shell open and leaves
// the hollow inside of its far side filling the frame (the waist's
// inside is some .8 m under the eye, deeper than the hands beside it),
// so the plane reaches out as the view tips down until the whole torso
// is clipped and only the legs below it remain. Turned away from the
// body's facing it reaches further and sooner: looking back over a
// shoulder, the shell's inside is deeper still, and there is no belly
// or thigh in the way worth keeping. Level or looking up it stays at
// FP_NEAR, so walls, arms and the web keep their close detail.
export const FP_NEAR = .24
export const TP_NEAR = .097

const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v))
const smooth = (v,lo,hi) => { const t = clamp((v-lo)/(hi-lo),0,1); return t*t*(3-2*t) }

// The near plane for a first-person look: `pitch` positive looking
// down, `turn` the view's yaw away from the body's facing (0 ahead,
// PI over a shoulder), `eyeHeight` the eye's height over the body's
// base, so a crouch -- waist nearer the eye -- clips no more leg than
// it must. Smooth in both angles, so tipping or turning the head
// never pops the plane.
export function fpNear(pitch, turn = 0, eyeHeight = 1.62) {
  const back = smooth(Math.abs(turn),.7,2.4)
  const down = smooth(pitch,.25-.05*back,1.3-.45*back)
  const ceiling = clamp(eyeHeight-.8+.12*back,.5,.94)
  return FP_NEAR+(ceiling-FP_NEAR)*down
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
    bobY: 0, bobSide: 0, dip: 0, roll: 0, yawAhead: 0, pitchAhead: 0, fovKick: 0,
    get first(){ return state.mode === 'first' },
    // True while any of the picture is first person, transition included.
    get active(){ return state.mode === 'first' || state.blend > 0 }
  }
  state.blend = state.first ? 1 : 0
  let phase = 0, roll = 0, yawAhead = 0, pitchAhead = 0, kick = 0, bob = 0
  let dip = 0, press = 0, wasMode = null, clock = 0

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
      state.bobY = state.bobSide = state.dip = state.roll = state.yawAhead = state.pitchAhead = state.fovKick = 0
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

    // Head bob: a stride's rise and fall and a smaller sway, at a
    // runner's cadence -- quicker with pace, never a buzz -- and faded
    // out in the air, on a wall and at a standstill. The setting turns
    // it off whole (comfort), never up.
    const bobOn = settings.fpBob !== false
    const stride = grounded && !wall ? smooth(planar,.6,2.2)*(1-smooth(planar,16,24)*.35) : 0
    if (dt > 0 && grounded) phase += dt*Math.PI*Math.min(3.1,1.35+planar*.13)
    bob = approach(bob,bobOn ? stride : 0,6,dt)
    const amp = .034*smooth(planar,1.5,9)
    clock += dt
    // Standing still still breathes, barely: a few millimetres, slow.
    const breath = bobOn && grounded && planar < .5 ? Math.sin(clock*1.6)*.0035 : 0
    state.bobY = -Math.abs(Math.sin(phase))*amp*bob + breath
    state.bobSide = Math.sin(phase)*.016*bob*smooth(planar,1.5,9)

    // The body takes a landing and a catch in the knees, and a loaded
    // line presses the eye down through the bottom of its arc.
    if (mode !== wasMode) {
      if (mode === 'land' && impact > 3) dip = -Math.min(.1,impact*.004)
      if (mode === 'swing' && catchSpeed > 18) dip = Math.min(dip,-.035*smooth(catchSpeed,18,60))
      wasMode = mode
    }
    dip = approach(dip,0,6.5,dt)
    press = approach(press,-.035*clamp(load,0,1),5,dt)
    state.dip = dip+press

    // Roll: lean into the swing's sideways pull, away from a wall-run's
    // wall (feet on it, head out from it),
    // and a touch into a strafe on foot. Signs: a positive rotation.z
    // tips the head left, so leaning right is negative.
    let wantRoll = 0
    if (swinging || aerial) wantRoll += clamp(-lateralAccel*.0045,-.13,.13)*smooth(speed,6,20)
    if (move === 'wallrun' || wall) wantRoll += clamp(wallSide,-1,1)*.11
    if (grounded) wantRoll += -clamp(inputX,-1,1)*.028*smooth(planar,1,6)
    // A turn leans the head a little way into it (yaw falls turning right).
    wantRoll += clamp(yawRate*(grounded ? .022 : .012),-.05,.05)
    wantRoll = clamp(wantRoll,-.14,.14)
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
      wantPitch = clamp(-vy*.0035,-.07,.1)*smooth(speed,8,30)*hand
    }
    yawAhead = approach(yawAhead,clamp(wantYaw,-.12,.12),3.2,dt)
    pitchAhead = approach(pitchAhead,wantPitch,3.2,dt)
    state.yawAhead = yawAhead
    state.pitchAhead = pitchAhead

    // The lens opens with speed and with a loaded line, then settles.
    const wantKick = 9*smooth(speed,14,58) + (swinging ? 2.2*clamp(tension,0,1)*smooth(speed,10,34) : 0)
    kick = approach(kick,Math.min(wantKick,10.5),kick < wantKick ? 3.4 : 2.2,dt)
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

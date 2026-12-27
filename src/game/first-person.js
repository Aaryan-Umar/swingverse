// First-person view: the mode, the smooth step between it and the third-
// person boom, and the small motions that sell being inside the body --
// head bob on foot, a lean into a swing or a wall-run, a look a little
// way into the flight, and the lens opening with speed. Pure logic: the
// lens (camera.js) feeds it one sample a tick and blends the pose it
// returns over the boom's. Every amount is capped well short of the
// motion-sickness end of the scale: bob under 4 cm, roll under 8 degrees,
// look-ahead under 7, and the speed kick under 11 degrees of field.
//
// The settings it reads live in expansion/settings.js (`view`, `fpCam`,
// `fpFov`, `fpSensitivity`, `fpBob`, `fpMotionBlur`, `fpCameraFlip`,
// `reducedShake`), so a change on the Controls page or the pause menu
// is felt on the next tick and kept in this browser. `fpCam` picks the
// A Body / B VR wide / C Bodycam variant; all three draw the
// actual rigged character body (below), differing only in eye
// placement, field and head motion.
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
// The near plane in first person. The real rigged body is drawn
// (head kinds discarded in layers.js), so the plane sits close
// enough for hands at arm's length and walls the face is near,
// without slicing the chest the eye looks down at.
export const FP_NEAR = .05
export const TP_NEAR = .097

const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v))
const smooth = (v,lo,hi) => { const t = clamp((v-lo)/(hi-lo),0,1); return t*t*(3-2*t) }

// Kept as a function of the look for the lens: a hair further out
// level, where a wall can be closest to the face, and closest
// tipped down at the player's own chest, legs and feet.
export function fpNear(pitch, turn = 0, eyeHeight = 1.62) {
  return FP_NEAR + .025*(1-smooth(pitch,.5,1.4))
}
// Which parts of the player's own body first person draws: the
// whole actual rigged body -- chest, torso, arms, hands, legs,
// feet in the equipped suit -- minus the head the eye sits
// inside. This mirrors the discard in layers.js (the shader is
// the authority; this is the testable spec): head kinds (face,
// hair, masks, raised hood) and anything bound above the jaw
// line (rest.y over 1505mm) are hidden; everything else shows.
// The depth material has no such discard, so the shadow stays
// whole.
const HEAD_KINDS = new Set([4,6,10,15,16,17,18,34,40,41]) // COIL FACE HOOD MASK* BAKEDMASK SHELLMASK MASKPINK
export function fpBodyVisible(kind, rest){
  if (HEAD_KINDS.has(kind)) return false
  if (rest && rest.y > 1505) return false
  // The jacket collar / bunched-down hood ring sits round the neck,
  // centimetres from the eye: looking down it filled the screen as
  // a giant hollow shell (Nathan 2026-12-26). Hide cloth kinds
  // bound above the chest in first person; the suit/neck beneath
  // and the jacket body and sleeves below stay.
  if ((kind===8||kind===9||kind===11) && rest && rest.y > 1420) return false
  return true
}
// Head-look yaw coupling. The body faces its travel/intent
// (motor.yaw; it faces the view when motor.yaw is the view yaw
// plus PI), the camera yaw is the player's. Uncoupled, turning
// the camera 360 degrees looked back into the hollow torso
// (Nathan 2026-12-26: "either make it so if I move the camera
// the body moves with it, or that I can't move my cam all
// 360 deg"). Both, by state: on the ground the body turns with
// the camera past a natural neck range; in the air (swing,
// fall, wall) the look clamps to that range off the body's
// facing, and the body carrying round drags the clamped look
// with it. Either way the eye can never face the back of its
// own chest.
export const FP_HEAD_YAW = 1.15 // ~66 degrees of neck in the air
export function coupleFpYaw(yaw, bodyYaw, {grounded = false, limit = FP_HEAD_YAW} = {}) {
  const offset = wrap(yaw-(bodyYaw-Math.PI))
  // On the ground the body faces where the camera faces, whole:
  // turning the mouse turns the character (FPS-style), so the
  // head never sits twisted at neck range over its own chest.
  if (grounded) return {yaw, bodyYaw: bodyYaw+offset, offset: 0}
  if (Math.abs(offset) <= limit) return {yaw, bodyYaw, offset}
  const excess = offset-Math.sign(offset)*limit
  return {yaw: yaw-excess, bodyYaw, offset: Math.sign(offset)*limit}
}
const approach = (a,b,rate,dt) => b+(a-b)*Math.exp(-rate*dt)
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))

// --- Realism layer (2026-12-26 deferred list) -------------------------
// Pure helpers, unit-tested in test/fp-realism.test.mjs. Everything is
// eased and non-linear, capped small, and softened by reduced shake;
// nothing here zooms (the field only opens with speed, as before) and
// third person never reads any of it.

// One spring-damper step, semi-implicit with substeps so a long frame
// cannot blow it up. zeta < 1 overshoots and settles (a neck, knees);
// zeta >= 1 glides in without passing the target (reduced shake).
// `s` is {x,v}, mutated and returned.
export function springStep(s,target,omega,zeta,dt){
  if(!(dt>0)||!Number.isFinite(s.x+s.v+target)) return s
  const steps=Math.max(1,Math.ceil(dt*240)), h=dt/steps
  for(let i=0;i<steps;i++){
    s.v+=(omega*omega*(target-s.x)-2*zeta*omega*s.v)*h
    s.x+=s.v*h
  }
  return s
}
// Letting go of the line: a breath of weightlessness as the arc
// unloads (float, peaking ~0.18 s), then gravity bites back
// (bite, peaking ~0.55 s) and both are gone by ~1.1 s.
export function releaseEnvelope(age){
  if(!(age>=0)||age>1.2) return {float:0,bite:0}
  const bell=(peak,width)=>Math.exp(-(((age-peak)/width)**2))
  return {float:bell(.18,.16),bite:bell(.55,.24)}
}
// Peripheral darkening with speed: the tunnel a fast swing already
// implies with its field kick, drawn in the finish pass. Grounded
// sprint gets a whisper; reduced shake halves it.
export function vignetteAmount({speed=0,planar=0,aerial=false}={},settings={}){
  const want=aerial?smooth(speed,18,55)*.55:smooth(planar,10,20)*.22
  return settings.reducedShake?want*.5:want
}
// Exhale fog pulse 0..1: slow and shallow at rest, quicker and
// deeper with exertion (0..1). The finish pass draws it low in the
// frame; it is a pulse, never a constant veil.
export function breathPulse(clock,exertion=0){
  const e=clamp(exertion,0,1), rate=1.5+2.6*e
  const ph=(clock*rate)%(Math.PI*2)
  const exhale=Math.max(0,Math.sin(ph))**3
  return exhale*(.35+.65*e)
}
// Looking down at your own chest/feet, the torso leans a little way
// with the head (pitch positive looking down). 0 level, 1 fully
// tipped; the lens sample carries lookPitch when the hook is wired.
export const lookDownLean = pitch => smooth(pitch,.45,1.35)
// Knee dip depth for a landing of this impact (m/s into the ground):
// nothing for a step, ~11 cm for a hard one, saturating.
export const landingDip = impact => impact>3?Math.min(.11,.012+impact*.0032):0
// Dodge lean roll (radians, head-left positive) for a dodge envelope
// 0..1 toward `side` (+1 right): lean into the dodge, capped.
export const dodgeLean = (dodge,side=1,settings={}) =>
  -clamp(side,-1,1)*clamp(dodge,0,1)*.16*(settings.reducedShake?.45:1)
// Stride bob shape over one gait phase (0..2π, two footfalls): the
// body drops onto each foot and rises between, with a smaller second
// harmonic so it reads as weight, not a sine. Range about -1..0.
export const strideBob = phase =>
  -(0.74*Math.abs(Math.sin(phase))+0.26*Math.sin(phase)**2)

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
    turnPitch: 0, turnRoll: 0, turnYaw: 0, blur: 0, turning: 0, lagYaw: 0, lagPitch: 0,
    // Realism layer, read by the finish pass (render/finish.js):
    // speed vignette, breath-fog pulse, foreground-DOF ask, plus
    // stride phase/footfall and release float for anything syncing
    // to the body (arm carriage, audio) without re-deriving them.
    vignette: 0, breath: 0, dof: 0, stridePhase: 0, footfall: 0,
    floatAmt: 0, lookDown: 0,
    get first(){ return state.mode === 'first' },
    // True while any of the picture is first person, transition included.
    get active(){ return state.mode === 'first' || state.blend > 0 }
  }
  state.blend = state.first ? 1 : 0
  let phase = 0, roll = 0, yawAhead = 0, pitchAhead = 0, kick = 0, bob = 0
  let press = 0, wasMode = null, clock = 0, momentum = 0, blur = 0, comfort = 1
  // Springs, not exponential approaches, where the body overshoots:
  // the neck trailing a look, the knees taking a landing.
  const dipSpring = {x:0,v:0}, lagYawS = {x:0,v:0}, lagPitchS = {x:0,v:0}
  let prevTurn = null, releaseAge = Infinity, exertion = 0, vignette = 0
  let prevPhase = 0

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
      state.lagYaw = state.lagPitch = 0
      state.vignette = state.breath = state.dof = state.footfall = state.floatAmt = state.lookDown = 0
      lagYawS.x = lagYawS.v = lagPitchS.x = lagPitchS.v = 0
      dipSpring.x = dipSpring.v = 0
      blur = 0; prevTurn = null; releaseAge = Infinity; vignette = 0
      return 0
    }
    const {
      speed = 0, planar = 0, vy = 0, mode = 'ground', move = null,
      grounded = mode === 'ground' || mode === 'land',
      wall = false, wallSide = 0, tension = 0,
      lateral = 0, forward = 0, lateralAccel = 0, inputX = 0, handRest = Infinity,
      impact = 0, load = 0, catchSpeed = 0, yawRate = 0,
      turn = null, combat = null, lookRate = 0, lookYawRate = 0, lookPitchRate = 0,
      // Optional hooks (camera.js sample): lookPitch is the player's
      // pitch, positive looking down; dodge is the dodge envelope
      // 0..1 with dodgeSide +1 toward the right. Absent = no lean.
      lookPitch = null, dodge = 0, dodgeSide = 1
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
    prevPhase = phase
    if (dt > 0 && grounded) phase += dt*Math.PI*Math.min(3.1,1.35+planar*.13)
    bob = approach(bob,bobOn ? stride : 0,6,dt)
    const amp = .044*smooth(planar,1.5,9)
    clock += dt
    // Phase-locked to the stride: the drop lands on each footfall
    // (phase crossing a multiple of π), published so arm carriage
    // and audio can sync to the same foot instead of their own clock.
    state.stridePhase = phase
    state.footfall = grounded && bobOn && planar > .6 &&
      Math.floor(phase/Math.PI) > Math.floor(prevPhase/Math.PI) ? 1 : 0
    // Standing still still breathes, barely: a few millimetres, slow.
    const breath = bobOn && grounded && planar < .5 ? Math.sin(clock*1.6)*.0035 : 0
    state.bobY = strideBob(phase)*amp*bob + breath
    // Idle breath sway: the head drifts a few millimetres with
    // the chest rising, never a locked-off statue.
    const sway = bobOn && grounded && planar < .5 ? Math.sin(clock*1.6-.7)*.0028 : 0
    state.bobSide = Math.sin(phase)*.021*bob*smooth(planar,1.5,9) + sway
    // Wind buffeting in a fast dive and arm tremor under a
    // loaded line: sub-degree, high-frequency, scaled by speed
    // and load -- felt, not seen; far smoother than the shaky
    // reference video. Reduced shake removes both.
    if (!settings.reducedShake && aerial) {
      const buffet = smooth(speed,34,70)*.0035
      state.bobY += Math.sin(clock*12.7)*buffet
      state.bobSide += Math.sin(clock*15.3+1.7)*buffet*.7
      if (swinging) state.bobSide += Math.sin(clock*23)*.0016*clamp(load,0,1)*smooth(speed,14,40)
    }

    // The body takes a landing and a catch in the knees, and a loaded
    // line presses the eye down through the bottom of its arc. The
    // knees are a spring: dip, then a small overshoot rebound past
    // level as the legs extend again -- eased, never a snap back.
    // Reduced shake damps the rebound out.
    if (mode !== wasMode) {
      if (mode === 'land' && impact > 3) {
        dipSpring.x = Math.min(dipSpring.x,-landingDip(impact))
        dipSpring.v = Math.min(dipSpring.v,-impact*.012)
      }
      if (mode === 'swing' && catchSpeed > 18)
        dipSpring.x = Math.min(dipSpring.x,-.035*smooth(catchSpeed,18,60))
      // Letting go: swing -> air/jump starts the float/bite envelope.
      if (wasMode === 'swing' && (mode === 'air' || mode === 'jump'))
        releaseAge = 0
      wasMode = mode
    }
    springStep(dipSpring,0,11,settings.reducedShake?1:.45,dt)
    press = approach(press,-.055*clamp(load,0,1)*smooth(speed,8,30),5,dt)
    // Release weightlessness, then gravity's bite: the eye floats a
    // few centimetres and the field opens a touch, then both settle
    // down past neutral as the fall takes hold.
    releaseAge += dt
    const rel = aerial ? releaseEnvelope(releaseAge) : {float:0,bite:0}
    const relCalm = settings.reducedShake ? .45 : 1
    state.floatAmt = rel.float*ease
    state.dip = dipSpring.x+press+(rel.float*.035-rel.bite*.05)*relCalm
    // Looking down, the torso leans with the head: eye a little
    // lower and further over the chest (the spine half is the
    // overlay's, fed the same lookPitch when wired).
    state.lookDown = lookPitch===null ? 0 : lookDownLean(lookPitch)
    state.dip -= state.lookDown*.028

    // Roll: lean into the swing's sideways pull, away from a wall-run's
    // wall (feet on it, head out from it),
    // and a touch into a strafe on foot. Signs: a positive rotation.z
    // tips the head left, so leaning right is negative.
    let wantRoll = 0
    if (swinging || aerial) wantRoll += clamp(-lateralAccel*.0075,-.22,.22)*smooth(speed,6,20)
    // Wall-run: feet on the wall, head rolled out from it, more as
    // pace builds (the hand brush is the overlay's half).
    if (move === 'wallrun' || wall)
      wantRoll += clamp(wallSide,-1,1)*.11*(move==='wallrun'?.75+.55*smooth(speed,4,14):1)
    if (grounded) wantRoll += -clamp(inputX,-1,1)*.028*smooth(planar,1,6)
    // Dodge: lean into the evade, over the dodge envelope.
    if (dodge > 0) wantRoll += dodgeLean(dodge,dodgeSide,settings)
    // A turn leans the head a little way into it (yaw falls turning right).
    wantRoll += clamp(yawRate*(grounded ? .022 : .012),-.05,.05)
    if(settings.fpCam==='vr')wantRoll*=1.45
    if(settings.fpCam==='bodycam')wantRoll*=1.8
    wantRoll = clamp(wantRoll,-.34,.34)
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
    // Gravity's bite draws the eyes down a touch after the float.
    wantPitch += rel.bite*.05*relCalm-rel.float*.03*relCalm
    yawAhead = approach(yawAhead,clamp(wantYaw,-.16,.16),3.2,dt)
    pitchAhead = approach(pitchAhead,clamp(wantPitch,-.12,.18),3.2,dt)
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

    // Head lag with overshoot/settle: the head trails a fast look by
    // a few degrees, then the neck spring carries it a hair past
    // centre and settles -- stronger at swing speed, critically
    // damped (no overshoot) under reduced shake. Yaw falls turning
    // right, so trailing a right turn is a positive (left) offset.
    const lagCalm = settings.reducedShake ? .3 : 1
    const lagScale = (.008+.006*momentum)*lagCalm*(settings.fpCam==='vr'?1.9:1)
    const zeta = settings.reducedShake ? 1 : .5
    springStep(lagYawS,clamp(-lookYawRate*lagScale,-.09,.09),13,zeta,dt)
    springStep(lagPitchS,clamp(-lookPitchRate*lagScale,-.06,.06),13,zeta,dt)
    state.lagYaw = clamp(lagYawS.x,-.11,.11)
    state.lagPitch = clamp(lagPitchS.x,-.08,.08)

    // Peripheral motion blur, asked for here and spent in the finish
    // pass (render/finish.js) under its quality tap budget. Fast to
    // arrive on a strike or a turn, slower to leave.
    const wantBlur = blurAmount({speed,aerial,swinging,turnRate,
      strike:combat?.strike ?? 0,lookRate},settings)
    blur = approach(blur,wantBlur,blur < wantBlur ? 14 : 5,dt)
    state.blur = blur*ease

    // The lens opens with speed and with a loaded line, then settles.
    // The release float opens it a touch more, the bite takes it back.
    const wantKick = 13*smooth(speed,12,54) + (swinging ? 3.4*clamp(tension,0,1)*smooth(speed,10,34) : 0)
      + (rel.float*2.4-rel.bite*1.2)*relCalm
    kick = approach(kick,clamp(wantKick,0,16),kick < wantKick ? 3.8 : 2.2,dt)
    state.fovKick = kick

    // Finish-pass asks: speed vignette (slow in, slower out), breath
    // fog scaled by exertion and faded at full flight speed (the
    // wind takes it), foreground DOF while the eyes are the camera.
    const wantVignette = vignetteAmount({speed,planar,aerial},settings)
    vignette = approach(vignette,wantVignette,vignette < wantVignette ? 2.4 : 1.4,dt)
    state.vignette = vignette*ease
    const wantExertion = grounded ? smooth(planar,2,11)
      : swinging ? .55*smooth(speed,10,40) : .3*smooth(speed,8,30)
    exertion = approach(exertion,wantExertion,exertion < wantExertion ? .8 : .25,dt)
    state.breath = breathPulse(clock,exertion)*(1-smooth(speed,22,45)*.85)*ease
    state.dof = ease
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

// The eye, locked to the rig's own eyes exactly. The lens calls
// this after the actor has animated for the tick (play.js orders
// animate before the lens), so the camera and the body share one
// transform: swing momentum, a flip carrying the head under the
// body, a wall-run lean -- the eye goes with the head, never
// clamped back toward a steady head height the body has left
// (that clamp was the model drifting in front of a stationary
// camera). Only a missing/non-finite rig eye falls back to a
// steady head height over the base. `out`, `base` and `eyes`
// are {x,y,z}; returns out.
export function eyeAt(out, base, eyes, {swim = false, wall = false} = {}) {
  if (eyes && Number.isFinite(eyes.x+eyes.y+eyes.z)) {
    out.x = eyes.x; out.y = eyes.y; out.z = eyes.z
    return out
  }
  out.x = base.x; out.y = base.y+1.62; out.z = base.z
  return out
}

export {wrap as wrapAngle}

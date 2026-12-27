// Free-movement animation state: the GTA-style layer over the existing
// motor/acrobat. Pure and allocation-free in steady state (one reused
// state object), so it is unit-testable without a rig and cheap per tick.
//
// Clip drop-in: the baked Mixamo and Mesh2Motion/SupaVoxel clips
// register by name in CLIP_SLOTS with the state weights below as their
// blend inputs (locomotion tiers, crouch, emote, vault, dodge, swing
// catch/release...), mixed best-per-move by default ('hybrid' in
// anim-overlay.js). The procedural overlay there consumes the same
// weights, so a clip replaces a pose without touching this machine.
export const CLIP_SLOTS = [
  'idle','idle_shift','idle_stretch','walk','jog','sprint','strafe_l',
  'strafe_r','backpedal','crouch_idle','crouch_walk','turn_l','turn_r',
  'jump_anticipation','jump_air','land_soft','land_hard','roll','dodge',
  'vault','climb','wall_run','wall_crawl','ceiling_crawl','perch','swim',
  'swing_catch','swing_tension','swing_release','flip_tuck','dive',
  'emote_wave','emote_point','emote_selfie','emote_thumbs'
]
export const EMOTES = ['wave','point','selfie','thumbs']
export const EMOTE_TIME = {wave:2.2,point:1.8,selfie:2.6,thumbs:1.8}

const sat = v => v < 0 ? 0 : v > 1 ? 1 : v
const smooth = (a,b,v) => { const u = sat((v-a)/(b-a)); return u*u*(3-2*u) }
const damp = (a,b,k,dt) => a+(b-a)*(1-Math.exp(-k*dt))
export const wrapAngle = a => Math.atan2(Math.sin(a),Math.cos(a))

// Directional locomotion blend from speed and velocity in facing space
// (localZ forward, localX right). Tiers match the motor paces:
// walk 2.55 (C), jog 7.6 (default), sprint 17.4 (Shift).
export function locomotionBlend(speed,localX=0,localZ=0,out={}) {
  const s = Math.max(0,speed)
  out.idle = 1-smooth(.12,.7,s)
  out.walk = smooth(.12,1.4,s)*(1-smooth(2.9,5.4,s))
  out.jog = smooth(2.9,5.4,s)*(1-smooth(9.5,14.5,s))
  out.sprint = smooth(9.5,14.5,s)
  const dir = s > .25 ? Math.atan2(localX,localZ) : 0
  out.dirAngle = dir
  out.strafe = s > .25 ? Math.abs(Math.sin(dir))*smooth(.25,1.6,s) : 0
  out.strafeSide = Math.sign(Math.sin(dir)) || 0
  out.backpedal = s > .25 ? sat(-Math.cos(dir))*smooth(.25,1.6,s) : 0
  out.forward = s > .25 ? sat(Math.cos(dir)) : 0
  out.tier = s < .35 ? 'idle' : s < 4.2 ? 'walk' : s < 11.5 ? 'jog' : 'sprint'
  return out
}

// A vaultable obstacle: knee-to-waist high, thin enough to clear, with
// room to land beyond it. Heights are relative to the feet.
export const vaultable = ({top,bottom,clearBeyond,speed,jumpPressed}) =>
  top >= .42 && top <= 1.18 && bottom < .55 && clearBeyond &&
  (speed > 3 || (jumpPressed && speed > 1.2))

export const shouldDodge = ({mode,speed,dodgePressed,anchored}) =>
  dodgePressed && !anchored && (mode === 'ground' || mode === 'land')

// Swing pose weights from the motor's own swing bookkeeping. Physics is
// untouched: these only shape the body (catch reach, tension arc,
// release extension, flip tuck, dive streamline, landing prep).
export function swingPose({mode,anchored,tension=0,catchAge=Infinity,
    releaseAge=Infinity,flip=null,dive=false,vy=0,touchdown=Infinity,
    speed=0},out={}) {
  out.catch = anchored ? (1-smooth(.12,.55,catchAge)) : 0
  out.tension = anchored ? sat(tension)*smooth(.05,.4,catchAge) : 0
  out.release = !anchored && releaseAge < .8 ? 1-smooth(.08,.8,releaseAge) : 0
  out.flip = flip ? 1 : 0
  out.dive = dive && (mode === 'air' || mode === 'jump') ? 1 : 0
  out.landPrep = (mode === 'air' || mode === 'jump') && vy < -2
    ? smooth(.65,.18,touchdown)*smooth(2,9,-vy) : 0
  out.airSpeed = smooth(8,34,speed)
  return out
}

export function createFreeMove() {
  const state = {
    crouch:0,crouching:false,emote:null,emoteAge:0,emoteWeight:0,
    idleTime:0,idleTier:0,turn:0,turnSide:0,perch:0,vault:0,vaulting:false,
    dodge:0,slide:0,strafe:false,climbPhase:0,swimPhase:0,crawl:false,
    loco:locomotionBlend(0),swing:swingPose({mode:'ground'}),
    jumpCoil:0,landRecover:0
  }
  let crouchLatch = false,crouchHeld = false,crouchHeldFor = 0
  let prevMode = 'ground',prevYaw = null,emoteCooldown = 0
  function reset() {
    crouchLatch = crouchHeld = false
    state.crouch = 0; state.crouching = false
    state.emote = null; state.emoteWeight = 0; state.idleTime = 0
    state.perch = 0; state.vault = 0; state.vaulting = false; state.dodge = 0; state.slide = 0
    prevYaw = null
  }
  // sample: motor facts. input: {x,y,crouch,dodge,emote,strafe,emoteHold}
  // events the caller acts on are returned via state flags (dodgeStart).
  function update(dt,sample,input) {
    const grounded = sample.mode === 'ground' || sample.mode === 'land'
    const moving = Math.hypot(input.x||0,input.y||0) > .18
    // Crouch: hold X to crouch, tap X to latch it on/off.
    if (input.crouch && !crouchHeld) crouchHeldFor = 0
    if (input.crouch) crouchHeldFor += dt
    if (!input.crouch && crouchHeld && crouchHeldFor < .28 && grounded)
      crouchLatch = !crouchLatch
    crouchHeld = !!input.crouch
    if (!grounded) crouchLatch = false
    state.crouching = grounded && (crouchHeld || crouchLatch)
    state.crouch = damp(state.crouch,state.crouching ? 1 : 0,11,dt)
    if (state.crouch < .002) state.crouch = 0
    // Emotes: grounded and still; any move/jump/grip/dodge cancels.
    emoteCooldown = Math.max(0,emoteCooldown-dt)
    let want = input.emote && EMOTES.includes(input.emote) ? input.emote : null
    if (input.emoteHold && moving) {
      const a = Math.atan2(input.x||0,input.y||0)
      want = Math.abs(a) < .8 ? 'wave' : a >= .8 && a < 2.35 ? 'point'
        : a <= -.8 && a > -2.35 ? 'selfie' : 'thumbs'
    }
    if (want && grounded && sample.speed < 1.2 && emoteCooldown <= 0 &&
        state.emote !== want) {
      state.emote = want; state.emoteAge = 0
    }
    if (state.emote) {
      state.emoteAge += dt
      if (!grounded || moving && !input.emoteHold || input.jump || input.grip ||
          input.dodge || state.emoteAge > EMOTE_TIME[state.emote]) {
        state.emote = null; emoteCooldown = .25
      }
    }
    const emoteTarget = state.emote
      ? smooth(0,.28,state.emoteAge)*
        (1-smooth(EMOTE_TIME[state.emote]-.35,EMOTE_TIME[state.emote],state.emoteAge))
      : 0
    state.emoteWeight = damp(state.emoteWeight,emoteTarget,14,dt)
    // Idle variations escalate the longer the player stands still.
    if (grounded && sample.speed < .25 && !moving && !state.emote && !state.crouching)
      state.idleTime += dt
    else state.idleTime = 0
    state.idleTier = state.idleTime < 4 ? 0 : state.idleTime < 9 ? 1
      : state.idleTime < 16 ? 2 : 3
    // Turn in place: facing swings while the feet stay put.
    const yawRate = prevYaw === null || dt <= 0 ? 0
      : wrapAngle(sample.yaw-prevYaw)/dt
    prevYaw = sample.yaw
    const turnTarget = grounded && sample.speed < 1.4
      ? sat(Math.abs(yawRate)/2.2) : 0
    state.turn = damp(state.turn,turnTarget,10,dt)
    if (Math.abs(yawRate) > .2) state.turnSide = Math.sign(yawRate)
    // Perch: still on a narrow/high support (parapet, rail, pole, duct).
    const perchTarget = grounded && sample.speed < .35 && sample.narrow ? 1 : 0
    state.perch = damp(state.perch,perchTarget,perchTarget ? 2.2 : 9,dt)
    // Jump coil: crouching into a jump, or the windup stance, deepens
    // anticipation; it carries into the first moments airborne.
    if (sample.mode === 'jump' && prevMode !== 'jump')
      state.jumpCoil = Math.max(state.jumpCoil,state.crouch)
    else state.jumpCoil = Math.max(0,state.jumpCoil-dt*2.4)
    if (sample.mode === 'land' && prevMode !== 'land')
      state.landRecover = sat((sample.impact||0)/26)
    else state.landRecover = Math.max(0,state.landRecover-dt*1.9)
    prevMode = sample.mode
    if (sample.mode === 'wall') state.climbPhase += dt*(1.6+sample.speed*.55)
    if (sample.mode === 'swim') state.swimPhase += dt*(1.2+sample.speed*.8)
    state.strafe = !!input.strafe && grounded
    locomotionBlend(sample.speed,sample.localX||0,sample.localZ||0,state.loco)
    swingPose(sample,state.swing)
    return state
  }
  return {state,update,reset,clearCrouchLatch(){ crouchLatch = false },
    get crouchLatched(){ return crouchLatch }}
}

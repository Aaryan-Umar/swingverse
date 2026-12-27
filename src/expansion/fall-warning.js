// Predicted fall-damage warning: will this fall hurt if nothing
// changes, soon enough to do something about it (shoot a web, catch
// a wall, break the dive)? Pure math, unit-tested; expansion/index.js
// owns the DOM cue and feeds this the motor's velocity and clearance
// (action.clearance: height over the highest surface under the player
// or a short lead ahead of them, motor.js).
//
// The prediction is ballistic and deliberately conditional: it assumes
// the current velocity, gravity and surface below all hold until
// touchdown. It reuses health.js fallDamage() on the predicted impact,
// so the cue can never drift from the damage actually dealt -- this
// module changes no balance, it only reads it.
//
// The cue is gated on time-to-impact, not just eventual damage: from
// high up almost every flight would eventually hurt, and warning then
// would be constant noise during normal swinging. Inside the lead
// window the fall is genuinely impending and a web can still save it.

import {fallDamage} from './health.js'

// The motor's gravity, metres per second squared (game/motor.js G;
// duplicated as in player/tricks.js so this stays a pure leaf module).
const G = 23.5
// A held dive falls at this multiple of gravity (motor.js).
const DIVE_GRAVITY = 2.15

// Seconds before predicted touchdown at which the warning opens.
export const FALL_WARNING_LEAD = 1.05

const clamp01 = v => Math.min(1,Math.max(0,v))

// One ballistic sample -> warning state. `level` is 0..1 cue strength
// (0 = no cue); damage/impact/eta are the raw prediction, kept for
// tests and tuning. Inactive samples still report the prediction
// where one exists, with level 0.
export function predictFallWarning({mode, anchored = false, committed = false,
    velocity, clearance, dive = false, wet = false, hp = Infinity} = {}) {
  const idle = {level:0, damage:0, impact:0, slide:0, eta:Infinity,
    lethal:false, label:''}
  const vx = velocity?.x, vy = velocity?.y, vz = velocity?.z
  if (!Number.isFinite(vx) || !Number.isFinite(vy) ||
      !Number.isFinite(vz) || !Number.isFinite(clearance) ||
      clearance < 0)
    return idle
  const gravity = dive ? G*DIVE_GRAVITY : G
  // Energy: impact speed at the surface below, whatever the current
  // vertical direction. Drag near terminal velocity makes this a
  // slight overestimate at extreme speeds, where fallDamage is
  // already capped -- the cue errs loud, never silent.
  const impact = Math.sqrt(vy*vy+2*gravity*clearance)
  const slide = Math.hypot(vx,vz)
  const eta = (vy+impact)/gravity
  // Water softens the landing exactly as the damage path does
  // (expansion/index.js splash): same formula, not a second tuning.
  const damage = wet ? fallDamage(impact*.72,0)*.6 :
    fallDamage(impact,slide)
  const lethal = damage > 0 && damage >= hp
  const predicted = {...idle, damage, impact, slide, eta, lethal}
  // Suppression: only free flight can fall. On a line (swing, zip,
  // corner) the trajectory is not ballistic; on a wall, ground, land
  // or swim there is no fall left to warn about. A committed slam
  // (ground pound / meteor) is the player's own move with no cancel,
  // so warning about it is noise, not agency.
  if (anchored || committed || (mode !== 'air' && mode !== 'jump'))
    return predicted
  if (!(damage > 0) || eta > FALL_WARNING_LEAD) return predicted
  // Severity from predicted HP loss (lethal is always full), scaled
  // by imminence so the cue ramps up as the ground arrives instead
  // of popping in at full strength a second out.
  const severity = lethal ? 1 : clamp01(Math.sqrt(damage/45))
  const imminence = .45+.55*(1-eta/FALL_WARNING_LEAD)
  const level = clamp01(severity*imminence)
  return {...predicted, level,
    label:level > .18 ? (lethal ? 'LETHAL FALL' : 'HARD LANDING') : ''}
}

// Smoothed cue state for the HUD: clearance jumps as roof edges pass
// under the lead probe, and a raw per-frame level would strobe.
// Attack is fast (a warning that lags is no warning), release is a
// short fade (a web catch should visibly save you, not blink off),
// and touchdown clears instantly -- the damage flash owns that frame.
export function createFallWarning() {
  let level = 0, label = '', current = predictFallWarning()
  return {
    get level(){ return level },
    get damage(){ return current.damage },
    get eta(){ return current.eta },
    get lethal(){ return current.lethal },
    // Held through the release fade so the pill never empties while
    // it is still visibly fading after a save.
    get label(){ return level > .18 ? label : '' },
    step(dt, sample) {
      current = predictFallWarning(sample)
      const mode = sample?.mode
      if (mode === 'land' || mode === 'ground' || mode === 'swim') {
        level = 0; label = ''
        return level
      }
      if (current.label) label = current.label
      const step = Math.max(0,dt || 0)
      const tau = current.level > level ? .06 : .18
      level += (current.level-level)*(1-Math.exp(-step/tau))
      if (level < .004) level = 0
      return level
    },
    clear() {
      level = 0; label = ''
      current = predictFallWarning()
    }
  }
}

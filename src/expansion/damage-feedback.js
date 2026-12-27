// Directional damage feedback: where a hit came from, and how bad
// things are. Pure math, unit-tested; expansion/index.js owns the DOM
// (arc ring + low-health vignette) and feeds this the damage path's
// source, which used to be dropped -- hurt(amount, kind) carried no
// direction, so every hit read as the same symmetric red flash, and
// low health had no cue at all once that flash decayed.
//
// Angles: world angles use the body convention atan2(dx, dz) (forward
// = sin/cos of yaw). Screen angles are 0 = ahead (arc at the top of
// the ring), positive = to the player's right, clockwise on screen --
// the same sign combat.js relativeBearing returns for the HUD arrow.
// Arcs store the *world* angle and re-project against the live camera
// yaw every frame, so an arc stays glued to its attacker while the
// player turns instead of rotating with the screen. Sources with no
// meaningful horizontal direction (a fall: the ground, below) use a
// fixed screen angle instead.

const clamp01 = v => Math.min(1,Math.max(0,v))
const wrapAngle = a => Math.atan2(Math.sin(a),Math.cos(a))

export const DAMAGE_ARC_LIFE = 1.15 // seconds an arc stays up
export const LOW_HEALTH_FRACTION = .35 // cue starts below 35% HP

// World angle of a damage source as seen from the player, or null
// when the source carries no usable direction. Accepts a world
// position {x, z} (enemy, car, train front, helicopter) or a ready
// {worldAngle} (building impact: the direction of travel).
export function sourceWorldAngle(player, source) {
  if (!source) return null
  if (Number.isFinite(source.worldAngle)) return source.worldAngle
  if (!player || !Number.isFinite(source.x) || !Number.isFinite(source.z))
    return null
  const dx = source.x-player.x, dz = source.z-player.z
  if (Math.hypot(dx,dz) < .05) return null // on top of us: no direction
  return Math.atan2(dx,dz)
}

// Project a world angle onto the screen ring for a camera aim yaw
// (body convention, e.g. combat.js lensAimYaw(lens.yaw)).
export function screenBearing(camYaw, worldAngle) {
  return -wrapAngle(worldAngle-camYaw)
}

// Fade envelope: full strength through the first beat (the hit must
// register even in peripheral vision), then out by DAMAGE_ARC_LIFE.
export function damageArcEnvelope(age, life = DAMAGE_ARC_LIFE) {
  if (!(age >= 0) || age >= life) return 0
  const hold = .25
  if (age <= hold) return 1
  return Math.pow(1-(age-hold)/(life-hold),1.2)
}

// A small pool of simultaneous arcs (a brawl can hit from two sides
// inside one fade). Repeat hits from roughly the same direction
// refresh that arc instead of stacking near-duplicates; beyond the
// cap the faintest arc is dropped for the new one.
export function createDamageArcs({max = 4, life = DAMAGE_ARC_LIFE} = {}) {
  let arcs = []
  const sameDirection = (a,b) =>
    (Number.isFinite(a.worldAngle) && Number.isFinite(b.worldAngle) &&
      Math.abs(wrapAngle(a.worldAngle-b.worldAngle)) < .38) ||
    (Number.isFinite(a.screenAngle) && Number.isFinite(b.screenAngle) &&
      Math.abs(wrapAngle(a.screenAngle-b.screenAngle)) < .38)
  return {
    get count(){ return arcs.length },
    // Returns false when the hit carried no direction (the caller
    // still shows the symmetric flash; there is just no arc to draw).
    hit({amount = 0, worldAngle = null, screenAngle = null,
         lethal = false} = {}) {
      if (!Number.isFinite(worldAngle) && !Number.isFinite(screenAngle))
        return false
      const strength = lethal ? 1 :
        Math.min(1,Math.max(.38,.38+Math.max(0,amount)/55))
      const next = {worldAngle, screenAngle, strength, age:0}
      const existing = arcs.find(a => sameDirection(a,next))
      if (existing) {
        existing.worldAngle = worldAngle
        existing.screenAngle = screenAngle
        existing.strength = Math.max(existing.strength,strength)
        existing.age = 0
        return true
      }
      if (arcs.length >= max) {
        let faintest = 0, faintValue = Infinity
        arcs.forEach((a,i) => {
          const v = a.strength*damageArcEnvelope(a.age,life)
          if (v < faintValue) { faintValue = v; faintest = i }
        })
        arcs.splice(faintest,1)
      }
      arcs.push(next)
      return true
    },
    step(dt) {
      const step = Math.max(0,dt || 0)
      for (const a of arcs) a.age += step
      arcs = arcs.filter(a => a.age < life)
    },
    // What to paint this frame: screen angle + opacity per arc.
    view(camYaw) {
      return arcs.map(a => ({
        angle:Number.isFinite(a.screenAngle) ? a.screenAngle :
          screenBearing(camYaw,a.worldAngle),
        opacity:a.strength*damageArcEnvelope(a.age,life)
      })).filter(a => a.opacity > 0)
    },
    clear(){ arcs = [] }
  }
}

// Low-health severity 0..1: 0 at/above the threshold, rising faster
// than linear below it so the cue is already readable at 30% HP
// instead of only in the last few points.
export function lowHealthLevel(hp, max = 100) {
  if (!(max > 0) || !Number.isFinite(hp)) return 0
  const fraction = clamp01(hp/max)
  if (fraction >= LOW_HEALTH_FRACTION) return 0
  return Math.pow((LOW_HEALTH_FRACTION-fraction)/LOW_HEALTH_FRACTION,.65)
}

// Persistent vignette opacity for the current HP. Unlike the damage
// flash this never decays while HP stays low: a heartbeat pulse rides
// on a floor that stays clearly visible, quickening as HP drops.
// Reduced-shake players get the same steady cue with no pulse.
export function lowHealthOpacity(hp, t = 0,
    {max = 100, reduced = false} = {}) {
  const level = lowHealthLevel(hp,max)
  if (!level) return 0
  const base = level*(.3+.55*level)
  if (reduced) return Math.min(.85,base*.97)
  const pulse = Math.pow(Math.max(0,
    Math.sin(t*(1.1+1.3*level)*Math.PI*2)),3)
  return Math.min(.85,base*(.82+.3*pulse))
}

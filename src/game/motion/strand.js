import { Vector3, MathUtils } from 'three'
import { hooks } from './hooks.js'

const { clamp, smoothstep } = MathUtils
// A held line that has gone over the top of its swing lets go after LOOSE
// seconds up there, or once the body is OVER of its length (at least
// OVER_MIN m) above the grip and still climbing away from it.
const LOOSE = 3, OVER = .5, OVER_MIN = 8

// A moving anchor (the helicopter's skids) is a deliberate catch, never a
// substitute for the building line the pick chose: it only takes a throw
// no building answered, aimed almost straight at it, whose arc bottom
// (anchor height less the line's length, less the hand's height over the
// feet) stays clear of the ground under the throw. The expansion's first
// version let any helicopter inside a 63-degree cone steal the throw from
// a building, which swapped the tuned short arc for a huge slow pendulum
// on a moving point and dragged its bottom toward the street.
export function acceptMovingAnchor(moving,building,ground) {
  if (!moving || building) return false
  const bottom = moving.point.y-moving.dist-1.28
  return moving.dot > .85 && moving.dist < 175 && bottom > ground+1.5
}

// A one-way rope constraint. Take up slack as we approach, pay in line
// under load, and keep the tangential velocity on release.
export function strand(geo,body,p,v,action) {
  const {pick,clear,found} = hooks(geo)
  const origin = new Vector3(), axis = new Vector3(), tangent = new Vector3()
  const course = new Vector3(), aim = new Vector3(), drift = new Vector3()
  let fast = 0
  let length, last, hand = 1, delay = 0
  let turn = 0, boost = 0, span, elapsed, peak = 0, back = false
  // `solid`: what a cast line hangs from (-1 for a hoist). `slack`: a held
  // line has gone over the top of its arc. `loose`: for how long.
  let solid = -1, slack = false, loose = 0, pulled = false

  function reset() {
    drift.set(0,0,0)
    last = null
    hand = 1
    delay = 0
  }

  function cancel() {
    turn = boost = action.releaseRise = 0
  }

  // Timed pull (Shift tapped on the line): one per catch, best as the
  // line comes through the low point under load. A well-timed pull
  // reels a little line in and drives the legs through the bottom;
  // too early or too late it does almost nothing and is not spent, so
  // the press can be retried as the bottom arrives. Returns quality.
  function pull(heading) {
    if (!action.anchor || pulled) return 0
    origin.copy(p).y += 1.28
    axis.subVectors(action.anchor,origin)
    const dist = axis.length()
    if (dist < 6) return 0
    const ahead = axis.dot(course)/dist
    const window = (1-smoothstep(ahead,.02,.62))*smoothstep(ahead,-.38,-.04)
    const loaded = smoothstep(v.length(),14,34)*smoothstep(action.age,.05,.25)
    const quality = window*loaded
    if (quality < .12) return 0
    pulled = true
    axis.multiplyScalar(1/dist)
    tangent.copy(course).lerp(heading,.35)
    tangent.addScaledVector(axis,-tangent.dot(axis))
    if (tangent.lengthSq() > .01) {
      tangent.normalize()
      v.addScaledVector(tangent,1.6+3.6*quality)
    }
    length = Math.max(3,length*(1-.075*quality))
    action.pullQuality = quality
    action.pullAge = 0
    return quality
  }

  function release(wait=0) {
    cancel()
    if (action.anchor) {
      last = action.anchor.moving ? action.anchor.clone() : action.anchor
      hand = -action.hand
    }
    if (wait <= .31) drift.set(0,0,0)
    delay = wait
    action.hand = 0
    action.tension = 0
    action.anchor = null
    action.anchorMoving = false
    action.slack = 0
    fast = peak = 0
    solid = -1
    slack = false
    pulled = false
  }

  function attach(dt,heading,pitch,power) {
    delay -= dt
    if (delay > 0 && drift.lengthSq() > 0 && drift.dot(heading) < .72) delay = 0
    if (delay > 0) return false
    drift.set(0,0,0)
    origin.copy(p).y += 1.28
    const angle = clamp(pitch,-.93,.93)
    aim.copy(heading).multiplyScalar(Math.cos(angle)).y = -Math.sin(angle)
    let anchor = pick(origin,aim,v,last,hand,power,action.clearance)
    // A moving anchor (the helicopter's skids) only takes a throw no
    // building answered and that was aimed at it (acceptMovingAnchor).
    const moving = geo.swingAnchor?.(origin,aim,v)
    if (moving && !anchor &&
        acceptMovingAnchor(moving,anchor,body.below(p.x,p.y,p.z)?.y ?? -22.2))
      anchor = moving.point
    if (!anchor) {
      delay = .065
      return false
    }
    cancel()
    back = slack = pulled = false
    solid = found()
    course.copy(heading)
    axis.subVectors(anchor,origin)
    length = axis.length()
    action.hand = axis.x*course.z-axis.z*course.x > 0 ? 1 : -1
    action.anchor = anchor
    action.anchorMoving = !!anchor.moving
    action.slack = 0
    catchSpeed()
    return true
  }

  function catchSpeed() {
    const speed = v.length()
    fast = smoothstep(speed,51,80)
    if (v.y < -49 && fast > 0 && action.catchAge > .68) {
      action.catchSpeed = speed
      action.catchAge = 0
    }
  }

  function hoist(point,heading) {
    origin.copy(p).y += 1.28
    if (!clear(origin,point)) return false
    release()
    if (heading) course.copy(heading)
    pulled = false
    action.anchor = point.clone()
    action.hand = hand
    length = origin.distanceTo(point)
    if (v.y < -29) catchSpeed()
    return true
  }

  // On the way up, finish the pull as the line goes slack. Turn the
  // existing velocity through the arc over several ticks. Tapping an
  // unloaded line, falling away from one or dropping a wall grip earns
  // no lift. Release near the bottom for distance, later for height.
  // Quality grades the timing: best on a loaded upswing, nothing on the
  // way down. A good release is paid in speed and builds the chain.
  function launch(heading,manual) {
    const speed = v.length(), across = Math.hypot(v.x,v.z)
    const angle = Math.atan2(v.y,across)
    const loaded = smoothstep(action.age,.102,.285)*smoothstep(Math.max(action.tension,peak),.08,.54)*
      smoothstep(speed,13,31)*smoothstep(across,8,19)
    const weight = loaded*smoothstep(angle,-.22,.195)
    const timing = smoothstep(angle,.02,manual ? .2 : .34)*(1-.45*smoothstep(angle,.8,1.2))
    const quality = loaded*timing*(manual ? 1 : .55)
    const rush = smoothstep(speed,57,97)
    const limit = manual ? .99-.246*rush : .82-.24*rush
    const power = manual ? 1 : smoothstep(speed,24,40)
    // Early on the upswing a release throws forward, late it throws up.
    const late = manual ? smoothstep(angle,.16,.42) : 0
    const pull = power*weight*clamp((limit-angle)*.8,0,(manual ? .04+.29*late : .09+.135*rush)+.028*rush)
    const kick = quality*(manual ? (2+.1*Math.min(speed,60))*(1-.6*late) : 2.5+.075*Math.min(speed,60))*(1-rush)
    // A hand's release pays its kick out over the follow-through.
    const paced = manual && pull > 0 && across >= 3
    if (!paced && kick > 0 && speed > 1) v.multiplyScalar(1+kick/speed)
    const rise = (speed+kick)*Math.sin(angle+pull)
    const travel = (speed+kick)*Math.cos(angle+pull)
    const ridden = action.age
    release(manual ? 0 : coast(heading,rise,travel/Math.max(.001,across)))
    if (weight > 0) action.releaseRise = Math.max(0,rise)
    // A tap that never loaded the line is not a swing. Leave the chain alone.
    if (ridden > .3 || loaded > 0) {
      action.releaseQuality = quality
      action.releaseAge = 0
      // The grade is recorded with the quality it belongs to, never on
      // its own: a tap that never loaded the line must not relabel the
      // last real release, and the HUD chip (hud.js) reads the pair.
      action.releaseGrade = angle < -.05 ? 'dive' : angle < .28 ? 'speed' : 'height'
      action.releaseManual = manual
      // A line left to let go by itself keeps a chain alive but only
      // builds it half way. The rest is earned by hand.
      const gain = (quality-.42)*.46
      action.flow = gain > 0 ? Math.max(action.flow,Math.min(manual ? 1 : .35,action.flow+gain)) :
        Math.max(0,action.flow+gain)
    }
    turn = pull
    boost = paced ? Math.max(0,kick) : 0
    span = .145+.032*rush
    elapsed = 0
  }

  // Returns the speed over the ground that a hand's release paid out in
  // this step, which the flight's pace limit lets through.
  function follow(dt) {
    if (!turn) return 0
    const a = 1-elapsed/span
    elapsed = Math.min(span,elapsed+dt)
    const b = 1-elapsed/span
    const share = (a*a-b*b)*1.5-.5*(a*a*a-b*b*b)
    const angle = turn*share
    const speed = v.length()
    let paid = 0
    if (boost && speed > 1) {
      paid = boost*share*Math.hypot(v.x,v.z)/speed
      v.multiplyScalar(1+boost*share/speed)
    }
    if (elapsed === span) turn = boost = 0
    const across = Math.hypot(v.x,v.z)
    if (across < 3) {
      turn = boost = 0
      return paid
    }
    const c = Math.cos(angle), s = Math.sin(angle)
    const scale = Math.max(0,c-s*v.y/across)
    v.set(v.x*scale,v.y*c+across*s,v.z*scale)
    return paid
  }

  function coast(heading,rise,scale) {
    if (action.age < .22 || course.dot(heading) < .4) return .12
    // Leave space for the upswing. Allow a deliberate recast or a turn
    // to interrupt the coast. Look far enough ahead to clear the next
    // roof, without throwing again while the feet are still near this one.
    drift.copy(heading)
    const free = clamp((rise+8)/23.5,.22,1.2+.19*smoothstep(v.length(),55,90))
    const lead = free+.32
    const steps = Math.ceil(lead/.09)
    let wait = free
    for (let i=2; i<=steps; ++i) {
      const t = i*lead/steps
      const x = p.x+t*v.x*scale, z = p.z+t*v.z*scale
      const y = p.y+t*(rise-11.75*t)
      const floor = body.below(x,y+9,z,24,1.35)
      const gap = y-(floor?.y ?? -22.2)
      if (gap < 15 && !(t < .55 && rise > 15 && gap > 3)) {
        const early = Math.max(.135,t-.5)
        wait = Math.min(wait,early+(free-early)*smoothstep(gap,4,15))
        if (wait <= .135) break
      }
    }
    return wait
  }

  // A cast line is not cut by the solid it hangs from: the ledge under the
  // grip, or the corner of its own tower. A climb's line sees as it
  // always has.
  function visible(strict) {
    if (action.anchorMoving) return true
    origin.copy(p).y += 1.28
    return !geo.occluded(origin,action.anchor,strict ? -1 : solid)
  }

  function swing(dt,heading,steer,powered,pitch,rising,approach) {
    const {anchor,age} = action
    origin.copy(p).y += 1.28
    axis.subVectors(anchor,origin)
    const ahead = axis.dot(course), dist = axis.length()
    const hoisting = rising || approach
    // A climb's line ends level with its grip or out of sight. A swing's
    // line is cut by what blocks it after the move (see visible).
    if (dist < 4 || hoisting && (axis.y < .95 || !clear(origin,anchor))) return false
    // A held line stays on until the player lets go: past the low point
    // it carries on as a pendulum, up, over the top if the speed is
    // there, and back if it runs out.
    if (!hoisting && axis.y < .95) return over(dt,dist)
    slack = false
    action.slack = 0
    const across = Math.hypot(v.x,v.z)
    // Only the line thrown ahead to reach a wall is taken in by itself.
    if (approach && !rising) {
      if (age > .23 && steer > .6 && course.dot(heading) < -.25) return false
      if (age > .35 && (ahead < -clamp(.43*across,8,19) || age > 3.4 || (v.dot(course) < 0 && age > 1))) return false
    }
    // The help a swing gets, from the legs and from the weight of the
    // drop, belongs to the first pass under the grip. It fades out well
    // up the far side, and a swing that has come back is a plain
    // pendulum, kept alive by a small pump with the motion.
    if (!hoisting && !back && age > .35 && v.dot(course) < 0) back = true
    const help = hoisting ? 1 : back ? 0 : 1-smoothstep(-ahead/dist,.38,.7)
    axis.multiplyScalar(1/dist)
    // A short remaining drop preloads the line for a late catch.
    const time = action.clearance/Math.max(1,-v.y)
    const urgency = fast*(1-smoothstep(time,.08,.34))
    const taut = smoothstep(age+.055*urgency,.066-.056*fast,.18-.092*fast)
    // Pump along the swing plane. Steering across that plane changes the
    // orbit, including around the corners of buildings.
    tangent.copy(course).lerp(heading,steer)
    tangent.addScaledVector(axis,-tangent.dot(axis))
    tangent.multiplyScalar(1/Math.max(.48,tangent.length()))
    if (tangent.y < 0) tangent.y *= .3
    // The legs only get a swing going. Above a jog, speed comes from the
    // drop: the line is heavier on the way down than on the way back up.
    const power = hoisting ? (powered ? 5.8 : 3.4)+14*(1-smoothstep(across,15,powered ? 43 : 36)) :
      (powered ? 5 : 3.4)+15*(1-smoothstep(across,13,powered ? 38 : 34))
    if (!rising) {
      if (back) {
        const along = v.dot(tangent)
        v.addScaledVector(tangent,Math.sign(along)*2.4*smoothstep(Math.abs(along),1,6)*taut*dt)
      } else {
        // Near the street the legs stop pumping the arc downward; the
        // clearance reel below owns the bottom of a shallow swing.
        const nearGround = action.clearance < 7 && v.y < 0 ? (powered ? .08 : .35) : 1
        v.addScaledVector(tangent,power*help*taut*nearGround*dt)
      }
    }

    // Keep a little daylight beneath the boots when the bottom of a long
    // arc would hit asphalt or a low roof. Only reel toward the real grip.
    const lead = .52
    const floor = body.below(p.x+lead*v.x,p.y+10,p.z+lead*v.z)
    const near = body.below(p.x,p.y+1,p.z)
    const surface = Math.max(floor?.y ?? -20,near?.y ?? -20)
    const margin = hoisting ? 7 : 4.6
    let low = clamp((surface+margin-p.y-v.y*lead)/5,0,1)
    // The arc's own bottom counts too, not just where the feet are now:
    // a shallow line to a low roof (the common throw in a low city) has
    // its bottom under the street long before the feet get near it, and
    // the reel below was gated by the line's steepness, so it never
    // shortened in time and the swing dragged through the floor. Engage
    // the same clearance help while still travelling toward the bottom;
    // an arc whose bottom already clears the surface is untouched.
    if (!hoisting && anchor.y < 85 && surface < -5) {
      const bottom = anchor.y-length-1.28
      const arc = clamp((surface+margin-bottom)/7,0,1)
      low = Math.max(low,arc*smoothstep(ahead,-10,6))
    }
    // While under tension, the lower arc bends more gently than free
    // fall. Check for narrow obstacles between here and the next rooftop.
    let hazard = 0
    for (let i=2; i<=4 && hazard<1; ++i) {
      const t = .23*i
      const y = p.y+t*(v.y-7*t)
      const roof = body.below(p.x+t*v.x,y+13,p.z+t*v.z,25,1.2)
      if (roof) hazard = Math.max(hazard,1-smoothstep(y-roof.y,1,5))
    }
    const lift = smoothstep(axis.y,.08,.58)
    const radial = v.dot(axis)
    if (!hoisting) {
      // Round a level approach onto the arc instead of waiting for the
      // slack to run out under the anchor. Speed is kept, only the
      // heading drops. Leave a climb towards the grip alone.
      const speed = v.length()
      const side = Math.sqrt(Math.max(0,speed*speed-radial*radial))
      const down = smoothstep(side,.42*speed,.7*speed)*(1-low)*(1-hazard)*(1-fast)
      if (radial > 0 && speed > 6 && down > 0 && v.y < .25*speed && ahead > 0) {
        const k = (1-Math.exp(-dt*9))*down*taut
        v.addScaledVector(axis,-radial*k)
        v.multiplyScalar(speed/Math.max(1,v.length()))
      }
      // Heavier into the drop, lighter out of it.
      const heavy = v.y < 0 ? .6+.25*flow() : -.16*smoothstep(v.y,0,9)
      v.y -= 23.5*heavy*help*taut*dt*(1-low)
    }
    const drive = hoisting ? (powered ? 19 : 11)-clamp(pitch,-.82,.84)*6+Math.max(0,-pitch)*6 :
      (powered ? 3.4 : 1.8)+Math.max(0,-pitch)*13
    const takeUp = Math.max(drive+(31-drive)*low,38*hazard)
    // The clearance part of the reel is not gated by `lift` (the line's
    // steepness): a shallow line is exactly the one whose bottom is in
    // the street, and it must still shorten. Squared, so a marginal arc
    // is nudged and only a floor-bound one is hauled in hard.
    const reel = hoisting ? (powered ? 34 : 25)*taut :
      Math.max(takeUp*lift,(36+(powered?Math.max(0,v.length()-42)*1.6:0))*low*low)*smoothstep(ahead,-12,5)*taut
    length = Math.max(3,dist-.75,Math.min(length,dist)-reel*dt)
    // Moving anchor: constraint acts on velocity relative to the
    // anchor, so the ship carries the player instead of the line
    // stretching behind it and snapping taut.
    const anchorVel = action.anchorMoving ? anchor.velocity : null
    const radial2 = v.dot(axis)-(anchorVel ? anchorVel.dot(axis) : 0)
    const side2 = Math.max(0,v.lengthSq()-radial2*radial2)
    // Solve the sphere at the end of this step. Only the radial component
    // may change. Limit the first catch so a fast dive rounds into the arc.
    const radius = Math.sqrt(Math.max(0,length*length-side2*dt*dt))
    const base = Math.min(powered ? 175 : 150,84+side2/dist)
    const reserve = v.y < 0 ? Math.min(1400,v.y*v.y/Math.max(4,action.clearance-7)) : 0
    const cap = base+fast*(Math.max(260+side2/dist,reserve)-base)
    const load = clamp((dist-radius)/dt-radial2,0,dt*cap)*taut
    const work = -load*(2*radial2+load)
    v.addScaledVector(axis,load)
    // Feed part of the kinetic energy absorbed by a stretched line back
    // into the swing plane. Bound the pump to round out the turn.
    if (fast && work > 0 && v.y < 0 && !rising && !approach) {
      tangent.copy(course).lerp(heading,steer)
      tangent.addScaledVector(axis,-tangent.dot(axis)).normalize()
      const along = v.dot(tangent)
      const pump = Math.sqrt(along*along+work*fast*.93)-Math.abs(along)
      // Let the line brake into a facade instead of pumping against it.
      const lead = Math.max(5,Math.min(14,v.length()*.16))
      if (body.clear(p.x+tangent.x*lead,p.y+v.y*.10,p.z+tangent.z*lead))
        v.addScaledVector(tangent,Math.min(pump,dt*(340+450*urgency)))
    }
    if (!rising && steer > .05) {
      // Apply the steering input in the tangent plane of the line. This
      // counters an off-axis pull while preserving the radial constraint.
      const across = heading.x*v.z-heading.z*v.x
      const limit = Math.max(0,v.dot(heading))*(hoisting ? .18 : .05)+.35
      if (Math.abs(across) > limit) {
        tangent.set(-heading.z,0,heading.x)
        tangent.addScaledVector(axis,-tangent.dot(axis))
        const delta = (clamp(across,-limit,limit)-across)/Math.max(.06,tangent.lengthSq())
        // Holding a course cancels the sideways pull of an off-axis grip.
        // A demanded turn has to work against the momentum instead.
        const held = smoothstep(v.dot(heading)/Math.max(1,Math.hypot(v.x,v.z)),.72,.96)
        const turn = (hoisting ? 150+fast*230 : 38+112*held+fast*230)*dt
        v.addScaledVector(tangent,clamp(delta,-turn,turn)*steer)
      }
    }
    const tension = clamp((load/dt+reel)*.022,0,1)
    action.tension += (tension-action.tension)*(1-Math.exp(-dt*14))
    peak = Math.max(action.tension,peak-dt*1.4)
    return true
  }
  // Level with the grip or above it the line pulls only when the body is
  // as far out as the line is long, so it hangs loose over the top. Back
  // below the grip it is an ordinary swing again, taking up what slack is
  // left as it always does. A climb's line never comes here.
  function over(dt,dist) {
    if (!slack) {
      slack = true
      loose = 0
    }
    loose += dt
    axis.multiplyScalar(1/dist)
    const radial = v.dot(axis)
    if (loose > LOOSE || -axis.y*dist > Math.max(OVER_MIN,OVER*length) && v.y > 0 && radial < 0) return false
    const side = Math.max(0,v.lengthSq()-radial*radial)
    const radius = Math.sqrt(Math.max(0,length*length-side*dt*dt))
    const cap = Math.min(150,84+side/dist)
    const anchorVel = action.anchorMoving ? action.anchor.velocity : null
    const relRadial = radial-(anchorVel ? anchorVel.dot(axis) : 0)
    const load = clamp((dist-radius)/dt-relRadial,0,dt*cap)
    v.addScaledVector(axis,load)
    action.slack = Math.max(0,length-dist)
    const tension = clamp(load/dt*.022,0,1)
    action.tension += (tension-action.tension)*(1-Math.exp(-dt*14))
    peak = Math.max(action.tension,peak-dt*1.4)
    return true
  }
  const flow = () => action.flow || 0
  // Swinging back along the line it was cast on, with the stick still
  // asking for that way: a pendulum's return, not a turn.
  const returning = heading => !!action.anchor && v.x*course.x+v.z*course.z < 0 && heading.dot(course) > 0
  return {reset,attach,swing,release,hoist,visible,launch,follow,cancel,returning,pull}
}

// Contextual parkour on top of the existing motor/acrobat: a ground roll
// on dive, an air flip on jump with room, ceiling crawling under overhangs
// while holding grip, and stronger whole-body swing orientation. Existing
// rolls/flips/wall-climbs in the motor and acrobat remain untouched.
export const shouldRoll = ({mode,speed,divePressed}) =>
  divePressed && (mode === 'ground' || mode === 'land') && speed > 3
// A flip only well clear of the swing that launched it: pressing jump
// while anchored (or just after release) must never start one, or the
// body pivots awkwardly around the rope's release point.
export const shouldFlip = ({mode,speed,clearance,jumpPressed,anchored,releaseAge=Infinity,vy=0}) =>
  jumpPressed && mode === 'air' && !anchored && releaseAge > .45 && vy < 2 &&
  speed > 11 && clearance > 11
export const crawlSpeed = input => 3.4*Math.min(1,Math.hypot(input.x||0,input.y||0))
// Ceiling crawl is a slow, deliberate move. It must never trigger on a
// swing-speed pass under an overhang: entry eats the grip input (so the
// throw the player just pressed never happens) and after() zeroes the
// velocity, which reads as the swing dying and dropping to the floor.
export const shouldCrawl = ({mode,speed,vy,grip,anchored,releaseAge=Infinity}) =>
  grip && !anchored && (mode === 'wall' || mode === 'air') &&
  speed < 7 && Math.abs(vy) < 7 && releaseAge > .4
// A pose nudge only. The acrobat already leans the body into the swing
// through the bones; rotating the whole root about the feet by the old
// .38/.35 rad double-leaned it, swung the head ~0.6 m sideways, and
// clipped the body through the street at the bottom of the arc.
export function swingBank(anchor,position,velocity,tension) {
  if (!anchor) return {bank:0,lean:0}
  const dx = anchor.x-position.x, dz = anchor.z-position.z
  const dist = Math.max(1,Math.hypot(dx,dz))
  const side = (velocity.x*dz-velocity.z*dx)/dist
  return {
    bank:Math.max(-.14,Math.min(.14,side*.007*(0.4+tension))),
    lean:Math.max(-.08,Math.min(.12,-velocity.y*.003+tension*.05))
  }
}

export function createParkour(ctx,{motor}) {
  let roll = 0, flip = 0, crawl = null, prevDive = false, prevJump = false
  let bankNow = 0, leanNow = 0, prevPos = null
  // The y offset frame() last added to the root, and the root y it left
  // behind. A step rewrites root.position from the motor, clearing the
  // offset; a second render without a step (paused, refresh) does not,
  // and must not stack another offset on top.
  let appliedY = 0, appliedAtY = null
  function reset() {
    roll = flip = 0; crawl = null; bankNow = leanNow = 0
    appliedY = 0; appliedAtY = null
    const root = ctx.actor?.root
    if (root) { root.rotation.x = 0; root.rotation.z = 0 }
  }
  const nearby = []
  function ceilingAt(p) {
    const shapes = motor.geo.query(p.x-2,p.z-2,p.x+2,p.z+2,nearby,p.y+1.2,p.y+3.6)
    let best = null
    for (const s of shapes) {
      if (s.dynamic || !s.player || s.tag === 'car') continue
      if (s.minY < p.y+1.45 || s.minY > p.y+3.4) continue
      if (!motor.geo.overlap(s,p.x,p.z,.25)) continue
      if (!best || s.minY < best.minY) best = s
    }
    return best
  }
  function before(dt,input) {
    const action = motor.action, p = motor.position, v = motor.velocity
    // A respawn/teleport (R, death, elevator) must not carry a crawl,
    // roll or flip pose into the new spot: that left the character
    // inverted after pressing R.
    if (prevPos && Math.hypot(p.x-prevPos.x,p.y-prevPos.y,p.z-prevPos.z) > 60) reset()
    prevPos = {x:p.x,y:p.y,z:p.z}
    const divePressed = !!input.dive && !prevDive
    const jumpPressed = !!(input.jumpDown || input.jump) && !prevJump
    prevDive = !!input.dive; prevJump = !!(input.jumpDown || input.jump)
    if (roll > 0) roll = Math.max(0,roll-dt/.62)
    if (flip > 0) flip = Math.max(0,flip-dt/.78)
    if (crawl) {
      if (jumpPressed || divePressed || !input.grip) {
        crawl = null
        if (jumpPressed) { v.y = Math.max(v.y,9.5); }
      } else {
        input.grip = input.gripDown = false
        input.jump = input.jumpDown = false
      }
      return
    }
    if (shouldRoll({mode:action.mode,speed:Math.hypot(v.x,v.z),divePressed})) {
      roll = 1
      const speed = Math.hypot(v.x,v.z) || 1
      v.x += v.x/speed*2.4; v.z += v.z/speed*2.4
      input.dive = false
    } else if (shouldFlip({mode:action.mode,speed:v.length(),
        clearance:action.clearance,jumpPressed,anchored:!!action.anchor,
        releaseAge:action.releaseAge,vy:v.y})) {
      flip = 1
    } else if (shouldCrawl({mode:action.mode,speed:Math.hypot(v.x,v.z),vy:v.y,
        grip:!!input.grip,anchored:!!action.anchor,releaseAge:action.releaseAge})) {
      const ceiling = ceilingAt(p)
      if (ceiling) {
        crawl = {y:ceiling.minY-1.72}
        input.grip = input.gripDown = false
      }
    }
  }
  function after(dt,input) {
    if (!crawl) return
    const p = motor.position, v = motor.velocity
    const speed = crawlSpeed(input)
    if (speed > 0) {
      const yaw = motor.yaw
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
      const rx = -fz, rz = fx
      const x = input.x||0, y = input.y||0
      const len = Math.max(1,Math.hypot(x,y))
      p.x += (fx*y/len+rx*x/len)*speed*dt
      p.z += (fz*y/len+rz*x/len)*speed*dt
    }
    const ceiling = ceilingAt({...p,y:crawl.y})
    if (!ceiling) { crawl = null; return }
    crawl.y = ceiling.minY-1.72
    p.y = crawl.y
    v.set(0,0,0)
    motor.action.mode = 'wall'
  }
  function frame() {
    const actor = ctx.actor
    if (!actor) return
    const root = actor.root
    // Undo last frame's offset if no step has rewritten the root since
    // (see appliedY above), then apply this frame's exactly once.
    if (appliedY && appliedAtY !== null &&
        Math.abs(root.position.y-appliedAtY) < 1e-9) root.position.y -= appliedY
    appliedY = 0; appliedAtY = null
    const lift = dy => {
      root.position.y += dy
      appliedY = dy; appliedAtY = root.position.y
    }
    if (crawl) {
      root.rotation.x = Math.PI
      root.rotation.z = 0
      lift(1.72)
      return
    }
    if (roll > 0) {
      // About the body's centre, like the flip: the old dip lowered the
      // root while the body rotated about the feet, sweeping it through
      // the floor for half the roll.
      const angle = -(1-roll)*Math.PI*2
      root.rotation.x = angle
      root.rotation.z = 0
      lift(.85*(1-Math.cos(angle)))
      return
    }
    if (flip > 0) {
      // Rotate about the body's centre, not the root at the feet:
      // lift by h(1-cos) so the somersault turns in place.
      const t = 1-flip, eased = t*t*(3-2*t), angle = -eased*Math.PI*2
      root.rotation.x = angle
      root.rotation.z = 0
      lift(.85*(1-Math.cos(angle)))
      return
    }
    const action = motor.action
    // Smoothed, gentler bank/lean: snapping the whole root to the raw
    // values read as pivoting over a fixed point while swinging.
    let bank = 0, lean = 0
    if (action.anchor && action.mode === 'swing')
      ({bank,lean} = swingBank(action.anchor,motor.position,motor.velocity,action.tension))
    bankNow += (bank-bankNow)*.12
    leanNow += (lean-leanNow)*.12
    root.rotation.z = bankNow
    root.rotation.x = leanNow
  }
  return {before,after,frame,reset,get crawling(){ return !!crawl },
    get rolling(){ return roll > 0 },get flipping(){ return flip > 0 }}
}

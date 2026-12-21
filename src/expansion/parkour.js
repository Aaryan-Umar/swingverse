// Contextual parkour on top of the existing motor/acrobat: a ground roll
// on dive, an air flip on jump with room, ceiling crawling under overhangs
// while holding grip, and stronger whole-body swing orientation. Existing
// rolls/flips/wall-climbs in the motor and acrobat remain untouched.
export const shouldRoll = ({mode,speed,divePressed}) =>
  divePressed && (mode === 'ground' || mode === 'land') && speed > 3
export const shouldFlip = ({mode,speed,clearance,jumpPressed,anchored}) =>
  jumpPressed && mode === 'air' && !anchored && speed > 11 && clearance > 11
export const crawlSpeed = input => 3.4*Math.min(1,Math.hypot(input.x||0,input.y||0))
export function swingBank(anchor,position,velocity,tension) {
  if (!anchor) return {bank:0,lean:0}
  const dx = anchor.x-position.x, dz = anchor.z-position.z
  const dist = Math.max(1,Math.hypot(dx,dz))
  const side = (velocity.x*dz-velocity.z*dx)/dist
  return {
    bank:Math.max(-.62,Math.min(.62,side*.028*(0.4+tension))),
    lean:Math.max(-.45,Math.min(.55,-velocity.y*.012+tension*.22))
  }
}

export function createParkour(ctx,{motor}) {
  let roll = 0, flip = 0, crawl = null, prevDive = false, prevJump = false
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
        clearance:action.clearance,jumpPressed,anchored:!!action.anchor})) {
      flip = 1
    } else if (input.grip && (action.mode === 'wall' || action.mode === 'air')) {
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
    if (crawl) {
      root.rotation.x = Math.PI
      root.position.y += 1.72
      return
    }
    if (roll > 0) {
      root.rotation.x = -(1-roll)*Math.PI*2
      root.position.y -= Math.sin((1-roll)*Math.PI)*.55
      return
    }
    if (flip > 0) {
      root.rotation.x = -(1-flip)*Math.PI*2
      return
    }
    const action = motor.action
    if (action.anchor && action.mode === 'swing') {
      const {bank,lean} = swingBank(action.anchor,motor.position,motor.velocity,action.tension)
      root.rotation.z = bank
      root.rotation.x = lean
    } else {
      root.rotation.z = 0
      if (action.mode !== 'wall') root.rotation.x = 0
    }
  }
  return {before,after,frame,get crawling(){ return !!crawl },
    get rolling(){ return roll > 0 },get flipping(){ return flip > 0 }}
}

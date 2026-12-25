import {createFreeMove,vaultable,shouldDodge,wrapAngle} from '../player/free-move.js'
export {locomotionBlend,swingPose,CLIP_SLOTS,EMOTES} from '../player/free-move.js'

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
// Root offset that keeps the body centre (0,h,0) fixed while the
// root rotates by angle about the feet: offset = centre - R*centre,
// in the pre-yaw body frame. Y-only lift left the centre orbiting
// the feet +-h horizontally -- the off-centre 360 Nathan filmed.
export function pivotOffset(angle,axis='x',h=.85) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return axis === 'z'
    ? {x:h*s,y:h*(1-c),z:0}
    : {x:0,y:h*(1-c),z:-h*s}
}
// Flip easing: near-constant angular velocity, faster through the
// tucked middle, never the smoothstep stall at both ends.
export const flipEase = t => t-.22*Math.sin(t*Math.PI*2)/(Math.PI*2)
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
  const freeMove = createFreeMove()
  const free = freeMove.state
  let roll = 0, flip = 0, crawl = null, prevDive = false, prevJump = false
  let prevDodge = false, rollAxis = 'x', rollSign = 1, slide = 0, prevCrouch = false
  let vault = null, vaultCooldown = 0, strafeYaw = null, tick = 0, narrowCache = false
  const sample = {mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
    narrow:false,anchored:false,tension:0,catchAge:Infinity,
    releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0}
  let bankNow = 0, leanNow = 0, prevPos = null
  // The y offset frame() last added to the root, and the root y it left
  // behind. A step rewrites root.position from the motor, clearing the
  // offset; a second render without a step (paused, refresh) does not,
  // and must not stack another offset on top.
  let applied = {x:0,y:0,z:0}, appliedAt = null
  function reset() {
    roll = flip = 0; crawl = null; bankNow = leanNow = 0
    vault = null; strafeYaw = null; slide = 0; freeMove.reset()
    applied = {x:0,y:0,z:0}; appliedAt = null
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
  // Low obstacle dead ahead with clear ground beyond it (vaultable()).
  function vaultAhead(dirX,dirZ,speed,jumpPressed) {
    const p = motor.position
    for (const d of [.55,.85,1.15]) {
      const x = p.x+dirX*d, z = p.z+dirZ*d
      const shapes = motor.geo.query(x-1,z-1,x+1,z+1,nearby,p.y-.2,p.y+1.6)
      for (const s of shapes) {
        if (s.dynamic || !s.player || s.tag === 'car' || s.stairs) continue
        if (!motor.geo.overlap(s,x,z,.3)) continue
        const top = motor.geo.top(s,x,z)-p.y
        const bx = p.x+dirX*(d+1.15), bz = p.z+dirZ*(d+1.15)
        let clear = true
        const beyond = motor.geo.query(bx-1,bz-1,bx+1,bz+1,nearby,p.y-.2,p.y+2)
        for (const b of beyond) {
          if (b === s || b.dynamic || !b.player) continue
          if (motor.geo.overlap(b,bx,bz,.34) &&
              motor.geo.top(b,bx,bz) > p.y+.45 && b.minY < p.y+1.7) {
            clear = false; break
          }
        }
        if (vaultable({top,bottom:s.minY-p.y,clearBeyond:clear,speed,jumpPressed}))
          return {top:p.y+top,dist:d+1.15}
      }
    }
    return null
  }
  function before(dt,input) {
    const action = motor.action, p = motor.position, v = motor.velocity
    // A respawn/teleport (R, death, elevator) must not carry a crawl,
    // roll or flip pose into the new spot: that left the character
    // inverted after pressing R.
    if (prevPos && Math.hypot(p.x-prevPos.x,p.y-prevPos.y,p.z-prevPos.z) > 60) reset()
    prevPos ??= {x:0,y:0,z:0}; prevPos.x = p.x; prevPos.y = p.y; prevPos.z = p.z
    const divePressed = !!input.dive && !prevDive
    const jumpPressed = !!(input.jumpDown || input.jump) && !prevJump
    prevDive = !!input.dive; prevJump = !!(input.jumpDown || input.jump)
    const dodgePressed = !!input.dodge && !prevDodge
    prevDodge = !!input.dodge
    vaultCooldown = Math.max(0,vaultCooldown-dt)
    // Publish the free-movement state for the pose overlay (and, later,
    // Mixamo clip blends) on the action the rig already reads.
    const speed = Math.hypot(v.x,v.z)
    const fx = Math.sin(motor.yaw), fz = Math.cos(motor.yaw)
    sample.mode = action.mode; sample.speed = speed; sample.vy = v.y
    sample.yaw = motor.yaw
    sample.localZ = v.x*fx+v.z*fz
    sample.localX = -v.x*fz+v.z*fx
    sample.anchored = !!action.anchor; sample.tension = action.tension||0
    sample.catchAge = action.catchAge ?? Infinity
    sample.releaseAge = action.releaseAge ?? Infinity
    sample.flip = action.flip; sample.dive = !!action.dive
    sample.touchdown = action.touchdown ?? Infinity
    sample.impact = action.impact||0
    if (tick % 6 === 0) narrowCache = false
    sample.narrow = narrowCache
    if (tick % 6 === 0 &&
        (action.mode === 'ground' || action.mode === 'land') && speed < 1) {
      const shapes = motor.geo.query(p.x-1,p.z-1,p.x+1,p.z+1,nearby,p.y-1.2,p.y+.4)
      for (const sh of shapes) {
        if (sh.dynamic || !sh.player || !motor.geo.overlap(sh,p.x,p.z,.3)) continue
        if (Math.abs(motor.geo.top(sh,p.x,p.z)-p.y) > .45) continue
        if (sh.w < 1.15 || sh.d < 1.15 ||
            ['parapet','rail','duct','condenser','pier','beam'].includes(sh.tag)) {
          narrowCache = sample.narrow = true; break
        }
      }
    }
    freeMove.update(dt,sample,input)
    free.tick = ++tick
    free.crawl = !!crawl
    free.dodge = roll
    free.flipTuck = flip > 0 ? Math.sin((1-flip)*Math.PI) : 0
    action.free = free
    // Strafe facing: hold Alt and the chest keeps the camera's heading
    // while WASD strafes/backpedals (GTA-style). Camera heading is
    // recovered from travel direction plus stick angle.
    if (input.strafe && (action.mode === 'ground' || action.mode === 'land')) {
      if (strafeYaw === null) strafeYaw = motor.yaw
      const mag = Math.hypot(input.x||0,input.y||0)
      if (mag > .3 && speed > 1.2) {
        const camYaw = Math.atan2(v.x,v.z)+Math.atan2(input.x||0,input.y||0)
        strafeYaw += wrapAngle(camYaw-strafeYaw)*(1-Math.exp(-9*dt))
      }
    } else strafeYaw = null
    // Sprint + crouch = slide: keep the speed, drop low, bleed it off.
    const crouchPressed = !!input.crouch && !prevCrouch
    prevCrouch = !!input.crouch
    if (crouchPressed && speed > 11 && !vault && !crawl &&
        (action.mode === 'ground' || action.mode === 'land')) {
      slide = 1; freeMove.clearCrouchLatch()
    }
    if (slide > 0) {
      slide = Math.max(0,slide-dt/.72)
      input.walk = true; input.run = false
      if (input.jumpDown || input.grip) slide = 0
    }
    free.slide = slide
    if (free.crouching) { input.walk = true; input.run = false }
    if (free.emote) { input.x = 0; input.y = 0; input.run = false }
    // Directional dodge roll (Z): burst along the stick, roll that way.
    if (shouldDodge({mode:action.mode,speed,dodgePressed,anchored:!!action.anchor}) &&
        roll <= 0 && !vault && !crawl) {
      const mag = Math.hypot(input.x||0,input.y||0)
      const dirYaw = motor.yaw-(mag > .18 ? Math.atan2(input.x||0,input.y||0) : 0)
      v.x = Math.sin(dirYaw)*9.5; v.z = Math.cos(dirYaw)*9.5
      roll = 1
      rollAxis = mag > .18 && Math.abs(input.x||0) > Math.abs(input.y||0) ? 'z' : 'x'
      rollSign = mag > .18 && (input.y||0) < -.18 ? -1
        : rollAxis === 'z' ? Math.sign(input.x||1) : 1
      input.dive = false
    }
    // Vault low obstacles at speed (or jump-pressed into them).
    if (!vault && !crawl && vaultCooldown <= 0 && (tick % 2 === 1 || jumpPressed) && speed > 1.2 &&
        (action.mode === 'ground' || action.mode === 'land') &&
        !input.grip && !input.dive) {
      const dirX = speed > 1 ? v.x/speed : fx, dirZ = speed > 1 ? v.z/speed : fz
      const hit = vaultAhead(dirX,dirZ,speed,jumpPressed)
      if (hit) {
        vault = {t:0,dur:Math.max(.3,Math.min(.5,hit.dist/Math.max(speed,5))),x:p.x,y:p.y,z:p.z,dirX,dirZ,
          dist:hit.dist,top:hit.top,speed:Math.max(speed,5.5)}
        free.vaulting = true; free.vault = 0
      }
    }
    if (vault) {
      input.grip = input.gripDown = false
      input.jump = input.jumpDown = false
      input.dive = false; input.run = false
    }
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
      roll = 1; rollAxis = 'x'; rollSign = 1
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
    if (vault) {
      vault.t += dt
      const u = Math.min(1,vault.t/vault.dur)
      const p = motor.position, v = motor.velocity
      const ease = u*u*(3-2*u)*.25+u*.75
      p.x = vault.x+vault.dirX*vault.dist*ease
      p.z = vault.z+vault.dirZ*vault.dist*ease
      p.y = vault.y+(vault.top+.5-vault.y)*Math.sin(Math.min(1,u*1.15)*Math.PI*.5)
        -(u > .72 ? (u-.72)/.28*(vault.top+.5-vault.y) : 0)
      v.x = vault.dirX*vault.speed; v.z = vault.dirZ*vault.speed; v.y = 0
      motor.action.mode = 'ground'
      free.vault = u
      if (u >= 1) {
        p.y = vault.y
        vault = null; vaultCooldown = .45
        free.vaulting = false; free.vault = 0
      }
    }
    if (slide > 0 && (motor.action.mode === 'ground' || motor.action.mode === 'land')) {
      const keep = Math.exp(-2.6*dt)
      motor.velocity.x *= keep; motor.velocity.z *= keep
    }
    if (strafeYaw !== null &&
        (motor.action.mode === 'ground' || motor.action.mode === 'land'))
      motor.yaw += wrapAngle(strafeYaw-motor.yaw)*(1-Math.exp(-16*dt))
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
    // Undo last frame's offset if no step has rewritten the root since,
    // then apply this frame's exactly once.
    if (appliedAt &&
        Math.abs(root.position.x-appliedAt.x) < 1e-9 &&
        Math.abs(root.position.y-appliedAt.y) < 1e-9 &&
        Math.abs(root.position.z-appliedAt.z) < 1e-9) {
      root.position.x -= applied.x
      root.position.y -= applied.y
      root.position.z -= applied.z
    }
    applied = {x:0,y:0,z:0}; appliedAt = null
    // Yaw first, then flip/roll about the body's own axes. Default
    // XYZ order flipped about the world X axis whatever the heading.
    root.rotation.order = 'YXZ'
    const offset = (ox,oy,oz) => {
      // Body-frame offset -> world (rotate by heading yaw).
      const c = Math.cos(motor.yaw), sn = Math.sin(motor.yaw)
      applied = {x:ox*c+oz*sn,y:oy,z:-ox*sn+oz*c}
      root.position.x += applied.x
      root.position.y += applied.y
      root.position.z += applied.z
      appliedAt = {x:root.position.x,y:root.position.y,z:root.position.z}
    }
    if (crawl) {
      root.rotation.x = Math.PI
      root.rotation.z = 0
      offset(0,1.72,0)
      return
    }
    if (roll > 0) {
      const angle = -rollSign*(1-roll)*Math.PI*2
      root.rotation.x = rollAxis === 'x' ? angle : 0
      root.rotation.z = rollAxis === 'z' ? angle : 0
      const o = pivotOffset(angle,rollAxis)
      offset(o.x,o.y,o.z)
      return
    }
    if (flip > 0) {
      // Somersault about the body centre on the trajectory the motor
      // is already flying: centre stays on the arc, limbs tuck via
      // free.flipTuck in the pose overlay.
      const angle = -flipEase(1-flip)*Math.PI*2
      root.rotation.x = angle
      root.rotation.z = 0
      const o = pivotOffset(angle,'x')
      offset(o.x,o.y,o.z)
      return
    }
    const action = motor.action
    let bank = 0, lean = 0
    if (action.anchor && action.mode === 'swing')
      ({bank,lean} = swingBank(action.anchor,motor.position,motor.velocity,action.tension))
    bankNow += (bank-bankNow)*.12
    leanNow += (lean-leanNow)*.12
    root.rotation.z = bankNow
    root.rotation.x = leanNow
  }
  return {before,after,frame,reset,free,get crawling(){ return !!crawl },
    get vaulting(){ return !!vault },
    get rolling(){ return roll > 0 },get flipping(){ return flip > 0 }}
}

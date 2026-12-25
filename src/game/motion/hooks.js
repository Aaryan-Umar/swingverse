import { Vector3 } from 'three'

const sq = n => n*n
const limit = (n, radius) => Math.max(-radius, Math.min(radius,n))

// Search the real, exposed faces of nearby solids. Project two ideal grips
// (one per hand) onto each face so even long walls have continuous aim.
export function hooks(geo) {
  const nearby = [], pool = [], candidates = []
  const next = new Vector3(), at = new Vector3(), projected = new Vector3()
  const vel = new Vector3(), radial = new Vector3()
  const clear = (origin,anchor) => !geo.occluded(origin,anchor)
  // The solid the last pick was found on, or -1.
  let found = -1, source = -1

  function pick(origin,dir,velocity,avoid,side,power=false,clearance=0) {
    const {x,y,z} = origin
    const travel = Math.hypot(velocity.x,velocity.z)
    const speed = Math.min(50,travel)
    const cruise = Math.min(1,Math.max(0,(travel-51)/11))*Math.min(1,Math.max(0,(velocity.y+36)/19))
    // With room to fall, wait for a steep line ahead. Reopen the full
    // search cone on a late cast close to the floor.
    const fall = Math.min(1,Math.max(0,(-velocity.y-37)/30))*Math.min(1,Math.max(0,(clearance-32)/50))
    const flat = Math.hypot(dir.x,dir.z)
    const fx = flat > .001 ? dir.x/flat : 0
    const fz = flat > .001 ? dir.z/flat : -1
    const pitch = limit(dir.y+.07,.85)
    const run = 19+.5*speed-5*pitch+(power ? 3 : 0)
    const width = 6+.04*speed-2*pitch
    const lift = 31+.2*speed+18*pitch+(power ? 5 : 0)
    const reach = 94+speed*.36
    // A shallow line pulls the player into the wall during a fall.
    // Wait for headroom to swing under the attachment.
    const floor = Math.max(-15,y+5)
    next.copy(origin).addScaledVector(velocity,.21)
    next.y -= .5
    candidates.length = 0

    // Approximate the first 1.3 seconds of travel in coarse steps. Rank
    // routes by shoulder clearance, line of sight and retained momentum.
    function forecast(point) {
      at.copy(origin)
      vel.copy(velocity)
      const dt = .19
      const drive = dt*(speed < 20 ? 10 : 5)
      let cost = 0, released = false
      for (let i=0; i<7; ++i) {
        radial.subVectors(point,at)
        const distance = radial.length()
        if (distance < 3 || fx*radial.x+fz*radial.z < -8) released = true
        vel.y -= 23.5*dt
        if (!released) {
          radial.multiplyScalar(1/distance)
          vel.x += drive*fx
          vel.z += drive*fz
          // Only pull when the player is moving away from the shrinking
          // sphere. Account for the curvature of a fast tangential pass.
          const closing = vel.dot(radial)
          const reel = Math.min(1,Math.max(0,radial.y*2))*10
          const bend = (vel.lengthSq()-closing**2)*dt*.5/distance
          const load = Math.min(i === 0 ? 12 : 30,Math.max(0,reel+bend-closing))
          vel.addScaledVector(radial,load)
        }
        projected.copy(at).addScaledVector(vel,dt)
        if (geo.cast(at,projected,.33,false) < at.distanceTo(projected)-.001) {
          return cost+15*(1-.114*i)
        }
        if (!released && (i === 1 || i === 3) && !clear(projected,point)) {
          cost += i === 1 ? 3 : 1.5
          released = true
        }
        at.copy(projected)
      }
      const forward = (at.x-x)*fx+(at.z-z)*fz
      return cost+sq(Math.max(0,speed*.96-forward)/18)+sq(Math.max(0,y-at.y)/7)
    }

    function offer(ax,ay,az,penalty) {
      const dx = ax-x, dy = ay-y, dz = az-z
      const ahead = dx*fx+dz*fz, across = dx*fz-dz*fx
      const distance2 = sq(dx)+sq(dy)+sq(dz)
      if (ahead < -9 || ay < floor || distance2 < 49 || distance2 > sq(reach)) return
      if (cruise && dy < cruise*Math.max(12,Math.abs(across)*.49)) return
      if (fall && (dy < Math.max(20,Math.abs(across)*.65)*fall || ahead < 7*fall)) return
      let cost = penalty + sq((ahead-run)/14) + sq((Math.abs(across)-width)/11)
        + sq((dy-lift)/22) + sq(Math.max(0,24-dy)/9)
        + sq(Math.max(0,7-ahead)/6) + sq(Math.max(0,5-Math.abs(across))/4)
        + sq(Math.max(0,Math.sqrt(dx*dx+dz*dz)-dy*1.1)/16)
        + (across*side < 0 ? .35 : 0)
      // An arc whose bottom (grip height less the line's length) is far
      // under the surface below the throw can only be saved by reeling,
      // and a shallow one cannot reel fast enough: it drags through the
      // street. Prefer a grip whose bottom clears, when one is offered;
      // a floor-bound grip still beats no grip at all, so this is a
      // capped penalty, never a rejection. `clearance` is the height
      // over that surface, so y-clearance is the surface itself (the
      // hand's 1.28 m over the feet is inside the tolerance).
      const bottom = ay-Math.sqrt(distance2)-1.28
      if (ay < 85 && y-clearance < -5) cost += Math.min(1.2,sq(Math.max(0,y-clearance-bottom)/14))
      const entry = pool[candidates.length] ??= {point:new Vector3(),cost:0}
      entry.point.set(ax,ay,az)
      entry.id = source
      if (avoid) cost += 3*Math.max(0,1-entry.point.distanceToSquared(avoid)/144)
      entry.cost = cost
      candidates.push(entry)
    }

    function wall(s,ax,az,penalty) {
      const lip = Math.min(.08,s.h*.25)
      // Bridge cables and ramps change elevation along the face.
      const bottom = geo.bottom(s,ax,az)
      const top = geo.top(s,ax,az)-lip
      const height = Math.min(top,Math.max(bottom+lip,y+lift))
      offer(ax,height,az,penalty)
      if (top > height+1 && top-y < reach) offer(ax,top,az,penalty)
      // Under scaffolding the upper half of a wall can be completely hidden.
      if (height > y+10 && bottom < y+6) offer(ax,y+6,az,penalty)
    }

    function face(s,nx,nz,offset,half) {
      const cx = s.x+nx*offset, cz = s.z+nz*offset
      const gap = (x-cx)*nx+(z-cz)*nz
      if (gap <= 0 || gap > reach) return
      const tx = -nz, tz = nx
      const along = (x-cx)*tx+(z-cz)*tz
      const aim = fx*tx+fz*tz
      const approach = -(fx*nx+fz*nz)
      // Parallel walls let the swing continue down the street. A face that
      // blocks the projected flight path is a last resort for a wall vault.
      const blocks = approach > 0 && Math.abs(along+gap*aim/approach) < half+.5
      const penalty = (sq(Math.max(0,approach))*1.4 + (blocks ? 2.8 : 0))
        * Math.min(1,s.h/5,Math.max(0,s.maxY-y)/9)
      const edge = Math.max(0,half-.04)
      const mid = along+aim*run, spread = width*approach
      const a = limit(mid+spread,edge), b = limit(mid-spread,edge)
      function sample(u) {
        wall(s,cx+u*tx,cz+u*tz,penalty)
      }
      sample(a)
      if (Math.abs(b-a) > .1) sample(b)
      if (avoid && half > 6) {
        const u = (avoid.x-cx)*tx+(avoid.z-cz)*tz
        if (Math.min(Math.abs(a-u),Math.abs(b-u)) < 12) {
          if (Math.abs(u-12) <= edge) sample(u-12)
          if (Math.abs(u+12) <= edge) sample(u+12)
        }
      }
      // Corners can peek around another building or a fire escape.
      if (Math.min(a,b) > -edge+1) sample(-edge)
      if (Math.max(a,b) < edge-1) sample(edge)
    }

    // Sample the middle and shoulders of the visible arc of a tank.
    function cylinder(s) {
      const dx = x-s.x, dz = z-s.z, dist = Math.hypot(dx,dz)
      if (dist <= s.r) return
      const nx = dx/dist, nz = dz/dist
      const inset = .6+.4*s.r/dist
      const span = s.r*Math.sqrt(1-inset*inset), depth = s.r*inset
      wall(s,s.x+nx*s.r,s.z+nz*s.r,0)
      wall(s,s.x+nx*depth-nz*span,s.z+nz*depth+nx*span,0)
      wall(s,s.x+nx*depth+nz*span,s.z+nz*depth-nx*span,0)
    }

    for (const s of geo.query(x-reach,z-reach,x+reach,z+reach,nearby)) {
      if (!s.grip || s.dynamic || s.maxY < floor || s.minY > y+reach) continue
      source = s.id
      const {cos:c,sin:q} = s, w = s.w*.5, d = s.d*.5
      if (s.r) cylinder(s)
      else {
        face(s,c,-q,w,d)
        face(s,-c,q,w,d)
        face(s,q,c,d,w)
        face(s,-q,-c,d,w)
      }
      // The underside of a beam or an overhang.
      if (y < s.minY || s.slope) {
        for (const offset of [-width,width]) {
          const dx = x+fx*run+fz*offset-s.x, dz = z+fz*run-fx*offset-s.z
          if (s.r) {
            const k = s.r/Math.max(s.r,Math.hypot(dx,dz))
            offer(s.x+k*dx,s.minY,s.z+k*dz,0)
          } else {
            const u = limit(c*dx-q*dz,w), v = limit(q*dx+c*dz,d)
            const ax = s.x+c*u+q*v, az = s.z-q*u+c*v
            offer(ax,geo.bottom(s,ax,az),az,0)
          }
        }
      }
    }
    // More expensive checks only add penalties. Once a visible grip wins
    // against the remaining base scores, there is no need to trace more.
    candidates.sort((a,b) => a.cost-b.cost)
    let best = Infinity, result = null, attempts = 0
    found = -1
    for (const candidate of candidates) {
      let {point,cost} = candidate
      if (cost >= best) break
      if (!clear(origin,point)) continue
      if (!clear(next,point)) cost += 5
      if (cost >= best) continue
      cost += forecast(point)
      if (cost < best) {
        best = cost
        result = point
        found = candidate.id
      }
      if (++attempts >= 14) break
    }
    return result && result.clone()
  }
  return {pick,clear,found:() => found}
}

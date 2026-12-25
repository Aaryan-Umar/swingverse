import { Vector3 } from 'three'
import { undergroundAt, shaftAt } from '../../expansion/subway-zones.js'

const R = .35, H = 1.69, STEP = .235, SKIN = .0001
const STREET = -19.2, WATER = -22.2
const ground = {s:null, y:STREET, vx:0, vz:0}
const stride = s => s?.tag === 'parapet' ? .54 : s?.tag === 'pier' ? .41 :
  s?.tag === 'crane' ? .47 : s?.tag === 'skylight' || s?.tag === 'prop' ? .43 : STEP
const pitched = s => s?.slope && (s.tag === 'building' || s.tag === 'skylight' || s.tag === 'subway') && Math.abs(s.slope) <= 1.9

export function body(geo,waterAt=null,leaving=null,pond=null) {
  const to = new Vector3(), from = new Vector3()
  const near = [], occupied = [], swept = []
  let departing = null

  function reset() {
    departing = null
  }

  // The foot can overlap adjacent spans before its centre crosses a
  // joint. Taper the support beyond each end as steeply as the adjoining
  // span can descend, letting the surface directly underfoot take priority.
  function floorHeight(s,x,z) {
    if (s.slope && (s.tag === 'bridge' || pitched(s))) {
      const v = (x-s.x)*s.sin+(z-s.z)*s.cos
      const taper = s.tag === 'bridge' ? .75 : 1.85
      const u = (x-s.x)*s.cos-(z-s.z)*s.sin
      const side = s.tag === 'bridge' ? 0 : Math.abs(u)-s.w*.5
      return Math.max(s.minY,geo.top(s,x,z)-taper*Math.max(0,side,Math.abs(v)-s.d*.5))
    }
    return geo.top(s,x,z)
  }

  // A foot above the bevel may already overlap the panel's outer box.
  // Compare the actual contact times of neighboring panels so the higher
  // supporting face wins at their shared edge.
  function landing(s,a,b,hit) {
    const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z
    const t0 = hit?.t || 0
    const x = a.x+t0*dx, z = a.z+t0*dz
    const h = floorHeight(s,x,z)
    if (hit && a.y+t0*dy <= h+1e-7) return hit
    if (!hit && (a.y < h-SKIN || a.y >= geo.top(s,x,z) || !geo.overlap(s,x,z,R))) return null
    if (b.y > floorHeight(s,b.x,b.z)) return null
    let lo = t0, t = 1
    if (!dx && !dz) t = Math.max(0,(h-a.y)/dy)
    else for (let i=0; i<15; ++i) {
      const m = (lo+t)/2
      if (a.y+m*dy <= floorHeight(s,a.x+m*dx,a.z+m*dz)) t = m
      else lo = m
    }
    if (!geo.overlap(s,a.x+t*dx,a.z+t*dz,R)) return null
    return {t,nx:0,ny:1,nz:0}
  }

  // Inside a subway entrance shaft the street surface gives way:
  // neither the implicit street floor nor a pavement slab may hold
  // the body up over the descending stair.
  const streetSlab = s => !s.slope && s.maxY > STREET-.12 && s.maxY < STREET+.4 && s.minY < STREET+.12
  const inShaft = (x,z) => shaftAt({x,y:STREET-1,z})
  // Legitimately below the street: in an entrance shaft, or already
  // well under it inside the subway volume. The volume alone must
  // not exempt the street clamp — it spans the whole line, so a
  // fall onto a road above the tunnel (no pavement slab there)
  // would drop straight through the street into the void.
  const underStreet = p => shaftAt(p) ||
    (p.y < STREET-1.2 && undergroundAt(p))

  function below(x,y,z,drop=Infinity,r=R) {
    const shaft = inShaft(x,z)
    let best = y >= STREET && y-drop <= STREET && !waterAt?.(x,z) && !shaft ? ground : null
    for (const s of geo.query(x-r,z-r,x+r,z+r,near,y-drop,y)) {
      if (s.player === false) continue
      if (shaft && streetSlab(s)) continue
      const h = floorHeight(s,x,z)
      if (h > y || h < y-drop || (best && h <= best.y) || !geo.overlap(s,x,z,r)) continue
      best = {s,y:h,vx:s.vx+s.omega*(z-s.z),vz:s.vz-s.omega*(x-s.x)}
    }
    return best
  }

  function clear(x,y,z,margin=SKIN) {
    for (const s of geo.query(x-R,z-R,x+R,z+R,occupied,y,y+H)) {
      if (s.player === false || (inShaft(x,z) && streetSlab(s)) ||
        y+H <= geo.bottom(s,x,z,R)+SKIN || y >= floorHeight(s,x,z)-SKIN) continue
      if (geo.overlap(s,x,z,R-margin)) return false
    }
    return true
  }

  // Most frames only need a single sweep. These corrections cover initial
  // placements, the seams of merged roofs and traffic squeezing past a wall.
  function separate(p) {
    const y0 = p.y
    let moved
    for (let i=0; i<6; ++i) {
      moved = false
      for (const s of geo.query(p.x-R,p.z-R,p.x+R,p.z+R,occupied,p.y,p.y+H)) {
        if (s.player === false || (inShaft(p.x,p.z) && streetSlab(s))) continue
        const down = p.y+H-geo.bottom(s,p.x,p.z,R)
        if (down <= SKIN) continue
        const up = floorHeight(s,p.x,p.z)-p.y
        if (up <= SKIN) continue
        const hit = geo.overlap(s,p.x,p.z,R)
        if (!hit || hit.depth <= SKIN) continue
        if (up < hit.depth && up <= down) p.y += up
        else if (down < hit.depth) p.y -= down
        else {
          p.x += hit.nx*(hit.depth+SKIN)
          p.z += hit.nz*(hit.depth+SKIN)
        }
        moved = true
      }
      if (!moved) break
    }
    // A push out of a solid must not shove the body through the
    // street into the subway volume: only a body that started the
    // correction already well below street may stay below it.
    if (p.y < STREET && !waterAt?.(p.x,p.z) &&
        !(y0 < STREET-1.2 ? underStreet(p) : shaftAt(p))) p.y = STREET
    return !moved || clear(p.x,p.y,p.z)
  }

  // The approaching cabin can close a gap at the station lip even as
  // the player leaves it. Step back onto the lip or duck below the nose.
  function clearTram(p,x,y,z) {
    for (const s of geo.query(x-R,z-R,x+R,z+R,occupied,y,y+H)) {
      if (s.tag !== 'tram' || !s.player) continue
      const nose = geo.overlap(s,x,z,R)
      if (!nose) continue
      const down = geo.bottom(s,x,z,R)-H
      const px = x+nose.nx*(nose.depth+SKIN), pz = z+nose.nz*(nose.depth+SKIN)
      // Allow a step out of the 57 cm receiving pit.
      const rim = nose.depth < R && below(px,y+.58,pz,.58)
      if (rim && rim.y-y <= y-down && clear(px,rim.y,pz)) p.set(px,rim.y,pz)
      else if (down <= y && y-down < .58 && clear(x,down,z)) p.set(x,down,z)
      else if (nose.depth < R) {
        // Follow the tangent around the end of a gate.
        for (const slide of [0,.1,-.1,.23,-.23,R,-R]) {
          from.set(px+nose.nz*slide,y,pz-nose.nx*slide)
          if (clear(from.x,y,from.z)) return p.copy(from)
        }
      }
      return
    }
  }

  // A bridge handrail can overhang its base by a few centimetres.
  // Tuck past the lip and its adjoining post during an upward pull.
  // Check the whole body both at contact and just above the edge.
  function tuck(p,shape) {
    const edge = geo.overlap(shape,p.x,p.z,R)
    if (!edge || edge.depth >= .11) return false
    from.set(p.x+edge.nx*(edge.depth+SKIN),p.y+.08,p.z+edge.nz*(edge.depth+SKIN))
    separate(from)
    if (Math.hypot(p.x-from.x,p.z-from.z) > .15 ||
        !clear(from.x,p.y,from.z) || !clear(from.x,p.y+SKIN*3,from.z)) return false
    p.x = from.x
    p.z = from.z
    return true
  }

  // Some sawtooth roofs use equal-height horizontal strips. Where
  // their front edges coincide only the top strip offers a foothold.
  function higherStrip(s,base) {
    return s.y > base.y && (s.w === base.w || s.d === base.d) && s.h === base.h && s.yaw === base.yaw &&
      s.grip && base.grip && s.roof && base.roof && !s.dynamic && !base.dynamic
  }

  // At the side of a stair or a sawtooth roof the risers can share
  // one vertical face. Treat that side as a single obstacle, so a
  // foot can't take the entire flight in successive zero-time hits.
  function stackTop(s,p,nx,nz) {
    if (s.tag !== 'stoop' && (s.tag !== 'prop' || s.slope)) return null
    const top = below(p.x-nx*.001,p.y+1.45,p.z-nz*.001,1.45)
    if (top?.s?.tag === s.tag && (s.tag === 'stoop' || top.s.slope || higherStrip(top.s,s)) &&
        top.y > floorHeight(s,p.x,p.z)+SKIN) return top.y
    return null
  }

  function move(p,v,dt,walking,heading,grip=false) {
    // Keep the last foot contact as a fallback for a narrowing gap.
    const x = p.x, y = p.y, z = p.z
    let x0 = x, z0 = z
    let step = STEP
    const roof = walking?.s
    if (roof?.slope && (roof.tag === 'building' || roof.tag === 'skylight' || roof.tag === 'subway')) {
      // At a bevel the next panel can continue this pitch. Budget for
      // both the slope and the tapered edge, shortening a steep stride.
      const grade = roof.slope*(v.x*roof.sin+v.z*roof.cos)
      const next = floorHeight(roof,p.x+v.x*dt,p.z+v.z*dt)
      const change = Math.max(Math.abs(grade)*dt,Math.abs(p.y-next))
      if (change > .53) {
        v.x *= .53/change
        v.z *= .53/change
      }
      step = Math.min(.59,Math.max(.29,change+SKIN))
    }
    let remaining = dt, side = null, corner = null, head = false, ceiling = null, impact = 0, floor = false
    for (let i=0; i<6 && remaining > 1e-7; ++i) {
      to.copy(p).addScaledVector(v,remaining)
      // A mover's final transform is known. Trace from the previous relative
      // position in that frame, then resolve its contact in world velocity.
      const pad = R+remaining*26
      const shapes = geo.query(Math.min(p.x,to.x)-pad,Math.min(p.z,to.z)-pad,
        Math.max(p.x,to.x)+pad,Math.max(p.z,to.z)+pad,swept,Math.min(p.y,to.y),Math.max(p.y,to.y)+H,0,remaining)
      let first = null, shape = null
      for (const s of shapes) {
        if (s.player === false || (inShaft(p.x,p.z) && streetSlab(s))) continue
        from.copy(p)
        if (s.dynamic) {
          from.x += (s.vx || 0)*remaining
          from.y += s.vy*remaining
          from.z += (s.vz || 0)*remaining
          if (s.omega) {
            const x = from.x-s.x, z = from.z-s.z
            const angle = s.omega*remaining, c = Math.cos(angle), q = Math.sin(angle)
            from.x = s.x+x*c+z*q
            from.z = s.z+z*c-x*q
          }
        }
        if ((s.stairs || s.slope) && (walking || floor)) {
          if (from.y >= geo.top(s,from.x,from.z)-step) continue
          // At a ridge, the toe reaches the far slope before the centre
          // of the foot. Check both ends of the stride at the tapered
          // support height so a tall step still blocks the approach.
          if ((walking?.s?.slope || pitched(s)) && p.y >= floorHeight(s,from.x,from.z)-step &&
              p.y >= floorHeight(s,to.x,to.z)-step) continue
        }
        let hit = geo.sweep(s,from,to,R,H)
        // A level vault can clear the bevel while crossing its outer box.
        if (s.slope && (to.y < from.y && !hit || to.y <= from.y && hit?.ny > 0)) hit = landing(s,from,to,hit)
        if (!hit || (first && hit.t >= first.t)) continue
        // Keep the base of a sawtooth on a floating-point tie with
        // an inclined pane or a higher strip on the same leading edge.
        if ((walking || floor) && first && s.tag === 'prop' && !shape.slope && shape.tag === 'prop' &&
            !hit.ny && !first.ny && first.t-hit.t < 1e-8 && (s.slope || higherStrip(s,shape)) &&
            hit.nx*first.nx+hit.nz*first.nz > .999) continue
        first = hit
        shape = s
      }
      if (!first) {
        p.copy(to)
        break
      }
      const {t,nx,ny,nz} = first
      p.lerp(to,t)
      remaining *= 1-t
      // Sample the contact in the mover's final frame, including on the
      // inclined trolley. Only the unused part of the tick remains to ride.
      const cx = p.x+shape.vx*remaining, cz = p.z+shape.vz*remaining
      const dy = shape.vy*remaining
      if (ny > 0) {
        // A jump up a steep face can meet the roof while still rising.
        // Keep the lift and shorten the horizontal push to clear it.
        if (shape.slope && (shape.tag === 'building' || shape.tag === 'skylight' || shape.tag === 'subway') && v.y > 0) {
          const rise = -(nx*v.x+nz*v.z)/ny
          if (rise > v.y) {
            v.x *= .98*v.y/rise
            v.z *= .98*v.y/rise
            continue
          }
        }
        p.y = floorHeight(shape,cx,cz)-dy
        x0 = p.x
        z0 = p.z
        impact = Math.max(impact,shape.vy-v.y)
        floor = true
        v.y = shape.vy
      } else if (ny < 0) {
        if (grip && !floor && v.y > 0 && shape.tag === 'bridge' && tuck(p,shape)) continue
        // Even a steep underside catches a rising head. Only vertical
        // side faces have zero Y in the sweep normal.
        const normalSpeed = (shape.vx-v.x)*nx+(shape.vz-v.z)*nz
        if ((walking || floor || ny > -.77) && normalSpeed > 0 && nx*nx+nz*nz > 1e-6) {
          // A floor blocks downward sliding. A steep soffit would turn
          // a small approach speed into a large downward impulse. Stop
          // the horizontal approach in the deck's frame in both cases.
          const stop = normalSpeed/(nx*nx+nz*nz)
          v.x += nx*stop
          v.z += nz*stop
          v.y = Math.min(v.y,shape.vy)
        } else {
          p.y = geo.bottom(shape,cx,cz,R)-H-dy
          v.y = shape.vy+Math.min(0,normalSpeed/ny)
        }
        head = true
        ceiling = shape
      } else {
        const rise = floorHeight(shape,cx,cz)-dy-p.y
        // A café seat can leave the feet between a table and a chair
        // back. From the seat, both tops are within a single stride.
        const seated = walking?.s?.tag === 'fixture' && walking.s.r && walking.s.h < .6 && shape.tag === 'fixture'
        if ((walking || floor) && rise > 0 && rise < (seated ? .39 : Math.max(step,stride(shape))) && shape.tag !== 'rail' &&
          clear(p.x,p.y+rise+dy,p.z) && stackTop(shape,p,nx,nz) == null &&
          (shape.tag !== 'parapet' || clear(p.x-.001*nx,p.y+rise,p.z-.001*nz))) {
          // A sprint can cross several narrow risers in one tick.
          if (walking && shape.tag === 'skylight' && p.y+rise-walking.y > stride(shape)) break
          if (walking && shape.tag === 'building' && !shape.slope && p.y+rise-walking.y > Math.max(step,.53)) break
          // At a steep ridge the near slope and the far bevel share a stride.
          if (shape.tag === 'building' && shape.slope && roof?.slope) {
            const crest = floorHeight(shape,to.x,to.z)-p.y
            if (crest > step) remaining *= (step-rise)/(crest-rise)
          }
          p.y += rise
          v.y = shape.vy
          x0 = p.x
          z0 = p.z
          continue
        }
        const vx = shape.vx+shape.omega*(p.z-shape.z)
        const vz = shape.vz-shape.omega*(p.x-shape.x)
        const speed = (vx-v.x)*nx+(vz-v.z)*nz
        // In a narrow V the contact offset can put us inside the second
        // shape. Stay on the exact tangent there and solve both normals.
        if (clear(p.x+nx*SKIN,p.y,p.z+nz*SKIN,1e-9)) {
          p.x += nx*SKIN
          p.z += nz*SKIN
        }
        v.x += nx*speed
        v.z += nz*speed
        // Only a departing bow at the limit can pin a swimmer against
        // the current. Let the impact carry them around the nearer side.
        if (shape.tag === 'vessel' && p.y <= WATER && nx*vx > .1 && leaving?.(p,shape)) {
          const shapes = geo.query(p.x-16,p.z-16,p.x+16,p.z+16,near,p.y,p.y+H)
          const {side:sign} = hull(p,shape,shapes,heading,true)
          v.z = sign*Math.max(sign*v.z,10.8)
        }
        // Keep the usable component of a glance. At a square impact,
        // letting a residual tangent carry on reads as a forced sidestep.
        // In the air, keep the natural tangent around a narrow mast.
        const pole = shape.r > 0 && shape.r < .5 && !walking && !floor
        // The first sprint impulse can exceed 1.1 m/s. Keep deliberate
        // tangential input after impact, even on a shallow diagonal.
        if (heading && !shape.dynamic && !pole && speed > (walking ? Math.max(1.1,dt*96) : 1.1)) {
          const inward = -heading.x*nx-heading.z*nz
          if (inward > .71) {
            const drag = Math.max(0,1-(inward-.71)*5)
            v.x *= drag
            v.z *= drag
          }
        }
        if (side && !side.s.dynamic && !shape.dynamic) {
          if (side.nx*v.x+side.nz*v.z < -1e-6) v.x = v.z = 0
          // Keep both contacts when the tangent runs into a second solid.
          if (walking && v.x*v.x+v.z*v.z < 1e-12)
            corner = side.speed < speed ? side : {s:shape,nx,nz,speed}
        }
        if (!side || side.speed < speed) side = {s:shape,nx,nz,speed}
      }
    }
    if (p.y <= STREET && !waterAt?.(p.x,p.z) &&
        !(y < STREET-1.2 ? underStreet(p) : shaftAt(p))) {
      impact = Math.max(impact,-v.y)
      floor = true
      p.y = STREET
      v.y = Math.max(0,v.y)
    }
    const snap = walking || floor
    const drop = step+Math.max(stride(walking?.s),step)+.015
    let support = snap && below(p.x,p.y+step,p.z,drop)
    if (support) {
      const s = support.s
      if (support.y > p.y+SKIN && (s?.slope || s?.stairs) && !s.dynamic && !clear(p.x,support.y,p.z)) {
        // The horizontal sweep cleared the overhang, but following the
        // slope would push the head through it. Cancel only the uphill
        // motion, or the crossing if we entered from an adjacent slope.
        const dx = p.x-x0, dz = p.z-z0
        const sx = s.stairs ? 1 : s.sin, sz = s.stairs ? 0 : s.cos
        const uphill = (dx*sx+dz*sz)*(s.stairs ? -1 : s.slope) > 0
        const ux = uphill ? sx : sz, uz = uphill ? sz : -sx
        const distance = dx*ux+dz*uz
        const speed = v.x*ux+v.z*uz
        p.x -= distance*ux
        p.z -= distance*uz
        v.x -= speed*ux
        v.z -= speed*uz
        const retreat = below(p.x,p.y+SKIN,p.z,drop)
        if (retreat && clear(p.x,retreat.y,p.z)) p.y = retreat.y
        else {
          p.x = x0
          p.z = z0
          v.x = v.z = 0
        }
        head = true
      } else p.y = support.y
    }
    // A jump into a narrowing roof gap can press the head and feet
    // against opposite slopes. Stay at the last clear position.
    if (!separate(p)) {
      if (clear(x,y,z)) {
        p.set(x,y,z)
        v.set(0,0,0)
        head = true
      } else clearTram(p,x,y,z)
    }
    support = (snap || v.y <= 0) && below(p.x,p.y+SKIN,p.z,SKIN*2)
    if (support && !snap && v.y > (support.s?.vy || 0)) support = null
    if (support) {
      p.y = support.y
      const vy = support.s?.vy || 0
      impact = Math.max(impact,vy-v.y)
      v.y = vy
    }
    // A toe can touch the rail as the jump begins. Finish the push once
    // clear. Any steering input immediately takes precedence.
    if (departing) {
      if (v.y <= 0 || heading || walking || head) departing = null
      else if (side?.s.tag === 'vessel' && side.s.maxY-p.y < 2.5) {
        if (departing.z) v.z = departing.z
        else v.x = departing.x
      }
    }
    return {support,impact,side,head,corner,ceiling}
  }

  // Predict the next footfall along a ballistic path for the aerial rig.
  function touchdown(p,v,g,action) {
    let time = Infinity
    for (let i=1; i<=5; ++i) {
      const t = i*.08
      const x = p.x+v.x*t, z = p.z+v.z*t
      const y = p.y+v.y*t-.5*g*t*t
      if (v.y > g*t) continue
      const span = Math.max(1,(g*t-v.y)*.08)
      const floor = below(x,y+span,z,span+SKIN)
      // The river is a contact cue for the rig. Only solid decks and
      // hulls can actually arrest a fall in move().
      if (waterAt && y <= WATER && y+span >= WATER && (!floor || floor.y < WATER)) {
        const disc = v.y*v.y+2*g*(p.y-WATER)
        const entry = disc < 0 ? -1 : (v.y+Math.sqrt(disc))/g
        if (entry >= 0 && waterAt(p.x+v.x*entry,p.z+v.z*entry)) {
          if (action) action.wetTouch = true
          return entry
        }
      }
      // So is a pond, over the bed that stops the fall a little lower.
      if (pond && y <= pond.level && p.y > pond.level && floor?.y < pond.level && pond.at(x,z)) {
        if (action) action.wetTouch = true
        return (v.y+Math.sqrt(v.y*v.y+2*g*(p.y-pond.level)))/g
      }
      if (!floor || floor.y < y) continue
      time = Math.max(0,(v.y+Math.sqrt(Math.max(0,v.y*v.y+2*g*(p.y-floor.y))))/g)
      break
    }
    return time
  }

  // Leap just before an oncoming vehicle reaches the feet, leaving enough
  // time for the rising arc to clear the leading edge.
  function hurdle(p,v,g,heading,press) {
    for (const s of geo.query(p.x-12,p.z-12,p.x+12,p.z+12,swept,p.y,p.y+5)) {
      if (!s.dynamic || !s.player || s.tag === 'vessel' || s.tag === 'tram' || (s.tag !== 'car' && !s.vx && !s.vz)) continue
      const rise = s.maxY-p.y+.58
      if (rise < 1 || rise > 5) continue
      const speed = Math.sqrt(2*g*rise)
      const lead = speed/g-.13
      to.set(p.x+(v.x-s.vx)*lead,p.y,p.z+(v.z-s.vz)*lead)
      const hit = geo.sweep(s,p,to,R,H)
      if (!hit) {
        // A landing or a starting car can leave the feet already against
        // the bumper. At matching speed the relative sweep has no entry.
        // Check clearance at the car's current contact plane.
        if (!press || s.tag !== 'car' || s.omega || rise >= 2.65) continue
        const edge = geo.overlap(s,p.x,p.z,R)
        if (!edge || edge.depth > .25) continue
        const {nx,nz,depth} = edge
        const push = s.vx*nx+s.vz*nz
        if (push < 1 || v.x*nx+v.z*nz < .8*push || press.x*nx+press.z*nz > -.85) continue
        const x = p.x+nx*(depth+SKIN), z = p.z+nz*(depth+SKIN)
        // At the bumper the windshield arrives on the same stride.
        const cabin = rise+.65
        if (clear(x,p.y,z) && clear(x,p.y+rise*.5,z) && clear(x,p.y+rise,z) && clear(x,p.y+cabin,z))
          return Math.sqrt(2*g*cabin)
        continue
      }
      const approach = s.vx*hit.nx+s.vz*hit.nz
      // A car starting at a light can carry a runner backwards for an
      // entire stride. Clear the hood while it is still moving slowly.
      const closing = heading && s.tag === 'car' && rise < 2.65 && approach >= 0 &&
        heading.x*hit.nx+heading.z*hit.nz < -.85 && v.x*hit.nx+v.z*hit.nz < -2.4
      if ((approach > 1.5 || closing) && clear(p.x,p.y+rise*.5,p.z) && clear(p.x,p.y+rise,p.z)) return speed
    }
    return 0
  }

  function hull(p,s,shapes,heading,swimming=false) {
    let low = p.z, high = p.z, stern = 0
    for (const box of shapes) {
      if (box.tag !== 'vessel' || !box.player || box.vx !== s.vx) continue
      // A swimmer can pass through the gap in a twin hull.
      if (swimming && (box.minZ > s.maxZ+R || box.maxZ < s.minZ-R)) continue
      stern = Math.max(stern,s.vx > 0 ? p.x-box.minX : box.maxX-p.x)
      low = Math.min(low,box.minZ)
      high = Math.max(high,box.maxZ)
    }
    const side = Math.sign(p.z-(low+high)*.5) || Math.sign(heading?.z || 1)
    return {low,high,side,stern}
  }

  // The hull can extend well beyond the cabin a rider stands on.
  // Aim for the nearer gunwale, then check the arc against moving rigging.
  function overboard(p,v,s,g,heading) {
    if (!waterAt || p.y < WATER) return 0
    const shapes = geo.query(p.x-16,p.z-16,p.x+16,p.z+16,swept,WATER-1,p.y+8)
    const {side,low,high,stern} = hull(p,s,shapes,heading)
    const nearest = Math.min(high-p.z,p.z-low)
    // +Z and -Z go over the sides. Zero goes aft, against the route.
    const options = stern < nearest ? [0,side,-side] : [side,0,-side]
    for (const sign of options) {
      const span = (sign > 0 ? high-p.z : sign < 0 ? p.z-low : stern)+1.25
      for (const lift of [10.8,14,6.25,4.4]) {
        const flight = (lift+Math.sqrt(lift*lift+2*g*(p.y-WATER)))/g
        const speed = Math.max(span*g/(2*(lift-.45)),4.4)
        if (speed > 13) continue
        const vz = sign*speed
        const xSpeeds = sign ? [.65*s.vx,s.vx,0] : [s.vx-Math.sign(s.vx)*speed]
        next: for (const vx of xSpeeds) {
          if (!waterAt(p.x+vx*flight,p.z+vz*flight)) continue
          // Trace short chords in each obstacle's frame. Movers are
          // already one tick ahead. Approximate air drag over the jump.
          for (const box of shapes) {
            if (!box.player) continue
            from.copy(p)
            from.x += box.vx/60
            for (let i=1; i<=12; ++i) {
              const t = flight*i/12
              const run = t*(1-.0125*t)
              to.set(p.x+box.vx*(1/60-t)+vx*run,p.y+(lift-.3-g*t*.5)*t,p.z+vz*run-box.vz*t)
              if (geo.sweep(box,from,to,R,H)) continue next
              from.copy(to)
            }
          }
          v.set(vx,lift,vz)
          return lift
        }
      }
    }
    // Under an overhang, step out from beneath it before pushing off.
    // Keep the jump low enough to clear any remaining ceiling.
    if (!waterAt(p.x,p.z+side*10)) return 0
    let lift = 10.8
    for (const box of shapes) {
      const room = geo.bottom(box,p.x+box.vx/60,p.z,R)-p.y-H
      if (room <= 0 || !box.player || !geo.overlap(box,p.x+box.vx/60,p.z,R)) continue
      lift = Math.min(lift,.1+Math.sqrt(2*g*room))
    }
    if (stern < nearest+.65 && lift > 6.95) {
      const back = -Math.sign(s.vx)
      if (lift < 8 && clear(p.x+back*.14,p.y,p.z)) {
        v.set(s.vx+back*6,0,0)
        return 0
      }
      v.set(s.vx+back*8,lift,0)
      return lift
    }
    if (lift < 8 && clear(p.x,p.y,p.z+side*.14)) {
      v.set(s.vx,0,side*6)
      return 0
    }
    v.set(s.vx,lift,side*9.5)
    return v.y
  }

  // At the end of the line, step off onto the closest clear walkway.
  function dismount(p,v,s,g,heading) {
    if (s.dynamic && s.tag === 'car' && s.portal) {
      // At the end of a bridge tunnel the painted refuge is half a lane
      // away in local X. Carry forward speed to clear the moving hood.
      const lift = 3.8
      const lateral = s.portal*3.2-((p.x-s.x)*s.cos-(p.z-s.z)*s.sin)
      const x = p.x+s.vx*.57+s.cos*lateral
      const z = p.z+s.vz*.57-s.sin*lateral
      const floor = below(x,p.y+.1,z,5)
      if (!floor || floor.s?.dynamic || !clear(x,floor.y,z)) return 0
      const time = (lift+Math.sqrt(lift*lift+2*g*(p.y-floor.y)))/g
      // Leave room for the short skid on landing.
      const side = lateral/(time+.11)
      v.set(s.vx+s.cos*side,lift,s.vz-s.sin*side)
      return lift
    }
    if (s.dynamic && s.tag === 'vessel') {
      const launch = overboard(p,v,s,g,heading)
      departing = launch ? v.clone() : null
      return launch
    }
    const alongX = Math.abs(s.vx) > Math.abs(s.vz)
    const direction = Math.sign(alongX ? s.vx : s.vz)
    const speed = 8.4
    for (const side of [direction,-direction]) {
      const x = alongX ? p.x+direction*4 : s.x-side*(s.w/2+1.26)
      const z = alongX ? s.z+side*(s.d/2+1.26) : p.z+direction*4
      const floor = below(x,p.y+.1,z,5)
      if (!floor || floor.s?.dynamic || !clear(x,floor.y,z)) continue
      const flight = (speed+Math.sqrt(speed*speed+2*g*(p.y-floor.y)))/g
      if (!clear((p.x+x)*.5,p.y+speed*speed/(2*g),(p.z+z)*.5)) continue
      v.set((x-p.x)/flight,speed,(z-p.z)/flight)
      return speed
    }
    return 0
  }

  // Where nothing else holds the body up, it stands on the street, except
  // over water. The street is no solid of the city's: the view keeps above it.
  const street = (x,z) => waterAt?.(x,z) ||
    shaftAt({x,y:STREET-1,z}) ? -Infinity : STREET

  return {reset,move,below,clear,stackTop,separate,touchdown,hurdle,dismount,street}
}

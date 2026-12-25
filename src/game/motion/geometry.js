// Local +Z turns towards +X with positive yaw. Keep cached bounds and trig
// on our own records so a query never mutates world or traffic data.
const CELL = 12
const EPS = 1e-9
const DROP = 2.55, GRADE = DROP/4.5, START = 16.75, END = 21.25
const THICKNESS = .23, HIGH = -1, FLIGHT = 0, LOW = 1
const SLOPE_UP = 1 / Math.sqrt(1 + GRADE*GRADE)
const clamp = (x,l,h) => Math.min(Math.max(x,l),h)
const cell = x => Math.floor(x/CELL)

export function prepare(s, raw, id, dynamic) {
  // A traffic slot can hold a different vehicle after its route wraps.
  // Refresh optional fields too, including velocities omitted on trains.
  s.x = raw.x
  s.y = raw.y
  s.z = raw.z
  s.h = raw.h
  s.r = raw.r || 0
  s.w = raw.w ?? 2*s.r
  s.d = raw.d ?? 2*s.r
  s.yaw = raw.yaw || 0
  // The camera sees a shop casing as trim. It carries no climbing pose.
  s.tag = raw.tag === 'casing' ? 'trim' : raw.tag
  s.grip = !!raw.grip
  s.roof = raw.roof !== false
  s.camera = raw.camera !== false
  s.player = raw.player !== false
  s.vx = raw.vx || 0
  s.vy = raw.vy || 0
  s.vz = raw.vz || 0
  s.omega = raw.omega || 0
  s.portal = raw.portal || 0
  s.id = id
  s.dynamic = dynamic
  s.cos = s.yaw ? Math.cos(s.yaw) : 1
  s.sin = s.yaw ? Math.sin(s.yaw) : 0
  const c = Math.abs(s.cos), q = Math.abs(s.sin)
  const rx = s.r || (c*s.w+q*s.d)*.5
  const rz = s.r || (q*s.w+c*s.d)*.5
  s.minX = s.x-rx
  s.maxX = s.x+rx
  s.minY = s.y-s.h*.5
  s.maxY = s.y+s.h*.5
  s.minZ = s.z-rz
  s.maxZ = s.z+rz
  s.stairs = s.tag === 'stairs'
  if (s.stairs) s.minY = -DROP-THICKNESS
  // Ramps follow local +Z. Depth is the horizontal run, and h is the
  // thickness measured vertically at any point along the run.
  s.slope = raw.slope || 0
  if (s.slope) {
    const rise = Math.abs(s.slope)*s.d*.5
    s.maxY += rise
    s.minY -= rise
  }
  s.stamp = 0
  return s
}

function top(s,x,z) {
  if (s.slope) {
    const v = (x-s.x)*s.sin+(z-s.z)*s.cos
    return s.y+s.h*.5+s.slope*clamp(v,-s.d*.5,s.d*.5)
  }
  return s.stairs ? clamp((START-x)*GRADE,-DROP,0) : s.maxY
}

// World-space height gradient for foot placement on the current support.
function grade(s,x,out) {
  if (s?.slope) return out.set(s.slope*s.sin,0,s.slope*s.cos)
  if (s?.stairs && x > START && x < END) return out.set(-GRADE,0,0)
  return null
}

// Feet track the centreline. A rising head meets the downhill edge of the
// cylinder first. The treads and steel stringers form one thin slab.
function bottom(s,x,z,r=0) {
  if (s.slope) {
    const v = (x-s.x)*s.sin+(z-s.z)*s.cos-Math.sign(s.slope)*r
    return s.y-s.h*.5+s.slope*clamp(v,-s.d*.5,s.d*.5)
  }
  return s.stairs ? top(s,x+r,z)-THICKNESS : s.minY
}

function overlap(s,x,z,r) {
  const c = s.cos, q = s.sin
  const u = (x-s.x)*c-(z-s.z)*q
  const v = (x-s.x)*q+(z-s.z)*c
  const w = s.r ? 0 : s.w*.5, d = s.r ? 0 : s.d*.5
  const radius = r+(s.r || 0)
  const du = Math.abs(u)-w, dv = Math.abs(v)-d
  if (du >= radius-EPS || dv >= radius-EPS) return null
  const sx = u < 0 ? -1 : 1, sz = v < 0 ? -1 : 1
  if (du <= 0 || dv <= 0) {
    if (du > dv) return {nx:c*sx, nz:-q*sx, depth:radius-du}
    return {nx:q*sz, nz:c*sz, depth:radius-dv}
  }
  const len = Math.sqrt(du*du+dv*dv)
  if (len >= radius-EPS) return null
  return {nx:(c*sx*du+q*sz*dv)/len, nz:(c*sz*dv-q*sx*du)/len, depth:radius-len}
}

// Clip against the extruded rectangle in its own frame. For a round mover
// the dilated corners are arcs. At most one arc can delay first contact.
// A ray for visibility needs no normal and counts a start inside as blocked.
function trace(s,a,dx,dy,dz,r,h,begin,end,ray,part=FLIGHT) {
  const c = s.cos, q = s.sin
  const u = (a.x-s.x)*c-(a.z-s.z)*q
  const v = (a.x-s.x)*q+(a.z-s.z)*c
  const du = dx*c-dz*q, dv = dx*q+dz*c
  const w = s.r ? 0 : s.w*.5, d = s.r ? 0 : s.d*.5
  const radius = r+(s.r || 0)
  const x = w+radius, z = d+radius
  const thickness = s.stairs ? THICKNESS : s.h
  const floor = (part === HIGH ? s.maxY-thickness : s.minY)-h
  const ceiling = part === LOW ? s.minY+thickness : s.maxY
  let tx = -Infinity, ty = -Infinity, tz = -Infinity, ts = -Infinity
  let exit = Infinity, slopeSpeed = 0
  if (Math.abs(du) < EPS) {
    if (Math.abs(u) >= x-EPS) return null
  } else {
    const face = du > 0 ? -x : x
    tx = (face-u)/du
    exit = (-face-u)/du
  }
  if (Math.abs(dv) < EPS) {
    if (Math.abs(v) >= z-EPS) return null
  } else {
    const face = dv > 0 ? -z : z
    tz = (face-v)/dv
    exit = Math.min(exit,(-face-v)/dv)
  }
  if (Math.abs(dy) < EPS) {
    if (a.y <= floor+EPS || a.y >= ceiling-EPS) return null
  } else {
    ty = ((dy > 0 ? floor : ceiling)-a.y)/dy
    exit = Math.min(exit,((dy > 0 ? ceiling : floor)-a.y)/dy)
  }
  if (s.stairs || s.slope) {
    // Clip both faces of the flight. Extend each landing into the flight
    // to avoid an artificial vertical wall at either end.
    const gap = s.stairs ? a.y+(a.x-START)*GRADE : a.y-s.y-s.h*.5-s.slope*v
    slopeSpeed = s.stairs ? dy+dx*GRADE : dy-s.slope*dv
    const lo = part === HIGH ? -Infinity : -thickness-h-r*(s.stairs ? GRADE : Math.abs(s.slope))
    const hi = part === LOW ? Infinity : 0
    if (Math.abs(slopeSpeed) < EPS) {
      if (gap <= lo+EPS || gap >= hi-EPS) return null
    } else {
      ts = ((slopeSpeed > 0 ? lo : hi)-gap)/slopeSpeed
      exit = Math.min(exit,((slopeSpeed > 0 ? hi : lo)-gap)/slopeSpeed)
    }
  }

  const enter = Math.max(tx,tz,ty,ts)
  let t = Math.max(begin,enter)
  if (t > end+EPS || t >= exit-EPS) return null
  let nu = 0, nv = 0, ny = 0
  if (radius > 0) {
    const cu = u+du*t, cv = v+dv*t
    let ou = cu-clamp(cu,-w,w), ov = cv-clamp(cv,-d,d)
    const error = ou*ou+ov*ov-radius*radius
    if (error >= -EPS*radius) {
      const dot = ou*du+ov*dv
      if (dot >= -EPS*radius) return null
      if (error > 0 && (s.r || (ou && ov))) {
        const speed2 = du*du+dv*dv
        const disc = dot*dot-speed2*error
        // A line tangent to a corner has a double root. A tiny positive
        // discriminant from roundoff must not turn that graze into a wall.
        if (disc <= speed2*radius*EPS) return null
        const dt = error/(-dot+Math.sqrt(disc))
        t += dt
        if (t > end+EPS || t >= exit-EPS) return null
        ou += du*dt
        ov += dv*dt
      }
      nu = ou/radius
      nv = ov/radius
    }
  }
  if (ray) return true
  if (!nu && !nv) {
    if (enter < begin-EPS) return null
    if (enter === ty) ny = dy > 0 ? -1 : 1
    else if (enter === ts) {
      ny = slopeSpeed > 0 ? -1 : 1
      if (s.stairs) return {t:Math.min(t,end),nx:GRADE*ny*SLOPE_UP,ny:ny*SLOPE_UP,nz:0}
      ny /= Math.sqrt(1+s.slope*s.slope)
      nv = -s.slope*ny
    } else if (enter === tx) nu = du > 0 ? -1 : 1
    else nv = dv > 0 ? -1 : 1
  }
  return {t:Math.min(t,end),nx:nu*c+nv*q,ny,nz:nv*c-nu*q}
}

function sweep(s,a,b,r,h) {
  const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z
  if (!s.stairs && !s.slope) return trace(s,a,dx,dy,dz,r,h,0,1,false)
  if (a.y < top(s,a.x,a.z)-EPS && a.y+h > bottom(s,a.x,a.z,r)+EPS && overlap(s,a.x,a.z,r)) return null
  let hit = null
  for (let part = HIGH; part <= LOW; ++part) {
    const candidate = trace(s,a,dx,dy,dz,r,h,0,1,false,part)
    if (candidate && (!hit || candidate.t < hit.t)) hit = candidate
  }
  return hit
}

// Advance to the supporting plane of the nearest point on a convex solid.
// This keeps a camera sphere tight to round rims and slanted stair edges.
function cameraHit(s,a,dx,dy,dz,r,limit,part=FLIGHT) {
  const c = s.cos, q = s.sin
  const u = (a.x-s.x)*c-(a.z-s.z)*q
  const v = (a.x-s.x)*q+(a.z-s.z)*c
  const du = dx*c-dz*q, dv = dx*q+dz*c
  const w = s.w*.5, d = s.d*.5
  let t = 0, contact = 0
  for (let i = 0; i < 20; ++i) {
    const x = u+du*t, z = v+dv*t, y = a.y+dy*t
    let ox, oz, oy = y-clamp(y,s.minY,s.maxY)
    if (s.r) {
      const len = Math.sqrt(x*x+z*z)
      const f = len > s.r ? 1-s.r/len : 0
      ox = x*f
      oz = z*f
    } else if (s.slope) {
      const nearest = clamp(z,-d,d)
      const centre = s.y+s.slope*nearest
      ox = x-clamp(x,-w,w)
      oz = z-nearest
      oy = y-clamp(y,centre-s.h*.5,centre+s.h*.5)
      if (oy !== 0) {
        const level = y-s.y-(oy > 0 ? s.h : -s.h)*.5
        const along = clamp((z+s.slope*level)/(1+s.slope*s.slope),-d,d)
        oz = z-along
        oy = level-s.slope*along
      }
    } else if (s.stairs) {
      const px = x+s.x
      const lo = part === HIGH ? s.minX : part === LOW ? END : START
      const hi = part === HIGH ? START : part === LOW ? s.maxX : END
      const nearest = clamp(px,lo,hi)
      const surface = top(s,nearest)
      ox = px-nearest
      oz = z-clamp(z,-d,d)
      oy = y-clamp(y,surface-THICKNESS,surface)
      if (part === FLIGHT && oy !== 0) {
        // Project onto the nearer of the two sloping faces.
        const level = oy < 0 ? y+THICKNESS : y
        const along = clamp((px-START-level*GRADE)/(1+GRADE*GRADE),0,END-START)
        ox = px-START-along
        oy = level+along*GRADE
      }
    } else {
      ox = x-clamp(x,-w,w)
      oz = z-clamp(z,-d,d)
    }
    const dist = Math.sqrt(ox*ox+oy*oy+oz*oz)
    const closing = -(ox*du+oy*dy+oz*dv)
    if (r === 0 && dist <= EPS) return t
    // The camera can start in a window's reveal, or a moving car
    // can enter its clearance radius between frames. Allow a retreat
    // from the outside of that surface without pinning the camera.
    if (t === 0 && (!s.player || s.dynamic && dist > EPS) && closing <= EPS) return limit
    if (dist < r-EPS*.5) return contact
    if (closing <= 0) return limit
    // Probe a hair past the candidate plane. A tangent only brushes the
    // surface, so there is no reason to pull the camera in on that frame.
    if (dist > r) contact = t+(dist-r)*dist/closing
    t += (dist-r+EPS)*dist/closing
    if (t >= limit) return limit
  }
  return contact
}

// Solids too large for the fine grid (a long rotated quay or a bridge's
// cable has a box hundreds of metres wide) are also filed by coarse square.
// A query is handed, of all of them, those filed under the squares its box
// covers, in their order in the list: every solid whose box meets the
// query's is among them, so the query keeps exactly the solids, in exactly
// the order, that a pass over the whole list would. A short list is walked
// whole, as before.
const COARSE = 64, SHORT = 48, SQUARES = 64
export function spread(list) {
  if (list.length <= SHORT) return {collect:(x0,z0,x1,z1,collect) => collect(list)}
  const squares = new Map(), always = []
  list.forEach((s,k) => {
    if (![s.minX,s.maxX,s.minZ,s.maxZ].every(Number.isFinite)) { always.push(k); return }
    const i0 = Math.floor(s.minX/COARSE), i1 = Math.floor(s.maxX/COARSE)
    const j0 = Math.floor(s.minZ/COARSE), j1 = Math.floor(s.maxZ/COARSE)
    if ((i1-i0+1)*(j1-j0+1) > 4096) { always.push(k); return }
    for (let j = j0; j <= j1; ++j) for (let i = i0; i <= i1; ++i) {
      const key = j*65536+i
      let square = squares.get(key)
      if (!square) squares.set(key,square = [])
      square.push(k)
    }
  })
  const seen = new Int32Array(list.length), picked = []
  const chosen = []
  let mark = 0
  function collect(x0,z0,x1,z1,collect) {
    const i0 = Math.floor(x0/COARSE), i1 = Math.floor(x1/COARSE)
    const j0 = Math.floor(z0/COARSE), j1 = Math.floor(z1/COARSE)
    // A box over many squares, or one that is not finite: walk them all.
    if (!((i1-i0+1)*(j1-j0+1) <= SQUARES)) return collect(list)
    if (++mark === 2147483647) { seen.fill(0); mark = 1 }
    picked.length = 0
    for (const k of always) { seen[k] = mark; picked.push(k) }
    for (let j = j0; j <= j1; ++j) for (let i = i0; i <= i1; ++i) {
      const square = squares.get(j*65536+i)
      if (square) for (const k of square) if (seen[k] !== mark) { seen[k] = mark; picked.push(k) }
    }
    picked.sort((a,b) => a-b)
    chosen.length = picked.length
    for (let n = 0; n < picked.length; ++n) chosen[n] = list[picked[n]]
    collect(chosen)
    chosen.length = 0
  }
  return {collect}
}

export function geometry(ctx,initialPosition) {
  // Static IDs are indices in ctx.shapes. Fixed-order movers such as
  // trains occupy the next slots. Nearby cars can enter and leave the
  // query radius, so retain their original fleet indices after the trains.
  const fixed = ctx.shapes.map((s,i) => prepare({},s,i,false))
  const grid = new Map(), large = [], moving = []
  for (const s of fixed) {
    const x0 = cell(s.minX), x1 = cell(s.maxX), z0 = cell(s.minZ), z1 = cell(s.maxZ)
    if ((x1-x0+1)*(z1-z0+1) > 96) {
      large.push(s)
      continue
    }
    for (let j = z0; j <= z1; ++j) for (let i = x0; i <= x1; ++i) {
      const key = j*4096+i
      let bucket = grid.get(key)
      if (!bucket) grid.set(key,bucket=[])
      bucket.push(s)
    }
  }
  const wide = spread(large)

  // Traffic uses a compact grid of centre points. Pad queries by half a
  // cell and handle objects wider than a cell (trains) separately.
  const SIZE = 32, WIDTH = 64, PAD = SIZE/2
  // Fleets use disjoint ID ranges. Store only the slots seen so far.
  const slots = new Map(), oversized = [], heads = new Int32Array(WIDTH*WIDTH)
  const tile = n => Math.floor(n/SIZE)
  const key = (i,j) => (i & (WIDTH-1)) + WIDTH*(j & (WIDTH-1))
  let links = new Int32Array(0), low = Infinity, high = -Infinity

  let player, reach = 0, lift = 0, frame = 0
  function update(t,p,dt) {
    player = p
    if (!ctx.movers) return
    oversized.length = 0
    heads.fill(-1)
    low = Infinity
    high = -Infinity
    reach = lift = 0
    ++frame
    const shapes = ctx.movers(t,p)
    let unnumbered = 0, next = 0
    for (const raw of shapes) if (raw.id == null) ++unnumbered
    moving.length = shapes.length
    if (links.length < moving.length) links = new Int32Array(moving.length*2)
    for (let i = 0; i < shapes.length; ++i) {
      const raw = shapes[i]
      const slot = raw.id == null ? next++ : unnumbered+raw.id
      let s = slots.get(slot)
      if (!s) slots.set(slot,s={})
      if (raw.tag === 'tram' && dt && s.frame === frame-1) {
        // A tick can straddle a cable joint or the start of a stop.
        // Sweep by the actual displacement, including the change in grade.
        const {x,y,z} = s
        prepare(s,raw,fixed.length+slot,true)
        s.vx = (s.x-x)/dt
        s.vy = (s.y-y)/dt
        s.vz = (s.z-z)/dt
      } else prepare(s,raw,fixed.length+slot,true)
      if (s.tag === 'tram') s.frame = frame
      moving[i] = s
      reach = Math.max(reach,Math.abs(s.vx),Math.abs(s.vz))
      lift = Math.max(lift,Math.abs(s.vy))
      low = Math.min(low,s.minY)
      high = Math.max(high,s.maxY)
      if (s.maxX-s.minX > SIZE || s.maxZ-s.minZ > SIZE) oversized.push(s)
      else {
        const k = key(tile(s.x),tile(s.z))
        links[i] = heads[k]
        heads[k] = i
      }
    }
  }

  let stamp = 0
  function query(x0,z0,x1,z1,result=[],y0=-Infinity,y1=Infinity,seconds=0,vertical=seconds) {
    if (x1 < x0) [x0,x1] = [x1,x0]
    if (z1 < z0) [z0,z1] = [z1,z0]
    ++stamp
    result.length = 0
    function test(s) {
      if (s.minX <= x1 && s.maxX >= x0 && s.minZ <= z1 && s.maxZ >= z0 &&
          s.minY <= y1 && s.maxY >= y0) result.push(s)
    }
    function collect(bucket) {
      for (const s of bucket) {
        if (s.stamp === stamp) continue
        s.stamp = stamp
        test(s)
      }
    }
    const i0 = cell(x0), i1 = cell(x1), j0 = cell(z0), j1 = cell(z1)
    const cells = (i1-i0+1)*(j1-j0+1)
    if (cells <= fixed.length) {
      for (let j = j0; j <= j1; ++j) for (let i = i0; i <= i1; ++i) {
        const bucket = grid.get(j*4096+i)
        if (bucket) collect(bucket)
      }
      wide.collect(x0,z0,x1,z1,collect)
    } else collect(fixed)
    // A streamed world lends its nearby solids, already prepared: those
    // in the box asked about.
    ctx.streamed?.query(x0,z0,x1,z1,collect,y0,y1)
    y0 -= lift*vertical
    y1 += lift*vertical
    if (moving.length && y0 <= high && y1 >= low) {
      // A moving body may cross the orbit in the next fraction of a
      // second. Only widen the traffic query, leaving the masonry alone.
      const pad = reach*seconds
      x0 -= pad
      x1 += pad
      z0 -= pad
      z1 += pad
      const l = tile(x0-PAD), r = tile(x1+PAD), b = tile(z0-PAD), t = tile(z1+PAD)
      // Large requests can wrap a grid index twice. Scan once instead.
      if (r-l < WIDTH && t-b < WIDTH) {
        for (let j = b; j <= t; ++j) for (let i = l; i <= r; ++i) {
          for (let k = heads[key(i,j)]; k !== -1; k = links[k]) test(moving[k])
        }
        for (const s of oversized) test(s)
      } else for (const s of moving) test(s)
    }
    return result
  }

  const nearby = [], future = {}
  function cast(a,b,r=.2,lens=true,seconds=0) {
    const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z
    const y0 = Math.min(a.y,b.y)-r, y1 = Math.max(a.y,b.y)+r
    let limit = 1
    query(Math.min(a.x,b.x)-r,Math.min(a.z,b.z)-r,Math.max(a.x,b.x)+r,Math.max(a.z,b.z)+r,nearby,y0,y1,seconds)
    for (const s of nearby) {
      // The profile of trim matters to the lens. Including it in a
      // swing forecast would penalize a path the body can actually take.
      if (!s.camera || (!lens && s.tag === 'trim')) continue
      // Exclude relief already intersecting the torso. Probes originate
      // at the future chest, so compare against that height as well.
      if (!s.player && lens) {
        const probe = seconds > 0
        const at = probe ? a : player
        const upper = probe ? .64 : 1.72
        const lower = probe ? -.67 : .47
        if (at.y+upper > bottom(s,at.x,at.z) && at.y+lower < top(s,at.x,at.z) &&
            overlap(s,at.x,at.z,.36)) continue
      }
      if (s.dynamic && seconds && (s.vx || s.vy || s.vz)) {
        // Work in the vehicle's frame. A translation preserves ray length.
        future.x = a.x-seconds*s.vx
        future.z = a.z-seconds*s.vz
        future.y = a.y-seconds*s.vy
        limit = cameraHit(s,future,dx,dy,dz,r,limit)
      } else limit = cameraHit(s,a,dx,dy,dz,r,limit)
      if (s.stairs) {
        limit = cameraHit(s,a,dx,dy,dz,r,limit,HIGH)
        limit = cameraHit(s,a,dx,dy,dz,r,limit,LOW)
      }
      if (!limit) return 0
    }
    return limit*Math.sqrt(dx*dx+dy*dy+dz*dz)
  }

  // Under a bridge, one span can block thousands of candidate grips.
  // Retest a few recent static blockers before visiting the whole grid.
  const blockers = []
  let slot = 0
  function occluded(a,b,ignoreId=-1) {
    const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z
    const margin = .02/Math.sqrt(dx*dx+dy*dy+dz*dz)
    if (margin >= .5) return false
    const x0 = Math.min(a.x,b.x), x1 = Math.max(a.x,b.x)
    const y0 = Math.min(a.y,b.y), y1 = Math.max(a.y,b.y)
    const z0 = Math.min(a.z,b.z), z1 = Math.max(a.z,b.z)
    for (const s of blockers) {
      if (s.id === ignoreId || s.minY > y1 || s.maxY < y0 || s.minX > x1 ||
          s.maxX < x0 || s.minZ > z1 || s.maxZ < z0) continue
      if (trace(s,a,dx,dy,dz,0,0,margin,1-margin,true)) return true
    }
    for (const s of query(x0,z0,x1,z1,nearby,y0,y1)) {
      if (s.id === ignoreId || s.tag === 'trim' || (!s.camera && !s.player)) continue
      if (trace(s,a,dx,dy,dz,0,0,margin,1-margin,true)) {
        if (!s.dynamic) {
          blockers[slot] = s
          slot = (slot+1)%12
        }
        return true
      }
      if (s.stairs && (trace(s,a,dx,dy,dz,0,0,margin,1-margin,true,HIGH) ||
          trace(s,a,dx,dy,dz,0,0,margin,1-margin,true,LOW))) return true
    }
    return false
  }

  update(0,initialPosition)
  return {update,query,top,grade,bottom,overlap,sweep,cast,occluded,
    swingAnchor:(origin,aim,v)=>ctx.swingAnchor?.(origin,aim,v)}
}

import { Vector3, MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils
const VAULT = .38

export function parkour(geo,body,p,v,action,wind) {
  const start = new Vector3(), end = new Vector3()
  const point = new Vector3(), normal = new Vector3(), across = new Vector3()
  let bypass, fireEscape, lowCanopy, ceiling, wall, crest, climb, side = 0, kicked, short, corner, bay, back
  const facade = new Vector3()
  const kickNormal = new Vector3(), adjacent = []

  function reset() {
    wall = ceiling = kicked = bay = back = bypass = fireEscape = null
    short = false
  }

  // After a blocked climb, holding the same direction must let the player
  // fall past the overhang. Re-arm on a fresh approach or a deliberate jump.
  function approach(landed,intent) {
    if (kicked && intent.dot(kickNormal) > -.15) kicked = null
    if (wall && (landed || intent.lengthSq() < .08 || !geo.overlap(wall,p.x,p.z,.92))) wall = null
  }

  const rigid = s => s?.tag === 'platform' && s.player && s.roof && !s.grip &&
    !s.dynamic && !s.r && !s.slope && s.h >= .18 && s.h <= .5 &&
    Math.min(s.w,s.d) <= 1.32 && Math.max(s.w,s.d) >= 2.5

  // A chest-high obstacle needs a grounded, level top at least
  // a footfall across. Check the arc before leaving the ground.
  function lowObstacle(s) {
    return (s.tag === 'freight' || s.tag === 'prop' || s.tag === 'stoop') && !s.slope &&
      Math.min(s.w,s.d) >= .75 && s.maxY-p.y <= 1.45 && s.minY <= p.y+.12
  }

  // When a wall pins the runner against a low obstacle, judge the
  // approach along the wall. Keep the actual contact for the vault.
  function cornerStep(a,b,intent,press) {
    if (!a?.s || !b?.s) return null
    const ledge = a.s.maxY < b.s.maxY ? a : b
    if (!lowObstacle(ledge.s)) return null
    const wall = ledge === a ? b : a
    const into = Math.min(0,wall.nx*intent.x+wall.nz*intent.z)
    press.set(intent.x-wall.nx*into,0,intent.z-wall.nz*into)
    // When the wall blocks most of a diagonal, use the remaining
    // direction along the facade for a planted step onto the stoop.
    if (ledge.s.tag === 'stoop' && press.lengthSq() > .0225) press.normalize()
    // For a pallet tight against the wall, land a stride inside
    // its corner so the boot has a level tread.
    if (ledge.s.tag === 'freight' && ledge.s.h <= 1.2 && press.lengthSq() > .36) {
      press.x -= .1*ledge.nx
      press.z -= .1*ledge.nz
      press.normalize()
    }
    return press.x*ledge.nx+press.z*ledge.nz < -.54 ? ledge : null
  }

  function catchWall(contact,intent,jump,walking,planted,flow=false) {
    if (!contact || contact.speed < .1) return false
    // A coping and the brick behind the bay may share a face. Mantle
    // over the coping from that masonry, only from the actual bay roof.
    const {nx,nz,speed} = contact
    let {s} = contact
    if (walking && bay && s.tag === 'parapet' && Math.abs(s.minY-back.maxY) < .003 &&
        body.below(p.x,p.y+.01,p.z,.02)?.s === bay) {
      const hit = geo.overlap(back,p.x,p.z,.36)
      if (hit && hit.nx*nx+hit.nz*nz > .999) s = back
    }
    // At a roof seam either the coping or the masonry beneath it can
    // win the sweep. Use the actual wall if both share the same face.
    // A jump can also land directly on the freight deck behind the rail.
    if (walking && s.tag === 'parapet' && s.minY > p.y && s.minY-p.y <= 1.69) {
      const tread = body.below(p.x,p.y+.01,p.z,.02)?.s
      const base = body.below(p.x-.003*nx,s.minY+.003,p.z-.003*nz,.006)?.s
      const deck = rigid(tread) && nx*intent.x+nz*intent.z < -.94
      if (base?.tag === 'building' && (deck || (planted && tread?.tag === 'parapet' && s.minY-p.y <= 1.22))) {
        const hit = geo.overlap(base,p.x,p.z,.36)
        if (hit && hit.nx*nx+hit.nz*nz > .999) s = base
      }
    }
    if (v.y < -25 && !jump) return false
    const h = geo.top(s,p.x,p.z), rise = h-p.y
    if (s.dynamic || rise <= 0) return false

    const width = Math.min(s.w,s.d), length = Math.max(s.w,s.d)
    // After stepping onto a crate, the girder above it can be within
    // reach of the hands. Start from an actual tread below the beam.
    const overhead = p.y+.85 < geo.bottom(s,p.x,p.z)
    if (overhead) {
      if (!planted || s.tag !== 'prop' || s.slope || width < .75 || length < 2.5 ||
          s.minY > p.y+1.69 || rise > 2.5 || nx*intent.x+nz*intent.z > -.94) return false
      const tread = body.below(p.x,p.y+.01,p.z,.02,.08)?.s
      if (tread?.tag !== 'prop' || tread.dynamic || tread.slope || !tread.roof || tread.h > 1.45) return false
    }
    // Street cars have a low body and a narrower cabin. A sustained
    // stride into either face can clear it. Keep a shallow brush sliding.
    const parked = flow && s.tag === 'parked' && s.roof && !s.slope && !s.r && s.h <= 1 && width <= 2 &&
      intent.lengthSq() >= .64 && nx*intent.x+nz*intent.z <= -.69
    // A pipe may be only a boot wide. Plant on the actual housing,
    // and carry the requested heading over its lip.
    const utility = s.tag === 'duct' || s.tag === 'condenser'
    const equipment = utility && (flow || planted) &&
      s.roof && !s.slope && !s.r && width >= .3 && rise <= 1.45 && s.minY <= p.y+.12
    // A slow approach can leave a small sideways drift along the stacked
    // edge. Allow a planted step while the runner faces it squarely.
    const low = parked || equipment || lowObstacle(s) && (planted || walking && Math.hypot(v.x,v.z) < .5 &&
      nx*intent.x+nz*intent.z < -.9 && body.stackTop(s,p,nx,nz) != null)
    // A short rooftop storey may need a step up the face before
    // the mantle. Only engage it from a planted approach at its base.
    const bulkhead = overhead || (flow || planted) && walking && s.tag === 'prop' && !s.slope &&
      width >= 2.1 && length >= 2.5 && s.h > 1.45 && s.minY <= p.y+.12
    const storey = walking && s.tag === 'building' && !s.slope && s.h < 2.5 &&
      (width >= 2.5 || (planted && width >= 1.65 && length >= 4))
    const terrace = (storey || bulkhead) && rise <= 1.22
    if (!low) {
      if (s.r || !s.grip || !s.roof) return false
      // A grippable steel post must be tall and narrow, with enough
      // width to brace against. This excludes the rails and cables.
      const post = planted && s.tag === 'bridge' && s.h >= 3.5 && width >= .18 && length < .65
      const glass = planted && s.tag === 'glasshouse' && s.h >= 2
      if (s.tag !== 'building' && s.tag !== 'bridgewall' && !post && !glass && !bulkhead) return false
      if (!terrace && !glass && !bulkhead && s.h < 2.5 && !(planted && storey && s.minY <= p.y+.12)) return false
      // Octagonal crowns and beveled facade corners use shorter faces.
      const crown = width >= 1.65 && length >= 4
      const bevel = planted && width >= 1.3 && length >= 2.5
      if (!post && !bulkhead && s.tag !== 'bridgewall' && width < 2.5 && !crown && !bevel) {
        // A pilaster can meet a wall at right angles. Both shoulders
        // are pinned, so require a clear climb all the way to the cap.
        if (!contact.pilaster || s.slope || width < 1 || s.h < 4 || nx*intent.x+nz*intent.z > -.9) return false
        point.copy(p).y = h+.14
        for (const q of geo.query(p.x-.35,p.z-.35,p.x+.35,p.z+.35,adjacent,p.y,point.y+1.69))
          if (q !== s && q.player && geo.sweep(q,p,point,.35,1.69)) return false
      }
    }
    if (!jump) {
      // A landing can span a few windows on a much longer wall. Once
      // planted clear of it, a new press on the brick can climb again.
      if (planted && kicked === s && ceiling && !geo.overlap(ceiling,p.x,p.z,.85)) kicked = null
      // A second solid has already stopped the tangent at a braced
      // corner. Keep a deliberate diagonal press into the clear face.
      if (kicked === s || wall === s || nx*intent.x+nz*intent.z > (contact.braced ? -.42 : -.54)) return false
      // Separate storeys can share one vertical facade. Falling past a
      // seam after a head strike must not restart the same blocked climb.
      if (kicked && nx*kickNormal.x+nz*kickNormal.z > .99 && geo.overlap(kicked,p.x,p.z,.92)) return false
    }
    const rim = Math.max(Math.abs(nx*s.cos-nz*s.sin),Math.abs(nx*s.sin+nz*s.cos)) < .999
    if (rim && !planted) return false
    // A glancing touch should skim along the facade instead of breaking
    // a fast run down the avenue.
    if (!walking && speed < .54*Math.hypot(v.x,v.z)) return false
    // A low, rigid shop canopy needs an earlier push-off. Only start
    // from a planted stride into a level shelf that meets this facade.
    lowCanopy = walking && rise > 3.5 && !body.clear(p.x,p.y+1.85,p.z)
    if (lowCanopy) {
      if (!planted || s.tag !== 'building' || s.slope || nx*intent.x+nz*intent.z > -.96) return false
      const near = geo.query(p.x-.35,p.z-.35,p.x+.35,p.z+.35,adjacent,p.y+3.1,p.y+3.54)
      if (!near.some(q => {
        if (!rigid(q) || q.minY < p.y+3.1 || q.minY-s.minY >= 4.6) return false
        const edge = geo.overlap(q,p.x,p.z,.35)
        return edge && edge.nx*nx+edge.nz*nz < -.999
      })) return false
    }
    if (parked || equipment) normal.copy(intent).normalize().negate()
    else normal.set(nx,0,nz)
    if (planted && s.tag === 'freight' && s.h <= 1.2 && rim) normal.addScaledVector(intent,-2.2).normalize()
    if (!geo.overlap(s,p.x,p.z,.41)) return false
    wall = s
    fireEscape = null
    across.set(-nz,0,nx)
    side = clamp(v.dot(across),-6,6)
    climb = clamp(6.5+.31*speed+.23*v.y,7,14)
    short = low || terrace
    corner = rim || (planted && (width < 1.65 || contact.braced))
    if (short && !canVault(equipment)) {
      wall = null
      return false
    }
    // A square stride from street level can lead straight under a landing.
    bypass = flow && !corner && !short && s.tag === 'building' && !s.slope && !s.yaw &&
      p.y-s.minY < .4 && normal.dot(intent) < -.994 && Math.abs(side) < .7 &&
      aroundLanding()
    action.ironwork = !!bypass
    action.wall = normal
    if (!short) v.copy(across).multiplyScalar(side).y = climb
    return true
  }

  // A high coping can be on the same footprint as the climbable facade.
  // Lift the feet clear of the lip before crossing the plane of the wall.
  function vaultPoint(t) {
    // Run out of a car vault into the next stride. Keep a little forward
    // momentum at touchdown, especially when stepping onto the hood.
    const u = Math.max(0,t-.17)/(VAULT-.17)
    point.lerpVectors(start,end,short && wall?.tag === 'parked' ? u*u*(2-u) : smoothstep(t,.17,.345))
    point.y = start.y+(crest-start.y)*smoothstep(t,0,.17)-(crest-end.y)*smoothstep(t,.32,VAULT)
    return point
  }

  function canVault(equipment=false) {
    let h = geo.top(wall,p.x,p.z)
    if (action.lip?.rail) {
      const rail = action.lip.rail
      if (rail.maxY-p.y > 1.22) return false
      start.copy(p)
      return landingAt(rail.maxY,point.subVectors(p,rail).dot(normal),rail)
    }
    if (wall.tag === 'awning') {
      const tread = action.lip?.tread
      if (!tread || tread.y-p.y > 1.35) return false
      start.copy(p)
      return landingAt(tread.y,action.lip.travel,tread.s)
    }
    if (wall.tag === 'parked') {
      start.copy(p)
      return landingAt(h,1.15,wall) || landingAt(h,1.38,wall) || landingAt(h,.78,wall)
    }
    if (short) h = body.stackTop(wall,p,normal.x,normal.z) ?? h
    if (h-p.y > (short ? 1.45 : 1.22) || h-p.y < -.22) return false
    start.copy(p)
    if (equipment) return landingAt(h,1.14,wall) || landingAt(h,.8,wall) || landingAt(h,.55,wall)
    // A set-back tower may leave only a boot-width of standing room.
    if (short) return landingAt(h,1.14) || landingAt(h,.75) || landingAt(h,.46)
    return landingAt(h,1.19) || landingAt(h,.84) || landingAt(h,.54)
  }

  // The first tread on a pier is just above the water. A swimmer can
  // pull onto it before resuming the ordinary climbing or walking cycle.
  function mount(contact,intent) {
    if (!contact || contact.s.tag !== 'pier' || contact.s.dynamic) return false
    const h = geo.top(contact.s,p.x,p.z)
    if (h-p.y > 1.36 || h-p.y < 0 || h > (action.water ?? -22.2)+.48) return false
    short = false
    normal.set(contact.nx,0,contact.nz)
    if (normal.dot(intent) > -.42) return false
    start.copy(p)
    climb = 6.4
    if (!landingAt(h,.61) && !landingAt(h,.84)) return false
    wall = contact.s
    action.wall = normal
    return true
  }

  function landingAt(h,distance,target) {
    const parked = target?.tag === 'parked'
    end.copy(p).addScaledVector(normal,-distance)
    // The cabin can sit another .66 m above the hood. Check both levels
    // for a footfall before testing the clearance of the full body.
    let landing = parked ? body.below(end.x,h+.7,end.z,.73,.21) :
      body.below(end.x,h+.55,end.z,.62,.08)
    // A stair or sawtooth ridge can meet the outside of the boot first.
    if (short && !parked && (wall.tag === 'stoop' || landing?.s?.tag === 'prop' && landing.s.slope))
      landing = body.below(end.x,h+.55,end.z,.62)
    // A stepped skylight can meet the outside of the boot just beyond
    // the first strip of its plinth.
    if (short && wall.tag === 'building' && landing?.s === wall) {
      const tread = body.below(end.x,h+.55,end.z,.62)
      if (tread?.s?.tag === 'skylight') landing = tread
    }
    if (!landing || landing.s?.dynamic) return false
    if (target && !parked && (landing.s !== target || !geo.overlap(target,end.x,end.z,0))) return false
    if (parked && (landing.s?.tag !== 'parked' || landing.y-p.y > 1.67)) return false
    if (parked && landing.s === target) {
      // A diagonal stride onto the hood can graze a windscreen between
      // samples. Reject that footfall before beginning the vault.
      end.y = h
      point.copy(p).setY(h)
      for (const s of geo.query(p.x-2,p.z-2,p.x+2,p.z+2,adjacent,h,h+1.69))
        if (s !== target && s.tag === 'parked' && geo.sweep(s,point,end,.35,1.69)) return false
    }
    end.y = landing.y
    crest = Math.max(h,landing.y)+.14
    for (let i=0; i<=5; ++i) {
      point.lerpVectors(start,end,i/5)
      const lip = body.below(point.x,h+.61,point.z,1)
      if (lip) crest = Math.max(crest,lip.y+.08)
    }
    for (let i=1; i<=18; ++i) {
      vaultPoint(i*VAULT/18)
      if (!body.clear(point.x,point.y,point.z)) return false
    }
    action.rail = target?.tag === 'handrail'
    action.rimDrop = target?.tag === 'awning' ? landing.y-geo.top(wall,p.x,p.z) : 0
    action.crest = crest-end.y
    action.rise = end.y-start.y
    v.set(0,climb,0)
    return true
  }

  function vault(dt) {
    const t = Math.min(VAULT,action.age)
    vaultPoint(t)
    v.subVectors(point,p).multiplyScalar(1/dt)
    const result = body.move(p,v,dt,false)
    if (t < VAULT) return null
    return result.support || false
  }

  // A stepped cornice or a taller parapet can continue the face of a
  // building. Transfer only where the new face touches this one and is
  // within reach. This keeps the climb anchored to real material.
  function nextFace() {
    const height = geo.top(wall,p.x,p.z)
    let best = null, high = height+.04
    for (const s of geo.query(p.x-1,p.z-1,p.x+1,p.z+1,adjacent)) {
      if (s === wall || s.dynamic || !s.player || s.r ||
          s.tag !== 'building' && s.tag !== 'bridgewall' && s.tag !== 'parapet' ||
          geo.bottom(s,p.x,p.z) > height+.06 || geo.top(s,p.x,p.z) <= high) continue
      const hit = geo.overlap(s,p.x,p.z,.85)
      if (hit && hit.nx*normal.x+hit.nz*normal.z > .99) {
        high = geo.top(s,p.x,p.z)
        best = s
      }
    }
    if (!best) return false
    wall = best
    return true
  }

  // A shop awning can curve through three adjoining strips. Follow
  // their actual seams from the brick to the outer brass band.
  function canvas(intent,g) {
    if (kicked || body.clear(p.x,p.y+1.85,p.z)) return false
    const near = geo.query(p.x-1.5,p.z-1.5,p.x+1.5,p.z+1.5,adjacent,p.y,p.y+12)
    for (const base of near) {
      if (base.tag !== 'building' || base.slope || base.dynamic || !base.player || !base.grip ||
          !base.roof || base.r || base.minY > p.y || base.maxY < p.y+7) continue
      const hit = geo.overlap(base,p.x,p.z,.351)
      if (!hit || hit.nx*intent.x+hit.nz*intent.z > -.98) continue
      const {nx,nz} = hit
      let root, rim, out = hit.depth-.351
      for (let i=0; i<3; ++i) {
        const next = near.find(s => s.tag === 'awning' && s.player && !s.dynamic && s.roof &&
          !s.grip && s.slope < 0 && s.h === .075 && s.sin*nx+s.cos*nz > .999999 &&
          Math.abs((s.x-p.x)*nz-(s.z-p.z)*nx)+.48 <= s.w*.5 &&
          Math.abs((s.x-p.x)*nx+(s.z-p.z)*nz-s.d*.5-out) < (rim ? .001 : .1) &&
          (!rim || Math.abs(s.maxY-rim.minY-rim.h) < .001))
        if (!next) break
        root ??= next
        rim = next
        out = (rim.x-p.x)*nx+(rim.z-p.z)*nz+rim.d*.5
      }
      if (!rim || out < .5 || out > 1.1) continue
      // The sewn drop extends .17 below the rigid strip. Keep the
      // whole arc under it until the fingertips reach around the lip.
      const above = rim.minY-.17-p.y
      if (above <= 1.71) continue
      const flight = Math.sqrt(2*(above-1.71)/g)
      const travel = out+.3501
      const away = travel/flight
      if (flight <= .19 || flight > .39 || away > 5.2) continue
      const x = p.x+nx*travel, z = p.z+nz*travel
      const tread = body.below(p.x,p.y+4.4,p.z,2,.08)
      if (tread?.s !== root || tread.y-rim.minY > 1) continue
      // Reserve room below the hem, outside it, and above the tread.
      // A chair under the arc or a balcony over the return rules it out.
      point.set(x,p.y,z)
      start.set(p.x,tread.y,p.z)
      end.copy(start).y += 6
      if (!body.clear(x,rim.minY-1.5,z) || !body.clear(x,rim.minY,z) ||
          !body.clear(p.x,tread.y,p.z) || near.some(s => s.player &&
            (geo.sweep(s,p,point,.35,above) || geo.sweep(s,start,end,.35,1.69)))) continue
      normal.set(nx,0,nz)
      across.set(-nz,0,nx)
      wall = back = base
      bay = rim
      side = 0
      climb = 7.8
      corner = short = false
      fireEscape = bypass = null
      action.ironwork = false
      action.lip = {time:0,flight,above,edge:-out,shelf:.245,fringe:.17,tread,travel}
      v.copy(normal).multiplyScalar(away).y = g*flight
      return true
    }
    return false
  }

  function covering() {
    return !!action.lip?.tread || action.mode === 'vault' && wall?.tag === 'awning'
  }

  // A jump into the underside of a rigid shelf stalls a held cast.
  // While pressing into the facade, climb around the rim first. Steering
  // away or casting past a corner still breaks the reach immediately.
  function shelter(intent,grounded) {
    if ((action.lip?.shelf && !action.lip.tread) || (action.mode === 'vault' && wall?.tag === 'platform'))
      return intent.dot(normal) < -.72
    if ((!grounded && !action.wall) || intent.lengthSq() < .8) return false
    const shapes = geo.query(p.x-1.68,p.z-1.68,p.x+1.68,p.z+1.68,adjacent,p.y,p.y+3*1.69)
    for (const s of shapes) {
      if (!rigid(s) || s.minY < p.y+1.69 || !geo.overlap(s,p.x,p.z,.35)) continue
      for (const q of shapes) {
        if (q.tag !== 'building' || q.dynamic || !q.player || !q.grip || !q.roof || q.slope || q === kicked ||
            q.minY > p.y+.1 || q.maxY < s.minY) continue
        const hit = geo.overlap(q,p.x,p.z,1.68)
        if (!hit || intent.x*hit.nx+intent.z*hit.nz > -.94) continue
        const depth = Math.min(s.w,s.d)
        const projection = (s.x-p.x)*hit.nx+(s.z-p.z)*hit.nz+1.68-hit.depth
        const offset = (s.x-p.x)*hit.nz-(s.z-p.z)*hit.nx
        // The rail brace can move the hands in from a deck's end.
        const margin = s.minY-q.minY >= 4.6 ? 0 : .48
        if (Math.abs(projection-depth*.5) < .01 && Math.abs(offset)+margin <= Math.max(s.w,s.d)*.5) return true
      }
    }
    return false
  }

  function canopyClear(s,intent,time,away,g) {
    // On a diagonal, push off from a settled stride. A turn in progress
    // would carry a hand past the intended grip while airborne.
    const along = intent.dot(across)
    if (away > 5.2 || (Math.abs(along) > .5 && Math.abs(side-6*along)*time > .25)) return false
    // Leave room for a missed catch. A low, solid seat near the wall
    // may catch the feet before they reach the pavement.
    const walk = body.below(p.x,p.y,p.z,3)
    if (!walk) return false
    const drop = Math.sqrt(2*(point.y-walk.y)/g)
    start.copy(point).addScaledVector(normal,away*drop).addScaledVector(across,side*drop)
    if (!body.clear(start.x,walk.y,start.z)) {
      const perch = body.below(start.x,point.y,start.z,point.y-walk.y,.08)
      if (perch?.s?.tag !== 'prop' || perch.s.dynamic || perch.s.slope ||
          perch.y-walk.y > 1 || perch.s.minY > walk.y+.12) return false
      const fall = Math.sqrt(2*(point.y-perch.y)/g)
      start.copy(point).addScaledVector(normal,away*fall).addScaledVector(across,side*fall)
      if (!geo.overlap(perch.s,start.x,start.z,.15) || !body.clear(start.x,perch.y,start.z)) return false
    }
    // Require a boot-length of supported roof behind the rim and
    // headroom for another approach above the tread.
    point.addScaledVector(normal,-.84)
    if (!body.clear(point.x,s.maxY+.14,point.z) ||
        body.below(point.x,s.maxY+.01,point.z,.02,.08)?.s !== s) return false
    for (let i=1; i<=2; ++i) {
      point.addScaledVector(across,side*.22)
      if (body.clear(point.x,s.maxY+1.69*i,point.z)) continue
      if (i !== 2 || Math.abs(along) >= .2 || normal.dot(intent) > -.94) return false
      // A freight deck on the same facade can continue the climb.
      // Require a real handrail in this bay and clear space up to it.
      const near = geo.query(point.x-1.6,point.z-1.6,point.x+1.6,point.z+1.6,[],s.maxY+2*1.69,s.maxY+6.5)
      const deck = near.find(q => rigid(q) && q.minY >= s.maxY+4.25 && q.minY <= s.maxY+3*1.69 &&
        q.minY <= wall.maxY && geo.overlap(q,point.x,point.z,.35))
      if (!deck || !body.clear(point.x,deck.minY-1.69,point.z)) return false
      return near.some(q => q.tag === 'handrail' && q.player && q.roof && !q.dynamic &&
        q.minY > deck.maxY && q.maxY-deck.maxY <= 1 &&
        Math.abs(start.subVectors(point,q).dot(across)) <= q.d*.5 &&
        Math.abs(start.subVectors(p,q).dot(normal)+.78) <= .04)
    }
    return true
  }

  // Finish the last two strides inside a single bay. A square approach
  // can otherwise catch an elbow on the diagonal brace below the deck.
  function brace(dt,along,rise) {
    for (const rail of geo.query(p.x-1.4,p.z-1.4,p.x+1.4,p.z+1.4,adjacent,p.y+3.5,p.y+6.5)) {
      if (rail.tag !== 'handrail' || rail.dynamic || !rail.player || !rail.roof) continue
      const offset = point.subVectors(p,rail).dot(across)
      const edge = .5*rail.d-Math.abs(offset)
      if (edge < 0 || edge > .84 || Math.abs(point.dot(normal)+.78) > .04) continue
      const sign = Math.sign(offset)
      const time = Math.max(dt,(rail.maxY-p.y-4.1)/rise)
      const safe = (edge-.72)/time
      if (safe < 0 || sign*along > 0) side = sign*clamp(safe,-3,Math.abs(along)*6)
      // Inside the bay, brake the correction to the speed at which
      // both hands can catch the rail on the next upward stride.
      else side = clamp(side,-1.2,1.2)
      return
    }
  }

  // A freight walkway carries a narrow handrail above its steel deck.
  // Stay in the same bay between braces and plant both feet on its cap.
  function runway(s) {
    for (const rail of geo.query(point.x-.5,point.z-.5,point.x+.5,point.z+.5,[],s.maxY,s.maxY+1)) {
      if (rail.tag !== 'handrail' || rail.dynamic || !rail.player || !rail.roof) continue
      if (Math.abs(start.subVectors(p,rail).dot(across))+.64 > rail.d*.5) continue
      const hit = geo.overlap(rail,point.x,point.z,.4)
      if (!hit || hit.nx*normal.x+hit.nz*normal.z < .999) continue
      const reach = start.subVectors(point,rail).dot(normal)
      start.copy(point).addScaledVector(normal,-reach)
      if (!body.clear(start.x,rail.maxY+.14,start.z)) continue
      start.copy(point).addScaledVector(normal,-.84)
      if (!body.clear(start.x,s.maxY,start.z) || body.below(start.x,s.maxY+.01,start.z,.02,.08)?.s !== s ||
          !body.clear(point.x,rail.maxY+.14,point.z) || !body.clear(start.x,rail.maxY+.14,start.z)) continue
      return rail
    }
  }

  // Spring off the brick and reach around a projecting storey. Require
  // a solid return all the way back to this face, and room for both hands.
  // The apex sits just under the soffit until the entire body is outside.
  function spring(dt,intent,g,gap) {
    if (action.age < (lowCanopy ? .09 : .15) || wall.tag !== 'building' || wall.slope || gap.depth < .49 ||
        normal.dot(intent) > -.72 || Math.abs(side) > 5) return false
    for (const s of geo.query(p.x-.35,p.z-.35,p.x+.35,p.z+.35,adjacent,p.y+1.69,p.y+2.63)) {
      if (s === wall || s.dynamic || !s.player || !s.roof || s.r || s.slope || s.minY > wall.maxY) continue
      // A rigid storefront canopy carries a footfall even though the
      // grapple cannot latch onto it. A high deck needs a real handrail.
      const shelf = s.tag === 'platform' && !s.grip && s.h >= .18 && s.h <= .5 &&
        s.minY > wall.minY
      const high = shelf && s.minY-wall.minY >= 4.6
      if (high && (normal.dot(intent) > -.94 || Math.abs(side) > 1.2)) continue
      if (!shelf && (s.tag !== 'building' || s.h < 2.5 || !s.grip ||
          action.age < .19 || normal.dot(intent) > -.82 || Math.abs(side) > 1.2)) continue
      const rise = s.minY-p.y-1.71
      if (rise < .35 || rise > .92) continue
      const u = Math.abs(s.cos*normal.x-s.sin*normal.z)
      const vAxis = Math.abs(s.sin*normal.x+s.cos*normal.z)
      if (Math.max(u,vAxis) < .99999999) continue
      const depth = u > .5 ? s.w : s.d, width = u > .5 ? s.d : s.w
      const out = point.subVectors(s,p).dot(normal)+depth*.5
      const projection = out+.85-gap.depth
      if (projection < .5 || projection > (shelf ? 1.32 : 1.25) || projection > depth+.0001) continue
      // Catch on the final rising tick. Square up for a narrow rail.
      const apex = Math.sqrt(2*rise/g)
      let time = Math.floor(apex/dt)*dt
      // If a full tick would demand too much outward speed, catch the
      // rim at the true apex. The crossing sweeps a fractional last tick.
      if (shelf && out+.3501 > time*5.2) time = apex
      if (time < .17) continue
      const lateral = high ? 0 : side
      const offset = point.dot(across)-lateral*time
      if (Math.abs(offset)+.48 > width*.5) continue
      point.copy(p).addScaledVector(normal,out+.3501).addScaledVector(across,lateral*time)
      point.y += rise
      if (!body.clear(p.x,point.y+.02,p.z) || !body.clear(point.x,point.y,point.z) ||
          !body.clear(point.x,point.y+1.69,point.z)) continue
      const away = (out+.3501)/time
      const rail = high && away <= 5.2 && runway(s)
      if (shelf && (width < 2.5 || (high ? !rail : !canopyClear(s,intent,time,away,g)))) continue
      side = lateral
      back = wall
      bay = s
      action.lip = {time:0,flight:time,above:s.minY-p.y,edge:-out,shelf:shelf ? s.h : 0}
      if (rail) action.lip.rail = rail
      action.wall = null
      v.copy(across).multiplyScalar(side).addScaledVector(normal,away)
      v.y = rise/time+g*time*.5
      return true
    }
    return false
  }

  function cross(dt,g) {
    const lip = action.lip
    const t = Math.min(dt,lip.flight-lip.time)
    // Sweep with the average vertical speed under gravity.
    v.y -= g*t*.5
    const {head,side:hit,support} = body.move(p,v,t,false)
    v.y -= g*t*.5
    lip.time += t
    lip.edge += t*v.dot(normal)
    lip.above = bay.minY-p.y-(lip.fringe || 0)
    if (!head && !hit && !support) {
      if (lip.time < lip.flight-1e-6) return true
      const contact = geo.overlap(bay,p.x,p.z,.36)
      if (contact && contact.nx*normal.x+contact.nz*normal.z > .999 &&
          lip.above >= 1.69 && lip.above <= 1.73) {
        wall = bay
        // On a thin rim both hands stay planted through the pull-up.
        if (lip.shelf) side = 0
        action.wall = normal
        v.copy(across).multiplyScalar(side)
        return true
      }
    }
    kicked = wall
    ceiling = null
    kickNormal.copy(normal)
    return false
  }

  // Ease round the closest end of a fire escape. Check the return and
  // both shoulders first so the whole move stays on the same wall.
  function aroundLanding() {
    for (const s of geo.query(p.x-1,p.z-1,p.x+1,p.z+1,adjacent,p.y+3.7,p.y+4.6)) {
      if (s.tag !== 'landing' || !s.player || !s.grip || s.dynamic || s.slope || s.yaw ||
          s.h !== .14 || (normal.x ? s.w : s.d) !== 1 || (normal.x ? s.d : s.w) !== 3) continue
      const offset = point.subVectors(s,p).dot(across)
      if (Math.abs(offset) >= 2.08 || Math.abs(point.dot(normal)-.22) > .01) continue
      const reach = offset-(offset < 0 ? -1 : 1)*2.18
      const target = point.copy(p).addScaledVector(across,reach)
      const hit = geo.overlap(wall,target.x,target.z,.36)
      if (!hit || hit.nx*normal.x+hit.nz*normal.z < .999) continue
      for (const q of geo.query(p.x-2.8,p.z-2.8,p.x+2.8,p.z+2.8,[],p.y,s.minY)) {
        if (q !== wall && q.player && geo.sweep(q,p,target,.35,s.maxY-p.y-.82)) return null
        if (q.tag === 'trim' && !q.player && q.h > .28 && (normal.x ? q.w : q.d) >= .38 &&
            (geo.overlap(q,p.x,p.z,.56) || geo.sweep(q,p,target,.56,s.minY-p.y))) return null
      }
      for (let y=p.y; y<wall.maxY; y+=1.4) if (!body.clear(target.x,y,target.z)) return null
      fireEscape = s
      const distance = Math.abs(reach)
      return {reach,to:target.dot(across),span:Math.max(Math.sqrt(distance*.17),distance*.37)}
    }
  }

  // Traverse the brick under the lowest landing on a deliberate diagonal.
  // The .82 m braces need headroom, and the stairs fill the space between
  // landings. Once clear, leave a reaching arm outside the same stack.
  function ironwork(dt,gap,along,rise) {
    if (bypass) {
      // Keep reaching sideways only while pressing straight ahead.
      // End the stroke on a full tick. A fractional final step can be
      // shorter than the contact tolerance even when the path is clear.
      if (action.age <= dt) bypass.span = Math.ceil(bypass.span/dt)*dt
      const {reach,span} = bypass
      if (Math.abs(along) > .13) bypass = null
      else if (action.age-dt >= span-1e-6) {
        bypass = null
        side = 0
      } else {
        const past = smoothstep(action.age-dt,0,span)
        side = reach*(smoothstep(action.age,0,span)-past)/dt
        const under = Math.max(0,fireEscape.maxY-2.8-p.y)
        return Math.min(rise,under/dt,Math.max(v.y-36*dt,under/Math.max(dt,span-action.age+dt)))
      }
    }
    if (action.ironwork && Math.abs(along) < .13) side = 0
    if (!fireEscape && (Math.abs(along) < .5 || side*along < .8)) return rise
    for (const s of geo.query(p.x-1,p.z-1,p.x+1,p.z+1,adjacent,p.y-1.2,p.y+3.4)) {
      if (s.tag !== 'landing' || !s.player || !s.grip || s.dynamic || s.slope || s.h > .18) continue
      if (fireEscape && (fireEscape.x !== s.x || fireEscape.z !== s.z)) continue
      const u = Math.abs(s.cos*normal.x-s.sin*normal.z)
      if (u > .001 && u < .999999) continue
      const depth = u > .5 ? s.w : s.d, width = u > .5 ? s.d : s.w
      if (depth > 1.2 || width < 2 || width > 3.5) continue
      const inset = point.subVectors(s,p).dot(normal)+.85-gap.depth-.5*depth
      if (inset < -.01 || inset > .12) continue
      const offset = point.dot(across)
      const room = Math.abs(offset)-.5*width-.58
      const under = s.maxY-2.74-p.y
      if (under >= -.0001 && s.maxY-wall.minY < 5) {
        if (room > 0 && (offset*side <= 0 || room >= Math.abs(side)*.12)) continue
        const clear = Math.max(0,under)
        const speed = Math.min(Math.sqrt(120*clear),clear/dt)
        if (speed < rise) {
          fireEscape = s
          rise = speed
        }
      } else if (fireEscape && room >= -.25 && offset*side > 0) {
        const clear = Math.max(0,room)
        side = Math.sign(side)*Math.min(Math.abs(side),Math.sqrt(90*clear),clear/dt)
      }
    }
    return fireEscape ? Math.min(rise,v.y+60*dt) : rise
  }

  function ascend(dt,intent,g) {
    const height = geo.top(wall,p.x,p.z)
    if (p.y >= height) return false
    // Lean out under projecting coping before the head reaches it.
    // Hands may reach across the cap while the feet still track the wall.
    const gap = geo.overlap(wall,p.x,p.z,.85)
    if (!gap) return false
    const ahead = Math.min(.94,height+.1-p.y)
    let step = 0
    while (step < gap.depth && !body.clear(p.x+normal.x*step,p.y+ahead,p.z+normal.z*step))
      step += .04
    if (step > gap.depth) {
      if (g && !action.lip && spring(dt,intent,g,gap)) return cross(dt,g)
      step = 0
    }
    if (!step && gap.depth < .499) {
      const reach = Math.min(.5-gap.depth,6*dt)
      if (body.clear(p.x-normal.x*reach,p.y,p.z-normal.z*reach) &&
          body.clear(p.x-normal.x*reach,p.y+ahead,p.z-normal.z*reach)) step = -reach
    }
    // On a narrow ladder a few degrees of thumbstick error should keep
    // the same pair of handholds. Deliberate lateral movement still works.
    const ladder = wall.tag === 'bridgewall' && Math.max(wall.w,wall.d) <= 1.25
    // Keep lateral input along the facade until facing the curve
    // squarely. The hands then follow its tangent.
    const axis = wall.tag === 'bay' && !corner ? facade : across
    const along = intent.dot(axis)
    // Hold the corner while facing it. Steer across the contact only
    // on a deliberate turn, about 55 degrees on a full stick.
    const steady = (ladder && Math.abs(along) < .11) || (corner && Math.abs(along) < .82)
    const speed = steady || action.lip?.shelf ? 0 : along*6
    side += (speed-side)*(1-Math.exp(-dt*5))
    let rise = 7.8+(climb-7.8)*Math.exp(-action.age*1.18)
    if (g && !action.lip && wall.tag === 'building' && !wall.slope && gap.depth > .49) {
      if (Math.abs(along) < .2 && normal.dot(intent) < -.94) brace(dt,along,rise)
      rise = ironwork(dt,gap,along,rise)
    }
    v.copy(axis).multiplyScalar(side).addScaledVector(normal,Math.min(4,step/dt))
    v.y = rise
    if (action.lip) {
      action.lip.time += dt
      v.y = Math.min(v.y,62*(action.lip.time-action.lip.flight))
    }
    wind(p,v,dt,false,intent)
    const before = p.y, lateral = fireEscape && p.dot(across)
    // A handrail can project slightly past a bridge post. Use the
    // same clearance-checked lean as a vertical pull on the line.
    const {head,side:touch,ceiling:obstruction} = body.move(p,v,dt,false,null,wall.tag === 'bridge')
    if (action.lip) {
      action.lip.above = wall.minY-p.y-(action.lip.fringe || 0)
      if (action.lip.above < -.2) action.lip = null
    }
    // A grippable bay can carry the hands beyond reach of the flat
    // wall. Transfer only on an actual swept contact moving into both.
    const arc = touch?.s
    if (wall.tag === 'building' && gap.depth < .14 && !action.lip && arc?.tag === 'bay' &&
        arc.grip && arc.roof && arc.r && !arc.dynamic && arc.maxY > p.y+1.69 &&
        touch.nx*normal.x+touch.nz*normal.z > .5 && intent.dot(normal) < -.54 &&
        touch.nx*intent.x+touch.nz*intent.z < -.54) {
      wall = arc
      facade.copy(across)
      corner = false
    }
    const contact = geo.overlap(wall,p.x,p.z,.86)
    // Tucking outside a rail can move the hands around the edge
    // of a narrow bridge post. Match that contact while facing it.
    const turning = wall.tag === 'bridge' && corner && contact &&
      contact.nx*normal.x+contact.nz*normal.z > .94 && contact.nx*intent.x+contact.nz*intent.z < -.54
    if (contact && (wall.tag === 'bay' || turning)) {
      normal.set(contact.nx,0,contact.nz)
      across.set(-normal.z,0,normal.x)
      if (normal.dot(intent) < -.995) corner = true
    }
    if (!contact || contact.nx*normal.x+contact.nz*normal.z < .99) return false
    // Contact with a wedge can cancel the upward step even when the
    // first obstruction is a side face. Release until a fresh approach.
    const crossing = fireEscape && rise <= .1 && contact.depth > .49 &&
      Math.abs(along) > .13 && Math.abs(p.dot(across)-lateral) > 1e-6
    if (!head && (p.y > before+dt*.1 || crossing) && (p.y < geo.top(wall,p.x,p.z) || nextFace())) return true
    kicked = wall
    ceiling = obstruction && !obstruction.dynamic ? obstruction : null
    kickNormal.copy(normal)
    return false
  }

  function launch(heading,power,dt) {
    // Push across from the planted foot. Keep the shoulders below
    // the brace until the other hand has a clear line up the wall.
    if (bypass && action.ironCast) {
      const left = bypass.to-p.dot(across)
      if (Math.abs(left) > .04) {
        const span = Math.ceil(Math.max(.065,Math.abs(left)/(power ? 12 : 10))/dt)*dt
        v.copy(normal).multiplyScalar(2).addScaledVector(across,left/span)
        return {span,rise:fireEscape.maxY-p.y-2.48}
      }
    }
    const along = heading.dot(across)
    const speed = power ? 21 : 16
    const away = Math.max(2,heading.dot(normal)*speed)
    v.copy(normal).multiplyScalar(away).addScaledVector(across,along*speed)
  }

  function rebound(heading) {
    kicked = wall
    ceiling = null
    kickNormal.copy(normal)
    const out = Math.max(0,heading.dot(normal))
    v.copy(normal).multiplyScalar(10+5*out).addScaledVector(across,heading.dot(across)*9+side*.6)
    v.y = 12.4
  }
  return {normal,reset,canvas,covering,shelter,cornerStep,approach,launch,mount,catchWall,canVault,ascend,cross,rebound,vault,short:()=>short,curved:()=>wall?.tag === 'bay'}
}

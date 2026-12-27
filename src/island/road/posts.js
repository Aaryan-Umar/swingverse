// The city's lamp posts and signal posts on the island's streets: where
// today's rules (world/street/lamps.js lampPosts, signalPosts; map.js
// lampOffsets) put them, laid from the island's street plan (../plan.js)
// as instances of the city's own lamp and signal (dress/kit.js). Plain
// arithmetic: runs in the tile worker.
import {lampPosts,signalPosts} from '../../world/street/lamps.js'
import {gullySlots} from '../../world/street/iron.js'
import {layOut} from '../../world/street/concrete.js'
import {walkY,asphalt} from '../../world/street/map.js'
import {inPlaza} from '../dress/plaza.js'
import {PAVEMENT} from '../dress/streets.js'
import {signalPhase} from '../plan.js'
import {sides} from './page.js'

// The city lamp's reach from its post to the lens, at scale 1.
export const ARM = 3.92
// The pavement between the fronts and the kerb (dress/streets.js), and
// how far inside the kerb a post stands.
const INSIDE = .55
// The city's lamp and signal as drawn at scale 1 (lamps.js hook, span).
const HOOK = {reach:3.92,y:8.53}, SPAN = {reach:7.12,y:5.59}
const none = () => null

// A face's own pavement, front to kerb: to its street's drawn kerb
// (road/page.js sides, which can stand wider than the data width where
// the fronts are far), a pavement at most, never negative — a face
// inside the nominal carriageway still gets its lamps at the kerb
// line, not out in the roadway. Measured to the centreline's nearest
// leg, not its chord: on a curved street the chord stands metres from
// the kerb the sheet actually lays, and lamps dealt by it stood in
// the roadway.
export function kerbOf(plan) {
  return e => {
    const s = plan.streets[e.street]
    if (!s?.points) return PAVEMENT
    const p = s.points
    let best = Infinity, cross = 0
    for (let a = 2; a < p.length; a += 2) {
      const ax = p[a-2], az = p[a-1], dx = p[a]-ax, dz = p[a+1]-az, l2 = dx*dx+dz*dz
      const t = l2 ? Math.max(0,Math.min(1,((e.x-ax)*dx+(e.z-az)*dz)/l2)) : 0
      const ex = e.x-ax-dx*t, ez = e.z-az-dz*t, d = ex*ex+ez*ez
      if (d < best) { best = d; cross = (dx*ez-dz*ex)/Math.sqrt(l2 || 1) }
    }
    // Cross > 0 is the right of a->b, its kerb sides[0] (road/page.js).
    const side = sides(s)[cross > 0 ? 0 : 1]
    return Math.max(0,Math.min(PAVEMENT,Math.abs(cross)-side))
  }
}

// Lamp spacing a side, by the street's class (plan.js cls): avenues
// keep the city's close rhythm, local streets a wider one. Staggered
// across the street the combined rhythm is half of these; at the old
// flat 26 m every street read as a colonnade a post every 13 m.
export const LAMP_SPACING = [36,30,34,40]
// No lamp this close to a face's end: the corner belongs to the
// crossing (its signal, its crosswalk), and corner lamps from the two
// faces meeting there stood in pairs a few metres apart.
export const CORNER_CLEAR = 8

// A face with its lamps dealt along it. Lamps stagger across the
// street instead of standing in pairs: one side's row is shifted half
// a spacing, so an avenue reads as a rhythm of single posts, not a
// colonnade of twins. A short face carries one lamp of its own (the
// old fixed pair fell inside the corner clearance and was filtered
// away, leaving short streets dark); a face under 16 m is lit from
// the crossing it ends at.
function litFace(plan,e) {
  const spacing = LAMP_SPACING[plan.streets[e.street]?.cls] ?? 36
  const side = Math.sin(e.yaw)+Math.cos(e.yaw) > 0
  let lamps
  if (e.length < 16) lamps = []
  else if (e.length < 46) lamps = [e.length < 24 ? 0 : (side ? 5 : -5)]
  else {
    const n = Math.max(2,Math.round(e.length/spacing)), step = e.length/n
    const shift = side ? step/2 : 0, lim = e.length/2-CORNER_CLEAR
    lamps = Array.from({length:n},(_,i) => (i-(n-1)/2)*step+shift)
      .map(a => a > lim ? a-e.length : a)
      .filter(a => Math.abs(a) <= lim)
    if (!lamps.length) lamps = [0]
  }
  return {...e,lamps}
}

function byStreet(plan) {
  if (!plan.byStreet) {
    plan.byStreet = new Map()
    for (const e of plan.edges) {
      if (!plan.byStreet.has(e.street)) plan.byStreet.set(e.street,[])
      plan.byStreet.get(e.street).push(e)
    }
  }
  return plan.byStreet
}

// The synthetic faces of one segment: a side no traced block fronts
// gets a face a pavement behind its kerb, so no street goes dark. A
// face a leg of the centreline, not one chord face a segment: a long
// or curved segment's chord stands metres inside its own bend, and
// its lamps and pavement slab were laid in the roadway there (the
// waterfront drives, Battery Place). Leg faces follow the kerb; only
// the segment's own ends are trimmed back from their crossings, a
// leg joint is no corner.
function synthFaces(plan,g) {
  const p = g.points, n = p.length, dx = p[n-2]-p[0], dz = p[n-1]-p[1], l = Math.hypot(dx,dz)
  // Short curved segments (loop drives are 6-19 m chords) still get
  // faces: the old 20 m floor left them with no pavement slab at
  // all. Run length and the slab trim below guard the rest; a face
  // under 16 m carries no lamp of its own (litFace).
  if (l < 8) return []
  const ux = dx/l, uz = dz/l, out = []
  // Side +1 (the right of a->b, its kerb g.sides[0]) lies along (-uz, ux).
  const fronted = [false,false]
  for (const e of byStreet(plan).get(g.i) ?? [])
    fronted[-uz*(e.x-p[0])+ux*(e.z-p[1]) > 0 ? 0 : 1] = true
  // Legs grouped into runs: a run ends at a sharp turn, or once it is
  // long enough to carry its lamps. Short legs dealt alone fell under
  // the lit face's minimum and left their street dark.
  let total = 0
  const legs = []
  for (let a = 2; a < n; a += 2) {
    const len = Math.hypot(p[a]-p[a-2],p[a+1]-p[a-1])
    if (len > 0) legs.push({ax:p[a-2],az:p[a-1],vx:(p[a]-p[a-2])/len,vz:(p[a+1]-p[a-1])/len,len,from:total})
    total += len
  }
  const runs = []
  for (const leg of legs) {
    const run = runs.at(-1), last = run?.at(-1)
    if (!run || run.reduce((sum,q) => sum+q.len,0) >= 30 ||
      last.vx*leg.vx+last.vz*leg.vz < .9) runs.push([leg])
    else run.push(leg)
  }
  for (const k of [0,1]) {
    if (fronted[k]) continue
    const d = g.sides[k]+PAVEMENT, half = Math.max(...g.sides)
    for (const run of runs) {
      const from = run[0].from, runLen = run.reduce((sum,q) => sum+q.len,0)
      const trimA = from === 0 ? half+PAVEMENT/2 : 0
      const trimB = from+runLen >= total-.01 ? half+PAVEMENT/2 : 0
      const length = runLen-trimA-trimB
      if (length < 4) continue
      // The face's middle, on the centreline, and the way it runs there.
      let at = trimA+length/2, leg = run.at(-1)
      for (const q of run) {
        if (at <= q.len) { leg = q; break }
        at -= q.len
      }
      const sx = k ? leg.vz : -leg.vz, sz = k ? -leg.vx : leg.vx
      out.push(litFace(plan,{k:-1,j:-1,
        x:leg.ax+leg.vx*at+sx*d,z:leg.az+leg.vz*at+sz*d,
        yaw:Math.atan2(-sx,-sz),length,face:'',street:g.i,outer:true,borough:true}))
    }
  }
  return out
}

// The plan's block faces in the tile, each with its lamps. segments:
// the tile's own (road/page.js streetPlan).
export function faces(plan,[x0,z0,x1,z1],segments = []) {
  const out = []
  for (const e of plan.edges) if (e.x >= x0 && e.x < x1 && e.z >= z0 && e.z < z1) out.push(litFace(plan,e))
  for (const g of segments) out.push(...synthFaces(plan,g))
  return out
}

// Where a face's lamps stand, as lampFaces deals them (lampPosts).
function lampPositions(pavement,e) {
  const out = Math.max(.15,pavement(e)-INSIDE)
  const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw)
  return e.lamps.map(along => [e.x+along*dz+out*dx,e.z-along*dx+out*dz])
}

// The lamps neighbouring tiles deal along the same kerbs: synthetic
// faces of streets this tile does not own (a duplicate carriageway
// owned a tile away dealt a second row a metre from this tile's),
// and traced faces centred over the boundary. A synthetic lamp of
// this tile gives way to a traced one, and to a synthetic one of a
// lower-numbered street, so the row that stands is the same whichever
// tile is asked. Only streets in the tile's plan are read; a rival
// the plan does not hold still deals its twin, as before.
function rivalLamps(plan,[x0,z0,x1,z1],owned,pavement) {
  const synth = new Map(), traced = []
  const near = ([x,z]) => x >= x0-192 && x < x1+192 && z >= z0-192 && z < z1+192
  plan.streets.forEach((s,h) => {
    if (!s?.points || owned.has(h)) return
    const p = s.points
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity
    for (let k = 0; k < p.length; k += 2) {
      a = Math.min(a,p[k]); b = Math.max(b,p[k]); c = Math.min(c,p[k+1]); d = Math.max(d,p[k+1])
    }
    if (b < x0-224 || a >= x1+224 || d < z0-224 || c >= z1+224) return
    const pos = []
    for (const f of synthFaces(plan,{i:h,points:p,sides:sides(s)}))
      for (const q of lampPositions(pavement,f)) if (near(q)) pos.push(q)
    if (pos.length) synth.set(h,pos)
    for (const e of byStreet(plan).get(h) ?? []) {
      if (e.x >= x0 && e.x < x1 && e.z >= z0 && e.z < z1) continue
      for (const q of lampPositions(pavement,litFace(plan,e))) if (near(q)) traced.push(q)
    }
  })
  return {synth,traced}
}

// Today's lamps on those faces, as instances: the lamp, the pool of light
// under its head, and the post and arm to swing from. bounds and
// segments: the tile's own, for the cross-tile rival check above.
export function lampFaces(plan,edges,y,rnd,out,{clear = () => true,shapes = null,bounds = null,segments = null} = {}) {
  const avenue = e => plan.streets[e.street]?.cls === 1, pavement = kerbOf(plan)
  const kerb = e => Math.max(.15,pavement(e)-INSIDE)
  const rivals = bounds ? rivalLamps(plan,bounds,
    new Set((segments ?? []).map(g => g.i)),pavement) : null
  // lampPosts deals in edge order; keep each post's face beside it.
  const dealt = []
  for (const e of edges) for (let k = 0; k < e.lamps.length; k++) dealt.push(e)
  // One post a corner: faces meeting at a crossing (and a traced face
  // beside a synthetic one) each dealt the corner a lamp, so thousands
  // stood within a few metres of another. First dealt wins; the order
  // is the plan's, so the choice is stable tile to tile.
  const placed = []
  let at = 0
  for (const q of lampPosts(edges,() => rnd,{axis:false,kerb,avenue,zone:none})) {
    const e = dealt[at++]
    if (!clear(q.x,q.z,.5) || inPlaza(q.x,q.z,1)) continue
    if (placed.some(p => (p[0]-q.x)**2+(p[1]-q.z)**2 < 49)) continue
    if (rivals && e?.k === -1) {
      const near = p => (p[0]-q.x)**2+(p[1]-q.z)**2 < 49
      if (rivals.traced.some(near)) continue
      let twin = false
      for (const [h,pos] of rivals.synth) if (h < e.street && pos.some(near)) { twin = true; break }
      if (twin) continue
    }
    placed.push([q.x,q.z])
    // The arm reaches out over the street, along the city model's -x.
    const dx = -Math.cos(q.yaw), dz = Math.sin(q.yaw)
    // The island's lamp is the city's turned to reach out over +x.
    out.lamp.push(q.x,y,q.z,q.yaw+Math.PI,q.reach/HOOK.reach,q.y/HOOK.y,1,q.wear)
    const r = 6.5+q.wear*1.5
    out.pool.push(q.light[0],y+.06,q.light[2],q.wear*6.283,r,1,r,q.regulation ? .2 : .7)
    if (shapes) {
      shapes.push(q.x,y+q.y/2,q.z,.3,q.y,.3,0,.15)
      shapes.push(q.x+dx*q.reach/2,y+q.y-.1,q.z+dz*q.reach/2,.3,.3,q.reach,Math.atan2(dx,dz),0)
    }
  }
}

// Which junctions carry signals at all. Every junction of three ways
// or more used to get a post a way — 98% of them, 15k poles — so a
// minor T or a quiet four-way of local streets wore the same four mast
// arms as an avenue crossing. Signals belong to the major crossings:
// a four-way where an avenue or highway runs through it (or both
// streets are wide), a T only where a substantial street meets an
// avenue, and any five-way. The rest are stop crossings: their sheet
// still paints the crosswalk and stop line, no poles.
export function signalled(node) {
  const ways = node.ways.filter(w => w.segment.oneway !== 2)
  if (ways.length < 3) return false
  if (!node.ways.some(a => node.ways.some(b => Math.abs(a.ux*b.ux+a.uz*b.uz) < .8))) return false
  if (ways.length >= 5) return true
  // A way with no class recorded (a hand-built node) reads by its width.
  const major = ways.some(w => w.segment.cls === 1 || w.segment.cls === 3 ||
    (w.segment.cls === undefined && w.half >= 7))
  const half = Math.max(...ways.map(w => w.half))
  if (ways.length === 4)
    return major || half >= 10 || ways.filter(w => (w.segment.lanes ?? 0) >= 3).length >= 2
  // A T: judged by the street that ends, not the avenue it ends at —
  // a minor street's stop line is enough, a substantial one's is not.
  const minor = ways.filter(w => w.segment.cls !== 1 && w.segment.cls !== 3)
  return major && (!minor.length ||
    minor.some(w => (w.segment.lanes ?? (w.half >= 8 ? 3 : 2)) >= 3 || w.half >= 9.5))
}

// Today's signal heads at the plan's junctions: one post a way, beyond
// the crossing and on the right of the traffic coming in along it, its
// head over those lanes.
export function signalHeads(node) {
  const heads = []
  if (!signalled(node)) return heads
  for (const w of node.ways) {
    // As today's crossings: a head over every way's lanes, one-way or not
    // (a street without traffic has none).
    if (w.segment.oneway === 2) continue
    // The street it crosses: the way most square to it.
    let cross = null, best = 2
    for (const o of node.ways) {
      const dot = Math.abs(o.ux*w.ux+o.uz*w.uz)
      if (o !== w && dot < best) { best = dot; cross = o }
    }
    const sin = Math.sqrt(1-best*best), back = cross.half/Math.max(sin,.5)+1.2, side = w.half+1.2
    const dx = w.ux, dz = w.uz
    // At an acute junction the corner a square crossing deals can lie
    // in the crossing street's roadway: slide the post along its own
    // kerb line until it stands a pavement clear of that street too,
    // then walk it out from the junction until it clears every way,
    // and deal no head where no corner clears (a post in the road is
    // worse than a missing one).
    let x = node.x-dx*back+dz*side, z = node.z-dz*back-dx*side, scale = 1
    const cvu = cross.ux*dz-cross.uz*dx
    if (Math.abs(cvu) > .2) {
      const cur = cross.ux*(z-node.z)-cross.uz*(x-node.x)
      const target = Math.sign(cur || 1)*(cross.half+1.2)
      const a = (target+side*(cross.ux*dx+cross.uz*dz))/cvu
      if (a >= -34 && a <= -1) { x = node.x+dx*a+dz*side; z = node.z+dz*a-dx*side }
    }
    const inside = () => node.ways.some(o => {
      const p = o.segment.points, sd = o.segment.sides
      if (!p || !sd) return false
      let bestD = Infinity, sign = 1
      for (let a = 2; a < p.length; a += 2) {
        const ax = p[a-2], az = p[a-1], vx = p[a]-ax, vz = p[a+1]-az, l2 = vx*vx+vz*vz
        const t = l2 ? Math.max(0,Math.min(1,((x-ax)*vx+(z-az)*vz)/l2)) : 0
        const ex = x-ax-vx*t, ez = z-az-vz*t, d = ex*ex+ez*ez
        if (d < bestD) { bestD = d; sign = vx*ez-vz*ex >= 0 ? 1 : -1 }
      }
      return Math.sqrt(bestD) < sd[sign > 0 ? 0 : 1]-.3
    })
    while (inside() && scale < 2) {
      scale *= 1.12
      x = node.x+(x-node.x)*1.12
      z = node.z+(z-node.z)*1.12
    }
    if (inside()) continue
    heads.push({x,z,dx,dz,
      // The arm stops over the approaching lanes: on a narrow way the
      // full reach hung the head past the centre line.
      reach:Math.max(2.5,Math.min(w.half >= 8 ? 7.12 : 5.38,side-1)),y:5.59,zone:null,row:-1,
      // The island's own signal timing (plan.js signalPhase), the one
      // its queues set off on, not the city's undamped phase baked
      // into the plan file as node.phase.
      offset:signalPhase(node.x,node.z,Math.abs(dz) > Math.abs(dx))})
  }
  return heads
}

export function signalJunctions(nodes,y,rnd,out,{clear = () => true,shapes = null,reference = []} = {}) {
  // Close-spaced junctions (a divided avenue's two carriageways, an
  // offset crossing) dealt two posts to the same corner; one stands.
  // The same pair split by a tile boundary: the neighbouring tile's
  // junction arrives as reference, and the lower-numbered junction's
  // post is the one that stands, whichever tile deals it.
  const placed = []
  const rival = []
  for (const n of reference)
    for (const q of signalPosts([{x:n.x,z:n.z,r:() => .5,heads:signalHeads(n)}]))
      rival.push([q.x,q.z,n.n ?? Infinity])
  for (const n of nodes) {
    const list = [{x:n.x,z:n.z,r:rnd,heads:signalHeads(n)}]
    let headIndex = 0
    for (const q of signalPosts(list)) {
      const index = headIndex++
      if (!clear(q.x,q.z,.4)) continue
      if (placed.some(p => (p[0]-q.x)**2+(p[1]-q.z)**2 < 25)) continue
      if (rival.some(p => p[2] < (n.n ?? Infinity) &&
        (p[0]-q.x)**2+(p[1]-q.z)**2 < 25)) continue
      placed.push([q.x,q.z])
      out.signal.push(q.x,y,q.z,q.yaw,q.reach/SPAN.reach,q.y/SPAN.y,1,q.wear)
      // Street-name blades on two diagonal posts of a junction, as the
      // city signs them, not on all four: four blade pairs a crossing
      // was half the clutter in the avenue view. Counted within the
      // junction, so a dropped head never shifts the pair.
      if (index % 2 === 0) out.nameplate?.push(q.x,y,q.z,q.yaw,1,1,1,0)
      if (shapes) {
        const c = Math.cos(q.yaw), s = Math.sin(q.yaw)
        shapes.push(q.x,y+q.y*.59,q.z,.35,q.y*1.18,.35,0,.17)
        shapes.push(q.x-c*q.reach/2,y+q.y*1.14,q.z+s*q.reach/2,q.reach,.3,.3,q.yaw,0)
      }
    }
  }
}

// The city's cast covers and gullies (world/street/iron.js) on the plan:
// a gully at each end of a face, just past its kerb, as gullySlots() puts
// today's; a cover in each signalled crossing, off its middle as today's
// sit, and one in the roadway a little way along each street from it.
// Instances of the city's castings (dress/kit.js cover, gully).
export function streetMetal(plan,edges,junctions,y,rnd,out,{clear = () => true} = {}) {
  const pavement = kerbOf(plan), placed = []
  for (const g of gullySlots(edges.filter(e => e.length > 12),rnd,e => pavement(e)+.23)) {
    if (!clear(g.x,g.z,.3) || inPlaza(g.x,g.z,.5)) continue
    // The two faces meeting at a corner each dealt it a gully.
    if (placed.some(p => (p[0]-g.x)**2+(p[1]-g.z)**2 < 16)) continue
    placed.push([g.x,g.z])
    out.gully.push(g.x,y,g.z,g.yaw,1,1,1,0)
  }
  const covers = []
  for (const node of junctions) {
    const ways = node.ways.filter(w => w.segment.oneway !== 2)
    if (!signalled(node)) continue
    // Across the crossing's first way and along it, as today's sits at
    // x-3.1, z+1.84 of its avenue's crossing. Twin junctions a few
    // metres apart dealt the same cover twice; one casting stands.
    const w = ways[0]
    const place = (x,z) => {
      if (!clear(x,z,.5) || covers.some(p => (p[0]-x)**2+(p[1]-z)**2 < 9)) return
      covers.push([x,z])
      out.cover.push(x,y,z,rnd()*Math.PI,1,1,1,0)
    }
    place(node.x-w.ux*1.84-w.uz*3.1,node.z-w.uz*1.84+w.ux*3.1)
    for (const v of ways) {
      const side = 2+rnd(), q = along(v.segment.points,v.end,21)
      if (q) place(q[0]-q[3]*side,q[1]+q[2]*side)
    }
  }
}

// The point d metres along a street's centreline from one end (0: its
// first point), with the way on [x, z, ux, uz]; null past its middle.
function along(p,end,d) {
  const n = p.length/2, at = i => end ? [p[2*(n-1-i)],p[2*(n-1-i)+1]] : [p[2*i],p[2*i+1]]
  let total = 0
  for (let i = 1; i < n; i++) total += Math.hypot(p[2*i]-p[2*i-2],p[2*i+1]-p[2*i-1])
  if (d+5 > total/2) return null
  for (let i = 1; i < n; i++) {
    const [ax,az] = at(i-1), [bx,bz] = at(i), l = Math.hypot(bx-ax,bz-az)
    if (d <= l && l > 0) return [ax+(bx-ax)*d/l,az+(bz-az)*d/l,(bx-ax)/l,(bz-az)/l]
    d -= l
  }
  return null
}

// The city's pavement at each face: its shared form, stretched along the
// face and drawn in to the face's own kerb, with the flags and castings
// today's layOut() deals it, in a plain tone (no district's). The faces
// carry their own address (no entrance, forecourt or chalk from today's
// table), seeded by where they stand.
// Instances of the form (dress/kit.js pavement), and the slab underfoot.
export const FORM = 56
// The kerb's height over the roadway, as today's (map.js walkY, asphalt).
export const KERB = walkY-asphalt

// The plan's carriageways as legs in a coarse grid, for asking whether
// a point stands in a roadway. The half width is the drawn kerb
// (road/page.js sides, by side), not the data width: the sheet
// is stretched to the fronts less a pavement where they stand close,
// and a slab trimmed only to the data width still lay over the drawn
// asphalt and its crosswalk at such a junction. Cached on the plan: a
// tile's plan is read once, its faces many.
const legGrids = new WeakMap()
function carriageways(plan) {
  let grid = legGrids.get(plan)
  if (grid) return grid
  grid = new Map()
  const CELL = 64
  for (const s of plan.streets ?? []) {
    // A tile worker's plan holds only its rows; the rest are holes.
    if (!s?.points) continue
    const p = s.points
    // [right, left] of a->b, as sides() reads them; a street with no
    // fronts recorded keeps its data half width both ways.
    const half = s.fronts ? sides(s) : [Math.min(s.width > 4 ? s.width : 10,40)/2].flatMap(v => [v,v])
    for (let a = 2; a < p.length; a += 2) {
      const leg = [p[a-2],p[a-1],p[a],p[a+1],half[0],half[1]]
      const x0 = Math.floor(Math.min(leg[0],leg[2])/CELL)-1, x1 = Math.floor(Math.max(leg[0],leg[2])/CELL)+1
      const z0 = Math.floor(Math.min(leg[1],leg[3])/CELL)-1, z1 = Math.floor(Math.max(leg[1],leg[3])/CELL)+1
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx+','+gz
        if (!grid.has(k)) grid.set(k,[])
        grid.get(k).push(leg)
      }
    }
  }
  legGrids.set(plan,grid)
  return grid
}
// Metres a point stands inside a carriageway, 0 clear of every kerb
// (a hair inside the kerb line is the kerb's own).
export function overCarriageway(plan,x,z) {
  let worst = 0
  for (const [ax,az,bx,bz,right,left] of carriageways(plan).get(Math.floor(x/64)+','+Math.floor(z/64)) ?? []) {
    const dx = bx-ax, dz = bz-az, l2 = dx*dx+dz*dz
    if (!l2) continue
    const t = ((x-ax)*dx+(z-az)*dz)/l2
    if (t < -.01 || t > 1.01) continue
    // Signed across: positive is the right of a->b (kerbOf), its kerb
    // the leg's right half; the drawn kerbs differ by side where the
    // fronts do, and a lot strip on the wide side is not in the road
    // the other side's fronts drew.
    const cross = (dx*(z-az)-dz*(x-ax))/Math.sqrt(l2)
    const half = cross > 0 ? right : left
    if (Math.abs(cross) < half-.3) worst = Math.max(worst,half-Math.abs(cross))
  }
  return worst
}

export function pavements(plan,edges,y,out,{shapes = null} = {}) {
  const pavement = kerbOf(plan)
  for (const e of edges) {
    if (e.length < 4) continue
    const seed = (Math.imul(Math.round(e.x*10),73856093)^Math.imul(Math.round(e.z*10),19349663)^0x51ed27)>>>0
    const {tone,pattern} = layOut({...e,trees:e.trees ?? [],outer:false,address:{seed,area:'park'}},null)
    // No 1 m floor: where the kerb stands at the fronts the pavement
    // is a narrow strip, and forcing it wider laid the slab (and its
    // collision) out over the roadway.
    const depth = Math.max(.4,Math.min(4,pavement(e)))
    // The slab is a rectangle square-cut at the face's ends. At an
    // acute junction (Broadway, Park Row) that rectangle's kerb-side
    // corner projects across the crossing carriageway, by the depth
    // over the tangent of the angle; a synthetic face on the inside
    // of a divided carriageway can lie in the other carriageway
    // whole. Keep only the longest run of the slab that stands clear
    // of every carriageway, and none of it if no run is worth laying.
    const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw), ux = dz, uz = -dx
    const steps = Math.max(2,Math.ceil(e.length)), clear = []
    for (let i = 0; i <= steps; i++) {
      const a = -e.length/2+e.length*i/steps
      clear.push([0,depth/2,depth].every(v =>
        !overCarriageway(plan,e.x+ux*a+dx*v,e.z+uz*a+dz*v)))
    }
    let best = [0,-1], run = 0
    for (let i = 0; i <= steps+1; i++) {
      if (i <= steps && clear[i]) continue
      if (i-run > best[1]-best[0]+1) best = [run,i-1]
      run = i+1
    }
    const a0 = -e.length/2+e.length*best[0]/steps, a1 = -e.length/2+e.length*best[1]/steps
    const length = a1-a0
    if (length < 4) continue
    const cx = e.x+ux*(a0+a1)/2, cz = e.z+uz*(a0+a1)/2
    out.pavement.push(cx,y,cz,e.yaw,length/FORM,1,depth/4,tone[0],pattern[0]*64+pattern[1],pattern[2],pattern[3])
    // The collision slab is the drawn slab, no longer: the old +4 m
    // stood invisible over the junction the trimming had just cleared.
    if (shapes) shapes.push(cx+dx*depth/2,y-.1,cz+dz*depth/2,length,.2,depth,e.yaw,0)
  }
}

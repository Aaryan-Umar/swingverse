// The city's lamp posts and signal posts on the island's streets: where
// today's rules (world/street/lamps.js lampPosts, signalPosts; map.js
// lampOffsets) put them, laid from the island's street plan (../plan.js)
// as instances of the city's own lamp and signal (dress/kit.js). Plain
// arithmetic: runs in the tile worker.
import {lampPosts,signalPosts} from '../../world/street/lamps.js'
import {gullySlots} from '../../world/street/iron.js'
import {layOut} from '../../world/street/concrete.js'
import {lampOffsets,walkY,asphalt} from '../../world/street/map.js'
import {inPlaza} from '../dress/plaza.js'
import {PAVEMENT} from '../dress/streets.js'

// The city lamp's reach from its post to the lens, at scale 1.
export const ARM = 3.92
// The pavement between the fronts and the kerb (dress/streets.js), and
// how far inside the kerb a post stands.
const INSIDE = .55
// The city's lamp and signal as drawn at scale 1 (lamps.js hook, span).
const HOOK = {reach:3.92,y:8.53}, SPAN = {reach:7.12,y:5.59}
const none = () => null

// A face's own pavement, front to kerb: to its street's kerb, a pavement
// at most.
export function kerbOf(plan) {
  return e => {
    const s = plan.streets[e.street]
    if (!s?.points) return PAVEMENT
    const p = s.points, n = p.length, dx = p[n-2]-p[0], dz = p[n-1]-p[1], l = Math.hypot(dx,dz) || 1
    const away = Math.abs((e.x-p[0])*dz-(e.z-p[1])*dx)/l
    return Math.min(PAVEMENT,away-s.width/2)
  }
}

// The plan's block faces in the tile, each with its lamps (today's rule,
// kept off the corners). segments: the tile's own (road/page.js
// streetPlan); a side of one no traced block fronts gets a face of its
// own a pavement behind its kerb, so no street goes dark.
export function faces(plan,[x0,z0,x1,z1],segments = []) {
  const out = []
  // Lamps stagger across the street instead of standing in pairs:
  // one side's row is shifted half a spacing, so an avenue reads as a
  // rhythm of single posts, not a colonnade of twins.
  const lit = e => {
    const lim = e.length/2-5
    const step = e.length/Math.max(1,Math.round(e.length/26))
    const shift = e.length >= 64 && Math.sin(e.yaw)+Math.cos(e.yaw) > 0 ? step/2 : 0
    return {...e,lamps:lampOffsets(e.length,e)
      .map(a => { const b = a+shift; return b > lim ? b-e.length : b })
      .filter(a => Math.abs(a) <= lim)}
  }
  for (const e of plan.edges) if (e.x >= x0 && e.x < x1 && e.z >= z0 && e.z < z1) out.push(lit(e))
  if (!plan.byStreet) {
    plan.byStreet = new Map()
    for (const e of plan.edges) {
      if (!plan.byStreet.has(e.street)) plan.byStreet.set(e.street,[])
      plan.byStreet.get(e.street).push(e)
    }
  }
  for (const g of segments) {
    const p = g.points, n = p.length, dx = p[n-2]-p[0], dz = p[n-1]-p[1], l = Math.hypot(dx,dz)
    if (l < 20) continue
    const ux = dx/l, uz = dz/l, mx = (p[0]+p[n-2])/2, mz = (p[1]+p[n-1])/2
    // Side +1 (the right of a->b, its kerb g.sides[0]) lies along (-uz, ux).
    const fronted = [false,false]
    for (const e of plan.byStreet.get(g.i) ?? []) fronted[-uz*(e.x-p[0])+ux*(e.z-p[1]) > 0 ? 0 : 1] = true
    for (const k of [0,1]) {
      if (fronted[k]) continue
      const sx = k ? uz : -uz, sz = k ? -ux : ux, d = g.sides[k]+PAVEMENT
      const half = Math.max(...g.sides)
      out.push(lit({k:-1,j:-1,x:mx+sx*d,z:mz+sz*d,yaw:Math.atan2(-sx,-sz),length:l-2*half-PAVEMENT,
        face:'',street:g.i,outer:true,borough:true}))
    }
  }
  return out
}

// Today's lamps on those faces, as instances: the lamp, the pool of light
// under its head, and the post and arm to swing from.
export function lampFaces(plan,edges,y,rnd,out,{clear = () => true,shapes = null} = {}) {
  const avenue = e => plan.streets[e.street]?.cls === 1, pavement = kerbOf(plan)
  const kerb = e => Math.max(.5,pavement(e)-INSIDE)
  for (const q of lampPosts(edges,() => rnd,{axis:false,kerb,avenue,zone:none})) {
    if (!clear(q.x,q.z,.5) || inPlaza(q.x,q.z,1)) continue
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

// Today's signal heads at the plan's junctions: one post a way, beyond
// the crossing and on the right of the traffic coming in along it, its
// head over those lanes.
export function signalHeads(node) {
  const heads = []
  const square = node.ways.some(a => node.ways.some(b => Math.abs(a.ux*b.ux+a.uz*b.uz) < .8))
  if (!square || node.ways.length < 3) return heads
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
    heads.push({x:node.x-dx*back+dz*side,z:node.z-dz*back-dx*side,dx,dz,
      reach:w.half >= 8 ? 7.12 : 5.38,y:5.59,zone:null,row:-1,
      offset:node.phase ? node.phase[Math.abs(dz) > Math.abs(dx) ? 1 : 0] : 0})
  }
  return heads
}

export function signalJunctions(nodes,y,rnd,out,{clear = () => true,shapes = null} = {}) {
  const list = nodes.map(n => ({x:n.x,z:n.z,r:rnd,heads:signalHeads(n)}))
  let headIndex = 0
  for (const q of signalPosts(list)) {
    if (!clear(q.x,q.z,.4)) continue
    out.signal.push(q.x,y,q.z,q.yaw,q.reach/SPAN.reach,q.y/SPAN.y,1,q.wear)
    // Street-name blades on two diagonal posts of a junction, as the
    // city signs them, not on all four: four blade pairs a crossing
    // was half the clutter in the avenue view.
    if (headIndex++ % 2 === 0) out.nameplate?.push(q.x,y,q.z,q.yaw,1,1,1,0)
    if (shapes) {
      const c = Math.cos(q.yaw), s = Math.sin(q.yaw)
      shapes.push(q.x,y+q.y*.59,q.z,.35,q.y*1.18,.35,0,.17)
      shapes.push(q.x-c*q.reach/2,y+q.y*1.14,q.z+s*q.reach/2,q.reach,.3,.3,q.yaw,0)
    }
  }
}

// The city's cast covers and gullies (world/street/iron.js) on the plan:
// a gully at each end of a face, just past its kerb, as gullySlots() puts
// today's; a cover in each signalled crossing, off its middle as today's
// sit, and one in the roadway a little way along each street from it.
// Instances of the city's castings (dress/kit.js cover, gully).
export function streetMetal(plan,edges,junctions,y,rnd,out,{clear = () => true} = {}) {
  const pavement = kerbOf(plan)
  for (const g of gullySlots(edges.filter(e => e.length > 12),rnd,e => pavement(e)+.23)) {
    if (!clear(g.x,g.z,.3) || inPlaza(g.x,g.z,.5)) continue
    out.gully.push(g.x,y,g.z,g.yaw,1,1,1,0)
  }
  for (const node of junctions) {
    const ways = node.ways.filter(w => w.segment.oneway !== 2)
    if (ways.length < 3 || !node.ways.some(a => node.ways.some(b => Math.abs(a.ux*b.ux+a.uz*b.uz) < .8))) continue
    // Across the crossing's first way and along it, as today's sits at
    // x-3.1, z+1.84 of its avenue's crossing.
    const w = ways[0]
    const place = (x,z) => { if (clear(x,z,.5)) out.cover.push(x,y,z,rnd()*Math.PI,1,1,1,0) }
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
export function pavements(plan,edges,y,out,{shapes = null} = {}) {
  const pavement = kerbOf(plan)
  for (const e of edges) {
    if (e.length < 4) continue
    const seed = (Math.imul(Math.round(e.x*10),73856093)^Math.imul(Math.round(e.z*10),19349663)^0x51ed27)>>>0
    const {tone,pattern} = layOut({...e,trees:e.trees ?? [],outer:false,address:{seed,area:'park'}},null)
    const depth = Math.max(1,Math.min(4,pavement(e)))
    out.pavement.push(e.x,y,e.z,e.yaw,e.length/FORM,1,depth/4,tone[0],pattern[0]*64+pattern[1],pattern[2],pattern[3])
    if (shapes) {
      const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw)
      shapes.push(e.x+dx*depth/2,y-.1,e.z+dz*depth/2,e.length+4,.2,depth,e.yaw,0)
    }
  }
}

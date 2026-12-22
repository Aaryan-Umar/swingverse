// The island's people: the city's own pavement crowds (world/sidewalk.js),
// walking round the island's blocks (the plan's faces) in place of the
// city's grid. Here only the blocks are laid out for them: their faces in
// order round each, how much pavement each has, how busy each is and who
// walks there; the city's code places, walks and draws them.
import {Sphere} from 'three'
import {sidewalk} from '../../world/sidewalk.js'
import {walkY} from '../../world/street/map.js'
import {PAVEMENT} from '../seams.js'
import {zoneAt} from '../plan.js'

// Metres of a block's round per person, by district (the plan's bands,
// downtown first): the middle of town busiest, as in the city's quarter.
const SPACING = [15,20,19,18,14,22,25,30]
// The theatre blocks round Broadway and Seventh, 42nd to 50th Street.
const theatre = (x,z) => x > 640 && x < 1300 && z > -620 && z < -250
// Who walks where: the city's quarter's casts downtown, midtown, uptown.
const CASTS = [
  [0,1,2,3,5,6,7,9,10,11,13,17,18,21,23,24,25,28,31,31,33],
  [0,1,2,4,5,7,8,9,11,12,13,17,18,23,24,25,28,28,29,30,32,33],
  [0,1,2,4,5,7,8,10,12,13,17,18,21,23,24,25,28,29,29,30,32,33]]
const CELL = 128
// How many people are drawn: close, middle and far figures (the city's
// own are 6, 21 and 40, and 4, 13 and 28 on a phone, kept there).
export const CROWD = {high:[6,24,170],low:[4,13,28]}
// On a phone: the share a busier zone keeps of its extra people (its walks
// too), and of the knots of people standing and the people on seats.
// Knots/seats keep a share even on low: talking groups and sitters are
// the street life that reads at a glance, and they are cheap (static).
export const PHONE = {extra:0,knots:.4,seats:.5}
const phone = (more,low) => low && more > 1 ? 1+(more-1)*PHONE.extra : more
// Every so many of a list, to keep that share of it.
const keep = (i,share) => share >= 1 || Math.floor((i+1)*share) > Math.floor(i*share)

// How far a point is from a polyline.
function away(x,z,p) {
  let best = Infinity
  for (let k = 0; k+3 < p.length; k += 2) {
    const dx = p[k+2]-p[k], dz = p[k+3]-p[k+1], l2 = dx*dx+dz*dz || 1
    const t = Math.max(0,Math.min(1,((x-p[k])*dx+(z-p[k+1])*dz)/l2))
    best = Math.min(best,Math.hypot(p[k]+dx*t-x,p[k+1]+dz*t-z))
  }
  return best
}

// The plan's blocks as the city's pavement code takes them: each a cell
// with its faces (edges) round it, and the blocks near a point.
export function blocks(plan,{low = false} = {}) {
  const cells = new Map(), list = []
  // A block into the cells its outline's box touches.
  const file = (g,x0,z0,x1,z1) => {
    list.push(g)
    for (let i = Math.floor(x0/CELL); i <= Math.floor(x1/CELL); i++)
      for (let j = Math.floor(z0/CELL); j <= Math.floor(z1/CELL); j++) {
        const key = i+','+j
        if (!cells.has(key)) cells.set(key,[])
        cells.get(key).push(g)
      }
  }
  for (const [k,b] of plan.blocks.entries()) {
    const edges = b.faces
    if (edges.length < 3) continue
    let perimeter = 0, cx = 0, cz = 0
    // (A loop, not a function over each: what this returns would hold all
    // such a function reads, the plan with it, for as long as it is kept.)
    for (const [i,e] of edges.entries()) {
      const n = edges[(i+1)%edges.length]
      e.free = true
      e.island = true
      e.turn = Math.atan2(Math.sin(n.yaw-e.yaw),Math.cos(n.yaw-e.yaw))
      const s = plan.streets[e.street]
      e.room = Math.max(.9,Math.min(PAVEMENT,away(e.x,e.z,s.points)-s.width/2))
      perimeter += e.length
      cx += e.x*e.length; cz += e.z*e.length
    }
    cx /= perimeter; cz /= perimeter
    const band = plan.streets[edges[0].street].band
    const first = edges[0]
    first.busy = band === 4 || theatre(cx,cz)
    // A zone's crowd (plan.zones) is its times the district's.
    const more = phone(zoneAt(plan,cx,cz).people,low)
    first.crowd = Math.max(4,Math.min(60*Math.max(1,more),Math.round(perimeter/(SPACING[band] ?? 22)*(theatre(cx,cz) ? 1.5 : 1)*more)))
    first.cast = CASTS[band <= 1 ? 0 : band >= 5 ? 2 : 1]
    const ring = b.outline
    let radius = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (let i = 0; i < ring.length; i += 2) {
      radius = Math.max(radius,Math.hypot(ring[i]-cx,ring[i+1]-cz))
      x0 = Math.min(x0,ring[i]); x1 = Math.max(x1,ring[i]); z0 = Math.min(z0,ring[i+1]); z1 = Math.max(z1,ring[i+1])
    }
    const g = {edges,S:first,props:[],carts:[],benches:[],cafe:[],park:[],platform:[],
      sphere:{center:null,radius:radius+3}}
    g.center = [cx,cz]
    file(g,x0,z0,x1,z1)
  }
  const found = [], seen = new Set()
  return {list,cells,file,near(x,z,reach) {
    found.length = 0
    seen.clear()
    for (let i = Math.floor((x-reach)/CELL); i <= Math.floor((x+reach)/CELL); i++)
      for (let j = Math.floor((z-reach)/CELL); j <= Math.floor((z+reach)/CELL); j++)
        for (const g of cells.get(i+','+j) ?? []) if (!seen.has(g)) { seen.add(g); found.push(g) }
    return found
  }}
}

const ball = g => {
  const sphere = new Sphere()
  sphere.center.set(g.center[0],walkY+.907,g.center[1])
  sphere.radius = g.sphere.radius
  g.sphere = sphere
}

// A walk across a plaza or a lot (a tile's marker: its start, heading,
// length and how many walk it) as a narrow block the crowd walks round:
// out along one side and back along the other, turning at the ends.
export function walkway(x,z,ux,uz,length,count) {
  const h = .3, rx = -uz, rz = ux
  const sx = x-ux*h, sz = z-uz*h, ex = x+ux*(length+h), ez = z+uz*(length+h)
  const corners = [[sx+rx*h,sz+rz*h],[ex+rx*h,ez+rz*h],[ex-rx*h,ez-rz*h],[sx-rx*h,sz-rz*h]]
  const k = 1e6+((Math.round(x*10)*73856093^Math.round(z*10)*19349663)>>>0)%1e6
  const edges = corners.map(([ax,az],j) => {
    const [bx,bz] = corners[(j+1)%4], l = Math.hypot(bx-ax,bz-az), tx = (bx-ax)/l, tz = (bz-az)/l
    return {k,j,x:(ax+bx)/2,z:(az+bz)/2,yaw:Math.atan2(-tz,tx),length:l,face:'S',trees:[],lamps:[],shelter:false,
      cafe:false,works:0,bike:false,station:false,outer:true,borough:true,dist:Infinity,free:true,island:true,
      turn:Math.PI/2,room:3.2}
  })
  edges[0].busy = false
  edges[0].crowd = Math.max(2,count-2)
  edges[0].cast = CASTS[1]
  const g = {edges,S:edges[0],props:[],carts:[],benches:[],cafe:[],park:[],platform:[],
    sphere:{center:null,radius:length/2+4},center:[x+ux*length/2,z+uz*length/2]}
  return g
}

export function islandPeople(ctx,plan) {
  const map = blocks(plan,{low:!!ctx.low})
  for (const g of map.list) ball(g)
  // From here on only the plan's zones are asked for, as walks come with
  // their tiles. Held by themselves, they keep none of the rest of it: its
  // streets and junctions are for the making, and go once that is done.
  const places = {zones:plan.zones}
  // The walks across plazas and lots come with their tiles; each is kept
  // once found, so its people never leave while in view.
  const known = new Set(), near = map.near
  let calls = 0
  map.near = (x,z,reach) => {
    if (calls++ % 15 === 0) for (const m of ctx.scene.children) {
      if (m.isInstancedMesh && m.name.endsWith(' · seats') && !known.has(m.uuid)) {
        // Seats (a stair, steps): one block of sitters, [x, y, z, yaw, seat height] each.
        known.add(m.uuid)
        const a = m.instanceMatrix.array, g = walkway(a[12],a[14],1,0,4,0)
        g.edges[0].crowd = 0
        for (let i = 0; i < m.count; i++) {
          const o = 16*i
          if (ctx.low && !keep(i,PHONE.seats)) continue
          g.benches.push([a[o+12],a[o+13],a[o+14],Math.atan2(a[o+8],a[o]),Math.hypot(a[o+4],a[o+5],a[o+6])])
        }
        if (!g.benches.length) continue
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
        for (const [x,,z] of g.benches) { x0 = Math.min(x0,x); x1 = Math.max(x1,x); z0 = Math.min(z0,z); z1 = Math.max(z1,z) }
        g.center = [(x0+x1)/2,(z0+z1)/2]
        g.sphere.radius = Math.hypot(x1-x0,z1-z0)/2+4
        ball(g)
        map.file(g,x0-1,z0-1,x1+1,z1+1)
        continue
      }
      if (m.isInstancedMesh && m.name.endsWith(' · gather') && !known.has(m.uuid)) {
        // Knots of people standing about: [x, y, z, yaw, count] each, as the
        // city's lines of talkers and waiters.
        known.add(m.uuid)
        const a = m.instanceMatrix.array, g = walkway(a[12],a[14],1,0,4,0)
        g.edges[0].crowd = 0
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
        for (let i = 0; i < m.count; i++) {
          const o = 16*i, x = a[o+12], z = a[o+14]
          if (ctx.low && !keep(i,PHONE.knots)) continue
          g.park.push({role:'line',x,y:a[o+13],z,yaw:Math.atan2(a[o+8],a[o]),count:Math.round(Math.hypot(a[o+4],a[o+5],a[o+6]))})
          x0 = Math.min(x0,x); x1 = Math.max(x1,x); z0 = Math.min(z0,z); z1 = Math.max(z1,z)
        }
        if (!g.park.length) continue
        g.center = [(x0+x1)/2,(z0+z1)/2]
        g.sphere.radius = Math.hypot(x1-x0,z1-z0)/2+6
        ball(g)
        map.file(g,x0-3,z0-3,x1+3,z1+3)
        continue
      }
      if (!m.isInstancedMesh || !m.name.endsWith(' · walk')) continue
      const a = m.instanceMatrix.array
      for (let i = 0; i < m.count; i++) {
        const o = 16*i, key = a[o+12].toFixed(1)+','+a[o+14].toFixed(1)
        if (known.has(key)) continue
        known.add(key)
        const length = Math.hypot(a[o],a[o+2])
        if (length < 4) continue
        const busy = phone(zoneAt(places,a[o+12],a[o+14]).people,ctx.low)/zoneAt(places,a[o+12],a[o+14]).people
        const g = walkway(a[o+12],a[o+14],a[o]/length,a[o+2]/length,length,Math.round(a[o+5]*busy))
        ball(g)
        const ex = a[o+12]+a[o], ez = a[o+14]+a[o+2]
        map.file(g,Math.min(a[o+12],ex)-1,Math.min(a[o+14],ez)-1,Math.max(a[o+12],ex)+1,Math.max(a[o+14],ez)+1)
      }
    }
    return near(x,z,reach)
  }
  ctx.mapBlocks = map
  // The island's busy places hold many more people than the city's
  // blocks: more of them drawn as the far figures (at most 256 in all).
  ctx.crowdTiers = low => low ? CROWD.low : CROWD.high
  sidewalk(ctx)
  return map
}

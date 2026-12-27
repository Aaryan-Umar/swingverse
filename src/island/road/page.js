// The island's roadway, laid as the city lays its own (world/street/
// paving.js): its painted sheet, half a block of it from each crossing
// facing the traffic that comes to it (crossing bars, stop line, edge
// lines, gutters, patches, tyre wear and standing water), the middle of a
// long block in plain lengths of the same sheet, and each crossing's
// square in the sheet's junction pieces. Along the street the sheet is
// laid a metre to a metre; across, it is stretched from kerb to kerb, and
// the part is picked by the lanes the roadway holds.
//
// Only the plan is the island's: where its streets and crossings are
// (streetPlan, a thin reading of the tile's streets shaped as the island's
// street plan will be) and so where each tile goes (roadPlan). The sheet,
// its parts, its corners and its material are the city's. Plain
// arithmetic: runs in the tile workers.
import {TILE} from '../format.js'
import {PAVEMENT} from '../dress/streets.js'
import {random} from '../style.js'
import {atlas,sheetUV,tileCorners} from '../../world/street/paving.js'
import {contains} from '../park/shapes.js'

// The roadway's lanes pick the sheet's part: a one-way street by its
// lanes (one, two, three, four and more), a two-way street the wide part
// at two lanes each way, else the narrow one.
const partOf = g => g.two ? (g.lanes >= 4 ? 'avenue' : 'local') : ['back','back','el','quay','express'][Math.min(4,g.lanes)]
// The plain lengths of each part a long block repeats, clear of the
// arrows and lettering by the crossing (sheet metres down the part).
const PLAIN = {local:[19,32],back:[6,32],avenue:[18.8,32],express:[6,32],el:[6,32],quay:[6,32]}
// The pavement between a kerb and the fronts, for the finish's walls,
// and how far past its own width a kerb may stand (dress/streets.js).
const OPEN = 6
const key = (x,z) => Math.round(x/2.5)+','+Math.round(z/2.5)

// The street plan as the road reads it (../plan.js, the island's plan
// file): for a tile, the segments it owns (those whose middle falls in
// it: points, the roadway either side of the centre line, lanes, two-way)
// and the junctions where their ends meet, each way with its direction
// out of the junction and the half width of its roadway.
//
// Two-way: traffic both ways (the plan's oneway 0); the centre line is
// theirs alone.
export const twoWay = s => s.oneway === 0
// The roadway either side of the centre line (side +1 first, the right of
// a->b): kerb to kerb, a pavement in from the fronts (the island's seam
// kerbs: seams.js kerbs), never narrower than the plan's carriageway.
export function sides(s) {
  const half = s.width/2
  return [s.fronts[1],s.fronts[0]].map(f => f && f-PAVEMENT <= half+OPEN ? Math.max(half,f-PAVEMENT) : half)
}
export const middle = p => { const n = p.length; return [(p[0]+p[n-2])/2,(p[1]+p[n-1])/2] }
export function streetPlan(plan,[x0,z0,x1,z1]) {
  const inside = (x,z) => x >= x0 && x < x1 && z >= z0 && z < z1
  const record = new Map()
  const segment = i => {
    if (!record.has(i)) {
      const s = plan.streets[i], side = sides(s)
      record.set(i,{i,points:s.points,sides:side,lanes:s.lanes[0]+s.lanes[1],two:twoWay(s),oneway:s.oneway,cls:s.cls,a:s.a,b:s.b,own:inside(...middle(s.points))})
    }
    return record.get(i)
  }
  const nodes = new Map()
  const node = n => {
    if (!nodes.has(n)) {
      const j = plan.junctions[n]
      // The yaws are of the approaches into the junction: out is the other way.
      nodes.set(n,{x:j.x,z:j.z,n,phase:j.phase,ways:j.streets.map((i,k) => {
        const g = segment(i)
        return {segment:g,end:g.a === n ? 0 : 1,ux:-Math.sin(j.yaws[k]),uz:-Math.cos(j.yaws[k]),half:Math.max(...g.sides)}
      })})
    }
    return nodes.get(n)
  }
  const own = (plan.byTile?.get(Math.floor(x0/TILE)+','+Math.floor(z0/TILE)) ?? plan.streets.map((s,i) => i))
    .filter(i => inside(...middle(plan.streets[i].points))).map(segment)
  for (const g of own) { node(g.a); node(g.b) }
  // A junction in the tile none of its streets' middles fall in.
  plan.junctions.forEach((j,n) => { if (inside(j.x,j.z)) node(n) })
  const all = [...nodes.values()]
  return {segments:own,junctions:all.filter(n => inside(n.x,n.z)),
    // Junctions just over the boundary at the ends of the tile's own
    // streets: not dressed here, but their signal posts can stand
    // within metres of this tile's (road/posts.js signalJunctions).
    nearby:all.filter(n => !inside(n.x,n.z) &&
      n.x >= x0-40 && n.x < x1+40 && n.z >= z0-40 && n.z < z1+40),
    at:(g,end) => node(end ? g.b : g.a)}
}
// The plan's streets by the tile their middle falls in, for streetPlan.
export function byTile(plan) {
  const map = new Map()
  plan.streets.forEach((s,i) => {
    const [x,z] = middle(s.points), k = Math.floor(x/TILE)+','+Math.floor(z/TILE)
    if (!map.has(k)) map.set(k,[])
    map.get(k).push(i)
  })
  return map
}

// How far back from a junction a way's roadway tile starts: clear of the
// roadway of every street across it (0 where none crosses).
const lengthOf = p => { let n = 0; for (let i = 2; i < p.length; i += 2) n += Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1]); return n }
function clear(node,way) {
  let d = 0
  for (const o of node.ways) {
    if (o.segment === way.segment) continue
    const c = Math.abs(o.ux*way.ux+o.uz*way.uz)
    if (c > .7) continue
    d = Math.max(d,o.half/Math.max(.5,Math.sqrt(1-c*c)))
  }
  return d
}

// The finish's walls at a corner of a tile along a street: the offset
// across the street from its centre line, on the world axis it crosses.
const laneAcross = (ux,uz,off,reach) => Math.abs(uz) >= Math.abs(ux) ?
  [off[0],999,reach,0] : [999,off[1],0,reach]

// The tiles of the plan's own segments, and of its junctions inside
// bounds: {x,z,yaw,key,d,width,from,to,color,lane:[4 corners x 4]}.
export function roadPlan(plan,bounds) {
  const tiles = []
  const tone = r => { const t = .916+r()*.084; return [t,.992*t,.96*t] }
  for (const g of plan.segments) {
    if (!g.own) continue
    // A no-traffic street whose middle lies in a park (E 9 St through
    // Tompkins Square, Jefferson St through Seward Park) is a park path
    // in the centreline data, not a carriageway: no road sheet, and no
    // crosswalk head, across the lawn. Its junction mouths still get
    // their fans below, where the crossing streets run.
    if (g.oneway === 2 && contains(...middle(g.points))) continue
    const p = g.points, n = p.length, legs = []
    let total = 0
    for (let i = 2; i < n; i += 2) {
      const ax = p[i-2], az = p[i-1], dx = p[i]-ax, dz = p[i+1]-az, len = Math.hypot(dx,dz)
      if (len < .01) continue
      legs.push({ax,az,ux:dx/len,uz:dz/len,from:total,len})
      total += len
    }
    if (!legs.length) continue
    const r = random(((Math.round(p[0]*7)*73856093)^(Math.round(p[1]*7)*19349663)^0x51ed27)>>>0)
    const [k0,k1] = g.sides, width = k0+k1, shift = (k0-k1)/2, reach = Math.max(k0,k1)+PAVEMENT
    const part = partOf(g)
    const ends = [[p[0],p[1]],[p[n-2],p[n-1]]].map(([x,z],end) => {
      const node = plan.at(g,end), way = node?.ways.find(w => w.segment === g && w.end === end)
      const d = way ? clear(node,way) : 0
      // The sheet's head paints a crosswalk and stop line: only where a
      // street actually crosses. A sharp bend (two ways) still trims
      // for its junction piece, but paints no crossing across itself,
      // and a highway arm gets no crosswalk across its carriageway.
      return {trim:Math.min(d,total/2),
        crossing:d > 0 && node.ways.length >= 3 && g.cls !== 3}
    })
    const a = ends[0].trim, b = total-ends[1].trim
    const color = tone(r)
    // The length [t0, t1] of the street, the sheet read from `from` down
    // it, facing along the street (dir 1) or back: one tile a leg.
    const lay = (t0,t1,from,dir,lift) => {
      for (const l of legs) {
        const lo = Math.max(t0,l.from), hi = Math.min(t1,l.from+l.len)
        if (hi-lo < .05) continue
        const start = dir > 0 ? lo : hi, at = start-l.from
        const x = l.ax+l.ux*at-l.uz*shift, z = l.az+l.uz*at+l.ux*shift
        const yaw = Math.atan2(l.ux*dir,l.uz*dir)
        const v = from+(dir > 0 ? lo-t0 : t1-hi), d = hi-lo
        const tile = {x,z,yaw,key:part,d,width,from:v,to:v+d,color,lift}
        // Corner offsets from the centre line (the far end first, as tileCorners).
        tile.lane = tileCorners(tile,0).map(([cx,,cz]) => {
          const o = (cx-l.ax)*-l.uz+(cz-l.az)*l.ux
          return laneAcross(l.ux,l.uz,[-l.uz*o,l.ux*o],reach)
        })
        tiles.push(tile)
      }
    }
    // A short street between two wide crossings (a divided avenue's
    // carriageway link) is trimmed away at both ends, and the two
    // junction fans do not always meet over its bend: lay its plain
    // sheet whole, a hair under the fans, so no wedge of bare land
    // opens in the middle of the road.
    if (b-a < .5) {
      const [p0] = PLAIN[part]
      lay(0,total,p0,1,LIFT-.008)
      continue
    }
    // Half a block of the sheet from each crossing (32 m at most), the
    // rest in its plain lengths.
    const head = Math.min(32,(b-a)/2)
    let from = a, to = b
    if (ends[0].crossing) { lay(a,a+head,0,1); from = a+head }
    if (ends[1].crossing) { lay(b-head,b,0,-1); to = b-head }
    // Miter wedges at interior bends: each leg's sheet tile is cut
    // square at the polyline vertex, leaving a wedge of bare land on
    // the outside of every bend (the segmented-slab look on curved
    // loop drives). Fill the outer wedge with a plain-asphalt
    // triangle a hair under the sheet, so overlaps never z-fight.
    for (let i = 0; i+1 < legs.length; i++) {
      const l1 = legs[i], l2 = legs[i+1], at = l2.from
      if (at < a+.3 || at > b-.3) continue
      const cross = l1.ux*l2.uz-l1.uz*l2.ux
      const dot = l1.ux*l2.ux+l1.uz*l2.uz
      if (Math.abs(cross) < .06 || dot < .2) continue
      const side = cross > 0 ? -1 : 1, w = width/2
      const n1 = [-l1.uz*side,l1.ux*side], n2 = [-l2.uz*side,l2.ux*side]
      const vx = l2.ax, vz = l2.az
      const c1 = [vx-l1.uz*shift+n1[0]*w,vz+l1.ux*shift+n1[1]*w]
      const c2 = [vx-l2.uz*shift+n2[0]*w,vz+l2.ux*shift+n2[1]*w]
      // Intersection of the two outer kerb lines.
      const den = l1.ux*l2.uz-l1.uz*l2.ux
      const t = ((c2[0]-c1[0])*l2.uz-(c2[1]-c1[1])*l2.ux)/den
      if (!(t > 0 && t < w*2.5)) continue
      const tip = [c1[0]+l1.ux*t,c1[1]+l1.uz*t]
      const [pu,pv,pw,ph] = atlas[part], m = .045
      const uvAt = f => [(pu+m+f*(pw-2*m))/64,1-(pv+m+.5*(ph-2*m))/64]
      const laneAt = ([x,z]) => [x-vx,z-vz,reach,reach]
      tiles.push({poly:[c1,tip,c2,c1],
        uv:[uvAt(.1),uvAt(.5),uvAt(.9),uvAt(.1)],
        lane:[laneAt(c1),laneAt(tip),laneAt(c2),laneAt(c1)],
        key:part,color,lift:LIFT-.004})
    }
    const [p0,p1] = PLAIN[part], span = p1-p0
    while (to-from > .3) {
      const l = Math.min(to-from,span*(.55+.45*r()))
      const v = p0+r()*(span-l)
      if (r() < .5) lay(from,from+l,v,1)
      else lay(from,from+l,v,-1)
      from += l
    }
  }
  // Each junction's piece of the sheet: the ground between its streets'
  // heads (each cut square to its street, as far back as it is clear of
  // the others), the sheet's junction part laid along its first way.
  const [x0,z0,x1,z1] = bounds
  for (const node of plan.junctions) {
    if (node.x < x0 || node.x >= x1 || node.z < z0 || node.z >= z1) continue
    // A street that ends: a flattened half-disc apron past its last
    // point, kerb to kerb, instead of the sheet stopping square in
    // whatever ground lies beyond. Highways end at ramps, not aprons.
    if (node.ways.length === 1) {
      const w = node.ways[0]
      if (w.segment.cls === 3) continue
      const [k0,k1] = w.segment.sides, [left,right] = w.end ? [k1,k0] : [k0,k1]
      const r = (left+right)/2, mid = (right-left)/2
      const r2 = random(((Math.round(node.x*7)*83492791)^(Math.round(node.z*7)*2654435761))>>>0)
      const part = 'small', color = tone(r2), [pu,pv,pw,ph] = atlas[part], m = .045
      const uv = (al,ac) => [(pu+m+(ac+r)/(2*r)*(pw-2*m))/64,1-(pv+m+(al+r)/(2*r)*(ph-2*m))/64]
      const centre = [node.x+w.uz*mid,node.z-w.ux*mid]
      const lane = ([x,z]) => [x-node.x,z-node.z,r+PAVEMENT,r+PAVEMENT]
      let prev = null
      for (let k = 0; k <= 6; k++) {
        const th = Math.PI*k/6, ac = mid+r*Math.cos(th), al = -.72*r*Math.sin(th)
        const p = [node.x+w.ux*al+w.uz*ac,node.z+w.uz*al-w.ux*ac]
        if (prev) tiles.push({poly:[centre,prev.p,p,centre],
          uv:[uv(0,mid),uv(prev.al,prev.ac),uv(al,ac),uv(0,mid)],
          lane:[lane(centre),lane(prev.p),lane(p),lane(centre)],key:part,color,apron:true})
        prev = {p,al,ac}
      }
      continue
    }
    if (node.ways.length < 2) continue
    const corners = [], heads = []
    // One short way must not kill the whole junction piece: its head
    // is clamped to half a metre, and only a junction no way needs
    // clearing at (a straight-through bend) is skipped, where the
    // segment tiles already meet.
    const trims = node.ways.map(w =>
      Math.min(clear(node,w),lengthOf(w.segment.points)/2))
    if (Math.max(...trims) < .5) {
      // A straight-through bend (degree 2, nothing to clear): the two
      // square-cut sheet heads leave an outer wedge of bare land.
      // Fill it with a plain triangle under the sheet, as lay() does
      // at interior polyline bends.
      if (node.ways.length === 2) {
        const [w1,w2] = node.ways
        const l1 = {ux:-w1.ux,uz:-w1.uz}, l2 = {ux:w2.ux,uz:w2.uz}
        const cross = l1.ux*l2.uz-l1.uz*l2.ux
        const dot = l1.ux*l2.ux+l1.uz*l2.uz
        if (Math.abs(cross) >= .06 && dot > .2) {
          const side = cross > 0 ? -1 : 1
          const half = w => (w.segment.sides[0]+w.segment.sides[1])/2
          const n1 = [-l1.uz*side,l1.ux*side], n2 = [-l2.uz*side,l2.ux*side]
          const c1 = [node.x+n1[0]*half(w1),node.z+n1[1]*half(w1)]
          const c2 = [node.x+n2[0]*half(w2),node.z+n2[1]*half(w2)]
          const den = l1.ux*l2.uz-l1.uz*l2.ux
          const t = ((c2[0]-c1[0])*l2.uz-(c2[1]-c1[1])*l2.ux)/den
          const w = Math.max(half(w1),half(w2))
          if (t > 0 && t < w*2.5) {
            const tip = [c1[0]+l1.ux*t,c1[1]+l1.uz*t]
            const part = partOf(w1.segment)
            const [pu,pv,pw,ph] = atlas[part], m = .045
            const uvAt = f => [(pu+m+f*(pw-2*m))/64,1-(pv+m+.5*(ph-2*m))/64]
            const laneAt = ([x,z]) => [x-node.x,z-node.z,w+PAVEMENT,w+PAVEMENT]
            const r = random(((Math.round(node.x*7)*83492791)^(Math.round(node.z*7)*2654435761))>>>0)
            tiles.push({poly:[c1,tip,c2,c1],
              uv:[uvAt(.1),uvAt(.5),uvAt(.9),uvAt(.1)],
              lane:[laneAt(c1),laneAt(tip),laneAt(c2),laneAt(c1)],
              key:part,color:tone(r),lift:LIFT-.004})
          }
        }
      }
      continue
    }
    for (const [wi,w] of node.ways.entries()) {
      const trim = Math.max(.5,trims[wi])
      // The roadway either side of the centre line, looking out along w
      // (across: to its right).
      const [k0,k1] = w.segment.sides, [left,right] = w.end ? [k1,k0] : [k0,k1]
      heads.push({w,trim,left,right})
      for (const m of [-left,right]) corners.push([node.x+w.ux*trim+w.uz*m,node.z+w.uz*trim-w.ux*m])
      // The head's centre too: without it the fan's edge between a
      // head corner and a near kerb corner cuts across the way's
      // centre line short of its head, leaving a wedge of no road
      // at acute junctions.
      corners.push([node.x+w.ux*trim,node.z+w.uz*trim])
    }
    if (heads.length < 2) continue
    // Where the kerbs of each two streets meet, short of their heads: the
    // corner of roadway between them.
    for (const a of heads) for (const b of heads) {
      if (a === b) continue
      const s = b.w.ux*a.w.uz-b.w.uz*a.w.ux, den = a.w.ux*b.w.uz-a.w.uz*b.w.ux
      if (s <= 0 || Math.abs(den) < .05) continue
      // a's kerb on b's side, b's kerb on a's side.
      const ma = a.right, mb = -b.left
      const px = node.x+a.w.uz*ma, pz = node.z-a.w.ux*ma, qx = node.x+b.w.uz*mb, qz = node.z-b.w.ux*mb
      const t = ((qx-px)*b.w.uz-(qz-pz)*b.w.ux)/den, u = ((qx-px)*a.w.uz-(qz-pz)*a.w.ux)/den
      const cx = px+a.w.ux*t, cz = pz+a.w.uz*t
      if (t > 0 && t < a.trim+.01 && u > 0 && u < b.trim+.01 && !corners.some(c => Math.hypot(c[0]-cx,c[1]-cz) < .05)) corners.push([cx,cz])
    }
    corners.sort((p,q) => Math.atan2(p[1]-node.z,p[0]-node.x)-Math.atan2(q[1]-node.z,q[0]-node.x))
    const r = random(((Math.round(node.x*7)*83492791)^(Math.round(node.z*7)*2654435761))>>>0)
    const part = r() < .6 ? 'broad' : 'small', flip = r() < .5 ? -1 : 1
    const ux = node.ways[0].ux*flip, uz = node.ways[0].uz*flip, color = tone(r)
    // Where each corner falls on the part: along the first way and across.
    const at = corners.map(([x,z]) => [(x-node.x)*ux+(z-node.z)*uz,(x-node.x)*uz-(z-node.z)*ux])
    const A = Math.max(...at.map(p => Math.abs(p[0]))), B = Math.max(...at.map(p => Math.abs(p[1])))
    const [pu,pv,pw,ph] = atlas[part], m = .045
    const uv = ([al,ac]) => [(pu+m+(ac+B)/(2*B)*(pw-2*m))/64,1-(pv+m+(al+A)/(2*A)*(ph-2*m))/64]
    const rx = Math.abs(uz)*B+Math.abs(ux)*A+PAVEMENT, rz = Math.abs(ux)*B+Math.abs(uz)*A+PAVEMENT
    const lane = ([x,z]) => [x-node.x,z-node.z,rx,rz], centre = [node.x,node.z], c = [0,0]
    // A fan of triangles from the node (each a quad with its last corner
    // on its first).
    for (let k = 0; k < corners.length; k++) {
      const p = corners[k], q = corners[(k+1)%corners.length]
      tiles.push({poly:[centre,p,q,centre],uv:[uv(c),uv(at[k]),uv(at[(k+1)%corners.length]),uv(c)],
        lane:[lane(centre),lane(p),lane(q),lane(centre)],key:part,color})
    }
  }
  return tiles
}

// Lay the tiles into a layer (build.js Layer with a 'lane' of 4) at the
// street y, a little above the land so the two never fight. The sheet
// also stands above every unclipped ground polygon: the parks' lawns
// (LAWN_LIFT, park/ground.js and build.js buildBase) and the pavement
// band round each building (build.js), whose outlines in the data run
// across carriageways and junction corners — 73 of the 216 named parks
// overlap a drawn carriageway, the High Line's polygon over 10 Ave among
// them. At the old heights (lawn .06 over sheet .015) that grass
// covered the junction and its crosswalks; now the asphalt and its
// markings win wherever a carriageway is drawn, and the grass shows
// only where no road is. Raised paving that is trimmed clear of
// carriageways (the pavement slabs, the lot strips, the median) stays
// above the sheet, as a kerb should.
export const LIFT = .02
export const LAWN_LIFT = .008
export function layRoad(layer,tiles,y) {
  const up = [0,1,0]
  for (const t of tiles) {
    if (t.poly) {
      // Wound to face up: the layer draws a, c, b.
      let [a,b,c,d] = t.poly.map(([x,z]) => [x,y+(t.lift ?? LIFT),z]), uv = t.uv, lane = t.lane
      if ((c[2]-a[2])*(b[0]-a[0])-(c[0]-a[0])*(b[2]-a[2]) < 0) { [a,b,c,d] = [d,c,b,a]; uv = [...uv].reverse(); lane = [...lane].reverse() }
      const base = layer.n
      layer.quad(a,b,c,d,up,{color:t.color,kind:'asphalt'},undefined,uv.flat())
      for (let k = 0; k < 4; k++) layer.more.lane.set(lane[k],4*(base+k))
      continue
    }
    const [a,b,c,d] = tileCorners(t,y+(t.lift ?? LIFT)), uv = t.from === undefined ? sheetUV(t.key) : sheetUV(t.key,t.from,t.to)
    // The layer winds a quad as a, c, b and a, d, c: given in the order
    // that faces it up.
    const style = {color:t.color,kind:'asphalt'}
    const base = layer.n
    layer.quad(d,c,b,a,up,style,undefined,[uv[3][0],uv[3][1],uv[2][0],uv[2][1],uv[1][0],uv[1][1],uv[0][0],uv[0][1]])
    for (let k = 0; k < 4; k++) layer.more.lane.set(t.lane[3-k],4*(base+k))
  }
}

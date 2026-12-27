#!/usr/bin/env node
// The island's street and block plan, built ahead of time from the street
// centreline, the tiles and the shore data, and loaded whole on the page
// (as index.json is), so the traffic, the pavements' people and the street
// kit can run past tile edges. Run it again whenever the tiles or the
// centreline change (a test checks).
//
//   node tools/island/plan.mjs [--check]
//
// Reads data/island/centreline.json (tools/island/centreline.mjs: the
// street lines whole, with the way traffic may drive on each) and the
// tiles (the fronts measured along each line). Writes data/island/plan.json.
// Read it with src/island/plan.js (readPlan(json) on any thread,
// loadPlan(url) on the page). Each table is a list of rows; `fields` names
// the columns. Metres in the island frame (x up the avenues, z toward the
// East River), angles in radians, rounded to centimetres. A yaw is
// atan2(dx, dz) of the direction it names, as the city's own street
// records use it.
//
//   streets   one block of street between two junctions: junction a and
//             b, carriageway width, class (0 street, 1 avenue, 2 off the
//             grid, 3 highway), lanes a->b and b->a (by the width: a
//             parked car at each kerb, then 3.2 m a lane, a highway's
//             3.5 m a lane with no kerbside parking, no more than the
//             centreline counts), one-way (the centreline's
//             own direction: 1 a->b only, -1 b->a only, 0 both ways, 2 no
//             traffic), yaw a->b, the distances from its middle to the
//             building fronts on its left and right (0 where none stand),
//             its points, its district, its name and the data's lanes.
//   junctions where blocks meet: x, z, the signal phase for approaches
//             along x and along z (the city's phase()), the streets
//             meeting there, the yaw of each approach into it, and its
//             outline (the corners where the kerbs meet).
//   blocks    the land between streets: its outline at the building line
//             and its faces as the city's pavement edges read them
//             (x, z at the face's middle, yaw pointing out to the street,
//             length, N/E/S/W by that yaw, the street it fronts).
//   shore     the island's shore as straight runs [x0, z0, x1, z1].
//   piers     [x, z, length, width, yaw, built] as water/piers-data.js.
//   parks     [name, x0, z0, x1, z1] boxes of the parks the island draws.
//   zones     [name, ring, cars, taxis, parked, people, phone]: places busier (or
//             quieter) than the district round them, from data/island/
//             zones.json when it is there (the same rows; none else).
//             ring: the outline, flat x, z pairs (the first zone that
//             holds a point is its zone). cars: the moving cars, times the
//             city's (stretches cut shorter for more queues, each closed up
//             bumper to bumper within the 29.5 m a queue waits in); taxis:
//             the share of cabs among them and the parked cars, 0 to 1
//             (-1 keeps the district's); parked: the kerbs' fill, times
//             (every space taken at about 1.43, at 2.5 on
//             Midtown's avenues); people: the pavement crowd round each block, times;
//             phone: the share of the extra moving cars a phone keeps
//             (optional, 1 = all of them). 1 keeps the city's. Outside every zone the parked cars and
//             the crowds stay as they are; the moving cars keep their
//             number, though a zone's longer queues may redraw them.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {decodeTile} from '../../src/island/format.js'
import {bandAt} from '../../src/island/dress/common.js'
import {STREET,HIGHWAY,PAVEMENT} from '../../src/island/dress/streets.js'
import {contains,parks} from '../../src/island/park/shapes.js'
import {crossesPlaza} from '../../src/island/dress/plaza.js'
import {SHORE} from '../../src/island/water/shore-data.js'
import {PIERS} from '../../src/island/water/piers-data.js'
import {phase} from '../../src/world/street/fleet.js'

export const PLAN_VERSION = 3
const root = fileURLToPath(new URL('../../data/island/',import.meta.url))
const round = v => Math.round(v*100)/100

// Lanes each way for a carriageway of a width: room for a parked car at
// each kerb, then a lane each 3.2 m, one to three.
export const lanesFor = width => Math.max(1,Math.min(3,Math.floor((width/2-2.4)/3.2+.35)))

// Lanes of a one-way carriageway: a parked car at each kerb, one to four.
export const lanesOneWay = width => Math.max(1,Math.min(4,Math.floor((width-4.8)/3.2+.35)))

// Lanes of a highway's carriageway: 3.5 m a lane, one to four.
export const lanesHighway = width => Math.max(1,Math.min(4,Math.round(width/3.5)))

// Lanes each way [with the line, against it] that a carriageway of this
// width moves, no more than the centreline counts in all (its count takes
// in the parking lanes).
export function lanesOf(way,total,width,highway = false) {
  if (way === 2) return [0,0]
  if (highway) {
    const n = Math.max(1,Math.min(lanesHighway(way === 0 ? width/2 : width),total ? (way === 0 ? Math.floor(total/2) : total) : 4))
    return way === 1 ? [n,0] : way === -1 ? [0,n] : [n,n]
  }
  const cap = n => total ? Math.max(1,Math.min(n,way === 0 ? Math.floor(total/2) : total)) : n
  if (way === 1 || way === -1) {
    const n = cap(lanesOneWay(width))
    return way === 1 ? [n,0] : [0,n]
  }
  const n = cap(lanesFor(width))
  return [n,n]
}

// The street and highway lines whole (centreline.json, made by
// tools/island/centreline.mjs), each given the fronts the tiles measured
// along it: the tiles carry the same lines, cut to each tile's reach, so a
// piece of one lies along it. Lines no tile carries (off the land, or not
// a street the island draws) are left out. The streets come first, then
// the highways.
function lines(dir,index) {
  const rows = JSON.parse(readFileSync(dir+'centreline.json','utf8')).rows.map(([name,way,lanes,width,points,kind = STREET]) =>
    ({name,way,lanes,width,points:points.map(v => v/10),kind,pieces:0,faces:null}))
  const cells = new Map(), key = (i,j) => i+','+j
  for (const l of rows) {
    const p = l.points, seen = new Set()
    for (let k = 0; k+3 < p.length; k += 2) {
      const n = Math.ceil(Math.hypot(p[k+2]-p[k],p[k+3]-p[k+1])/10)
      for (let q = 0; q <= n; q++) {
        const c = key(Math.floor((p[k]+(p[k+2]-p[k])*q/n)/20),Math.floor((p[k+1]+(p[k+3]-p[k+1])*q/n)/20))
        if (seen.has(c)) continue
        seen.add(c)
        if (!cells.has(c)) cells.set(c,[])
        cells.get(c).push(l)
      }
    }
  }
  // The line a piece lies on: nearest to the piece's middle, along it.
  const near = (x,z,ux,uz,kind) => {
    let best = null
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++)
      for (const l of cells.get(key(Math.floor(x/20)+di,Math.floor(z/20)+dj)) ?? []) {
        if (l.kind !== kind) continue
        const p = l.points
        for (let k = 0; k+3 < p.length; k += 2) {
          const lx = p[k+2]-p[k], lz = p[k+3]-p[k+1], ll = Math.hypot(lx,lz) || 1
          const dot = (ux*lx+uz*lz)/ll
          if (Math.abs(dot) < .9) continue
          const t = Math.max(0,Math.min(1,((x-p[k])*lx+(z-p[k+1])*lz)/(ll*ll)))
          const d = Math.hypot(p[k]+lx*t-x,p[k+1]+lz*t-z)
          if (d < 1.5 && (!best || d < best[0])) best = [d,l,dot > 0]
        }
      }
    return best
  }
  const tiles = [...index.tiles].sort((p,q) => p[0]-q[0] || p[1]-q[1])
  for (const e of tiles) {
    const t = decodeTile(Uint8Array.from(gunzipSync(readFileSync(dir+e[2]))).buffer)
    for (const s of t.streets ?? []) {
      if (s.own === false || (s.kind !== STREET && s.kind !== HIGHWAY)) continue
      const p = s.points, n = p.length
      // The piece's longest step, to find its line by.
      let best = 0, k0 = 0
      for (let k = 0; k+3 < n; k += 2) {
        const l = Math.hypot(p[k+2]-p[k],p[k+3]-p[k+1])
        if (l > best) { best = l; k0 = k }
      }
      if (best < .5) continue
      const found = near((p[k0]+p[k0+2])/2,(p[k0+1]+p[k0+3])/2,(p[k0+2]-p[k0])/best,(p[k0+3]-p[k0+1])/best,s.kind)
      if (!found) continue
      const [,l,along] = found
      l.pieces++
      // The piece's fronts, left and right of the line's own way.
      const faces = s.faces ?? [0,0]
      l.faces ??= along ? faces : [faces[1],faces[0]]
    }
  }
  const kept = rows.filter(l => l.pieces && l.kind === STREET).concat(rows.filter(l => l.pieces && l.kind === HIGHWAY))
  lines.found = {lines:rows.length,kept:kept.length,highways:kept.filter(l => l.kind === HIGHWAY).length}
  return kept
}

export function plan(dir = root) {
  const index = JSON.parse(readFileSync(dir+'index.json','utf8'))
  const nodes = [], at = new Map(), streets = []
  const node = (x,z) => {
    const kx = Math.round(x), kz = Math.round(z)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const n = at.get((kx+dx)+','+(kz+dz))
      if (n !== undefined && Math.hypot(nodes[n][0]-x,nodes[n][1]-z) < .75) return n
    }
    nodes.push([x,z])
    at.set(kx+','+kz,nodes.length-1)
    return nodes.length-1
  }
  for (const l of lines(dir,index)) {
    const p = l.points, n = p.length, m = (n >> 2) << 1
    // The drives through the parks are the parks' (the highways through
    // them are the highways'); the bowtie is a plaza.
    const highway = l.kind === HIGHWAY
    if (!highway && contains(p[m],p[m+1])) continue
    const x0 = p[0], z0 = p[1], x1 = p[n-2], z1 = p[n-1]
    if (Math.hypot(x1-x0,z1-z0) < 1 || crossesPlaza(x0,z0,x1,z1)) continue
    const a = node(x0,z0), b = node(x1,z1)
    if (a === b) continue
    const [left,right] = l.faces
    // The carriageway: the data's width, else kerb to kerb where fronts stand.
    const kerbs = left && right ? left+right-2*PAVEMENT : 0
    const road = l.width > 4 ? Math.min(l.width,40) : kerbs > 6 ? Math.min(kerbs,30) : 10
    const dx = x1-x0, dz = z1-z0
    const cls = highway ? 3 : Math.abs(dx) > 2.2*Math.abs(dz) ? 1 : Math.abs(dz) > 2.2*Math.abs(dx) ? 0 : 2
    const way = l.way, [ab,ba] = lanesOf(way,l.lanes,road,highway)
    streets.push([a,b,round(road),cls,ab,ba,way,round(Math.atan2(dx,dz)),round(left),round(right),
      p.map(round),bandAt(index.bands,(x0+x1)/2),l.name,l.lanes])
  }
  bridge(nodes,streets)
  joinEnds(nodes,streets)
  pruneStubs(nodes,streets)
  return {version:PLAN_VERSION,
    note:'Built by tools/island/plan.mjs from the tiles; read with src/island/plan.js. x up the avenues, z toward the East River, metres.',
    streets:{fields:['a','b','width','class','lanesAB','lanesBA','oneway','yaw','frontLeft','frontRight','points','band','name','dataLanes'],rows:streets},
    junctions:{fields:['x','z','phaseX','phaseZ','streets','yaws','outline'],rows:junctions(nodes,streets)},
    blocks:{fields:['outline','faces'],faceFields:['x','z','yaw','length','face','street'],rows:blocks(nodes,streets)},
    shore:{fields:['x0','z0','x1','z1'],rows:shore()},
    piers:{fields:['x','z','length','width','yaw','built'],rows:PIERS.map(p => [p[0],p[1],p[2],p[3],round(p[4]/100),p[5]])},
    parks:{fields:['name','x0','z0','x1','z1'],rows:parks().list.map(p => [p.name,...p.box.map(round)])},
    zones:{fields:['name','ring','cars','taxis','parked','people','phone'],rows:zones(dir)}}
}

// The highways' lines stop short where a piece is left out (a deck over
// the water, a ramp's split): each dead end a highway's traffic runs into
// (or out of) is joined to the nearest junction ahead (or behind) within
// GAP, in the way it was going (or any way, within SNAP), by a short
// piece of the same highway;
// where none lies ahead, to the other carriageway within TURN.
const GAP = 60, TURN = 250, SNAP = 15
function bridge(nodes,streets) {
  const degree = new Int32Array(nodes.length)
  for (const s of streets) { degree[s[0]]++; degree[s[1]]++ }
  const ends = []
  streets.forEach((s,i) => {
    if (s[3] !== 3 || s[6] === 2) return
    const p = s[10], n = p.length
    for (const [node,at,away] of [[s[0],[p[0],p[1]],[p[2],p[3]]],[s[1],[p[n-2],p[n-1]],[p[n-4],p[n-3]]]]) {
      if (degree[node] !== 1) continue
      // Its traffic heads out of the line here (into the gap) or in from it.
      const ux = at[0]-away[0], uz = at[1]-away[1], l = Math.hypot(ux,uz) || 1
      const end = node === s[1], into = s[6] === 0 || (s[6] === 1) === end, from = s[6] === 0 || (s[6] === 1) !== end
      ends.push({i,node,x:at[0],z:at[1],ux:ux/l,uz:uz/l,into,from})
    }
  })
  const done = new Set()
  for (const e of ends) {
    let best = null
    nodes.forEach(([x,z],n) => {
      if (n === e.node || !degree[n]) return
      const dx = x-e.x, dz = z-e.z, d = Math.hypot(dx,dz)
      if (d < .75 || d > GAP || (dx*e.ux+dz*e.uz)/d < (d < SNAP ? -.2 : .85)) return
      if (!best || d < best.d) best = {n,d}
    })
    if (!best || done.has(Math.min(e.node,best.n)+','+Math.max(e.node,best.n))) continue
    done.add(Math.min(e.node,best.n)+','+Math.max(e.node,best.n))
    const s = streets[e.i], [x,z] = nodes[best.n]
    // One way on from the dead end (or in to it), as the line runs.
    const way = e.into && e.from ? 0 : e.into ? 1 : -1
    const lanes = Math.max(s[4],s[5])
    streets.push([e.node,best.n,s[2],3,way === -1 ? 0 : lanes,way === 1 ? 0 : lanes,way,round(Math.atan2(x-e.x,z-e.z)),0,0,
      [e.x,e.z,x,z].map(round),s[11],s[12],s[13]])
    degree[e.node]++; degree[best.n]++
  }
  // Where none lies ahead, a carriageway's end turns back into the other
  // carriageway's start of the same highway nearby, as at a turning.
  const open = ends.filter(e => degree[e.node] === 1)
  const pairs = []
  for (const a of open) for (const b of open) {
    if (a === b || !a.into || a.from || !b.from || b.into || streets[a.i][12] !== streets[b.i][12]) continue
    const d = Math.hypot(b.x-a.x,b.z-a.z)
    if (d <= TURN) pairs.push([d,a,b])
  }
  pairs.sort((p,q) => p[0]-q[0])
  for (const [,a,b] of pairs) {
    if (degree[a.node] !== 1 || degree[b.node] !== 1) continue
    const s = streets[a.i], lanes = Math.max(s[4],s[5])
    streets.push([a.node,b.node,s[2],3,lanes,0,1,round(Math.atan2(b.x-a.x,b.z-a.z)),0,0,
      [a.x,a.z,b.x,b.z].map(round),s[11],s[12],s[13]])
    degree[a.node]++; degree[b.node]++
  }
}

// A street line sometimes ends a few metres short of (or past) the
// junction its own street already meets at, so the plan holds a false
// dead end beside a real crossing: traffic U-turns there and no lane
// turns onto the crossing street. Such an end is joined onto that
// junction when it lies within JOIN of it and a street of the same name
// meets there. The name is the guard: a blanket snap at this radius
// would also merge hundreds of legitimate close junction pairs
// (divided carriageways, slip roads), and an unnamed neighbour is as
// often a highway the street truly ends beside (the FDR Drive cases)
// as a crossing it should join. The street's points are left as drawn;
// only its end node moves, so the road sheet is unchanged and the
// junction gains the way for its crosswalks, signals and lanes.
// Grade-separated carriageways are left to bridge() above, whose
// joins respect their direction of travel; merging a parkway or
// bridge-entrance end onto a node can invent an at-grade turn between
// carriageways and redraw the blocks the ramps bound. The same goes
// for two avenue dead ends facing each other (the Riverside Drive
// fragments by the George Washington Bridge): joining them closed a
// ramp-bounded superblock of seventy-two faces where the plan had
// none, for no crossing's sake.
const JOIN = 8, GRADED = /PKWY|BRIDGE|RAMP|EXPWY|ENTRANCE|VIADUCT/
export function joinEnds(nodes,streets) {
  const degree = new Int32Array(nodes.length), by = nodes.map(() => [])
  streets.forEach((s,i) => { degree[s[0]]++; degree[s[1]]++; by[s[0]].push(i); by[s[1]].push(i) })
  const parent = nodes.map((_,n) => n)
  const find = n => parent[n] === n ? n : parent[n] = find(parent[n])
  streets.forEach(s => {
    if (s[6] === 2 || GRADED.test(s[12])) return
    for (const end of [0,1]) {
      const n = s[end]
      if (degree[n] !== 1) continue
      let best = null
      nodes.forEach(([x,z],m) => {
        if (m === n || !degree[m] || m === s[1-end]) return
        const d = Math.hypot(x-nodes[n][0],z-nodes[n][1])
        if (d <= JOIN && (!best || d < best.d)) best = {m,d}
      })
      const same = best && by[best.m].map(k => streets[k]).find(k => k[12] === s[12])
      if (!same) continue
      if (degree[best.m] === 1 && s[3] === 1 && same[3] === 1) continue
      if (find(n) === find(best.m) || find(best.m) === find(s[1-end])) continue
      parent[find(n)] = find(best.m)
    }
  })
  const kept = [], at = new Map()
  nodes.forEach((node,n) => { if (find(n) === n) { at.set(n,kept.length); kept.push(node) } })
  if (kept.length === nodes.length) return
  for (const s of streets) { s[0] = at.get(find(s[0])); s[1] = at.get(find(s[1])) }
  nodes.length = 0
  nodes.push(...kept)
}

// The same centreline cuts leave stubs: a street of a few metres from a
// real junction to a dead end, the start of a continuation the data cut
// off. Its lanes run into the stub and U-turn at its end, across the
// junction's turning traffic. A stub no longer than STUB whose far end
// meets nothing, at a junction of three ways or more, is dropped; the
// junction piece already paints the ground it covered. Longer dead
// ends, and stubs at a bend (two ways), are left: those can be real
// cul-de-sacs and carriageway pieces. Runs after joinEnds, so a stub
// whose end joined a same-name junction nearby is a connector by then
// and no longer a dead end.
const STUB = 10
export function pruneStubs(nodes,streets) {
  const degree = new Int32Array(nodes.length)
  for (const s of streets) { degree[s[0]]++; degree[s[1]]++ }
  const length = s => {
    const p = s[10]
    let l = 0
    for (let k = 2; k < p.length; k += 2) l += Math.hypot(p[k]-p[k-2],p[k+1]-p[k-1])
    return l
  }
  const kept = streets.filter(s =>
    !((degree[s[0]] === 1 && degree[s[1]] >= 3) || (degree[s[1]] === 1 && degree[s[0]] >= 3)) || length(s) > STUB)
  if (kept.length === streets.length) return
  streets.length = 0
  streets.push(...kept)
  const used = new Uint8Array(nodes.length)
  for (const s of streets) { used[s[0]] = 1; used[s[1]] = 1 }
  const at = new Map(), alive = []
  nodes.forEach((node,n) => { if (used[n]) { at.set(n,alive.length); alive.push(node) } })
  for (const s of streets) { s[0] = at.get(s[0]); s[1] = at.get(s[1]) }
  nodes.length = 0
  nodes.push(...alive)
}

// The direction a street leaves a junction, and its kerb's half width.
function leaving(s,n,nodes) {
  const p = s[10], at = s[0] === n
  const [x0,z0,x1,z1] = at ? [p[0],p[1],p[2],p[3]] : [p[p.length-2],p[p.length-1],p[p.length-4],p[p.length-3]]
  const l = Math.hypot(x1-x0,z1-z0) || 1
  return {ux:(x1-x0)/l,uz:(z1-z0)/l,half:s[2]/2,x:nodes[n][0],z:nodes[n][1]}
}

function junctions(nodes,streets) {
  const by = nodes.map(() => [])
  streets.forEach((s,i) => { by[s[0]].push(i); by[s[1]].push(i) })
  return nodes.map(([x,z],n) => {
    const out = by[n].map(i => ({i,...leaving(streets[i],n,nodes)}))
    out.sort((p,q) => Math.atan2(p.uz,p.ux)-Math.atan2(q.uz,q.ux))
    // Corners: each street's kerb meets the next one's, going round.
    const outline = []
    for (let k = 0; k < out.length && out.length > 1; k++) {
      const a = out[k], b = out[(k+1)%out.length]
      // a's kerb on b's side and b's on a's: the sides facing each other.
      const pa = [x+a.uz*a.half,z-a.ux*a.half], pb = [x-b.uz*b.half,z+b.ux*b.half]
      const den = a.ux*b.uz-a.uz*b.ux
      let cx, cz
      if (Math.abs(den) > .05) {
        const t = ((pb[0]-pa[0])*b.uz-(pb[1]-pa[1])*b.ux)/den
        const tt = Math.max(0,Math.min(t,3*Math.max(a.half,b.half)))
        cx = pa[0]+a.ux*tt; cz = pa[1]+a.uz*tt
      } else { cx = (pa[0]+pb[0])/2; cz = (pa[1]+pb[1])/2 }
      outline.push(round(cx),round(cz))
    }
    return [round(x),round(z),round(phase(x,z,false)),round(phase(x,z,true)),
      out.map(o => o.i),out.map(o => round(Math.atan2(-o.ux,-o.uz))),outline]
  })
}

// The blocks: the faces of the street graph, traced with the land on the
// left of each step, then set back from the middle of each street to the
// fronts along it (its data, or half its width and a pavement).
function blocks(nodes,streets) {
  const half = []
  // The highways bound no blocks: no fronts face them.
  streets.forEach((s,i) => { if (s[3] !== 3) half.push({i,from:s[0],to:s[1],fwd:true},{i,from:s[1],to:s[0],fwd:false}) })
  const out = nodes.map(() => [])
  half.forEach((h,k) => {
    const p = streets[h.i][10], [x0,z0,x1,z1] = h.fwd ? [p[0],p[1],p[2],p[3]] : [p[p.length-2],p[p.length-1],p[p.length-4],p[p.length-3]]
    h.angle = Math.atan2(z1-z0,x1-x0)
    out[h.from].push(k)
  })
  for (const list of out) list.sort((p,q) => half[p].angle-half[q].angle)
  const twin = k => k ^ 1
  sides.half = half
  sides.streets = streets
  const used = new Uint8Array(half.length), rows = []
  for (let k0 = 0; k0 < half.length; k0++) {
    if (used[k0]) continue
    const loop = []
    let k = k0
    for (let guard = 0; guard < 400 && !used[k]; guard++) {
      used[k] = 1
      loop.push(k)
      // At the far end, the next street round, after the way back.
      const list = out[half[k].to], back = twin(k), at = list.indexOf(back)
      k = list[(at+1)%list.length]
    }
    if (k !== k0 || loop.length < 3) continue
    // Which way the loop winds, on the middles of its streets: the land is
    // on the left of each step one way round; the other way round is the
    // outside of a run of streets.
    let middle = 0
    for (const k of loop) {
      const h = half[k], [ax,az] = nodes[h.from], [bx,bz] = nodes[h.to]
      middle += ax*bz-bx*az
    }
    if (!(-middle/2 > 300 && -middle/2 < 400000)) continue
    // Dead ends into the block are walked in and out: not its outline.
    const inside = new Set(loop)
    const outline = loop.filter(k => !inside.has(twin(k)))
    if (outline.length < 3) continue
    // The outline at the building line: each street's fronts (clear of a
    // tower's plaza), else half its width and a pavement; where fronts
    // that far back fold the outline over, the pavement's edge, then the kerb.
    let ring = null, lines = null
    for (const reach of [16,0,-PAVEMENT]) {
      lines = sides(outline,(s,fwd) => {
        const plain = s[2]/2+PAVEMENT+Math.min(0,reach)
        return reach > 0 ? Math.min((fwd ? s[8] : s[9]) || plain,s[2]/2+PAVEMENT+reach) : plain
      })
      ring = corners(lines)
      if (ring) lines = ring.lines
      if (ring && -area(ring) > 100) break
      ring = null
    }
    if (!ring) continue
    let cx = 0, cz = 0
    for (let j = 0; j < ring.length; j += 2) { cx += ring[j]; cz += ring[j+1] }
    cx /= ring.length/2; cz /= ring.length/2
    if (contains(cx,cz)) continue
    // The faces, joining runs that keep their direction (a street's bends).
    const faces = []
    const n = ring.length/2
    for (let j = 0; j < n; j++) {
      const x0 = ring[2*((j-1+n)%n)], z0 = ring[2*((j-1+n)%n)+1], x1 = ring[2*j], z1 = ring[2*j+1]
      const l = Math.hypot(x1-x0,z1-z0)
      if (l < .5) continue
      const ux = (x1-x0)/l, uz = (z1-z0)/l
      // Out to the street: the right of the step.
      const yaw = Math.atan2(-uz,ux)
      const last = faces.at(-1)
      if (last && last.street === lines[j].street && Math.abs(Math.atan2(Math.sin(yaw-last.yaw),Math.cos(yaw-last.yaw))) < .06) {
        last.x1 = x1; last.z1 = z1
        continue
      }
      faces.push({x0,z0,x1,z1,yaw,street:lines[j].street})
    }
    // An outline that crosses itself, or a face far from the street it
    // fronts, is a loop the setbacks could not close: not a block.
    if (crosses(ring) || faces.some(f => away((f.x0+f.x1)/2,(f.z0+f.z1)/2,streets[f.street][10]) > streets[f.street][2]/2+45)) continue
    for (let j = 0; j < faces.length; j++) {
      const a = faces[j], b = faces[(j+1)%faces.length]
      if (Math.hypot(a.x1-b.x0,a.z1-b.z0) > .75) { faces.length = 0; break }
    }
    if (faces.length < 3) continue
    rows.push([ring.map(round),faces.map(f => {
      // Out to the street, square to the face from end to end.
      const yaw = Math.atan2(-(f.z1-f.z0),f.x1-f.x0)
      const name = Math.abs(Math.sin(yaw)) > Math.abs(Math.cos(yaw)) ? (Math.sin(yaw) > 0 ? 'E' : 'W') : (Math.cos(yaw) > 0 ? 'S' : 'N')
      return [round((f.x0+f.x1)/2),round((f.z0+f.z1)/2),Math.round(yaw*1e4)/1e4,round(Math.hypot(f.x1-f.x0,f.z1-f.z0)),name,f.street]
    })])
  }
  return rows
}

// The steps of a loop as lines set off to their left by front(street, a->b).
function sides(loop,front) {
  const lines = []
  for (const k of loop) {
    const h = sides.half[k], s = sides.streets[h.i], p = s[10]
    const pts = []
    if (h.fwd) for (let j = 0; j < p.length; j += 2) pts.push(p[j],p[j+1])
    else for (let j = p.length-2; j >= 0; j -= 2) pts.push(p[j],p[j+1])
    const d = front(s,h.fwd)
    for (let j = 0; j+3 < pts.length; j += 2) {
      const dx = pts[j+2]-pts[j], dz = pts[j+3]-pts[j+1], l = Math.hypot(dx,dz)
      if (l < .5) continue
      const ux = dx/l, uz = dz/l, nx = uz, nz = -ux
      lines.push({x0:pts[j]+nx*d,z0:pts[j+1]+nz*d,x1:pts[j+2]+nx*d,z1:pts[j+3]+nz*d,ux,uz,street:h.i,length:l})
    }
  }
  return lines
}
// Where each line meets the next. A short side the setback swallows (its
// corners cross over, as on a tight bend) is dropped and its neighbours
// meet instead; null if too little is left.
function corners(lines) {
  lines = lines.slice()
  for (let pass = 0; pass < 400 && lines.length >= 3; pass++) {
    const ring = []
    for (let j = 0; j < lines.length; j++) {
      const a = lines[j], b = lines[(j+1)%lines.length]
      const den = a.ux*b.uz-a.uz*b.ux
      if (Math.abs(den) < .02) { ring.push((a.x1+b.x0)/2,(a.z1+b.z0)/2); continue }
      const t = ((b.x0-a.x0)*b.uz-(b.z0-a.z0)*b.ux)/den
      ring.push(a.x0+a.ux*t,a.z0+a.uz*t)
    }
    const n = lines.length
    let worst = -1, least = -.25
    for (let j = 0; j < n; j++) {
      const i = (j-1+n)%n, a = lines[j]
      const along = (ring[2*j]-ring[2*i])*a.ux+(ring[2*j+1]-ring[2*i+1])*a.uz
      if (along < least) { least = along; worst = j }
    }
    if (worst < 0) { ring.lines = lines; return ring }
    lines.splice(worst,1)
  }
  return null
}
// Whether a closed outline crosses itself.
function crosses(ring) {
  const n = ring.length/2
  const side = (ax,az,bx,bz,cx,cz) => (bx-ax)*(cz-az)-(bz-az)*(cx-ax)
  for (let i = 0; i < n; i++) {
    const ax = ring[2*i], az = ring[2*i+1], bx = ring[2*((i+1)%n)], bz = ring[2*((i+1)%n)+1]
    for (let j = i+2; j < n; j++) {
      if (i === 0 && j === n-1) continue
      const cx = ring[2*j], cz = ring[2*j+1], dx = ring[2*((j+1)%n)], dz = ring[2*((j+1)%n)+1]
      if (side(ax,az,bx,bz,cx,cz)*side(ax,az,bx,bz,dx,dz) < 0 && side(cx,cz,dx,dz,ax,az)*side(cx,cz,dx,dz,bx,bz) < 0) return true
    }
  }
  return false
}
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
function area(ring) {
  let a2 = 0
  for (let j = 0; j < ring.length; j += 2) {
    const i = (j+2)%ring.length
    a2 += ring[j]*ring[i+1]-ring[i]*ring[j+1]
  }
  return a2/2
}

function zones(dir) {
  try { return JSON.parse(readFileSync(dir+'zones.json','utf8')).rows.map(([name,ring,...rest]) => [name,ring.map(round),...rest]) }
  catch (e) { if (e.code === 'ENOENT') return []; throw e }
}

function shore() {
  const rows = []
  for (let i = 0; i+3 < SHORE.length; i += 2) rows.push([SHORE[i],SHORE[i+1],SHORE[i+2],SHORE[i+3]].map(round))
  return rows
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help')) {
    console.log('node tools/island/plan.mjs [--check]: write data/island/plan.json from the tiles (--check: only compare)')
    process.exit(0)
  }
  const made = JSON.stringify(plan())
  const file = root+'plan.json'
  if (process.argv.includes('--check')) {
    const same = (() => { try { return readFileSync(file,'utf8') === made } catch { return false } })()
    console.log(same ? 'plan.json is up to date' : 'plan.json is stale: run node tools/island/plan.mjs')
    process.exit(same ? 0 : 1)
  }
  writeFileSync(file,made)
  console.log('wrote',file,made.length,'bytes')
}

// The island's streets laid out as the city's traffic reads them. The
// city's fleet (world/street/fleet.js) moves queues of cars along paths,
// one queue to a stretch between two stops, each queue a stretch further
// every signal cycle; the city's grid gives it straight paths. Here the
// island's plan (data/island/plan.json) gives it closed circuits: at every
// junction each lane coming in is handed one lane going out, so the lanes
// close into loops and no car ever has to appear or vanish. This file only
// lays out those circuits and their stops; the fleet's own solver (drive)
// and makes (convoys) do the rest, and its fleet() draws them.
// Plain arithmetic: runs on the page and in tests alike.
import {convoys,drive,enamel,halfLength,halfWidth,separate} from '../../world/street/fleet.js'
import {rng} from '../../world/batch.js'
import {inPlaza} from '../dress/plaza.js'
import {sides} from '../road/page.js'
import {signalPhase,zoneAt} from '../plan.js'

// The signal cycle, seconds: one stretch a queue.
export const CYCLE = 30
// The shortest stretch between stops: the fleet's start and stop need four
// seconds each at cruising pace, and a waiting queue 30 m behind its bar.
// 46, not the bare 38 that fits: on a 38 m stretch the waiting queue's
// tail (30 m of cars plus QUEUE_SPREAD) stands in the junction behind,
// where the cross queue drives through it. Measured over 120 one-second
// samples of the whole island, 38 -> 46 (with the spread and turn floor
// below) took overlapping car pairs from a mean of 38.6 a sample to
// 37.1 and the worst sample from 89 to 79, for 1.4% fewer cars; the
// cross-traffic class fell 10.7 -> 8.4 a sample.
export const SHORTEST = 46
// The longest: a queue must reach its next stop within its cycle.
export const LONGEST = 150
// Lanes each way that carry a circuit.
export const MOST = 3
// The lowest cruising pace the fleet gives a queue, its start and stop,
// and the most a car lags its queue's start, for the stretches' timing.
const SLOWEST = 7.13, RAMP = 4, LAG = 3.2
// Extra start delay for each car back in an island queue, seconds, and
// extra stopped spacing a car back, metres. The fleet's own lag
// (.041 a metre of offset) sets a queue off almost as one: measured
// over the island's queues, the leader-to-tail start wave was a median
// 0.40 s, about 0.28 s a car, where a real queue discharges nearer a
// second a car, and its stopped gaps were 1.4-2.6 m. Adding these a
// car back (the leader unchanged) takes the wave medians to about
// 1.1 s and 0.9 s a car. The wave stops short of the full second on
// purpose: at 0.65 a car the tail was still short of its next bar when
// its stretch rolled over, and the queue behind, held by the solver's
// cap behind that tail, jumped forward on release. The tail-clear
// margin in path() below grows with it (6.5 to 8.5 s), so the queue
// ahead is spaced to be gone before the queue behind arrives. The
// spacing is what the turn slowing below spends: a queue compresses
// as its leader eases for a bend, and without the extra room that
// compression drew followers into the car ahead -- measured over a
// signal cycle, overlapping car pairs averaged 47 a sample with the
// slowing alone against 42 before it, and 43 with the spacing and
// wave together, the worst sample down from 108 pairs to 89.
// (Spread since raised 1.5 -> 2.0 with SHORTEST above: the longer
// stretch is what gives the wider-spaced tail somewhere to stand;
// 2.2+ made a held tail jump on cap release, smoothness-tested.)
export const QUEUE_WAVE = .6, QUEUE_SPREAD = 2.0
// Turning pace: the fleet cruises every stretch at about 7.4 m/s and
// its start/stop ramps are the only slowing, so a queue's followers
// reach a junction bend at full pace however tight it is. Measured
// over a signal cycle (poses every 0.25 s, lateral acceleration from
// the velocity change), 1.7% of moving-car samples exceeded
// 3 m/s^2 sideways and the 99th percentile was 4.7 m/s^2 -- a
// 7 m-radius turn taken at cruising pace is over 7 m/s^2, where a
// city driver takes it nearer 2-3. Each circuit therefore carries
// slow zones (slowZones below, read by the fleet's drive): through a
// bend tighter than TURN_LAT at cruising pace a car eases to the pace
// that holds TURN_LAT, never below TURN_FMIN of cruising (the bound
// that keeps a queue's spacing from closing up into the car ahead),
// then makes the lost metres back on the straight after, so arrival
// at the next bar and the signal spacing are unchanged.
// TURN_FMIN since raised .8 -> .88: with the wider queue spread the
// compression into a bend no longer needs the deep ease, and the
// shallower floor keeps followers out of the leader (same measure).
export const TURN_LAT = 2.4, TURN_PACE = 7.4, TURN_FMIN = .88

// A travel lane's width, and a parking lane's, as the roadway is laid.
export const LANE = 3.13, PARKING = 2.4
// The lanes each way a street's roadway holds, kerb to kerb (road/page.js
// sides): its own where they fit, else a single lane (its first way's),
// else none: the alleys and mews too narrow for a car to pass. The
// highways keep theirs: they are laid lane by lane, with no parking.
export function fitted(s) {
  if (s.cls === 3) return s.lanes
  const [right,left] = sides(s), room = right+left
  if ((s.lanes[0]+s.lanes[1])*LANE <= room) return s.lanes
  if (room < LANE) return [0,0]
  return s.lanes[0] > 0 ? [1,0] : [0,1]
}

// The lanes each way of the plan's streets that traffic may use: roads
// from junction to junction, each with its points in its own direction.
export function roads(plan) {
  const list = []
  plan.streets.forEach((s,i) => {
    if (s.oneway === 2) return
    const lanes = fitted(s)
    const two = lanes[0] > 0 && lanes[1] > 0
    for (const back of [false,true]) {
      const n = lanes[back ? 1 : 0]
      if (!n) continue
      const p = s.points, points = back ? reverse(p) : p.slice()
      // Its kerbs where the island lays its roadway, right and left of its way.
      const [right,left] = sides(s)
      list.push({street:i,from:back ? s.b : s.a,to:back ? s.a : s.b,n,two,width:s.width,points,band:s.band,cls:s.cls,
        right:back ? left : right,left:back ? right : left})
    }
  })
  return list
}

// How many circuits each road carries: as many as its lanes (up to MOST),
// then evened out so as many leave each junction as arrive: each surplus
// is carried on to the nearest junction short of one, over roads with a
// lane to spare or back over roads that had one too many.
export function balance(list,count) {
  const flow = list.map(r => Math.min(r.n,MOST))
  const into = Array.from({length:count},() => []), out = Array.from({length:count},() => [])
  list.forEach((r,k) => { out[r.from].push(k); into[r.to].push(k) })
  const excess = new Int32Array(count)
  list.forEach((r,k) => { excess[r.to] += flow[k]; excess[r.from] -= flow[k] })
  const prev = new Int32Array(count), how = new Int32Array(count), seen = new Int32Array(count).fill(-1)
  let round = 0
  for (;;) {
    const queue = []
    for (let v = 0; v < count; v++) if (excess[v] > 0) { queue.push(v); seen[v] = round; prev[v] = -1 }
    if (!queue.length) break
    let end = -1
    for (let h = 0; h < queue.length && end < 0; h++) {
      const v = queue[h]
      // Onward over a road with a lane to spare, or back over one in use.
      for (const k of out[v]) {
        const w = list[k].to
        if (flow[k] >= Math.min(list[k].n,MOST) || seen[w] === round) continue
        seen[w] = round; prev[w] = v; how[w] = k+1; queue.push(w)
        if (excess[w] < 0) { end = w; break }
      }
      if (end >= 0) break
      for (const k of into[v]) {
        const w = list[k].from
        if (flow[k] <= 0 || seen[w] === round) continue
        seen[w] = round; prev[w] = v; how[w] = -(k+1); queue.push(w)
        if (excess[w] < 0) { end = w; break }
      }
    }
    if (end < 0) throw new Error('Traffic cannot be balanced')
    excess[end]++
    let v = end
    while (prev[v] >= 0) {
      const k = Math.abs(how[v])-1
      flow[k] += how[v] > 0 ? 1 : -1
      v = prev[v]
    }
    excess[v]--
    round++
  }
  return flow
}

// The least-cost assignment of rows to columns of a square matrix.
export function assign(a) {
  const n = a.length, u = new Float64Array(n+1), v = new Float64Array(n+1), p = new Int32Array(n+1), way = new Int32Array(n+1)
  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    const minv = new Float64Array(n+1).fill(Infinity), used = new Uint8Array(n+1)
    do {
      used[j0] = 1
      const i0 = p[j0]
      let delta = Infinity, j1 = 0
      for (let j = 1; j <= n; j++) if (!used[j]) {
        const cur = a[i0-1][j-1]-u[i0]-v[j]
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0 }
        if (minv[j] < delta) { delta = minv[j]; j1 = j }
      }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta } else minv[j] -= delta
      j0 = j1
    } while (p[j0] !== 0)
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1 } while (j0)
  }
  const out = new Int32Array(n)
  for (let j = 1; j <= n; j++) out[p[j]-1] = j-1
  return out
}
const reverse = p => { const q = []; for (let k = p.length-2; k >= 0; k -= 2) q.push(p[k],p[k+1]); return q }

// A polyline set off to the right of its way by `off`, trimmed by `from`
// at its start and `to` at its end.
function lanePath(points,off,from,to) {
  const n = points.length/2, p = []
  for (let k = 0; k < n; k++) {
    let nx = 0, nz = 0
    for (const [a,b] of [[k-1,k],[k,k+1]]) {
      if (a < 0 || b >= n) continue
      const dx = points[2*b]-points[2*a], dz = points[2*b+1]-points[2*a+1], l = Math.hypot(dx,dz) || 1
      nx += -dz/l; nz += dx/l
    }
    const l = Math.hypot(nx,nz) || 1
    let ux = nx/l, uz = nz/l, scale = 1
    if (k > 0 && k < n-1) {
      const dx = points[2*k]-points[2*k-2], dz = points[2*k+1]-points[2*k-1], d = Math.hypot(dx,dz) || 1
      scale = Math.min(2,1/Math.max(.5,ux*(-dz/d)+uz*(dx/d)))
    }
    p.push(points[2*k]+ux*off*scale,points[2*k+1]+uz*off*scale)
  }
  const cum = [0]
  for (let k = 1; k < n; k++) cum.push(cum[k-1]+Math.hypot(p[2*k]-p[2*k-2],p[2*k+1]-p[2*k-1]))
  const total = cum[n-1]
  const s0 = Math.min(from,total/2-.25), s1 = Math.max(total-to,total/2+.25)
  const at = s => {
    let k = 1
    while (k < n-1 && cum[k] < s) k++
    const t = (s-cum[k-1])/(cum[k]-cum[k-1] || 1)
    return [p[2*k-2]+(p[2*k]-p[2*k-2])*t,p[2*k-1]+(p[2*k+1]-p[2*k-1])*t]
  }
  const q = [...at(s0)]
  for (let k = 1; k < n-1; k++) if (cum[k] > s0 && cum[k] < s1) q.push(p[2*k],p[2*k+1])
  q.push(...at(s1))
  return q
}

// The turn through a junction: a cubic from the stop bar of the lane in to
// the start of the lane out, as the points between.
function bend(x0,z0,ux,uz,x3,z3,vx,vz) {
  const gap = Math.hypot(x3-x0,z3-z0)
  const h = ux*vx+uz*vz < -.5 ? Math.max(3,gap*.9) : gap*.42
  const x1 = x0+ux*h, z1 = z0+uz*h, x2 = x3-vx*h, z2 = z3-vz*h
  const N = Math.max(2,Math.min(12,Math.ceil(gap/1.5))), pts = []
  for (let k = 1; k < N; k++) {
    const t = k/N, s = 1-t
    pts.push(s*s*s*x0+3*s*s*t*x1+3*s*t*t*x2+t*t*t*x3,s*s*s*z0+3*s*s*t*z1+3*s*t*t*z2+t*t*t*z3)
  }
  return pts
}

const heading = (p,end) => {
  const n = p.length
  const [x0,z0,x1,z1] = end ? [p[n-4],p[n-3],p[n-2],p[n-1]] : [p[0],p[1],p[2],p[3]]
  const l = Math.hypot(x1-x0,z1-z0) || 1
  return [(x1-x0)/l,(z1-z0)/l]
}

// The circuits: every lane arriving at a junction given one lane leaving.
// Each loop: its points (closed) and its stops [point, junction, along z]
// at the stop bars of the junctions where three streets or more meet.
export function circuits(plan) {
  const list = roads(plan), count = plan.junctions.length
  const flow = balance(list,count)
  const meeting = plan.junctions.map(j => j.streets.filter(i => plan.streets[i].oneway !== 2).length)
  // A signal where three or more streets meet; where only highways do, they merge.
  const signal = plan.junctions.map((j,n) => meeting[n] > 2 && j.streets.some(i => plan.streets[i].cls !== 3 && plan.streets[i].oneway !== 2))
  // How far back from a junction its lanes stop: clear of the streets across.
  const reach = new Float32Array(count)
  plan.junctions.forEach((j,n) => {
    let most = 0
    for (const i of j.streets) most = Math.max(most,plan.streets[i].width/2)
    reach[n] = meeting[n] > 2 ? Math.min(most+2.2,22) : meeting[n] === 2 ? Math.min(most*.5,6) : 0
  })
  // The lanes in use: their side offsets, inner first on two-way streets,
  // the middle ones on one-way streets.
  const units = []
  list.forEach((r,k) => {
    const f = flow[k]
    if (!f) return
    const lw = r.two ? Math.min(3.3,r.right/(r.n+.7)) : Math.min(3.3,(r.right+r.left)/(r.n+1.2))
    const first = r.two ? 0 : Math.floor((r.n-f)/2)
    for (let q = 0; q < f; q++) {
      const lane = first+q
      const off = r.two ? lw*(lane+.5) : lw*(lane-(r.n-1)/2)+(r.right-r.left)/2
      units.push({road:k,off,points:lanePath(r.points,off,reach[r.from],reach[r.to])})
    }
  })
  // At each junction, hand each lane in a lane out.
  const ins = Array.from({length:count},() => []), outs = Array.from({length:count},() => [])
  units.forEach((u,k) => { ins[list[u.road].to].push(k); outs[list[u.road].from].push(k) })
  const next = new Int32Array(units.length).fill(-1)
  // Lanes of one road ranked from its right.
  const order = group => {
    const by = new Map()
    for (const k of group) {
      const road = units[k].road
      if (!by.has(road)) by.set(road,[])
      by.get(road).push(k)
    }
    const rank = new Map()
    for (const same of by.values()) {
      same.sort((p,q) => units[q].off-units[p].off)
      same.forEach((k,i) => rank.set(k,[i,same.length-1-i]))
    }
    return rank
  }
  for (let n = 0; n < count; n++) {
    const a = ins[n], b = outs[n]
    if (!a.length) continue
    if (a.length !== b.length) throw new Error('Unbalanced junction '+n)
    const streets = new Set([...a,...b].map(k => list[units[k].road].street))
    const dead = streets.size === 1
    const ra = order(a), rb = order(b)
    const cost = a.map(i => {
      const [ux,uz] = heading(units[i].points,true), street = list[units[i].road].street
      const [fromRight,fromLeft] = ra.get(i)
      return b.map(j => {
        const [vx,vz] = heading(units[j].points,false)
        const [toRight,toLeft] = rb.get(j)
        const dot = ux*vx+uz*vz, right = vx*(-uz)+vz*ux
        if (list[units[j].road].street === street) return (dead ? 0 : 400)+fromLeft+toLeft
        if (dot > .7) return Math.abs(fromRight-toRight)*2
        if (right > 0) return 10+3*fromRight+3*toRight
        return 20+3*fromLeft+3*toLeft
      })
    })
    const pick = assign(cost)
    a.forEach((i,r) => { next[i] = b[pick[r]] })
  }
  // Follow the hand-offs round into loops.
  const done = new Uint8Array(units.length), loops = []
  for (let k0 = 0; k0 < units.length; k0++) {
    if (done[k0]) continue
    const points = [], stops = [], turns = []
    let k = k0
    while (!done[k]) {
      done[k] = 1
      const u = units[k], p = u.points
      for (let i = 0; i < p.length; i += 2) points.push(p[i],p[i+1])
      const n = list[u.road].to, after = units[next[k]]
      const [ux,uz] = heading(p,true), [vx,vz] = heading(after.points,false)
      if (signal[n]) stops.push([points.length/2-1,n,Math.abs(uz) > Math.abs(ux)])
      // A turn worth indicating: the circuit leaves this street (or
      // turns back on itself at a dead end) bent more than about
      // twenty degrees from the way in. Following the same street
      // round a bend is not a turn, however sharp the road. The sign
      // is the fleet's motion convention (drive): -1 a right turn,
      // +1 a left, as the Manhattan bends already report theirs.
      const dot = ux*vx+uz*vz
      if (dot < .94 && (list[after.road].street !== list[u.road].street || dot < -.5))
        turns.push([points.length/2-1,ux*vz-uz*vx > 0 ? -1 : 1])
      points.push(...bend(p[p.length-2],p[p.length-1],ux,uz,after.points[0],after.points[1],vx,vz))
      k = next[k]
    }
    const first = list[units[k0].road]
    loops.push({points,stops,turns,band:first.band,cls:first.cls})
  }
  return {list,flow,units,loops}
}

// The circuit's slow zones for tight bends, as flat
// [start, bend end, recovery end, metres lost] quadruples in distance
// along the circuit, in order of their starts. Curvature is the
// heading change over the six metres centred on each point of
// the circuit -- a car's own length, near enough -- so a kink where
// the street polyline joints counts as the tight bend it is. The lost
// metres are the depth of the lag drive() eases a car into across
// [start, bend end] and back out of across the recovery, chosen so
// the slowest pace in the bend is the TURN_LAT pace above; the
// recovery is long enough that making the metres back never asks
// for more than about a twelfth over cruising pace.
function slowZones(p,cum,total) {
  const n = p.length/2, theta = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    const b = (k+1)%n
    theta[k] = Math.atan2(p[2*b]-p[2*k],p[2*b+1]-p[2*k+1])
  }
  const headingAt = s => {
    s %= total
    if (s < 0) s += total
    let lo = 0, hi = n
    while (hi-lo > 1) { const m = (lo+hi) >> 1; if (cum[m] <= s) lo = m; else hi = m }
    return theta[lo]
  }
  const least = TURN_LAT/(TURN_PACE*TURN_PACE), runs = []
  for (let k = 0; k < n; k++) {
    const s = cum[k]
    let d = headingAt(s+3)-headingAt(s-3)
    while (d > Math.PI) d -= 2*Math.PI
    while (d < -Math.PI) d += 2*Math.PI
    const kappa = Math.abs(d)/6
    if (kappa <= least) continue
    const last = runs.at(-1)
    if (last && s-last.end < 10) { last.end = s; last.kpeak = Math.max(last.kpeak,kappa) }
    else runs.push({start:s,end:s,kpeak:kappa})
  }
  // A bend across the circuit's seam is one run, not two.
  if (runs.length > 1 && runs[0].start+total-runs.at(-1).end < 10) {
    const first = runs.shift(), last = runs.at(-1)
    last.end = first.end+total
    last.kpeak = Math.max(last.kpeak,first.kpeak)
  }
  const zones = []
  const settle = z => {
    const width = z.s1-z.s0
    const pace = Math.max(TURN_FMIN,Math.min(1,
      Math.sqrt(TURN_LAT/(TURN_PACE*TURN_PACE*z.kpeak))))
    z.lost = Math.min(2.6,(1-pace)*width/1.5)
    z.r1 = z.s1+Math.min(48,Math.max(16,z.lost/.055))
  }
  for (const run of runs) {
    let s0 = run.start-4, s1 = run.end+4
    if (s1-s0 < 10) { const mid = (s0+s1)/2; s0 = mid-5; s1 = mid+5 }
    const z = {s0,s1,kpeak:run.kpeak}
    settle(z)
    // A bend and its recovery covering the whole circuit (the
    // shortest loops) has nowhere to make the metres back: leave it.
    // Zones may otherwise overlap a neighbour's recovery; drive()
    // sums the lags, so the pace through back-to-back bends is the
    // two easings together rather than a jump between them.
    if (z.lost >= .12 && z.r1-z.s0 < Math.min(total-20,220)) zones.push(z)
  }
  // Starts in [0, total) for drive()'s search; a zone may run past
  // the seam, and drive() reads it there.
  for (const z of zones) if (z.s0 < 0) { z.s0 += total; z.s1 += total; z.r1 += total }
  zones.sort((a,b) => a.s0-b.s0)
  const out = new Float32Array(zones.length*4)
  zones.forEach((z,i) => out.set([z.s0,z.s1,z.r1,z.lost],4*i))
  return out
}

// A circuit as the fleet's path: closed, its stops spaced for the fleet's
// timing, each with the phase its queue sets off at. junctions: [x, z].
export function path(loop,junctions,plan = null) {
  const p = loop.points, n = p.length/2
  const cum = new Float64Array(n+1)
  for (let k = 1; k <= n; k++) {
    const a = k-1, b = k%n
    cum[k] = cum[k-1]+Math.hypot(p[2*b]-p[2*a],p[2*b+1]-p[2*a+1])
  }
  const total = cum[n]
  if (total < 2*SHORTEST) return null
  // The stop bars, then no two closer than SHORTEST (the later goes) and
  // none further apart than LONGEST (stops between, with no signal).
  const bars = loop.stops.map(([k,j,alongZ]) => ({s:cum[k],j,alongZ}))
  if (!bars.length) bars.push({s:0,j:-1})
  const kept = []
  for (const b of bars) if (!kept.length || b.s-kept.at(-1).s >= SHORTEST) kept.push(b)
  while (kept.length > 1 && kept[0].s+total-kept.at(-1).s < SHORTEST) kept.pop()
  const stops = []
  // A point and heading at a distance along the circuit, wrapping.
  const place = (out,i,d) => {
    let s = d%total
    if (s < 0) s += total
    let lo = 0, hi = n
    while (hi-lo > 1) { const m = (lo+hi) >> 1; if (cum[m] <= s) lo = m; else hi = m }
    const a = lo, b = (lo+1)%n, seg = cum[lo+1]-cum[lo] || 1, t = (s-cum[lo])/seg
    const dx = (p[2*b]-p[2*a])/seg, dz = (p[2*b+1]-p[2*a+1])/seg
    out[i] = p[2*a]+dx*seg*t; out[i+1] = p[2*a+1]+dz*seg*t; out[i+2] = dx; out[i+3] = dz
  }
  const spot = new Float64Array(4)
  for (let i = 0; i < kept.length; i++) {
    const a = kept[i].s, b = i+1 < kept.length ? kept[i+1].s : kept[0].s+total
    stops.push(kept[i])
    let parts = Math.max(kept.length === 1 ? 2 : 1,Math.ceil((b-a)/LONGEST))
    // A queue waits on every stretch: a busier zone (plan.zones) cuts its
    // stretches shorter, down to the shortest, for that many more queues.
    if (plan?.zones?.length) {
      place(spot,0,(a+b)/2)
      const more = zoneAt(plan,spot[0],spot[1]).cars
      if (more > 1) parts = Math.max(parts,Math.min(Math.floor((b-a)/SHORTEST),Math.round(parts*more)))
    }
    for (let q = 1; q < parts; q++) stops.push({s:a+(b-a)*q/parts,j:-1})
  }
  // Phases: the signal's at each stop bar, the one before at the others;
  // then later where a queue would not reach its next stop in time. A
  // queue that turns left at its bar (its heading forty metres past the
  // bar bent left of its heading at it, as the assignment above reads a
  // left) wants its phase five and a half seconds lower: it sets off
  // that much later into its green, behind the oncoming platoon it
  // crosses, instead of through it. Lefts on the same green as the
  // oncoming straight flow were the largest class of cars drawn in one
  // place at a junction. The signal's stagger is damped (plan.js
  // signalPhase) so the fifteen seconds between the axes, this offset
  // and the stagger still fit the solver's range below; the spacing
  // pass after this one may still move a phase off its want where a
  // queue would otherwise arrive at a bar before the queue ahead has
  // left it, which is the lesser wrong there.
  const L = stops.length
  const want = stops.map(s => {
    if (s.j < 0) return null
    place(spot,0,s.s-4)
    const ux = spot[2], uz = spot[3]
    place(spot,0,s.s+40)
    const left = ux*spot[2]+uz*spot[3] < .7 && spot[2]*-uz+spot[3]*ux < 0
    return signalPhase(junctions[s.j][0],junctions[s.j][1],s.alongZ)-(left ? 5.5 : 0)
  })
  const phases = new Float64Array(L)
  const first = want.findIndex(v => v !== null)
  for (let q = 0; q < L; q++) {
    const i = ((first < 0 ? 0 : first)+q)%L
    phases[i] = want[i] ?? (q ? phases[(i-1+L)%L] : 0)
  }
  const need = i => ((i+1 < L ? stops[i+1].s : stops[0].s+total)-stops[i].s)/SLOWEST+RAMP+LAG
  // A queue must not arrive at a bar before the queue ahead has left
  // it: where a circuit turns, the signal phase drops by the cross
  // street's fifteen seconds, and on a short stretch the queue behind
  // reached the bar while the queue ahead still waited there, the two
  // drawn in the same place. Departing that bar a little early (a
  // higher phase) is the lesser wrong: the cross traffic it waits for
  // set off fifteen seconds before it either way. duration is the
  // fleet's own timing for the stretch (drive: pace from the phase
  // gap, four seconds of start and stop), and the margin lets the
  // ahead queue's tail clear the bar — 8.5 s, grown from 6.5 with
  // QUEUE_WAVE: a tail that sets off half a second a car later needs
  // that much more room to be gone, or the queue behind is held by
  // the solver's cap and jumps when the cap releases.
  const stretch = i => (i+1 < L ? stops[i+1].s : stops[0].s+total)-stops[i].s
  for (let pass = 0; pass < 4*L+8; pass++) {
    let changed = false
    for (let i = 0; i < L; i++) {
      const k = (i+1)%L, most = phases[i]+CYCLE-need(i)
      if (phases[k] > most+1e-9) { phases[k] = most; changed = true }
      const gap = phases[i]-phases[k]
      const pace = Math.max(5.05,7.41-Math.max(0,gap-3.14)*.49)
      const least = phases[i]-(stretch(i)/pace+RAMP)+8.5
      if (phases[k] < least-1e-9) { phases[k] = least; changed = true }
    }
    if (!changed) break
  }
  // Into the range the fleet's solver reads: within a cycle of each other.
  let lo = Infinity, hi = -Infinity
  for (const v of phases) { lo = Math.min(lo,v); hi = Math.max(hi,v) }
  if (hi-lo > 22) return null
  const shift = lo < -12 ? -12-lo : hi > 10 ? 10-hi : 0
  const rows = stops.map((s,i) => [s.s,phases[i]+shift])
  rows.push([stops[0].s+total,phases[0]+shift])

  const count = rows.length-1
  const bounds = new Float32Array(count*4)
  for (let j = 0; j < count; j++) {
    const a = rows[j][0]-30, b = rows[j+1][0]
    place(bounds,4*j,(a+b)*.5)
    bounds[4*j+2] = .5*(b-a)+1
  }
  // The circuit's turns as [distance along, signal] pairs in order,
  // for the fleet's drive() to light the indicators on the approach:
  // without them an island car never indicated at all, however sharp
  // the junction it was about to take.
  const turns = new Float32Array((loop.turns?.length ?? 0)*2)
  loop.turns?.forEach(([k,dir],i) => { turns[2*i] = cum[k]; turns[2*i+1] = dir })
  // side: no broad phase by a single axis.
  return {stops:rows,at:place,bounds,groups:[],pad:0,side:true,center:NaN,curvature:0,turn:0,
    turns,slow:slowZones(p,cum,total),near:false,length:total,band:loop.band}
}

// Parked cars along both kerbs of the streets with traffic (not the
// highways), as the city's fleet parks them: a space every 5.6 to 7.2 m,
// clear of the crossings, the plaza and the lanes in use; Midtown's
// avenues more thinly. {x, z, dx, dz, type, paint}, for fleet()'s list.
const MODELS = ['sedan','sedan','wagon','sedan','van','wagon','sedan']
// The points along a parked car checked against the passing lanes, and a
// number for a grid cell (any cell within 160 km of the origin): a million
// spaces are tried at load, so the lookups make no strings.
const ALONG = [-2.3,-1.15,0,1.15,2.3]
const cellKey = (i,j) => (i+16384)*32768+j+16384
const CABS = [.14,.12,.12,.12,.22,.12,.06,.06]
// The circuits' lines, by 10 m cells, to keep a parked car out of the
// way of every car that passes, round the bends as on the straights.
// A line's two ends are kept once (ends), and a cell is the numbers of its
// lines, every cell's in one list (held, a cell's own from its start): a
// list of ends to each cell took 34 MB more while the kerbs are filled.
export function crossed(loops) {
  const CELL = 10, cells = new Map(), counts = []
  let lines = 0
  for (const {points:p} of loops) lines += p.length/2
  const ends = new Float64Array(4*lines)
  let line = 0
  for (const {points:p} of loops) for (let k = 0; k < p.length; k += 2, line += 4) {
    const q = (k+2)%p.length
    ends[line] = p[k]; ends[line+1] = p[k+1]; ends[line+2] = p[q]; ends[line+3] = p[q+1]
  }
  // Every cell a line lies over, with the line's number: gone through
  // twice, to count each cell's lines and then to file them.
  const each = visit => {
    for (let g = 0; g < lines; g++) {
      const x0 = ends[4*g], z0 = ends[4*g+1], x1 = ends[4*g+2], z1 = ends[4*g+3]
      for (let i = Math.floor(Math.min(x0,x1)/CELL); i <= Math.floor(Math.max(x0,x1)/CELL); i++)
        for (let j = Math.floor(Math.min(z0,z1)/CELL); j <= Math.floor(Math.max(z0,z1)/CELL); j++) visit(cellKey(i,j),g)
    }
  }
  each(key => {
    const n = cells.get(key)
    if (n === undefined) { cells.set(key,counts.length); counts.push(1) } else counts[n]++
  })
  const start = new Uint32Array(counts.length+1)
  for (let n = 0; n < counts.length; n++) start[n+1] = start[n]+counts[n]
  // free: where in held each cell's line goes, as they are filed.
  const held = new Uint32Array(start[counts.length]), free = start.slice(0,counts.length)
  each((key,g) => { held[free[cells.get(key)]++] = g })
  // Whether a car passing runs within reach of a point of a parked car
  // heading (hx, hz): beside it a car's width, more as it turns across.
  return (x,z,hx,hz) => {
    for (let i = Math.floor(x/CELL)-1; i <= Math.floor(x/CELL)+1; i++)
      for (let j = Math.floor(z/CELL)-1; j <= Math.floor(z/CELL)+1; j++) {
        const n = cells.get(cellKey(i,j))
        if (n !== undefined) for (let e = start[n]; e < start[n+1]; e++) {
          const k = 4*held[e]
          const dx = ends[k+2]-ends[k], dz = ends[k+3]-ends[k+1], l2 = dx*dx+dz*dz || 1
          const t = Math.max(0,Math.min(1,((x-ends[k])*dx+(z-ends[k+1])*dz)/l2))
          // Half a width each (a van's), and the turn of a bus's length across.
          const across = Math.abs(dx*hz-dz*hx)/Math.sqrt(l2)
          if (Math.hypot(ends[k]+dx*t-x,ends[k+1]+dz*t-z) < 2.15+5*across) return true
        }
      }
    return false
  }
}
// A test may give a lookup of its own (passing), to set this one against.
export function kerbside(plan,{list,units,loops},{seed = 914,passing = crossed(loops)} = {}) {
  const r = rng(seed), out = [], z2 = rng(seed+1), zones = plan.zones?.length > 0
  // How far out each side of a street the lanes in use reach.
  const reach = plan.streets.map(() => [0,0])
  for (const u of units) {
    const road = list[u.road], s = plan.streets[road.street]
    const lateral = road.from === s.a ? u.off : -u.off
    const side = lateral > 0 ? 1 : 0
    reach[road.street][side] = Math.max(reach[road.street][side],Math.abs(lateral))
  }
  // Clear of the crossings: the widest street there, and its crosswalk.
  const clear = plan.junctions.map(j => {
    const ways = j.streets.filter(i => plan.streets[i].oneway !== 2)
    return ways.length > 2 ? Math.max(...ways.map(i => plan.streets[i].width/2))+5.5 : 0
  })
  const crossings = new Map()
  plan.junctions.forEach((j,n) => {
    if (!clear[n]) return
    const key = cellKey(Math.floor(j.x/32),Math.floor(j.z/32))
    if (!crossings.has(key)) crossings.set(key,[])
    crossings.get(key).push(n)
  })
  const inCrossing = (x,z) => {
    for (let i = Math.floor(x/32)-1; i <= Math.floor(x/32)+1; i++)
      for (let j = Math.floor(z/32)-1; j <= Math.floor(z/32)+1; j++) {
        const near = crossings.get(cellKey(i,j))
        if (near) for (const n of near)
          if (Math.hypot(x-plan.junctions[n].x,z-plan.junctions[n].z) < clear[n]) return true
      }
    return false
  }
  // A car at (x, z) facing about the way given, from the stream u, or null
  // where a passing car would reach it. Out here, so the loop below makes
  // no closure (and no boxed numbers) a space.
  const draw = (u,share,x,z,facing) => {
    const type = u() < share ? 'taxi' : MODELS[Math.floor(u()*MODELS.length)]
    const yaw = facing+.054*(u()-.5)
    const hx = Math.sin(yaw), hz = Math.cos(yaw)
    for (const e of ALONG) if (passing(x+hx*e,z+hz*e,hx,hz)) return null
    return {x,z,dx:hx,dz:hz,type,paint:enamel(type,u)}
  }
  // No two parked cars in one place: the spaces are spaced along each
  // kerb alone, so where kerbs meet at a sharp corner, or a street bends
  // at a joint, one kerb's car can land on another's. The cars kept are
  // filed by 6 m squares -- a van's diagonal is under 5.9 m, so a car it
  // could touch stands in its square or the next -- and a drawn car
  // whose outline meets a kept one's is turned away. The draw is made
  // either way, so every other space keeps the car it had.
  const kept = new Map()
  const radius = (c,ax,az) =>
    Math.abs(c.dx*ax+c.dz*az)*halfLength(c.type)+Math.abs(-c.dz*ax+c.dx*az)*halfWidth(c.type)
  const meets = (car,other,ex,ez) => {
    for (let k = 0; k < 4; k++) {
      const c = k < 2 ? car : other, ax = k%2 ? -c.dz : c.dx, az = k%2 ? c.dx : c.dz
      if (Math.abs(ex*ax+ez*az) >= radius(car,ax,az)+radius(other,ax,az)) return false
    }
    return true
  }
  const place = car => {
    const i = Math.floor(car.x/6), j = Math.floor(car.z/6)
    for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) {
      const near = kept.get(cellKey(a,b))
      if (near) for (const n of near) {
        const other = out[n], ex = other.x-car.x, ez = other.z-car.z
        if (ex*ex+ez*ez <= 34.8 && meets(car,other,ex,ez)) return
      }
    }
    const key = cellKey(i,j)
    if (!kept.has(key)) kept.set(key,[])
    kept.get(key).push(out.length)
    out.push(car)
  }
  plan.streets.forEach((s,i) => {
    if (s.cls === 3 || s.oneway === 2) return
    const lanes = fitted(s)
    if (!(lanes[0]+lanes[1])) return
    const p = s.points, w = s.width, thin = s.band === 4 && s.cls === 1
    // The kerbs where the island lays its roadway (right, left of a to b),
    // and the room its travel lanes leave: a parking lane each side, or
    // only on the wider side, or none.
    const kerb = sides(s), room = kerb[0]+kerb[1]-(lanes[0]+lanes[1])*LANE
    const parks = room >= 2*PARKING ? [true,true] : room >= PARKING ? [kerb[0] >= kerb[1],kerb[0] < kerb[1]] : [false,false]
    for (const side of [1,-1]) {
      if (!parks[side > 0 ? 0 : 1]) continue
      const off = kerb[side > 0 ? 0 : 1]-1.15
      if (off < reach[i][side > 0 ? 1 : 0]+2) continue
      const fill = (thin ? .4 : .7)*(.75+.25*r())
      // Facing the way the traffic beside it goes.
      const ahead = s.oneway === 1 ? 1 : s.oneway === -1 ? -1 : side
      const cab = CABS[s.band] ?? .1
      let along = 3+r()*4, total = 0
      const lengths = []
      for (let k = 2; k < p.length; k += 2) lengths.push(Math.hypot(p[k]-p[k-2],p[k+1]-p[k-1]))
      for (let k = 0; k < lengths.length; k++) {
        const l = lengths[k]
        if (l < .5) { total += l; continue }
        const ux = (p[2*k+2]-p[2*k])/l, uz = (p[2*k+3]-p[2*k+1])/l, nx = -uz*side, nz = ux*side
        for (; along < total+l; along += 5.6+1.6*r()) {
          const t = along-total
          const x = p[2*k]+ux*t+nx*off, z = p[2*k+1]+uz*t+nz*off
          // A zone (plan.zones) draws its own from a stream of its own,
          // the city's draws still made, so every kerb outside it keeps
          // the city's cars.
          const zone = zones ? zoneAt(plan,x,z) : null, own = zone !== null && zone.name !== ''
          const city = r() <= fill
          if (!city && !own) continue
          if (inCrossing(x,z) || inPlaza(x,z,2)) continue
          const facing = Math.atan2(ux*ahead,uz*ahead)
          let car = city ? draw(r,cab,x,z,facing) : null
          if (own) car = z2() <= fill*zone.parked ? draw(z2,zone.taxis >= 0 ? zone.taxis : cab,x,z,facing) : null
          if (car) place(car)
        }
        total += l
      }
    }
  })
  return out
}

// The traffic: {cars, positions} as the city's fleet takes them, the
// parked cars and the paths. Busier in the middle of town, quieter far uptown.
// A zone's queues: their sedans and cabs (the same length) drawn again to
// its share of cabs, then closed up behind (bumper to bumper, within the
// space a queue waits in) to its number of cars, from a stream of their
// own, the new cars numbered after all the city's.
const QUEUE = 29.5
const CITY = ['sedan','taxi','sedan','wagon','van','taxi','sedan','wagon','sedan']
function zoned(plan,paths,cars) {
  const r = rng(4721), spot = new Float64Array(4)
  for (const p of paths) for (const {n,line} of p.groups) {
    p.at(spot,0,(p.stops[n][0]+p.stops[n+1][0])/2)
    const {cars:more,taxis} = zoneAt(plan,spot[0],spot[1])
    // Sedans and cabs are two thirds of the city's queues.
    if (taxis >= 0) for (const car of line) if (car.type === 'sedan' || car.type === 'taxi') {
      const type = r() < Math.min(1,taxis*1.5) ? 'taxi' : 'sedan'
      if (type !== car.type) { car.type = type; car.paint = enamel(type,r) }
    }
    if (!(more > 1) || !line.length) continue
    const want = Math.round(line.length*more), last = line.at(-1)
    let tail = last.offset+halfLength(last.type)+.8+.5*r()
    while (line.length < want) {
      const type = taxis >= 0 && r() < taxis ? 'taxi' : CITY[Math.floor(r()*CITY.length)]
      const half = halfLength(type), offset = tail+half
      if (offset+half > QUEUE) break
      const car = {type,paint:enamel(type,r),offset,id:cars.length,near:last.near,curve:last.curve,
        lag:.041*offset+.09*Math.sin(cars.length*3.39)+line.length*QUEUE_WAVE}
      cars.push(car); line.push(car)
      tail = offset+half+.8+.5*r()
    }
  }
}

export function traffic(plan,{seed = 72641} = {}) {
  const made = circuits(plan), {loops} = made
  const junctions = plan.junctions.map(j => [j.x,j.z])
  const r = rng(seed), cars = [], paths = []
  for (const loop of loops) {
    const p = path(loop,junctions,plan)
    if (!p) continue
    p.near = p.band >= 3 && p.band <= 4
    paths.push(p)
    convoys(r,cars,p,loop.cls === 1,0,p.stops.length-1,p.band >= 6,false)
  }
  for (const p of paths) for (const {line} of p.groups)
    for (let j = 0; j < line.length; j++) {
      separate(line[j],line[j-1],null)
      // The queue sets off car by car, not as one, with room to
      // compress into a bend (QUEUE_WAVE and QUEUE_SPREAD above).
      // The fleet's lag is .041 a metre of offset, so the spread
      // carries its share of lag with it.
      line[j].offset += j*QUEUE_SPREAD
      line[j].lag += j*(QUEUE_WAVE+.041*QUEUE_SPREAD)
    }
  if (plan.zones?.length) zoned(plan,paths,cars)
  return {cars,paths,loops:loops.length,positions:drive(paths),parked:kerbside(plan,made)}
}

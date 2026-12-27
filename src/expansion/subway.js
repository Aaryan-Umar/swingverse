import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {parseKTX2,withKTX2} from '../render/ktx2.js'
import {classifyGroundShape, STREET_Y, SIDEWALK_Y} from './streetlife.js'
import {makeFigure, poseFigure} from './npc-figure.js'
import {setUndergroundZones} from './subway-zones.js'
import {createTrainFeel} from './train-feel.js'
import {bytesFromBase64,warmGeometry} from '../load.js'
import {warmPrograms,warmTextures} from '../perf.js'
import {rigLight} from '../render/light-rig.js'
import {releaseStatic} from '../render/release.js'

// Explorable underground: three subway stations joined by walkable /
// swingable tunnels, with mezzanines, turnstiles, passing trains,
// commuters, and five signed connections back to the surface (one
// entrance per station plus two emergency exits mid-tunnel).
//
// The network is built in a local frame (u along the line, v across
// it) and placed as a whole: chooseNetwork() searches translations
// and quarter-turn rotations around the summit for entrance footprints
// that land wholly on real pavement clear of buildings and aligned
// along the street, in either city (road samples are hard-rejected
// whenever an all-pavement placement exists). Everything underground
// sits below the street (platforms ~11 m down) inside an enclosed,
// culled shell, so the surface city is untouched except for the
// flush railed stairwells with their globe lamps. Colliders ride ctx.movers like the
// interiors; the motion body reads subway-zones.js so its street
// clamp lets the player stay below ground.
//
// AAA asset redo: the procedural shell (layout, colliders, trains'
// timetable) stays as the always-present fallback, and a lazy-loaded
// chunk (subway-assets.js, built by scripts/subway-assets.mjs from
// sourced downloads - see ASSET-LICENCES.md) dresses it: a Dekogon
// modular train (instanced, sliding doors, interior), AssetsFactory
// station props (validators, bins, clock, signs), the corrosed
// tunnel lining, CGTrader riveted columns/fixtures, that station's
// PBR textures, and Quixel Megascans surfaces (subway tile, smooth
// concrete, asphalt, brick, corrugated metal - free Fab downloads,
// embedded by scripts/subway-megascans.py) on the big planes. Static boxes
// are merged per segment/material with world-scale UVs, so the
// textured station costs fewer draw calls than the flat one did.
//
// Realism pass: the surface sun/hemisphere have no shadows, so they
// used to leak through the ground and blow out the floors while the
// metallic train stayed black for want of reflections. A render
// hook now fades the surface rig out with depth (and swaps in dark
// tunnel fog), every subway material gets a small generated
// environment map for metal/glass response, and the sourced
// materials are re-graded on load (painted metal is not a mirror,
// the corrosed lining is brown-grey, not signal red).
//
// A second lazy chunk (train-interior-assets.js, built by
// scripts/train-interior-assets.mjs) carries ONE detailed Sketchfab
// car interior — teal benches, poles, ceiling lights, sliding door
// leaves — shown only in the car the player is boarding or riding
// (first person inside it is the point), plus dirty-NY-station
// slices (bench, wet-floor sign, cone, trash can) dressing the
// platforms/mezzanines. The Dekogon interior remains in every
// other car, so the detailed shell costs ~32k tris once, not x8.
// A third lazy chunk (interior-assets.js, shared with the landmark
// interiors) adds metro-station slices (dustbin, mosaic tile panel,
// hanging sign frame, column) instanced on platforms/mezzanines;
// its movie/Paris poster planes and airport-sign texture are not
// shipped. It loads on the same underground trigger.

export const PLATFORM_Y = -30.4
export const TRACK_Y = -31.55
export const CEILING_Y = -25.65
export const MEZZ_Y = -27.3
// Station pitch is 164 m with emergency exits midway, so the five
// surface entrances repeat every 82 m — Sunset City's avenue pitch.
// That is what lets every entrance land on the same-side pavement
// of successive avenues (stair axis along the avenue, 3.44 m wide
// frame inside the 4 m pavement) instead of straddling carriageway
// wherever a 115 m pitch happened to fall.
export const STATION_U = [-164,0,164]
export const STATION_NAMES = ['Harbor','Summit Central','Foundry']
export const EMERGENCY_U = [-82,82]
const LINE_END = 243

// Local (u,v) -> world for a placed network.
export function localToWorld(net,u,v) {
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  return {x:net.x+c*u+s*v, z:net.z-s*u+c*v}
}
export function worldToLocal(net,x,z) {
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  const dx = x-net.x, dz = z-net.z
  return {u:dx*c-dz*s, v:dx*s+dz*c}
}
// Surface connection points in local coords: station entrances and
// the two emergency exits.
export const ENTRANCE_TOP_V = 40.5, EMERGENCY_TOP_V = 34.5
export function entrancesLocal() {
  // v is the stair top / sign gantry, where the player walks in —
  // markers, HUD distance and lights all read this.
  return [
    ...STATION_U.map((u,i) => ({u,v:ENTRANCE_TOP_V,kind:'station',name:STATION_NAMES[i]})),
    ...EMERGENCY_U.map(u => ({u,v:EMERGENCY_TOP_V,kind:'emergency',name:'Emergency exit'}))
  ]
}

// Which sourced-asset stages are due, from where the player is.
// The line is placed around the summit, so a plain horizontal
// distance trigger fired every stage at spawn: ~14 MB of
// underground-only GLB/textures downloaded in the first seconds
// for a player who may never go below. Only the surface entrance
// dressing is visible from the street, so it alone keeps the
// wide 700 m trigger; the underground stages wait until the
// player is low and near an entrance (descending to it, or
// already below), where the procedural station/train still
// covers the wait exactly as it did for a slow load. Pure, for
// tests.
export function subwayLoadDue({nearEntrance,y,underground}) {
  const low = underground || y < STREET_Y+30
  return {
    entrance: nearEntrance < 700,
    assets: underground || (low && nearEntrance < 220),
    metro: underground || (y < STREET_Y+25 && nearEntrance < 180),
    interior: underground || (y < STREET_Y+20 && nearEntrance < 140),
  }
}

// Fetch one sourced-asset file as bytes. A non-OK response is a
// failure, not a payload: without the check a 404/500 error page
// was handed to the GLB parser, whose parse error then latched
// the stage failed for the session. Throwing here lets the stage
// retry below treat it like any other transient load failure.
export async function fetchSubwayBytes(url,fetchFn=fetch) {
  const response = await fetchFn(url)
  if (!response.ok)
    throw new Error(`subway asset ${url} ${response.status}`)
  return response.arrayBuffer()
}

// Seconds before a failed stage may retry, by consecutive failure
// count: a brief network blip recovers on the next approach, a
// genuinely missing file is not re-downloaded every frame (or
// every few seconds) while the player stands by the entrance.
export function subwayRetryDelay(failures) {
  return Math.min(120,5*3**Math.max(0,failures-1))
}

// One lazy sourced-asset stage (entrance dressing, underground
// assets, metro slices, train interior): idle -> loading ->
// ready, or -> failed with a backoff after which start() retries.
// Failure used to be permanent for the session -- one dropped
// fetch on approach and the procedural fallback stayed forever.
// Retries are still gated by subwayLoadDue in step(), so a stage
// only re-attempts while the player is where it is due, and the
// attempt itself keeps the existing seamless contract: the
// procedural shell stays up until the sourced group has warmed,
// then swaps exactly as on a first load. start(true) is an
// explicit caller (harness/scripts) asking to retry now, ignoring
// the backoff; a ready or in-flight stage never re-runs. The
// promise never rejects -- callers read state, as before.
export function createSubwayStage(load,{clock=() => performance.now()/1000,
    warn=(label,err) => console.warn(label,err),label}={}) {
  let state = 'idle', promise = null, failures = 0, retryAt = 0
  return {
    get state() { return state },
    get promise() { return promise },
    get failures() { return failures },
    get retryAt() { return retryAt },
    canStart() {
      return state === 'idle' ||
        (state === 'failed' && clock() >= retryAt)
    },
    start(force=false) {
      if (state === 'loading' || state === 'ready') return promise
      if (state === 'failed' && !force && clock() < retryAt)
        return promise
      state = 'loading'
      promise = (async () => {
        try {
          await load()
          state = 'ready'; failures = 0
        } catch (err) {
          failures++
          retryAt = clock()+subwayRetryDelay(failures)
          state = 'failed'
          warn(label,err)
        }
      })()
      return promise
    },
  }
}

// Pick where the line goes. `sample(x,z)` reports {blocked,sidewalk}
// from the real colliders; anything neither is carriageway (or open
// ground). An entrance is a railed stairwell cut into the pavement:
// its whole footprint must land on sidewalk, aligned with the street
// so the long axis runs along the kerb/building line like a real NYC
// entrance, never as a block sitting in the road. Each road or
// blocked sample costs more than every sidewalk, alignment and
// centrality gain the search can offer combined, so any
// all-pavement placement beats any placement touching carriageway
// (a hard reject whenever the city offers one); the search then
// refines the best coarse basins at 2 m and the best candidates at
// 0.25 m so the stairwell can settle flush inside a 4 m pavement
// strip instead of straddling the kerb.
// True ground extent of the built entrance (frame, rails, sourced
// balustrade, lamp pole) relative to the stair head: nothing at
// ground level reaches past these bounds, so sampling them is
// sampling the whole structure, not just the railed opening.
export const ENTRANCE_EXTENT = {halfU:1.72,vMin:-8.3,vMax:1.5}
export const ENTRANCE_FOOTPRINT =
  [-1.72,-.86,0,.86,1.72].flatMap(du =>
    [-8.3,-6.2,-4.1,-2,.1,1.5].map(dv => [du,dv]))
const ENTRANCE_FOOTPRINT_COARSE =
  [-1.72,1.72].flatMap(du => [-8.3,-3.4,1.5].map(dv => [du,dv]))
// Kerb-alignment probes from the stairwell centre: pavement should
// run on along the stair axis (v, parallel to the street) and end
// within a few metres across it (u, kerb one side, building line
// the other).
const ALIGN_V = [9,13,17], ALIGN_U = [6,9,13]
const ENTRANCE_WEIGHTS = [1,1,1,.6,.6]
function remainingMax(done,full) {
  const per = (full?ENTRANCE_FOOTPRINT:ENTRANCE_FOOTPRINT_COARSE).length*26
    +(full?96:0)
  let sum = 0
  for (let i=done;i<ENTRANCE_WEIGHTS.length;i++)
    sum += ENTRANCE_WEIGHTS[i]*per
  return sum
}
export function entrancePlacement(sample,net,full=true,cutoff=-Infinity) {
  let road = 0, blocked = 0, sidewalk = 0, align = 0, score = 0
  const perEntrance = []
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  for (const e of entrancesLocal()) {
    const weight = e.kind === 'station' ? 1 : .6
    const at = (du,dv) => sample(
      net.x+c*(e.u+du)+s*(e.v+dv), net.z-s*(e.u+du)+c*(e.v+dv))
    const tally = {name:e.name,kind:e.kind,road:0,blocked:0,sidewalk:0}
    const footprint = full ? ENTRANCE_FOOTPRINT : ENTRANCE_FOOTPRINT_COARSE
    for (const [du,dv] of footprint) {
      const s = at(du,dv)
      // 10000 a sample: more than the ~4900 of sidewalk, alignment
      // and centrality score on offer, so one carriageway sample
      // can never be bought back. Blocked counts the same: a
      // stairwell inside a building or a tree is not flush either.
      if (s.blocked) { blocked++; tally.blocked++; score -= weight*10000 }
      else if (s.sidewalk) { sidewalk++; tally.sidewalk++; score += weight*26 }
      else { road++; tally.road++; score -= weight*10000 }
    }
    // Alignment only breaks ties among all-pavement placements;
    // probing it under a carriageway footprint is wasted sampling.
    if (full && tally.road === 0 && tally.blocked === 0) {
      const run = (step,offsets) => {
        let n = 0
        for (const d of offsets) {
          const s = at(step[0]*d,step[1]*d-3.4)
          if (!s.sidewalk || s.blocked) break
          n++
        }
        return n
      }
      const along = run([0,1],ALIGN_V)+run([0,-1],ALIGN_V)
      const across = run([1,0],ALIGN_U)+run([-1,0],ALIGN_U)
      align += weight*(along-across)
      score += weight*(along-across)*16
    }
    tally.valid = tally.road === 0 && tally.blocked === 0
    perEntrance.push(tally)
    // Branch and bound for the search: if even a perfect score on
    // the remaining entrances cannot reach the cutoff, stop
    // sampling. Most of the city is carriageway under some
    // entrance, and sampling all five everywhere is the load cost.
    if (score+remainingMax(perEntrance.length,full) <= cutoff)
      return {road,blocked,sidewalk,align,score:-Infinity,perEntrance,
        valid:false}
  }
  return {road,blocked,sidewalk,align,score,perEntrance,
    valid:road === 0 && blocked === 0}
}
// Dense audit of a placed network: sample the whole built extent of
// every entrance on a fine grid (not just the search footprint) and
// measure the pavement strip it sits in — contiguous sidewalk span
// across the stair at head, middle and far end. This is the number
// that says whether an entrance is flush in the pavement or
// blocking the carriageway.
export function auditEntrances(sample,net,step=.25) {
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  const {halfU,vMin,vMax} = ENTRANCE_EXTENT
  return entrancesLocal().map(e => {
    const at = (du,dv) => sample(
      net.x+c*(e.u+du)+s*(e.v+dv), net.z-s*(e.u+du)+c*(e.v+dv))
    const tally = {name:e.name,kind:e.kind,
      ...localToWorld(net,e.u,e.v),road:0,blocked:0,sidewalk:0,samples:0}
    for (let du=-halfU;du<=halfU+1e-9;du+=step)
      for (let dv=vMin;dv<=vMax+1e-9;dv+=step) {
        const r = at(du,dv); tally.samples++
        if (r.blocked) tally.blocked++
        else if (r.sidewalk) tally.sidewalk++
        else tally.road++
      }
    tally.valid = tally.road === 0 && tally.blocked === 0
    tally.pavement = [-6.5,-3.4,0].map(dv => {
      // Walk out from the centreline until the pavement ends.
      const edge = dir => {
        let last = null
        for (let d=0;d<=8;d+=.1) {
          const r = at(dir*d,dv)
          if (!r.sidewalk || r.blocked) break
          last = dir*d
        }
        return last
      }
      const lo = edge(-1), hi = edge(1)
      return lo === null || hi === null ? {dv,span:null}
        : {dv,lo:+lo.toFixed(1),hi:+hi.toFixed(1),
           width:+(hi-lo).toFixed(1),centre:+((hi+lo)/2).toFixed(2)}
    })
    return tally
  })
}
export function chooseNetwork(sample,summit) {
  const sx = summit?.[0] ?? 0, sz = summit?.[2] ?? 0
  // Sample cache keyed to 5 cm: refinement grids revisit the same
  // pavement points thousands of times, but a coarser key would
  // alias points across a kerb line and call carriageway pavement.
  const cache = new Map()
  const cached = (x,z) => {
    const key = (Math.round(x*20)+40000)*100000+Math.round(z*20)+40000
    if (!cache.has(key)) cache.set(key,sample(x,z))
    return cache.get(key)
  }
  // margin: how far below the current best a candidate may score
  // before sampling stops. Coarse/basin phases keep a wide margin
  // for basin diversity; the finalist phase only wants improvements.
  let best = null, bestScore = -Infinity
  const score = (net,full,margin=0) => {
    const centrality = Math.hypot(net.x-sx,net.z-sz)*.18
    return entrancePlacement(cached,net,full,
      bestScore-margin+centrality).score-centrality
  }
  // Coarse sweep keeps the best few separated basins (a single best
  // coarse cell can sit 14 m from the pavement strip that fits),
  // each basin refines at 2 m, and the best separated candidates
  // refine at 0.25 m — a 3.44 m frame in a 4 m pavement only fits
  // within ±0.28 m of the strip centre, so one winner refined from
  // a 2 m grid can step straight over the flush position, and the
  // best 2 m candidate is not always in the basin that fits.
  const sweep = (radius,exclude=0,step=14) => {
    const coarse = []
    for (let yawIndex=0;yawIndex<4;yawIndex++) {
      const yaw = yawIndex*Math.PI/2
      for (let dx=-radius;dx<=radius;dx+=step)
        for (let dz=-radius;dz<=radius;dz+=step) {
          if (Math.max(Math.abs(dx),Math.abs(dz)) <= exclude) continue
          const net = {x:sx+dx,z:sz+dz,yaw}
          coarse.push({net,value:score(net,false,Infinity)})
        }
    }
    coarse.sort((a,b) => b.value-a.value)
    const basins = []
    for (const c of coarse) {
      if (basins.length >= 14) break
      if (basins.some(b => b.net.yaw === c.net.yaw &&
          Math.hypot(b.net.x-c.net.x,b.net.z-c.net.z) < 42)) continue
      basins.push(c)
    }
    const candidates = []
    const refine = (cx,cz,yaw,r,step,collect=false) => {
      for (let dx=-r;dx<=r+1e-9;dx+=step)
        for (let dz=-r;dz<=r+1e-9;dz+=step) {
          const net = {x:cx+dx,z:cz+dz,yaw}
          const value = score(net,true,collect?20000:0)
          if (collect) candidates.push({net,value})
          if (value > bestScore) { bestScore = value; best = net }
        }
    }
    for (const b of basins)
      refine(b.net.x,b.net.z,b.net.yaw,step,Math.max(2,step/7),true)
    candidates.sort((a,b) => b.value-a.value)
    const finalists = []
    for (const cand of candidates) {
      if (finalists.length >= 5) break
      if (finalists.some(f => f.net.yaw === cand.net.yaw &&
          Math.hypot(f.net.x-cand.net.x,f.net.z-cand.net.z) < 6)) continue
      finalists.push(cand)
    }
    for (const f of finalists)
      refine(f.net.x,f.net.z,f.net.yaw,Math.max(1.5,step*.11),.25)
  }
  // Near the summit the coarse grid is 7 m: a 14 m grid can step
  // clean over the one alignment where all five entrances sit in
  // their pavement strips (every coarse cell scoring all-road),
  // and basin selection then never sees the flush placement.
  sweep(98,0,7)
  // No all-pavement placement near the summit: widen the search
  // rather than leave a stairwell in the carriageway. Centrality
  // loses to pavement every time.
  if (!best || !entrancePlacement(cached,best).valid) sweep(280,98)
  if (!best || !entrancePlacement(cached,best).valid) sweep(420,280,28)
  return best || {x:sx,z:sz,yaw:0}
}

// Train timetable as a pure function. Two physical trains start at
// opposite termini and mirror each other: dwell, travel, dwell,
// travel, dwell at the far terminus, then a crossover move in the
// siding beyond it onto the other track, and back the way they came.
// There is no teleport anywhere in the cycle — u (the train's centre,
// so a stopped train sits centred on its 96 m platform with every car
// alongside it) and trackV are continuous throughout, which is what
// lets a rider stay aboard through the terminus turnaround instead of
// being stranded where the train used to vanish from. `dir` is the
// direction the train first sets off in (its identity); the returned
// state.dir / state.trackV are where it is actually heading now, and
// state.station / state.next are actual station indices (next = where
// the doors will next open), so prompts never have to guess a station
// from geometry. state.dwellLeft (doors open) / state.arriveIn (doors
// shut, seconds until they next open) carry the announcement timing,
// so the prompt can warn "doors closing" / "now arriving" from the
// same clock that moves the train instead of a second timer.
export const TRAIN_CARS = 4, TRAIN_CAR_LEN = 16.4 // Dekogon car is 15.1 m
export const TRAIN_LEN = TRAIN_CARS*TRAIN_CAR_LEN
export const PLATFORM_LEN = 96
export const BUFFER_U = 235, END_WALL_U = 242.5
const DWELL = 6, TRAVEL = 15, TURN = 7, TURN_OUT = 20
const ease = k => k*k*(3-2*k), easeRate = k => 6*k*(1-k)
export function trainState(time,dir=1) {
  const first = dir > 0 ? 1 : -1
  const leg = DWELL+TRAVEL
  const half = leg*2+DWELL+TURN // one direction, terminus to terminus
  const phase = ((time%(half*2))+half*2)%(half*2)
  const now = phase < half ? first : -first
  const order = now > 0 ? [0,1,2] : [2,1,0]
  const stops = order.map(i => STATION_U[i])
  const trackV = now > 0 ? -3.2 : 3.2
  let t = phase%half
  for (let i=0;i<3;i++) {
    if (t < DWELL) return {u:stops[i],speed:0,doors:true,at:i,
      station:order[i],next:i<2?order[i+1]:order[2],dir:now,trackV,
      terminus:i===2,turning:false,dwellLeft:DWELL-t,arriveIn:0}
    t -= DWELL
    if (i === 2) break
    if (t < TRAVEL) {
      const k = t/TRAVEL
      return {u:stops[i]+(stops[i+1]-stops[i])*ease(k),
        speed:(stops[i+1]-stops[i])*easeRate(k)/TRAVEL,
        doors:false,at:-1,station:-1,next:order[i+1],dir:now,trackV,
        terminus:false,turning:false,dwellLeft:0,arriveIn:TRAVEL-t}
    }
    t -= TRAVEL
  }
  // Crossover in the siding: ease out past the terminus while sliding
  // across to the other track, then ease back in facing the other way.
  // Centre and trackV meet the next dwell exactly, so nothing jumps.
  const k = t/TURN, out = k < .5
  const along = out ? ease(k*2) : 1-ease(k*2-1)
  const rate = easeRate(out?k*2:k*2-1)*2/TURN*(out?1:-1)
  return {u:stops[2]+now*TURN_OUT*along,speed:now*TURN_OUT*rate,
    doors:false,at:-1,station:-1,next:order[2],
    dir:k<.5?now:-now,trackV:trackV*(1-2*ease(k)),
    terminus:false,turning:true,dwellLeft:0,arriveIn:TURN-t}
}
// Signal aspect: red while the train on that track is approaching
// or passing the signal, green once it has cleared.
export function signalRed(trainU,dir,signalU) {
  const gap = (signalU-trainU)*dir
  return gap > -70 && gap < 95
}
// Rideable trains: the stopped train beside a platform can be boarded
// with Jump; the rider keeps a fixed offset from the train's centre
// through the tunnel and the terminus crossover, and can Jump out
// only while doors are open at a stop. Boarding is limited to where
// train and platform actually overlap, and the exit is clamped onto
// the platform, so the rear car can never set a rider down past the
// platform end. Pure geometry here so the route is unit-testable
// without a renderer.
export const TRAIN_RIDE_Y = PLATFORM_Y + .05
export function trainCarSpan(state,dir=state.dir??1){
  const front=state.u+dir*(TRAIN_LEN/2), back=state.u-dir*(TRAIN_LEN/2)
  return {min:Math.min(front,back),max:Math.max(front,back),front,back}
}
// Centre u of car i (0 = front) for a train centred on state.u.
const carU = (state,i) => state.u+state.dir*((TRAIN_CARS-1)/2-i)*TRAIN_CAR_LEN
const stationIndex = (state,dir) => state.station ??
  (state.at>=0 ? (dir>0?[0,1,2]:[2,1,0])[state.at] : -1)
export function boardingTrain(local,y,trains){
  if(Math.abs(y-PLATFORM_Y)>2.2)return null
  for(const train of trains){
    const state=train.state??train
    if(!state.doors)continue
    const dir=state.dir??train.dir
    const trackV=state.trackV??(dir>0?-3.2:3.2)
    // On that train's platform, close enough to its open doors.
    if(Math.sign(local.v)!==Math.sign(trackV)||Math.abs(local.v)<4.4||Math.abs(local.v)>11.5)continue
    const station=stationIndex(state,dir)
    if(station<0)continue
    const span=trainCarSpan(state,dir), su=STATION_U[station]
    // Only where the train is actually alongside the platform.
    const lo=Math.max(span.min,su-PLATFORM_LEN/2)
    const hi=Math.min(span.max,su+PLATFORM_LEN/2)
    if(local.u<lo||local.u>hi)continue
    return {train:train.dir??dir,dir,station,next:state.next??station,
      terminus:state.terminus??state.at>=2,offset:local.u-state.u,
      dwellLeft:state.dwellLeft??null,
      trackV,platformV:Math.sign(trackV)*6.4}
  }
  return null
}
export function rideLocal(ride,state){
  const dir=state.dir??ride.dir
  const trackV=state.trackV??ride.trackV
  const station=stationIndex(state,dir)
  const u=state.u+ride.offset
  // Exit onto the platform the doors opened at (which, after a
  // terminus crossover, is the opposite platform), clamped clear of
  // the platform ends whatever car the rider boarded.
  const exitU=station>=0
    ? Math.min(STATION_U[station]+PLATFORM_LEN/2-4,
        Math.max(STATION_U[station]-PLATFORM_LEN/2+4,u))
    : u
  return {u,v:trackV,y:TRAIN_RIDE_Y,doors:!!state.doors,station,
    speed:state.speed,dir,trackV,exitU,platformV:Math.sign(trackV)*6.4,
    next:state.next??station,turning:!!state.turning,
    terminus:!!state.terminus,
    dwellLeft:state.dwellLeft??null,arriveIn:state.arriveIn??null}
}
// The one-line prompt over the platform: what Jump does right now, and
// where the train goes next. Pure text so the wording is unit-tested;
// the HUD in step() is its only caller. Station names come from the
// timetable state itself (the actual stop / next stop), never from
// whichever station centre happens to be nearest the player — beside
// the rear car, or in the last metres before arrival, nearest-centre
// names the wrong station. `nearest` only labels the generic prompt.
// Announcement timing rides the timetable's dwellLeft/arriveIn: the
// last DOORS_CLOSING_S of a dwell warns before the doors shut on a
// boarder/alighter, and the last ARRIVING_S of a leg announces the
// stop while there is still time to get ready to exit. Wording only
// (no ticking seconds), so the HUD text still swaps once per phase.
// States without timing (hand-built fixtures) keep the plain wording.
const DOORS_CLOSING_S=2, ARRIVING_S=3
export function trainPrompt({ride=null,state=null,boardable=null,nearest='',device='keyboard'}={}){
  const jump=device==='gamepad'?'A':device==='touch'?'Jump button':'Space'
  const view=device==='gamepad'?'View (tap)':device==='touch'?'Pause → View':'V'
  const toward=dir=>dir>0?STATION_NAMES.at(-1):STATION_NAMES[0]
  const name=i=>STATION_NAMES[i]??nearest
  const closing=left=>left!=null&&left<=DOORS_CLOSING_S
  if(ride&&state){
    const dir=state.dir??ride.dir
    if(state.doors){
      const here=name(stationIndex(state,dir))
      const last=state.terminus??state.at>=2
      const stay=last
        ?` · Terminus — stay on and the train turns around for ${toward(-dir)}`
        :` · Stay on for ${name(state.next)}`
      if(closing(state.dwellLeft))
        return `K LINE · Doors closing at ${here} — Press Jump (${jump}) to EXIT now`+stay
      return `K LINE · Doors open at ${here} · Press Jump (${jump}) to EXIT`+stay
    }
    if(state.turning){
      if(state.arriveIn!=null&&state.arriveIn<=ARRIVING_S)
        return `K LINE · Doors reopening at ${name(state.next)} (opposite platform)`+
          ` — Press Jump (${jump}) when they open to EXIT`
      return `K LINE · Turning around at ${name(state.next)}`+
        ` · Next stop: ${name(state.next)} (opposite platform)`+
        ` · Press Jump (${jump}) at a station to EXIT`
    }
    if(state.arriveIn!=null&&state.arriveIn<=ARRIVING_S)
      return `K LINE · Riding toward ${toward(dir)} · Now arriving: `+
        `${name(state.next)} — Press Jump (${jump}) when doors open to EXIT`
    return `K LINE · Riding toward ${toward(dir)} · Next stop: `+
      `${name(state.next)} · Press Jump (${jump}) at a station to EXIT`+
      ` · ${view} first person inside the car`
  }
  if(boardable){
    const here=name(boardable.station)
    const go=boardable.terminus
      ?` · Terminus — turns around for ${toward(-boardable.dir)}`
      :` · toward ${toward(boardable.dir)} · Next stop: ${name(boardable.next)}`
    if(closing(boardable.dwellLeft))
      return `K LINE · Doors closing at ${here} — Press Jump (${jump}) to BOARD now`+go
    return `K LINE · Train stopped at ${here} · Press Jump (${jump}) to BOARD`+go
  }
  return `K LINE · ${STATION_NAMES.join(' — ')} · near ${nearest}`+
    ` · Board a stopped train with Jump (${jump}) · EXIT signs to street`
}
// The surface prompt: guidance to the nearest STATION entrance
// only. The two emergency exits are exits, not the way to a train,
// and the old nearest-of-all-five wording sent players to
// "Emergency exit entrance 12 m". Pure over the entrance records
// ({kind:'station'|'emergency',name,x,z}) and the player, so the
// wording and the station-only rule are unit-tested. Null past
// 320 m or high above the street, where the map's rim M discs and
// a picked waypoint already point the way.
export function surfacePrompt(entrances,player){
  if(!player||player.y>=STREET_Y+90)return null
  let best=null,bestDist=Infinity
  for(const e of entrances??[]){
    if(e.kind!=='station')continue
    const d=Math.hypot(e.x-player.x,e.z-player.z)
    if(d<bestDist){bestDist=d;best=e}
  }
  if(!best||bestDist>=320)return null
  if(bestDist<=16)
    return `SUBWAY · ${best.name} entrance here — walk down the stairs `+
      `between the green globes to ride the K line`
  if(bestDist<=60)
    return `SUBWAY · ${best.name} entrance ${Math.round(bestDist)} m — `+
      `green globes and SUBWAY sign, stairs down to the K line`
  return `SUBWAY · ${best.name} entrance ${Math.round(bestDist)} m · `+
    `green M on the map`
}
// Which car wears the detailed Sketchfab interior: the rider's car
// while riding, the car at the player's shoulder while boarding
// (visible through the open doors), and no car otherwise — the
// Dekogon interior covers passing trains, so the 32k-tri shell is
// never instanced across the fleet or popped between cars at speed.
export function trainInteriorPlacement({ride=null,boardable=null,
    trains=[],local=null}={}) {
  const target = ride ?? boardable
  if (!target) return null
  const train = trains.find(t => t.dir === (target.train??target.dir))
  if (!train) return null
  const state = train.state ?? train
  const dir = state.dir ?? target.dir ?? train.dir
  const offset = ride ? ride.offset
    : (local ? local.u-state.u : target.offset ?? 0)
  const car = Math.min(TRAIN_CARS-1,Math.max(0,
    Math.round((TRAIN_CARS-1)/2-offset/(dir*TRAIN_CAR_LEN))))
  return {train:train.dir,dir,car,u:carU(state,car),
    v:state.trackV ?? target.trackV ?? (dir>0?-3.2:3.2)}
}
// How far the surface light rig is faded out at a depth (0 street,
// 1 platform), only inside the subway footprint.
export function depthFade(playerY,u,v) {
  if (Math.abs(u) >= LINE_END+40 || Math.abs(v) >= 60) return 0
  return Math.min(1,Math.max(0,(STREET_Y-1-playerY)/7))
}

const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]

let subwayEnv = null // generated in createSubway, shared by mat()
const matCache = new Map()
function mat(color,roughness=.72,metalness=0,emissive=0) {
  const key = `${color}/${roughness}/${metalness}/${emissive}`
  if (!matCache.has(key)) matCache.set(key,new T.MeshStandardMaterial({
    color,roughness,metalness,emissive,emissiveIntensity:emissive?.85:0,
    envMap:subwayEnv,envMapIntensity:metalness>.4?.75:.3}))
  return matCache.get(key)
}
// PBR surfaces: flat fallback colour until the lazy texture chunk
// lands, then map/normal/roughness from the CGTrader station pack
// (downscaled, see ASSET-LICENCES.md). `scale` is metres per repeat;
// merged geometry gets world-scale UVs so texture density is uniform
// whatever size box a surface was built from.
// Megascans surfaces (scripts/subway-megascans.py) carry the big
// planes now: grimy mosaic subway tile, smooth concrete floors,
// asphalt track bed, corrugated ceiling metal, brick passages.
// The CGTrader pack keeps the patterned platform floor, green rust
// columns, wood and tactile paving. Tints pull everything down
// from showroom white: a century of brake dust is the look.
const SURFACES = {
  tile:{tex:'megaTileLight',color:0x8f8c84,tint:0x979a90,roughness:.32,scale:1.55,env:.42},
  tileDark:{tex:'megaTile',color:0x4c463e,tint:0x8f8678,roughness:.44,scale:1.55,env:.32},
  floorPattern:{tex:'floorPattern',color:0x525558,tint:0x585c60,roughness:.34,scale:4.6,env:.45},
  floorTiles:{tex:'megaConcrete',color:0x716b61,tint:0x6f695e,roughness:.5,scale:2.3,env:.22},
  concrete:{tex:'megaConcrete',color:0x8b857a,tint:0x9d978b,roughness:.86,scale:2.2,env:.12},
  concreteDark:{tex:'megaConcrete',color:0x45423d,tint:0x65625c,roughness:.94,scale:1.5,env:.05},
  ballast:{tex:'megaAsphalt',color:0x2e2c2a,tint:0x555250,roughness:.97,scale:2.2,env:.03},
  asphalt:{tex:'megaAsphalt',color:0x3a3a3c,tint:0x77787a,roughness:.92,scale:2.6,env:.05},
  brick:{tex:'megaBrick',color:0x5c4438,tint:0x7d6a5e,roughness:.94,scale:1.7,env:.04},
  greenMetal:{tex:'greenRust',color:0x33543f,tint:0x9fb8a6,roughness:.58,metalness:.22,scale:2,env:.42},
  wood:{tex:'wood',color:0x5c4230,tint:0xa8886a,roughness:.72,scale:1.8,env:.14},
  tactile:{tex:'tactile',color:0xa87c1a,tint:0xa8a8a8,roughness:.85,scale:.62,env:.08},
  stone:{tex:'megaConcrete',color:0x64686c,tint:0x7e8a96,roughness:.8,scale:1.6,env:.1},
  pavement:{tex:'megaPavement',color:0x9aa0a4,tint:0xc4ccd4,roughness:.9,scale:2.2,env:.06},
  tinRoof:{tex:'megaMetal',color:0x3d434a,tint:0x7d868e,roughness:.72,metalness:.28,scale:3.4,env:.3},
}
const surfMats = {}
for (const [name,def] of Object.entries(SURFACES))
  surfMats[name] = new T.MeshStandardMaterial({color:def.color,
    roughness:def.roughness,metalness:def.metalness||0,
    envMapIntensity:def.env??.2})
const unitBox = new T.BoxGeometry(1,1,1)
const unitCyl = new T.CylinderGeometry(1,1,1,14)
const unitSphere = new T.SphereGeometry(1,12,9)

// NYC wayfinding: black enamel, white Helvetica-bold, a thin rule
// under the first line, route bullet where the line is named. Ads
// pass their own bg/accent and keep the poster look.
function signTexture(lines,{bg='#0a0a0c',fg='#f5f7fa',accent='#1f9d55',w=1024,h=256}={}) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d')
  const poster = bg !== '#0a0a0c'
  // Enamel/poster surface: vertical sheen gradient, not flat fill.
  const bgGrad = g.createLinearGradient(0,0,0,h)
  bgGrad.addColorStop(0,bg); bgGrad.addColorStop(.5,poster?bg:'#17181c')
  bgGrad.addColorStop(1,bg)
  g.fillStyle = bgGrad; g.fillRect(0,0,w,h)
  if (poster) {
    g.fillStyle = accent; g.fillRect(0,0,w,Math.round(h*.1))
    // Poster artwork: sun disc + skyline silhouette along the foot.
    g.fillStyle = 'rgba(255,236,190,.85)'
    g.beginPath(); g.arc(w*.82,h*.34,h*.17,0,7); g.fill()
    g.fillStyle = 'rgba(8,10,16,.55)'
    let px = 0, pseed = w + h
    const prnd = () => (pseed = (pseed*16807)%2147483647)/2147483647
    while (px < w) {
      const bw = 26+prnd()*70, bh = h*(.10+prnd()*.22)
      g.fillRect(px,h-bh,bw,bh)
      g.fillStyle = 'rgba(255,230,170,.8)'
      for (let wy=h-bh+8; wy<h-8; wy+=13)
        for (let wx=px+6; wx<px+bw-6; wx+=13)
          if (prnd()<.5) g.fillRect(wx,wy,5,7)
      g.fillStyle = 'rgba(8,10,16,.55)'
      px += bw+4
    }
  } else {
    // Enamel border + corner screws + scuffs.
    g.strokeStyle = 'rgba(245,247,250,.28)'; g.lineWidth = 3
    g.strokeRect(7,7,w-14,h-14)
    g.fillStyle = 'rgba(200,205,212,.8)'
    for (const [sx,sy] of [[22,22],[w-22,22],[22,h-22],[w-22,h-22]]) {
      g.beginPath(); g.arc(sx,sy,6,0,7); g.fill()
      g.strokeStyle = 'rgba(20,22,26,.8)'; g.lineWidth = 2
      g.beginPath(); g.moveTo(sx-4,sy); g.lineTo(sx+4,sy); g.stroke()
    }
    let sseed = 4242
    const srnd = () => (sseed = (sseed*16807)%2147483647)/2147483647
    g.strokeStyle = 'rgba(245,247,250,.07)'; g.lineWidth = 2
    for (let i=0;i<26;i++) {
      const x=srnd()*w, y=srnd()*h
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+30+srnd()*90,y+(srnd()-.5)*14); g.stroke()
    }
  }
  g.fillStyle = fg; g.textBaseline = 'middle'
  let size = lines.length > 1 ? h*.32 : h*.46
  const setFont = () =>
    g.font = `700 ${size}px Helvetica,Arial,system-ui,sans-serif`
  setFont()
  const widest = Math.max(...lines.map(line =>
    g.measureText(/^K LINE/.test(line) ? line.slice(2) : line).width +
    (/^K LINE/.test(line) ? h*.52 : 0)))
  if (widest > w-h*.32) { size *= (w-h*.32)/widest; setFont() }
  if (poster) {
    g.textAlign = 'center'
    lines.forEach((line,i) =>
      g.fillText(line,w/2,h*(lines.length>1?.38+i*.34:.56),w*.94))
  } else {
    g.textAlign = 'left'
    lines.forEach((line,i) => {
      const y = h*(lines.length>1?.3+i*.4:.52)
      if (/^K LINE/.test(line) || line === 'K') {
        g.fillStyle = accent
        g.beginPath(); g.arc(h*.34,y,h*.24,0,7); g.fill()
        g.fillStyle = fg; g.textAlign = 'center'
        g.fillText('K',h*.34,y+size*.04)
        g.textAlign = 'left'
        if (line !== 'K') g.fillText(line.slice(2),h*.68,y,w-h*.8)
      } else g.fillText(line,h*.16,y,w-h*.3)
    })
    if (lines.length > 1) {
      g.fillStyle = 'rgba(245,247,250,.85)'
      g.fillRect(h*.16,h*.5,w-h*.32,Math.max(2,h*.016))
    }
  }
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 8
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
// Stairwell mouth: the city pavement has no hole in it, so the
// opening is a shallow sloped inset wearing a painted stairwell —
// treads with nosing highlights falling into darkness, tiled side
// walls, a centre handrail shadow. Framed flush by granite kerb
// and real railings, it reads as a cut in the sidewalk, not a slab.
function stairwellTexture() {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 1024
  const g = canvas.getContext('2d')
  // Side walls: grimy tile strips converging with the slope.
  g.fillStyle = '#3d3a34'; g.fillRect(0,0,512,1024)
  for (const x of [0,448]) {
    g.fillStyle = '#57534a'; g.fillRect(x,0,64,1024)
    g.strokeStyle = 'rgba(20,18,15,.55)'; g.lineWidth = 2
    for (let y=0;y<1024;y+=42) {
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+64,y); g.stroke()
    }
    g.beginPath(); g.moveTo(x+32,0); g.lineTo(x+32,1024); g.stroke()
  }
  // Treads: each step a lit nosing over a dark riser, dimmer and
  // compressed as the flight drops away.
  let y = 1024
  for (let i=0;i<15;i++) {
    const depth = 96-i*4.6
    const light = Math.max(.06,1-i*.075)
    g.fillStyle = `rgb(${Math.round(84*light)},${Math.round(80*light)},${Math.round(72*light)})`
    g.fillRect(64,y-depth,384,depth*.62)
    g.fillStyle = `rgba(220,214,196,${.28*light})`
    g.fillRect(64,y-depth,384,5)
    g.fillStyle = `rgb(${Math.round(38*light)},${Math.round(36*light)},${Math.round(32*light)})`
    g.fillRect(64,y-depth*.38,384,depth*.38)
    y -= depth
    if (y < 0) break
  }
  // Centre handrail shadow + grime falloff to the bottom.
  const grad = g.createLinearGradient(0,1024,0,0)
  grad.addColorStop(0,'rgba(0,0,0,0)')
  grad.addColorStop(.55,'rgba(0,0,0,.45)')
  grad.addColorStop(1,'rgba(0,0,0,.94)')
  g.fillStyle = grad; g.fillRect(0,0,512,1024)
  g.fillStyle = 'rgba(12,12,12,.5)'; g.fillRect(248,0,16,1024)
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 8
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
function mapTexture() {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 512
  const g = canvas.getContext('2d')
  g.fillStyle = '#d9d6cc'; g.fillRect(0,0,1024,512)
  // Geography under the line: river, street grid, park blocks.
  g.fillStyle = '#a8c4d4'
  g.beginPath(); g.moveTo(0,430)
  g.bezierCurveTo(300,390,650,470,1024,415); g.lineTo(1024,512); g.lineTo(0,512); g.fill()
  g.strokeStyle = 'rgba(120,125,130,.35)'; g.lineWidth = 5
  for (let x=40;x<1024;x+=72) { g.beginPath(); g.moveTo(x,0); g.lineTo(x-30,512); g.stroke() }
  for (let y=36;y<512;y+=58) { g.beginPath(); g.moveTo(0,y); g.lineTo(1024,y+14); g.stroke() }
  g.fillStyle = 'rgba(120,160,110,.55)'
  g.fillRect(120,180,150,84); g.fillRect(700,150,190,96); g.fillRect(430,350,120,64)
  g.strokeStyle = '#101820'; g.lineWidth = 10; g.strokeRect(5,5,1014,502)
  g.fillStyle = '#101820'; g.font = '800 54px system-ui,sans-serif'
  g.textAlign = 'left'; g.fillText('K LINE',48,78)
  g.strokeStyle = '#1f9d55'; g.lineWidth = 16; g.beginPath()
  g.moveTo(90,300); g.lineTo(934,300); g.stroke()
  g.textAlign = 'center'
  STATION_NAMES.forEach((name,i) => {
    const x = 150+i*362
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x,300,30,0,7); g.fill()
    g.strokeStyle = '#101820'; g.lineWidth = 8; g.stroke()
    g.fillStyle = '#101820'; g.font = '700 40px system-ui,sans-serif'
    g.fillText(name,x,410)
  })
  g.fillStyle = '#5b6672'; g.font = '600 32px system-ui,sans-serif'
  g.fillText('Trains both ways · mind the gap',512,150)
  return new T.CanvasTexture(canvas)
}
const AD_LINES = [
  ['SWING CITY','see it from above'],['KRONOS COLA','tastes like altitude'],
  ['NIGHT MARKET','open till late'],['MIND','THE GAP'],['RIDE THE K','every few minutes'],
  ['LOST?','follow the green signs']]
function adTexture(i) {
  const [a,b] = AD_LINES[i%AD_LINES.length]
  const hues = ['#3d2a5e','#6e1420','#0e4a5e','#7a5210','#17452e','#6e1d47']
  return signTexture([a,b],{bg:hues[i%hues.length],accent:'#ffffff',h:384})
}

export async function createSubway(ctx,{motor,settings,hurt,kill,respawn,tick=async()=>{}}) {
  const summit = ctx.summit?.position ?? [94,460,294]
  const nearby = []
  // Ground truth at a point. Sidewalk means the point itself is on
  // a pavement slab — dilating the slab (the old 0.45 m overlap
  // radius) called points well into the carriageway pavement and
  // let the frame overhang the kerb. Blockers keep a small 0.15 m
  // clearance so a wall or trunk hard against the frame rejects.
  const sample = (x,z) => {
    let blocked = false, sidewalk = false
    for (const s of motor.geo.query(x-.4,z-.4,x+.4,z+.4,nearby,STREET_Y-1,STREET_Y+6)) {
      const kind = classifyGroundShape(s)
      if (!kind) continue
      if (kind === 'blocker') {
        if (motor.geo.overlap(s,x,z,.15)) blocked = true
      } else if (motor.geo.overlap(s,x,z,0)) sidewalk = true
    }
    return {blocked,sidewalk}
  }
  const net = chooseNetwork(sample,summit)
  await tick('subway:network')
  // Shaft zones match the railed opening (2.9 m wide, inset length),
  // not the wider flight below: a wider zone makes the pavement
  // beside the entrance give way underfoot (QA pit probe).
  setUndergroundZones([
    {x:net.x,z:net.z,yaw:net.yaw,hu:LINE_END+24,hv:46,y0:-34,y1:STREET_Y+2},
    ...STATION_U.map(u => { const p = localToWorld(net,u,36.85)
      return {x:p.x,z:p.z,yaw:net.yaw,hu:1.6,hv:3.65,y0:-34,y1:STREET_Y+2,kind:'shaft'} }),
    ...EMERGENCY_U.map(u => { const p = localToWorld(net,u,30.9)
      return {x:p.x,z:p.z,yaw:net.yaw,hu:1.6,hv:3.6,y0:-34,y1:STREET_Y+2,kind:'shaft'} })
  ])

  const root = new T.Group()
  root.position.set(net.x,0,net.z)
  root.rotation.y = net.yaw
  ctx.scene.add(root)
  // A tiny generated environment (bright ceiling strips, lit walls,
  // dark floor) so painted metal, glass and tile have something to
  // reflect underground; without it every metallic surface is black.
  if (typeof document !== 'undefined' && ctx.renderer && !subwayEnv) {
    const canvas = document.createElement('canvas')
    canvas.width = 256; canvas.height = 128
    const g = canvas.getContext('2d')
    const grad = g.createLinearGradient(0,0,0,128)
    grad.addColorStop(0,'#fff6e0'); grad.addColorStop(.28,'#9aa39b')
    grad.addColorStop(.52,'#d8d2c2'); grad.addColorStop(.72,'#4a4238')
    grad.addColorStop(1,'#171310')
    g.fillStyle = grad; g.fillRect(0,0,256,128)
    g.fillStyle = '#fffdf4'
    for (const x of [18,82,146,210]) g.fillRect(x,4,42,13)
    g.fillStyle = 'rgba(120,220,170,.5)'; g.fillRect(0,58,256,4)
    const equirect = new T.CanvasTexture(canvas)
    equirect.mapping = T.EquirectangularReflectionMapping
    equirect.colorSpace = T.SRGBColorSpace
    const pmrem = new T.PMREMGenerator(ctx.renderer)
    subwayEnv = pmrem.fromEquirectangular(equirect).texture
    pmrem.dispose(); equirect.dispose()
    for (const m of [...Object.values(surfMats),...matCache.values()]) {
      m.envMap = subwayEnv; m.needsUpdate = true
    }
  }
  // Depth fade for the surface light rig: the sun/hemisphere have no
  // shadows and would otherwise shine through the ground. The hook
  // runs during render, after atmosphere.frame() has set the surface
  // values for this frame, and scales them by how deep the player
  // is; fog and exposure swap to tunnel values the same way. One
  // invisible triangle carries the hook.
  let depthFactor = 0
  const surfaceRig = {lights:null,fogColor:null,fogDensity:0,exposure:1}
  const tunnelFog = new T.Color(0x100d0a)
  const fadeHook = new T.Mesh(new T.BufferGeometry().setFromPoints(
    [new T.Vector3(),new T.Vector3(.001,0,0),new T.Vector3(0,.001,0)]),
    new T.MeshBasicMaterial({colorWrite:false,depthWrite:false,
      depthTest:false}))
  fadeHook.frustumCulled = false
  fadeHook.renderOrder = -999
  fadeHook.position.set(0,-34,0)
  fadeHook.onBeforeRender = () => {
    if (!surfaceRig.lights) {
      surfaceRig.lights = []
      ctx.scene.traverse(o => {
        if (!o.isDirectionalLight && !o.isHemisphereLight) return
        for (let n=o;n;n=n.parent) if (n===root) return
        surfaceRig.lights.push({light:o,base:o.intensity,
          keep:o.isDirectionalLight?.04:.38})
      })
    }
    const f = depthFactor
    // Atmosphere resets these every frame before render; a value
    // that differs from what the hook last set is a fresh surface
    // value and becomes the new base. (Without this, a render with
    // no atmosphere reset would ratchet the sun down to its
    // underground value permanently.)
    for (const entry of surfaceRig.lights) {
      if (entry.last===undefined ||
          Math.abs(entry.light.intensity-entry.last)>.001)
        entry.base = entry.light.intensity
      entry.last = entry.base*(1-f*(1-entry.keep))
      entry.light.intensity = entry.last
    }
    const fog = ctx.scene.fog
    if (fog) {
      if (surfaceRig.lastDensity===undefined ||
          Math.abs((fog.density??0)-surfaceRig.lastDensity)>.00001) {
        surfaceRig.fogColor = fog.color.clone()
        surfaceRig.fogDensity = fog.density ?? 0
        surfaceRig.exposure = ctx.renderer?.toneMappingExposure ?? 1
      }
      if (surfaceRig.fogColor)
        fog.color.copy(surfaceRig.fogColor)
          .lerp(tunnelFog,f)
      if ('density' in fog) {
        surfaceRig.lastDensity =
          surfaceRig.fogDensity+(.0125-surfaceRig.fogDensity)*f
        fog.density = surfaceRig.lastDensity
      }
    }
    if (ctx.renderer)
      ctx.renderer.toneMappingExposure =
        surfaceRig.exposure*(1+.10*f)
  }
  root.add(fadeHook)
  const surface = new T.Group(); root.add(surface)
  const entranceGroups = []
  const segments = [] // {group,u,v,lights[]} culled by distance/depth
  const segment = (u,v) => {
    const group = new T.Group(); root.add(group)
    const seg = {group,u,v,lights:[]}; segments.push(seg); return seg
  }
  // Fixed light pool: toggling light.visible changes three.js
  // NUM_POINT_LIGHTS and recompiles every lit material (the freeze
  // Nathan felt). Places are recorded; 10 pool lights in root are
  // always visible and assigned to the nearest places each step,
  // intensity-only. Count never changes after creation.
  const lightPool = Array.from({length:10},() => {
    const light = rigLight(ctx,'point',()=>new T.PointLight(),l=>{
      l.color.set(0xffe6c0); l.intensity=0; l.distance=50; l.decay=1.6 })
    root.add(light); return light
  })
  const addLight = (seg,u,y,v,{color=0xffe6c0,intensity=60,dist=50,decay=1.6}={}) => {
    seg.lights.push({intensity,u,y,v,color,dist,decay})
  }
  // Sourced-asset placements recorded while building; instanced
  // when the lazy chunk lands. {u,y,v,ry,s,sy}
  const placements = {}
  // `group` pins the instance to a specific group (surface
  // entrances, culled per kiosk) instead of an underground zone.
  const place = (kind,u,y,v,ry=0,s=1,sy=null,group=null) =>
    (placements[kind] ??= []).push({u,y,v,ry,s,sy,group})
  // Dirty-station slices ride the train-interior chunk, not the
  // subway-assets chunk, so they record separately.
  const slicePlacements = {}
  const placeSlice = (kind,u,y,v,ry=0) =>
    (slicePlacements[kind] ??= []).push({u,y,v,ry})
  // Metro-station slices ride the interior-assets chunk instead.
  const metroPlacements = {}
  const placeMetro = (kind,u,y,v,ry=0,s=1,sy=null) =>
    (metroPlacements[kind] ??= []).push({u,y,v,ry,s,sy})

  const colliders = []
  let nextId = 930000
  const solid = (u,y,v,w,h,d,opts={}) => {
    const p = localToWorld(net,u,v)
    colliders.push({id:nextId++,x:p.x,y,z:p.z,w,h,d,
      yaw:net.yaw+(opts.yaw||0),vx:0,vy:0,vz:0,tag:opts.tag||'subway',
      grip:opts.grip!==false,roof:opts.roof!==false,
      ...(opts.slope?{slope:opts.slope}:{})})
  }
  // A box in local coords, optionally colliding. Sizes are (u,y,v).
  const box = (parent,u,y,v,w,h,d,color,opts={}) => {
    const m = new T.Mesh(unitBox,opts.material||
      (opts.surface?surfMats[opts.surface]
        :mat(color,opts.rough??.72,opts.metal??0,opts.emissive??0)))
    m.scale.set(w,h,d); m.position.set(u,y,v)
    if (opts.ry) m.rotation.y = opts.ry
    if (opts.rz) m.rotation.z = opts.rz
    m.frustumCulled = false
    m.userData.uvScale = opts.surface?SURFACES[opts.surface].scale:3
    if (opts.replace) m.userData.replace = opts.replace
    if (opts.merge === false) m.userData.noMerge = true
    parent.add(m)
    if (opts.collide) solid(u,y,v,w,h,d,opts)
    return m
  }
  const sign = (parent,u,y,v,w,h,texture,ry=0) => {
    if (!texture) return null
    const m = new T.Mesh(new T.PlaneGeometry(w,h),
      new T.MeshStandardMaterial({map:texture,roughness:.55,
        emissive:0xffffff,emissiveMap:texture,emissiveIntensity:.2,
        envMap:subwayEnv,envMapIntensity:.15}))
    m.position.set(u,y,v); m.rotation.y = ry
    parent.add(m); return m
  }
  // A stair flight: steps as meshes, one slope collider. Runs along
  // v (axis 'v') or u (axis 'u') from (u0,v0,y0) to (u1,v1,y1).
  const flight = (parent,u0,v0,y0,u1,v1,y1,width) => {
    const alongV = Math.abs(v1-v0) > Math.abs(u1-u0)
    const run = alongV ? v1-v0 : u1-u0
    const steps = Math.max(4,Math.round(Math.abs(y1-y0)/.24))
    for (let i=0;i<steps;i++) {
      const k = (i+.5)/steps
      const u = u0+(u1-u0)*k, v = v0+(v1-v0)*k, y = y0+(y1-y0)*k
      box(parent,u,y-.17,v,alongV?width:Math.abs(run)/steps+.08,.36,
        alongV?Math.abs(run)/steps+.08:width,0,{surface:'stone'})
      const edge = Math.sign(run)*(Math.abs(run)/steps/2-.03) *
        (y1>y0?-1:1)
      box(parent,u+(alongV?0:edge),y+.012,v+(alongV?edge:0),
        alongV?width-.15:.06,.025,alongV?.06:width-.15,0x9aa0a4,
        {rough:.45,metal:.55})
    }
    const slope = (y1-y0)/run
    solid((u0+u1)/2,(y0+y1)/2-.22,(v0+v1)/2,
      alongV?width:Math.abs(run),.44,alongV?Math.abs(run):width,
      {slope:alongV?slope:slope,yaw:alongV?0:Math.PI/2,tag:'subway'})
    // Stringers closing the step profile, handrails both sides.
    for (const side of [-1,1]) {
      const off = side*(width/2-.05)
      const stringer = box(parent,(u0+u1)/2+(alongV?off:0),(y0+y1)/2-.18,
        (v0+v1)/2+(alongV?0:off),alongV?.09:Math.hypot(run,y1-y0),
        .55,alongV?Math.hypot(run,y1-y0):.09,0,{surface:'concreteDark'})
      stringer.rotation[alongV?'x':'z'] = alongV
        ? Math.atan2(y0-y1,run) : Math.atan2(y1-y0,run)
      const rail = box(parent,(u0+u1)/2+(alongV?off:0),(y0+y1)/2+.95,
        (v0+v1)/2+(alongV?0:off),alongV?.06:Math.hypot(run,y1-y0),
        .06,alongV?Math.hypot(run,y1-y0):.06,0x8b939c,{rough:.4,metal:.65})
      rail.rotation[alongV?'x':'z'] = alongV
        ? Math.atan2(y0-y1,run) : Math.atan2(y1-y0,run)
      const posts = Math.max(2,Math.round(Math.abs(run)/1.9))
      for (let i=0;i<=posts;i++) {
        const k = i/posts
        box(parent,u0+(u1-u0)*k+(alongV?off:0),y0+(y1-y0)*k+.48,
          v0+(v1-v0)*k+(alongV?0:off),.05,.96,.05,0x3d454d,
          {rough:.45,metal:.6})
      }
    }
  }
  const wallRun = (parent,u,y,v,w,h,d,color=0x9aa0a3,surface=null,replace=null) =>
    box(parent,u,y,v,w,h,d,color,{collide:true,rough:.9,
      ...(surface?{surface}:{}),...(replace?{replace}:{})})

  // ---- Safety shell: a floor under everything and end walls, so no
  // gap in the layout can drop the player out of the world.
  {
    const seg = segment(0,0)
    box(seg.group,0,-32.6,8,LINE_END*2+40,.5,92,0,{collide:true,surface:'ballast'})
    for (const end of [-1,1])
      wallRun(seg.group,end*(LINE_END+8),(CEILING_Y+TRACK_Y)/2-1,0,1.2,7,26,0x3a3e42)
  }

  const tile = 0xb8bcc0, tileDark = 0x5b6167, accent = 0x2fbf71
  const commuters = [], rats = [], drips = [], puddles = [], signals = []

  // ---- Stations -------------------------------------------------
  for (const [index,su] of STATION_U.entries()) {
    const name = STATION_NAMES[index]
    const seg = segment(su,0)
    const g = seg.group
    const L = PLATFORM_LEN // platform length along u
    // Track bed, rails, sleepers.
    box(g,su,TRACK_Y-.15,0,L+8,.3,13,0,{collide:true,surface:'ballast'})
    for (const trackV of [-3.2,3.2]) {
      box(g,su,TRACK_Y+.02,trackV,L+8,.015,1.5,0x101216,
        {rough:.14,metal:.35})
    }
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,su,TRACK_Y+.16,trackV+railOff,L+8,.14,.09,0x8a929a,{rough:.38,metal:.8})
      for (let u=-L/2;u<=L/2;u+=2.4)
        box(g,su+u,TRACK_Y+.05,trackV,1.1,.09,2.1,0x3a2e24,{rough:.92})
      // Third rail with yellow guard.
      box(g,su,TRACK_Y+.28,trackV+(trackV<0?-1.35:1.35),L+8,.1,.16,0x9a7a24,{rough:.65})
    }
    // Platforms both sides, yellow edge, tactile strip.
    for (const side of [-1,1]) {
      const pv = side*7.6
      box(g,su,PLATFORM_Y-.35,pv,L,.7,5.4,0,{collide:true,surface:'floorPattern'})
      box(g,su,PLATFORM_Y+.015,side*5.02,L,.04,.16,0xd8d8d2,{rough:.85})
      box(g,su,PLATFORM_Y+.02,side*5.42,L,.05,.42,0xb98a1e,{rough:.85})
      box(g,su,PLATFORM_Y+.02,side*6.05,L,.05,.4,0,{surface:'tactile'})
      // Drainage slots in the platform edge face.
      for (let du=-44;du<=44;du+=8)
        box(g,su+du,PLATFORM_Y-.42,side*4.93,.7,.3,.05,0x14161a,{rough:.9})
      // Dark skirting + drainage channel along the wall base.
      box(g,su,PLATFORM_Y+.22,side*10.16,L,.44,.07,0x2c3034,{rough:.7})
      box(g,su,PLATFORM_Y+.012,side*9.95,L,.03,.3,0x22262a,{rough:.9})
      // Tiled back wall: pale mosaic above, dark grimy wainscot
      // below the chair rail, green tile band under the ceiling.
      wallRun(g,su,(PLATFORM_Y+CEILING_Y)/2,side*10.5,L,CEILING_Y-PLATFORM_Y,.6,tile,'tile')
      box(g,su,PLATFORM_Y+.62,side*10.17,L,1.24,.07,0,{surface:'tileDark'})
      box(g,su,PLATFORM_Y+1.27,side*10.15,L,.07,.1,0x24513c,{rough:.5,metal:.3})
      box(g,su,CEILING_Y-.28,side*10.16,L,.34,.07,0x1c1a17,{rough:.95})
      box(g,su,CEILING_Y-.72,side*10.15,L,.5,.08,0x1a5c3a,{rough:.38,metal:.12})
      for (let du=-42;du<=42;du+=12)
        box(g,su+du,(PLATFORM_Y+CEILING_Y)/2,side*10.14,.85,CEILING_Y-PLATFORM_Y,.09,0,
          {surface:'tileDark'})
      const nameTex = signTexture([name.toUpperCase(),'K LINE'])
      for (const du of [-36,0,36]) {
        // Mosaic tablet: dark tile frame proud of the wall.
        box(g,su+du,PLATFORM_Y+3.2,side*10.13,10.1,2.35,.08,0,{surface:'tileDark'})
        box(g,su+du,PLATFORM_Y+3.2,side*10.1,9.7,1.98,.06,0x2e6b4f,{rough:.55})
        sign(g,su+du,PLATFORM_Y+3.2,side*10.06,9.5,1.85,nameTex,side<0?0:Math.PI)
      }
      // Scuffed, patched platform edge paint.
      for (let du=-45;du<45;du+=6.3)
        box(g,su+du+((du*7)%3),PLATFORM_Y+.045,side*5.42,1.7,.012,.4,
          0x4c463c,{rough:.95})
      // Sourced ad frames (placed below) carry the wall; line map
      // clear of them at the platform end.
      sign(g,su+44.5,PLATFORM_Y+1.9,side*10.16,4.4,2.2,mapTexture(),side<0?0:Math.PI)
      // Benches, bins, columns.
      for (const du of [-34,-20,20,34]) {
        solid(su+du,PLATFORM_Y+.48,side*9.3,3.6,.95,.68,{tag:'prop'})
        for (const slat of [-.21,0,.21])
          box(g,su+du,PLATFORM_Y+.47,side*9.3+slat,3.6,.07,.17,0,{surface:'wood'})
        for (const slat of [.72,.95])
          box(g,su+du,PLATFORM_Y+slat,side*9.62,3.6,.16,.06,0,{surface:'wood'})
        place('benchRail',su+du,PLATFORM_Y,side*8.55,Math.PI/2)
        for (const leg of [-1.5,1.5])
          box(g,su+du+leg,PLATFORM_Y+.22,side*9.3,.12,.44,.55,0x2e3237,{metal:.5,rough:.5})
      }
      for (const du of [-22,22]) {
        const bin = new T.Mesh(unitCyl,mat(0x2e6b4f,.55,.35))
        bin.scale.set(.62,.95,.62); bin.position.set(su+du,PLATFORM_Y+.48,side*9.4)
        bin.frustumCulled = false; bin.userData.replace = 'bin'; g.add(bin)
        solid(su+du,PLATFORM_Y+.48,side*9.4,.62,.95,.62,{tag:'prop'})
        place(du<0?'recycling':'securityBin',su+du,PLATFORM_Y,side*9.4,
          side<0?0:Math.PI)
      }
      // Dirty-NY-station slices: grimy benches at the platform
      // ends (past the wooden ones), a dented trash can, and on
      // one side per station a wet-floor sign + cone pair.
      for (const du of [-39.5,39.5]) {
        solid(su+du,PLATFORM_Y+.46,side*9.35,3.4,.92,.66,{tag:'prop'})
        placeSlice('sliceBench',su+du,PLATFORM_Y,side*9.35,
          side<0?0:Math.PI)
      }
      solid(su+27.5,PLATFORM_Y+.42,side*9.55,.5,.85,.5,{tag:'prop'})
      placeSlice('sliceTrashcan',su+27.5,PLATFORM_Y,side*9.55,
        side<0?.4:Math.PI+.4)
      if (side === (index%2 ? 1 : -1)) {
        placeSlice('sliceWetSign',su+12.5,PLATFORM_Y,side*7.9,.5)
        placeSlice('sliceCone',su-13.5,PLATFORM_Y,side*7.7,.2)
      }
      // Metro-station slices: ribbed dustbin opposite the dirty
      // trash can, hanging sign frames between the wayfinding
      // signs, a black platform column clear of the riveted row.
      solid(su-27.5,PLATFORM_Y+.43,side*9.55,.55,.86,.55,{tag:'prop'})
      placeMetro('metroBin',su-27.5,PLATFORM_Y,side*9.55,
        side<0?.3:Math.PI+.3)
      for (const du of [-14,14])
        placeMetro('metroSign',su+du,CEILING_Y-2.45,side*7.6,Math.PI/2)
      solid(su+7,PLATFORM_Y+2.35,side*8.9,.6,4.7,.6,{tag:'prop'})
      placeMetro('metroColumn',su+7,PLATFORM_Y,side*8.9,0,1,.68)
      for (let du=-42;du<=42;du+=14) {
        box(g,su+du,(PLATFORM_Y+CEILING_Y)/2,side*8.9,.55,CEILING_Y-PLATFORM_Y,.55,
          0,{collide:true,surface:'greenMetal',replace:'column'})
        box(g,su+du,PLATFORM_Y+.3,side*8.9,.64,.6,.64,0x23272c,
          {rough:.62,metal:.35,replace:'column'})
        box(g,su+du,PLATFORM_Y+1.02,side*8.9,.62,.16,.62,0xc9a227,
          {rough:.6,replace:'column'})
        // Riveted CGTrader column, stretched to the ceiling.
        place('column',su+du,PLATFORM_Y,side*8.9,0,1.15,
          (CEILING_Y-PLATFORM_Y)/4.02)
        place('platformNumber',su+du,PLATFORM_Y+2.6,side*8.58,
          side<0?0:Math.PI)
      }
      // Hanging wayfinding signs.
      const exitTex = signTexture(['EXIT ↑','to street'],{accent:'#f2c230'})
      const dirTex = signTexture([side<0?'← Harbor':'Foundry →','K LINE trains'])
      for (const [du,w,tex] of [[-28,5.4,exitTex],[28,5.4,exitTex],[0,6.4,dirTex]]) {
        box(g,su+du,CEILING_Y-.95,side*7.6,w,1.3,.09,0x14181d,{rough:.5,metal:.3})
        sign(g,su+du,CEILING_Y-.95,side*7.6+.06,w-.15,1.18,tex,0)
        sign(g,su+du,CEILING_Y-.95,side*7.6-.06,w-.15,1.18,tex,Math.PI)
        for (const rod of [-w/2+.5,w/2-.5])
          box(g,su+du+rod,CEILING_Y-.16,side*7.6,.05,.34,.05,0x3a3f45,{metal:.6,rough:.4})
      }
      // Sourced props along the wall / platform edge.
      place('clock',su-18,CEILING_Y,side*7.6,Math.PI/2)
      place('timetable',su+16,PLATFORM_Y+1.7,side*10.18,side<0?0:Math.PI)
      place('plunger',su-6,PLATFORM_Y+1.5,side*10.1,side<0?0:Math.PI)
      place('trackPhone',su+38,PLATFORM_Y+1.4,side*10.05,side<0?0:Math.PI)
      place('carStop',su+44,PLATFORM_Y,side*5.6,-Math.PI/2)
      place('suitcase',su-16.5,PLATFORM_Y,side*8.7,rand(0,3))
      for (const du of [-24,24])
        place('adFrame',su+du,PLATFORM_Y+.9,
          side*10.12,side>0?Math.PI/2:-Math.PI/2)
      for (let du=-36;du<=36;du+=12)
        place('lightPanel',su+du,CEILING_Y-.08,side*7.6,0,1.65,.5)
    }
    // Ceiling with light strips, pipes, cable trays.
    box(g,su,CEILING_Y+.3,0,L+8,.6,22,0,{collide:true,surface:'tinRoof'})
    // Steel beams across the vault and a central ventilation duct.
    for (let du=-44;du<=44;du+=11)
      box(g,su+du,CEILING_Y-.22,0,.42,.44,21.4,0x3d454d,{rough:.55,metal:.5})
    box(g,su,CEILING_Y-.45,0,L,.85,2.4,0x596066,{rough:.52,metal:.55})
    for (let du=-45;du<=45;du+=7.5)
      box(g,su+du,CEILING_Y-.45,0,.14,.92,2.48,0x3d434a,{rough:.5,metal:.6})
    for (const v of [-4.6,4.6]) {
      box(g,su,CEILING_Y-.32,v,L,.12,.3,0x22262b,{rough:.75})
      box(g,su,CEILING_Y-.46,v,L,.09,.09,0x7a4a2c,{rough:.65,metal:.3})
    }
    for (let du=-40;du<=40;du+=10)
      box(g,su+du,CEILING_Y-.9,0,2.2,.06,1.8,0x2c3034,{rough:.7,metal:.3})
    for (const v of [-7.6,7.6]) {
      box(g,su,CEILING_Y-.05,v,L,.09,.62,0x2c3034,{rough:.5,metal:.4})
      box(g,su,CEILING_Y-.11,v,L,.05,.4,0xf5e8c8,{emissive:0xe8d9ae,rough:.4})
    }
    for (const v of [-9.6,9.6]) {
      const pipe = new T.Mesh(unitCyl,mat(0x4a5058,.5,.55))
      pipe.scale.set(.22,L,.22); pipe.rotation.z = Math.PI/2
      pipe.position.set(su,CEILING_Y-.42,v); pipe.frustumCulled = false; g.add(pipe)
    }
    for (const du of [-36,-12,12,36])
      addLight(seg,su+du,CEILING_Y-.8,0,{color:0xffe9c8,intensity:76,dist:46,decay:1.78})
    // End walls with tunnel mouths (gap in the middle for tracks).
    for (const end of [-1,1]) {
      for (const side of [-1,1])
        wallRun(g,su+end*(L/2+2),(PLATFORM_Y+CEILING_Y)/2,side*8.6,1.2,
          CEILING_Y-PLATFORM_Y,4.4,tileDark,'tileDark')
      box(g,su+end*(L/2+2),CEILING_Y-.35,0,1.2,.7,13.4,0,
        {collide:true,surface:'tileDark'})
      place('dangerSign',su+end*(L/2-1),PLATFORM_Y,5.9,
        end>0?-Math.PI/2:Math.PI/2)
      // Signal heads flanking the tunnel mouth.
      for (const side of [-1,1]) {
        box(g,su+end*(L/2+1.2),PLATFORM_Y+2.5,side*6.1,.18,.95,.36,
          0x14181d,{rough:.5,metal:.4})
        const lamp = (y,color) => {
          const m = new T.Mesh(unitCyl,new T.MeshStandardMaterial({
            color:0x1a1a1a,roughness:.35,emissive:color,emissiveIntensity:0}))
          m.scale.set(.17,.06,.17); m.rotation.z = Math.PI/2
          m.position.set(su+end*(L/2+.95),y,side*6.1)
          m.frustumCulled = false; g.add(m); return m.material
        }
        signals.push({u:su+end*(L/2+1),side,
          red:lamp(PLATFORM_Y+2.72,0xff2a1e),
          green:lamp(PLATFORM_Y+2.28,0x2fe07a)})
      }
    }

    // ---- Mezzanine + entrance stair (v+ side) ----
    const mz = segment(su,18)
    const mg = mz.group
    box(mg,su,MEZZ_Y-.25,17,44,.5,15,0,{collide:true,surface:'floorTiles'})
    box(mg,su,CEILING_Y+1.9,17,44,.5,15,0,{collide:true,surface:'tinRoof'})
    for (const side of [-1,1])
      wallRun(mg,su+side*22,(MEZZ_Y+CEILING_Y+1.9)/2,17,.6,6.6,15,tile,'tile')
    // Back wall with a gap where the entrance stair comes down.
    for (const side of [-1,1])
      wallRun(mg,su+side*12.5,(MEZZ_Y+CEILING_Y+1.9)/2,24.3,19,6.6,.6,tile,'tile')
    // Opening wall toward the platform with stair + bridge gaps.
    for (const [cu,w] of [[su-18.25,7.5],[su-6.5,6],[su+6.5,6],[su+18.25,7.5]])
      wallRun(mg,cu,(MEZZ_Y+CEILING_Y+1.9)/2,9.8,w,6.6,.6,tile,'tile')
    // Stairs mezzanine -> platform (both platforms via a bridge).
    for (const du of [-12,12]) {
      flight(mg,su+du,9.8,MEZZ_Y,su+du,5.6,PLATFORM_Y,4.6)
      // Bridge over the tracks at mezzanine level between stairs.
    }
    box(mg,su,MEZZ_Y-.2,0,7,.4,11,0,{collide:true,surface:'concreteDark'})
    for (const du of [-3.2,-1.6,0,1.6,3.2])
      box(mg,su+du,MEZZ_Y-.62,0,.34,.45,11,0x2e343a,{rough:.55,metal:.55})
    for (const side of [-1,1])
      box(mg,su,MEZZ_Y-.45,side*5.4,7,.5,.3,0x2e343a,{rough:.55,metal:.55})
    box(mg,su,MEZZ_Y-.2,7.6,7,.4,4.6,0,{collide:true,surface:'concreteDark'})
    for (const side of [-1,1]) {
      // Glass parapet with a steel handrail over the tracks.
      const glass = box(mg,su+side*3.4,MEZZ_Y+.55,0,.05,1.05,11,0x9fc4cc,
        {rough:.12,metal:.1})
      glass.material = new T.MeshStandardMaterial({color:0x8fb8c4,
        roughness:.12,metalness:.1,transparent:true,opacity:.32,
        envMap:subwayEnv,envMapIntensity:1})
      box(mg,su+side*3.4,MEZZ_Y+1.12,0,.12,.07,11,0xc7ccd4,{rough:.3,metal:.8})
      solid(su+side*3.4,MEZZ_Y+.55,0,.14,1.1,11,{tag:'prop'})
    }
    // Bulkhead sealing the gap between station ceiling and
    // mezzanine ceiling, so the surface never shows through.
    box(mg,su,(CEILING_Y+CEILING_Y+1.9)/2+.4,10.6,46,2.6,.5,0,
      {collide:true,surface:'tile'})
    flight(mg,su,-5.6,MEZZ_Y,su,-9.8,PLATFORM_Y,4.6)
    // Fare line: two sourced RetroStyleGames flap-gate rows
    // (5.51 m each, four passages apiece, mirrored so the end
    // cabinets meet at the centre), fenced to both walls with one
    // wide gate. The procedural cabinets below are the fallback
    // until the asset chunk lands and carry the colliders either
    // way; passages are walkable, cabinets and fences collide.
    const fareV = 19.5
    // Rows offset so a passage, not a cabinet, sits on the stair
    // axis (su): cabinet centres at +-0.605, passage between them.
    place('fareGate',su-2.155,MEZZ_Y,fareV,Math.PI/2)
    place('fareGate',su+3.365,MEZZ_Y,fareV,-Math.PI/2)
    const cabinetU = [-4.745,-3.365,-1.985,-.605,.605,1.985,3.365,4.745,5.955]
    for (const [i,du] of cabinetU.entries()) {
      const tu = su+du
      box(mg,tu,MEZZ_Y+.47,fareV,.38,.94,1.7,0xaab2ba,
        {collide:true,rough:.32,metal:.75,replace:'fareGate'})
      box(mg,tu,MEZZ_Y+.96,fareV,.38,.05,1.7,0x39424d,
        {rough:.4,metal:.5,replace:'fareGate'})
      box(mg,tu+.2,MEZZ_Y+.72,fareV,.02,.14,1.5,0x1e7a4d,
        {rough:.5,replace:'fareGate'})
      box(mg,tu,MEZZ_Y+.8,fareV+.87,.2,.16,.04,0x2fbf71,
        {emissive:0x1d7a4a,replace:'fareGate'})
      if (i<cabinetU.length-1) {
        const pu = tu+(cabinetU[i+1]-du)/2
        const hub = new T.Mesh(unitCyl,mat(0x39424d,.4,.6))
        hub.scale.set(.17,.14,.17); hub.rotation.z = Math.PI/2
        hub.position.set(pu,MEZZ_Y+.68,fareV+.1)
        hub.frustumCulled = false; hub.userData.replace = 'fareGate'
        mg.add(hub)
        for (let arm=0;arm<3;arm++) {
          const bar = box(mg,pu,MEZZ_Y+.68,fareV+.1,.045,.045,.85,
            0xb9c0c8,{rough:.32,metal:.8,replace:'fareGate'})
          bar.rotation.x = arm*Math.PI*2/3+.5
        }
        if (i%2===0)
          place(index===1&&i===6?'validatorDirty':'validator',
            pu,MEZZ_Y,fareV+1.25,0)
      }
    }
    for (const [cu,w] of [[su-13.2,16.6],[su+11.2,10.18]]) {
      // Stainless fence: rails and vertical bars, see-through.
      box(mg,cu,MEZZ_Y+1.12,fareV,w,.07,.09,0xc7ccd4,{rough:.3,metal:.8})
      box(mg,cu,MEZZ_Y+.55,fareV,w,.05,.06,0x9aa3ad,{rough:.35,metal:.75})
      box(mg,cu,MEZZ_Y+.08,fareV,w,.05,.06,0x9aa3ad,{rough:.35,metal:.75})
      solid(cu,MEZZ_Y+.55,fareV,w,1.1,.12,{tag:'prop'})
      for (let du=-w/2+.3;du<w/2;du+=.55)
        box(mg,cu+du,MEZZ_Y+.56,fareV,.04,1.12,.04,0x8b939c,{rough:.4,metal:.7})
    }
    // Wide gate gap on the east side, marked with a green arrow.
    sign(mg,su+17.6,MEZZ_Y+2.2,fareV,3.4,.85,
      signTexture(['GATE →'],{accent:'#2fbf71'}),0)
    sign(mg,su+17.6,MEZZ_Y+2.2,fareV,3.4,.85,
      signTexture(['← GATE'],{accent:'#2fbf71'}),Math.PI)
    placeSlice('sliceWetSign',su-6.5,MEZZ_Y,14.6,-.4)
    placeSlice('sliceCone',su+9.5,MEZZ_Y,15.2,.9)
    // Metro-station slices on the mezzanine: mosaic tile panels
    // flanking the wall ads, a dustbin by the fare line, black
    // columns either side of the clock.
    for (const du of [-16,16])
      placeMetro('metroTile',su+du,MEZZ_Y,24.25,Math.PI,.45)
    solid(su+12.5,MEZZ_Y+.43,14.6,.55,.86,.55,{tag:'prop'})
    placeMetro('metroBin',su+12.5,MEZZ_Y,14.6,-.4)
    for (const du of [-7,7]) {
      solid(su+du,MEZZ_Y+1.65,17,.6,3.3,.6,{tag:'prop'})
      placeMetro('metroColumn',su+du,MEZZ_Y,17,0,1,.48)
    }
    place('ticketBin',su-15.5,MEZZ_Y,20.6,0)
    place('ticketBin',su+15.5,MEZZ_Y,20.6,Math.PI)
    place('clock',su,CEILING_Y+1.65,17,Math.PI/2)
    place('wallAd',su-8,MEZZ_Y+1.9,23.9,Math.PI)
    place('wallAd',su+8,MEZZ_Y+1.9,23.9,Math.PI)
    place('recycling',su-19.5,MEZZ_Y,13,Math.PI/2)
    place('securityBin',su+19.5,MEZZ_Y,13,-Math.PI/2)
    for (let du=-18;du<=18;du+=9)
      place('lightPanel',su+du,CEILING_Y+1.58,17,0,1.65,.5)
    // Wainscot + grime lines so the mezzanine walls read as one
    // tiled room with the platforms, floor joints over the concrete.
    for (const v of [9.62,24.42]) {
      box(mg,su,MEZZ_Y+.62,v,44,1.24,.07,0,{surface:'tileDark'})
      box(mg,su,MEZZ_Y+1.27,v,44,.07,.1,0x24513c,{rough:.5,metal:.3})
    }
    for (let du=-20;du<=20;du+=5)
      box(mg,su+du,MEZZ_Y+.012,17,.05,.02,15,0x35322c,{rough:.95})
    for (const v of [12,17,22])
      box(mg,su,MEZZ_Y+.012,v,44,.02,.05,0x35322c,{rough:.95})
    // Newsstand: shuttered kiosk with magazine racks, the classic
    // mezzanine furniture. Merged boxes, one collider.
    {
      const kx = su-18.6, kv = 15.2
      solid(kx,MEZZ_Y+1.25,kv,3.4,2.5,1.6,{tag:'prop'})
      box(mg,kx,MEZZ_Y+1.05,kv,3.4,2.1,1.6,0x2c3034,{rough:.6,metal:.35})
      box(mg,kx,MEZZ_Y+2.32,kv,3.7,.42,1.9,0x1e7a4d,{emissive:0x0d4d2e,rough:.5})
      sign(mg,kx,MEZZ_Y+2.32,kv+.97,3.5,.38,
        signTexture(['NEWS · COFFEE'],{h:160}),0)
      for (let row=0;row<3;row++)
        for (let i=0;i<9;i++)
          box(mg,kx-1.35+i*.34,MEZZ_Y+.55+row*.52,kv+.84,.28,.44,.05,
            [0x8f1020,0x0b5e7a,0xb98a1e,0x14532d,0x8f1d57,0xd8d2c2][(i+row*3)%6],
            {rough:.8})
      box(mg,kx,MEZZ_Y+.18,kv+.95,3.2,.36,.5,0x4a3a28,{rough:.8})
    }
    // Blade signs over the fare line, readable from the stair.
    for (const du of [-9,9]) {
      const tex = signTexture([du<0?'Trains':'Exit'],{h:192})
      box(mg,su+du,MEZZ_Y+2.85,19.5,.07,.72,2.6,0x0a0a0c,{rough:.5})
      sign(mg,su+du+.045,MEZZ_Y+2.85,19.5,2.5,.64,tex,Math.PI/2)
      sign(mg,su+du-.045,MEZZ_Y+2.85,19.5,2.5,.64,tex,-Math.PI/2)
      box(mg,su+du,CEILING_Y+1.45,19.5,.05,.5,.05,0x3a3f45,{metal:.6,rough:.4})
    }
    // Ticket machines, map, signs, ads on the mezzanine. The
    // sourced RetroStyleGames vending machines replace the
    // procedural boxes (which stay as fallback + colliders).
    for (const du of [-18,-15.6,15.6,18]) {
      place('ticketMachine',su+du,MEZZ_Y,23.55,Math.PI/2)
      box(mg,su+du,MEZZ_Y+.85,23.6,1.15,1.7,.7,0x39424d,
        {collide:true,rough:.42,metal:.5,replace:'ticketMachine'})
      box(mg,su+du-.12,MEZZ_Y+1.28,23.22,.62,.55,.05,0x9fd8ff,
        {emissive:0x2d5e7e,rough:.25,replace:'ticketMachine'})
      box(mg,su+du+.38,MEZZ_Y+1.05,23.22,.16,.3,.05,0x14181d,
        {rough:.5,replace:'ticketMachine'})
      box(mg,su+du,MEZZ_Y+.42,23.22,.7,.08,.05,0x14181d,
        {rough:.6,replace:'ticketMachine'})
    }
    sign(mg,su,MEZZ_Y+3.1,23.95,13,2.6,signTexture([name.toUpperCase()+' STATION','K LINE']),Math.PI)
    // Line map on the west wall, canvas ad on the east wall: the
    // back wall already carries sourced ad frames + ticket machines.
    sign(mg,su-21.65,MEZZ_Y+2.2,17,6.4,3.2,mapTexture(),Math.PI/2)
    sign(mg,su+21.65,MEZZ_Y+2.1,17,5.6,2.1,adTexture(index+3),-Math.PI/2)
    for (const v of [13.5,20.5]) {
      box(mg,su,CEILING_Y+1.62,v,40,.09,.62,0x2c3034,{rough:.5,metal:.4})
      box(mg,su,CEILING_Y+1.56,v,40,.05,.4,0xf5e8c8,{emissive:0xe8d9ae,rough:.4})
    }
    for (const du of [-14,14]) {
      solid(su+du,MEZZ_Y+.48,11.6,3.6,.95,.68,{tag:'prop'})
      for (const slat of [-.21,0,.21])
        box(mg,su+du,MEZZ_Y+.47,11.6+slat,3.6,.07,.17,0,{surface:'wood'})
      for (const slat of [.72,.95])
        box(mg,su+du,MEZZ_Y+slat,11.28,3.6,.16,.06,0,{surface:'wood'})
      for (const leg of [-1.5,1.5])
        box(mg,su+du+leg,MEZZ_Y+.22,11.6,.12,.44,.55,0x2e3237,{metal:.5,rough:.5})
    }
    for (const [i,du] of [-7.5,-6.6,17.2].entries())
      box(mg,su+du,MEZZ_Y+.45,21.3,.75,.9,.55,
        [0x8f1020,0x0b5e7a,0xb98a1e][i],{collide:true,rough:.55,metal:.3})
    for (const du of [-14,0,14])
      addLight(mz,su+du,CEILING_Y+1.1,17,{color:0xffe9c8,intensity:60,dist:42,decay:1.78})
    // Entrance stair: mezzanine up to the street, two flights with a
    // landing, inside a walled shaft.
    flight(mg,su,23.8,MEZZ_Y,su,31.5,-23.2,5.2)
    box(mg,su,-23.45,32.6,5.6,.5,2.4,0,{collide:true,surface:'floorTiles'})
    flight(mg,su,33.6,-23.2,su,40.5,SIDEWALK_Y,5.2)
    for (const side of [-1,1])
      wallRun(mg,su+side*2.35,-23.4,32,.55,8.6,19,tileDark,'tile')
    box(mg,su,-19.7,28.5,6.4,.5,11,0,{collide:true,surface:'tinRoof'})
    box(mg,su,-19.85,37.5,3.6,.07,.5,0xfff3d0,{emissive:0xffe9b8,rough:.4})
    for (const side of [-1,1])
      box(mg,su+side*2.04,-21.3,33,.05,.09,12,0xfff3d0,
        {emissive:0xffe9b8,rough:.4})
    sign(mg,su,-20.6,39.6,3.4,.8,
      signTexture(['EXIT ↑'],{accent:'#f2c230',h:192}),Math.PI)
    const exitTex2 = signTexture(['EXIT ↑','to street'],{accent:'#f2c230'})
    sign(mg,su,MEZZ_Y+3.4,24.6,5.4,1.25,exitTex2,0)
    sign(mg,su,MEZZ_Y+3.4,24.6,5.4,1.25,exitTex2,Math.PI)
    // Shaft dressing: ads on both walls, landing nosing, centre rail.
    for (const side of [-1,1]) {
      sign(mg,su+side*2.58,-24.4,31,3.2,1.2,adTexture(index+side+4),
        side<0?Math.PI/2:-Math.PI/2)
      box(mg,su+side*2.58,-22.2,34,.06,.3,9,0x1e7a4d,{emissive:0x0d4d2e,rough:.5})
    }
    box(mg,su,-23.18,31.55,5.4,.05,.3,0xb98a1e,{rough:.85})
    box(mg,su,-19.6,36.8,.07,.07,8.2,0xc7ccd4,{rough:.3,metal:.8})
      .rotation.x = Math.atan2(SIDEWALK_Y+23.2,6.9)

    // Surface kiosk: railed stair head, green globe lamps, SUBWAY sign.
    buildEntrance(su,40.5,name.toUpperCase(),accent)
    // Commuters on both platforms + mezzanine.
    for (let i=0;i<7;i++) {
      const side = i%2?1:-1
      commuters.push(makeCommuter(su+rand(-40,40),side*rand(6.9,9.2),PLATFORM_Y,su))
    }
    commuters.push(makeCommuter(su+rand(-16,16),rand(13,17),MEZZ_Y,su))
    // Rats along the track bed, drips + puddles on the platform.
    for (let i=0;i<3;i++) rats.push(makeRat(su+rand(-44,44),pick([-4.55,4.55]),TRACK_Y+.12))
    for (let i=0;i<3;i++) {
      const side = i%2?1:-1
      drips.push({u:su+rand(-38,38),v:side*rand(6,9.4),y:CEILING_Y-.2,
        floor:PLATFORM_Y,phase:Math.random()})
      const puddle = new T.Mesh(unitCyl,new T.MeshStandardMaterial({
        color:0x1e2833,roughness:.07,metalness:.05,
        envMap:subwayEnv,envMapIntensity:.45}))
      puddle.scale.set(rand(.45,.85),.03,rand(.32,.55))
      puddle.position.set(su+rand(-38,38),PLATFORM_Y+.035,side*rand(6.2,9.2))
      puddle.frustumCulled = false; g.add(puddle); puddles.push(puddle)
    }
    await tick('subway:station:'+name)
  }

  // Flush NYC entrance: a railed stairwell cut into the pavement
  // strip, long axis along the street, 3.44 m wide overall so it
  // sits inside a 4 m pavement with kerb and building line clear
  // (ENTRANCE_EXTENT is the sampled ground truth). The sourced
  // CGTrader entrance assembly (green balustrade, twin globe
  // lamps, sign board, granite kerb, scaled x1.47)
  // dresses the -u side and far end; the +u side keeps the
  // procedural balustrade (the source model is a building-side
  // entrance with a plain kerb there). Procedural rails/globe/sign
  // on the sourced side are the fallback until the chunk lands.
  // No gantry, no apron slab, nothing in the carriageway.
  function buildEntrance(u,vTop,label,color) {
    const g = new T.Group(); surface.add(g)
    entranceGroups.push({group:g,u,v:vTop})
    const Y = SIDEWALK_Y
    // Sourced span at x1.47: u ±1.72, vTop-7.2..vTop-.15 (far
    // sign board on the far rail line, globes inset from the head).
    place('entrance',u,Y+.07,vTop-.15,0,1.47,null,g)
    // Flush pavement frame: concrete border strips level with the
    // sidewalk (top +12 mm) with sawn joint grooves, so the cut
    // reads as part of the pavement panel it sits in. Side strips
    // run from the sourced kerb line out to the frame edge.
    for (const side of [-1,1])
      box(g,u+side*1.5,Y+.006,vTop-3.4,.44,.024,8.5,0,{surface:'pavement'})
    box(g,u,Y+.006,vTop+1.05,3.44,.024,.9,0,{surface:'pavement'})
    box(g,u,Y+.006,vTop-7.85,3.44,.024,.9,0,{surface:'pavement'})
    for (const side of [-1,1]) for (let i=0;i<4;i++)
      box(g,u+side*1.5,Y+.02,vTop-6.6+i*2.1,.44,.008,.035,0x3a3835,{rough:.95})
    // Tactile warning strip across the head of the stair.
    box(g,u,Y+.018,vTop+.38,2.9,.016,.42,0,{surface:'tactile'})
    // The opening itself: shallow sloped inset wearing the painted
    // stairwell (stairwellTexture), tiled cheeks closing the wedge.
    const inset = new T.Mesh(new T.PlaneGeometry(2.9,7.35),
      new T.MeshStandardMaterial({map:stairwellTexture(),roughness:.92,
        side:T.DoubleSide,envMap:subwayEnv,envMapIntensity:.12}))
    inset.rotation.x = -Math.PI/2+.026
    inset.position.set(u,Y+.115,vTop-3.52)
    g.add(inset)
    for (const side of [-1,1]) {
      const cheek = box(g,u+side*1.5,Y+.06,vTop-3.52,.1,.24,7.35,0,
        {surface:'tileDark'})
      cheek.rotation.x = .026
    }
    // First real tread at the head, worn nosing strip on it.
    box(g,u,Y-.02,vTop+.12,2.9,.16,.5,0,{surface:'pavement'})
    box(g,u,Y+.065,vTop-.08,2.9,.02,.07,0xd8d2c2,{rough:.6})
    // Colliders on the sourced lines: balustrade (-u) and granite
    // kerb (+u), so the opening cannot be entered from the side
    // whichever version is drawn.
    solid(u-1.55,Y+.55,vTop-3.4,.34,1.1,7.6,{tag:'prop'})
    solid(u+1.5,Y+.25,vTop-3.4,.44,.5,7.6,{tag:'prop'})
    // Granite kerb + green balustrade on the shaft line; colliders
    // match. Balusters at NYC spacing, ball-finial corner posts.
    const rail = (x,z,len,alongV,replace=null) => {
      box(g,x,Y+.07,z,alongV?.34:len,.14,alongV?len:.34,0x4b4a48,
        {collide:true,rough:.82,replace})
      const n = Math.max(2,Math.round(len/.34))
      for (let i=0;i<=n;i++) {
        const t = -len/2+len*i/n
        box(g,x+(alongV?0:t),Y+.55,z+(alongV?t:0),.045,.82,.045,
          0x24513c,{rough:.48,metal:.5,replace})
      }
      box(g,x,Y+.99,z,alongV?.09:len,.07,alongV?len:.09,0x2e6b4f,
        {rough:.42,metal:.55,replace})
      box(g,x,Y+.16,z,alongV?.06:len,.05,alongV?len:.06,0x24513c,
        {rough:.48,metal:.5,replace})
    }
    // -u rail and far-end rail are sourced; +u rail stays.
    rail(u-1.55,vTop-3.4,7.6,true,'entrance')
    rail(u+1.55,vTop-3.4,7.6,true)
    rail(u,vTop-7.2,3.44,false,'entrance')
    for (const [px,pz] of [[-1.55,-7.2],[1.55,-7.2],[-1.55,.4],[1.55,.4]]) {
      const replace = px<0?'entrance':null
      box(g,u+px,Y+.52,vTop+pz,.13,1.04,.13,0x1f4634,
        {rough:.45,metal:.55,replace})
      const ball = new T.Mesh(unitSphere,mat(0x2e6b4f,.42,.55))
      ball.scale.setScalar(.095); ball.position.set(u+px,Y+1.1,vTop+pz)
      ball.frustumCulled = false; ball.userData.replace = replace
      g.add(ball)
    }
    // Centre handrail over the flight, following the inset slope
    // then dropping away where the real stair takes over.
    const hand = box(g,u,Y+.58,vTop-2.2,.06,.06,4.6,0x8b939c,
      {rough:.38,metal:.7})
    hand.rotation.x = .10
    for (const dz of [-.4,-2.2,-4])
      box(g,u,Y+.42,vTop+dz,.05,.72,.05,0x24513c,{rough:.48,metal:.5})
    // Globe lamp + sign blade: procedural fallback for the sourced
    // twin globe lamps and sign board. Green = entrance open
    // around the clock (amber for the emergency exits; the sourced
    // globes are green either way, the beacon/sign keep amber).
    const poleX = u-1.55, poleZ = vTop+1.05
    const pole = new T.Mesh(unitCyl,mat(0x1d2126,.45,.6))
    pole.scale.set(.13,3.4,.13); pole.position.set(poleX,Y+1.7,poleZ)
    pole.frustumCulled = false; pole.userData.replace = 'entrance'
    g.add(pole)
    solid(poleX,Y+1.7,poleZ,.26,3.4,.26,{tag:'prop'})
    const collar = new T.Mesh(unitCyl,mat(0x24513c,.48,.5))
    collar.scale.set(.24,.5,.24); collar.position.set(poleX,Y+.25,poleZ)
    collar.frustumCulled = false; collar.userData.replace = 'entrance'
    g.add(collar)
    const globe = new T.Mesh(unitSphere,
      mat(color===0xf2c230?0xd9a41e:0x1fae5f,.28,0,
        color===0xf2c230?0xb97f0e:0x128a48))
    globe.scale.setScalar(.21); globe.position.set(poleX,Y+3.62,poleZ)
    globe.frustumCulled = false; globe.userData.replace = 'entrance'
    g.add(globe)
    box(g,poleX,Y+3.36,poleZ,.3,.12,.3,0x1d2126,
      {rough:.45,metal:.6,replace:'entrance'})
    const tex = signTexture(['SUBWAY',label],{h:300,
      accent:color===0xf2c230?'#f2c230':'#2fbf71'})
    box(g,poleX,Y+2.62,poleZ-.98,.07,.62,1.85,0x0a0a0c,
      {rough:.5,replace:'entrance'})
    for (const s of [1,-1]) {
      const blade = sign(g,poleX+s*.045,Y+2.62,poleZ-.98,1.78,.55,tex,
        s*Math.PI/2)
      if (blade) blade.userData.replace = 'entrance'
    }
    // Station name across the sourced sign board at the far end,
    // facing the street head so it reads on approach. Drawn always;
    // slim posts from the far rail carry it, so without the sourced
    // board it reads as a mounted sign, not one floating over the
    // rail (with the board they sit behind it).
    for (const sd of [-1,1])
      box(g,u+sd*1.25,Y+1.58,vTop-7.05,.07,1.3,.07,0x1f4634,
        {rough:.45,metal:.55})
    sign(g,u,Y+2.17,vTop-6.94,2.8,1.45,
      signTexture(['SUBWAY',label],{h:384,
        accent:color===0xf2c230?'#f2c230':'#2fbf71'}),0)
    // Beacon so entrances read from the air; map markers + HUD do
    // the rest, so it stays faint and narrow.
    const beam = new T.Mesh(new T.CylinderGeometry(.25,.25,30,10,1,true),
      new T.MeshBasicMaterial({color,transparent:true,opacity:.03,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
    beam.position.set(u,Y+15,vTop-.5)
    g.add(beam)
  }

  await tick('subway:stations')
  // ---- Tunnels between stations + stubs + emergency exits -------
  // Tunnel between the 96 m station boxes and the end stubs.
  const tunnelSpans = [[-LINE_END,STATION_U[0]-48],[STATION_U[0]+48,-48],
    [48,STATION_U[2]-48],[STATION_U[2]+48,LINE_END]]
  for (const [u0,u1] of tunnelSpans) {
    const seg = segment((u0+u1)/2,0), g = seg.group
    const len = u1-u0, cu = (u0+u1)/2
    box(g,cu,TRACK_Y-.15,0,len,.3,13,0,{collide:true,surface:'ballast'})
    for (const trackV of [-3.2,3.2]) {
      for (const railOff of [-.72,.72])
        box(g,cu,TRACK_Y+.16,trackV+railOff,len,.14,.09,0x8a929a,{rough:.38,metal:.8})
      for (let u=u0+1;u<u1;u+=2.2)
        box(g,u,TRACK_Y+.05,trackV,1.1,.09,2.1,0x3a2e24,{rough:.92})
      // Third rail on insulator pots, yellow guard board.
      box(g,cu,TRACK_Y+.3,trackV+(trackV<0?-1.35:1.35),len,.09,.14,0x8a8f96,{rough:.35,metal:.7})
      box(g,cu,TRACK_Y+.42,trackV+(trackV<0?-1.35:1.35),len,.05,.3,0x8a6a1c,{rough:.8})
      for (let u=u0+3;u<u1;u+=6)
        box(g,u,TRACK_Y+.14,trackV+(trackV<0?-1.35:1.35),.18,.28,.18,0x2c2620,{rough:.9})
    }
    // Raised ballast shoulders either side of the tracks.
    for (const side of [-1,1])
      box(g,cu,TRACK_Y-.04,side*4.85,len,.2,1.1,0,{surface:'ballast'})
    // Side walkways so the tunnel is walkable clear of the trains.
    for (const side of [-1,1]) {
      box(g,cu,-30.95,side*5.9,len,.5,1.9,0,{collide:true,surface:'stone'})
      box(g,cu,-30.68,side*5.15,len,.06,.13,0xcacac2,{rough:.85})
      // Cable tray + conduit runs and a walkway handrail: the
      // lining replaces the upper wall, these stay in front of it.
      box(g,cu,-27.35,side*6.82,len,.07,.42,0x2c3034,{rough:.6,metal:.5})
      box(g,cu,-27.22,side*6.78,len,.09,.09,0x17191c,{rough:.8})
      box(g,cu,-27.5,side*6.78,len,.07,.07,0x7a4a2c,{rough:.65,metal:.3})
      box(g,cu,-28.15,side*6.86,len,.13,.13,0x596066,{rough:.45,metal:.6})
      box(g,cu,-29.72,side*6.62,len,.06,.06,0x7d858e,{rough:.42,metal:.65})
      for (let u=u0+4;u<u1;u+=8)
        box(g,u,-30.2,side*6.62,.06,.95,.06,0x6b7280,{rough:.45,metal:.6})
      // Damp stains bleeding down the retaining wall, panel seams,
      // and refuge niches with a dark recess every 32 m.
      for (let u=u0+9;u<u1;u+=17)
        box(g,u,-29.9,side*6.78,1.1,2.2,.04,0x1f2226,{rough:.97})
      for (let u=u0+4;u<u1;u+=8)
        box(g,u,-30.2,side*6.79,.07,2.7,.04,0x26292e,{rough:.95})
      for (let u=u0+20;u<u1-8;u+=32) {
        box(g,u,-29.55,side*6.8,1.7,2.3,.06,0x101216,{rough:.97})
        box(g,u,-28.32,side*6.78,1.9,.16,.08,0x3d434a,{rough:.6,metal:.4})
        box(g,u,-29.0,side*6.75,.5,.34,.04,0xd8e4da,{emissive:0x2c4034,rough:.4})
      }
      // Retaining wall under the walkway stays; the upper wall is
      // replaced by the corrosed tunnel lining when it loads.
      wallRun(g,cu,-30.2,side*7.1,len,2.7,.6,0x565b60,'asphalt')
      wallRun(g,cu,(CEILING_Y-28.85)/2,side*7.1,len,CEILING_Y+28.85,.6,
        0x565b60,'concreteDark','tunnelShell')
      box(g,cu,CEILING_Y-1.1,side*6.72,len,.16,.16,0x22262b,
        {rough:.7,replace:'tunnelShell'})
      box(g,cu,CEILING_Y-1.45,side*6.72,len,.1,.1,0x8a4a2a,
        {rough:.6,metal:.4,replace:'tunnelShell'})
    }
    box(g,cu,CEILING_Y+.3,0,len,.6,15,0,{collide:true,surface:'concreteDark',replace:'tunnelShell'})
    // Arched ribs + sparse lights: swingable, readable in the dark.
    for (let u=u0+8;u<u1;u+=16) {
      for (const side of [-1,1])
        box(g,u,(TRACK_Y+CEILING_Y)/2,side*6.75,.5,CEILING_Y-TRACK_Y,.35,
          0x3a3e42,{rough:.8,replace:'tunnelShell'})
      box(g,u,CEILING_Y-.25,0,.5,.5,13.8,0x3a3e42,{rough:.8,replace:'tunnelShell'})
      box(g,u,CEILING_Y-.55,0,1.6,.09,.42,0xffe9bb,
        {emissive:0xffd98a,replace:'tunnelShell'})
    }
    for (let u=u0+12;u<u1;u+=24) {
      addLight(seg,u,CEILING_Y-1.25,0,{color:0xffd9b0,intensity:96,dist:50,decay:1.72})
      // Caged bulkhead lamp on alternating walls at each light.
      const side = Math.round((u-u0)/24)%2?1:-1
      box(g,u,-27.05,side*6.8,.62,.3,.14,0x22262b,{rough:.5,metal:.5})
      box(g,u,-27.05,side*6.7,.5,.2,.06,0xffe2b0,{emissive:0xffc98f,rough:.4})
      for (const bar of [-.18,0,.18])
        box(g,u+bar,-27.05,side*6.65,.035,.26,.035,0x3a3f45,{metal:.6,rough:.4})
    }
    // Wall signals: aspect follows the trains in step().
    for (let u=u0+26;u<u1-6;u+=56) for (const side of [-1,1]) {
      box(g,u,-28.55,side*6.78,.34,.95,.16,0x14181d,{rough:.5,metal:.4})
      const lamp = (y,color) => {
        const m = new T.Mesh(unitCyl,new T.MeshStandardMaterial({
          color:0x1a1a1a,roughness:.35,emissive:color,emissiveIntensity:0}))
        m.scale.set(.17,.06,.17); m.rotation.z = Math.PI/2
        m.position.set(u-.2,y,side*6.78); m.frustumCulled = false
        g.add(m); return m.material
      }
      signals.push({u,side,red:lamp(-28.32,0xff2a1e),
        green:lamp(-28.78,0x2fe07a)})
    }
    // Reflective distance plates along the walkway wall.
    for (let u=u0+16;u<u1;u+=32) for (const side of [-1,1])
      box(g,u,-29.35,side*6.76,.42,.3,.04,0xd8e4da,{emissive:0x39503f,rough:.4})
    seg.tunnelSpan = [u0,u1]
    for (let u=u0+22;u<u1-10;u+=44) {
      place('dangerSign',u,-30.7,6.55,Math.PI)
      place('trackPhone',u+18,-29.6,-6.7,0)
    }
    for (let i=0;i<2;i++) rats.push(makeRat(rand(u0+6,u1-6),pick([-5.9,5.9]),-30.68))
    drips.push({u:rand(u0+8,u1-8),v:rand(-4,4),y:CEILING_Y-.3,floor:TRACK_Y,phase:Math.random()})
  }
  // End of the line: buffer stops on both tracks and a solid end
  // wall closing the bore (the safety shell sits behind it).
  for (const end of [-1,1]) {
    const seg = segment(end*(LINE_END-5),0), g = seg.group
    wallRun(g,end*END_WALL_U,(CEILING_Y+TRACK_Y)/2,0,1.4,CEILING_Y-TRACK_Y+1,15.4,
      0x565b60,'brick')
    box(g,end*(LINE_END-.3),CEILING_Y-.5,0,.5,1,14.6,0x2e343a,{rough:.6,metal:.5})
    const endTex = signTexture(['END OF LINE','K LINE terminus'],
      {bg:'#8f1020',accent:'#ffffff'})
    sign(g,end*(LINE_END-.25),PLATFORM_Y+2.6,0,6.4,1.6,endTex,end>0?-Math.PI/2:Math.PI/2)
    for (const trackV of [-3.2,3.2]) {
      const bu = end*BUFFER_U
      for (const leg of [-.85,.85]) {
        const strut = box(g,bu+end*.7,TRACK_Y+.55,trackV+leg,2.2,.22,.22,
          0x4a5058,{rough:.45,metal:.65})
        strut.rotation.z = end*.62
      }
      box(g,bu,TRACK_Y+1.05,trackV,.38,.55,2.7,0x33383f,
        {collide:true,rough:.5,metal:.6})
      box(g,bu-end*.22,TRACK_Y+1.05,trackV,.06,.4,2.5,0xb02020,
        {emissive:0x6e0f0f,rough:.55})
      for (const stripe of [-.8,0,.8])
        box(g,bu-end*.26,TRACK_Y+1.05,trackV+stripe,.04,.42,.34,0xe8e8e2,
          {rough:.6})
      const lampMesh = new T.Mesh(unitSphere,mat(0xff4030,.35,0,0xd81f10))
      lampMesh.scale.setScalar(.13)
      lampMesh.position.set(bu-end*.3,TRACK_Y+1.62,trackV)
      lampMesh.frustumCulled = false; g.add(lampMesh)
      solid(bu,TRACK_Y+.7,trackV,2.6,1.5,2.8,{tag:'prop'})
    }
    for (const side of [-1,1]) {
      // Locked gate across each walkway at the buffer line.
      box(g,end*(LINE_END-6.5),-30.1,side*5.9,.08,1.25,1.9,0x4a5058,
        {collide:true,rough:.5,metal:.6})
      for (let bar=-.75;bar<=.76;bar+=.25)
        box(g,end*(LINE_END-6.5),-30.1,side*5.9+bar,.05,1.25,.05,0x8b939c,
          {rough:.4,metal:.7})
      // On the locked gate itself (LINE_END-6.5), facing the
      // walkway: this sat at u ±308, ~65 m past the end wall,
      // buried where no player could ever read it.
      sign(g,end*(LINE_END-6.42),-29.55,side*5.9,1.5,.5,
        signTexture(['NO ENTRY'],{bg:'#8f1020',accent:'#ffffff',h:160}),
        end>0?-Math.PI/2:Math.PI/2)
    }
    addLight(seg,end*306,CEILING_Y-1.4,0,{color:0xffb9a0,intensity:34,dist:40,decay:1.65})
  }
  // Emergency exits: side passage + stair to a street hatch kiosk.
  for (const eu of EMERGENCY_U) {
    const seg = segment(eu,16), g = seg.group
    box(g,eu,-31.0,13,5,.5,13,0,{collide:true,surface:'asphalt'})
    for (const side of [-1,1])
      wallRun(g,eu+side*2.8,-28.2,13,.55,6.4,13,0x565b60,'brick')
    box(g,eu,-24.9,13,6.2,.5,13.6,0,{collide:true,surface:'tinRoof'})
    for (const side of [-1,1])
      wallRun(g,eu+side*2.55,-27.8,22,.5,7,17,0x565b60,'brick')
    flight(g,eu,18.5,-30.75,eu,26,-24.6,4.2)
    box(g,eu,-24.85,27.2,4.8,.5,2.6,0,{collide:true,surface:'concrete'})
    flight(g,eu,28.4,-24.6,eu,34.5,SIDEWALK_Y,4.2)
    for (const side of [-1,1])
      wallRun(g,eu+side*2.4,-22.6,27,.5,7.6,15,0x565b60,'tile')
    const tex = signTexture(['EMERGENCY EXIT ↑','to street'],
      {bg:'#5e0d14',accent:'#f2c230'})
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,0)
    sign(g,eu,-26.4,7.4,5.6,1.3,tex,Math.PI)
    // Pipes, conduit and a caged wall lamp down the passage.
    for (const side of [-1,1]) {
      box(g,eu+side*2.45,-26.1,13,.14,.14,12.6,0x596066,{rough:.45,metal:.6})
      box(g,eu+side*2.45,-26.45,13,.09,.09,12.6,0x7a4a2c,{rough:.65,metal:.3})
    }
    box(g,eu+2.42,-27.2,16,.12,.34,.6,0x22262b,{rough:.5,metal:.5})
    box(g,eu+2.34,-27.2,16,.05,.24,.48,0xffe2b0,{emissive:0xffc98f,rough:.4})
    box(g,eu,-24.82,26.05,4.6,.05,.28,0xb98a1e,{rough:.85})
    addLight(seg,eu,-26,14,{color:0xffd9b0,intensity:38,dist:38,decay:1.6})
    buildEntrance(eu,34.5,'EMERGENCY EXIT',0xf2c230)
  }

  await tick('subway:tunnels')
  // ---- Trains ----------------------------------------------------
  const trains = [1,-1].map(dir => {
    const group = new T.Group(); root.add(group)
    const cars = []
    for (let i=0;i<TRAIN_CARS;i++) {
      const car = new T.Group()
      const body = box(car,0,1.95,0,TRAIN_CAR_LEN-1.2,3.1,2.9,0xb9c0c8,{rough:.38,metal:.55})
      box(car,0,.62,0,TRAIN_CAR_LEN-1.6,.75,2.6,0x33383f,{rough:.7,metal:.3})
      box(car,0,3.62,0,TRAIN_CAR_LEN-2.4,.28,2.5,0x8b939c,{rough:.5,metal:.5})
      box(car,0,1.28,1.47,TRAIN_CAR_LEN-1.4,.5,.05,0x1e7a4d,{emissive:0x0d4d2e})
      box(car,0,1.28,-1.47,TRAIN_CAR_LEN-1.4,.5,.05,0x1e7a4d,{emissive:0x0d4d2e})
      // Windows + doors both sides.
      for (const side of [-1,1]) {
        for (let wnd=0;wnd<6;wnd++)
          box(car,-7+wnd*2.8,2.55,side*1.47,1.7,.95,.05,0xbfd9e8,{emissive:0x8fb8cc,rough:.2})
        for (const du of [-4.6,0,4.6])
          box(car,du,1.85,side*1.47,1.5,2.5,.06,0x9aa3ad,{rough:.45,metal:.5})
      }
      // Bogies.
      for (const du of [-6.4,6.4]) for (const side of [-1,1]) {
        const wheel = new T.Mesh(unitCyl,mat(0x17191c,.8,.3))
        wheel.scale.set(.78,.22,.78); wheel.rotation.x = Math.PI/2
        wheel.position.set(du,.4,side*.72); wheel.frustumCulled = false; car.add(wheel)
      }
      if (i === 0) { // cab front: windscreen, headlights, route sign
        box(car,dir*(TRAIN_CAR_LEN/2-.55),2.5,0,.14,1.5,2.4,0x1c2733,{rough:.18,metal:.3})
        for (const side of [-1,1])
          box(car,dir*(TRAIN_CAR_LEN/2-.5),1.25,side*.85,.12,.42,.5,0xfff3c4,{emissive:0xffe9a0})
        const tex = signTexture(['K'],{bg:'#2fbf71',accent:'#2fbf71',w:256,h:256})
        sign(car,dir*(TRAIN_CAR_LEN/2-.44),3.25,0,.85,.85,tex,dir>0?Math.PI/2:-Math.PI/2)
      }
      car.position.set(-dir*i*TRAIN_CAR_LEN,TRACK_Y,dir>0?-3.2:3.2)
      group.add(car); cars.push(car)
    }
    return {dir,group,cars,state:trainState(0,dir)}
  })

  function makeCommuter(u,v,y,stationU) {
    // Realistic shared figure (npc-figure.js): detailed faces/clothes
    // up close underground, detail LOD-hidden past 38 m in step().
    const seed = Math.abs(Math.round(u*13+v*71+stationU))%100000+1
    const made = makeFigure({detailed:!ctx.low,seed})
    made.group.position.set(u,y,v)
    made.group.rotation.y = rand(0,Math.PI*2)
    root.add(made.group)
    return {...made,u,v,y,stationU,homeU:u,wait:rand(0,6),targetU:u,
      speed:rand(.9,1.5),seated:Math.random()<.22,phase:rand(0,9)}
  }
  function makeRat(u,v,y=TRACK_Y+.05) {
    const g = new T.Group()
    const body = new T.Mesh(unitSphere,mat(0x4a4038,.9))
    body.scale.set(.34,.17,.15); body.position.y = .12; g.add(body)
    const head = new T.Mesh(unitSphere,mat(0x55483e,.9))
    head.scale.set(.16,.11,.1); head.position.set(.3,.13,0); g.add(head)
    const tail = box(g,-.42,.07,0,.5,.025,.025,0x9a7b72,{rough:.9})
    tail.rotation.z = .25
    g.position.set(u,y,v)
    g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
    root.add(g)
    return {group:g,u,v,dir:Math.random()<.5?-1:1,speed:rand(1.2,2.6),wait:rand(0,4)}
  }
  // Drip droplets: one small elongated sphere each, recycled.
  for (const drip of drips) {
    const drop = new T.Mesh(unitSphere,mat(0x9fd4e8,.1,.1))
    drop.scale.set(.035,.09,.035); drop.frustumCulled = false
    root.add(drop); drip.mesh = drop
  }
  // Pigeons near the mezzanines.
  const pigeons = []
  for (const su of STATION_U) for (let i=0;i<3;i++) {
    const g = new T.Group()
    const body = new T.Mesh(unitSphere,mat(pick([0x8b93a1,0x6d7684,0xa8aeb8]),.85))
    body.scale.set(.15,.115,.1); body.position.y = .13; g.add(body)
    const head = new T.Mesh(unitSphere,mat(0x3f5a52,.8))
    head.scale.setScalar(.055); head.position.set(.13,.24,0); g.add(head)
    const tail = box(g,-.17,.1,0,.16,.02,.09,0x565e6a,{rough:.9})
    tail.rotation.z = -.35
    g.position.set(su+rand(-18,18),MEZZ_Y,rand(21.2,23))
    g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
    root.add(g)
    pigeons.push({group:g,phase:rand(0,9),home:g.position.clone()})
  }


  // ---- Merge static geometry ------------------------------------
  // Thousands of unit boxes/cylinders become a handful of meshes per
  // segment and material, with world-scale UVs for the PBR surfaces.
  // Meshes marked `replace` merge into their own group so they can
  // hide when the sourced version loads.
  const replaceGroups = {column:[],bin:[],tunnelShell:[],
    fareGate:[],ticketMachine:[],entrance:[]}
  const mergeStats = {before:0,after:0}
  function mergeStatic(group) {
    const byKey = new Map(), originals = []
    group.traverse(o => {
      if (!o.isMesh || o.userData.noMerge || o.material.transparent) return
      if (o.geometry !== unitBox && o.geometry !== unitCyl &&
          o.geometry !== unitSphere) return
      originals.push(o)
      const key = o.material.uuid+'|'+(o.userData.replace||'')
      if (!byKey.has(key)) byKey.set(key,{material:o.material,
        replace:o.userData.replace,geos:[]})
      const geo = o.geometry.clone()
      o.updateMatrix()
      geo.applyMatrix4(o.matrix)
      if (o.geometry === unitBox) {
        const pos = geo.attributes.position, nor = geo.attributes.normal
        const uv = geo.attributes.uv, scale = o.userData.uvScale||3
        for (let i=0;i<pos.count;i++) {
          const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i))
          const [a,b] = ax>.5?[pos.getZ(i),pos.getY(i)]
            : ay>.5?[pos.getX(i),pos.getZ(i)]:[pos.getX(i),pos.getY(i)]
          uv.setXY(i,a/scale,b/scale)
        }
      }
      byKey.get(key).geos.push(geo)
    })
    mergeStats.before += originals.length
    for (const o of originals) o.parent.remove(o)
    for (const {material,replace,geos} of byKey.values()) {
      const merged = mergeGeometries(geos,false)
      geos.forEach(g => g.dispose())
      if (!merged) continue
      merged.computeBoundingSphere()
      const mesh = new T.Mesh(merged,material)
      mesh.frustumCulled = true
      group.add(mesh)
      mergeStats.after++
      if (replace && replaceGroups[replace]) replaceGroups[replace].push(mesh)
    }
  }
  for (const seg of segments) { mergeStatic(seg.group); await tick('subway:merge') }
  mergeStatic(surface); await tick('subway:merged')
  // Non-merged replace meshes (sign planes, tripod hubs) hide too.
  root.traverse(o => {
    if (o.isMesh && o.userData.replace && replaceGroups[o.userData.replace])
      replaceGroups[o.userData.replace].push(o)
  })

  // Dust motes + fake volumetric cones under the station lights.
  const dust = (() => {
    const n = 1100, pos = new Float32Array(n*3)
    for (let i=0;i<n;i++) {
      const inStation = Math.random()<.65
      pos[i*3] = inStation ? pick(STATION_U)+rand(-46,46) : rand(-300,300)
      pos[i*3+1] = rand(PLATFORM_Y+.3,CEILING_Y-.4)
      pos[i*3+2] = rand(-9.5,9.5)
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(pos,3))
    const points = new T.Points(geo,new T.PointsMaterial({color:0xffe9c4,
      size:.05,transparent:true,opacity:.26,depthWrite:false,
      blending:T.AdditiveBlending,sizeAttenuation:true}))
    points.frustumCulled = false; points.visible = false
    root.add(points); return points
  })()
  const lightCones = (() => {
    const geos = []
    for (const su of STATION_U) for (const side of [-1,1])
      for (let du=-36;du<=36;du+=18) {
        const geo = new T.ConeGeometry(3.1,4.5,18,1,true)
        geo.translate(su+du,CEILING_Y-2.3,side*7.6)
        geos.push(geo)
      }
    const mesh = new T.Mesh(mergeGeometries(geos,false),
      new T.MeshBasicMaterial({color:0xffdfae,transparent:true,opacity:.06,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
    mesh.frustumCulled = false; mesh.visible = false
    root.add(mesh); return mesh
  })()

  // ---- Sourced assets (lazy) -------------------------------------
  const assetGroup = new T.Group(); root.add(assetGroup)
  const assetZones = [] // {group,u} instanced props culled by zone
  let subwayModule = null
  // A rejected chunk import must not stay cached: both stages
  // sharing this module would re-await the same rejection on
  // every retry instead of fetching the chunk again.
  const subwayAssetsModule = () =>
    subwayModule ??= import('./subway-assets.js').catch(err => {
      subwayModule = null; throw err
    })
  const assetStats = {}
  let texturesApplied = false
  // Roll back one failed attempt's additions before the stage
  // retries: attempts add instanced meshes (and, at the swap,
  // hide the procedural stand-ins) before the last step that can
  // fail, so re-running over a partial attempt would duplicate
  // props/trains/slices over the procedural shell. Detach and
  // dispose exactly what the attempt added -- geometry/materials
  // are the parsed scene's own, shared only among its instances;
  // the shared subwayEnv map is not the attempt's to dispose.
  function disposeAdded(objects) {
    const geos = new Set(), mats = new Set()
    for (const o of objects) {
      o.removeFromParent()
      o.traverse(n => {
        if (n.geometry) geos.add(n.geometry)
        for (const m of [n.material].flat()) if (m) mats.add(m)
        if (n.isInstancedMesh) n.dispose()
      })
    }
    for (const g of geos) g.dispose()
    for (const m of mats) {
      for (const v of Object.values(m))
        if (v?.isTexture && v !== subwayEnv) v.dispose()
      m.dispose()
    }
  }
  let trainInstances = null
  const doorOpen = {1:0,'-1':0}
  const trainLights = trains.map(train => {
    const spot = rigLight(ctx,'spot',()=>new T.SpotLight(),l=>{
      l.color.set(0xfff2cf); l.intensity=0; l.distance=95; l.angle=.46; l.penumbra=.65; l.decay=1.4 })
    const glow = rigLight(ctx,'point',()=>new T.PointLight(),l=>{
      l.color.set(0xffe9c4); l.intensity=0; l.distance=42; l.decay=1.55 })
    root.add(spot,spot.target,glow)
    return {spot,glow}
  })
  function templatesOf(scene,node=null) {
    scene.updateMatrixWorld(true)
    // Relative to the scene root, NOT the node: quantized geometry
    // is normalized to -1..1 and the node's own scale/translation
    // carries its real size (train/station nodes are meshes).
    const inv = new T.Matrix4().copy(scene.matrixWorld).invert()
    const out = []
    ;(node||scene).traverse(o => {
      if (o.isMesh) out.push({geometry:o.geometry,material:o.material,
        matrix:new T.Matrix4().multiplyMatrices(inv,o.matrixWorld)})
    })
    return out
  }
  function addInstances(templates,matrices,parent) {
    const meshes = []
    for (const t of templates) {
      const im = new T.InstancedMesh(t.geometry,t.material,matrices.length)
      matrices.forEach((m,i) =>
        im.setMatrixAt(i,new T.Matrix4().multiplyMatrices(m,t.matrix)))
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
      parent.add(im); meshes.push(im)
    }
    return meshes
  }
  const placementMatrix = ({u,y,v,ry=0,s=1,sy=null}) =>
    new T.Matrix4().compose(new T.Vector3(u,y,v),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),ry),
      new T.Vector3(s,sy??s,s))
  // Warm a lazy group's programs, textures and geometry buffers
  // before it is first drawn. Entering an entrance used to pay all
  // three inside one frame: the underground groups flip visible
  // together, so every sourced material compiled, every texture
  // uploaded and every buffer sent to the card at the stairwell --
  // the lag Nathan felt. compileAsync only traverses visible
  // objects, so programs are warmed through a probe scene holding
  // one tiny mesh per unique material (instanced where the real
  // mesh is, so the program key matches), compiled against the
  // page scene's lights; textures and geometry go up in idle
  // slices (perf.js/load.js). Nothing is shown by warming.
  async function warmGroup(group,key) {
    // CPU copies of everything static in the group drop as the warm
    // uploads them (render/release.js); instance matrices stay.
    releaseStatic(group)
    if (!ctx.renderer || !ctx.camera) return
    const seen = new Map()
    group.traverse(o => {
      if (!o.isMesh) return
      for (const m of [o.material].flat())
        if (m) seen.set(m.uuid+(o.isInstancedMesh?':i':''),[m,!!o.isInstancedMesh])
    })
    const probe = new T.Scene(), box = new T.BoxGeometry(.01,.01,.01)
    for (const [m,instanced] of seen.values())
      probe.add(instanced ? new T.InstancedMesh(box,m,1) : new T.Mesh(box,m))
    await warmPrograms(ctx.renderer,probe,ctx.camera,ctx.scene)
    await warmTextures(ctx.renderer,group,key+':tex')
    await warmGeometry(ctx.renderer,group,key+':geo')
    box.dispose()
  }
  async function applyTextures(tex) {
    const loader = new T.TextureLoader()
    const load = async (url,srgb) => {
      if (url.endsWith('.ktx2')) {
        const {loadKTX2} = await import('../render/ktx2.js')
        const t = await loadKTX2(url,{srgb,repeat:true,anisotropy:8})
        if (t) return t
        throw new Error('KTX2 subway texture unsupported')
      }
      const t = await loader.loadAsync(url)
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 8
      if (srgb) t.colorSpace = T.SRGBColorSpace
      return t
    }
    for (const [name,def] of Object.entries(SURFACES)) {
      const maps = tex[def.tex]; if (!maps) continue
      const m = surfMats[name]
      if (maps.base) m.map = await load(maps.base,true)
      if (maps.normal) { m.normalMap = await load(maps.normal,false)
        m.normalScale.setScalar(name.startsWith('tile') ? .7 : .5) }
      if (maps.rough && !def.noRoughMap) m.roughnessMap = await load(maps.rough,false)
      m.color.setHex(def.tint)
      m.needsUpdate = true
    }
  }
  // Re-grade sourced materials for underground light: the packs ship
  // mirror-metal paint (black without an env map), a signal-red
  // tunnel lining and emissive screens at full white. Painted metal
  // keeps a sheen, not a mirror; plastic/chair lose their metalness.
  function gradeMaterials(scene) {
    const seen = new Set()
    scene.traverse(o => {
      if (!o.isMesh) return
      for (const m of Array.isArray(o.material)?o.material:[o.material]) {
        if (!m || seen.has(m.uuid)) continue
        seen.add(m.uuid)
        const name = m.name||''
        m.envMap = subwayEnv
        m.envMapIntensity = .45
        const capMetal = cap => { m.metalness = Math.min(m.metalness,cap) }
        if (/exterior_panels|ext_parts|exterior_trims|metal_02|trim_01|hardware/.test(name)) {
          capMetal(.42); m.roughness = Math.min(1,m.roughness*.8+.08)
          m.envMapIntensity = .8
          m.color.setRGB(.60,.66,.74)
        } else if (/glass/.test(name)) {
          // Clear enough to see the platform/tunnel from inside the
          // detailed car (and its benches from the platform).
          m.opacity = .42; m.roughness = .07; m.metalness = .05
          m.color.setRGB(.42,.55,.66); m.envMapIntensity = 1.1
        } else if (/bogie|underbody|metal_dull/.test(name)) {
          capMetal(.3); m.color.setRGB(1.25,1.25,1.28); m.envMapIntensity = .5
        } else if (/chair|plastic|wall_01|wallplastic|floor_01|ceilingpanel|woodenpanel|metalpole/.test(name)) {
          capMetal(.06); m.envMapIntensity = .32
        } else if (/overheadlight|headlights/.test(name)) {
          m.emissiveIntensity = .78
        } else if (/marquee/.test(name)) {
          m.emissive = new T.Color(0xff7722); m.emissiveIntensity = 1.5
        } else if (/ads_01a/.test(name)) {
          capMetal(.05); m.emissiveIntensity = .36
        } else if (/TUN_panel/.test(name)) {
          // Corrosed lining: brown-grey rust, not signal red.
          m.color.setRGB(.075,.19,.36); m.roughness = .93
          m.metalness = .07; m.envMapIntensity = .12
        } else if (/TUN_rib/.test(name)) {
          m.color.setRGB(.05,.045,.04); m.roughness = .85; m.metalness = .15
        } else if (/^Material\./.test(name)) {
          // Tunnel cables/conduit shipped near-black.
          if (m.color.r<.08) m.color.setRGB(.14,.14,.15)
          m.roughness = .8; m.envMapIntensity = .3
        } else if (/CG_steel/.test(name)) {
          m.envMapIntensity = .95
        } else if (/CG_greenRust/.test(name)) {
          capMetal(.2); m.envMapIntensity = .5
          m.color.setRGB(1.12,1.14,1.1)
        } else if (/CG_lightPanel/.test(name)) {
          m.emissiveIntensity = .45
        } else if (/CG_adFace/.test(name)) {
          m.emissiveIntensity = .2
        } else if (/^M_SW_/.test(name)) {
          // AssetsFactory props: full-metal MR maps, white emissive.
          capMetal(.45); m.roughness = Math.max(m.roughness,.38)
          m.envMapIntensity = .55
          if (m.emissiveIntensity>0) m.emissiveIntensity = .55
        } else if (/Turnstile|Ticket_Vending/.test(name)) {
          // RetroStyleGames gates/machines: brushed stainless,
          // emissive indicators/screens at readable strength.
          capMetal(.5); m.roughness = Math.max(m.roughness,.34)
          m.envMapIntensity = .7
          if (m.emissiveIntensity>0) m.emissiveIntensity = .8
        } else if (/BaseMaterial/.test(name)) {
          // Entrance railing/globes/kerb atlas.
          capMetal(.35); m.roughness = Math.max(m.roughness,.42)
          m.envMapIntensity = .55
        } else if (/^TI_(walls|bench)$/.test(name)) {
          // Sketchfab benches/walls atlases: painted surfaces, not
          // the full-metal MR the atlas metallic channel claims.
          // Slight warm multiply pulls the saturated teal bench
          // toward worn painted fibreglass.
          capMetal(.22); m.envMapIntensity = .38
          m.color.setRGB(1.02,.94,.90)
        } else if (/^TI_metal$/.test(name)) {
          capMetal(.55); m.envMapIntensity = .8
        } else if (/^TI_lights$/.test(name)) {
          m.emissiveIntensity = 1.02
        } else if (/^TI_billboard$/.test(name)) {
          m.emissiveIntensity = .38; capMetal(.05)
        } else if (/^TI_floor$/.test(name)) {
          capMetal(.3); m.envMapIntensity = .45
        } else if (/^IA_/.test(name)) {
          // Metro-station slices from the interior-assets chunk.
          capMetal(.3); m.envMapIntensity = .35
          if (/glass/i.test(name)) {
            m.transparent = true; m.opacity = .34; m.depthWrite = false
          }
        } else if (/^TI_dirtyStation$/.test(name)) {
          capMetal(.15); m.envMapIntensity = .3
          m.color.setRGB(1.06,1.05,1.02)
        } else if (/^TI_/.test(name)) {
          capMetal(.4); m.envMapIntensity = .45
        } else if (/SCREEN/.test(name)) {
          m.envMapIntensity = .3; m.emissiveIntensity = 0
        }
        m.needsUpdate = true
      }
    })
  }
  // The surface entrance dressing alone (subway-entrance.bin,
  // ~0.4 MB): the one sourced piece visible from the street, so
  // it keeps the wide trigger and the kiosk swap timing it had.
  // Everything else in the chunk is underground-only and loads
  // in loadAssets() on the low/near trigger (subwayLoadDue).
  const entranceStage = createSubwayStage(async () => {
    const pendingShow = []
    try {
      const mod = await subwayAssetsModule()
      const loader = withKTX2(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder))
      const bytes = await fetchSubwayBytes(mod.SUBWAY_GLB.entrance)
      const scene = (await loader.parseAsync(bytes,'')).scene
      gradeMaterials(scene)
      const templates = templatesOf(scene,scene.getObjectByName('entrance'))
      for (const p of placements.entrance ?? []) {
        if (!p.group) continue
        for (const m of addInstances(templates,
          [placementMatrix(p)],p.group)) {
          m.visible = false; pendingShow.push(m)
        }
      }
      await warmGroup(surface,'subway-entrance')
      for (const m of pendingShow) m.visible = true
      for (const mesh of replaceGroups.entrance) mesh.visible = false
      Object.assign(assetStats,mod.SUBWAY_ASSET_STATS)
      ctx.freezeStatic?.(root)
    } catch (err) {
      disposeAdded(pendingShow)
      for (const mesh of replaceGroups.entrance) mesh.visible = true
      throw err
    }
  },{label:'subway entrance assets failed to load'})
  const loadEntrance = (force=false) => entranceStage.start(force)
  const assetStage = createSubwayStage(async () => {
    // Underground or not, the surface dressing comes too.
    loadEntrance()
    const added = [], zonesBefore = assetZones.length
    try {
      const mod = await subwayAssetsModule()
      // Surface textures apply once: a retry after a later GLB
      // failure must not re-decode and replace every map.
      if (!texturesApplied) {
        await applyTextures(mod.SUBWAY_TEX)
        texturesApplied = true
      }
      const loader = withKTX2(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder))
      // Sliced base64 decode (load.js) and one GLB at a time: six
      // synchronous atob+charCodeAt runs back to back, then six
      // parses fighting, was a main-thread block measured in
      // hundreds of milliseconds on the approach to an entrance.
      const parse = async (url,name) => {
        const bytes = await fetchSubwayBytes(url)
        return (await loader.parseAsync(bytes,'')).scene
      }
      const trainScene = await parse(mod.SUBWAY_GLB.train,'train')
      const propsScene = await parse(mod.SUBWAY_GLB.props,'props')
      const tunnelScene = await parse(mod.SUBWAY_GLB.tunnel,'tunnel')
      const stationScene = await parse(mod.SUBWAY_GLB.station,'station')
      const gatesScene = await parse(mod.SUBWAY_GLB.gates,'gates')
      // The entrance GLB is loadEntrance()'s, on its own trigger.
      const partScenes = [propsScene,stationScene,gatesScene]
      for (const scene of [trainScene,tunnelScene,...partScenes])
        gradeMaterials(scene)
      // Train: one InstancedMesh per body/door primitive, 8 cars.
      trainInstances = []
      for (const node of trainScene.children) {
        const meshes = templatesOf(trainScene,node).map(t => {
          const im = new T.InstancedMesh(t.geometry,t.material,
            TRAIN_CARS*2)
          im.frustumCulled = false
          assetGroup.add(im); added.push(im)
          // Interior-only primitives (chairs, poles, floor,
          // ceiling, ads) hide in the one car wearing the detailed
          // Sketchfab interior, or its benches share the carriage
          // with Dekogon chairs poking through them.
          return {im,matrix:t.matrix,interior:
            /chair|metalpole|floor_01|ceilingpanel|overheadlight|plastic_01|ads_01/
              .test(t.material.name||'')}
        })
        trainInstances.push({group:node.name,meshes})
      }
      // Props + station parts, instanced per kind and split into
      // zones along the line, so one station's columns/validators
      // (~232k tris whole-line) do not submit from the other end.
      const zoneUs = entrancesLocal().map(e => e.u)
      const zoneOf = u => zoneUs.reduce((best,z) =>
        Math.abs(u-z) < Math.abs(u-best) ? z : best,zoneUs[0])
      const zoneGroups = new Map(zoneUs.map(u => {
        const group = new T.Group(); assetGroup.add(group)
        added.push(group)
        assetZones.push({group,u})
        return [u,group]
      }))
      for (const [kind,list] of Object.entries(placements)) {
        const scene = partScenes.find(s => s.getObjectByName(kind))
        if (!scene) { console.warn('subway prop missing',kind); continue }
        const templates = templatesOf(scene,scene.getObjectByName(kind))
        const byZone = new Map()
        for (const p of list) {
          // Group-pinned placements are the surface entrances,
          // instanced by loadEntrance() into their kiosk groups.
          if (p.group) continue
          const z = zoneOf(p.u)
          if (!byZone.has(z)) byZone.set(z,[])
          byZone.get(z).push(p)
        }
        for (const [z,zoneList] of byZone)
          addInstances(templates,zoneList.map(placementMatrix),
            zoneGroups.get(z))
      }
      // Tunnel lining per span, inside the culled segment groups.
      // The source cable runs (Material.005/.007) become metre-wide
      // black tubes when the single-track bore is squashed to
      // double-track width, so they are dropped; the procedural
      // cable trays/conduit/bulkhead lamps replace them. This also
      // cuts the lining from ~2.9k to ~0.3k tris per segment.
      const tunnelTemplates = templatesOf(tunnelScene)
        .filter(t => !/^Material\./.test(t.material.name||''))
      for (const seg of segments) {
        if (!seg.tunnelSpan) continue
        const [u0,u1] = seg.tunnelSpan, len = u1-u0
        const count = Math.max(1,Math.round(len/31))
        const matrices = []
        for (let i=0;i<count;i++)
          matrices.push(new T.Matrix4().compose(
            new T.Vector3(u0+len*(i+.5)/count,TRACK_Y,0),
            new T.Quaternion().setFromAxisAngle(
              new T.Vector3(0,1,0),Math.PI/2),
            new T.Vector3(1,1,len/count/31)))
        added.push(...addInstances(tunnelTemplates,matrices,seg.group))
      }
      // Warm everything this chunk brought (and the re-textured
      // station surfaces) before any of it is shown or swapped in.
      await warmGroup(root,'subway-assets')
      // The entrance replace group is loadEntrance()'s to hide:
      // if that load failed, the procedural rails stay.
      for (const [kind,group] of Object.entries(replaceGroups))
        if (kind !== 'entrance')
          for (const mesh of group) mesh.visible = false
      Object.assign(assetStats,mod.SUBWAY_ASSET_STATS)
      ctx.freezeStatic?.(root)
    } catch (err) {
      disposeAdded(added)
      assetZones.length = zonesBefore
      trainInstances = null
      for (const [kind,group] of Object.entries(replaceGroups))
        if (kind !== 'entrance')
          for (const mesh of group) mesh.visible = true
      throw err
    }
  },{label:'subway assets failed to load'})
  const loadAssets = (force=false) => assetStage.start(force)
  // ---- Detailed train interior + station slices (lazy) ----------
  // Separate chunk from the subway assets: it is only needed once
  // the player is underground, and only ONE car wears it (the one
  // being boarded/ridden), so it loads on the same trigger as the
  // station assets but never blocks or bloats that chunk.
  const interiorGroup = new T.Group(); interiorGroup.visible = false
  const sliceGroup = new T.Group(); sliceGroup.visible = false
  root.add(interiorGroup,sliceGroup)
  let interiorDoors = [], lastInteriorPlacement = null
  const interiorStats = {}
  const interiorStage = createSubwayStage(async () => {
    const added = [], doorsBefore = interiorDoors.length
    try {
      const mod = await import('./train-interior-assets.js')
      const loader = withKTX2(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder))
      const bytes = await fetchSubwayBytes(mod.TRAIN_INTERIOR_GLB)
      const scene = (await loader.parseAsync(bytes,'')).scene
      gradeMaterials(scene)
      for (const node of [...scene.children]) {
        if (node.name === 'interior' ||
            node.name.startsWith('intDoor')) {
          node.traverse(o => { if (o.isMesh) o.frustumCulled = false })
          interiorGroup.add(node); added.push(node)
          if (node.name.startsWith('intDoor'))
            interiorDoors.push({obj:node,baseX:node.position.x,
              sign:node.name.endsWith('p') ? 1 : -1})
        } else if (node.name.startsWith('slice')) {
          const list = slicePlacements[node.name] || []
          if (list.length)
            added.push(...addInstances(templatesOf(scene,node),
              list.map(placementMatrix),sliceGroup))
        }
      }
      await warmGroup(interiorGroup,'train-interior')
      await warmGroup(sliceGroup,'station-slices')
      for (const leaf of interiorDoors) leaf.obj.userData.dynamic = true
      for (const node of interiorGroup.children)
        if (!node.userData.dynamic) ctx.freezeStatic?.(node,{includeRoot:true})
      ctx.freezeStatic?.(sliceGroup)
      Object.assign(interiorStats,mod.TRAIN_INTERIOR_STATS)
    } catch (err) {
      disposeAdded(added)
      interiorDoors.length = doorsBefore
      throw err
    }
  },{label:'train interior failed to load'})
  const loadTrainInterior = (force=false) => interiorStage.start(force)
  // ---- Metro-station slices (lazy, interior-assets chunk) -------
  const metroStats = {}
  const metroStage = createSubwayStage(async () => {
    const added = []
    try {
      const mod = await import('./interior-assets.js')
      const loader = withKTX2(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder))
      const bytes = await fetchSubwayBytes(mod.INTERIOR_ASSETS_GLB)
      const scene = (await loader.parseAsync(bytes,'')).scene
      gradeMaterials(scene)
      const names = Object.keys(mod.INTERIOR_ASSET_STATS.slices)
        .sort((a,b) => b.length - a.length)
      const bySlice = {}
      for (const node of scene.children) {
        const key = names.find(n => node.name === n ||
          node.name.startsWith(n))
        if (key && metroPlacements[key]) (bySlice[key] ??= []).push(node)
      }
      for (const [kind,nodes] of Object.entries(bySlice)) {
        const templates = nodes.flatMap(node => templatesOf(scene,node))
        added.push(...addInstances(templates,
          metroPlacements[kind].map(placementMatrix),sliceGroup))
      }
      await warmGroup(sliceGroup,'metro-slices')
      ctx.freezeStatic?.(sliceGroup)
      Object.assign(metroStats,mod.INTERIOR_ASSET_STATS)
    } catch (err) {
      disposeAdded(added)
      throw err
    }
  },{label:'metro slices failed to load'})
  const loadMetroSlices = (force=false) => metroStage.start(force)
  const _m = new T.Matrix4(), _m2 = new T.Matrix4(), _q = new T.Quaternion(),
    _p = new T.Vector3(), _s = new T.Vector3(1,1,1),
    _yAxis = new T.Vector3(0,1,0),
    _zero = new T.Matrix4().makeScale(0,0,0)
  function updateTrainInstances(detailed) {
    if (!trainInstances) return
    // Compact slots: only detailed trains occupy instances, and
    // im.count shrinks to match — zero-scaled cars still
    // vertex-processed ~104k tris before.
    let slot = 0
    trains.forEach((train,ti) => {
      if (!detailed[ti]) return
      const st = train.state, v = st.trackV
      _q.setFromAxisAngle(_yAxis,st.dir>0?0:Math.PI)
      for (let i=0;i<TRAIN_CARS;i++) {
        const u = carU(st,i)
        for (const {group,meshes} of trainInstances) {
          let offset = 0
          if (group === 'doorAminus') offset = -doorOpen[train.dir]*.62
          if (group === 'doorAplus') offset = doorOpen[train.dir]*.62
          _p.set(u,TRACK_Y+1.15,v)
          _m.compose(_p,_q,_s).multiply(
            _m2.makeTranslation(offset,0,-1.5))
          const hideInterior = interiorGroup.visible &&
            lastInteriorPlacement?.train === train.dir &&
            lastInteriorPlacement?.car === i
          for (const {im,matrix,interior} of meshes)
            im.setMatrixAt(slot*TRAIN_CARS+i,
              hideInterior && interior ? _zero
                : _m2.multiplyMatrices(_m,matrix))
        }
      }
      slot++
    })
    for (const {meshes} of trainInstances)
      for (const {im} of meshes) {
        im.count = slot*TRAIN_CARS
        im.instanceMatrix.needsUpdate = true
      }
  }

  // ---- HUD: nearest entrance on the surface, line map below ------
  let hud = null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.id = 'expansion-subway'
    hud.setAttribute('aria-hidden','true')
    // max-width: the long train prompt must wrap inside the screen
    // on a phone, not in the half-width shrink-to-fit box a
    // left:50% fixed chip otherwise gets.
    hud.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);'+
      'z-index:6;max-width:min(640px,92vw);font:700 12px/1.35 system-ui,sans-serif;letter-spacing:.08em;color:#fff;'+
      'text-shadow:0 1px 4px #000c;pointer-events:none;text-align:center;display:none;'+
      'background:rgba(8,12,16,.55);padding:6px 14px;border-radius:99px;border:1px solid #2fbf7188'
    document.body.append(hud)
  }

  const ambient = rigLight(ctx,'hemi',()=>new T.HemisphereLight(),l=>{
    l.color.set(0xcfe0ea); l.groundColor.set(0x33291f); l.intensity=0 })
  root.add(ambient)
  // Green globe glow at each entrance kiosk (nearest two lit).
  const entranceLights = entrancesLocal().map(e => {
    const light = rigLight(ctx,'point',()=>new T.PointLight(),l=>{
      l.color.set(e.kind==='emergency'?0xf2c230:0x51e08a)
      l.intensity=0; l.distance=30; l.decay=1.7 })
    light.position.set(e.u-2.95,SIDEWALK_Y+3.6,e.v+.55)
    root.add(light)
    return {light,...e}
  })
  let elapsed = 0, hurtCooldown = 0, ride = null, lastBoardable = null
  // Speed feel (train-feel.js): sway/shake/roll/field for the lens
  // and the amount the sound cue spends on tunnel wind, published on
  // ctx for the lens (built before the expansion) and read back
  // through the getter below for the listener. Updated in step()
  // from the ridden train's timetable speed; position pinning and
  // boarding above are untouched, so the ride stays seamless.
  const trainFeel = createTrainFeel()
  ctx.trainFeel = trainFeel.state
  let hudText = null // last prompt shown; see the HUD block in step()
  const entrances = entrancesLocal().map(e => ({...e,...localToWorld(net,e.u,e.v)}))
  const stations = STATION_U.map((u,i) => ({name:STATION_NAMES[i],u,
    ...localToWorld(net,u,0),entrance:entrances[i]}))

  // shapes() runs every physics tick: cache the static colliders in
  // range (215 m list rebuilt after 24 m of travel is a superset of
  // the 185 m cut), pool the train-car shapes, reuse the output.
  let nearColliders = colliders, anchorX = Infinity, anchorZ = Infinity
  const shapesOut = [], trainShapes = []
  function shapes(player) {
    shapesOut.length = 0
    if (!player) nearColliders = colliders
    else if (Math.abs(player.x-anchorX) > 24 ||
        Math.abs(player.z-anchorZ) > 24) {
      anchorX = player.x; anchorZ = player.z
      nearColliders = colliders.filter(c =>
        Math.hypot(c.x-player.x,c.z-player.z) <= 215)
    }
    for (const c of nearColliders) shapesOut.push(c)
    // Train cars as dynamic colliders with their velocity.
    let ti = 0
    for (const train of trains) {
      if (ride && train.dir === (ride.train??ride.dir)) continue // rider is inside, not colliding with own car
      const st = train.state
      const vel = localToWorld({x:0,z:0,yaw:net.yaw},st.speed,0)
      for (let i=0;i<TRAIN_CARS;i++) {
        const p = localToWorld(net,carU(st,i),st.trackV)
        if (player && Math.hypot(p.x-player.x,p.z-player.z) > 185) continue
        const sh = trainShapes[ti++] ??= {y:TRACK_Y+1.85,
          w:TRAIN_CAR_LEN-1,h:3.7,d:2.95,yaw:net.yaw,vy:0,
          tag:'train',grip:true,roof:true}
        sh.id = 940000+(train.dir>0?0:10)+i
        sh.x = p.x; sh.z = p.z; sh.vx = vel.x; sh.vz = vel.z
        shapesOut.push(sh)
      }
    }
    return shapesOut
  }

  function step(dt,player,action,input={}) {
    elapsed += dt; hurtCooldown -= dt
    const local = worldToLocal(net,player.x,player.z)
    const underground = player.y < STREET_Y-1.2 &&
      Math.abs(local.u) < LINE_END+24 && Math.abs(local.v) < 46
    const depthTarget = depthFade(player.y,local.u,local.v)
    depthFactor += clamp(depthTarget-depthFactor,-dt*2.2,dt*2.2)
    // ambient always visible (stable light count), intensity fades
    ambient.intensity = .30*depthFactor
    // Lazy-load the sourced assets in sequence (subwayLoadDue):
    // the surface entrance dressing from 700 m out, then the
    // underground stages only once the player is low and near an
    // entrance or already below -- the line sits around the
    // summit, so horizontal distance alone fired ~14 MB of
    // underground-only downloads at spawn. The procedural
    // station covers every wait; each stage warms before showing.
    // A failed stage retries here once its backoff has elapsed
    // and it is due again -- never in the background, and the
    // sequence holds: metro waits for the assets stage to settle
    // (ready or failed), interior for metro, on retries as on
    // first loads.
    const nearEntrance = Math.min(...entrances.map(e =>
      Math.hypot(e.x-player.x,e.z-player.z)))
    const due = subwayLoadDue({nearEntrance,y:player.y,underground})
    if (entranceStage.canStart() && due.entrance) loadEntrance()
    if (assetStage.canStart() && due.assets) loadAssets()
    if (metroStage.canStart() &&
        (assetStage.state === 'ready' || assetStage.state === 'failed') &&
        due.metro)
      loadMetroSlices()
    if (interiorStage.canStart() &&
        (metroStage.state === 'ready' || metroStage.state === 'failed') &&
        due.interior)
      loadTrainInterior()
    sliceGroup.visible = underground &&
      (interiorStage.state === 'ready' || metroStage.state === 'ready')
    dust.visible = lightCones.visible = underground
    assetGroup.visible = underground
    for (const zone of assetZones)
      zone.group.visible = underground && Math.abs(local.u-zone.u) < 132
    if (underground) {
      dust.position.y = Math.sin(elapsed*.24)*.14
      dust.position.x = Math.sin(elapsed*.07)*.5
    }
    // Surface kiosks draw only within sight of the player.
    for (const entry of entranceGroups) {
      const p = localToWorld(net,entry.u,entry.v)
      entry.group.visible = !underground &&
        Math.hypot(p.x-player.x,p.z-player.z) < 320
    }
    for (const entry of entranceLights) {
      const p = localToWorld(net,entry.u,entry.v)
      const near = !underground &&
        Math.hypot(p.x-player.x,p.z-player.z) < 75 &&
        player.y < STREET_Y+70
      entry.light.intensity = near ? 14 : 0
    }
    const desiredLights = []
    // Culling: underground segments only draw near / below ground;
    // surface kiosks always draw (they are the way in). Lights are
    // visibility-culled too, so the shader only loops nearby ones.
    for (const seg of segments) {
      const p = localToWorld(net,seg.u,seg.v)
      const dist = Math.hypot(p.x-player.x,p.z-player.z)
      // Underground fog (exp2 .0125) hides everything past ~140 m,
      // so segments/zones/trains cull there instead of submitting
      // ~400k tris from the far station. Underground geometry
      // never draws on the surface (264 meshes
      // at an entrance before); kiosks are the surface group.
      seg.group.visible = underground && dist < 148
      if (underground && dist < 148)
        for (const entry of seg.lights) {
          const d = Math.hypot(entry.u-local.u,entry.v-local.v)
          if (d < 88) desiredLights.push({d,entry})
        }
    }
    desiredLights.sort((a,b) => a.d-b.d)
    lightPool.forEach((light,i) => {
      const want = desiredLights[i]?.entry
      if (!want) { light.intensity = 0; return }
      light.position.set(want.u,want.y,want.v)
      light.color.setHex(want.color)
      light.distance = want.dist; light.decay = want.decay
      light.intensity = want.intensity
    })
    // Trains: Dekogon instanced cars near/underground (LOD), the
    // procedural cars otherwise; doors slide at platforms, headlight
    // spotlight + interior glow on the detailed train.
    const detailed = trains.map(train =>
      assetStage.state === 'ready' && underground &&
      Math.abs(local.u-train.state.u) < 152)
    trains.forEach((train,ti) => {
      train.state = trainState(elapsed,train.dir)
      // Procedural cars are built front-first for the train's starting
      // direction; mirror the group once it has crossed over and is
      // heading back, so the cab leads and every car stays centred.
      train.group.scale.x = train.state.dir/train.dir
      train.group.position.set(
        train.state.u+train.state.dir*((TRAIN_CARS-1)/2)*TRAIN_CAR_LEN,0,
        train.state.trackV-(train.dir>0?-3.2:3.2))
      train.group.visible = !detailed[ti] && underground
      const target = train.state.doors ? 1 : 0
      doorOpen[train.dir] += clamp(target-doorOpen[train.dir],
        -dt*1.5,dt*1.5)
      const {spot,glow} = trainLights[ti]
      const front = train.state.u+train.state.dir*(TRAIN_LEN/2)
      const v = train.state.trackV
      if (!detailed[ti]) { spot.intensity = 0; glow.intensity = 0 }
      if (detailed[ti]) {
        spot.position.set(front,TRACK_Y+2.2,v)
        spot.target.position.set(front+train.state.dir*55,TRACK_Y+.8,v)
        // Fade in over the last stretch of the detailed range
        // instead of popping on at full strength at 152 m: the
        // headlight beam should grow out of the tunnel dark.
        const fade = clamp((152-Math.abs(local.u-train.state.u))/42,0,1)
        spot.intensity = 520*fade*fade
        glow.position.set(train.state.u+train.state.dir*TRAIN_CAR_LEN/2,
          TRACK_Y+2.6,v)
        glow.intensity = 20*fade
      }
    })
    if (assetStage.state === 'ready') updateTrainInstances(detailed)
    // Boarding / riding / alighting. Jump is the one-button verb the
    // interiors' lift already taught. While riding, position is pinned
    // to the car (O(1), no extra colliders or draws); map places and
    // Go-here are untouched, and a teleport/respawn clears the ride.
    if (ride) {
      const train0 = trains.find(t=>t.dir===(ride.train??ride.dir))
      const expected = rideLocal(ride,train0.state)
      if (player.y > STREET_Y-1.2 ||
          Math.hypot(local.u-expected.u,local.v-expected.v) > 24) ride = null
    }
    const boardable = lastBoardable = !ride && underground ? boardingTrain(local,player.y,trains) : null
    if (boardable && input?.jumpDown) {
      ride = boardable
      hurtCooldown = Math.max(hurtCooldown,1)
    } else if (ride) {
      const train = trains.find(t=>t.dir===(ride.train??ride.dir))
      const at = rideLocal(ride,train.state)
      if (input?.jumpDown && at.doors) {
        const exit = localToWorld(net,at.exitU,at.platformV)
        ride = null
        if (motor?.position) motor.position.set(exit.x,PLATFORM_Y+.1,exit.z)
        if (motor?.velocity) motor.velocity.set(0,0,0)
        player.x = exit.x; player.y = PLATFORM_Y+.1; player.z = exit.z
      } else {
        const world = localToWorld(net,at.u,at.v)
        if (motor?.position) motor.position.set(world.x,at.y,world.z)
        if (motor?.velocity) {
          const vel = localToWorld({x:0,z:0,yaw:net.yaw},at.speed,0)
          motor.velocity.set(vel.x,0,vel.z)
        }
        player.x = world.x; player.y = at.y; player.z = world.z
        local.u = at.u; local.v = at.v
      }
    }
    // Speed feel follows the ridden train's own speed (the same
    // state that pins the rider), decaying to nothing once the ride
    // ends -- alighting is at a dwell, so it is already still. The
    // axis is the line's u direction, fixed for the whole ride
    // (including the crossover, where the heading flips at zero
    // speed) so the sway never mirrors mid-car.
    const feelTrain = ride
      ? trains.find(t=>t.dir===(ride.train??ride.dir)) : null
    trainFeel.update(dt,{riding:!!feelTrain,
      speed:feelTrain?.state.speed??0,
      turning:!!feelTrain?.state.turning,
      reducedShake:settings?.reducedShake===true,
      axisX:Math.cos(net.yaw),axisZ:-Math.sin(net.yaw)})
    // Detailed interior follows the boarded/ridden car; its door
    // leaves slide with the same doorOpen the Dekogon leaves use,
    // and the train's existing glow light moves inside with the
    // rider (same light, no count change) so first person in the
    // car is lit like a real carriage, not by platform spill.
    lastInteriorPlacement = trainInteriorPlacement(
      {ride,boardable,trains,local})
    interiorGroup.visible = underground &&
      interiorStage.state === 'ready' && !!lastInteriorPlacement
    if (interiorGroup.visible) {
      const at = lastInteriorPlacement
      interiorGroup.position.set(at.u,PLATFORM_Y,at.v)
      // Back wall (local +x end) trails, divider leads.
      interiorGroup.rotation.y = at.dir > 0 ? Math.PI : 0
      for (const leaf of interiorDoors)
        leaf.obj.position.x = leaf.baseX +
          leaf.sign*doorOpen[at.train]*.58
    }
    if (ride && underground) {
      const ti = trains.findIndex(t => t.dir === (ride.train??ride.dir))
      if (ti >= 0) {
        const {glow} = trainLights[ti]
        glow.position.set(local.u,PLATFORM_Y+2.25,local.v)
        glow.intensity = 15
      }
    }
    // Signals: red while a train on that side's track is within
    // braking distance of the signal, green otherwise.
    if (underground) for (const sig of signals) {
      if (Math.abs(local.u-sig.u) > 170) continue
      const red = trains.some(train => {
        const st = train.state
        // On this signal's track (or crossing onto/off it nearby):
        // aspect follows the front car, as before.
        if (Math.sign(st.trackV)!==sig.side &&
            !(st.turning&&Math.abs(st.u-sig.u)<95)) return false
        return signalRed(st.u+st.dir*((TRAIN_CARS-1)/2)*TRAIN_CAR_LEN,
          st.dir,sig.u)
      })
      sig.red.emissiveIntensity = red?2.2:.06
      sig.green.emissiveIntensity = red?.06:1.8
    }
    // Train danger: standing in its path at speed is lethal; a slow
    // nudge at the platform hurts and shoves.
    if (!ride && underground && hurtCooldown <= 0 && Math.abs(local.v) < 5.2 &&
        player.y < PLATFORM_Y+.4) {
      for (const train of trains) {
        const st = train.state
        if (Math.abs(local.v-st.trackV) > 1.75) continue
        const span = trainCarSpan(st)
        if (local.u < span.min || local.u > span.max) continue
        // Source for the directional damage arc: the train's front,
        // where the hit came from, in world coords.
        const front = localToWorld(net,
          st.u+st.dir*(TRAIN_LEN/2),st.trackV)
        if (Math.abs(st.speed) > 7) {
          kill?.('train',front); hurtCooldown = 2
        } else if (Math.abs(st.speed) > .5) {
          hurt?.(18,'train',front); hurtCooldown = 1
        }
      }
    }
    // Commuters: wait, stroll the platform, step to the edge as their
    // train arrives, sit on benches.
    for (const c of commuters) {
      const near = underground && Math.abs(local.u-c.u) < 130
      c.group.visible = near
      if (!near) continue
      c.wait -= dt
      c.setDetail?.(Math.hypot(local.u-c.u,local.v-c.v) < 38)
      if (c.seated && c.y === PLATFORM_Y) {
        c.group.position.set(c.homeU,PLATFORM_Y+.52,Math.sign(c.v)*9.3)
        c.group.rotation.y = c.v>0?Math.PI:0
        poseFigure(c,'sit',elapsed+c.phase)
        continue
      }
      if (c.wait <= 0) {
        c.targetU = c.stationU+rand(-42,42)
        c.wait = rand(3,9)
      }
      const du = c.targetU-c.u
      if (Math.abs(du) > .3) {
        c.u += Math.sign(du)*Math.min(Math.abs(du),c.speed*dt)
        c.group.rotation.y = du>0?Math.PI/2:-Math.PI/2
        c.group.position.y = c.y
        c.stride = (c.stride??c.phase)+dt*c.speed*3.6
        poseFigure(c,'walk',c.stride)
      } else {
        c.group.position.y = c.y
        poseFigure(c,'idle',elapsed+c.phase)
      }
      c.group.position.x = c.u
      c.group.position.z = c.v
    }
    for (const rat of rats) {
      rat.group.visible = underground && Math.abs(local.u-rat.u) < 90
      if (!rat.group.visible) continue
      rat.wait -= dt
      if (rat.wait <= 0) {
        rat.u += rat.dir*rat.speed*dt
        if (Math.random() < dt*.25) { rat.dir *= -1; rat.wait = rand(.5,3) }
        rat.u = clamp(rat.u,-LINE_END+6,LINE_END-6)
      }
      rat.group.position.x = rat.u
      rat.group.rotation.y = rat.dir>0?0:Math.PI
    }
    for (const drip of drips) {
      const k = (elapsed*.55+drip.phase)%1
      drip.mesh.visible = underground && Math.abs(local.u-drip.u) < 70
      drip.mesh.position.set(drip.u,drip.y-(drip.y-drip.floor)*k*k,drip.v)
    }
    for (const pigeon of pigeons) {
      pigeon.group.visible = underground && Math.abs(local.u-pigeon.home.x) < 90
      if (!pigeon.group.visible) continue
      const t = elapsed*.7+pigeon.phase
      pigeon.group.position.x = pigeon.home.x+Math.sin(t)*1.6
      pigeon.group.position.z = pigeon.home.z+Math.cos(t*1.3)*1.1
      pigeon.group.rotation.y = Math.atan2(Math.cos(t),-Math.sin(t*1.3))
      pigeon.group.position.y = MEZZ_Y+Math.abs(Math.sin(elapsed*9+pigeon.phase))*.02
    }
    // HUD marker / line map. Text only swaps when the wording
    // does: a fresh text node every frame restyles the page.
    if (hud) {
      let text = null
      if (underground) {
        const nearest = STATION_NAMES[STATION_U.reduce((best,u,i) =>
          Math.abs(local.u-u)<Math.abs(local.u-STATION_U[best])?i:best,0)]
        text = trainPrompt({ride,boardable,nearest,
          device:input?.device,state:ride?trains.find(t=>t.dir===(ride.train??ride.dir))?.state:null})
      } else text = surfacePrompt(entrances,player)
      if (text !== hudText) {
        hudText = text
        hud.style.display = text ? '' : 'none'
        if (text) hud.textContent = text
      }
    }
    return {underground,local}
  }

  // Architecture and furniture keep their local transforms; trains,
  // people and critters move. Lazy asset arrivals re-freeze on landing.
  for (const train of trains) train.group.userData.dynamic = true
  for (const c of commuters) c.group.userData.dynamic = true
  for (const r of rats) r.group.userData.dynamic = true
  for (const p of pigeons) p.group.userData.dynamic = true
  for (const d of drips) if (d.mesh) d.mesh.userData.dynamic = true
  dust.userData.dynamic = true
  interiorGroup.userData.dynamic = true
  ctx.freezeStatic?.(root)
  // The procedural shell's CPU arrays and sign atlases drop on first
  // upload; lazy asset groups register in warmGroup as they land.
  releaseStatic(root)

  return {step,shapes,net,stations,entrances,trains,loadAssets,loadEntrance,
    get entranceState() { return entranceStage.state },
    get entranceReady() { return entranceStage.promise },
    loadTrainInterior,interiorStats,slicePlacements,
    loadMetroSlices,metroStats,metroPlacements,
    get metroState() { return metroStage.state },
    get metroReady() { return metroStage.promise },
    placement:entrancePlacement(sample,net),
    auditEntrances:(step=.25) => auditEntrances(sample,net,step),
    mergeStats,assetStats,placements,
    get assetState() { return assetStage.state },
    get assetsReady() { return assetStage.promise },
    get elapsed() { return elapsed },
    get ride() { return ride }, get boardable() { return lastBoardable },
    get feel() { return trainFeel.state },
    get interiorState() { return interiorStage.state },
    get interiorReady() { return interiorStage.promise },
    get interiorPlacement() { return lastInteriorPlacement },
    get interiorVisible() { return interiorGroup.visible }}
}

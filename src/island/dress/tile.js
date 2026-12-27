// The dressing of one tile, worked out in the tile worker beside its
// buildings: for each kind a flat list of instances (see common.js) and
// the collision boxes of what can be stood on, as the tile builder lays
// them out: [x,y,z,w,h,d,yaw,r, ...].
import {area} from '../polygon.js'
import {style,random} from '../style.js'
import {TILE} from '../format.js'
import {Instances,Footprints,STRIDE,bandAt} from './common.js'
import {plantTrees,plantPits} from './trees.js'
import {faces,lampFaces,signalJunctions,streetMetal,pavements,KERB} from '../road/posts.js'
import {streetPlan,LIFT} from '../road/page.js'
import {dressFronts} from './facades.js'
import {group} from './swatches.js'
import {dressPlaza} from './plaza.js'
import {dressSquares} from './squares.js'
import {dressHighway} from './highway.js'
import {furnish,FURNITURE} from './furniture.js'
import {dressLots} from './lots.js'
import {lightMedian,medianPieces} from './median.js'
import {measureKerbs,walkSide,widthOf,STREET} from './streets.js'
import {dressParks,PARK_KINDS} from '../park/dress.js'
import {contains} from '../park/shapes.js'

// The share of blocks with a steaming vent, by band.
const steamy = [.18,.1,.1,.12,.22,.08,.05,.03]

export const KINDS = ['tree','lamp','pool','signal','nameplate','cover','gully','pavement','steam','walk','cafe','cart','planter','bollard',...FURNITURE,'stoop','shopfront','awning',
  ...PARK_KINDS]

// The tile's buildings as the builder reads them.
export function records(t,heightAt = h => h) {
  const list = []
  for (let b = 0; b < t.count; b++) list.push({id:t.id[b],height:heightAt(t.height[b]/10,t.rings[b][0][0],t.rings[b][0][1],t.id[b]),real:t.height[b]/10,floors:t.floors[b],year:t.year[b],
    family:t.family[b],landuse:t.landuse?.[b] ?? 0,cls:t.cls[b],area:Math.abs(area(t.rings[b][0])),
    rings:t.rings[b],edges:t.edges[b],flags:t.flags?.[b] ?? 0})
  return list
}

// t: a decoded tile; bands: the index's bands; street: the street height.
// plan: the island's street plan (../plan.js), for the city's lamps and signals.
export function dressTile(t,bands,{street = -19.2,low = false,heightAt,suppressed = null,plan = null} = {}) {
  const began = typeof performance === 'undefined' ? 0 : performance.now()
  const band = bandAt(bands,(t.i+.5)*TILE)
  const out = Object.fromEntries(KINDS.map(k => [k,new Instances()]))
  const shapes = []
  const buildings = records(t,heightAt)
  // The ways through the parks (drives, transverses) are the parks' to dress.
  const inPark = s => { const p = s.points, m = (p.length >> 2) << 1; return contains(p[m],p[m+1]) }
  // Streets near the tile; its own are dressed, the neighbours' only help
  // find the crossings and the street a front faces.
  const near = (t.streets ?? []).filter(s => !inPark(s))
  const streets = near.filter(s => s.own !== false)
  const footprints = new Footprints(buildings.map(b => b.rings))
  measureKerbs(near,footprints,{band})
  const bounds = [t.i*TILE,t.j*TILE,(t.i+1)*TILE,(t.j+1)*TILE]
  for (const b of buildings) {
    // A building a landmark leaves out is not drawn: nothing on it.
    if (suppressed?.has(b.id)) continue
    const st = style(b,band)
    dressFronts(b,st,band,{streets:near,footprints,bounds},street,out,shapes)
  }
  // Each family of things draws from a stream of its own, so a change to
  // one (more trees, say) leaves the others where they were. The props are
  // the same on both graphics settings: the light one leaves out only what
  // is past the near ring, on the page (the kinds' reach). The traffic and
  // the walkers are their own systems and keep their own setting.
  const seed = ((t.i*73856093)^(t.j*19349663)^0x2c1b3c6d)>>>0
  const stream = k => random((seed^Math.imul(k+1,0x9e3779b1))>>>0)
  plantTrees(streets,band,footprints,street,stream(0),out,shapes,{near})
  plantPits(t.quayTrees ?? [],band,street,stream(13),out,shapes)
  // The river walk's strollers: a walk along its middle (water/walk.js),
  // which the city's pavement crowd takes as a narrow block.
  const strolling = stream(14)
  for (const [x0,z0,x1,z1] of t.quayPaths ?? []) {
    const len = Math.hypot(x1-x0,z1-z0)
    if (len >= 12) out.walk.push(x0,street,z0,Math.atan2(-(z1-z0),x1-x0),len,Math.max(2,Math.round(len/11)),1,strolling())
  }
  // The city's lamps, signals and street castings, where its rules put
  // them on the plan.
  if (plan) {
    const clear = (x,z,r) => footprints.clear(x,z,r)
    const own = streetPlan(plan,bounds)
    const edges = faces(plan,bounds,own.segments)
    lampFaces(plan,edges,street,stream(1),out,{clear,shapes,bounds,segments:own.segments})
    signalJunctions(own.junctions,street,stream(2),out,{clear,shapes,reference:own.nearby})
    streetMetal(plan,edges,own.junctions,street+LIFT,stream(15),out,{clear})
    pavements(plan,edges,street+KERB,out,{shapes})
  }
  // The roadway and its paint are the city's road sheet (../road/page.js,
  // laid by the tile builder); steam from the vents in it, a few blocks
  // in each tile.
  const vents = stream(3), share = steamy[band] ?? .04
  for (const s of streets) {
    if (s.kind !== STREET || vents() > share) continue
    walkSide(s,1,-widthOf(s)/2+(vents()-.5)*3,20,() => 60+vents()*80,(x,z) => out.steam.push(x,street,z,0,.32,4.5+vents()*3,.32,0))
  }
  // The benches keep clear of the trees, lamps and signals already
  // standing by the kerb, and draw from a stream of their own.
  const avoid = []
  for (const kind of ['tree','lamp','signal'])
    for (let k = 0; k < out[kind].count; k++) avoid.push(out[kind].data[8*k],out[kind].data[8*k+2])
  furnish(streets,band,footprints,street,stream(4),out,shapes,
    {heights:buildings.map(b => b.height),avoid,benchRnd:stream(16)})
  dressPlaza(bounds,street,stream(8),out,shapes)
  dressSquares(bounds,street,stream(13),out,shapes)
  dressLots(streets,footprints,street,stream(10),out,shapes,{near,lit:stream(11),band})
  lightMedian(medianPieces(t),street,stream(12),out,shapes)
  dressHighway(streets,band,street,stream(9),out,shapes)
  dressParks(bounds,street,out,shapes)
  const kinds = {}, extras = {}
  for (const k of KINDS) if (out[k].count) {
    kinds[k] = out[k].array()
    if (out[k].extra) extras[k] = out[k].extras()
  }
  return {kinds,extras,shapes:new Float32Array(shapes),
    ms:typeof performance === 'undefined' ? 0 : performance.now()-began}
}

// The seam's dresser: (tile, options) => {instances, colliders}.
export function dresser(tile,{bands = [],heightAt,STREET = -19.2,low = false,suppressed = null,plan = null} = {}) {
  const r = dressTile(tile,bands,{street:STREET,low,heightAt,suppressed,plan})
  const colliders = []
  for (let k = 0; k < r.shapes.length; k += 8) colliders.push(Array.from(r.shapes.subarray(k,k+8)))
  return {instances:Object.entries(r.kinds).map(([kind,data]) => group(kind,data,STRIDE,r.extras[kind])),colliders}
}

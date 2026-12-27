// The street plan as the dressing reads it: each centreline's two kerbs,
// walked at a spacing, and the corners where streets cross. Only the
// tile's own streets (those whose middle falls in it) are walked, so a
// street is dressed once; a crossing belongs to the tile it stands in.
import {parkEdge} from '../park/shapes.js'

export const STREET = 1, HIGHWAY = 2, ALLEY = 3

// A street's width between kerbs in metres; the data leaves a few blank.
export const widthOf = s => s.width > 4 ? Math.min(s.width,40) : 10

// Whether the street runs up the island (an avenue) rather than across.
export function avenue(s) {
  const p = s.points, n = p.length
  const dx = Math.abs(p[n-2]-p[0]), dz = Math.abs(p[n-1]-p[1])
  return dx > 2.2*dz
}

// The island's pavements are a strip round each building (2.6 m), and
// the roadway all the rest: so a street's kerb on each side is where the
// buildings' fronts are, less the pavement, wherever that is wider than
// the data's width. Measured once per tile from the footprints, at a
// quarter, half and three quarters along; kept on the street as
// s.kerb = [side +1, side -1] (half widths, metres from the centreline).
// The pavement between the fronts and the kerb, in metres: the city's own
// (world/street/concrete.js lays its pavements 4 m deep).
export const PAVEMENT = 4
// Where the fronts stand far back from a street (a tower's plaza, an
// open lot, a crossing's wide corner, a tower-in-park superblock's
// grounds) the street keeps its own width: its kerb stays where the
// data puts it and the open ground beyond, wider than OPEN, is kept
// as s.lot = [side +1, side -1] (metres from that kerb to the fronts'
// pavement) for lots.js/plazas.js. This was downtown-only (bands
// 0-1); Nathan's 2026-12-25 screenshot of the Stuyvesant Town loop
// drives (band 3) showed the rest of the island's open ground as
// bare pink land lid, so every band keeps its width now. Plaza
// furniture stays downtown (dress/lots.js); deep grounds get lawn.
export const OPEN = 6
export const keepsWidth = band => band >= 0
export function measureKerbs(streets,footprints,{band = -1} = {}) {
  measure(streets,footprints)
  for (const s of streets) delete s.lot
  if (keepsWidth(band)) for (const s of streets) {
    if (!s.kerb) continue
    const base = widthOf(s)/2
    if (!s.kerb.some(k => k > base+OPEN)) continue
    s.lot = s.kerb.map(k => k > base+OPEN ? k-base : 0)
    s.kerb = s.kerb.map(k => k > base+OPEN ? base : k)
  }
  // A side with no fronts near (a park's edge) keeps its kerb where the
  // park begins, less the pavement: the dressing stays off the lawn.
  for (const s of streets) {
    if (!s.kerb) continue
    const base = widthOf(s)/2
    s.kerb = s.kerb.map((kerb,k) => {
      if (kerb <= base+.5) return kerb
      const edge = parkEdge(s.points,k ? -1 : 1,base,kerb+PAVEMENT)
      return isFinite(edge) ? Math.max(base,edge-PAVEMENT) : kerb
    })
  }
}
function measure(streets,footprints) {
  for (const s of streets) {
    // The tile's own record of the fronts (left of the way first; our
    // side +1 is its right), read as seams.js kerbs() reads it.
    if (s.faces) { const [left,right] = [0,1].map(k => s.faces[k] ? Math.max((s.width || 0)/2,s.faces[k]-PAVEMENT) : (s.width || 0)/2); s.kerb = [Math.max(right,widthOf(s)/2*.6),Math.max(left,widthOf(s)/2*.6)]; continue }
    const p = s.points, n = p.length, base = widthOf(s)/2
    const dx = p[n-2]-p[0], dz = p[n-1]-p[1], len = Math.hypot(dx,dz)
    if (len < 8) { s.kerb = [base,base]; continue }
    const ux = dx/len, uz = dz/len
    s.kerb = [1,-1].map(side => {
      let best = Infinity
      for (const f of [.25,.5,.75]) {
        const cx = p[0]+dx*f, cz = p[1]+dz*f
        for (let d = Math.max(2,base-PAVEMENT); d < 34; d += .5) {
          if (!footprints.clear(cx-uz*side*d,cz+ux*side*d,.05)) { best = Math.min(best,d); break }
        }
      }
      return isFinite(best) ? Math.max(base,best-PAVEMENT) : base
    })
  }
}
const kerbOf = (s,side) => s.kerb ? s.kerb[side > 0 ? 0 : 1] : widthOf(s)/2

// Call visit(x,z,ax,az,along) every `step()` metres along the street's
// side (+1 or -1), `out` metres
// past the kerb, keeping `gap` metres clear of either end. ax,az is the
// unit direction of the street there; along the distance from its start.
export function walkSide(s,side,out,gap,step,visit) {
  const p = s.points, half = kerbOf(s,side)+out
  let total = 0
  for (let i = 2; i < p.length; i += 2) total += Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1])
  if (total < 2*gap+1) return
  let next = gap+step()*.5, run = 0
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i-2], az = p[i-1], dx = p[i]-ax, dz = p[i+1]-az, len = Math.hypot(dx,dz)
    if (len < .01) continue
    const ux = dx/len, uz = dz/len
    // The kerb's side: (-uz,ux) for side +1, the other way for -1.
    const nx = -uz*side, nz = ux*side
    while (next <= run+len && next <= total-gap) {
      const t = next-run
      visit(ax+ux*t+nx*half,az+uz*t+nz*half,ux,uz,next,nx,nz)
      next += step()
    }
    run += len
  }
}

// Crossings inside the tile's square: where two or more of its streets
// meet at an angle. Returns [{x,z,ways:[{ux,uz,width}]}].
export function crossings(streets,[x0,z0,x1,z1]) {
  const nodes = new Map()
  const key = (x,z) => Math.round(x/2.5)+','+Math.round(z/2.5)
  for (const s of streets) {
    if (s.kind !== STREET) continue
    const p = s.points, n = p.length
    if (n < 4) continue
    for (const [x,z,ox,oz] of [[p[0],p[1],p[2],p[3]],[p[n-2],p[n-1],p[n-4],p[n-3]]]) {
      const k = key(x,z)
      let node = nodes.get(k)
      if (!node) nodes.set(k,node = {x,z,ways:[]})
      const len = Math.hypot(ox-x,oz-z) || 1
      node.ways.push({ux:(ox-x)/len,uz:(oz-z)/len,width:widthOf(s)})
    }
  }
  const out = []
  for (const node of nodes.values()) {
    if (node.x < x0 || node.x >= x1 || node.z < z0 || node.z >= z1) continue
    if (node.ways.length < 2) continue
    const a = node.ways[0]
    if (node.ways.length === 2 && Math.abs(a.ux*node.ways[1].ux+a.uz*node.ways[1].uz) > .7) continue
    out.push(node)
  }
  return out
}

// A test of whether x,z (by street s) stands on another of the streets'
// roadway or at its kerb's edge (a corner): things set along s keep clear,
// so each stands by its own street.
export function onOtherStreet(near) {
  const roads = near.filter(o => o.kind === STREET).map(o => [o,(o.kerb ? Math.max(...o.kerb) : widthOf(o)/2)+1])
  return (x,z,s) => roads.some(([o,r]) => {
    if (o === s) return false
    const p = o.points
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i-2], az = p[i-1], dx = p[i]-ax, dz = p[i+1]-az, l2 = dx*dx+dz*dz || 1
      const t = Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l2))
      if ((x-ax-dx*t)**2+(z-az-dz*t)**2 < r*r) return true
    }
    return false
  })
}

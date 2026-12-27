// The open ground beside downtown's narrow streets, paved. Where a
// street's fronts stand far back from its own kerb (a tower's plaza, an
// open lot, a wide corner: s.lot, see dress/streets.js) the roadway stops
// at the kerb, at the street's own half width, and the ground from there
// to the fronts' pavement is paving, as the pavements are, with a kerb
// stone along its edge. Without this the land's asphalt runs on to the
// fronts and the open ground reads as a road 20 to 45 m wide.
import {Footprints} from './dress/common.js'
import {STREET as WAY,widthOf,onOtherStreet} from './dress/streets.js'
import {contains} from './park/shapes.js'
import {inPlaza} from './dress/plaza.js'
import {overCarriageway} from './road/posts.js'

// The same stone as the pavement round every footprint (build.js),
// raised a kerb's step over the road sheet where the strip is trimmed
// clear of carriageways (below).
export const PAVING = {color:[.52,.48,.53],kind:'stone',ao:.95}
// Deep open ground (tower-in-park grounds, campus lawns) is grass
// past a paved path by the kerb, not a stone plaza to the fronts.
export const LAWN = {color:[.16,.29,.08],kind:'leaf',ao:.95}
export const LAWN_DEPTH = 13, PATH_DEPTH = 3.3
const KERB = {color:[.62,.58,.6],kind:'stone',ao:.9}
const STEP = 3, REACH = 45, RISE = .1

// The paved strips of the tile's own streets that keep their width:
// [{x0,z0,x1,z1,nx,nz,from,to}] per step along a side, from the kerb
// (from, metres off the centreline) to the fronts or the open ground's
// end. plan, when given, is the island's street plan: the strip is
// trimmed against its carriageways as drawn, not only the tile's own
// streets at its corners — a strip read at its middle crossed alleys
// and off-grid streets the tile list does not carry as streets, and
// its raised paving lay over their asphalt and crosswalks.
export function lotStrips(t,plan = null) {
  const out = []
  const streets = (t.streets ?? []).filter(s => s.kind === WAY && s.lot && s.own !== false)
  if (!streets.length) return out
  const near = (t.streets ?? []).filter(s => s.kerb)
  const corner = onOtherStreet(near)
  const footprints = new Footprints(t.rings)
  for (const s of streets) {
    const p = s.points, base = widthOf(s)/2
    for (const side of [1,-1]) {
      if (!(s.lot[side > 0 ? 0 : 1] > 0)) continue
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i-2], az = p[i-1], dx = p[i]-ax, dz = p[i+1]-az, len = Math.hypot(dx,dz)
        if (len < 1) continue
        const ux = dx/len, uz = dz/len, nx = -uz*side, nz = ux*side
        const n = Math.max(1,Math.round(len/STEP))
        for (let k = 0; k < n; k++) {
          const a = len*k/n, b = len*(k+1)/n, m = (a+b)/2
          const mx = ax+ux*m, mz = az+uz*m
          // Off the end of the street (a crossing's roadway) or a park.
          const kx = mx+nx*(base+.5), kz = mz+nz*(base+.5)
          if (corner(kx,kz,s) || contains(kx,kz) || inPlaza(kx,kz)) continue
          // Out from the kerb to the first front (its pavement takes over
          // there), another street, a park, or the reach.
          let to = base
          while (to < base+REACH) {
            const x = mx+nx*(to+1), z = mz+nz*(to+1)
            if (!footprints.clear(x,z,.05) || corner(x,z,s) || contains(x,z) || inPlaza(x,z)) break
            to += 1
          }
          if (to-base < .5) continue
          // A little under the fronts' own pavement, to meet it.
          to = Math.min(to+1.5,base+REACH)
          // The strip is a rectangle in the street's frame, read at its
          // middle: at an acute junction its far corners project across
          // the crossing carriageway. Pull `to` back until both far
          // corners (and both kerb corners) stand clear of other
          // streets, or leave the step unpaved.
          const cornerAt = o => [a,b].some(t =>
            corner(ax+ux*t+nx*o,az+uz*t+nz*o,s))
          if (cornerAt(base+.5)) continue
          while (to > base+.5 && cornerAt(to)) to -= 1
          if (to-base < .5) continue
          // The whole rectangle against the plan's carriageways, read
          // outward from the kerb: the first offset that stands in a
          // roadway ends the strip, however clear the ground beyond it.
          if (plan) {
            const overAt = o => [0,.125,.25,.375,.5,.625,.75,.875,1].some(f => {
              const t = a+(b-a)*f
              return overCarriageway(plan,ax+ux*t+nx*o,az+uz*t+nz*o) > 0
            })
            // The kerb stone's own face (at from) as well as the paving.
            if (overAt(base)) continue
            for (let o = base+.5; o <= to; o += .5)
              if (overAt(o)) { to = o-.5; break }
            if (to-base < .5) continue
          }
          out.push({x0:ax+ux*a,z0:az+uz*a,x1:ax+ux*b,z1:az+uz*b,nx,nz,from:base,to})
        }
      }
    }
  }
  return out
}

// Lay the strips into the layer at the street y: the paving, and the
// kerb stone's top and its face toward the roadway.
export function pave(layer,strips,y) {
  const up = [0,1,0]
  const quad = (a,b,c,d,n,style) => {
    // Wound so the face looks along n: the layer lays a quad's triangles
    // as a, c, b and a, d, c, so its face looks along (c-a)x(b-a).
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2], vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2]
    const cx = uy*vz-uz*vy, cy = uz*vx-ux*vz, cz = ux*vy-uy*vx
    if (cx*n[0]+cy*n[1]+cz*n[2] <= 0) layer.quad(a,b,c,d,n,style)
    else layer.quad(d,c,b,a,n,style)
  }
  for (const s of strips) {
    const at = (x,z,o,h) => [x+s.nx*o,h,z+s.nz*o]
    const top = y+RISE
    if (s.to-s.from > LAWN_DEPTH) {
      const path = s.from+PATH_DEPTH
      quad(at(s.x0,s.z0,s.from+.3,top),at(s.x1,s.z1,s.from+.3,top),at(s.x1,s.z1,path,top),at(s.x0,s.z0,path,top),up,PAVING)
      quad(at(s.x0,s.z0,path,top-.02),at(s.x1,s.z1,path,top-.02),at(s.x1,s.z1,s.to,top-.02),at(s.x0,s.z0,s.to,top-.02),up,LAWN)
    } else
      quad(at(s.x0,s.z0,s.from+.3,top),at(s.x1,s.z1,s.from+.3,top),at(s.x1,s.z1,s.to,top),at(s.x0,s.z0,s.to,top),up,PAVING)
    quad(at(s.x0,s.z0,s.from,top+.02),at(s.x1,s.z1,s.from,top+.02),at(s.x1,s.z1,s.from+.3,top+.02),at(s.x0,s.z0,s.from+.3,top+.02),up,KERB)
    quad(at(s.x0,s.z0,s.from,y-.05),at(s.x1,s.z1,s.from,y-.05),at(s.x1,s.z1,s.from,top+.02),at(s.x0,s.z0,s.from,top+.02),[-s.nx,0,-s.nz],KERB)
  }
}

// Downtown's open frontages: where a street's fronts stand far back from
// its kerb (s.lot, see streets.js), the ground between is a plaza, as the
// towers' plazas are. Its edge along the kerb gets steel bollards and
// stone planters; benches, a tree here and there, a food cart now and
// then, and more people crossing it than walk an ordinary pavement.
import {inPlaza} from './plaza.js'
import {STREET,walkSide,onOtherStreet} from './streets.js'
import {ARM} from '../road/posts.js'
import {treeTone,groups} from './trees.js'
import {contains} from '../park/shapes.js'
import {fixture} from './fixtures.js'

// The plazas' trees: the Financial District's own street-tree group
// (honey, persimmon, red maple and olive).
const PLAZA = groups[0]

export function dressLots(streets,footprints,y,rnd,out,shapes,{low = false,near = streets,lit = rnd,band = 0} = {}) {
  // Bollards/planters/food carts are downtown plaza furniture;
  // housing/campus grounds (band >= 2) get trees, benches and lamps.
  const plaza = band <= 1
  const corner = onOtherStreet(near)
  for (const s of streets) {
    if (s.kind !== STREET || !s.lot) continue
    for (const side of [1,-1]) {
      const lot = s.lot[side > 0 ? 0 : 1]
      if (lot < 6) continue
      // Open ground: clear of buildings, the streets and the parks.
      const open = (x,z,r) => footprints.clear(x,z,r) && !inPlaza(x,z,1) && !corner(x,z,s) && !contains(x,z)
      // The plaza's edge: a run of bollards, or planters, along the kerb.
      const edge = !plaza ? 'none' : rnd() < .55 ? 'bollard' : 'planter'
      if (edge === 'bollard') walkSide(s,side,.5,6,() => low ? 3 : 1.8,(x,z,ux,uz) => {
        if (!open(x,z,.4)) return
        out.bollard.push(x,y,z,Math.atan2(ux,uz),1,1,1,0)
        shapes.push(x,y+.5,z,.26,1,.26,0,.13)
      })
      else if (edge === 'planter') walkSide(s,side,1.3,7,() => 7.5+rnd()*2,(x,z,ux,uz) => {
        if (!open(x,z,2.2)) return
        out.planter.push(x,y,z,Math.atan2(ux,uz),1,1,1,rnd())
        shapes.push(x,y+.45,z,1.6,.9,4,Math.atan2(ux,uz),0)
      })
      // Across the plaza from the kerb: benches facing the street and, now
      // and then, a tree in its pit; the towers stay in view.
      if (lot >= 9) {
        const g = Math.floor(rnd()*4)
        let k = 0
        walkSide(s,side,4,8,() => 10+rnd()*4,(x,z,ux,uz,along,nx,nz) => {
          k++
          const r = rnd()
          if (!open(x,z,2)) return
          if (r < (low ? .18 : .3)) {
            const tall = PLAZA.height-4+rnd()*5
            const hue = PLAZA.colors[(g+k+(rnd() < .3 ? 1 : 0))&3]
            out.tree.push(x,y,z,Math.atan2(ux,uz)+(rnd()-.5)*.2,.8+rnd()*.3,tall,.8+rnd()*.2,treeTone(PLAZA.forms[(g+k)&3],hue,.93+rnd()*.18))
            shapes.push(x,y+tall*.38,z,.6,tall*.76,.6,0,.3)
          } else if (r < .7) {
            const yaw = Math.atan2(-nx,-nz), c = Math.cos(yaw), sn = Math.sin(yaw)
            out.bench.push(x,y,z,yaw,1,1,1,rnd())
            for (const [u,y0,v,w,h,d,a] of fixture('bench').solids) shapes.push(x+c*u+sn*v,y+y0,z-sn*u+c*v,w,h,d,yaw+a,0)
          }
        })
      }
      // The city's street lamps along the plaza's kerb, their arms over the
      // street, and out on a wide plaza too, their arms toward the street:
      // each with the pool under its lens that the street light reads
      // (lit: their own stream).
      const lamp = (x,z,nx,nz,size,r,turn,seed) => {
        out.lamp.push(x,y,z,Math.atan2(nz,-nx),size,size,size,seed)
        shapes.push(x,y+4.3*size,z,.3,8.6*size,.3,0,.15)
        shapes.push(x-nx*ARM*size/2,y+8.5*size,z-nz*ARM*size/2,.3,.3,ARM*size,Math.atan2(nx,nz),0)
        out.pool.push(x-nx*ARM*size,y+.06,z-nz*ARM*size,turn,r,1,r,seed)
      }
      for (const depth of lot >= 9 ? [.55,Math.max(5,lot*.55)] : [.55]) {
        let first = true
        walkSide(s,side,depth,depth < 1 ? 5 : 8,() => first ? (first = false,8+lit()*20) : (depth < 1 ? 30 : 22)+lit()*8,(x,z,ux,uz,along,nx,nz) => {
          const size = .95+.1*lit(), r = 6.5+lit()*1.5, turn = lit()*6.283, seed = lit()
          if (open(x,z,depth < 1 ? .5 : 1.5)) lamp(x,z,nx,nz,size,r,turn,seed)
        })
      }
      // A food cart by the kerb.
      if (plaza && !low && rnd() < .4) {
        let done = false
        walkSide(s,side,2.6,10,() => 12+rnd()*10,(x,z,ux,uz) => {
          if (done || !open(x,z,2)) return
          done = true
          out.cart.push(x,y,z,Math.atan2(ux,uz),1,1,1,rnd())
          shapes.push(x,y+.85,z,1,1.7,2,Math.atan2(ux,uz),0)
        })
      }
      // People: a run along each strip of the plaza, segment by segment, a
      // walker every seven metres or so.
      const p = s.points
      for (const depth of lot >= 14 ? [2.4,lot*.6] : [2.4]) {
        const half = (s.kerb[side > 0 ? 0 : 1])+depth
        for (let i = 2; i < p.length; i += 2) {
          const ax = p[i-2], az = p[i-1], dx = p[i]-ax, dz = p[i+1]-az, len = Math.hypot(dx,dz)
          if (len < 12) continue
          const ux = dx/len, uz = dz/len, nx = -uz*side*half, nz = ux*side*half
          const x0 = ax+ux*2+nx, z0 = az+uz*2+nz
          if (!open(x0+ux*(len/2-2),z0+uz*(len/2-2),.8)) continue
          const count = Math.max(1,Math.round((len-4)/(low ? 10 : 7)*(.75+.5*rnd())))
          out.walk.push(x0,y,z0,Math.atan2(-uz,ux),len-4,count,1,rnd())
        }
      }
    }
  }
}

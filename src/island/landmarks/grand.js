// Grand Central Terminal and the slab behind it. The terminal: a stone
// block on its lot, hollowed at ground level on 42nd Street where the
// explorable main concourse (expansion/interiors.js) stands inside the
// footprint behind its glazed front and open doorway, three great
// arched windows on each side, paired columns before the front, the
// main cornice and attic, the
// copper roof over the concourse, and the clock group crowning the 42nd
// Street front (a lit clock face between two sculpted masses). Behind it,
// straddling Park Avenue, the octagonal precast slab on its podium,
// broad faces up and down the avenue.
//
// The footprint data has the terminal (45.8 m) and the slab's podium
// (47.9 m) but not the slab, so the slab's 246 m are the building's own.
import {Batch} from '../../world/batch.js'
import {above,inside,Layer,STREET,WATER,paint,facade,rect,chamfer,prism,walls,lid,loft,box,drum,
  block,column,footprint,lofted,grow,finish,cornice,parapet,ccw,ngon,hollowPrism} from './kit.js'

const TERMINAL = ccw([796.2,441.7,738,441.5,738.1,439.1,717.8,439,718.1,353.1,738.2,353.2,738.2,350.1,805.1,350.4,804.7,441.8])
// The terminal ring with the concourse cavity cut into the 42nd
// Street front: the room (centre 734.6,396, 84 wide, 32 deep, front
// wall 22.3 m tall) sits in x 718..751.5, z 353.5..438.5, its glazed
// facade on the front line and its doorway at z 396.
const TERMINAL_NOTCH = ccw([796.2,441.7,738,441.5,738.1,439.1,717.8,439,717.9,438.5,
  751.5,438.5,751.5,353.5,718,353.5,718.1,353.1,738.2,353.2,738.2,350.1,805.1,350.4,804.7,441.8])
const CUT = STREET+22.3
const PODIUM = ccw([918.4,351.8,918.2,441.3,917.4,442,821.6,441.7,821.6,435.7,805,435.7,805.2,356.7,821.7,356.8,821.7,352,822.1,351,917.7,351.2])
const MAIN = 28, ATTIC = 34, TOP = 45.8
// The front on 42nd Street faces downtown (-x).
const FRONT = 717.9, MZ = 396
// The slab: an elongated octagon across the avenue.
const SLAB = {x:866,z:396,hx:21,hz:46,cut:10,podium:47.9,top:246}
// Heights inside each building: the terminal's, up to its clock, and the slab's.
const at = inside(TOP,FRONT,MZ), slab = inside(SLAB.top,SLAB.x,SLAB.z)

const stone = paint(0xd9c7a6,'stone')
const stoneShade = paint(0xb7a385,'stone',0,.85)
const copper = paint(0x5d9a86,'iron')
const glassWarm = paint(0xffd59a,'glass',.75)
const sash = paint(0x3a3448,'iron')
const clockFace = paint(0xfff4dc,'light',1.4)
const gilt = paint(0xe9b25c,'zinc',.25)
const precast = paint(0xa7a4ae,'stone')
const roof = paint(0x6a6070,'tar')
const looks = facade('suite',{pitch:3.3,floor:4.2,seed:1913,family:[9,4]})
const slabLooks = facade('office',{pitch:1.6,floor:3.8,xFill:.55,yFill:.62,seed:1963,family:[1,9]})

// A great arched window on a face: dark sash, warm glass that glows after
// dark, a semicircular head. (u,v): the face's outward and along axes.
function arch(L,o,ux,uz,vx,vz,v,y0,w,h) {
  const n = [ux,0,uz], r = w/2, d = .15
  const p = (s,y,e=d) => [o[0]+ux*e+vx*(v+s),y,o[1]+uz*e+vz*(v+s)]
  L.quad(p(-r-.6,y0-.6,d*.5),p(r+.6,y0-.6,d*.5),p(r+.6,y0+h+.6,d*.5),p(-r-.6,y0+h+.6,d*.5),n,sash)
  L.quad(p(-r,y0),p(r,y0),p(r,y0+h),p(-r,y0+h),n,glassWarm,{glow:[.95,.95,.6,.6]})
  const N = 8
  for (let k = 0; k < N; k++) {
    const a0 = Math.PI*k/N, a1 = Math.PI*(k+1)/N
    L.tri(p(0,y0+h),p(r*Math.cos(a0),y0+h+r*Math.sin(a0)),p(r*Math.cos(a1),y0+h+r*Math.sin(a1)),n,glassWarm,[.6,.5,.5])
    // The stone voussoirs round the head.
    L.quad(p((r+.01)*Math.cos(a0),y0+h+(r+.01)*Math.sin(a0),d*1.5),p((r+1.4)*Math.cos(a0),y0+h+(r+1.4)*Math.sin(a0),d*1.5),
      p((r+1.4)*Math.cos(a1),y0+h+(r+1.4)*Math.sin(a1),d*1.5),p((r+.01)*Math.cos(a1),y0+h+(r+.01)*Math.sin(a1),d*1.5),n,stone)
  }
  // Mullions across the glass.
  for (const s of [-r/3,r/3]) L.quad(p(s-.12,y0,d*2),p(s+.12,y0,d*2),p(s+.12,y0+h+r*.9,d*2),p(s-.12,y0+h+r*.9,d*2),n,sash)
  for (const y of [y0+h*.35,y0+h*.7]) L.quad(p(-r,y-.12,d*2),p(r,y-.12,d*2),p(r,y+.12,d*2),p(-r,y+.12,d*2),n,sash)
}

export function build() {
  const W = new Layer(true), T = new Layer(), F = new Layer()
  const shapes = []

  // The terminal's block, hollowed for the concourse below the cut
  // (its glazed front fills the opening), cornice and attic.
  hollowPrism(W,shapes,TERMINAL,TERMINAL_NOTCH,STREET-.4,CUT,at(MAIN),stone,{face:looks})
  cornice(T,TERMINAL,at(MAIN),stoneShade,{out:1.1,h:1.6})
  const attic = rect(761.5,MZ,42,44)
  walls(T,attic,at(MAIN),at(ATTIC),stone)
  cornice(T,attic,at(ATTIC),stoneShade,{out:.5,h:.8})
  lid(T,[TERMINAL],at(MAIN)-.02,roof)
  // The concourse roof: a long copper hip over the middle of the block.
  loft(T,rect(761.5,MZ,40,40),rect(761.5,MZ,12,32),at(ATTIC),at(41),copper)
  footprint(shapes,[grow(TERMINAL,1.1)],at(MAIN)-1.6,at(MAIN))
  // The attic as drawn, from the main roof up: below it the hollowed
  // block's own colliders stand, and the concourse stays open.
  block(shapes,761.5,MZ,42,44,at(MAIN),at(ATTIC))
  // The hip roof as drawn, in steps.
  lofted(shapes,rect(761.5,MZ,40,40),rect(761.5,MZ,12,32),at(ATTIC),at(41),1.5)

  // No arches on 42nd Street: the concourse's glazed front is the
  // facade there now, between the paired columns. Three arches on
  // each side remain.
  for (let i = 0; i < 4; i++) {
    const v = -24+i*16
    for (const s of [-1.6,1.6]) {
      drum(T,FRONT-1.3,MZ+v+s,at(4),at(25),.85,.8,8,stone)
      box(T,FRONT-1.3,at(2.5),MZ+v+s,2,1.5,2,stoneShade)
    }
  }
  box(T,FRONT-1.2,at(25),MZ,2.4,3,56,stoneShade)
  // The columns and their entablature stand proud of the front: solid.
  for (let i = 0; i < 4; i++) for (const s of [-1.6,1.6]) {
    block(shapes,FRONT-1.3,MZ-24+i*16+s,1,1,WATER,at(3.25))
    column(shapes,FRONT-1.3,MZ-24+i*16+s,at(3.25),at(25),.85)
  }
  block(shapes,FRONT-1.2,MZ,1.2,28,at(25)-1.5,at(25)+1.5)
  for (const [z,sz] of [[350.2,-1],[441.7,1]]) for (const x of [744,762,780])
    arch(T,[x,z],0,sz,1,0,0,at(4.5),9,11.5)

  // The clock group: a plinth above the attic, a lit clock between two
  // heavy sculpted masses, a gilt cresting.
  const cx = FRONT+3
  box(T,cx,at(ATTIC),MZ,4,4.5,22,stone)
  for (const s of [-1,1]) {
    box(T,cx-.3,at(ATTIC+4.5),MZ+s*6.5,3.2,5,6,stoneShade)
    drum(T,cx-.3,MZ+s*6.5,at(ATTIC+9.5),at(TOP-1.5),2.6,1.2,6,stone)
  }
  const clock = ngon(0,0,2.6,16)
  const pts = []
  for (let i = 0; i < clock.length; i += 2) pts.push([cx-1.4,at(ATTIC+7.2)+clock[i+1],MZ+clock[i]])
  for (let i = 0; i < pts.length; i++) T.tri([cx-1.4,at(ATTIC+7.2),MZ],pts[i],pts[(i+1)%pts.length],[-1,0,0],clockFace)
  drum(T,cx+1.2,MZ,at(ATTIC+4.5),at(TOP),2.3,1,8,gilt)
  // As drawn, from the attic up, so it does not fill the concourse.
  block(shapes,cx,MZ,2,11,at(ATTIC),at(TOP))

  // The slab's podium on its data footprint, then the slab.
  prism(W,PODIUM,STREET-.4,slab(SLAB.podium),precast,{face:slabLooks})
  cornice(T,PODIUM,slab(SLAB.podium),paint(0x7e7b88,'stone'),{out:.4,h:.8})
  lid(T,[PODIUM],slab(SLAB.podium)-.02,roof)
  footprint(shapes,[PODIUM],WATER,slab(SLAB.podium))
  const oct = chamfer(SLAB.x,SLAB.z,SLAB.hx,SLAB.hz,SLAB.cut)
  walls(W,oct,slab(SLAB.podium),slab(SLAB.top-8),precast,{face:slabLooks})
  // Two bands of mechanical floors, and a lit crown band.
  for (const h of [96,180]) walls(T,chamfer(SLAB.x,SLAB.z,SLAB.hx+.2,SLAB.hz+.2,SLAB.cut),slab(h),slab(h+3.6),paint(0x6e6a78,'stone'))
  walls(T,oct,slab(SLAB.top-8),slab(SLAB.top),paint(0xdfe4f0,'stone'),{glow:[.9,.4]})
  lid(T,[oct],slab(SLAB.top),roof)
  parapet(T,oct,slab(SLAB.top),1.2,precast)
  // The slab as drawn, its cut corners included.
  footprint(shapes,[oct],slab(SLAB.podium),slab(SLAB.top))

  // Far.
  prism(F,rect(761.5,MZ,43.5,46),STREET,at(MAIN),stone)
  loft(F,rect(761.5,MZ,40,40),rect(761.5,MZ,12,32),at(MAIN),at(41),copper)
  prism(F,rect(862,MZ,56,45),STREET,slab(SLAB.podium),precast)
  prism(F,oct,slab(SLAB.podium),slab(SLAB.top-8),precast)
  prism(F,oct,slab(SLAB.top-8),slab(SLAB.top),paint(0xdfe4f0,'stone'),{glow:[1.6,1]})
  const b = new Batch()
  relief(b,oct)
  const detail = b.geometry(true)
  detail.computeBoundingBox()
  detail.computeBoundingSphere()
  return finish({walls:W,trim:T,detail,far:F,shapes})
}

// The slab's precast fins, proud of the glass on all eight faces between
// its mechanical bands; the terminal's dentils and its copper roof's ridge
// and skylights.
function relief(b,oct) {
  const fin = {color:0xb9b6c0,kind:'stone'}, dentil = {color:0xc9b593,kind:'stone',ao:.85}
  const n = oct.length/2
  const spans = [[SLAB.podium,96],[99.6,180],[183.6,SLAB.top-8]]
  for (let k = 0; k < n; k++) {
    const ax = oct[2*k], az = oct[2*k+1], bx = oct[2*((k+1)%n)], bz = oct[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    if (((ax+bx)/2-SLAB.x)*nx+((az+bz)/2-SLAB.z)*nz < 0) { nx = -nx; nz = -nz }
    b.push((ax+bx)/2,0,(az+bz)/2,Math.atan2(nx,nz))
    const count = Math.max(1,Math.round(len/3.2))
    for (let i = 0; i <= count; i++) {
      const u = -len/2+i*len/count
      for (const [y0,y1] of spans) b.box(u,(slab(y0)+slab(y1))/2,.3,.45,slab(y1)-slab(y0),.6,fin)
    }
    b.pop()
  }
  // Dentils under the terminal's cornice on 42nd Street and the sides.
  for (let z = 354; z < 438; z += 1.2) b.box(FRONT-.35,at(MAIN)-1.1,z,.7,.5,.5,dentil)
  for (const zf of [350.1,441.7]) for (let x = 740; x < 804; x += 1.2) b.box(x,at(MAIN)-1.1,zf+(zf < 400 ? -.35 : .35),.5,.5,.7,dentil)
  // The roof ridge and its skylights.
  b.box(761.5,at(41)+.3,MZ,2.4,.6,64,{color:0x4a7e6e,kind:'iron'})
  for (let z = MZ-28; z <= MZ+28; z += 8) for (const s of [-1,1])
    b.box(761.5+s*7,at(39.4),z,3,.5,5,{color:0xd8eef0,kind:'glass',glow:.2})
}

export const grand = {
  key:'grand',
  name:'Grand Central Terminal',
  bins:['1035381','1085630'],
  ids:[150236124,3410638486],
  center:[818,396],
  radius:110,
  top:above(SLAB.top,SLAB.x,SLAB.z),
  build
}

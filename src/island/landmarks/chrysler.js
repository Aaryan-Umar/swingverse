// The Chrysler Building at Lexington and 42nd: the base on its lot, the
// setbacks to the 30th floor with their winged corner ornaments, the pale
// brick shaft with its dark window stripes, the steel birds leaning off
// the corners at the 61st floor, then the crown: seven stainless terraces
// whose arches step up and in on every face, rows of triangular windows
// lit along each arch, and the needle of the spire.
//
// Heights are the building's own (roof 282 m, spire 319 m above the
// street); the footprint data's 288.6 m falls inside the crown, so the
// data and this landmark share one frame without scaling.
import {Batch} from '../../world/batch.js'
import {above,inside,ccw,Layer,STREET,paint,facade,rect,notched,chamfer,prism,walls,lid,loft,drum,box,rod,
  block,column,finish,cornice,parapet,hollowPrism} from './kit.js'

// The lot from the footprint data.
const LOT = ccw([718.9,617.2,701.2,614.7,701.2,564.2,761.9,564.3,761.8,626.1,753.6,626.1,729.2,619.4])
// The lot ring with the lobby cavity cut into the west base: the
// explorable lobby (expansion/interiors.js; centre 716.6,595, 46
// wide, 30 deep, front wall 15.5 m tall) sits in x 701.2..732.8,
// z 571.4..618.6, its glazed facade on the west line, doorway at
// z 595. The room's north-west corner stands just past the lot's
// diagonal corner, so the notch keeps a stone wall north of it,
// along the diagonal, rather than leaving the glass corner bare.
const LOT_NOTCH = ccw([729.2,619.4,700.6,618.8,732.8,618.6,732.8,571.4,701.2,571.4,
  701.2,564.2,761.9,564.3,761.8,626.1,753.6,626.1])
const CUT = STREET+15.5
const CX = 731.5, CZ = 595.2

const SETBACKS = [
  {h:25,top:86},
  {h:21.5,top:108}
]
const BASE = 62, SHAFT = {h:16,notch:2.2,top:226}, CROWN = {h:12,top:238}
// The terraces: the half width of each, its vertical step, and its arch's
// rise for its own width.
const TERRACES = [11.5,10,8.4,6.8,5.2,3.8,2.6]
const STEP = 1.6, RISE = 1.05, ARCS = 5
const TIP = 319
// Heights inside the building, from the street to its tip.
const at = inside(TIP,CX,CZ)

const brick = paint(0xd9d2d4,'brick')
const brickWarm = paint(0xcfc2bc,'brick')
const trim = paint(0x8c8a9c,'stone')
const steel = paint(0xd6d6e6,'zinc')
const steelBright = paint(0xeeeef8,'zinc')
const steelDark = paint(0x6f6f88,'zinc',0,.8)
const roof = paint(0x6c6272,'tar')
const glass = paint(0xfff3d8,'light',1.5)
const doorway = paint(0xffc27a,'light',1.1)

const looks = facade('deco',{pitch:2.6,floor:3.7,seed:1930,family:[5,17]})
const base = facade('office',{pitch:3.2,floor:4,seed:1929,family:[5,17]})

// The terraces, built up: their bases, the ring heights along each arch.
export function terraces() {
  const out = []
  let y = at(CROWN.top)
  for (let i = 0; i < TERRACES.length; i++) {
    const R = TERRACES[i], next = TERRACES[i+1] ?? 0
    const top = next ? Math.acos(next/R) : Math.PI/2
    const rings = []
    for (let j = 0; j <= ARCS; j++) {
      const t = top*j/ARCS
      rings.push({r:R*Math.cos(t),y:y+STEP+R*RISE*Math.sin(t)})
    }
    out.push({R,y0:y,rings})
    y = rings.at(-1).y
  }
  return out
}

export function build() {
  const W = new Layer(true), T = new Layer(), F = new Layer()
  const shapes = []

  // The base on the lot, hollowed for the lobby below the cut (its
  // glazed front fills the opening), its cornice, the entrance on
  // Lexington Avenue.
  hollowPrism(W,shapes,LOT,LOT_NOTCH,STREET-.4,CUT,at(BASE),brickWarm,{face:base})
  cornice(T,LOT,at(BASE),trim,{out:.5,h:.9})
  parapet(T,LOT,at(BASE),1,brickWarm)
  box(T,CX,STREET,564.2-.5,9,14,1,trim)
  box(T,CX,STREET,564.2-1.05,6,9,.2,doorway)

  // Setbacks to the 30th floor.
  let y0 = at(BASE)
  for (const s of SETBACKS) {
    const r = rect(CX,CZ,s.h,s.h), y1 = at(s.top)
    walls(W,r,y0,y1,brick,{face:looks})
    lid(T,[r],y1,roof)
    cornice(T,r,y1,trim,{out:.4,h:.7})
    parapet(T,r,y1,1,brick)
    // As drawn, from the setback's own base, so the lobby stays open.
    block(shapes,CX,CZ,s.h,s.h,y0,y1)
    y0 = y1
  }
  // The winged ornaments on the 30th floor corners.
  const last = SETBACKS.at(-1)
  for (const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
    const x = CX+sx*(last.h-1.2), z = CZ+sz*(last.h-1.2)
    box(T,x,y0,z,2,5,2,steel)
    rod(T,[x,y0+4,z],[x+sx*2.6,y0+5.6,z],.35,steel)
    rod(T,[x,y0+4,z],[x,y0+5.6,z+sz*2.6],.35,steel)
  }

  // The shaft: pale brick, window stripes from the facade shader, dark
  // piers on the corners.
  const shaft = notched(CX,CZ,SHAFT.h,SHAFT.h,SHAFT.notch)
  walls(W,shaft,y0,at(SHAFT.top),brick,{face:looks})
  lid(T,[shaft],at(SHAFT.top),roof)
  for (const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]])
    box(T,CX+sx*(SHAFT.h-SHAFT.notch/2),y0,CZ+sz*(SHAFT.h-SHAFT.notch/2),SHAFT.notch+.3,at(SHAFT.top)-y0,SHAFT.notch+.3,
      paint(0x55526a,'brick'))
  block(shapes,CX,CZ,SHAFT.h,SHAFT.h-SHAFT.notch,y0,at(SHAFT.top))
  block(shapes,CX,CZ,SHAFT.h-SHAFT.notch,SHAFT.h,y0,at(SHAFT.top))
  // Bands of dark brick at the floors the building is known by.
  for (const h of [140,175,205]) for (const [sx,sz] of [[1,0],[-1,0],[0,1],[0,-1]])
    box(T,CX+sx*(SHAFT.h+.1),at(h),CZ+sz*(SHAFT.h+.1),sx ? .3 : 2*SHAFT.h-2*SHAFT.notch,1.2,sz ? .3 : 2*SHAFT.h-2*SHAFT.notch,
      paint(0x4c4a60,'brick'))

  // The birds at the 61st floor corners, leaning out on the diagonals.
  const y61 = at(SHAFT.top)
  for (const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
    const x = CX+sx*(SHAFT.h-.8), z = CZ+sz*(SHAFT.h-.8)
    rod(T,[x,y61-1.2,z],[x+sx*4.2,y61-.2,z+sz*4.2],.55,steel)
    rod(T,[x+sx*4.2,y61-.2,z+sz*4.2],[x+sx*5.2,y61-.9,z+sz*5.2],.35,steel)
    // Folded wings either side.
    rod(T,[x+sx*1.6,y61-1,z],[x+sx*3.2,y61-.6,z-sz*1.4],.22,steelDark)
    rod(T,[x,y61-1,z+sz*1.6],[x-sx*1.4,y61-.6,z+sz*3.2],.22,steelDark)
  }

  // The crown's foot, then the terraces.
  const foot = chamfer(CX,CZ,CROWN.h,CROWN.h,1.5)
  walls(T,foot,y61,at(CROWN.top),steelDark)
  lid(T,[foot],at(CROWN.top),steelDark)
  block(shapes,CX,CZ,CROWN.h,CROWN.h,y61,at(CROWN.top))
  for (const [i,t] of terraces().entries()) {
    const square = r => rect(CX,CZ,r,r)
    // The vertical step, then the arch as a cloister vault: every face
    // rises in a semicircle, so each terrace is an arch seen from any side.
    walls(T,square(t.R),t.y0,t.y0+STEP,steelDark)
    let lower = t.rings[0]
    for (const ring of t.rings.slice(1)) {
      loft(T,square(lower.r),square(ring.r),lower.y,ring.y,steel,{cap:false})
      lower = ring
    }
    lid(T,[square(lower.r)],lower.y,steel)
    arches(T,t)
    block(shapes,CX,CZ,(t.R+lower.r)/2,(t.R+lower.r)/2,t.y0,(t.y0+STEP+lower.y)/2)
    block(shapes,CX,CZ,lower.r,lower.r,t.y0,lower.y)
  }
  const crest = terraces().at(-1).rings.at(-1).y
  // The spire.
  drum(T,CX,CZ,crest-1,at(TIP),1.5,.06,6,steel)
  drum(T,CX,CZ,crest-1,crest+6,2,1.3,6,steel)
  column(shapes,CX,CZ,crest-1,at(TIP),.9)

  far(F,crest)
  const b = new Batch()
  ornament(b,y61,crest)
  const detail = b.geometry(true)
  detail.computeBoundingBox()
  detail.computeBoundingSphere()
  return finish({walls:W,trim:T,detail,far:F,shapes})
}

const chrome = {color:0xe9ecf6,kind:'zinc'}
const chromeDark = {color:0x7c7f98,kind:'zinc',ao:.85}
const brickDark = {color:0x3f3c52,kind:'brick'}
const brickGrey = {color:0x8e8a9c,kind:'brick'}
const crownLight = {color:0xfff1d0,kind:'light',glow:-1.6}

// The ornament in stainless steel: the frieze of wheels and the winged caps
// at the 31st floor, the eagles at the 61st, the ribs of the crown's
// arches, the spire's fins, the crown's lights after dark.
function ornament(b,y61,crest) {
  const last = SETBACKS.at(-1), yTop = at(last.top)
  b.push(CX,0,CZ)
  // The frieze: a dark brick band round the setback, wheels along it.
  for (let k = 0; k < 4; k++) {
    b.push(0,0,0,k*Math.PI/2)
    const half = last.h, yb = yTop-3.6
    b.box(0,yb,half+.12,2*half,2.2,.25,brickDark)
    b.box(0,yb+1.35,half+.16,2*half+.2,.35,.3,brickGrey)
    b.box(0,yb-1.3,half+.16,2*half+.2,.35,.3,brickGrey)
    const n = 9
    for (let i = 0; i < n; i++) {
      const x = -half+3+(2*half-6)*i/(n-1)
      b.rod([x,yb,half+.25],[x,yb,half+.5],.85,chrome,10)
      b.rod([x,yb,half+.5],[x,yb,half+.62],.35,chromeDark,8)
    }
    b.pop()
  }
  // The winged caps on the setback's corners.
  for (let k = 0; k < 4; k++) {
    b.push(0,0,0,Math.PI/4+k*Math.PI/2)
    const d = last.h*Math.SQRT2-1.6
    b.push(0,yTop,d,0)
    b.box(0,1.4,0,1.6,2.8,1.6,chromeDark)
    b.sphere(0,3.4,.2,.9,1.1,1.3,chrome,8,5)
    for (const s of [-1,1]) {
      // A swept wing: three feathers fanning back and up.
      for (let f = 0; f < 3; f++) {
        const tip = [s*(2.2+f*.9),3.2+f*1.1,-1.2-f*.6]
        b.tri([s*.6,2.6,.4],[s*.6,3.8,-.4],tip,chrome)
        b.tri([s*.6,3.8,-.4],[s*.6,2.6,.4],tip,chromeDark)
      }
    }
    b.pop()
    b.pop()
  }
  // The eagles: heads, beaks and spread tails over the corners.
  for (let k = 0; k < 4; k++) {
    b.push(0,0,0,Math.PI/4+k*Math.PI/2)
    const d = (SHAFT.h-.8)*Math.SQRT2
    b.push(0,y61,d,0)
    b.sphere(0,-.1,6.1,.75,.7,.9,chrome,8,5)
    b.rod([0,-.1,6.8],[0,-.5,7.7],.28,chromeDark,6,.04)
    for (const s of [-1,1]) for (let f = 0; f < 4; f++) {
      const a = (f+1)*.28*s
      b.tri([0,-.9,1.4],[Math.sin(a)*3.2,-1.1+f*.2,1.4+Math.cos(a)*1.6],[Math.sin(a+.14*s)*3.2,-1.1+f*.2,1.4+Math.cos(a+.14*s)*1.6],chrome)
    }
    b.pop()
    b.pop()
  }
  // The crown: a stainless rib along every arch, and spokes.
  for (const t of terraces()) {
    const H = t.R*RISE, y0 = t.y0+STEP, R = t.R
    for (let k = 0; k < 4; k++) {
      b.push(0,0,0,k*Math.PI/2)
      const pts = []
      for (let j = 0; j <= 10; j++) {
        const a = Math.PI*j/10
        pts.push([R*Math.cos(a),y0+H*Math.sin(a),R+.2])
      }
      b.line(pts,.16,chrome,4)
      for (let j = 1; j < 6; j++) {
        const a = Math.PI*j/6
        b.rod([.25*R*Math.cos(a),y0+.25*H*Math.sin(a),R+.18],[.55*R*Math.cos(a),y0+.55*H*Math.sin(a),R+.18],.07,chromeDark,4)
      }
      // After dark the triangles shine through a glow strip under the arch.
      b.quad([-R*.92,y0+.05,R+.22],[R*.92,y0+.05,R+.22],[R*.92,y0+.45,R+.22],[-R*.92,y0+.45,R+.22],crownLight)
      b.pop()
    }
  }
  // The spire's fins.
  for (let k = 0; k < 4; k++) {
    b.push(0,0,0,k*Math.PI/2+Math.PI/4)
    b.tri([0,crest-1,1.6],[0,crest-1,.2],[0,at(TIP)-6,.15],chrome)
    b.tri([0,crest-1,.2],[0,crest-1,1.6],[0,at(TIP)-6,.15],chrome)
    b.pop()
  }
  b.pop()
}

// Each face of a terrace stands as an arch: a steel panel in the face's
// plane whose top is a semicircle (the vault behind it fills the
// terrace), and a sunburst of triangular windows following the curve,
// points outward, lit warm white.
function arches(L,t) {
  const H = t.R*RISE, y0 = t.y0+STEP, R = t.R
  const N = 12, lift = .08
  for (const [ux,uz,vx,vz] of [[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0]]) {
    const n = [ux,0,uz]
    const p = (v,y,d=lift) => [CX+ux*(R+d)+vx*v,y,CZ+uz*(R+d)+vz*v]
    // The panel: its foot under the arch, then a fan to the curve.
    L.quad(p(R,t.y0),p(-R,t.y0),p(-R,y0),p(R,y0),n,steelDark)
    for (let k = 0; k < N; k++) {
      const a0 = Math.PI*k/N, a1 = Math.PI*(k+1)/N
      L.tri(p(0,y0),p(R*Math.cos(a0),y0+H*Math.sin(a0)),p(R*Math.cos(a1),y0+H*Math.sin(a1)),n,k%2 ? steel : steelBright)
    }
    // The sunburst: triangles on their base, pointing out along the arch.
    const count = Math.max(5,Math.round(R*.9))
    for (let k = 0; k < count; k++) {
      const a0 = Math.PI*(k+.14)/count, a1 = Math.PI*(k+.86)/count, am = (a0+a1)/2
      const at = (r,a) => p(r*R*Math.cos(a),y0+r*H*Math.sin(a),lift*2)
      L.tri(at(.6,a0),at(.6,a1),at(.9,am),n,glass,[1.6,1.6,.9])
    }
  }
}

// The far silhouette: the stepped tower and a crown of three arches.
function far(F,crest) {
  prism(F,rect(CX,CZ,30,30),STREET,at(BASE),brickWarm)
  prism(F,rect(CX,CZ,22,22),at(BASE),at(108),brick)
  prism(F,rect(CX,CZ,SHAFT.h,SHAFT.h),at(108),at(SHAFT.top),brick)
  const t = terraces()
  for (const [i,j] of [[0,3],[3,5],[5,null]]) {
    const a = t[i], top = j ? t[j].y0 : crest, r = j ? t[j].R : 1.2
    loft(F,rect(CX,CZ,a.R,a.R),rect(CX,CZ,r,r),a.y0,top,steel,{glow:[1.1,.6],cap:!j})
  }
  drum(F,CX,CZ,crest,at(TIP),1.2,.05,3,steel,{glow:[.8,.4]})
}

export const chrysler = {
  key:'chrysler',
  name:'Chrysler Building',
  bins:['1036156'],
  ids:[20613031],
  center:[CX,CZ],
  radius:44,
  top:above(TIP,CX,CZ),
  build
}

// Two glass towers by Bryant Park and Grand Central. The tower on
// Vanderbilt Avenue: a terracotta-ribbed base, then a shaft whose corners
// are cut back further at every stage so the faces slip past each other
// as it climbs, a crown of four tapering glass blades and a spire. Across
// the park on Sixth Avenue: a faceted crystal over a podium, its corners
// folded in, a sloping top and a tall spire, lit along its folds.
import {Batch} from '../../world/batch.js'
import {above,inside,Layer,STREET,WATER,paint,facade,rect,chamfer,prism,walls,lid,loft,drum,
  block,column,footprint,lofted,finish,cornice,ccw,fins,bands,outline,every,done,edges,
  hollowPrism} from './kit.js'

const terracotta = {color:0xd8b49a,kind:'ceramic'}
const terracottaShade = {color:0xb08f7a,kind:'ceramic',ao:.85}
const mullion = {color:0xdfe3ea,kind:'zinc'}
const edgeLight = {color:0xf2f8ff,kind:'light',glow:1.5}
const lobby = {color:0xffd9a8,kind:'light',glow:1.1}

// The stages of a chamfered shaft, each tier joined to the one above by
// sloping slips; returns the top ring.
function stages(W,T,b,shapes,cx,cz,tiers,glass,look,at,{finStep = 3,band = 8.4} = {}) {
  let prev = null
  for (const t of tiers) {
    const r = chamfer(cx,cz,t.hx,t.hz,t.cut), y0 = at(t.y0), y1 = at(t.y1)
    if (prev) loft(T,prev.r,r,prev.y1,y0+.01,glass,{cap:false})
    walls(W,r,y0,y1,glass,{face:look})
    fins(b,r,y0,y1,mullion,{step:finStep,w:.25,d:.45})
    bands(b,r,every(y0,y1,band),terracottaShade,{h:.6,d:.3})
    outline(b,r,y1,edgeLight,.12)
    // The tier as drawn, its cut corners included, and the slips under it.
    footprint(shapes,[r],y0,y1)
    if (prev) lofted(shapes,prev.r,r,prev.y1,y0,2)
    prev = {r,y1}
  }
  return prev
}

// One Vanderbilt-style tower: the whole block from 42nd to 43rd.
const V = {x:731.7,z:285.8,hx:30.6,hz:32.9}
const VTIERS = [
  {y0:32,y1:128,hx:28.5,hz:30.5,cut:4},
  {y0:134,y1:226,hx:27,hz:29,cut:8},
  {y0:232,y1:304,hx:24.5,hz:26.5,cut:12},
  {y0:310,y1:362,hx:21,hz:23,cut:14}
]
const VCROWN = 398, VTIP = 427

function vanderbilt() {
  // Heights inside the building, from the street to its top.
  const at = inside(VTIP,V.x,V.z)
  const W = new Layer(true), T = new Layer(), F = new Layer(), b = new Batch(), shapes = []
  const look = facade('glass',{pitch:1.5,floor:4.4,seed:2020,coat:[.78,.9,1.18,.08],family:[4,19]})
  const lot = rect(V.x,V.z,V.hx,V.hz)
  // The base: terracotta piers over a tall lobby, its glass front on 42nd.
  prism(W,lot,STREET-.4,at(32),{color:[.84,.72,.64],kind:'ceramic'},{face:facade('office',{pitch:3,floor:5,seed:2021,family:[4,19]})})
  cornice(T,lot,at(32),paint(0xb08f7a,'ceramic'),{out:.6,h:1})
  footprint(shapes,[lot],WATER,at(32))
  fins(b,lot,STREET,at(32),terracotta,{step:2.4,w:.5,d:.7})
  b.box(V.x-V.hx-.4,STREET+9,V.z,.3,18,34,lobby)
  const top = stages(W,T,b,shapes,V.x,V.z,VTIERS,paint(0x7d9ab6,'glass',.05),look,at)
  // The crown: four glass blades leaning in to a point, lit within.
  loft(T,top.r,chamfer(V.x,V.z,6,6,2),top.y1,at(VCROWN),paint(0xa9c4dc,'glass',.35))
  edges(b,top.r,(b,len) => b.tri([-len/2+1,top.y1,.2],[len/2-1,top.y1,.2],[0,top.y1+14,-3],{color:0xdbeaf7,kind:'glass',glow:.6}),8)
  // After dark the crown is lit from within: its blades glow and a line
  // of light runs up every edge to the spire.
  edges(b,top.r,(b,len) => b.tri([-len/2+1.4,top.y1+.4,.3],[len/2-1.4,top.y1+.4,.3],[0,top.y1+12,-2.6],{color:0xeaf4ff,kind:'light',glow:-2}),8)
  const apex = chamfer(V.x,V.z,6,6,2)
  for (let k = 0; k < top.r.length; k += 2) {
    const m = Math.floor(k/2)*2 % apex.length
    b.rod([top.r[k],top.y1,top.r[k+1]],[apex[m],at(VCROWN),apex[m+1]],.35,{color:0xf2f8ff,kind:'light',glow:-2.4},4)
  }
  b.rod([V.x,at(VCROWN),V.z],[V.x,at(VCROWN)+10,V.z],.9,{color:0xf2f8ff,kind:'light',glow:-2},6)
  lofted(shapes,top.r,chamfer(V.x,V.z,6,6,2),top.y1,at(VCROWN),2.5)
  drum(T,V.x,V.z,at(VCROWN),at(VTIP),1.2,.08,6,paint(0xe6eef6,'zinc',.6))
  column(shapes,V.x,V.z,WATER,at(VTIP),1)
  b.sphere(V.x,at(VTIP)+.3,V.z,.5,.5,.5,{color:0xff3a2a,kind:'light',glow:2},6,4)
  // Far.
  prism(F,lot,STREET,at(32),{color:[.8,.68,.6],kind:'ceramic'},{cap:false})
  for (const t of VTIERS) prism(F,chamfer(V.x,V.z,t.hx,t.hz,t.cut),at(t.y0-6),at(t.y1),{color:[.5,.6,.72],kind:'glass'},{cap:false})
  loft(F,top.r,chamfer(V.x,V.z,6,6,2),top.y1,at(VCROWN),{color:[.7,.8,.9],kind:'glass',glow:1.2})
  drum(F,V.x,V.z,at(VCROWN),at(VTIP),.8,.05,3,{color:[.9,.9,.95],kind:'zinc',glow:.8})
  return finish({walls:W,trim:T,detail:done(b),far:F,shapes})
}

export const vanderbilt1 = {
  key:'vanderbilt',name:'Tower on Vanderbilt Avenue',
  bins:['1090825'],ids:[3501043565],center:[V.x,V.z],radius:48,top:above(VTIP,V.x,V.z),build:vanderbilt
}

// The crystal on Sixth Avenue at 42nd Street.
const LOT6 = ccw([705.3,-374,744.8,-373.8,762.8,-373.6,762.7,-353.2,762.4,-305.6,762.2,-282,761.9,-243.7,700.8,-244.2,
  701,-279.8,701.5,-340.4,701.6,-363.1,705.2,-363.1])
const C = {x:733,z:-300}
const CTIERS = [
  {y0:30,y1:120,hx:27,hz:33,cut:9},
  {y0:124,y1:200,hx:25,hz:30,cut:12},
  {y0:204,y1:250,hx:22,hz:27,cut:14},
  {y0:254,y1:270.6,hx:18,hz:22,cut:12}
]
const CTOP = 300, CTIP = 366

// Where it stands, for its heights.
const CRYSTAL = [732,-309]
function crystal() {
  // Heights inside the building, from the street to its top.
  const at = inside(CTIP,...CRYSTAL)
  const W = new Layer(true), T = new Layer(), F = new Layer(), b = new Batch(), shapes = []
  const look = facade('glass',{pitch:1.5,floor:4.2,seed:2009,coat:[.86,.95,1.12,.12],family:[11,7]})
  prism(W,LOT6,STREET-.4,at(30),{color:[.78,.82,.86],kind:'glass'},{face:facade('glass',{pitch:3,floor:5,seed:2008,family:[11,7]})})
  cornice(T,LOT6,at(30),paint(0x9aa4b0,'zinc'),{out:.4,h:.7})
  lid(T,[LOT6],at(30)-.02,paint(0x5f6b5a,'leaf'))
  footprint(shapes,[LOT6],WATER,at(30))
  const top = stages(W,T,b,shapes,C.x,C.z,CTIERS,paint(0x8aa3b8,'glass',.05),look,at,{finStep:4.5,band:12.6})
  // The folded corners lit from base to top.
  for (const t of CTIERS) {
    const r = chamfer(C.x,C.z,t.hx+.2,t.hz+.2,t.cut)
    for (let i = 1; i < r.length/2; i += 2) b.rod([r[2*i],at(t.y0),r[2*i+1]],[r[2*i],at(t.y1),r[2*i+1]],.14,edgeLight,4)
  }
  // The sloping top, high on the north (uptown) side: the top ring drawn
  // in toward a ridge.
  const r = top.r
  const slope = r.slice()
  for (let i = 0; i < slope.length; i += 2) slope[i] = C.x+12+(slope[i]-C.x)*.25
  loft(T,r,slope,top.y1,at(CTOP),paint(0x9fbad0,'glass',.25))
  outline(b,slope,at(CTOP)+.1,edgeLight,.15)
  lofted(shapes,r,slope,top.y1,at(CTOP),1.5)
  drum(T,C.x+12,C.z,at(CTOP),at(CTIP),1.4,.08,6,paint(0xe6eef6,'zinc',.6))
  column(shapes,C.x+12,C.z,WATER,at(CTIP),1)
  b.sphere(C.x+12,at(CTIP)+.3,C.z,.5,.5,.5,{color:0xff3a2a,kind:'light',glow:2},6,4)
  prism(F,rect(C.x,C.z,30,36),STREET,at(30),{color:[.7,.75,.8],kind:'glass'},{cap:false})
  for (const t of CTIERS) prism(F,chamfer(C.x,C.z,t.hx,t.hz,t.cut),at(t.y0-4),at(t.y1),{color:[.55,.65,.75],kind:'glass'},{cap:false})
  loft(F,r,slope,top.y1,at(CTOP),{color:[.7,.8,.9],kind:'glass',glow:1})
  drum(F,C.x+12,C.z,at(CTOP),at(CTIP),.8,.05,3,{color:[.9,.9,.95],kind:'zinc',glow:.8})
  return finish({walls:W,trim:T,detail:done(b),far:F,shapes})
}

export const crystal6 = {
  key:'crystal6',name:'Crystal tower on Sixth Avenue',
  bins:['1087268'],ids:[2069889090],center:CRYSTAL,radius:72,top:above(CTIP,...CRYSTAL),build:crystal
}

// The main library on Fifth Avenue: a long marble palace, hollowed at
// ground level behind its front where the explorable Rose Main
// Reading Room (expansion/interiors.js) stands inside the footprint,
// its glazed facade on the front line and its open doorway reached
// through the centre portico's paired columns under an attic of
// statuary, tall arched windows along the wings outside the room's
// span, a balustrade over the cornice; before it the raised terrace
// with its steps, the two lions on their plinths, fountains,
// flagpoles and planted urns. The park behind it is not drawn here.
const LIB = ccw([661.8,-40.6,661.8,-5.7,662.5,-5.7,662.5,6,661.8,6,661.8,40.8,651.7,40.8,617.8,40.7,617.8,46.9,588.4,46.9,
  588.4,40.4,543.6,40.3,543.6,-40.7,554.6,-40.7,554.6,-41.6,565,-41.6,565,-41.2,640.6,-41.1,640.6,-41.4,650.9,-41.4,
  650.9,-40.7])
// The library ring with the reading-room cavity cut into the Fifth
// Avenue front (portico projection included, so the colonnade stands
// open over the vestibule): the room (centre 603,26.6, 88 wide, 27
// deep, front wall 17.5 m over the terrace) sits in x 558.4..647.6,
// z 12.5..40.7, its doorway at x 603.
const LIB_NOTCH = ccw([661.8,-40.6,661.8,-5.7,662.5,-5.7,662.5,6,661.8,6,661.8,40.8,
  647.6,40.75,647.6,12.5,558.4,12.5,558.4,40.35,543.6,40.3,543.6,-40.7,554.6,-40.7,
  554.6,-41.6,565,-41.6,565,-41.2,640.6,-41.1,640.6,-41.4,650.9,-41.4,650.9,-40.7])
const FRONT = 40.7, PORCH = 46.9, LX = 603, TERRACE = 1.8, CURB = 74
const CUT = STREET+TERRACE+17.5
const marble = {color:0xe9e1d2,kind:'stone'}, marbleShade = {color:0xc4b9a6,kind:'stone',ao:.85}
const windowLit = {color:0xffd9a2,kind:'glass',glow:.9}
const water = {color:0x7fb4c8,kind:'glass',glow:.15}

function arched(b,x,y0,w,h,z,st) {
  // A tall window with a round head on the plane z (facing +z).
  const r = w/2
  b.quad([x-r,y0,z],[x+r,y0,z],[x+r,y0+h,z],[x-r,y0+h,z],st)
  for (let k = 0; k < 8; k++) {
    const a0 = Math.PI*k/8, a1 = Math.PI*(k+1)/8
    b.tri([x,y0+h,z],[x+r*Math.cos(a0),y0+h+r*Math.sin(a0),z],[x+r*Math.cos(a1),y0+h+r*Math.sin(a1),z],st)
  }
  b.box(x,y0-.3,z+.15,w+.8,.4,.5,marbleShade)
}

const LIBRARY = [603,16]
function library() {
  const W = new Layer(true), T = new Layer(), F = new Layer(), b = new Batch(), shapes = []
  // Heights inside the building, from the street to its roof; the
  // balustrade over it stays at its real 1.2 m (the registry's top).
  const at = inside(25.2,...LIBRARY), top = at(24)
  // Hollowed for the reading room below the cut; the full palace,
  // portico projection and all, stands above it.
  hollowPrism(W,shapes,LIB,LIB_NOTCH,STREET-.4,CUT,top,
    {color:[.91,.88,.82],kind:'stone'},
    {face:facade('home',{pitch:4.6,floor:7.5,xFill:.5,yFill:.62,seed:1911,family:[6,2]}),
     colliderTop:top+1.2})
  cornice(T,LIB,top,paint(0xd9cfbe,'stone'),{out:1,h:1.6})
  lid(T,[LIB],top,paint(0x7a7280,'tar'))
  // The balustrade over the cornice.
  edges(b,LIB,(b,len) => {
    b.box(0,top+.15,-.1,len,.3,.5,marble)
    b.box(0,top+1.05,-.1,len,.2,.55,marble)
    for (let x = -len/2+.4; x < len/2; x += .5) b.rod([x,top+.3,-.1],[x,top+.95,-.1],.09,marble,4)
  },3)
  // Fifth Avenue front: wings of tall arched windows, the portico.
  // The terrace stands at its real height, level with the reading
  // room's floor and doorway; the front's other parts keep their
  // scaled heights over it.
  const y0 = STREET+TERRACE, up = h => at(TERRACE+h), terrace = TERRACE
  const span = (a,c) => [(up(a)+up(c))/2,up(c)-up(a)]
  for (const x of [549,556,563,570,577,584,622,629,636,643,650,657]) {
    // Inside the room's span the glazed facade is the front: no
    // painted window or pilaster may cross the opening below the cut.
    if (x < 558 || x > 648)
      arched(b,x,up(3),3,up(10.5)-up(3),FRONT+.05,windowLit)
    const py0 = x+3.5 > 558 && x+3.5 < 648 ? CUT : y0
    b.box(x+3.5,(py0+top)/2,FRONT+.35,.9,top-py0,.7,marble)
  }
  // The portico stands open: no arch backing or door leaf, the
  // reading room's doorway is reached between the paired columns,
  // which stand on the piers between the three arches (the centre
  // arch, and the doorway behind it, left clear) and are solid.
  for (const x of [589.4,591.2,596.9,598.7,607.3,609.1,614.8,616.6]) {
    b.rod([x,y0,PORCH+1.6],[x,up(13.5),PORCH+1.6],.55,marble,10)
    b.box(x,y0+.3,PORCH+1.6,1.6,.6,1.6,marbleShade)
    b.box(x,up(13.5)+.4,PORCH+1.6,1.5,.8,1.5,marbleShade)
    column(shapes,x,PORCH+1.6,WATER,up(13.5),.55)
  }
  const [ey,eh] = span(14.3,16.1), [ay,ah] = span(16.1,19.9)
  b.box(LX,ey,PORCH+1.4,31,eh,2.6,marble)
  b.box(LX,ay,PORCH+.9,24,ah,1.6,marbleShade)
  for (const x of [592,598,608,614]) {
    const u = up(16.1)
    b.box(x,u+.7,PORCH+2.2,1,.8,1,marble)
    b.rod([x,u+1.1,PORCH+2.2],[x,u+3.3,PORCH+2.2],.38,marble,6)
    b.sphere(x,u+3.7,PORCH+2.2,.35,.42,.35,marble,6,4)
  }
  // The terrace: paving, balustrade, steps, lions, fountains, urns, flags.
  const tz0 = PORCH+.1, tz1 = CURB-1
  b.box(LX,STREET+terrace/2,(tz0+tz1)/2,118,terrace,tz1-tz0,{color:0xcfc6b6,kind:'stone'})
  block(shapes,LX,(tz0+tz1)/2,59,(tz1-tz0)/2,WATER,y0)
  // The portico vestibule's floor, terrace level from the columns
  // back to the reading room's threshold.
  b.box(LX,STREET+terrace/2,(40.2+tz0)/2,29.4,terrace,tz0-40.2,{color:0xcfc6b6,kind:'stone'})
  block(shapes,LX,(40.2+tz0)/2,14.7,(tz0-40.2)/2,WATER,y0)
  for (const s of [-1,1]) {
    const x0 = s < 0 ? 545 : 617, x1 = s < 0 ? 589 : 661
    b.box((x0+x1)/2,y0+.5,tz1-.3,x1-x0,1,.6,marble)
    for (let x = x0+.4; x < x1; x += .6) b.rod([x,y0,tz1-.3],[x,y0+.9,tz1-.3],.1,marble,4)
    // A lion on its plinth by the steps, facing the avenue.
    const lx = s < 0 ? 584 : 622
    b.box(lx,y0+1.2,tz1-3,3,2.4,5,marble)
    b.push(lx,y0+2.4,tz1-3)
    b.box(0,.7,-.6,1.4,1.2,3.2,marbleShade)
    b.sphere(0,1.5,1.1,.95,.9,.8,marbleShade,8,5)
    b.sphere(0,1.6,1.6,.5,.5,.55,marble,6,4)
    b.box(0,.25,1.3,1.2,.5,1,marbleShade)
    b.pop()
    block(shapes,lx,tz1-3,1.5,2.5,WATER,y0+2.4)
    // A fountain basin.
    const fx = s < 0 ? 558 : 648
    b.rod([fx,y0,tz0+8],[fx,y0+.8,tz0+8],3.2,marbleShade,16)
    b.rod([fx,y0+.8,tz0+8],[fx,y0+.82,tz0+8],2.9,water,16)
    b.rod([fx,y0,tz0+8],[fx,y0+2.2,tz0+8],.4,marble,8)
    // Urns with clipped trees and flagpoles.
    for (const ux of s < 0 ? [567,576] : [630,639]) {
      b.rod([ux,y0,tz1-6],[ux,y0+1,tz1-6],.7,marbleShade,8,.9)
      b.sphere(ux,y0+2.2,tz1-6,1,1.2,1,{color:0x587a46,kind:'leaf'},7,5)
    }
    const px = s < 0 ? 580 : 626
    b.rod([px,y0,tz0+3],[px,y0+15,tz0+3],.12,{color:0x9aa0aa,kind:'zinc'},6)
    b.quad([px,y0+12.5,tz0+3],[px+s*3.4,y0+12.5,tz0+3],[px+s*3.4,y0+14.6,tz0+3],[px,y0+14.6,tz0+3],
      {color:s < 0 ? 0x3a5ea8 : 0xb8343a,kind:'cloth'})
  }
  // Steps down to the avenue in the middle.
  for (let i = 0; i < 6; i++) b.box(LX,STREET+terrace*(i+1)/12,tz1+1.6-i*.35,30,terrace*(i+1)/6,.36,marbleShade)
  prism(F,LIB,STREET,top,{color:[.9,.87,.8],kind:'stone'})
  return finish({walls:W,trim:T,detail:done(b),far:F,shapes})
}

export const library5 = {
  key:'library',name:'The main library on Fifth Avenue',
  bins:['1034194'],ids:[3448643708],center:LIBRARY,radius:86,top:inside(25.2,...LIBRARY)(24)+1.2,build:library
}

// The Flatiron Building, close up: the wedge between Fifth Avenue and
// Broadway at 23rd Street, its rounded prow facing up Madison Square.
// Built as a column is: a rusticated limestone base with tall shop windows
// between its blocked piers, a pale terracotta shaft gridded by piers and
// floor ledges so every window sits in its own reveal, the shallow bay
// windows that ripple along both long fronts, the capital's arched windows
// under a frieze of rosettes, the great cornice on its consoles and
// dentils, and the attic above it with its balustrade. At the point the
// one-storey glass prow shop, cut open where the explorable lobby's
// glazed gallery (expansion/interiors.js) runs out through it to the
// street door, the tapered room hollowed inside the wedge behind it.
// After dark the piers and the base are washed
// warm from the street, the point floodlit from the plaza and the crown
// brightest under the cornice. North of the point the plaza (paving.js;
// its trees, lamps, tables and people are dress/squares.js) and up
// Broadway Worth Square with its granite obelisk.
//
// Drawn in the island's frame with its walls (the lit rooms), its trim
// and the city's batch; every part that stands out far enough to land on
// or swing from has its collider beside it.
import {inside,ccw,STREET,WATER,paint,facade,prism,walls,lid,loft,cornice,parapet,footprint,block,grow,edges,wallSegment} from './kit.js'
import {reverse} from '../polygon.js'
import {pave} from './paving.js'
import {drum,turned,lofted,rect,column} from './kit.js'

// The footprint, from the data (rounded at the prow, north).
export const WEDGE = ccw([-852.3,98.8,-845.1,98.8,-844.5,99.5,-844.8,100.3,-851,102.8,-853.4,105.5,-903.2,126.5,-904.8,126.2,
  -906.1,125.1,-906.5,123.5,-906.3,100.7,-905.6,98.9,-904.4,98,-903,97.6,-854,97.9])
// The explorable lobby's cavity (expansion/interiors.js): the tapered
// room (centre -880,107.2, 22 wide at the back narrowing to 8.8 at
// the front, 34 deep, front wall 13.5 m tall) and its glazed entry
// gallery running along the prow axis to the street door at -847,99.
// In room-local metres (u across, v toward the door) the cavity is
// the room trapezoid widened past its walls, narrowing to the
// gallery corridor and out through the prow; below the cut the
// wedge's colliders leave it open, above it the wedge is whole.
const ROOM_YAW = Math.atan2(.97,-.241)
const roomAt = ([u,v]) => [
  -880+u*Math.cos(ROOM_YAW)+v*Math.sin(ROOM_YAW),
  107.2-u*Math.sin(ROOM_YAW)+v*Math.cos(ROOM_YAW)]
// Clipped to the wedge: the corridor sides leave through the south
// front and the prow's north curve, and the cavity follows the
// wedge's own boundary round the point between those exits, so it
// never stands outside the footprint it is cut from.
const CAVITY = [
  ...[[11.7,-17.7],[5.1,17.3],[3.5,17.3]].map(roomAt),
  [-856.7,97.85],[-854,97.9],[-852.3,98.8],[-845.1,98.8],[-844.5,99.5],
  [-844.8,100.3],[-851,102.8],[-852,103.85],
  ...[[-3.5,17.3],[-5.1,17.3],[-11.7,-17.7]].map(roomAt),
].flat()
const CUT = STREET+13.5
// Where the building's heights are read.
export const IRON_AT = [-825,190]
// Real heights (m): the base's top, the band above the transition storey,
// the shaft's top, the cornice and the roof.
const H = {shop:4.4,base:16,band:20,shaft:71,capital:79.4,cornice:84,attic:89.6,top:91.5}
const at = inside(H.top,...IRON_AT)

// The palette, in values as much as hues: the rusticated limestone base and
// the capital's bands a step darker than the shaft, the shaft's piers the
// brightest stone with the walls and spandrels between them well below, the
// frieze under the cornice in its shadow and the cornice's edge lit. A
// negative glow is a floodlight, full after dark and a third of it by day,
// so by day it is kept low where the stone should take the light as it falls.
const lime = paint(0xae8a68,'stone')
const limeLit = paint(0xbc9774,'stone',-.5)
const limeWall = paint(0x8f6e56,'stone')
const limeJoint = paint(0x4a3434,'stone',0,.7)
const terra = paint(0xe9b27c,'stone',-.8)
// The wall between the piers and the spandrels under each window, deeper.
const wall = paint(0xa8714f,'stone')
const spandrel = paint(0x6e4636,'stone',0,.8)
const terraShade = paint(0xc08a5e,'stone',-.3,.85)
const crown = paint(0xf6bd80,'stone',-1.1)
const crownShade = paint(0xb47e58,'stone',-.5,.85)
const frieze = paint(0x7a5040,'stone',-.6,.8)
const soffit = paint(0x9a6444,'stone',-1.6,.9)
const rosette = paint(0xc48c5e,'stone',-.35)
// The two long fronts in two values, so the wedge reads from any side:
// Broadway's front faces the evening sun, warm buff; Fifth Avenue's and the
// back are in shade, cooler and two steps darker, and floodlit less.
const cool = (st,k = .66,g = .4) => ({...st,color:[st.color[0]*k*.95,st.color[1]*k*.97,st.color[2]*k*1.06],glow:st.glow*g})
const tone = sunny => sunny
  ? {lime,limeLit,limeWall,terra,wall,spandrel,terraShade,crown,crownShade,frieze,rosette}
  : Object.fromEntries(Object.entries({lime,limeLit,limeWall,terra,wall,spandrel,terraShade,crown,crownShade,frieze,rosette}).map(([k,v]) => [k,cool(v)]))
const SUN = tone(true), SHADE = tone(false)
// Whether edge k of a ring faces the evening sun (Broadway's front, east).
function sunward(ring,k) {
  const n = ring.length/2, ax = ring[2*k], bx = ring[2*((k+1)%n)]
  const len = Math.hypot(bx-ax,ring[2*((k+1)%n)+1]-ring[2*k+1]) || 1
  return -(bx-ax)/len > .5
}
// Walls round a ring in the two values: style picked by name from SUN and SHADE.
function faced(L,ring,y0,y1,name,{face,glow,shade = glow} = {}) {
  walls(L,ring,y0,y1,SUN[name],{face,glow,skip:k => !sunward(ring,k)})
  walls(L,ring,y0,y1,SHADE[name],{face,glow:shade,skip:k => sunward(ring,k)})
}
const bronze = paint(0x5c4038,'iron')
const bronzeLit = paint(0x8a6248,'iron',-.45)
const shop = paint(0xffcf94,'glass',-1.05)
const shopDay = paint(0x3d3442,'glass',-.9)
const awning = [paint(0x2f5a4c,'cloth'),paint(0x6b2f3a,'cloth')]
const roof = paint(0x8a7e84,'tar')
const roofEdge = paint(0xc8a688,'stone')
// The lit rims: the cornice's top edge and the balustrade's rail, the lines
// that draw the triangle when it is seen from above.
const rim = paint(0xffe6c0,'stone',-1.6)
const railLit = paint(0xffdcb0,'stone',-1.3)
const bulk = paint(0xb08a6c,'stone'), bulkShade = cool(paint(0xb08a6c,'stone'))
const tank = paint(0x6e5040,'wood'), tankHoop = paint(0x2c2830,'iron'), skylight = paint(0x8fa0b8,'glass',-1.2)
const metal = paint(0x8a8690,'zinc')

// The window grids, as the island's wall shader draws them (pitch and
// storey in the island's metres).
const PITCH = 2.15, STOREY = 3.75
const baseLooks = facade('office',{pitch:3.4,floor:4.6,xFill:.62,yFill:.7,seed:1903,family:[13,6]})
const shaftLooks = facade('suite',{pitch:PITCH,floor:STOREY,xFill:.54,yFill:.64,seed:1902,family:[13,6]})
const capLooks = facade('deco',{pitch:PITCH,floor:STOREY*1.15,xFill:.5,yFill:.7,seed:1904,family:[13,6]})
const atticLooks = facade('deco',{pitch:PITCH*1.5,floor:3.3,xFill:.42,yFill:.55,seed:1905,family:[13,6]})
const bayLooks = facade('suite',{pitch:PITCH,floor:STOREY,xFill:.6,yFill:.64,seed:1906,family:[13,6]})

// The long edges of the wedge (not the prow's curve), each with its middle,
// outward normal, tangent and length; world point of local (u along, v out).
function sides(ring,min = 4) {
  const n = ring.length/2, out = []
  let cx = 0, cz = 0
  for (let i = 0; i < n; i++) { cx += ring[2*i]/n; cz += ring[2*i+1]/n }
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < min) continue
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    const mx = (ax+bx)/2, mz = (az+bz)/2
    if ((mx-cx)*nx+(mz-cz)*nz < 0) { nx = -nx; nz = -nz }
    // The batch's frame (kit edges): local x is (nz, -nx).
    const tx = nz, tz = -nx
    out.push({k,len,mx,mz,nx,nz,t:nz > .5 ? SUN : SHADE,yaw:Math.atan2(nx,nz),p:(u,v) => [mx+tx*u+nx*v,mz+tz*u+nz*v]})
  }
  return out
}

// Rows of a wall from y0 to y1 as the shader counts them.
const rows = (y0,y1,floor) => { const n = Math.max(1,Math.round((y1-y0)/floor)); return Array.from({length:n+1},(_,i) => y0+(y1-y0)*i/n) }
const cols = (len,pitch) => Math.max(1,Math.round(len/pitch))

// A rib standing out of the wall (local z = 0 outward): its front and two
// sides, with a top when asked.
function rib(b,x,y0,y1,w,d,st,top = false) {
  const l = x-w/2, r = x+w/2
  b.quad([l,y0,d],[r,y0,d],[r,y1,d],[l,y1,d],st)
  b.quad([r,y0,d],[r,y0,0],[r,y1,0],[r,y1,d],st)
  b.quad([l,y0,0],[l,y0,d],[l,y1,d],[l,y1,0],st)
  if (top) b.quad([l,y1,d],[r,y1,d],[r,y1,0],[l,y1,0],st)
}

// Collision slabs over a long edge standing `d` out of it, over the
// local span [u0,u1] of the edge (the whole edge by default).
function skin(shapes,s,y0,y1,d,off = 0,u0 = -s.len/2,u1 = s.len/2) {
  const [x,z] = s.p((u0+u1)/2,off+d/2)
  shapes.push({x,y:(y0+y1)/2,z,w:u1-u0,h:y1-y0,d,yaw:s.yaw,tag:'building',grip:true})
}

// The base: rusticated piers between tall windows, the shopfronts at the
// street between them, bronze transoms and awnings.
function base(W,T,b,shapes,long) {
  const y0 = STREET, ys = at(H.shop), y1 = at(H.base)
  faced(W,WEDGE,ys,y1,'limeWall',{face:baseLooks,glow:[-.5,-.2],shade:[-.2,-.08]})
  // The shop storey behind the piers: glass in bronze, lit after dark,
  // cut where the lobby gallery runs out through the prow (the prow
  // edges and the south edge's prow segment); the base wall above
  // the shop storey stands whole over the gallery roof.
  walls(T,grow(WEDGE,-.25),y0,ys,shopDay,{skip:k => [0,1,2,3,14].includes(k)})
  lid(T,[grow(WEDGE,.05),reverse(grow(WEDGE,-.3))],ys,lime,{down:true})
  for (const s of long) {
    b.push(s.mx,0,s.mz,s.yaw)
    const {lime,limeLit} = s.t
    const n = cols(s.len,3.4), p = s.len/n
    // Where the gallery leaves through the prow and the south front's
    // prow end, no pier or shopfront may cross it below the shop
    // storey's top; the pier above that stands as before.
    const gallery = x => s.k === 0 || (s.k === 13 && s.p(x,0)[0] > -859)
    for (let i = 0; i <= n; i++) {
      const x = -s.len/2+i*p, end = i === 0 || i === n, w = end ? 1.1 : p*.38
      const py0 = gallery(x) ? ys : y0
      // The pier: blocks of stone with deep joints between them.
      const course = 1.15, d0 = .55
      for (let y = py0, j = 0; y < y1-.2; y += course, j++) {
        const t = Math.min(y1,y+course-.16), d = j%2 ? d0 : d0-.08
        b.quad([x-w/2,y,d],[x+w/2,y,d],[x+w/2,t,d],[x-w/2,t,d],limeLit)
        b.quad([x-w/2,t,d],[x+w/2,t,d],[x+w/2,t,0],[x-w/2,t,0],lime)
      }
      // The pier's sides, whole.
      b.quad([x+w/2,py0,d0],[x+w/2,py0,0],[x+w/2,y1,0],[x+w/2,y1,d0],lime)
      b.quad([x-w/2,py0,0],[x-w/2,py0,d0],[x-w/2,y1,d0],[x-w/2,y1,0],lime)
      b.quad([x-w/2,py0,.06],[x+w/2,py0,.06],[x+w/2,y1,.06],[x-w/2,y1,.06],limeJoint)
      if (i === n || gallery(x+p/2)) continue
      // The shop window between this pier and the one beyond: lit glass, a
      // bronze frame and mullion, the transom and its sign band, and an
      // awning on every other bay.
      const c = x+p/2, gw = p-w-.1
      b.quad([c-gw/2,y0+.6,.1],[c+gw/2,y0+.6,.1],[c+gw/2,ys-1.5,.1],[c-gw/2,ys-1.5,.1],shop)
      b.box(c,y0+.3,.2,gw,.6,.3,bronze)
      b.box(c,ys-1.45,.2,gw,.22,.32,bronzeLit)
      b.box(c,ys-.7,.12,gw,1.3,.16,bronze)
      b.box(c,(y0+ys)/2-.5,.18,.14,ys-y0-1.6,.2,bronze)
      if (i%2 === 0) {
        const a = awning[(i/2)%2], top = ys-1.6, out = 1.6
        b.quad([c-gw/2,top,.2],[c+gw/2,top,.2],[c+gw/2,top-1,out],[c-gw/2,top-1,out],a)
        b.quad([c-gw/2,top-1,out],[c+gw/2,top-1,out],[c+gw/2,top-1.35,out],[c-gw/2,top-1.35,out],a)
      }
    }
    b.pop()
    // The base's collision skin, stopped where the gallery leaves:
    // none across the prow edge, and the south skin ends west of it
    // (local u -22.5 is x -856; the gallery's own glass walls and the
    // cavity colliders stand in their place).
    if (s.k === 13) skin(shapes,s,y0,y1,.5,0,-22.5,s.len/2)
    else if (s.k !== 0) skin(shapes,s,y0,y1,.5)
  }
  // The heavy band over the base and the one over the transition storey.
  cornice(T,WEDGE,y1,limeLit,{out:.9,h:1.1})
  cornice(T,WEDGE,y1-1.1,lime,{out:.55,h:.5})
  cornice(T,WEDGE,ys,limeLit,{out:.4,h:.7})
  // The shadow the base's band throws on the wall under it.
  for (const s of long) {
    b.push(s.mx,0,s.mz,s.yaw)
    b.quad([-s.len/2,y1-2.6,.03],[s.len/2,y1-2.6,.03],[s.len/2,y1-1.1,.03],[-s.len/2,y1-1.1,.03],s.t.spandrel)
    b.pop()
  }
  footprint(shapes,[grow(WEDGE,.9)],y1-1.1,y1)
}

// The shaft and the capital: terracotta walls in a grid of piers and floor
// ledges, the long fronts' bay windows, the capital's arched windows.
function shaft(W,T,b,shapes,long) {
  const y0 = at(H.base), y1 = at(H.band), y2 = at(H.shaft), y3 = at(H.capital)
  faced(W,WEDGE,y0,y1,'wall',{face:shaftLooks,glow:[-.2,-.12],shade:[-.06,-.04]})
  faced(W,WEDGE,y1,y2,'wall',{face:shaftLooks,glow:[-.1,-.3],shade:[-.03,-.1]})
  faced(W,WEDGE,y2,y3,'wall',{face:capLooks,glow:[-.45,-.6],shade:[-.15,-.2]})
  // Floor ledges round the whole wedge, the prow's curve too (below).
  cornice(T,WEDGE,y1,terra,{out:.55,h:.8})
  cornice(T,WEDGE,y2,crown,{out:.6,h:.9})
  cornice(T,WEDGE,y2-.9,crownShade,{out:.35,h:.4})
  const capRows = rows(y2,y3,STOREY*1.15)
  // The ledges in the two values (cornice() goes round the whole ring).
  for (const y of rows(y1,y2,STOREY).slice(1,-1)) cornice(T,WEDGE,y,terraShade,{out:.3,h:.22})
  for (const s of long) {
    b.push(s.mx,0,s.mz,s.yaw)
    const {terra,terraShade,crown,crownShade,rosette,spandrel,wall} = s.t
    const n = cols(s.len,PITCH), p = s.len/n, gap = p*(1-.54)
    // The windows in bays of three: a broad, deep, bright pier between bays,
    // slim mullions in the wall's own colour within them, and a dark
    // spandrel under every window row, so each bay is a recess of dark
    // glass and spandrel between bright stone.
    for (let i = 0; i <= n; i++) {
      const x = -s.len/2+i*p, strong = i%3 === 0 || i === n
      if (strong) {
        rib(b,x,y0,y1,gap*1.5,.85,terra)
        rib(b,x,y1,y2,gap*1.5,.85,terra)
        rib(b,x,y2,y3,gap*1.5,.95,crown)
      } else {
        rib(b,x,y0,y3,gap*.6,.14,wall)
      }
    }
    for (const y of [...rows(y0,y1,STOREY),...rows(y1,y2,STOREY).slice(1),...capRows.slice(1)])
      b.quad([-s.len/2,y-.62,.04],[s.len/2,y-.62,.04],[s.len/2,y+.5,.04],[-s.len/2,y+.5,.04],spandrel)
    // The transition storey's panels and the capital: rosettes between the
    // windows, an arch over each window of the capital's upper row.
    for (let i = 0; i < n; i++) {
      const c = -s.len/2+(i+.5)*p, ww = p*.5
      const top = capRows[capRows.length-1], row = capRows[capRows.length-2]
      const wy = row+(top-row)*(.5+.35)
      for (let a = 0; a < 6; a++) {
        const a0 = Math.PI*a/6, a1 = Math.PI*(a+1)/6, r0 = ww*.55, r1 = ww*.55+.32
        b.quad([c+r0*Math.cos(a0),wy+r0*Math.sin(a0),.22],[c+r0*Math.cos(a1),wy+r0*Math.sin(a1),.22],
          [c+r1*Math.cos(a1),wy+r1*Math.sin(a1),.22],[c+r1*Math.cos(a0),wy+r1*Math.sin(a0),.22],crown)
      }
      b.box(c,wy+ww*.55+.36,.2,.4,.5,.32,soffit)
      b.box(c,(y0+y1)/2,.08,p*.55,.9,.16,rosette)
      for (const y of capRows.slice(1,-1)) b.box(c,y-.15,.2,p*.62,.3,.4,crownShade)
    }
    b.pop()
    skin(shapes,s,y0,y3,.45)
  }
  bays(W,T,b,shapes,long,y1,y2)
}

// The bay windows: three shallow oriels on each long front, three windows
// wide, from the band to the capital, on corbels.
function bays(W,T,b,shapes,long,y0,y1) {
  for (const s of long) {
    if (s.len < 40) continue
    const n = cols(s.len,PITCH), p = s.len/n
    for (const f of [-.3,0,.3]) {
      // Centred on a window column.
      const i = Math.round(n/2+f*n)
      const u = -s.len/2+(i+.5)*p, half = 1.5*p, out = 1.35
      const local = [[u-half-.45,0],[u+half+.45,0],[u+half,out],[u-half,out]]
      const ring = ccw(local.flatMap(([a,v]) => s.p(a,v)))
      const {wall,terra,terraShade,crown} = s.t
      walls(W,ring,y0+1.4,y1-.9,wall,{face:bayLooks})
      lid(T,[ring],y1-.9,terraShade)
      // The corbel under it, and a cap over it.
      const foot = ccw([[u-half-.45,0],[u+half+.45,0],[u+half*.6,.3],[u-half*.6,.3]].flatMap(([a,v]) => s.p(a,v)))
      loft(T,foot,ring,y0-1.6,y0+1.4,terraShade)
      cornice(T,ring,y1-.9,crown,{out:.25,h:.5})
      footprint(shapes,[ring],y0-1.6,y1-.9)
      b.push(s.mx,0,s.mz,s.yaw)
      for (let k = 0; k <= 3; k++) rib(b,u-half+k*p,y0+1.4,y1-.9,k%3 ? .3 : .45,out+.18,k%3 ? terraShade : terra)
      for (const y of rows(y0+1.4,y1-.9,STOREY).slice(1,-1)) b.box(u,y,out+.08,2*half,.22,.25,terraShade)
      b.pop()
    }
  }
}

// The crown: the great cornice on its consoles over a frieze and dentils,
// the attic with its round-headed windows, the balustrade.
function crownOf(W,T,b,shapes,long) {
  const y0 = at(H.capital), y1 = at(H.cornice), y2 = at(H.attic), y3 = at(H.top)
  // The frieze in the cornice's shadow; the attic; the roof's edge.
  faced(W,WEDGE,y0,y1-2.6,'frieze',{face:null})
  faced(W,WEDGE,y1,y2,'wall',{face:atticLooks,glow:[-.6,-.5],shade:[-.2,-.2]})
  faced(T,WEDGE,y2,y3,'crown')
  lid(T,[WEDGE],y3,roof)
  // The cornice in its courses: frieze band, bed moulding, corona, lip.
  cornice(T,WEDGE,y0+.9,crown,{out:.35,h:.9})
  cornice(T,WEDGE,y1-2.6,crownShade,{out:.6,h:.45})
  cornice(T,WEDGE,y1-.55,crown,{out:2.3,h:1.6})
  cornice(T,WEDGE,y1,crownShade,{out:2.45,h:.55})
  cornice(T,WEDGE,y2,crown,{out:.45,h:.6})
  cornice(T,WEDGE,y3,crownShade,{out:.3,h:.35})
  // The lit soffit under the corona, all round.
  lid(T,[grow(WEDGE,2.25),reverse(grow(WEDGE,.05))],y1-2.12,soffit,{down:true})
  // The balustrade on the roof's edge.
  parapet(T,grow(WEDGE,-.2),y3,1.1,crownShade)
  cornice(T,grow(WEDGE,-.05),y3+1.1,railLit,{out:.12,h:.18})
  // The cornice's top edge, lit: from above, a bright line round the plan.
  lid(T,[grow(WEDGE,2.45),reverse(grow(WEDGE,1.85))],y1+.02,rim)
  for (const s of long) {
    b.push(s.mx,0,s.mz,s.yaw)
    const {crown,crownShade,rosette} = s.t
    // Consoles under the corona, dentils between them, a rosette in the
    // frieze over each console.
    const n = Math.max(2,Math.round(s.len/1.6)), p = s.len/n
    for (let i = 0; i <= n; i++) {
      const x = -s.len/2+i*p
      b.box(x,y1-2.05,.9,.45,.9,1.8,crownShade)
      b.box(x,y1-2.5,.45,.4,.9,.9,crown)
      b.box(x,y1-3.6,.12,.7,.7,.24,rosette)
    }
    const d = Math.round(s.len/.8)
    for (let i = 0; i < d; i++) b.box(-s.len/2+(i+.5)*s.len/d,y1-2.35,.62,.3,.38,.45,crown)
    // Balusters along the roof's edge.
    const m = Math.round(s.len/.7)
    for (let i = 0; i < m; i++) b.box(-s.len/2+(i+.5)*s.len/m,y3+.55,-.2,.22,1.1,.22,crown)
    // The attic's pilasters.
    const a = cols(s.len,PITCH*1.5)
    for (let i = 0; i <= a; i++) rib(b,-s.len/2+i*s.len/a,y1,y2,.6,.3,crown)
    b.pop()
  }
  // The great cornice stands two metres proud: a ledge to land on.
  footprint(shapes,[grow(WEDGE,2.4)],y1-2.2,y1)
  roofOf(T,b,shapes,long,y3)
}

// The roof, as it is seen from the approach above: the triangle in a pale
// gutter inside the balustrade, a stair and lift bulkhead at the broad end,
// the water tank on its steel legs, a little penthouse towards the point,
// skylights down the middle and vents.
function roofOf(T,b,shapes,long,y) {
  lid(T,[grow(WEDGE,-.2),reverse(grow(WEDGE,-1.5))],y+.03,roofEdge)
  // The balustrade stands on the roof's edge: a wall to stop against.
  for (const s of long) {
    const [x,z] = s.p(0,-.2)
    shapes.push({x,y:y+.65,z,w:s.len,h:1.3,d:.3,yaw:s.yaw,tag:'building',grip:true})
  }
  const box = (x,z,hx,hz,h,st,shade,top = roof) => {
    const r = rect(x,z,hx,hz)
    walls(T,r,y,y+h,st,{skip:k => !sunward(r,k)})
    walls(T,r,y,y+h,shade,{skip:k => sunward(r,k)})
    lid(T,[r],y+h,top)
    cornice(T,r,y+h,crownShade,{out:.2,h:.3})
    block(shapes,x,z,hx,hz,y,y+h)
  }
  // The bulkhead at the broad end, its door and lit window.
  box(-893,111.5,4,2.4,4.6,bulk,bulkShade)
  b.box(-893,y+1.1,109.05,1,2.2,.1,tank)
  b.box(-890.5,y+3.2,109.05,1.2,.8,.1,skylight)
  // The water tank on its legs, its hoops and conical cap.
  const tx = -899, tz = 117.5, ty = y+3.2
  for (const [dx,dz] of [[-1.5,-1.5],[1.5,-1.5],[1.5,1.5],[-1.5,1.5]]) b.rod([tx+dx,y,tz+dz],[tx+dx*.8,ty,tz+dz*.8],.12,tankHoop,4)
  b.box(tx,ty-.1,tz,3.6,.2,3.6,tankHoop)
  drum(T,tx,tz,ty,ty+4.2,2.1,2.1,12,tank)
  for (const h of [.6,1.6,2.6,3.6]) drum(T,tx,tz,ty+h,ty+h+.12,2.16,2.16,12,tankHoop,{cap:false})
  drum(T,tx,tz,ty+4.2,ty+5.6,2.3,0,12,tankHoop)
  column(shapes,tx,tz,y,ty+5.6,2.3)
  // The penthouse towards the point.
  box(-866,103.6,3.2,2.6,3.6,bulk,bulkShade)
  b.box(-866,y+1.8,100.95,4.4,1.2,.1,skylight)
  // Skylights and vents down the roof's middle.
  for (const [x,z] of [[-880,110.5],[-874,108],[-886,113]]) {
    b.box(x,y+.35,z,3,.7,1.6,metal)
    b.quad([x-1.4,y+.72,z-.7],[x+1.4,y+.72,z-.7],[x+1.4,y+.72,z+.7],[x-1.4,y+.72,z+.7],skylight)
    block(shapes,x,z,1.5,.8,y,y+.7)
  }
  for (const [x,z] of [[-884,106],[-870,107],[-902,107],[-859,101.5]]) {
    b.rod([x,y,z],[x,y+1.6,z],.25,metal,6)
    b.box(x,y+1.7,z,.7,.2,.7,metal)
  }
}

// The prow: the rounded point's own vertical lines, the one-storey glass
// shop at its foot in bronze, lit from within, cut open where the
// lobby gallery runs out to its street door at the point: the shop's
// walls stand only west of the gallery corridor, its roof and
// cornice whole over the entry.
function prow(T,b,shapes) {
  const ring = ccw([-856,98.2,-848,98.4,-843.6,99.4,-843.2,100.2,-844,101.2,-848,102.4,-856,105])
  const y0 = STREET, y1 = at(H.shop)-1.2
  const kept = [[-856,98.2,-851.7,98.31],[-848,102.4,-846.6,101.85],[-856,105,-848,102.4]]
  for (const [ax,az,bx,bz] of kept) {
    wallSegment(T,ax,az,bx,bz,y0+.5,y1-1,shop,-850,100.5)
    wallSegment(T,ax,az,bx,bz,y0,y0+.5,bronze,-850,100.5)
    wallSegment(T,ax,az,bx,bz,y1-1,y1,bronzeLit,-850,100.5)
  }
  lid(T,[ring],y1,paint(0x5a4a52,'tar'))
  cornice(T,ring,y1,bronze,{out:.3,h:.4})
  // Mullions round the curve, on the walls that stand.
  const n = ring.length/2
  for (let k = 0; k < n-1; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*k+2], bz = ring[2*k+3]
    const len = Math.hypot(bx-ax,bz-az), m = Math.max(1,Math.round(len/1.3))
    for (let i = 0; i <= m; i++) {
      const x = ax+(bx-ax)*i/m, z = az+(bz-az)*i/m
      if (k === 0 && x > -851.7) continue
      if (k >= 1 && k <= 3) continue
      if (k === 4 && x > -846.6) continue
      b.rod([x,y0+.5,z],[x,y1-1,z],.07,bronze,4)
    }
  }
  // The standing walls' colliders, slabs just inside their faces.
  for (const [ax,az,bx,bz] of kept) {
    const len = Math.hypot(bx-ax,bz-az)
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    if ((-850-(ax+bx)/2)*nx+(100.5-(az+bz)/2)*nz < 0) { nx = -nx; nz = -nz }
    shapes.push({x:(ax+bx)/2+nx*.25,y:(WATER+y1)/2,z:(az+bz)/2+nz*.25,
      w:len,h:y1-WATER,d:.5,yaw:Math.atan2(-(bz-az),bx-ax),tag:'building',grip:true})
  }
  // The point's curve, the palest stone, catching the light from either
  // side: a bright edge down the prow by day, so the silhouette says
  // wedge even point-on, and floodlit from the plaza after dark.
  const point = grow(WEDGE,.06), n2 = point.length/2
  walls(T,point,y1,at(H.capital),paint(0xf0cfa2,'stone'),{glow:[-1.05,-.8],
    skip:k => !(point[2*k] > -853 && point[2*((k+1)%n2)] > -853)})
  // Lines up the point: a pair of terracotta ribs either side of the
  // curve, the full height of the shaft.
  for (const [x,z] of [[-849,98.3],[-849,102.3]]) {
    const d = z < 100 ? -1 : 1
    b.push(x,0,z,d < 0 ? Math.PI : 0)
    rib(b,0,at(H.band),at(H.shaft),.8,.38,paint(0xeec69a,'stone',-.9))
    b.pop()
  }
}


// Worth Square's monument: a granite obelisk on a stepped base, a bronze
// panel on its pedestal, a ring of iron railings with sword-shaped posts.
const granite = paint(0x9c8f94,'stone'), graniteLit = paint(0xb9aaa8,'stone',-.6), graniteDark = paint(0x6f6670,'stone',0,.8)
const iron = paint(0x2a2630,'iron'), relief = paint(0x6d5a3c,'iron',-.3)
function worth(T,b,shapes) {
  const x = -694, z = 64, y = STREET+.15
  const steps = [[3.6,.5],[3,.5],[2.4,.6]]
  let top = y
  for (const [h,t] of steps) {
    b.box(x,top+t/2,z,2*h,t,2*h,granite)
    block(shapes,x,z,h,h,top,top+t)
    top += t
  }
  // The pedestal with its panels, a moulded cap.
  b.box(x,top+1.6,z,3.4,3.2,3.4,granite)
  for (let k = 0; k < 4; k++) {
    b.push(x,0,z,k*Math.PI/2)
    b.box(0,top+1.6,1.72,2.2,1.9,.1,k === 0 ? relief : graniteDark)
    b.pop()
  }
  b.box(x,top+3.35,z,3.9,.3,3.9,graniteLit)
  top += 3.5
  const y1 = top+19
  lofted(shapes,rect(x,z,1.25,1.25),rect(x,z,.8,.8),top,y1,3)
  block(shapes,x,z,1.95,1.95,top-3.5,top)
  drum(T,x,z,top,y1,1.25*Math.SQRT2,.8*Math.SQRT2,4,graniteLit,{phase:Math.PI/4})
  drum(T,x,z,y1,y1+1.6,.8*Math.SQRT2,0,4,graniteLit,{phase:Math.PI/4})
  turned(shapes,x,z,y1,y1+1.6,.8,.2,.8)
  // The railings round it, its posts swords point up.
  const r = 5.6, n = 14
  for (let side = 0; side < 4; side++) {
    b.push(x,0,z,side*Math.PI/2)
    for (let i = 0; i < n; i++) {
      const u = -r+2*r*i/n
      b.rod([u,y,r],[u,y+1.15,r],.03,iron,4)
      b.rod([u,y+1.15,r],[u,y+1.4,r],.05,iron,4,0)
    }
    b.box(0,y+1.05,r,2*r,.05,.05,iron)
    b.box(0,y+.25,r,2*r,.05,.05,iron)
    b.pop()
  }
}

export function flatiron(W,T,b,F,shapes) {
  const long = sides(WEDGE)
  // Hollow below the lobby cut, whole above it: the room and its
  // gallery stand open inside the wedge, the shaft over them solid.
  footprint(shapes,[WEDGE,CAVITY],WATER,CUT)
  footprint(shapes,[WEDGE],CUT,at(H.top))
  // A solid core at the back, so the footprint's strips leave no hollow
  // between them there, kept west of the lobby's back wall.
  block(shapes,-902.95,112,2.45,10.5,WATER,at(H.top))
  base(W,T,b,shapes,long)
  shaft(W,T,b,shapes,long)
  crownOf(W,T,b,shapes,long)
  prow(T,b,shapes)
  // The plaza at the point and Worth Square up Broadway.
  pave(T,b,'Flatiron plaza')
  pave(T,b,'Worth Square')
  worth(T,b,shapes)
  // Far: the wedge, its cornice a lighter band.
  const farSun = {color:[.88,.72,.55],kind:'stone'}, farShade = {color:[.55,.47,.46],kind:'stone'}
  walls(F,WEDGE,STREET,at(H.cornice)-2.2,farSun,{glow:[-.6,-.9],skip:k => !sunward(WEDGE,k)})
  walls(F,WEDGE,STREET,at(H.cornice)-2.2,farShade,{glow:[-.2,-.3],skip:k => sunward(WEDGE,k)})
  // The bright edge down the point.
  walls(F,grow(WEDGE,.15),at(H.shop),at(H.cornice)-2.2,{color:[.96,.86,.72],kind:'stone'},{glow:[-1.1,-.9],
    skip:k => !(WEDGE[2*k] > -853.5 && WEDGE[2*((k+1)%(WEDGE.length/2))] > -853.5)})
  prism(F,grow(WEDGE,2),at(H.cornice)-2.2,at(H.cornice),{color:[1,.9,.78],kind:'stone',glow:-.6})
  prism(F,WEDGE,at(H.cornice),at(H.top),{color:[.9,.82,.72],kind:'stone'})
}

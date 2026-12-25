// The Empire State Building, the island's origin and its start: the
// limestone base filling the lot, the setbacks at the 6th, 21st, 25th and
// 30th floors, the long shaft to the 72nd, the 81st and 85th, the 86th
// floor terrace round the observatory, the mooring mast, and the antenna
// with a small round plate at its very top where the island starts.
// Up close every tier has its limestone piers standing out between dark
// recessed window strips, bright metal on their edges, moulded terrace
// edges, pylons and wings; after dark the crown's fins are floodlit warm
// from the terraces, gilt lines outline the shaft and crown, the mast's
// lantern and red beacons are lit (see empire-dress.js).
//
// Heights follow the building's own storeys, scaled so the mast's top
// meets the footprint data's roof (377.6 m above the street; the building
// is 381 m to its roof and 443 m to the antenna's tip), so the landmark
// stands in the same frame as every other building on the island.
import {above,inside,ccw,Layer,STREET,paint,facade,rect,notched,chamfer,ngon,prism,walls,lid,loft,drum,box,rod,
  block,column,finish,cornice,parapet,hollowPrism} from './kit.js'
import {deck as dressDeck,mast} from './empire-deck.js'
import {piers,pylons,wings,portal,shops,gilt,skin,moulding,fence,floors,reveals,visitors,giltLine} from './empire-dress.js'
import {grow} from './kit.js'
import {FrontSide} from 'three'
import {Batch} from '../../world/batch.js'
import {perchParts,perchTop} from '../../world/uptown/summit/perch.js'
import {plate} from '../../world/uptown/summit/plate.js'
import * as course from '../../game/routes/manhattan.js'

const ROOF = 377.6, REAL = 381
const k = ROOF/REAL

// The lot, from the footprint data (with the small annex on 33rd Street).
const LOT = ccw([30,-53.3,30,68.5,-28.3,68.5,-28.3,-59.9,-25.1,-59.9,-25.1,-80.5,-2.9,-80.5,-2.9,-61.4,-.7,-61.4,-.7,-59.9,30,-59.9])
// The lot ring with the lobby cavity cut into the east base: the
// explorable Art Deco lobby (expansion/interiors.js; centre 14.4,4,
// 58 wide, 30 deep, front wall 16.5 m tall) sits in x -1.6..30,
// z -25.6..33.6, its glazed facade on the east line, doorway at z 4.
const LOT_NOTCH = ccw([30,-53.3,30,-25.6,-1.6,-25.6,-1.6,33.6,30,33.6,30,68.5,
  -28.3,68.5,-28.3,-59.9,-25.1,-59.9,-25.1,-80.5,-2.9,-80.5,-2.9,-61.4,-.7,-61.4,-.7,-59.9,30,-59.9])
const CUT = STREET+16.5
// The tower stands on the middle of the main lot; it is broad seen from
// downtown and uptown (along z), narrower from the avenues.
const CX = .85, CZ = 4.3

// Tiers: half sizes along x and z, corner notch, top in the building's
// own metres above the street, and whether it is floodlit.
const TIERS = [
  {hx:23,hz:50,notch:8,top:80},
  {hx:22,hz:42,notch:7,top:95},
  {hx:21,hz:34,notch:6,top:113},
  {hx:19.5,hz:28,notch:5,top:270},
  {hx:15,hz:21,notch:3.5,top:303,lit:true},
  {hx:13,hz:17.5,chamfer:2.5,top:318,lit:true}
]
const BASE = 26
// The 86th floor observatory, its terrace the top of the last tier.
const DECK = {hx:8.5,hz:11.5,top:325}
// The mast: chamfered drums, the 102nd floor lantern, the cap; then the antenna.
const MAST = [
  {r:6,k:2.2,y0:325,y1:341},
  {r:4.8,k:1.8,y0:341,y1:356}
]
const TIP = 443
// Heights inside the building, its own storeys scaled to the data's roof.
const storey = inside(TIP*k,CX,CZ), at = h => storey(h*k)
// The start's heading: straight at the race's first sphere, from the plate,
// so stepping forward off it is the way the race goes.
const [firstX,,firstZ] = course.rings[0]
export const START_YAW = Math.atan2(course.start.x-firstX,course.start.z-firstZ)
// The plate at the antenna's very top, where the player starts: the city's
// own mast top and inspection plate, its 30 m section and the plate's radius.
const PERCH = 30, PLATE = 1.2

const stone = paint(0xdcae7c,'stone')
const stoneDark = paint(0xa4725a,'stone',0,.85)
const trimStone = paint(0xf4cf8e,'stone',.12)
const metal = paint(0x8f8aa0,'zinc')
const steel = paint(0x3a3550,'iron')
const red = paint(0xff5a3a,'light',1.6)
// Floodlit: warm stone lit from below, with darker window strips.
const flood = paint(0xffcb8a,'stone')
const gold = paint(0xffd47a,'paint')
const terrace = paint(0x86767c,'stone',0,.9)
const spandrel = paint(0x2a2337,'zinc',0,.85)
// The crown's glass seen from above: near black between the gilt piers.
const crownGlass = paint(0x16131f,'iron',0,.75)
// Its terraces dark, their edges gilt lines.
const crownTerrace = paint(0x3a3344,'stone',0,.9)
const giltEdge = paint(0xffc65a,'paint',.6)
// The mast by day: aluminium and steel; its lantern lit after dark.
const silver = paint(0x6c6982,'zinc')
const silverDeep = paint(0x57546c,'zinc')
const beacon = paint(0xff4a2a,'light',-2.6)

const looks = facade('deco',{pitch:2.9,floor:3.73,seed:1931,family:[11,29]})
const ring = t => t.chamfer ? chamfer(CX,CZ,t.hx,t.hz,t.chamfer) : notched(CX,CZ,t.hx,t.hz,t.notch)

export function build() {
  const W = new Layer(true), T = new Layer(), F = new Layer()
  const shapes = []

  // The base, five storeys on the whole lot, hollowed for the lobby
  // below the cut (its glazed front fills the opening), with its cornice.
  hollowPrism(W,shapes,LOT,LOT_NOTCH,STREET-.4,CUT,at(BASE),stone,{face:looks})
  cornice(T,LOT,at(BASE),trimStone,{out:.6,h:1})

  let y0 = at(BASE)
  for (const [i,t] of TIERS.entries()) {
    const r = ring(t), y1 = at(t.top)
    // The wall behind the piers: dark aluminium spandrels round the lit
    // rooms, so each column of windows reads as a recessed strip.
    walls(W,r,y0,y1,i >= 4 ? crownGlass : spandrel,i >= 4 ? {} : {face:looks})
    lid(T,[r],y1,i >= 3 ? crownTerrace : terrace)
    cornice(T,r,y1,i >= 3 ? giltEdge : trimStone,{out:.95,h:.5})
    // The 86th floor terrace's parapet is part of the close-up detail.
    if (i < TIERS.length-1) parapet(T,r,y1,1.1,i >= 3 ? giltEdge : trimStone)
    // As drawn, from the tier's own base: the base and the tiers
    // below stand under it, and the lobby stays open.
    if (t.chamfer) block(shapes,CX,CZ,t.hx,t.hz,y0,y1)
    else {
      block(shapes,CX,CZ,t.hx,t.hz-t.notch,y0,y1)
      block(shapes,CX,CZ,t.hx-t.notch,t.hz,y0,y1)
    }
    y0 = y1
  }

  // The 86th floor observatory, glazed all round, its roof a second deck.
  const deck = rect(CX,CZ,DECK.hx,DECK.hz)
  walls(T,deck,y0,at(DECK.top),paint(0x5a3f45,'stone',.25,.8))
  lid(T,[deck],at(DECK.top),terrace)
  block(shapes,CX,CZ,DECK.hx,DECK.hz,y0,at(DECK.top))

  // The mast: chamfered drums with their four buttresses, aluminium.
  for (const [i,m] of MAST.entries()) {
    const r = chamfer(CX,CZ,m.r,m.r,m.k)
    walls(T,r,at(m.y0),at(m.y1),i ? silver : silverDeep)
    lid(T,[r],at(m.y1),silver)
    column(shapes,CX,CZ,at(m.y0),at(m.y1),m.r)
  }
  // The lantern of the 102nd floor and the cap: the data's roof.
  drum(T,CX,CZ,at(356),at(366),3.9,3.5,8,silver)
  drum(T,CX,CZ,at(366),at(372),3.4,3.2,8,paint(0xffd9a0,'glass',-1.1))
  drum(T,CX,CZ,at(372),at(REAL),3.2,1.8,8,silverDeep)
  column(shapes,CX,CZ,at(356),at(366),3.7)
  column(shapes,CX,CZ,at(366),at(REAL),2.4)
  // The antenna: a stepped steel mast with a beacon.
  drum(T,CX,CZ,at(REAL),at(398),1.5,1,6,metal,{glow:[.35,.1]})
  drum(T,CX,CZ,at(398),at(TIP)-PERCH,1,1,6,steel)
  // Its beacons: a red lamp on each platform, lit after dark.
  for (const h of [REAL+.6,398]) drum(T,CX,CZ,at(h),at(h)+.9,h === 398 ? 1.25 : 1.8,h === 398 ? 1.25 : 1.8,8,beacon)
  // The plate at the very top stands on the antenna's column.
  column(shapes,CX,CZ,at(REAL),at(TIP),PLATE)

  // The close-up detail of the top, in a frame at the terrace's centre
  // and floor: the deck, the observatory's bays, floodlights, the mast.
  const floor = at(TIERS[5].top), rel = h => at(h)-floor
  const top = dressDeck({hx:TIERS[5].hx,hz:TIERS[5].hz,cut:TIERS[5].chamfer,ox:DECK.hx,oz:DECK.hz,top:at(DECK.top)-floor},
    [2,3,4].map(i => ({y:rel(TIERS[i].top),hx:TIERS[i+1].hx,hz:TIERS[i+1].hz})))
  mast(top,{drums:MAST.map(m => ({r:m.r,y0:rel(m.y0),y1:rel(m.y1)})),lantern:[rel(356),rel(366),3.75],
    cap:[rel(372),rel(REAL),3.2,1.8]})
  // The mast top and its plate, drawn as the city draws its own: the steel
  // about the axis in this frame, the plate's painted face on its own.
  const face = new Batch(), lift = at(TIP)-perchTop
  perchParts((range,fn) => { top.push(0,lift-floor,0); fn(top); top.pop() },
    fn => { face.push(0,lift,0); fn(face); face.pop() },CX,CZ)
  // The walls close up, drawn in the island's frame.
  top.push(-CX,-floor,-CZ)
  dress(top,shapes)
  top.pop()
  const detail = top.geometry(true)
  detail.translate(CX,floor,CZ)
  detail.computeBoundingBox()
  detail.computeBoundingSphere()

  far(F)
  const r = finish({walls:W,trim:T,detail,far:F,shapes})
  r.near.plate = face.geometry(true)
  r.triangles.near += r.near.plate.index.count/3
  return r
}

// The plate's painted face, as the city paints its own.
export const plateLook = ctx => ctx.material({name:'Island summit plate',side:FrontSide,map:plate(),
  opacity:1,transparent:false,depthWrite:true,alphaTest:.42})

// Piers and metal strips up every tier, pylons at the corners of the
// stone setbacks, the stepped wings of the floodlit crown, and the
// street: the Fifth Avenue entrance and the shops round the base.
function dress(b,shapes) {
  let y0 = at(BASE)
  for (const [i,t] of TIERS.entries()) {
    const r = ring(t), y1 = at(t.top)
    piers(b,r,y0+.4,y1-.5,{lit:t.lit,min:t.lit ? 2.5 : 3,fade:i === 3 ? .3 : 0,pitch:t.lit ? 5.2 : 2.9,fill:t.lit ? .76 : .57,edge:i >= 3 ? giltLine : null})
    // A few lit floors in the shaft, more toward the crown.
    if (i === 3) floors(b,r,[.18,.41,.63,.77,.86,.92].map(f => y0+(y1-y0)*f))
    // Collision halfway out to the piers' faces: within reach of both.
    skin(shapes,r,y0,y1,.4,t.lit ? 2.5 : 3)
    moulding(b,r,y1-.5)
    if (t.lit) wings(b,shapes,r,y0,y1,{rise:i === 4 ? 6.5 : 4.5})
    else pylons(b,shapes,r,y1,{rise:i === 3 ? 4.5 : 3.6})
    // Gilt corners on the shaft and the crown, outlining it after dark.
    if (i >= 3) gilt(b,grow(r,.8),y0+.4,y1-.5,{r:t.lit ? .13 : .1})
    // The 86th floor's fence round the observatory's terrace.
    if (i === TIERS.length-1) fence(b,r,y1)
    y0 = y1
  }
  // The base's piers, split at the lobby cut: below it none may cross
  // the east opening (edge 0, local x running against z from the
  // edge's middle at z 7.6, so the opening z -25.6..33.6 is local
  // x -26..33.2); above it they run the whole base as before.
  const eastPier = (k,x) => k === 0 && x > -28 && x < 35.5
  piers(b,LOT,STREET+7.4,CUT,{pitch:2.9,min:8,depth:.45,skip:eastPier})
  piers(b,LOT,CUT,at(BASE)-2.1,{pitch:2.9,min:8,depth:.45})
  const fz = 68.5
  portal(b,shapes,CX,fz,STREET,at(BASE)-1)
  // Round the base, but not across the entrance or the lobby's
  // glazed east front (bays whose centres fall in the opening span).
  const front = k => Math.abs(LOT[2*k+1]-fz) < .1 && Math.abs(LOT[(2*k+3)%LOT.length]-fz) < .1
  const eastBay = (k,x) => k === 0 && x > -30 && x < 37
  shops(b,LOT,STREET,{skip:(k,x) => (front(k) && Math.abs(x) < 10) || eastBay(k,x)})
  reveals(b,shapes,LOT,STREET,at(BASE),
    {skip:(k,x) => (front(k) && Math.abs(x) < 10) || eastBay(k,x)})
  // The base's top: the summit's moulded edge under the first setback.
  moulding(b,LOT,at(BASE)-.3,.5)
}

// The far silhouette: the same steps as plain blocks, the lit crown
// still lit, a few dozen triangles.
function far(F) {
  const st = paint(0xd6a676,'stone')
  const steps = [[29,64,STREET,BASE],[23,50,BASE,80],[21,34,80,113],[19.5,28,113,270]]
  for (const [hx,hz,y0,y1] of steps) prism(F,rect(CX,CZ,hx,hz),y0 === STREET ? STREET : at(y0),at(y1),st)
  prism(F,rect(CX,CZ,15,21),at(270),at(303),flood,{glow:[-2,-1.1]})
  prism(F,rect(CX,CZ,13,17.5),at(303),at(318),flood,{glow:[-2,-1.2]})
  prism(F,rect(CX,CZ,DECK.hx,DECK.hz),at(318),at(DECK.top),flood,{glow:[-1.8,-1.5]})
  drum(F,CX,CZ,at(325),at(366),5.5,3.8,4,silver,{glow:[-.3,-.3],phase:Math.PI/4})
  drum(F,CX,CZ,at(366),at(REAL),3.4,1.8,4,silver,{glow:[-1.4,-.1],phase:Math.PI/4})
  drum(F,CX,CZ,at(REAL),at(TIP),1.3,.2,3,steel)
}

// The landmark's entry: where it stands, what data it replaces, where the
// player starts.
export const empire = {
  key:'empire',
  name:'Empire State Building',
  // Building identification numbers in the footprint data it stands for.
  bins:['1015862'],
  // The same buildings' ids in the island's tiles.
  ids:[2787018648],
  center:[CX,CZ],
  radius:Math.hypot(30,81),
  top:above(TIP*k,CX,CZ),
  // The start: on the plate at the antenna's very top, nothing above it,
  // looking at the race's first sphere.
  start:{position:[CX,at(TIP)+.05,CZ],yaw:START_YAW},
  plateLook,
  // The walls' piers and metal strips, the pylons and the street front.
  budget:{near:46000},
  build
}

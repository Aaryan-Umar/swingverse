// Peter Parker: fair skin and a head of brown hair swept across from a
// side part, worn over the same jacket/hoodie as everyone else. A generic
// comic young-adult look, no actor's likeness. Like Spidermiles he reuses
// the base rig (see game/play.js, which clones it before Rook is cut), so
// no extra model pack is needed; scripts/people/peter.json records the
// MPFB2 + ICT FaceKit build that would give him a head of his own.
// Cosmetic only: same movement as the rest.
import {V, PI, TAU, abs, max, min, mix, smooth, sin, cos, rng, COIL} from '../atelier.js'
import {skull} from './scalp.js'
import {portrait} from './peter-features.js'

const skin = 0xf2c9a4
const root = 0x33200f, brown = 0x4c3018, chestnut = 0x6b4423, light = 0x8a5f33, sheen = 0xb0824f
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)
const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
const deg = PI/180
const centre = V(0,1628,6)

// A slimmer jaw than Tam's, the skull lifted a little, and the socket
// smoothed for the painted eye in the same way as the others.
function face(p, n, weights) {
  const {x,y,z} = p
  const crown = smooth(1500,1555,y)
  p.x *= mix(.90,1.03,smooth(1512,1605,y))
  p.y += .07*(y-1512)*crown
  p.z = max(z,-44-31*smooth(1510,1635,y))*(1+.05*crown)
  const ex = abs(x)-29, ey = y-1615
  const eye = smooth(23,10,abs(ey))*smooth(25,15,abs(ex))*smooth(70,90,z)
  const dome = 101-.18*ex-.016*ex*ex-.025*ey*ey
  p.z = mix(p.z,dome,eye)
  n.lerp(V(Math.sign(x)*(.18+.032*ex),.043*ey,1).normalize(),eye).normalize()
  if (eye > .3) {
    weights.length = 0
    weights.push('head',1)
  }
  // Tuck the throat into the collar, as the others do.
  const throat = smooth(1506,1488,y)
  p.z = mix(p.z,min(p.z,10+.2*(p.z-10)),throat)
  p.x *= 1-.2*throat
}

function shaped(table) {
  const n = V(0,0,1), w = []
  return {...table, vertex: i => { const p = table.vertex(i); face(p,n,w); return p }}
}

// Piecewise in |azimuth| (radians) -> elevation (degrees), for the
// painted roots under the hair shell.
const curve = knots => a => {
  const b = abs(a)
  for (let k = 1; k < knots.length; k++) if (b <= knots[k][0]) {
    const [a0,e0] = knots[k-1], [a1,e1] = knots[k]
    return mix(e0,e1,smooth(a0,a1,b))
  }
  return knots.at(-1)[1]
}
const hairline = curve([[0,30],[.7,27],[1.05,16],[1.3,-2],[1.5,-12],[1.8,-16],[2.2,-30],[2.6,-44],[PI,-50]])

// The roots are painted straight onto the skin above the hairline, darker
// the further in, so the shell's edge never shows a band of scalp.
const shade = p => {
  const a = Math.atan2(p.x,p.z-centre.z), r = Math.hypot(p.x,p.y-centre.y,p.z-centre.z)
  const grown = Math.asin(max(-1,min(1,(p.y-centre.y)/r)))/deg-hairline(a)
  if (grown < -1) return skin
  return blend(blend(skin,root,smooth(-1,2.5,grown)),brown,.5*smooth(3,14,grown))
}

// Where the hair's lower edge sits, by azimuth (0 is the front, +Z): high
// at the part on his left, sweeping down across the forehead to his
// right, above the ears at the sides, low at the nape.
function lowEdge(a) {
  const b = abs(a)
  const front = .66-.38*smooth(-1,.95,a)
  return mix(mix(front,-.30,smooth(.95,1.55,b)),-.95,smooth(1.9,2.9,b))
}

function hair(table) {
  const {put, panel, cord} = table
  const random = rng(196208)
  const head = skull(shaped(table), centre)
  const shell = (a,e,lift) => head.surface(at(a,e),lift)
  const pick = list => list[Math.floor(random()*list.length)]

  // The swept mass: one shell from the lower edge up over the crown,
  // fuller at the front where the sweep piles up, root-dark below and
  // chestnut where the light catches the top.
  panel(96,28,(u,v) => {
    const a = (u-.5)*TAU
    const e = mix(lowEdge(a),1.44,Math.pow(v,.9))
    const front = smooth(1.3,.2,abs(a))
    const lift = 4.5+6.5*sin(PI*v)+4*front*sin(PI*min(1,v*1.15))
    let col = blend(root,brown,.45+.4*v)
    col = blend(col,chestnut,.55*smooth(.45,1,v))
    col = blend(col,light,.3*front*smooth(.3,.85,v))
    return put(shell(a,e,lift),'head',col,COIL,[12*u,3*v],[.6*v,.25+.35*sin(PI*v)])
  },{closed:true})

  // Swept strands over the shell, all travelling the same way: rooted
  // near the part and the hairline, combed across and back to his right.
  for (let k = 0; k < 110; k++) {
    const a0 = mix(-1.25,.55,random()), e0 = mix(.5,1.32,random()**1.2)
    const reach = .8+1.1*random(), width = 1.1+2.6*random()**1.4
    const points = []
    for (let q = 0; q <= 10; q++) {
      const t = q/10, a = a0+reach*t
      const e = max(lowEdge(a)+.06,e0-.34*t+.12*sin(PI*t))
      points.push(shell(a,e,10.5+3.5*sin(PI*t)+2*smooth(1.3,.2,abs(a))))
    }
    const widths = points.map((_,j) => width*Math.pow(sin(PI*min(1,(j+1)/11)),.5)*(1-.85*(j/10)**1.3))
    cord(points,widths,'head',pick([brown,chestnut,chestnut,light,sheen]),COIL,
      {n:3,flat:.45,extra:(p,v)=>[.7*v,.3+.4*sin(PI*v)]})
  }

  // The fringe's falling edge: a few locks dropping onto the forehead on
  // the sweep side, tips just above the brow.
  for (let k = 0; k < 26; k++) {
    const a0 = mix(-.15,1.0,random()), drop = .3+.3*random()
    const points = []
    for (let q = 0; q <= 6; q++) {
      const t = q/6, a = a0+.35*t
      points.push(shell(a,lowEdge(a0)+.42-drop*t*t,11-3*t))
    }
    const widths = points.map((_,j) => (1.6+1.8*random())*(1-.8*(j/6)))
    cord(points,widths,'head',pick([brown,chestnut,light]),COIL,{n:3,flat:.45,extra:[0,.3]})
  }

  // Short combed strands down the sides and back, over the shell's edge.
  for (let k = 0; k < 70; k++) {
    const side = random() < .5 ? -1 : 1
    const a = side*mix(1.25,PI,random()), e0 = mix(.15,.75,random())
    const points = []
    for (let q = 0; q <= 6; q++) {
      const t = q/6
      points.push(shell(a+.12*t,mix(e0,lowEdge(a)+.03,t),9.5-2.5*t))
    }
    const widths = points.map((_,j) => (1+1.6*random())*(1-.75*(j/6)))
    cord(points,widths,'head',pick([root,brown,chestnut]),COIL,{n:3,flat:.45,extra:[0,.25]})
  }
}

export const look = {face, hair, skin, shade, portrait, accent:0xc1272d, height:.995}

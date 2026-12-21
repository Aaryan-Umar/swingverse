// Peter Parker: fair warm skin and a tousled head of wavy chestnut hair
// with real volume on top and a fringe falling onto the forehead, worn
// over the same jacket/hoodie as everyone else. A generic
// comic young-adult look, no actor's likeness. Like Spidermiles he reuses
// the base rig (see game/play.js, which clones it before Rook is cut), so
// no extra model pack is needed; scripts/people/peter.json records the
// MPFB2 + ICT FaceKit build that would give him a head of his own.
// Cosmetic only: same movement as the rest.
import {V, PI, TAU, abs, max, min, mix, smooth, sin, cos, rng, COIL} from '../atelier.js'
import {skull} from './scalp.js'
import {portrait} from './peter-features.js'

// Warmer, more saturated fair skin than a literal swatch: the shared skin
// lighting in layers.js multiplies the dye by a violet-leaning fill (tuned
// for Rook's deep skin) and adds blue bounce, so a pale low-saturation dye
// like the old 0xf2c9a4 came out lavender-purple. This peach still reads
// fair in neutral light but carries enough red-over-blue to survive it;
// peter-features.js warms the painted face the rest of the way.
const skin = 0xf4be94
const root = 0x3a2110, brown = 0x5a3517, chestnut = 0x7a4a22, light = 0xa06a35, sheen = 0xc08a4e
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)
const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
const deg = PI/180
const centre = V(0,1628,6)

// A slimmer jaw than Tam's, the skull lifted a little, and the socket
// smoothed for the painted eye in the same way as the others.
function face(p, n, weights) {
  const {x,y,z} = p
  const crown = smooth(1500,1555,y)
  p.x *= mix(.84,.99,smooth(1512,1605,y))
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
const hairline = curve([[0,21],[.45,25],[.85,21],[1.12,9],[1.32,-3],[1.55,-10],[1.9,-15],[2.3,-29],[2.65,-43],[PI,-50]])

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
  // Fringe low across the forehead, lowest where the sweep lands just
  // right of centre, with a scalloped wave along the edge; sides lifted
  // clear of the ears, nape low.
  const front = .52-.34*smooth(-.85,.75,a)+.045*sin(a*7.3+1.2)*smooth(1.15,.25,b)
  return mix(mix(front,-.10,smooth(.95,1.5,b)),-.92,smooth(1.9,2.9,b))
}

function hair(table) {
  const {put, panel, cord} = table
  const random = rng(196208)
  const head = skull(shaped(table), centre)
  const shell = (a,e,lift) => head.surface(at(a,e),lift)
  const pick = list => list[Math.floor(random()*list.length)]

  // The tousled mass: one shell from the lower edge up over the crown,
  // lifted well clear of the skull on top and at the front so it reads
  // as volume rather than a cap, its surface waved, root-dark below and
  // chestnut where the light catches the top.
  panel(96,28,(u,v) => {
    const a = (u-.5)*TAU
    const e = mix(lowEdge(a),1.46,Math.pow(v,.9))
    const front = smooth(1.35,.15,abs(a))
    const side = smooth(.8,1.5,abs(a))*smooth(2.4,1.7,abs(a))
    const wave = 2.6*sin(a*6+v*9)+1.7*sin(a*11-v*13+2)
    const lift = (5+13*sin(PI*min(1,v*1.08))+9*front*sin(PI*min(1,v*1.2))+wave*sin(PI*v))
      *(1-.45*side*(1-v))
    let col = blend(root,brown,.45+.4*v)
    col = blend(col,chestnut,.55*smooth(.45,1,v))
    col = blend(col,light,.3*front*smooth(.3,.85,v))
    return put(shell(a,e,lift),'head',col,COIL,[12*u,3*v],[.6*v,.25+.35*sin(PI*v)])
  },{closed:true})

  // Wavy clumps over the shell, all travelling the same way: rooted near
  // the part and the hairline, combed across and back to his right, each
  // with its own S-curve so the mass breaks up instead of lying flat.
  for (let k = 0; k < 140; k++) {
    const a0 = mix(-1.3,.6,random()), e0 = mix(.45,1.36,random()**1.15)
    const reach = .75+1.15*random(), width = 1.7+3.6*random()**1.3
    const phase = random()*TAU, waves = 1.6+1.6*random()
    const points = []
    for (let q = 0; q <= 12; q++) {
      const t = q/12, a = a0+reach*t+.07*sin(phase+t*waves*TAU)
      const e = max(lowEdge(a)+.05,e0-.3*t+.16*sin(PI*t)+.075*sin(phase*1.7+t*waves*TAU))
      points.push(shell(a,e,13+6*sin(PI*t)+4*smooth(1.3,.2,abs(a))
        +3.2*sin(phase+t*waves*TAU)*sin(PI*t)))
    }
    const widths = points.map((_,j) => width*Math.pow(sin(PI*min(1,(j+1)/13)),.5)*(1-.88*(j/12)**1.3))
    cord(points,widths,'head',pick([brown,chestnut,chestnut,light,sheen]),COIL,
      {n:3,flat:.45,extra:(p,v)=>[.7*v,.3+.4*sin(PI*v)]})
  }

  // The fringe's falling edge: thick wavy locks dropping onto the
  // forehead across the front, tips just above the brow.
  for (let k = 0; k < 44; k++) {
    const a0 = mix(-.7,1.05,random()), drop = .42+.34*random()
    const phase = random()*TAU, thick = 2.2+2.4*random()
    const points = []
    for (let q = 0; q <= 8; q++) {
      const t = q/8, a = a0+.3*t+.09*sin(phase+t*4.4)
      points.push(shell(a,lowEdge(a0)+.5-drop*t*t+.05*sin(phase+t*5.2),
        15-6*t+2.4*sin(phase+t*4.4)*t))
    }
    const widths = points.map((_,j) => thick*Math.pow(sin(PI*min(1,(j+1)/9)),.45)*(1-.86*(j/8)**1.2))
    cord(points,widths,'head',pick([brown,chestnut,light]),COIL,{n:3,flat:.45,extra:[0,.3]})
  }

  // Short combed strands down the sides and back, over the shell's edge.
  for (let k = 0; k < 70; k++) {
    const side = random() < .5 ? -1 : 1
    const a = side*mix(1.2,PI,random()), e0 = mix(.1,.7,random())
    const points = []
    for (let q = 0; q <= 6; q++) {
      const t = q/6
      points.push(shell(a+.1*t+.04*sin(t*5+k),mix(e0,lowEdge(a)+.03,t),8-2.5*t))
    }
    const widths = points.map((_,j) => (1+1.6*random())*(1-.75*(j/6)))
    cord(points,widths,'head',pick([root,brown,chestnut]),COIL,{n:3,flat:.45,extra:[0,.25]})
  }
}

export const look = {face, hair, skin, shade, portrait, accent:0xc1272d, height:.995}

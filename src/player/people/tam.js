// Tam: a buzz cut under a fitted hot pink beanie, its ribbed cuff turned up
// above the ears; a broad face, heavy level brows and a calm mouth.
import {V, PI, abs, max, min, mix, smooth, rng, sin, cos, COIL, CLOTH} from '../atelier.js'
import {skull, skinOf} from './scalp.js'
import {portrait} from './tam-features.js'

const skin = 0xe3a47c, scalp = 0xa8766a, stubble = 0x3c2a30, dark = 0x1e1519, ink = 0x120c10
const pink = 0xf03c80, rose = 0xff5c98, deep = 0xb8205e, fold = 0x6e1440
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)
const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
const deg = PI/180

// The skull lifted a little less than Rook's and the socket smoothed for the
// painted eye in the same way.
function face(p, n, weights) {
  const {x,y,z} = p
  const skull = smooth(1500,1555,y)
  const reach = 54+1.2*max(0,y-1505)
  p.x = max(-reach,min(reach,x))
  p.x *= mix(.97,1.07,smooth(1512,1605,y))
  p.y += .06*(y-1512)*skull
  // The back of the neck is drawn in; the skull above it keeps its round.
  const nape = -44-31*smooth(1510,1635,y)
  p.z = (z < nape ? mix(nape,z,smooth(1545,1600,y)) : z)*(1+.04*skull)
  const ex = abs(x)-29, ey = y-1615
  const eye = smooth(22,10,abs(ey))*smooth(25,15,abs(ex))*smooth(74,92,z)
  const dome = 104.4-.18*ex-.016*ex*ex-.025*ey*ey
  p.z = mix(p.z,dome*1.063,eye)
  n.lerp(V(Math.sign(x)*(.18+.032*ex),.043*ey,1).normalize(),eye).normalize()
  if(eye>.3){
    weights.length = 0
    weights.push('head',1)
  }
  // Tuck the throat under the jaw back into the collar.
  const throat = smooth(1506,1488,y)
  p.z = mix(p.z,min(p.z,10+.2*(p.z-10)),throat)
  p.x *= 1-.2*throat
  const base = smooth(1492,1465,y)
  p.x *= 1-.12*base
  p.z = mix(p.z,-8+.8*(p.z+8),base)
}

// The head as it is drawn: the model's vertices through face().
function shaped(table) {
  const n = V(0,0,1), w = []
  return {...table, vertex: i => { const p = table.vertex(i); face(p,n,w); return p }}
}

// Piecewise in |azimuth| (radians) -> elevation (degrees), seen from
// inside the skull at eye height.
const curve = knots => a => {
  const b = abs(a)
  for (let k = 1; k < knots.length; k++) if (b <= knots[k][0]) {
    const [a0,e0] = knots[k-1], [a1,e1] = knots[k]
    return mix(e0,e1,smooth(a0,a1,b))
  }
  return knots.at(-1)[1]
}
const centre = V(0,1628,6)
// Where the hair grows: over the brow, down in front of each ear, round
// above it and low at the nape.
const hairline = curve([[0,21],[.8,17],[1.1,8],[1.25,-20],[1.38,-12],[1.55,-7],[1.8,-10],[2.05,-28],[2.5,-44],[PI,-50]])
// The beanie's cuff, from its lower edge: over the hairline in front,
// above the ears, across the back of the skull.
const edge = curve([[0,19],[.9,15],[1.4,6],[1.9,3],[2.5,-2],[PI,-4]])
const cuff = 13

const grownAt = ({x,y,z}) => {
  const a = Math.atan2(x,z-centre.z), r = Math.hypot(x,y-centre.y,z-centre.z)
  return Math.asin((y-centre.y)/r)/deg-hairline(a)
}
// The buzz is painted on the skin: dense and dark a few degrees above the
// hairline, with the skin coming through right at its edge.
const shade = p => {
  const g = grownAt(p)
  if (g < -1) return skin
  return blend(blend(skin,scalp,smooth(-1,1.5,g)),stubble,smooth(.5,4,g))
}

function hair(table) {
  const {put, panel, cord} = table
  const random = rng(66103)
  const drawn = shaped(table)
  const head = skull(drawn, centre)
  const onSkin = skinOf(drawn, centre)

  // Short dark hairs over the painted buzz, wherever the cuff leaves it bare.
  for (let k = 0; k < 2400; k++) {
    const a = (random()-.5)*2*PI
    const span = edge(a)-hairline(a)
    const g = -.5+(span+1)*random()
    const d = at(a,(hairline(a)+g)*deg)
    const p = onSkin(d,.4)
    const down = V(0,-1,0).addScaledVector(d,d.y).normalize()
    const len = .9+1.5*random(), width = .22+.22*random()
    const tone = g < 1.5 ? stubble : random() < .4 ? ink : random() < .6 ? dark : stubble
    cord([p,onSkin(d,.4+.25*len).addScaledVector(down,len*.5),onSkin(d,.4).addScaledVector(down,len)],
      [width,width*.8,.05],'head',tone,COIL,{n:3,flat:.4,extra:[0,.25]})
  }

  // The crown of the beanie: close over the skull, a little fuller on top,
  // with soft knit folds.
  const top = a => (edge(a)+cuff)*deg
  const shell = (a,e) => {
    const d = at(a,e)
    return head.surface(d,6.5+3*smooth(.55,1,d.y)+.5*sin(9*a+3*e))
  }
  panel(64,20,(u,v) => {
    const a = (u-.5)*2*PI
    const e = mix(top(a)-2*deg,89.5*deg,Math.pow(v,.85))
    const crease = sin(5*a+2.5*v+1.3)*smooth(.15,.6,v)*smooth(1,.75,v)
    const col = blend(blend(pink,rose,.35*smooth(.4,1,v)),deep,.45*max(0,crease))
    return put(shell(a,e),'head',col,CLOTH,[8*u,v],[0,0])
  },{closed:true})

  // The cuff: a thick ribbed band turned up from the edge.
  const ribs = 96
  panel(ribs,4,(u,v,i) => {
    const a = (u-.5)*2*PI
    const e = mix(edge(a),edge(a)+cuff,v)*deg
    const p = head.surface(at(a,e),9.5+2*sin(PI*v)+(i%2 ? -.5 : .4))
    return put(p,'head',i%2 ? deep : pink,CLOTH,[12*u,v],[0,0])
  },{closed:true})
  // Its rolled lower lip, darker underneath, tucked to the head.
  panel(ribs,3,(u,v) => {
    const a = (u-.5)*2*PI
    const d = at(a,(edge(a)-1.2*sin(PI*v))*deg)
    return put(head.surface(d,mix(9.5,2,v)),'head',v > .5 ? fold : deep,CLOTH,[12*u,v],[0,0])
  },{closed:true})

  // Pen strokes in the knit's folds over the crown.
  for (let k = 0; k < 18; k++) {
    const a = (random()-.5)*2*PI
    const e0 = top(a)+(3+10*random())*deg, len = (14+16*random())*deg
    const bow = .2*(random()-.5), col = random() < .7 ? fold : deep
    const pts = []
    for (let i = 0; i <= 8; i++) pts.push(shell(a+bow*sin(PI*i/8),min(86*deg,e0+len*i/8)))
    panel(1,8,(u,v,i,j) => {
      const n = pts[j].clone().sub(head.centre).normalize()
      const t = pts[min(8,j+1)].clone().sub(pts[max(0,j-1)]).normalize()
      const s = t.clone().cross(n).normalize()
      return put(pts[j].clone().addScaledVector(n,.7).addScaledVector(s,(2*u-1)*.8*sin(PI*v)),'head',col,CLOTH,[u,v],[0,0],n)
    })
  }
}

export const look = {id:'tam', face, hair, skin, shade, portrait, height:.965}

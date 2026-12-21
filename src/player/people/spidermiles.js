// Spidermiles: a black textured mask with very large white lenses and red
// trim, worn under the same jacket/hoodie as everyone else. He reuses the
// base rig (see game/play.js, which clones it before Rook is cut), so no
// extra model pack is needed. Cosmetic only: same movement as the rest.
import {V, PI, TAU, abs, max, min, mix, smooth, sin, cos, CLOTH} from '../atelier.js'
import {skull} from './scalp.js'
import {portrait} from './spidermiles-features.js'

const skin = 0x0b0b10
const black = 0x111118, deep = 0x07070b, sheen = 0x23232e, red = 0xc8102e
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)
const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
const centre = V(0,1628,6)

// A smoother, slightly narrower mask than Rook's face: the eye area is one
// broad convex surface so the huge painted lenses sit cleanly on it.
function face(p, n, weights) {
  const {x,y,z} = p
  const crown = smooth(1500,1555,y)
  p.x *= mix(.94,1.08,smooth(1512,1605,y))
  p.y += .08*(y-1512)*crown
  p.z = max(z,-44-31*smooth(1510,1635,y))*(1+.055*crown)
  const ex = abs(x)-35, ey = y-1619
  const eye = smooth(58,18,abs(ey))*smooth(34,12,abs(ex))*smooth(66,92,z)
  const dome = 106-.10*ex-.012*ex*ex-.010*ey*ey
  p.z = mix(p.z,dome,eye)
  n.lerp(V(Math.sign(x)*(.22+.02*ex),.018*ey,1).normalize(),eye).normalize()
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

// The mask shell in place of hair: sides, back and crown in black cloth,
// leaving the front of the face to the painted lenses. Faint red web seams
// run over it. The jacket's hood still sits behind the neck.
function hair(table) {
  const {put, panel, cord} = table
  const head = skull(shaped(table), centre)
  const shell = (a,e,lift=3.6) => head.surface(at(a,e),lift)

  // Sides and back, from the jaw/neck up over the crown. Azimuth 0 is the
  // front (+Z); the panel starts and ends beside the lenses.
  panel(72,26,(u,v) => {
    const a = mix(.78,TAU-.78,u)
    const back = smooth(.8,2.2,abs(a-PI) < PI ? PI-abs(a-PI) : 0)
    const low = mix(-.62,-1.02,back)
    const e = mix(low,1.42,Math.pow(v,.9))
    const tone = blend(deep,black,.35+.45*v)
    const col = blend(tone,sheen,.35*smooth(.55,1,v)*smooth(1.2,.2,abs(a-PI)))
    return put(shell(a,e,3.4+1.2*sin(PI*v)),'head',col,CLOTH,[10*u,3*v],[0,0])
  })
  // The brow band across the forehead, above the lenses.
  panel(48,10,(u,v) => {
    const a = mix(-1.05,1.05,u)
    const e = mix(.52,1.42,Math.pow(v,.85))
    return put(shell(a,e,4.2),'head',blend(black,sheen,.4*v),CLOTH,[8*u,v],[0,0])
  })
  // Red web seams: rings and spokes over the shell.
  for (const e of [-.25,.18,.62,1.02]) {
    const pts = []
    for (let i=0;i<=40;i++) pts.push(shell(mix(.82,TAU-.82,i/40),e,5.1))
    cord(pts,[.55,.55],'head',red,CLOTH,{n:5,flat:.45})
  }
  for (let k=0;k<9;k++) {
    const a = mix(.95,TAU-.95,k/8), pts = []
    for (let i=0;i<=16;i++) pts.push(shell(a,mix(-.55,1.34,i/16),5.1))
    cord(pts,[.5,.5],'head',red,CLOTH,{n:5,flat:.45})
  }
}

export const look = {face, hair, skin, portrait, accent:red, height:.985}

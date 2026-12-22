// Spidermiles: a black textured mask with very large white lenses and red
// trim, worn under the same jacket/hoodie as everyone else. His body is
// built by scripts/person.py (scripts/people/spidermiles.json) on the
// player's skeleton; every suit and jacket in the customizer fits it.
// Cosmetic only: same movement as the rest.
//
// The hood can be worn up over the mask (expansion/settings.js, `hood`).
// Geometry is baked when the figure is cut, so the setting is read here,
// at cut time: toggling it needs the figure re-cut (or the page reloaded)
// before it shows. Figures cut in the worker have no localStorage and
// always come out hood-down; the player's own figure is cut on the page.
import {V, PI, TAU, abs, max, min, mix, smooth, sin, cos, CLOTH, JACKET, HOOD} from '../atelier.js'
import {skull} from './scalp.js'
import {portrait} from './spidermiles-features.js'
import {expansionSettings} from '../../expansion/settings.js'
import {outfit} from '../wardrobe.js'

// Suits and jackets share one slot and the hood belongs to a jacket:
// over a suit the raised shell is never cut, whatever the stored hood
// preference says. The worn outfit is read from the closet record the
// page keeps (game/closet.js); in the worker there is none, and the
// figure comes out hood-down anyway.
function hoodWorn() {
  if (!expansionSettings.hoodUp) return false
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem('swing-character') || '{}')
    return !outfit(saved.outfit)?.suit
  } catch { return false }
}

const skin = 0x0b0b10
const black = 0x111118, deep = 0x07070b, sheen = 0x23232e, red = 0xc8102e
// The raised hood is painted in the first outfit's keys, like the tailor's
// garments, so the wardrobe recolours it with the outfit: shell in the
// jacket key (JACKET group, no part), rim and lining in the lining key
// (HOOD group, no part). See paintFor in wardrobe.js.
const jacketKey = 0x21213f, liningKey = 0xed3523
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

// The raised hood: a loose shell over the mask, open around the lenses,
// flaring to the shoulders at the back, with the lining showing as a band
// inside the opening and a rolled rim round it. Azimuth 0 is the front
// (+Z); the opening's sides sit just outside the lenses (a = +-1.02) and
// its brow edge above them (e = .60, the lenses centre near e = -.08).
// Low at the back it blends toward the neck so a turned head does not
// tear it off the shoulders. The jacket's folded hood stays behind the
// neck underneath it; nothing here can take that geometry away.
export function hoodShell(table) {
  const {put, panel, cord} = table
  const head = skull(shaped(table), centre)
  const shell = (a,e,lift) => head.surface(at(a,e),lift)
  const weights = e => {
    const t = .55*smooth(-.35,-1.1,e)
    return t ? ['head',1-t,'neck',t] : 'head'
  }
  const lift = e => 17+13*smooth(.25,-.9,e)
  // Sides and back, from the shoulders up over the crown.
  panel(72,30,(u,v) => {
    const a = mix(1.02,TAU-1.02,u)
    const back = smooth(.8,2.2,abs(a-PI) < PI ? PI-abs(a-PI) : 0)
    const e = mix(mix(-.78,-1.18,back),1.44,Math.pow(v,.9))
    const col = blend(jacketKey,0x2c2c52,.35*smooth(.55,1,v))
    return put(shell(a,e,lift(e)+3*sin(PI*v)),weights(e),col,JACKET,[10*u,3*v],[3,a])
  })
  // The brow band across the forehead, above the lenses.
  panel(48,12,(u,v) => {
    const a = mix(-1.28,1.28,u)
    const e = mix(.60,1.44,Math.pow(v,.85))
    return put(shell(a,e,18+4*v),'head',blend(jacketKey,0x2c2c52,.4*v),JACKET,[8*u,v],[3,a])
  })
  // Lining inside the opening: a band down each side and under the brow,
  // a little inside the shell so it reads as the hood's inside face.
  for (const side of [-1,1]) {
    panel(4,20,(u,v) => {
      const a = side*mix(.88,1.05,u)
      const e = mix(-.72,.62,v)
      return put(shell(a,e,lift(e)-4.5),weights(e),liningKey,HOOD,[u,3*v],[2,a])
    },{reverse:side<0})
  }
  panel(48,3,(u,v) => {
    const a = mix(-1.28,1.28,u)
    const e = mix(.50,.64,v)
    return put(shell(a,e,15),'head',liningKey,HOOD,[8*u,v],[2,a])
  })
  // The rolled rim round the opening, up one side, across the brow and
  // down the other.
  const rim = []
  for (let i = 0; i <= 14; i++) rim.push(shell(1.02,mix(-.78,.60,i/14),lift(mix(-.78,.60,i/14))+1))
  for (let i = 1; i < 24; i++) rim.push(shell(mix(1.02,-1.02,i/24),.60,19))
  for (let i = 0; i <= 14; i++) rim.push(shell(-1.02,mix(.60,-.78,i/14),lift(mix(.60,-.78,i/14))+1))
  cord(rim,[5,5],'head',liningKey,HOOD,{n:7,flat:.55})
}

// The mask shell in place of hair: sides, back and crown in black cloth,
// leaving the front of the face to the painted lenses. Faint red web seams
// run over it. The jacket's hood still sits behind the neck, unless the
// hood is worn up, when the raised shell goes over the mask as well.
function hair(table, up = hoodWorn()) {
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
  if (up) hoodShell(table)
}

export const look = {id:'spidermiles', face, hair, skin, portrait, accent:red, height:.985, hood:hoodShell}

// Outfits: one colour per garment, the single source the tailoring reads.
// The first set is the figure as she was first cut: the tailor, the cobbler
// and the denim take their key colours from it. Every other set recolours
// those same garments, once, when it is chosen: each painted colour keeps
// its distance from its garment's key in lightness, chroma and hue, so the
// folds, seams and brush marks all survive.
//
//   jacket    the shell, its sleeves and its stitching
//   lining    the hood's lining, and the cords, toggle and paint drips that
//             match it: the warm accent that keeps her readable in a dark street
//   trousers  the denim and the cuffs over the shoes
//   shoes     the coloured leather of the sneakers
export const slots = ['jacket','lining','trousers','shoes']

// `unlock` names what the race asks for: 'finish', any finish of the race;
// 'gold', a finish under 1:30.00. A set without one is always there.
export const outfits = [
  {id:'dusk', name:'Dusk', jacket:0x21213f, lining:0xed3523, trousers:0x333359, shoes:0xf44828},
  {id:'tide', name:'Tide', jacket:0x1f6478, lining:0xffc48e, trousers:0x28304a, shoes:0xffb27a},
  {id:'moss', name:'Moss', jacket:0x5a6e36, lining:0xff6f9a, trousers:0x3a3430, shoes:0xff7aa0},
  {id:'chalk', name:'Chalk', jacket:0xd6cdc8, lining:0x9a5cff, trousers:0x252a48, shoes:0x9a6cff},
  {id:'ember', name:'Ember', jacket:0xa4502a, lining:0xffb238, trousers:0x2b2433, shoes:0xffb238, unlock:'finish'},
  {id:'gold', name:'Gold', jacket:0xc7861a, lining:0x3a1838, trousers:0x1f2038, shoes:0xe9a52a, unlock:'gold'},
  {id:'miles', name:'Miles', jacket:0x14141c, lining:0xd90429, trousers:0x101016, shoes:0xd90429},
]
export const dusk = outfits[0]
export const outfit = id => outfits.find(o=>o.id === id)
export const css = hex => '#'+hex.toString(16).padStart(6,'0')

// The part of the figure a vertex was cut for. Within a part, the colour
// decides whether it follows a garment or keeps its own (skin, ink lines,
// metal, the cream and turquoise details).
export const NONE = 0, COAT = 1, SHOE = 2, CUFF = 3

// Paint groups, as atelier.js numbers them.
const INK = 1, METAL = 2, STROKE = 5, HOOD = 10

// The hood's dye is lit through a crimson filter (layers.js). A lining is
// matched as it is seen, so its dye is worked out behind that filter.
const filter = [1,.31/.57,.58/.57]

const linear = c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4
const encode = c => c <= .0031308 ? 12.92*c : 1.055*c**(1/2.4)-.055
const split = hex => [(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]

// Oklab, as lightness, chroma and hue in radians.
export function lch([r,g,b]) {
  r = linear(r); g = linear(g); b = linear(b)
  const l = Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m = Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s = Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  const A = 1.9779984951*l-2.4285922050*m+.4505937099*s
  const B = .0259040371*l+.7827717662*m-.8086757660*s
  return [.2104542553*l+.7936177850*m-.0040720468*s,Math.hypot(A,B),Math.atan2(B,A)]
}
function rgb(L,C,h) {
  const A = C*Math.cos(h), B = C*Math.sin(h)
  const l = (L+.3963377774*A+.2158037573*B)**3
  const m = (L-.1055613458*A-.0638541728*B)**3
  const s = (L-.0894841775*A-1.2914855480*B)**3
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,
    -1.2684380046*l+2.6097574011*m-.3413193965*s,
    -.0041960863*l-.7034186147*m+1.7076147010*s]
}
// Keep lightness and hue, and give up chroma until the colour can be shown.
function fit(L,C,h) {
  L = Math.min(1,Math.max(0,L))
  const inside = c => rgb(L,c,h).every(v=>v >= -1e-6 && v <= 1+1e-6)
  if (!inside(C)) {
    let lo = 0, hi = C
    for (let i = 0; i < 18; i++) {
      const mid = (lo+hi)/2
      if (inside(mid)) lo = mid
      else hi = mid
    }
    C = lo
  }
  return rgb(L,C,h).map(v=>encode(Math.min(1,Math.max(0,v))))
}

// Warm reds, corals and wine: the lining's family. Blues, violets and the
// near-greys: the cloth's.
const warm = (C,h) => C > .08 && h > -.35 && h < 1
const cool = (C,h) => C < .025 || (h > -2.2 && h <= -.35)

// Which garment a painted colour follows, or null to keep it.
export function garment(part,kind,colour) {
  if (part === NONE || kind === INK || kind === STROKE || kind === METAL) return null
  const [,C,h] = lch(colour)
  if (part === COAT) return kind === HOOD || warm(C,h) ? 'lining' : cool(C,h) ? 'jacket' : null
  if (part === SHOE) return warm(C,h) ? 'shoes' : null
  return cool(C,h) ? 'trousers' : null
}

// Move a colour as the garment's key moves from one set to another. The
// lightness is remapped through the two keys, so the darkest seams stay
// darkest and highlights stay below white.
function shift(from,to,lens) {
  const see = c => lens ? c.map((v,i)=>v*lens[i]) : c
  const [kl,kc,kh] = lch(see(split(from))), [nl,nc,nh] = lch(see(split(to)))
  return colour => {
    const [l,c,h] = lch(see(colour))
    const L = l <= kl ? l*nl/kl : 1-(1-l)*(1-nl)/(1-kl)
    const out = fit(L,c*(kc ? nc/kc : 0),h+nh-kh)
    return lens ? out.map((v,i)=>v/lens[i]) : out
  }
}

// A function from a painted colour, its part and its paint group to the
// colour the given set paints it, or null where it stays as cut.
export function tailoring(set) {
  if (!set || set === dusk) return () => null
  const moves = {}
  for (const slot of slots) moves[slot] = set[slot] === dusk[slot] ? null : shift(dusk[slot],set[slot])
  const hood = set.lining === dusk.lining ? null : shift(dusk.lining,set.lining,filter)
  return (part,kind,colour) => {
    const slot = garment(part,kind,colour)
    if (!slot) return null
    const move = slot === 'lining' && kind === HOOD ? hood : moves[slot]
    return move ? move(colour) : null
  }
}

// Repaint the figure's colour channel from the colours as cut. Four floats
// a vertex: red, green, blue and the paint group. Runs once per change.
export function dress(target,source,parts,set) {
  if (!set || set === dusk) {
    target.set(source)
    return target
  }
  const paint = tailoring(set)
  const memo = new Map()
  for (let i = 0, n = parts.length; i < n; i++) {
    const o = 4*i
    const r = Math.round(source[o]*255), g = Math.round(source[o+1]*255), b = Math.round(source[o+2]*255)
    const kind = Math.round(source[o+3])
    const key = parts[i]*2**28+kind*2**24+(r<<16|g<<8|b)
    let c = memo.get(key)
    if (c === undefined) memo.set(key,c = parts[i] === NONE ? null : paint(parts[i],kind,[r/255,g/255,b/255]))
    if (c) {
      target[o] = c[0]; target[o+1] = c[1]; target[o+2] = c[2]
    } else {
      target[o] = source[o]; target[o+1] = source[o+1]; target[o+2] = source[o+2]
    }
    target[o+3] = source[o+3]
  }
  return target
}

// Recolour the denim's painted canvas: its blues follow the trousers.
export function restain(pixels,set) {
  if (!set || set.trousers === dusk.trousers) return pixels
  const move = shift(dusk.trousers,set.trousers)
  const memo = new Map()
  for (let i = 0; i < pixels.length; i += 4) {
    const key = pixels[i]<<16|pixels[i+1]<<8|pixels[i+2]
    let c = memo.get(key)
    if (c === undefined) {
      const colour = [pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255]
      memo.set(key,c = garment(CUFF,0,colour) ? move(colour).map(v=>Math.round(v*255)) : null)
    }
    if (c) { pixels[i] = c[0]; pixels[i+1] = c[1]; pixels[i+2] = c[2] }
  }
  return pixels
}

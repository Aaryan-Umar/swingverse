// Nia: every loc gathered into one long high tail, tied with an emerald
// wrap and dyed copper toward the ends; small gold hoops; a narrow face with
// high cheekbones, fine arched brows and full lips.
import {V, PI, TAU, sin, cos, abs, max, min, mix, smooth, rng, COIL, METAL} from '../atelier.js'
import {skull, even} from './scalp.js'
import {backOf, hang} from './drape.js'
import {portrait} from './nia-features.js'

const ink = 0x0b0607, root = 0x120a0a, loc = 0x1b100d, warm = 0x26150f, umber = 0x332015
const scalp = 0x2c1813, parted = 0x4a2a1f, sheen = 0x6d4a3c, cool = 0x3c3a55, gold = 0xd9a441, brass = 0x8a5a1c
const copper = 0x9a4a1e, amber = 0xd8802e, burnt = 0x4a1e0a, glow = 0xf2a860
const emerald = 0x1c9a3c, jade = 0x0c5a22, mint = 0xa6ee7c
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)

// The head sits a little further back than the base body's, the skull is
// lifted less than Rook's and each eye socket is smoothed for the painted
// eye in the same way.
function face(p, n, weights) {
  p.z -= 9*smooth(1455,1495,p.y)
  const {x,y,z} = p
  const skull = smooth(1500,1555,y)
  const reach = 50+1.15*max(0,y-1505)
  p.x = max(-reach,min(reach,x))
  p.x *= mix(.9,1.04,smooth(1512,1605,y))
  p.y += .05*(y-1512)*skull
  p.z = max(z,-44-31*smooth(1510,1635,y))*(1+.04*skull)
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
  p.x *= 1-.14*base
  p.z = mix(p.z,-8+.8*(p.z+8),base)
}

// The head as it is drawn: the model's vertices through face().
function shaped(table) {
  const n = V(0,0,1), w = []
  return {...table, vertex: i => { const p = table.vertex(i); face(p,n,w); return p }}
}

const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
function slerp(a, b, t) {
  const angle = Math.acos(max(-1,min(1,a.dot(b))))
  if(angle < 1e-4) return a.clone()
  return a.clone().multiplyScalar(sin((1-t)*angle)/sin(angle)).addScaledVector(b,sin(t*angle)/sin(angle))
}

function hair(table) {
  const {put, panel, cord} = table
  const random = rng(90417)
  const drawn = shaped(table)
  const head = skull(drawn, V(0,1632,-4))
  const pick = list => list[Math.floor(random()*list.length)]
  const tints = [loc,root,loc,warm,umber]
  const deg = PI/180

  // Where the hair starts: a natural line over the brow and above the ears,
  // dropping behind them to the nape.
  const hairline = a => {
    const b = abs(a)
    return (35-6*smooth(0,.55,b)-15*smooth(.45,1.05,b)-18*smooth(1,1.15,b)*smooth(1.42,1.3,b)-54*smooth(1.85,2.55,b))*deg
  }
  // Scalp: a close, dark shell over the head down to the hairline.
  panel(64,18,(u,v) => {
    const a = (u-.5)*2*PI, e = mix(hairline(a)-1.5*deg,89*deg,v)
    return put(head.surface(at(a,e),1.6),'head',v < .2 && abs(a) < 1.7 ? parted : scalp,COIL,[7*u,v],[0,.1+.1*v])
  },{closed:true})

  // Fine baby hairs along the front of the hairline, drawn in pen.
  for (let k = 0; k < 40; k++) {
    const a = (random()-.5)*2.3, e = hairline(a)-(.5+1.5*random())*deg
    const len = 3+4*random(), turn = (random()-.5)*1.4+Math.sign(a)*.5
    const points = [0,.33,.66,1].map(t => head.surface(at(a+turn*t*len/95,e-t*len/95),1.2+.3*t))
    cord(points,[.5,.42,.3,.1],'head',random() < .7 ? ink : root,COIL,{n:3,flat:.3,extra:[0,.2]})
  }

  // A loc: a round cord, slightly flattened against the head, swelling and
  // narrowing along its length, its ends rounded. Its colour may run along
  // it: `col(v)`, v from root to end.
  function lock(points, radius, col, light, {flat = .82, rounded = [true,true], seed = random()*TAU, bind = 'head'} = {}) {
    const count = points.length
    const widths = points.map((_,j) => {
      const v = j/(count-1)
      const end = (rounded[0] ? Math.sqrt(smooth(0,.06,v)) : 1)*(rounded[1] ? Math.sqrt(smooth(1,.92,v)) : 1)
      return radius*(1+.13*sin(seed+v*count*1.7))*max(.35,end)
    })
    cord(points,widths,bind,typeof col === 'function' ? (p,v) => col(v) : col,COIL,{n:5,flat,extra:(p,v) => light(v)})
    return widths
  }
  // A pen line along a loc's flank, and short dashes across its top.
  function strokes(points, widths, col, light, {side = 1, dashes = 0, dash = () => ink, bind = () => 'head'} = {}) {
    const count = points.length
    const frame = j => {
      const t = points[min(count-1,j+1)].clone().sub(points[max(0,j-1)]).normalize()
      const n = points[j].clone().sub(head.centre)
      n.addScaledVector(t,-n.dot(t)).normalize()
      return {t, n, s: t.clone().cross(n).normalize()}
    }
    panel(1,count-1,(u,v,i,j) => {
      const {n,s} = frame(j)
      const w = widths[j]
      const p = points[j].clone().addScaledVector(s,side*w*.8).addScaledVector(n,w*.58+.35)
        .addScaledVector(s,(2*u-1)*.45*Math.pow(sin(v*PI),.6))
      return put(p,bind(p,v),typeof col === 'function' ? col(v) : col,COIL,[u,v],light(v),n)
    })
    for(let k = 0; k < dashes; k++) {
      const j = 2+Math.floor(random()*(count-4)), at = j/(count-1)
      const {t,n,s} = frame(j)
      const w = widths[j], c = points[j].clone().addScaledVector(n,w*.86+.3)
      panel(1,2,(u,v) => {
        const p = c.clone().addScaledVector(s,(v-.5)*1.5*w).addScaledVector(n,-w*(v-.5)**2)
          .addScaledVector(t,(2*u-1)*.4*sin(v*PI)+.8*(v-.5))
        return put(p,bind(p,at),dash(at),COIL,[u,v],light(at),n)
      })
    }
  }

  const back = backOf(table)

  // Everything is gathered high on the crown into one long tail.
  const baseDir = at(PI,57*deg)
  const base = head.surface(baseDir,12)
  const into = baseDir.clone()

  // Locs from the whole hairline, each pulled up over the head to the tie.
  // Drawn from the tie out, so each is darker where it goes under the others.
  const upper = 64
  for (let k = 0; k < upper; k++) {
    const a = ((k+.5*random())/upper-.5)*2*PI
    const from = at(a,hairline(a)+(1.6*(random()-.5)-2)*deg)
    const end = slerp(into,from,.1).normalize()
    // In front the locs are pulled tight and lie flat on the head, thinner,
    // with the scalp showing along each parting.
    const front = smooth(1.6,.6,abs(a))
    const rise = mix(.6+1.4*random(),.2+.5*random(),front), sway = .1*(random()-.5)
    const radius = mix(4+1.1*random(),3+.6*random(),front)
    const points = []
    for (let i = 0; i <= 30; i++) {
      const t = i/30
      const d = slerp(end,from,t)
      d.addScaledVector(d.clone().cross(into).normalize(),sway*sin(PI*t)).normalize()
      points.push(head.surface(d,mix(9,mix(4.4,2.5,front)+rise,smooth(0,.35,t))-(6+rise)*smooth(.92,1,t)))
    }
    const widths = lock(points,radius,pick(front > .5 ? [loc,warm,umber] : tints),v => [0,.16+(.24+.2*front)*sin(PI*v)],
      {rounded:[false,false],flat:mix(.82,.6,front)})
    strokes(points,widths,random() < .7 ? ink : root,() => [0,.3],{side:random() < .5 ? 1 : -1,dashes:2+Math.floor(3*random())})
    if (random() < .45+.4*front) strokes(points.slice(6),widths.slice(6),sheen,v => [0,.5+.3*sin(PI*v)],{side:random() < .5 ? .3 : -.3})
  }

  // The tail: up and back from the tie, arching over, then down over the
  // folded hood to the shoulder blades. It rides on the head, then the
  // neck, then the upper back that carries the hood.
  const out = baseDir.clone()
  const spine = []
  const ctrl = [base.clone(), base.clone().addScaledVector(out,8).add(V(0,36,-4)),
    base.clone().addScaledVector(out,30).add(V(0,40,-40)), V(0,1520,-206), V(0,1420,-252), V(0,1340,-222)]
  for (let i = 0; i < ctrl.length-1; i++) for (let s = 0; s < 8; s++) spine.push(ctrl[i].clone().lerp(ctrl[i+1],s/8))
  spine.push(ctrl.at(-1))
  for (let pass = 0; pass < 8; pass++) for (let j = 1; j < spine.length-1; j++) spine[j] = spine[j-1].clone().add(spine[j+1]).multiplyScalar(.5).lerp(spine[j],.4)
  const along = even(spine,48).map(({p}) => p)
  const bind = p => hang(p)
  for (let k = 0; k < 52; k++) {
    const ang = random()*TAU, r = Math.sqrt(random())
    const stop = 1300+70*random()
    const pts = []
    for (let j = 0; j < along.length; j++) {
      const v = j/(along.length-1)
      const t = along[min(along.length-1,j+1)].clone().sub(along[max(0,j-1)]).normalize()
      const s = V(1,0,0).addScaledVector(t,-t.x).normalize(), n = t.clone().cross(s)
      const radius = mix(10,34,smooth(.08,.35,v))+20*smooth(.55,1,v)
      const p = along[j].clone().addScaledVector(s,r*radius*cos(ang)).addScaledVector(n,r*radius*sin(ang)*.7)
      if (p.y < stop) break
      pts.push(back.clear(head.clear(p,4),8))
    }
    if (pts.length < 6) continue
    const line = even(pts,36).map(({p}) => p)
    const light = v => [mix(.1,1.2,smooth(.05,.9,v)),.22+.32*sin(PI*v)]
    // Dyed from about the nape down: an even run from the loc's own dark
    // into copper, and amber at the ends.
    const tint = pick(tints), dye = .4+.08*random()
    const run = (dark, mid, end) => v => v < dye ? dark : v < dye+.2 ? blend(dark,mid,smooth(dye,dye+.2,v)) : blend(mid,end,smooth(dye+.2,.97,v))
    const widths = lock(line,4.2+1.2*random(),run(tint,copper,amber),light,{rounded:[false,true],bind})
    const pen = random() < .7 ? ink : root
    strokes(line,widths,run(pen,burnt,copper),light,{side:random() < .5 ? 1 : -1,dashes:4+Math.floor(4*random()),
      dash:run(ink,burnt,burnt),bind})
    if (random() < .5) strokes(line.slice(4),widths.slice(4),run(random() < .6 ? sheen : cool,amber,glow),v => [light(v)[0],.6],
      {side:random() < .5 ? .3 : -.3,bind})
  }

  // The tie: an emerald wrap round the first hand's breadth of the tail, so it
  // shows from behind above the hood, with a mint stripe; its ends left loose.
  const lengths = [0]
  for (let j = 1; j < along.length; j++) lengths.push(lengths[j-1]+along[j].distanceTo(along[j-1]))
  const onSpine = d => {
    let j = 1
    while (j < along.length-1 && lengths[j] < d) j++
    const f = (d-lengths[j-1])/(lengths[j]-lengths[j-1])
    return {p:along[j-1].clone().lerp(along[j],f), t:along[j].clone().sub(along[j-1]).normalize()}
  }
  const t0 = onSpine(0).t
  const s0 = V(1,0,0).addScaledVector(t0,-t0.x).normalize()
  panel(20,14,(u,v) => {
    const w = u*TAU, d = mix(-6,84,v)
    const {p:c, t} = d < 0 ? {p:along[0].clone().addScaledVector(t0,d), t:t0} : onSpine(d)
    const s = V(1,0,0).addScaledVector(t,-t.x).normalize(), n = t.clone().cross(s)
    const r = 24+9*smooth(0,.4,v)-3*smooth(.75,1,v)+1.8*sin(PI*v)+.7*sin(3*w+14*v)
    const p = c.addScaledVector(s,r*cos(w)).addScaledVector(n,r*sin(w)*.85)
    const band = v < .07 || v > .93 ? jade : abs(v-.4) < .05 || abs(v-.62) < .03 ? mint : emerald
    return put(p,'head',band,0,[3*u,v],[0,0])
  },{closed:true})
  for (const s of [-1,1]) {
    const start = onSpine(24).p.addScaledVector(s0,s*28)
    const pts = []
    for (let i = 0; i <= 8; i++) {
      const t = i/8
      pts.push(back.clear(head.clear(start.clone().add(V(s*14*t,-44*t-16*t*t,-26*t)),5),8))
    }
    panel(1,8,(u,v,i,j) => {
      const q = pts[j].clone().add(V(0,0,(2*u-1)*mix(8,11,v)))
      return put(q,j < 3 ? 'head' : bind(q),j%3 ? emerald : mint,0,[u,v],[.8*v*v,0])
    })
  }

  earrings(table, drawn)
}

// Small gold hoops, hung from the lobe of each ear.
function earrings({cord}, drawn) {
  const {skinIndex, skinWeight} = drawn.source.geometry.attributes
  const head = drawn.index.head
  const lobes = {}
  for (let i = 0; i < skinIndex.count; i++) {
    let w = 0
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i,k) === head) w += skinWeight.getComponent(i,k)
    if (w < .5) continue
    const p = drawn.vertex(i)
    if (abs(p.x) < 74 || p.y > 1610 || p.z < -15 || p.z > 35) continue
    const s = Math.sign(p.x)
    if (!lobes[s] || p.y < lobes[s].y) lobes[s] = p
  }
  for (const s of [-1,1]) {
    const lobe = lobes[s]
    if (!lobe) continue
    const top = lobe.clone().add(V(s*1.2,3.2,1.5))
    const r = 8.2
    const ring = []
    for (let i = 0; i <= 24; i++) {
      const u = i/24*TAU
      ring.push(top.clone().add(V(s*1.5*(1-cos(u)),-r*(1-cos(u)),r*sin(u)*.96)))
    }
    cord(ring,1.05,'head',gold,METAL,{n:6})
    const middle = top.clone().add(V(s*1.5,-r,0))
    cord(ring.map(p => p.clone().add(V(s*.25,.3,0)).lerp(middle,.09)),.45,'head',brass,METAL,{n:4})
  }
}

export const look = {id:'nia', face, hair, skin:0x6a3824, portrait, height:1.035}

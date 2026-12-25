// Kai: a tall textured quiff swept up and back over a skin fade, darker at
// the roots and lighter at the ends; a soft shadow of stubble along the jaw
// and a small gold hoop in his left ear, a stud in his right. His jacket's
// details and the bird on its back are orange.
import {V, PI, TAU, sin, cos, abs, max, min, mix, smooth, rng, COIL, METAL} from '../atelier.js'
import {skull, skinOf} from './scalp.js'
import {portrait} from './kai-features.js'

const skin = 0xc98a50
const ink = 0x0a0605, root = 0x140c09, espresso = 0x22140e, brown = 0x34200f, chestnut = 0x4a2c16, caramel = 0x7a4c26, honey = 0xa8743c
const warmSheen = 0x9a7666, coolSheen = 0x6e6a8c, brightSheen = 0xb8906c
const stubble = 0x664232, clipped = 0x452b1d, scalp = 0x8e5236, shadow = 0x6e3e28, beardShade = 0x7a4430, gold = 0xf2b64e
const blend = (a, b, t) => [16,8,0].reduce((c,k) => c | Math.round(mix(a>>k&255,b>>k&255,t))<<k, 0)
const deg = PI/180

function face(p, n, weights) {
  const {x,y,z} = p
  const ex = abs(x)-29, ey = y-1615
  const eye = smooth(22,10,abs(ey))*smooth(25,15,abs(ex))*smooth(70,88,z)
  const dome = 99.5-.18*ex-.016*ex*ex-.025*ey*ey
  p.z = mix(p.z,dome,eye)
  n.lerp(V(Math.sign(x)*(.18+.032*ex),.043*ey,1).normalize(),eye).normalize()
  if(eye>.3){ weights.length = 0; weights.push('head',1) }
}

function shaped(table) {
  const n = V(0,0,1), w = []
  return {...table, vertex: i => { const p = table.vertex(i); face(p,n,w); return p }}
}

const at = (a,e) => V(sin(a)*cos(e),sin(e),cos(a)*cos(e))
// Piecewise in |azimuth| (radians) -> elevation (degrees).
const curve = knots => a => {
  const b = abs(a)
  for (let k = 1; k < knots.length; k++) if (b <= knots[k][0]) {
    const [a0,e0] = knots[k-1], [a1,e1] = knots[k]
    return mix(e0,e1,smooth(a0,a1,b))
  }
  return knots.at(-1)[1]
}
const hairline = curve([[0,35],[.5,32],[.9,22],[1.15,6],[1.3,-4],[1.45,4],[1.7,8],[2.1,-6],[2.5,-26],[PI,-38]])

// Where the beard grows on the drawn face, 0..1.
function beard({x,y,z}) {
  const ax = abs(x)
  const top = ax < 24 ? 1567 : mix(1558,1606,smooth(26,64,ax))+20*smooth(62,70,ax)
  let m = smooth(top+9,top-6,y)*smooth(1488,1502,y)*smooth(-8,10,z)
  m *= smooth(76,66,ax)
  m *= 1-smooth(27,22,ax)*smooth(1534,1539,y)*smooth(1561,1557,y)
  m *= 1-smooth(17,12,ax)*smooth(1566,1571,y)
  return max(0,min(1,m))
}

// How far above the hairline a point on the head lies, in degrees.
const grownAt = ({x,y,z}) => {
  const a = Math.atan2(x,z-5), r = Math.hypot(x,y-1625,z-5)
  return Math.asin((y-1625)/r)/deg-hairline(a)
}

// The clipped hair by how far it has grown from the hairline: the scalp
// shows through at first, then it darkens slowly toward the roots of the
// crest, so the sides and back read as a fade rather than a band.
const fade = (base, grown) => {
  let c = blend(base,scalp,smooth(0,6,grown))
  c = blend(c,stubble,smooth(3,14,grown))
  c = blend(c,clipped,smooth(12,30,grown))
  c = blend(c,espresso,smooth(28,46,grown))
  return blend(c,root,smooth(44,60,grown))
}

// The face is shaded a little darker where the stubble grows, and the fade
// is painted straight onto the skin, so it has no edge where it starts.
const shade = p => {
  const base = blend(skin,beardShade,.36*beard(p)), grown = grownAt(p)
  return grown > 0 ? fade(base,grown) : base
}

function hair(table) {
  const {put, panel, cord, source} = table
  const random = rng(70721)
  const drawn = shaped(table)
  const head = skull(drawn, V(0,1625,5))
  const onSkin = skinOf(drawn, head.centre)
  const pick = list => list[Math.floor(random()*list.length)]

  // Short clipped hairs over the painted fade, sparse near the hairline.
  for (let k = 0; k < 1000; k++) {
    const a = (random()-.5)*2*PI, grown = 2+50*random()**.8
    const d = at(a,(hairline(a)+grown)*deg)
    const p = onSkin(d,.45)
    const down = V(0,-1,0).addScaledVector(d,d.y).normalize()
    const len = .9+1.6*random()+.05*grown, width = .2+.2*random()+.005*grown
    const tone = random() < .25 ? ink : random() < .5 ? stubble : fade(stubble,grown+6)
    cord([p,onSkin(d,.45+.25*len).addScaledVector(down,len*.5),onSkin(d,.45).addScaledVector(down,len)],
      [width,width*.8,.05],'head',tone,COIL,{n:3,flat:.4,extra:[0,.25]})
  }

  // The crest: rooted along the top of the head from the hairline back to
  // the crown, rising steeply at the front and swept back over the top.
  const front = hairline(0)*deg
  const path = (s, t) => {
    const phi = mix(PI/2-front,-62*deg,t)
    return V(s*(.95-.25*t)-.16*sin(PI*t),cos(phi),sin(phi)).normalize()
  }
  const height = t => 42*smooth(0,.15,t)*(1-.86*smooth(.2,1,t))+2
  const lift = (s, t) => 2+height(t)*Math.pow(max(0,1-abs(s)**2.6),.6)
  // Clumps of varied width across the crest: each lifts into a ridge and
  // ends in its own point, with a groove between it and the next.
  const clumps = []
  for (let left = -1; left < 1;) {
    const w = min(1-left,.16+.22*random())
    clumps.push({left, w, end:.04+.14*random(), dark:pick([root,espresso,espresso]), light:pick([espresso,brown,chestnut]), raise:.8+.5*random()})
    left += w
  }
  const clumpAt = s => {
    const c = clumps.find(c => s <= c.left+c.w+1e-6) ?? clumps.at(-1)
    return {c, phase:max(0,min(1,(s-c.left)/c.w))}
  }
  const columns = 40, rows = 30
  const sheet = raise => Array.from({length:columns+1},(_,i) => {
    const s = 2*i/columns-1, {c,phase} = clumpAt(s)
    const ridge = Math.pow(sin(PI*phase),.6)
    return Array.from({length:rows+1},(_,j) => {
      const t = j/rows*(1-c.end-.07*(1-ridge))
      return {p:head.surface(path(s,t),(lift(s,t)*(.9+.12*ridge*c.raise)+1.5*ridge)*raise), t, s, c, ridge}
    })
  })
  const out = (p,q) => q.clone().sub(p)
  const normal = (locks,i,j) => {
    const a = locks[min(columns,i+1)][j].p, b = locks[max(0,i-1)][j].p
    const c = locks[i][min(rows,j+1)].p, d = locks[i][max(0,j-1)].p
    const n = out(b,a).cross(out(d,c)).normalize()
    return n.dot(out(head.centre,locks[i][j].p)) < 0 ? n.negate() : n
  }
  const sheets = [sheet(.86), sheet(1)]
  for (const locks of sheets) {
    panel(columns,rows,(u,v,i,j) => {
      const {p,t,c,ridge} = locks[i][j]
      const col = blend(blend(c.dark,c.light,smooth(.3,.95,t)),root,.35*(1-ridge))
      return put(p,'head',col,COIL,[4*u,v],[.75*t*t,.18+.3*ridge*sin(PI*v)],normal(locks,i,j))
    })
  }

  // Separate locks on the clumps: varied width and length, a few drifting
  // across their neighbours, soft tips that run on and lift past the end.
  for (let k = 0; k < 90; k++) {
    const c = pick(clumps), drift = random() < .2 ? (random()-.5)*.5 : (random()-.5)*.06
    const s0 = c.left+c.w*(.25+.5*random()), from = .02+.35*random()**1.5, to = 1-c.end-.04*random()
    const raise = .8+2.2*random(), width = 1.4+4.6*random()**1.4
    const points = []
    for (let q = 0; q <= 10; q++) {
      const t = mix(from,to,q/10), s = max(-1,min(1,s0+drift*q/10))
      points.push(head.surface(path(s,t),lift(s,t)+1.5+raise))
    }
    const last = points.at(-1), tangent = last.clone().sub(points.at(-2)).normalize()
    const run = 6+16*random()
    points.push(last.clone().addScaledVector(tangent,run*.5).add(V(0,1.5,0)),
      last.clone().addScaledVector(tangent,run).add(V((random()-.5)*7,3+6*random(),0)))
    const n = points.length
    const widths = points.map((_,j) => width*Math.pow(sin(PI*min(1,(j+1)/n)),.5)*(1-.92*(j/(n-1))**1.3))
    const col = blend(pick([espresso,brown,chestnut]),pick([chestnut,caramel,brown,honey]),.25+.6*random())
    cord(points,widths,'head',col,COIL,{n:3,flat:.45,extra:(p,v)=>[.9*v*v,.2+.45*sin(PI*v)]})
  }

  // Pen strokes: dark partings in the grooves, sheen of three tones on the ridges.
  function flick(points,width,col,light) {
    panel(1,points.length-1,(u,v,i,j) => {
      const t = points[min(j+1,points.length-1)].clone().sub(points[max(0,j-1)]).normalize()
      const n = points[j].clone().sub(head.centre).normalize()
      const across = t.clone().cross(n).normalize()
      const p = points[j].clone().addScaledVector(n,1.4).addScaledVector(across,(2*u-1)*width*Math.pow(sin(v*PI),.7))
      return put(p,'head',col,COIL,[u,v],light(v),n)
    })
  }
  const top = sheets[1]
  for (const c of clumps) {
    const i = Math.round((c.left+1)/2*columns)
    if (i <= 0 || i >= columns) continue
    const from = Math.floor(rows*.05), to = Math.floor(rows*(.75+.2*random()))
    flick(top[i].slice(from,to).map(({p})=>p),.7,ink,v=>[.4*v,.25])
  }
  for (let k = 0; k < 70; k++) {
    const c = pick(clumps), s = c.left+c.w*(.3+.4*random())
    const i = Math.max(0,Math.min(columns,Math.round((s+1)/2*columns)))
    const from = Math.floor(random()**1.3*rows*.6), to = min(rows,from+4+Math.floor(random()*rows*.4))
    flick(top[i].slice(from,to+1).map(({p})=>p),.35+.6*random(),pick([warmSheen,warmSheen,coolSheen,brightSheen]),
      v => [.5*v,.45+.35*sin(PI*v)])
  }

  // A small gold hoop through the left ear lobe, a stud in the right.
  const hoop = V(86.5,1566.5,4), r = 6.2
  panel(20,6,(u,v) => {
    const a = u*TAU, b = v*TAU
    const ring = V(0,cos(a),sin(a)), centre = hoop.clone().addScaledVector(ring,r)
    const p = centre.addScaledVector(ring,.9*cos(b)).add(V(.9*sin(b),0,0))
    return put(p,'head',gold,METAL,[u,v],[0,0])
  },{closed:true})
  table.ellipsoid(V(-86,1574,6),V(1.6,1.6,1.6),'head',gold,METAL,{n:8,m:6})

  // A few fine marks in the stubble shadow.
  const {attributes:{position, normal:normals, skinIndex, skinWeight}} = source.geometry
  const weightsOf = i => {
    const w = []
    for (let k = 0; k < 4; k++) w.push(skinIndex.getComponent(i,k),skinWeight.getComponent(i,k))
    return w
  }
  for (let i = 0; i < position.count; i++) {
    const r = table.vertex(i)
    if (!((r.y>1490 && abs(r.x)<100) || (r.y>1452 && abs(r.x)<62 && abs(r.z)<65))) continue
    const p = drawn.vertex(i), m = beard(p)
    if (random() > .16*m*m) continue
    const n = V().fromBufferAttribute(normals,i)
    for (let k = 0; k < 1; k++) {
      const q = p.clone().add(V(random()-.5,random()-.5,random()-.5).multiplyScalar(2.4)).addScaledVector(n,.3)
      const down = V(0,-1,0).addScaledVector(n,n.y).normalize()
      const len = .5+.8*random(), width = .14+.14*random()
      cord([q,q.clone().addScaledVector(down,len*.5).addScaledVector(n,.25),q.clone().addScaledVector(down,len)],
        [width,width*.8,.05],weightsOf(i),random()<.5 ? espresso : stubble,COIL,{n:3,flat:.4,extra:[0,.2]})
    }
  }
}

export const look = {id:'kai', face, hair, skin, shade, portrait, height:1.025, accent:0xff8a1e}

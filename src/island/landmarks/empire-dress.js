// The Empire State Building's walls, close up, in the city's own summit
// palette: limestone piers between every window column with the bright
// metal strips that run beside the windows the whole height of the shaft,
// deco pylons stepping up at the corners of each setback, the stepped
// wings of the floodlit crown, the floodlights on the terraces, and at the
// street the Fifth Avenue entrance (its sunburst, lanterns and flags) and
// the lit shop windows round the base. Drawn with the city's batch in the
// island's frame; everything that stands proud enough to be landed on is
// listed as a collider beside it.
import {edges} from './kit.js'
import {brass,pearl,gold,ink,teal,honey,blue,rose,copper,coping,panel} from '../../world/uptown/summit/trim.js'

const limestone = {color:0xf3d6a8,kind:'stone'}
const limeShade = {color:0xdcb88c,kind:'stone',ao:.9}
const limeLit = {color:0xffdcaa,kind:'stone',glow:-.55}
// The shaft's piers under the crown, floodlit warm, fading down.
const warm = [{color:0xffd6a0,kind:'stone',glow:-1.1},{color:0xf8d4a4,kind:'stone',glow:-.55},{color:0xf3d6a8,kind:'stone',glow:-.22}]
// Gilt that catches the sun by day and burns after dark: the terrace edges.
const giltBright = {color:0xffc65a,kind:'paint',glow:.55}
// A lit floor seen through the shaft's windows after dark.
const floorLit = {color:0xffd9a0,kind:'light',glow:-1.3}
// The crown's fins, floodlit from the terraces after dark: brightest low.
const finLow = {color:0xd8b08a,kind:'stone',glow:-2.1}
const finHigh = {color:0xdcb894,kind:'stone',glow:-1.2}
const chrome = {color:0xd9d4e6,kind:'zinc'}
const nickel = {color:0xfff0d4,kind:'zinc',glow:-1.1}
// Gilt lines down the edges of the upper piers: bright by day, lit by night.
export const giltLine = {color:0xffc65a,kind:'paint',glow:.6}
const bronze = {color:0x6a4a44,kind:'iron'}
const shop = {color:0xc98f5e,kind:'glass',glow:-.9}
const shopCool = {color:0x9fb2d6,kind:'glass',glow:-.8}
const shopDeep = {color:0x3c2e3e,kind:'glass',glow:-.25}
const sign = {color:0x2a2232,kind:'iron'}
const flood = {color:0xfff0d0,kind:'light',glow:-1.6}
const cloth = [{color:0xc83a3a,kind:'cloth'},{color:0xf2ece0,kind:'cloth'},{color:0x2d4f9e,kind:'cloth'}]

// A rib standing out of the wall (local z = 0 outward): its front and two
// sides only, the back and ends being buried in the wall and the ledges.
function rib(b,x,y0,y1,w,d,st,out = 0) {
  const l = x-w/2, r = x+w/2, f = out+d
  b.quad([l,y0,f],[r,y0,f],[r,y1,f],[l,y1,f],st)
  b.quad([r,y0,f],[r,y0,out],[r,y1,out],[r,y1,f],st)
  b.quad([l,y0,out],[l,y0,f],[l,y1,f],[l,y1,out],st)
}

// A block against the wall from z0 out by d, y0 to y1: front, sides, top.
function stud(b,x,y0,y1,w,z0,d,st) {
  rib(b,x,y0,y1,w,d,st,z0)
  const l = x-w/2, r = x+w/2
  b.quad([l,y1,z0+d],[r,y1,z0+d],[r,y1,z0],[l,y1,z0],st)
}

// Window columns on an edge of `len` with the facade's pitch, as the
// island's wall shader counts them.
const columns = (len,pitch) => Math.max(1,Math.round(len/pitch))

// Piers and metal strips up a wall from y0 to y1, on every edge of the
// ring at least `min` long: a limestone pier standing `depth` out of the
// wall at each window gap, as wide as the gap, so the windows and their
// dark spandrels read as recessed strips between them; a bright metal
// strip stands on each front corner of every pier.
export function piers(b,ring,y0,y1,{pitch = 2.9,fill = .57,depth = .75,min = 3,lit = false,fade = 0,edge = null,skip = () => false} = {}) {
  edges(b,ring,(b,len,k) => {
    const n = columns(len,pitch), gap = len/n*(1-fill)
    for (let i = 0; i <= n; i++) {
      const x = -len/2+i*len/n, end = i === 0 || i === n
      if (skip(k,x)) continue
      const w = end ? gap*.6 : gap, c = x
      if (lit) {
        const ym = y0+(y1-y0)*.45
        rib(b,c,y0,ym,w,depth,finLow)
        rib(b,c,ym,y1,w,depth,finHigh)
      } else if (fade) {
        // The top of the shaft lit from the crown's terraces, fading down
        // in three steps to plain stone.
        const f0 = y1-(y1-y0)*fade
        rib(b,c,y0,f0,w,depth,i%2 ? limeShade : limestone)
        for (let k = 0; k < 3; k++) rib(b,c,y1-(y1-f0)*(k+1)/3,y1-(y1-f0)*k/3,w,depth,warm[k])
      } else rib(b,c,y0,y1,w,depth,i%2 ? limeShade : limestone)
      if (!end) for (const s of [-1,1]) rib(b,c+s*(w/2-.06),y0,y1,edge ? .2 : .12,.12,edge ?? (lit ? nickel : chrome),depth)
    }
  },min)
}

// The terrace's moulded edge on every face of a ring, its top flush with
// the terrace at y and standing `out` off the wall: the summit tower's own
// coping profile, with its gilt line that catches the light.
export function moulding(b,ring,y,out = .75) {
  edges(b,ring,(b,len) => {
    b.push(0,y,out)
    coping(b,len/2+out,[[-1.85,0],[-1.51,.18,blue],[-.62,.18,rose],[-.33,.215,gold],[0,0,brass]])
    // A bright gilt band along the lip.
    b.box(0,-.08,.06,len+2*out,.16,.1,giltBright)
    b.pop()
  })
}

// Slabs of collision over each edge of a ring standing `depth` out of it
// from y0 to y1: what the piers make of the wall's face.
export function skin(shapes,ring,y0,y1,depth,min = 3,off = 0) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < min) continue
    const ux = (bx-ax)/len, uz = (bz-az)/len
    let nx = uz, nz = -ux
    // Outward: away from the ring's middle.
    let cx = 0, cz = 0
    for (let i = 0; i < n; i++) { cx += ring[2*i]/n; cz += ring[2*i+1]/n }
    const mx = (ax+bx)/2, mz = (az+bz)/2
    if ((mx-cx)*nx+(mz-cz)*nz < 0) { nx = -nx; nz = -nz }
    // Local x along the edge: the box turned by atan2(-uz, ux).
    shapes.push({x:mx+nx*(off+depth/2),y:(y0+y1)/2,z:mz+nz*(off+depth/2),w:len,h:y1-y0,d:depth,yaw:Math.atan2(-uz,ux),
      tag:'building',grip:true})
  }
}

// Gilt lines up every corner of a ring from y0 to y1 and round its top,
// lit after dark: the crown's outline, as the city lines its own.
export function gilt(b,ring,y0,y1,{r = .09,top = true} = {}) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    const x = ring[2*k], z = ring[2*k+1], q = (k+1)%n
    b.rod([x,y0,z],[x,y1,z],r,gold,4)
    if (top) b.rod([x,y1+.05,z],[ring[2*q],y1+.05,ring[2*q+1]],r*.9,gold,4)
  }
}

// A terrace's edge: a pale coping along the parapet's top (at y+h) and a
// stepped deco pylon in every outer corner rising `rise` above the
// terrace at y, each a collider the size of its lowest step.
export function pylons(b,shapes,ring,y,{rise = 3.6,h = 1.1,lit = false} = {}) {
  const n = ring.length/2, turn = (a,c,d) => (c[0]-a[0])*(d[1]-c[1])-(c[1]-a[1])*(d[0]-c[0])
  const P = k => [ring[2*((k+n)%n)],ring[2*((k+n)%n)+1]]
  for (let k = 0; k < n; k++) {
    const a = P(k), q = P(k+1)
    // The coping, a little proud both sides of the parapet.
    const len = Math.hypot(q[0]-a[0],q[1]-a[1])
    b.push((a[0]+q[0])/2,y+h,(a[1]+q[1])/2,Math.atan2(q[1]-a[1],-(q[0]-a[0]))+Math.PI/2)
    b.box(0,.12,0,len,.24,.5,lit ? limeLit : limestone)
    b.pop()
    const p = P(k-1)
    if (turn(p,a,q) <= 0) continue
    // Inward along the corner's bisector.
    const u1 = [a[0]-p[0],a[1]-p[1]], u2 = [q[0]-a[0],q[1]-a[1]]
    const l1 = Math.hypot(...u1), l2 = Math.hypot(...u2)
    const ix = -u1[0]/l1+u2[0]/l2, iz = -u1[1]/l1+u2[1]/l2, il = Math.hypot(ix,iz)
    const yaw = Math.atan2(-u2[1],u2[0])
    const cx = a[0]+ix/il*1.4, cz = a[1]+iz/il*1.4
    for (let s = 0; s < 3; s++) {
      const side = 1.9-.45*s, top = rise*(1-.27*s)
      b.box(cx,y+top/2,cz,side,top,side,s%2 ? limeShade : (lit ? limeLit : limestone),yaw)
    }
    b.box(cx,y+rise+.15,cz,.5,.3,.5,lit ? honey : brass,yaw)
    shapes.push({x:cx,y:y+rise/2,z:cz,w:1.9,h:rise,d:1.9,yaw,tag:'building',grip:true})
  }
}

// The crown's stepped wings: tall ribs at each corner of a floodlit tier,
// rising above its terrace in three steps, lit from below after dark.
export function wings(b,shapes,ring,y0,y1,{rise = 6,min = 5} = {}) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < min) continue
    const ux = (bx-ax)/len, uz = (bz-az)/len, nx = uz, nz = -ux, yaw = Math.atan2(nx,nz)
    for (const t of [.9,len-.9]) {
      const cx = ax+ux*t, cz = az+uz*t
      b.push(cx,0,cz,yaw)
      for (let s = 0; s < 3; s++) {
        const top = y1+rise*(1-.3*s), d = 1.4-.35*s, w = 1.2-.25*s
        stud(b,0,y0,top,w,-.35,d,s === 1 ? limeShade : limeLit)
      }
      b.box(0,y1+rise+.15,.2,.5,.3,.5,honey)
      b.pop()
      // The part above the terrace is something to land on and swing from.
      shapes.push({x:cx+nx*.35,y:y1+rise/2,z:cz+nz*.35,w:1.2,h:rise,d:1.4,yaw,tag:'building',grip:true})
    }
  }
}

// Floodlights in a row along the foot of each edge of a ring, aimed up
// the wall: lit only after dark (the city's negative glow).
export function floods(b,ring,y,{step = 4.5,min = 6} = {}) {
  edges(b,ring,(b,len) => {
    const n = Math.max(1,Math.floor(len/step))
    for (let i = 0; i < n; i++) {
      const x = -len/2+(i+.5)*len/n
      b.box(x,y+.18,1.2,.6,.36,.45,ink)
      b.box(x,y+.42,1.02,.5,.14,.05,flood)
    }
  },min)
}

// Shop windows round the base, between the piers of the lowest storey:
// lit glass, a bronze frame, a dark sign band and a striped awning over
// some. skip(k, x): leave a stretch bare (edge k, x along it from its middle).
export function shops(b,ring,street,{bay = 6.2,skip = () => false,min = 7} = {}) {
  let count = 0
  edges(b,ring,(b,len,k) => {
    const n = Math.max(1,Math.floor(len/bay))
    for (let i = 0; i < n; i++) {
      const x = -len/2+(i+.5)*len/n, w = len/n-1.1
      if (skip(k,x)) continue
      count++
      const l = x-w/2, r = x+w/2
      // The glass: lit low where the displays stand, darker above, in a
      // bronze frame of three lights.
      const glass = count%5 === 2 ? shopCool : shop
      b.quad([l,street+.5,.12],[r,street+.5,.12],[r,street+2.6,.12],[l,street+2.6,.12],glass)
      b.quad([l,street+2.6,.12],[r,street+2.6,.12],[r,street+4.3,.12],[l,street+4.3,.12],shopDeep)
      for (const t of [1/3,2/3]) panel(b,l+w*t-.05,street+.5,l+w*t+.05,street+4.3,.16,bronze)
      panel(b,l,street+2.55,r,street+2.65,.16,bronze)
      stud(b,x,street+4.3,street+4.8,w,0,.3,bronze)
      b.quad([l,street+4.8,.2],[r,street+4.8,.2],[r,street+5.4,.2],[l,street+5.4,.2],sign)
      stud(b,x,street,street+.5,w,0,.3,limeShade)
      // An awning over every third, sloping out over the sidewalk.
      if (count%3 === 0) b.quad([x-w/2,street+4.4,.3],[x+w/2,street+4.4,.3],[x+w/2,street+3.7,1.7],[x-w/2,street+3.7,1.7],teal)
    }
    for (let i = 0; i <= n; i++) if (!skip(k,-len/2+i*len/n)) stud(b,-len/2+i*len/n,street,street+5.6,.9,0,.45,limestone)
  },min)
}

// The 86th floor's fence: steel bars on the parapet all round the terrace
// at y, curving in at their tops, with a lit band along the coping after
// dark. Thin bars, like the parapet's rail: drawn only.
export function fence(b,ring,y,{h = 2.6,pitch = .55} = {}) {
  const bar = {color:0x8b8a9c,kind:'iron'}, band = {color:0xffe2b0,kind:'light',glow:-1.6}
  edges(b,ring,(b,len) => {
    const n = Math.max(2,Math.round(len/pitch))
    for (let i = 0; i <= n; i++) {
      const x = -len/2+i*len/n
      b.quad([x-.025,y+1.1,-.2],[x+.025,y+1.1,-.2],[x+.025,y+h-.5,-.2],[x-.025,y+h-.5,-.2],bar)
      b.quad([x-.025,y+h-.5,-.2],[x+.025,y+h-.5,-.2],[x+.025,y+h,-.75],[x-.025,y+h,-.75],bar)
    }
    for (const [yy,zz] of [[1.6,-.2],[y+h-.5-y,-.2],[h,-.75]]) b.box(0,y+yy,zz,len,.06,.06,bar)
    b.box(0,y+1.16,.02,len,.1,.06,band)
  },2)
}

// The Fifth Avenue portal, standing out of the base on the lot's front at
// fz (facing +z), centred on x0: two fluted limestone piers and a lintel
// framing a deep reveal; in it the bronze doors lit from the lobby and the
// tall window over them in a stainless grid; a marquee over the doors with
// its lit soffit, the light spilling onto the pavement; the sunburst on
// the lintel, lanterns, flags, and a rope line for the queue.
export function portal(b,shapes,x0,fz,street,top) {
  const W = 17, D = 2.4, open = 9.4, pier = (W-open)/2, lintel = top-4.2
  const glassLit = {color:0xffd8a0,kind:'glass',glow:-1.1}, lobby = {color:0xffc98a,kind:'light',glow:-.9}
  b.push(x0,0,fz)
  for (const s of [-1,1]) {
    const cx = s*(open/2+pier/2)
    b.box(cx,(street+top)/2,D/2,pier,top-street,D,limestone)
    // Flutes up the pier's front and a gilt line at its inner edge.
    for (let k = 0; k < 4; k++) b.box(cx-pier/2+.7+k*(pier-1.4)/3,(street+.6+lintel)/2,D+.1,.34,lintel-street-.6,.2,k%2 ? limeShade : limestone)
    b.box(s*(open/2+.06),(street+lintel)/2,D-.05,.12,lintel-street,.12,gold)
    shapes.push({x:x0+cx,y:(street+top)/2,z:fz+D/2,w:pier,h:top-street,d:D,yaw:0,tag:'building',grip:true})
  }
  b.box(0,(lintel+top)/2,D/2,open,top-lintel,D,limeShade)
  shapes.push({x:x0,y:(lintel+top)/2,z:fz+D/2,w:open,h:top-lintel,d:D,yaw:0,tag:'building',grip:true})
  // The sunburst on the lintel's face.
  const cy = lintel+.4
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI*(.06+.88*i/12), r = i%2 ? 2.3 : 3.2
    b.rod([0,cy,D+.06],[Math.cos(a)*r,cy+Math.sin(a)*r,D+.06],i%2 ? .06 : .1,i%2 ? brass : gold,4)
  }
  b.sphere(0,cy,D+.08,.45,.45,.12,honey,10,4)
  // The reveal: the window and the doors, set back in the wall's face.
  const w0 = street+7.4, w1 = lintel-.6
  panel(b,-open/2,street,open/2,lintel,.02,{color:0x3a2f3c,kind:'stone',ao:.7})
  panel(b,-open/2+.5,w0,open/2-.5,w1,.06,glassLit)
  for (let i = 0; i <= 6; i++) b.box(-open/2+.5+i*(open-1)/6,(w0+w1)/2,.14,.16,w1-w0,.14,i%3 ? chrome : brass)
  for (let j = 0; j <= 6; j++) b.box(0,w0+j*(w1-w0)/6,.14,open-1,.12,.12,chrome)
  for (let i = 0; i < 3; i++) {
    const x = -3+i*3
    panel(b,x-1.3,street,x+1.3,street+4.6,.05,bronze)
    panel(b,x-1.1,street+.2,x-.06,street+4.2,.09,glassLit)
    panel(b,x+.06,street+.2,x+1.1,street+4.2,.09,glassLit)
    panel(b,x-1.3,street+4.6,x+1.3,street+5.4,.07,gold)
  }
  // The marquee: a bronze canopy over the doors, its soffit lit, a gilt
  // edge; something to land on.
  const my = street+6, mD = 3.6, mw = open+1.6
  b.box(0,my+.35,D+mD/2,mw,.7,mD,bronze)
  b.box(0,my+.75,D+mD-.1,mw+.1,.12,.2,gold)
  b.box(0,my-.03,D+mD/2,mw-.4,.06,mD-.4,lobby)
  for (const s of [-1,1]) b.rod([s*(mw/2-.4),my+.7,D+mD-.2],[s*(mw/2-.4),lintel-1,D+.05],.06,brass,4)
  shapes.push({x:x0,y:my+.35,z:fz+D+mD/2,w:mw,h:.7,d:mD,yaw:0,tag:'building',grip:true})
  // The lobby's light on the pavement under the marquee and beyond.
  b.quad([-mw/2,street+.03,D],[mw/2,street+.03,D],[mw/2+2,street+.03,D+mD+4],[-mw/2-2,street+.03,D+mD+4],{color:0xffb070,kind:'light',glow:-.35})
  // Bronze lanterns on the piers.
  for (const s of [-1,1]) {
    const x = s*(open/2+pier/2)
    b.box(x,street+4.2,D+.15,.3,.6,.3,bronze)
    b.rod([x,street+4.5,D+.45],[x,street+5.7,D+.45],.3,{color:0xffcf8a,kind:'ceramic',glow:-1.4},6,.22)
    b.rod([x,street+5.7,D+.45],[x,street+6,D+.45],.36,bronze,6,.05)
  }
  // Brass posts and a red rope for the line to the observatory.
  for (let k = 0; k < 6; k++) {
    const z = D+mD+.6+k*1.6
    for (const x of [-5.6,-4.2]) {
      b.rod([x,street,z],[x,street+.95,z],.04,brass,5)
      b.sphere(x,street+.98,z,.07,.07,.07,brass,5,3)
    }
    if (k) for (const x of [-5.6,-4.2]) b.line([[x,street+.85,z-1.6],[x,street+.62,z-.8],[x,street+.85,z]],.025,{color:0x9a2230,kind:'cloth'},4)
  }
  // Three flagpoles leaning out over the avenue from the lintel.
  for (const [i,x] of [-3.2,0,3.2].entries()) {
    const foot = [x,top-1,D], tip = [x,top+2,D+4.3]
    b.rod(foot,tip,.07,brass,5)
    b.sphere(tip[0],tip[1]+.1,tip[2],.14,.14,.14,gold,6,3)
    const st = cloth[i], dir = [0,3/5.24,4.3/5.24], down = 1.25
    const p1 = tip.map((v,k) => v-dir[k]*.15), p2 = tip.map((v,k) => v-dir[k]*2)
    const p3 = [p2[0],p2[1]-down,p2[2]], p4 = [p1[0],p1[1]-down,p1[2]]
    b.quad(p1,p2,p3,p4,st)
    b.quad(p4,p3,p2,p1,st)
  }
  b.pop()
}

// Lit floors through the shaft after dark: a warm band along every face
// of a ring at each height in ys, just in front of the wall, behind the piers.
export function floors(b,ring,ys,{min = 3} = {}) {
  edges(b,ring,(b,len) => {
    for (const y of ys) b.quad([-len/2,y,.06],[len/2,y,.06],[len/2,y+1.1,.06],[-len/2,y+1.1,.06],floorLit)
  },min)
}

// The base's shopfronts set deep: a stone surround standing out round each
// bay so the glass sits back in a reveal, a moulded belt over the shops and
// the base's cornice under the setback.
export function reveals(b,shapes,ring,street,top,{bay = 6.2,skip = () => false,min = 7,out = 1.2} = {}) {
  // Colliders in the edge's frame: local (x, y, z) to the world.
  const n0 = ring.length/2
  let cx = 0, cz = 0
  for (let i = 0; i < n0; i++) { cx += ring[2*i]/n0; cz += ring[2*i+1]/n0 }
  const frames = []
  for (let k = 0; k < n0; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n0)], bz = ring[2*((k+1)%n0)+1]
    const len = Math.hypot(bx-ax,bz-az)
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    const mx = (ax+bx)/2, mz = (az+bz)/2
    if ((mx-cx)*nx+(mz-cz)*nz < 0) { nx = -nx; nz = -nz }
    const yaw = Math.atan2(nx,nz), c = Math.cos(yaw), s = Math.sin(yaw)
    frames[k] = (x,y,z,w,h,d) => shapes.push({x:mx+x*c+z*s,y,z:mz-x*s+z*c,w,h,d,yaw,tag:'building',grip:true})
  }
  edges(b,ring,(b,len,k) => {
    const put = frames[k]
    const n = Math.max(1,Math.floor(len/bay)), skipped = []
    for (let i = 0; i < n; i++) {
      const x = -len/2+(i+.5)*len/n, w = len/n-1.1
      if (skip(k,x)) { skipped.push([x-len/n/2,x+len/n/2]); continue }
      // Jambs and head, their inner faces the reveal.
      for (const s of [-1,1]) {
        b.box(x+s*(w/2+.3),street+3,out/2,.6,6,out,limestone)
        put(x+s*(w/2+.3),street+3,out/2,.6,6,out)
      }
      b.box(x,street+5.9,out/2,w+1.2,1.2,out,limestone)
      put(x,street+5.9,out/2,w+1.2,1.2,out)
      b.box(x,street+6.55,out/2+.08,w+1.4,.18,out+.16,limeShade)
    }
    // Belt courses: over the shops, in runs that stop at the skipped
    // bays (an entrance, the lobby's glazed front), and at the top of
    // the base, whole.
    const belt = (y,h,runs) => {
      for (const [a,c] of runs) {
        if (c-a < .3) continue
        b.box((a+c)/2,y,.35,c-a,h,.7,limeShade)
        put((a+c)/2,y,.35,c-a,h,.7)
        b.box((a+c)/2,y+h/2+.06,.42,c-a,.12,.84,limestone)
      }
    }
    const runs = []
    let from = -len/2
    for (const [a,c] of skipped) { runs.push([from,a]); from = Math.max(from,c) }
    runs.push([from,len/2])
    belt(street+6.8,.5,runs)
    belt(top-1.6,.9,[[-len/2,len/2]])
  },min)
}

// People at the observatory's rail, looking out: coat, legs and head,
// standing just inside the parapet (local +z out, the rail at z 0).
export function visitors(b,spots) {
  const coats = [0x2d4f9e,0xc83a3a,0x3f6e66,0xe0a23a,0x4a3550,0xf2ece0,0x7a3cff]
  for (const [k,[x,z,yaw]] of spots.entries()) {
    b.push(x,0,z,yaw)
    const coat = {color:coats[k%coats.length],kind:'cloth'}, dark = {color:0x231c2c,kind:'cloth'}
    b.rod([-.09,0,0],[-.09,.86,0],.08,dark,5)
    b.rod([.09,0,0],[.09,.86,0],.08,dark,5)
    b.rod([0,.82,0],[0,1.48,0],.22,coat,8,.17)
    b.rod([-.24,1.4,0],[-.26,1.0,.12],.06,coat,4)
    b.rod([.24,1.4,0],[.3,1.42,.3],.06,coat,4)
    b.sphere(0,1.64,.02,.12,.13,.12,{color:k%3 ? 0xc68a64 : 0x7a4a36,kind:'cloth'},8,6)
    b.pop()
  }
}

// Times Square: the bowtie where Broadway crosses Seventh Avenue, the
// brightest place in the city. Every wall facing the square, and the
// returns of its corner buildings down the cross streets, is stacked with
// screens from the awnings to the roof of a low building and to some 80 to
// 100 metres up a tall one, on dark frames with lit edges, a news band
// running across the widest; low roofs carry boards on legs. The screens
// play the city's own sign art and lettering (times-screens.js): most
// slide from picture to picture, some hold one, some ripple in colour
// under flashing words, the news bands scroll. At the south point the
// narrow tower stands solid with screens, wider than its north face, with
// the news band round it, a lit roof edge, its mast and sparkling ball; in
// the north triangle the red stair rises onto the ticket booth. At night
// the square throws its colours into the air and onto whoever swings
// through it (lights()).
//
// The faces the screens hang on are the data's own walls, listed below as
// [ax, az, bx, bz, height]; only the narrow tower is drawn in their place.
import {Batch} from '../../world/batch.js'
import {above,inside,ccw,grow,Layer,STREET,WATER,paint,facade,prism,walls,lid,cornice,block,footprint,finish,done} from './kit.js'
import {cellUV,cells,cycle,still,ticker,flood,neon,TICKER,tracker} from './times-screens.js'
import {screenLook,street} from './times-content.js'

// The screens' ids, aspects and places within them, for their content.
let track = tracker()

// Walls fronting Seventh Avenue and Broadway between 42nd and 47th.
const FACES = [
  [1020.2,-483.2,1026,-486.4,17],[1026.2,-486.4,1032.2,-484.4,17],[1060.9,-551,1046.8,-547.5,14],
  [1032.2,-485.1,1040,-485.1,57],[1040,-485.1,1050.9,-485.1,57],[916.4,-515.2,866.9,-514.9,214],
  [994.6,-485,1001.2,-485.1,16],[1000,-534.7,992.2,-532.8,176],[954.6,-526.5,942.5,-523.7,176],
  [781,-453.5,799.3,-453.6,126],[799.3,-460.4,835.1,-466.3,126],[835.1,-466.3,841.9,-467.5,126],
  [1067.5,-552.6,1060.9,-551,15],[711.9,-437.6,721.2,-440.3,225],[721.2,-440.3,751,-448.7,225],
  [940,-484.3,994.6,-485,175],[1050.9,-484.5,1070.5,-484.5,146],[1033.9,-544.3,1019.6,-540.8,20],
  [1080.3,-555.8,1067.5,-552.6,161],[861.1,-464.7,870.9,-472.7,19],[870.9,-472.7,906.6,-478.5,19],
  [906.6,-478.5,918.9,-480.5,19],[842.8,-515.3,814.8,-515.3,128],[814.8,-515.3,782,-515.3,128],
  [759.7,-514.9,745.3,-515,149],[745.3,-518.1,722,-518.2,149],[1041.2,-546.1,1033.9,-544.3,19]
]
// More of the square's walls, each with its outward normal: two short
// faces by the corners of the south block, and the returns of the corner
// buildings down the cross streets, where the screens wrap round.
const MORE = [
  [706.1,-434.3,711.9,-437.6,225,-.49,-.87],[868.8,-521.8,861.1,-522.8,214,0,1],[922.1,-523.1,913.9,-522.1,214,0,1],
  [781,-453.6,781,-439.6,126,-1,0],[842.5,-467.6,842.5,-453.6,126,1,0],[861.1,-464.8,861.1,-450.8,19,-1,0],
  [940.1,-484.3,940.1,-470.3,175,-1,0],[1002.1,-485.1,1002.1,-471.1,16,1,0],[1020.3,-483.2,1020.3,-469.2,17,-1,0],
  [781.6,-515.3,781.6,-529.3,128,-1,0],[842.8,-515.3,842.8,-529.3,128,1,0],[861.1,-522.8,861.1,-536.8,214,-1,0],
  [922.1,-523.1,922.1,-537.1,214,1,0],[942.6,-523.7,942.6,-532.4,176,-1,0],[1000,-534.7,1000,-548.7,176,1,0],
  [1019.6,-540.8,1019.6,-554.8,20,-1,0],[1080.3,-555.8,1080.3,-569.8,161,1,0]
]

// The first block up Seventh Avenue past 47th Street: blades only, so the
// canyon tapers off instead of stopping.
const TAPER = [[1097.9,-485.6,1127.4,-485.6,38,0,-1],[1129.9,-483.2,1144.8,-484.1,117,0,-1],
  [1099.5,-516.6,1119.5,-516.5,78,0,1],[1119.5,-515.1,1160.1,-515,78,0,1]]

// Each wall the screens hang on, with its outward normal, into the square.
function walls_() {
  const out = []
  for (const [ax,az,bx,bz,h] of FACES) {
    const len = Math.hypot(bx-ax,bz-az), mx = (ax+bx)/2, mz = (az+bz)/2
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    const side = Math.abs(mz+500) < 30 && Math.abs(mx-890) < 200 ? Math.sign(-500-mz) : 0
    if (side && Math.sign(nz) !== side && Math.abs(nz) > .5) { nx = -nx; nz = -nz }
    out.push([ax,az,bx,bz,h,nx,nz])
  }
  return [...out,...MORE]
}
const WALLS = walls_()

// The narrow tower at the south point, from the data.
const TOWER = ccw([744,-477.9,701.2,-466.8,701.4,-485.8,719.1,-485.7,719,-484.9,734.4,-484.7,744,-484.6,744,-480.9])
// Where it stands, for its heights.
const PLACE = [890,-495]
const TOP = 102.7
// The crown's tiers over the roof, [height, set back]; the mast and the
// ball's radius over them.
const CROWN = [[16,0],[12,3],[10,6]], MAST = 8, BALL = 15

// Made-up words and plain ones; no names.
const WORDS = ['KIVVO','PLIMMO','WUXEL','QUOMB','FRUNDA','JIXIT','GLORP','ZEBBLE','BLINT','OPPLE','SHOW','LIVE',
  'OPEN','NOW','WOW','FUN','NEWS','HOT','TONIGHT','ZAP','DANCE','YES','BIG','SNAZZO','MOXU','TWEEB']
// A blocky letter: five rows of five.
const FONT = Object.fromEntries(Object.entries({
  A:'.###. #...# ##### #...# #...#',B:'####. #...# ####. #...# ####.',C:'.#### #.... #.... #.... .####',D:'####. #...# #...# #...# ####.',
  E:'##### #.... ####. #.... #####',F:'##### #.... ####. #.... #....',G:'.#### #.... #..## #...# .###.',H:'#...# #...# ##### #...# #...#',
  I:'##### ..#.. ..#.. ..#.. #####',J:'..### ...#. ...#. #..#. .##..',K:'#...# #..#. ###.. #..#. #...#',L:'#.... #.... #.... #.... #####',
  M:'#...# ##.## #.#.# #...# #...#',N:'#...# ##..# #.#.# #..## #...#',O:'.###. #...# #...# #...# .###.',P:'####. #...# ####. #.... #....',
  Q:'.###. #...# #.#.# #..#. .##.#',R:'####. #...# ####. #..#. #...#',S:'.#### #.... .###. ....# ####.',T:'##### ..#.. ..#.. ..#.. ..#..',
  U:'#...# #...# #...# #...# .###.',V:'#...# #...# #...# .#.#. ..#..',W:'#...# #...# #.#.# ##.## #...#',X:'#...# .#.#. ..#.. .#.#. #...#',
  Y:'#...# .#.#. ..#.. ..#.. ..#..',Z:'##### ...#. ..#.. .#... #####'
}).map(([k,v]) => [k,v.replaceAll(' ','')]))

// Sign colours: saturated grounds and the letters' contrasting light.
const GROUNDS = [0xff2d6f,0x1fb6ff,0xffd23a,0x7a3cff,0x18d68c,0xff7a1a,0x101426,0xf0f4ff,0xd61f3a,0x00c2b8,0x2848ff,0xff4fd8]
const lit = (color,glow = 1.25) => ({color,kind:'light',glow})
const frame = {color:0x22202e,kind:'iron',ao:.8}
const frameEdge = {color:0x4a4860,kind:'zinc'}

// Repeatable random numbers.
function rng(seed) {
  let s = seed >>> 0
  return () => (s = (s*1664525+1013904223) >>> 0)/4294967296
}

// One word in pixel letters on the plane z = 0, centred at (cx, cy), each
// pixel `px` metres; runs of lit pixels in a row are one quad.
function word(b,text,cx,cy,px,style) {
  const w = text.length*6-1
  const x0 = cx-w*px/2, y0 = cy+2.5*px
  for (const [k,ch] of [...text].entries()) {
    const g = FONT[ch]
    if (!g) continue
    for (let r = 0; r < 5; r++) {
      let c = 0
      while (c < 5) {
        if (g[r*5+c] !== '#') { c++; continue }
        let e = c
        while (e < 5 && g[r*5+e] === '#') e++
        const xa = x0+(k*6+c)*px, xb = x0+(k*6+e)*px, ya = y0-(r+1)*px, yb = y0-r*px
        b.quad([xa,ya,0],[xb,ya,0],[xb,yb,0],[xa,yb,0],style)
        c = e
      }
    }
  }
}

// One screen w by h with its lower left corner at (x, y) on the plane z = 0,
// on the sheet's band: most cycle, some hold one picture, a few are a
// rippling field of colour with a word in lamps flashing over it.
function screen(S,b,x,y,w,h,band,r,{dz = 0,tilt = 0,rim = false,solid} = {}) {
  // Its corners: standing dz out from the frame, the top leaning out by tilt.
  const t = dz+tilt*h
  const q = (style,uv) => {
    track.mark(S)
    S.quad([x,y,dz],[x+w,y,dz],[x+w,y+h,t],[x,y+h,t],style,uv)
    track.done(S,w,h)
  }
  const m = r(), phase = .01+r()*.98
  if (m < .64) q(cycle(phase),cellUV(band,Math.floor(r()*cells(band))))
  // Big boards always carry pictures; only small ones are fields of colour.
  else if (m < .88 || tilt || w*h > 36) q(still(phase),cellUV(band,Math.floor(r()*cells(band))))
  else {
    const ground = GROUNDS[Math.floor(r()*GROUNDS.length)]
    q(flood(ground,phase))
    const text = WORDS[Math.floor(r()*WORDS.length)]
    const px = Math.min(h*.5/5,(w*.86)/(text.length*6-1))
    S.push(0,0,dz+.04)
    word(S,text,x+w/2,y+h/2,px,neon(ground === 0xf0f4ff || ground === 0xffd23a ? 0x101426 : 0xffffff,phase))
    S.pop()
  }
  // A cabinet behind a screen that stands out, or a wedge under one that
  // leans; a lit rim round it.
  if (dz > .1 || tilt) {
    // Collision to the face: a leaning board in four slices, each out to
    // its own part of the face.
    if (tilt) for (let k = 0; k < 4; k++) solid?.(x,w,y+h*k/4,h/4,dz+tilt*h*(k+.5)/4)
    else solid?.(x,w,y,h,dz)
    const back = -.9, front = Math.min(dz,t)-.04
    b.box(x+w/2,y+h/2,(back+front)/2,w+.3,h+.3,front-back,frame)
    if (tilt) {
      for (const sx of [x-.15,x+w+.15]) b.quad([sx,y,dz],[sx,y+h,t],[sx,y+h,back],[sx,y,back],frame)
      b.quad([x-.15,y+h+.15,t],[x+w+.15,y+h+.15,t],[x+w+.15,y+h+.15,back],[x-.15,y+h+.15,back],frame)
    }
  }
  if (rim) {
    const c = neon(GROUNDS[Math.floor(r()*GROUNDS.length)],r()), e = .22, z0 = dz+.03, z1 = t+.03
    S.quad([x-e,y-e,z0],[x+w+e,y-e,z0],[x+w+e,y,z0],[x-e,y,z0],c)
    S.quad([x-e,y+h,z1],[x+w+e,y+h,z1],[x+w+e,y+h+e,z1],[x-e,y+h+e,z1],c)
    S.quad([x-e,y,z0],[x,y,z0],[x,y+h,z1],[x-e,y+h,z1],c)
    S.quad([x+w,y,z0],[x+w+e,y,z0],[x+w+e,y+h,z1],[x+w,y+h,z1],c)
  }
}

// A blade standing out square from the wall at x, P metres, h tall from
// y: a screen on each side, a lit front edge.
function blade(S,b,x,y,h,P,r,shapes,world) {
  const band = P*2 <= h*1.2 ? 'tall' : 'square', phase = r()
  const cellA = Math.floor(r()*cells(band)), cellB = Math.floor(r()*cells(band))
  track.mark(S)
  S.quad([x+.18,y,P],[x+.18,y,0],[x+.18,y+h,0],[x+.18,y+h,P],cycle(phase),cellUV(band,cellA))
  track.done(S,P,h)
  track.mark(S)
  S.quad([x-.18,y,0],[x-.18,y,P],[x-.18,y+h,P],[x-.18,y+h,0],cycle((phase+.37)%1),cellUV(band,cellB))
  track.done(S,P,h)
  b.box(x,y+h/2,(P-.9)/2,.32,h+.4,P+.9,frame)
  S.rod([x,y-.2,P+.12],[x,y+h+.2,P+.12],.13,neon(GROUNDS[Math.floor(r()*GROUNDS.length)],r()),4)
  shapes.push(world(x,(P-.9)/2,y+h/2,.45,h+.4,P+.9))
}

// A screen's band for the room it has: boards, squares or posters.
function shape(w,room,r) {
  const pick = r()
  if (w < 10 && pick < .3 && w*2 <= room) return ['tall',w*2]
  if (pick < .62 && w <= room) return ['square',w]
  if (w*3/8 <= room) return ['wide',w*3/8]
  return room >= 2.5 ? [room/w < .55 ? 'wide' : 'square',room] : null
}

// The screens over a face of length len (local x from -len/2 to len/2),
// stacked from the awning at 5 m to `top` metres above the street, in
// columns on dark frames with a lit edge along their tops; a news band
// across the face at 12 m when there is room for one.
function face(S,b,len,top,r,shapes,world,{band = len > 18 && top > 18,from = r(),hero = false} = {}) {
  // The crossing's walls give their ticker's height to big pictures.
  if (hero) band = false
  // A spectacular across the whole face, standing proud, on a wide one.
  let spec = null
  if (len > 26 && top > 36 && r() < (hero ? 0 : .7)) {
    const w = len-1.2, h = Math.min(15,w*3/8), y0 = 16+r()*Math.max(0,Math.min(14,top-h-24))
    spec = [y0-.45,y0+h+.45]
    screen(S,b,-w/2,STREET+y0,w,h,'wide',r,{dz:1.5,rim:true})
    shapes.push(world(0,.3,STREET+y0+h/2,w+.3,h+.3,2.4))
  }
  // Tall verticals standing proud at the corners.
  for (const end of [-1,1]) {
    if (top < 30 || len < 12 || r() < (hero ? 1 : .4)) continue
    const w = 3+r()*1.2, h = Math.min(top-9,26+r()*22), x0 = end < 0 ? -len/2+.3 : len/2-.3-w
    screen(S,b,x0,STREET+8,w,h,'tall',r,{dz:2.4,rim:true})
    shapes.push(world(x0+w/2,.75,STREET+8+h/2,w+.3,h+.3,3.3))
  }
  // A screen standing out collides out to its face.
  const solid = (x0,w,y,h,front) => shapes.push(world(x0+w/2,(front-.9)/2,y+h/2,w,h,front+.9))
  let x = -len/2+.3
  while (x < len/2-2) {
    const w = Math.min(len/2-.3-x,hero ? 12+r()*9 : 7+r()*13)
    if (w < 2.5) break
    let y = 5.2
    while (y < top-2.5) {
      if (band && y < 14.6 && y+2.5 > 12.2) { y = 14.6; continue }
      if (spec && y < spec[1] && y+2.5 > spec[0]) { y = spec[1]; continue }
      const room = Math.min(band && y < 12.2 ? 12.2 : top,spec && y < spec[0] ? spec[0] : Infinity)-y
      // On the crossing's walls the low boards are the biggest pictures: square.
      const s = shape(w,room,hero && y < 40 ? () => .4+r()*.2 : hero ? () => .35+r()*.65 : r)
      if (!s) {
        if (band && y < 12.2) { y = 14.6; continue }
        if (spec && y < spec[0]) { y = spec[1]; continue }
        break
      }
      // Layered: some screens stand out on cabinets, the last of a column
      // may lean out over the street.
      const last = y+s[1]+.45 >= top-2.5
      // Near the square's crossing (hero) the low boards are big, flat-on
      // pictures; the cabinets and leaning boards keep to the heights.
      const flat = hero && y < 40
      const dz = !flat && r() < .4 ? .5+r()*1.9 : 0, tilt = last && y > (hero ? 60 : 45) && r() < .6 ? .14+r()*.1 : 0
      screen(S,b,x,STREET+y,w,s[1],s[0],r,{dz,tilt,rim:dz > 0 || tilt > 0 || r() < .25,solid})
      y += s[1]+.45
    }
    y = Math.min(y,top)
    b.box(x+w/2,STREET+(y+4.8)/2,-.45,w+.5,y-4.4,.8,frame)
    S.quad([x-.25,STREET+y+.12,.02],[x+w+.25,STREET+y+.12,.02],[x+w+.25,STREET+y+.42,.02],[x-.25,STREET+y+.42,.02],
      neon(GROUNDS[Math.floor(r()*GROUNDS.length)],r()))
    shapes.push(world(x+w/2,-.4,STREET+(y+4.8)/2,w,y-4.8,1.2))
    x += w
    // Between columns, now and then a blade standing out over the pavement.
    if (top > 24 && x < len/2-6 && r() < (hero ? 0 : .4)) {
      const by = 7+r()*10, bh = Math.min(top-by-2,9+r()*12)
      if (bh > 6) blade(S,b,x+.7,STREET+by,bh,3+r()*2.5,r,shapes,world)
      x += 1.4
    } else x += .55
  }
  if (band) {
    b.box(0,STREET+13.4,-.2,len+.4,2.6,.5,frame)
    track.mark(S)
    S.quad([-len/2,STREET+12.4,.08],[len/2,STREET+12.4,.08],[len/2,STREET+14.4,.08],[-len/2,STREET+14.4,.08],
      ticker(r()),cellUV('ticker',Math.floor(r()*2),{len,from}))
    track.done(S,len,2)
  }
}

// A board on a low roof, on legs, lit along its top.
function roofBoard(S,b,len,h,r,shapes,world) {
  const w = Math.min(len-2,22), bh = w*3/8, y = STREET+h+1.6
  track.mark(S)
  S.quad([-w/2,y,.05],[w/2,y,.05],[w/2,y+bh,.05],[-w/2,y+bh,.05],(r() < .7 ? cycle : still)(r()),cellUV('wide',Math.floor(r()*8)))
  track.done(S,w,bh)
  b.box(0,y+bh/2,-.4,w+.6,bh+.6,.8,frame)
  for (const u of [-w/3,0,w/3]) b.box(u,y-.8,-1.2,.4,1.8+.2,.4,frameEdge)
  S.quad([-w/2-.3,y+bh+.3,.02],[w/2+.3,y+bh+.3,.02],[w/2+.3,y+bh+.6,.02],[-w/2-.3,y+bh+.6,.02],neon(0xfff0c8,r()))
  shapes.push(world(0,-.4,y+bh/2,w,bh+.6,1.2))
}

// A wall's frame for colliders: u along it, zc out from the screens' plane
// (0.9 m off the wall), y the centre; w, h, d the box.
const frameOf = (mx,mz,nx,nz) => {
  const yaw = Math.atan2(nx,nz), c = Math.cos(yaw), s = Math.sin(yaw)
  return (u,zc,y,w,h,d) => ({x:mx+nx*(.9+zc)+u*c,y,z:mz+nz*(.9+zc)-u*s,w,h,d,yaw,tag:'building',grip:true})
}

export function build() {
  const W = new Layer(true), T = new Layer(), F = new Layer(), b = new Batch(), S = new Batch()
  track = tracker()
  const shapes = []
  const r = rng(4242)
  // Heights inside the tower, to the top of its mast.
  const at = inside(TOP+26,...PLACE)
  for (const [ax,az,bx,bz,h,nx,nz] of WALLS) {
    // Heights inside the building this face is on.
    const wall = inside(h,(ax+bx)/2,(az+bz)/2)
    const len = Math.hypot(bx-ax,bz-az), mx = (ax+bx)/2, mz = (az+bz)/2
    // Screens to the roof of a low building, to some 80 to 100 metres up a
    // tall one: a canyon of light at the height the swing passes.
    const built = wall(h)-STREET
    const yaw = Math.atan2(nx,nz), top = Math.min(built-1.5,80+r()*22)
    const world = frameOf(mx,mz,nx,nz)
    b.push(mx+nx*.9,0,mz+nz*.9,yaw)
    S.push(mx+nx*.9,0,mz+nz*.9,yaw)
    // The walls nearest the crossing's pavement, where the square is seen
    // from below.
    const hero = Math.hypot(mx-915,mz+500) < 75
    face(S,b,len,top,r,shapes,world,{hero})
    if (built < 34 && len > 10) roofBoard(S,b,len,built,r,shapes,world)
    // High on a tall tower: a big board above the screens and the roof's
    // edge lit, so the canyon rises past the swing.
    if (built > 120 && len > 16 && r() < .75) {
      const w = Math.min(len-3,34), h = Math.min(13,w*3/8), y0 = top+8+r()*30
      screen(S,b,-w/2,STREET+y0,w,h,'wide',r,{dz:1.2,rim:true})
      shapes.push(world(0,.15,STREET+y0+h/2,w+.3,h+.3,2.2))
      S.quad([-len/2,STREET+built-1.2,.1],[len/2,STREET+built-1.2,.1],[len/2,STREET+built-.6,.1],[-len/2,STREET+built-.6,.1],
        neon(GROUNDS[Math.floor(r()*GROUNDS.length)],r()))
    }
    S.pop()
    b.pop()
    // Far: the lit face.
    const ox = nx*1.2, oz = nz*1.2
    F.quad([ax+ox,wall(4),az+oz],[bx+ox,wall(4),bz+oz],[bx+ox,wall(top),bz+oz],[ax+ox,wall(top),az+oz],[nx,0,nz],
      paint(GROUNDS[Math.floor(r()*6)],'light',2))
  }

  for (const [ax,az,bx,bz,h,nx,nz] of TAPER) {
    const len = Math.hypot(bx-ax,bz-az), mx = (ax+bx)/2, mz = (az+bz)/2
    const built = inside(h,mx,mz)(h)-STREET, world = frameOf(mx,mz,nx,nz)
    b.push(mx+nx*.9,0,mz+nz*.9,Math.atan2(nx,nz))
    S.push(mx+nx*.9,0,mz+nz*.9,Math.atan2(nx,nz))
    for (let u = -len/2+3; u < len/2-2; u += 8+r()*5) {
      const by = 6+r()*4, bh = Math.min(built-by-3,10+r()*9)
      if (bh > 6) blade(S,b,u,STREET+by,bh,3+r()*1.5,r,shapes,world)
    }
    S.pop()
    b.pop()
  }

  // Curved screens round the corners where a wall turns down a cross
  // street, standing out from both.
  for (const [cx,cz,,,h,n2x,n2z] of MORE.slice(3)) {
    const face1 = WALLS.find(w => w !== undefined && !MORE.includes(w) &&
      (Math.hypot(w[0]-cx,w[1]-cz) < .5 || Math.hypot(w[2]-cx,w[3]-cz) < .5))
    if (!face1 || r() < .25) continue
    const [,,,,,n1x,n1z] = face1, built = inside(h,cx,cz)(h)-STREET
    const a1 = Math.atan2(n1z,n1x), a2 = Math.atan2(n2z,n2x)
    let da = a2-a1
    while (da > Math.PI) da -= 2*Math.PI
    while (da < -Math.PI) da += 2*Math.PI
    const R = 3.2, n = 6, y0 = STREET+7, y1 = STREET+Math.min(built-2,22+r()*26)
    const phase = r(), band = 'wide', cell = Math.floor(r()*cells(band)), [[u0,v0],[u1],,[,v1]] = cellUV(band,cell)
    const P = k => { const a = a1+da*k/n; return [cx+R*Math.cos(a),cz+R*Math.sin(a)] }
    const outward = da > 0
    for (let k = 0; k < n; k++) {
      let [p,q] = [P(k),P(k+1)], [ua,ub] = [u0+(u1-u0)*k/n,u0+(u1-u0)*(k+1)/n]
      if (!outward) { [p,q] = [q,p]; [ua,ub] = [u1-(u1-u0)*k/n,u1-(u1-u0)*(k+1)/n].reverse() ; [ua,ub] = [ub,ua] }
      track.mark(S)
      S.quad([p[0],y0,p[1]],[q[0],y0,q[1]],[q[0],y1,q[1]],[p[0],y1,p[1]],cycle(phase),[[ua,v0],[ub,v0],[ub,v1],[ua,v1]])
      track.done(S,R*Math.abs(da)/n,y1-y0,{part:[k,n]})
    }
    for (const y of [y0-.3,y1+.3]) for (let k = 0; k < n; k++)
      S.rod([...P(k).slice(0,1),y,P(k)[1]],[P(k+1)[0],y,P(k+1)[1]],.12,neon(0xfff0c8,r()),4)
    // Collision along the curve itself, a thin box a segment.
    for (let k = 0; k < n; k++) {
      const [p,q] = [P(k),P(k+1)], len = Math.hypot(q[0]-p[0],q[1]-p[1])
      shapes.push({x:(p[0]+q[0])/2,y:(y0+y1)/2,z:(p[1]+q[1])/2,w:len+.1,h:y1-y0,d:.4,yaw:Math.atan2(-(q[1]-p[1]),q[0]-p[0]),tag:'building',grip:true})
    }
  }

  // The narrow tower: dark walls, screens on every face to near its top
  // and wider than the north face, the news band round it, a parapet, the
  // mast and the ball.
  const looks = facade('office',{pitch:2.2,floor:4,seed:1904,family:[9,3]})
  prism(W,TOWER,STREET-.4,at(TOP),{color:[.32,.3,.36],kind:'stone'},{face:looks})
  lid(T,[TOWER],at(TOP),paint(0x4a4452,'tar'))
  cornice(T,TOWER,at(TOP),paint(0x5a5466,'stone'),{out:.4,h:.8})
  footprint(shapes,[TOWER],WATER,at(TOP))
  const tr = rng(1907)
  const tf = [[744,-484.6,744,-477.9],[744,-477.9,701.2,-466.8],[701.4,-485.8,744,-484.6]]
  let along = .3
  for (const [k,[ax,az,bx,bz]] of tf.entries()) {
    let len = Math.hypot(bx-ax,bz-az), mx = (ax+bx)/2, mz = (az+bz)/2
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    if ((mx-722)*nx+(mz-476)*nz < 0) { nx = -nx; nz = -nz }
    const yaw = Math.atan2(nx,nz)
    // The north face's screens reach out past its corners.
    const wide = k === 0 ? len+13 : len
    b.push(mx+nx*.9,0,mz+nz*.9,yaw)
    S.push(mx+nx*.9,0,mz+nz*.9,yaw)
    face(S,b,wide,at(TOP)-STREET-4,tr,shapes,frameOf(mx,mz,nx,nz),{band:true,from:along})
    // Lit ledges stepping up the tower's whole height.
    for (let y = 30; y < at(TOP)-STREET-8; y += 24)
      S.quad([-wide/2-.4,STREET+y,1.2],[wide/2+.4,STREET+y,1.2],[wide/2+.4,STREET+y+.5,1.2],[-wide/2-.4,STREET+y+.5,1.2],neon(0xfff0c8,y/150))
    b.pop()
    S.pop()
    along += wide/TICKER
    F.quad([ax+nx,at(6),az+nz],[bx+nx,at(6),bz+nz],[bx+nx,at(TOP)-4,bz+nz],[ax+nx,at(TOP)-4,az+nz],[nx,0,nz],
      paint(0xff4fd8,'light',2.2))
  }
  prism(F,TOWER,STREET,at(TOP),{color:[.3,.28,.34],kind:'stone'},{cap:false})
  // The crown: three tiers of screens stacking up from the roof, each set
  // back from the one below and leaning out over the square, lit along
  // their rims, a lit ledge under each; the north face's reach out wide.
  let base = at(TOP)-2
  for (const [t,[H,inset]] of CROWN.entries()) {
    const ring = grow(TOWER,-inset)
    // Each tier above the first a solid block behind its screens, from
    // the roof to its top.
    if (t) {
      prism(T,ring,at(TOP),base+H,paint(0x2a2433,'stone'))
      lid(T,[ring],base+H,paint(0x2a2433,'tar'))
      footprint(shapes,[ring],at(TOP),base+H)
    }
    for (const [k,[ax,az,bx,bz]] of tf.entries()) {
      const len = Math.hypot(bx-ax,bz-az)
      let nx = (bz-az)/len, nz = -(bx-ax)/len
      const mx0 = (ax+bx)/2, mz0 = (az+bz)/2
      if ((mx0-722)*nx+(mz0-476)*nz < 0) { nx = -nx; nz = -nz }
      const mx = mx0-nx*inset, mz = mz0-nz*inset
      const wide = (k === 0 ? len+13-2*t : len-2*inset)-.4, world = frameOf(mx,mz,nx,nz)
      if (wide < 4) continue
      S.push(mx+nx*.9,0,mz+nz*.9,Math.atan2(nx,nz))
      b.push(mx+nx*.9,0,mz+nz*.9,Math.atan2(nx,nz))
      screen(S,b,-wide/2,base,wide,H,'wide',tr,{tilt:.14,rim:true})
      S.quad([-wide/2-.6,base-.9,.3],[wide/2+.6,base-.9,.3],[wide/2+.6,base-.3,.3],[-wide/2-.6,base-.3,.3],neon(0xfff0c8,t/3))
      b.pop()
      S.pop()
      for (let j = 0; j < 4; j++) shapes.push(world(0,(.14*H*(j+.5)/4-.9)/2,base+H*(j+.5)/4,wide,H/4,.14*H*(j+.5)/4+.9))
    }
    base += H
  }
  // Mast and ball over the north end, the ball faceted and sparkling,
  // the mast lit its whole height.
  const bx = 738, bz = -481, mastTop = base+MAST
  b.rod([bx,base,bz],[bx,mastTop,bz],.9,{color:0x8b8fa8,kind:'zinc'},8)
  for (let y = base+4; y < mastTop-2; y += 7) S.box(bx,y,bz,3.6,.4,3.6,neon(0xfff0c8,(y-base)/30))
  S.rod([bx,base,bz],[bx,mastTop,bz],1,neon(0xf4f8ff,.6),6)
  // The ball: facets of crystal, each lit its own colour and rippling.
  const by = mastTop+BALL, R = BALL, NA = 36, NB = 20
  const pt = (i,j) => {
    const a = i/NA*2*Math.PI, e = -Math.PI/2+j/NB*Math.PI
    return [bx+R*Math.cos(e)*Math.cos(a),by+R*Math.sin(e),bz+R*Math.cos(e)*Math.sin(a)]
  }
  const facets = [0xf4f8ff,0xff4fd8,0x1fb6ff,0xffd23a,0xf4f8ff,0x18d68c,0xff2d6f,0xf4f8ff]
  for (let i = 0; i < NA; i++) for (let j = 0; j < NB; j++)
    S.quad(pt(i,j),pt(i,j+1),pt(i+1,j+1),pt(i+1,j),flood(facets[(i*3+j*5)%facets.length],((i*7+j*3)%11)/11))
  S.sphere(bx,by,bz,R*.97,R*.97,R*.97,neon(0xffffff,.2),16,10)
  for (let i = 0; i < 16; i++) {
    const a = i*Math.PI/8
    S.rod([bx,by,bz],[bx+(R+.8)*Math.cos(a),by,bz+(R+.8)*Math.sin(a)],.4,neon(GROUNDS[i%GROUNDS.length],i/16),4)
  }
  // The crown cage round the ball: lit arcs rising from a ring under it to
  // a lit finial over its top, and two rings across them.
  const C = R+2.4, cage = (a,e) => [bx+C*Math.cos(e)*Math.cos(a),by+C*Math.sin(e),bz+C*Math.cos(e)*Math.sin(a)]
  for (let i = 0; i < 12; i++) {
    const a = i*Math.PI/6
    for (let j = 0; j < 10; j++) {
      const e0 = -.75+j*(1.5+.75)/10, e1 = -.75+(j+1)*(1.5+.75)/10
      S.rod(cage(a,e0),cage(a,Math.min(e1,1.5)),.45,neon(i%2 ? 0xfff0c8 : 0xffd23a,(i+j)/22),4)
    }
  }
  for (const e of [-.75,.2,.85]) for (let i = 0; i < 36; i++)
    S.rod(cage(i*Math.PI/18,e),cage((i+1)*Math.PI/18,e),.4,neon(0xfff0c8,i/36),4)
  S.rod([bx,by+C,bz],[bx,by+C+7,bz],.6,neon(0xffffff,.3),6)
  S.sphere(bx,by+C+7.6,bz,1.4,1.4,1.4,neon(0xffffff,.5),8,6)
  // A ring round the ball's equator, and rays down to the crown.
  for (let i = 0; i < 24; i++) {
    const a0 = i*Math.PI/12, a1 = (i+1)*Math.PI/12, rr = R+1.4
    S.rod([bx+rr*Math.cos(a0),by,bz+rr*Math.sin(a0)],[bx+rr*Math.cos(a1),by,bz+rr*Math.sin(a1)],.3,neon(0xfff0c8,i/24),4)
  }
  // The roof's lit edge.
  for (let i = 0; i < TOWER.length/2; i++) {
    const j = (i+1)%(TOWER.length/2)
    S.rod([TOWER[2*i],at(TOP)+.9,TOWER[2*i+1]],[TOWER[2*j],at(TOP)+.9,TOWER[2*j+1]],.18,neon(0xff4fd8,i/8),4)
  }
  shapes.push({x:bx,y:(base+mastTop)/2,z:bz,w:2,h:mastTop-base,d:2,r:1,tag:'building',grip:true})
  // The ball collides as a stack of discs inside its surface.
  // (Equal steps of latitude, each disc as wide as the ball at its middle.)
  for (let k = 0; k < 16; k++) {
    const e0 = (-1+2*k/16)*1.5, e1 = (-1+2*(k+1)/16)*1.5
    const a = Math.sin(e0), c = Math.sin(e1), rr = R*Math.cos((e0+e1)/2)
    shapes.push({x:bx,y:by+R*(a+c)/2,z:bz,w:2*rr,h:R*(c-a),d:2*rr,r:rr,tag:'building',grip:true})
  }
  F.tri([bx,at(TOP),bz-3],[bx,at(TOP),bz+3],[bx,by+R,bz],[1,0,0],paint(0xf4f8ff,'light',2.4))
  F.quad([bx,by-R,bz+R],[bx,by-R,bz-R],[bx,by+R,bz-R],[bx,by+R,bz+R],[1,0,0],paint(0xf4f8ff,'light',2.4))

  // The red stair in the north triangle, rising toward 47th Street onto the
  // ticket booth's roof: red glass treads lit from within, low glass sides
  // with lit rails.
  const sx0 = 1024, sx1 = 1062.5, sz = -518.5, sw = 12, rise = 6.5, steps = 18
  const red = lit(0xe0162b,1.1), redDeep = lit(0xa50d22,.9)
  for (let i = 0; i < steps; i++) {
    const x = sx0+(sx1-sx0)*i/steps, y = STREET+rise*(i+1)/steps, run = (sx1-sx0)/steps
    b.box(x+run/2,(STREET+y)/2,sz,run,y-STREET,sw,i%2 ? red : redDeep)
    S.quad([x,y+.02,sz+sw/2],[x+run,y+.02,sz+sw/2],[x+run,y+.02,sz-sw/2],[x,y+.02,sz-sw/2],flood(0xff2a3a,i/steps))
    // Each step collides as drawn.
    shapes.push({x:x+run/2,y:(WATER+y)/2,z:sz,w:run,h:y-WATER,d:sw,yaw:0,tag:'building',grip:true})
  }
  // Low glass sides following the flight, a lit rail along each.
  const pane = {color:0x9fc8e8,kind:'glass',glow:.15}
  for (const s of [-1,1]) {
    const z = sz+s*(sw/2+.05)
    b.quad([sx0,STREET,z],[sx1,STREET+rise,z],[sx1,STREET+rise+1.1,z],[sx0,STREET+1.1,z],pane)
    S.rod([sx0,STREET+1.15,z],[sx1,STREET+rise+1.15,z],.07,neon(0xffe2e6,.5),4)
  }
  F.tri([sx0,STREET,sz],[sx1,STREET,sz],[sx1,STREET+rise,sz],[0,0,1],paint(0xe0162b,'light',2))

  const detail = b.geometry(true)
  detail.computeBoundingBox()
  detail.computeBoundingSphere()
  const r2 = finish({walls:W,trim:T,detail,far:F,shapes})
  r2.near.screens = S.geometry(true)
  track.place(r2.near.screens)
  // The wet street's mirror and spill, and the stair's sitters (times-content.js):
  // ready-made items, kept out of the list of plain geometries.
  Object.defineProperty(r2.near,'extra',{value:street(r2.near.screens)})
  r2.triangles.near += r2.near.screens.index.count/3
  return r2
}

// The square's light in the air at night and on whoever swings through:
// a haze of each face's colour, and coloured lamps along Broadway.
export function lights(ctx) {
  const r = rng(99)
  for (const [ax,az,bx,bz,h,nx,nz] of WALLS) {
    const len = Math.hypot(bx-ax,bz-az)
    if (len < 8) continue
    const top = Math.min(h-1.5,80)
    for (let y = 12; y < top; y += 24)
      ctx.glow?.((ax+bx)/2+nx*7,STREET+y,(az+bz)/2+nz*7,Math.min(28,len*.7+8),GROUNDS[Math.floor(r()*GROUNDS.length)],.9)
  }
  // The ball and its crown burn into the night air over the square.
  const at = inside(TOP+26,...PLACE), crown = at(TOP)-2+CROWN.reduce((h,[t]) => h+t,0), ball = crown+MAST+BALL
  ctx.glow?.(738,ball,-481,BALL*3.2,0xfff0f8,2.2)
  ctx.glow?.(738,ball,-481,BALL*5,0xff4fd8,.9)
  ctx.glow?.(722,(at(TOP)+crown)/2,-476,34,0xffd9a0,1.4)
  for (const [x,y,z,color] of [[720,10,-468,0xff2d6f],[800,0,-478,0x1fb6ff],[870,12,-492,0xffd23a],
    [930,0,-505,0xff4fd8],[1000,8,-520,0x18d68c],[1060,0,-530,0xe0162b]]) ctx.light?.(x,y,z,26,color,1.6)
}

export const times = {
  key:'times',
  name:'Times Square',
  bins:['1022581'],
  ids:[2534366170],
  center:PLACE,
  radius:280,
  // The ball's collider top: the roof, the crown, the mast and the ball.
  top:inside(TOP+26,...PLACE)(TOP)-2+CROWN.reduce((h,[t]) => h+t,0)+MAST+BALL*(1+Math.sin(1.5)),
  budget:{near:40000},
  build,
  screenLook,
  lights
}

// The bowtie's ground: Broadway between 42nd and 47th Streets as a paved
// plaza, granite set with pale discs, kerbs with gaps where the cross
// streets run through, planters, bollards, and the boards' colours
// tinting the paving in front of them. People, tables,
// chairs, lamps and signals are the street furniture's, not drawn here.
const BROADWAY = [[690,-449],[772,-466],[852,-482],[933,-500],[1011,-524],[1089,-545]]
const CROSS = [773,852,932,1012]
const PLAZA_HALF = 11
// The glow the boards' tint on the paving is laid with: the day's share
// (.35) of the glow 1.8 it was once laid with; its night is the paving's
// (look/paving.js).
export const TINT = Math.fround(Math.fround(1.8)*Math.fround(.35))

function plaza() {
  const F = new Layer(), b = new Batch(), shapes = []
  const r = rng(77)
  const granite = {color:0x4a4656,kind:'stone'}, disc = {color:0x8a8494,kind:'stone'}
  const kerb = {color:0x9a96a0,kind:'stone'}, steel = {color:0x5a5a68,kind:'iron'}
  const y = STREET+.06
  for (let i = 0; i < BROADWAY.length-1; i++) {
    const [ax,az] = BROADWAY[i], [bx,bz] = BROADWAY[i+1]
    const len = Math.hypot(bx-ax,bz-az), yaw = Math.atan2(bx-ax,bz-az)
    // Where the cross streets run through the plaza, along the segment:
    // 42nd and 47th at its ends, the rest at the bends, so a cut may
    // fall just past either end of a segment and still break it.
    const cuts = [690,...CROSS,1089].map(cx => (cx-ax)/((bx-ax)/len))
      .filter(t => t > -13 && t < len+13).sort((p,q) => p-q)
    // Half a cross street and its kerb, along Broadway: 42nd's drawn
    // kerb stands 10.75 m from its centreline, the widest of them.
    const GAP = 12
    b.push(ax,0,az,yaw)
    // Paving, overlapping a little into the bends, and broken where a
    // cross street passes: one quad the segment's whole length lay
    // raised granite over the junctions and their crosswalks.
    let p0 = -1
    for (const c of [...cuts,Infinity]) {
      const p1 = c === Infinity ? len+1 : Math.min(c-GAP,len+1)
      if (p1 > p0) b.quad([PLAZA_HALF,y,p0],[-PLAZA_HALF,y,p0],[-PLAZA_HALF,y,p1],[PLAZA_HALF,y,p1],granite)
      p0 = c+GAP
    }
    for (let z = 1.5; z < len; z += 3) {
      if (cuts.some(c => Math.abs(c-z) < GAP+.5)) continue
      for (let x = -PLAZA_HALF+1.5; x < PLAZA_HALF; x += 3) {
        const q = .22
        b.quad([x+q,y+.01,z-q],[x-q,y+.01,z-q],[x-q,y+.01,z+q],[x+q,y+.01,z+q],disc)
      }
    }
    for (const s of [-1,1]) {
      // Kerbs, broken where a cross street passes.
      let z0 = 0
      for (const c of [...cuts,Infinity]) {
        const z1 = c === Infinity ? len : Math.min(c-GAP,len)
        if (z1 > z0+1) b.box(s*PLAZA_HALF,STREET+.08,(z0+z1)/2,.4,.16,z1-z0,kerb)
        z0 = c+GAP
      }
      // Planters and bollards along the edges.
      for (let z = 6+r()*4; z < len-4; z += 16+r()*8) {
        if (cuts.some(c => Math.abs(c-z) < GAP+2)) continue
        const x = s*(PLAZA_HALF-1.4)
        b.box(x,STREET+.45,z,1.6,.9,4,{color:0x6a6474,kind:'stone'})
        b.box(x,STREET+.92,z,1.4,.06,3.8,{color:0x4e6e3a,kind:'leaf'})
        for (const dz of [-1.2,0,1.2]) b.sphere(x,STREET+1.3,z+dz,.55,.5,.55,{color:[0x5a8a4a,0x6e9a52,0x8a6aa8][Math.floor(r()*3)],kind:'leaf'},6,4)
        shapes.push({x:0,y:0,z:0,local:[x,z,1.6,4],seg:i})
      }
      for (let z = 2; z < len; z += 4.5) {
        if (cuts.some(c => Math.abs(c-z) < GAP+.5)) continue
        b.box(s*(PLAZA_HALF-.5),STREET+.5,z,.25,1,.25,steel)
      }
    }
    b.pop()
    // Planter colliders in the world frame.
    const c = Math.cos(yaw), sn = Math.sin(yaw)
    for (const sh of shapes.filter(q => q.local && q.seg === i)) {
      const [lx,lz,w,d] = sh.local
      Object.assign(sh,{x:ax+lx*c+lz*sn,y:STREET+.45,z:az-lx*sn+lz*c,w,h:.9,d,yaw,tag:'building',grip:true})
      delete sh.local
      delete sh.seg
    }
    // The plaza's edges are its frame's local x = ±PLAZA_HALF, in the
    // same pieces the near paving is broken into at the cross streets.
    const ux = (bx-ax)/len, uz = (bz-az)/len
    let f0 = 0
    for (const cut of [...cuts,Infinity]) {
      const f1 = cut === Infinity ? len : Math.min(cut-GAP,len)
      if (f1 > f0) {
        const e = [[ax+ux*f0+c*PLAZA_HALF,az+uz*f0-sn*PLAZA_HALF],[ax+ux*f1+c*PLAZA_HALF,az+uz*f1-sn*PLAZA_HALF],
          [ax+ux*f1-c*PLAZA_HALF,az+uz*f1+sn*PLAZA_HALF],[ax+ux*f0-c*PLAZA_HALF,az+uz*f0+sn*PLAZA_HALF]]
        const fq = e.map(([px,pz]) => [px,y,pz])
        if ((fq[1][2]-fq[0][2])*(fq[2][0]-fq[0][0])-(fq[1][0]-fq[0][0])*(fq[2][2]-fq[0][2]) < 0) fq.reverse()
        F.quad(...fq,[0,1,0],paint(0x4a4656,'stone'))
      }
      f0 = cut+GAP
    }
  }
  // The boards' light on the ground in front of them, after dark.
  for (const [ax,az,bx,bz] of FACES) {
    const len = Math.hypot(bx-ax,bz-az)
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    const mz = (az+bz)/2
    const side = Math.abs(mz+500) < 30 ? Math.sign(-500-mz) : 0
    if (side && Math.sign(nz) !== side && Math.abs(nz) > .5) { nx = -nx; nz = -nz }
    // A faint tint by day; after dark the paving's own glow goes out
    // (look/paving.js) and the boards' coloured light (lights()) pools on
    // it, so it reads as lit paving, not a slab of neon.
    const tint = GROUNDS[Math.floor(r()*GROUNDS.length)]
    const mix = k => Math.round(((0x4a4656 >> k) & 255)*.5+((tint >> k) & 255)*.5)
    const st = {color:(mix(16) << 16) | (mix(8) << 8) | mix(0),kind:'stone',glow:TINT}
    const d0 = 1, d1 = 18
    const q = [[ax+nx*d0,y+.03,az+nz*d0],[bx+nx*d0,y+.03,bz+nz*d0],[bx+nx*d1,y+.03,bz+nz*d1],[ax+nx*d1,y+.03,az+nz*d1]]
    // Wind it to face up.
    const up = (q[1][2]-q[0][2])*(q[2][0]-q[0][0])-(q[1][0]-q[0][0])*(q[2][2]-q[0][2])
    if (up < 0) q.reverse()
    b.quad(...q,st)
  }
  return finish({detail:done(b),far:F,shapes})
}

export const timesPlaza = {
  key:'timesplaza',name:'Times Square plaza',adds:true,
  bins:[],ids:[],center:[890,-497],radius:215,at:[890,-495],top:STREET+.9,build:plaza
}

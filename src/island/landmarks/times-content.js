// What Times Square's screens play: made-up brands' spots, shows' posters,
// motion graphics and the news bands, all invented. The screens' geometry
// (times.js, times-screens.js) gives each screen an id, its aspect and the
// place within it; this material makes each screen run its own reel of
// spots, a few seconds each, chosen and timed by its id:
//   hero      a product in a burst of light, its brand and a line beneath;
//   kinetic   the brand in rows sliding past each other, then one huge;
//   show      a stage: sweeping spotlights, a dancer, a title in gold;
//   motion    liquid colour, rings and chevrons, the brand to finish;
//   white     a white field (the brightest thing in the square by day);
//   icon      one pulsing sign in a rush of rays.
// Pictures, brands and lines are painted once into one sheet (paintAtlas);
// the card does the rest, so the whole square stays one draw with no work
// a frame. The screens blaze by day (above the sunlit walls, so the
// square's light carries at golden hour) and glow into the air at night.
import {AdditiveBlending,BufferAttribute,BufferGeometry,CanvasTexture,FrontSide,InstancedMesh,LinearMipmapLinearFilter,Matrix4,
  Mesh,MeshBasicMaterial,Quaternion,ShaderMaterial,Sphere,Vector2,Vector3,Vector4} from 'three'
import {STREET} from './kit.js'
import {inPlaza} from '../dress/plaza.js'
import {aerial} from '../../render/aerial.js'
import {screenLook as sheetLook,play} from './times-screens.js'

// The sheet, in its own pixels (2048 square), top-left origin.
export const ATLAS = 2048
// [x, y, w, h, columns, count] of each band of cells.
export const CELLS = {
  brand:[0,0,512,128,4,24],
  hero:[0,768,256,256,8,16],
  title:[0,1280,512,128,4,8],
  line:[0,1536,512,64,4,16],
  icon:[0,1792,128,128,16,16],
  ticker:[0,1920,2048,64,1,2]
}

// Made-up brands, shows and lines; no real names.
export const BRANDS = ['KIVVO','PLIMMO','WUXEL','QUOMB','FRUNDA','ZEBBLE','SNAZZO','MOXU','TWEEB','GLORP','BLINT','JIXIT',
  'VORRA','NUMBLE','FIZZLO','YOOP','KRUNA','SOLVEE','DRIZZIO','POPPLE','ZOOVA','BRUMBO','LUXTO','QWIP']
export const SHOWS = ['THE GLASS CROWN','MIDNIGHT ORCHARD','SEVEN LANTERNS','STARFALL','THE COPPER BIRD','HIGH WIRE',
  'MOONLIGHT ALLEY','VELVET STORM']
export const LINES = ['NOW PLAYING','TASTE THE NIGHT','NEW FLAVOUR','LIMITED EDITION','TONIGHT 8PM','ALL NEW',
  'FEEL THE BEAT','GET YOURS','STREAMING SOON','TICKETS ON SALE','BIGGER. BRIGHTER.','SO FRESH','THE CITY NEVER STOPS',
  'JUST LANDED','ONLY HERE','MEET THE NEW ONE']
const NEWS = [
  'CITY SWINGS HIGH TONIGHT  •  RAIN CLEARS BY NINE  •  FERRY RUNS LATE  •  NEW SHOW OPENS ON FORTY SEVENTH  •  ',
  'BRIDGE LIGHTS UP AT NINE  •  WARM NIGHT AHEAD  •  HOLD ON TIGHT  •  SKATES OUT ON THE POND  •  BIG CROWDS DOWNTOWN  •  '
]
const SANS = 'Impact,"Arial Black","Helvetica Neue",Arial,sans-serif'
const SERIF = 'Georgia,"Times New Roman",serif'

// Text filling a box: squeezed to fit, centred.
function text(c,word,x,y,w,h,{font = SANS,weight = '900',style = '',fill = '#fff',spacing = 0,stroke} = {}) {
  c.save()
  c.font = `${style} ${weight} ${h}px ${font}`
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  if ('letterSpacing' in c) c.letterSpacing = spacing*h+'px'
  const m = c.measureText(word).width || 1
  const k = Math.min(1,w/m)
  c.translate(x+w/2,y+h*.53)
  c.scale(k,1)
  if (stroke) { c.lineWidth = stroke[1]; c.strokeStyle = stroke[0]; c.lineJoin = 'round'; c.strokeText(word,0,0) }
  c.fillStyle = fill
  c.fillText(word,0,0)
  c.restore()
}

// Brands, each in its own hand: white on clear, the card colours them.
const MARKS = [
  {weight:'900',font:SANS,spacing:.04},{weight:'700',font:SERIF,style:'italic'},{weight:'900',font:SANS,spacing:.18},
  {weight:'400',font:SERIF,spacing:.12},{weight:'900',font:SANS,style:'italic',spacing:-.02},{weight:'800',font:'Arial,sans-serif',spacing:.3}
]
function brand(c,i,w,h) {
  const name = BRANDS[i], m = MARKS[i%MARKS.length], kind = Math.floor(i/MARKS.length)%4
  // A mark before some names: a disc, a star, a wave, a split ring.
  let x = 8
  if (kind === 1) { c.fillStyle = '#fff'; c.beginPath(); c.arc(h*.42,h/2,h*.32,0,7); c.fill(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(h*.52,h*.42,h*.16,0,7); c.fill(); c.globalCompositeOperation = 'source-over'; x = h*.86 }
  else if (kind === 2) { star(c,h*.42,h/2,h*.36,h*.15,5); x = h*.86 }
  else if (kind === 3) {
    c.strokeStyle = '#fff'; c.lineWidth = h*.09; c.lineCap = 'round'
    c.beginPath(); c.moveTo(h*.1,h*.62); c.bezierCurveTo(h*.3,h*.2,h*.5,h*.95,h*.75,h*.38); c.stroke(); x = h*.86
  }
  text(c,name,x,h*.1,w-x-8,h*.8,{...m,fill:'#fff'})
}
function star(c,x,y,r,r2,n,fill = '#fff') {
  c.fillStyle = fill
  c.beginPath()
  for (let k = 0; k < 2*n; k++) {
    const a = Math.PI*k/n-Math.PI/2, q = k%2 ? r2 : r
    c.lineTo(x+Math.cos(a)*q,y+Math.sin(a)*q)
  }
  c.closePath()
  c.fill()
}

// Gradients in a cell's own pixels.
const lin = (c,x0,y0,x1,y1,stops) => { const g = c.createLinearGradient(x0,y0,x1,y1); stops.forEach(([t,s]) => g.addColorStop(t,s)); return g }
const rad = (c,x,y,r,stops) => { const g = c.createRadialGradient(x,y,0,x,y,r); stops.forEach(([t,s]) => g.addColorStop(t,s)); return g }
function shape(c,fill,draw) { c.fillStyle = fill; c.beginPath(); draw(); c.fill() }
function rrect(c,x,y,w,h,r) { c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath() }
function shine(c,x,y,w,h,a = .55) { shape(c,lin(c,x,0,x+w,0,[[0,'#fff0'],[.5,`rgba(255,255,255,${a})`],[1,'#fff0']]),() => rrect(c,x,y,w,h,Math.min(w,h)/2)) }

// The products and the stage's figures, in a 256 cell on clear.
const HEROES = [
  // A soda bottle, red drink behind ribbed glass.
  c => {
    shape(c,lin(c,92,0,164,0,[[0,'#7a0612'],[.35,'#e3263a'],[.6,'#ff5a62'],[1,'#6a0410']]),() => {
      c.moveTo(116,22); c.lineTo(140,22); c.lineTo(142,70); c.bezierCurveTo(170,96,166,120,162,140)
      c.bezierCurveTo(158,160,170,180,166,236); c.lineTo(90,236); c.bezierCurveTo(86,180,98,160,94,140)
      c.bezierCurveTo(90,120,86,96,114,70); c.closePath()
    })
    shape(c,'#f4f4f4',() => rrect(c,113,12,30,14,3))
    shape(c,'#fff',() => rrect(c,92,150,72,34,4)); shape(c,'#d4162c',() => rrect(c,98,157,60,20,10))
    shine(c,104,40,10,190,.6)
  },
  // A can, cold blue with beads of water.
  c => {
    shape(c,lin(c,78,0,178,0,[[0,'#06205e'],[.3,'#2d6dff'],[.55,'#9cc4ff'],[.75,'#2d6dff'],[1,'#041848']]),() => rrect(c,78,40,100,190,14))
    shape(c,lin(c,78,0,178,0,[[0,'#8a8f9a'],[.5,'#f2f4f8'],[1,'#7a808a']]),() => rrect(c,82,30,92,16,6))
    shape(c,'#ffd23a',() => { c.moveTo(78,120); c.lineTo(178,96); c.lineTo(178,124); c.lineTo(78,150); c.closePath() })
    for (let k = 0; k < 30; k++) { const x = 84+(k*37)%88, y = 52+(k*61)%170; shape(c,'#ffffffaa',() => c.arc(x,y,1.5+(k%3),0,7)) }
    shine(c,96,46,12,180,.5)
  },
  // A trainer, white and orange.
  c => {
    shape(c,lin(c,0,150,0,200,[[0,'#ffffff'],[1,'#c9ccd8']]),() => {
      c.moveTo(24,190); c.bezierCurveTo(26,150,70,140,100,120); c.lineTo(130,96); c.bezierCurveTo(150,90,170,104,176,122)
      c.bezierCurveTo(200,130,236,150,238,178); c.lineTo(238,196); c.lineTo(24,200); c.closePath()
    })
    shape(c,'#ff5a00',() => { c.moveTo(60,170); c.bezierCurveTo(110,120,170,130,214,150); c.bezierCurveTo(170,150,120,160,74,186); c.closePath() })
    shape(c,lin(c,0,196,0,214,[[0,'#ff7a1a'],[1,'#b83a00']]),() => rrect(c,20,194,222,18,8))
    for (let k = 0; k < 5; k++) shape(c,'#222',() => c.arc(122+k*10,112+k*5,2.5,0,7))
  },
  // A phone, black glass with a glowing face.
  c => {
    shape(c,'#0a0a12',() => rrect(c,78,16,100,224,20))
    shape(c,lin(c,0,24,0,232,[[0,'#ff3d9a'],[.5,'#7a3cff'],[1,'#18c8ff']]),() => rrect(c,84,24,88,208,14))
    shape(c,'#ffffff44',() => c.arc(128,110,30,0,7)); shape(c,'#fff',() => c.arc(128,110,16,0,7))
    for (let k = 0; k < 3; k++) shape(c,'#ffffff88',() => rrect(c,98,160+k*16,60,7,3))
    shine(c,150,24,14,200,.35)
  },
  // Headphones.
  c => {
    c.strokeStyle = lin(c,40,0,216,0,[[0,'#222'],[.5,'#8a8a96'],[1,'#222']]); c.lineWidth = 18
    c.beginPath(); c.arc(128,140,84,Math.PI*1.05,Math.PI*1.95); c.stroke()
    for (const s of [-1,1]) {
      shape(c,lin(c,128+s*84-26,0,128+s*84+26,0,[[0,'#ff1f5a'],[.5,'#ff7aa0'],[1,'#a0002a']]),() => rrect(c,128+s*84-26,120,52,84,22))
      shape(c,'#1a1a22',() => rrect(c,128+s*84-(s > 0 ? 26 : -10),130,16,64,8))
    }
  },
  // A scent in a gold-capped bottle.
  c => {
    shape(c,lin(c,0,90,0,236,[[0,'#ffe7f4'],[.5,'#ffa6d2'],[1,'#d0508a']]),() => rrect(c,62,96,132,140,30))
    shape(c,lin(c,100,0,156,0,[[0,'#8a5a00'],[.5,'#ffe08a'],[1,'#8a5a00']]),() => rrect(c,102,40,52,58,6))
    shape(c,'#fff',() => rrect(c,92,150,72,30,2)); shine(c,76,104,18,120,.7)
  },
  // A lipstick.
  c => {
    shape(c,lin(c,96,0,160,0,[[0,'#7a5a10'],[.5,'#ffe08a'],[1,'#7a5a10']]),() => rrect(c,92,130,72,110,6))
    shape(c,lin(c,100,0,156,0,[[0,'#7a0018'],[.5,'#ff2a52'],[1,'#7a0018']]),() => { c.moveTo(104,132); c.lineTo(104,60); c.lineTo(152,30); c.lineTo(152,132); c.closePath() })
    shape(c,'#222',() => rrect(c,92,124,72,10,2))
  },
  // A burger.
  c => {
    shape(c,lin(c,0,60,0,130,[[0,'#ffb04a'],[1,'#c0601a']]),() => { c.moveTo(34,130); c.bezierCurveTo(34,50,222,50,222,130); c.closePath() })
    for (let k = 0; k < 9; k++) shape(c,'#fff4d0',() => c.ellipse(70+k*14,80+(k%3)*12,4,2,.5,0,7))
    shape(c,'#5ac83a',() => { c.moveTo(30,134); for (let k = 0; k <= 12; k++) c.lineTo(30+k*16.3,134+(k%2)*10); c.lineTo(226,134); c.closePath() })
    shape(c,'#ffcc00',() => { c.moveTo(34,142); c.lineTo(222,142); c.lineTo(200,160); c.lineTo(60,156); c.closePath() })
    shape(c,lin(c,0,148,0,178,[[0,'#6a2a10'],[1,'#3a1206']]),() => rrect(c,32,148,192,30,12))
    shape(c,lin(c,0,180,0,214,[[0,'#ffb04a'],[1,'#b0501a']]),() => rrect(c,36,180,184,34,14))
  },
  // An ice cream.
  c => {
    shape(c,lin(c,100,0,156,0,[[0,'#b0702a'],[.5,'#f0b060'],[1,'#a0601a']]),() => { c.moveTo(84,120); c.lineTo(172,120); c.lineTo(128,246); c.closePath() })
    for (const [x,y,r,col] of [[128,70,44,'#ff8ac0'],[96,104,34,'#fff4d0'],[160,104,34,'#8ad8ff']])
      shape(c,rad(c,x-r*.3,y-r*.4,r*1.3,[[0,'#ffffff'],[.3,col],[1,col]]),() => c.arc(x,y,r,0,7))
    shape(c,'#e0102a',() => c.arc(128,24,10,0,7))
  },
  // A wristwatch.
  c => {
    shape(c,'#1a1a22',() => rrect(c,98,4,60,248,14))
    shape(c,lin(c,40,0,216,0,[[0,'#6a6a76'],[.5,'#f0f0f8'],[1,'#6a6a76']]),() => c.arc(128,128,74,0,7))
    shape(c,rad(c,128,128,64,[[0,'#1a3a8a'],[1,'#06102a']]),() => c.arc(128,128,62,0,7))
    c.strokeStyle = '#fff'; c.lineWidth = 6; c.lineCap = 'round'
    c.beginPath(); c.moveTo(128,128); c.lineTo(128,84); c.moveTo(128,128); c.lineTo(160,140); c.stroke()
    for (let k = 0; k < 12; k++) { const a = k*Math.PI/6; shape(c,'#ffd23a',() => c.arc(128+Math.cos(a)*52,128+Math.sin(a)*52,3,0,7)) }
  },
  // Sunglasses.
  c => {
    for (const s of [-1,1]) shape(c,lin(c,0,100,0,170,[[0,'#ff5a1a'],[.5,'#8a1a6a'],[1,'#1a0a3a']]),() => rrect(c,128+s*56-48,98,96,72,30))
    shape(c,'#111',() => rrect(c,112,104,32,10,4)); shine(c,40,104,30,50,.5); shine(c,150,104,30,50,.5)
  },
  // A low car, from the side.
  c => {
    shape(c,lin(c,0,100,0,190,[[0,'#ff2a3a'],[.5,'#c0001a'],[1,'#50000a']]),() => {
      c.moveTo(8,180); c.lineTo(14,150); c.bezierCurveTo(60,140,80,104,130,100); c.bezierCurveTo(170,98,190,128,236,140); c.lineTo(248,178); c.closePath()
    })
    shape(c,'#1a2a4a',() => { c.moveTo(92,128); c.bezierCurveTo(110,110,150,106,176,130); c.closePath() })
    for (const x of [56,196]) { shape(c,'#111',() => c.arc(x,182,26,0,7)); shape(c,'#b0b0bc',() => c.arc(x,182,13,0,7)) }
    shine(c,30,146,200,8,.6)
  },
  // A dancer, leaping.
  c => {
    shape(c,'#fff',() => {
      c.arc(150,46,16,0,7); c.moveTo(140,64); c.lineTo(110,130); c.lineTo(40,150); c.lineTo(44,160); c.lineTo(118,146)
      c.lineTo(132,170); c.lineTo(200,226); c.lineTo(208,216); c.lineTo(148,150); c.lineTo(160,100); c.lineTo(226,62)
      c.lineTo(220,52); c.lineTo(156,76); c.closePath()
    })
  },
  // A crown on a cushion.
  c => {
    shape(c,lin(c,40,0,216,0,[[0,'#8a5a00'],[.5,'#ffe08a'],[1,'#8a5a00']]),() => {
      c.moveTo(48,180); c.lineTo(36,70); c.lineTo(90,120); c.lineTo(128,48); c.lineTo(166,120); c.lineTo(220,70); c.lineTo(208,180); c.closePath()
    })
    for (const [x,y,col] of [[128,150,'#e0102a'],[84,154,'#1a6aff'],[172,154,'#1ac86a']]) shape(c,col,() => c.arc(x,y,10,0,7))
    shape(c,'#a0001a',() => rrect(c,30,186,196,40,16))
  },
  // A guitar.
  c => {
    shape(c,lin(c,40,0,200,0,[[0,'#7a2a00'],[.5,'#ff9a3a'],[1,'#7a2a00']]),() => { c.arc(100,180,58,0,7); c.arc(140,130,44,0,7) })
    shape(c,'#2a1206',() => c.arc(112,166,16,0,7))
    c.save(); c.translate(150,120); c.rotate(-.7)
    shape(c,'#3a1a0a',() => rrect(c,-7,-120,14,126,4)); shape(c,'#111',() => rrect(c,-12,-140,24,28,6)); c.restore()
  },
  // A bucket of popcorn.
  c => {
    shape(c,'#fff',() => { c.moveTo(60,100); c.lineTo(196,100); c.lineTo(178,240); c.lineTo(78,240); c.closePath() })
    for (let k = 0; k < 4; k++) shape(c,'#e0102a',() => { const x = 66+k*34; c.moveTo(x,100); c.lineTo(x+17,100); c.lineTo(x+14,240); c.lineTo(x+4,240); c.closePath() })
    for (let k = 0; k < 16; k++) shape(c,rad(c,0,0,1,[[0,'#fff'],[1,'#ffe8a0']]),() => c.arc(66+(k*29)%126,70+(k*13)%34,14,0,7))
  }
]

// Signs: a star, a bolt, a heart, an arrow, a note, a sparkle, rings.
const ICONS = [
  c => star(c,64,66,58,24,5), c => shape(c,'#fff',() => { c.moveTo(76,4); c.lineTo(26,72); c.lineTo(60,72); c.lineTo(46,124); c.lineTo(102,48); c.lineTo(66,48); c.closePath() }),
  c => shape(c,'#fff',() => { c.moveTo(64,116); c.bezierCurveTo(-20,60,20,-6,64,34); c.bezierCurveTo(108,-6,148,60,64,116) }),
  c => shape(c,'#fff',() => { c.moveTo(10,48); c.lineTo(70,48); c.lineTo(70,16); c.lineTo(120,64); c.lineTo(70,112); c.lineTo(70,80); c.lineTo(10,80); c.closePath() }),
  c => { shape(c,'#fff',() => { c.ellipse(40,100,22,16,-.4,0,7) }); shape(c,'#fff',() => rrect(c,54,14,10,88,3)); shape(c,'#fff',() => { c.moveTo(54,14); c.lineTo(104,30); c.lineTo(104,50); c.lineTo(64,38); c.closePath() }) },
  c => star(c,64,64,60,10,4), c => { c.strokeStyle = '#fff'; c.lineWidth = 12; for (const r of [20,40,58]) { c.beginPath(); c.arc(64,64,r,0,7); c.stroke() } },
  c => text(c,'NEW',4,30,120,68), c => text(c,'50%',4,30,120,68), c => text(c,'LIVE',4,30,120,68), c => text(c,'WOW',4,30,120,68),
  c => text(c,'HOT',4,30,120,68), c => star(c,64,64,58,30,8), c => shape(c,'#fff',() => c.arc(64,64,56,0,7)),
  c => { for (let k = 0; k < 3; k++) star(c,22+k*42,64,20,8,5) }, c => text(c,'8PM',4,30,120,68)
]

// Paint the sheet once.
export function paintAtlas(scale = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = ATLAS*scale
  const c = canvas.getContext('2d')
  c.scale(scale,scale)
  const cell = (band,i,draw) => {
    const [x0,y0,w,h,cols] = CELLS[band]
    c.save()
    c.translate(x0+(i%cols)*w,y0+Math.floor(i/cols)*h)
    c.beginPath(); c.rect(0,0,w,h); c.clip()
    draw(w,h)
    c.restore()
  }
  BRANDS.forEach((_,i) => cell('brand',i,(w,h) => brand(c,i,w,h)))
  HEROES.forEach((draw,i) => cell('hero',i,() => { c.translate(8,8); c.scale(240/256,240/256); draw(c) }))
  SHOWS.forEach((name,i) => cell('title',i,(w,h) => text(c,name,10,10,w-20,h-20,{font:SERIF,weight:'700',spacing:.06})))
  LINES.forEach((name,i) => cell('line',i,(w,h) => text(c,name,8,6,w-16,h-12,{weight:'900',spacing:.08})))
  ICONS.forEach((draw,i) => cell('icon',i,() => draw(c)))
  NEWS.forEach((news,i) => cell('ticker',i,(w,h) => text(c,news,0,4,w,h-8,{font:'Arial,sans-serif',weight:'700',spacing:.04})))
  return canvas
}

// The card's own declarations, put in with the air (the shared shader's
// only place at file scope).
const decls = /* glsl */`
uniform sampler2D atlas;
uniform float keep[KEEP];
varying vec4 vScreen;
float th(float n){return fract(sin(n*91.3458)*47453.5453);}
vec3 brandInk(float n){
  int i=int(mod(n,10.));
  if(i==0)return vec3(1.,.04,.09);
  if(i==1)return vec3(.03,.18,1.);
  if(i==2)return vec3(1.,.78,.0);
  if(i==3)return vec3(1.,.08,.5);
  if(i==4)return vec3(0.,.8,.38);
  if(i==5)return vec3(1.,.36,0.);
  if(i==6)return vec3(.42,.08,1.);
  if(i==7)return vec3(0.,.78,1.);
  if(i==8)return vec3(.95,.95,.98);
  return vec3(.06,.04,.12);
}
// One cell of a band: q 0-1 in the cell (y down), with the screen's own
// derivatives scaled into the sheet so the sheet's mips are right.
vec4 cellAt(vec4 band,float cols,float i,vec2 q,vec2 gx,vec2 gy){
  if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec4(0.);
  vec2 at=(band.xy+vec2(mod(i,cols),floor(i/cols))*band.zw+q*band.zw)/${ATLAS}.;
  vec2 s=band.zw/${ATLAS}.;
  return textureGrad(atlas,vec2(at.x,1.-at.y),gx*s,gy*s);
}
`

const B = k => `vec4(${CELLS[k].slice(0,4).map(v => v.toFixed(1)).join(',')})`

// The reels, run in the shared shader's finish after the painted sheet's
// own play (times-screens.js), which stays the square's main picture: a
// share of the pictures and slides (the "video walls", chosen by id) now
// and then cut to one of the spots above for a few seconds and back.
const reel = /* glsl */`
{
  // The id comes exactly (an interpolated whole number can drift).
  float id=floor(vScreen.z+.5), aspect=max(.05,vScreen.w);
  // A video wall: about four screens in ten; on one of them a spot runs
  // for about half its time, cut in and out with a wipe.
  float len=6.+3.*th(id*1.7);
  float t=time/len+th(id*3.1)*9.;
  float spot=floor(t), f=fract(t);
  float on=step(th(id*5.3),VIDEO_SHARE)*step(th(id*.71+spot*2.9),.55);
  // The boards that hold the square's best view stay pictures.
  for(int i=0;i<KEEP;i++)if(abs(id-keep[i])<.5)on=0.;
  vec2 gx=dFdx(vScreen.xy), gy=dFdy(vScreen.xy);
  if(id>-.5&&(k==0||k==1)&&on>.5){
    vec2 uv=vScreen.xy;
    vec3 col=vec3(0.);
    float h1=th(id*7.13+spot*13.71), h2=th(id*2.31+spot*5.17), h3=th(id*4.77+spot*9.43);
    vec3 c1=brandInk(floor(h1*9.)), c2=brandInk(floor(h2*10.));
    if(distance(c1,c2)<.3)c2=c1.r+c1.g+c1.b>1.5?vec3(.06,.04,.12):vec3(1.);
    float brandId=floor(h3*24.), heroId=floor(h2*13.);
    // Which spot: tall blades and long bands keep to type and motion.
    float pick=th(id*11.9+spot*3.3);
    int kind=int(pick*6.);
    if(aspect<.5||aspect>3.4)kind=pick<.4?1:(pick<.75?3:5);
    // The screen centred, y up, x by aspect.
    vec2 p=(uv-.5)*vec2(aspect,1.);
    float tall=step(aspect,.85);
    vec2 g=gx*vec2(aspect,1.), gy2=gy*vec2(aspect,1.);
    float side=min(aspect,1.);
    float in_=smoothstep(0.,.12,f), pop=in_*(1.+.12*sin(in_*3.1416));
    if(kind==0||kind==4){
      bool white=kind==4;
      vec3 bg=white?vec3(1.):c1;
      float r=length(p), ang=atan(p.y,p.x);
      float rays=step(.5,fract(ang*3.1831+time*.08));
      col=white?vec3(1.):mix(c1*.55,c1*1.1,rays*(1.-smoothstep(.0,1.2,r)))+c1*.25*(1.-smoothstep(0.,.6,r));
      if(white)col=mix(col,c1,step(-.5+.16,-p.y)*1.);
      // The product, scaled in, rising and settling; a shadow under it.
      float s=.78*side*pop;
      vec2 hc=aspect>1.6?vec2(-aspect*.24,.03):vec2(0.,tall>.5?.02:.06);
      hc.y+=.015*sin(time*1.7+id);
      vec2 hq=(p-hc)/s+.5; hq.y=1.-hq.y;
      float shade=(1.-smoothstep(.0,.5,length((p-hc-vec2(0.,-.38*s))*vec2(1.,4.)/s)))*.5;
      col*=1.-shade*(white?.4:.6);
      vec4 hero=cellAt(${B('hero')},8.,heroId,hq,g/s,gy2/s);
      col=mix(col,hero.rgb*1.05,hero.a);
      // The brand and its line.
      vec2 bc=aspect>1.6?vec2(aspect*.2,.08):vec2(0.,tall>.5?-.3:-.34);
      float bw=aspect>1.6?aspect*.48:min(aspect*.9,1.);
      vec2 bq=(p-bc)/vec2(bw,bw*.25)+.5; bq.y=1.-bq.y;
      bq.x=(bq.x-.5)/max(.01,smoothstep(.1,.25,f))+.5;
      float a=cellAt(${B('brand')},4.,brandId,bq,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a;
      col=mix(col,white?c1:c2,a);
      vec2 lc=bc-vec2(0.,bw*.2);
      vec2 lq=(p-lc)/vec2(bw*.8,bw*.1)+.5; lq.y=1.-lq.y;
      float l=cellAt(${B('line')},4.,floor(h1*16.),lq,g*vec2(1.25,10.)/bw,gy2*vec2(1.25,10.)/bw).a*step(.45,f);
      col=mix(col,white?vec3(1.):c2,l);
    } else if(kind==1){
      // The brand in rows sliding past each other, then one huge.
      float rows=tall>.5?max(3.,floor(3./aspect)):(aspect>3.?1.:2.+floor(aspect*.5));
      float rr=floor(uv.y*rows), dir=mod(rr,2.)*2.-1.;
      vec3 ground=mod(rr+spot,2.)<1.?c1:c2, ink=mod(rr+spot,2.)<1.?c2:c1;
      if(tall>.5&&aspect<.5){
        // A blade: the brand runs down it, turned.
        vec2 q=vec2(fract(1.-uv.y+dir*time*.12),fract(uv.x));
        float a=cellAt(${B('brand')},4.,brandId,vec2(fract(q.x*aspect*4.),q.y),gy*aspect*4.,gx).a;
        col=mix(c1,c2,a);
      } else {
        float rowH=1./rows;
        vec2 q=vec2(fract(uv.x*aspect/rowH*.25+dir*time*.18+rr*.37),1.-fract(uv.y*rows));
        float a=cellAt(${B('brand')},4.,mod(brandId+rr,24.),q,g/rowH*.25,gy2*rows).a;
        col=mix(ground,ink,a);
      }
      float big=smoothstep(.62,.66,f);
      if(big>0.){
        float bw=min(aspect*.92,3.6);
        vec2 bq=p/vec2(bw,bw*.25)/(1.+.08*sin(f*20.))+.5; bq.y=1.-bq.y;
        float a=cellAt(${B('brand')},4.,brandId,bq,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a;
        col=mix(col,mix(c2,c1,a),big);
      }
    } else if(kind==2){
      // A stage: dark, two beams sweeping, sparkle, a dancer, the title in gold.
      vec3 night_=mix(vec3(.04,.01,.1),vec3(.12,.02,.18),uv.y);
      col=night_;
      for(int b=0;b<2;b++){
        float fb=float(b);
        vec2 o=vec2((fb-.5)*aspect*.8,-.6);
        float a=.35*sin(time*.6+fb*2.+id)+(fb-.5)*.4;
        vec2 d=p-o;
        float beam=1.-smoothstep(.06,.14,abs(dot(normalize(d),vec2(cos(a+1.5708),sin(a+1.5708)))));
        col+=vec3(1.,.85,.6)*beam*.55*(1.-smoothstep(.2,1.6,length(d)));
      }
      vec2 cellp=floor(p*24.);
      float sp=step(.985,th(cellp.x*17.+cellp.y*3.1+floor(time*6.)));
      col+=vec3(1.,.9,.6)*sp;
      float s=.62*side;
      vec2 hq=(p-vec2(0.,.08))/s+.5; hq.y=1.-hq.y;
      vec4 hero=cellAt(${B('hero')},8.,12.+mod(spot,2.),hq,g/s,gy2/s);
      col=mix(col,mod(spot,2.)<1.?vec3(.02,.0,.05):hero.rgb,hero.a);
      float bw=min(aspect*.9,2.4);
      vec2 tq=(p-vec2(0.,-.3))/vec2(bw,bw*.25)+.5; tq.y=1.-tq.y;
      float a=cellAt(${B('title')},4.,floor(h3*8.),tq,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a*smoothstep(.15,.3,f);
      col=mix(col,vec3(1.,.78,.3)*(1.+.3*sin(uv.x*30.-time*3.)),a);
      vec2 lq=(p-vec2(0.,-.42))/vec2(bw*.6,bw*.075)+.5; lq.y=1.-lq.y;
      col=mix(col,vec3(1.),cellAt(${B('line')},4.,mod(spot,2.)<1.?0.:9.,lq,g*vec2(1.25,10.)/bw,gy2*vec2(1.25,10.)/bw).a*step(.4,f));
    } else if(kind==3){
      // Liquid colour, rings and chevrons; the brand to finish.
      vec2 q=p*2.2;
      float w=sin(q.x*1.7+time*1.1)+sin(q.y*2.3-time*.9+sin(q.x+time*.5))+sin(length(q)*3.-time*1.6);
      col=mix(c1,c2,smoothstep(-.6,.6,w));
      float ring=step(.5,fract(length(p)*4.-time*.8));
      float chev=step(.5,fract((abs(p.x)*.8+p.y)*3.-time*1.3));
      col=mix(col,col*.55+vec3(.25),(mod(spot,3.)<1.?ring:chev)*.35);
      float big=smoothstep(.6,.66,f);
      float bw=min(aspect*.85,3.2);
      vec2 bq=p/vec2(bw,bw*.25)+.5; bq.y=1.-bq.y;
      col=mix(col,vec3(1.),cellAt(${B('brand')},4.,brandId,bq,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a*big);
    } else {
      // One sign, pulsing, in a rush of rays.
      float r=length(p), ang=atan(p.y,p.x);
      float rush=step(.6,fract(r*3.-time*2.2+th(floor(ang*5.))*3.));
      col=mix(c1,c1*1.35+.1,rush*.5);
      float s=.8*side*(1.+.08*sin(time*6.));
      vec2 iq=p/s+.5; iq.y=1.-iq.y;
      float a=cellAt(${B('icon')},16.,floor(h2*16.),iq,g/s,gy2/s).a;
      col=mix(col,c2,a);
      if(aspect>1.4){
        float bw=aspect*.35;
        vec2 bq=(p-vec2(aspect*.3,0.))/vec2(bw,bw*.25)+.5; bq.y=1.-bq.y;
        vec2 bq2=(p+vec2(aspect*.3,0.))/vec2(bw,bw*.25)+.5; bq2.y=1.-bq2.y;
        col=mix(col,c2,cellAt(${B('brand')},4.,brandId,bq,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a+cellAt(${B('line')},4.,floor(h1*16.),bq2,g*vec2(1.,4.)/bw,gy2*vec2(1.,4.)/bw).a);
      }
    }
    // The cut in and out: a wipe across, and a flash as it comes.
    float diag=uv.x+uv.y*.4;
    float shown=step(diag,smoothstep(0.,.05,f)*1.5)*step(smoothstep(.95,1.,f)*1.5,diag);
    // Close by, the rows of lamps of a screen.
    vec2 cells=vec2(uv.x*aspect,uv.y)*90.;
    float fine=1.-smoothstep(.15,.45,max(fwidth(cells.x),fwidth(cells.y)));
    vec2 led=fract(cells);
    col*=1.-fine*.35*(1.-step(.18,led.x)*step(.18,led.y));
    col+=vec3(.5)*(1.-smoothstep(0.,.025,f));
    lit=mix(lit,col*mix(SCREEN_DAY,SCREEN_NIGHT,night),shown);
  }
}
`

// How bright a spot is by day and after dark (times its colour), and the
// share of screens that are video walls.
export const SCREEN = {day:1.3,night:1.25,video:.4}
// The square's best view (the crossing, looking south to the tower): the
// boards nearest it, by how much of the view each fills, stay pictures.
export const VIEW = {eye:[930,-15.5,-500],keep:6}
const KEEP = 8

let sheet = null, painted = null, kept = new Array(KEEP).fill(-9)
const theSheet = ctx => sheet ??= sheetLook(ctx)

// The material every screen of the square wears: the painted sheet and
// its play (times-screens.js), then the reels over it.
export function screenLook(ctx) {
  if (!painted || painted.width < 2) painted = paintAtlas(ctx.low ? .5 : 1) // release may shrink it to 1x1
  const atlas = new CanvasTexture(painted)
  atlas.minFilter = LinearMipmapLinearFilter
  atlas.anisotropy = ctx.low ? 2 : 8
  const finish = play+reel.replace(/SCREEN_DAY/g,SCREEN.day.toFixed(2)).replace(/SCREEN_NIGHT/g,SCREEN.night.toFixed(2))
    .replace(/VIDEO_SHARE/g,SCREEN.video.toFixed(2)).replace(/KEEP/g,KEEP)
  return ctx.material({name:'Times Square screens',side:FrontSide,map:theSheet(ctx).uniforms.card.value,finish,
    aerial:decls.replace(/KEEP/g,KEEP)+aerial,
    bendDecl:'attribute vec4 screen;\nvarying vec4 vScreen;',bend:'vScreen=screen;',
    opacity:1,transparent:false,depthWrite:true,alphaTest:0,uniforms:{atlas:{value:atlas},keep:{value:kept}}})
}

// Each screen as a rectangle in the world, from the geometry: its centre,
// its across and up directions with half sizes, its facing, its area, and
// the sheet's rectangle it starts on (for its colour).
export function rectangles(g) {
  const sa = g.getAttribute('screen'), pos = g.getAttribute('position'), nor = g.getAttribute('normal')
  const uv = g.getAttribute('uv'), kind = g.getAttribute('surface'), col = g.getAttribute('color')
  const by = new Map()
  for (let v = 0; v < pos.count; v++) {
    const id = Math.round(sa.getZ(v))
    if (id < 0) continue
    if (!by.has(id)) by.set(id,[])
    by.get(id).push(v)
  }
  const out = []
  for (const [id,vs] of by) {
    // The corners by their place in the screen.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, u0 = 1, u1 = 0, v0 = 1, v1 = 0
    const corner = {}
    for (const v of vs) {
      const sx = sa.getX(v), sy = sa.getY(v)
      corner[Math.round(sx)+','+Math.round(sy)] ??= [pos.getX(v),pos.getY(v),pos.getZ(v)]
      u0 = Math.min(u0,uv.getX(v)); u1 = Math.max(u1,uv.getX(v)); v0 = Math.min(v0,uv.getY(v)); v1 = Math.max(v1,uv.getY(v))
    }
    const a = corner['0,0'], b = corner['1,0'], d = corner['0,1']
    if (!a || !b || !d) continue
    const w = Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]), h = Math.hypot(d[0]-a[0],d[1]-a[1],d[2]-a[2])
    if (w < .5 || h < .5) continue
    const R = [(b[0]-a[0])/w,(b[1]-a[1])/w,(b[2]-a[2])/w], U = [(d[0]-a[0])/h,(d[1]-a[1])/h,(d[2]-a[2])/h]
    const v = vs[0]
    out.push({id,c:[a[0]+R[0]*w/2+U[0]*h/2,a[1]+R[1]*w/2+U[1]*h/2,a[2]+R[2]*w/2+U[2]*h/2],R,U,w,h,
      n:[nor.getX(v),nor.getY(v),nor.getZ(v)],kind:Math.round(kind.getX(v)),tint:[col.getX(v),col.getY(v),col.getZ(v)],
      cell:[u0,v0,u1,v1],bottom:Math.min(a[1],d[1])})
  }
  return out
}

// The boards that fill most of the best view.
export function keepers(list,{eye,keep} = VIEW) {
  return list.map(r => {
    const d = [r.c[0]-eye[0],r.c[1]-eye[1],r.c[2]-eye[2]], l = Math.hypot(...d)
    const facing = -(d[0]*r.n[0]+d[1]*r.n[1]+d[2]*r.n[2])/l
    return [r.w*r.h*Math.max(0,facing)/(l*l),r.id]
  }).sort((p,q) => q[0]-p[0]).slice(0,keep).map(([,id]) => id)
}

// The street under the screens after rain: their pictures mirrored in the
// standing water and their colours spilled on the paving and the road,
// strongest after dark. One quad over the square, drawn over the ground
// and under everything standing on it; no collider.
const BOX = [686,-578,1104,-420]
// The mirror's and the spill's strength by day and after dark, and how far
// a reflection is drawn out toward the viewer (in screen heights).
export const WET = {mirror:[.7,1.1],spill:[.08,.35],streak:2.5,lift:.3}
const MOST = 28
const wetVertex = /* glsl */`
varying vec3 vPoint;
void main(){
  vPoint=(modelMatrix*vec4(position,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*vec4(vPoint,1.);
}
`
const wetFragment = n => /* glsl */`
uniform vec4 rects[${3*n}];
uniform vec3 inks[${n}];
uniform float time, night;
varying vec3 vPoint;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec3 p=vPoint;
  vec3 v=p-cameraPosition;
  float dist=length(v);
  v/=dist;
  vec3 r=vec3(v.x,-v.y,v.z);
  // Standing water in the hollows, damp elsewhere; ripples break it.
  float pool=noise(p.xz*.09)*.6+noise(p.xz*.31)*.4;
  float wet=mix(.28,1.,smoothstep(.48,.6,pool));
  float ripple=noise(p.xz*2.1+vec2(time*.7,0.))-.5;
  r.xz+=ripple*.035*wet;
  float fres=.25+.75*pow(1.-abs(v.y),3.);
  vec3 mirror=vec3(0.), spill=vec3(0.);
  for(int i=0;i<${n};i++){
    vec4 a=rects[3*i], b=rects[3*i+1], c=rects[3*i+2];
    vec3 n=c.xyz;
    vec3 ink=inks[i]*(.82+.18*sin(time*(.7+.13*float(i))+float(i)));
    vec3 toC=a.xyz-p;
    float facing=dot(-toC,n);
    if(facing<=0.)continue;
    float dn=dot(r,n);
    if(dn<-.01){
      float t=dot(toC,n)/dn;
      vec3 hit=p+r*t-a.xyz;
      vec3 U=cross(n,b.xyz);
      vec2 q=vec2(dot(hit,b.xyz)/a.w,dot(hit,U)/b.w);
      // Blurred by the water, and drawn out toward the viewer in streaks
      // (below the screen's foot in the mirror is nearer the eye).
      float soft=.1+.015*t/a.w;
      float streak=.55+.45*noise(vec2(dot(p.xz,b.xz)*.9,float(i)));
      float down=1.+STREAK*streak;
      float box=(1.-smoothstep(1.-soft,1.+soft,abs(q.x)))*smoothstep(-down-.6,-down+.3,q.y)*(1.-smoothstep(.85,1.2,q.y));
      mirror+=ink*box*mix(1.,.55,smoothstep(-1.,-down,q.y));
    }
    float d2=dot(toC,toC);
    spill+=ink*(a.w*b.w*4.)*facing/sqrt(d2)/(d2+60.)*smoothstep(0.,6.,facing);
  }
  vec3 c=mirror*fres*wet*mix(MIRROR_DAY,MIRROR_NIGHT,night)+spill*mix(SPILL_DAY,SPILL_NIGHT,night)*(.6+.4*wet);
  c*=1.-smoothstep(170.,320.,dist);
#ifdef SHOW_WET
  c+=vec3(.6,0.,.6);
#endif
  gl_FragColor=vec4(c,1.);
}
`

// The haze: one quad a glow, turned to the eye on the card.
export const HAZE = {count:24,out:9,least:14,most:30,strength:[.03,.16]}
function hazeGeometry() {
  const n = HAZE.count, corner = new Float32Array(n*8), index = []
  const pos = new Float32Array(n*12)
  for (let i = 0; i < n; i++) {
    corner.set([-1,-1,1,-1,1,1,-1,1],8*i)
    for (let k = 0; k < 4; k++) pos[12*i+3*k+1] = i
    index.push(4*i,4*i+1,4*i+2,4*i,4*i+2,4*i+3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(pos,3))
  g.setAttribute('corner',new BufferAttribute(corner,2))
  g.setIndex(index)
  // Drawn wherever the square is (the glows are placed on the card).
  g.boundingSphere = new Sphere(new Vector3(890,20,-497),260)
  return g
}
const hazeVertex = n => /* glsl */`
uniform vec4 spots[${n}];
uniform vec3 inks[${n}];
attribute vec2 corner;
varying vec2 vCorner;
varying vec3 vInk;
varying float vNear;
void main(){
  int i=int(position.y+.5);
  vec4 s=spots[i];
  vec3 toEye=cameraPosition-s.xyz;
  float d=length(toEye);
  vec3 f=toEye/max(d,.001);
  vec3 r=normalize(cross(vec3(0.,1.,0.),f));
  vec3 u=cross(f,r);
  vec3 p=s.xyz+(r*corner.x+u*corner.y*1.3)*s.w;
  vCorner=corner;
  vInk=inks[i];
  vNear=smoothstep(s.w*.6,s.w*2.,d)*(1.-smoothstep(260.,420.,d));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`
const hazeFragment = /* glsl */`
uniform float night;
uniform vec2 strength;
varying vec2 vCorner;
varying vec3 vInk;
varying float vNear;
void main(){
  float r=dot(vCorner,vCorner);
  float a=(1.-smoothstep(0.,1.,r));
  a*=a;
  gl_FragColor=vec4(vInk*a*vNear*mix(strength.x,strength.y,night),1.);
}
`

// The pick of screens the street mirrors: the big ones low down.
function mirrored(list,n) {
  return list.filter(r => r.kind !== 15 && r.w*r.h > 12)
    .map(r => [r.w*r.h/(1+Math.max(0,r.bottom+19.2)/14),r]).sort((p,q) => q[0]-p[0]).slice(0,n).map(([,r]) => r)
}

// The mean colour of each screen's first picture (a flood its own colour).
function inksOf(list,canvas) {
  const small = document.createElement('canvas')
  small.width = small.height = 6
  const c = small.getContext('2d',{willReadFrequently:true})
  return list.map(r => {
    if (r.kind === 3 || !canvas) return r.tint
    const [u0,v0,u1,v1] = r.cell, W = canvas.width, H = canvas.height
    c.clearRect(0,0,6,6)
    c.drawImage(canvas,u0*W,(1-v1)*H,Math.max(1,(u1-u0)*W),Math.max(1,(v1-v0)*H),0,0,6,6)
    const d = c.getImageData(0,0,6,6).data
    let rr = 0, gg = 0, bb = 0
    for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i+1]; bb += d[i+2] }
    const k = 1/(255*36)
    // Lit pictures: their colour, saturated a little, as the light they throw.
    const m = [rr*k,gg*k,bb*k], g = (m[0]+m[1]+m[2])/3
    return m.map(x => Math.max(0,Math.pow(g+(x-g)*1.4,2.2)*1.6))
  })
}

// People sitting on the red stair, as the city's crowds seat them: a hidden
// mesh of seats (see traffic/people.js) [x, y, z, yaw, seat height].
export const STAIR = {x0:1024,x1:1062.5,z:-518.5,width:12,rise:6.5,steps:18,full:.85}
export function seats({x0,x1,z,width,rise,steps,full} = STAIR) {
  const list = []
  let k = 0
  for (let i = 1; i < steps; i++) for (let u = -width/2+.7; u < width/2-.5; u += .9) {
    k++
    if ((k*.618034+i*.37)%1 > full) continue
    const run = (x1-x0)/steps
    // Feet on one step, sitting on the edge of the next, facing down the flight.
    list.push([x0+run*i+.2,STREET+rise*i/steps,z+u+((k*.31)%1-.5)*.3,-Math.PI/2,rise/steps])
  }
  return list
}

// Where knots of people stand: on the plaza, a few to each block, side on
// to the nearest big screen. [x, y, z, yaw, how many] each.
export const KNOTS = {count:36,least:4,most:9}
export function knots(list,{count,least,most} = KNOTS) {
  const big = list.filter(r => r.w*r.h > 60 && r.bottom < 12)
  const out = []
  let seed = 7
  const rnd = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0)/4294967296
  for (let tries = 0; out.length < count && tries < 4000; tries++) {
    const x = 700+rnd()*390, z = -560+rnd()*125
    if (!inPlaza(x,z,-1.5) || out.some(([a,,b]) => Math.hypot(a-x,b-z) < 7)) continue
    let best = null, near = Infinity
    for (const r of big) { const d = Math.hypot(r.c[0]-x,r.c[2]-z); if (d < near) { near = d; best = r } }
    const yaw = best ? Math.atan2(best.c[0]-x,best.c[2]-z)+Math.PI/2 : rnd()*6.283
    out.push([x,STREET+.06,z,yaw,Math.round(least+rnd()*(most-least))])
  }
  return out
}

// The street's part: the wet ground's mirror and spill, and the seats.
export function street(screens) {
  const list = rectangles(screens)
  kept.splice(0,KEEP,...keepers(list),...new Array(KEEP).fill(-9))
  kept.length = KEEP
  // High enough over the paving to win the depth test at a glance down the
  // street; feet and kerbs below it only take its light.
  const y = STREET+WET.lift
  const [x0,z0,x1,z1] = BOX
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array([x0,y,z0, x0,y,z1, x1,y,z1, x1,y,z0]),3))
  g.setIndex([0,1,2,0,2,3])
  g.computeBoundingSphere()
  const wet = {geometry:g,shadow:false,material:ctx => {
    const n = ctx.low ? 14 : MOST
    const pick = mirrored(list,n)
    while (pick.length < n) pick.push(null)
    const inks = inksOf(pick.filter(Boolean),theSheet(ctx).uniforms.card.value.image)
    const rects = [], colours = []
    pick.forEach((r,i) => {
      if (!r) { rects.push(new Vector4(0,-999,0,1),new Vector4(1,0,0,1),new Vector4(0,0,0,0)); colours.push(new Vector3()); return }
      rects.push(new Vector4(...r.c,r.w/2),new Vector4(...r.R,r.h/2),new Vector4(...r.n,0))
      colours.push(new Vector3(...inks[i]))
    })
    // A capture build can mark the wet street to find it (?tswet).
    const show = typeof __CAPTURE__ !== 'undefined' && __CAPTURE__ && typeof location !== 'undefined' &&
      new URLSearchParams(location.search).has('tswet')
    const fragmentShader = wetFragment(n).replace('STREAK',WET.streak.toFixed(2))
      .replace('MIRROR_DAY',WET.mirror[0].toFixed(2)).replace('MIRROR_NIGHT',WET.mirror[1].toFixed(2))
      .replace('SPILL_DAY',WET.spill[0].toFixed(2)).replace('SPILL_NIGHT',WET.spill[1].toFixed(2))
    const m = new ShaderMaterial({name:'Times Square wet street',vertexShader:wetVertex,fragmentShader,defines:show ? {SHOW_WET:1} : {},
      transparent:true,depthWrite:false,blending:AdditiveBlending,
      uniforms:{rects:{value:rects},inks:{value:colours},time:ctx.u.time,night:ctx.u.night}})
    return m
  }}
  // The light in the air after dark: a soft glow before each big screen,
  // in its colour, faded as the eye comes into it.
  const haze = {geometry:hazeGeometry(),shadow:false,material:ctx => {
    const pick = mirrored(list,HAZE.count)
    const inks = inksOf(pick,theSheet(ctx).uniforms.card.value.image)
    const spots = [], colours = []
    pick.forEach((r,i) => {
      const size = Math.min(HAZE.most,Math.max(HAZE.least,Math.max(r.w,r.h)*.9))
      spots.push(new Vector4(r.c[0]+r.n[0]*HAZE.out,r.c[1],r.c[2]+r.n[2]*HAZE.out,size))
      colours.push(new Vector3(...inks[i]))
    })
    while (spots.length < HAZE.count) { spots.push(new Vector4(0,-999,0,0)); colours.push(new Vector3()) }
    return new ShaderMaterial({name:'Times Square haze',vertexShader:hazeVertex(HAZE.count),fragmentShader:hazeFragment,
      transparent:true,depthWrite:false,blending:AdditiveBlending,
      uniforms:{spots:{value:spots},inks:{value:colours},night:ctx.u.night,strength:{value:new Vector2(...HAZE.strength)}}})
  }}
  // The seats: never drawn, read by the crowd.
  const s = seats()
  const mesh = new InstancedMesh(new BufferGeometry(),new MeshBasicMaterial({visible:false}),s.length)
  mesh.name = 'Times Square red stair · seats'
  const M = new Matrix4(), Q = new Quaternion(), up = new Vector3(0,1,0)
  s.forEach(([x,y,z,yaw,h],i) => mesh.setMatrixAt(i,M.compose(new Vector3(x,y,z),Q.setFromAxisAngle(up,yaw),new Vector3(1,h,1))))
  mesh.frustumCulled = false
  // Knots of people standing about on the plaza, turned to the screens.
  const k = knots(list)
  const knot = new InstancedMesh(new BufferGeometry(),mesh.material,k.length)
  knot.name = 'Times Square plaza · gather'
  k.forEach(([x,y,z,yaw,n],i) => knot.setMatrixAt(i,M.compose(new Vector3(x,y,z),Q.setFromAxisAngle(up,yaw),new Vector3(1,n,1))))
  knot.frustumCulled = false
  return [wet,haze,mesh,knot]
}

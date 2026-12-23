import {
  BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage,
  Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Sphere, Vector3
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Batch, rng } from '../batch.js'
import { annex, grid, halfRoad, mills, underPark, walkY } from './map.js'
import { phase } from './fleet.js'

const pi = Math.PI
const ink = { kind:'iron', color:0x25243a }
const slate = { kind:'iron', color:0x414657 }
const tin = { kind:'zinc', color:0xb6b4b4 }
const gold = { kind:'paint', color:0xf6a324 }
const orange = { kind:'paint', color:0xbf5c1e }
const curb = { kind:'paint', color:0x195254 }
const glint = { kind:'zinc', color:0xffdfc3, glow:.25 }

// The street index follows grid(true), from the river inland.
const avenueNames = [
  'Tanner', 'Flax', 'Larkspur', 'Arrow', 'Dyer', 'Gable', 'Tidal',
  'Riveter', 'Ferris', 'Tin Mill', 'Galley', 'Marlowe',
  'Riving', 'Vale', 'March', 'Cameo', 'Laurel',
  'Silk', 'Griffin', 'Sycamore', 'Compass', 'Emery', 'Reed', 'Pennant'
]
const streets = [
  ...avenueNames.map(name=>name+' Av'),
  'Pilots Walk', 'Trestle St', 'Cordage St', 'Inkman St', 'Raisin St',
  'Kingfisher Pl', 'Sumac St', 'Glass St', 'Finch St', 'Meridian St',
  'Copper St', 'Quarry St', 'Atlas St', 'Twine St', 'Herring St',
  'Locket St', 'Prism St', 'Eider St', 'Sundial Pl',
  'Lantern St', 'Orrery St', 'Heron St', 'Ledger St', 'Marigold St', 'Parapet St'
]
// The inland street names fill two more lines below the original sheet.
const atlasW=768, atlasH=1108, firstSheet=43
const signX=row=>(row<firstSheet?row:row-firstSheet)%3*256
const signY=row=>row<firstSheet?Math.floor(row/3)*42:1024+Math.floor((row-firstSheet)/3)*42

function crossingIcons(c) {
  const hand=[[4.5,6,4.5,14,1.17],[7.5,3,7.5,12,1.17],[10.5,2,10.5,12,1.19],
    [13.5,3,13.5,12,1.17],[9.5,13,11,16,5.65],[14,16,19,10,1.58]]
  const step=[[14,3,14,3,2.26],[12,8.5,10.5,13.3,1.93],[11,8,8,9,1.16],
    [8,9,6,12,1.18],[13,8,15,11,1.16],[15,11,19,12,1.24],
    [11,13.4,15,17,1.55],[15,17,17,21,1.48],[10,14,8,18,1.45],[8,18,3,20,1.43]]
  for(const [offset,strokes,lit] of [[520,hand,'#ff692e'],[644,step,'#c2ffe0']]) {
    c.fillStyle='#111023'
    c.fillRect(offset-3,646,118,118)
    for(let y=0;y<24;y++)for(let x=0;x<24;x++) {
      const active=strokes.some(([u,v,a,b,r])=>{
        const dx=a-u,dy=b-v
        const t=Math.min(1,Math.max(0,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy+.001)))
        return (x-u-dx*t)**2+(y-v-dy*t)**2<r*r
      })
      c.fillStyle=active?lit:'#242136'
      c.fillRect(offset+8+x*4,657+y*4,3.5,3.5)
    }
  }
}

// Small local notices, screen-printed in two inks on cheap coloured stock.
// The slots to the right of the service door fit four more sheets.
const flyerX=i=>i<4?5+122*i:519+i%2*121
const flyerY=i=>i<4?646:775+Math.floor((i-4)/2)*123
function scraps(c,text) {
  const random=rng(231)
  const flyers=[
    ['LOST CAT','ANSWERS TO BITS','#fff0c6','#312b4b','#f5673c'],
    ['LOFT SALE','4TH FLOOR • SAT','#b1ded0','#293755','#cd4c42'],
    ['BLUE HOUR','JAZZ • FRI + SAT','#32214c','#fca782','#7bd8ca'],
    ['NITE RIDE','TRESTLE • 8 PM','#ffd375','#44274c','#e23c49'],
    ['PIER NINE','HIRING • DOCK 3','#cd482e','#242339','#ffca63'],
    ['SEED SWAP','SUN • 10 TO 2','#3a655a','#ffe587','#ff9462'],
    ['INK FAIR','BOOKS & ZINES','#edd9b1','#363048','#ed4c40'],
    ['STARGAZE','DOME • 9 PM','#304374','#fce2a8','#6bd7d7']
  ]
  function dot(x,y,r,color) {
    c.fillStyle=color
    c.beginPath();c.arc(x,y,r,0,pi*2);c.fill()
  }
  function path(color,width,...xy) {
    c.beginPath()
    for(let i=0;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1])
    if(width) {
      c.lineWidth=width
      c.strokeStyle=color
      c.stroke()
    }else {
      c.fillStyle=color
      c.fill()
    }
  }
  for(const [i,[title,line,paper,ink,pop]] of flyers.entries()) {
    c.save()
    c.translate(flyerX(i),flyerY(i))
    c.beginPath()
    c.moveTo(2,5);c.lineTo(103,1);c.lineTo(102,88)
    for(let j=10;j>=0;j--)c.lineTo(j*10,91+17*random())
    c.closePath()
    c.clip()
    c.fillStyle=paper;c.fillRect(0,0,106,112)
    text(title,52,23,20,90,ink)
    if(!i) {
      // One nicked ear, mismatched eyes, lost behind the bakery.
      dot(55,47,22,pop)
      path(ink,0,32,30,45,39,61,38,75,28,72,56,54,66,34,56)
      for(const x of [43,62]) {
        dot(x,49,4.5,x===43?paper:pop)
        dot(x+1,48,1.8,ink)
      }
      path(paper,0,49,54,56,54,52,58)
      for(const s of [-1,1])for(const y of [51,57])path(ink,1.6,52+s*17,55,52+s*34,y)
    }else if(i===1) {
      dot(37,46,17,pop)
      path(ink,0,13,42,25,29,45,31,51,43)
      path(ink,3,31,42,31,63,20,63,43,63)
      path(ink,0,44,46,75,46,75,64,44,64)
      path(pop,0,76,46,89,39,89,57,76,64)
      path(ink,0,44,44,57,38,88,38,75,44)
      path(paper,2,54,51,63,51)
    }else if(i===2) {
      dot(48,47,21,pop);dot(48,47,15,paper);dot(48,47,6,ink)
      dot(48,47,2,paper)
      path(ink,4,71,29,85,36,64,56)
      path(ink,6,69,52,59,61)
      for(let y=0;y<3;y++)path(ink,2,13,46+5*y,29-3*y,46+5*y)
    }else if(i===3) {
      for(const x of [32,74]) {
        dot(x,54,13,ink);dot(x,54,10,paper)
      }
      path(pop,3,32,54,44,38,66,38,50,54,32,54,50,54,39,32)
      path(ink,3,35,32,45,32)
      path(ink,3,74,54,63,29,73,29,76,34)
      for(let y=0;y<3;y++)path(pop,2,7,35+4*y,27-5*y,35+4*y)
    }else if(i===4) {
      dot(67,47,20,pop)
      path(ink,5,12,64,93,64)
      path(ink,3,27,64,30,30,41,64,30,38,74,31,31,45)
      path(ink,2,69,33,69,50)
      path(ink,0,62,47,76,47,76,56,62,56)
    }else if(i===5) {
      for(const [x,y] of [[28,45],[54,37],[77,49]]) {
        path(ink,2,x,y,50,67)
        for(let k=0;k<5;k++)dot(x+7*Math.sin(k*1.257),y+7*Math.cos(k*1.257),5,k===2?ink:pop)
        dot(x,y,5,ink)
      }
    }else if(i===6) {
      path(pop,0,12,34,49,41,87,29,89,57,51,67,14,60)
      path(ink,0,19,29,49,37,51,65,19,55,19,29)
      path(ink,0,51,37,82,25,82,51,53,65)
      path(paper,2,27,37,43,42,27,43,43,48)
      path(paper,2,59,42,77,35,59,48,77,41)
    }else {
      dot(71,42,16,pop)
      path(paper,4,24,48,49,41)
      path(ink,10,32,45,60,35)
      path(ink,3,31,62,43,42,58,65,43,42,44,65)
      for(const [x,y] of [[20,31],[84,60],[56,28]]) {
        path(ink,2,x-4,y,x+4,y);path(ink,2,x,y-4,x,y+4)
      }
    }
    text(line,52,79,11,86,ink)
    path(ink,1,6,82,96,82)
    for(let x=9;x<94;x+=11) {
      path(ink,2,x,85,x,94+random()*8)
      path(ink,1,x+3,85,x+3,96)
      c.clearRect(x+6,86,2,27)
    }
    for(let j=0;j<48;j++) {
      c.fillStyle=random()<.55?'#28244259':'#fff2ca96'
      c.fillRect(random()*105,random()*102,random()*10,1+random())
    }
    c.restore()
  }
}

function enamel() {
  const image = document.createElement('canvas')
  image.width=atlasW
  image.height=atlasH
  const c=image.getContext('2d',{willReadFrequently:true})
  const white='#fff6db'
  function text(label,x,y,h,w,color=white) {
    c.font='bold '+h+'px Arial,sans-serif'
    c.fillStyle=color
    c.textAlign='center'
    c.fillText(label,x,y,w)
  }
  function rectangle(x,y,w,h,color) {
    c.fillStyle=color
    c.fillRect(x,y,w,h)
  }
  const random=rng(8131)
  for(const [i,name] of streets.entries()) {
    const avenue=i<avenueNames.length
    c.setTransform(2/3,0,0,42/64,signX(i)-128/3,signY(i))
    rectangle(64,0,384,64,avenue?'#096c5e':'#117969')
    rectangle(81,4,350,56,white)
    rectangle(83,6,346,52,avenue?'#167568':'#147d67')
    const at=name.lastIndexOf(' ')
    text(name.slice(0,at),228,46,47,238)
    text(name.slice(at+1),382,40,33,59)
    rectangle(358,45,49,2,white)
    for(const x of [93,419]) {
      rectangle(x-2,30,5,6,'#154144')
      rectangle(x-2,29,4,3,'#acd7bd')
    }
    // Rust weeps from a few bolts. The top edge takes the worst chips.
    for(let j=0;j<18;j++) {
      const x=82+338*random(), edge=j%3?5:59
      rectangle(x,edge+random()*3,random()*6,random()*3,'#393b44a0')
      rectangle(x+1,random()*57+4,random()*8,random()*1.7,'#ffeacd66')
    }
    if(i%3!==1) {
      const x=i%2?92:418
      rectangle(x-1,35,3,9,'#7c3933b0')
      rectangle(x,39,1,12,'#c063317a')
    }
  }
  c.resetTransform()

  // Stop sign in the lower left, curb regulations and a service plate at right.
  const red='#ed3b2e',green='#165951'
  function octagon(r,color) {
    c.fillStyle=color
    c.beginPath()
    for(let i=0;i<8;i++){
      const a=(i+.5)*pi/4
      c.lineTo(128+Math.sin(a)*r,896+Math.cos(a)*r)
    }
    c.closePath()
    c.fill()
  }
  octagon(132,white)
  octagon(124,red)
  text('STOP',128,925,86,206)
  rectangle(270,773,156,238,white)
  rectangle(272,775,152,107,red)
  text('NO',348,820,48,120)
  text('STANDING',348,852,31,134)
  text('2',305,956,78,48,green)
  text('HOUR',373,931,30,81,green)
  text('PARKING',373,954,23,81,green)
  text('EXCEPT SUNDAY',348,983,23,139,green)
  for(const [x,y,s,color] of [[294,867,1,white],[402,995,-1,green]]) {
    rectangle(x,y-3,103*s,6,color)
    c.beginPath()
    c.moveTo(x,y-9)
    c.lineTo(x-14*s,y)
    c.lineTo(x,y+9)
    c.fill()
  }
  rectangle(437,777,70,110,'#23334b')
  rectangle(442,782,60,59,'#ddad44')
  rectangle(445,784,33,2,'#fff6da')
  rectangle(442,844,60,1,'#778183')
  for(const x of [441,503])for(const y of [781,883]) {
    rectangle(x-2,y-1,4,4,'#070921')
    rectangle(x-1,y-2,3,3,'#e0cdb2')
  }
  // Individual stencilled serials. The adjacent strip is bare steel,
  // flecks of primer and two generations of grubby adhesive.
  for(let i=0;i<10;i++)text(String(i),276+30*i,622,36,27,'#ffffff')
  for(let i=0;i<72;i++) {
    const x=569+186*random(), y=598+21*random()
    const color=['#332535','#9d4026','#f89847','#e2dbcb','#686371'][i%5]
    rectangle(x,y,3+24*random(),1+3*random(),color)
  }
  rectangle(574,603,181,7,'#e9d9b688')
  rectangle(583,610,134,2,'#48343a')
  // Chipped kerb-side paint and stamped vents on the rear service door.
  rectangle(436,895,72,126,'#e68a24')
  rectangle(439,898,66,5,'#fbaa2c')
  for(let i=0;i<4;i++) {
    rectangle(450,907+6*i,46,4,'#ffc656')
    rectangle(448,906+6*i,47,3,'#803a29')
  }
  for(let i=0;i<43;i++) {
    const x=437+68*random(), y=901+114*random()
    rectangle(x,y,1+2*random(),random()*4,'#a84a1c7b')
  }
  rectangle(448,974,44,23,'#99513c')
  rectangle(446,972,44,23,'#4b3941')
  text('E 9',468,987,11,32)
  rectangle(453,989,29,2,'#d3b17a')
  crossingIcons(c)
  scraps(c,text)
  rectangle(485,653,26,96,'#ffffff')
  const map=new CanvasTexture(image)
  map.anisotropy=4
  return map
}

function decal(b,x,y,z,w,h,u,v,a,d,style={kind:'paper',color:0xffffff,glow:.16}) {
  const l=x-w/2,r=x+w/2,t=y+h/2,f=y-h/2
  const s0=u/atlasW,s1=(u+a)/atlasW,t0=1-(v+d)/atlasH,t1=1-v/atlasH
  b.quad([l,f,z],[r,f,z],[r,t,z],[l,t,z],style,
    [[s0,t0],[s1,t0],[s1,t1],[s0,t1]])
}

const bladeW=1.92
function blade(b,y) {
  b.box(-bladeW*.41,y,.135,bladeW,.36,.052,curb)
  b.box(0,y,.111,.1,.44,.092,slate)
}

function lettering(print,row,y) {
  // Each blade names the street parallel to its long edge.
  for(const side of [0,pi]) {
    print.push(-bladeW*.41,y,.135,side)
    decal(print,0,0,.036,bladeW,.36,signX(row)+9,signY(row)+1,238,40)
    print.pop()
  }
}

function square(b,y0,y1,r0,r1,style) {
  const corners=[[1,1],[1,-1],[-1,-1],[-1,1]]
  const at=(i,y,r)=>[corners[i%4][0]*r,y,corners[i%4][1]*r]
  for(let i=0;i<4;i++)b.quad(at(i,y0,r0),at(i+1,y0,r0),at(i+1,y1,r1),at(i,y1,r1),style)
  b.quad(at(0,y1,r1),at(1,y1,r1),at(2,y1,r1),at(3,y1,r1),style)
}

const steel={kind:'zinc',color:0xffffff}
function mast(b,detail,h) {
  square(b,.008,.49,.26,.18,steel)
  b.rod([0,.47,0],[0,h,0],.121,steel,8,.078,false)
  square(detail,0,.102,.285,.281,slate)
  square(detail,.448,.533,.205,.191,slate)
  detail.rod([0,.536,0],[0,.596,0],.142,tin,8,.138,false)
  // The cast access door follows the taper of the shoe.
  detail.quad([-.112,.145,.249],[.102,.145,.249],[.086,.397,.208],[-.09,.397,.208],slate)
  detail.push(new Matrix4().makeRotationX(-.161).setPosition(-.003,.271,.23))
  // Three punched louvers with turned-up lower edges.
  for(const y of [-.081,-.059,-.037]) {
    detail.quad([-.071,y,.002],[.071,y,.002],[.069,y+.013,.002],[-.069,y+.013,.002],ink)
    detail.quad([-.072,y,.004],[.072,y,.004],[.067,y+.004,.009],[-.067,y+.004,.009],tin)
  }
  for(const x of [-.072,.072])for(const y of [-.103,.102]) {
    detail.quad([x-.009,y,.003],[x,y-.009,.003],[x+.009,y,.003],[x,y+.009,.003],ink)
    detail.tri([x-.008,y,.005],[x+.007,y+.002,.005],[x,y+.007,.006],glint)
  }
  // Faded lightning stencil. The broken corner exposes the undercoat.
  detail.tri([-.055,.002,.003],[.055,.002,.003],[.004,.092,.003],0xe49d4b)
  detail.tri([.011,.072,.005],[-.019,.034,.005],[.002,.034,.005],ink)
  detail.tri([-.012,.012,.005],[.019,.046,.005],[.001,.046,.005],ink)
  detail.tri([.036,.016,.005],[.055,.002,.005],[.033,.002,.005],slate)
  detail.pop()
  for(const x of [-.157,.157]) {
    detail.tri([x,.17,.246],[x+.018,.17,.246],[x*.85,.408,.207],tin)
  }
  // The serial plate is mounted on a shallow welded pad.
  detail.box(0,1.38,.098,.122,.194,.048,slate)
  detail.rod([0,1.08,0],[0,1.136,0],.129,ink,8,.129,false)
  detail.rod([0,1.137,0],[0,1.149,0],.129,tin,8,.123,false)
  // Shallow ribs moulded into the iron shoe. A warm reflection and
  // its much darker seam are painted separately.
  for(let i=0;i<4;i++) {
    detail.push(0,0,0,pi*i/2)
    detail.quad([.165,.105,.256],[.198,.105,.256],[.15,.448,.197],[.12,.448,.197],slate)
    detail.tri([.197,.114,.258],[.207,.114,.258],[.151,.442,.202],glint)
    detail.pop()
  }
}

function notices(b,{wear,regulation,zone,id}) {
  decal(b,0,1.38,.125,.117,.189,437,777,70,110)
  const district=zone?.[6]??0
  const stamp=(x,y,w,h,d,color)=>decal(b,x,y,.126,w,h,262+30*d,593,28,36,
    {kind:'paper',color,glow:.13})
  stamp(-.022,1.414,.042,.071,3,0x493445)
  stamp(.022,1.414,.042,.071,district,0x493445)
  for(let i=0,n=id+1027;i<4;i++,n=Math.floor(n/10)) {
    stamp((1.5-i)*.023,1.321,.023,.038,n%10,0xfff7dc)
  }
  if(wear>.24) {
    // Scratches follow the rings where an old bike lock or placard sat.
    b.push(0,0,0,2+wear*8)
    const y=.86+.29*Math.sin(wear*93)
    const p=(a,v)=>[.126*Math.sin(a),y+v*.086+.012*a,.126*Math.cos(a)]
    const uv=(j,v)=>[(569+j*47)/atlasW,1-(628-34*v)/atlasH]
    for(let j=0;j<4;j++) {
      const a=j*.65-1.3,d=a+.65
      b.quad(p(a,0),p(d,0),p(d,1),p(a,1),{kind:'paper',color:0xffffff},
        [uv(j,0),uv(j+1,0),uv(j+1,1),uv(j,1)])
    }
    b.pop()
  }
  if(regulation) {
    b.box(0,2.68,.132,.46,.693,.042,slate)
    decal(b,0,2.68,.163,.456,.69,270,773,156,238)
  }
  if(wear<.46)return
  const copy=wear<.66?Math.floor((wear-.46)*40):district
  const y=wear>.83?.681:1.66+.146*Math.cos(wear*27)
  b.push(0,0,0,wear*13)
  // Wrap a cutout around the faceted shaft and leave torn edges.
  const radius=y<1?.127:.121
  const p=(a,v)=>[radius*Math.sin(a),y+v*.288+.021*a,radius*Math.cos(a)]
  for(let j=0;j<4;j++) {
    const a=-1+j*.5,d=a+.5
    const uv=(k,v)=>[(flyerX(copy)+k*26)/atlasW,1-(flyerY(copy)+112-v*112)/atlasH]
    b.quad(p(a,0),p(d,0),p(d,1),p(a,1),{kind:'paper',color:0xffffff,glow:.125},
      [uv(j,0),uv(j+1,0),uv(j+1,1),uv(j,1)])
  }
  b.pop()
}

// The broad face and narrow rim are separate facets so a single glint
// can travel unbroken around the bend even far down the block.
function sweep(b,far,keys) {
  const skin=[steel,{...tin,glow:.23},steel,slate,ink,slate]
  const ring=[[0,1],[.81,.64],[1,-.38],[.39,-1],[-.77,-.69],[-.85,.54]]
  let last
  for(const [x,y,angle,r] of keys) {
    const points=ring.map(([v,w])=>[x+r*v*Math.sin(angle),y+r*v*Math.cos(angle),r*w])
    if(last) {
      for(let i=0;i<ring.length;i++) {
        const j=(i+1)%ring.length
        b.quad(last[i],points[i],points[j],last[j],skin[i])
      }
      // At a distance the arm is about one pixel wide. Keep both its
      // plan and profile contours, so it also reads from above.
      for(const i of [0,2]) {
        const j=i+3
        far.quad(last[i],points[i],points[j],last[j],steel)
      }
    }
    last=points
  }
}

function cobra(b,detail) {
  // Asymmetric die-cast shell, bright gasket, prismatic drop glass.
  const outline=[[-.5,.08],[-.39,.221],[-.06,.263],[.38,.154],
    [.43,-.115],[-.012,-.258],[-.38,-.202],[-.5,-.06]]
  function layer(y,w,d,offset=0) {
    return outline.map(([x,z])=>[x*w+offset,y,z*d])
  }
  function bevel(a,d,style) {
    for(let i=0;i<8;i++)b.quad(a[i],a[(i+1)%8],d[(i+1)%8],d[i],style)
  }
  const cap=layer(.155,.73,.66), rim=layer(.062,1,1)
  const lip=layer(-.05,1.015,1.025),lens=layer(-.088,.779,.89,-.049)
  bevel(cap,rim,tin)
  bevel(rim,lip,slate)
  bevel(lip,lens,ink)
  b.quad(cap[0],cap[2],cap[4],cap[6],tin)
  for(let i=0;i<8;i++) {
    if(!(i%2))b.tri(cap[i],cap[i+1],cap[(i+2)%8],tin)
    b.tri(lens[i],lens[(i+1)%8],[-.129,-.203,0],{color:0xffffff,kind:'light',glow:1.87})
    detail.quad(lip[i],lip[(i+1)%8],
      [lip[(i+1)%8][0],-.024,lip[(i+1)%8][2]],
      [lip[i][0],-.024,lip[i][2]],{color:0xffffff,kind:'paint',glow:.63})
  }
  detail.box(.191,.165,0,.16,.066,.157,ink)
  detail.rod([.191,.194,0],[.191,.25,0],.064,0x50688c,6,.066)
  detail.tri([-.321,.167,-.048],[-.21,.167,.089],[.041,.167,-.084],glint)
}

// The instance matrices scale these two master shapes to the curb.
// Profile offsets for rigid components are restored in the vertex stage.
const hook={reach:3.92,y:8.53}
const span={reach:7.12,y:5.59}
export function lamp(b,detail,far) {
  const x=-hook.reach,y=hook.y,drop=2.13,shoulder=y-drop
  mast(b,detail,shoulder)
  sweep(b,far,[
    [0,shoulder-.08,pi/2,.092],
    [x*.013,shoulder+.251*drop,1.334,.088],
    [x*.062,shoulder+.481*drop,1.017,.083],
    [x*.149,shoulder+.687*drop,.672,.08],
    [x*.269,shoulder+.835*drop,.425,.077],
    [x*.424,shoulder+.93*drop,.22,.074],
    [x*.702,y-.022,.042,.066],
    [x+.25,y,0,.058]
  ])
  detail.rod([0,shoulder-.117,0],[.003,shoulder+.034,0],.11,slate,8,.106,false)
  detail.rod([x+.37,y,0],[x+.57,y-.01,0],.091,steel,6,.077,false)
  b.push(x,y,0)
  detail.push(x,y,0)
  cobra(b,detail)
  b.pop()
  detail.pop()
  far.rod([0,0,0],[0,shoulder,0],.145,steel,4,.093,false)
  far.box(x,y+.047,0,.908,.182,.44,tin)
  far.quad([x-.406,y-.073,.189],[x+.262,y-.073,.189],
    [x+.262,y-.073,-.189],[x-.406,y-.073,-.189],{kind:'light',color:0xffffff,glow:1.65})
}

function signalHead(b,detail) {
  b.box(0,0,-.159,.393,1.049,.264,orange)
  b.box(0,0,-.043,.425,1.061,.072,gold)
  detail.box(0,0,-.286,.323,.98,.056,gold)
  detail.box(.184,0,-.162,.067,1.036,.054,0xdd781f)
  for(let k=0;k<3;k++) {
    const y=.32*(1-k)
    // The dark recess remains in place when the corresponding light goes out.
    const point=(a,r,z)=>[Math.cos(a)*r,y+Math.sin(a)*r,z]
    const lens=[0x512932,0x463335,0x18383f][k]
    for(let i=0;i<12;i++) {
      const a=i*pi/6,c=(i+1)*pi/6
      b.tri([0,y,0],point(a,.124,0),point(c,.124,0),lens)
      detail.quad(point(a,.124,0),point(a,.153,-.004),point(c,.153,-.004),point(c,.124,0),ink)
    }
    // Visor swept farther forward at the brow. The open lower edge
    // affords a long sightline from street level.
    for(let i=-1;i<7;i++) {
      const a=i*pi/6,c=(i+1)*pi/6
      const brow=t=>point(t,.145,.094+.123*Math.max(0,Math.sin(t)))
      b.quad(point(a,.148,-.012),point(c,.148,-.012),brow(c),brow(a),i===2?gold:orange)
    }
    detail.tri(point(-.42,.113,.004),point(-1.78,.111,.004),point(-1.09,.104,.004),
      k===2?0x477076:0x926052)
    for(const sign of [-1,1])detail.quad([sign*.176,y-.056,0],[sign*.204,y-.056,0],
      [sign*.204,y+.052,0],[sign*.176,y+.052,0],sign===1?slate:0xffcf65)
    if(k)detail.quad([-.205,y+.152,0],[.205,y+.152,0],[.205,y+.166,0],[-.205,y+.166,0],orange)
  }
}

export function signal(b,detail,far) {
  const y=span.y
  const top=y+.784,foot=top-1.23
  mast(b,detail,top+.204)
  const arm=-span.reach
  sweep(b,far,[
    [0,foot,.32,.111],
    [arm*.134,foot+(top-foot)*.263,.292,.104],
    [arm*.287,foot+(top-foot)*.516,.236,.096],
    [arm*.492,foot+(top-foot)*.763,.169,.088],
    [arm*.718,foot+(top-foot)*.935,.093,.078],
    [arm+.244,top-.009,.027,.068],
    [arm-.131,top,0,.062]
  ])
  b.rod([0,top+.129,0],[arm+.331,top+.021,0],.018,tin,3,.014,false)
  // The pale yoke reads against dark asphalt in a descending view.
  b.box(arm,top-.14,0,.143,.307,.124,{...tin,glow:.31})
  detail.box(arm,top-.236,0,.227,.072,.18,orange)
  detail.box(arm-.13,top,0,.021,.113,.108,ink)
  for(const h of [top+.074,foot-.103]) {
    detail.rod([0,h,0],[0,h+.124,0],.117,slate,8,.113,false)
  }
  detail.rod([0,top+.181,0],[0,top+.273,0],.103,tin,8,.073)
  // Breakout loop from the terminal clamp to the top of the case.
  detail.box(arm+.185,top,0,.108,.199,.17,slate)
  const cable=[[.195,.072,.023],[.284,-.197,.041],[.259,-.341,.009],[.143,-.421,.003]]
  for(let j=1;j<cable.length;j++) {
    const p=([x,y,z])=>[x+arm,y+top,z]
    detail.rod(p(cable[j-1]),p(cable[j]),.022,ink,4,.022,false)
  }
  b.push(arm,y,.145)
  detail.push(arm,y,.145)
  signalHead(b,detail)
  b.pop()
  detail.pop()
  blade(b,3.856)
  // Pedestrian repeater and elbows clamped to the post below the blades.
  b.box(.406,2.802,.031,.525,.566,.267,orange)
  b.box(.406,2.802,.16,.567,.595,.078,slate)
  for(const s of [-1,1]) {
    b.box(.188,2.802+s*.173,.022,.325,.051,.056,slate)
    detail.rod([0,2.773+s*.173,0],[0,2.838+s*.173,0],.13,tin,7,.13,false)
  }
  detail.box(.406,3.091,.236,.582,.033,.185,ink)
  detail.box(.406,3.112,.238,.582,.019,.196,0xe49139)
  detail.box(.405,2.523,.214,.56,.019,.083,slate)
  detail.box(.405,2.802,-.109,.418,.468,.035,0xda7a22)
  for(let i=0;i<3;i++) {
    const y=2.897+i*.036
    detail.quad([.25,y,-.13],[.56,y,-.13],[.56,y+.021,-.14],[.25,y+.021,-.14],0xb75f22)
  }
  for(const x of [.133,.68]) {
    detail.tri([x,3.086,.205],[x,3.086,.336],[x,2.842,.205],ink)
  }
  far.rod([0,0,0],[0,top+.204,0],.145,steel,4,.093,false)
  far.box(arm,y,0,.442,1.086,.371,orange)
  far.quad([arm-.176,y-.47,.187],[arm+.176,y-.47,.187],
    [arm+.176,y+.47,.187],[arm-.176,y+.47,.187],ink)
  far.quad([arm-.074,top-.27,0],[arm+.074,top-.27,0],[arm+.074,top,0],[arm-.074,top,0],tin)
  far.quad([-1.64,3.68,.124],[.14,3.68,.124],[.14,4.03,.124],[-1.64,4.03,.124],curb)
}

function signalSigns(b,reach,y,row,offset) {
  b.push(-reach,y,-.175,pi)
  decal(b,0,0,0,.309,.967,436,895,72,126)
  b.pop()
  lettering(b,row,3.856)
  // The sign shader decodes the same phase supplied to the traffic.
  const stamp=((offset%30+30)%30)/30
  decal(b,.406,2.802,.211,.484,.476,520,649,112,112,
    {kind:'light',glow:1.53,color:[stamp,0,0]})
}

function stop(b) {
  b.box(0,1.695,0,.079,3.39,.067,slate)
  b.push(new Matrix4().makeRotationZ(pi/8).setPosition(0,2.492,0))
  b.rod([0,0,-.042],[0,0,.043],.487,tin,8)
  b.pop()
  decal(b,0,2.492,.057,.935,.935,2,770,252,252)
  blade(b,3.213)
  lettering(b,avenueNames.length,3.213)
}

// Two coats of metal, warm and cool bulbs, share of cool bulbs and the
// bend of the neck, then the district code printed on plates and flyers.
const finishes = {
  mill:   [0x846156,0x54434b,0xffae58,0xe4d9cd,.07,-.35,4],
  courts: [0x507571,0x47595f,0xffd493,0xd5e6ee,.21,.41,1],
  hotel:  [0xb28754,0x755055,0xffbf65,0xffdfaa,.08,.32,2],
  glass:  [0x9da7a8,0x526578,0xffdfbd,0xa4deff,.83,-.43,3],
  garden: [0x48827a,0x415b60,0xffde91,0xbcf5eb,.29,.55,5],
  press:  [0x864d46,0x4e4049,0xffbc70,0xcde4e7,.11,.48,6],
  mint:   [0x956f52,0x62727c,0xffda84,0xf5eed5,.27,.12,2],
  campus: [0x4b796c,0x344754,0xffcb79,0xa2e8ef,.33,.63,7]
}

function district(k,j,borough) {
  if(borough) {
    if(j>=8)return k<=-3?finishes.press:k<=4?finishes.mint:finishes.campus
    return k<0?finishes.mill:finishes.garden
  }
  if(j>=4)return k<=-2?finishes.courts:k>=2?finishes.glass:finishes.hotel
  if(k<=-3)return finishes.mill
  if(k>=3)return finishes.garden
  return null
}

function stay(b,zone,reach,y,metal) {
  if(!zone || zone===finishes.glass)return
  const curve=zone[5],toe=.685*y+curve
  // Meet the curved head at the station 42.4% along the reach.
  const rise=.98252*y+.569*curve-toe
  const p=(u,v)=>[-.424*reach*u,toe+rise*v,0]
  const cast={kind:'iron',color:metal}
  const rod=(a,c,r=.038,color=cast)=>b.rod(a,c,r,color,4,r,false)
  if(zone===finishes.mill) {
    rod(p(0,0),p(1,1),.049,slate)
    rod(p(.25,.25),p(0,.132),.03,0xb57a4e)
    rod(p(0,.09),p(0,.16),.142,0x945736)
  } else if(zone===finishes.hotel||zone===finishes.mint) {
    const bronze={kind:'zinc',color:0xc78646,glow:.19}
    for(const offset of [0,.19,.38]) {
      const corner=p(.38,.256+offset)
      rod(p(0,offset),corner,.045,bronze)
      rod(corner,p(1,1),.042,bronze)
    }
    rod(p(0,-.04),p(0,.08),.16,bronze)
  } else {
    // A rolled scroll welded into the corner of the older castings.
    const arc=[[0,0],[.246,.119],[.581,.389],[.82,.694],[1,1]]
    const curl=[[.581,.389],[.4,.456],[.203,.465],[.139,.374],
      [.192,.266],[.334,.261],[.396,.347]]
    for(const points of [arc,curl]) {
      for(let i=1;i<points.length;i++)rod(p(...points[i-1]),p(...points[i]),.048)
    }
    rod(p(0,-.035),p(0,.095),.141)
    b.rod([-.165*reach,toe+rise*.347,-.069],[-.165*reach,toe+rise*.347,.069],
      .077,zone===finishes.garden?0xbeb985:0x8a978a,5)
  }
}

function shapes(draw,master) {
  const b=new Batch(),detail=new Batch(),far=new Batch()
  draw(b,detail,far)
  const middle=b.geometry()
  const levels=[far.geometry(),middle,mergeGeometries([middle,detail.geometry()])]
  for(const geo of levels) {
    const {position,uv}=geo.attributes
    // Untextured UVs hold distances from the local pivot of a rigid
    // fitting. Stretch the pole and arm, but never the lenses or plates.
    for(let i=0;i<position.count;i++) {
      const x=position.getX(i),y=position.getY(i)
      const cap=x<-.8*master.reach
      const horizontal=cap ? x+master.reach : (y<4.5||x>-.24 ? x : 0)
      const vertical=y<4.5 ? y : (master===span||cap ? y-master.y : 0)
      uv.setXY(i,horizontal,vertical)
    }
  }
  return levels
}

function fixtures(ctx,total,draw,master,material,bake) {
  return shapes(draw,master).map((geo,lod)=>{
    // The 118m radius plus pole offsets spans at most four block columns
    // and five rows, with eight lamps or four signal heads apiece.
    const count=!lod||lod===bake?total:Math.min(192,total)
    const m=new InstancedMesh(geo,material,count)
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    const coat=new InstancedBufferAttribute(new Float32Array(count*4),4)
    const bulb=new InstancedBufferAttribute(new Float32Array(count*3),3)
    geo.setAttribute('alloy',coat.setUsage(DynamicDrawUsage))
    geo.setAttribute('glassColor',bulb.setUsage(DynamicDrawUsage))
    m.name=(master===span?'Signals':'Lamps')+' • '+['distant','street','close'][lod]
    m.frustumCulled=false
    m.castShadow=lod===bake
    m.count=0
    ctx.scene.add(m)
    return m
  })
}

function place(m,p,shadow=false) {
  // The transforms have only yaw and two scale factors. Leave the other
  // columns of each identity matrix alone and avoid storing a second copy.
  const i=m.count++, a=m.instanceMatrix.array, k=i*16
  a[k]=p.cos*p.sx
  a[k+2]=-p.sin*p.sx
  a[k+5]=p.sy
  a[k+8]=p.sin
  a[k+10]=p.cos
  a[k+12]=p.x
  a[k+13]=walkY
  a[k+14]=p.z
  if(shadow)return
  const c=p.steel, f=p.color
  m.geometry.attributes.alloy.setXYZW(i,(c>>16)/255,(c>>8&255)/255,(c&255)/255,p.curve)
  m.geometry.attributes.glassColor.setXYZ(i,(f>>16)/255,(f>>8&255)/255,(f&255)/255)
}

function refresh(m) {
  m.visible=m.count>0
  if(!m.visible)return
  for(const a of [m.instanceMatrix,m.geometry.attributes.alloy,m.geometry.attributes.glassColor]) {
    a.clearUpdateRanges()
    a.addUpdateRange(0,m.count*a.itemSize)
    a.needsUpdate=true
  }
}

function lanternPaint(ctx) {
  return ctx.material({
    side:DoubleSide,
    bendDecl:'attribute vec4 alloy; attribute vec3 glassColor;',
    bend:`
      vec3 lateral=instanceMatrix[0].xyz;
      float reach=length(lateral);
      wp+=lateral*(uv.x*(1.-reach)/reach);
      wp.y+=uv.y*(1.-instanceMatrix[1].y);
      if(alloy.w!=0. && position.y>5.9) {
        float elbow=1.-smoothstep(.3,3.36,-position.x);
        wp.y+=alloy.w*elbow;
      }
      if(surface.x==5. && all(greaterThan(color,vec3(.999)))) {
        float bounce=smoothstep(.17,4.2,position.y);
        pigment=alloy.rgb*(.73+.29*bounce);
      }
      if(surface.x==15. || abs(surface.y-.63)<.002) pigment=glassColor;
    `
  })
}

function letteringBatch(ctx) {
  const material=ctx.material({
    map:enamel(),side:DoubleSide,
    bend:`
      if(surface.x==15.) {
        float t=mod(time+color.x*30.,30.);
        if(t<7.7)vUv.x+=124./768.;
        pigment=vec3(1.);
        if(t>=7.7 && t<12.9 && fract(t*1.05)<.45)pigment*=.14;
      } else if(surface.x!=11.) {
        vUv=vec2(.648,.319);
      }
    `
  })
  // Lettering, stickers, brackets and plates share one buffer. Generate a
  // post's print only when seen nearby, and drop it on leaving the street.
  function sheets(size) {
    const g=new BufferGeometry()
    const channel=(array,n,norm=false)=>new BufferAttribute(array,n,norm).setUsage(DynamicDrawUsage)
    g.setAttribute('position',channel(new Float32Array(size*3),3))
    g.setAttribute('normal',channel(new Int16Array(size*3),3,true))
    g.setAttribute('uv',channel(new Float32Array(size*2),2))
    g.setAttribute('color',channel(new Float32Array(size*3),3))
    g.setAttribute('surface',channel(new Float32Array(size*3),3))
    g.setIndex(channel(new Uint16Array(size*3),1))
    g.setDrawRange(0,0)
    return g
  }
  const mesh=new Mesh(sheets(8192),material)
  mesh.name='Curb • Traffic signs and notices'
  mesh.frustumCulled=false
  mesh.visible=false
  ctx.scene.add(mesh)
  function upload(a,n) {
    a.clearUpdateRanges()
    a.addUpdateRange(0,n*a.itemSize)
    a.needsUpdate=true
  }
  return pages=>{
    mesh.visible=pages.length>0
    if(!mesh.visible)return
    let size=0
    for(const page of pages)size+=page.attributes.position.count
    if(size>mesh.geometry.attributes.position.count) {
      mesh.geometry.dispose()
      mesh.geometry=sheets(2**Math.ceil(Math.log2(size)))
    }
    const {attributes,index}=mesh.geometry
    let vertex=0,at=0
    for(const page of pages) {
      for(const key in attributes) {
        const dst=attributes[key]
        dst.array.set(page.attributes[key].array,vertex*dst.itemSize)
      }
      const src=page.index.array
      for(let i=0;i<src.length;i++)index.array[at++]=vertex+src[i]
      vertex+=page.attributes.position.count
    }
    for(const key in attributes)upload(attributes[key],vertex)
    upload(index,at)
    mesh.geometry.setDrawRange(0,at)
  }
}

function print(p) {
  const b=new Batch()
  b.push(p.x,walkY,p.z,p.yaw)
  if(p.island)b.box(0,-.067,0,1.38,.166,1.38,0x817983)
  if(!p.family)stop(b)
  else {
    if(p.row>=0)signalSigns(b,p.reach,p.y,p.row,p.offset)
    else if(p.curve)stay(b,p.zone,p.reach,p.y,p.steel)
    notices(b,p)
  }
  b.pop()
  return b.geometry()
}

// During play compact the visible matrices and the print run independently.
// A camera turn at the far end of the avenue leaves close fittings intact.
function drawList(ctx,cells,models) {
  const publish=letteringBatch(ctx),pages=[]
  const view=new Frustum(),vp=new Matrix4(),last=new Matrix4()
  const close=(ctx.low?37:57)**2, middle=(ctx.low?86:118)**2
  const limit=ctx.low?296:342, horizon=limit**2, fringe=(limit+60)**2
  let first=true
  ctx.tick((t,dt,camera)=>{
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    if(vp.equals(last))return
    last.copy(vp)
    view.setFromProjectionMatrix(vp)
    let changed=first, signs=false
    first=false
    const pos=camera.position
    for(const cell of cells) {
      const on=pos.distanceToSquared(cell.bounds.center)<=fringe && view.intersectsSphere(cell.bounds)
      if(!on&&!cell.active)continue
      cell.active=on
      for(const p of cell.posts) {
        const d=on?pos.distanceToSquared(p.bounds.center):Infinity
        const hidden=d>horizon||!view.intersectsSphere(p.bounds)
        const lod=hidden ? -1 : d<close ? 2 : (d<middle||!p.family ? 1 : 0)
        if(d>middle&&lod<=0)p.page=null
        if(p.lod===lod)continue
        changed=true
        if((p.lod>0)!==(lod>0))signs=true
        p.lod=lod
      }
    }
    if(!changed)return
    for(const m of models)m.count=0
    pages.length=0
    for(const cell of cells)if(cell.active)for(const p of cell.posts) {
      if(p.lod<0)continue
      if(p.family)place(p.family[p.lod],p)
      if(signs&&p.lod>0)pages.push(p.page??=print(p))
    }
    for(const m of models)refresh(m)
    if(signs)publish(pages)
  })
}

// Where the lamps stand along the pavements' edges (street/map.js
// sidewalks(): a face's middle, its yaw out to the street and its lamps,
// metres along it), with their reach, height and paint: plain data, drawn
// by lamps(). pick(edge): the stream an edge's lamps draw from, in edge
// order. Another map's faces may stand at any angle (axis false) and its
// pavement be narrower (kerb: metres out from the face, or a function of
// the face); avenue tells its avenues' faces, zone a face's district
// finish.
export function lampPosts(edges,pick,{axis=true,kerb=3.4,
  avenue=e=>e.face==='E'||e.face==='W',zone:zoneOf=district}={}) {
  const posts=[]
  for(const e of edges) {
    const dx=axis?Math.round(Math.sin(e.yaw)):Math.sin(e.yaw),dz=axis?Math.round(Math.cos(e.yaw)):Math.cos(e.yaw)
    const el=axis && (e.z===-55 || e.z===-29)
    const wide=avenue(e)
    const yaw=e.yaw+pi/2
    const zone=zoneOf(e.k,e.j,e.borough)
    const r=pick(e), out=typeof kerb==='function'?kerb(e):kerb
    for(const along of e.lamps) {
      const x=e.x+along*dz+out*dx,z=e.z-along*dx+out*dz
      const reach=el?2.69:wide?3.92:3.21
      const y=(el?6.75:wide?8.53:7.75)+.15*Math.sin(e.x*11+e.z*.27)
      const cold=r()<(zone?.[4] ?? (el ? .68 : wide ? .11 : .22))
      const color=zone ? zone[cold?3:2] :
        cold ? (el?0xb0daff:0xcddfff) : (r()>.67?0xffba70:0xffcf8b)
      const metal=zone ? zone[r()>.48?0:1] : r()>.48?0x4c5158:0x3d444d
      const curve=el?0:zone?.[5]??0
      const h=y-(el?1.04:wide?2.13:1.75)
      const regulation=r()<.31, wear=r()
      posts.push({x,z,yaw,h,reach,y,metal,color,curve,zone,regulation,wear,
        light:[x+(reach+.106)*dx,walkY+(y-.151),z+(reach+.106)*dz]})
    }
  }
  return posts
}

// The four signal heads at one of today's crossings: looking into the
// lens, the curb is on the right; each head hangs beyond the intersection
// over the approaching lanes. dx, dz: the way a head faces.
export function signalHeads(sx,sz,j,extension) {
  const el=sz===-42
  const row=grid(true).avenues.indexOf(sx)
  return [[1,0],[0,1],[-1,0],[0,-1]].map(([dx,dz])=>{
    const x=sx+10.2*(dz-dx),z=sz-(halfRoad(sz)+1.2)*(dx+dz)
    return {x,z,dx,dz,reach:dz?7.12:el?7.8:5.38,y:el?5.17:5.59,along:!!dz,
      zone:district(Math.round((x-12)/82),Math.round((z+2)/74),extension),
      row:dz?avenueNames.length+j:row}
  })
}

// The signal posts at crossings ({x,z,r,heads}: the crossing, its stream
// and its heads, as signalHeads() lays them), with their paint and the
// phase each head keeps: plain data, drawn by lamps().
export function signalPosts(junctions) {
  const posts=[]
  for(const {x:sx,z:sz,r,heads} of junctions) for(const h of heads) {
    const {x,z,dx,dz,reach,y,zone}=h
    const metal=zone?zone[r()<.62?0:1]:r()<.62?0x565c64:0x454c55
    const wear=r()
    posts.push({...h,yaw:Math.atan2(dx,dz),metal,wear,offset:h.offset??phase(sx,sz,h.along),
      light:[x-dz*reach+dx*.158,walkY+y,z+dx*reach+dz*.158]})
  }
  return posts
}

export function lamps(ctx,edges,lights) {
  const {avenues,crossings}=grid(ctx.borough), core=grid(false)
  const random=rng(5421),outer=rng(39811),beyond=rng(83911)
  const paint=lanternPaint(ctx)
  const n=edges.reduce((sum,e)=>sum+e.lamps.length,0)
  // The wide shadow map subtends nearly half a metre per texel.
  const bake=ctx.borough?0:1
  const lanterns=fixtures(ctx,n,lamp,hook,paint,bake)
  const inland=ctx.borough?annex:{avenues:[],crossings:[]}
  const west=ctx.borough?mills:{avenues:[],crossings:[]}
  const signals=fixtures(ctx,4*(avenues.length*(crossings.length-1)+inland.avenues.length*inland.crossings.length+
    west.avenues.length*west.crossings.length),
    signal,span,paint,bake)
  const cells=new Map()
  let id=0
  function add(x,z,yaw,h,family,reach,y,steel,color,curve=0) {
    const master=family===signals ? span : family===lanterns ? hook : null
    const sx=master?reach/master.reach:1,sy=master?y/master.y:1
    const sin=Math.sin(yaw),cos=Math.cos(yaw)
    const center=new Vector3(x-.5*reach*cos,walkY+y*.5,z+.5*reach*sin)
    const radius=Math.sqrt((reach*.5+.7)**2+(y*.5+1)**2)
    const island=x<avenues[0]||x>avenues.at(-1)||z>crossings.at(-1)
    const p={x,z,yaw,family,id:id++,reach,y,steel,color,curve,sx,sy,sin,cos,island,bounds:new Sphere(center,radius),
      row:-1,offset:0,zone:null,wear:0,regulation:false,lod:-1,page:null}
    const i=Math.floor(center.x/74),j=Math.floor(center.z/74),key=i+256*j
    if(!cells.has(key)) {
      const origin=new Vector3(i*74+37,walkY+3,j*74+37)
      cells.set(key,{posts:[],bounds:new Sphere(origin,60),active:false})
    }
    cells.get(key).posts.push(p)
    if(family)place(family[bake],p,true)
    ctx.disc(x,walkY+h/2,z,family ? .204 : .085,h)
    ctx.contact(x,walkY,z,.68,.64,.64)
    return p
  }
  function posts(list,pick) {
    for(const q of lampPosts(list,pick)) {
      const p=add(q.x,q.z,q.yaw,q.h,lanterns,q.reach,q.y,q.metal,q.color,q.curve)
      p.zone=q.zone
      p.regulation=q.regulation
      p.wear=q.wear
      lights.lamp(...q.light,q.color)
    }
  }
  posts(edges.filter(e=>!e.mills),e=>e.borough?beyond:e.outer?outer:random)
  function junction(sx,sz,j,r,extension) {
    // Four mast arms at the major crossings (the wide street, the
    // bikeway, every third cross street); a minor crossing keeps the
    // two diagonal poles facing the avenue traffic. Four a crossing
    // everywhere was half the clutter down an avenue.
    const major = halfRoad(sz) > 6 || sz === 405 || sz === 849 ||
      Math.round((sz+120)/74) % 3 === 0
    const heads = signalHeads(sx,sz,j,extension)
      .filter(h => major || h.along)
    for(const q of signalPosts([{x:sx,z:sz,r,heads}])) {
      const p=add(q.x,q.z,q.yaw,q.y+.988,signals,q.reach,q.y,q.metal,0xffffff)
      p.zone=q.zone
      p.row=q.row
      p.offset=q.offset
      p.wear=q.wear
      lights.signal(...q.light,q.dx,q.dz,sx,sz)
    }
  }
  for(const sx of avenues)for(const [j,sz] of crossings.entries()) {
    if(!j) {
      add(sx+9.8,sz+11.5,0,3.39,null,0,3.39)
      continue
    }
    const extension=sx<core.avenues[0]||sx>core.avenues.at(-1)||j>=core.crossings.length
    junction(sx,sz,j,extension?beyond:Math.abs(sx-12)<=205&&j<=5?random:outer,extension)
  }
  // The streets beneath the park meet without signals.
  for(const sx of inland.avenues)for(const [j,sz] of inland.crossings.entries()) {
    if(!underPark(sx,sz))junction(sx,sz,crossings.length+j,beyond,true)
  }
  // The mills, on a sequence of their own after everything older.
  const late=rng(60217)
  posts(edges.filter(e=>e.mills),()=>late)
  for(const sx of west.avenues)for(const [j,sz] of west.crossings.entries()) {
    junction(sx,sz,crossings.length+j,late,true)
  }
  drawList(ctx,[...cells.values()],[...lanterns,...signals])
}

import { CanvasTexture, FrontSide, RepeatWrapping } from 'three'
import { Batch, rng } from '../batch.js'
import { annex, asphalt, avenue, grid, bikeway, halfRoad, mills, walkY } from './map.js'
import { runoff, roadGlaze } from './rain.js'
import { ironPrints, streetMetal } from './iron.js'

// Half a block in each tile, facing the incoming traffic. Keep paint and
// repair work on the same surface, even from the highest rooftops.
export const atlas = {
  local:[0,0,12,32], back:[12,0,12,32],
  avenue:[24,0,18,32], express:[42,0,18,32],
  el:[0,32,18,32], quay:[18,32,12,32],
  broad:[30,32,18,18], small:[30,50,18,12],cycle:[48,32,12,32],
}
const white='#ece5d3', yellow='#e2a93d'
// oneWay: another map's one-way streets read without the centre line,
// their stop line across the whole road and no arrow: 'back' one lane,
// 'el' two, 'quay' three, 'express' four (today's sheet is oneWay false).
export function asphaltAtlas(low,{oneWay=false}={}) {
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=low ? 1536 : 2048
  const c=sheet.getContext('2d',{willReadFrequently:true}), r=rng(917203)
  const rain=rng(14377)
  const rect=(x,z,w,d,fill)=>{
    c.fillStyle=fill
    c.fillRect(x,z,w,d)
  }
  const line=(points,w,col)=>{
    c.beginPath()
    c.moveTo(...points[0])
    for(let i=1;i<points.length;i++) c.lineTo(...points[i])
    c.strokeStyle=col
    c.lineWidth=w
    c.stroke()
  }
  rect(0,0,2048,2048,'#54515b')
  c.scale(sheet.width/64,sheet.width/64)

  function bedding(width,length,junction) {
    // The patch shapes and the drags of the roller run with the street.
    const half=width*.5
    const base=c.createLinearGradient(-half,0,half,0)
    base.addColorStop(0,'#2e3136')
    base.addColorStop(.23,'#43464b')
    base.addColorStop(.58,'#4a4d51')
    base.addColorStop(.89,'#3f4247')
    base.addColorStop(1,'#2b2e33')
    rect(-half,0,width,length,junction ? '#45464a' : base)
    // Aggregate: thousands of stone chips at sheet resolution, so the
    // surface has grain at kerb distance instead of flat paint.
    for (let i=0;i<1500;i++) {
      const x=(r()-.5)*width,z=r()*length
      rect(x,z,.02+r()*.045,.02+r()*.045,
        r()<.5 ? '#5c6066' : r()<.5 ? '#24262b' : '#6d6a63')
    }
    for (let i=0;i<85;i++) {
      const x=(r()-.5)*width,z=r()*length
      rect(x,z,r()*1.85,.1+r()*8, r()<.35 ? '#27243c21' : '#998b9620')
    }
    for (let i=0;i<7;i++) {
      const x=(r()-.5)*width,z=2+r()*(length-4)
      const w=.67+2.62*r(),d=.56+1.79*r()
      rect(x,z,w,d,'#2827346f')
      rect(x+.067,z+.075,w-.126,d-.141,r()>.5 ? '#584f57' : '#41404e')
      rect(x+.062,z,w-.124,.056,'#85707c77')
    }
    for (let i=0;i<11;i++) {
      const x=(r()-.5)*width,z=r()*length
      const points=[[x,z]]
      let a=x,b=z
      for (let j=0;j<9;j++) {
        a+=(r()-.49)*.81
        b+=r()*.41
        points.push([a,b])
      }
      line(points,.055,'#b09b9638')
      line(points,.031,'#302c3883')
    }
    for (let i=0;i<46;i++) {
      const x=(r()-.5)*width, z=r()*length
      rect(x,z,.02+.06*r(),.2+r()*4,r()<.4?'#a2979257':'#29293437')
    }
  }
  function tires(x,d) {
    for (const side of [-1,1]) {
      const t=x+side*.78
      rect(t-.24,0,.48,d,'#2a25421e')
      for(let i=0;i<14;i++) {
        const a=t+.49*(r()-.5), z=d*r()
        rect(a,z,.026+.08*r(),2+7*r(),r()<.8?'#251f3324':'#85839630')
      }
    }
  }
  function arrow(x,z,turn=0) {
    const pts=[[0,0],[-.57,1.41],[-.125,1.09],[-.125,3],[.125,3],[.125,1.09],[.57,1.41]]
    c.beginPath()
    for(const [u,v] of pts) c.lineTo(x+u+turn*(3-v)*.18,z+v)
    c.closePath()
    c.fillStyle=white
    c.fill()
  }
  // Tall condensed pavement stencils with the narrow breaks left by the
  // steel bridges over each counter. The set fits a two-metre bus lane.
  const alphabet={
    B:[[1,1,1,15,3.5,15],[4.5,15,6,15,7,13,7,10,6,8,1,8],
      [5.5,8,7,6,7,3,6,1,4.5,1],[3.5,1,1,1]],
    U:[[1,0,1,13,2.5,15,5.5,15,7,13,7,0]],
    S:[[7,4,7,3,5.5,1,2.5,1,1,3,1,6,7,10,7,13,5.5,15,2.5,15,1,13,1,12]],
    O:[[1,7.5,1,3,2.5,1,5.5,1,7,3,7,7.5],[1,8.5,1,13,2.5,15,5.5,15,7,13,7,8.5]],
    N:[[1,16,1,1,1.5,1,6.5,15,7,15,7,0]],
    L:[[1,0,1,15,8,15]],
    Y:[[1,0,1,3,4,8,7,3,7,0],[4,8,4,16]],
    2:[[1,5,1,3,2.5,1,5.5,1,7,3,7,6,1,13,1,15,8,15]],
    5:[[8,1,1,1,1,7,5.5,7,7,8.5,7,13,5.5,15,2.5,15,1,13,1,12]]
  }
  function stencil(x,z,word,width,height) {
    c.save()
    c.translate(x-width/2,z)
    c.scale(width/(10*word.length-2),height/16)
    c.strokeStyle=white
    c.lineWidth=2
    c.lineJoin='bevel'
    for(const letter of word){
      c.beginPath()
      for(const path of alphabet[letter]){
        c.moveTo(path[0],path[1])
        for(let i=2;i<path.length;i+=2) c.lineTo(path[i],path[i+1])
      }
      c.stroke()
      c.translate(10,0)
    }
    c.restore()
  }
  function bikes(x,z) {
    c.save()
    c.translate(x,z)
    c.scale(.71,1.04)
    for(const side of [-1,1]) {
      c.beginPath()
      c.arc(.55*side,0,.355,0,2*Math.PI)
      c.strokeStyle=white
      c.lineWidth=.114
      c.stroke()
    }
    line([[-.55,0],[-.3,-.55],[.44,-.55],[.05,0],[-.55,0]],.097,white)
    line([[-.42,-.75],[.05,0]],.096,white)
    line([[.55,0],[.36,-.8],[.136,-.8]],.097,white)
    line([[-.58,-.75],[-.25,-.75]],.094,white)
    for(const v of [-1.46,-2.08])
      line([[-.94,v+.41],[0,v-.08],[.94,v+.41]],.19,white)
    c.restore()
  }
  function scars(x,z,width,depth,count) {
    c.save()
    c.translate(x,z)
    for(let i=0;i<count;i++){
      const u=(r()-.5)*width,v=(r()-.5)*depth
      const l=.042+.22*r(),a=r()>.53?'#4b485190':'#584d56ce'
      line([[u,v],[u+.07,v+.5*l],[u+.11,v+l]],.034+r()*.082,a)
      if(r()>.6) rect(u-.05,v+.021,.032,.081,'#464750')
    }
    c.restore()
  }
  function wear(span,len) {
    // Chipped thermoplastic paint. A cluster of neighboring cuts reads
    // at street level as a flake, and as interrupted rhythm from the el.
    for(let i=0;i<930;i++) {
      const z=i<615 ? 1.6+r()*4 : r()*len
      const x=(r()-.5)*span
      for (let j=0;j<4;j++) {
        rect(x+(r()-.5)*.17,z+(r()-.5)*.29,.02+r()**2*.06,.02+r()**2*.17,
          r()<.58 ? '#3c3f4666' : '#4a4d5388')
      }
    }
    for (let i=0;i<180;i++) {
      const x=(r()-.5)*span
      rect(x,r()*len,.028+r()*.069,.08+r()*1.4,'#302c4348')
    }
  }
  for (const [kind,[ox,oy,w,d]] of Object.entries(atlas)) {
    const h=w/2, junction=kind==='small'||kind==='broad'
    c.save()
    c.translate(ox+h,oy)
    c.beginPath(); c.rect(-h,0,w,d); c.clip()
    bedding(w,d,junction)
    if(junction) {
      for (const side of [-1,1]) {
        tires(1.58*side,d)
        tires(4.66*side,d)
      }
      for(let i=0;i<6;i++){
        c.beginPath()
        c.arc(h+.2,d+1,7.4+.25*i,Math.PI,1.46*Math.PI)
        c.strokeStyle='#3129391f'; c.lineWidth=.08; c.stroke()
      }
      runoff(c,rain,w,d,true)
      c.restore()
      continue
    }
    // One way, the el's and the quay's parts read two lanes and three.
    const lane2=oneWay&&kind==='el', lane3=oneWay&&kind==='quay'
    const el=kind==='el'&&!oneWay, quay=kind==='quay'&&!oneWay, wide=w===18 && !el
    const cycle=kind==='cycle', one=oneWay&&(kind==='back'||kind==='express'||lane2||lane3)
    if(cycle) {
      for(const side of [-1,1]) {
        const x=side*4.8
        rect(x-1,5.65,2,28,'#2c826fe3')
        rect(x-.71,5.65,1.15,28,'#75aa922b')
        rect(x-1.01,5.65,.09,28,white)
        rect(x+.94,5.65,.09,28,white)
        for(let i=6;i<32;i+=1.72)
          line([[side*3.39,i+.56],[side*3.82,i]],.12,white)
      }
      bikes(4.69,11.72)
      scars(4.6,10.7,1.4,3,42)
    }

    for (const s of [-1,1]) {
      tires((el ? 2.28 : wide ? 1.58 : 1.82)*s,d)
      if(wide) tires(4.66*s,d)
      // Runoff at the edge and gutter seam.
      rect(s*h-(s>0?.27:0),0,.27,d,'#242333')
      rect(s*h-(s>0?.22:0),0,.22,d,'#726a6e')
      rect(s*h-(s>0?.55:.07),0,.56,d,'#28283676')
      if(wide&&!lane2||quay||lane3) {
        for (let i=7;i<d;i+=8) rect(s*3.13-.08,i,.16,2.67,white)
      }
      if(!quay&&!lane3) {
        rect(s*(el ? 4.8 : h-2.6)-.075,5.5,.15,d,el?'#b3aa9f':'#d8d3c4')
        if(el) {
          for(let i=7;i<d;i+=2) line([[s*4.91,i],[s*6.65,i+1.3]],.13,'#96857a')
        }
      }
    }
    if(one) {
      const stop=wide ? 6.25 : lane3 ? 5.98 : 3.4
      rect(-stop,5.4,2*stop,.32,white)
      if(wide) for(let i=7;i<d;i+=8) rect(-.08,i,.16,2.67,white)
    } else {
      rect(-.19,5.6,.118,d,yellow)
      rect(.071,5.6,.118,d,yellow)
      rect(.07,5.4,(wide ? 6.25 : el ? 4.74 : quay ? 5.98 : 3.4)-.07,.32,white)
    }
    // Centre the zebra bars on the pairs of tactile curb cuts.
    const n=wide||el? 15 : 10
    for(let i=0;i<n;i++) {
      const x=-h+.36+1.2*i,z=1.725+.073*r()
      rect(x,z,.56,2.94+.077*r(),white)
      rect(x+.015,z+.06,.044,2.81,'#fff7d489')
      if(r()<.66) scars(x+.16,z+.98,.52,1.74,19)
      if(r()<.17) scars(x+.29,z+2.1,.49,1.31,31)
    }
    if(kind==='avenue') {
      arrow(1.59,8.6)
      stencil(4.7,8.5,'BUS',1.95,1.88)
      stencil(4.7,11.25,'ONLY',2.12,1.88)
      arrow(4.69,15.6)
      scars(4.58,9.51,1.9,2.5,58)
      scars(4.92,12.29,1.87,2,41)
    } else if(kind==='express') {
      if(!one) arrow(4.7,16.4,.05)
    } else if(kind==='local') {
      arrow(1.82,8.42)
      stencil(1.85,16,'25',1.81,2.21)
      scars(1.85,17.6,1.81,2.41,95)
    } else if(el) {
      arrow(2.28,9.5)
      line([[4.1,22.6],[4.1,22.2],[3.9,22.37]],.051,'#e1944b')
      line([[4.1,22.2],[4.32,22.39]],.071,'#e1944b')
      for(let i=0;i<4;i++) rect(4.08,22.77+i*.77,.094,.41,'#d97e45')
    }
    wear(w,d)
    runoff(c,rain,w,d,false)
    c.restore()
  }
  ironPrints(c)
  const map=new CanvasTexture(sheet)
  map.anisotropy=low ? 4 : 8
  map.name='Repair seams and worn markings'
  return map
}

// Today's road, tile by tile, in the order it is laid: the avenues x
// crossings loops, each tile's key and then its tone drawn from rng(9883).
// A tile is half a block of the sheet ({x,z,yaw,key,d,color}: d metres
// long from (x,z), facing yaw); a blank is a block's courtyard
// [x0,x1,z0,z1].
export function gridPlan(ctx) {
  const r=rng(9883), tiles=[], blanks=[], caps=[]
  const {left:west,right:east,bottom:south,avenues,crossings}=grid(ctx.borough)
  const blank=(x0,x1,z0,z1)=>blanks.push([x0,x1,z0,z1])
  function tile(x,z,yaw,key,d) {
    const tone=.916+r()*.084
    // Cold aggregate by the river, warmer earth in the old industrial
    // districts and a darker, recently milled surface by the financial towers.
    const tint=z<-65 ? [.94,1,.99] : x<-174 ? [1,.947,.882] :
      x>190 ? [.897,1,.973] : z>257 ? [.905,.923,.969] : [1,.992,.96]
    tiles.push({x,z,yaw,key,d,color:tint.map(c=>c*tone)})
  }
  for(const z of crossings) {
    const h=halfRoad(z)
    for(const x of avenues) tile(x,z-h,0,h===6?'small':'broad',2*h)
    for(let i=-1;i<avenues.length;i++) {
      const quay=z===-120, viaduct=z===-42
      const key=()=>quay?'quay':viaduct?'el':bikeway(z)?'cycle':r()<.46?'local':'back'
      const a=i<0 ? ctx.borough ? avenue(-12)+9 : west : avenues[i]+9
      const c=i===avenues.length-1 ? ctx.borough ? avenue(13)-9 : east : avenues[i+1]-9
      tile(a,z,Math.PI/2,key(),(c-a)/2)
      tile(c,z,-Math.PI/2,key(),(c-a)/2)
    }
  }
  for(let j=0;j<crossings.length;j++){
    const a=crossings[j]+halfRoad(crossings[j])
    const c=j===crossings.length-1?south:crossings[j+1]-halfRoad(crossings[j+1])
    let last=ctx.borough ? avenue(-12)+9 : west
    for(const x of avenues){
      const face=()=>r()<.47 ? 'avenue':'express'
      // The annex avenues and the eastern edge avenue carry on inland
      // to the next cross street.
      const end=ctx.borough && c===south &&
        (annex.avenues.includes(x) || x===avenue(12)) ? annex.crossings[0]-6 : c
      tile(x,a,0,face(),(end-a)/2)
      tile(x,end,Math.PI,face(),(end-a)/2)
      blank(last,x-9,a,c)
      last=x+9
    }
    blank(last,ctx.borough ? avenue(13)-9 : east,a,c)
  }
  if(ctx.borough) {
    const {avenues:lanes,crossings:streets,left,right,top,bottom}=annex
    // The mills' last avenue runs down the old western edge of the annex.
    const gaps=lanes.map((x,i)=>[i ? lanes[i-1]+9 : left+9,x-9])
    gaps.push([lanes.at(-1)+9,avenue(12)-9])
    for(const z of streets) {
      for(const x of lanes) tile(x,z-6,0,'small',12)
      for(const [a,c] of gaps) {
        const key=()=>r()<.46?'local':'back'
        tile(a,z,Math.PI/2,key(),(c-a)/2)
        tile(c,z,-Math.PI/2,key(),(c-a)/2)
      }
    }
    for(const [a,c] of gaps) blank(a,c,top,streets[0]-6)
    for(let j=0;j<streets.length;j++) {
      const a=streets[j]+6, c=j===streets.length-1 ? bottom : streets[j+1]-6
      for(const x of lanes) {
        const face=()=>r()<.47 ? 'avenue':'express'
        tile(x,a,0,face(),(c-a)/2)
        tile(x,c,Math.PI,face(),(c-a)/2)
      }
      for(const [l,e] of gaps) blank(l,e,a,c)
    }
    mill(mills)
  }
  // The mills' avenues come on from the old edge; their cross streets
  // run out to the far frontage.
  function mill({avenues:lanes,crossings:streets,left,top,bottom}) {
    const gaps=lanes.map((x,i)=>[i ? lanes[i-1]+9 : avenue(-12)+9,x-9])
    for(const z of streets) {
      for(const x of lanes) tile(x,z-6,0,'small',12)
      for(const [a,c] of gaps) {
        const key=()=>r()<.46?'local':'back'
        tile(a,z,Math.PI/2,key(),(c-a)/2)
        tile(c,z,-Math.PI/2,key(),(c-a)/2)
      }
    }
    for(let j=-1;j<streets.length;j++) {
      const a=j<0 ? top : streets[j]+6, c=j===streets.length-1 ? bottom : streets[j+1]-6
      for(const x of lanes) {
        const face=()=>r()<.47 ? 'avenue':'express'
        tile(x,a,0,face(),(c-a)/2)
        tile(x,c,Math.PI,face(),(c-a)/2)
      }
      for(const [l,e] of gaps) blank(l,e,a,c)
    }
  }
  // The city's edge, completed to the traffic network's extent. The
  // fleet's horizon avenue pairs run one avenue beyond the old grid
  // each side (avenue -12 and 13) and every avenue's queues wrap a
  // stretch past the last crossing, so the sheet must carry those
  // avenues, the eastern edge avenue through the annex (without it
  // the south-east quadrant was a 60 by 444 m hole with cross streets
  // ending in void), the strips beside them, and a paved apron past
  // each wrap point. Caps then stand beyond where cars vanish, so no
  // barrier is ever driven through. Appended after the older tiles,
  // as the mills are, so their seeded tones stay put.
  if(ctx.borough) {
    const capWest=-1060, capEast=1090, capSouth=annex.bottom+64
    const edgeAvenues=[avenue(-12),avenue(12),avenue(13)]
    const face=()=>r()<.47 ? 'avenue':'express'
    const segment=(x,a,c)=>{ tile(x,a,0,face(),(c-a)/2); tile(x,c,Math.PI,face(),(c-a)/2) }
    for(const x of edgeAvenues) {
      const rows=x===avenue(12) ? annex.crossings : [...crossings,...annex.crossings]
      for(const z of rows) {
        const h=z===-42 ? 9 : 6
        tile(x,z-h,0,h===6?'small':'broad',2*h)
      }
      if(x!==avenue(12)) for(let j=0;j<crossings.length;j++) {
        const a=crossings[j]+halfRoad(crossings[j])
        const c=j===crossings.length-1 ? annex.crossings[0]-6
          : crossings[j+1]-halfRoad(crossings[j+1])
        segment(x,a,c)
      }
      for(let j=0;j<annex.crossings.length;j++) {
        const a=annex.crossings[j]+6
        const c=j===annex.crossings.length-1 ? annex.bottom : annex.crossings[j+1]-6
        segment(x,a,c)
      }
    }
    // Cross-street aprons past the horizon avenues, and the annex
    // cross streets' last block east of avenue 12.
    const crossTile=(a,c,z)=>{
      const key=z===-120 ? 'quay' : z===-42 ? 'el' : bikeway(z) ? 'cycle'
        : r()<.46 ? 'local' : 'back'
      tile(a,z,Math.PI/2,key,(c-a)/2); tile(c,z,-Math.PI/2,key,(c-a)/2)
    }
    for(const z of [...crossings,...annex.crossings]) {
      crossTile(capWest,avenue(-12)-9,z)
      crossTile(avenue(13)+9,capEast,z)
    }
    for(const z of annex.crossings) crossTile(avenue(12)+9,avenue(13)-9,z)
    // The strips beside the horizon avenues, and east of avenue 12
    // through the annex: yards, as the older edge strips are.
    const rows=[]
    for(let j=0;j<crossings.length;j++)
      rows.push([crossings[j]+halfRoad(crossings[j]),
        j===crossings.length-1 ? south : crossings[j+1]-halfRoad(crossings[j+1])])
    rows.push([annex.top,annex.crossings[0]-6])
    for(let j=0;j<annex.crossings.length;j++)
      rows.push([annex.crossings[j]+6,
        j===annex.crossings.length-1 ? annex.bottom : annex.crossings[j+1]-6])
    for(const [a,c] of rows) {
      blank(capWest,avenue(-12)-9,a,c)
      blank(avenue(13)+9,capEast,a,c)
      if(a>=annex.top) blank(avenue(12)+9,avenue(13)-9,a,c)
    }
    // South aprons: every avenue's sheet runs past its queues' wrap
    // point to the cap, with yard between the aprons.
    for(let k=-12;k<=13;k++) segment(avenue(k),annex.bottom,capSouth)
    blank(capWest,avenue(-12)-9,annex.bottom,capSouth)
    for(let k=-12;k<13;k++) blank(avenue(k)+9,avenue(k+1)-9,annex.bottom,capSouth)
    blank(avenue(13)+9,capEast,annex.bottom,capSouth)
    // North aprons likewise: the avenues' north stubs ended six
    // metres past the top cross street, inside its junction, where
    // northbound queues wrapped out of sight of nobody — they
    // vanished in the junction itself.
    const capNorth=-196
    for(let k=-12;k<=13;k++) segment(avenue(k),capNorth,-126)
    blank(capWest,avenue(-12)-9,capNorth,-126)
    for(let k=-12;k<13;k++) blank(avenue(k)+9,avenue(k+1)-9,capNorth,-126)
    blank(avenue(13)+9,capEast,capNorth,-126)
    for(let k=-12;k<=13;k++)
      caps.push({x:avenue(k),z:capNorth,dx:0,dz:-1,width:18})
    // Where a street truly ends: an apron and a barrier row (surface)
    // beyond the traffic's wrap point, instead of the sheet stopping
    // dead against bare ground or a barrier cars drive through.
    for(let k=-12;k<=13;k++)
      caps.push({x:avenue(k),z:capSouth,dx:0,dz:1,width:18})
    for(const z of crossings) {
      const width=2*halfRoad(z)
      caps.push({x:capWest,z,dx:-1,dz:0,width},{x:capEast,z,dx:1,dz:0,width})
    }
    for(const z of annex.crossings)
      caps.push({x:capWest,z,dx:-1,dz:0,width:12},
        {x:capEast,z,dx:1,dz:0,width:12})
  }
  return {tiles,blanks,caps}
}

// Where a part of the sheet lies on it, as a tile's corners read it (the
// far end first): the whole part, or (another map's long blocks) from..to
// sheet metres down it.
export function sheetUV(key,from=0,to=atlas[key][3]) {
  const [u,v,w]=atlas[key], m=.045
  const l=(u+m)/64, rr=(u+w-m)/64, t=1-(v+from+m)/64, bb=1-(v+to-m)/64
  return [[l,bb],[rr,bb],[rr,t],[l,t]]
}

// The ground inside a block that no building covers, and the strips
// at the city's edge: a plain service yard, painted once and repeated
// at world scale, so open ground reads as ground and not as a void
// the road fell into. No stall markings or arrows: most of a blank is
// courtyard and alley between buildings, and the edge strips carry
// the horizon traffic, so parking paint there read as a road messed
// up. One 26 m tile: aggregate, oil, cracks and expansion joints.
export function lotAtlas(low) {
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=low ? 256 : 512
  const c=sheet.getContext('2d'), r=rng(51731), S=sheet.width/26
  c.fillStyle='#3a3d42'; c.fillRect(0,0,sheet.width,sheet.height)
  for(let i=0;i<2600;i++) {
    c.fillStyle=r()<.5?'#4c5057':r()<.5?'#2b2e33':'#5d5a52'
    c.fillRect(r()*sheet.width,r()*sheet.height,1+r()*2,1+r()*2)
  }
  for(let i=0;i<26;i++) { // oil and patch stains
    c.fillStyle=r()<.6?'#26282d55':'#45484e4d'
    c.beginPath()
    c.ellipse(r()*sheet.width,r()*sheet.height,(.4+r()*1.4)*S,(.3+r()*.9)*S,r()*3,0,7)
    c.fill()
  }
  c.strokeStyle='#23252999'; c.lineWidth=1.4
  for(let i=0;i<9;i++) { // cracks
    let x=r()*sheet.width,y=r()*sheet.height
    c.beginPath(); c.moveTo(x,y)
    for(let j=0;j<6;j++){ x+=(r()-.5)*3*S; y+=(r()-.5)*3*S; c.lineTo(x,y) }
    c.stroke()
  }
  // Expansion joints every 6.5 m, worn pale at the lip.
  for(let i=0;i<=4;i++) {
    c.fillStyle='#24262acc'
    c.fillRect(i*6.5*S-.035*S,0,.07*S,sheet.height)
    c.fillRect(0,i*6.5*S-.035*S,sheet.width,.07*S)
    c.fillStyle='#565a6066'
    c.fillRect(i*6.5*S+.035*S,0,.035*S,sheet.height)
    c.fillRect(0,i*6.5*S+.035*S,sheet.width,.035*S)
  }
  const map=new CanvasTexture(sheet)
  map.wrapS=map.wrapT=RepeatWrapping
  map.anisotropy=low ? 4 : 8
  map.name='Yard asphalt'
  return map
}

// plan: the tiles and blanks to lay (gridPlan: today's).
function surface(ctx,plan=gridPlan(ctx)) {
  const b=new Batch(), backdrop=new Batch(), barriers=new Batch()
  const tar={kind:'asphalt',color:[.94,.94,.96]}
  const lotUV=(x,z)=>[x/26,z/26]
  for(const [x0,x1,z0,z1] of plan.blanks)
    backdrop.quad([x0,asphalt+.012,z1],[x1,asphalt+.012,z1],
      [x1,asphalt+.012,z0],[x0,asphalt+.012,z0],tar,
      [lotUV(x0,z1),lotUV(x1,z1),lotUV(x1,z0),lotUV(x0,z0)])
  // Street ends: a plain apron running on past the last crossing,
  // closed by a row of concrete barriers with a kerb, so the road
  // ends somewhere deliberate instead of stopping against bare ground.
  const concrete={kind:'stone',color:0x8d8a84}
  const hazard={kind:'paint',color:0xc9a24a}
  for(const cap of plan.caps ?? []) {
    const {x,z,dx,dz,width}=cap, px=-dz, pz=dx, half=width/2, run=16
    const corner=(along,across)=>[x+dx*along+px*across,asphalt+.008,
      z+dz*along+pz*across]
    const a=corner(0,-half),bb=corner(0,half),cc=corner(run,half),d=corner(run,-half)
    backdrop.quad(a,bb,cc,d,tar,[lotUV(a[0],a[2]),lotUV(bb[0],bb[2]),
      lotUV(cc[0],cc[2]),lotUV(d[0],d[2])])
    const yaw=Math.atan2(dx,dz)
    for(let across=-half+1.6;across<half-1;across+=3.1) {
      const bx=x+dx*(run-1.2)+px*across, bz=z+dz*(run-1.2)+pz*across
      barriers.box(bx,asphalt+.30,bz,2.5,.6,.55,concrete,yaw)
      barriers.box(bx,asphalt+.63,bz,2.5,.07,.57,hazard,yaw)
    }
  }
  for(const {x,z,yaw,key,d,color} of plan.tiles) {
    const a=atlas[key][2]/2
    b.push(x,asphalt,z,yaw)
    b.quad([-a,0,d],[a,0,d],[a,0,0],[-a,0,0],{kind:'asphalt',color},sheetUV(key))
    b.pop()
  }
  backdrop.build(ctx,{name:'Courtyards',map:lotAtlas(ctx.low),shadow:false,
    side:FrontSide,finish:roadGlaze,alphaTest:0})
  if(plan.caps?.length) barriers.build(ctx,{name:'Street end barriers',shadow:false})
  const map=asphaltAtlas(ctx.low)
  b.build(ctx,{name:'Asphalt',map,shadow:false,side:FrontSide,finish:roadGlaze,alphaTest:0})
  return map
}

// The same road laid from another map's plan, a few tiles at a time as
// that map streams them in: a tile's corners (as surface() lays them, the
// far end first), stretched to the road's width across.
export function tileCorners({x,z,yaw,d,width},y=asphalt) {
  const a=width/2, c=Math.cos(yaw), s=Math.sin(yaw)
  return [[-a,d],[a,d],[a,0],[-a,0]].map(([u,v])=>[x+c*u+s*v,y,z-s*u+c*v])
}
// Each of that map's tiles also tells the finish where its street's walls
// stand, as surface()'s finish reads them off today's grid: 'lane' per
// corner, the offset from the street's centre line and the distance to
// its fronts by world axis (999 and 0 on the axis it does not cross).
const GRID=`  vec2 grid=vec2(mod(p.x+70.,82.)-41.,mod(p.z+2.,74.)-37.);
  if(p.z<-80.) grid.y=p.z+120.;
  else if(p.z<0.) grid.y=p.z+42.;
  vec2 curb=vec2(13.,abs(p.z+42.)<36.?13.:10.);
  vec2 travel=(curb-sign(ray.xz)*grid)/max(abs(ray.xz),vec2(.001));
  float span=abs(grid.x)<13. ? travel.x : 0.;`
const LANES=`  vec2 grid=vLane.xy;
  vec2 curb=vLane.zw;
  vec2 travel=(curb-sign(ray.xz)*grid)/max(abs(ray.xz),vec2(.001));
  float span=abs(grid.x)<curb.x ? travel.x : 0.;`
// The sheet's material as surface() builds it, for those tiles: oneWay
// reads 'back' and 'express' without the centre line; shade gives up that
// share of a map's higher sun (and its burning edge), as that map's own
// ground does.
export function sheetMaterial(ctx,{oneWay=false,aerial,shade=0}={}) {
  if(!roadGlaze.includes(GRID)) throw new Error('The road finish changed')
  const giveUp=shade ? `lit-=${shade.toFixed(3)}*(direct+glints)*grip*paint;
  if(grade.y>.001)lit-=${shade.toFixed(3)}*grade.y*sunny*4.*shadow*(1.-shadow)*smoothstep(.02,.2,face)*(base*.55+.2)*vec3(1.35,.22,.06);\n` : ''
  const m=ctx.material({name:'Asphalt',map:asphaltAtlas(ctx.low,{oneWay}),side:FrontSide,alphaTest:0,aerial,
    finish:giveUp+roadGlaze.replace(GRID,LANES),bendDecl:'attribute vec4 lane; varying vec4 vLane;',bend:'vLane=lane;'})
  m.fragmentShader='varying vec4 vLane;\n'+m.fragmentShader
  return m
}

export function paving(ctx,edges,lights) {
  const map=surface(ctx)
  streetMetal(ctx,edges,map)
  // Short throws of coloured spill from the projecting signs. Keep the
  // cobalt summer shadow between storefronts, especially at the docks.
  const shops=[
    [40.05,14,1,0,0xffad68], [-2.5,-29.06,0,-1,0xffc781],
    [-42.48,-.13,1,0,0x59edfc], [-41.08,-55.63,1,0,0x6abcf3],
    [65.08,-28.37,-1,0,0xffb056], [65.48,5.53,-1,0,0xffd499],
    [7.37,44.38,0,-1,0xff494a], [40.92,63.67,1,0,0x8df9d3],
    [-41.08,172.37,1,0,0xffbc51], [65.08,145.63,-1,0,0xff5157]
  ]
  for (const [x,z,dx,dz,color] of shops) {
    const heading=Math.atan2(dx,dz)
    lights.shop(x+1.3*dx,z+1.3*dz,heading,color,.165,walkY)
    lights.shop(x+3.5*dx,z+3.5*dz,heading,color,.12,asphalt)
    if(z<90) ctx.light(x+.8*dx,-15.35,z+.8*dz,8.9,color,.91)
  }
}

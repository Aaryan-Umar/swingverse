import { Batch, rng } from '../batch.js'
import { annex, asphalt, avenue, grid, halfRoad } from './map.js'

// The building-less columns at the city's edge (map.js sidewalks): west of
// the first built column, east of the last, and the annex's eastern
// column. Their kerbs already carry pavement, lamps, trees and parked
// cars, but the 64 m lots behind them were bare yard asphalt. Dress them
// as the service yards a city edge actually has: container storage,
// materials, contractor compounds and a few parked trucks, fenced or
// hoarded with a gate to the avenue. Everything is seeded per parcel, so
// no other district's seeded details move; geometry is merged into a
// batch a band of parcels at a time for frustum culling, and the trucks
// ride the fleet's existing parked-truck reserve.

const containerPaints=[0x9a4541,0x4b8085,0xb28545,0x735672,0x99634c,
  0x3f5472,0xb6aa8c,0x5d6e58,0x8c5a3c]
const truckPaints=[0xad3941,0x3f6472,0xb28545,0x5d6e58,0x735672,0x8c5a3c]
const pick=(r,list)=>list[Math.floor(r()*list.length)]

// The parcels, as paving.js lays their blanks: [x0,x1,z0,z1] a column and
// a row between cross streets. The north and south aprons and the strips
// beyond the horizon avenues stay bare: they are the traffic's wrap
// ground, not lots.
export function edgeParcels() {
  const {crossings,bottom}=grid(true), rows=[]
  for(let i=0;i<crossings.length-1;i++)
    rows.push([crossings[i]+halfRoad(crossings[i]),
      crossings[i+1]-halfRoad(crossings[i+1])])
  rows.push([crossings.at(-1)+6,bottom],[annex.top,annex.crossings[0]-6])
  for(let i=0;i<annex.crossings.length-1;i++)
    rows.push([annex.crossings[i]+6,annex.crossings[i+1]-6])
  rows.push([annex.crossings.at(-1)+6,annex.bottom])
  const columns=[
    {name:'west',x0:avenue(-12)+9,x1:avenue(-11)-9,gate:1,from:0},
    {name:'east',x0:avenue(12)+9,x1:avenue(13)-9,gate:-1,from:0},
    // The annex's eastern built column is downtown's last; the next one
    // east is a yard column like the others, annex rows only.
    {name:'annex',x0:avenue(11)+9,x1:avenue(12)-9,gate:1,
      from:rows.findIndex(([z0])=>z0>=annex.top)}
  ]
  const parcels=[]
  for(const col of columns) for(let i=col.from;i<rows.length;i++) {
    const [z0,z1]=rows[i]
    parcels.push({column:col.name,gate:col.gate,row:i,
      x0:col.x0,x1:col.x1,z0,z1,depth:z1-z0})
  }
  return parcels
}

// One parcel's dressing, in world coordinates. Items carry their parcel
// so the builder can band them; kinds: container, crates, drums, pipes,
// skip, pile, barriers, truck, fence, floodlight, marking.
function dress(parcel,items,theme,r) {
  const {x0,z0,depth}=parcel, D=depth
  const add=(kind,u,v,extra={})=>items.push({kind,parcel,
    x:x0+u,z:z0+v,yaw:0,...extra})
  if(D<20) { // The 7 m sliver where the annex meets the old grid.
    for(const u of [14,32,50]) add('barriers',u,3.5,{n:3})
    add('crates',23,3.5,{n:2,yaw:.04})
    add('crates',41,3.5,{n:3,yaw:-.03})
    return
  }
  // Fence or hoarding 5.5 m inside the lot line, clear of the pavement,
  // its trees and lamps, with an 8 m gate on the avenue side.
  const fenceType=r()<.42?'hoard':r()<.72?'chain':'open'
  const gateAt=14+r()*(D-28), gx=parcel.gate>0?58.5:5.5
  if(fenceType!=='open') {
    const seg=(u1,v1,u2,v2)=>items.push({kind:'fence',parcel,type:fenceType,
      x1:x0+u1,z1:z0+v1,x2:x0+u2,z2:z0+v2})
    seg(5.5,5.5,58.5,5.5)
    seg(5.5,D-5.5,58.5,D-5.5)
    const far=parcel.gate>0?5.5:58.5
    seg(far,5.5,far,D-5.5)
    seg(gx,5.5,gx,gateAt-4)
    seg(gx,gateAt+4,gx,D-5.5)
    // Gate posts and a swung-open leaf on the hoarded yards.
    add('gatepost',gx,gateAt-4)
    add('gatepost',gx,gateAt+4)
    if(fenceType==='hoard') items.push({kind:'fence',parcel,type:'hoard',
      x1:x0+gx,z1:z0+gateAt-4,
      x2:x0+gx-parcel.gate*4.2,z2:z0+gateAt-8.2,leaf:true})
  } else {
    for(const v of [12,D/2,D-12]) {
      add('barriers',7,v,{n:2,yaw:Math.PI/2})
      add('barriers',57,v,{n:2,yaw:Math.PI/2})
    }
  }
  add('floodlight',parcel.gate>0?8.5:55.5,10)
  if(r()<.6) add('floodlight',parcel.gate>0?55.5:8.5,D-10)

  const container=(u,v,len,level=0)=>add('container',u,v,
    {len,level,color:pick(r,containerPaints)})
  const crates=(u,v)=>add('crates',u,v,{n:2+Math.floor(r()*2),
    yaw:(r()-.5)*.14,color:pick(r,[0xab7353,0x9a6a4a,0xb98a5e])})
  const drums=(u,v)=>add('drums',u,v,{n:3+Math.floor(r()*2),yaw:r()*3})

  if(theme==='container') {
    // Rows of boxes with a driving lane every fourth column; some slots
    // hold a pair of short boxes, some a second storey.
    for(let i=0,u=11.5;u<54;i++,u+=3.7) {
      if(i%4===3) {
        add('marking',u-1.85,D/2,{w:.16,d:D-19})
        continue
      }
      for(const v of [16.5,30.5,44.5]) {
        if(v+7>D-8||r()>.44) continue
        if(r()<.3) {
          container(u,v-3.3,6.06)
          if(r()<.8) container(u,v+3.3,6.06)
        } else {
          container(u,v,12.19)
          if(r()<.2) container(u,v,12.19,1)
        }
      }
    }
    crates(22.6,11.5); drums(37.4,D-11.5)
  } else if(theme==='materials') {
    for(let u=14;u<53;u+=9.6) for(let v=14;v<D-9;v+=10.4) {
      if(r()>.68) continue
      const roll=r()
      if(roll<.38) { crates(u-1.6,v); if(r()<.7) crates(u+1.7,v+.4) }
      else if(roll<.58) drums(u,v)
      else if(roll<.76) add('pipes',u,v,{yaw:r()<.5?0:Math.PI/2,
        len:7+r()*3})
      else if(roll<.9) add('pallets',u,v,{n:3+Math.floor(r()*4),
        yaw:(r()-.5)*.2})
      else add('pile',u,v,{radius:2.1+r()*.9,
        color:pick(r,[0x9a8d78,0x8a7a66,0xa89a84])})
    }
  } else if(theme==='contractor') {
    const side=parcel.gate>0?48:16
    for(let v=15;v<D-10;v+=9.5) if(r()<.85)
      add('skip',side,v,{yaw:Math.PI/2+(r()-.5)*.06,
        color:pick(r,[0x43786f,0x4a6374,0x926043,0x5e665a])})
    container(parcel.gate>0?15:49,17,12.19)
    if(r()<.7) container(parcel.gate>0?15:49,31.5,12.19)
    add('pile',32,D-15,{radius:2.6+r(),color:0x9a8d78})
    add('pile',25,D-14,{radius:1.9+r()*.7,color:0x8a7a66})
    crates(30,15); crates(38,16); drums(44,D-13)
    add('barriers',32,10.5,{n:3})
  } else { // truck: one parked lorry by the gate, boxes opposite.
    const u=parcel.gate>0?47:17
    add('truck',u,D/2,{yaw:r()<.5?0:Math.PI,
      paint:pick(r,truckPaints)})
    for(const v of [D/2-11,D/2+11])
      add('marking',u,v,{w:7.5,d:.16})
    const far=parcel.gate>0?15:49
    for(const v of [16.5,30.5,44.5]) if(v+7<D-8&&r()<.85) {
      container(far,v,12.19)
      if(r()<.25) container(far,v,12.19,1)
    }
    crates(32,13); crates(33.8,13.4); drums(32,D-12)
    add('skip',parcel.gate>0?47:17,D-13,{yaw:Math.PI/2,color:0x4a6374})
  }
}

export function edgeYardPlan() {
  const parcels=edgeParcels(), items=[]
  // A lorry about every fifth lot: twelve, inside the fleet's reserve of
  // sixteen parked trucks (the rail yard already takes one).
  let trucks=0
  parcels.forEach((parcel,i)=>{
    const r=rng(0x5eed+(parcel.row*131+parcel.x0)*2654435761)
    let theme
    if(parcel.depth>=20&&i%5===2&&trucks<12) { theme='truck'; trucks++ }
    else {
      const roll=r()
      theme=roll<.38?'container':roll<.72?'materials':'contractor'
    }
    parcel.theme=parcel.depth<20?'sliver':theme
    dress(parcel,items,theme,r)
  })
  const counts={}
  for(const item of items) counts[item.kind]=(counts[item.kind]??0)+1
  return {parcels,items,counts}
}

const iron=(color,ao=1)=>({kind:'iron',color,ao})
const zinc=(color,ao=1)=>({kind:'zinc',color,ao})

// A shipping container: body, corrugation ribs and door gear as surface
// quads, so a yard of them stays a few thousand triangles a band.
function drawContainer(b,{len,level,color}) {
  const w=2.44,h=2.59,y=level*h, body=iron(color)
  const rib=iron(color,.78), trim=zinc(color,1.14)
  b.box(0,y+h/2,0,w,h,len,body)
  const ribs=Math.max(3,Math.floor(len/2.4))
  for(const s of [-1,1]) {
    const x=s*(w/2+.015)
    for(let i=0;i<ribs;i++) {
      const z=-len/2+(i+.5)*len/ribs, a=z-.17,c=z+.17
      if(s>0) b.quad([x,y+h-.18,a],[x,y+h-.18,c],[x,y+.18,c],[x,y+.18,a],rib)
      else b.quad([x,y+h-.18,c],[x,y+h-.18,a],[x,y+.18,a],[x,y+.18,c],rib)
    }
    for(const top of [0,1]) {
      const yy=y+(top?h-.09:.09)
      if(s>0) b.quad([x,yy+.09,-len/2],[x,yy+.09,len/2],
        [x,yy-.09,len/2],[x,yy-.09,-len/2],trim)
      else b.quad([x,yy+.09,len/2],[x,yy+.09,-len/2],
        [x,yy-.09,-len/2],[x,yy-.09,len/2],trim)
    }
  }
  for(const s of [-1,1]) { // Door end: panel, locking rods, corner posts.
    const z=s*(len/2+.015), door=iron(color,.88)
    if(s>0) b.quad([-w/2+.12,y+h-.14,z],[w/2-.12,y+h-.14,z],
      [w/2-.12,y+.14,z],[-w/2+.12,y+.14,z],door)
    else b.quad([w/2-.12,y+h-.14,z],[-w/2+.12,y+h-.14,z],
      [-w/2+.12,y+.14,z],[w/2-.12,y+.14,z],door)
    for(const x of [-.82,-.28,.28,.82]) {
      const rod=zinc(0x6a6e75)
      if(s>0) b.quad([x-.03,y+h-.18,z+s*.02],[x+.03,y+h-.18,z+s*.02],
        [x+.03,y+.18,z+s*.02],[x-.03,y+.18,z+s*.02],rod)
      else b.quad([x+.03,y+h-.18,z+s*.02],[x-.03,y+h-.18,z+s*.02],
        [x-.03,y+.18,z+s*.02],[x+.03,y+.18,z+s*.02],rod)
    }
  }
}

function drawFence(b,item) {
  const dx=item.x2-item.x1,dz=item.z2-item.z1,len=Math.hypot(dx,dz)
  const yaw=Math.atan2(dx,dz), h=item.type==='hoard'?2.35:2.15
  b.push((item.x1+item.x2)/2,asphalt,(item.z1+item.z2)/2,yaw)
  const post=zinc(0x565b61), posts=Math.max(1,Math.round(len/6))
  for(let i=0;i<=posts;i++) {
    const z=-len/2+i*len/posts
    // Crossed quads: a post's silhouette for four triangles.
    b.quad([-.07,h+.06,z],[.07,h+.06,z],[.07,0,z],[-.07,0,z],post)
    b.quad([0,h+.06,z-.07],[0,h+.06,z+.07],[0,0,z+.07],[0,0,z-.07],post)
  }
  if(item.type==='hoard') {
    const panels=Math.max(1,Math.round(len/4.5))
    for(let i=0;i<panels;i++) {
      const a=-len/2+i*len/panels,c=a+len/panels
      const shade=i%2?0x7d8478:0x8a917f
      b.quad([0,h,a],[0,h,c],[0,.12,c],[0,.12,a],
        {kind:'paint',color:shade,ao:.92})
    }
    b.box(0,h+.03,0,.09,.07,len,zinc(0x4c5157))
    b.box(0,.07,0,.07,.14,len,{kind:'stone',color:0x77726a})
  } else {
    // Chain-link read from its frame: two rails and a top wire.
    b.box(0,h,0,.055,.055,len,post)
    b.box(0,h*.55,0,.04,.04,len,post)
    b.box(0,.14,0,.04,.04,len,post)
  }
  b.pop()
  return {yaw,len,h}
}

function drawItem(b,item) {
  const {kind,x,z,yaw}=item
  if(kind==='fence') return drawFence(b,item)
  if(kind==='truck') return null // The fleet draws the lorry itself.
  b.push(x,asphalt,z,yaw)
  if(kind==='container') drawContainer(b,item)
  else if(kind==='crates') {
    for(let i=0;i<item.n;i++) {
      const y=i*.94
      b.box(0,y+.47,0,1.34,.92,1.18,{kind:'wood',color:item.color,
        ao:1-.07*(i%2)})
      if(i===item.n-1) b.box(0,y+.9,0,1.42,.07,1.26,
        {kind:'wood',color:0xba8058})
    }
  } else if(kind==='drums') {
    for(let i=0;i<item.n;i++) {
      const u=(i%3-1)*.68,v=(Math.floor(i/3)-.5)*.68
      const paint=iron([0x85493f,0x484355,0x4b6374][i%3])
      b.rod([u,0,v],[u,.96,v],.315,paint,7)
    }
  } else if(kind==='pipes') {
    const paint=zinc(0x7d838c)
    for(const [u,y] of [[-.42,.3],[0,.3],[.42,.3],[-.21,.82],[.21,.82]])
      b.rod([u,y,-item.len/2],[u,y,item.len/2],.3,paint,6)
    for(const v of [-item.len/3,item.len/3])
      b.box(0,.14,v,1.5,.28,.24,{kind:'wood',color:0x8a6548})
  } else if(kind==='pallets') {
    for(let i=0;i<item.n;i++)
      b.box(0,.09+i*.17,0,1.5,.13,1.3,{kind:'wood',
        color:i%2?0xa87c52:0xba8a5e,ao:.95})
    b.box(0,.16+item.n*.17,0,1.3,.5,1.1,{kind:'paper',color:0xcbb894})
  } else if(kind==='skip') {
    const paint=iron(item.color)
    b.box(0,.62,0,3.6,1.05,1.8,paint)
    b.box(0,1.18,0,3.74,.12,1.94,iron(item.color,.8))
    b.box(0,1.06,0,3.3,.3,1.5,{kind:'tar',color:0x3a3835})
    b.box(0,.08,0,3.3,.16,1.6,zinc(0x4c5157))
  } else if(kind==='pile') {
    b.rod([0,0,0],[0,item.radius*.62,0],item.radius,
      {kind:'sand',color:item.color},8,.12)
  } else if(kind==='barriers') {
    for(let i=0;i<item.n;i++) {
      const u=(i-(item.n-1)/2)*3.1
      b.box(u,.3,0,2.5,.6,.55,{kind:'stone',color:0x8d8a84})
      b.box(u,.63,0,2.5,.07,.57,{kind:'paint',color:0xc9a24a})
    }
  } else if(kind==='gatepost') {
    b.box(0,1.28,0,.18,2.56,.18,zinc(0x4c5157))
  } else if(kind==='floodlight') {
    b.rod([0,0,0],[0,7.2,0],.09,zinc(0x4c5157),5,.06,false)
    b.box(0,.25,0,.44,.5,.44,{kind:'stone',color:0x77726a})
    b.box(0,7.32,0,.95,.16,.3,zinc(0x3c4147))
    b.box(0,7.2,.1,.8,.06,.2,{kind:'light',color:0xffc98a,glow:-1.6})
  } else if(kind==='marking') {
    const {w,d}=item
    b.quad([-w/2,.035,d/2],[w/2,.035,d/2],[w/2,.035,-d/2],
      [-w/2,.035,-d/2],{kind:'paint',color:0xd8c98a,ao:.8})
  }
  b.pop()
  return null
}

// Collision and contact shadows, matching the drawn silhouettes.
function register(ctx,item,fence) {
  const {kind,x,z,yaw}=item, solid=ctx.solid?.bind(ctx)
  if(!solid) return
  const prop={tag:'prop',grip:false,roof:false,yaw}
  if(kind==='container'&&item.level===0)
    solid(x,asphalt+2.59/2,z,2.44,2.59,item.len,
      {tag:'yard',grip:true,yaw})
  else if(kind==='container')
    solid(x,asphalt+2.59*1.5,z,2.44,2.59,item.len,
      {tag:'yard',grip:true,yaw})
  else if(kind==='crates') solid(x,asphalt+item.n*.47,z,1.4,item.n*.94,1.24,prop)
  else if(kind==='drums') solid(x,asphalt+.48,z,2,.96,1.4,prop)
  else if(kind==='pipes') solid(x,asphalt+.55,z,1.3,1.1,item.len,prop)
  else if(kind==='pallets') solid(x,asphalt+.5,z,1.5,1,item.n>4?1.4:1.3,prop)
  else if(kind==='skip') solid(x,asphalt+.62,z,3.6,1.24,1.8,prop)
  else if(kind==='pile') ctx.disc?.(x,asphalt+item.radius*.31,z,
    item.radius*.8,item.radius*.62)
  else if(kind==='barriers') solid(x,asphalt+.33,z,item.n*3.1,.66,.55,prop)
  else if(kind==='gatepost') solid(x,asphalt+1.25,z,.18,2.5,.18,prop)
  else if(kind==='floodlight') ctx.disc?.(x,asphalt+3.6,z,.16,7.2)
  else if(kind==='fence'&&fence)
    solid((item.x1+item.x2)/2,asphalt+fence.h/2,(item.z1+item.z2)/2,
      .12,fence.h,fence.len,{tag:'prop',grip:false,roof:false,yaw:fence.yaw})
  else if(kind==='truck') {
    // The rail yard's two-box lorry body, turned to this yaw.
    const fx=Math.sin(yaw),fz=Math.cos(yaw),parked={tag:'parked',grip:false,yaw}
    solid(x-fx*.88,asphalt+1.52,z-fz*.88,2.2,3.04,4.66,parked)
    solid(x+fx*2.36,asphalt+1.185,z+fz*2.36,2.05,2.37,1.825,parked)
  }
  if(kind==='container'&&item.level===0)
    ctx.contact?.(x,asphalt,z,1.7,item.len/2+.4,.5,yaw)
  else if(kind==='skip'||kind==='crates'||kind==='truck')
    ctx.contact?.(x,asphalt,z,kind==='truck'?1.6:2.1,
      kind==='truck'?3.6:1.2,.5,yaw)
}

export function edgeYards(ctx) {
  if(ctx.borough!==true) return null
  const {parcels,items,counts}=edgeYardPlan()
  const trucks=ctx.parkedTrucks??=[]
  for(const item of items) if(item.kind==='truck')
    trucks.push({x:item.x,z:item.z,yaw:item.yaw,paint:item.paint})
  // A batch a band of four parcels down each column: near bands draw,
  // the rest frustum-cull, and the whole set is one material.
  const material=ctx.material({name:'Edge yards'})
  const bands=new Map()
  parcels.forEach((parcel,i)=>{
    const key=parcel.column+'/'+Math.floor(
      parcels.filter(p=>p.column===parcel.column).indexOf(parcel)/4)
    if(!bands.has(key)) bands.set(key,new Batch())
    parcel.band=bands.get(key)
    parcel.index=i
  })
  let triangles=0
  for(const item of items) {
    const b=item.parcel.band, before=b.indexCount
    const fence=drawItem(b,item)
    triangles+=(b.indexCount-before)/3
    register(ctx,item,fence)
  }
  let lights=0
  for(const item of items) {
    if(item.kind!=='floodlight') continue
    // One real light a few lots: the nearest six reach the shader, and
    // the street lamps already carry the kerbs.
    if(item.parcel.index%3===0&&item.x<item.parcel.x0+32) {
      ctx.light?.(item.x,asphalt+7.1,item.z,17,0xffc98a,.8)
      lights++
    }
  }
  const meshes=[]
  for(const [key,b] of bands) {
    if(!b.indexCount) continue
    meshes.push(b.build(ctx,{name:'Edge yards • '+key,material}))
  }
  return {parcels:parcels.length,counts,triangles,meshes:meshes.length,
    trucks:counts.truck??0,lights}
}

import {rng} from '../batch.js'
import {outline,span,surface} from '../borough/attic/surface.js'
import {ink,mix} from '../borough/attic/common.js'
import {access} from '../borough/attic/access.js'
import {works} from '../borough/attic/works.js'
import {tank} from '../borough/attic/tank.js'
import {pergola,terrace,walk,borders,gardenSolids} from './rooftops/garden.js'
import {northlights,lightsSolids} from './rooftops/northlights.js'
import {station,stationSolids} from './rooftops/station.js'
import {cooler} from './rooftops/cooler.js'
import {steam} from './rooftops/steam.js'
import {treads,path} from './rooftops/treads.js'
import {clerestory,shuffleboard} from './rooftops/clubhouse.js'
import {landings,fitting,landingSolids,clothesline,loft,seats,studio,aerial,lettering} from './rooftops/afterhours.js'

const draw={loft,seats,studio,aerial,shuffleboard,pergola,terrace,walk,station,cooler,tank,steam,
  northlights,wash:access,hatch:works,light:works,plant:works,flue:access,shed:access}
const cost={pergola:24,terrace:10,station:22,cooler:10,light:16,plant:10,shed:12,flue:20,hatch:2,steam:0}
const stages=[Infinity,240,135,68,40]

// w,d describe the central construction. Reserve more room for seats,
// service access, and the full reach of the garden and radio equipment.
function design(r,type,seed) {
  const random=rng(seed), j={type,seed}
  switch (type) {
    case 'pergola': {
      const canvas=r.district==='orchestra'||(r.old && random()<.56)
      Object.assign(j,{w:7.6+random()*3.32,d:4.24+random()*1.57,h:2.78+random()*.32,
        rise:canvas?.38:.65,canvas})
      j.height=j.h+j.rise+.19
      break
    }
    case 'terrace': {
      Object.assign(j,{w:4.59+random()*2.8,d:1.33+random()*.39,h:.65+random()*.21,
        tree:random()<.69,height:4.8,ad:3.88})
      break
    }
    case 'tank': {
      const rad=1.78+random()*.66,lift=3.09+random()*2.71
      const barrel=rad*(1.67+random()*.76),roof=rad*(.33+random()*.21)
      Object.assign(j,{rad,lift,barrel,roof,w:2*rad,d:2*rad,h:lift+barrel+roof,
        core:random()<.44,aw:2*rad+1.7,ad:2*rad+1.83})
      j.painted=j.core && random()<.54
      j.cost=j.core?(j.painted?80:56):66
      break
    }
    case 'station': {
      const mast=4.96+random()*3.7
      Object.assign(j,{w:5.72+random()*2.38,d:3.84+random()*.59,h:3.34+random()*.52,
        rise:0,mast,mode:r.old?'shop':'plant',crest:{kind:'rig'}})
      j.height=j.h+mast+.23
      break
    }
    case 'cooler':
      Object.assign(j,{w:5.37+random()*2.38,d:2.39+random()*.57,h:1.38+random()*.56})
      j.height=j.h+1
      break
    case 'steam': {
      const radius=.256+random()*.137, twin=random()<.57
      Object.assign(j,{w:3.88+random()*3.77,d:twin?1.61:radius*2.44,
        h:radius*2.31+.26+random()*.1,radius,twin})
      break
    }
    case 'shed':
      Object.assign(j,{w:3.86+random()*2.64,d:2.95+random(),h:3.1+random()*.43,
        rise:0,mode:r.old?'stairs':'lobby',crest:{kind:'stairs'}})
      break
    case 'light': {
      Object.assign(j,{w:4.3+random()*3.73,d:1.95+random()*1.07,h:.86+random()*.37})
      // Reproduce the rake and off-centre ridge of the workshop skylight.
      const frame=rng(seed ^ 0x2224)
      j.eave=j.h-(.286+.113*frame())
      j.ridge=j.d*(frame()-.5)*.27
      break
    }
    case 'plant':
      Object.assign(j,{w:3.93+random()*2.71,d:2.18+random()*.51,h:1.21+random()*.91})
      break
    case 'flue':
      Object.assign(j,{w:1.26+random()*.64,d:.91+random()*.34,h:1.51+random()**2*2.26})
      j.height=j.h+.56
      break
    case 'hatch':
      Object.assign(j,{w:1.59+random()*.95,d:1.28+random()*.39,h:.15+random()*.035})
  }
  j.cost??=cost[type]
  j.aw??=j.w+1.22
  j.ad??=j.d+1.33
  j.height??=j.h+.26
  return j
}

function clear(p,r,j) {
  const {m,c,s}=r
  const x=m.x+j.x*c+j.z*s, z=m.z-j.x*s+j.z*c
  const w=(Math.abs(c)*j.aw+Math.abs(s)*j.ad)*.5
  const d=(Math.abs(c)*j.ad+Math.abs(s)*j.aw)*.5
  const sun=p.x+x+w>-.18*(p.z+z+d) && p.x+x-w<-.375*(p.z+z-d)
  if (m.top+j.height>Math.min(sun?80:Infinity,(p.cap??Infinity)+11.95)) return false
  if (m.keepClear) for (const [u,v,a,b] of m.keepClear) {
    if (Math.abs(x-u)<w+a*.5+.62 && Math.abs(z-v)<d+b*.5+.62) return false
  }
  // Check the entire fixture against every intersecting setback. The
  // extra space leaves a path beside stone trim and projecting balconies.
  for (const q of p.masses) {
    if (q===m || q.top<m.top+.02 || q.base>m.top+j.height+2) continue
    const dx=q.x-x, dz=q.z-z, t=1.22
    const extent=(q.w+q.d)*.5
    if (Math.abs(dx)>w+extent+t || Math.abs(dz)>d+extent+t) continue
    let outside=false
    for (const f of q.faces) {
      const reach=(Math.abs(f.nx*c-f.nz*s)*j.aw+Math.abs(f.nx*s+f.nz*c)*j.ad)*.5
      if ((x-f.x)*f.nx+(z-f.z)*f.nz>reach+t) { outside=true; break }
    }
    if (!outside) return false
  }
  return true
}

function place(p,r,j) {
  if (j.ad>r.d-2.25) return false
  const random=rng(j.seed ^ 0x9e3521)
  const main=r.items[0]
  const front=main?!main.front:random()<.5
  const left=main?main.x>0:random()<.5
  const inset=.035+.27*random()**2
  for (let i=0;i<5;i++) {
    j.front=!!(i%2)!==front
    const reach=(r.d-j.ad)*.5-1.16
    const move=i===4?0:i>=2?.52:1-random()*.21
    j.z=(r.far+r.near)*.5+(j.front?-1:1)*reach*move
    const bounds=span(r,j.z,j.ad,0,true)
    if (!bounds) continue
    const length=bounds[1]-bounds[0]-j.aw
    if (length<0) continue
    for (let v=0;v<2;v++) {
      j.x=bounds[0]+j.aw*.5+length*(left!==!!v?inset:1-inset)
      if (r.items.some(t=>Math.abs(t.x-j.x)<(t.aw+j.aw)*.5+2 &&
        Math.abs(t.z-j.z)<(t.ad+j.ad)*.5+2)) continue
      if (!clear(p,r,j)) continue
      r.items.push(j)
      return true
    }
  }
  return false
}

function extend(p,r,garden) {
  const {w,d,seed,x,z,front}=garden
  for (const depth of [d*1.56,d,4]) {
    const j={type:'walk',w:w+.27,d:depth,height:1.31,seed,x,front,
      aw:w+.62,ad:depth+.54,z:z+(front?1:-1)*((d+depth)*.5+.17)}
    const spanX=span(r,j.z,j.ad,0,true)
    if (!spanX || x-j.aw*.5<spanX[0] || x+j.aw*.5>spanX[1]) continue
    if (r.items.some(q=>q!==garden && Math.abs(q.x-x)<(q.aw+j.aw)*.5+1.46 &&
      Math.abs(q.z-j.z)<(q.ad+j.ad)*.5+1.76)) continue
    if (!clear(p,r,j)) continue
    r.items.push(j)
    register(p,r,j)
    return
  }
}

function workshops(p,roofs) {
  let banks=0
  for (const r of roofs) {
    const garden=r.items.find(j=>j.type==='pergola')
    if (garden) {
      extend(p,r,garden)
      if (p.district==='seaport') {
        place(p,r,{type:'shuffleboard',seed:r.m.seed,w:10.6,d:17.8,aw:11.6,ad:18.8,
          height:.1,cost:2,fixed:true})
      }
      continue
    }
    if (banks===2 || r.area<430 || r.items.some(j=>j.type==='terrace')) continue
    if (r.area<720 && r.m.type!=='mill') continue
    const seed=r.m.seed ^ 0x5763a, random=rng(seed)
    const ridges=r.area>840 && random()<.59?3:2
    const w=Math.min(14.2,Math.max(6.73,Math.sqrt(r.area)*(.295+random()*.167)))
    const d=ridges*(2.72+random()*.597)
    const j={type:'northlights',seed,w,d,ridges,h:.712+random()*.196,height:1.12,aw:w+.78,ad:d+.78}
    if (place(p,r,j)) {
      register(p,r,j)
      banks++
    }
  }
}

function register(p,r,j) {
  const x=r.m.x+j.x*r.c+j.z*r.s, z=r.m.z-j.x*r.s+j.z*r.c
  const yaw=r.yaw+(j.front?0:Math.PI)+(j.turn??0)
  const c=Math.cos(yaw), s=Math.sin(yaw)
  function solid(u,y,v,w,h,d,grip=false,radius=0,slope=0,turn=0) {
    p.solid(x+u*c+v*s,r.m.top+y,z-u*s+v*c,w,h,d,{yaw:yaw+turn,grip,r:radius,slope,tag:grip?'building':'prop'})
  }
  const {w,h,d,type}=j
  if (type==='pergola') p.light(x,r.m.top+h-.41,z,5.66,0xffad64,1.14)
  if (type==='pergola' || type==='terrace' || type==='walk') return gardenSolids(j,solid)
  if (type==='loft'||type==='seats'||type==='studio'||type==='aerial') return landingSolids(j,solid)
  if (type==='northlights') return lightsSolids(j,solid)
  if (type==='station') return stationSolids(j,solid)
  if (type==='light') {
    const rise=h-j.eave
    solid(0,j.eave*.5,0,w,j.eave,d)
    for (const s of [-1,1]) {
      const end=d*.5*s, depth=Math.abs(end-j.ridge)
      solid(0,h-rise*.5,(end+j.ridge)*.5,w,.114,depth,false,0,-s*rise/depth)
    }
    return
  }
  if (type==='steam') {
    solid(0,h*.5,j.twin?-.361:0,w-j.radius*.46,h,2*j.radius)
    if (j.twin) solid(0,.411,.331,w-.49,.822,.436)
    return
  }
  if (type==='tank') {
    // Taper the walkable part of the cap in steps, so feet can reach
    // the summit without snagging below the hatch.
    const H=j.barrel+.024
    solid(0,j.lift+H*.5,0,w,H,d,true,j.rad)
    const rings=Math.ceil(j.roof/.213), step=j.roof/rings
    for (let i=1;i<=rings;i++) {
      // The foot already extends .35m beyond its centre.
      const radius=Math.max(.086,j.rad*(1-(i-.5)/rings)-.35)
      solid(0,j.lift+H+step*(i-.5),0,2*radius,step,2*radius,true,radius)
    }
    const core=j.core?1.51*j.rad:.43
    solid(0,j.lift*.5,0,core,j.lift,core,j.core)
    const edge=j.core?-1:1
    solid(0,j.lift-.12,(j.rad+.05)*edge,1.65,.17,.98,true)
    solid(0,(j.lift+j.barrel)*.5,(j.rad+.33)*edge,.7,j.lift+j.barrel-.3,.071)
    if (!j.core) for (const a of [-1,1]) for (const b of [-1,1]) {
      solid(a*j.rad*.64,j.lift*.5,b*j.rad*.64,.23,j.lift,.23)
    }
    return
  }
  const y=h+(type==='plant'||type==='shed'?.08:0)
  const shift=j.shift??0
  solid(shift,y*.5,0,w,y,d,y>1.2)
  if (type==='wash') clothesline(j,solid)
  if (type==='flue'||type==='wash') {
    const n=w>1.66?3:2, radius=Math.min(.242,w/n*.368)
    const random=rng(j.seed+5817)
    random() // terracotta glaze
    for (let i=0;i<n;i++) {
      const height=.41+.112*random()
      solid(shift+(i+.5-n*.5)*w/n,h+height*.5,0,radius*2,height,radius*2,false,radius)
    }
  }
  if (type==='cooler') {
    for (const side of [-1,1]) {
      const radius=d*.358
      solid(w*side*.246,h+.366,0,2*radius,.732,2*radius,true,radius)
    }
  }
}

function plan(p) {
  let budget=150, big=false, count=0 // PC-grade rooftop density: more plant/tanks/cooler/flue per block; distance stages shed it
  const roofs=[], random=rng(p.seed ^ 0x9a51c)
  for (const m of p.masses) {
    if (!m.roof || m.top< -13.4) continue
    const r=outline(m)
    if (!r) continue
    for (const e of r.edges) e.reserve=Math.max(1.24,e.reserve)
    r.district=p.district
    r.items=[]
    r.weight=Math.min(r.area,1100)*(.62+.62*random())+m.top*2.6
    roofs.push(r)
  }
  roofs.sort((a,b)=>b.weight-a.weight)
  const port=p.district==='seaport', park=p.district==='battery'||p.district==='gardens'
  const u=random()
  const special=u<(port?.46:.12)?'tank':u<(port?.58:park?.72:.47)?'pergola':
    u<(port?.77:park?.87:.79)?'station':'cooler'
  const used=new Set()
  function tryFit(r,type,seed) {
    const j=design(r,type,seed)
    if (j.cost>budget && (type==='tank'||type==='station'||type==='pergola')) return false
    if (!place(p,r,j)) return false
    // Reserve a single permanent quad for the seaport games deck.
    if (port && type==='pergola') budget-=2
    j.fixed=j.cost>0 && budget>=j.cost
    if (j.fixed) budget-=j.cost
    used.add(type)
    count++
    register(p,r,j)
    return true
  }
  for (const r of roofs) {
    if (special==='tank' && (!r.old || r.m.top>97)) continue
    if (r.area>110 && tryFit(r,special,r.m.seed^0x2453e)) { big=true; break }
  }
  // The port signal house keeps its mast in the skyline pass. Give
  // the smaller roof gardens the same range as the other planter beds.
  const extras=port?roofs.filter(r=>r.m.outbuilding):[]
  const signal=extras.some(r=>r.m.outbuilding==='station')
  if (signal) budget-=cost.station
  const garden=big && special==='pergola'
  const limit=10+Math.floor(random()*4)
  const terraceChance=park?.87:port?.18:.39
  for (let turn=0;turn<3 && count<limit;turn++) for (const r of roofs) {
    if (count===limit) break
    if (r.area<[46,209,765][turn] || r.items.length!==turn) continue
    const seed=r.m.seed^(0x3bf5d+73*turn), m=r.m, v=random()
    const mill=m.type==='mill', home=m.type==='suite'||m.type==='home'||m.type==='stack'
    let type
    if (!used.has('terrace') && !garden && !mill && r.area>93 &&
        v<terraceChance*(home?1.52:1)) type='terrace'
    else if (!used.has('cooler') && (mill?v>.57:!home && v>.83)) type='cooler'
    else if (!used.has('shed') && v<(home?.49:.24) && !r.items.some(j=>j.type==='station')) type='shed'
    else if (r.old && !used.has('flue') && v<(home?.76:.34)) type='flue'
    else if (v<.427 && !used.has('plant')) type='plant'
    else if (v<.677 && !r.items.some(j=>j.type==='light')) type='light'
    else if (used.has('steam') && !r.items.some(j=>j.type==='plant')) type='plant'
    else type='steam'
    if (!tryFit(r,type,seed) && !used.has('flue')) tryFit(r,'flue',seed)
  }
  let hatches=0
  for (const r of roofs) {
    if (r.area<57 || hatches>=10 || r.items.some(j=>j.type==='station'||j.type==='shed'||j.core)) continue
    if (tryFit(r,'hatch',r.m.seed^0x7e53)) hatches++
  }
  workshops(p,roofs)
  for (const r of extras) {
    if (r.m.outbuilding==='station') budget+=cost.station
    tryFit(r,r.m.outbuilding,r.m.seed^0x1cb)
  }
  let routes=0
  for (const r of roofs) {
    treads(p,r,clear)
    if (r.walkway && ++routes>=2) break
  }
  // Fit the hand-placed details after routing. Use the same setbacks,
  // reserved strips and service corridors as the original plant.
  const sites=landings[p.k+'.'+p.n]
  if (sites) for (const [index,type,x,z,front] of sites) {
    const r=roofs.find(t=>t.m===p.masses[index])
    if (!r) continue
    const j=Object.assign(fitting(r,type,design),{x,z,front})
    const bounds=span(r,z,j.ad,0,true)
    if (!bounds || x-j.aw*.5<bounds[0] || x+j.aw*.5>bounds[1] || !clear(p,r,j)) continue
    const near=(u,v,w,d)=>Math.abs(x-u)<(w+j.aw)*.5+1 && Math.abs(z-v)<(d+j.ad)*.5+1
    if (r.items.some(q=>near(q.x,q.z,q.aw,q.ad)) || r.walkway?.lines.some(q=>near(...q))) continue
    // A tall silhouette takes priority over small fixtures in the
    // skyline pass. Those fixtures retain their usual 240 m fallback.
    if (type==='tank'||type==='studio'||type==='loft'||type==='aerial') {
      const low=roofs.flatMap(t=>t.items).filter(q=>q.fixed &&
        ['hatch','light','plant','cooler','flue'].includes(q.type)).sort((a,b)=>a.height-b.height)
      if (budget+low.reduce((sum,q)=>sum+q.cost,0)<j.cost) continue
      for (const q of low) {
        if (budget>=j.cost) break
        q.fixed=false
        budget+=q.cost
      }
      j.fixed=true
      budget-=j.cost
    }
    r.items.push(j)
    register(p,r,j)
  }
  return roofs
}

// Mitre the cap normally until a private terrace, sign or bridge comes
// all the way to the edge. At those openings stop and return the stone.
function reservedCurb(b,r) {
  const {m,edges}=r
  const face=ink(m.cornice,r.old?'stone':'zinc')
  const back=ink(mix(m.color,m.tar,.46),r.old?'stone':'iron',.78)
  const rim=ink(mix(m.cornice,0xe7c2a4,.35),'zinc')
  const h=.204
  for (let i=0;i<edges.length;i++) {
    const a=edges[i],t=edges[(i+1)%edges.length]
    const [x,z]=m.points[i], [u,v]=m.points[(i+1)%edges.length]
    const runs=[[0,1]]
    for (const [cx,cz,w,d] of m.keepClear) {
      let l=0,end=1
      for (const [offset,delta,width] of [[x-cx,u-x,w],[z-cz,v-z,d]]) {
        const radius=width*.5+.49
        if (Math.abs(delta)<1e-6) {
          if (Math.abs(offset)>radius) end=-1
        } else {
          const mid=-offset/delta, spread=radius/Math.abs(delta)
          l=Math.max(l,mid-spread)
          end=Math.min(end,mid+spread)
        }
      }
      if (l>=end) continue
      for (let k=runs.length-1;k>=0;k--) {
        const [left,right]=runs[k]
        if (left>=end || right<=l) continue
        runs.splice(k,1)
        if (left<l) runs.push([left,l])
        if (right>end) runs.push([end,right])
      }
    }
    const pt=(u,inset,y)=>[a.x+(t.x-a.x)*u+(a.dx+(t.dx-a.dx)*u)*inset,
      y,a.z+(t.z-a.z)*u+(a.dz+(t.dz-a.dz)*u)*inset]
    for (const [l,R] of runs) {
      b.quad(pt(l,.044,0),pt(R,.044,0),pt(R,.044,h),pt(l,.044,h),face)
      b.quad(pt(l,.044,h),pt(R,.044,h),pt(R,.32,h),pt(l,.32,h),rim)
      b.quad(pt(l,.32,h),pt(R,.32,h),pt(R,.32,0),pt(l,.32,0),back)
      b.quad(pt(l,.32,.121),pt(R,.32,.121),pt(R,.46,.018),pt(l,.46,.018),r.shade)
      for (const u of [l,R]) if (u && u<1) b.quad(pt(u,.044,0),pt(u,.32,0),pt(u,.32,h),pt(u,.044,h),face)
    }
  }
}

function paint(b,r,stage,foliage=false) {
  b.push(r.m.x,r.m.top,r.m.z,r.yaw)
  if (!foliage && stage<=135) {
    if (!r.m.keepClear?.length) surface(b,r,stage)
    else if (stage===135 && r.m.ledge) reservedCurb(b,r)
    if (r.walkway) path(b,r,stage)
  }
  for (const j of r.items) {
    if (stage===Infinity && !j.fixed) continue
    b.push(j.x,0,j.z,(j.front?0:Math.PI)+(j.turn??0))
    if (foliage && j.type==='seats') seats(b,r,j,stage,true)
    else if (foliage) borders(b,r,j,stage)
    else {
      const fit=j.type==='plant' && r.district==='gardens' && r.m.type==='deco'?
        clerestory:draw[j.type]
      if (stage===240) {
        if (!j.fixed && j.cost) fit(b,r,j,Infinity)
        // Merge the attic's distant trim pass into our middle distance.
        if (j.type==='tank'||j.type==='station'||j.type==='shed') fit(b,r,j,430)
      }
      fit(b,r,j,stage)
    }
    b.pop()
  }
  b.pop()
}

export function rooftops(p) {
  for (const r of plan(p)) {
    const leaves=r.items.some(j=>j.type==='pergola'||j.type==='terrace'||j.type==='seats')
    const sign=r.items.find(j=>j.type==='studio')
    if (sign) p.draw(240,b=>{
      b.push(r.m.x,r.m.top,r.m.z,r.yaw)
      b.push(sign.x,0,sign.z,(sign.front?0:Math.PI)+sign.turn)
      lettering(b,sign)
      b.pop()
      b.pop()
    },'orchestra')
    for (const stage of stages) {
      if ((stage===Infinity && !r.items.some(j=>j.fixed)) ||
          (stage===240 && !r.items.some(j=>j.cost || j.type==='northlights'||j.type==='seats'))) continue
      p.draw(stage,b=>paint(b,r,stage))
      if (leaves && stage===68 && p.ironAtlas) p.draw(stage,b=>paint(b,r,stage,true),'iron')
    }
  }
}

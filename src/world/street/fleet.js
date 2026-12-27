import {
  DoubleSide, DynamicDrawUsage, Frustum, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry,
  ShaderMaterial, Sphere
} from 'three'
import { Batch, rng } from '../batch.js'
import { motor, motorBend, motorPaint, motorShapes } from './motors.js'
import { haul, haulBend, haulPaint, haulColors } from './haul.js'
import { annex, avenue, grid, halfRoad, asphalt } from './map.js'
import { nearby } from './nearby.js'
import { roadSpray } from './spray.js'
import { createOwnTraffic } from '../../island/traffic/own-cars-view.js'
import { densityKeep } from '../../island/traffic/react.js'

const bodyColors = [
  0xe4e0cf,0xc1c5cc,0x898d9f,0x434468,0x4d657c,0x333c55,0x385f69,
  0x902f41,0xc34542,0xd6cabd,0x474352,0x526488,0x735866,0x43736c
]
const choose = (a,r) => a[Math.floor(a.length*r())]
// Compare the swatches together while the street is being laid out.
// In particular, line up two silvers at one signal and their headlights
// make them read as the same car, even when the shapes differ.
const nearbyColors=(a,b)=>b!=null && Math.hypot((a>>16)-(b>>16),
    ((a>>8)&255)-((b>>8)&255),(a&255)-(b&255))<87
const enamelAccent=[0x993642,0x357674,0xc0966b,0x3b4f76,0xb4ccd1,0x774360,0xd36a48]
function respray(car,lead,beside) {
  if(car.type!=='sedan' && car.type!=='wagon')return
  for(let j=0;j<enamelAccent.length;j++){
    if(!nearbyColors(car.paint,lead?.paint) && !nearbyColors(car.paint,beside?.paint))break
    car.paint=enamelAccent[(car.id*5+3*j)%enamelAccent.length]
  }
}
export function separate(car,lead,beside) {
  const a=lead?.type,b=beside?.type
  const type=car.type
  if((type===a || type===b) && (type==='sedan'||type==='wagon'||type==='taxi')) {
    const canUseCab=a!=='taxi' && b!=='taxi'
    if(a!=='sedan' && b!=='sedan') car.type='sedan'
    else if(canUseCab && (a==='wagon'||b==='wagon'||beside&&car.id%3===0))car.type='taxi'
    else car.type='wagon'
    if(car.type==='taxi')car.paint=car.id%2 ? 0xfbc52f : 0xffae1a
    else if(type==='taxi')car.paint=bodyColors[(car.id*19)%bodyColors.length]
  }
  respray(car,lead,beside)
}
export const enamel = (type,r) => {
  if (type === 'bus') return choose([0xeee2ca,0xd8d8e2,0xdedbd2],r)
  if (type === 'taxi') return choose([0xffae1a,0xf8bf23,0xec941c,0xfbc52f],r)
  if (type === 'van') return choose([0xd4c6bb,0xf4e4c5,0xb2bfcd,0x436879,0x9a3a45],r)
  return choose(bodyColors,r)
}
const dimensions = {
  bus:[2.27,3.13,10.66], truck:[2.2,3.04,6.55], van:[2.12,2.27,5.5], wagon:[1.88,1.64,4.6],
  taxi:[1.88,1.52,4.6], sedan:[1.88,1.46,4.6]
}
// Reserve the full curve of the bus nose in traffic. The rider's support
// ends a little sooner, just where the roof rolls into the windscreen.
const envelope={...dimensions,bus:[2.42,3.13,11]}
export const halfLength=type=>envelope[type][2]/2
export const halfWidth=type=>envelope[type][0]/2
// Hood height, cabin width and length, and the roof's offset from the
// axles' midpoint. Parked vehicles can be climbed from the sidewalk.
const cabins = {
  taxi:[.934,1.55,2.12,-.263],
  truck:[2.37,2.2,4.66,-.875],
  sedan:[.946,1.53,2.19,-.283],
  wagon:[.981,1.52,2.63,-.595],
  van:[1.046,1.805,4.18,-.376]
}

function parkedBody(ctx,x,z,yaw,size,profile) {
  const [w,h,d]=size, shape={yaw,grip:false,tag:'parked'}
  const hood=profile?.[0]??h
  ctx.solid(x,asphalt+hood/2,z,w,hood,d,shape)
  if(profile) {
    const [,width,length,center]=profile
    ctx.solid(x+Math.sin(yaw)*center,asphalt+(h+hood)/2,z+Math.cos(yaw)*center,width,h-hood,length,shape)
  }
}

// A parked car's bodies from the car alone ({x, z, dx, dz, type}), the same
// each time they are asked for: a map that brings its ground a part at a
// time makes them as the ground under the car comes.
export function kerbBody(ctx,car,sizes=envelope,profiles=cabins) {
  parkedBody(ctx,car.x,car.z,Math.atan2(car.dx,car.dz),sizes[car.type],profiles[car.type])
}

function parked(ctx,edges,cars,r=rng(914),areas=nearby(338,28)) {
  for (const e of edges) {
    if (e.z === -110) continue
    const start=cars.length
    const trestle = e.z === -55 || e.z === -29
    // Fit the pull-ins *between* the concrete shoes of the el columns.
    const spaces = trestle ? [-18,-1,16] : [-18,-11,-4,3,10,17]
    for (const slot of spaces) {
      if (e.shelter && slot > 3 || r() < (e.dist < 75 ? .39 : e.outer ? .61 : .5)) continue
      const type = choose(['sedan','sedan','wagon','sedan','van','wagon','sedan'], r)
      const along = (trestle && e.face === 'N' ? -slot : slot) + (r()-.5)*.68
      const out=5.27+.16*r(), yaw=e.yaw-Math.PI/2+.052*(r()-.5)
      const dx=Math.sin(e.yaw), dz=Math.cos(e.yaw)
      const x=e.x+along*dz+out*dx, z=e.z-along*dx+out*dz
      const fx=Math.sin(yaw),fz=Math.cos(yaw)
      const paint=enamel(type,r)
      if(e.bike || e.works&&(slot===-11||slot===-4)) continue
      const car={x,z,dx:fx,dz:fz,type,paint,id:cars.length}
      if(cars.length>start)respray(car,cars.at(-1))
      cars.push(car)
      parkedBody(ctx,x,z,yaw,dimensions[type],cabins[type])
    }
    if(cars.length>start) areas.add({x:e.x,z:e.z,start,end:cars.length})
  }
  return areas
}

// Seconds after the start of the signal cycle for the specified approach.
// Stagger neighboring junctions so the changes roll down a street in waves.
export function phase(x,z,alongZ) {
  return 6.2 + 2.8*Math.sin(.018*x+.028*z) - (alongZ ? 15 : 0)
}
const mod = (n,m) => n - m*Math.floor(n/m)

function sideStreet(z,d,avenues) {
  const stops = []
  for (const x of (d === 1 ? avenues : [...avenues].reverse()))
    stops.push([x*d-14.5,phase(x,z,false)])
  stops.unshift([stops[0][0]-82,0])
  stops.push([stops.at(-1)[0]+82,0])
  const lane = z === -42 ? 2.28 : 1.82
  return {
    stops, near: Math.abs(z) < 60, side:true, center:z,
    at(out,i,p) {
      out[i]=p*d; out[i+1]=z+d*lane; out[i+2]=d; out[i+3]=0
    }
  }
}

// Pair two avenues with a pair of quarter circles on the waterfront.
// The path parameter is arc length, zero where the first bend begins.
function uptown(x,d,lane,crossings) {
  const radius = 12 - d*lane, bend = radius*Math.PI/2, quay = 58
  const last = bend*2 + quay
  const stops = []
  const opposite = x+82*d
  for (const z of [...crossings].reverse())
    stops.push([-108-z-halfRoad(z)-5.5,phase(x,z,true)])
  stops.push([bend+quay-2.5,phase(opposite,-120,true)])
  for (const z of crossings.slice(1))
    stops.push([last+z+108-halfRoad(z)-5.5,phase(opposite,z,true)])
  // At the unsignaled waterfront turns, let buses sweep wide first.
  for (const j of [crossings.length-1,crossings.length]) {
    if (d===1 && lane>4) stops[j][1]+=4
    if (d===1 && lane<4) stops[j][0]-=4
  }
  stops.unshift([stops[0][0]-74,0])
  stops.push([stops.at(-1)[0]+74,0])
  return {
    stops, lane, near: Math.abs(x-12)<50, turn:-d, curvature:-d/radius, bend, last, center:x+41*d,
    at(out,i,p) {
      let a,b,dx,dz
      if (p<0) {
        a=x+lane; b=-108-p; dx=0; dz=-1
      } else if (p<bend) {
        const t=p/radius
        dx=d*Math.sin(t); dz=-Math.cos(t)
        a=x+d*(12+radius*dz); b=-108-radius*dx*d
      } else if (p<bend+quay) {
        a=x+d*(12+p-bend); b=-108-radius; dx=d; dz=0
      } else if (p<last) {
        const t=(p-bend-quay)/radius
        dx=d*Math.cos(t); dz=Math.sin(t)
        a=opposite-d*(12-radius*dz); b=-108-radius*dx*d
      } else {
        a=opposite-lane; b=-108+p-last; dx=0; dz=1
      }
      out[i]=a;out[i+1]=b;out[i+2]=dx;out[i+3]=dz
    }
  }
}

// With one queue assigned to each block there is no need to step a
// simulation. The same timestamp always gives the same poses, even on seek.
// The queues of a path's blocks first..end: a queue of one to four cars a
// block, a bus every fourth block on a bus line.
export function convoys(r,cars,path,busLine,first,end,light=false,sparse=false) {
  const {near}=path
  for (let n=first;n<end;n++) {
    const count = sparse ? 1 : light && !near ? choose([1,1,2,2,2],r)
      : near ? choose([2,2,3,3,3,4,4],r) : choose([1,2,2,3],r)
    const bus = busLine && mod(n-path.pad,4)===(path.side?3:1)
    const group={path,n,line:[],delay:.08+r()*1.24,
      pace:7.41+.17*Math.sin(cars.length*1.218+path.stops[path.pad+1][1])-(bus?.11:0)}
    path.groups.push(group)
    let tail=.6+r()*.6
    for (let i=0;i<count;i++) {
      const type=bus && i===0 ? 'bus' :
        choose(['sedan','taxi','sedan','wagon','van','taxi','sedan','wagon','sedan'],r)
      const half=halfLength(type), offset=tail+half
      if (offset+half>29.5) break
      const car={type,paint:enamel(type,r),offset,id:cars.length,near,curve:path.curvature??0,
        lag:.041*offset+.09*Math.sin(cars.length*3.39)}
      // The short delivery trucks take the roomier van slots. Keep a
      // little more clearance to the windscreen of the car behind.
      if(type==='van' && i===0 && (path.side||path.turn>0||path.curvature<-.1) && (cars.length*11)%19<11) {
        car.type='truck'
        car.paint=haulColors[(cars.length*37)%haulColors.length]
      }
      cars.push(car);group.line.push(car)
      tail=offset+half+1.35+r()*1.24
    }
  }
}

export function traffic(borough=false) {
  const {avenues,crossings}=grid(borough)
  const r=rng(72641), paths=[], cars=[]
  const xPad=(avenues.length-10)/2, zPad=crossings.length-10
  const route=(...pass)=>convoys(r,cars,...pass)
  // Address the core groups first. Their IDs and liveries stay constant
  // as the avenue pairs continue past the original grid in both directions.
  const extra=[], outer=[], inland=[]
  function service(path,buses,coreStart=0,coreCount=0,sparse=false,extension=false,lead=0) {
    paths.push(path)
    path.groups=[]
    const pad=(path.side?xPad:zPad)+lead, count=path.stops.length-1
    path.pad=pad
    // A whole convoy stays within a 30m tail of the current arc. This broad
    // phase lets a camera or runner skip all but the nearby stretches.
    path.bounds=new Float32Array(count*4)
    for(let j=0;j<count;j++){
      const a=path.stops[j][0]-30,b=path.stops[j+1][0]
      path.at(path.bounds,4*j,(a+b)*.5)
      path.bounds[4*j+2]=.5*(b-a)+1
    }
    // The inland stretch joins either end of an avenue pair. Seat those
    // queues last so the older streets keep their vehicles.
    if(lead){
      inland.push([path,buses,0,lead,true,sparse])
      inland.push([path,buses,count-lead,count,true,sparse])
    }
    if(extension){
      outer.push([path,buses,lead,count-lead,true,sparse])
      return
    }
    if(coreCount) route(path,buses,pad+coreStart,pad+coreStart+coreCount)
    if(coreStart) extra.push([path,buses,pad,pad+coreStart,true,sparse])
    extra.push([path,buses,pad+coreStart+coreCount,count-pad,true,sparse])
    if(pad>lead){
      outer.push([path,buses,lead,pad,true,sparse])
      outer.push([path,buses,count-pad,count-lead,true,sparse])
    }
  }
  const south=borough?annex:null
  for (const d of [-1,1]) {
    for (const z of crossings.slice(1))
      service(sideStreet(z,d,avenues),z===-42,z<=257?2:0,z<=257?7:0,false,z>553)
    // One extra pair at either edge joins the horizon traffic. The core
    // pairings keep the same waterfront turns when the outer grid is active.
    const extent=borough?12:4
    for (let k=-extent;k<=extent;k+=2) {
      const x=avenue(k+(d===1?0:1)), core=Math.abs(k)<=2, extension=Math.abs(k)>4
      // Every avenue pair carries on inland, the mills and horizon
      // pairs included: their roads run to the annex's far edge, and
      // queues that wrapped at the old south edge vanished and
      // appeared mid-road and drove the annex crossings unsignalled.
      const far=!!south
      const lanes=far?[...crossings,...south.crossings]:crossings, lead=far?south.crossings.length:0
      service(uptown(x,d,1.58,lanes),false,core?4:0,core?13:0,false,extension,lead)
      if (k===0) service(uptown(x,d,4.66,lanes),true,4,13,false,false,lead)
      else service(uptown(x,d,4.66,lanes),true,0,0,true,extension,lead)
    }
  }
  for(const pass of extra) route(...pass)
  for(const pass of outer) route(...pass)
  if(south) for (const d of [-1,1]) for (const z of south.crossings) {
    // Stop at the edge avenues too: the annex cross streets meet
    // avenue -7 and avenue 12, and queues that ran those junctions
    // on the extension stretch overlapped the avenue traffic there.
    const path=sideStreet(z,d,[avenue(south.west-1),...south.avenues,avenue(12)])
    service(path,false,0,0,false,true)
    inland.push(outer.pop())
  }
  for(const pass of inland) route(...pass)
  // Give each queue a mix of makes. Work only within the common short
  // wheelbase so the reservations, turn clearances and timings stay put.
  let adjacent
  for(const path of paths){
    if(path.lane<4)adjacent=new Map(path.groups.map(g=>[g.n,g.line]))
    for(const {line,n} of path.groups){
      const parallel=path.lane>4 ? adjacent.get(n) : null
      for(let j=0;j<line.length;j++) separate(line[j],line[j-1],parallel?.[j])
    }
  }
  return {cars,positions:drive(paths)}
}

// The poses of the queues on these paths at a time: each queue takes a
// signal cycle a block, from one stop to the next. near, from
// positions.narrow(), narrows a caller's search round one place.
export function drive(paths) {
  // Each path's queues by their stretch number, to find the queue ahead.
  for (const path of paths) {
    path.byN = new Map(path.groups.map(g => [g.n,g]))
    path.stretches = path.stops.length-1
  }
  // positions() runs several times a frame (drawn fleet, colliders,
  // own cars) and was the largest allocator in the bench profile: a
  // fresh pair of Maps, a closure and three objects per queue, and an
  // object per car, every call. The scratch below is pooled per drive
  // and reused call to call; a re-entrant call (none today) gets its
  // own, so the math and its order are unchanged.
  const scratch = {cache:new Map(),caps:new Map(),states:[],capPool:[],si:0,ci:0}
  let busy = false
  const carAt = {q:0,distance:0,speed:0}
  function atInto(state,car,out) {
    const {seconds,pace,duration,start} = state
    const q = Math.max(0,seconds-car.lag)
    const travel = q<4 ? .125*q*q : q<duration-4 ? q-2 :
      q<duration ? duration-4-.125*(duration-q)**2 : duration-4
    out.q = q
    out.distance = start+pace*travel-car.offset
    out.speed = pace*Math.max(0,Math.min(1,.25*q,.25*(duration-q)))
    // A circuit path's slow zones (island/traffic/routes.js): ease
    // into a lag of the zone's lost metres across the bend, so the
    // car takes it below cruising pace, and back out of the lag on
    // the straight after. The lag is a function of the car's own
    // distance along the circuit, so every car in a queue slows for
    // the bend itself, a waiting car does not roll, and the leader
    // and tail distances the queue-ahead cap reads are the slowed
    // ones. Paths without zones (the city's grid) are untouched.
    const slow = state.slow
    if (slow?.length) {
      const length = state.length
      let s = out.distance%length
      if (s < 0) s += length
      let lo = 0, hi = slow.length/4
      while (lo < hi) {
        const mid = (lo+hi) >> 1
        if (slow[4*mid] <= s) lo = mid+1; else hi = mid
      }
      // The zones the car is in, if any: those started at or before
      // it and not yet recovered from, plus the circuit's last
      // zones running past the seam. Back-to-back bends overlap a
      // recovery, so their lags sum.
      let factor = 1
      for (let pass = 0; pass < 2; pass++) {
        const x = pass ? s+length : s
        if (pass && slow[slow.length-2] <= x) break
        for (let zone = pass ? slow.length/4-1 : lo-1;
             zone >= 0 && slow[4*zone] > x-220; zone--) {
          const s0 = slow[4*zone], s1 = slow[4*zone+1]
          const r1 = slow[4*zone+2], lost = slow[4*zone+3]
          if (x < s0 || x >= r1) continue
          const u = x < s1 ? (x-s0)/(s1-s0) : (x-s1)/(r1-s1)
          const ease = u*u*(3-2*u), slope = 6*u*(1-u)
          if (x < s1) {
            out.distance -= lost*ease
            factor -= lost*slope/(s1-s0)
          } else {
            out.distance -= lost*(1-ease)
            factor += lost*slope/(r1-s1)
          }
        }
      }
      out.speed *= factor
    }
    return out
  }
  // A queue's state at a time: which stretch it is on, how far into
  // its run, and where its leader and tail stand along the path.
  function queueState(path,group,step,elapsed,ctx) {
    let state = ctx.cache.get(group)
    if (state) return state
    const {stops} = path, {n,line,delay,pace:cruise} = group
    // Test the next or previous green as well since the clock of
    // a junction can be advanced relative to grid time.
    let j = mod(step+n,path.stretches)
    let seconds = elapsed+stops[j][1]-delay
    if (seconds < 0) {
      j = mod(j-1,path.stretches)
      seconds = elapsed+30+stops[j][1]-delay
    } else if (elapsed-30+stops[j+1][1]-delay >= 0) {
      j = mod(j+1,path.stretches)
      seconds = elapsed-30+stops[j][1]-delay
    }
    const dist = stops[j+1][0]-stops[j][0]
    // Let the block ahead begin clearing before a convoy reaches it.
    // The phase gap is greatest on the short bends beneath the el.
    const gap = stops[j][1]-stops[j+1][1]
    const pace = Math.max(5.05,cruise-Math.max(0,gap-3.14)*.49)
    const duration = dist/pace+4
    state = ctx.states[ctx.si++] ??= {j:0,seconds:0,pace:0,duration:0,start:0,
      leaderDistance:0,tailDistance:0,tailSpeed:0,slow:null,length:0}
    state.j = j; state.seconds = seconds; state.pace = pace
    state.duration = duration; state.start = stops[j][0]
    state.slow = path.slow ?? null; state.length = path.length ?? 0
    state.leaderDistance = atInto(state,line[0],carAt).distance
    atInto(state,line.at(-1),carAt)
    state.tailDistance = carAt.distance; state.tailSpeed = carAt.speed
    ctx.cache.set(group,state)
    return state
  }
  // No queue drives into the queue ahead on its own path. Where a
  // circuit turns, the signal phase drops fifteen seconds and a
  // short stretch let the queue behind reach the bar while the
  // queue ahead still waited there, the two drawn in one place;
  // phases alone cannot space every circuit, so the behind queue
  // stops behind the ahead queue's tail and follows it away. Pure
  // in time, as the rest of the solver: the cap is where the ahead
  // tail stands at this same time, its own cap not chased round the
  // circuit (the phase spacing in routes.js covers the rarer
  // double-held queue). Computed apart from the uncapped state, so
  // a queue first met as another's ahead is posed the same as one
  // met head-on: narrowed and full searches agree to the bit.
  function capFor(path,group,state,step,elapsed,ctx) {
    let cap = ctx.caps.get(group)
    if (cap) return cap
    cap = ctx.capPool[ctx.ci++] ??= {base:Infinity,speed:Infinity}
    cap.base = Infinity; cap.speed = Infinity
    ctx.caps.set(group,cap)
    const ahead = path.byN.get(mod(group.n+1,path.stretches))
    if (ahead && ahead !== group) {
      const other = queueState(path,ahead,step,elapsed,ctx)
      let tail = other.tailDistance
      if (path.length) {
        // Closed circuit: read the ahead tail on this queue's lap.
        tail += path.length*Math.round((state.leaderDistance-tail)/path.length)
      }
      const spacing = halfLength(group.line[0].type)+
        halfLength(ahead.line.at(-1).type)+2.6
      // Only while the ahead tail is still ahead, or just overlapped:
      // a queue that fell back a whole stretch at a phase boundary
      // must not drag this one back with it. The cap stays armed
      // three metres past the leader: a follower's free base can
      // stand that far ahead of the leader's where the leader is
      // eased into a slow zone's lag and the follower is not yet,
      // and disarming at the leader released such a follower in a
      // jump. Armed, the cap itself still only bites below a car's
      // own base, so the extra reach holds nobody back.
      if (tail-state.leaderDistance < 55 &&
          tail-state.leaderDistance > -14 &&
          tail-spacing < state.leaderDistance+3) {
        cap.base = tail-spacing+group.line[0].offset
        cap.speed = other.tailSpeed
      }
    }
    return cap
  }
  function positions(out,time,meters,speed,motion,around,radius=120,active,near) {
    if(active) active.length=0
    const step=Math.floor(time/30), elapsed=time-step*30
    const listed=around && near && Number.isFinite(around.x+around.z) ? near(around,radius,step) : null
    const ctx = busy ? {cache:new Map(),caps:new Map(),states:[],capPool:[],si:0,ci:0} : scratch
    ctx.cache.clear(); ctx.caps.clear(); ctx.si = 0; ctx.ci = 0
    const wasBusy = busy; busy = true
    try {
    for (let p=0;p<paths.length;p++) {
      const path=paths[p]
      if(around && Math.abs((path.side?around.z:around.x)-path.center)>radius+(path.side?3:47)) continue
      const {bounds,groups}=path
      const only=listed?.[p], count=only ? only.length : groups.length
      for (let k=0;k<count;k++) {
        const group=groups[only ? only[k] : k]
        const {line,delay}=group
        const state=queueState(path,group,step,elapsed,ctx)
        const {j,seconds,pace,duration}=state
        if(around){
          const dx=bounds[j*4]-around.x,dz=bounds[j*4+1]-around.z
          if(dx*dx+dz*dz>(radius+bounds[j*4+2])**2) continue
        }
        const cap=capFor(path,group,state,step,elapsed,ctx)
        for (const car of line) {
          atInto(state,car,carAt)
          const q=carAt.q, free=carAt.distance, freeSpeed=carAt.speed
          const base=free+car.offset
          const capped=base>cap.base
          const distance=capped ? cap.base-car.offset : free
          path.at(out,car.id*4,distance)
          if(active){
            const dx=out[car.id*4]-around.x,dz=out[car.id*4+1]-around.z
            if(dx*dx+dz*dz>radius*radius) continue
            active.push(car.id)
          }
          if (meters) meters[car.id]=distance
          if (speed) speed[car.id]=capped
            ? Math.min(freeSpeed,cap.speed+Math.max(0,cap.base-base)*.5)
            : freeSpeed
          if (motion) {
            const turning=!path.side && (distance>-19&&distance<path.bend+2
              || distance>path.last-path.bend-19&&distance<path.last+2)
            let signal=turning ? path.turn : 0
            // A circuit path (the island's) carries its turns as
            // [distance, signal] pairs round the loop: indicate from
            // thirty metres out — a queue waiting at the bar all
            // signals, as queues do — until fourteen metres past
            // the bend's start, so the light is still on through
            // the junction and goes out as the car straightens.
            if (path.turns?.length) {
              const turns=path.turns, count=turns.length/2
              const d=mod(distance,path.length)
              let lo=0, hi=count
              while (lo<hi) {
                const mid=(lo+hi)>>1
                if (turns[2*mid]<=d) lo=mid+1; else hi=mid
              }
              const ahead=lo<count ? turns[2*lo]-d : turns[0]+path.length-d
              const behind=lo>0 ? d-turns[2*(lo-1)]
                : d+path.length-turns[2*(count-1)]
              // On a short block the next turn is already in range
              // while this one is still being taken: the nearer
              // turn owns the signal, so it does not flip mid-bend.
              if (ahead<=30 && (behind>14 || ahead<behind))
                signal=turns[2*(lo%count)+1]
              else if (behind<=14) signal=turns[2*((lo+count-1)%count)+1]
              else signal=0
            }
            const braking=q<.38 ? 1-q/.38 : Math.max(0,Math.min(1,(q+4.2-duration)*3.5))
            motion[car.id*2]=capped ? Math.max(braking,.85) : braking
            motion[car.id*2+1]=signal && mod(time*1.34+delay,.94)<.49 ? signal : 0
          }
        }
      }
    }
    } finally { busy = wasBusy }
  }
  positions.narrow=()=>narrow(paths)
  return positions
}

// A caller that asks about much the same place call after call (the
// player's colliders, every physics step) need not look at every queue in
// the city each time. Once, this lists the stretches whose queue could come
// within radius of anywhere up to NARROW metres from the place asked about;
// until the caller has moved that far, a call looks only at the queues that
// can be on those stretches in this signal cycle. A queue is on the stretch
// step+n or the one either side of it (positions), so every queue the full
// search keeps is looked at, in the same order: the poses come out the same.
const NARROW=24
function narrow(paths) {
  // Each path's queues by n, over its stretches.
  const by=paths.map(path=>{
    const count=path.stops.length-1, queues=new Map()
    path.groups.forEach((group,i)=>{
      const k=mod(group.n,count)
      if(queues.has(k)) queues.get(k).push(i)
      else queues.set(k,[i])
    })
    return {count,queues}
  })
  const stretches=paths.map(()=>[]), lists=paths.map(()=>[])
  let x=NaN,z=NaN,reach=NaN,cycle=NaN
  return function near(around,radius,step) {
    if(radius!==reach || (around.x-x)**2+(around.z-z)**2>NARROW*NARROW) {
      x=around.x;z=around.z;reach=radius;cycle=NaN
      for(let p=0;p<paths.length;p++) {
        const {bounds}=paths[p], list=stretches[p]
        list.length=0
        for(let j=0;j<by[p].count;j++) {
          const dx=bounds[4*j]-x, dz=bounds[4*j+1]-z, r=radius+bounds[4*j+2]+NARROW+1
          if(dx*dx+dz*dz<=r*r) list.push(j)
        }
      }
    }
    if(step!==cycle) {
      cycle=step
      for(let p=0;p<paths.length;p++) {
        const list=lists[p], {count,queues}=by[p]
        list.length=0
        for(const j of stretches[p]) for(let a=-1;a<=1;a++) {
          const found=queues.get(mod(j-step-a,count))
          if(found) for(const i of found) list.push(i)
        }
        list.sort((a,b)=>a-b)
        let kept=0
        for(let i=0;i<list.length;i++) if(!kept || list[i]!==list[kept-1]) list[kept++]=list[i]
        list.length=kept
      }
    }
    return lists
  }
}

// The moving and parked fleet share models. Only the white paint mask gets
// a custom finish. Parking also dims the light lenses without a second mesh.
// Suspension lean for the native models, matching the procedural
// renderer's pitch/roll: nose dive under braking, squat pulling away,
// body roll out of a corner. Angles in radians, bounded small enough
// that the wheels stay planted to the eye.
export function bodyLean(accel=0,yawRate=0,speed=0) {
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
  return {pitch:clamp(-accel*.011,-.03,.045)+0,
    roll:clamp(-yawRate*speed*.0042,-.04,.04)+0}
}

export function vehicleMaterial(ctx,map,bend='') {
  return ctx.material({
    dynamic:true,side:DoubleSide,map,
    bendDecl:'attribute vec4 coat; attribute float travel; attribute vec3 movement; attribute vec3 restyle;',
    bend:`
      if (surface.x==3.0 && all(greaterThan(color,vec3(.999))))
        pigment*=coat.rgb;
      if (surface.x==15.0) pigment*=coat.w;
      if (uv.x < -3.5) {
        // The extra passenger rides only in some taxis.
        if (coat.g<.72) wp=instanceMatrix[3].xyz;
      } else if (uv.x < 0.) {
        vec2 offset=position.yz-vec2(-uv.x,uv.y);
        float a=-travel/uv.x;
        vec2 moved=mat2(cos(a),sin(a),-sin(a),cos(a))*offset;
        wp+=mat3(instanceMatrix)*vec3(0.,moved-offset);
      }
      ${bend}
    `
  })
}

function instances(ctx,type,lod,capacity,material,draw) {
  const b=new Batch()
  if(draw) draw(b,lod)
  else if(type==='truck') haul(b,lod)
  else motor(b,type,0xffffff,lod,false,{taxi:0,sedan:1,wagon:2,van:2,bus:0}[type])
  capacity=Math.min(capacity,[48,96,176,384][lod])
  const mesh=new InstancedMesh(b.geometry(),material,capacity)
  if(!draw && type!=='truck') motorShapes(mesh.geometry,type,lod)
  const coat=new InstancedBufferAttribute(new Float32Array(4*capacity),4)
  mesh.geometry.setAttribute('coat',coat)
  const travel=new InstancedBufferAttribute(new Float32Array(capacity),1)
  mesh.geometry.setAttribute('travel',travel.setUsage(DynamicDrawUsage))
  const movement=new InstancedBufferAttribute(new Float32Array(3*capacity),3)
  mesh.geometry.setAttribute('movement',movement.setUsage(DynamicDrawUsage))
  mesh.name=type+' · '+lod
  mesh.frustumCulled=false
  mesh.userData.dynamic=true
  mesh.count=0
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  coat.setUsage(DynamicDrawUsage)
  ctx.scene.add(mesh)
  return mesh
}

// Reserve space for one view per model and detail level. If an unusually
// dense queue fills it, expand the instance streams on the existing mesh.
function grow(mesh) {
  function double(attribute) {
    const array=new Float32Array(2*attribute.array.length)
    array.set(attribute.array)
    return new InstancedBufferAttribute(array,attribute.itemSize).setUsage(DynamicDrawUsage)
  }
  mesh.dispose()
  mesh.geometry.dispose()
  mesh.instanceMatrix=double(mesh.instanceMatrix)
  for(const key of ['coat','travel','movement'])
    mesh.geometry.setAttribute(key,double(mesh.geometry.attributes[key]))
}

function colliders(cars,positions,sizes=dimensions,profiles=cabins) {
  const moving=cars.length, current=new Float32Array(moving*4),speed=new Float32Array(moving)
  const ids=[], nearby=[]
  function body(id,y,w,h,d){
    return {id,x:0,y:asphalt+y,z:0,w,h,d,vx:0,vz:0,omega:0,camera:true,player:true,
      roof:true,grip:false,r:0,yaw:0,tag:'car'}
  }
  // A car's bodies are made when it first comes near, and kept from then
  // on: few of a large map's cars ever do. They are numbered as if all
  // were made at the start: a hood as its car, the cabins after every
  // hood, in the cars' order.
  const hoods=new Array(moving), tops=new Array(moving), topId=new Int32Array(moving)
  let numbered=moving
  for(let i=0;i<moving;i++) topId[i]=profiles[cars[i].type]?numbered++:-1
  function hoodOf(i) {
    const type=cars[i].type,[w,h,d]=sizes[type], hood=profiles[type]?.[0]??h
    return hoods[i]=body(i,hood/2,w,hood,d)
  }
  function topOf(i) {
    const type=cars[i].type,[hood,w,d]=profiles[type],h=sizes[type][1]
    return tops[i]=body(topId[i],(h+hood)/2,w,h-hood,d)
  }
  // Every body by its number, for a search of the whole map.
  const boxes=[]
  function every() {
    for(let i=0;i<moving;i++) boxes[i]=hoods[i]??hoodOf(i)
    for(let i=0;i<moving;i++) if(topId[i]>=0) boxes[topId[i]]=tops[i]??topOf(i)
  }
  const near=positions.narrow?.()
  return function at(t,position,radius=120) {
    if(!position && boxes.length<numbered) every()
    positions(current,t,null,speed,null,position,radius,position?ids:null,near)
    const count=position?ids.length:moving
    nearby.length=0
    for (let k=0;k<count;k++) {
      const i=position?ids[k]:k
      const j=4*i,x=current[j],z=current[j+1]
      const box=hoods[i]??hoodOf(i),type=cars[i].type,[w,,d]=sizes[type]
      const dx=current[j+2], dz=current[j+3], onX=dz===0, turning=!onX&&dx!==0
      box.x=x;box.z=z;box.w=onX?d:w;box.d=onX?w:d
      box.yaw=turning?Math.atan2(dx,dz):0
      box.vx=speed[i]*dx;box.vz=speed[i]*dz
      box.omega=turning?speed[i]*(cars[i].curve??0):0
      if(position) nearby.push(box)
      if(topId[i]<0) continue
      const cab=tops[i]??topOf(i)
      const [,width,length,offset]=profiles[type]
      cab.x=x+dx*offset;cab.z=z+dz*offset
      cab.w=onX?length:width;cab.d=onX?width:length;cab.yaw=box.yaw
      // An off-centre passenger compartment sweeps a small extra arc at
      // the waterfront bends. Riders inherit that tangential velocity.
      cab.omega=box.omega
      const drift=box.omega*offset
      cab.vx=box.vx+drift*dz;cab.vz=box.vz-drift*dx
      if(position) nearby.push(cab)
    }
    return position?nearby:boxes
  }
}

function upload(attribute,count,first=0) {
  if(first>=count)return
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(first*attribute.itemSize,
    attribute.itemSize*(count-first))
  attribute.needsUpdate=true
}

// Keep the island and borough route solvers independent. They write into
// slices of the same buffers so even a busy crossing needs only one set
// of meshes, vehicle lights, contact shadows and physical support IDs.
function cityTraffic(borough,island) {
  const local=traffic(borough)
  if(!island?.cars?.length)return local
  const start=local.cars.length,end=start+island.cars.length,visible=[]
  function positions(out,t,meters,speed,motion,around,radius,active) {
    if(!around || around.z+radius>=-132) local.positions(out,t,meters,speed,motion,around,radius,active)
    else if(active) active.length=0
    if(around && around.z-radius> -645) return
    visible.length=0
    island.positions(out.subarray(start*4,end*4),t,meters?.subarray(start,end),
      speed?.subarray(start,end),motion?.subarray(start*2,end*2),around,radius,active?visible:null)
    if(active) for(let i=0;i<visible.length;i++) active.push(start+visible[i])
  }
  return {cars:local.cars.concat(island.cars),positions}
}

export function fleet(ctx,edges,lights) {
  const island=ctx.crossing ? ctx.islandTraffic : null
  // A map with its own streets brings its own traffic in place of the grid's.
  const {cars,positions,parked:kerbside}=ctx.mapTraffic??cityTraffic(ctx.borough,island)
  const custom=island?.models??{}, sizes={...envelope},profiles={...cabins}
  for(const [type,spec] of Object.entries(custom)){
    sizes[type]=spec.size
    profiles[type]=spec.cabin
  }
  const query=colliders(cars,positions,{...sizes,bus:dimensions.bus},profiles)
  // The bridge supplies its own colliders and tangent along the deck. Keep
  // the IDs after both grids and before the parked cars for the light rig.
  const bridge=ctx.crossing && ctx.roadPoses && ctx.roadFleet
  const start=cars.length
  if(bridge) {
    ctx.roadVehicles=true
    for(const car of bridge) cars.push(car)
  }
  const moving=cars.length
  // The mills park after everything older, the island's cars and the
  // loading-dock trucks included, so every other car keeps its number.
  const kerbs=rng(914)
  const areas=parked(ctx,edges.filter(e=>!e.mills),cars,kerbs)
  // A map may make its kerbside cars' bodies itself (kerbBody), and says so.
  const lent=!!ctx.mapTraffic?.lent
  // A kerbside car stands alone, and is filed for drawing as its number.
  for(const car of island?.parked??kerbside??[]) {
    areas.add(cars.length,car.x,car.z)
    cars.push(car)
    if(!lent) kerbBody(ctx,car,sizes,profiles)
  }
  // Other road users may reserve a few loading-dock vehicles during setup.
  // Fill their transforms once, after the adjoining blocks have loaded.
  const freight=ctx.parkedTrucks??=[], firstTruck=cars.length, reserve=16
  for(let i=0;i<reserve;i++)
    cars.push({x:0,z:0,dx:0,dz:1,type:'truck',paint:haulColors[0]})
  parked(ctx,edges.filter(e=>e.mills),cars,kerbs,areas)
  // Our reacting cars on this native route data: the fleet's solver,
  // signals, spacing and models stay; own-cars (island/traffic) poses
  // each car at an earlier time on its route when its driver brakes,
  // queues, swerves, yields or reverses, and the tick below draws the
  // native model at that pose with its brake/indicator state, so
  // renderer, colliders and headlights read the same lagged pose.
  // ctx.ownCarsProcedural restores the procedural renderer instead
  // (native models hidden, as before). The expansion fills
  // streetLifeTraffic with the player, density and a honk.
  ctx.streetLifeTraffic ??= {player:null,density:1,honk:null}
  const procedural = !!ctx.ownCarsProcedural
  const own = ctx.scene && ctx.tick && ctx.ownCars !== false && start > 0
    ? createOwnTraffic(ctx,{cars:cars.slice(0,start),positions,
        parked:cars.slice(moving).filter((car,i) =>
          !(moving+i >= firstTruck && moving+i < firstTruck+reserve)),
        shared:ctx.streetLifeTraffic})
    : null
  if (own) {
    ctx.ownTraffic = own
    ctx.nativeTraffic = {cars:cars.slice(0,start),positions}
  }
  let loaded=0
  const poses=new Float32Array(cars.length*4),meters=new Float32Array(moving)
  const ownTravel=new Float32Array(start) // wheel roll at lagged speed
  const motion=new Float32Array(2*moving)
  const speed=new Float32Array(moving), passing=[]
  let road
  const onBridge=id=>id>=start && id<moving ? road[id-start] : null
  for(let i=moving;i<cars.length;i++){
    const {x,z,dx,dz}=cars[i]
    poses.set([x,z,dx,dz],4*i)
  }
  const material=vehicleMaterial(ctx,motorPaint(ctx.borough),motorBend)
  const cargo=vehicleMaterial(ctx,haulPaint(),haulBend)
  const shadows=wheelShadows(ctx,cars.length), active=[]
  const all=[],models={}
  for (const type of Object.keys(sizes)) {
    const count=cars.reduce((c,car)=>c+(car.type===type),0)
    if(!count) continue
    const spec=custom[type], paint=spec?.material??(type==='truck'?cargo:material)
    const meshes=[0,1,2,3].map(lod=>instances(ctx,type,lod,count,paint,spec?.draw))
    all.push(...meshes)
    const [w,h,d]=sizes[type]
    const axle=spec?.axle??(type==='bus'?3.05:type==='van'?1.75:type==='truck'?2.04:1.4)
    const reach=Math.hypot(w/2,Math.max(1,h-1),d/2)+.48
    models[type]={meshes,axle,reach}
  }
  for (let id=own&&procedural?start:0;id<moving;id++) {
    const type=cars[id].type
    const w=type==='bus'?.89:type==='van'?.79:type==='truck'?.75:.70
    const h=type==='bus'?.79:type==='van'?.74:type==='truck'?.8:.68
    const pair=custom[type]?.lamp
    lights.auto(id,pair?.[0]??w,pair?.[1]??h,sizes[type][2]/2)
  }

  const clip=new Matrix4(), frustum=new Frustum(), sphere=new Sphere()
  const spray=roadSpray(ctx,{cars,models,sizes,poses,speed,motion})
  const [near,mid,far]=(ctx.low ? [21,52,115] : [33,76,147]).map(range=>range*range)
  ctx.tick((time,dt,camera)=>{
    while(loaded<freight.length && loaded<reserve) {
      const {x,z,yaw=0,paint=haulColors[0]}=freight[loaded]
      const i=firstTruck+loaded++
      poses.set([x,z,Math.sin(yaw),Math.cos(yaw)],i*4)
      cars[i].paint=paint
      areas.add({x,z,start:i,end:i+1})
    }
    const viewer=camera.position
    const atCurb=viewer.y<12 && viewer.z> -150
    // The quality setting shortens how far away traffic is animated.
    const reach=317*(ctx.quality?.crowd??1)
    positions(poses,time,meters,atCurb?speed:null,motion,viewer,reach,active)
    passing.length=0
    if(bridge) {
      road=ctx.roadPoses(time,viewer)
      for(let k=0;k<bridge.length;k++) {
        const p=road[k]
        if(!p)continue
        const i=start+k
        active.push(i)
        poses[4*i]=p.x; poses[4*i+1]=p.z; poses[4*i+2]=p.dx; poses[4*i+3]=p.dz
        motion[2*i]=p.brake??0; motion[2*i+1]=p.turn??0
        meters[i]=p.travel??0
      }
    }
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(clip)
    for(const group of areas.visible(viewer,frustum)) for(const area of group){
      // A run of cars from start to end about one place, or one car's number.
      const one=typeof area==='number', at=one?cars[area]:area
      if((at.x-viewer.x)**2+(at.z-viewer.z)**2>(reach+21)**2) continue
      if(one) active.push(area)
      else for(let i=area.start;i<area.end;i++) active.push(i)
    }
    for (const m of all) m.count=0
    let contacts=0
    for (let k=0;k<active.length;k++) {
      const i=active[k]
      let leanPitch=0,leanRoll=0
      if (own && procedural && (i<start || (i>=moving &&
          !(i>=firstTruck && i<firstTruck+reserve)))) continue
      // Reacting car: native model at the sim's pose, not the solver's.
      if (own && !procedural && i<start) {
        if (!densityKeep(i,ctx.streetLifeTraffic?.density ?? 1)) {
          // Thinned out: no model, and no stale pose for the
          // headlight rig or spray to read as a ghost car.
          poses[4*i]=1e6+i; poses[4*i+1]=1e6; speed[i]=0
          motion[2*i]=0; motion[2*i+1]=0
          continue
        }
        const pose=own.sim.poseOf(i), state=own.states.get(i)
        poses[4*i]=pose.x; poses[4*i+1]=pose.z
        poses[4*i+2]=pose.dx; poses[4*i+3]=pose.dz
        speed[i]=own.sim.speedOf(i)
        ownTravel[i]+=speed[i]*Math.min(Math.max(dt||0,0),.1)
        meters[i]=ownTravel[i]
        // Brake lights while braking and while held stopped in a queue.
        motion[2*i]=state?.braking ||
          (state && state.hold>.05 && speed[i]<1.5) ? 1 : motion[2*i]
        motion[2*i+1]=state?.hazards
          ? ((time*1.7)%1<.55 ? 1 : -1)
          : state?.indicator ?? motion[2*i+1]
        const lean=bodyLean(state?.accel ?? 0,state?.yawRate ?? 0,speed[i])
        leanPitch=lean.pitch; leanRoll=lean.roll
      }
      const car=cars[i], {type,paint}=car
      const j=i*4, idle=i>=moving
      const x=poses[j], z=poses[j+1]
      const deck=onBridge(i), y=deck?.y??asphalt, rise=deck?.rise??0
      sphere.center.set(x,y+1,z)
      const model=models[type]
      sphere.radius=model.reach
      const d=camera.position.distanceToSquared(sphere.center)
      if(atCurb && i<start && d<43**2) {
        if(speed[i]>1)passing.push(i)
        if(!own || !procedural)spray.add(i,frustum)
      }
      if (d>310**2 || !frustum.intersectsSphere(sphere)) continue
      const dx=poses[j+2], dz=poses[j+3]
      if(d<138**2) {
        const size=sizes[type]
        shadows.attributes.pose.setXYZW(contacts,x,z,dx,dz)
        shadows.attributes.footprint.setXYZ(contacts,size[0]/2,size[2]/2,model.axle)
        shadows.attributes.grade.setXY(contacts,y,rise)
        contacts++
      }
      const lod=d<near ? 0 : d<mid ? 1 : d<far ? 2 : 3
      const mesh=model.meshes[lod]
      if(mesh.count===mesh.instanceMatrix.count)grow(mesh)
      const dst=mesh.count++
      const c=rise?1/Math.sqrt(1+rise*rise):1,s=rise*c
      if (!leanPitch && !idle) leanPitch=motion[2*i]*.018
      if (leanPitch||leanRoll) {
        // Basis columns lateral/up/forward, pitched then rolled about
        // the ground contact (Euler YXZ, as the procedural cars: a
        // positive pitch is nose-down, hence the negated sine).
        const cp=Math.cos(leanPitch),sp=-Math.sin(leanPitch)
        const cr=Math.cos(leanRoll),sr=Math.sin(leanRoll)
        // L=(dz,0,-dx) U=(-dx*s,c,-dz*s) F=(dx*c,s,dz*c)
        const lx=cr*dz-sr*dx*s, ly=sr*c, lz=-cr*dx-sr*dz*s
        const ux=-sr*dz-cr*dx*s, uy=cr*c, uz=sr*dx-cr*dz*s
        clip.set(lx,cp*ux+sp*dx*c,-sp*ux+cp*dx*c,x,
          ly,cp*uy+sp*s,-sp*uy+cp*s,y,
          lz,cp*uz+sp*dz*c,-sp*uz+cp*dz*c,z, 0,0,0,1)
      } else
        clip.set(dz,-dx*s,dx*c,x, 0,c,s,y, -dx,-dz*s,dz*c,z, 0,0,0,1)
      mesh.setMatrixAt(dst,clip)
      mesh.geometry.attributes.travel.setX(dst,idle?0:meters[i])
      mesh.geometry.attributes.movement.setXYZ(dst,idle?0:motion[2*i],idle?0:motion[2*i+1],i)
      // Coat is paint + parked dim: it changes only when a slot's car
      // does, so remember the slot's car and upload from the first
      // changed slot instead of the whole stream every frame.
      const coatKey=i*2+(idle?1:0)+1
      if(mesh.userData.coatIds?.length!==mesh.instanceMatrix.count)
        mesh.userData.coatIds=new Int32Array(mesh.instanceMatrix.count)
      if(mesh.userData.coatIds[dst]!==coatKey){
        mesh.userData.coatIds[dst]=coatKey
        mesh.geometry.attributes.coat.setXYZW(dst,(paint>>16)/255,((paint>>8)&255)/255,(paint&255)/255,idle?.13:1)
        if(mesh.userData.coatFirst===undefined||dst<mesh.userData.coatFirst)
          mesh.userData.coatFirst=dst
      }
    }
    spray.flush()
    shadows.instanceCount=contacts
    if(contacts) {
      upload(shadows.attributes.pose,contacts)
      upload(shadows.attributes.footprint,contacts)
      upload(shadows.attributes.grade,contacts)
    }
    for (const m of all) {
      m.visible=m.count>0
      if (!m.visible) continue
      upload(m.instanceMatrix,m.count)
      upload(m.geometry.attributes.coat,m.count,m.userData.coatFirst??m.count)
      m.userData.coatFirst=undefined
      upload(m.geometry.attributes.travel,m.count)
      upload(m.geometry.attributes.movement,m.count)
    }
  })
  lights.traffic={poses,active,onBridge,passing,speed,tail:id=>sizes[cars[id].type][2]/2}
  lights.motion=motion
  return own ? own.movers : query
}

// Feather into the road along the sill, but keep the wheels grounded.
// Both parked and rolling vehicles use the same one-quad contact print.
function wheelShadows(ctx,capacity) {
  const quad=new PlaneGeometry(2,2)
  const geometry=new InstancedBufferGeometry()
  geometry.setAttribute('position',quad.attributes.position)
  geometry.setIndex(quad.index)
  geometry.instanceCount=0
  const pose=new InstancedBufferAttribute(new Float32Array(4*capacity),4)
  const size=new InstancedBufferAttribute(new Float32Array(3*capacity),3)
  const grade=new InstancedBufferAttribute(new Float32Array(2*capacity),2)
  geometry.setAttribute('footprint',size.setUsage(DynamicDrawUsage))
  geometry.setAttribute('grade',grade.setUsage(DynamicDrawUsage))
  geometry.setAttribute('pose',pose.setUsage(DynamicDrawUsage))
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 pose;
      attribute vec3 footprint;
      attribute vec2 grade;
      varying vec2 road;
      varying vec3 span;
      varying float weight;
      void main(){
        vec2 uvRoad=position.xy*(footprint.xy+.63);
        vec2 xz=pose.xy+mat2(pose.w,-pose.z,pose.z,pose.w)*vec2(uvRoad.x,-uvRoad.y);
        vec3 world=vec3(xz.x,grade.x+.038-grade.y*uvRoad.y,xz.y);
        road=uvRoad;
        span=footprint;
        weight=1.-smoothstep(67.,135.,distance(world,cameraPosition));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }
    `,
    fragmentShader:`
      varying vec2 road;
      varying vec3 span;
      varying float weight;
      void main(){
        vec2 size=abs(road);
        vec2 d=max(vec2(0.),size-span.xy+.36);
        vec2 axle=size-vec2(span.x-.105,span.z);
        float pad=1.-smoothstep(.14,.83,length(d));
        float tire=1.-smoothstep(.11,.37,length(axle));
        gl_FragColor=vec4(.042,.027,.098,max(.80*pad,.89*tire)*weight);
      }
    `
  })
  const mesh=new Mesh(geometry,material)
  mesh.name='Tire shadows'
  mesh.frustumCulled=false
  mesh.userData.dynamic=true
  mesh.renderOrder=-1
  ctx.scene.add(mesh)
  return geometry
}

// Headless movement tests use the same fixed vehicle IDs as the renderer.
export function movingCars(borough=false) {
  const {cars,positions}=traffic(borough)
  return colliders(cars,positions)
}

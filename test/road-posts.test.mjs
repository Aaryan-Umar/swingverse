import test from 'node:test'
import assert from 'node:assert/strict'
import {faces,lampFaces,signalHeads,signalJunctions,signalled,LAMP_SPACING,CORNER_CLEAR}
  from '../src/island/road/posts.js'
import {roadPlan,streetPlan} from '../src/island/road/page.js'
import {Instances} from '../src/island/dress/common.js'
import {propCounts} from '../src/expansion/props.js'

// A junction node as streetPlan builds it: ways out of the junction,
// each with its roadway half width and segment record.
const way = (ux,uz,{half=6,cls=0,lanes=2,oneway=0,end=0}={}) =>
  ({ux,uz,half,end,segment:{oneway,cls,lanes}})
const cross = (a,b) => ({x:0,z:0,phase:[0,0],ways:[
  way(0,1,a),way(0,-1,{...a,end:1}),way(1,0,b),way(-1,0,{...b,end:1})]})
const tee = (a,b) => ({x:0,z:0,phase:[0,0],ways:[
  way(0,1,a),way(0,-1,{...a,end:1}),way(1,0,b)]})

test('signals only at major crossings', () => {
  const ave = {cls:1,lanes:4,half:10}, street = {cls:0,lanes:2,half:6},
    wide = {cls:0,lanes:3,half:8}
  assert.ok(signalled(cross(ave,street)),'avenue x street')
  assert.ok(!signalled(cross(street,street)),'quiet four-way is a stop crossing')
  assert.ok(signalled(cross(wide,wide)),'two wide streets')
  assert.ok(!signalled(tee(street,street)),'minor T')
  assert.ok(!signalled(tee(ave,street)),'minor street ending at an avenue')
  assert.ok(signalled(tee(ave,wide)),'substantial street ending at an avenue')
  assert.equal(signalHeads(cross(street,street)).length,0)
  assert.equal(signalHeads(cross(ave,street)).length,4,'a head a way where signalled')
  assert.equal(signalHeads(tee(ave,wide)).length,3)
})

test('lamp spacing by street class, short faces lit, corners clear', () => {
  const face = (cls,length,yaw=0) => faces(
    {streets:[{cls}],edges:[{k:0,j:0,x:0,z:0,yaw,length,face:'S',street:0}]},
    [-500,-500,500,500])[0].lamps
  for (const cls of [0,1,2,3]) {
    const lamps = face(cls,240)
    const gaps = lamps.slice(1).map((a,i) => a-lamps[i])
    assert.ok(gaps.every(g => Math.abs(g-LAMP_SPACING[cls]) < 6),
      'cls '+cls+' spacing '+gaps)
    assert.ok(lamps.every(a => Math.abs(a) <= 120-CORNER_CLEAR),'corner clearance')
  }
  assert.equal(face(0,30).length,1,'a short face carries one lamp')
  assert.equal(face(0,12).length,0,'a stub face is lit from its crossing')
  // Opposite faces stagger: no lamp stands opposite another.
  const a = face(0,180,0), b = face(0,180,Math.PI)
  for (const x of a) assert.ok(b.every(y => Math.abs(x-y) > 6),'staggered '+x)
})

test('corner lamps and duplicate signal posts are dealt once', () => {
  const plan = {streets:[{cls:0}],edges:[
    {k:0,j:0,x:0,z:0,yaw:0,length:80,face:'S',street:0},
    {k:0,j:1,x:0,z:0,yaw:0,length:80,face:'S',street:0}]}
  const out = {lamp:new Instances(),pool:new Instances()}
  lampFaces(plan,faces(plan,[-500,-500,500,500]),0,() => .5,out)
  const single = {lamp:new Instances(),pool:new Instances()}
  lampFaces(plan,faces({streets:plan.streets,edges:[plan.edges[0]]},
    [-500,-500,500,500]),0,() => .5,single)
  assert.equal(out.lamp.count,single.lamp.count,'the twin face adds no lamps')

  const node = cross({cls:1,lanes:4,half:10},{cls:0,lanes:2,half:6})
  const twin = {...node,x:2,z:1}
  const sig = {signal:new Instances(),nameplate:new Instances()}
  signalJunctions([node,twin],0,() => .5,sig)
  assert.equal(sig.signal.count,4,'the offset twin junction adds no posts')
  assert.equal(sig.nameplate.count,2,'blades on two diagonal posts')
})

test('a sharp bend paints no crosswalk; a crossing does', () => {
  const road = (points,a,b) => ({a,b,width:12,cls:0,lanes:[1,1],oneway:0,
    yaw:0,fronts:[0,0],points})
  const bend = {streets:[road([0,0,100,0],0,1),road([100,0,100,100],1,2)],
    junctions:[{x:0,z:0,streets:[0],yaws:[-Math.PI/2]},
      {x:100,z:0,streets:[0,1],yaws:[Math.PI/2,0]},
      {x:100,z:100,streets:[1],yaws:[Math.PI]}]}
  const box = [-50,-50,200,200]
  const bendTiles = roadPlan(streetPlan(bend,box),box)
  assert.equal(bendTiles.filter(t => t.from === 0).length,0,
    'no crossing head at a bend or a street end')
  assert.ok(bendTiles.some(t => t.apron),'street ends close with aprons')
})

test('a curved street\'s synthetic faces follow its kerb, not its chord', () => {
  // The centreline bulges 20 m off its chord; a chord face stood in
  // the roadway on the inside of the bend.
  const points = [0,0,50,20,100,0]
  const plan = {streets:[{cls:0,points,width:12,fronts:[0,0]}],edges:[]}
  const segment = {i:0,points,sides:[6,6],lanes:2,two:true,oneway:0,cls:0,a:0,b:1,own:true}
  const edges = faces(plan,[-100,-100,200,200],[segment])
  assert.ok(edges.length >= 4,'a face a leg a side: '+edges.length)
  const out = {lamp:new Instances(),pool:new Instances()}
  lampFaces(plan,edges,0,() => .5,out)
  assert.ok(out.lamp.count >= 2,'the bend is lit: '+out.lamp.count)
  for (let n = 0; n < out.lamp.count; n++) {
    const x = out.lamp.data[n*8], z = out.lamp.data[n*8+2]
    let best = Infinity
    for (let a = 2; a < points.length; a += 2) {
      const ax = points[a-2], az = points[a-1], dx = points[a]-ax, dz = points[a+1]-az
      const t = Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)))
      best = Math.min(best,Math.hypot(x-ax-dx*t,z-az-dz*t))
    }
    assert.ok(best >= 5.7,'lamp at '+x.toFixed(1)+','+z.toFixed(1)+' is '+best.toFixed(1)+' m from the centreline')
  }
})

test('a duplicate carriageway in the next tile deals no second lamp row', () => {
  const points = [0,0,200,0]
  const street = {cls:3,points,width:13,fronts:[0,0]}
  const plan = {streets:[street,street],edges:[]}
  const segment = i => ({i,points,sides:[6.5,6.5],lanes:3,two:false,oneway:1,cls:3,a:0,b:1,own:true})
  const bounds = [-10,-50,210,50]
  const deal = i => {
    const out = {lamp:new Instances(),pool:new Instances()}
    lampFaces(plan,faces(plan,bounds,[segment(i)]),0,() => .5,out,
      {bounds,segments:[segment(i)]})
    return out.lamp.count
  }
  assert.ok(deal(0) > 0,'the lower-numbered carriageway is lit')
  assert.equal(deal(1),0,'its duplicate gives way to the same row')
})

test('a signal post split by a tile boundary stands once', () => {
  const node = {...cross({cls:1,lanes:4,half:10},{cls:0,lanes:2,half:6}),n:7}
  const twin = {...node,x:2,z:1,n:3}
  const deal = reference => {
    const out = {signal:new Instances(),nameplate:new Instances()}
    signalJunctions([node],0,() => .5,out,{reference})
    return out.signal.count
  }
  assert.equal(deal([]),4)
  assert.equal(deal([{...twin,n:9}]),4,'the lower-numbered junction keeps its posts')
  assert.ok(deal([twin]) < 4,'and gives way to a lower-numbered neighbour')
})

test('a signal post at an acute junction stands clear of every carriageway', () => {
  const seg = (points,half,cls) => ({oneway:0,cls,lanes:2,points,sides:[half,half]})
  const way = (ux,uz,segment) => ({ux,uz,half:segment.sides[0],end:0,segment})
  const ave = seg([0,0,100,0],10,1), diag = seg([0,0,50,87],6,0)
  const node = {x:0,z:0,phase:[0,0],ways:[
    way(1,0,ave),way(-1,0,seg([0,0,-100,0],10,1)),
    way(.5,.87,diag),way(-.5,-.87,seg([0,0,-50,-87],6,0))]}
  const heads = signalHeads(node)
  assert.ok(heads.length >= 2,'heads dealt: '+heads.length)
  for (const h of heads) for (const w of node.ways) {
    const p = w.segment.points
    let best = Infinity, sign = 1
    for (let a = 2; a < p.length; a += 2) {
      const ax = p[a-2], az = p[a-1], dx = p[a]-ax, dz = p[a+1]-az
      const t = Math.max(0,Math.min(1,((h.x-ax)*dx+(h.z-az)*dz)/(dx*dx+dz*dz)))
      const ex = h.x-ax-dx*t, ez = h.z-az-dz*t, d = ex*ex+ez*ez
      if (d < best) { best = d; sign = dx*ez-dz*ex >= 0 ? 1 : -1 }
    }
    assert.ok(Math.sqrt(best) >= w.segment.sides[sign > 0 ? 0 : 1]-.3,
      'post at '+h.x.toFixed(1)+','+h.z.toFixed(1)+' inside a carriageway')
  }
})

test('prop streetlights stay a sparse extra over the native rows', () => {
  assert.ok(propCounts({people:'full',traffic:'full'}).lamps <= 8)
})

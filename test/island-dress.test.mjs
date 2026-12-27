import test from 'node:test'
import assert from 'node:assert/strict'
import {encodeTile,decodeTile} from '../src/island/format.js'
import {PREWAR,WALKUP,MODERN} from '../src/island/classify.js'
import {inside} from '../src/island/polygon.js'
import {dressTile,dresser} from '../src/island/dress/tile.js'
import {kinds} from '../src/island/dress/kit.js'
import {kinds as registered} from '../src/island/dress/index.js'
import {buildTile} from '../src/island/build.js'

const STREET = -19.2
const buffer = bytes => bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
const rect = (x,z,w,d) => [x,z,x+w,z,x+w,z+d,x,z+d]
const bands = [{name:'all',from:null}]
// Bands that put the test tile on the Upper West Side, where trees are dense.
const upper = [0,1,2,3,4,5].map(k => ({name:String(k),from:k ? -1000+k : null}))
const each = (data,fn) => { for (let o = 0; o < data.length; o += 8) fn(data.subarray(o,o+8)) }

// A row of prewar blocks, walk-ups and a modern tower on one tile, with an
// avenue along x and a street across it.
function block() {
  const buildings = []
  for (let k = 0; k < 8; k++) buildings.push({id:100+k,height:40,floors:12,year:1925,family:PREWAR,cls:'D1',rings:[rect(20+k*24,20,22,30)]})
  for (let k = 0; k < 8; k++) buildings.push({id:200+k,height:17,floors:5,year:1900,family:WALKUP,cls:'C4',rings:[rect(20+k*24,80,8,18)]})
  buildings.push({id:300,height:80,floors:20,year:1990,family:MODERN,cls:'O4',rings:[rect(40,150,40,40)]})
  const streets = [{kind:1,width:30,points:[0,65,256,65]},{kind:1,width:12,points:[120,0,120,256]}]
  return decodeTile(buffer(encodeTile(0,0,buildings,streets)))
}

test('the walk-ups and prewar blocks wear the city\'s timber tanks on their roofs, each barrel solid, the same every time',() => {
  // Their roofs are the block engine's (facade/blocks.js): the street
  // dressing puts nothing up there.
  const t = block()
  const a = dressTile(t,bands)
  for (const k of ['tank','bulkhead','hvac','antenna','chimney','flag','fire']) assert.ok(!a.kinds[k],k)
  const built = buildTile(t,bands,{detail:'all'}), again = buildTile(t,bands,{detail:'all'})
  assert.deepEqual([...built.shapes],[...again.shapes])
  // A round collider for each barrel, up on a prewar block's roof.
  const barrels = []
  for (let k = 0; k < built.shapes.length; k += 8) {
    const [x,y,z,,h,,,r] = built.shapes.subarray(k,k+8)
    if (r >= 1.2 && h > 2.5 && z > 20 && z < 50) barrels.push([x,y,z,r])
  }
  assert.ok(barrels.length >= 3,'most prewar blocks have a tank: '+barrels.length)
  for (const [x,y,z,r] of barrels) {
    const home = t.rings.find(rings => inside(rings,x,z))
    assert.ok(home,'a tank stands on a roof')
    for (let k = 0; k < 8; k++) assert.ok(inside(home,x+r*Math.cos(k*.785),z+r*Math.sin(k*.785)),'and not over its edge')
    assert.ok(y > STREET+20,'up on the roof')
  }
})

test('the low setting dresses a tile as the full one, but for the walkers',() => {
  const t = block()
  for (const b of [bands,upper]) {
    const high = dressTile(t,b), low = dressTile(t,b,{low:true})
    for (const kind of Object.keys(high.kinds)) if (!/^walk$/.test(kind))
      assert.deepEqual([...(low.kinds[kind] ?? [])],[...high.kinds[kind]],kind)
    assert.deepEqual([...low.shapes],[...high.shapes],'the same colliders')
  }
  assert.ok(dressTile(t,bands).kinds.tree?.length,'street fittings to compare (the lamps are the plan\'s)')
})

test('trees stand by the kerbs, clear of the buildings and the corners (the lamps are the plan\'s, below)',() => {
  const t = block()
  const r = dressTile(t,upper)
  assert.ok(r.kinds.tree.length/8 > 10)
  for (const kind of ['tree']) each(r.kinds[kind],([x,y,z]) => {
    assert.ok(!t.rings.some(rings => inside(rings,x,z)),kind+' outside every footprint')
    assert.ok(Math.abs(y-STREET) < 1e-4)
    const fromAvenue = Math.abs(z-65), fromStreet = Math.abs(x-120)
    const kerb = Math.min(Math.abs(fromAvenue-15),Math.abs(fromStreet-6))
    assert.ok(kerb > .4 && kerb < 1.3,kind+' just past a kerb: '+kerb.toFixed(2))
    // Nothing in the crossing itself.
    assert.ok(!(fromAvenue < 15 && fromStreet < 6))
  })
})

test('benches stand on ordinary pavements facing the street, clear of trees and footprints, with a seat to land on',() => {
  const t = block()
  const r = dressTile(t,upper), again = dressTile(t,upper)
  assert.ok(r.kinds.bench?.length,'a bench on the block: '+(r.kinds.bench?.length ?? 0)/8)
  assert.deepEqual([...r.kinds.bench],[...again.kinds.bench],'the same every time')
  const trees = []
  each(r.kinds.tree,([x,,z]) => trees.push([x,z]))
  each(r.kinds.bench,([x,y,z,yaw]) => {
    assert.ok(Math.abs(y-STREET) < 1e-4)
    assert.ok(!t.rings.some(rings => inside(rings,x,z)),'outside every footprint')
    // Just past a kerb, facing the roadway (the model's +z, turned by yaw).
    const fromAvenue = Math.abs(z-65), fromStreet = Math.abs(x-120)
    assert.ok(Math.min(Math.abs(fromAvenue-15),Math.abs(fromStreet-6)) < 1.3,'by a kerb')
    const fx = Math.sin(yaw), fz = Math.cos(yaw)
    assert.ok(Math.abs(z+fz*2-65) < fromAvenue || Math.abs(x+fx*2-120) < fromStreet,'facing the street')
    for (const [tx,tz] of trees) assert.ok(Math.hypot(x-tx,z-tz) >= 1.7,'clear of the trees')
    // The seat collides: a shape about half a metre up at the bench.
    let seat = false
    for (let k = 0; k < r.shapes.length; k += 8) {
      const [sx,sy,sz] = r.shapes.subarray(k,k+3)
      if (Math.hypot(sx-x,sz-z) < .6 && Math.abs(sy-(STREET+.23)) < .1) seat = true
    }
    assert.ok(seat,'a seat collider')
  })
})

test('the dresser hands the seam world matrices and tints by kind',() => {
  const t = block()
  const {instances,colliders} = dresser(t,{bands,STREET,heightAt:h => h})
  const raw = dressTile(t,bands)
  for (const g of instances) {
    const n = raw.kinds[g.kind].length/8
    assert.equal(g.matrices.length,16*n)
    assert.equal(g.colors.length,3*n)
    // Column-major: the translation is in elements 12..14.
    assert.deepEqual([g.matrices[12],g.matrices[13],g.matrices[14]].map(v => +v.toFixed(3)),
      [raw.kinds[g.kind][0],raw.kinds[g.kind][1],raw.kinds[g.kind][2]].map(v => +v.toFixed(3)))
    assert.ok(registered[g.kind],'a model for '+g.kind)
  }
  assert.equal(colliders.length,raw.shapes.length/8)
})

test('every kind has a model the shared material can paint',() => {
  for (const [name,k] of Object.entries(kinds)) {
    const g = k.geometry()
    assert.ok(g.attributes.position.count >= 3,name)
    if (k.material !== 'trim') continue
    if (name === 'tree') continue
    for (const a of ['position','normal','color','surface','uv']) assert.ok(g.attributes[a],name+' has '+a)
    g.computeBoundingBox()
    // Rocks are sunk into the ground; a subway stair goes down.
    if (name !== 'rock' && name !== 'subway') assert.ok(g.boundingBox.min.y > -.01,name+' stands on y = 0')
  }
})

test('the bowtie plaza has people, tables and lamps',async () => {
  const {inPlaza,dressPlaza} = await import('../src/island/dress/plaza.js')
  const {KINDS} = await import('../src/island/dress/tile.js')
  const {Instances,Footprints} = await import('../src/island/dress/common.js')
  const fresh = () => Object.fromEntries(KINDS.map(k => [k,new Instances()]))
  assert.ok(inPlaza(812,-474) && !inPlaza(852,-482),'on Broadway, but not where 44th Street crosses')
  const out = fresh(), shapes = []
  for (const bounds of [[512,-768,768,-512],[768,-768,1024,-512],[512,-512,768,-256],[768,-512,1024,-256],[1024,-768,1280,-512]])
    dressPlaza(bounds,-19.2,() => .4,out,shapes)
  assert.ok(out.walk.count >= 20 && out.cafe.count >= 10 && out['park-lamp'].count >= 8,JSON.stringify([out.walk.count,out.cafe.count,out['park-lamp'].count]))
})

test('the busiest kinds have lighter models within their budgets, with the same attributes and outline',async () => {
  const {kinds} = await import('../src/island/dress/kit.js')
  const tri = g => (g.index ? g.index.count : g.attributes.position.count)/3
  const budget = {lamp:40,signal:80,hydrant:30,shrub:30,scaffold:40}
  for (const [name,most] of Object.entries(budget)) {
    const k = kinds[name], full = k.geometry()
    assert.ok(k.lods?.length,'lighter models for '+name)
    const lod = k.lods[0].geometry()
    assert.ok(tri(lod) <= most,name+': '+tri(lod)+' triangles')
    assert.deepEqual(Object.keys(lod.attributes).sort(),Object.keys(full.attributes).sort(),name+' attributes')
    assert.ok(k.lods[0].from.high > 0 && k.lods[0].from.low > 0)
    // About the same size: the light model's box within a metre and a half of the full one's.
    full.computeBoundingBox(); lod.computeBoundingBox()
    for (const end of ['min','max']) for (const a of ['x','y','z'])
      assert.ok(Math.abs(full.boundingBox[end][a]-lod.boundingBox[end][a]) < 1.5,name+' '+end+'.'+a)
  }
})

test('the roadway is the city road sheet: two-way streets read with the centre line, crossings get their bars and a junction square',async () => {
  const {streetPlan,roadPlan,twoWay} = await import('../src/island/road/page.js')
  const {atlas} = await import('../src/world/street/paving.js')
  const {KINDS} = await import('../src/island/dress/tile.js')
  const {Instances,Footprints} = await import('../src/island/dress/common.js')
  const fresh = () => Object.fromEntries(KINDS.map(k => [k,new Instances()]))
  // A wide crosstown street (two-way) and a narrow avenue (one way) crossing at 1000,0.
  const cross = {kind:1,width:18,points:[1000,-200,1000,0]}, cross2 = {kind:1,width:18,points:[1000,0,1000,200]}
  const ave = {kind:1,width:14,points:[800,0,1000,0]}, ave2 = {kind:1,width:14,points:[1000,0,1200,0]}
  const streets = [cross,cross2,ave,ave2], out = fresh()
  // The same crossing as the island's street plan reads it (plan.js): the
  // crosstown street 18 m kerb to kerb, three lanes each way, the avenue
  // 14 m, two lanes one way.
  const road = (s,a,b,width,lanes,cls,oneway) => {
    const p = s.points, yaw = Math.atan2(p[2]-p[0],p[3]-p[1])
    return {a,b,width,cls,lanes:oneway ? [lanes,0] : [lanes,lanes],oneway,yaw,fronts:[0,0],points:p}
  }
  const plan = {streets:[road(cross,0,1,18,3,0,0),road(cross2,1,2,18,3,0,0),road(ave,3,1,14,2,1,1),road(ave2,1,4,14,2,1,1)],
    junctions:[{x:1000,z:-200,streets:[0],yaws:[Math.PI]},{x:1000,z:0,streets:[0,1,2,3],yaws:[0,Math.PI,-Math.PI/2,Math.PI/2]},
      {x:1000,z:200,streets:[1],yaws:[0]},{x:800,z:0,streets:[2],yaws:[-Math.PI/2]},{x:1200,z:0,streets:[3],yaws:[Math.PI/2]}]}
  assert.ok(twoWay(plan.streets[0]) && !twoWay(plan.streets[2]))
  const box = [790,-210,1210,210], tiles = roadPlan(streetPlan(plan,box),box)
  for (const t of tiles.filter(t => !t.poly && Math.abs(t.x-1000) < 1)) assert.ok(t.key === 'avenue','the two-way street reads its centre line: '+t.key)
  for (const t of tiles.filter(t => Math.abs(t.z) < 1 && Math.abs(t.x-1000) > 9)) assert.ok(t.key === 'el','the one-way avenue of two lanes reads its lane line, no centre line: '+t.key)
  // Each arm starts at the crossing with the sheet's own crossing bars,
  // clear of the other street's roadway, and runs the whole block.
  const heads = tiles.filter(t => t.from === 0)
  assert.equal(heads.length,4,'a head on each arm at the crossing (the far ends meet nothing)')
  for (const t of heads.filter(t => Math.abs(t.x-1000) < 1 && Math.abs(t.z) < 20)) assert.ok(Math.abs(Math.abs(t.z)-7) < .01,'clear of the avenue: '+t.z)
  const length = tiles.filter(t => Math.abs(t.x-1000) < 1 && t.z > 0 && t.key === 'avenue').reduce((n,t) => n+t.d,0)
  assert.ok(Math.abs(length-(200-7)) < .01,'the block laid end to end: '+length)
  for (const t of tiles) assert.ok(t.from === undefined || t.to-t.from <= atlas[t.key][3]+1e-6,'never past its part')
  // The crossing's piece fills the ground between the four heads.
  const piece = tiles.filter(t => t.poly && !t.apron), xs = piece.flatMap(t => t.poly.map(p => p[0])), zs = piece.flatMap(t => t.poly.map(p => p[1]))
  assert.equal(piece.length,12,'a fan of a triangle each side of each head and its centre')
  // The four street ends each close with a half-disc apron past the
  // last point, kerb to kerb, not a square stop.
  const aprons = tiles.filter(t => t.apron)
  assert.equal(aprons.length,24,'six fan triangles an apron, four ends')
  const ax = aprons.flatMap(t => t.poly.map(p => p[0]))
  assert.ok(Math.min(...ax) < 800 && Math.max(...ax) > 1200,'aprons reach past the street ends')
  assert.ok(Math.abs(Math.min(...xs)-991) < .01 && Math.abs(Math.max(...xs)-1009) < .01 && Math.abs(Math.max(...zs)-7) < .01,'the piece spans both roadways')
})

test('a street along a park keeps its kerb at the park edge',async () => {
  const {measureKerbs} = await import('../src/island/dress/streets.js')
  const {Footprints} = await import('../src/island/dress/common.js')
  // Sixth Avenue along Bryant Park: the fronts on the park side are the library's, far in.
  const s = {kind:1,width:21,points:[524,-226,602,-226],faces:[10.5,60]}
  measureKerbs([s],new Footprints([]))
  assert.ok(s.kerb.every(k => k < 18),JSON.stringify(s.kerb))
})

test('the seam kerbs stop at a park edge, and are unchanged elsewhere',async () => {
  const {kerbs,PAVEMENT} = await import('../src/island/seams.js')
  // Sixth Avenue along Bryant Park: its right side's fronts are far in the park.
  const [left,right] = kerbs({width:21,points:[524,-226,602,-226],faces:[10.5,60]})
  assert.equal(left,10.5)
  assert.ok(right > 10.5 && right < 18,'at the park edge less the pavement: '+right)
  // The same street with no park beside it keeps the fronts less the pavement.
  assert.deepEqual(kerbs({width:21,points:[524,-2226,602,-2226],faces:[10.5,60]}),[10.5,60-PAVEMENT])
})

test('walk-ups and lofts carry the city\'s fire escapes on their street fronts, each landing a floor to stand on, towers none',() => {
  // A row of long walk-ups and lofts along an avenue, and a prewar tower.
  const buildings = []
  for (let k = 0; k < 4; k++) buildings.push({id:500+k,height:22,floors:6,year:1905,family:WALKUP,cls:'C7',rings:[rect(10+k*46,20,44,20)]})
  buildings.push({id:600,height:80,floors:24,year:1928,family:PREWAR,cls:'D1',rings:[rect(10,150,40,40)]})
  const streets = [{kind:1,width:20,points:[0,52,256,52]},{kind:1,width:20,points:[0,140,256,140]}]
  const r = buildTile(decodeTile(buffer(encodeTile(0,0,buildings,streets))),upper,{detail:'all'})
  // The block engine's escapes (world/borough/iron.js): drawn in the
  // ironwork layers, a landing on each floor colliding up to its railing.
  assert.ok(r.layers.some(l => l.name === 'iron' && l.geometry.index.count))
  const escapes = new Set()
  for (let k = 0; k < r.shapes.length; k += 8) {
    const [x,,z,,h,d] = r.shapes.subarray(k,k+8)
    if (Math.abs(h-(.125+1.01)) > .01 || d < 1) continue
    assert.ok(z < 60,'none on the tower')
    // Out over the street from the avenue front.
    assert.ok(z > 40 && z < 41.5,'on the street front: '+z)
    escapes.add(Math.round(x))
  }
  assert.ok(escapes.size >= 3,'escapes along the fronts: '+escapes.size)
})

test('downtown, a street keeps its own width by an open plaza, and the plaza gets bollards or planters, benches and people',() => {
  // A 10 m street along x; fronts 2 m past its kerb on one side, 23 m from its middle on the other.
  const buildings = []
  for (let k = 0; k < 6; k++) buildings.push({id:400+k,height:120,floors:30,year:1960,family:MODERN,cls:'O4',rings:[rect(10+k*40,72,36,40)]})
  for (let k = 0; k < 6; k++) buildings.push({id:500+k,height:150,floors:36,year:1970,family:MODERN,cls:'O4',rings:[rect(10+k*40,0,36,42)]})
  // (faces: the fronts left and right of the way, as the tiles record them)
  const streets = [{kind:1,width:10,points:[0,65,256,65],faces:[23,7]}]
  const t = decodeTile(buffer(encodeTile(0,0,buildings,streets)))
  const r = dressTile(t,bands)
  const edge = [...(r.kinds.bollard ?? []),...(r.kinds.planter ?? [])]
  assert.ok(edge.length/8 >= 8,'the plaza edge is lined')
  each(new Float32Array(edge),([x,y,z]) => assert.ok(z < 60 && z > 55,'at the street kerb, on the plaza side: '+z.toFixed(2)))
  // Walkers along the pavement and across the plaza.
  let walkers = 0
  for (let o = 0; o < r.kinds.walk.length; o += 8) walkers += r.kinds.walk[o+5]
  assert.ok(walkers > 60,walkers+' walkers')
  // Uptown the same frontage keeps its width and gets grounds
  // dressing (trees/benches/lamps), but no downtown plaza furniture.
  const up = dressTile(t,upper)
  assert.ok(!up.kinds.bollard && !up.kinds.planter)
})

test('an open plaza downtown is lit: lamps along its kerb and out on it, each with its pool',() => {
  const buildings = []
  for (let k = 0; k < 6; k++) buildings.push({id:700+k,height:120,floors:30,year:1960,family:MODERN,cls:'O4',rings:[rect(10+k*40,72,36,40)]})
  for (let k = 0; k < 6; k++) buildings.push({id:800+k,height:150,floors:36,year:1970,family:MODERN,cls:'O4',rings:[rect(10+k*40,0,36,42)]})
  const streets = [{kind:1,width:10,points:[0,65,256,65],faces:[23,7]}]
  const r = dressTile(decodeTile(buffer(encodeTile(0,0,buildings,streets))),bands)
  const onPlaza = [], atKerb = []
  each(r.kinds.lamp,([x,y,z]) => { if (z < 54) onPlaza.push(z); else if (z < 60) atKerb.push(z) })
  assert.ok(atKerb.length >= 4,'lamps along the plaza kerb: '+atKerb.length)
  assert.ok(onPlaza.length >= 4,'lamps out on the plaza: '+onPlaza.length)
  assert.equal(r.kinds.pool.length,r.kinds.lamp.length,'a pool under every lens')
})

test('the city lamps, signals, castings and pavements stand where its rules put them on the plan: one head a way, beyond the crossing on its right; lamps inside the kerb',async () => {
  const {signalHeads,faces,lampFaces} = await import('../src/island/road/posts.js')
  const {Instances} = await import('../src/island/dress/common.js')
  const way = (ux,uz,half,oneway,end) => ({ux,uz,half,end,segment:{oneway}})
  // Two-way crosstown street (half 9) across a one-way avenue (half 7, flowing +x).
  const node = {x:0,z:0,phase:[1,2],ways:[way(0,1,9,0,0),way(0,-1,9,0,1),way(1,0,7,1,0),way(-1,0,7,1,1)]}
  const heads = signalHeads(node)
  assert.equal(heads.length,4,'one over each way, as today\'s crossings')
  for (const h of heads) {
    const ahead = -(h.x*h.dx+h.z*h.dz), right = h.x*h.dz-h.z*h.dx
    assert.ok(ahead > 0 && right > 0,'beyond the crossing, on the right: '+JSON.stringify(h))
  }
  // A 100 m face along x, its street to +z: lamps 3.45 m out, off the corners.
  const plan = {streets:[{cls:1}],edges:[{k:0,j:0,x:50,z:0,yaw:0,length:100,face:'S',street:0,outer:true,borough:true}]}
  const f = faces(plan,[0,-10,256,10]), out = {lamp:new Instances(),pool:new Instances()}
  // Avenue spacing 30 m a side, staggered half a spacing across the
  // street and kept 8 m off the corners.
  assert.deepEqual(f[0].lamps,[-50/3,50/3])
  let n = 0
  lampFaces(plan,f,-19.2,() => .5,out)
  const a = out.lamp.array()
  for (let o = 0; o < a.length; o += 8, n++) assert.ok(Math.abs(a[o+2]-3.45) < 1e-4,'inside the kerb')
  assert.equal(n,2)
  assert.equal(out.pool.count,2,'each lamp throws its pool')
  // Its castings, as the city's: a gully just past the kerb at each end of
  // the face, a cover in the crossing and one 21 m along each way from it.
  const {streetMetal} = await import('../src/island/road/posts.js')
  const metal = {gully:new Instances(),cover:new Instances()}
  node.ways.forEach((w,k) => { w.segment.points = w.ux ? [0,0,100*w.ux,0] : [0,0,0,100*w.uz]; w.end = 0 })
  streetMetal(plan,f,[node],-19.185,() => .5,metal)
  const g = metal.gully.array()
  assert.equal(metal.gully.count,2)
  for (let o = 0; o < g.length; o += 8) assert.ok(Math.abs(g[o+2]-4.23) < 1e-4 && Math.abs(Math.abs(g[o]-50)-46.7) < 1e-4,'past the kerb, by the corners')
  const c = metal.cover.array()
  assert.equal(metal.cover.count,5,'one in the crossing, one along each way')
  assert.ok(Math.hypot(c[0],c[2]) < 4,'in the crossing')
  for (let o = 8; o < c.length; o += 8) assert.ok(Math.abs(Math.hypot(c[o],c[o+2])-Math.hypot(21,2.5)) < 1e-4,'21 m along, off the middle')
  // Its pavement: the city's form stretched along the face, with the flags
  // today's layOut() deals a face that has an address of its own.
  const {pavements,KERB} = await import('../src/island/road/posts.js')
  const {layOut} = await import('../src/world/street/concrete.js')
  const walk = {pavement:new Instances()}, solid = []
  pavements(plan,f,-19.2+KERB,walk,{shapes:solid})
  const p = walk.pavement.array(), more = walk.pavement.extras()
  assert.equal(walk.pavement.count,1)
  assert.ok(Math.abs(p[1]+19.05) < 1e-4,'at today\'s walk level')
  assert.ok(Math.abs(p[4]-100/56) < 1e-6 && p[5] === 1 && p[6] === 1,'stretched along the face, the full 4 m deep')
  const dealt = layOut({...f[0],trees:[],address:{seed:0,area:'park'}},null).pattern
  assert.ok(dealt[0] >= 0 && dealt[0] < 64 && dealt[1] < 64,'a slot and a cap that pack')
  assert.ok(Number.isInteger(more[0]) && more[0] >= 0 && more[0] < 4096,'packed')
  assert.equal(solid.length,8,'a slab underfoot')
})

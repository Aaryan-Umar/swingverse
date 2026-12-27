import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {edgeParcels,edgeYardPlan,edgeYards}
  from '../src/world/street/edgeYards.js'
import {gridPlan} from '../src/world/street/paving.js'

// The building-less edge columns are exactly the yard blanks paving lays:
// no parcel reaches a road, an apron or a built column.
test('edge parcels are the yard blanks at the city edge', () => {
  const parcels=edgeParcels()
  assert.equal(parcels.length,59)
  const blanks=new Set(gridPlan({borough:true}).blanks.map(b=>b.join(',')))
  for(const p of parcels)
    assert.ok(blanks.has([p.x0,p.x1,p.z0,p.z1].join(',')),
      `parcel ${p.column}/${p.row} is a paved blank`)
  const area=parcels.reduce((s,p)=>s+(p.x1-p.x0)*p.depth,0)
  assert.equal(area,221440)
  assert.deepEqual([...new Set(parcels.map(p=>p.column))],
    ['west','east','annex'])
  assert.equal(parcels.filter(p=>p.depth<20).length,3,'three slivers')
})

test('every edge lot is dressed, inside its lot lines', () => {
  const {parcels,items,counts}=edgeYardPlan()
  // A lorry about every fifth lot, inside the fleet's reserve of sixteen
  // parked trucks once the rail yard's one is counted.
  assert.equal(counts.truck,11)
  assert.ok(counts.truck+1<16,'truck reserve keeps headroom')
  assert.ok(counts.container>250,'containers: '+counts.container)
  assert.ok(counts.fence>200,'fence segments: '+counts.fence)
  assert.ok(counts.crates>150&&counts.drums>50&&counts.skip>30)
  assert.ok(counts.floodlight>=parcels.length-3,'a floodlight a lot')
  for(const parcel of parcels) {
    const mine=items.filter(item=>item.parcel===parcel)
    assert.ok(mine.length>=(parcel.depth<20?4:12),
      `${parcel.column}/${parcel.row} (${parcel.theme}) dressed: `+
      mine.length)
  }
  for(const item of items) {
    const p=item.parcel
    if(item.kind==='fence') {
      for(const [x,z] of [[item.x1,item.z1],[item.x2,item.z2]])
        assert.ok(x>=p.x0&&x<=p.x1&&z>=p.z0&&z<=p.z1,'fence in lot')
    } else {
      assert.ok(item.x>p.x0+4&&item.x<p.x1-4&&
        item.z>p.z0+2&&item.z<p.z1-2,
        `${item.kind} clear of pavement at ${item.x},${item.z}`)
    }
  }
  // Nothing stands inside anything else (footprints, level boxes aside).
  const footprint=item=>{
    switch(item.kind) {
      case 'container': return [item.x-1.22,item.x+1.22,
        item.z-item.len/2,item.z+item.len/2]
      case 'crates': return [item.x-.75,item.x+.75,item.z-.65,item.z+.65]
      case 'skip': return [item.x-.95,item.x+.95,item.z-1.85,item.z+1.85]
      case 'truck': return [item.x-1.1,item.x+1.1,item.z-3.3,item.z+3.3]
      case 'pile': return [item.x-item.radius,item.x+item.radius,
        item.z-item.radius,item.z+item.radius]
      case 'drums': return [item.x-1,item.x+1,item.z-.75,item.z+.75]
      default: return null
    }
  }
  const byParcel=new Map()
  for(const item of items) {
    if(!footprint(item)||item.level) continue
    const key=item.parcel.column+'/'+item.parcel.row
    if(!byParcel.has(key)) byParcel.set(key,[])
    byParcel.get(key).push(item)
  }
  for(const list of byParcel.values())
    for(let i=0;i<list.length;i++) for(let j=i+1;j<list.length;j++) {
      const a=footprint(list[i]),b=footprint(list[j])
      assert.ok(!(a[0]<b[1]&&b[0]<a[1]&&a[2]<b[3]&&b[2]<a[3]),
        `${list[i].kind} overlaps ${list[j].kind}`)
    }
  // Seeded per parcel: the same plan every load.
  const again=edgeYardPlan()
  assert.deepEqual(again.counts,counts)
  assert.deepEqual(again.items.filter(i=>i.kind==='truck')
    .map(i=>[i.x,i.z,i.yaw]),
    items.filter(i=>i.kind==='truck').map(i=>[i.x,i.z,i.yaw]))
})

test('the builder merges bands, parks lorries and stays out of Manhattan',
  () => {
    let solids=0,contacts=0,lights=0
    const ctx={borough:true,scene:new T.Scene(),
      material:()=>new T.ShaderMaterial(),
      solid(){solids++},disc(){solids++},contact(){contacts++},
      light(){lights++},
      parkedTrucks:[{x:-544,z:1.4,yaw:Math.PI,paint:0xad3941}]}
    const made=edgeYards(ctx)
    assert.equal(made.parcels,59)
    assert.equal(made.trucks,11)
    assert.equal(ctx.parkedTrucks.length,12,'rail lorry plus the yards')
    assert.equal(made.meshes,16,'a merged batch a band of lots')
    assert.ok(made.triangles<90000,'triangles: '+made.triangles)
    assert.ok(solids>1000&&contacts>400,'collision and contact shadows')
    assert.ok(lights>0&&lights<=20,'a few real floodlights: '+lights)
    for(const mesh of ctx.scene.children) {
      assert.ok(mesh.geometry.index.count/3<9000,
        mesh.name+' stays a culled band, not the whole edge')
      assert.equal(mesh.castShadow,true)
    }
    const other={borough:false,parkedTrucks:[]}
    assert.equal(edgeYards(other),null)
    assert.equal(other.parkedTrucks.length,0)
  })

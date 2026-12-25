// Ground polygons against carriageways: the lawns and pavement bands
// whose outlines run across junctions must not draw over the asphalt
// and its crosswalks, and raised paving must be trimmed clear.
// Full counts: scripts/audit-ground-roads.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readPlan} from '../src/island/plan.js'
import {parks,contains} from '../src/island/park/shapes.js'
import {inside} from '../src/island/polygon.js'
import {overCarriageway} from '../src/island/road/posts.js'
import {LIFT,LAWN_LIFT,sides,streetPlan,roadPlan} from '../src/island/road/page.js'
import {buildBase,STREET} from '../src/island/build.js'
import {lotStrips} from '../src/island/plazas.js'
import {timesPlaza} from '../src/island/landmarks/times.js'
import {gridPlan,atlas,tileCorners} from '../src/world/street/paving.js'

const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))

test('unclipped ground lies under the road sheet, trimmed paving over it', () => {
  // Lawns, then the pavement band round a building, then the sheet;
  // the lot paving (.10) and pavement slabs (.15) stand over it.
  assert.ok(0 < LAWN_LIFT && LAWN_LIFT < LIFT-.008 && LIFT-.008 < LIFT && LIFT < .1)
  const square = (x,z,s) => [x,z,x+s,z,x+s,z+s,x,z+s]
  const {parks:geometry} = buildBase([
    {kind:0,rings:[square(19900,19900,400)]},
    {kind:1,rings:[square(20000,20000,100)]}])
  const pos = geometry.attributes.position.array
  assert.ok(pos.length > 0,'the base park is drawn')
  for (let i = 1; i < pos.length; i += 3)
    assert.ok(Math.abs(pos[i]-(STREET+LAWN_LIFT)) < 1e-6,'base lawn at LAWN_LIFT, under the sheet')
})

test('park outlines do overlap carriageways, and the sheet now wins', () => {
  // The data really does run lawns across roads (the High Line over
  // 10 Ave, Union Square over its junction): sampled geometric overlap
  // is not zero, so the fix is the layer height, not the outline.
  for (const name of ['The High Line','Union Square Park']) {
    const park = parks().list.find(p => p.name === name)
    assert.ok(park,name)
    let bad = 0
    const [x0,z0,x1,z1] = park.box
    for (let x = x0+1; x < x1; x += 2) for (let z = z0+1; z < z1; z += 2)
      if (inside(park.rings,x,z) && overCarriageway(plan,x,z) > 0) bad++
    assert.ok(bad > 0,`${name}: ${bad} sampled points in a carriageway`)
  }
  assert.ok(LAWN_LIFT < LIFT,'grass under asphalt wherever a carriageway is drawn')
})

test('a no-traffic street through a park gets no road sheet', () => {
  // E 9 St through Tompkins Square Park: a park path in the data.
  const points = [-1934,1364,-1934,1589]
  assert.ok(contains(-1934,1476),'its middle is in the park')
  const make = oneway => ({streets:[{a:0,b:1,width:10,cls:0,lanes:[0,0],oneway,
      yaw:0,fronts:[0,0],points}],
    junctions:[{x:-1934,z:1364,streets:[0],yaws:[Math.PI]},
      {x:-1934,z:1589,streets:[0],yaws:[0]}]})
  const box = [-2100,1300,-1800,1650]
  const sheet = tiles => tiles.filter(t => !t.poly && !t.apron)
  assert.equal(sheet(roadPlan(streetPlan(make(2),box),box)).length,0,
    'no asphalt or crosswalk head across the lawn')
  assert.ok(sheet(roadPlan(streetPlan(make(0),box),box)).length > 0,
    'the same street with traffic is laid')
})

test('lot strips are trimmed against the plan carriageways', () => {
  const t = {rings:[],streets:[{kind:1,own:true,width:12,lot:[1,0],
    points:[20000,20000,20100,20000]}]}
  // A carriageway across the open ground 30 m out from the centreline.
  const crossing = {streets:[{width:12,fronts:[0,0],points:[19950,20030,20150,20030]}]}
  const untrimmed = lotStrips(t)
  assert.ok(untrimmed.length && Math.max(...untrimmed.map(s => s.to)) > 40,
    'without the plan the strip runs to the reach')
  const trimmed = lotStrips(t,crossing)
  assert.ok(trimmed.length,'the clear part is still paved')
  assert.ok(Math.max(...trimmed.map(s => s.to)) <= 24.5,
    'and stops at the crossing kerb: '+Math.max(...trimmed.map(s => s.to)))
  for (const s of trimmed)
    for (let o = s.from; o <= s.to; o += .5)
      assert.equal(overCarriageway(crossing,(s.x0+s.x1)/2+s.nx*o,(s.z0+s.z1)/2+s.nz*o),0)
})

test('Times Square plaza paving is broken at the cross streets', () => {
  const legs = []
  for (const s of plan.streets) {
    if (s.name === 'BROADWAY' || !s.points) continue
    const [right,left] = sides(s), p = s.points
    for (let i = 2; i < p.length; i += 2) {
      if (Math.min(p[i-2],p[i]) > 1130 || Math.max(p[i-2],p[i]) < 650) continue
      if (Math.min(p[i-1],p[i+1]) > -410 || Math.max(p[i-1],p[i+1]) < -580) continue
      legs.push([p[i-2],p[i-1],p[i],p[i+1],right,left,s.name])
    }
  }
  const overCross = (x,z) => legs.some(([ax,az,bx,bz,right,left]) => {
    const dx = bx-ax, dz = bz-az, l2 = dx*dx+dz*dz
    if (!l2) return false
    const t = ((x-ax)*dx+(z-az)*dz)/l2
    if (t < 0 || t > 1) return false
    const cross = (dx*(z-az)-dz*(x-ax))/Math.sqrt(l2)
    return Math.abs(cross) < (cross > 0 ? right : left)-.3
  })
  const pos = timesPlaza.build().near.detail.attributes.position.array
  let checked = 0
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i+1]
    if (y < STREET+.05 || y > STREET+.08) continue // the paving and its discs
    checked++
    assert.ok(!overCross(pos[i],pos[i+2]),
      `paving vertex ${pos[i].toFixed(0)},${pos[i+2].toFixed(0)} in a cross street`)
  }
  assert.ok(checked > 100,'paving vertices checked: '+checked)
})

test('Sunset lot blanks never overlap a road tile', () => {
  for (const borough of [false,true]) {
    const {tiles,blanks} = gridPlan({borough})
    const rects = tiles.map(t => {
      const cs = tileCorners({...t,width:atlas[t.key][2]},0)
      const xs = cs.map(c => c[0]), zs = cs.map(c => c[2])
      return [Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)]
    })
    let overlaps = 0
    for (const [x0,x1,z0,z1] of blanks) for (const [a,b,c,d] of rects)
      if (Math.min(x1,b)-Math.max(x0,a) > 1e-6 && Math.min(z1,d)-Math.max(z0,c) > 1e-6) overlaps++
    assert.equal(overlaps,0,`borough ${borough}: ${blanks.length} blanks, ${tiles.length} road tiles`)
  }
})

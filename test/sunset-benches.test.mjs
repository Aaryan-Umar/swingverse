import test from 'node:test'
import assert from 'node:assert/strict'
import {sidewalks} from '../src/world/street/map.js'
import {streetBench} from '../src/world/street/walk.js'

// Sunset's pavement benches were only a district object, so the core
// round the spawn had none and the city carried 152 over 129 km of
// pavement against Manhattan's 4,206. streetBench adds one a face at
// most on ordinary pavements; furnish() skips faces whose layout
// already has a bench and passes the layout as occupied, so the counts
// here (empty occupied) are the ceiling, not the placed total.
const edges = sidewalks(true)
const placed = edges.map(edge => [edge,streetBench(edge,[])]).filter(([,seat]) => seat)

test('benches reach the core round the spawn, bounded citywide',() => {
  const core = placed.filter(([edge]) => !edge.outer)
  assert.ok(core.length >= 25,'core benches: '+core.length)
  assert.ok(placed.length > 350 && placed.length < 650,'citywide ceiling: '+placed.length)
  const near = placed.filter(([edge]) => Math.hypot(edge.x-12,edge.z+2) < 200)
  assert.ok(near.length >= 15,'within 200 m of the spawn: '+near.length)
})

test('a bench keeps clear of lamps, trees, corners and seated faces',() => {
  for (const [edge,seat] of placed) {
    assert.ok(!edge.shelter && !edge.cafe && !edge.station,'not a seated face')
    assert.ok(Math.abs(seat.u) <= 20,'clear of the corners: '+seat.u)
    assert.equal(seat.v,3.05)
    assert.ok(Math.abs(seat.angle) <= .05)
    for (const x of [...edge.lamps,...edge.trees])
      assert.ok(Math.abs(seat.u-x) >= 2.36,'clear of lamp/tree at '+x)
  }
})

test('the same face seats the same bench every time, clear of its props',() => {
  const [edge,seat] = placed[0]
  const again = streetBench(edge,[])
  assert.deepEqual(
    {u:again.u,v:again.v,angle:again.angle,variant:again.variant},
    {u:seat.u,v:seat.v,angle:seat.angle,variant:seat.variant})
  const moved = streetBench(edge,[[seat.u,1]])
  assert.ok(!moved || Math.abs(moved.u-seat.u) >= 2.35,'moved clear of the prop')
})

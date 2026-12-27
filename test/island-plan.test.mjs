import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {plan,joinEnds,pruneStubs} from '../tools/island/plan.mjs'
import {readPlan} from '../src/island/plan.js'

const file = new URL('../data/island/plan.json',import.meta.url)

test('the island plan is built from the current tiles and centreline', () => {
  assert.equal(readFileSync(file,'utf8'),JSON.stringify(plan()),'run node tools/island/plan.mjs')
})

test('the island plan reads into streets, junctions and blocks that agree', () => {
  const p = readPlan(JSON.parse(readFileSync(file,'utf8')))
  assert.ok(p.streets.length > 8000 && p.blocks.length > 2500)
  for (const s of p.streets) {
    assert.ok(p.junctions[s.a] && p.junctions[s.b])
    assert.ok([0,1,-1,2].includes(s.oneway))
    // A one-way street moves one way only; a street with no traffic, none.
    if (s.oneway === 1) assert.ok(s.lanes[0] > 0 && s.lanes[1] === 0)
    if (s.oneway === -1) assert.ok(s.lanes[1] > 0 && s.lanes[0] === 0)
    if (s.oneway === 2) assert.deepEqual(s.lanes,[0,0])
  }
  // Each face looks out across its own street: the street's middle lies
  // ahead of it, no further than the street is wide and a pavement or two.
  let near = 0
  for (const e of p.edges) {
    const s = p.streets[e.street], q = s.points
    let best = Infinity, ahead = 0
    for (let k = 0; k+3 < q.length; k += 2) {
      const dx = q[k+2]-q[k], dz = q[k+3]-q[k+1], l = Math.hypot(dx,dz) || 1
      const t = Math.max(0,Math.min(1,((e.x-q[k])*dx+(e.z-q[k+1])*dz)/(l*l)))
      const px = q[k]+dx*t-e.x, pz = q[k+1]+dz*t-e.z, d = Math.hypot(px,pz)
      if (d < best) { best = d; ahead = px*Math.sin(e.yaw)+pz*Math.cos(e.yaw) }
    }
    if (ahead > 0 && best < s.width/2+40) near++
  }
  assert.ok(near > .97*p.edges.length,near+' of '+p.edges.length)
})

// A street row as the builder holds one before junctions and blocks are
// traced: a, b, width, class, lanes, oneway, yaw, fronts, points, band,
// name, data lanes.
const row = (a,b,name,{cls = 0,way = 0,points = [0,0,0,50]} = {}) =>
  [a,b,10,cls,1,1,way,0,0,0,points,0,name,2]

test('a dead end beside its own street\'s junction joins it, and only then', () => {
  // MAIN ST runs 0-1, CROSS ST leaves 1, and a second MAIN ST piece
  // ends at 3, five metres from 1: a false dead end.
  const build = (name,opts,end = [105,0]) => {
    const nodes = [[0,0],[100,0],[100,50],end,[end[0],80]]
    const streets = [row(0,1,'MAIN ST'),row(1,2,'CROSS ST'),row(3,4,name,opts)]
    joinEnds(nodes,streets)
    return {nodes,streets}
  }
  const joined = build('MAIN ST')
  assert.equal(joined.nodes.length,4,'the dead-end node is gone')
  assert.equal(joined.streets[2][0],1,'joined onto the junction')
  // A different name beside the junction is a street that truly ends
  // there (the FDR Drive cases): left alone.
  assert.equal(build('SIDE ST').nodes.length,5)
  // Too far, no traffic, or a grade-separated carriageway: left alone.
  assert.equal(build('MAIN ST',{},[112,0]).nodes.length,5)
  assert.equal(build('MAIN ST',{way:2}).nodes.length,5)
  assert.equal(build('MAIN ST PKWY').nodes.length,5)
})

test('two avenue dead ends facing each other stay apart, two street ends join', () => {
  const pair = cls => {
    const nodes = [[0,0],[0,100],[5,100],[5,200]]
    const streets = [row(0,1,'RIVERSIDE DR',{cls}),row(2,3,'RIVERSIDE DR',{cls})]
    joinEnds(nodes,streets)
    return nodes.length
  }
  assert.equal(pair(1),4,'avenue carriageway fragments')
  assert.equal(pair(0),3,'a street cut in two')
})

test('a stub at a real junction is pruned, a longer dead end and a bend stub stay', () => {
  const build = (points,ways = 3) => {
    const nodes = [[0,0],[100,0],[100,50],[100,-50],[106,0]]
    const streets = [row(0,1,'MAIN ST'),row(1,4,'STUB ST',{points})]
    if (ways > 2) streets.push(row(1,2,'CROSS ST'),row(1,3,'OTHER ST'))
    pruneStubs(nodes,streets)
    return {nodes,streets}
  }
  const pruned = build([100,0,106,0])
  assert.equal(pruned.streets.length,3,'the stub street is gone')
  assert.equal(pruned.nodes.length,4,'and its dead-end node')
  assert.equal(build([100,0,120,0]).streets.length,4,'a 20 m dead end can be a cul-de-sac')
  assert.equal(build([100,0,106,0],2).streets.length,2,'a stub at a bend can be carriageway')
})

// Pavement slabs must not float over a carriageway at acute junctions,
// and a roof lid must cover its outline even when the triangulator
// cannot. (Nathan's screenshots: diagonal slabs across a junction and
// a building open at the top inside its parapet ring.)
import test from 'node:test'
import assert from 'node:assert/strict'
import {pavements,overCarriageway,FORM} from '../src/island/road/posts.js'
import {Instances,STRIDE} from '../src/island/dress/common.js'
import {Layer,lid} from '../src/island/build.js'

const street = (points,width = 12) =>
  ({points,width,cls:0,oneway:0,lanes:[1,1],fronts:[width/2+4,width/2+4]})
// A face along x at z=0, its kerb at z=4, its street's centreline z=10.
const face = (x = 0,length = 80) =>
  ({k:0,j:0,x,z:0,yaw:0,length,face:'S',street:0,trees:[]})

function laid(plan,edges) {
  const out = {pavement:new Instances()}, shapes = []
  pavements(plan,edges,0,out,{shapes})
  const d = out.pavement.array(), slabs = []
  for (let i = 0; i < out.pavement.count; i++) {
    const [x,,z,yaw,sx,,sz] = d.subarray(i*STRIDE,i*STRIDE+7)
    slabs.push({x,z,yaw,length:sx*FORM,depth:sz*4})
  }
  return {slabs,shapes}
}
function worstOver(plan,{x,z,yaw,length,depth}) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw), ux = dz, uz = -dx
  let worst = 0
  for (let a = -length/2; a <= length/2; a += .5)
    for (const v of [0,depth/2,depth])
      worst = Math.max(worst,overCarriageway(plan,x+ux*a+dx*v,z+uz*a+dz*v))
  return worst
}

test('a slab at an acute junction is trimmed clear of the crossing carriageway', () => {
  // A diagonal street crossing the face's right end at 25 degrees.
  const dir = [Math.cos(.44),Math.sin(.44)], c = [34,4]
  const plan = {streets:[street([-100,10,100,10]),
    street([c[0]-60*dir[0],c[1]-60*dir[1],c[0]+60*dir[0],c[1]+60*dir[1]])],edges:[]}
  const {slabs,shapes} = laid(plan,[face()])
  assert.equal(slabs.length,1)
  assert.ok(slabs[0].length < 80,'trimmed, not square-cut across the junction: '+slabs[0].length)
  assert.ok(slabs[0].length > 40,'the clear run is kept: '+slabs[0].length)
  assert.ok(worstOver(plan,slabs[0]) <= .3,'no part over a carriageway')
  assert.equal(shapes.length,8,'its collision slab is trimmed with it')
  // The collision slab is the drawn slab: no invisible ends over the
  // junction the trimming cleared.
  assert.ok(Math.abs(shapes[3]-slabs[0].length) < 1e-3)
})

test('a slab lying in a carriageway whole is not laid', () => {
  // The inside face of a divided carriageway, in the other carriageway.
  const plan = {streets:[street([-100,10,100,10],30),street([-100,-2,100,-2],30)],edges:[]}
  const {slabs,shapes} = laid(plan,[face(0,60)])
  assert.equal(slabs.length,0)
  assert.equal(shapes.length,0)
})

test('an ordinary right-angle corner keeps its whole slab', () => {
  const plan = {streets:[street([-100,10,100,10]),street([50,-60,50,60])],edges:[]}
  const {slabs} = laid(plan,[face()])
  assert.equal(slabs.length,1)
  assert.ok(Math.abs(slabs[0].length-80) < 1.01,String(slabs[0].length))
})

function covered(geometry,x,z) {
  const p = geometry.attributes.position.array, idx = geometry.index.array
  for (let k = 0; k < idx.length; k += 3) {
    const [a,b,c] = [idx[k]*3,idx[k+1]*3,idx[k+2]*3]
    const d = (p[b+2]-p[c+2])*(p[a]-p[c])+(p[c]-p[b])*(p[a+2]-p[c+2])
    if (!d) continue
    const l1 = ((p[b+2]-p[c+2])*(x-p[c])+(p[c]-p[b])*(z-p[c+2]))/d
    const l2 = ((p[c+2]-p[a+2])*(x-p[c])+(p[a]-p[c])*(z-p[c+2]))/d
    if (l1 >= -.01 && l2 >= -.01 && 1-l1-l2 >= -.01) return true
  }
  return false
}

test('a roof lid covers a self-crossing outline the triangulator cannot', () => {
  // A pentagram outline: earcut returns two triangles and leaves the
  // middle open — the hollow shell inside its parapet ring.
  const ring = []
  for (let k = 0; k < 5; k++) {
    const a = Math.PI/2+k*4*Math.PI/5
    ring.push(20+20*Math.cos(a),20+20*Math.sin(a))
  }
  const layer = new Layer()
  const drawn = lid(layer,[ring],30,{color:[.4,.4,.4],kind:'tar'})
  assert.ok(drawn,'a lid is drawn')
  const g = layer.geometry(true)
  assert.ok(covered(g,20,20),'the middle is covered')
  // A light-court hole that crosses the outline in the data.
  const layer2 = new Layer()
  lid(layer2,[[0,0,40,0,40,40,0,40],[30,10,30,30,50,30,50,10]],30,
    {color:[.4,.4,.4],kind:'tar'})
  const g2 = layer2.geometry(true)
  for (const [x,z] of [[10,20],[20,5],[20,35],[5,5]])
    assert.ok(covered(g2,x,z),'covered at '+x+','+z)
})

test('a roof lid covers an ordinary concave outline', () => {
  const ring = [0,0, 40,0, 40,16, 16,16, 16,40, 0,40]
  const layer = new Layer()
  lid(layer,[ring],30,{color:[.4,.4,.4],kind:'tar'})
  const g = layer.geometry(true)
  for (const [x,z] of [[30,8],[8,30],[8,8]]) assert.ok(covered(g,x,z))
  assert.ok(!covered(g,30,30),'the notch stays open')
})

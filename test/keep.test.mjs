import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {shed} from '../src/render/trickle.js'
import {release} from '../src/render/release.js'
import {watch} from '../src/world/bridge/visibility.js'
import {bufferOf} from '../src/render/pad.js'

// A strip of quads along x, 400 m long, indexed: a wide mesh whose
// triangles fall in many of watch()'s chunks.
function strip() {
  const quads = 400, position = new Float32Array(quads*4*3), index = new Uint32Array(quads*6)
  for (let q = 0; q < quads; q++) {
    const x = q-200
    position.set([x,0,-1, x+1,0,-1, x+1,0,1, x,0,1],q*12)
    index.set([4*q,4*q+1,4*q+2, 4*q,4*q+2,4*q+3],q*6)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(position,3))
  g.setIndex(new T.BufferAttribute(index,1))
  return new T.Mesh(g,new T.MeshBasicMaterial())
}

// The card's first upload of each buffer, as the renderer reports it.
const upload = mesh => {
  const g = mesh.geometry
  for (const a of [...Object.values(g.attributes),g.index]) a.onUploadCallback()
}

function camera(x,yaw) {
  const c = new T.PerspectiveCamera(50,1,.1,2000)
  c.position.set(x,2,0)
  c.rotation.set(0,yaw,0)
  c.updateMatrixWorld()
  return c
}

// Every buffer the renderer will upload again must still hold its array:
// three reads it (WebGLAttributes.update) and throws on null.
function assertUpdatable(mesh) {
  const g = mesh.geometry
  for (const [name,a] of [...Object.entries(g.attributes),['index',g.index]])
    if (a.version > 0) assert.ok(a.array,name+' was written again after its array was let go')
}

test('a view-culled mesh keeps its index through the phone tier\'s shed',() => {
  const scene = new T.Scene(), mesh = strip(), ticks = []
  scene.add(mesh)
  watch({tick:f => ticks.push(f)},mesh)
  // The phone tier: drawn-only arrays go once on the card.
  shed(scene)
  upload(mesh)
  // The camera turns: chunks leave the view and come back.
  for (const [x,yaw] of [[0,0],[0,Math.PI/2],[-150,-Math.PI/2],[150,Math.PI/2],[0,Math.PI]])
    for (const f of ticks) f(0,0,camera(x,yaw))
  assert.ok(mesh.geometry.index.version > 0,'the turn changed what is drawn')
  assertUpdatable(mesh)
})

test('a view-culled mesh lets its vertices go once on the card, and still chooses what is drawn',() => {
  for (const pads of [false,true]) {
    const scene = new T.Scene(), mesh = strip(), other = strip(), ticks = []
    scene.add(mesh,other)
    watch({tick:f => ticks.push(f)},mesh)
    const whole = mesh.geometry.index.array.slice(), held = mesh.geometry.attributes.position.array.byteLength
    assert.equal(shed(scene,{pads}),2*held+other.geometry.index.array.byteLength,
      'what it tells of counts the vertices, not the index that stays')
    assert.ok(mesh.geometry.boundingSphere,'bounds are found while the vertices can be read')
    // (A padded field is one buffer for all that share it.)
    const position = bufferOf(mesh.geometry.attributes.position)
    position.onUploadCallback()
    mesh.geometry.index.onUploadCallback()
    assert.ok(!position.array?.byteLength,'the vertices are let go')
    assert.deepEqual(mesh.geometry.index.array,whole,'the index is not')
    const drawn = []
    for (const [x,yaw] of [[0,0],[0,Math.PI/2],[-150,-Math.PI/2],[150,Math.PI/2],[0,Math.PI]]) {
      for (const f of ticks) f(0,0,camera(x,yaw))
      drawn.push(mesh.geometry.drawRange.count)
    }
    assert.ok(mesh.geometry.index.version > 0)
    assert.ok(new Set(drawn).size > 1 && drawn.every(n => n <= whole.length),'what is drawn follows the view')
    assertUpdatable(mesh)
  }
})

test('a view-culled mesh keeps its index through release',() => {
  const scene = new T.Scene(), mesh = strip(), ticks = []
  scene.add(mesh)
  watch({tick:f => ticks.push(f)},mesh)
  release({scene},scene)
  upload(mesh)
  for (const [x,yaw] of [[0,0],[0,Math.PI/2],[150,Math.PI/2]])
    for (const f of ticks) f(0,0,camera(x,yaw))
  assertUpdatable(mesh)
})

test('a dynamic ancestor keeps its subtree through shed and release', () => {
  const scene = new T.Scene()
  const animated = new T.Group()
  animated.userData.dynamic = true
  const mesh = strip()
  animated.add(mesh)
  scene.add(animated, strip())
  shed(scene)
  upload(mesh)
  assert.ok(mesh.geometry.attributes.position.array,
    'shed leaves a dynamic subtree alone')
  release({scene}, scene)
  upload(mesh)
  assert.ok(mesh.geometry.attributes.position.array,
    'release leaves a dynamic subtree alone')
})

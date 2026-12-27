import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {silhouettes,silhouetteChunks,chunkDrawn,mirror,MIRROR_REACH} from '../src/island/water/mirror.js'
import {WATER} from '../src/island/water/kit.js'

// Every triangle of a geometry, as a multiset of its corners' fields:
// chunking may reorder triangles and hold a shared vertex twice, but
// it must not lose, move or repaint one.
function triangles(geometries) {
  const held = new Map()
  for (const g of geometries) {
    const {position,face,dye} = g.attributes, index = g.index.array
    for (let i = 0; i < index.length; i += 3) {
      const key = [0,1,2].map(j => {
        const k = index[i+j]
        return [position.getX(k),position.getY(k),position.getZ(k),
          face.getX(k),face.getY(k),
          dye.getX(k),dye.getY(k),dye.getZ(k),dye.getW(k)].join(',')
      }).join(';')
      held.set(key,(held.get(key) ?? 0)+1)
    }
  }
  return held
}

test('the mirror chunks are the whole mirror, cut up and nothing else',() => {
  // A bridge's far form spanning several cells, so its triangles are
  // split between chunks and its shared vertices held by more than one.
  const bridge = new T.BoxGeometry(30,8,4000,3,2,40)
  bridge.translate(1200,-10,300)
  bridge.setAttribute('color',new T.BufferAttribute(
    Float32Array.from({length:bridge.attributes.position.count*3},(_,k) => (k*37%101)/100),3))
  const whole = silhouettes({extra:[bridge]})
  const chunks = silhouetteChunks({extra:[bridge]})
  assert.ok(chunks.length > 50,`${chunks.length} chunks`)
  assert.equal(chunks.reduce((n,c) => n+c.geometry.index.count,0),whole.index.count)
  assert.deepEqual(triangles(chunks.map(c => c.geometry)),triangles([whole]))
  // Without the bridges there is not even a duplicated vertex.
  const plain = silhouetteChunks()
  assert.equal(plain.reduce((n,c) => n+c.geometry.attributes.position.count,0),
    silhouettes().attributes.position.count)
})

test('a culled mirror chunk could not have left ink: every vertex is past the reach',() => {
  const chunks = silhouetteChunks()
  const whole = silhouettes().attributes.position.count
  // Down the island's centreline and along both waterfronts.
  const places = []
  for (let x = -5000; x <= 14000; x += 1000) places.push([x,0],[x,-1600],[x,1600])
  let kept = 0
  for (const [x,z] of places) {
    let here = 0
    for (const chunk of chunks) {
      const p = chunk.geometry.attributes.position
      if (chunkDrawn(chunk,x,z)) { here += p.count; continue }
      // Presence is zero past MIRROR_REACH in three dimensions, so a
      // vertex inside it on the ground must never sit in a culled chunk.
      for (let i = 0; i < p.count; i++)
        assert.ok(Math.hypot(p.getX(i)-x,p.getZ(i)-z) >= MIRROR_REACH,
          `vertex at ${p.getX(i)},${p.getZ(i)} culled from ${x},${z}`)
    }
    kept += here
    assert.ok(here < whole/3,`${here} of ${whole} vertices kept at ${x},${z}`)
  }
  // The saving, in numbers: of 65,950 vertices the whole mirror used
  // to send every frame, about a twelfth is within reach of a place.
  const average = kept/places.length
  assert.ok(average < whole/8,`${Math.round(average)} of ${whole} vertices kept on average`)
})

test('a mirror chunk\'s bounds cover its flipped vertices, for the frustum',() => {
  for (const chunk of silhouetteChunks()) {
    const g = chunk.geometry, p = g.attributes.position
    const {boundingBox:box,boundingSphere:sphere} = g
    assert.ok(box && sphere)
    for (let i = 0; i < p.count; i++) {
      // Where the shader puts the vertex: flipped about the water.
      const flipped = new T.Vector3(p.getX(i),2*WATER-p.getY(i),p.getZ(i))
      assert.ok(box.containsPoint(flipped),`flipped vertex outside its chunk's box`)
      assert.ok(sphere.containsPoint(flipped),`flipped vertex outside its chunk's sphere`)
      // And the ground centre and radius the distance cull asks about.
      assert.ok(Math.hypot(p.getX(i)-chunk.centre[0],p.getZ(i)-chunk.centre[1]) <= chunk.radius+1e-6)
    }
  }
})

test('the mirror draws only its near chunks, and not at all out of sight of the water',() => {
  let tick, renders = []
  const renderer = {
    setRenderTarget(){}, getRenderTarget:() => null,
    getClearAlpha:() => 1, getClearColor:c => c,
    setClearColor(){}, clear(){},
    render:(scene,camera) => renders.push({scene,camera})
  }
  const ctx = {renderer,low:false,u:{night:{value:0}},tick:fn => tick = fn}
  assert.ok(mirror(ctx))
  const camera = y => ({position:{x:0,y,z:0}})
  // Below the water the surface is back-facing; above the island its
  // reflection cannot be read. Neither frame spends the pass.
  tick(0,0,camera(WATER-10)); tick(0,0,camera(1000)); tick(0,0,null)
  assert.equal(renders.length,0)
  tick(0,0,camera(0))
  assert.equal(renders.length,1)
  const meshes = renders[0].scene.children
  const shown = meshes.filter(mesh => mesh.visible)
  assert.ok(shown.length > 0 && shown.length < meshes.length/4,
    `${shown.length} of ${meshes.length} chunks shown`)
  const sent = shown.reduce((n,mesh) => n+mesh.geometry.attributes.position.count,0)
  assert.ok(sent < silhouettes().attributes.position.count/4,`${sent} vertices sent`)
  // Moving along the island brings that place's chunks in instead.
  const before = meshes.map(mesh => mesh.visible)
  tick(0,0,{position:{x:8000,y:0,z:0}})
  assert.equal(renders.length,2)
  assert.ok(meshes.some(mesh => mesh.visible))
  assert.notDeepEqual(meshes.map(mesh => mesh.visible),before)
})

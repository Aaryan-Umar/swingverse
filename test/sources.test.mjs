import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {release} from '../src/render/release.js'

// A picture decoded through an image element, as the model's loader hands
// it over in some browsers.
const picture = (attached = false) => ({tagName:'IMG',width:2048,height:2048,isConnected:attached})

function worn(image) {
  const map = new T.Texture(image)
  map.needsUpdate = true
  const mesh = new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({uniforms:{scan:{value:map}}}))
  return {map,mesh}
}

test('a picture decoded through an image element is let go once it is on the card',() => {
  const image = picture(), {map,mesh} = worn(image)
  release({},mesh)
  assert.equal(map.image,image,'held until its upload')
  map.onUpdate()
  assert.notEqual(map.image,image)
  assert.deepEqual([map.image.width,map.image.height],[2048,2048],'its size stays readable')
  assert.equal(map.onUpdate,null)
})

test('a picture the page shows, or one painted again, keeps its element',() => {
  const shown = picture(true), a = worn(shown)
  release({},a.mesh)
  assert.equal(a.map.onUpdate,null,'an element in the page is never registered')
  assert.equal(a.map.image,shown)
  const image = picture(), b = worn(image)
  release({},b.mesh)
  b.map.needsUpdate = true
  b.map.onUpdate()
  assert.equal(b.map.image,image,'a newer version than the one registered is not let go')
})

test('two textures of one picture keep it until both have it',() => {
  const image = picture(), a = worn(image), b = worn(image), root = new T.Group()
  root.add(a.mesh,b.mesh)
  release({},root)
  a.map.onUpdate()
  assert.equal(a.map.image,image,'first upload alone does not let it go')
  b.map.onUpdate()
  assert.notEqual(a.map.image,image,'let go once both have uploaded')
  assert.notEqual(b.map.image,image)
})

test('every material slot registers, not just map',() => {
  const image = picture()
  const normal = new T.Texture(image)
  normal.needsUpdate = true
  const mesh = new T.Mesh(new T.BufferGeometry(),
    new T.MeshStandardMaterial({normalMap:normal}))
  release({},mesh)
  assert.ok(normal.onUpdate,'normalMap registered for release')
  normal.onUpdate()
  assert.notEqual(normal.image,image)
})

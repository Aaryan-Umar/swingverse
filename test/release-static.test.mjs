import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {release, releaseStatic, releaseTexture, releaseGeometry}
  from '../src/render/release.js'
import {keep} from '../src/render/keep.js'

// Simulate the renderer's upload callbacks.
const uploadGeometry = g => {
  for (const a of [...Object.values(g.attributes), g.index].filter(Boolean)) {
    const buffer = a.isInterleavedBufferAttribute ? a.data : a
    buffer.onUploadCallback?.call(buffer)
  }
}
const uploadTexture = t => t.onUpdate?.()

test('static root drops attribute, index and texture CPU copies on upload', () => {
  const bitmap = {width: 64, height: 32, closed: false,
    close() { this.closed = true; this.width = this.height = 0 }}
  const map = new T.Texture(bitmap)
  const normal = new T.Texture({tagName: 'IMG', width: 16, height: 16})
  const material = new T.MeshStandardMaterial({map, normalMap: normal})
  const geometry = new T.BoxGeometry(1, 1, 1)
  const mesh = new T.Mesh(geometry, material)
  const root = new T.Group()
  root.add(mesh)
  const bytes = releaseStatic(root)
  assert.ok(bytes > 64 * 32 * 4, 'registered bytes counted')
  // Nothing drops before upload, and bounds survive the drop.
  assert.ok(geometry.attributes.position.array)
  uploadGeometry(geometry)
  assert.equal(geometry.attributes.position.array, null)
  assert.equal(geometry.index.array, null)
  assert.equal(geometry.index.count, 36)
  assert.ok(geometry.boundingSphere.radius > 0)
  uploadTexture(map)
  assert.equal(bitmap.closed, true)
  uploadTexture(normal)
  assert.deepEqual(normal.image, {width: 16, height: 16})
  // Registering again is a no-op.
  assert.equal(releaseStatic(root), 0)
})

test('instanced geometry drops, instance matrices stay', () => {
  const geometry = new T.BoxGeometry(1, 1, 1)
  const mesh = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 4)
  const root = new T.Group()
  root.add(mesh)
  releaseStatic(root)
  uploadGeometry(geometry)
  assert.equal(geometry.attributes.position.array, null)
  assert.ok(mesh.instanceMatrix.array, 'trains rewrite instance matrices')
})

test('skinned, dynamic, rewritten and kept sources stay', () => {
  const root = new T.Group()
  const skinnedGeo = new T.BoxGeometry(1, 1, 1)
  const face = new T.CanvasTexture({width: 8, height: 8, getContext: () => ({})})
  const skinned = new T.SkinnedMesh(skinnedGeo,
    new T.MeshBasicMaterial({map: face}))
  const dynamicGeo = new T.BoxGeometry(1, 1, 1)
  const dynamic = new T.Mesh(dynamicGeo, new T.MeshBasicMaterial())
  dynamic.userData.dynamic = true
  const rewrittenGeo = new T.BoxGeometry(1, 1, 1)
  rewrittenGeo.attributes.position.setUsage(T.DynamicDrawUsage)
  const rewritten = new T.Mesh(rewrittenGeo, new T.MeshBasicMaterial())
  const keptGeo = new T.BoxGeometry(1, 1, 1)
  keep(keptGeo.attributes.position)
  const kept = new T.Mesh(keptGeo, new T.MeshBasicMaterial())
  // A buffer shared between a static and a dynamic mesh stays whole.
  const sharedGeo = new T.BoxGeometry(1, 1, 1)
  const sharedStatic = new T.Mesh(sharedGeo, new T.MeshBasicMaterial())
  const sharedDynamic = new T.Mesh(sharedGeo, new T.MeshBasicMaterial())
  sharedDynamic.userData.dynamic = true
  root.add(skinned, dynamic, rewritten, kept, sharedStatic, sharedDynamic)
  releaseStatic(root)
  for (const g of [skinnedGeo, dynamicGeo, keptGeo, sharedGeo]) {
    uploadGeometry(g)
    assert.ok(g.attributes.position.array, 'kept source')
  }
  uploadGeometry(rewrittenGeo)
  assert.ok(rewrittenGeo.attributes.position.array, 'dynamic usage kept')
  assert.equal(face.onUpdate, null, 'skinned face texture not registered')
})

test('a dynamic ancestor protects its whole subtree and shared sources', () => {
  // Interior residents/subway commuters are animated groups of ordinary
  // meshes; their shared accessory primitives are read on the CPU when
  // the next figure is built, so releasing them crashed makeFigure
  // with a null attribute array in fromBufferAttribute.
  const root = new T.Group()
  const sharedGeo = new T.BoxGeometry(1, 1, 1)
  const image = {tagName: 'IMG', width: 16, height: 16}
  const map = new T.Texture(image)
  const material = new T.MeshStandardMaterial({map})
  const animated = new T.Group()
  animated.userData.dynamic = true
  const resident = new T.Mesh(sharedGeo, material)
  const residentChild = new T.Group()
  residentChild.add(new T.Mesh(new T.SphereGeometry(.5, 8, 6), material))
  animated.add(resident, residentChild)
  const statik = new T.Mesh(sharedGeo, material)
  root.add(animated, statik)
  releaseStatic(root)
  uploadGeometry(sharedGeo)
  uploadGeometry(residentChild.children[0].geometry)
  assert.ok(sharedGeo.attributes.position.array,
    'geometry shared with a dynamic subtree stays')
  assert.ok(residentChild.children[0].geometry.attributes.position.array,
    'nested dynamic geometry stays')
  assert.equal(map.onUpdate, null, 'dynamic texture not registered')
  assert.equal(map.image, image)
})

test('a shared image drops only after every sharing texture uploads', () => {
  const image = {tagName: 'IMG', width: 32, height: 32}
  const a = new T.Texture(image)
  a.needsUpdate = true
  const b = a.clone()
  b.needsUpdate = true
  const root = new T.Group()
  root.add(new T.Mesh(new T.BoxGeometry(1, 1, 1),
    new T.MeshStandardMaterial({map: a})))
  root.add(new T.Mesh(new T.BoxGeometry(1, 1, 1),
    new T.MeshStandardMaterial({map: b})))
  releaseStatic(root)
  uploadTexture(a)
  assert.equal(a.image, image, 'clone has not uploaded yet')
  uploadTexture(b)
  assert.deepEqual(a.image, {width: 32, height: 32})
  assert.deepEqual(b.image, {width: 32, height: 32})
})

test('releaseTexture and releaseGeometry cover pooled sources', () => {
  const data = new T.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64)
  data.needsUpdate = true
  assert.equal(releaseTexture(data), 64 * 64 * 4)
  uploadTexture(data)
  assert.equal(data.image.data, null)
  assert.equal(releaseTexture(data), 0, 'idempotent')

  const geometry = new T.BoxGeometry(1, 1, 1)
  assert.ok(releaseGeometry(geometry) > 0)
  uploadGeometry(geometry)
  assert.equal(geometry.attributes.normal.array, null)
  assert.equal(releaseGeometry(geometry), 0)
})

test('city static batches drop their index too, kept indexes stay', () => {
  const batch = () => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(
      new Float32Array([0,0,0, 1,0,0, 0,1,0]), 3))
    g.setAttribute('normal', new T.BufferAttribute(
      new Int16Array([0,0,32767, 0,0,32767, 0,0,32767]), 3, true))
    g.setAttribute('color', new T.BufferAttribute(
      new Uint8Array(9).fill(200), 3, true))
    g.setAttribute('surface', new T.BufferAttribute(
      new Uint8Array(6), 2, true))
    g.setIndex(new T.BufferAttribute(new Uint16Array([0,1,2]), 1))
    return new T.Mesh(g, new T.MeshBasicMaterial())
  }
  const root = new T.Group()
  const plain = batch(), keptMesh = batch()
  keep(keptMesh.geometry.index)
  root.add(plain, keptMesh)
  const released = release({scene: root}, root, {textures: false})
  assert.equal(released.length, 2)
  uploadGeometry(plain.geometry)
  assert.equal(plain.geometry.attributes.position.array, null)
  assert.equal(plain.geometry.index.array, null)
  assert.equal(plain.geometry.index.count, 3)
  uploadGeometry(keptMesh.geometry)
  assert.ok(keptMesh.geometry.index.array, 'view-rewritten index kept')
})

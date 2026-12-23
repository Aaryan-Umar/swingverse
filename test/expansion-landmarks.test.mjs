import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SUNSET_LANDMARKS, MANHATTAN_LANDMARKS, landmarkPlacements,
  detailVisible, buildLandmarks, createLandmarks, STREET_Y,
} from '../src/expansion/landmarks.js'

test('landmarks: Sunset gets the NYC skyline, Manhattan is not doubled', () => {
  const ids = SUNSET_LANDMARKS.map(p => p.id)
  for (const id of ['liberty', 'one-wtc', 'nypl', 'flatiron',
    'grand-central', 'empire-state', 'chrysler', 'brownstones'])
    assert.ok(ids.includes(id), id)
  // Manhattan already models all of these in src/island/landmarks and
  // src/island/water/liberty.js; the expansion must not duplicate them.
  assert.deepEqual(MANHATTAN_LANDMARKS, [])
  assert.equal(landmarkPlacements('manhattan').length, 0)
  assert.equal(landmarkPlacements('sunset').length, SUNSET_LANDMARKS.length)
})

test('landmarks: placements sit across the river, clear of the bridge', () => {
  for (const p of SUNSET_LANDMARKS) {
    if (p.id === 'liberty') {
      // In the harbour channel, z in (-662, -135).
      assert.ok(p.z < -200 && p.z > -620, `liberty z ${p.z}`)
    } else {
      // On the far shore backdrop, past the river's far bank.
      assert.ok(p.z < -700, `${p.id} z ${p.z}`)
    }
    // The Brooklyn Bridge crosses on x+z=-252 and lands on the far
    // shore; keep its corridor clear where the bridge actually runs.
    if (p.z > -900)
      assert.ok(Math.abs(p.x + p.z + 252) > 120, `${p.id} on bridge line`)
    assert.ok(p.h > 0 && p.detail >= 500, p.id)
  }
  // Heights keep the real skyline order: WTC > Empire > Chrysler.
  const h = id => SUNSET_LANDMARKS.find(p => p.id === id).h
  assert.ok(h('one-wtc') > h('empire-state'))
  assert.ok(h('empire-state') > h('chrysler'))
  assert.ok(h('chrysler') > h('flatiron'))
})

test('landmarks: merged geometry stays inside the perf budget', () => {
  const built = buildLandmarks('sunset')
  assert.ok(built.tris > 4000, `tris ${built.tris}`)
  assert.ok(built.tris < 30000, `tris ${built.tris}`)
  // Main silhouettes always draw; detail is distance-gated. From the
  // summit every detail group is out of range, so the steady-state cost
  // is the main meshes only.
  let mainDraws = 0
  for (const item of built.items) {
    mainDraws += item.holder.children[0].children.length
    assert.ok(item.drawCalls <= 9, `${item.place.id} draws ${item.drawCalls}`)
    assert.ok(item.tris < 6000, `${item.place.id} tris ${item.tris}`)
    // Proper bounding spheres for frustum culling on every mesh.
    item.holder.traverse(o => {
      if (!o.isMesh) return
      assert.equal(o.frustumCulled, true)
      assert.ok(o.geometry.boundingSphere?.radius > 0, o.name)
    })
  }
  assert.ok(mainDraws <= 28, `main draws ${mainDraws}`)
  assert.ok(built.drawCalls <= 64, `total draws ${built.drawCalls}`)
  const empty = buildLandmarks('manhattan')
  assert.equal(empty.tris, 0)
  assert.equal(empty.drawCalls, 0)
})

test('landmarks: colliders cover the major masses at street datum', () => {
  const built = buildLandmarks('sunset')
  assert.ok(built.colliders.length >= 30)
  for (const c of built.colliders) {
    assert.ok(c.w > 0 && c.h > 0 && c.d > 0)
    assert.ok(c.y - c.h / 2 >= STREET_Y - 5, 'nothing buried deep')
  }
  // The Empire State shaft collider reaches near its deck.
  const empire = built.items.find(i => i.place.id === 'empire-state')
  const top = Math.max(...empire.colliders.map(c => c.y + c.h / 2))
  assert.ok(top - STREET_Y > 400, `empire collider top ${top}`)
  // Roofs the player can land on are marked.
  assert.ok(built.colliders.some(c => c.roof))
})

test('landmarks: detail LOD hysteresis', () => {
  assert.equal(detailVisible(400, 650, false), true)
  assert.equal(detailVisible(700, 650, false), false)
  assert.equal(detailVisible(700, 650, true), true)   // inside 1.15x band
  assert.equal(detailVisible(800, 650, true), false)
})

test('landmarks: createLandmarks wires scene, movers and step', () => {
  const added = []
  const ctx = {scene:{add:g => added.push(g)}, movers:() => [{id:1}]}
  const api = createLandmarks(ctx, {})
  assert.equal(api.city, 'sunset')
  assert.equal(added.length, 1)
  assert.ok(api.stats.tris > 0 && api.stats.colliders >= 30)
  // Movers keep the previous channel and add only nearby landmark shapes.
  const far = ctx.movers(0, {x:94, y:460, z:294})
  assert.equal(far[0].id, 1)
  assert.ok(far.length < api.shapes.length, 'summit sees few colliders')
  const near = ctx.movers(0, {x:575, y:100, z:-1200})
  assert.ok(near.some(s => s.tag === 'building' && s.grip))
  // Step toggles detail by distance and drives night emissive.
  const empire = api.items.find(i => i.place.id === 'empire-state')
  api.step(0, {x:94, y:460, z:294}, 0)
  assert.equal(empire.detailGroup.visible, false)
  api.step(0, {x:575, y:100, z:-900}, 1)
  assert.equal(empire.detailGroup.visible, true)
  // Manhattan ctx: inert, no movers wrapping needed.
  const mctx = {scene:{add:() => {}}, island:{}}
  const mapi = createLandmarks(mctx, {})
  assert.equal(mapi.city, 'manhattan')
  assert.equal(mapi.stats.tris, 0)
  assert.equal(mapi.shapes.length, 0)
  mapi.step(0, {x:0, y:0, z:0}, 1) // must not throw
})

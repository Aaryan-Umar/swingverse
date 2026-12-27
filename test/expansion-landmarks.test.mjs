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
  // No placements, no materials: the PBR sets are not fetched.
  assert.equal(empty.materials, null)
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

test('landmarks: backdrop blocks under Sunset landmarks stay clear', async () => {
  // The south backdrop grid (world/manhattan/island.js) must not
  // build masses on a landmark's block: a shop row across the
  // street door made Grand Central and NYPL unwalkable (QA probe).
  const {landmarkSlots} = await import('../src/world/manhattan/island.js')
  for (const p of SUNSET_LANDMARKS) {
    const k = Math.floor((p.x + 920) / 118)
    const n = Math.floor((-703 - p.z) / 96)
    if (k < 0 || k > 15 || n < 0 || n > 5) continue // off the grid
    assert.ok(landmarkSlots.has(16 * n + k),
      `${p.id} block ${k},${n} reserved`)
  }
})

test('landmarks: reserved plazas dressed, doors and footprints clear', async () => {
  const {PLAZA_SPECS, plazaPlacements} =
    await import('../src/expansion/landmarks.js')
  const {LANDMARK_INTERIORS} = await import('../src/expansion/interiors.js')
  const placements = plazaPlacements()
  assert.ok(placements.length >= 60, 'plazas dressed: '+placements.length)
  const kinds = new Set(placements.map(p => p.kind))
  // Sourced props only (Polyfork/Sketchfab LOD), no hand-built boxes.
  for (const k of kinds)
    assert.ok(['cart','newsstand','lodTrash','lodHydrant',
      'lodDumpster','scaffold'].includes(k), k)
  for (const id of ['grand-central','nypl','empire-state','flatiron',
      'brownstones','brownstones-e','one-wtc'])
    assert.ok(placements.some(p => p.plaza === id), id+' dressed')
  for (const spec of PLAZA_SPECS) {
    const mine = placements.filter(p => p.plaza === spec.id)
    assert.ok(mine.length >= 6, spec.id+' cluster count')
    for (const p of mine) {
      // South of the footprint front, clear of the door axis, so
      // the walk-in the reservation exists for stays walkable.
      assert.ok(p.z - p.size[2]/2 > spec.frontZ + 1,
        `${spec.id} ${p.kind} inside footprint z=${p.z}`)
      assert.ok(Math.abs(p.x - spec.doorX) > 7,
        `${spec.id} ${p.kind} on door axis x=${p.x}`)
      assert.ok(Math.abs(p.x - spec.doorX) < spec.halfW + 6,
        `${spec.id} ${p.kind} off its plaza`)
    }
    // Specs mirror the interiors' Sunset door/footprint data.
    const interior = LANDMARK_INTERIORS.find(l => l.id === spec.id)
    if (interior) {
      assert.equal(spec.doorX, interior.sunset.door[0], spec.id+' doorX')
      assert.equal(spec.doorZ, interior.sunset.door[1], spec.id+' doorZ')
      const fp = interior.sunset.footprint
      if (fp.maxZ !== undefined)
        assert.ok(spec.frontZ >= fp.maxZ - 1, spec.id+' frontZ')
    }
  }
  // createLandmarks: colliders from the start, meshes fill in from
  // the lazy sourced chunk, visibility distance-gated.
  const ctx = {scene:{add:() => {}}, movers:() => []}
  const api = createLandmarks(ctx, {})
  assert.equal(api.stats.plazaProps, placements.length)
  const plazaShapes = api.shapes.filter(s => s.tag === 'nyc-prop')
  assert.equal(plazaShapes.length, placements.length)
  assert.ok(plazaShapes.every(s => s.roof && s.player))
  api.step(0, {x:175, y:-19, z:-700}, .45)
  const gc = api.plaza.group.children.find(g => g.name === 'plaza:grand-central')
  assert.equal(gc.visible, true, 'plaza drawn when near')
  api.step(0, {x:94, y:460, z:294}, .45)
  assert.equal(gc.visible, false, 'plaza culled from the summit')
  for (let i = 0; i < 50 && api.plaza.placed < placements.length; i++)
    await new Promise(r => setTimeout(r, 20))
  assert.equal(api.plaza.placed, placements.length,
    'sourced plaza props placed')
  // Manhattan: no expansion plazas (native squares dress themselves).
  const mapi = createLandmarks({scene:{add:() => {}}, island:{}}, {})
  assert.equal(mapi.stats.plazaProps, 0)
  assert.equal(mapi.plaza.placements.length, 0)
})

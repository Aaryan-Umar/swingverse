import test from 'node:test'
import assert from 'node:assert/strict'
import {LANDMARK_INTERIORS, INTERIOR_TYPES, INTERIOR_LOD, CELL_Y,
  SLICE_PLACEMENTS, guideState, STREET_Y} from '../src/expansion/interiors.js'
import {entryPrompt, ENTRY_TOAST} from '../src/hud.js'
import {SUNSET_LANDMARKS} from '../src/expansion/landmarks.js'

test('exactly five key landmark interiors, no generic buildings', () => {
  assert.equal(LANDMARK_INTERIORS.length, 5)
  assert.deepEqual(LANDMARK_INTERIORS.map(l => l.id),
    ['grand-central', 'nypl', 'empire-state', 'chrysler', 'flatiron'])
  assert.deepEqual(INTERIOR_TYPES, ['Grand Central Terminal',
    'New York Public Library', 'Empire State Building',
    'Chrysler Building', 'Flatiron Building'])
  for (const generic of ['Apartment', 'Office', 'Cafe', 'Penthouse', 'Gym',
    'Bakery', 'Clinic', 'Arcade', 'Hotel'])
    assert.ok(!INTERIOR_TYPES.includes(generic), generic)
  const byId = Object.fromEntries(LANDMARK_INTERIORS.map(l => [l.id, l]))
  assert.match(byId['grand-central'].room, /Concourse/)
  assert.match(byId.nypl.room, /Rose Main Reading Room/)
  assert.ok(byId['grand-central'].W >= 80 && byId['grand-central'].H >= 28)
  assert.ok(byId.nypl.W >= 85)
  assert.ok(INTERIOR_LOD.marker < INTERIOR_LOD.porch)
})

test('street doors sit on the sidewalk in front of each facade, both cities', () => {
  for (const l of LANDMARK_INTERIORS) {
    for (const city of ['sunset', 'manhattan']) {
      const site = l[city]
      assert.ok(site, `${l.id} ${city}`)
      const dx = site.door[0] - site.centre[0], dz = site.door[1] - site.centre[1]
      assert.ok(dx * site.dir[0] + dz * site.dir[1] > 8, `${l.id} ${city} door offset`)
      assert.equal(Math.hypot(...site.dir), 1)
    }
    const placed = SUNSET_LANDMARKS.find(s => s.id === l.id)
    assert.ok(placed?.explorable, `${l.id} marked explorable in skyline`)
    assert.deepEqual(l.sunset.centre, [placed.x, placed.z])
  }
  assert.deepEqual(SUNSET_LANDMARKS.filter(s => s.explorable).map(s => s.id).sort(),
    LANDMARK_INTERIORS.map(l => l.id).sort())
})

test('interior cells sit beneath the landmark, below the subway', () => {
  assert.equal(STREET_Y, -19.2)
  // Subway ceiling/track are y=-25.65/-31.55; even the tallest vault
  // (Grand Central, 30 m) stays underneath them.
  assert.ok(CELL_Y + 30 < -32, `vault top ${CELL_Y + 30}`)
})

const fakeBuilding = () => ({
  name: 'Grand Central Terminal', room: 'Main Concourse',
  cell: {cx: 175, cz: -750, floorY: CELL_Y, W: 84, D: 40, H: 30},
  entry: {streetDoor: {x: 175, y: STREET_Y, z: -731}},
  exit: {x: 175, y: CELL_Y, z: -731},
})
test('guide state picks the prompt for where the player stands', () => {
  const b = [fakeBuilding()]
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -725}).kind, 'streetDoor')
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -690}).kind, 'near')
  assert.equal(guideState(b, {x: 175, y: CELL_Y, z: -750}).kind, 'inside')
  assert.equal(guideState(b, {x: 175, y: CELL_Y, z: -733}).kind, 'exit')
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -750}).kind, 'near') // over the cell, not inside it
  assert.equal(guideState(b, {x: 175, y: 0, z: -725}), null)
  assert.equal(guideState(b, {x: 900, y: STREET_Y, z: 900}), null)
})

test('prompt wording tells the player how to get in and out', () => {
  assert.match(entryPrompt({kind: 'streetDoor', name: 'Grand Central Terminal',
    room: 'Main Concourse'}), /walk through the glowing street door/)
  assert.match(entryPrompt({kind: 'inside', name: 'New York Public Library',
    room: 'Rose Main Reading Room'}), /leave through the glowing doorway/)
  assert.match(entryPrompt({kind: 'exit', name: 'Chrysler Building'}), /sidewalk/)
  assert.match(entryPrompt({kind: 'near', name: 'Flatiron Building'}), /explorable/)
  assert.equal(entryPrompt(null), null)
  assert.match(ENTRY_TOAST, /Grand Central/)
  assert.match(ENTRY_TOAST, /glowing street door/)
})

test('sourced slices fit their rooms and the lazy chunk stays in budget', async () => {
  const {INTERIOR_ASSET_STATS, PALAU_POINTS} =
    await import('../src/expansion/interior-assets.js')
  assert.ok(INTERIOR_ASSET_STATS.tris <= 30000,
    `slices ${INTERIOR_ASSET_STATS.tris} tris`)
  assert.ok(INTERIOR_ASSET_STATS.bytes < 1_200_000,
    `chunk ${INTERIOR_ASSET_STATS.bytes} bytes`)
  for (const kind of ['londonShell', 'londonFurniture', 'londonPillar',
      'afterHours', 'libraryBay', 'libraryEnd', 'libraryArch',
      'vintageLounge', 'metroBin', 'metroTile', 'metroSign',
      'metroColumn'])
    assert.ok(INTERIOR_ASSET_STATS.slices[kind] > 0, `${kind} shipped`)
  assert.ok(PALAU_POINTS.count > 10000 && PALAU_POINTS.count <= 15000,
    `palau ${PALAU_POINTS.count} points`)
  // Every room gets slices, and every placement's rotated footprint
  // stays inside its cell (the hand-built shell is never pierced).
  for (const l of LANDMARK_INTERIORS) {
    const list = SLICE_PLACEMENTS[l.id]
    assert.ok(list?.length, `${l.id} has slice placements`)
    for (const p of list) {
      if (p.slice !== 'palau')
        assert.ok(INTERIOR_ASSET_STATS.slices[p.slice] > 0,
          `${l.id} ${p.slice} exists in chunk`)
      const w = p.dim[0] * p.s, d = p.dim[2] * p.s
      const c = Math.abs(Math.cos(p.ry)), sn = Math.abs(Math.sin(p.ry))
      const hw = (w * c + d * sn) / 2, hd = (w * sn + d * c) / 2
      assert.ok(Math.abs(p.x) + hw <= l.W / 2 + .01,
        `${l.id} ${p.slice} x ${p.x}±${hw.toFixed(1)} within ${l.W / 2}`)
      assert.ok(Math.abs(p.z) + hd <= l.D / 2 + .01,
        `${l.id} ${p.slice} z ${p.z}±${hd.toFixed(1)} within ${l.D / 2}`)
      assert.ok(p.dim[1] * (p.sy ?? p.s) < l.H,
        `${l.id} ${p.slice} height under ceiling`)
    }
  }
})

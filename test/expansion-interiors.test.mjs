import test from 'node:test'
import assert from 'node:assert/strict'
import {LANDMARK_INTERIORS, INTERIOR_TYPES, INTERIOR_LOD,
  SLICE_PLACEMENTS, guideState, roomWorld, STREET_Y,
  INTERIOR_WARM_MARGIN, interiorWarmDue, INTERIOR_LOD_HYSTERESIS,
  interiorLodVisible} from '../src/expansion/interiors.js'
import {entryPrompt, ENTRY_TOAST, TOAST_KEY} from '../src/hud.js'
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
  assert.ok(INTERIOR_LOD.porch < INTERIOR_LOD.room)
})

const inFootprint = (f, x, z) => {
  if (!f.polygon)
    return x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ
  let inside = false
  const poly = f.polygon
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi)
      inside = !inside
  }
  return inside
}

test('rooms sit at ground floor inside the footprint, doors on the sidewalk', () => {
  for (const l of LANDMARK_INTERIORS) {
    for (const city of ['sunset', 'manhattan']) {
      const site = l[city]
      assert.ok(site, `${l.id} ${city}`)
      assert.ok(Math.abs(Math.hypot(...site.dir) - 1) < .01, `${l.id} dir unit`)
      // Ground floor: street datum, library terrace excepted. No
      // underground cell, no teleport threshold.
      const doorY = site.doorY ?? STREET_Y
      assert.ok(doorY >= STREET_Y && doorY <= STREET_Y + 1.8,
        `${l.id} ${city} floor ${doorY}`)
      // Door point is outside the room's front wall, on the dir axis.
      const yaw = Math.atan2(site.dir[0], site.dir[1])
      const cell = {cx: site.room[0], cz: site.room[1], yaw}
      const dx = site.door[0] - site.room[0], dz = site.door[1] - site.room[1]
      const along = dx * site.dir[0] + dz * site.dir[1]
      assert.ok(along > l.D / 2, `${l.id} ${city} door outside front wall`)
      assert.ok(Math.abs(dx * site.dir[1] - dz * site.dir[0]) < 1.5,
        `${l.id} ${city} door on axis`)
      // Every room corner (walls included, tapered front) stays
      // inside the building footprint in both cities.
      const fw = l.W * (l.taper ?? 1)
      for (const [u, v] of [[-fw / 2 - .6, l.D / 2 + .6], [fw / 2 + .6, l.D / 2 + .6],
          [-l.W / 2 - .6, -l.D / 2 - .6], [l.W / 2 + .6, -l.D / 2 - .6]]) {
        const at = roomWorld(cell, u, v)
        assert.ok(inFootprint(site.footprint, at.x, at.z),
          `${l.id} ${city} corner ${at.x.toFixed(1)},${at.z.toFixed(1)} in footprint`)
      }
    }
    const placed = SUNSET_LANDMARKS.find(s => s.id === l.id)
    assert.ok(placed?.explorable, `${l.id} marked explorable in skyline`)
    assert.deepEqual(l.sunset.centre, [placed.x, placed.z])
  }
  assert.deepEqual(SUNSET_LANDMARKS.filter(s => s.explorable).map(s => s.id).sort(),
    LANDMARK_INTERIORS.map(l => l.id).sort())
})

const fakeBuilding = () => ({
  name: 'Grand Central Terminal', room: 'Main Concourse',
  cell: {cx: 175, cz: -749.6, floorY: STREET_Y, W: 84, D: 32, H: 30, yaw: 0},
  entry: {streetDoor: {x: 175, y: STREET_Y, z: -731}},
  exit: {x: 175, y: STREET_Y, z: -734.6},
})
test('guide state picks the prompt for where the player stands', () => {
  const b = [fakeBuilding()]
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -725}).kind, 'streetDoor')
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -690}).kind, 'near')
  // Inside is the real ground floor now, same y as the sidewalk.
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -749.6}).kind, 'inside')
  assert.equal(guideState(b, {x: 175, y: STREET_Y, z: -736}).kind, 'exit')
  assert.equal(guideState(b, {x: 175, y: STREET_Y + 45, z: -749.6}), null) // over the roof
  assert.equal(guideState(b, {x: 900, y: STREET_Y, z: 900}), null)
})

test('Flatiron gallery counts as inside, exit at the prow door', () => {
  // Sunset Flatiron: room centre (-170,-852), W22 D34, prow street
  // door (-170,-814), so the glazed gallery runs 21 m from the
  // lobby doorway (z=-835) to the street door. Walking it used to
  // prompt "Enter … walk through the glowing street door", then
  // "follow the glowing street door" back out, then at the lobby
  // doorway "leave … for the sidewalk" — all after entering.
  const b = [{name: 'Flatiron Building', room: 'Lobby', galleryLen: 21,
    cell: {cx: -170, cz: -852, floorY: STREET_Y, W: 22, D: 34, H: 13, yaw: 0},
    entry: {streetDoor: {x: -170, y: STREET_Y, z: -814}},
    exit: {x: -170, y: STREET_Y, z: -836},
    leave: {x: -170, y: STREET_Y, z: -812}}]
  const at = (x, z, y = STREET_Y) => guideState(b, {x, y, z})
  assert.equal(at(-170, -810).kind, 'streetDoor') // sidewalk, not yet in
  assert.equal(at(-170, -816).kind, 'exit') // just inside the prow door
  assert.equal(at(-170, -824).kind, 'inside') // mid-gallery
  assert.equal(at(-170, -830).kind, 'inside')
  assert.equal(at(-170, -836).kind, 'inside') // lobby doorway, not leaving
  assert.equal(at(-170, -852).kind, 'inside') // lobby centre
  assert.equal(at(-170, -824).exitDir, 'south')
  assert.match(entryPrompt(at(-170, -824)), /leave through the glowing doorway/)
  // Beside the gallery glass or above its roof is not inside.
  assert.notEqual(at(-164, -824)?.kind, 'inside')
  assert.notEqual(at(-170, -824, STREET_Y + 9)?.kind, 'inside')
})

test('prompt wording tells the player how to get in and out', () => {
  assert.match(entryPrompt({kind: 'streetDoor', name: 'Grand Central Terminal',
    room: 'Main Concourse'}), /walk through the glowing street door/)
  assert.match(entryPrompt({kind: 'inside', name: 'New York Public Library',
    room: 'Rose Main Reading Room'}), /leave through the glowing doorway/)
  // The exit direction is the doorway's own compass end, never a
  // hard-coded south; without one the wording is direction-neutral.
  assert.match(entryPrompt({kind: 'inside', name: 'Grand Central Terminal',
    exitDir: 'west'}), /doorway at the west end/)
  assert.match(entryPrompt({kind: 'inside', name: 'Empire State Building',
    exitDir: 'east'}), /doorway at the east end/)
  assert.doesNotMatch(entryPrompt({kind: 'inside', name: 'Chrysler Building'}),
    /south/)
  assert.match(entryPrompt({kind: 'exit', name: 'Chrysler Building'}), /sidewalk/)
  assert.match(entryPrompt({kind: 'near', name: 'Flatiron Building'}), /explorable/)
  assert.equal(entryPrompt(null), null)
  assert.match(ENTRY_TOAST, /Grand Central/)
  assert.match(ENTRY_TOAST, /glowing street door/)
  // The once-ever toast persists: its storage key is defined
  // (it was referenced but missing, so it re-showed every session).
  assert.equal(typeof TOAST_KEY, 'string')
  assert.ok(TOAST_KEY.length > 0)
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
  // stays inside its room (the shell is never pierced).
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

test('interior PBR sets wait until a door is within range', async () => {
  const {interiorPbrDue, INTERIOR_PBR_RANGE} =
    await import('../src/expansion/interiors.js')
  // Sunset spawn is over a kilometre from the nearest door; rooms
  // draw inside 260 m, so the trigger must sit between the two.
  assert.ok(INTERIOR_PBR_RANGE > INTERIOR_LOD.room)
  assert.equal(interiorPbrDue(1100), false)
  assert.equal(interiorPbrDue(INTERIOR_PBR_RANGE), false)
  assert.equal(interiorPbrDue(INTERIOR_PBR_RANGE-1), true)
  assert.equal(interiorPbrDue(0), true)
})

test('a room warms before it can draw, not at spawn distance', () => {
  // Warming is due strictly outside the room LOD (the group is still
  // culled, so the work hides in idle slices), with swing warning to
  // spare, and scales with the quality detail like the LOD itself.
  assert.ok(INTERIOR_WARM_MARGIN >= 100)
  assert.equal(interiorWarmDue(INTERIOR_LOD.room + INTERIOR_WARM_MARGIN - 1), true)
  assert.equal(interiorWarmDue(INTERIOR_LOD.room + INTERIOR_WARM_MARGIN), false)
  assert.equal(interiorWarmDue(1500), false)
  assert.equal(interiorWarmDue(INTERIOR_LOD.room * .5 + INTERIOR_WARM_MARGIN - 1, .5), true)
  assert.equal(interiorWarmDue(INTERIOR_LOD.room * .5 + INTERIOR_WARM_MARGIN, .5), false)
})

test('interior LOD hysteresis: no flicker on the boundary, same first sight', () => {
  // Approaching shows at exactly the old ranges (warming/first-sight
  // budgets unchanged); leaving holds through the 6% band, then culls.
  for (const range of [INTERIOR_LOD.room, INTERIOR_LOD.porch,
      INTERIOR_LOD.marker]) {
    assert.equal(interiorLodVisible(range - .01, range, false), true)
    assert.equal(interiorLodVisible(range, range, false), false)
    assert.equal(interiorLodVisible(range, range, true), true)
    const edge = range * (1 + INTERIOR_LOD_HYSTERESIS)
    assert.equal(interiorLodVisible(edge - .01, range, true), true)
    assert.equal(interiorLodVisible(edge, range, true), false)
    // Swinging/hovering +-3 m about the boundary for 10 s at 60 fps
    // toggled a bare threshold 9 times; latched, it never toggles
    // once shown, and never shows early while still outside.
    for (const start of [true, false]) {
      let on = start, toggles = 0
      for (let i = 0; i < 600; i++) {
        const d = range + 3 * Math.sin(i / 60 * Math.PI)
        const v = interiorLodVisible(d, range, on)
        if (v !== on) { toggles++; on = v }
      }
      // From outside it shows on the first inward crossing, then holds.
      assert.equal(toggles, start ? 0 : 1, `${range} m from ${start}`)
      assert.equal(on, true)
    }
  }
  // The band scales with the quality-scaled range it is handed.
  assert.equal(interiorLodVisible(135, INTERIOR_LOD.room * .5, true), true)
  assert.equal(interiorLodVisible(135, INTERIOR_LOD.room * .5, false), false)
})

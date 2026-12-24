import test from 'node:test'
import assert from 'node:assert/strict'

// Collider-level entry audit for the five landmark interiors:
// instantiate them in both cities (document stubbed for canvas
// labels/textures), grid-BFS the walkable routes inside each cell
// over the real collider list, and drive the enter/exit threshold
// logic through step(). A player is a point with .3 m clearance; a
// cell is blocked when a collider overlaps the body column
// [feet+.55, feet+1.75] (step-over height .55).
const ctx2d = new Proxy({}, {
  get: (t, k) => k in t ? t[k] : () => ctx2d,
  set: (t, k, v) => { t[k] = v; return true }
})
globalThis.document = {
  createElement: () => ({width: 0, height: 0, getContext: () => ctx2d,
    style: {}, setAttribute() {}, textContent: ''}),
  createElementNS: () => ({style: {}, addEventListener() {}, set src(v) {}}),
  body: {append() {}, appendChild() {}},
  querySelector: () => null
}
const {createInteriors, guideState, CELL_Y, STREET_Y} =
  await import('../src/expansion/interiors.js')

async function build(city) {
  const respawns = []
  const ctx = {island: city === 'manhattan', low: true,
    quality: {detail: 1}, scene: {add() {}, remove() {}}}
  const motor = {velocity: {length: () => 0}, yaw: 0}
  const api = await createInteriors(ctx,
    {motor, respawn: (at, yaw) => respawns.push({at, yaw})})
  return {...api, respawns}
}
const sunset = await build('sunset')
const manhattan = await build('manhattan')

function blocked(colliders, x, z, feetY) {
  for (const c of colliders)
    if (Math.abs(x - c.x) < c.w / 2 + .3 && Math.abs(z - c.z) < c.d / 2 + .3 &&
        c.y + c.h / 2 > feetY + .55 && c.y - c.h / 2 < feetY + 1.75) return true
  return false
}
function reachable(colliders, from, to, feetY, bounds) {
  const step = .5, seen = new Set()
  const gx = x => Math.round((x - bounds[0]) / step)
  const gz = z => Math.round((z - bounds[2]) / step)
  const q = [[gx(from[0]), gz(from[1])]]
  seen.add(q[0].join(','))
  while (q.length) {
    const [ix, iz] = q.pop()
    const x = bounds[0] + ix * step, z = bounds[2] + iz * step
    if (Math.hypot(x - to[0], z - to[1]) < .9) return true
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, nz = iz + dz
      const wx = bounds[0] + nx * step, wz = bounds[2] + nz * step
      if (wx < bounds[0] || wx > bounds[1] || wz < bounds[2] || wz > bounds[3])
        continue
      const k = nx + ',' + nz
      if (seen.has(k)) continue
      seen.add(k)
      if (!blocked(colliders, wx, wz, feetY)) q.push([nx, nz])
    }
  }
  return false
}

for (const [city, api] of [['sunset', sunset], ['manhattan', manhattan]]) {
  test(`${city}: five landmarks placed, doors at the street datum`, () => {
    assert.equal(api.buildings.length, 5)
    for (const b of api.buildings) {
      // Map marker spot is the street door itself, at the datum
      // (library terrace excepted), never floating at y=0.
      assert.equal(b.street.x, b.entry.streetDoor.x)
      assert.equal(b.street.z, b.entry.streetDoor.z)
      assert.ok(b.street.y >= STREET_Y && b.street.y < STREET_Y + 2,
        `${b.name} door y ${b.street.y}`)
      assert.equal(b.floorY, CELL_Y)
      assert.ok(b.entry.inspection.y > CELL_Y && b.entry.inspection.y < CELL_Y + 3)
      // Porch geometry bottoms out on the pavement datum.
      let minY = Infinity
      b.porch.traverse(o => {
        if (!o.isMesh) return
        o.geometry.computeBoundingBox()
        minY = Math.min(minY, o.geometry.boundingBox.min.y)
      })
      assert.ok(minY > -1.2 && minY < .2, `${b.name} porch minY ${minY}`)
      // Cells start hidden (perf lazy); colliders are distance-gated.
      assert.equal(b.group.visible, false)
      assert.ok(b.colliders.length > 30, `${b.name} colliders ${b.colliders.length}`)
      assert.ok(b.npcs.length >= 4)
    }
    // Shapes far from every door/cell: nothing submitted.
    assert.equal(api.shapes({x: 4000, y: STREET_Y, z: 4000}).length, 0)
  })

  for (const b of api.buildings) {
    test(`${city} ${b.name}: cell walkable entry -> far end -> exit`, () => {
      const c = b.cell
      const bounds = [c.cx - c.W / 2 - 1, c.cx + c.W / 2 + 1,
        c.cz - c.D / 2 - 1, c.cz + c.D / 2 + 1]
      const arrive = [b.arrive.x, b.arrive.z]
      // Far end of the room (north wall centre offset to a clear lane).
      const far = [c.cx + c.W / 4, c.cz - c.D / 2 + 3.2]
      assert.ok(reachable(b.cellColliders, arrive, far, CELL_Y, bounds),
        'entry to far end')
      assert.ok(reachable(b.cellColliders, far, [b.exit.x, b.exit.z], CELL_Y, bounds),
        'far end back to exit doorway')
      // Side lanes reachable too (not a sealed centre corridor).
      for (const s of [-1, 1])
        assert.ok(reachable(b.cellColliders, arrive,
          [c.cx + s * (c.W / 2 - 3.4), c.cz], CELL_Y, bounds), `side ${s}`)
      // The exit doorway itself is not sealed by a collider.
      assert.ok(!blocked(b.cellColliders, b.exit.x, b.exit.z, CELL_Y), 'exit clear')
      assert.ok(!blocked(b.cellColliders, b.arrive.x, b.arrive.z, CELL_Y), 'arrive clear')
    })
  }
}

test('walking through the street door enters; the south doorway leaves', () => {
  const api = sunset, b = api.buildings[0] // Grand Central
  const door = b.entry.streetDoor
  // Approach from the sidewalk: prompt, porch + guide visible.
  api.step(.016, {x: door.x, y: STREET_Y, z: door.z + 9}, {}, {}, 0)
  assert.equal(b.porch.visible, true)
  assert.equal(b.guide.visible, true)
  assert.equal(guideState(api.buildings,
    {x: door.x, y: STREET_Y, z: door.z + 9}).kind, 'streetDoor')
  // Cross the threshold: respawn inside the cell, facing into it.
  api.step(.016, {x: door.x, y: STREET_Y, z: door.z + .5}, {}, {}, 0)
  assert.equal(api.respawns.length, 1)
  assert.deepEqual(api.respawns[0].at, [b.arrive.x, b.arrive.y, b.arrive.z])
  assert.equal(api.respawns[0].yaw, Math.PI)
  // Inside: cell visible, residents present, prompt says how to leave.
  api.step(.016, {x: b.centre.x, y: CELL_Y, z: b.centre.z}, {}, {}, 0)
  assert.equal(b.group.visible, true)
  assert.equal(guideState(api.buildings,
    {x: b.centre.x, y: CELL_Y, z: b.centre.z}).kind, 'inside')
  // Walk to the exit doorway after the cooldown: back to the sidewalk.
  for (let i = 0; i < 120; i++)
    api.step(.016, {x: b.centre.x, y: CELL_Y, z: b.centre.z}, {}, {}, 0)
  api.step(.016, {x: b.exit.x, y: CELL_Y, z: b.exit.z}, {}, {}, 0)
  assert.equal(api.respawns.length, 2)
  assert.deepEqual(api.respawns[1].at, [b.leave.x, b.leave.y, b.leave.z])
  // Leave spot is on the pavement in front of the door.
  assert.ok(Math.hypot(b.leave.x - door.x, b.leave.z - door.z) > 3.5)
  assert.ok(Math.abs(b.leave.y - STREET_Y) < .5)
})

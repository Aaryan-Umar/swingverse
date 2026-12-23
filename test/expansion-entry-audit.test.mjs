import test from 'node:test'
import assert from 'node:assert/strict'

// Collider-level entry audit for all ten explorable buildings:
// instantiate them on fake roofs (document stubbed for canvas
// labels/textures), then grid-BFS every entry/exit path over the
// real collider list. A player is a point with .3 m clearance;
// a cell is blocked when a collider overlaps the body column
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
const {createInteriors, guideState, hatchStairs} =
  await import('../src/expansion/interiors.js')

const roofs = Array.from({length: 12}, (_, i) => ({tag: 'building', roof: true,
  w: 30, d: 26, x: i * 200, z: 0, maxY: 60, dynamic: false}))
const ctx = {summit: {position: [0, 420, 0]},
  scene: {add() {}, remove() {}}, low: true, quality: {detail: 1}}
const motor = {geo: {query: (x0, z0, x1, z1, out) => {
  out.push(...roofs); return roofs
}}, velocity: {length: () => 0}, yaw: 0}
const respawns = []
const {buildings, step} = createInteriors(ctx,
  {motor, respawn: at => respawns.push(at)})

function blocked(b, x, z, feetY) {
  for (const c of b.colliders)
    if (Math.abs(x - c.x) < c.w / 2 + .3 && Math.abs(z - c.z) < c.d / 2 + .3 &&
        c.y + c.h / 2 > feetY + .55 && c.y - c.h / 2 < feetY + 1.75) return true
  return false
}
function reachable(b, from, to, feetY, bounds) {
  const step = .4, seen = new Set()
  const gx = x => Math.round((x - bounds[0]) / step)
  const gz = z => Math.round((z - bounds[2]) / step)
  const q = [[gx(from[0]), gz(from[1])]]
  seen.add(q[0].join(','))
  while (q.length) {
    const [ix, iz] = q.pop()
    const x = bounds[0] + ix * step, z = bounds[2] + iz * step
    if (Math.hypot(x - to[0], z - to[1]) < .8) return true
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx, nz = iz + dz
      const wx = bounds[0] + nx * step, wz = bounds[2] + nz * step
      if (wx < bounds[0] || wx > bounds[1] || wz < bounds[2] || wz > bounds[3])
        continue
      const k = nx + ',' + nz
      if (seen.has(k)) continue
      seen.add(k)
      if (!blocked(b, wx, wz, feetY)) q.push([nx, nz])
    }
  }
  return false
}

test('all ten buildings are placed with entry records', () => {
  assert.equal(buildings.length, 10)
  for (const b of buildings) {
    assert.ok(b.entry.door && b.entry.hatch && b.entry.streetDoor && b.entry.lift)
    // Map marker spot is the street door itself.
    assert.equal(b.street.x, b.entry.streetDoor.x)
    assert.equal(b.street.z, b.entry.streetDoor.z)
  }
})

for (const b of buildings) {
  test(`${b.type}: every entry path is walkable`, () => {
    const {x: cx, z: cz} = b.centre, fy = b.floorY, e = b.entry
    const roofBounds = [cx - 14, cx + 14, cz - 12, cz + 12]
    // Rooftop door: deck -> inside, then to lift cab and stair foot.
    assert.ok(reachable(b, [cx, cz + 11], [cx, cz + 5], fy, roofBounds), 'door in')
    assert.ok(reachable(b, [cx, cz + 5], [e.lift.x, e.lift.z], fy, roofBounds), 'to lift')
    assert.ok(reachable(b, [cx, cz + 5], [cx + b.W / 2 - 1.9, cz - 2.2], fy,
      roofBounds), 'to stairs')
    // Street door: pavement -> pavilion centre (lift trigger zone).
    assert.ok(reachable(b, [e.streetDoor.x + 3, e.streetDoor.z],
      [e.pavilion.x, e.pavilion.z], 0,
      [e.pavilion.x - 6, e.pavilion.x + 8, e.pavilion.z - 6, e.pavilion.z + 6]),
      'street in')
    // Hatch: no collider seals the drop column at roof level, and
    // the stairs climb in even rises to the top step under the gap.
    assert.ok(!b.colliders.some(c => Math.abs(e.hatch.x - c.x) < c.w / 2 &&
      Math.abs(e.hatch.z - c.z) < c.d / 2 &&
      c.y - c.h / 2 > fy + 4.0 && c.y - c.h / 2 < fy + 4.4), 'hatch open')
    const steps = hatchStairs(b.W, b.D, 4.4)
    assert.ok(steps.every((st, i) => !i || st.dy - steps[i - 1].dy <= .55), 'climb')
    // Guidance prompts fire at each entry.
    assert.equal(guideState([b],
      {x: e.streetDoor.x + 4, y: 0, z: e.streetDoor.z})?.kind, 'streetDoor')
    assert.equal(guideState([b],
      {x: e.door.x, y: fy, z: e.door.z + 4})?.kind, 'door')
    assert.equal(guideState([b],
      {x: e.hatch.x, y: fy + 5, z: e.hatch.z})?.kind, 'hatch')
    assert.equal(guideState([b],
      {x: e.lift.x, y: fy, z: e.lift.z})?.kind, 'lift')
    assert.equal(guideState([b], {x: cx, y: fy, z: cz})?.kind, 'inside')
  })
}

test('markers cull by distance and height; lift jump triggers fire', () => {
  const b = buildings[0], e = b.entry
  // Far away: no markers.
  step(.016, {x: 5000, y: 0, z: 5000}, {}, {})
  assert.equal(b.roofGuide.visible, false)
  assert.equal(b.streetGuide.visible, false)
  // At the street door: street markers on, rooftop markers off.
  step(.016, {x: e.streetDoor.x + 4, y: 0, z: e.streetDoor.z}, {}, {})
  assert.equal(b.streetGuide.visible, true)
  assert.equal(b.roofGuide.visible, false)
  // On the roof deck: rooftop markers on, street markers off.
  step(.016, {x: e.door.x, y: b.floorY, z: e.door.z + 4}, {}, {})
  assert.equal(b.roofGuide.visible, true)
  assert.equal(b.streetGuide.visible, false)
  // Jump in the pavilion rides up to the lift cab.
  respawns.length = 0
  step(.016, {x: e.pavilion.x, y: 0, z: e.pavilion.z}, {}, {jumpDown: true})
  assert.deepEqual(respawns.at(-1), [e.lift.x, b.floorY + .25, e.lift.z])
  // Jump in the cab rides back down outside the street door.
  step(2, {x: e.lift.x, y: b.floorY, z: e.lift.z}, {}, {jumpDown: true})
  assert.deepEqual(respawns.at(-1),
    [e.pavilion.x + 5.6, .15, e.pavilion.z + 1.3])
})

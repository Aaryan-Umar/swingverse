import test from 'node:test'
import assert from 'node:assert/strict'

// Seamless-entry audit for the five landmark interiors: instantiate
// them in both cities (document stubbed for canvas labels/textures),
// grid-BFS the walkable route from the sidewalk, through the open
// doorway in the glazed facade, to the far end of the room and back
// out — over the real collider list plus the hollow landmark shell
// colliders around it: in Sunset from landmarks.js, in Manhattan
// from the native island landmarks (src/island/landmarks/) whose
// shells are cut to the rooms. Manhattan also gets a geometry audit:
// rays through the doorway and a glazed bay must meet no island
// triangle before the facade plane, while a ray above the cut must
// meet the retained upper mass. A player is a point with .3 m
// clearance; a cell is blocked when a collider overlaps the body
// column [feet+.55, feet+1.75] (step-over height .55).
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
const {createInteriors, guideState, roomWorld, STREET_Y} =
  await import('../src/expansion/interiors.js')
const {buildLandmarks} = await import('../src/expansion/landmarks.js')
const sunsetShell = buildLandmarks('sunset').colliders
// The Manhattan shells, built as the island builds them.
const {midtown} = await import('../src/island/landmarks/mid.js')
const islandKey = {'grand-central': 'grand', nypl: 'library',
  'empire-state': 'empire', chrysler: 'chrysler', flatiron: 'madison'}
const islandShell = {}
for (const [id, key] of Object.entries(islandKey))
  islandShell[id] = midtown.find(e => e.key === key).build()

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
  for (const c of colliders) {
    const dx = x - c.x, dz = z - c.z
    const cos = Math.cos(c.yaw ?? 0), sn = Math.sin(c.yaw ?? 0)
    const u = dx * cos - dz * sn, v = dx * sn + dz * cos
    if (Math.abs(u) < c.w / 2 + .3 && Math.abs(v) < c.d / 2 + .3 &&
        c.y + c.h / 2 > feetY + .55 && c.y - c.h / 2 < feetY + 1.75) return true
  }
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
const boundsFor = b => {
  const pts = []
  for (const u of [-b.W / 2 - 4, b.W / 2 + 4])
    for (const v of [-b.D / 2 - 4, b.D / 2 + b.galleryLen + 8])
      pts.push(roomWorld(b.cell, u, v))
  pts.push(b.leave)
  return [Math.min(...pts.map(p => p.x)), Math.max(...pts.map(p => p.x)),
    Math.min(...pts.map(p => p.z)), Math.max(...pts.map(p => p.z))]
}
// Nearest island-geometry triangle hit along a ray (Möller–Trumbore),
// or Infinity: the facade-opening audit.
function rayHit(geometries, [ox, oy, oz], [dx, dy, dz]) {
  let best = Infinity
  for (const g of geometries) {
    const p = g.attributes.position.array, idx = g.index.array
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
      const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
      const e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
      const pv = [dy * e2[2] - dz * e2[1], dz * e2[0] - dx * e2[2],
        dx * e2[1] - dy * e2[0]]
      const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]
      if (Math.abs(det) < 1e-9) continue
      const inv = 1 / det, tv = [ox - p[a], oy - p[a + 1], oz - p[a + 2]]
      const u = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) * inv
      if (u < 0 || u > 1) continue
      const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2],
        tv[0] * e1[1] - tv[1] * e1[0]]
      const v = (dx * qv[0] + dy * qv[1] + dz * qv[2]) * inv
      if (v < 0 || u + v > 1) continue
      const dist = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) * inv
      if (dist > .01 && dist < best) best = dist
    }
  }
  return best
}

for (const [city, api] of [['sunset', sunset], ['manhattan', manhattan]]) {
  test(`${city}: five landmarks at ground floor, markers at street doors`, () => {
    assert.equal(api.buildings.length, 5)
    for (const b of api.buildings) {
      assert.equal(b.street.x, b.entry.streetDoor.x)
      assert.equal(b.street.z, b.entry.streetDoor.z)
      assert.ok(b.floorY >= STREET_Y && b.floorY <= STREET_Y + 1.8,
        `${b.name} floor ${b.floorY} (ground floor, not a cell)`)
      assert.equal(b.street.y, b.floorY)
      assert.ok(b.entry.inspection.y > b.floorY &&
        b.entry.inspection.y < b.floorY + 3)
      let minY = Infinity
      b.porch.traverse(o => {
        if (!o.isMesh) return
        o.geometry.computeBoundingBox()
        minY = Math.min(minY, o.geometry.boundingBox.min.y)
      })
      assert.ok(minY > -1.2 && minY < .2, `${b.name} porch minY ${minY}`)
      // Culled only when far; colliders distance-gated.
      assert.equal(b.group.visible, false)
      assert.ok(b.colliders.length > 30, `${b.name} colliders ${b.colliders.length}`)
      assert.ok(b.npcs.length >= 4)
      // Residents stand inside the room, visible through the glass.
      for (const npc of b.npcs) {
        assert.ok(Math.abs(npc.group.position.x) < b.W / 2 &&
          Math.abs(npc.group.position.z) < b.D / 2, `${b.name} resident inside`)
      }
      // Facade glazing present: transparent panes in the merged room.
      let glass = 0
      b.group.traverse(o => {
        if (o.isMesh && o.material?.transparent && o.material.opacity < .3)
          glass++
      })
      assert.ok(glass > 0, `${b.name} glazed facade geometry`)
    }
    assert.equal(api.shapes({x: 4000, y: STREET_Y, z: 4000}).length, 0)
  })

  for (const b of api.buildings) {
    test(`${city} ${b.name}: sidewalk -> doorway -> far end -> out, no teleport`, () => {
      const bounds = boundsFor(b)
      const outside = [b.leave.x, b.leave.z]
      const arrive = [b.arrive.x, b.arrive.z]
      const farAt = roomWorld(b.cell, b.W / 4, -b.D / 2 + 3.2)
      const far = [farAt.x, farAt.z]
      // In through the open doorway, across the room, back out.
      assert.ok(reachable(b.colliders, outside, arrive, b.floorY, bounds),
        'sidewalk through doorway into room')
      assert.ok(reachable(b.colliders, arrive, far, b.floorY, bounds),
        'entry to far end')
      assert.ok(reachable(b.colliders, far, outside, b.floorY, bounds),
        'far end back out to sidewalk')
      for (const s of [-1, 1]) {
        const side = roomWorld(b.cell, s * (b.W / 2 - 3.4), 0)
        assert.ok(reachable(b.colliders, arrive, [side.x, side.z],
          b.floorY, bounds), `side ${s}`)
      }
      // The doorway gap itself is clear; a glazed bay beside it is
      // solid (you walk through the door, not the glass).
      assert.ok(!blocked(b.colliders, b.threshold.x, b.threshold.z, b.floorY),
        'doorway gap clear')
      assert.ok(!blocked(b.colliders, b.arrive.x, b.arrive.z, b.floorY),
        'arrive clear')
      const glassAt = b.galleryLen
        ? roomWorld(b.cell, 2.8, b.D / 2 + b.galleryLen / 2)
        : roomWorld(b.cell, 6, b.D / 2 + .3)
      assert.ok(blocked(b.colliders, glassAt.x, glassAt.z, b.floorY),
        'glazed bay blocks')
      if (city === 'sunset') {
        // The hollow landmark shell must not seal the room either.
        const near = sunsetShell.filter(c =>
          Math.hypot(c.x - b.centre.x, c.z - b.centre.z) < 160)
        const all = [...b.colliders, ...near]
        assert.ok(reachable(all, outside, far, b.floorY, bounds),
          'through hollow shell to far end')
        assert.ok(!blocked(near, b.threshold.x, b.threshold.z, b.floorY),
          'shell leaves doorway open')
      }
      if (city === 'manhattan') {
        // The native island shell, cut to the room: the whole route
        // over room + shell colliders together, in and back out.
        const shell = islandShell[b.id].shapes.filter(c =>
          c.x > bounds[0] - 30 && c.x < bounds[1] + 30 &&
          c.z > bounds[2] - 30 && c.z < bounds[3] + 30)
        const all = [...b.colliders, ...shell]
        assert.ok(reachable(all, outside, far, b.floorY, bounds),
          'sidewalk through island shell to far end')
        assert.ok(reachable(all, far, outside, b.floorY, bounds),
          'far end back out through island shell')
        assert.ok(!blocked(shell, b.threshold.x, b.threshold.z, b.floorY),
          'island shell leaves doorway open')
        // Across the glazed facade (the gallery's centre line for
        // the Flatiron, whose glass point is its own side wall).
        const shellGlassAt = b.galleryLen
          ? roomWorld(b.cell, 0, b.D / 2 + b.galleryLen / 2) : glassAt
        assert.ok(!blocked(shell, shellGlassAt.x, shellGlassAt.z, b.floorY),
          'island shell cut across the glazed facade')
        // The facade outside the opening span stays solid.
        const solidAt = {
          'grand-central': roomWorld(b.cell, 45.5, -10),
          nypl: roomWorld(b.cell, -53, b.D / 2 + .3),
          'empire-state': roomWorld(b.cell, 36, b.D / 2 + .3),
          chrysler: roomWorld(b.cell, -28, b.D / 2 + .3),
          flatiron: {x: -880, z: 98},
        }[b.id]
        assert.ok(blocked(shell, solidAt.x, solidAt.z, b.floorY),
          'facade outside the opening stays solid')
        // Upper mass retained over the opening: collider and drawing.
        const frontH = b.id === 'grand-central' ? 22.3 : b.H + .5
        const facadeAt = roomWorld(b.cell, 0, b.D / 2 + .3)
        assert.ok(blocked(shell, facadeAt.x, facadeAt.z,
          b.floorY + frontH + 1), 'upper mass collider over the opening')
        const geometries = Object.values(islandShell[b.id].near)
          .filter(Boolean)
        const ray = (u, y) => {
          const from = roomWorld(b.cell, u, b.D / 2 + b.galleryLen + 12)
          const to = roomWorld(b.cell, u, 0)
          const len = Math.hypot(to.x - from.x, to.z - from.z)
          return rayHit(geometries, [from.x, y, from.z],
            [(to.x - from.x) / len, 0, (to.z - from.z) / len])
        }
        // Through the doorway (and, except the Flatiron gallery, a
        // glazed bay at u 16): no island triangle before the facade.
        assert.ok(ray(0, b.floorY + 1.6) > b.galleryLen + 11.7,
          'doorway opening clear in the island drawing')
        if (!b.galleryLen)
          assert.ok(ray(16, b.floorY + 1.6) > 11.7,
            'glazed bay opening clear in the island drawing')
        // Above the cut the upper facade is drawn across the span.
        assert.ok(ray(0, b.floorY + frontH + 3) < b.galleryLen + 14,
          'upper facade drawn over the opening')
      }
    })
  }

  test(`${city}: crossing the doorway never respawns the player`, () => {
    const b = api.buildings[0]
    const door = b.entry.streetDoor
    // Walk a line from the sidewalk, through the threshold, to the
    // room centre and back out, stepping the system each metre.
    const from = {x: b.leave.x, y: b.floorY, z: b.leave.z}
    const to = {x: b.roomCentre.x, y: b.floorY, z: b.roomCentre.z}
    for (let i = 0; i <= 40; i++) {
      const t = i <= 20 ? i / 20 : (40 - i) / 20
      api.step(.016, {x: from.x + (to.x - from.x) * t, y: b.floorY,
        z: from.z + (to.z - from.z) * t}, {}, {}, 0)
    }
    assert.equal(api.respawns.length, 0, 'no teleport on entry/exit')
    void door
  })
}

test('room visible from the sidewalk, culled only when far', () => {
  const api = sunset, b = api.buildings[0] // Grand Central
  const door = b.entry.streetDoor
  api.step(.016, {x: door.x, y: STREET_Y, z: door.z + 18}, {}, {}, 0)
  assert.equal(b.group.visible, true, 'interior drawn from sidewalk')
  assert.equal(b.porch.visible, true)
  assert.equal(b.guide.visible, true)
  assert.equal(guideState(api.buildings,
    {x: door.x, y: STREET_Y, z: door.z + 18}).kind, 'near')
  api.step(.016, {x: door.x, y: STREET_Y, z: door.z + 9}, {}, {}, 0)
  assert.equal(guideState(api.buildings,
    {x: door.x, y: STREET_Y, z: door.z + 9}).kind, 'streetDoor')
  // Inside at street level: still visible, prompt says how to leave.
  api.step(.016, {x: b.roomCentre.x, y: STREET_Y, z: b.roomCentre.z}, {}, {}, 0)
  assert.equal(b.group.visible, true)
  assert.equal(b.inside, true)
  assert.equal(guideState(api.buildings,
    {x: b.roomCentre.x, y: STREET_Y, z: b.roomCentre.z}).kind, 'inside')
  // Far away: culled for perf.
  api.step(.016, {x: door.x + 700, y: STREET_Y, z: door.z + 700}, {}, {}, 0)
  assert.equal(b.group.visible, false)
  assert.equal(api.respawns.length, 0)
})

test('exit prompt direction matches each doorway', () => {
  // Sunset doors all face south; Manhattan's face their own streets.
  const manhattanDir = {'grand-central': 'west', nypl: 'south',
    'empire-state': 'east', chrysler: 'west', flatiron: 'east'}
  for (const [api, dirs] of [[sunset, null], [manhattan, manhattanDir]])
    for (const b of api.buildings) {
      const state = guideState([b],
        {x: b.roomCentre.x, y: b.floorY, z: b.roomCentre.z})
      assert.equal(state.kind, 'inside', b.id)
      assert.equal(state.exitDir, dirs ? dirs[b.id] : 'south', b.id)
    }
})

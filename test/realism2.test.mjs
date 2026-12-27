import test from 'node:test'
import assert from 'node:assert/strict'
import {makeFigure, figureSpec, seededRolls, envTexture}
  from '../src/expansion/npc-figure.js'
import {glazing, membrane} from '../src/world/uptown/glazing.js'
import {pavingGlaze} from '../src/island/look/paving.js'
import {roadGlaze} from '../src/world/street/rain.js'

test('npc specs stay coherent: no tie over a dress', () => {
  for (let seed = 1; seed <= 600; seed++) {
    const spec = figureSpec(seededRolls(seed))
    assert.ok(!(spec.tie && spec.dress), `seed ${seed} tie+dress`)
    assert.ok(!(spec.tie && spec.age === 'child'), `seed ${seed} child tie`)
  }
})

test('npc body and hair catch the shared sky reflection', () => {
  const fig = makeFigure({seed: 89})
  assert.equal(fig.mesh.material.envMap, envTexture())
  let hair = null
  fig.group.traverse(o => {
    if (o.isMesh && o.material?.roughness === .60) hair = o
  })
  assert.ok(hair, 'hair mesh present')
  assert.equal(hair.material.envMap, envTexture())
})

test('facade/roof/paving close-up detail is Real-gated shader work', () => {
  // Window sash/mullion/AC/grime, roof gravel/ponding/flashing and
  // pavement gum/cracks all live in existing finishes (no new draw
  // calls) and only in Real style, so Comic is untouched.
  for (const [name, chunk, marks] of [
    ['glazing', glazing, ['sash', 'mullion', 'acBox', 'cornerGrime']],
    ['membrane', membrane, ['gravel', 'pondRing', 'flashing']],
    ['paving', pavingGlaze, ['gum', 'crack', 'utility']],
    // World-space tar-snake sealant in the shared road finish (both
    // cities), kept off the paint and faded before it can alias.
    ['road', roadGlaze, ['tarSnake', 'snakeCell', 'paintMask*.85',
      'smoothstep(45.,120.,dist)']],
  ]) {
    assert.ok(chunk.includes('real>.001'), `${name} gated on Real`)
    for (const mark of marks)
      assert.ok(chunk.includes(mark), `${name} has ${mark}`)
    assert.ok(!/\b(patch|sample|filter)\s*=/.test(chunk),
      `${name} avoids reserved GLSL identifiers`)
  }
})

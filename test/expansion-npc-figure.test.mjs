import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3, Vector3} from 'three'
import {makeFigure, poseFigure, figureSpec, seededRolls, figureMeshCount, FIGURE}
  from '../src/expansion/npc-figure.js'

test('figure proportions are human, not silhouette blocks', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const fig = makeFigure({seed})
    poseFigure(fig, 'idle', 1)
    const size = new Box3().setFromObject(fig.group).getSize(new Vector3())
    // Height tracks the spec (hair/hat may add a little), width stays
    // a person's width even with a bag — the old figures were .88 m
    // across the torso with a .41 m head.
    assert.ok(size.y > fig.spec.height * .92 && size.y < fig.spec.height * 1.12,
      `seed ${seed} height ${size.y} vs ${fig.spec.height}`)
    assert.ok(size.x < .92, `seed ${seed} width ${size.x}`)
    const head = fig.group.getObjectByName('head')
    assert.ok(head.scale.x <= FIGURE.headWidth + .001, `head width ${head.scale.x}`)
    const chest = fig.group.getObjectByName('chest')
    assert.ok(chest.scale.x <= FIGURE.shoulderWidth * 1.21, `chest ${chest.scale.x}`)
  }
})

test('mesh budgets hold and detail LOD toggles', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const detailed = makeFigure({seed, detailed: true})
    assert.ok(figureMeshCount(detailed) <= FIGURE.maxDetailedMeshes,
      `seed ${seed} detailed ${figureMeshCount(detailed)}`)
    const low = makeFigure({seed, detailed: false})
    assert.ok(figureMeshCount(low) <= FIGURE.maxLowMeshes,
      `seed ${seed} low ${figureMeshCount(low)}`)
  }
  const fig = makeFigure({seed: 7})
  const before = figureMeshCount(fig)
  fig.setDetail(false)
  assert.ok(figureMeshCount(fig) < before)
  fig.setDetail(true)
  assert.equal(figureMeshCount(fig), before)
})

test('seeded specs are deterministic and varied', () => {
  assert.deepEqual(figureSpec(seededRolls(42)), figureSpec(seededRolls(42)))
  const styles = new Set(), skins = new Set()
  for (let seed = 1; seed <= 80; seed++) {
    const spec = figureSpec(seededRolls(seed))
    styles.add(spec.hairStyle); skins.add(spec.skin)
    assert.ok(spec.height >= 1.14 && spec.height <= 1.9)
  }
  assert.ok(styles.size >= 6 && skins.size >= 5)
})

test('walk, idle and sit poses move the joints differently', () => {
  const fig = makeFigure({seed: 3})
  poseFigure(fig, 'walk', Math.PI / 2)
  const walkHip = fig.legs[0].hip.rotation.x
  assert.ok(Math.abs(walkHip) > .4)
  assert.ok(fig.legs[0].hip.rotation.x * fig.legs[1].hip.rotation.x < 0,
    'legs swing in opposition')
  assert.ok(fig.arms[0].shoulder.rotation.x * fig.legs[0].hip.rotation.x < 0,
    'arms counter-swing')
  poseFigure(fig, 'sit', 0)
  assert.ok(fig.legs[0].hip.rotation.x < -1.2 && fig.legs[0].knee.rotation.x > 1.2,
    'seated thigh forward, shin down')
  poseFigure(fig, 'idle', 2)
  assert.ok(Math.abs(fig.legs[0].hip.rotation.x) < .1)
})

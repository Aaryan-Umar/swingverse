import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3, Group} from 'three'
import {makeFigure, poseFigure, figureSpec, seededRolls, figureMeshCount,
  figureTriangles, FIGURE} from '../src/expansion/npc-figure.js'
import {releaseStatic} from '../src/render/release.js'

test('figure proportions are human, not silhouette blocks', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const fig = makeFigure({seed})
    poseFigure(fig, 'idle', 1)
    // Bind-pose body bounds scaled by the group (Box3.setFromObject
    // double-transforms skinned meshes). Height tracks the spec and
    // width stays a person's width — the old figures were .88 m
    // across the torso with a .41 m head.
    fig.mesh.geometry.computeBoundingBox()
    const size = fig.mesh.geometry.boundingBox.getSize(new Vector3())
      .multiply(fig.group.scale)
    assert.ok(size.y > fig.spec.height * .94 && size.y < fig.spec.height * 1.05,
      `seed ${seed} height ${size.y} vs ${fig.spec.height}`)
    assert.ok(size.x < fig.spec.height * .42, `seed ${seed} width ${size.x}`)
    assert.ok(size.z < fig.spec.height * .30, `seed ${seed} depth ${size.z}`)
  }
})

test('mesh and triangle budgets hold; detail LOD swaps body geometry', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const detailed = makeFigure({seed, detailed: true})
    assert.ok(figureMeshCount(detailed) <= FIGURE.maxDetailedMeshes,
      `seed ${seed} detailed meshes ${figureMeshCount(detailed)}`)
    assert.ok(figureTriangles(detailed) <= FIGURE.maxDetailedTris,
      `seed ${seed} detailed tris ${figureTriangles(detailed)}`)
    const low = makeFigure({seed, detailed: false})
    assert.ok(figureMeshCount(low) <= FIGURE.maxLowMeshes,
      `seed ${seed} low meshes ${figureMeshCount(low)}`)
    assert.ok(figureTriangles(low) <= FIGURE.maxLowTris,
      `seed ${seed} low tris ${figureTriangles(low)}`)
  }
  const fig = makeFigure({seed: 7})
  const before = figureTriangles(fig)
  fig.setDetail(false)
  assert.ok(figureTriangles(fig) < before * .6,
    `LOD swap ${before} -> ${figureTriangles(fig)}`)
  fig.setDetail(true)
  assert.equal(figureTriangles(fig), before)
})

test('seeded specs are deterministic and varied', () => {
  assert.deepEqual(figureSpec(seededRolls(42)), figureSpec(seededRolls(42)))
  const styles = new Set(), skins = new Set(), bodies = new Set()
  for (let seed = 1; seed <= 160; seed++) {
    const spec = figureSpec(seededRolls(seed))
    styles.add(spec.hairStyle); skins.add(spec.skin); bodies.add(spec.body)
    assert.ok(spec.height >= 1.14 && spec.height <= 1.9)
    if (spec.beard) assert.ok(spec.body !== 'fem')
    if (spec.dress) assert.ok(!spec.shorts)
  }
  assert.ok(styles.size >= 8 && skins.size >= 7)
  assert.deepEqual([...bodies].sort(), ['broad', 'fem', 'masc', 'older'])
})

test('walk, idle and sit poses move the joints differently', () => {
  const fig = makeFigure({seed: 3})
  poseFigure(fig, 'walk', Math.PI / 2)
  assert.ok(Math.abs(fig.legs[0].hip.rotation.x) > .4)
  assert.ok(fig.legs[0].hip.rotation.x * fig.legs[1].hip.rotation.x < 0,
    'legs swing in opposition')
  assert.ok(fig.arms[0].shoulder.rotation.x * fig.legs[0].hip.rotation.x < 0,
    'arms counter-swing')
  assert.ok(fig.legs[0].ankle && fig.legs[1].ankle, 'ankle pivots')
  poseFigure(fig, 'walk', Math.PI)
  assert.ok(Math.max(fig.legs[0].knee.rotation.x, fig.legs[1].knee.rotation.x) > .4,
    'a knee bends through swing-through')
  poseFigure(fig, 'sit', 0)
  assert.ok(fig.legs[0].hip.rotation.x < -1.2 && fig.legs[0].knee.rotation.x > 1.2,
    'seated thigh forward, shin down')
  assert.ok(fig.hips.position.y < .15, 'hips rest on the seat (group origin)')
  poseFigure(fig, 'idle', 2)
  assert.ok(Math.abs(fig.legs[0].hip.rotation.x) < .1)
})

test('reaction poses: wave, photo, dodge, cheer, talk, phone', () => {
  const fig = makeFigure({seed: 5})
  poseFigure(fig, 'wave', 1)
  assert.ok(fig.arms[1].shoulder.rotation.z > 2.2, 'wave arm up')
  poseFigure(fig, 'photo', 1)
  assert.ok(fig.arms[0].shoulder.rotation.x < -1.9 &&
    fig.arms[1].shoulder.rotation.x < -1.9, 'both arms raise the phone')
  assert.ok(fig.head.rotation.x < -.2, 'head tilts up to photograph')
  poseFigure(fig, 'dodge', 1)
  assert.ok(fig.hips.position.y < fig.baseHipsY - .05, 'dodge crouches')
  assert.ok(fig.arms[0].elbow.rotation.x < -1.2, 'guard arms')
  poseFigure(fig, 'cheer', 1)
  assert.ok(fig.arms[0].shoulder.rotation.z < -2.2 &&
    fig.arms[1].shoulder.rotation.z > 2.2, 'both arms up')
  poseFigure(fig, 'phone', 1)
  assert.ok(fig.head.rotation.x > .35, 'head down at phone')
  poseFigure(fig, 'talk', 2)
  assert.ok(fig.arms[0].elbow.rotation.x < -.4 &&
    fig.arms[1].elbow.rotation.x < -.4, 'gesturing forearms')
  poseFigure(fig, 'idle', 0) // poses reset cleanly between modes
  assert.ok(Math.abs(fig.arms[1].shoulder.rotation.z) < .2)
})

test('hero thug figure: gear within budget, coil-then-snap attacks', () => {
  for (let gear = 0; gear < 4; gear++) {
    const spec = {...figureSpec(seededRolls(11 + gear)), age:'adult',
      hero:true, menace:true, scar:gear % 2 === 0, gear, dress:false}
    const fig = makeFigure({seed:11 + gear, spec})
    assert.ok(figureMeshCount(fig) <= FIGURE.maxDetailedMeshes + 1,
      `gear ${gear} meshes ${figureMeshCount(fig)}`)
    assert.ok(figureTriangles(fig) <= FIGURE.maxDetailedTris + 1200,
      `gear ${gear} tris ${figureTriangles(fig)}`)
  }
  const fig = makeFigure({seed:5})
  poseFigure(fig, 'punch', .3) // anticipation: coiled away
  const coilY = fig.bones.torso.rotation.y
  poseFigure(fig, 'punch', 1) // strike: unwound through
  assert.ok(coilY > .55 && fig.bones.torso.rotation.y < -.5,
    `punch coil ${coilY.toFixed(2)} -> strike ${fig.bones.torso.rotation.y.toFixed(2)}`)
  poseFigure(fig, 'hookPunch', .35)
  const hookCoil = fig.bones.torso.rotation.y
  poseFigure(fig, 'hookPunch', 1)
  assert.ok(hookCoil > .9 && fig.bones.torso.rotation.y < -.8,
    `hook coil ${hookCoil.toFixed(2)} -> strike ${fig.bones.torso.rotation.y.toFixed(2)}`)
  // Hit reaction twists away from the blow side.
  poseFigure(fig, 'hit', .05, 1, 1)
  const hitR = fig.bones.torso.rotation.y
  poseFigure(fig, 'hit', .05, 1, -1)
  assert.ok(hitR > .3 && fig.bones.torso.rotation.y < -.3,
    'hit twist follows hitSide')
})

test('figures still build after a resident room releases static arrays', () => {
  // Regression: releaseStatic(room) used to drop the shared box/sphere
  // accessory primitives under the animated resident group on upload;
  // the next makeFigure then crashed in mergeParts reading a null
  // attribute array (fromBufferAttribute -> getX '0').
  const resident = makeFigure({seed: 700})
  const room = new Group()
  room.add(resident.group)
  releaseStatic(room)
  resident.group.traverse(o => {
    if (!o.geometry) return
    for (const a of [...Object.values(o.geometry.attributes),
      o.geometry.index].filter(Boolean))
      a.onUploadCallback?.call(a)
  })
  assert.ok(resident.phone.geometry.attributes.position.array,
    'shared phone box keeps its CPU array')
  assert.ok(resident.flash.geometry.attributes.position.array,
    'shared flash sphere keeps its CPU array')
  const spec = {...figureSpec(seededRolls(5)), age: 'adult', dress: false,
    hairStyle: 'bun', glasses: true, bag: true, coffee: true,
    shopping: true}
  const next = makeFigure({seed: 5, spec})
  assert.ok(figureMeshCount(next) > 3, 'accessory figure builds')
})

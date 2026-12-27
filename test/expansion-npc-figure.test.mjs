import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3, Group} from 'three'
import {makeFigure, poseFigure, figureSpec, seededRolls, figureMeshCount,
  figureTriangles, FIGURE, hitSettle, getupEase, hitFlashIntensity}
  from '../src/expansion/npc-figure.js'
import {reactionFor} from '../src/expansion/combat.js'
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

test('shirt and accent always contrast with the top', () => {
  // Same palette for all three used to put the accent (pattern mix
  // 0.22-0.32 in the shader) within 0.25 RGB distance of the top
  // for ~30% of seeds, erasing the pattern; the shirt under an
  // open jacket matched just as often. The contrast floor must
  // hold for every seed while the full palette stays in use, so
  // pattern-cache keys (pattern/accent) gain no new entries.
  const distance = (a, b) => Math.hypot(
    ((a >> 16) & 255) - ((b >> 16) & 255),
    ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255)) / 255
  const shirts = new Set(), accents = new Set(), tops = new Set()
  let patterned = 0
  for (let seed = 1; seed <= 2000; seed++) {
    const spec = figureSpec(seededRolls(seed))
    assert.ok(distance(spec.shirt, spec.top) >= .25,
      `seed ${seed} shirt ${spec.shirt.toString(16)} vs top ${spec.top.toString(16)}`)
    assert.ok(distance(spec.accent, spec.top) >= .25,
      `seed ${seed} accent ${spec.accent.toString(16)} vs top ${spec.top.toString(16)}`)
    shirts.add(spec.shirt); accents.add(spec.accent); tops.add(spec.top)
    if (spec.pattern > 0) patterned++
  }
  assert.equal(tops.size, 23)
  assert.equal(shirts.size, 23)
  assert.equal(accents.size, 23)
  assert.ok(patterned > 800, `patterned ${patterned}/2000`)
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

test('hit reactions differ per move, direction and settle age', () => {
  const fig = makeFigure({seed: 9})
  const pose = (name, age = .08, dir = 1) => {
    const react = {...reactionFor(name)}
    react.dir = dir * react.swing
    poseFigure(fig, 'hit', age, 1, dir, react)
    return {torsoY: fig.bones.torso.rotation.y,
      torsoX: fig.bones.torso.rotation.x,
      headX: fig.bones.head.rotation.x,
      armZ: Math.abs(fig.bones.upperArmR.rotation.z),
      legSplit: Math.abs(fig.bones.thighR.rotation.x -
        fig.bones.thighL.rotation.x)}
  }
  const jab = pose('jab'), cross = pose('cross'), hook = pose('hook')
  assert.ok(Math.abs(hook.torsoY) > Math.abs(cross.torsoY) &&
    Math.abs(cross.torsoY) > Math.abs(jab.torsoY),
    `twist jab ${jab.torsoY.toFixed(2)} cross ${cross.torsoY.toFixed(2)} hook ${hook.torsoY.toFixed(2)}`)
  assert.ok(jab.torsoY * cross.torsoY < 0, 'jab/cross twist opposite ways')
  assert.ok(hook.armZ > jab.armZ && hook.legSplit > jab.legSplit,
    'hook flails and stagger-steps bigger than jab')
  assert.ok(pose('counter').headX < jab.headX, 'counter head snap bigger')
  assert.ok(pose('groundPound').torsoX > pose('launcher').torsoX,
    'pound folds forward, launcher arches back')
  // Settle curve: near peak on the hit frame, decaying after;
  // heavier reactions settle slower at the same age.
  assert.ok(hitSettle(.05, reactionFor('jab')) > .8, 'snaps on hit frame')
  assert.ok(hitSettle(.45, reactionFor('jab')) <
    hitSettle(.08, reactionFor('jab')), 'jab settles')
  assert.ok(hitSettle(.45, reactionFor('finisher')) >
    hitSettle(.45, reactionFor('jab')), 'finisher settles slower')
  assert.ok(Math.abs(pose('hook', .45).torsoY) <
    Math.abs(pose('hook', .08).torsoY), 'pose follows settle curve')
  // Combat flinch keeps the guard up but still twists per move;
  // civilian flinch (no descriptor) is unchanged.
  const react = {...reactionFor('cross')}; react.dir = react.swing
  poseFigure(fig, 'flinch', .08, 1, 1, react)
  assert.ok(fig.bones.upperArmR.rotation.x < -.7, 'flinch guard up')
  assert.ok(fig.bones.torso.rotation.y < -.05, 'flinch twists with move')
  poseFigure(fig, 'flinch', 3, 1)
  assert.ok(fig.bones.torso.rotation.y > .2, 'civilian flinch legacy pose')
})

test('getup spends its window by damage; webbed struggle varies', () => {
  assert.equal(getupEase(0, 1), 0); assert.equal(getupEase(1, 1), 1)
  assert.equal(getupEase(0, 0), 0); assert.equal(getupEase(1, 0), 1)
  assert.ok(getupEase(.5, 0) > getupEase(.5, 1) + .2,
    'hurt getup lags at mid-window, same endpoints')
  let prev = -1
  for (let u = 0; u <= 1.001; u += .05) {
    const e = getupEase(Math.min(1, u), 1)
    assert.ok(e >= prev - 1e-9, 'hurt getup monotonic')
    prev = e
  }
  const fig = makeFigure({seed: 4})
  poseFigure(fig, 'getup', .5, 1, 1, {hurt: 0, dir: 1})
  const freshY = fig.hips.position.y
  poseFigure(fig, 'getup', .5, 1, 1, {hurt: 1, dir: 1, seed: 2})
  assert.ok(fig.hips.position.y < freshY - .08,
    `hurt getup lower mid-window ${fig.hips.position.y.toFixed(2)} vs ${freshY.toFixed(2)}`)
  // Webbed: different seeds/bind read differently at the same
  // phase, and one thug's pose keeps changing (effort pulses, not
  // a single sine loop).
  const web = (phase, react) => {
    poseFigure(fig, 'webbed', phase, 1, 1, react)
    return [fig.bones.torso.rotation.x, fig.bones.torso.rotation.y,
      fig.bones.head.rotation.y, fig.bones.forearmR.rotation.x]
  }
  const a = web(2.2, {seed: 0, bind: 1, hurt: 0, age: 9})
  const b = web(2.2, {seed: 2.4, bind: 1, hurt: 0, age: 9})
  assert.ok(a.some((v, i) => Math.abs(v - b[i]) > .05), 'seed varies struggle')
  const poses = [0, 1.1, 2.2, 3.3, 4.4].map(p =>
    web(p, {seed: 1, bind: 1, hurt: 0, age: 9})[0])
  assert.ok(Math.max(...poses) - Math.min(...poses) > .08,
    'effort pulses move the torso')
  // More webbing = smaller thrash; entry tug folds them forward.
  const thrash = bind => Math.max(...Array.from({length: 40}, (_, i) =>
    Math.abs(web(i * .35, {seed: 1, bind, hurt: 0, age: 9})[1])))
  assert.ok(thrash(1.8) < thrash(.7), 'bind shrinks thrash')
  assert.ok(web(1, {seed: 1, bind: 1, hurt: 0, age: 0})[0] >
    web(1, {seed: 1, bind: 1, hurt: 0, age: 9})[0], 'web-shot entry tug')
})

test('hit flash lights body+gear, resets, and never shares materials', () => {
  // Intensity mapping: pops on the hit frame, heavier force brighter,
  // zero in = zero out (combat owns the decay timing).
  assert.equal(hitFlashIntensity(0), 0)
  assert.ok(hitFlashIntensity(1) > .5, 'full flash pops')
  assert.ok(hitFlashIntensity(1, 1.3) > hitFlashIntensity(1, .7),
    'heavier move flashes brighter')
  assert.ok(hitFlashIntensity(.5) < hitFlashIntensity(1) * .55,
    'nonlinear tail dies cleanly')
  const spec = {...figureSpec(seededRolls(21)), age:'adult', dress:false,
    hero:true, menace:true, gear:1, kindLook:'shield', lookVar:0,
    hairStyle:'buzz'}
  const a = makeFigure({seed:21, spec})
  const b = makeFigure({seed:22, spec:{...spec}})
  const civ = makeFigure({seed:23})
  const k = a.setHitFlash(1, 1.2)
  assert.ok(k > .5 && a.mesh.material.emissiveIntensity === k,
    'body emissive lit')
  assert.ok(a.detailParts.length > 0 &&
    a.detailParts.every(m => m.material.emissiveIntensity === k),
    'helmet/pads/gear flash with the body')
  assert.equal(b.mesh.material.emissiveIntensity, 0, 'other thug untouched')
  assert.ok(b.detailParts.every(m => m.material.emissiveIntensity === 0),
    'hero accessory material is per-figure, not shared')
  assert.ok(civ.detailParts.every(m => m.material.emissiveIntensity === 0),
    'civilian shared accessory material never flashes')
  a.setHitFlash(0)
  assert.equal(a.mesh.material.emissiveIntensity, 0, 'flash resets to zero')
})

test('kind gear stays within mesh/triangle budgets for every kind', () => {
  for (const kindLook of ['brawler','bat','gunner','shield','brute'])
    for (let lookVar = 0; lookVar < 3; lookVar++)
      for (let gear = 0; gear < 4; gear++) {
        const spec = {...figureSpec(seededRolls(31 + lookVar)), age:'adult',
          dress:false, hero:true, menace:true, scar:lookVar === 1,
          kindLook, lookVar, gear, capBack:kindLook === 'bat',
          hairStyle:kindLook === 'shield' ? 'buzz'
            : kindLook === 'gunner' || kindLook === 'bat' ? 'cap' : 'crop'}
        const fig = makeFigure({seed:31 + lookVar, spec})
        assert.ok(figureMeshCount(fig) <= FIGURE.maxDetailedMeshes + 1,
          `${kindLook}/${lookVar}/${gear} meshes ${figureMeshCount(fig)}`)
        assert.ok(figureTriangles(fig) <= FIGURE.maxDetailedTris + 1200,
          `${kindLook}/${lookVar}/${gear} tris ${figureTriangles(fig)}`)
      }
})

// Face/pattern texture caches need a canvas; Node has none, so stub
// document with no-op 2d contexts and drive the real makeFigure
// path. Canvas widths identify the cache: face 512 (crowd), skirt
// pattern 128, hair 256.
function stubDocument() {
  const canvases = []
  const gradient = () => ({addColorStop() {}})
  const ctx = new Proxy(
    {createLinearGradient: gradient, createRadialGradient: gradient},
    {get: (t, p) => p in t ? t[p] : () => {}, set: () => true})
  globalThis.document = {createElement: () => {
    const cv = {width: 0, height: 0, getContext: () => ctx}
    canvases.push(cv)
    return cv
  }}
  return canvases
}

test('face cache is LRU: a hit refreshes, eviction takes the stale face', () => {
  const canvases = stubDocument()
  try {
    const base = {...figureSpec(seededRolls(5)), age: 'adult',
      dress: false, beard: false, stubble: false, face: 0}
    const faceOf = skin =>
      makeFigure({spec: {...base, skin}}).mesh.material.map
    const faceCanvases = () => canvases.filter(c => c.width === 512).length
    const hot = faceOf(0x200000)
    assert.ok(hot, 'face texture painted')
    const stale = faceOf(0x210101)
    for (let i = 2; i < 25; i++) faceOf(0x200000 + i * 0x010101)
    assert.equal(faceCanvases(), 25, 'cache filled to cap 25')
    let hotDisposed = 0, staleDisposed = 0
    hot.dispose = () => hotDisposed++
    stale.dispose = () => staleDisposed++
    // Hit on the oldest entry: same texture, no repaint, and it
    // becomes most-recently-used.
    assert.equal(faceOf(0x200000), hot, 'hit returns cached texture')
    assert.equal(faceCanvases(), 25, 'hit does not repaint')
    // One new face over cap evicts the now-stalest entry (FIFO
    // would have evicted + disposed the hot face here).
    faceOf(0x390909)
    assert.equal(staleDisposed, 1, 'stalest face evicted and disposed')
    assert.equal(hotDisposed, 0, 'recently-hit face survives eviction')
    assert.equal(faceOf(0x200000), hot, 'hot face still cached')
    assert.equal(faceCanvases(), 26, 'no repaint for the hot face')
    assert.notEqual(faceOf(0x210101), stale, 'evicted face repaints')
  } finally { delete globalThis.document }
})

test('pattern 3 (chest graphic) caches no blank skirt texture', () => {
  const canvases = stubDocument()
  try {
    const base = {...figureSpec(seededRolls(5)), age: 'adult',
      dress: true, beard: false, stubble: false, hairStyle: 'crop',
      headscarf: false, accent: 0x123456}
    const skirtOf = pattern => {
      let skirt = null
      makeFigure({spec: {...base, pattern}}).group.traverse(o => {
        if (o.material?.roughness === .86) skirt = o
      })
      assert.ok(skirt, `pattern ${pattern} skirt exists`)
      return skirt
    }
    const patternCanvases = () =>
      canvases.filter(c => c.width === 128).length
    // Blank-white fallthrough used to cache one 128x128 per accent.
    assert.equal(skirtOf(3).material.map, null, 'pattern 3: no skirt map')
    assert.equal(patternCanvases(), 0, 'pattern 3: no canvas cached')
    assert.equal(skirtOf(0).material.map, null, 'pattern 0: no skirt map')
    assert.equal(patternCanvases(), 0, 'pattern 0: no canvas cached')
    const stripes = skirtOf(1).material.map
    assert.ok(stripes, 'pattern 1: stripes map')
    assert.equal(patternCanvases(), 1, 'pattern 1: one canvas')
    assert.equal(skirtOf(1).material.map, stripes, 'pattern cache hit')
    assert.equal(patternCanvases(), 1, 'hit does not repaint')
    assert.ok(skirtOf(2).material.map, 'pattern 2: check map')
    assert.equal(patternCanvases(), 2, 'pattern 2: second canvas')
  } finally { delete globalThis.document }
})

test('face atlas repaints the garment-UV spill below the head as cloth', () => {
  // Garment UVs wrap to u .29-.5 (npc-bake.py), so hips/legs sample
  // the atlas's lower-left. That area must end up cloth-gray, not
  // skin tone, while face and head-side texels stay skin. Record
  // the large base fills of a hero (unscaled 1024) atlas paint.
  const fills = []
  const gradient = () => ({addColorStop() {}})
  const target = {
    fillStyle: '',
    createLinearGradient: gradient, createRadialGradient: gradient,
    fillRect(x, y, w, h) { fills.push({style: target.fillStyle, x, y, w, h}) }
  }
  const ctx = new Proxy(target, {
    get: (t, p) => p in t ? t[p] : () => {},
    set: (t, p, v) => { t[p] = v; return true }
  })
  globalThis.document = {createElement: () => (
    {width: 0, height: 0, getContext: () => ctx})}
  try {
    const spec = {...figureSpec(seededRolls(5)), hero: true,
      skin: 0x4a2c17, dress: false, beard: false, stubble: false}
    assert.ok(makeFigure({spec}).mesh.material.map, 'face texture painted')
    const baseAt = (x, y) => fills
      .filter(f => f.w >= 200 && f.h >= 200 &&
        x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h)
      .at(-1)?.style
    assert.equal(baseAt(400, 800), '#f4f4f4', 'legs spill is cloth')
    assert.equal(baseAt(400, 550), '#f4f4f4', 'hips spill is cloth')
    assert.equal(baseAt(256, 193), '#4a2c17', 'face stays skin')
    assert.equal(baseAt(400, 300), '#4a2c17', 'head side stays skin')
  } finally { delete globalThis.document }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import {SHELLTORSO, SHELLARM, SHELLLEG, SHELLGLOVE, SHELLBOOT, SHELLMASK}
  from '../src/player/wardrobe.js'

const PEOPLE = ['rook', 'tam', 'nia', 'kai', 'spidermiles', 'peter']

function decode(SHELL) {
  const bytes = inflateSync(Buffer.from(SHELL.data, 'base64'))
  const {verts, tris} = SHELL
  assert.equal(bytes.length, verts * (6 + 3 + 4 + 4 + 1) + tris * 6, 'packed size')
  let o = 0
  const take = (Type, n) => {
    const a = new Type(bytes.buffer, bytes.byteOffset + o, n)
    o += a.byteLength
    return a
  }
  const pos = take(Int16Array, verts * 3)
  const nor = take(Int8Array, verts * 3)
  const joints = take(Uint8Array, verts * 4)
  const weights = take(Uint8Array, verts * 4)
  const kind = take(Uint8Array, verts)
  const index = take(Uint16Array, tris * 3)
  return {pos, nor, joints, weights, kind, index, verts, tris}
}

for (const person of PEOPLE) {
  test(`suit shell ${person}: fitted full body, sane skinning`, async () => {
    const {SHELL} = await import(`../src/player/suit-shell-${person}.js`)
    const {pos, joints, weights, kind, index, verts, tris} = decode(SHELL)
    assert.ok(verts > 7000 && verts < 12000, `${verts} verts`)
    assert.ok(tris > 14000 && tris < 24000, `${tris} tris`)
    const kinds = new Set(kind)
    for (const k of [SHELLTORSO, SHELLARM, SHELLLEG, SHELLGLOVE, SHELLBOOT, SHELLMASK])
      assert.ok(kinds.has(k), `paint group ${k} present`)
    for (const k of kinds) assert.ok(k >= SHELLTORSO && k <= SHELLMASK, `kind ${k}`)
    for (const j of joints) assert.ok(j < 88, `joint ${j} in rig order`)
    for (let i = 0; i < verts; i++) {
      const sum = weights[4*i] + weights[4*i+1] + weights[4*i+2] + weights[4*i+3]
      assert.ok(sum > 200 && sum <= 260, `weights sum ${sum}`)
    }
    for (const i of index) assert.ok(i < verts, 'index in range')
    // Proportions: a person, skin-tight -- head ~175mm wide, hips and
    // thighs full, no balloon torso (arms hang diagonal in bind pose,
    // so torso bands are measured where the arms have left them).
    const widthAt = y => {
      let lo = 1e9, hi = -1e9
      for (let i = 0; i < verts; i++)
        if (Math.abs(pos[3*i+1] - y) < 25) {
          lo = Math.min(lo, pos[3*i]); hi = Math.max(hi, pos[3*i])
        }
      return hi - lo
    }
    assert.ok(widthAt(1600) > 150 && widthAt(1600) < 210, `head ${widthAt(1600)}`)
    // Heroic ratio, not long/narrow: torso-only chest wider than waist,
    // shoulders/traps broad against the ~1.73m height.
    const torsoWidthAt = y => {
      let lo = 1e9, hi = -1e9
      for (let i = 0; i < verts; i++)
        if (kind[i] === SHELLTORSO && Math.abs(pos[3*i+1] - y) < 25) {
          lo = Math.min(lo, pos[3*i]); hi = Math.max(hi, pos[3*i])
        }
      return hi - lo
    }
    assert.ok(torsoWidthAt(1420) > torsoWidthAt(1150) + 15,
      `shoulders ${torsoWidthAt(1420)} vs waist ${torsoWidthAt(1150)}`)
    assert.ok(torsoWidthAt(1350) > torsoWidthAt(1150) - 12,
      `chest ${torsoWidthAt(1350)} vs waist ${torsoWidthAt(1150)}`)
    assert.ok(torsoWidthAt(1420) > 310, `shoulders ${torsoWidthAt(1420)}`)
    // Neck/shoulder anatomy vs the FFH reference: a visible neck
    // balanced against the face (Nathan: previous neck too thin), and
    // deltoid caps at reference shoulder
    // width (outer cap point x>215 in the cap height band).
    const kindWidthAt = (y, k) => {
      let lo = 1e9, hi = -1e9
      for (let i = 0; i < verts; i++)
        if (kind[i] === k && Math.abs(pos[3*i+1] - y) < 12) {
          lo = Math.min(lo, pos[3*i]); hi = Math.max(hi, pos[3*i])
        }
      return hi - lo
    }
    assert.ok(kindWidthAt(1520, SHELLMASK) < widthAt(1600) - 8 && kindWidthAt(1520, SHELLMASK) > 105,
      `neck ${kindWidthAt(1520, SHELLMASK)} vs head ${widthAt(1600)}`)
    assert.ok(kindWidthAt(1520, SHELLMASK) < 155, `neck ${kindWidthAt(1520, SHELLMASK)}`)
    let capOuter = 0
    for (let i = 0; i < verts; i++)
      if (pos[3*i+1] > 1360 && pos[3*i+1] < 1500)
        capOuter = Math.max(capOuter, Math.abs(pos[3*i]))
    assert.ok(capOuter > 215 && capOuter < 255, `deltoid outer ${capOuter}`)
    assert.ok(widthAt(850) > 300 && widthAt(850) < 440, `hips ${widthAt(850)}`)
    assert.ok(widthAt(720) > 290 && widthAt(720) < 400, `thighs ${widthAt(720)}`)
    assert.ok(widthAt(505) > 270 && widthAt(505) < 360, `knees ${widthAt(505)}`)
    let minY = 1e9, maxY = -1e9
    for (let i = 0; i < verts; i++) {
      minY = Math.min(minY, pos[3*i+1]); maxY = Math.max(maxY, pos[3*i+1])
    }
    assert.ok(minY >= 0 && minY < 12, `sole at ${minY}`)
    assert.ok(maxY > 1680 && maxY < 1790, `crown at ${maxY}`)
  })
}

test('shell paint groups declared in the layers shader, charts clamped', () => {
  const layers = readFileSync(new URL('../src/player/layers.js', import.meta.url), 'utf8')
  const groups = {SHELLTORSO, SHELLARM, SHELLLEG, SHELLGLOVE, SHELLBOOT, SHELLMASK}
  for (const [name, value] of Object.entries(groups))
    assert.match(layers, new RegExp('\\b' + name + ' = ' + value + '\\b'), name)
  assert.match(layers, /clamp\(abs\(rest\.x\),130\.,650\.\)/, 'arm chart clamped to its rect')
  assert.doesNotMatch(layers, /texture2D\([^)]*\?/, 'no ternary sampler')
  assert.doesNotMatch(layers, /\b(?:float|int|vec[234])\s+(?:patch|sample|filter|input|output)\b/)
})

test('baked suit swaps the shell in; other outfits keep the figure', () => {
  const index = readFileSync(new URL('../src/player/index.js', import.meta.url), 'utf8')
  assert.match(index, /setShell\(set\.suit\?\.baked \?\? null\)/)
  assert.match(index, /actor\.visible = !shown/)
  const loader = readFileSync(new URL('../src/player/suit-shell.js', import.meta.url), 'utf8')
  for (const person of PEOPLE)
    assert.ok(loader.includes(`import('./suit-shell-${person}.js')`), `${person} lazy chunk`)
  for (const m of ['a','b','c','d'])
    assert.ok(loader.includes(`fetchSuit('${m}-`), `method ${m} fetched data`)
  assert.match(loader, /mesh\.bind\(actor\.skeleton/, 'shares the actor skeleton')
  assert.match(loader, /one kind per triangle/, 'no kind interpolation streaks')
})

test('Q method rolled to other suits: baked atlases, shared Q geometry, vibrant grade', () => {
  const wardrobe = readFileSync(new URL('../src/player/wardrobe.js', import.meta.url), 'utf8')
  for (const suit of ['homecoming','across','iron','classic','symbiote'])
    assert.ok(wardrobe.includes(`baked:'${suit}'`), suit + ' baked')
  const loader = readFileSync(new URL('../src/player/suit-shell.js', import.meta.url), 'utf8')
  assert.match(loader, /homecoming: qLoaders\(\)/, 'shared Q geometry')
  const ffh = readFileSync(new URL('../src/player/ffh-suit.js', import.meta.url), 'utf8')
  for (const suit of ['homecoming','across','iron','classic','symbiote'])
    assert.ok(ffh.includes(suit + ':'), suit + ' method index')
  const layers = readFileSync(new URL('../src/player/layers.js', import.meta.url), 'utf8')
  assert.match(layers, /ffhMethod>16\.5/, 'vibrant grade + angular lens for Q suits')
  assert.match(layers, /frameCol/, 'per-suit lens frame colour')
  for (const suit of ['q','homecoming','across','iron','classic','symbiote'])
    for (const kind of ['albedo','normal'])
      for (const size of [1024,512]) {
        const data = readFileSync(new URL(`../src/player/suit-data/ffh-${suit}-${kind}${size}.webp`, import.meta.url))
        assert.ok(data.length > 1000, `${suit} ${kind}${size} present`)
        assert.equal(data.subarray(0,4).toString(), 'RIFF', 'webp')
      }
})

test('V2 suits: selectable beside current, Q geometry, 2048 atlases', () => {
  const wardrobe = readFileSync(new URL('../src/player/wardrobe.js', import.meta.url), 'utf8')
  const loader = readFileSync(new URL('../src/player/suit-shell.js', import.meta.url), 'utf8')
  const ffh = readFileSync(new URL('../src/player/ffh-suit.js', import.meta.url), 'utf8')
  for (const suit of ['ffhv2','homecomingv2','classicv2','acrossv2','ironv2','symbiotev2']) {
    assert.ok(wardrobe.includes(`baked:'${suit}'`), suit + ' baked')
    assert.ok(wardrobe.includes('V2'), suit + ' named V2')
    assert.match(loader, new RegExp(suit + ': qLoaders\\(\\)'), suit + ' shared Q geometry')
    assert.ok(ffh.includes(suit + ':'), suit + ' method index')
    for (const kind of ['albedo','normal'])
      for (const size of kind === 'albedo' ? [2048,1024,512] : [1024,512]) {
        const data = readFileSync(new URL(`../src/player/suit-data/ffh-${suit}-${kind}${size}.webp`, import.meta.url))
        assert.ok(data.length > 1000, `${suit} ${kind}${size} present`)
        assert.equal(data.subarray(0,4).toString(), 'RIFF', 'webp')
      }
  }
})

test('shell geometry is indexed by (vertex, triangle kind), corners unchanged', async () => {
  // The expansion this replaced: three loose corners per triangle,
  // each carrying its triangle's paint kind. The indexed geometry
  // must hand the shader the identical tuple at every corner, so
  // nothing drawn can change; only the duplicated copies go.
  const T = await import('three')
  const {suitShell} = await import('../src/player/suit-shell.js')
  const {SHELL} = await import('../src/player/suit-shell-spidermiles.js')
  const {pos, nor, joints, weights, kind, index, tris} = decode(SHELL)
  const dye = {[SHELLTORSO]:[0.72,0.07,0.10], [SHELLARM]:[0.08,0.08,0.10],
    [SHELLLEG]:[0.08,0.08,0.10], [SHELLGLOVE]:[0.10,0.10,0.12],
    [SHELLBOOT]:[0.68,0.06,0.09], [SHELLMASK]:[0.72,0.07,0.10]}
  const actor = {material:new T.MeshBasicMaterial(), customDepthMaterial:null,
    skeleton:new T.Skeleton([])}
  const mesh = await suitShell('spidermiles', actor, 'ffh')
  const g = mesh.geometry, at = name => g.getAttribute(name).array
  assert.ok(g.index?.array instanceof Uint16Array, 'indexed, 16-bit')
  assert.equal(g.index.count, tris * 3, 'every triangle kept, in order')
  const pairs = new Set()
  for (let t = 0; t < tris; t++) {
    const ids = [index[3*t], index[3*t+1], index[3*t+2]]
    const ks = ids.map(i => kind[i])
    const triKind = ks[0] === ks[1] || ks[0] === ks[2] ? ks[0] : ks[1]
    for (const i of ids) pairs.add(i * 256 + triKind)
  }
  assert.equal(at('position').length / 3, pairs.size,
    'one vertex per (source vertex, triangle kind) pair')
  assert.ok(pairs.size < tris, `${pairs.size} vertices for ${tris} triangles`)
  const bytes = Object.values(g.attributes)
    .reduce((sum, a) => sum + a.array.byteLength, g.index.array.byteLength)
  // 92 bytes a loose corner before; the same tuples indexed.
  assert.ok(bytes < tris * 3 * 92 / 4, `${bytes} bytes, was ${tris * 3 * 92}`)
  let wrong = 0
  for (let t = 0; t < tris; t++) {
    const ids = [index[3*t], index[3*t+1], index[3*t+2]]
    const ks = ids.map(i => kind[i])
    const triKind = ks[0] === ks[1] || ks[0] === ks[2] ? ks[0] : ks[1]
    const c = dye[triKind] ?? dye[SHELLTORSO]
    for (let v = 0; v < 3; v++) {
      const i = ids[v], o = g.index.array[3*t + v]
      const f32 = x => new Float32Array([x])[0]
      const sum = weights[4*i] + weights[4*i+1] + weights[4*i+2] + weights[4*i+3]
      const want = {
        position:[pos[3*i]/1000, pos[3*i+1]/1000, pos[3*i+2]/1000].map(f32),
        normal:[nor[3*i]/127, nor[3*i+1]/127, nor[3*i+2]/127].map(f32),
        pigment:[...c, triKind].map(f32),
        brush:[pos[3*i], pos[3*i+1], 0, 0],
        uv:[0, 0], occlusion:[0],
        skinIndex:[joints[4*i], joints[4*i+1], joints[4*i+2], joints[4*i+3]],
        skinWeight:[0,1,2,3].map(k => f32(sum ? weights[4*i+k]/sum : (k ? 0 : 1))),
      }
      for (const [name, values] of Object.entries(want)) {
        const array = at(name), size = values.length
        for (let k = 0; k < size; k++)
          if (array[size*o + k] !== values[k]) wrong++
      }
    }
  }
  assert.equal(wrong, 0, 'every corner tuple identical to the loose expansion')
  // Indexed, but the shadow simplification that skips it by name
  // (shade.js) still skips it: the shadow keeps every triangle.
  assert.equal(g.userData.suitShell, true)
  const {shadows} = await import('../src/player/shade.js')
  let jobs = 0
  const shade = shadows({work:() => { jobs++; return Promise.resolve(null) }})
  await shade.begin()
  const shellMesh = {geometry:g, userData:{}}
  await shade.add(shellMesh)
  assert.equal(jobs, 0, 'no simplification job for the shell')
  assert.equal(shellMesh.userData.shadow.index, g.index, 'shadow shares the full index')
  const plain = new T.BufferGeometry()
  plain.setAttribute('position', new T.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3))
  plain.setIndex([0,1,2])
  await shade.add({geometry:plain, userData:{}})
  assert.equal(jobs, 1, 'an ordinary indexed figure still simplifies')
})

test('shell integer attributes shrink exactly; float attributes stay float', async () => {
  // brush (millimetres, zero zw), skinIndex (joint number), uv and
  // occlusion (zero throughout) are integers, stored non-normalized
  // in the smallest type that holds them. The card converts a
  // non-normalized integer attribute to the float the shader
  // declares; every value either type can hold is exact in float32,
  // checked here over both whole ranges, so the decoded values are
  // bit-identical to the Float32/Uint16 arrays these replaced (the
  // corner test above checks the values themselves). The remaining
  // attributes have no exact smaller form -- a normalized Int8
  // normal rounds nor8/127 at the driver's discretion, pigment
  // mixes dye hundredths with the paint kind, position is metres
  // to the shared shader, skinWeight divides by 254-256 -- so they
  // stay Float32, and this pins that they were not shrunk lossily.
  for (let v = -32768; v <= 32767; v++)
    assert.equal(new Float32Array([v])[0], v, `Int16 ${v} exact in float32`)
  for (let v = 0; v <= 255; v++)
    assert.equal(new Float32Array([v])[0], v, `Uint8 ${v} exact in float32`)
  const T = await import('three')
  const {suitShell} = await import('../src/player/suit-shell.js')
  const {SHELL} = await import('../src/player/suit-shell-spidermiles.js')
  const actor = {material:new T.MeshBasicMaterial(), customDepthMaterial:null,
    skeleton:new T.Skeleton([])}
  const mesh = await suitShell('spidermiles', actor, 'ffh')
  const g = mesh.geometry
  const want = {
    position:[Float32Array, 3], normal:[Float32Array, 3],
    pigment:[Float32Array, 4], brush:[Int16Array, 4],
    uv:[Uint8Array, 2], occlusion:[Uint8Array, 1],
    skinIndex:[Uint8Array, 4], skinWeight:[Float32Array, 4],
  }
  assert.deepEqual(Object.keys(g.attributes).sort(), Object.keys(want).sort(),
    'same attribute set the shader binds, nothing dropped')
  for (const [name, [Type, size]] of Object.entries(want)) {
    const a = g.getAttribute(name)
    assert.ok(a.array instanceof Type, `${name} is ${Type.name}`)
    assert.equal(a.itemSize, size, `${name} itemSize`)
    assert.equal(a.normalized, false, `${name} non-normalized: no scale rounding`)
  }
  const count = g.getAttribute('position').count
  const bytes = Object.values(g.attributes)
    .reduce((sum, a) => sum + a.array.byteLength, g.index.array.byteLength)
  // 71 bytes a vertex (was 92) plus the 16-bit index.
  assert.equal(bytes, count * 71 + SHELL.tris * 3 * 2, `${bytes} bytes`)
})

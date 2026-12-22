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
  take(Int8Array, verts * 3)
  const joints = take(Uint8Array, verts * 4)
  const weights = take(Uint8Array, verts * 4)
  const kind = take(Uint8Array, verts)
  const index = take(Uint16Array, tris * 3)
  return {pos, joints, weights, kind, index, verts, tris}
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

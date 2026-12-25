import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {
  crc32, extractBundle, isAllowedAssetPath,
  parseMediaFireDownloadUrl, verifyAssets,
} from '../scripts/download-assets.mjs'

test('MediaFire page parsing finds the download button', () => {
  const page = '<a class="input popsok" id="downloadButton" ' +
    'href="https://download2390.mediafire.com/abc/key/swingverse.zip?a=1&amp;b=2">Download</a>'
  assert.equal(parseMediaFireDownloadUrl(page),
    'https://download2390.mediafire.com/abc/key/swingverse.zip?a=1&b=2')
  const reversed = '<a href="https://download1.mediafire.com/x/y/z.zip" id="downloadButton">'
  assert.equal(parseMediaFireDownloadUrl(reversed),
    'https://download1.mediafire.com/x/y/z.zip')
  assert.equal(parseMediaFireDownloadUrl('<p>no button</p>'), null)
})

test('only bundle paths may be installed', () => {
  assert.ok(isAllowedAssetPath('src/player/suit-data/ffh-v2-albedo.ktx2'))
  assert.ok(isAllowedAssetPath('src/expansion/glb-data/subway-train.bin'))
  assert.ok(isAllowedAssetPath('art/textures/polyhaven-asphalt-03/color.webp'))
  assert.ok(isAllowedAssetPath('art/east.ktx2'))
  assert.ok(isAllowedAssetPath('out/pack.bin'))
  assert.ok(isAllowedAssetPath('out/sound/rooftops-15.mp3'))
  assert.ok(!isAllowedAssetPath('../evil.js'))
  assert.ok(!isAllowedAssetPath('/etc/passwd'))
  assert.ok(!isAllowedAssetPath('src/main.js'))
  assert.ok(!isAllowedAssetPath('out/scans/Nathan.glb'))
  assert.ok(!isAllowedAssetPath('src/player/suit-data/../../main.js'))
})

// A stored (uncompressed) zip built by hand, so the test needs no
// zip library — the same reason the installer parses zip itself.
function storedZip(files) {
  const locals = [], centrals = []
  let offset = 0
  for (const [name, text] of files) {
    const data = Buffer.from(text), nameBytes = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    locals.push(local, nameBytes, data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc32(data), 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBytes)
    offset += local.length + nameBytes.length + data.length
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, eocd])
}

test('extraction installs bundle paths and refuses others', async () => {
  const root = await mkdtemp(join(tmpdir(), 'swingverse-assets-'))
  try {
    const zip = storedZip([
      ['out/pack.bin', 'pack'],
      ['src/player/suit-data/a-rook.bin', 'suit'],
    ])
    assert.equal(await extractBundle(zip, root, {verify: false}), 2)
    assert.equal(await readFile(join(root, 'out/pack.bin'), 'utf8'), 'pack')
    assert.equal(
      await readFile(join(root, 'src/player/suit-data/a-rook.bin'), 'utf8'), 'suit')

    const evil = storedZip([['src/main.js', 'pwned']])
    await assert.rejects(extractBundle(evil, root, {verify: false}),
      /Refusing unexpected path/)

    const incomplete = storedZip([['out/pack.bin', 'pack']])
    await assert.rejects(extractBundle(incomplete, root), /incomplete/)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('an empty tree verifies as incomplete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'swingverse-assets-'))
  try {
    const state = await verifyAssets(root)
    assert.equal(state.complete, false)
    assert.equal(state.found, 0)
    assert.equal(state.expected, 426)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

// Downtown's open ground beside a street that keeps its width: paved from
// the street's own kerb to the fronts, so the roadway is the street's.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeTile} from '../src/island/format.js'
import {buildTile} from '../src/island/build.js'
import {lotStrips} from '../src/island/plazas.js'
import {kerbs} from '../src/island/seams.js'
import {widthOf,OPEN,PAVEMENT} from '../src/island/dress/streets.js'
import {Footprints} from '../src/island/dress/common.js'

const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
const tile = (i,j) => {
  const f = readdirSync(dir).find(n => n.startsWith(`t${i}_${j}-`))
  const u = gunzipSync(readFileSync(new URL(f,dir)))
  return decodeTile(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength))
}

test('a Financial District tile paves the open ground from each kept kerb to the fronts', () => {
  const t = tile(-20,0)
  const r = buildTile(t,index.bands)
  const strips = lotStrips(t)
  assert.ok(strips.length > 20,String(strips.length))
  const footprints = new Footprints(t.rings)
  for (const s of strips) {
    const street = t.streets.find(o => o.lot && Math.abs(widthOf(o)/2-s.from) < 1e-6)
    assert.ok(street,'each strip starts at a kept kerb, the street\'s own half width')
    assert.ok(s.to > s.from && s.to-s.from <= 46.5)
    // The kerb line itself is open ground, not a building.
    const mx = (s.x0+s.x1)/2+s.nx*(s.from+.5), mz = (s.z0+s.z1)/2+s.nz*(s.from+.5)
    assert.ok(footprints.at(mx,mz) < 0)
  }
  // The same every time, and drawn into the tile's ground.
  assert.deepEqual(lotStrips(t),strips)
  const plain = tile(-20,0)
  plain.streets = []
  assert.ok(r.solid.index.count > buildTile(plain,index.bands).solid.index.count)
})

test('kerbs() keeps a street to its width where its fronts stand far back, every band', () => {
  const street = {width:12,faces:[30,12]}
  const [left,right] = kerbs(street,{band:0})
  assert.equal(left,6)
  assert.equal(right,12-PAVEMENT)
  // Every band keeps its width now (superblock grounds, 2026-12-25):
  // the open ground is dressed, not bare land lid.
  assert.equal(kerbs(street,{band:4})[0],6)
  assert.ok(30-PAVEMENT > 6+OPEN)
})

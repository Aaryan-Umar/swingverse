import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('PC graphics grade is gated on extra.w in every shader it touches', () => {
  // extra.w is set only at full quality in Real style (look.js
  // styleGains/quality); lower levels and Comic must never see
  // the probe reflection, SSAO, bloom boost or PC sky.
  for (const path of ['src/render/wash.frag', 'src/render/finish.frag', 'src/render/sky.js']) {
    assert.match(read(path), /extra\.w>\.001/, path)
  }
  assert.match(read('src/render/sky.js'), /uniform vec4 weather,storm,day,extra;/)
})

test('anisotropy requests up to 16x capped by the device', () => {
  assert.match(read('src/render/light.js'),
    /Math\.min\(16,ctx\.renderer\.capabilities\.getMaxAnisotropy\(\)\)/)
})

test('planar reflection pass is gated on extra.w and shed otherwise', () => {
  const planar = read('src/render/planar.js')
  assert.match(planar, /extra\?\.value\?\.w/)
  assert.match(planar, /planarAmt\.value=0/)
  assert.match(read('src/render/wash.frag'), /planarAmt>\.001/)
})

test('HDRI sky blends only inside the PC grade', () => {
  const sky = read('src/render/sky.js')
  assert.match(sky, /sky-hdri\.webp/)
  assert.match(sky, /hdriOn>\.5/)
})

test('Megascans sets are wired into landmark and interior PBR', () => {
  assert.match(read('src/expansion/landmarks.js'), /megascans-red-brick/)
  assert.match(read('src/expansion/landmarks.js'), /megascans-corrugated-metal/)
  assert.match(read('src/expansion/interiors.js'), /megascans-asphalt/)
  assert.match(read('src/expansion/interiors.js'), /megascans-subway-tiles/)
})

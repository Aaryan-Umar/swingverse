import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('assembled finish shader declares the world uniform once', () => {
  // FP motion blur added `uniform mat4 world` to finish.frag while the
  // spliced puddles chunk already declared it: the whole finish pass
  // failed to compile ('world' redefinition) in a real WebGL context.
  const surface = read('src/render/finish.frag')
    .replace('/* water */', () => read('src/render/puddles.frag'))
  assert.equal(surface.match(/uniform mat4 world;/g)?.length, 1)
})

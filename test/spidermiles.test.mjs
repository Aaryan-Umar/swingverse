import test from 'node:test'
import assert from 'node:assert/strict'
import {people, person} from '../src/player/people/index.js'
import {looks} from '../src/player/people/all.js'
import {outfit} from '../src/player/wardrobe.js'
import {looks as recordLooks} from '../src/game/look.js'

test('Spidermiles is selectable like the others, on the base rig', () => {
  const miles = person('spidermiles')
  assert.ok(miles)
  assert.equal(miles.name, 'Spidermiles')
  assert.equal(miles.base, 'rook')
  assert.equal(people[0].id, 'rook')
  assert.ok(recordLooks.person.includes('spidermiles'))
  const set = outfit(miles.outfit)
  assert.ok(set)
  assert.equal(set.lining, 0xd90429)
  assert.ok(set.jacket < 0x202028)
})

test('Spidermiles look has a mask shell and expressive lenses', () => {
  const look = looks.spidermiles
  for (const key of ['face','hair','skin','portrait']) assert.ok(look[key], key)
  assert.equal(look.skin, 0x0b0b10)
  assert.match(look.portrait, /look\.z/) // blink
  assert.match(look.portrait, /motion\.w/) // narrow at speed
  assert.match(look.portrait, /vec3\(\.42,\.015,\.045\)/) // red trim
})

// Ctrl while holding W spun the character through a 360 roll: Ctrl is
// bound to dive, and a dive pressed while running forward is the ground
// roll. Ctrl with a movement key is a browser/OS chord (Ctrl+W closes
// the tab), never a game action, in either press order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isCtrlChord } from '../src/game/input/chord.js'

test('Ctrl pressed while movement is held is a chord, not a dive', () => {
  // W held, then Ctrl: the reported spin.
  assert.equal(isCtrlChord('ControlLeft', true, true), true)
  assert.equal(isCtrlChord('ControlRight', true, true), true)
})

test('a key pressed under Ctrl is a chord, not a game action', () => {
  // Ctrl held, then W (and its auto-repeats, which also carry ctrlKey).
  assert.equal(isCtrlChord('KeyW', true, false), true)
  assert.equal(isCtrlChord('KeyW', true, true), true)
  // Browser shortcuts and other actions under Ctrl stay the browser's.
  assert.equal(isCtrlChord('KeyR', true, false), true)
  assert.equal(isCtrlChord('KeyE', true, false), true)
  assert.equal(isCtrlChord('Space', true, false), true)
})

test('Ctrl alone still dives, and Q still dives with movement held', () => {
  assert.equal(isCtrlChord('ControlLeft', true, false), false)
  assert.equal(isCtrlChord('ControlRight', true, false), false)
  assert.equal(isCtrlChord('KeyQ', false, true), false)
  assert.equal(isCtrlChord('KeyW', false, false), false)
})

test('controls.js honours the chord without stranding held keys', () => {
  const controls = readFileSync(new URL('../src/game/controls.js', import.meta.url), 'utf8')
  assert.match(controls, /import \{ isCtrlChord \} from '\.\/input\/chord\.js'/)
  assert.match(controls, /if \(isCtrlChord\(code, e\.ctrlKey, keys\.size > 0\)\) \{/)
  // Forming the chord cancels a dive Ctrl started on its own.
  assert.match(controls, /held\.dive\.set\('ControlLeft', false\)/)
  assert.match(controls, /held\.dive\.set\('ControlRight', false\)/)
  // A movement key in the chord still counts as held, in either order,
  // so releasing Ctrl cannot strand it...
  assert.match(controls, /if \(!state\.paused && directions\.has\(code\)\) keys\.add\(code\)/)
  // ...and keyup clears keys and actions unconditionally, Ctrl or not,
  // so no key can stick down after the chord.
  assert.match(controls, /if \(e\.type === 'keyup'\) \{\s+keys\.delete\(code\)[\s\S]{0,120}held\[actions\[code\]\]\?\.set\(code, false\)/)
  // The bindings themselves are unchanged: Q and Ctrl dive, W moves.
  assert.match(controls, /KeyQ:'dive', ControlLeft:'dive', ControlRight:'dive'/)
})

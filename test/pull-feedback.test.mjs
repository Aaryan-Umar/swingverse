// The timed pull's feedback. Measured before this: a perfect pull
// submitted byte-identical audio to no pull at all, rumbled nothing
// (it changes neither mode nor move), and widened the field by at
// most 2.4 degrees -- a weak pull and a perfect one felt the same.
// Now the reel answers in sound and under the thumb, scaled by the
// pull's quality. Physics is untouched: strand.js still decides
// quality and spends the pull exactly as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createScene} from '../src/sound/scene.js'
import {gamepad} from '../src/game/input/gamepad.js'

// One held swing, already a second old so no cast transient fires;
// the pull lands on tick 2 (pullAge falls back to 0, as strand.js
// leaves it) and ages from there. vy stays positive so the bottom
// swoop cannot add its own whip. Returns the loudest level and the
// rate submitted per clip, and how many spool voices were started.
function swingAudio({quality = null, fp = 0, ticks = 8, secondAt = -1} = {}) {
  const cue = createScene(), loudest = new Map(), rates = new Map()
  const spoolVoices = new Set()
  for (let i = 0; i < ticks; i++) {
    const state = {t:1+i/60, x:0, y:40, z:0, yaw:0, wind:.5, hand:1, fp,
      mode:'swing', speed:34, vy:2, tension:.9, age:1+i/60}
    if (quality !== null) {
      const at = secondAt >= 0 && i >= secondAt ? secondAt : 2
      state.pullQuality = quality
      state.pullAge = i < 2 ? 9 : (i-at)/60
    }
    cue(state, (id, name, at, rate, loop, left, right) => {
      const level = Math.hypot(left, right)
      if (level > (loudest.get(name) ?? 0)) {
        loudest.set(name, level); rates.set(name, rate)
      }
      if (name === 'spool') spoolVoices.add(id)
    })
  }
  return {loudest, rates, spoolVoices}
}

test('a timed pull is audible, and better timing is louder and tighter', () => {
  const none = swingAudio()
  assert.equal(none.loudest.get('spool') ?? 0, 0, 'no pull, no reel')
  assert.equal(none.loudest.get('whip') ?? 0, 0, 'no pull, no whip')
  const weak = swingAudio({quality:.15})
  const perfect = swingAudio({quality:.95})
  for (const clip of ['spool', 'whip']) {
    assert.ok(weak.loudest.get(clip) > 0, clip+' answers a weak pull')
    assert.ok(perfect.loudest.get(clip) > weak.loudest.get(clip)*1.8,
      `${clip} perfect ${perfect.loudest.get(clip)} vs weak ${weak.loudest.get(clip)}`)
    assert.ok(perfect.rates.get(clip) > weak.rates.get(clip),
      clip+' rate rises with quality')
  }
  // Prominent, but under the cast snap (.44) it shares the sheet with.
  assert.ok(perfect.loudest.get('spool') < .44,
    'perfect spool under the cast snap: '+perfect.loudest.get('spool'))
})

test('the pull sound fires once per pull, never for an unspent tap', () => {
  const once = swingAudio({quality:.9, ticks:30})
  assert.equal(once.spoolVoices.size, 1, 'one reel voice over 30 ticks')
  const twice = swingAudio({quality:.9, ticks:40, secondAt:25})
  assert.equal(twice.spoolVoices.size, 2, 'the next catch pulls again')
  // strand.js does not spend a tap under .12 and never resets
  // pullAge for one; the cue sheet keeps the same floor regardless.
  const unspent = swingAudio({quality:.1})
  assert.equal(unspent.loudest.get('spool') ?? 0, 0)
})

test('first person hears the pull at the ear, like the cast', () => {
  const tp = swingAudio({quality:.95})
  const fp = swingAudio({quality:.95, fp:1})
  const ratio = fp.loudest.get('spool')/tp.loudest.get('spool')
  assert.ok(Math.abs(ratio-1.3) < .02, 'nearCast boost: '+ratio)
})

test('the listener is told about the pull', () => {
  const play = readFileSync(new URL('../src/game/play.js', import.meta.url), 'utf8')
  assert.match(play, /pullQuality:motor\.action\.pullQuality/)
  assert.match(play, /pullAge:motor\.action\.pullAge/)
})

function padRig() {
  const listeners = new Map(), effects = []
  const saved = {window:globalThis.window, raf:globalThis.requestAnimationFrame,
    cancel:globalThis.cancelAnimationFrame,
    navigator:Object.getOwnPropertyDescriptor(globalThis, 'navigator')}
  globalThis.window = {}
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  const device = {index:0, connected:true, mapping:'standard', axes:[0,0,0,0],
    buttons:[], vibrationActuator:{playEffect(type, params) {
      effects.push({type, ...params}); return Promise.resolve('complete') }}}
  Object.defineProperty(globalThis, 'navigator',
    {configurable:true, value:{getGamepads:() => [device]}})
  const held = {jump:{set(){}}, grip:{set(){}}, dive:{set(){}}}
  const pad = gamepad((target, type, fn) => listeners.set(type, fn),
    {paused:false, haptics:true}, held,
    {device:'gamepad', activity(){}, unplug(){}, navigate(){}}, () => {})
  listeners.get('gamepadconnected')({gamepad:device})
  return {pad, effects, done() {
    pad.dispose()
    globalThis.window = saved.window
    globalThis.requestAnimationFrame = saved.raf
    globalThis.cancelAnimationFrame = saved.cancel
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator)
    else delete globalThis.navigator
  }}
}

test('the pad rumbles for a timed pull, scaled by its quality, once', () => {
  const {pad, effects, done} = padRig()
  try {
    const swing = pull => pad.feel({mode:'swing', move:null, impact:0, ...pull})
    // A stale pull age first seen mid-swing is not a fresh pull.
    swing({pullAge:9, pullQuality:.95})
    assert.equal(effects.length, 1, 'the catch itself rumbles, the stale pull does not')
    const weakAt = effects.length
    swing({pullAge:0, pullQuality:.15})
    assert.equal(effects.length, weakAt+1, 'a weak pull ticks')
    swing({pullAge:1/60, pullQuality:.15})
    swing({pullAge:2/60, pullQuality:.15})
    assert.equal(effects.length, weakAt+1, 'and only once')
    swing({pullAge:5, pullQuality:.15})
    swing({pullAge:0, pullQuality:.95})
    assert.equal(effects.length, weakAt+2, 'the next catch pulls again')
    const weak = effects[weakAt], perfect = effects[weakAt+1]
    assert.ok(perfect.strongMagnitude > weak.strongMagnitude*2,
      `strong ${perfect.strongMagnitude} vs ${weak.strongMagnitude}`)
    assert.ok(perfect.weakMagnitude > weak.weakMagnitude)
    assert.ok(perfect.duration > weak.duration)
    // An unspent tap (quality under the strand floor) stays silent,
    // as does a pull age reset outside a swing.
    swing({pullAge:5, pullQuality:.95})
    swing({pullAge:0, pullQuality:.1})
    pad.feel({mode:'air', move:null, impact:0, pullAge:0, pullQuality:.95})
    assert.equal(effects.length, weakAt+2)
  } finally { done() }
})

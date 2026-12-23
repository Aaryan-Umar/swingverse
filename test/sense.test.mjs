// The camera's settings on the Controls page: invert the vertical look, and
// a speed for every look, kept in this browser. Untouched, the look is the
// game's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lookSettings, speedOf, SLOWEST, FASTEST } from '../src/game/input/sense.js'
import { camera, markup, times } from '../src/game/input/guide.js'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
const store = (kept = new Map()) => () =>
  ({getItem:k=>kept.get(k)??null, setItem:(k,v)=>kept.set(k,String(v)), removeItem:k=>kept.delete(k)})
const look = () => ({dx:.012, dy:-.008, zoom:.5, pointer:{dx:.01, dy:-.006}, locked:true})

test('untouched, the settings are the game\'s own and leave every look as it came',()=>{
  const sense = lookSettings(store())
  assert.equal(sense.invert,false)
  assert.equal(sense.speed,1)
  const delta = look(), before = structuredClone(delta)
  assert.equal(sense.apply(delta),delta)
  assert.deepEqual(delta,before)
  assert.equal(delta.pointer,delta.pointer)
  // Nothing is written for a player who never touches them.
  const kept = new Map()
  lookSettings(store(kept))
  assert.equal(kept.size,0)
  // The look's own rates are the game's as they were.
  const pointers = read('src/game/input/pointers.js'), controls = read('src/game/controls.js')
  assert.match(pointers,/dx -= turn\.dx \* \.0026\n\s*dy \+= turn\.dy \* \.00225/)
  assert.match(pointers,/\(mouse \? \.0026 : \.008\)[^]*\(mouse \? \.00225 : \.0056\)/)
  assert.match(controls,/turn\.x \* 2\.35 \+ pad\.dx/)
  assert.match(controls,/turn\.y \* 1\.38 \+ pad\.dy/)
  // And the one look every device reaches the view by goes through them.
  assert.match(controls,/return config\.sense \? config\.sense\.apply\(delta\) : delta/)
  const main = read('src/main.js')
  assert.match(main,/sense=lookSettings\(\)/)
  assert.match(main,/^\s*sense,$/m)
})

test('inverted, the vertical look turns the other way, the pointer\'s share with it',()=>{
  const sense = lookSettings(store())
  sense.setInvert(true)
  const delta = sense.apply(look())
  assert.equal(delta.dx,.012)
  assert.equal(delta.dy,.008)
  assert.deepEqual(delta.pointer,{dx:.01, dy:.006})
  assert.equal(delta.zoom,.5)
  assert.equal(delta.locked,true)
  sense.setInvert(false)
  assert.deepEqual(sense.apply(look()),look())
})

test('the speed scales the look both ways, and the zoom not at all',()=>{
  const sense = lookSettings(store())
  sense.setSpeed(2)
  let delta = sense.apply(look())
  assert.equal(delta.dx,.024)
  assert.equal(delta.dy,-.016)
  assert.deepEqual(delta.pointer,{dx:.02, dy:-.012})
  assert.equal(delta.zoom,.5)
  sense.setSpeed(.5)
  sense.setInvert(true)
  delta = sense.apply(look())
  assert.equal(delta.dx,.006)
  assert.equal(delta.dy,.004)
  assert.deepEqual(delta.pointer,{dx:.005, dy:.003})
  // Within the slider's ends, on its steps; anything unreadable is 1.
  assert.equal(speedOf(99),FASTEST)
  assert.equal(speedOf(0),SLOWEST)
  assert.equal(speedOf('1.27'),1.25)
  for (const odd of [null,'','x',NaN,Infinity,undefined]) assert.equal(speedOf(odd),1)
})

test('the browser keeps them, and forgets them back at the game\'s own',()=>{
  const kept = new Map(), storage = store(kept)
  const sense = lookSettings(storage)
  sense.setInvert(true)
  sense.setSpeed('1.5')
  assert.equal(kept.get('swing-invert-y'),'on')
  assert.equal(kept.get('swing-look-speed'),'1.5')
  const again = lookSettings(storage)
  assert.equal(again.invert,true)
  assert.equal(again.speed,1.5)
  again.setInvert(false)
  again.setSpeed(1)
  assert.equal(kept.size,0)
  // A kept speed out of range or broken reads as its nearest, or 1.
  kept.set('swing-look-speed','12')
  assert.equal(lookSettings(storage).speed,FASTEST)
  kept.set('swing-look-speed','fast')
  assert.equal(lookSettings(storage).speed,1)
  // Without storage they still work, for this page.
  const bare = lookSettings(()=>{ throw new Error('blocked') })
  assert.equal(bare.speed,1)
  bare.setSpeed(2)
  bare.setInvert(true)
  assert.equal(bare.speed,2)
  assert.equal(bare.invert,true)
})

test('the Controls page shows them under the list: a switch and a slider that say their state',()=>{
  const html = camera({invert:false, speed:1})
  assert.match(html,/<h3 id="camera-title">Camera<\/h3>/)
  assert.match(html,/data-act="invert" aria-pressed="false" aria-labelledby="invert-label">Off</)
  assert.match(html,/<label for="look-speed">Look speed<\/label>/)
  assert.match(html,new RegExp(`type="range" id="look-speed" data-act="speed" min="${SLOWEST}" max="${FASTEST}" step="0.05" value="1" aria-valuetext="1×"`))
  assert.match(camera({invert:true, speed:1.75}),/aria-pressed="true"[^>]*>On<[^]*value="1.75" aria-valuetext="1.75×"/)
  assert.equal(times(.25),'0.25×')
  for (const device of ['keyboard','touch','gamepad'])
    assert.match(markup(device,false,{invert:false, speed:1}),/<\/div><section class="camera"/)
  assert.doesNotMatch(markup('keyboard'),/class="camera"/)
  const guide = read('src/game/input/guide.js')
  assert.match(guide,/sense\.setSpeed\(e\.target\.value\)/)
  assert.match(guide,/sense\.setInvert\(!sense\.invert\)/)
  assert.match(read('src/main.js'),/controlsPanel\(\{device:\(\)=>ui\.device,sense:cameraSettings\}\)/)
  // First person's own settings ride along when they are given.
  const fp = camera({invert:false, speed:1, view:'first', fpFov:82, fpSensitivity:1.25, fpBob:false})
  assert.match(fp,/data-act="view" aria-pressed="true"[^>]*>On</)
  assert.match(fp,/id="fp-fov" data-act="fpFov" min="60" max="100" step="1" value="82" aria-valuetext="82 degrees"/)
  assert.match(fp,/id="fp-sensitivity" data-act="fpSensitivity" min="\.4" max="2" step="\.05" value="1.25" aria-valuetext="1.25×"/)
  assert.match(fp,/data-act="fpBob" aria-pressed="false"[^>]*>Off</)
  assert.doesNotMatch(html,/fp-fov/)
})

// The pause menu from the keyboard: Tab is the leaderboard, so forward
// Tab never walks the card and only Shift+Tab moved focus, backwards.
// The arrows now take the gamepad D-pad's steps on the main page and
// its panels (input/menu-nav.js, wired in controls.js), while the big
// map, the race card, a field being typed in and modified arrows keep
// theirs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { menuStep } from '../src/game/input/menu-nav.js'
import { GUIDE } from '../src/game/input/guide.js'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
const onMenu = {paused:true, viewing:'menu'}

test('paused on the main page or a panel, the arrows take the D-pad steps',()=>{
  for (const viewing of ['menu','panel']) {
    assert.equal(menuStep('ArrowLeft',{paused:true,viewing}),-1,viewing)
    assert.equal(menuStep('ArrowRight',{paused:true,viewing}),1,viewing)
    assert.equal(menuStep('ArrowUp',{paused:true,viewing}),-2,viewing)
    assert.equal(menuStep('ArrowDown',{paused:true,viewing}),2,viewing)
  }
  // The same steps gamepad.js sends for the bare D-pad while paused.
  const pad = read('src/game/input/gamepad.js')
  for (const step of [-2,2,-1,1])
    assert(pad.includes('ui.navigate('+step+')'),'D-pad step '+step)
})

test('the arrows stay with the view or field that owns them',()=>{
  // Not paused: the arrows look (dances.js), they do not walk a menu.
  assert.equal(menuStep('ArrowDown',{paused:false,viewing:null}),null)
  // The big map's arrows pan it; the race card's belong to its name
  // field and list. Neither is walked as the menu.
  for (const viewing of ['atlas','race',null,undefined])
    assert.equal(menuStep('ArrowDown',{paused:true,viewing}),null,String(viewing))
  // Typing (a text field, slider or select) and a browser/OS chord
  // keep their arrows.
  assert.equal(menuStep('ArrowLeft',{...onMenu,typing:true}),null)
  assert.equal(menuStep('ArrowLeft',{...onMenu,modified:true}),null)
  // Nothing else is a step: WASD and the shortcuts keep their jobs.
  for (const code of ['KeyW','KeyA','KeyS','KeyD','Tab','Enter','Space','Escape','Home','End'])
    assert.equal(menuStep(code,onMenu),null,code)
})

test('controls.js walks the menu on an arrow, after pages that claim it',()=>{
  const controls = read('src/game/controls.js')
  assert.match(controls,/import \{ menuStep \} from '\.\/input\/menu-nav\.js'/)
  assert.match(controls,/const step = menuStep\(code, \{paused:state\.paused, viewing:ui\.viewing, typing,\s+modified:e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey\}\)/)
  assert.match(controls,/if \(step\) \{\s+e\.preventDefault\(\)\s+ui\.activity\('keys'\)\s+ui\.navigate\(step\)\s+return\s+\}/)
  // After the typing/defaultPrevented guard, so a page that claimed
  // the arrow (the Customizer stops it, the radio dial prevents it)
  // is never walked over; before the repeat guard, so holding an
  // arrow keeps walking as holding the D-pad does.
  const at = needle => controls.indexOf(needle)
  assert(at('if (e.defaultPrevented || typing) return') < at('const step = menuStep'))
  assert(at('const step = menuStep') < at('if (e.repeat'))
  // Tab is still the leaderboard, not focus: that is why this exists.
  assert.match(controls,/if \(code === 'Tab' && !e\.shiftKey[^)]*\) \{\s+e\.preventDefault\(\)/)
})

test('the Controls page says the arrows walk the pause menu',()=>{
  const rows = GUIDE.keyboard.rows
  assert.deepEqual(rows.find(r=>r[0].startsWith('Pause menu:'))?.slice(1),['← → ↑ ↓'])
  // Next to Pause itself, whose keys are unchanged.
  const at = what => rows.findIndex(r=>r[0] === what)
  assert.equal(at('Pause'),rows.findIndex(r=>r[0].startsWith('Pause menu:'))+1)
  assert.deepEqual(rows[at('Pause')].slice(1),['Esc','P','/'])
})

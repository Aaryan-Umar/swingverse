// HUD visibility: hiding the HUD (H / gamepad chord) and pausing step
// back the corner map and the overlay, and must step back every
// body-level plate, prompt, toast, banner and chip too. Those live
// outside .ink-controls (expansion/, hud.js) painting their own inline
// display, so they used to survive both: first the health and XP
// plates, then the combat plate, subway and inspection prompts and
// the progression toasts were found still up over the clean screen.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

// Every informational HUD piece the one rule in controls.css hides,
// with the file that creates it under that id. Renaming either side
// alone fails here instead of silently bringing the piece back over
// the hidden HUD / pause card.
const HIDDEN = {
  'expansion-health':'src/expansion/index.js',
  'expansion-damage':'src/expansion/index.js',
  'progression-hud':'src/expansion/progress.js',
  'expansion-combat':'src/expansion/combat.js',
  'expansion-hitmark':'src/expansion/combat.js',
  'expansion-subway':'src/expansion/subway.js',
  'expansion-inspection':'src/expansion/inspection.js',
  'progression-toasts':'src/expansion/progress.js',
  'progression-banner':'src/expansion/progress.js',
  'progression-prompt':'src/expansion/progress.js',
  'entry-guide':'src/hud.js',
  'release-chip':'src/hud.js',
  'made-with':'index.html',
}

function hiddenIds(css) {
  const rule = css.match(
    /^body:has\(\.ink-controls dialog\[open\],\.ink-controls\.hud-hidden\) :is\(([^)]*)\) \{display:none!important\}$/m)
  assert.ok(rule,'the one hide-HUD / pause rule is present')
  return rule[1].split(',').map(s=>s.trim().replace(/^#/,''))
}

test('hide-HUD and pause step back every body-level plate and toast',()=>{
  const overlay = read('src/game/input/overlay.js')
  const css = read('src/game/input/controls.css')
  // The hidden state is named on the overlay root whenever it changes,
  // so CSS outside the root can reach the plates.
  assert.match(overlay,/root\.classList\.toggle\('hud-hidden',!!state\.hide\)/)
  // One rule covers both states and exactly the pieces above, and
  // outranks the inline display they paint for themselves.
  assert.deepEqual(hiddenIds(css).sort(),Object.keys(HIDDEN).sort())
  for (const [id,path] of Object.entries(HIDDEN)) {
    const source = read(path)
    if (path.endsWith('.html'))
      assert.match(source,new RegExp(`id="${id}"`),`${id} in ${path}`)
    else
      assert.match(source,new RegExp(`\\.id\\s*=\\s*'${id}'`),`${id} in ${path}`)
  }
})

test('critical warnings and debug readouts stay exempt',()=>{
  const css = read('src/game/input/controls.css')
  const hidden = hiddenIds(css)
  // The spider-sense edge flash is a critical incoming-attack warning
  // with no plate or text; the course note carries loading/error
  // status whose silence would read as a hang; the debug readouts are
  // explicitly toggled on. None may join the hidden set by accident.
  assert.match(read('src/expansion/combat.js'),/sense\.id = 'expansion-sense'/)
  assert.match(read('src/game/courses/card.js'),/node\.className = 'ink-course-note'/)
  for (const id of ['expansion-sense','ink-course-note','dev-stats','frame-hud'])
    assert.ok(!hidden.includes(id),`${id} stays visible`)
  assert.ok(!css.includes('.ink-course-note {display:none'))
})

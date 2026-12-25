// The Controls page: every control the game binds, for each device, and
// nothing it does not bind.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GUIDE, DEVICES, markup, list } from '../src/game/input/guide.js'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
const keysOf = device => GUIDE[device].rows.flatMap(([,...keys])=>keys)
const row = (device, what) => GUIDE[device].rows.find(r=>r[0] === what)?.slice(1)

test('the keyboard page lists each key the game binds, and only those',()=>{
  const controls = read('src/game/controls.js')
  // The game's own bindings, as controls.js has them.
  for (const [code, said] of [['KeyP','P'],['Escape','Esc'],['KeyR','R'],['KeyV','V'],['KeyF','F'],['KeyB','B'],['KeyT','T'],['KeyH','H'],
    ['KeyM','M'],['KeyU','U'],['KeyG','G'],['KeyE','E'],['Space','Space'],['KeyQ','Q'],['ControlLeft','Ctrl'],['KeyC','C'],
    ['KeyX','X'],['KeyZ','Z'],['KeyY','Y'],['AltLeft','Alt'],['Digit1','1'],['Digit2','2'],['Digit3','3'],['Digit4','4']]) {
    assert.match(controls,new RegExp(code+"[:'\\s,]"),code)
    assert(keysOf('keyboard').includes(said),said)
  }
  assert.match(read('src/game/routes/plot.js'),/MAP_KEY = 'KeyN'/)
  assert.deepEqual(row('keyboard','Big map'),['N'])
  assert.deepEqual(row('keyboard','Radio on or off'),['M'])
  assert.deepEqual(row('keyboard','Move'),['W','A','S','D'])
  assert.deepEqual(row('keyboard','Swing (hold)'),['E'])
  assert.deepEqual(row('keyboard','Leaderboard'),['Tab'])
  assert.deepEqual(row('keyboard','Pause'),['Esc','P','/'])
  assert.match(controls,/Slash:'togglePause'/)
  // Mouse combat (captured) and hold-Web heal are listed as bound.
  assert.match(read('src/game/input/pointers.js'),/button === 0 \? 'attack' : 'webShot'/)
  assert.ok(GUIDE.keyboard.rows.some(([w,...k])=>/Focus heal/.test(w)&&k.includes('K hold / X+L')))
  assert.ok(GUIDE.touch.rows.some(([w,...k])=>/Focus heal/.test(w)&&k.some(x=>/Hold Web to heal/.test(x))))
  assert.deepEqual(row('gamepad','Focus heal (50 focus)'),['~Hold RB'])
  // Nothing bound that the game does not have.
  for (const key of keysOf('keyboard')) assert(!/^(K|L|J)$/.test(key),key)
})

test('the gamepad page follows the standard pad as gamepad.js reads it',()=>{
  const pad = read('src/game/input/gamepad.js')
  assert.match(pad,/held\.grip\.set\('pad',bits & RT\)/)
  assert.match(pad,/held\.jump\.set\('pad',\(bits & A\) && !lt\)/)
  assert.match(pad,/held\.dive\.set\('pad',\(bits & B\) && !lt\)/)
  assert.match(pad,/pad\.run = lt && !chord/)
  assert.match(pad,/if \(\(down & Y\) && !lt\) return invoke\('map'\)/)
  assert.match(pad,/invoke\('toggleView'\)/); assert.match(pad,/invoke\('reset'\)/)
  assert.match(pad,/held\.dodge\?\.set\('pad',\(bits & LS\) && !lt\)/)
  assert.match(pad,/if \(down & MENU\)/)
  assert.deepEqual(row('gamepad','Swing (hold) / Jump / Dive'),['RT','A','B'])
  assert.deepEqual(row('gamepad','Sprint / timed pull on a swing'),['LT'])
  assert.deepEqual(row('gamepad','Leaderboard'),['~LT+Menu'])
  assert.deepEqual(row('gamepad','Hide the HUD'),['~LT+click right stick'])
  assert.ok(GUIDE.gamepad.rows.some(([w,...k])=>/Big map/.test(w)&&k.includes('Y')))
  assert.deepEqual(row('gamepad','First / third person (tap) · Restart (hold)'),['~View tap / hold'])
  assert.ok(GUIDE.gamepad.rows.some(([w,...k])=>/Pause \/ menu/.test(w)&&k.includes('Menu')))
  assert.deepEqual(row('gamepad','Zoom (third person)'),['~Hold right stick + LB / RB'])
  // Bare LB/RB are crouch/web-shot; zoom only on the RS chord, so
  // crouching or webbing cannot drift the camera.
  assert.match(pad,/const zoomChord = !!\(bits & RS\)/)
  assert.match(pad,/pad\.zoom = zoomChord/)
  assert.match(pad,/pad\.crouch = !!\(bits & LB\) && !zoomChord && !lt/)
})

test('the touch page names the buttons on the screen and the gestures, no keys',()=>{
  const overlay = read('src/game/input/overlay.js')
  for (const [role,label] of [['jump','Jump'],['dive','Dive'],['grip','Hold and drag to swing'],
      ['attack','Attack'],['dodge','Dodge'],['webShot','Web-shot']])
    assert.match(overlay,new RegExp("touch\\('"+role+"','"+label+"'"))
  // Every touch button's role is a held button controls.js reads.
  const controls = read('src/game/controls.js')
  for (const role of ['attack','dodge','webShot'])
    assert.match(controls,new RegExp(role+' = button\\(\\)|'+role+','),role)
  // Core combat set only: no throw/gadget/trip buttons or rows.
  for (const role of ['throwProp','gadget','tripWeb'])
    assert(!overlay.includes(`touch('${role}'`),role+' button removed')
  for (const device of DEVICES)
    for (const [what] of GUIDE[device].rows)
      assert(!/throw|impact web|trip web|sweep|web-yank|meteor/i.test(what),
        device+': '+what)
  for (const what of ['Dodge (at the last moment: slow-mo, then Attack counters)',
      'Web-shot (webbed enemies take more damage; Attack web-strikes in)'])
    assert(GUIDE.touch.rows.some(([w])=>w===what),what)
  for (const key of keysOf('touch')) assert(key.startsWith('~'),key)
  assert(GUIDE.touch.rows.some(([what])=>what === 'Take a corner'))
})

test('the page: a tab for each device, the one in use chosen, its list a table of what and how',()=>{
  assert.deepEqual(DEVICES,['keyboard','touch','gamepad'])
  const html = markup('touch',true)
  assert.match(html,/<h2 id="controls-title">Controls<\/h2>/)
  // Straight from play an X alone; from the menu Back alone.
  assert.doesNotMatch(html,/data-act="back"/)
  assert.match(html,/data-act="close"/)
  assert.doesNotMatch(markup('touch',false),/data-act="close"/)
  assert.match(markup('touch',false),/data-act="back"/)
  assert.match(html,/role="tablist" aria-label="Device"/)
  assert.match(html,/data-device="touch" aria-selected="true"/)
  assert.match(html,/data-device="keyboard" aria-selected="false"/)
  assert.match(list('keyboard'),/<dt>Radio on or off<\/dt><dd><kbd>M<\/kbd><\/dd>/)
  assert.match(list('keyboard'),/<dt>Pause<\/dt><dd><kbd>Esc<\/kbd><i>or<\/i><kbd>P<\/kbd><i>or<\/i><kbd>\/<\/kbd><\/dd>/)
  assert.match(list('touch'),/<dt>Big map<\/dt><dd><span>Tap the map<\/span><\/dd>/)
  // Offered to the menu, opened on the device in use.
  assert.match(read('src/main.js'),/ui\.menu\.offer\(controlsPanel\(\{device:\(\)=>ui\.device,sense:cameraSettings\}\),'controls'\)/)
  assert.deepEqual(row('keyboard','First / third person'),['V'])
  assert.deepEqual(row('keyboard','Restart'),['R'])
  assert.deepEqual(row('gamepad','First / third person (tap) · Restart (hold)'),['~View tap / hold'])
})

test('the Map page: View map and the Course Builder, then every course; the course button opens it',()=>{
  const live = read('src/game/live.js'), main = read('src/main.js')
  const page = live.slice(live.indexOf('export function mapPanel'))
  assert.match(page,/data-act="view" aria-keyshortcuts="N">\$\{icon\('map'\)\}<span>View map<\/span><kbd>N<\/kbd>/)
  assert.match(page,/data-act="make">\$\{icon\('brick'\)\}<span>Course Builder<\/span>/)
  assert(page.indexOf('data-act="view"') < page.indexOf('<h3>Main courses</h3>'))
  // The community's part holds its place while its script is on its way,
  // as the picker paints it first, so nothing moves as it arrives.
  assert.match(page,/<div class="community"><h3>Community courses<\/h3><p class="note">Loading…<\/p><\/div><\/div>/)
  assert.match(read('src/game/courses/pick.js'),/cell\('h3','','Community courses'\)\][\s\S]*?cell\('p','note','Loading…'\)/)
  assert.match(main,/ui\.menu\.offer\(mapPanel\(/)
  assert.match(main,/look:\(\)=>actions\.look\(\)/)
  // View map opens the big map from the page, and closing it returns there.
  assert.match(main,/chart\.open\('map'\)/)
  assert.match(main,/if\(from==='map'\)ui\.menu\.openPanel\('menu','map'\)/)
  // The community's list no longer has its own way to the builder.
  assert.doesNotMatch(read('src/game/courses/pick.js'),/Make a course/)
})

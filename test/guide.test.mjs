// The Controls page: every control the game binds, for each device, and
// nothing it does not bind.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GUIDE, DEVICES, markup, list, camera } from '../src/game/input/guide.js'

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
  assert.deepEqual(row('gamepad','Sprint · timed pull: tap LT at the swing low point, once per swing (too early or late is not spent — tap again)'),['LT'])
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
  // Crouch is LB even with LT held (pressed second, it slides); LB
  // held before LT is the strafe instead (gamepad.js lbStrafe).
  assert.match(pad,/pad\.crouch = !!\(bits & LB\) && !zoomChord && !lbStrafe/)
  assert.deepEqual(row('gamepad','Crouch (hold, tap to latch; sprinting, then LB, slides)'),['LB'])
  assert.deepEqual(row('gamepad','Walk toggle · Strafe facing (hold LB, then LT)'),
    ['~LT+click left stick · LB then LT'])
  // The radio (keyboard M/U) and the customizer are findable on a
  // pad, and the map row matches the map's own help line (plot.js).
  assert.match(pad,/invoke\('openRadio'\)/); assert.match(pad,/invoke\('toggleMusic'\)/)
  assert.ok(GUIDE.gamepad.rows.some(([w])=>/Radio tuner \(LT\+D-pad/.test(w)))
  assert.deepEqual(row('gamepad','Customizer: suits, characters, extras (LB/RB tabs, X turns the preview)'),
    ['~Menu, then Customizer'])
  assert.ok(GUIDE.keyboard.rows.some(([w])=>/^Customizer:/.test(w)))
  assert.ok(GUIDE.touch.rows.some(([w])=>/^Customizer:/.test(w)))
  assert.ok(GUIDE.touch.rows.some(([w])=>/^Radio tuner/.test(w)))
  assert.match(read('src/game/routes/plot.js'),/LB\/RB zoom · B\/Y close/)
  assert.ok(GUIDE.gamepad.rows.some(([w,...k])=>/LB\/RB zoom/.test(w)&&/B\/Y close/.test(w)&&k.includes('Y')))
  // The in-play cue strip names sprint and the FP toggle on a pad,
  // and X (step 4) does nothing on a menu page with no X job.
  const overlay = read('src/game/input/overlay.js')
  assert.match(overlay,/\$\{key\('LT'\)\} Sprint/)
  assert.match(overlay,/\$\{key\('View'\)\} First \/ third person/)
  assert.match(overlay,/if \(Math\.abs\(step\) === 4\) return/)
})

test('the touch page names the buttons on the screen and the gestures, no keys',()=>{
  const overlay = read('src/game/input/overlay.js')
  for (const [role,label] of [['jump','Jump'],['dive','Dive'],['grip','Hold and drag to swing'],
      ['attack','Attack'],['dodge','Dodge'],['webShot','Web-shot'],
      ['crouch','Crouch: hold, tap to latch; while running, tap to slide'],
      ['walk','Walk: tap to toggle slow walking on or off'],
      ['flipFront','Front flip: queue it on a swing, flip now in the air; on the ground, face the checkpoint'],
      ['flipBack','Back flip: queue it on a swing, flip now in the air; on the ground, hood up or down']])
    assert.match(overlay,new RegExp("touch\\('"+role+"','"+label+"'"))
  // Every touch button also shows its name, as the guide calls it
  // (Jump/Dive/Swing/Attack/Dodge/Web buttons): the combat three were
  // labelled so a first crime teaches itself, the core three were
  // icon-only, Swing's mark the least readable of the six.
  for (const [role,shown] of [['jump','Jump'],['dive','Dive'],['grip','Swing'],
      ['attack','Attack'],['dodge','Dodge'],['webShot','Web'],
      ['flipFront','Front flip'],['flipBack','Back flip'],
      ['crouch','Crouch'],['walk','Walk']])
    assert.match(overlay,new RegExp("touch\\('"+role+"','[^']+','"+shown+"'(?:,true)?\\)"),role+' label')
  // The label follows the mark, so neither the swing-aim lookup nor
  // the mark's size may key on :last-child (that left labelled marks
  // at 21px, and would find no swing mark at all).
  assert.match(overlay,/\[data-hold="grip"\] svg:not\(\.rim\)/)
  assert.match(read('src/game/input/controls.css'),
    /\.play button svg:not\(\.rim\) \{width:53%;height:53%\}/)
  // Every touch button's role is a held button controls.js reads.
  const controls = read('src/game/controls.js')
  for (const role of ['attack','dodge','webShot','flipFront','flipBack','crouch','walk'])
    assert.match(controls,new RegExp(role+' = button\\(\\)|'+role+'[:,]'),role)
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

test('every device page says how to enter first person, switch FP cam, and fight',()=>{
  // First person itself, per device.
  assert.deepEqual(row('keyboard','First / third person'),['V'])
  assert.deepEqual(row('touch','First / third person'),['~Pause, then View (First/Third)'])
  assert.deepEqual(row('gamepad','First / third person (tap) · Restart (hold)'),['~View tap / hold'])
  // FP cam switching was on no page: A/B/C live in Pause Settings,
  // and the difference only shows in first person.
  const fpCam = 'First-person camera: A Body / B VR wide / C Bodycam (compare in first person)'
  assert.deepEqual(row('keyboard',fpCam),['~Pause, then Settings, then FP cam'])
  assert.deepEqual(row('touch',fpCam),['~Pause, then Settings, then FP cam'])
  assert.deepEqual(row('gamepad',fpCam),['~Menu, then Settings, then FP cam'])
  // The Camera section under every tab says the same, for all three
  // devices (it used to name V alone, useless on touch/gamepad).
  const note = camera({view:'first',fpFov:75,fpSensitivity:1,fpBob:true})
  assert.match(note,/V \(keyboard\), Pause then View \(touch\), or a View tap \(gamepad\)/)
  assert.match(note,/FP cam in Pause Settings cycles A Body, B VR wide and C Bodycam/)
  assert.match(note,/change it while in first person to compare/)
  // Combat core set per device: combo, launcher/finisher, air combo,
  // ground pound, web-shot, perfect-dodge counter, focus heal.
  const said = device => GUIDE[device].rows.map(r=>r.join(' ')).join('\n')
  for (const device of DEVICES) {
    assert.match(said(device),/3-hit combo/,device)
    assert.match(said(device),/launch/,device)
    assert.match(said(device),/finisher at full focus|hold to launch\/finish|launch or finish/,device)
    assert.match(said(device),/air combo/,device)
    assert.match(said(device),/ground-pound/,device)
    assert.match(said(device),/[Ww]eb-shot/,device)
    assert.match(said(device),/perfect dodge|last moment/,device)
    assert.match(said(device),/counter/,device)
    assert.match(said(device),/Focus heal/,device)
  }
  // The actual inputs, not just the moves: J/K/L + mouse, the touch
  // buttons, X/RB/left-stick click (touch/gamepad have no heavy
  // button, so holding attack is their launcher/finisher).
  assert.match(said('keyboard'),/J \/ K \/ L/)
  assert.match(said('keyboard'),/Left mouse attack \/ right mouse web-shot/)
  assert.match(said('keyboard'),/J hold \/ L/)
  assert.match(said('touch'),/Attack button/)
  assert.match(said('touch'),/Web button/)
  assert.match(said('touch'),/Dodge button/)
  assert.match(said('gamepad'),/hold X to launch/)
  assert.deepEqual(row('gamepad','Web-shot (webbed enemies take more damage; X web-strikes in)'),['RB'])
  assert.match(said('gamepad'),/Click the left stick/)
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

test('every device page says how to enter landmarks and ride trains',()=>{
  // Nathan could not find how to enter/ride: the answer must not
  // live only on the keyboard tab.
  for (const device of DEVICES) {
    const note = GUIDE[device].note
    assert.match(note,/explorable landmarks/,device)
    assert.match(note,/glowing street door at ground level/,device)
    assert.match(note,/SUBWAY signs/,device)
    assert.match(note,/walk down the stairs/,device)
    assert.match(note,/board a stopped K line train/,device)
    assert.match(note,/Harbor/,device)
  }
  assert.match(GUIDE.keyboard.note,/with Space/)
  assert.match(GUIDE.touch.note,/Jump button/)
  assert.match(GUIDE.gamepad.note,/train with A/)
})

test('every device page says how to capture and copy a Dev freeze log',()=>{
  // Freeze log is hidden until Dev mode is on, and frame hitches are
  // only captured from then on: the Controls page must name the
  // whole path, in the order it has to happen, on every tab.
  const what = 'Dev freeze capture: enable Dev mode before reproducing a freeze, then copy its log'
  assert.deepEqual(row('keyboard',what),
    ['~Pause, then Settings, then Dev mode, then Freeze log'])
  assert.deepEqual(row('touch',what),
    ['~Pause, then Settings, then Dev mode, then Freeze log'])
  assert.deepEqual(row('gamepad',what),
    ['~Menu, then Settings, then Dev mode, then Freeze log'])
  // The names in the guide are the pause Settings tiles themselves.
  const menu = read('src/game/input/menu.js')
  assert.match(menu,/name:'Dev mode'/)
  assert.match(menu,/name:'Freeze log'[^}]*onlyDev:true/)
})

test('every device page says how to reach the Dev Stats overlay and Anim lab',()=>{
  // Stats and Anim lab are hidden until Dev mode is on, like Freeze
  // log, and had no Controls row on any tab: the whole path, the
  // cycle order and the Dev-off behaviour must be named on each.
  const stats = 'Dev Stats overlay: FPS, frame times, memory and renderer load (Dev mode on)'
  const anim = 'Dev Anim lab: cycle animation source Best mix → Mixamo → SupaVoxel → Stride (Dev mode off always plays Best mix)'
  const freeze = 'Dev freeze capture: enable Dev mode before reproducing a freeze, then copy its log'
  for (const device of DEVICES) {
    const open = device === 'gamepad' ? 'Menu' : 'Pause'
    assert.deepEqual(row(device,stats),
      [`~${open}, then Settings, then Dev mode, then Stats`],device)
    assert.deepEqual(row(device,anim),
      [`~${open}, then Settings, then Dev mode, then Anim lab`],device)
    // Grouped with Freeze log, in the Settings tiles' own order.
    const whats = GUIDE[device].rows.map(([what])=>what)
    assert.equal(whats.indexOf(stats),whats.indexOf(freeze)+1,device)
    assert.equal(whats.indexOf(anim),whats.indexOf(stats)+1,device)
    // Rendered on the page, not just held in the data.
    assert.match(list(device),/Dev Stats overlay/,device)
    assert.match(list(device),/Dev Anim lab/,device)
  }
  // The names and order in the guide are the pause Settings tiles
  // themselves, both Dev-only.
  const menu = read('src/game/input/menu.js')
  assert.match(menu,/name:'Stats', label:'Stats overlay, FPS, memory and renderer load', onlyDev:true/)
  assert.match(menu,/name:'Anim lab', label:'Animation lab, tap to cycle best mix, Mixamo, SupaVoxel and Stride', onlyDev:true/)
  assert(menu.indexOf("name:'Freeze log'") < menu.indexOf("name:'Stats'"))
  assert(menu.indexOf("name:'Stats'") < menu.indexOf("name:'Anim lab'"))
  // The cycle order is settings.js's, and both actions refuse to
  // run with Dev mode off; turning it off drops the overlay and
  // forces the Best mix back on, as the rows say.
  assert.match(read('src/expansion/settings.js'),
    /ANIM_LABS = \['hybrid','mixamo','supavoxel','stride'\]/)
  const main = read('src/main.js')
  assert.match(main,/toggleDevStats\(\)\{if\(expansionSettings\.devMode\)/)
  assert.match(main,/cycleAnimLab\(\)\{if\(expansionSettings\.devMode\)\{expansionSettings\.cycle\('animLab'\)/)
  assert.match(main,/if\(expansionSettings\.devMode&&expansionSettings\.devStats&&!devStats\)/)
  assert.match(main,/setAnimSource\?\.\(expansionSettings\.devMode\?expansionSettings\.animLab:'hybrid'\)/)
})

test('every device page says how to reach Multiplayer, and touch the Leaderboard',()=>{
  // Multiplayer had a top-right pill and a pause tile but no Controls
  // row on any device, and touch had no Leaderboard row at all (no
  // Tab to press): the only touch path is the pause tile, unnamed.
  const what = 'Multiplayer: other players in the city, rooms and invites'
  assert.deepEqual(row('keyboard',what),
    ['~Pause, then Multiplayer (or the pill, top right)'])
  assert.deepEqual(row('touch',what),
    ['~Tap the people pill, top right (or Pause, then Multiplayer)'])
  assert.deepEqual(row('gamepad',what),['~Menu, then Multiplayer'])
  assert.deepEqual(row('touch','Leaderboard'),['~Pause, then Leaderboard'])
  // The names in the guide are the pause tiles and the pill themselves.
  const menu = read('src/game/input/menu.js')
  assert.match(menu,/tile\('crowd','Multiplayer','people'\)/)
  assert.match(menu,/button\('board','Leaderboard','trophy','Tab'\)/)
  assert.match(read('src/game/live.js'),/<span class="name">Multiplayer<\/span>/)
})

test('every device page says how to emote and dance, touch included',()=>{
  // Keyboard and gamepad always had rows; touch had neither an
  // emote/dance input nor a row naming one.
  assert.deepEqual(row('keyboard','Emotes (wave, point, selfie, thumbs up)'),['1','2','3','4'])
  assert.deepEqual(row('keyboard','Emote wheel (hold + WASD)'),['Y'])
  assert.deepEqual(row('keyboard','Dance, and change it'),['G','← →'])
  assert.deepEqual(row('gamepad','Emotes · Dance on/off (D-pad ←/→ switches dance)'),
    ['~D-pad · LT+Y'])
  assert.deepEqual(row('touch',
    'Emotes: wave, point, selfie, thumbs up in turn (stand still); while dancing, next dance'),
    ['~Emote button'])
  assert.deepEqual(row('touch','Dance on or off'),['~Dance button'])
  // The buttons the touch rows name are on the pad, labelled so.
  const overlay = read('src/game/input/overlay.js')
  assert.match(overlay,/touch\('emote','[^']+','Emote'\)/)
  assert.match(overlay,/touch\('dance','Dance on or off','Dance'\)/)
})

test('touch flips are labelled buttons wired like F and B',()=>{
  // Touch was the one device with no flip input: F/B and LT+A/B
  // queued a chosen flip, a phone could only take what a release
  // earned. The buttons are the same held flipFront/flipBack F/B
  // set, so pointers.js presses, slides and multi-touch (the other
  // thumb while Swing stays held) work on them unchanged, and
  // read() turns the press edge into input.flip front/back.
  const overlay = read('src/game/input/overlay.js')
  const pad = overlay.slice(overlay.indexOf('<div class="pad">'),overlay.indexOf('<div class="corner"'))
  assert.match(pad,/touch\('flipFront','Front flip:[^']+','Front flip'\)/)
  assert.match(pad,/touch\('flipBack','Back flip:[^']+','Back flip'\)/)
  const controls = read('src/game/controls.js')
  assert.match(controls,/KeyF:'flipFront', KeyB:'flipBack'/)
  assert.match(controls,/const held = \{jump, grip, dive, flipFront, flipBack,/)
  assert.match(controls,/flipNow = front && !flipFrontWas \? 'front' : backFlip && !flipBackWas \? 'back' : null/)
  assert.match(controls,/flip:flipNow/)
  // On the ground they keep F/B's old jobs, not a flip.
  assert.match(controls,/if \(flipNow && !config\.airborne\?\.\(\)\) \{\s*\n\s*invoke\(flipNow === 'front' \? 'face' : 'toggleHood'\)/)
  // A thumb press reaches the held button by its data-hold role,
  // and a screen-reader click presses it too.
  const pointers = read('src/game/input/pointers.js')
  assert.match(pointers,/held\[action\]\.set\(id,true\)/)
  assert.match(pointers,/held\[action\]\.set\('click',true\)/)
  // Their slots above Dodge/Emote, and marks to read them by.
  const css = read('src/game/input/controls.css')
  assert.match(css,/\[data-hold="flipFront"\] \{right:calc\(var\(--bx\) \+ 158px/)
  assert.match(css,/\[data-hold="flipBack"\] \{right:calc\(var\(--bx\) \+ 83px/)
  const ink = read('src/game/input/ink.js')
  assert.match(ink,/flipFront: '</); assert.match(ink,/flipBack: '</)
  // The guide names the buttons and the other-thumb queue.
  assert.match(GUIDE.touch.note,/Tap Front flip or Back flip with your other thumb while holding Swing/)
})

test('touch crouch and walk are labelled buttons wired like X and C',()=>{
  // Touch was the one device with no crouch or slow walk: X/C and
  // LB/LT+click crouched, latched, slid and walked, a phone could
  // only run or stand. Crouch is the same input.crouch X sets, so
  // hold, tap-to-latch (free-move.js) and the running slide
  // (parkour.js) come with it unchanged; Walk toggles, as a pad's
  // does, since the stick thumb cannot also hold a button.
  const overlay = read('src/game/input/overlay.js')
  const pad = overlay.slice(overlay.indexOf('<div class="pad">'),overlay.indexOf('<div class="corner"'))
  assert.match(pad,/touch\('crouch','Crouch: hold, tap to latch; while running, tap to slide','Crouch'\)/)
  assert.match(pad,/touch\('walk','Walk: tap to toggle slow walking on or off','Walk',true\)/)
  // The toggle says so to a screen reader, and press() keeps its
  // pressed state with its lit state.
  assert.match(overlay,/toggle \? ' aria-pressed="false"' : ''/)
  assert.match(overlay,/if \(button\.hasAttribute\('aria-pressed'\)\)\s*\n\s*button\.setAttribute\('aria-pressed',String\(!!pressed\)\)/)
  // A lit Walk is not a thumb down: it must not block the pad
  // stepping back when a keyboard or gamepad takes over.
  assert.match(overlay,/pad\.querySelector\('\.down:not\(\[data-hold="walk"\]\),\.moving'\)/)
  const controls = read('src/game/controls.js')
  assert.match(controls,/crouch:crouchButton, walk:walkButton/)
  assert.match(controls,/walk:keys\.has\('KeyC'\) \|\| pad\.walk \|\| walkToggle/)
  assert.match(controls,/crouch:keys\.has\('KeyX'\) \|\| pad\.crouch \|\| crouchNow/)
  // The toggle flips on the press edge only, stays lit through the
  // thumb lifting (pointers.js unlights on lift), and reset -- pause,
  // blur, hide -- clears it as pad.reset() clears a pad's.
  assert.match(controls,/if \(walkNow && !walkWas\) \{\s*\n\s*walkToggle = !walkToggle/)
  assert.match(controls,/else if \(!walkNow && walkWas\) ui\.press\('walk',walkToggle\)/)
  assert.match(controls,/crouchButton\.reset\(\); walkButton\.reset\(\)\s*\n(?:.*\n)*?\s*walkToggle = false\s*\n\s*ui\.press\('walk',false\)/)
  // The downstream rules the button feeds are X's own.
  assert.match(read('src/player/free-move.js'),/crouchHeldFor < \.28 && grounded\)\s*\n\s*crouchLatch = !crouchLatch/)
  assert.match(read('src/expansion/parkour.js'),/const crouchPressed = !!input\.crouch && !prevCrouch/)
  // Their slots: Crouch in the free corner under Swing, where the
  // right thumb reaches it while the stick runs; Walk above Jump.
  const css = read('src/game/input/controls.css')
  assert.match(css,/\[data-hold="crouch"\] \{[^}]*right:calc\(var\(--bx\) \+ 6px\*var\(--u\)\);bottom:calc\(var\(--by\) \+ 8px\*var\(--u\)\)/)
  assert.match(css,/\[data-hold="walk"\] \{[^}]*right:calc\(var\(--bx\) \+ 10px\*var\(--u\)\);bottom:calc\(var\(--by\) \+ 244px\*var\(--u\)\)/)
  const ink = read('src/game/input/ink.js')
  assert.match(ink,/crouch: '</); assert.match(ink,/walk: '</)
  // The guide and the README table name the buttons, no longer a dash.
  assert.deepEqual(row('touch','Walk toggle (tap on or off; the button stays lit while you walk)'),
    ['~Walk button'])
  assert.deepEqual(row('touch','Crouch / slide (hold, tap to latch; while running, tap to slide)'),
    ['~Crouch button'])
  assert.match(GUIDE.touch.note,/Slide between Swing, Jump, Dive and Crouch without lifting your thumb/)
  assert.match(read('README.md'),/\| Crouch \/ slide \|[^|]*\| Crouch button \(hold, tap to latch; running \+ Crouch slides\) \|/)
  assert.match(read('README.md'),/\| Slow walk \/ sprint \|[^|]*\| Walk button \(toggle\)/)
})

test('the first-run cue strip names swing, first person and the map on keyboard and gamepad',()=>{
  // The strip a fresh player sees at the summit named E/RT swing on
  // both, and View (first/third) + Y (map) on a pad, but neither V
  // nor N on a keyboard: first person and the big map were only
  // findable by opening Esc > Controls and scrolling it.
  const overlay = read('src/game/input/overlay.js')
  const cue = overlay.slice(overlay.indexOf('<div class="cue">'),
    overlay.indexOf('<div class="pad">'))
  const keys = cue.slice(cue.indexOf('<div class="keys">'),
    cue.indexOf('<div class="gamepad">'))
  const pad = cue.slice(cue.indexOf('<div class="gamepad">'))
  assert.match(keys,/\$\{key\('E'\)\} Hold to swing/)
  // Not .roomy: roomy extras are hidden below a wide breakpoint,
  // which would keep the gap on narrower windows.
  assert.match(keys,/<span>\$\{key\('V'\)\} First \/ third · \$\{key\('N'\)\} Map<\/span>/)
  assert.match(pad,/\$\{key\('RT'\)\} Hold to swing/)
  assert.match(pad,/\$\{key\('View'\)\} First \/ third person/)
  assert.match(pad,/\$\{key\('Y'\)\} Map/)
  // The keys the strip names are the bindings themselves.
  assert.match(read('src/game/controls.js'),/KeyV:'toggleView'/)
  assert.match(read('src/game/routes/plot.js'),/MAP_KEY = 'KeyN'/)
  // Layout guard for the longer keyboard strip: its roomy extras
  // wait for a wider screen, and it wraps to a grid sooner, so the
  // V/N span cannot push the strip off either edge.
  const css = read('src/game/input/controls.css')
  assert.match(css,/@media \(max-width:1299px\) \{\s*\.ink-controls \.cue \.keys \.roomy \{display:none\}/)
  assert.match(css,/@media \(max-width:900px\) \{\s*\.ink-controls \.cue \.keys \{display:grid/)
})

test('every device page says how to toggle the hood and face the checkpoint',()=>{
  // Hood: B / LT+B on the ground, and the pause Hood tile on touch,
  // which had no row at all. All three say jackets only, because over
  // a suit the toggle does nothing (main.js toggleHood returns).
  assert.deepEqual(row('keyboard','Back flip: press on a swing to queue it for the release, in the air to flip now (hood on the ground, jackets only)'),['B'])
  assert.deepEqual(row('touch','Hood up or down (jackets only; stays down over a suit)'),
    ['~Pause, then Settings, then Hood'])
  assert.deepEqual(row('gamepad',
    'Front / back flip: press on a swing to queue it for the release, in the air to flip now (ground: face checkpoint / hood, jackets only)'),
    ['~LT+A · LT+B'])
  // Face: F only on the ground (it flips in the air), and a pad
  // clicks the right stick -- "tap" read as a flick of it.
  assert.deepEqual(row('keyboard','Face the checkpoint (F on the ground only)'),
    ['T','F','~Middle click'])
  assert.deepEqual(row('touch','Face the checkpoint'),['~Tap the arrow'])
  assert.deepEqual(row('gamepad','Face the checkpoint'),['~Click the right stick'])
  // The rows name the bindings themselves.
  const controls = read('src/game/controls.js')
  assert.match(controls,/KeyT:'face'/)
  assert.match(controls,/invoke\(code === 'KeyF' \? 'face' : 'toggleHood'\)/)
  assert.match(read('src/game/input/pointers.js'),/e\.button !== 1[\s\S]*?invoke\('face'\)/)
  assert.match(read('src/game/input/pointers.js'),
    /p\.role === 'tip' && e\.type === 'pointerup' && still\(p\)\) invoke\('face'\)/)
  const pad = read('src/game/input/gamepad.js')
  assert.match(pad,/if \(lt && \(down & B\)\) invoke\('flipBack'\)/)
  assert.match(pad,/if \(\(up & RS\) && !rsZoomed && !lt && now-rsAt < 350\)\s*\n\s*invoke\('face'\)/)
  assert.match(read('src/game/input/menu.js'),/\{do:'toggleHood', name:'Hood'/)
  assert.match(read('README.md'),/Click the right stick/)
})

test('every device page teaches swing timing: pull window, flip queue, release outcome',()=>{
  // The mechanics existed with no timing guidance: strand.pull is
  // best at the low point and once per catch (a weak press is not
  // spent), acrobat queues a chosen flip pressed on the line for
  // the release, and strand.launch grades a release dive/speed/
  // height by angle -- a grade nothing displayed or explained.
  const release='Release timing: let go early to dive, near the bottom for speed, late on the rise for height'
  assert.deepEqual(row('keyboard',release),['~Let go of E'])
  assert.deepEqual(row('touch',release),['~Let go of Swing'])
  assert.deepEqual(row('gamepad',release),['~Let go of RT'])
  // The words match the grade strand.js actually computes.
  assert.match(read('src/game/motion/strand.js'),
    /releaseGrade = angle < -.05 \? 'dive' : angle < .28 \? 'speed' : 'height'/)
  assert.deepEqual(row('keyboard',
    'Sprint · timed pull: tap Shift at the swing low point, once per swing (too early or late is not spent — tap again)'),['Shift'])
  assert.deepEqual(row('touch',
    'Run · timed pull: push the stick far at the swing low point, once per swing'),['~Push the stick far'])
  // Every device can queue a chosen flip, touch included.
  for (const device of DEVICES)
    assert(GUIDE[device].rows.some(([w])=>/queue it for the release/.test(w)),device)
  assert.deepEqual(row('touch',
    'Front flip: press on a swing to queue it for the release, in the air to flip now (on the ground: face the checkpoint)'),
    ['~Front flip button'])
  assert.deepEqual(row('touch',
    'Back flip: press on a swing to queue it for the release, in the air to flip now (hood on the ground, jackets only)'),
    ['~Back flip button'])
})

test('every device page teaches wall-run, climb and vault',()=>{
  // Parkour had no Controls row on any device (README prose only):
  // nothing in game said a glancing wall is run along, a square one
  // climbed by holding into it, or a waist-high obstacle vaulted by
  // running into it -- nor how a wall-run ends.
  const said = device => GUIDE[device].rows.map(r=>r.join(' ')).join('\n')
  for (const device of DEVICES) {
    assert.match(said(device),/Wall-run: meet a tall wall at a glancing angle at speed, no line on/,device)
    assert.match(said(device),/toward it to climb, let go to hop off, pull away to drop/,device)
    assert.match(said(device),/Climb: press square into a wall and keep (holding|pushing) toward it/,device)
    assert.match(said(device),/steer sideways to traverse, pull away to drop/,device)
    assert.match(said(device),/Vault: run into a waist-high obstacle \(or jump into it\) and keep pushing over it/,device)
  }
  // Each device's own input, and its jump as the kick off the wall.
  assert.match(said('keyboard'),/WASD along the wall · Space kicks off/)
  assert.match(said('keyboard'),/Hold WASD into the wall · Space kicks off/)
  assert.match(said('touch'),/Stick along the wall · Jump kicks off/)
  assert.match(said('touch'),/Hold the stick into the wall · Jump kicks off/)
  assert.match(said('gamepad'),/Left stick along the wall · A kicks off/)
  assert.match(said('gamepad'),/Hold left stick into the wall · A kicks off/)
  // The words match the motor: a glancing contact starts the run
  // only with no line on, holding in climbs, letting go hops,
  // pulling away drops, Jump kicks; square contact catches the
  // wall, short/low catches vault instead of climbing.
  const motor = read('src/game/motor.js'), run = read('src/game/motion/wallrun.js')
  assert.match(motor,/runner\.start\(hit,heading,false,pace0,true\)/)
  assert.match(motor,/!action\.anchor && !input\.grip[\s\S]*?runner\.start\(side,heading/)
  assert.match(run,/press > \.77 \|\| press </)
  assert.match(run,/if \(press < -\.3 \|\| back > \.15\) return 'away'/)
  assert.match(run,/if \(idle > \.15\) return 'hop'/)
  assert.match(run,/return lean > \.1 \? 'climb' : null/)
  assert.match(motor,/if \(buffer > 0\) how = 'kick'/)
  assert.match(motor,/if \(walls\.short\(\) \|\| walls\.canVault\(\)\) mode\('vault'\)/)
  assert.match(motor,/else if \(intent\.dot\(action\.wall\) > -\.18\)/)
})

test('every device page explains the faint checkpoint outline through buildings',()=>{
  // The checkpoint to hit is drawn again faintly where a building
  // hides it (GreaterDepth ghost in spheres.js, the same in
  // columns.js), and the one after it smaller and fainter: with no
  // words for either, the outline reads as part of the building.
  assert.match(read('src/game/routes/spheres.js'),/depthFunc=T\.GreaterDepth/)
  assert.match(read('src/game/routes/columns.js'),/Race checkpoints seen through/)
  for (const device of DEVICES) {
    const note = GUIDE[device].note
    assert.match(note,/bright checkpoint is the one to hit next/,device)
    assert.match(note,/faint outline through buildings is that same checkpoint hidden behind them, so head for the outline/,device)
    assert.match(note,/smaller, fainter checkpoint is the one after that/,device)
    // Rendered on the page, not just held in the data.
    assert.match(list(device),/faint outline through buildings/,device)
  }
})

test('every device page says how to turn on the expressive lenses',()=>{
  // The toggle is off by default and its pause tile is just
  // "Lenses", so with no Controls row a player had no in-game way
  // to learn what it does or that it exists (README aside).
  const what = 'Expressive lenses: mask eyes blink, narrow and track (off by default)'
  const fpCam = 'First-person camera: A Body / B VR wide / C Bodycam (compare in first person)'
  for (const device of DEVICES) {
    const open = device === 'gamepad' ? 'Menu' : 'Pause'
    assert.deepEqual(row(device,what),
      [`~${open}, then Settings, then Lenses`],device)
    // Grouped with the other pause-Settings rows, after FP cam.
    const whats = GUIDE[device].rows.map(([w])=>w)
    assert.equal(whats.indexOf(what),whats.indexOf(fpCam)+1,device)
    // Rendered on the page, not just held in the data.
    assert.match(list(device),/Expressive lenses: mask eyes blink, narrow and track/,device)
  }
  // The name in the guide is the pause Settings tile itself, its
  // label the words the row repeats, and it really is off by
  // default and not Dev-gated (no onlyDev on the tile).
  const menu = read('src/game/input/menu.js')
  assert.match(menu,/\{do:'toggleExpressiveLenses', name:'Lenses', label:'Expressive lenses, mask eyes blink, narrow and track', show:onOff\('expressiveLenses','lens','lens'\)\}/)
  assert.match(read('src/expansion/settings.js'),/expressiveLenses:false/)
})

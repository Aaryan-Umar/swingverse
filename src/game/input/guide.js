// The Controls page of the pause menu: every control the game has, for
// the device in use first (a keyboard and mouse, a touch screen or a
// gamepad), with tabs for the other two. Each line is what it does and
// the keys, buttons or gestures that do it, as controls.js, pointers.js
// and gamepad.js bind them.
import { head } from './ink.js'
import { SLOWEST, FASTEST, STEP } from './sense.js'

// [what it does, ...keys]. A key is a <kbd>; words (a gesture) are plain.
export const GUIDE = {
  keyboard: {name:'Keyboard', rows:[
    ['Move', 'W', 'A', 'S', 'D'],
    ['Sprint · timed pull: tap Shift at the swing low point, once per swing (too early or late is not spent — tap again)', 'Shift'],
    ['Walk (hold)', 'C'],
    ['Crouch (hold, tap to latch, sprint to slide)', 'X'],
    ['Attack: 3-hit combo (far: web-strike in) / Web-shot / Heavy', 'J / K / L', '~Left mouse attack / right mouse web-shot, captured'],
    ['Launcher (hold attack, or L) · finisher at full focus · air combo J, falling L ground-pounds', 'J hold / L'],
    ['Focus heal (50 focus: hold Web, or crouch + heavy) · Shield: web them, launch/finish, ground-pound or hit from behind', 'K hold / X+L'],
    ['Mix combo, launcher, web and counter to build STYLE rank (D–SSS)', 'J K L Z'],
    ['Stopping crimes pays XP (style rank boosts it) and unlocks outfits; Witness protection: defend the witness — hit attackers to peel them off', 'N for district tracker'],
    ['Gold B markers are rooftop backpacks; blue ◉ rings are photo spots — stand in one', 'N'],
    ['Dodge at the last moment: perfect dodge slow-mo, then J counter', 'Z'],
    ['Dodge roll', 'Z'],
    ['Strafe / backpedal facing (hold)', 'Alt'],
    ['Emotes (wave, point, selfie, thumbs up)', '1', '2', '3', '4'],
    ['Emote wheel (hold + WASD)', 'Y'],
    ['Swing (hold)', 'E'],
    ['Release timing: let go early to dive, near the bottom for speed, late on the rise for height', '~Let go of E'],
    ['Jump / zip in the air', 'Space'],
    ['Wall-run: meet a tall wall at a glancing angle at speed, no line on; hold toward it to climb, let go to hop off, pull away to drop', '~WASD along the wall · Space kicks off'],
    ['Climb: press square into a wall and keep holding toward it; steer sideways to traverse, pull away to drop', '~Hold WASD into the wall · Space kicks off'],
    ['Vault: run into a waist-high obstacle (or jump into it) and keep pushing over it', '~WASD toward it'],
    ['Dive', 'Q', 'Ctrl'],
    ['Look', 'Mouse', '← → ↑ ↓'],
    ['Zoom', 'Mouse wheel'],
    ['Front flip: press on a swing to queue it for the release, in the air to flip now (on the ground: face the checkpoint)', 'F'],
    ['Back flip: press on a swing to queue it for the release, in the air to flip now (hood on the ground, jackets only)', 'B'],
    ['Face the checkpoint (F on the ground only)', 'T', 'F', '~Middle click'],
    ['Big map', 'N'],
    ['Leaderboard', 'Tab'],
    ['Multiplayer: other players in the city, rooms and invites', '~Pause, then Multiplayer (or the pill, top right)'],
    ['First / third person', 'V'],
    ['First-person camera: A Body / B VR wide / C Bodycam (compare in first person)', '~Pause, then Settings, then FP cam'],
    ['Expressive lenses: mask eyes blink, narrow and track (off by default)', '~Pause, then Settings, then Lenses'],
    ['Dev freeze capture: enable Dev mode before reproducing a freeze, then copy its log', '~Pause, then Settings, then Dev mode, then Freeze log'],
    ['Dev Stats overlay: FPS, frame times, memory and renderer load (Dev mode on)', '~Pause, then Settings, then Dev mode, then Stats'],
    ['Dev Anim lab: cycle animation source Best mix → Mixamo → SupaVoxel → Stride (Dev mode off always plays Best mix)', '~Pause, then Settings, then Dev mode, then Anim lab'],
    ['Restart', 'R'],
    ['Radio on or off', 'M'],
    ['Radio tuner', 'U'],
    ['Customizer: suits, characters, extras (Q/E tabs, R turns the preview)', '~Esc, then Customizer'],
    ['Dance, and change it', 'G', '← →'],
    ['Hide the HUD', 'H'],
    ['Pause menu: arrows move, Enter chooses, Esc goes back', '← → ↑ ↓'],
    ['Pause', 'Esc', 'P', '/']
  ], note:'Click the game to steer the view with the mouse; Esc lets the mouse go. In a race the bright checkpoint is the one to hit next: a faint outline through buildings is that same checkpoint hidden behind them, so head for the outline. A smaller, fainter checkpoint is the one after that. Amber ◆ markers are explorable landmarks — walk in through the glowing street door at ground level. Green SUBWAY signs and green M map markers are station entrances — walk down the stairs and board a stopped K line train with Space; the K line runs underground between Harbor, Summit Central and Foundry. Pick a ◆ or M marker on the big map (N) to be guided to its door or stairs.'},
  touch: {name:'Touch', rows:[
    ['Move', '~Drag low on the left'],
    ['Run · timed pull: push the stick far at the swing low point, once per swing', '~Push the stick far'],
    ['Walk toggle (tap on or off; the button stays lit while you walk)', '~Walk button'],
    ['Crouch / slide (hold, tap to latch; while running, tap to slide)', '~Crouch button'],
    ['Look', '~Drag anywhere else'],
    ['Zoom', '~Pinch'],
    ['Swing (hold)', '~Swing button'],
    ['Release timing: let go early to dive, near the bottom for speed, late on the rise for height', '~Let go of Swing'],
    ['Aim the swing', '~Drag on Swing'],
    ['Take a corner', '~Throw Swing sideways'],
    ['Jump', '~Jump button'],
    ['Wall-run: meet a tall wall at a glancing angle at speed, no line on; push toward it to climb, let go to hop off, pull away to drop', '~Stick along the wall · Jump kicks off'],
    ['Climb: press square into a wall and keep pushing toward it; steer sideways to traverse, pull away to drop', '~Hold the stick into the wall · Jump kicks off'],
    ['Vault: run into a waist-high obstacle (or jump into it) and keep pushing over it', '~Stick toward it'],
    ['Dive', '~Dive button'],
    ['Front flip: press on a swing to queue it for the release, in the air to flip now (on the ground: face the checkpoint)', '~Front flip button'],
    ['Back flip: press on a swing to queue it for the release, in the air to flip now (hood on the ground, jackets only)', '~Back flip button'],
    ['Attack (tap 3-hit combo, hold to launch/finish; in air tap air combo, falling fast ground-pounds)', '~Attack button'],
    ['Dodge (at the last moment: slow-mo, then Attack counters)', '~Dodge button'],
    ['Web-shot (webbed enemies take more damage; Attack web-strikes in)', '~Web button'],
    ['Focus heal (50 focus) / finisher (full focus)', '~Hold Web to heal · hold Attack to finish'],
    ['Stopping crimes pays XP and unlocks outfits; Witness protection: defend the witness — hit attackers to peel them off; gold B = backpack, blue ring = photo spot', '~Tap the map for the district tracker'],
    ['Emotes: wave, point, selfie, thumbs up in turn (stand still); while dancing, next dance', '~Emote button'],
    ['Dance on or off', '~Dance button'],
    ['First / third person', '~Pause, then View (First/Third)'],
    ['First-person camera: A Body / B VR wide / C Bodycam (compare in first person)', '~Pause, then Settings, then FP cam'],
    ['Expressive lenses: mask eyes blink, narrow and track (off by default)', '~Pause, then Settings, then Lenses'],
    ['Dev freeze capture: enable Dev mode before reproducing a freeze, then copy its log', '~Pause, then Settings, then Dev mode, then Freeze log'],
    ['Dev Stats overlay: FPS, frame times, memory and renderer load (Dev mode on)', '~Pause, then Settings, then Dev mode, then Stats'],
    ['Dev Anim lab: cycle animation source Best mix → Mixamo → SupaVoxel → Stride (Dev mode off always plays Best mix)', '~Pause, then Settings, then Dev mode, then Anim lab'],
    ['Face the checkpoint', '~Tap the arrow'],
    ['Hood up or down (jackets only; stays down over a suit)', '~Pause, then Settings, then Hood'],
    ['Big map', '~Tap the map'],
    ['Leaderboard', '~Pause, then Leaderboard'],
    ['Multiplayer: other players in the city, rooms and invites', '~Tap the people pill, top right (or Pause, then Multiplayer)'],
    ['Radio tuner / on or off', '~Tap the radio pill under the map'],
    ['Customizer: suits, characters, extras', '~Pause, then Customizer'],
    ['Pause', '~Pause, top right']
  ], note:'Slide between Swing, Jump, Dive and Crouch without lifting your thumb. Tap Front flip or Back flip with your other thumb while holding Swing to queue the flip for the release. In a race the bright checkpoint is the one to hit next: a faint outline through buildings is that same checkpoint hidden behind them, so head for the outline. A smaller, fainter checkpoint is the one after that. Amber ◆ markers are explorable landmarks — walk in through the glowing street door at ground level. Green SUBWAY signs and green M map markers are station entrances — walk down the stairs and board a stopped K line train with the Jump button (Harbor — Summit Central — Foundry). Tap a ◆ or M marker on the big map to be guided to its door or stairs.'},
  gamepad: {name:'Gamepad', rows:[
    ['Move / Look', 'Left stick', 'Right stick'],
    ['Sprint · timed pull: tap LT at the swing low point, once per swing (too early or late is not spent — tap again)', 'LT'],
    ['Walk toggle · Strafe facing (hold LB, then LT)', '~LT+click left stick · LB then LT'],
    ['Crouch (hold, tap to latch; sprinting, then LB, slides)', 'LB'],
    ['Swing (hold) / Jump / Dive', 'RT', 'A', 'B'],
    ['Wall-run: meet a tall wall at a glancing angle at speed, no line on; push toward it to climb, let go to hop off, pull away to drop', '~Left stick along the wall · A kicks off'],
    ['Climb: press square into a wall and keep pushing toward it; steer sideways to traverse, pull away to drop', '~Hold left stick into the wall · A kicks off'],
    ['Vault: run into a waist-high obstacle (or jump into it) and keep pushing over it', '~Left stick toward it'],
    ['Release timing: let go early to dive, near the bottom for speed, late on the rise for height', '~Let go of RT'],
    ['Front / back flip: press on a swing to queue it for the release, in the air to flip now (ground: face checkpoint / hood, jackets only)', '~LT+A · LT+B'],
    ['Attack: 3-hit combo (hold X to launch, finisher at full focus; in air tap air combo, falling fast ground-pounds)', 'X'],
    ['Web-shot (webbed enemies take more damage; X web-strikes in)', 'RB'],
    ['Dodge (perfect dodge, then X counter)', '~Click the left stick'],
    ['Focus heal (50 focus)', '~Hold RB'],
    ['Stopping crimes pays XP and unlocks outfits; Witness protection: defend the witness — hit attackers to peel them off; gold B = backpack, blue ring = photo spot', 'Y map / tracker'],
    ['Emotes · Dance on/off (D-pad ←/→ switches dance)', '~D-pad · LT+Y'],
    ['First / third person (tap) · Restart (hold)', '~View tap / hold'],
    ['First-person camera: A Body / B VR wide / C Bodycam (compare in first person)', '~Menu, then Settings, then FP cam'],
    ['Expressive lenses: mask eyes blink, narrow and track (off by default)', '~Menu, then Settings, then Lenses'],
    ['Dev freeze capture: enable Dev mode before reproducing a freeze, then copy its log', '~Menu, then Settings, then Dev mode, then Freeze log'],
    ['Dev Stats overlay: FPS, frame times, memory and renderer load (Dev mode on)', '~Menu, then Settings, then Dev mode, then Stats'],
    ['Dev Anim lab: cycle animation source Best mix → Mixamo → SupaVoxel → Stride (Dev mode off always plays Best mix)', '~Menu, then Settings, then Dev mode, then Anim lab'],
    ['Face the checkpoint', '~Click the right stick'],
    ['Zoom (third person)', '~Hold right stick + LB / RB'],
    ['Big map: D-pad or left stick pan, right stick or LB/RB zoom, A pick/go, X clear pin, B/Y close', 'Y'],
    ['Leaderboard', '~LT+Menu'],
    ['Multiplayer: other players in the city, rooms and invites', '~Menu, then Multiplayer'],
    ['Radio tuner (LT+D-pad ↑) · Radio on or off (LT+D-pad ↓)', '~LT+D-pad'],
    ['Customizer: suits, characters, extras (LB/RB tabs, X turns the preview)', '~Menu, then Customizer'],
    ['Hide the HUD', '~LT+click right stick'],
    ['Pause / menu: D-pad or left stick moves, A chooses, B back, LB/RB tabs, right stick scrolls', 'Menu']
  ], note:'Xbox, PlayStation and Switch pads work over USB or Bluetooth; press any button once so the browser sees the pad. In menus the D-pad or left stick moves, A chooses, B goes back, LB/RB switch tabs and the right stick scrolls. On the map, A picks at the centre ring and A again goes there. In a race the bright checkpoint is the one to hit next: a faint outline through buildings is that same checkpoint hidden behind them, so head for the outline. A smaller, fainter checkpoint is the one after that. Amber ◆ markers are explorable landmarks — walk in through the glowing street door at ground level. Green SUBWAY signs and green M map markers are station entrances — walk down the stairs and board a stopped K line train with A (Harbor — Summit Central — Foundry); pick a ◆ or M marker on the map to be guided to its door or stairs.'}
}
export const DEVICES = ['keyboard','touch','gamepad']

const escape = text => String(text).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';')
const key = k => k.startsWith('~') ? `<span>${escape(k.slice(1))}</span>` : `<kbd>${escape(k)}</kbd>`

// One device's list: a table of two columns, what and how.
export const list = device => {
  const {rows, note} = GUIDE[device]
  return `<dl class="binds">${rows.map(([what,...keys])=>
    `<div><dt>${escape(what)}</dt><dd>${keys.map(key).join('<i>or</i>')}</dd></div>`).join('')}</dl>`+
    `<p class="note">${escape(note)}</p>`
}

// A look speed as the page shows it: 1×, 0.75×, 2.5×.
export const times = speed => `${+speed.toFixed(2)}×`

// The camera's settings under the lists (sense.js), the same on every tab:
// the vertical look the other way round, and how fast every look turns.
export const camera = ({invert = false, speed = 1, view, fpFov, fpSensitivity, fpBob, fpMotionBlur, fpCameraFlip, reducedShake} = {}) =>
  `<section class="camera" aria-labelledby="camera-title"><h3 id="camera-title">Camera</h3>`+
  `<div class="row"><span id="invert-label">Invert vertical look</span>`+
  `<button type="button" class="flip" data-act="invert" aria-pressed="${invert}" aria-labelledby="invert-label">${invert ? 'On' : 'Off'}</button></div>`+
  `<div class="row speed"><label for="look-speed">Look speed</label>`+
  `<input type="range" id="look-speed" data-act="speed" min="${SLOWEST}" max="${FASTEST}" step="${STEP}" value="${speed}" aria-valuetext="${times(speed)}">`+
  `<output for="look-speed">${times(speed)}</output></div>`+
  `<p class="note">For the mouse, touch, the arrow keys and a gamepad's stick. 1× is the game's own.</p>`+
  (reducedShake === undefined ? '' :
  `<div class="row"><span id="shake-label">Reduced camera shake</span>`+
  `<button type="button" class="flip" data-act="reducedShake" aria-pressed="${!!reducedShake}" aria-labelledby="shake-label">${reducedShake ? 'On' : 'Off'}</button></div>`+
  `<p class="note">Softens combat camera shake, kick and the spider-sense flash. Follows your system reduced-motion setting until you change it here.</p>`)+
  (view === undefined ? '' :
  `<div class="row"><span id="view-label">First person</span>`+
  `<button type="button" class="flip" data-act="view" aria-pressed="${view === 'first'}" aria-labelledby="view-label">${view === 'first' ? 'On' : 'Off'}</button></div>`+
  `<div class="row speed"><label for="fp-fov">First-person field of view</label>`+
  `<input type="range" id="fp-fov" data-act="fpFov" min="60" max="100" step="1" value="${fpFov}" aria-valuetext="${fpFov} degrees">`+
  `<output for="fp-fov">${fpFov}°</output></div>`+
  `<div class="row speed"><label for="fp-sensitivity">First-person look sensitivity</label>`+
  `<input type="range" id="fp-sensitivity" data-act="fpSensitivity" min=".4" max="2" step=".05" value="${fpSensitivity}" aria-valuetext="${times(fpSensitivity)}">`+
  `<output for="fp-sensitivity">${times(fpSensitivity)}</output></div>`+
  `<div class="row"><span id="fp-bob-label">Head bob</span>`+
  `<button type="button" class="flip" data-act="fpBob" aria-pressed="${!!fpBob}" aria-labelledby="fp-bob-label">${fpBob ? 'On' : 'Off'}</button></div>`+
  `<div class="row"><span id="fp-blur-label">Motion blur</span>`+
  `<button type="button" class="flip" data-act="fpMotionBlur" aria-pressed="${fpMotionBlur !== false}" aria-labelledby="fp-blur-label">${fpMotionBlur !== false ? 'On' : 'Off'}</button></div>`+
  `<div class="row"><span id="fp-flip-label">Camera flips</span>`+
  `<button type="button" class="flip" data-act="fpCameraFlip" aria-pressed="${fpCameraFlip !== false}" aria-labelledby="fp-flip-label">${fpCameraFlip !== false ? 'On' : 'Off'}</button></div>`+
  `<p class="note">V (keyboard), Pause then View (touch), or a View tap (gamepad) steps between first and third person. FP cam in Pause Settings cycles A Body, B VR wide and C Bodycam — change it while in first person to compare. There is no zoom in first person; field of view is set here, and Auto cam rests. Motion blur smears only the edges of the view at speed; camera flips take the view round with your body through flips and rolls. Reduced camera shake softens both.</p>`)+
  `</section>`

// The page, on `device` ('keyboard', 'touch' or 'gamepad'). `direct`: opened
// straight from play, with an X back to the game. `sense`: the camera's
// settings, shown under the list when given.
export const markup = (device, direct = false, sense = null) => head('controls-title','Controls',direct)+
  `<div class="tabs" role="tablist" aria-label="Device">${DEVICES.map(d=>
    `<button type="button" role="tab" id="controls-${d}" data-device="${d}" aria-selected="${d === device}" aria-controls="controls-list">${GUIDE[d].name}</button>`).join('')}</div>`+
  `<div class="list" id="controls-list" role="tabpanel" tabindex="0" aria-labelledby="controls-${device}">${list(device)}</div>`+
  (sense ? camera(sense) : '')

// For the menu (overlay.js offer(…, 'controls')): `device()`, the one in use;
// `sense`, the camera's settings (sense.js), changed here and kept at once.
export function controlsPanel({device, sense = null}) {
  const node = document.createElement('div')
  node.className = 'guide'
  node.setAttribute('role','group')
  node.setAttribute('aria-labelledby','controls-title')
  let back = () => {}, close = () => {}, shown = 'keyboard'
  function paint(on, direct) {
    shown = on
    node.innerHTML = markup(on,direct,sense)
  }
  // The slider moves the view's speed as it goes, and says it.
  node.addEventListener('input',e=>{
    const act = e.target.dataset?.act
    if (!sense || !['speed','fpFov','fpSensitivity'].includes(act)) return
    if (act === 'speed') sense.setSpeed(e.target.value)
    else if (act === 'fpFov') sense.setFpFov?.(e.target.value)
    else sense.setFpSensitivity?.(e.target.value)
    const said = act === 'fpFov' ? sense.fpFov+'°' : times(act === 'speed' ? sense.speed : sense.fpSensitivity)
    e.target.setAttribute('aria-valuetext',act === 'fpFov' ? sense.fpFov+' degrees' : said)
    node.querySelector(`output[for="${e.target.id}"]`).textContent = said
  })
  node.addEventListener('click',e=>{
    const hit = e.target.closest('button')
    if (!hit) return
    if (hit.dataset.act === 'back') return back()
    if (hit.dataset.act === 'close') return close()
    if (hit.dataset.act === 'invert' && sense) {
      sense.setInvert(!sense.invert)
      hit.setAttribute('aria-pressed',String(sense.invert))
      hit.textContent = sense.invert ? 'On' : 'Off'
      return
    }
    if (hit.dataset.act === 'view' && sense?.setView) {
      sense.setView(sense.view === 'first' ? 'third' : 'first')
      hit.setAttribute('aria-pressed',String(sense.view === 'first'))
      hit.textContent = sense.view === 'first' ? 'On' : 'Off'
      return
    }
    if (hit.dataset.act === 'reducedShake' && sense?.setReducedShake) {
      sense.setReducedShake(!sense.reducedShake)
      hit.setAttribute('aria-pressed',String(!!sense.reducedShake))
      hit.textContent = sense.reducedShake ? 'On' : 'Off'
      return
    }
    if (hit.dataset.act === 'fpBob' && sense?.setFpBob) {
      sense.setFpBob(!sense.fpBob)
      hit.setAttribute('aria-pressed',String(!!sense.fpBob))
      hit.textContent = sense.fpBob ? 'On' : 'Off'
      return
    }
    if (hit.dataset.act === 'fpMotionBlur' && sense?.setFpMotionBlur) {
      sense.setFpMotionBlur(!sense.fpMotionBlur)
      hit.setAttribute('aria-pressed',String(!!sense.fpMotionBlur))
      hit.textContent = sense.fpMotionBlur ? 'On' : 'Off'
      return
    }
    if (hit.dataset.act === 'fpCameraFlip' && sense?.setFpCameraFlip) {
      sense.setFpCameraFlip(!sense.fpCameraFlip)
      hit.setAttribute('aria-pressed',String(!!sense.fpCameraFlip))
      hit.textContent = sense.fpCameraFlip ? 'On' : 'Off'
      return
    }
    if (hit.dataset.device && hit.dataset.device !== shown) {
      const direct = !!node.querySelector('[data-act="close"]')
      paint(hit.dataset.device,direct)
      node.querySelector(`[data-device="${shown}"]`).focus({preventScroll:true})
    }
  })
  return {node, label:'Controls',
    open(panel, done, from = 'menu', shut = done) {
      back = done
      close = shut
      paint(DEVICES.includes(device()) ? device() : 'keyboard',from === 'play')
      panel.append(node)
      node.querySelector('[aria-selected="true"]').focus({preventScroll:true})
    }}
}

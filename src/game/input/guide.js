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
    ['Sprint / timed pull on a swing', 'Shift'],
    ['Walk (hold)', 'C'],
    ['Crouch (hold, tap to latch, sprint to slide)', 'X'],
    ['Dodge roll', 'Z'],
    ['Strafe / backpedal facing (hold)', 'Alt'],
    ['Emotes (wave, point, selfie, thumbs up)', '1', '2', '3', '4'],
    ['Emote wheel (hold + WASD)', 'Y'],
    ['Swing (hold)', 'E'],
    ['Jump / zip in the air', 'Space'],
    ['Dive', 'Q', 'Ctrl'],
    ['Look', 'Mouse', '← → ↑ ↓'],
    ['Zoom', 'Mouse wheel'],
    ['Front flip in the air', 'F'],
    ['Back flip in the air (hood on the ground)', 'B'],
    ['Face the checkpoint', 'T'],
    ['Big map', 'N'],
    ['Leaderboard', 'Tab'],
    ['First / third person', 'V'],
    ['Restart', 'R'],
    ['Radio on or off', 'M'],
    ['Radio tuner', 'U'],
    ['Dance, and change it', 'G', '← →'],
    ['Hide the HUD', 'H'],
    ['Pause', 'Esc', 'P']
  ], note:'Click the game to steer the view with the mouse; Esc lets the mouse go. Green SUBWAY signs mark station entrances — the K line runs underground between Harbor, Summit Central and Foundry.'},
  touch: {name:'Touch', rows:[
    ['Move', '~Drag low on the left'],
    ['Run', '~Push the stick far'],
    ['Look', '~Drag anywhere else'],
    ['Zoom', '~Pinch'],
    ['Swing (hold)', '~Swing button'],
    ['Aim the swing', '~Drag on Swing'],
    ['Take a corner', '~Throw Swing sideways'],
    ['Jump', '~Jump button'],
    ['Dive', '~Dive button'],
    ['First / third person', '~Pause, then View'],
    ['Face the checkpoint', '~Tap the arrow'],
    ['Big map', '~Tap the map'],
    ['Pause', '~Pause, top right']
  ], note:'Slide between Swing, Jump and Dive without lifting your thumb.'},
  gamepad: {name:'Gamepad', rows:[
    ['Move', 'Left stick'],
    ['Look', 'Right stick'],
    ['Zoom', 'LB', 'RB'],
    ['Sprint', 'LT'],
    ['Crouch (hold)', 'X'],
    ['Dodge roll', '~Click the left stick'],
    ['Emotes', '~D-pad'],
    ['Swing (hold)', 'RT'],
    ['Jump', 'A'],
    ['Dive', 'B'],
    ['First / third person', '~Pause, then View'],
    ['Face the checkpoint', '~Click the right stick'],
    ['Big map', 'Y'],
    ['Restart', 'View'],
    ['Pause', 'Menu']
  ], note:'In the menu: the D-pad moves, A chooses and B goes back.'}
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
export const camera = ({invert = false, speed = 1, view, fpFov, fpSensitivity, fpBob} = {}) =>
  `<section class="camera" aria-labelledby="camera-title"><h3 id="camera-title">Camera</h3>`+
  `<div class="row"><span id="invert-label">Invert vertical look</span>`+
  `<button type="button" class="flip" data-act="invert" aria-pressed="${invert}" aria-labelledby="invert-label">${invert ? 'On' : 'Off'}</button></div>`+
  `<div class="row speed"><label for="look-speed">Look speed</label>`+
  `<input type="range" id="look-speed" data-act="speed" min="${SLOWEST}" max="${FASTEST}" step="${STEP}" value="${speed}" aria-valuetext="${times(speed)}">`+
  `<output for="look-speed">${times(speed)}</output></div>`+
  `<p class="note">For the mouse, touch, the arrow keys and a gamepad's stick. 1× is the game's own.</p>`+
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
  `<p class="note">V steps between first and third person. In first person the wheel or a pinch widens or narrows the field of view, and Auto cam rests.</p>`)+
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
    if (hit.dataset.act === 'fpBob' && sense?.setFpBob) {
      sense.setFpBob(!sense.fpBob)
      hit.setAttribute('aria-pressed',String(!!sense.fpBob))
      hit.textContent = sense.fpBob ? 'On' : 'Off'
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

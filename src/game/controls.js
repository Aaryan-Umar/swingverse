import { overlay } from './input/overlay.js'
import { pointers } from './input/pointers.js'
import { gamepad } from './input/gamepad.js'
import { switches, arrows } from './dances.js'
import { MAP_KEY } from './routes/plot.js'
import { isCtrlChord } from './input/chord.js'

const shortcuts = {
  KeyP:'togglePause', Escape:'togglePause', Slash:'togglePause',
  KeyR:'reset', KeyV:'toggleView', KeyT:'face', KeyH:'hide', KeyM:'toggleMusic', KeyU:'openRadio', KeyG:'dance',
  [MAP_KEY]:'map'
}
const actions = {
  KeyE:'grip', Space:'jump', KeyQ:'dive', ControlLeft:'dive', ControlRight:'dive',
  KeyF:'flipFront', KeyB:'flipBack',
  KeyJ:'attack', KeyK:'webShot', KeyL:'heavy',
  KeyI:'throwProp', KeyO:'gadget'
}
const directions = new Set([
  'KeyW','KeyA','KeyS','KeyD','KeyC','ShiftLeft','ShiftRight',
  'ArrowLeft','ArrowRight','ArrowUp','ArrowDown',
  // Free movement: X crouch (tap latches), Z dodge roll, Alt strafe
  // facing, Y emote picker (hold + WASD), 1-4 emotes directly.
  'KeyX','KeyZ','KeyY','AltLeft','AltRight',
  'Digit1','Digit2','Digit3','Digit4'
])
const emoteKeys = {Digit1:'wave',Digit2:'point',Digit3:'selfie',Digit4:'thumbs'}

// A quick tap between simulation steps must still get one full tick, even
// during frame drops. Overlapping hands/keys count as one continuous hold.
function button() {
  const sources = new Set()
  let value = false, edges = 0
  return {
    set(source, on) {
      const before = sources.size > 0
      if (on) sources.add(source)
      else sources.delete(source)
      if (before !== (sources.size > 0)) edges++
    },
    tick() {
      if (edges) {
        edges--
        value = !value
      }
      return value
    },
    get value() { return value },
    reset() { sources.clear(); value = false; edges = 0 }
  }
}

export function controls(canvas, config) {
  const abort = new AbortController()
  function on(target, type, fn, options) {
    target.addEventListener(type, fn, { signal:abort.signal, ...options })
  }
  // `assist` is the view that follows by itself, `haptics` the pulse
  // under a pressed button, and `multiplayer` others in the city.
  const state = { paused:false, sound:false, music:false, night:false, hide:false, boundary:false, summit:false,
    board:false, quality:'auto', assist:false, view:'third', haptics:false, multiplayer:false, health:true, dancing:false,
    weather:'auto', sky:'cycle', traffic:'full', people:'full', style:'real', hood:false, devMode:false, devStats:false, animLab:'mixamo', freezeHitches:0, freezeCopied:false }
  // The saved settings, so the first frame does not announce them.
  state.sound = !!config.sound?.on
  state.music = !!config.sound?.music
  state.assist = !!config.assist?.on
  state.haptics = !!config.haptics?.on
  state.multiplayer = !!config.multiplayer?.on
  const keys = new Set()
  const jump = button(), grip = button(), dive = button()
  const flipFront = button(), flipBack = button(), dodge = button()
  const attack = button(), webShot = button(), heavy = button()
  const throwProp = button(), gadget = button(), tripWeb = button()
  let prevRun = false, flipFrontWas = false, flipBackWas = false
  let gripWins = false
  const held = {jump, grip, dive, flipFront, flipBack, dodge, attack, webShot, heavy, throwProp, gadget, tripWeb}
  let emoteQueued = null
  const ui = overlay(on, state, invoke, !!config.haptics?.able)
  const pointer = pointers(on, canvas, state, held, ui, invoke, role=>config.haptics?.tap(role))
  const pad = gamepad(on, state, held, ui, invoke)
  // The pause menu offers Vibration to a gamepad that can rumble.
  ui.rumbles = pad.haptic

  function invoke(action, event) {
    if (action === 'hide') return sync({hide:!state.hide})
    if (action === 'fullscreen') return ui.fullscreen()
    // Escape, B or Resume from a panel the menu opened goes back to the menu.
    if (action === 'togglePause' && ui.back()) return
    if (event?.type === 'cancel' && pointer.justExited) return
    // A mouse click that resumes play at a new location also restores look.
    const capture = state.paused && pointer.restore && event?.pointerType === 'mouse'
    config[action === 'resume' ? 'togglePause' : action]?.()
    if (capture && !state.paused) pointer.lock(event)
  }

  function keyboard(e) {
    const {code} = e
    if (e.type === 'keyup') {
      keys.delete(code)
      if (code === 'KeyZ') dodge.set(code, false)
      held[actions[code]]?.set(code, false)
      return
    }
    const typing = e.isComposing || e.target.isContentEditable || e.target.matches?.('textarea, input, select')
    // Tab opens and closes the leaderboard. Shift+Tab, and Tab in a text
    // field, still move focus.
    if (code === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) {
      e.preventDefault()
      reset()
      if (!e.repeat) invoke('leaderboard')
      return
    }
    // OS shortcuts can swallow keyup, particularly on macOS.
    if (code === 'Tab' || e.metaKey) return reset()
    // Alt alone is strafe-facing; Alt with another key is the browser's.
    if (e.altKey && code !== 'AltLeft' && code !== 'AltRight') return reset()
    if (e.defaultPrevented || typing) return
    const command = shortcuts[code]
    // A Ctrl chord is the browser's, not the game's (input/chord.js):
    // no shortcut, action or dive from it, and not prevented, so the
    // browser shortcut still works. A movement key in the chord still
    // counts as held -- W first, then Ctrl, kept it in `keys` too -- so
    // releasing Ctrl cannot strand it, and its keyup still clears it.
    // A dive Ctrl started on its own is cancelled when the chord forms.
    if (isCtrlChord(code, e.ctrlKey, keys.size > 0)) {
      if (!state.paused && directions.has(code)) keys.add(code)
      held.dive.set('ControlLeft', false)
      held.dive.set('ControlRight', false)
      return
    }
    if (code === 'Space' && e.target.matches?.('button')) return
    if (!command && (state.paused || !actions[code] && !directions.has(code))) return
    e.preventDefault()
    if (e.repeat || code === 'Escape' && pointer.justExited) return
    if (command !== 'hide') ui.activity('keys')
    if (command) return invoke(command)
    // F/B are chosen flips in the air; on the ground they keep their
    // old jobs (face the checkpoint / hood up or down).
    if ((code === 'KeyF' || code === 'KeyB') && !config.airborne?.())
      return invoke(code === 'KeyF' ? 'face' : 'toggleHood')
    // While a dance plays, Left and Right switch it and leave the view alone.
    if (config.dancing && switches[code]) return invoke(switches[code])
    if (code === 'KeyZ') dodge.set(code, true)
    else if (emoteKeys[code]) emoteQueued = emoteKeys[code]
    else if (actions[code]) held[actions[code]].set(code, true)
    else keys.add(code)
  }
  on(window,'keydown',keyboard)
  on(window,'keyup',keyboard,{capture:true})
  on(window,'blur',reset)
  on(window,'pagehide',reset)
  on(document,'visibilitychange',reset)
  on(document,'freeze',reset)

  function reset() {
    keys.clear()
    grip.reset()
    jump.reset()
    dive.reset()
    flipFront.reset()
    flipBack.reset()
    dodge.reset(); attack.reset(); webShot.reset(); heavy.reset()
    throwProp.reset(); gadget.reset(); tripWeb.reset()
    emoteQueued = null
    prevRun = false
    gripWins = false
    pointer.reset()
    pad.reset()
  }

  function sync(next) {
    let dirty = false
    // Every field the game sends, not only the ones seeded above: a
    // setting added to the menu (Stats was) must not be silently dropped
    // here and leave its switch showing the seeded value forever.
    for (const key of new Set([...Object.keys(state),...Object.keys(next)])) {
      if (next[key] === undefined) continue
      // Every option is a switch except the graphics mode, which has a name.
      const value = ['quality','weather','sky','traffic','people','style','view','animLab','freezeHitches'].includes(key) ? next[key] : !!next[key]
      if (value === state[key]) continue
      state[key] = value
      dirty = true
      if (key === 'paused') {
        pointer.pauseChanged()
        reset()
      }
    }
    if (dirty) ui.update()
  }

  function read() {
    // A resting stick must not skew keyboard movement or cancel forward.
    const right = keys.has('KeyD'), left = keys.has('KeyA')
    const forward = keys.has('KeyW'), back = keys.has('KeyS')
    const steering = right || left || forward || back
    const x = steering ? right - left : pointer.x + pad.x
    const y = steering ? forward - back : pointer.y + pad.y
    const length = Math.max(1, Math.hypot(x,y))
    const jumped = jump.value, gripped = grip.value, diving = dive.value
    const swing = grip.tick(), plunge = dive.tick()
    // Overlap is normal when exchanging Q for E at the bottom of a
    // dive. Honour the new press before the previous finger lifts.
    if (swing && !gripped) gripWins = true
    else if (plunge && !diving) gripWins = false
    const runNow = keys.has('ShiftLeft') || keys.has('ShiftRight') || pointer.run || pad.run
    const runDown = runNow && !prevRun
    prevRun = runNow
    const front = flipFront.tick(), backFlip = flipBack.tick()
    const flipNow = front && !flipFrontWas ? 'front' : backFlip && !flipBackWas ? 'back' : null
    flipFrontWas = front; flipBackWas = backFlip
    const emoteNow = emoteQueued || pad.emote; emoteQueued = null; pad.emote = null
    const atkWas = attack.value, webWas = webShot.value, heavyWas = heavy.value
    const atkNow = attack.tick(), webNow = webShot.tick(), heavyNow = heavy.tick()
    const throwWas = throwProp.value, gadgetWas = gadget.value
    const throwNow = throwProp.tick(), gadgetNow = gadget.tick()
    const tripWas = tripWeb.value, tripNow = tripWeb.tick()
    return {
      x:x/length, y:y/length,
      walk:keys.has('KeyC') || pad.walk,
      crouch:keys.has('KeyX') || pad.crouch,
      dodge:dodge.tick(),
      strafe:keys.has('AltLeft') || keys.has('AltRight') || pad.strafe,
      emoteHold:keys.has('KeyY'),
      emote:emoteNow,
      run:runNow, runDown,
      flip:flipNow,
      jump:jump.tick(), jumpDown:jump.value && !jumped,
      grip:swing, gripDown:swing && !gripped, gripUp:!swing && gripped,
      dive:plunge && !(swing && gripWins),
      attack:atkNow, attackDown:atkNow && !atkWas,
      webShot:webNow, webDown:webNow && !webWas,
      heavy:heavyNow, heavyDown:heavyNow && !heavyWas,
      throwProp:throwNow, throwDown:throwNow && !throwWas,
      gadget:gadgetNow, gadgetDown:gadgetNow && !gadgetWas,
      tripWeb:tripNow, tripDown:tripNow && !tripWas,
      // Which device is in use, so combat prompts name the right
      // button (J / Attack button / X) in the first-crime tutorial.
      device:ui.device,
      // The swing button thrown sideways: -1 left, 1 right.
      whip:pointer.whip,
      // A thumb on the swing button aims the swing with the view.
      aim:pointer.aiming
    }
  }

  // Per-tick rates for sticks and arrow keys. Pointer deltas are integrated
  // once, independent of how many fixed steps fall in a single frame.
  function look(dt=1/60) {
    const delta = pointer.look(dt)
    const turn = arrows(keys, !!config.dancing)
    delta.dx += (turn.x * 2.35 + pad.dx) * dt
    delta.dy += (turn.y * 1.38 + pad.dy) * dt
    delta.zoom += pad.zoom*dt
    // The Controls page's camera settings: the vertical look the other way
    // round, and a speed for every look (input/sense.js).
    return config.sense ? config.sense.apply(delta) : delta
  }

  function dispose() {
    reset()
    abort.abort()
    pointer.dispose()
    pad.dispose()
    ui.dispose()
  }

  return { read, look, reset, sync, menu:ui, say:ui.say, rumble:pad.rumble, feel:pad.feel,
    get device(){return ui.device}, get hide() { return state.hide }, dispose }
}

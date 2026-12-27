// Bits follow the browser's standard gamepad button order. Pads that
// report a non-standard mapping still get the same layout as a fallback:
// most Xbox/PlayStation/Switch pads are standard in Chrome, and a pad
// that is not is better playable than ignored.
const A=1, B=2, X=1<<2, Y=1<<3, LB=1<<4, RB=1<<5, LT=1<<6, RT=1<<7, VIEW=1<<8, MENU=1<<9, LS=1<<10, RS=1<<11
const UP=1<<12, DOWN=1<<13, LEFT=1<<14, RIGHT=1<<15
const DPAD=UP|DOWN|LEFT|RIGHT

// There is no polling until the browser reports a usable pad.
// Keep the menu responsive even when the simulation is paused.
export function gamepad(on, state, held, ui, invoke) {
  let index, frame, previous = 0, blocked = 0
  let rsAt = 0, rsZoomed = false, viewAt = 0, viewHeld = false, lbStrafe = false
  let lastMode = '', lastMove = null, lastPullAge = Infinity
  let navDir = 0, navAt = 0, lastPoll = 0
  const pad = {x:0,y:0,run:false,crouch:false,walk:false,strafe:false,emote:null,dx:0,dy:0,zoom:0,reset,dispose:disconnect,rumble,feel,haptic}

  function actuator() {
    if (index === undefined) return null
    const g = navigator.getGamepads?.()[index]
    const act = g?.connected && g.vibrationActuator
    return act?.playEffect ? act : null
  }
  function haptic() { return !!actuator() }

  function rumble(strong = 0, weak = 0, duration = 60) {
    if (state.haptics === false || ui.device !== 'gamepad') return
    const act = actuator()
    if (!act) return
    try {
      act.playEffect('dual-rumble', {
        startDelay: 0, duration,
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong))
      })?.catch?.(() => {})
    } catch {}
  }

  function feel(action) {
    if (!action) return
    const { mode, move, impact, pullAge = Infinity, pullQuality = 0 } = action
    // The timed pull changes neither mode nor move, so it never
    // rumbled: the pad said nothing about the one input whose whole
    // point is timing. A fresh pull is the tick pullAge falls back
    // to 0 (strand.js; an unspent tap never resets it), and the
    // rumble grows with its quality -- a weak pull barely ticks, a
    // perfect one lands firmer and longer than the catch itself.
    // Near-zero age only, so a stale age first seen mid-swing does
    // not read as a fall from the initial Infinity.
    if (mode === 'swing' && pullAge < .05 && pullAge < lastPullAge && pullQuality >= .12) {
      const q = Math.min(1, pullQuality)
      rumble(.12 + .38 * q, .2 + .45 * q, 45 + 45 * q)
    }
    lastPullAge = pullAge
    if (move !== lastMove) {
      if (move === 'corner') rumble(.45, .55, 95)
      else if (move === 'launch') rumble(.3, .5, 70)
      else if (move === 'zip' || move === 'point') rumble(.18, .45, 55)
    }
    if (mode !== lastMode) {
      if (mode === 'swing') rumble(.18, .45, 55)
      else if (mode === 'land' && impact > 8) {
        const k = Math.min(1, (impact - 8) / 22)
        rumble(.25 + .55 * k, .15 + .3 * k, 75)
      }
    }
    lastMode = mode
    lastMove = move
  }

  function reset() {
    blocked |= previous
    previous = 0
    pad.x = pad.y = pad.dx = pad.dy = pad.zoom = 0
    pad.run = false
    pad.crouch = false; pad.walk = false; pad.strafe = false; pad.emote = null; rsZoomed = true
    navDir = 0; viewHeld = false; lbStrafe = false
    lastMode = ''
    lastMove = null
    lastPullAge = Infinity
  }
  function disconnect() {
    if (index === undefined) return
    cancelAnimationFrame(frame)
    for (const key in held) held[key].set('pad',false)
    index = undefined
    reset()
    blocked = 0
    ui.unplug()
    // Another pad already plugged in takes over without a replug.
    const next = [...(navigator.getGamepads?.() ?? [])].find(usable)
    if (next) adopt(next)
  }
  const usable = g => !!g?.connected && g.axes.length >= 4
  function adopt(g) {
    index = g.index
    previous = 0; blocked = 0
    frame = requestAnimationFrame(poll)
  }

  function scale(x, y, dead) {
    const d = Math.hypot(x,y)
    return d < dead ? 0 : Math.min(1,(d-dead)/(1-dead))/d
  }
  function poll() {
    const g = navigator.getGamepads()[index]
    if (!g?.connected) return disconnect()
    frame = requestAnimationFrame(poll)
    if (!document.hasFocus()) return
    const now = performance.now()
    const dt = Math.min(.05, lastPoll ? (now-lastPoll)/1000 : 1/60)
    lastPoll = now
    let bits = 0
    for (let i=0;i<16;i++) {
      const b = g.buttons[i]
      if (b?.pressed || b?.value > .3) bits |= 1 << i
    }
    blocked &= bits
    bits &= ~blocked
    const down = bits & ~previous, up = previous & ~bits
    previous = bits
    const [x,y,u,v] = g.axes
    const move = scale(x,y,.16), aim = scale(u,v,.14)
    if (move || aim || down) ui.activity('controller')
    if (down) invoke('introSkip')
    const lt = !!(bits & LT)
    if (down & MENU) {
      if (lt) invoke('leaderboard')
      else invoke('togglePause')
      return
    }
    // View: tap toggles first/third person, hold restarts. LT+View is
    // the leaderboard (Tab's job), so a stray tap never wipes a run.
    if (down & VIEW) { viewAt = now; viewHeld = false }
    if ((bits & VIEW) && !viewHeld && now-viewAt > 650) {
      viewHeld = true
      if (!lt) invoke('reset')
    }
    if ((up & VIEW) && !viewHeld && now-viewAt < 650) {
      if (lt) invoke('leaderboard')
      else invoke('toggleView')
    }
    if (state.paused) {
      // The radio's chords still work paused, as U and M do: opening the
      // tuner pauses the game, so LT+D-pad up must also close it (and
      // LT+D-pad down turn it on or off) rather than only move focus.
      // Bare D-pad below still walks the menu.
      if (lt && (down & UP)) { invoke('openRadio'); return }
      if (lt && (down & DOWN)) { invoke('toggleMusic'); return }
      // Analog sticks: left moves focus (with repeat), right scrolls /
      // pans the map. ui.padAxes routes to the atlas when it is open.
      ui.padAxes?.(x*move, y*move, u*aim, v*aim, dt)
      const dir = Math.abs(y) > .55 && Math.abs(y) >= Math.abs(x) ? (y > 0 ? 2 : -2)
        : Math.abs(x) > .55 ? (x > 0 ? 1 : -1) : 0
      if (dir && dir !== navDir) { ui.navigate(dir); navDir = dir; navAt = now }
      else if (dir && now-navAt > 420) { ui.navigate(dir); navAt = now-260 }
      else if (!dir) navDir = 0
      if (down & LB) ui.navigate(-3)
      else if (down & RB) ui.navigate(3)
      else if (down & B) invoke('togglePause')
      else if (down & A) ui.navigate(0)
      else if (down & X) ui.navigate(4)
      else if (down & Y) invoke('map')
      else if (down & UP) ui.navigate(-2)
      else if (down & DOWN) ui.navigate(2)
      else if (down & LEFT) ui.navigate(-1)
      else if (down & RIGHT) ui.navigate(1)
      return
    }
    if ((down & Y) && !lt) return invoke('map')
    if ((down & Y) && lt) invoke('dance')
    // LT chords for the keyboard-only verbs: flips, dance (above),
    // hide HUD, walk/strafe toggles. Bare buttons keep their jobs.
    if (lt && (down & A)) invoke('flipFront')
    if (lt && (down & B)) invoke('flipBack')
    if (lt && (down & RS)) invoke('hide')
    if (lt && (down & LS)) pad.walk = !pad.walk
    // The radio, M and U on a keyboard: LT+D-pad up opens the tuner,
    // down turns it on or off. Bare D-pad keeps the emotes below.
    if (lt && (down & UP)) invoke('openRadio')
    if (lt && (down & DOWN)) invoke('toggleMusic')
    if (lt && (down & X)) { /* throw, below */ }
    if (down & RS) { rsAt = now; rsZoomed = false }
    if ((up & RS) && !rsZoomed && !lt && now-rsAt < 350)
      invoke('face')
    pad.x = x*move
    pad.y = -y*move
    pad.dx = -u*aim*2.8
    pad.dy = v*aim*1.6
    // LT is also the combat chord modifier: LT+X throws, LT+RB is
    // the web gadget (crouch LB + that plants the trip web instead).
    const chord = lt && !!(bits & (X|RB))
    const zoomChord = !!(bits & RS) && !!(bits & (LB|RB))
    if (zoomChord) rsZoomed = true
    pad.zoom = zoomChord ? (!!(bits & LB) - !!(bits & RB))*4 : 0
    pad.run = lt && !chord && !(bits & (A|B|Y|RS|LS))
    // LT+LB is both strafe facing and sprint+crouch (the slide), so
    // the order decides, as Shift+X and Alt+Shift are separate keys:
    // LB pressed while LT is held crouches (and slides at speed);
    // LT pressed while LB is held strafes at a sprint, uncrouched.
    if ((down & LT) && (bits & LB)) lbStrafe = true
    if (!(bits & LB) || !lt) lbStrafe = false
    pad.strafe = lt && !!(bits & LB) && !zoomChord
    held.grip.set('pad',bits & RT)
    held.jump.set('pad',(bits & A) && !lt)
    held.dive.set('pad',(bits & B) && !lt)
    held.attack?.set('pad',(bits & X) && !chord)
    held.webShot?.set('pad',(bits & RB) && !chord && !zoomChord)
    held.throwProp?.set('pad',chord && (bits & X))
    held.gadget?.set('pad',chord && (bits & RB))
    held.tripWeb?.set('pad',chord && (bits & RB) && (bits & LB))
    pad.crouch = !!(bits & LB) && !zoomChord && !lbStrafe
    held.dodge?.set('pad',(bits & LS) && !lt)
    if (!lt && (down & DPAD)) {
      // While dancing, left/right switch the dance instead of emoting.
      if (down & LEFT) { if (state.dancing) invoke('previousDance'); else pad.emote = 'selfie' }
      else if (down & RIGHT) { if (state.dancing) invoke('nextDance'); else pad.emote = 'point' }
      else pad.emote = down & UP ? 'wave' : 'thumbs'
    }
  }

  on(window,'gamepadconnected',e=>{
    if (index !== undefined || !usable(e.gamepad)) return
    adopt(e.gamepad)
  })
  on(window,'gamepaddisconnected',e=>{if(e.gamepad.index === index) disconnect()})
  // A pad plugged in before the page loaded only reports on a press in
  // some browsers; if it is already visible, take it now.
  const already = [...(navigator.getGamepads?.() ?? [])].find(usable)
  if (already) adopt(already)
  return pad
}

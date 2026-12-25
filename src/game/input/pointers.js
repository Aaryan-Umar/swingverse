// Touch uses a floating walk stick, free camera drag, and a second stick
// embedded in the swing button so both thumbs can stay down through a turn.
// The three action buttons are one cluster under the right thumb, found
// by feel and slid between without lifting (cluster.js).
import { land, slide } from './cluster.js'
import { steady } from './steady.js'

const SLOP = 22
// How far the swing button has to be thrown to ask for a corner, as a
// share of its travel, and how far back it has to come to be thrown again.
const THROW = .82, SETTLE = .6
// What keeps its own text selection, callout and drag on a long press.
export const KEEPS = 'input,textarea,[contenteditable]:not([contenteditable="false"])'

export function pointers(on, canvas, state, held, ui, invoke, feel=()=>{}) {
  const active = new Map()
  const holds = [...ui.pad.querySelectorAll('[data-hold]')]
  const gripButton = holds.find(button=>button.dataset.hold === 'grip')
  let move, swing, pinch
  let x=0, y=0, run=false, dx=0, dy=0, zoom=0
  let aimX=0, aimY=0, whip=0
  // What the swing button's stick has turned the view by over the last few
  // ticks, and what of that is being handed back.
  const spill = [], SPILL = 12
  // Ticks between letting the line go and the jump, on a slide from Swing
  // onto Jump.
  const LATE = 2
  let backX=0, backY=0
  let locked=false, restore=false, exited=-Infinity, captureStart
  const captured = () => document.pointerLockElement === canvas
  // What the captured mouse moved, without the odd move no hand made.
  const hand = steady()
  function lock(event) {
    if (captured() || !canvas.requestPointerLock || state.paused) return
    captureStart = {x:event.clientX, y:event.clientY}
    // Request during the initiating mouse gesture. A denied request leaves
    // the existing drag path in place, including in embedded browsers.
    try { canvas.requestPointerLock()?.catch(()=>{}) } catch {}
  }
  function pauseChanged() {
    if (!state.paused) {
      restore = false
      return
    }
    if (captured()) {
      restore = true
      locked = false
      document.exitPointerLock()
    }
  }
  on(document,'pointerlockchange',()=>{
    hand.reset()
    if (captured()) {
      if (state.paused) return document.exitPointerLock()
      locked = true
      for (const p of active.values()) if (p.role === 'mouse') release(p)
    } else if (locked) {
      // Browsers often consume Escape and only report the capture loss.
      locked = false
      restore = true
      exited = performance.now()
      if (!state.paused) invoke('togglePause')
    }
  })
  on(window,'mousemove',e=>{
    if (!captured() || state.paused || !(e.movementX || e.movementY)) return
    // A browser can report the same warp either side of pointerlockchange,
    // even frames apart. Keep the origin until the first genuine turn.
    if (captureStart) {
      const {x,y} = captureStart
      const endX = x + e.movementX, endY = y + e.movementY
      const origin = Math.hypot(endX,endY) < 2
      const center = !locked && Math.hypot(endX-innerWidth/2,endY-innerHeight/2) < 2
      if ((origin || center) && Math.hypot(e.movementX,e.movementY) > 4) return
      captureStart = null
    }
    const turn = hand.take(e.movementX, e.movementY, e.timeStamp ?? performance.now())
    if (!turn) return
    dx -= turn.dx * .0026
    dy += turn.dy * .00225
  })
  const prevent = e => e.preventDefault()
  canvas.classList.add('play-surface')
  // A press held anywhere on the game opens no menu, selects nothing and
  // drags nothing. Fields keep their own, and links their menu.
  const own = (e, links) => {
    const node = e.target?.nodeType === 1 ? e.target : e.target?.parentElement
    return !!node?.closest?.(links ? KEEPS+',a[href]' : KEEPS)
  }
  on(document,'contextmenu',e=>{ if (!own(e,true)) prevent(e) })
  on(document,'selectstart',e=>{ if (!own(e)) prevent(e) })
  on(document,'dragstart',e=>{ if (!own(e)) prevent(e) })
  // A phone starts its own long press from the touch, not the pointer:
  // cancel it where a thumb holds the game. Pointer events still arrive.
  // Buttons that act on a click (pause, the menus) are left be.
  for (const target of [canvas,...holds]) on(target,'touchstart',prevent,{passive:false})
  // A middle click on the game faces the race's checkpoint, as F does,
  // and is never a look: the browser's own (autoscroll, or a paste) is
  // stopped here, on the game alone. The wheel still zooms.
  on(canvas,'mousedown',e=>{
    if (captured() && !state.paused && (e.button === 0 || e.button === 2)) {
      held[e.button === 0 ? 'attack' : 'webShot']?.set('mouse',true); return
    }
    if (e.button !== 1) return
    prevent(e)
    if (state.paused) return
    invoke('face')
    ui.activity('keys')
  })
  on(canvas,'auxclick',e=>{ if (e.button === 1) prevent(e) })
  on(window,'mouseup',e=>{
    if (e.button === 0) held.attack?.set('mouse',false)
    if (e.button === 2) held.webShot?.set('mouse',false)
  })
  on(canvas,'wheel',e=>{
    if (state.paused) return
    prevent(e)
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1)
    zoom += Math.max(-2, Math.min(2, pixels * (e.ctrlKey ? .038 : .0075)))
  },{passive:false})

  // The race's arrow to a sphere out of view, when it shows: a target a
  // thumb can hit, at least 56 pixels each way. The race on screen, when a
  // course a player made stands in for the city's.
  function onTip(x,y) {
    const r = document.querySelector('.ink-route:not([hidden]) .tip:not(.past)')?.getBoundingClientRect()
    return !!r?.width && Math.abs(x-(r.left+r.right)/2) <= Math.max(r.width,56)/2 &&
      Math.abs(y-(r.top+r.bottom)/2) <= Math.max(r.height,56)/2
  }

  // The corner map, when it shows: a click or tap on it opens the big map.
  // Its place moves only with the window, so it is measured once a second
  // at most; a thumb finds it from a little outside its rim.
  let chart = null
  function onMap(x,y) {
    const map = document.querySelector('.ink-route:not([hidden]) .map:not([hidden])')
    if (!map) return false
    const now = performance.now()
    if (chart?.map !== map || now-chart.at > 1000) {
      const r = map.getBoundingClientRect()
      chart = {map, at:now, x:(r.left+r.right)/2, y:(r.top+r.bottom)/2, r:r.width/2}
    }
    return chart.r > 0 && Math.hypot(x-chart.x,y-chart.y) <= Math.max(chart.r,28)+4
  }
  on(canvas,'mousemove',e=>{
    if (!captured()) canvas.classList.toggle('on-map',!state.paused && onMap(e.clientX,e.clientY))
  })

  // The action buttons as they are drawn just now: each one's role, centre
  // and radius.
  function cluster() {
    const buttons = []
    for (const button of holds) {
      const r = button.getBoundingClientRect()
      if (r.width) buttons.push({role:button.dataset.hold, button, x:(r.left+r.right)/2, y:(r.top+r.bottom)/2, r:r.width/2})
    }
    return buttons
  }

  // A thumb held on the cluster has slid from one button onto another:
  // the first lets go and the second is pressed, as if it had lifted.
  function change(p, to) {
    const offSwing = p === swing
    settle(p)
    held[p.role].set(p.id,false)
    ui.press(p.role,false)
    if (p === swing) {
      swing = null
      aimX = aimY = whip = 0
      gripButton.classList.remove('thrown')
      ui.aim(0,0)
      // The slide off Swing was read as an aim on the way: hand that back.
      for (let i = 0; i < spill.length; i += 2) {
        backX += spill[i]
        backY += spill[i+1]
      }
      spill.length = 0
    }
    p.role = to.role
    if (to.role === 'grip') {
      swing = p
      // Its stick starts from where the thumb comes to rest on it, not
      // from the edge it came in over: until then it is still sliding.
      p.sliding = true
      p.calm = 0
      p.ox = p.sx = p.x
      p.oy = p.sy = p.y
    }
    // Off Swing and onto Jump in one move: the jump is pressed a moment
    // after the line is let go, as it is by a thumb that lifts and taps,
    // so it is a jump in the air and not one lost on the line.
    if (offSwing && to.role === 'jump') p.late = LATE
    else held[to.role].set(p.id,true)
    ui.press(to.role,true)
    feel(to.role)
  }
  // A press still waiting its moment is made, before whatever ends it.
  function settle(p) {
    if (!p.late) return
    p.late = 0
    held[p.role].set(p.id,true)
  }

  function down(e) {
    const touch = e.pointerType === 'touch'
    const id = e.pointerId
    if (state.paused || active.has(id) || !touch && (e.button === 1 || e.button > 2)) return
    // A thumb finds its button by feel: the nearest, from well outside its
    // drawn edge. It can slide from there onto the others.
    const buttons = touch ? cluster() : null
    const target = (touch ? land(buttons,e.clientX,e.clientY)?.button : e.target.closest('[data-hold]')) ?? canvas
    const source = { target, id, x:e.clientX, y:e.clientY, ox:e.clientX, oy:e.clientY }
    const action = target.dataset.hold
    if (e.pointerType === 'mouse' && (captured() || action)) return
    if (!action && (touch || e.button === 0) && onMap(source.x,source.y)) {
      // A press on the corner map: a click or tap opens the big map, and
      // dragged away it turns the view, as anywhere else.
      source.role = 'map'
    } else if (action) {
      if (action === 'grip') {
        if (swing) return
        swing = source
      }
      source.role = action
      if (touch) source.buttons = buttons
      held[action].set(id,true)
      ui.press(action,true)
      if (touch) feel(action)
    } else if (!touch) {
      source.role = 'mouse'
      canvas.classList.add('looking')
    } else if (onTip(source.x,source.y)) {
      // A tap on the arrow turns the view to its sphere, and is neither
      // a walk nor a look. Dragged away, it becomes an ordinary look.
      source.role = 'tip'
    } else if (!move && source.x < innerWidth * .47 && source.y > innerHeight * .53) {
      move = source
      source.role = 'walk'
      ui.stick(source.x,source.y,0,0,false)
    } else {
      if (pinch) return
      orbit(source)
    }
    prevent(e)
    active.set(id,source)
    if (e.isTrusted) target.setPointerCapture(id)
    ui.activity(touch || action ? 'touch' : 'keys')
    if (e.pointerType === 'mouse' && e.button === 0 && source.role !== 'map') lock(e)
  }

  // A thumb that has stayed where it landed: a tap, so far.
  const still = p => Math.hypot(p.x-p.ox,p.y-p.oy) <= SLOP

  // A second finger turning the view makes a pinch with the first.
  function orbit(source) {
    source.role = 'orbit'
    for (const other of active.values()) {
      if (other !== source && other.role === 'orbit') pinch = [other, source]
    }
  }

  function stick(p) {
    const a = p.x-p.ox, b = p.y-p.oy
    const d = Math.hypot(a,b)
    const walking = p === move
    const dead = walking ? 4 : 9
    const radius = walking ? 46 : 44
    const unit = Math.min(1, Math.max(0, (d-dead)/(radius-dead)))
    const scale = unit / Math.max(1,d)
    if (walking) {
      // Let a long drag pull the centre along. Changing direction then
      // takes the same thumb travel, even after crossing the whole screen.
      if (d > radius+8) {
        p.ox = p.x - a*(radius+8)/d
        p.oy = p.y - b*(radius+8)/d
      }
      run = unit > (run ? .72 : .91)
      x = a*scale
      y = -b*scale
      ui.stick(p.ox,p.oy,x*radius,-y*radius,run)
    } else {
      // Gentle response near the centre for fine aim on a long swing.
      aimX = a*scale*unit
      aimY = b*scale*unit
      // Thrown hard to one side, the held button asks for a corner swing.
      // It stays thrown until the thumb comes most of the way back, so
      // one throw is one request however long it is held over.
      const side = Math.abs(a) > Math.abs(b)*1.5 ? Math.sign(a) : 0
      if (side && unit > THROW) whip = side
      else if (unit < SETTLE || side !== whip) whip = 0
      gripButton.classList.toggle('thrown',!!whip)
      ui.aim(a*scale,b*scale)
    }
  }

  function motion(e) {
    const p = active.get(e.pointerId)
    if (!p) return
    const oldX = p.x, oldY = p.y
    p.x = e.clientX
    p.y = e.clientY
    if (p.buttons) {
      const on = p.buttons.find(b=>b.role === p.role)
      if (p.sliding) {
        p.ox = p.x
        p.oy = p.y
      }
      const to = slide(p.buttons,on,p.x,p.y,p.sliding)
      // Swing has one thumb at a time.
      if (to !== on && !(to.role === 'grip' && swing)) return change(p,to)
    }
    if (p === move || p === swing) return stick(p)
    if (p.role === 'tip' || p.role === 'map') {
      if (pinch || still(p)) return
      if (e.pointerType === 'mouse') {
        p.role = 'mouse'
        canvas.classList.add('looking')
      } else orbit(p)
    }
    if (p.role === 'orbit' && pinch) {
      const other = p === pinch[0] ? pinch[1] : pinch[0]
      const distance = (x,y)=>Math.hypot(other.x-x, other.y-y)
      zoom += (distance(oldX,oldY) - distance(p.x,p.y)) * .018
    } else if (p.role === 'mouse' || p.role === 'orbit') {
      const mouse = p.role === 'mouse'
      if (mouse && captured()) return
      if (mouse && !e.buttons) return up(e)
      dx -= (p.x-oldX) * (mouse ? .0026 : .008)
      dy += (p.y-oldY) * (mouse ? .00225 : .0056)
    }
  }

  function release(p) {
    active.delete(p.id)
    if (p.target.hasPointerCapture(p.id)) p.target.releasePointerCapture(p.id)
    if (p === move) {
      move = null
      x = y = 0
      run = false
      ui.stick()
    } else if (p.role === 'mouse') {
      canvas.classList.remove('looking')
    } else if (p.role === 'orbit') pinch = null
    else if (p.role !== 'tip' && p.role !== 'map') {
      if (p === swing) {
        swing = null
        aimX = aimY = whip = 0
        gripButton.classList.remove('thrown')
        ui.aim(0,0)
      }
      settle(p)
      held[p.role].set(p.id,false)
      ui.press(p.role,false)
    }
  }
  function up(e) {
    const p = active.get(e.pointerId)
    if (!p) return
    release(p)
    if (p.role === 'tip' && e.type === 'pointerup' && still(p)) invoke('face')
    if (p.role === 'map' && e.type === 'pointerup' && still(p)) invoke('map',e)
  }
  on(canvas,'pointerdown',down)
  on(ui.pad,'pointerdown',down)
  // Screen readers can activate a focused button without a pointer event.
  on(ui.pad,'click',e=>{
    const action = e.target.closest('[data-hold]')?.dataset.hold
    if (e.detail !== 0 || !action || state.paused) return
    held[action].set('click',true)
    held[action].set('click',false)
  })
  on(window,'pointermove',motion)
  on(window,'pointerup',up)
  on(window,'pointercancel',up)
  on(window,'lostpointercapture',up)

  function look(dt) {
    for (const p of active.values()) if (p.late && --p.late === 0) held[p.role].set(p.id,true)
    // A thumb that slid onto Swing has come to rest once it has kept
    // still for a tenth of a second.
    if (swing?.sliding) {
      if (Math.hypot(swing.x-swing.sx,swing.y-swing.sy) > 3) swing.calm = 0
      else if (++swing.calm >= 6) swing.sliding = false
      swing.sx = swing.x
      swing.sy = swing.y
    }
    const aimed = -aimX*2.75*dt, tilted = aimY*1.6*dt
    if (swing) {
      spill.push(aimed,tilted)
      if (spill.length > SPILL*2) spill.splice(0,2)
    } else spill.length = 0
    // What a slide off Swing turned the view by goes back over a few ticks.
    const giveX = Math.abs(backX) < .001 ? backX : backX*.3, giveY = Math.abs(backY) < .001 ? backY : backY*.3
    backX -= giveX
    backY -= giveY
    // `pointer` is what the pointer itself moved since the last read: all
    // of a frame's, read on its first tick (camera.js).
    const delta = { dx:dx+aimed-giveX, dy:dy+tilted-giveY, zoom, pointer:{dx,dy} }
    if (captured()) delta.locked = true
    dx = dy = zoom = 0
    return delta
  }
  function reset() {
    for (const p of active.values()) release(p)
    dx = dy = zoom = backX = backY = 0
    spill.length = 0
    hand.reset()
  }
  return {
    look, reset, get x(){return x}, get y(){return y}, get run(){return run}, get whip(){return whip},
    get aiming(){return !!swing},
    lock, pauseChanged, get restore(){return restore},
    get justExited(){return performance.now()-exited < 180},
    dispose(){
      if (captured()) document.exitPointerLock()
      canvas.classList.remove('play-surface')
    }
  }
}

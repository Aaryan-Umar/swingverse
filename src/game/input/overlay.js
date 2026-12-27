import './controls.css'
import './pages.css'
import { icon, ring } from './ink.js'
import { fill } from './stub.js'
import { markup as menuCard, key, SETTINGS, spoken, offered } from './menu.js'
import { keeper } from './keep.js'

// A toggle button (Walk) carries aria-pressed, which press() below
// keeps in step with its lit state; the rest are plain holds.
const touch = (role, label, short='', toggle=false) => `
  <button data-hold="${role}" type="button" aria-label="${label}"${toggle ? ' aria-pressed="false"' : ''}>
    ${ring}${icon(role)}${short ? `<span class="pad-label" aria-hidden="true">${short}</span>` : ''}
  </button>`

function markup(options) {
  return `
    <div class="play">
      <div class="cue">
        <div class="keys">
          <span>${key('WASD')} Move</span>
          <span>${key('Shift')} Sprint / timed pull</span>
          <span>${key('E')} Hold to swing</span>
          <span>${key('Space')} Jump</span>
          <span>${key('Q')} Dive</span>
          <span class="roomy">${key('J')} Attack · ${key('K')} Web · ${key('L')} Heavy</span>
          <span class="roomy">${key('F')}/${key('B')} Flip in the air</span>
          <span>${key('V')} First / third · ${key('N')} Map</span>
          <span class="menu-key">${key('Esc')} Menu</span>
        </div>
        <div class="gamepad">
          <span>${key('Left stick')} Move</span>
          <span>${key('A')} Jump</span>
          <span>${key('RT')} Hold to swing</span>
          <span>${key('LT')} Sprint</span>
          <span>${key('X')} Attack · ${key('RB')} Web</span>
          <span class="roomy">${key('View')} First / third person</span>
          <span>${key('Y')} Map</span>
          <span class="menu-key">${key('Menu')} Menu</span>
        </div>
      </div>
      <div class="pad">
        <div class="stick" aria-hidden="true">${ring}<i></i></div>
        ${touch('jump','Jump','Jump')}${touch('dive','Dive','Dive')}${touch('attack','Attack','Attack')}${touch('grip','Hold and drag to swing','Swing')}
        ${touch('dodge','Dodge','Dodge')}${touch('webShot','Web-shot','Web')}
        ${touch('emote','Emote: wave, point, selfie, thumbs up in turn; while dancing, next dance','Emote')}${touch('dance','Dance on or off','Dance')}
        ${touch('flipFront','Front flip: queue it on a swing, flip now in the air; on the ground, face the checkpoint','Front flip')}${touch('flipBack','Back flip: queue it on a swing, flip now in the air; on the ground, hood up or down','Back flip')}
        ${touch('crouch','Crouch: hold, tap to latch; while running, tap to slide','Crouch')}${touch('walk','Walk: tap to toggle slow walking on or off','Walk',true)}
      </div>
      <output></output>
    </div>
    <div class="corner" role="group" aria-label="Game">
      <button class="pause" type="button" data-nopad data-do="togglePause" aria-label="Pause" title="Pause (Esc)"
              aria-keyshortcuts="P Escape /" aria-haspopup="dialog">${ring}${icon('pause')}</button>
    </div>
    <dialog class="card" aria-labelledby="pause-title">
      <article>${menuCard(options)}
      </article>
      <article class="race" tabindex="-1" hidden></article>
      <article class="panel" tabindex="-1" hidden></article>
      <article class="atlas" tabindex="-1" aria-labelledby="atlas-title" hidden></article>
    </dialog>`
}

export function overlay(on, state, invoke, canPulse=false) {
  const root = document.createElement('div')
  root.className = 'ink-controls'
  // What the settings show: the game's state, and whether the page is
  // fullscreen. What this device can do decides which are offered at all.
  const fullActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement)
  const looks = () => ({...state, fullscreen:fullActive()})
  // `rumble`: whether the gamepad in use can rumble, asked of the pad (controls.js).
  let rumbles = () => false
  const device = {pulse:canPulse, fullscreen:!!(document.fullscreenEnabled || document.webkitFullscreenEnabled),
    get rumble(){ return !!rumbles() }}
  const initial = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'
  root.innerHTML = markup({signup:__SIGNUP__, state:looks(), device, mode:initial})
  const get = query => root.querySelector(query)
  const menu = get('dialog'), pad = get('.pad'), cue = get('.cue')
  // What the dialog holds over its backdrop while it is open, the radio's
  // tuner (keep.js). The rest of the HUD steps back while paused: every
  // page of the menu has the way to what it offered (controls.css).
  const kept = keeper(menu, document.body), {keep, place} = kept
  const corner = get('.corner')
  // The top-right row: Multiplayer and the course (live.js), each the way
  // straight to its page of the menu, docked before Pause in that order.
  function dock(node) {
    corner.insertBefore(node, corner.querySelector('.pause'))
  }
  const output = get('output'), base = get('.stick'), knob = get('.stick i')
  // The swing mark itself, not the ring behind it or the Swing label
  // after it: aim() slides it with the thumb.
  const swing = get('[data-hold="grip"] svg:not(.rim)')
  const settings = get('.settings'), full = get('.settings [data-do="fullscreen"]')
  const switches = SETTINGS.map(entry=>[entry,get('.settings [data-do="'+entry.do+'"]')])
  let mode = initial
  let lastSound = state.sound, lastMusic = state.music, hidden = state.hide, fade, queued, summit = false, shown = false
  const notice = () => {
    output.textContent = state.boundary ? 'City limit · Turn back' : ''
  }
  root.classList.add(mode)
  document.body.append(root)

  // Each switch shows its state: the word under its name, its mark, and
  // for one that is on or off, its pressed state (menu.js).
  function paint() {
    const now = looks()
    for (const [entry,button] of switches) {
      const look = entry.show(now)
      if ('on' in look) button.setAttribute('aria-pressed',String(look.on))
      button.setAttribute('aria-label',spoken(entry,look))
      const word = button.querySelector('b')
      if (word.textContent !== look.value) word.textContent = look.value
      if (button.dataset.icon !== look.icon) {
        button.querySelector('svg').outerHTML = icon(look.icon)
        button.dataset.icon = look.icon
      }
    }
  }
  const showFull = paint
  const actions = get('.actions'), leaders = get('.actions [data-do="board"]')
  const pauseCard = get('article'), raceCard = get('article.race'), atlasCard = get('article.atlas')
  // The pages of the menu, each behind a tile of the main page: Account
  // ('entry'), Multiplayer ('crowd'), Map ('map') and Controls ('controls').
  // offer({label, open(panel, back, from, close), swatch?(), navigate?(step)},
  // at) shows the tile; a tap empties the panel and calls open(), and the
  // page takes the main page's place until back() (its Back) returns there.
  // `swatch()` gives the CSS background of the tile's round mark (Account's
  // portrait). openPanel(from, at) opens a page from elsewhere: 'race',
  // from the results card, where Back returns; 'play', straight from the
  // game (the top row's Multiplayer and course): there Back still goes to
  // the main page, and Escape, B, a click outside and the page's X,
  // close(), return to play. A page with a navigate(step) of its own is
  // given the gamepad while it is open, for the steps it takes.
  const tiles = Object.fromEntries([...root.querySelectorAll('.actions [data-panel]')].map(b=>[b.dataset.panel,b]))
  const entry = tiles.entry, panel = get('article.panel')
  const extras = {}
  let origin = 'menu', showing = 'entry'
  function swatch() {
    if (extras.entry) entry.querySelector('.swatch').style.background = extras.entry.swatch?.() || ''
  }
  function offer(item, at = 'entry') {
    extras[at] = item || null
    if (!tiles[at]) return
    tiles[at].hidden = !item
    if (item && at === 'entry') swatch()
    arrange()
  }
  function openPanel(from = 'menu', at = 'entry') {
    if (!extras[at]) return
    origin = from
    showing = at
    panel.replaceChildren()
    panel.dataset.page = at
    view('panel')
    extras[at].open(panel, home, from, () => invoke('togglePause'))
    if (!panel.contains(document.activeElement)) panel.focus({preventScroll:true})
  }
  // A page's Back: to the results it came from, else the main page, with
  // the focus on the page's tile.
  function home() {
    if (!menu.open || panel.hidden) return false
    extras[showing]?.close?.()
    if (origin === 'race') view('race')
    else view('menu', tiles[showing] || leaders)
    origin = 'menu'
    swatch()
    return true
  }
  // Escape, B and a click outside the card come here first, and close what
  // a kept piece has open before anything else; then from a page one step
  // back, the way it came: to the main page, the results, or (straight from
  // play) nowhere, so the game goes on. Says whether it went back.
  function back() {
    if (!menu.open) return false
    if (kept.back()) return true
    if (panel.hidden || origin === 'play') return false
    return home()
  }
  // Get Updates, in the card's stub, in a build that has it. Once the
  // address is on the list it says so instead.
  const signup = __SIGNUP__ ? fill(get('article .stub'), 'menu') : null
  let raceKeys = null, atlasKeys = null, atlasAxes = null
  // The Leaderboard is a tile when there is one. A setting shows only to
  // the players it is for (a touch screen's own while touch is in use) and
  // where the device can do it. They share one row, or two when there are
  // too many for one: the count sets the columns (controls.css).
  function arrange() {
    leaders.hidden = !state.board
    actions.dataset.n = [...actions.children].filter(b=>!b.hidden).length
    for (const [entry,button] of switches) button.hidden = !offered(entry,mode,device,state)
    const shown = switches.filter(([,button])=>!button.hidden).length
    settings.dataset.n = shown
    settings.style.setProperty('--n',shown)
  }
  arrange()
  // The dialog shows the pause card, the race's results and leaderboard,
  // the offered panel or the big map. Back on the card, the focus goes to `to`.
  function view(name, to=leaders) {
    menu.classList.toggle('card', name === 'menu')
    menu.dataset.page = name
    raceCard.hidden = name !== 'race'
    panel.hidden = name !== 'panel'
    atlasCard.hidden = name !== 'atlas'
    pauseCard.hidden = name !== 'menu'
    if (name === 'menu' && menu.open) to.focus()
  }
  on(document,'fullscreenchange',showFull)
  on(document,'webkitfullscreenchange',showFull)
  showFull()

  async function fullscreen() {
    if (full.hidden) return
    const doc = document, page = doc.documentElement
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        await (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc)
      } else {
        await (page.requestFullscreen || page.webkitRequestFullscreen).call(page)
      }
    } catch { showFull() }
  }
  on(root,'click',e=>{
    if (e.target === menu) invoke('togglePause')
    else {
      const tile = e.target.closest('.actions [data-panel]')
      if (tile) return openPanel('menu', tile.dataset.panel)
      const hit = e.target.closest('[data-do]'), action = hit?.dataset.do
      if (action) invoke(action,e)
    }
  })
  on(menu,'cancel',e=>{
    e.preventDefault()
    invoke('togglePause',e)
  })
  function update() {
    get('.play').hidden = state.hide || state.paused
    corner.hidden = state.hide
    // The health/XP plates live outside this root (expansion/), so the
    // hidden state is named on it for controls.css to step them back
    // with the rest of the HUD, as it does while paused.
    root.classList.toggle('hud-hidden',!!state.hide)
    if (summit !== state.summit) {
      summit = state.summit
      if (summit && !shown && !state.hide && !state.paused) {
        cue.hidden = false
        cue.classList.remove('done')
        shown = true
      }
    }
    if (state.hide || state.paused) cue.hidden = true
    else if (hidden) {
      cue.hidden = false
      cue.classList.remove('done')
    }
    hidden = state.hide
    if (menu.open !== state.paused) {
      if (state.paused) {
        arrange()
        swatch()
        menu.showModal()
        place()
      }
      else {
        if (!panel.hidden) extras[showing]?.close?.()
        menu.close()
        if (root.contains(document.activeElement)) document.activeElement.blur()
        view('menu')
        place()
      }
    }
    if (leaders.hidden === state.board || state.paused) arrange()
    if (state.paused) signup?.paint()
    const {sound} = state, score = lastMusic
    lastMusic = state.music
    paint()
    if (fade && (state.boundary || state.paused || state.hide)) {
      clearTimeout(fade)
      fade = null
    }
    if (!fade) notice()
    // A note queued in the menu (say below) shows on the way back
    // into play, where the row that named the setting is gone.
    if (queued && !state.paused && !state.hide && !state.boundary) {
      const {text,time} = queued
      queued = null
      say(text,time)
    }
    if (lastSound !== sound || score !== lastMusic) {
      const said = lastSound !== sound ? 'Sound '+(sound ? 'on' : 'off') : 'Music '+(lastMusic ? 'on' : 'off')
      lastSound = sound
      say(said)
    }
  }
  // A short note at the foot of the screen, in place of the controls strip,
  // such as Sound on. Never over the menu or the city limit: a note made
  // in the menu -- a setting whose effect only shows back in play, such
  // as FP cam, Anim lab or the expressive lenses -- is kept (the latest
  // only) and shown on resume (update above), not dropped. It returns a
  // function that takes this note back early, if it still shows or waits.
  function say(text, time=1300) {
    if (state.paused) {
      const own = queued = {text,time}
      return () => { if (queued === own) queued = null }
    }
    if (state.hide || state.boundary) return () => {}
    queued = null
    cue.hidden = true
    output.textContent = text
    clearTimeout(fade)
    const own = fade = setTimeout(()=>{ fade=null; notice() },time)
    return () => {
      if (fade !== own) return
      clearTimeout(fade)
      fade = null
      notice()
    }
  }
  function activity(device) {
    if (mode !== device) {
      // A lit Walk toggle is not a thumb down: it must not keep the
      // pad on show once another device takes over.
      if (mode === 'touch' && pad.querySelector('.down:not([data-hold="walk"]),.moving')) return
      root.classList.replace(mode,device)
      mode = device
      arrange()
      if (mode === 'controller' && !state.paused && !state.hide) {
        cue.hidden = false
        cue.classList.remove('done')
      }
    }
    if (mode !== 'controller') cue.classList.add('done')
  }
  function unplug() {
    if (mode === 'controller') activity(initial)
  }
  function navigate(step) {
    if (!atlasCard.hidden && atlasKeys) return atlasKeys(step)
    if (!raceCard.hidden) return raceKeys?.(step)
    // A panel's own steps first, where it has them; a step it leaves
    // (false) is the walk's below.
    const own = !panel.hidden && extras[showing]?.navigate
    if (own && own(step) !== false) return
    if (Math.abs(step) === 3) return
    // Step 4 is X, the map's clear-pin and the customizer's preview
    // turn (both handled above); on a page with no X job it does
    // nothing, rather than walking focus down a row as a big step 2.
    if (Math.abs(step) === 4) return
    // The buttons on show, in reading order, on the card or the offered
    // panel: none that is hidden or meant for another kind of player, and
    // a link marked for the pad (renderboy.js).
    const card = panel.hidden ? pauseCard : panel
    const buttons = [...card.querySelectorAll('button,a[data-pad],input[type="range"],select,[role="slider"][tabindex]'),...kept.buttons()].filter((b,i,all)=>all.indexOf(b)===i && !b.disabled && b.getClientRects().length && getComputedStyle(b).visibility === 'visible')
    if (!buttons.length) return
    const i = Math.max(0,buttons.indexOf(document.activeElement))
    if (!step) return buttons[i].click?.()
    // Left/right on a slider or select adjusts it instead of moving.
    const focused = buttons[i]
    if (Math.abs(step) === 1 && focused.tagName === 'INPUT' && focused.type === 'range') {
      const lo = parseFloat(focused.min || 0), hi = parseFloat(focused.max || 100)
      const by = parseFloat(focused.step) || (hi-lo)/20 || 1
      focused.value = String(Math.max(lo, Math.min(hi, parseFloat(focused.value || lo) + step*by)))
      focused.dispatchEvent(new Event('input',{bubbles:true}))
      focused.dispatchEvent(new Event('change',{bubbles:true}))
      return
    }
    if (Math.abs(step) === 1 && focused.getAttribute?.('role') === 'slider') {
      focused.dispatchEvent(new KeyboardEvent('keydown',{key:step > 0 ? 'ArrowRight' : 'ArrowLeft',code:step > 0 ? 'ArrowRight' : 'ArrowLeft',bubbles:true}))
      return
    }
    if (Math.abs(step) === 1 && focused.tagName === 'SELECT') {
      focused.selectedIndex = Math.max(0, Math.min(focused.options.length-1, focused.selectedIndex+step))
      focused.dispatchEvent(new Event('input',{bubbles:true}))
      focused.dispatchEvent(new Event('change',{bubbles:true}))
      return
    }
    if (Math.abs(step) === 1) {
      buttons[(i+step+buttons.length)%buttons.length].focus()
      return
    }
    // Up and down: the nearest row of buttons that way, and in it the one
    // nearest across. Past the last row, round to the first. Rows are read
    // from where the buttons sit, so a card in two columns works too.
    const centre = b => {
      const r = b.getBoundingClientRect()
      return {b, x:r.left+r.width/2, y:r.top+r.height/2}
    }
    const here = centre(buttons[i]), sign = Math.sign(step)
    const others = buttons.filter(b=>b !== buttons[i]).map(centre)
    if (!others.length) return
    const ahead = others.filter(o=>(o.y-here.y)*sign > 8)
    const pool = ahead.length ? ahead : others
    const ys = pool.map(o=>o.y)
    const line = sign > 0 ? Math.min(...ys) : Math.max(...ys)
    const row = pool.filter(o=>Math.abs(o.y-line) <= 12)
    row.sort((m,n)=>Math.abs(m.x-here.x)-Math.abs(n.x-here.x))
    row[0].b.focus()
  }
  function stick(x,y,dx,dy,run) {
    if (x === undefined) {
      base.classList.remove('moving','run')
      base.style.transform = knob.style.transform = ''
      return
    }
    base.classList.add('moving')
    base.classList.toggle('run',run)
    base.style.transform = 'translate('+x+'px,'+y+'px)'
    knob.style.transform = 'translate('+dx+'px,'+dy+'px)'
  }
  function aim(x,y) {
    swing.style.transform = 'translate('+x*16+'px,'+y*16+'px)'
  }
  function press(role, pressed) {
    const button = get('[data-hold="'+role+'"]')
    button.classList.toggle('down',pressed)
    if (button.hasAttribute('aria-pressed'))
      button.setAttribute('aria-pressed',String(!!pressed))
  }
  function dispose() {
    clearTimeout(fade)
    if (menu.open) menu.close()
    root.remove()
  }
  update()
  // A setting's short name, as the game finds out what it is.
  function rename(action, name) {
    const word = get('.settings [data-do="'+action+'"] span')
    if (word) word.textContent = name
    const entry = SETTINGS.find(e=>e.do === action)
    if (entry) entry.name = entry.label = name
    paint()
  }
  // Analog sticks while paused: the atlas pans/zooms; elsewhere the
  // right stick scrolls the open card/panel.
  function padAxes(x, y, u, v, dt) {
    if (!atlasCard.hidden && atlasAxes) return atlasAxes(x, y, u, v, dt)
    if (Math.abs(v) > .12 || Math.abs(u) > .12) {
      const card = panel.hidden ? pauseCard : panel
      const scroller = card.querySelector('.list,.cz-grid,.guide') || card
      scroller.scrollTop += v*900*dt
      scroller.scrollLeft += u*900*dt
    }
  }
  return {pad, update, say, rename, fullscreen, activity, stick, aim, press, navigate, padAxes, unplug, dispose, view, offer, openPanel, back, home, keep, dock,
    // Whether the pause card itself is up: not the results, a board or a panel.
    get card(){return menu.open && !pauseCard.hidden},
    raceCard, atlasCard, set raceKeys(fn){raceKeys=fn}, set atlasKeys(fn){atlasKeys=fn}, set atlasAxes(fn){atlasAxes=fn}, set rumbles(fn){rumbles=fn; arrange()},
    // Which page of the menu is open, if one is: 'entry', 'crowd', 'map' or 'controls'.
    get page(){return menu.open && !panel.hidden ? showing : null},
    // Which the dialog shows while it is open: 'menu', 'race', 'panel' or 'atlas'.
    get viewing(){return !menu.open ? null : !pauseCard.hidden ? 'menu' : !raceCard.hidden ? 'race' : !panel.hidden ? 'panel' : 'atlas'},
    get device(){return mode==='controller'?'gamepad':mode==='touch'?'touch':'keyboard'}}
}

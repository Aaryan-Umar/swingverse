import { cities, mapName, chooseMap } from '../map.js'
import { icon, head } from './input/ink.js'

// Multiplayer, the first button of the top-right row: two people, the word
// and how many are playing right now, a red dot and the number. It asks the
// Worker every thirty seconds while the tab is on show. Below 100 players,
// or while the number cannot be had, it is the word alone. Short of room
// (a phone), the people stand for the word. It is there while the HUD is
// up, from the first answer, and a click or a tap opens the Multiplayer
// page of the pause menu straight away. It asks for a number and sends
// nothing.

// Fewer than this and the pill shows no number.
export const floor = 100
// How often to ask, while the tab is on show. Every open tab asks, so this
// sets most of the Worker's requests; twice a minute keeps the number
// current without one from every tab every few seconds.
export const every = 30000
// How long a credit reads in full before it folds to its mark (main.js).
export const hold = 4000

export const worth = n => Number.isSafeInteger(n) && n >= floor
// What a screen reader hears: the count where the pill shows it.
export const spoken = n => worth(n) ? n.toLocaleString('en')+' playing now, open multiplayer' : 'Open multiplayer'

// The count, or null when it cannot be had: no database, an error, a slow
// answer or no network. It goes with the site's own cookies, of which the
// game sets none: a page served from behind a sign-in still gets its count.
export async function ask(get = globalThis.fetch) {
  const control = new AbortController()
  const timer = setTimeout(()=>control.abort(),8000)
  try {
    const response = await get('/play/live',{credentials:'same-origin',referrerPolicy:'origin',signal:control.signal})
    if (response.status !== 200) return null
    const data = await response.json()
    return Number.isSafeInteger(data?.live) && data.live >= 0 ? data.live : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Asks now and every `period` after, only while the page is on show: hidden,
// it stops; on show again, it asks at once. Each answer goes to `emit`.
export function poll(read, emit, {page = document, wait = setTimeout, stop = clearTimeout, period = every} = {}) {
  let timer = 0, asking = false, ended = false
  async function tick() {
    timer = 0
    if (page.hidden || asking || ended) return
    asking = true
    const n = await read()
    asking = false
    if (ended) return
    emit(n)
    if (!page.hidden) timer = wait(tick,period)
  }
  function seen() {
    if (page.hidden) { stop(timer); timer = 0 }
    else if (!timer) tick()
  }
  page.addEventListener('visibilitychange',seen)
  tick()
  return {
    end() { ended = true; stop(timer); timer = 0; page.removeEventListener('visibilitychange',seen) },
    get waiting() { return !!timer }
  }
}

const style = `
/* Multiplayer and the course are the first two buttons of the top-right
   row (input/overlay.js, controls.css): Multiplayer, the course, then
   Pause, one row on every device and width that never wraps and never
   moves the map. Each is a round pill, for each is pressed. Not yet
   answered, Multiplayer is out of the row. */
.ink-live, button.ink-live {
  position:relative;
  display:flex;
  align-items:center;
  justify-content:flex-end;
  flex:none;
  min-height:44px;
  margin:0;
  padding:0;
  border:0;
  background:none;
  color:#fff3dc;
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  cursor:pointer;
  pointer-events:auto;
  touch-action:manipulation;
  -webkit-tap-highlight-color:transparent;
  user-select:none;
  -webkit-user-select:none;
  opacity:0;
  visibility:hidden;
  transition:opacity .45s ease,visibility 0s .45s;
}
.ink-live:not(.on) {position:absolute;right:100%}
.ink-live.on {opacity:1;visibility:visible;transition:opacity .45s ease}
.ink-live .chip, .ink-city .chip {
  display:flex;
  align-items:center;
  gap:7px;
  height:36px;
  padding:0 13px 0 11px;
  border-radius:999px;
  background:rgba(22,19,40,.78);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
  white-space:nowrap;
  transition:background .15s;
}
.ink-live:focus {outline:none}
.ink-live:focus-visible .chip {outline:2px solid #ef6161;outline-offset:3px}
@media (hover:hover) {.ink-live:hover .chip {background:rgba(22,19,40,.92)}}
.ink-live .people, .ink-city .chip svg {width:17px;height:17px;fill:#ffbd75;flex:none}
/* How many play now: a red dot and the number, after the word. */
.ink-live .count {display:none;align-items:center;gap:6px;margin-left:2px}
.ink-live.counted .count {display:flex}
.ink-live .dot {
  flex:none;
  width:8px;
  height:8px;
  border-radius:50%;
  background:#ff4d5e;
  box-shadow:0 0 0 3px rgba(255,77,94,.28);
  animation:ink-live 1.6s ease-in-out infinite;
}
@keyframes ink-live {50% {box-shadow:0 0 0 5px rgba(255,77,94,.08)}}
/* The number rolls: the old one slides out as the new one slides in, in a
   window one line tall. Figures of one width keep the pill from twitching. */
.ink-live .n {
  position:relative;
  display:block;
  height:1.06em;
  overflow:hidden;
  padding-right:.1em;
  margin-right:-.1em;
  font-variant-numeric:tabular-nums;
}
.ink-live .n b {display:block;font:inherit;line-height:1.06;transition:transform .38s cubic-bezier(.2,.8,.2,1)}
.ink-live .n b.out {position:absolute;left:0;top:0}
/* A phone, or a frame: the people stand for the word, which the button
   still says in full to a screen reader. */
@media (max-width:599px) {
  .ink-live .name {display:none}
}
body:has(>#open-full) .ink-live .name {display:none}
/* A phone on its side: during a run the clock's notes reach across the
   top, and the people stand for the word there too. */
@media (max-height:480px) and (max-width:899px) {
  body:has(.ink-route:not([hidden]) .watch:not([hidden])) .ink-live .name {display:none}
}
/* A touch screen: pills a little smaller, each in a target 44px tall. */
.ink-controls.touch :is(.ink-live,.ink-city) {font-size:15px}
.ink-controls.touch :is(.ink-live,.ink-city) .chip {height:34px;padding:0 11px 0 10px;gap:6px}
/* In a frame (the X card) the link to the full game holds the corner;
   Multiplayer is smaller, and gives way to the race clock on a narrow
   frame, and to the title card on the X card's own size. */
body:has(>#open-full) .ink-live {font-size:15px}
body:has(>#open-full) .ink-live .chip {height:32px;padding:0 11px 0 10px}
@media (max-width:384px) {
  body:has(>#open-full):has(.ink-route .watch:not([hidden])) .ink-live {position:absolute;right:100%;opacity:0;visibility:hidden}
}
@media (max-width:419px) and (max-height:300px) {
  body:has(>#open-full):has(.ink-route .watch:not([hidden])) .ink-live,
  body:has(>#open-full):has(.ink-route .hint:not([hidden])) .ink-live {position:absolute;right:100%;opacity:0;visibility:hidden}
}
/* A small phone on its side: the title card shares the top with the row,
   so Multiplayer gives way, in its place, while the card shows. */
@media (max-height:350px) and (min-width:420px) and (max-width:699px),(max-height:480px) and (min-aspect-ratio:3/2) and (max-width:899px) {
  body:has(.ink-controls.touch):not(:has(>#open-full)):has(.ink-route .hint:not([hidden])) .ink-live {opacity:0;visibility:hidden}
}
@media (prefers-reduced-motion:reduce) {
  .ink-live,.ink-live.on,.ink-live .n b {transition:none}
  .ink-live .dot {animation:none}
}

/* The course: the pill after Multiplayer, with the course raced now, the
   city's name on its own course, and a folded map: it opens the Map page
   of the pause menu, every course and the big map. Not in a frame: the
   full game has it. */
.ink-city {
  position:relative;
  flex:none;
  display:flex;
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  color:#fff3dc;
  user-select:none;
  -webkit-user-select:none;
  opacity:0;
  visibility:hidden;
  transition:opacity .45s ease,visibility 0s .45s;
}
.ink-city:not(.on) {position:absolute;right:100%}
.ink-city.on {opacity:1;visibility:visible;transition:opacity .45s ease}
.ink-city button {
  display:flex;
  align-items:center;
  min-height:44px;
  min-width:0;
  max-width:100%;
  margin:0;
  padding:0;
  border:0;
  background:none;
  color:inherit;
  font:inherit;
  letter-spacing:inherit;
  text-transform:inherit;
  cursor:pointer;
  pointer-events:auto;
  touch-action:manipulation;
  -webkit-tap-highlight-color:transparent;
}
.ink-city button:focus {outline:none}
.ink-city .chip {min-width:0;max-width:100%}
/* A long course name is cut short before the row runs into the map. */
.ink-city .toggle .name {min-width:0;max-width:min(260px,calc(100vw - 360px));overflow:hidden;text-overflow:ellipsis}
.ink-controls.touch .ink-city .toggle .name {max-width:min(240px,calc(100vw - 300px))}
/* Upright, the row is held right of the map: past a long name and a big
   count, the course's name gives up the room, never the map. */
@media (max-width:599px) {
  body:not(:has(>#open-full)) .ink-controls .corner {left:calc(var(--left) + var(--gx) + var(--map) + 8px)}
  .ink-controls .corner>.ink-city.on {flex:0 1 auto;min-width:0}
}
.ink-city .toggle:focus-visible .chip {outline:2px solid #ef6161;outline-offset:3px}
@media (hover:hover) {.ink-city .toggle:hover .chip {background:rgba(22,19,40,.92)}}
body:has(>#open-full) .ink-city {display:none}
@media (prefers-reduced-motion:reduce) {
  .ink-city,.ink-city.on,.ink-city .chip {transition:none}
}
`

// Two people, for Multiplayer, and a folded map, for the course.
const people = '<svg class="people" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8.5" cy="7" r="3.6"/><circle cx="17" cy="8" r="3"/>'+
  '<path d="M1.5 20.5c.4-4.6 3.2-7.2 7-7.2s6.6 2.6 7 7.2zm14.8 0c-.1-2.4-.9-4.3-2.3-5.7.9-.5 1.9-.8 2.9-.8 3.3 0 5.4 2.2 5.8 6.5z"/></svg>'
const mapMark = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 5.6 7.7 3.3l-.2 15.5-5.4 2.3zM9 3.2l6.1 2.3.1 15.4-6.4-2.2zm7.5 2.2 5.4-2.3-.2 15.5-5.3 2.3z"/></svg>'

let styled = null
function styles() {
  if (styled?.isConnected) return
  styled = document.createElement('style')
  styled.textContent = style
  document.head.append(styled)
}

export function livePill({open, read = ask, page = document} = {}) {
  styles()
  const root = document.createElement('button')
  root.type = 'button'
  root.className = 'ink-live'
  root.setAttribute('aria-haspopup','dialog')
  root.innerHTML = `<span class="chip" aria-hidden="true">${people}<span class="name">Multiplayer</span>`+
    `<span class="count"><i class="dot"></i><span class="n"><b></b></span></span></span>`
  const number = root.querySelector('.n')
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let count = null, answered = false, on = false, visible = false
  root.setAttribute('aria-label',spoken(null))
  document.body.append(root)

  root.addEventListener('click',e=>{
    e.preventDefault()
    // The focus leaves, so Space jumps again after the page.
    root.blur()
    open?.()
  })

  // A new number rolls in from below as it rises, from above as it falls.
  function write(n) {
    const text = n.toLocaleString('en')
    const current = number.querySelector('b:not(.out)')
    if (current.textContent === text) return
    for (const old of number.querySelectorAll('b.out')) old.remove()
    // The first number, or one after the word alone, does not roll.
    if (!visible || calm.matches || !current.textContent || !root.classList.contains('counted')) { current.textContent = text; return }
    const rise = n > Number(current.textContent.replace(/,/g,'')) ? 1 : -1
    const next = document.createElement('b')
    next.textContent = text
    next.style.transform = `translateY(${rise*100}%)`
    current.classList.add('out')
    number.append(next)
    void next.offsetHeight
    current.style.transform = `translateY(${-rise*100}%)`
    next.style.transform = 'translateY(0)'
    setTimeout(()=>current.remove(),420)
  }

  function paint() {
    const show = on && answered
    if (show !== visible) root.classList.toggle('on',visible = show)
    if (!visible && root === document.activeElement) root.blur()
  }

  const asking = poll(read,n=>{
    count = n
    answered = true
    if (worth(n)) write(n)
    root.setAttribute('aria-label',spoken(n))
    root.classList.toggle('counted',worth(n))
    paint()
  },{page})

  // Called every frame, `allowed` while the HUD is up. Touches the page
  // only when something changes.
  function show(allowed) {
    on = !!allowed
    paint()
  }

  return {show, node:root,
    get count() { return count },
    end() { asking.end(); root.remove() }}
}

// The course, the second button of the row: the course raced now, or the
// city's own. A click or a tap opens the Map page of the pause menu straight
// away (`open`). `show(allowed)`: while the HUD is up.
export function courseButton({open, current = mapName} = {}) {
  styles()
  const here = cities.find(c=>c.name === current) ?? cities[0]
  const root = document.createElement('nav')
  root.className = 'ink-city'
  root.setAttribute('aria-label','Course')
  root.innerHTML = `<button type="button" class="toggle" aria-haspopup="dialog">`+
    `<span class="chip">${mapMark}<span class="name"></span></span></button>`
  const toggle = root.querySelector('.toggle'), label = toggle.querySelector('.name')
  let visible = false, titled = null
  document.body.append(root)
  name(null)

  // The pill's words: the course raced now, or the city's own.
  function name(title) {
    const text = title || here.label
    if (text === titled) return
    titled = text
    label.textContent = text
    toggle.setAttribute('aria-label','Course: '+text+'. Open the map, courses and switch city')
  }
  toggle.addEventListener('click',e=>{
    e.preventDefault()
    // The focus leaves, so Space jumps again after the page.
    if (e.detail) toggle.blur()
    open?.()
  })
  function show(allowed) {
    const on = !!allowed
    if (on === visible) return
    root.classList.toggle('on',visible = on)
  }
  return {show, name, node:root, get city() { return here.name }, end() { root.remove() }}
}

// A city row's words on the Map page. Both rows used to read only the
// city and "Default" under "Main courses", so nothing said the other
// row is the city switcher (and reloads the game into that city), or
// which city the player is in while a community course is raced and
// neither row is checked. Pure so both directions stay testable.
export function cityRowWords(city,current) {
  return city.name === current
    ? {by:'You are here · main course',
       label:city.label+': you are here. Play its main course'}
    : {by:'Switch city · reloads game',
       label:'Switch to '+city.label+': reloads the game in that city, on its main course'}
}

// The Map page of the pause menu (overlay.js offer(…, 'map')): the big map,
// a tap away; the Course Builder; then every course, each city's own (the
// way to the other city; this one is the player's last), then the ones
// players published (courses/pick.js, fetched the first time the page
// opens), the course raced now marked. Choosing a course goes back to the
// game on it.
//
// `courses`: {load() (pick.js), host: {current() (the course raced now,
// {code, id}, or null on the city's own), main() (the city's own course),
// race(course), make()}}. `choose`: off to the other city, on its own
// course. `look()`: the big map. `resume()`: back to the game.
export function mapPanel({courses, look, resume, current = mapName, choose = chooseMap}) {
  const here = cities.find(c=>c.name === current) ?? cities[0]
  const node = document.createElement('div')
  node.className = 'map-page'
  node.setAttribute('role','group')
  node.setAttribute('aria-labelledby','map-title')
  const body = `<div class="go">`+
    `<button type="button" class="view" data-act="view" aria-keyshortcuts="N">${icon('map')}<span>View map</span><kbd>N</kbd></button>`+
    `<button type="button" class="build" data-act="make">${icon('brick')}<span>Course Builder</span></button></div>`+
    `<div class="courses" role="menu" aria-label="Courses"><h3>Main courses</h3>${cities.map(c=>
      `<button type="button" class="row" role="menuitemradio" data-city="${c.name}" aria-checked="false">`+
      `<span class="rank">★</span><span class="what"><span class="name"></span><span class="by"></span></span>`+
      `<span class="done"></span></button>`).join('')}<div class="community"><h3>Community courses</h3><p class="note">Loading…</p></div></div>`
  node.innerHTML = head('map-title','Map')+body
  for (const c of cities) {
    const row = node.querySelector(`[data-city="${c.name}"]`), words = cityRowWords(c,here.name)
    row.querySelector('.name').textContent = c.label
    row.querySelector('.by').textContent = words.by
    row.setAttribute('aria-label',words.label)
    row.title = words.label
  }
  const list = node.querySelector('.courses'), community = node.querySelector('.community')
  let back = () => {}, close = () => {}, picker = null

  function open(panel, done, from = 'menu', shut = done) {
    back = done
    close = shut
    // The head again, with an X where it was opened straight from play.
    node.querySelector('header').outerHTML = head('map-title','Map',from === 'play')
    const now = courses?.host.current() ?? null
    for (const row of list.querySelectorAll('[data-city]')) row.setAttribute('aria-checked',String(!now && row.dataset.city === here.name))
    panel.append(node)
    if (courses) {
      picker ??= courses.load().then(m=>m.picker(community,courses.host,()=>resume?.())).catch(()=>{ picker = null })
      picker.then(p=>{ if (node.isConnected && p) p.open() })
    }
    ;(list.querySelector('[aria-checked="true"]') ?? node.querySelector('.view')).focus({preventScroll:true})
  }
  node.addEventListener('click',e=>{
    const hit = e.target.closest('button')
    if (!hit) return
    const act = hit.dataset.act
    if (act === 'back') return back()
    if (act === 'close') return close()
    if (act === 'view') return look?.()
    if (act === 'make') return courses?.host.make()
    // A city's own course: here, from its start; the other city's, there.
    const row = hit.closest('[data-city]')
    if (!row) return
    e.preventDefault()
    if (row.dataset.city !== here.name) choose(row.dataset.city)
    else courses?.host.main()
    resume?.()
  })
  return {node, open, label:'Map'}
}

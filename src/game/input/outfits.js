// The character customizer: a full-screen suits screen offered to the
// pause menu (overlay.js offer). Top tabs (Suits, Characters, Jackets,
// Extras), a summary column, a grid of angular cards, the live figure
// framed on the right behind the screen's clear preview window, and a
// detail panel for the highlighted choice. Browsing previews on the
// figure at once; selecting equips and persists through the closet
// (main.js wardrobe). Leaving without selecting restores the equipped
// look. Layout inspired by modern suit-select screens; all artwork is
// original CSS/SVG swatches.
import './outfits.css'
import { css } from '../../player/wardrobe.js'

const spider = colour =>
  `<svg class="spider" viewBox="0 0 100 100" aria-hidden="true" style="color:${colour}">`+
  '<g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round">'+
  '<path d="M44 34 24 16 8 22M43 44 18 38 4 50M43 56 20 62 8 80M45 66 30 84 34 96"/>'+
  '<path d="M56 34 76 16 92 22M57 44 82 38 96 50M57 56 80 62 92 80M55 66 70 84 66 96"/></g>'+
  '<ellipse cx="50" cy="56" rx="10" ry="24" fill="currentColor"/>'+
  '<ellipse cx="50" cy="28" rx="8" ry="10" fill="currentColor"/></svg>'
const lock = '<svg class="lock" aria-hidden="true" viewBox="0 0 24 24">'+
  '<path d="M5.6 10.6 18.7 10l.5 11.4-13.5.6z"/><path class="line" d="M8.7 10.4C8.3 5 10 3.2 12.2 3.1s4 1.5 3.8 7"/></svg>'
const check = '<span class="check" aria-hidden="true">&#10003;</span>'

// Cards a row in the grid, for the arrow keys and the D-pad.
export const COLUMNS = 4
export const TABS = [
  {id:'suits', label:'Suits'},
  {id:'characters', label:'Characters'},
  {id:'jackets', label:'Jackets'},
  {id:'extras', label:'Extras'},
]

// The colours a set's card and detail block are painted with.
export function coloursOf(set) {
  const suit = set.suit
  return {
    main: css(set.jacket),
    accent: css(set.lining),
    side: css(suit?.side ?? set.trousers),
    emblem: css(suit?.emblem ?? set.backEmblem ?? set.lining),
    legs: css(set.trousers),
  }
}
const vars = set => {
  const c = coloursOf(set)
  return `--main:${c.main};--accent:${c.accent};--side:${c.side};--emblem:${c.emblem};--legs:${c.legs}`
}
// A torso swatch: colour-blocked chest, webbing lines on a suit, the
// spider over it; a jacket gets its lining down the middle instead.
export function torso(set) {
  const c = coloursOf(set)
  return `<i class="torso${set.suit ? ' suit' : ' jacket'}" style="${vars(set)}">`+
    (set.suit || set.backEmblem ? spider(c.emblem) : '<span class="zip"></span>')+'</i>'
}

// One card a set: torso swatch, name, equipped check, and for a locked
// set its lock and what it asks. Locked sets stay focusable, to say so.
export function markup(list, worn) {
  return list.map(({set,open,ask})=>{
    const label = set.name+(open ? '' : ', locked: '+ask)
    return `<button type="button" class="swatch card" data-outfit="${set.id}" aria-pressed="${set.id === worn}"`+
      `${open ? '' : ' aria-disabled="true"'} aria-label="${label}" title="${label}" style="${vars(set)}">`+
      torso(set)+`<b>${set.name}</b>${set.id === worn ? check : ''}`+
      `${open ? '' : lock+`<small>${ask}</small>`}</button>`
  }).join('')
}

// The people: one card each, their portrait over their name.
export function personMarkup(list, playing) {
  return list.map(p=>`<button type="button" class="swatch card person" data-person="${p.id}" aria-pressed="${p.id === playing}"`+
    ` aria-label="${p.name}" title="${p.name}"><i class="portrait"><img src="${p.picture}" alt="" width="112" height="112" loading="lazy" decoding="async"></i>`+
    `<b>${p.name}</b>${p.id === playing ? check : ''}</button>`).join('')
}

// The rope colors: one card each, named, the one in use pressed.
export function webMarkup(list, used) {
  return list.map(r=>`<button type="button" class="swatch card web" data-web="${r.id}" aria-pressed="${r.id === used}"`+
    ` aria-label="${r.name}" title="${r.name}" style="--main:${r.swatch}"><i></i><b>${r.name}</b>${r.id === used ? check : ''}</button>`).join('')
}

// Where a step goes from card `at` of `count`: +-1 along the cards,
// wrapping, +-COLUMNS up or down a column. Up from the top row is -1;
// down from the bottom row stays put.
export function step(count, at, move) {
  if (Math.abs(move) === 1) return (at+move+count)%count
  const to = at+move
  if (to < 0) return -1
  return to < count ? to : at
}

// The next tab from `at`, stepping by `by` (Q/E, L1/R1), wrapping.
export function tabStep(at, by) {
  const i = TABS.findIndex(t=>t.id === at)
  return TABS[(i+by+TABS.length)%TABS.length].id
}

// `wardrobe` (main.js): list/worn/choose for outfits, people/person/cast
// for characters, webs/web/dye for rope, hood/toggleHood, style/
// toggleStyle, rotate(angle) for the preview, preview(set)/previewPerson
// (id)/previewWeb(id) to try a look on without equipping, restorePreview
// () to put the equipped look back, and framePreview(on) to frame the
// camera on the figure while the screen is open. `name`, where there is
// one, is the username section, kept in Extras.
export function outfitPanel({wardrobe, name = null}) {
  const node = document.createElement('div')
  node.className = 'outfits customizer'
  node.setAttribute('role','group')
  node.setAttribute('aria-labelledby','outfit-title')
  node.innerHTML =
    '<div class="cz-backdrop" aria-hidden="true"></div>'+
    '<div class="cz-top">'+
      '<span class="cz-bumper" aria-hidden="true">L1</span>'+
      '<nav class="cz-tabs" role="tablist" aria-label="Customizer sections">'+
      TABS.map(t=>`<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === 'suits'}">${t.label}</button>`).join('')+
      '</nav>'+
      '<span class="cz-bumper" aria-hidden="true">R1</span>'+
      '<div class="cz-brand"><h2 id="outfit-title">Customizer</h2><span class="cz-count"></span></div>'+
    '</div>'+
    '<aside class="cz-summary" aria-label="Currently equipped">'+
      '<button type="button" class="cz-sum" data-jump="suits"><span class="cz-sum-head">Suit</span><span class="cz-sum-body"></span></button>'+
      '<button type="button" class="cz-sum" data-jump="characters"><span class="cz-sum-head">Character</span><span class="cz-sum-body"></span></button>'+
      '<button type="button" class="cz-sum" data-jump="extras"><span class="cz-sum-head">Extras</span><span class="cz-sum-body"></span></button>'+
    '</aside>'+
    '<main class="cz-main">'+
      '<section data-section="suits"><header class="cz-grid-head"><h3>Suits</h3><span class="cz-progress"></span></header>'+
      '<div class="wardrobe suits" role="group" aria-label="Suits"></div></section>'+
      '<section data-section="characters" hidden><header class="cz-grid-head"><h3>Characters</h3><span class="cz-progress"></span></header>'+
      '<div class="people" role="group" aria-label="Characters"></div></section>'+
      '<section data-section="jackets" hidden><header class="cz-grid-head"><h3>Jackets</h3><span class="cz-progress"></span></header>'+
      '<div class="wardrobe jackets" role="group" aria-label="Jackets"></div></section>'+
      '<section data-section="extras" hidden><header class="cz-grid-head"><h3>Extras</h3></header>'+
      '<div class="cz-extras">'+
        '<button type="button" class="cz-extra hood-toggle" aria-pressed="false"><b>Hood</b><span>Down</span></button>'+
        '<button type="button" class="cz-extra style-toggle" aria-pressed="false"><b>Style</b><span>Real</span></button>'+
      '</div>'+
      '<h3 class="cz-sub">Rope color</h3><div class="webs" role="group" aria-label="Rope color"></div>'+
      '<div class="cz-name"></div></section>'+
    '</main>'+
    '<div class="cz-preview" aria-label="Character preview: drag to rotate">'+
      '<span class="cz-preview-name"></span>'+
      '<button type="button" class="spin" data-spin="-1" aria-label="Rotate preview left">&#8249;</button>'+
      '<button type="button" class="spin" data-spin="1" aria-label="Rotate preview right">&#8250;</button>'+
    '</div>'+
    '<aside class="cz-detail" aria-live="polite">'+
      '<h3 class="cz-detail-name"></h3>'+
      '<div class="cz-detail-art"></div>'+
      '<div class="cz-detail-status">Ready</div>'+
      '<div class="cz-detail-state"></div>'+
      '<button type="button" class="cz-equip">Equip</button>'+
      '<div class="outfit-say" role="status"></div>'+
    '</aside>'+
    '<footer class="cz-hints">'+
      '<span><kbd>R</kbd> Rotate</span><span><kbd>Q</kbd>/<kbd>E</kbd> Tabs</span>'+
      '<span><kbd>Enter</kbd> Select</span>'+
      '<button type="button" class="back"><kbd>Esc</kbd> Close</button>'+
    '</footer>'
  const $ = q => node.querySelector(q)
  const grid = $('.jackets'), suitGrid = $('.suits'), cast = $('.people'), lines = $('.webs')
  const say = $('.outfit-say'), detail = $('.cz-detail')
  if (name) $('.cz-name').append(name.node)
  let drawn = '', back = () => {}, tab = 'suits', open_ = false
  // The highlighted choice per kind; browsing previews it, selecting equips.
  let selected = {kind:'outfit', id:null}

  function tell(text, locked=false) {
    say.textContent = text
    say.classList.toggle('locked',locked)
  }
  const entryOf = id => wardrobe.list.find(o=>o.set.id === id)
  const equipped = () =>
    selected.kind === 'outfit' ? selected.id === wardrobe.worn.id :
    selected.kind === 'person' ? selected.id === wardrobe.person.id :
    selected.kind === 'web' ? selected.id === wardrobe.web.id : false

  function paintDetail() {
    const nameEl = $('.cz-detail-name'), art = $('.cz-detail-art')
    const status = $('.cz-detail-status'), state = $('.cz-detail-state'), equip = $('.cz-equip')
    let title = '', locked = null
    if (selected.kind === 'outfit') {
      const entry = entryOf(selected.id) || entryOf(wardrobe.worn.id)
      if (!entry) return
      title = entry.set.name+(entry.set.suit ? ' Suit' : ' Jacket')
      art.innerHTML = torso(entry.set)
      art.style.cssText = vars(entry.set)
      locked = entry.open ? null : entry.ask
    } else if (selected.kind === 'person') {
      const p = wardrobe.people.find(x=>x.id === selected.id) || wardrobe.person
      title = p.name
      art.innerHTML = `<i class="portrait big"><img src="${p.picture}" alt=""></i>`
      art.style.cssText = ''
    } else if (selected.kind === 'web') {
      const r = wardrobe.webs.find(x=>x.id === selected.id) || wardrobe.web
      title = r.name+' Rope'
      art.innerHTML = `<i class="rope-art" style="--main:${r.swatch}"></i>`
      art.style.cssText = ''
    } else {
      title = selected.id === 'hood' ? 'Hood' : 'Style'
      art.innerHTML = `<i class="extra-art">${selected.id === 'hood' ? 'Hood '+(wardrobe.hood ? 'Up' : 'Down') : (wardrobe.style === 'comic' ? 'Comic' : 'Real')}</i>`
      art.style.cssText = ''
    }
    nameEl.textContent = title
    const isEquipped = equipped()
    status.textContent = locked ? 'Locked' : 'Ready'
    status.classList.toggle('locked',!!locked)
    state.innerHTML = locked ? `<span class="cz-locked">${locked}</span>` :
      isEquipped ? '<span class="cz-equipped">&#10003; Equipped</span>' :
      '<span class="cz-ready">Previewing</span>'
    equip.textContent = locked ? 'Locked' : isEquipped ? 'Equipped' : 'Equip'
    equip.disabled = !!locked || isEquipped
    $('.cz-preview-name').textContent = wardrobe.person.name+' · '+wardrobe.worn.name
  }

  function paintSummary() {
    const bodies = node.querySelectorAll('.cz-sum-body')
    const worn = wardrobe.worn
    bodies[0].innerHTML = torso(worn)+`<b>${worn.name}</b>`
    bodies[1].innerHTML = `<i class="portrait"><img src="${wardrobe.person.picture}" alt=""></i><b>${wardrobe.person.name}</b>`
    bodies[2].innerHTML = `<span class="cz-sum-extra">Hood ${wardrobe.hood ? 'Up' : 'Down'}<br>${wardrobe.web.name} rope</span>`
    const openCount = wardrobe.list.filter(o=>o.open).length
    $('.cz-count').textContent = openCount+' / '+wardrobe.list.length+' outfits'
    for (const sec of node.querySelectorAll('[data-section]')) {
      const prog = sec.querySelector('.cz-progress')
      if (!prog) continue
      if (sec.dataset.section === 'characters') prog.textContent = wardrobe.people.length+' characters'
      else {
        const list = wardrobe.list.filter(o=>sec.dataset.section === 'suits' ? o.set.suit : !o.set.suit)
        prog.textContent = list.filter(o=>o.open).length+' / '+list.length+' unlocked'
      }
    }
  }

  // Draw the cards again only when what is open has changed; pressed
  // states, summary and detail follow every paint.
  function paint() {
    const worn = wardrobe.worn.id
    const key = wardrobe.list.map(o=>o.set.id+(o.open ? '' : '-')).join()+'|'+wardrobe.people.map(p=>p.id).join()
    if (key !== drawn) {
      drawn = key
      const focused = document.activeElement?.dataset
      grid.innerHTML = markup(wardrobe.list.filter(o=>!o.set.suit),worn)
      suitGrid.innerHTML = markup(wardrobe.list.filter(o=>o.set.suit),worn)
      cast.innerHTML = personMarkup(wardrobe.people,wardrobe.person.id)
      lines.innerHTML = webMarkup(wardrobe.webs,wardrobe.web.id)
      if (focused?.outfit) node.querySelector(`[data-outfit="${focused.outfit}"]`)?.focus({preventScroll:true})
      else if (focused?.person) node.querySelector(`[data-person="${focused.person}"]`)?.focus({preventScroll:true})
    }
    for (const b of node.querySelectorAll('[data-outfit]')) {
      const on = b.dataset.outfit === worn
      b.setAttribute('aria-pressed',String(on))
      b.classList.toggle('equipped',on)
    }
    for (const b of cast.children) {
      const on = b.dataset.person === wardrobe.person.id
      b.setAttribute('aria-pressed',String(on))
      b.classList.toggle('equipped',on)
    }
    for (const b of lines.children) {
      const on = b.dataset.web === wardrobe.web.id
      b.setAttribute('aria-pressed',String(on))
      b.classList.toggle('equipped',on)
    }
    const hood = $('.hood-toggle')
    hood.setAttribute('aria-pressed',String(!!wardrobe.hood))
    hood.querySelector('span').textContent = wardrobe.hood ? 'Up' : 'Down'
    const style = $('.style-toggle')
    style.setAttribute('aria-pressed',String(wardrobe.style === 'comic'))
    style.querySelector('span').textContent = wardrobe.style === 'comic' ? 'Comic' : 'Real'
    paintSummary()
    paintDetail()
  }

  function showTab(id, focusCard=false) {
    tab = id
    for (const b of node.querySelectorAll('[data-tab]'))
      b.setAttribute('aria-selected',String(b.dataset.tab === id))
    for (const sec of node.querySelectorAll('[data-section]'))
      sec.hidden = sec.dataset.section !== id
    // Highlight the equipped item of the new tab and preview it.
    if (id === 'suits' || id === 'jackets') {
      const inTab = wardrobe.list.filter(o=>id === 'suits' ? o.set.suit : !o.set.suit)
      const current = inTab.find(o=>o.set.id === wardrobe.worn.id) || inTab[0]
      if (current) select('outfit',current.set.id)
    } else if (id === 'characters') select('person',wardrobe.person.id)
    else select('extra','hood')
    if (focusCard) focusSelected()
  }
  function focusSelected() {
    const sel = selected.kind === 'outfit' ? `[data-outfit="${selected.id}"]` :
      selected.kind === 'person' ? `[data-person="${selected.id}"]` :
      selected.kind === 'web' ? `[data-web="${selected.id}"]` :
      selected.id === 'hood' ? '.hood-toggle' : '.style-toggle'
    node.querySelector(sel)?.focus({preventScroll:true})
  }

  // Highlight a choice: detail panel updates and the figure tries it on.
  let asked = null
  function select(kind, id) {
    selected = {kind,id}
    for (const b of node.querySelectorAll('.card.focused')) b.classList.remove('focused')
    const card = kind === 'outfit' ? node.querySelector(`[data-outfit="${id}"]`) :
      kind === 'person' ? node.querySelector(`[data-person="${id}"]`) :
      kind === 'web' ? node.querySelector(`[data-web="${id}"]`) : null
    card?.classList.add('focused')
    if (kind === 'outfit') {
      const entry = entryOf(id)
      if (entry?.open) wardrobe.preview?.(entry.set)
    } else if (kind === 'person') {
      asked = id
      wardrobe.previewPerson?.(id).then(who=>{
        if (asked === id && who && who.id !== id) tell('That character could not load',true)
      })
    } else if (kind === 'web') wardrobe.previewWeb?.(id)
    paintDetail()
  }

  function equip() {
    if (selected.kind === 'outfit') {
      const {set,locked} = wardrobe.choose(selected.id)
      if (locked) tell(set.name+' · '+locked,true)
      else tell('Wearing '+set.name)
    } else if (selected.kind === 'person') {
      const id = selected.id
      asked = id
      wardrobe.cast(id).then(who=>{
        if (asked !== id) return
        paint()
        tell(who.id === id ? 'Playing '+who.name : 'That character could not load',who.id !== id)
      })
    } else if (selected.kind === 'web') {
      wardrobe.dye(selected.id)
      tell('Rope color: '+wardrobe.web.name)
    } else if (selected.id === 'hood') wardrobe.toggleHood?.()
    else wardrobe.toggleStyle?.()
    paint()
  }

  node.addEventListener('click',e=>{
    if (e.target.closest('.back')) return back()
    const tabButton = e.target.closest('[data-tab]')
    if (tabButton) return showTab(tabButton.dataset.tab,true)
    const jump = e.target.closest('[data-jump]')
    if (jump) return showTab(jump.dataset.jump,true)
    const spin = e.target.closest('[data-spin]')
    if (spin) return wardrobe.rotate?.(Number(spin.dataset.spin)*.6)
    if (e.target.closest('.cz-equip')) return equip()
    if (e.target.closest('.hood-toggle')) { select('extra','hood'); return equip() }
    if (e.target.closest('.style-toggle')) { select('extra','style'); return equip() }
    const person = e.target.closest('[data-person]')
    if (person) { select('person',person.dataset.person); return equip() }
    const line = e.target.closest('[data-web]')
    if (line) { select('web',line.dataset.web); return equip() }
    const button = e.target.closest('[data-outfit]')
    if (button) { select('outfit',button.dataset.outfit); equip() }
  })
  // Browsing previews: focus (keys, D-pad) and hover both try it on.
  const browse = e=>{
    const person = e.target.closest?.('[data-person]')
    if (person) return select('person',person.dataset.person)
    const line = e.target.closest?.('[data-web]')
    if (line) return select('web',line.dataset.web)
    const button = e.target.closest?.('[data-outfit]')
    if (button) select('outfit',button.dataset.outfit)
  }
  node.addEventListener('focusin',browse)
  node.addEventListener('mouseover',browse)

  // Dragging the preview window turns the live figure.
  const preview = $('.cz-preview')
  let dragX = null
  preview.addEventListener('pointerdown',e=>{
    if (e.target.closest('[data-spin]')) return
    dragX = e.clientX
    preview.setPointerCapture?.(e.pointerId)
  })
  preview.addEventListener('pointermove',e=>{
    if (dragX === null) return
    wardrobe.rotate?.((e.clientX-dragX)*.012)
    dragX = e.clientX
  })
  const endDrag = () => { dragX = null }
  preview.addEventListener('pointerup',endDrag)
  preview.addEventListener('pointercancel',endDrag)

  // Cards of the visible section, in reading order.
  const cards = () => [...node.querySelector(`[data-section="${tab}"]`).querySelectorAll('.card,.cz-extra')]
  function move(by) {
    const all = cards()
    if (!all.length) return
    const gridEl = all[0].parentElement
    const columns = Math.max(1,getComputedStyle(gridEl).gridTemplateColumns.split(' ').length || COLUMNS)
    const at = all.indexOf(document.activeElement)
    if (at < 0) return focusSelected()
    let to
    if (Math.abs(by) === 1) to = (at+by+all.length)%all.length
    else {
      to = at+Math.sign(by)*columns
      if (to < 0 || to >= all.length) to = at
    }
    all[to].focus({preventScroll:true})
    all[to].scrollIntoView({block:'nearest'})
  }
  node.addEventListener('keydown',e=>{
    if (name && e.target === name.field) return
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      e.preventDefault(); e.stopPropagation()
      return showTab(tabStep(tab,e.code === 'KeyE' ? 1 : -1),true)
    }
    if (e.code === 'KeyR') {
      e.preventDefault(); e.stopPropagation()
      return wardrobe.rotate?.(e.shiftKey ? -.6 : .6)
    }
    const arrows = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-COLUMNS, ArrowDown:COLUMNS}
    const by = arrows[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    move(by)
  })

  // Into the menu's panel: frame the figure, Suits first, on the worn set.
  function open(panel, done) {
    back = done
    open_ = true
    panel.append(node)
    name?.fill()
    paint()
    tell('')
    wardrobe.framePreview?.(true)
    showTab('suits',true)
  }
  // Leaving by any route: the equipped look goes back on and the camera
  // returns to the game.
  function close() {
    if (!open_) return
    open_ = false
    wardrobe.restorePreview?.()
    wardrobe.framePreview?.(false)
  }
  // A gamepad: bumpers switch tabs (+-3 from gamepad.js), the D-pad walks
  // the grid, A selects. In the name's section its own steps first.
  function navigate(step_) {
    if (Math.abs(step_) === 3) {
      showTab(tabStep(tab,Math.sign(step_)),true)
      return
    }
    if (name?.node.contains(document.activeElement)) {
      if (name.navigate(step_) !== false) return
      if (document.activeElement === name.field) return $('.hood-toggle').focus()
      return false
    }
    if (!step_) {
      const at = document.activeElement
      if (node.contains(at) && at.tagName === 'BUTTON') at.click()
      return
    }
    move(step_)
  }
  return {node, open, close, paint, navigate,
    label:'Customizer',
    swatch() {
      return `center/cover url("${wardrobe.person.picture}")`
    }}
}

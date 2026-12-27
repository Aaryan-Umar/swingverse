// The character customizer: a full-screen outfits screen offered to the
// pause menu (overlay.js offer). Top tabs (Outfits, Characters, Extras):
// suits and jackets share the one Outfits grid and the one worn slot, so
// equipping either replaces the other. A summary column, a grid of
// angular cards, the live figure
// framed on the right behind the screen's clear preview window, and a
// detail panel for the highlighted choice. Browsing previews on the
// figure at once; selecting equips and persists through the closet
// (main.js wardrobe). Leaving without selecting restores the equipped
// look. Layout inspired by modern suit-select screens; all artwork is
// original CSS/SVG swatches.
import './outfits.css'
import { css } from '../../player/wardrobe.js'
import { v2Successor } from '../closet.js'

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
  {id:'outfits', label:'Outfits'},
  {id:'characters', label:'Characters'},
  {id:'extras', label:'Extras'},
]

// A set is a suit or a jacket, never both; only one outfit is worn.
export const kindOf = set => set.suit ? 'Suit' : 'Jacket'
// The one grid's order: every suit first, then every jacket, each group
// keeping the wardrobe's own order.
export const orderedOutfits = list =>
  [...list.filter(o=>o.set.suit),...list.filter(o=>!o.set.suit)]
// The hood belongs to a jacket: over a suit it is forced down and its
// toggle disabled, without touching the stored preference, so wearing a
// jacket again brings the preference back as it was.
export const hoodState = (worn,up) =>
  worn?.suit ? {up:false,disabled:true} : {up:!!up,disabled:false}

// The preview hologram's timing, tied to a suit's actual load state
// ({cached, ready} from player/index.js wear(), via main.js preview):
// a cached suit (or a jacket/procedural suit, painted at once) shows
// nothing at all, however often it is hovered. An uncached baked suit
// shows the hologram at once and holds it until its textures and
// shell have landed -- at least minShow, so a fast load does not
// flash -- then materializes briefly and clears. Starting another
// suit, or stopping, supersedes a pending one: a stale load landing
// late never brings its hologram back. Re-starting the very load
// already showing (mouseover bubbles within a card) is a no-op.
// Equipping reveals at once once the suit has actually landed (the
// minimum hold and materialize are for browsing, not for a choice
// already made); a suit still loading keeps its placeholder until
// it lands, so the reveal never shows the fallback as the choice.
export function previewHologram({onChange = ()=>{}, minShow = 350,
    materialize = 420, now = ()=>Date.now(),
    setTimeout:setT = setTimeout, clearTimeout:clearT = clearTimeout} = {}) {
  let token = 0, timer = null, state = 'idle', name = '', current = null, landed = false
  const set = (next, nextName = name) => {
    state = next; name = nextName; onChange(state, name)
  }
  const clear = () => { if (timer !== null) clearT(timer); timer = null }
  return {
    get state() { return state },
    start(load, nextName = '') {
      if (load && load === current && state !== 'idle') return
      const mine = ++token
      clear()
      current = load ?? null
      landed = false
      if (!load || load.cached || !load.ready) { set('idle', nextName); return }
      const began = now()
      set('loading', nextName)
      const done = () => {
        if (mine !== token) return
        landed = true
        const wait = Math.max(0, minShow-(now()-began))
        timer = setT(() => {
          if (mine !== token) return
          set('materializing', nextName)
          timer = setT(() => { if (mine === token) set('idle', nextName) }, materialize)
        }, wait)
      }
      Promise.resolve(load.ready).then(done, done)
    },
    stop() { token++; clear(); current = null; landed = false; set('idle', '') },
    // The choice is made: drop the placeholder now if the actual
    // suit is already on the figure (landed, or materializing over
    // it); while it is still loading, leave the placeholder to be
    // replaced by the suit when it lands.
    reveal() {
      if (state !== 'materializing' && !(state === 'loading' && landed)) return
      token++; clear(); current = null; landed = false; set('idle', name)
    },
  }
}

// Who may swap the figure once their model lands (main.js previewPerson,
// cast, restorePreview). A person's pack can take seconds the first time,
// and browsing does not wait for it: hover Kai, then Tam, an outfit, or
// close the panel, and Kai's late arrival must not swap in over the newer
// choice -- or into the game after the panel closed, leaving someone
// playing who was never equipped. Each intent begins a token; only the
// latest may land. An equip ('cast') is the one exception: closing the
// panel ('restore') or browsing elsewhere ('cancel', via
// cancelPreviewPerson) supersedes a preview, not a choice already made,
// so the latest equip still lands after either -- but a newer preview or
// equip supersedes it, and an older equip never lands over a newer one.
export function characterGate() {
  let seq = 0, latest = null, latestCast = 0
  return {
    begin(kind) {
      const token = {kind, seq:++seq}
      latest = token
      if (kind === 'cast') latestCast = token.seq
      return token
    },
    cancel() { latest = {kind:'cancel', seq:++seq} },
    current(token) {
      return token === latest ||
        (token.kind === 'cast' && token.seq === latestCast &&
          (latest.kind === 'restore' || latest.kind === 'cancel'))
    },
  }
}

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

// One card a set: torso swatch, name, its kind (Suit or Jacket), the
// equipped check, a NEW badge on a set unlocked since it was last
// worn (closet `fresh`), and for a locked set its lock and what it
// asks. Suits
// come first under their heading, then jackets under theirs, all in the
// one grid; the headings are not cards, so arrow navigation walks the
// cards alone. Locked sets stay focusable, to say so.
export function markup(list, worn) {
  let headed = null
  return orderedOutfits(list).map(({set,open,ask,fresh})=>{
    const kind = kindOf(set)
    const head = kind === headed ? '' :
      `<h4 class="cz-group">${kind}s</h4>`
    headed = kind
    const label = set.name+', '+kind+(open ? (fresh ? ', newly unlocked' : '') : ', locked: '+ask)
    return head+`<button type="button" class="swatch card" data-outfit="${set.id}" data-kind="${kind.toLowerCase()}" aria-pressed="${set.id === worn}"`+
      `${open ? '' : ' aria-disabled="true"'} aria-label="${label}" title="${label}" style="${vars(set)}">`+
      torso(set)+`<b>${set.name}</b><span class="kind">${kind}</span>${set.id === worn ? check : ''}`+
      `${fresh ? '<span class="new" aria-hidden="true">NEW</span>' : ''}`+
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
// (id)/previewWeb(id) to try a look on without equipping,
// cancelPreviewPerson() when browsing moves off characters (a preview
// still loading must not land), restorePreview() to put the equipped
// look back, and framePreview(on) to frame the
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
      TABS.map(t=>`<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === 'outfits'}">${t.label}</button>`).join('')+
      '</nav>'+
      '<span class="cz-bumper" aria-hidden="true">R1</span>'+
      '<div class="cz-brand"><h2 id="outfit-title">Customizer</h2><span class="cz-count"></span></div>'+
    '</div>'+
    '<aside class="cz-summary" aria-label="Currently equipped">'+
      '<button type="button" class="cz-sum" data-jump="outfits"><span class="cz-sum-head">Outfit</span><span class="cz-sum-body"></span></button>'+
      '<button type="button" class="cz-sum" data-jump="characters"><span class="cz-sum-head">Character</span><span class="cz-sum-body"></span></button>'+
      '<button type="button" class="cz-sum" data-jump="extras"><span class="cz-sum-head">Extras</span><span class="cz-sum-body"></span></button>'+
    '</aside>'+
    '<main class="cz-main">'+
      '<section data-section="outfits"><header class="cz-grid-head"><h3>Outfits</h3><span class="cz-progress"></span></header>'+
      '<p class="cz-note">Suits and jackets share one slot &mdash; equipping one replaces the other.</p>'+
      '<div class="wardrobe outfits" role="group" aria-label="Outfits: suits, then jackets"></div></section>'+
      '<section data-section="characters" hidden><header class="cz-grid-head"><h3>Characters</h3><span class="cz-progress"></span></header>'+
      '<div class="people" role="group" aria-label="Characters"></div></section>'+
      '<section data-section="extras" hidden><header class="cz-grid-head"><h3>Extras</h3></header>'+
      '<div class="cz-extras">'+
        '<button type="button" class="cz-extra hood-toggle" aria-pressed="false"><b>Hood</b><span>Down</span></button>'+
        '<button type="button" class="cz-extra style-toggle" aria-pressed="false"><b>Style</b><span>Real</span></button>'+
      '</div>'+
      '<h3 class="cz-sub">Rope color</h3><div class="webs" role="group" aria-label="Rope color"></div>'+
      '<div class="cz-name"></div></section>'+
    '</main>'+
    '<div class="cz-preview" aria-label="Character preview: drag to rotate" aria-busy="false">'+
      // The hologram placeholder (outfits.css): a blue scanlined
      // figure in a light cone over a ringed pedestal, shown only
      // while a hovered suit is actually loading. Decorative -- the
      // loading state is announced by the status span after it --
      // and absolutely positioned, so it never shifts the layout or
      // blocks dragging the preview.
      '<div class="cz-hologram" hidden aria-hidden="true">'+
        '<div class="cz-holo-cone"></div>'+
        '<svg class="cz-holo-figure" viewBox="0 0 200 360" aria-hidden="true">'+
          '<defs><pattern id="cz-holo-scan" width="4" height="5" patternUnits="userSpaceOnUse">'+
            '<rect width="4" height="2" fill="#8df6ff" opacity=".5"/></pattern></defs>'+
          '<g id="cz-holo-body" fill="#19c8e8" fill-opacity=".30" stroke="#6fe9f7" stroke-opacity=".5" stroke-width="2">'+
            '<ellipse cx="100" cy="39" rx="22" ry="29"/>'+
            '<path d="M66 82 Q100 68 134 82 L124 172 Q100 182 76 172 Z"/>'+
            '<path d="M69 90 L47 154 L42 218" fill="none" stroke-width="18" stroke-linecap="round"/>'+
            '<path d="M131 90 L153 154 L158 218" fill="none" stroke-width="18" stroke-linecap="round"/>'+
            '<path d="M87 172 L79 262 L75 334" fill="none" stroke-width="22" stroke-linecap="round"/>'+
            '<path d="M113 172 L121 262 L125 334" fill="none" stroke-width="22" stroke-linecap="round"/>'+
          '</g>'+
          '<use href="#cz-holo-body" fill="url(#cz-holo-scan)" stroke="none"/>'+
          '<g fill="#e8fdff"><ellipse cx="89" cy="38" rx="7" ry="4.5" transform="rotate(-18 89 38)"/>'+
          '<ellipse cx="111" cy="38" rx="7" ry="4.5" transform="rotate(18 111 38)"/></g>'+
          '<g stroke="#c9fbff" stroke-width="3" stroke-linecap="round" fill="none">'+
            '<path d="M94 112 76 98M93 122 72 120M94 132 78 146M106 112 124 98M107 122 128 120M106 132 122 146"/></g>'+
          '<ellipse cx="100" cy="124" rx="7" ry="15" fill="#c9fbff"/>'+
        '</svg>'+
        '<div class="cz-holo-pedestal"><i class="cz-holo-ring"></i><i class="cz-holo-ring"></i><i class="cz-holo-ring"></i></div>'+
        '<div class="cz-holo-label"><b class="cz-holo-name"></b><span class="cz-holo-sub"></span></div>'+
      '</div>'+
      '<span class="cz-holo-status" role="status" aria-live="polite"></span>'+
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
      '<span class="cz-hint-slot">One outfit at a time</span>'+
      '<span><kbd>R</kbd>/<kbd>X</kbd> Rotate</span><span><kbd>Q</kbd>/<kbd>E</kbd> · <kbd>LB</kbd>/<kbd>RB</kbd> Tabs</span>'+
      '<span><kbd>Enter</kbd> Select</span>'+
      '<button type="button" class="back"><kbd>Esc</kbd> Close</button>'+
    '</footer>'
  const $ = q => node.querySelector(q)
  const grid = $('.outfits'), cast = $('.people'), lines = $('.webs')
  const say = $('.outfit-say'), detail = $('.cz-detail'), preview = $('.cz-preview')
  // The hologram placeholder over the preview window. Reduced motion
  // keeps the static placeholder while loading but drops the minimum
  // hold and the materialize sweep.
  const holo = $('.cz-hologram'), holoName = $('.cz-holo-name')
  const holoSub = $('.cz-holo-sub'), holoStatus = $('.cz-holo-status')
  const reducedMotion = typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  const hologram = previewHologram({
    minShow:reducedMotion ? 0 : 350, materialize:reducedMotion ? 0 : 420,
    onChange(state, name) {
      holo.hidden = state === 'idle'
      holo.classList.toggle('is-loading', state === 'loading')
      holo.classList.toggle('is-materializing', state === 'materializing')
      preview.setAttribute('aria-busy', String(state === 'loading'))
      if (name) holoName.textContent = name
      holoSub.textContent = state === 'materializing' ? 'Materialized' : 'Loading suit preview'
      // Announce an actual load and its landing; a cached hover
      // changes nothing here, so it announces nothing.
      if (state === 'loading') holoStatus.textContent = 'Loading '+name+' suit preview'
      else if (state === 'materializing') holoStatus.textContent = name+' suit preview ready'
      else if (!name) holoStatus.textContent = ''
    },
  })
  if (name) $('.cz-name').append(name.node)
  let drawn = '', back = () => {}, tab = 'outfits', open_ = false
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
    let title = '', locked = null, unavailable = null, fresh = false
    if (selected.kind === 'outfit') {
      const entry = entryOf(selected.id) || entryOf(wardrobe.worn.id)
      if (!entry) return
      title = entry.set.name+' '+kindOf(entry.set)
      art.innerHTML = torso(entry.set)
      art.style.cssText = vars(entry.set)
      locked = entry.open ? null : entry.ask
      fresh = !!entry.fresh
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
      const hood = hoodState(wardrobe.worn,wardrobe.hood)
      title = selected.id === 'hood' ? 'Hood' : 'Style'
      art.innerHTML = `<i class="extra-art">${selected.id === 'hood' ? 'Hood '+(hood.up ? 'Up' : 'Down') : (wardrobe.style === 'comic' ? 'Comic' : 'Real')}</i>`
      art.style.cssText = ''
      if (selected.id === 'hood' && hood.disabled)
        unavailable = 'Jackets only &mdash; the hood stays down over a suit. '+
          'Your hood choice returns when you wear a jacket again.'
    }
    nameEl.textContent = title
    const isEquipped = equipped()
    status.textContent = locked ? 'Locked' : fresh ? 'Newly unlocked' : 'Ready'
    status.classList.toggle('locked',!!locked)
    state.innerHTML = locked ? `<span class="cz-locked">${locked}</span>` :
      unavailable ? `<span class="cz-locked">${unavailable}</span>` :
      isEquipped ? '<span class="cz-equipped">&#10003; Equipped'+
        (selected.kind === 'outfit' ? ' &mdash; the only outfit worn' : '')+'</span>' :
      selected.kind === 'outfit' ?
        `<span class="cz-ready">Previewing &mdash; equip to replace ${wardrobe.worn.name} ${kindOf(wardrobe.worn)}</span>` :
        '<span class="cz-ready">Previewing</span>'
    equip.textContent = locked ? 'Locked' : unavailable ? 'Unavailable' :
      isEquipped ? 'Equipped' : 'Equip'
    equip.disabled = !!locked || !!unavailable || isEquipped
    $('.cz-preview-name').textContent = wardrobe.person.name+' · '+wardrobe.worn.name
  }

  function paintSummary() {
    const bodies = node.querySelectorAll('.cz-sum-body')
    const worn = wardrobe.worn
    bodies[0].innerHTML = torso(worn)+`<b>${worn.name}</b><span class="cz-sum-kind">${kindOf(worn)} &mdash; only outfit worn</span>`
    bodies[1].innerHTML = `<i class="portrait"><img src="${wardrobe.person.picture}" alt=""></i><b>${wardrobe.person.name}</b>`
    const hood = hoodState(worn,wardrobe.hood)
    bodies[2].innerHTML = `<span class="cz-sum-extra">Hood ${hood.up ? 'Up' : 'Down'}${hood.disabled ? ' (jacket only)' : ''}<br>${wardrobe.web.name} rope</span>`
    const openCount = wardrobe.list.filter(o=>o.open).length
    $('.cz-count').textContent = openCount+' / '+wardrobe.list.length+' outfits'
    for (const sec of node.querySelectorAll('[data-section]')) {
      const prog = sec.querySelector('.cz-progress')
      if (!prog) continue
      if (sec.dataset.section === 'characters') prog.textContent = wardrobe.people.length+' characters'
      else {
        // The new count is the signpost: a fresh unlock can sit
        // below the fold (both level outfits are jackets, after
        // every suit), so the header says there is one to find.
        const fresh = wardrobe.list.filter(o=>o.fresh).length
        prog.textContent = wardrobe.list.filter(o=>o.open).length+' / '+
          wardrobe.list.length+' unlocked'+(fresh ? ' · '+fresh+' new' : '')
      }
    }
  }

  // Draw the cards again only when what is open has changed; pressed
  // states, summary and detail follow every paint.
  function paint() {
    const worn = wardrobe.worn.id
    const key = wardrobe.list.map(o=>o.set.id+(o.open ? (o.fresh ? '!' : '') : '-')).join()+'|'+wardrobe.people.map(p=>p.id).join()
    if (key !== drawn) {
      drawn = key
      const focused = document.activeElement?.dataset
      grid.innerHTML = markup(wardrobe.list,worn)
      cast.innerHTML = personMarkup(wardrobe.people,wardrobe.person.id)
      lines.innerHTML = webMarkup(wardrobe.webs,wardrobe.web.id)
      if (focused?.outfit) node.querySelector(`[data-outfit="${focused.outfit}"]`)?.focus({preventScroll:true})
      else if (focused?.person) node.querySelector(`[data-person="${focused.person}"]`)?.focus({preventScroll:true})
    }
    // Dev Mode off can hide the highlighted set from under the panel:
    // move the selection to its V2 successor (previewing it while open,
    // and restoring focus the redraw dropped) rather than leaving a
    // stale dev-only selection with no card.
    if (selected.kind === 'outfit' && selected.id && !entryOf(selected.id)) {
      const next = v2Successor(selected.id).id
      if (open_) {
        select('outfit',next)
        if (tab === 'outfits' && !node.contains(document.activeElement)) focusSelected()
      } else selected = {kind:'outfit',id:next}
    }
    // The equipped check follows the worn outfit at once, suit or jacket:
    // exactly one card carries it.
    const mark = (b,on) => {
      b.setAttribute('aria-pressed',String(on))
      b.classList.toggle('equipped',on)
      const tick = b.querySelector('.check')
      if (on && !tick) b.insertAdjacentHTML('beforeend',check)
      else if (!on && tick) tick.remove()
    }
    for (const b of node.querySelectorAll('[data-outfit]'))
      mark(b,b.dataset.outfit === worn)
    for (const b of cast.children) mark(b,b.dataset.person === wardrobe.person.id)
    for (const b of lines.children) mark(b,b.dataset.web === wardrobe.web.id)
    const hood = $('.hood-toggle'), hoodNow = hoodState(wardrobe.worn,wardrobe.hood)
    hood.setAttribute('aria-pressed',String(hoodNow.up))
    hood.setAttribute('aria-disabled',String(hoodNow.disabled))
    hood.classList.toggle('disabled',hoodNow.disabled)
    hood.title = hoodNow.disabled ? 'Hood: jackets only, down over a suit' : 'Hood up or down'
    hood.querySelector('span').textContent =
      hoodNow.disabled ? 'Down · Jacket only' : hoodNow.up ? 'Up' : 'Down'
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
    if (id === 'outfits') select('outfit',wardrobe.worn.id)
    else if (id === 'characters') select('person',wardrobe.person.id)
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
    // Hover and focus both browse, and mouseover bubbles within a
    // card: re-selecting the highlighted choice changes nothing (and
    // must not restart its hologram or repaint the figure).
    if (selected.kind === kind && selected.id === id) return
    selected = {kind,id}
    for (const b of node.querySelectorAll('.card.focused')) b.classList.remove('focused')
    const card = kind === 'outfit' ? node.querySelector(`[data-outfit="${id}"]`) :
      kind === 'person' ? node.querySelector(`[data-person="${id}"]`) :
      kind === 'web' ? node.querySelector(`[data-web="${id}"]`) : null
    card?.classList.add('focused')
    if (kind === 'outfit') {
      // Browsing outfits supersedes a character preview still loading:
      // its late arrival must not swap the figure mid-browse.
      wardrobe.cancelPreviewPerson?.()
      const entry = entryOf(id)
      if (entry?.open) {
        // The hologram holds the preview until this suit's own load
        // lands; a cached suit shows none (previewHologram above).
        const load = wardrobe.preview?.(entry.set)
        hologram.start(load, entry.set.name)
      } else hologram.stop()
    } else if (kind === 'person') {
      hologram.stop()
      asked = id
      wardrobe.previewPerson?.(id).then(who=>{
        if (asked === id && who && who.id !== id) tell('That character could not load',true)
      })
    } else if (kind === 'web') { hologram.stop(); wardrobe.cancelPreviewPerson?.(); wardrobe.previewWeb?.(id) }
    else { hologram.stop(); wardrobe.cancelPreviewPerson?.() }
    paintDetail()
  }

  function equip() {
    if (selected.kind === 'outfit') {
      const {set,locked} = wardrobe.choose(selected.id)
      // Equipping a suit that has already landed shows the actual
      // suit at once, not the rest of its hologram hold/materialize.
      if (!locked) hologram.reveal()
      if (locked) tell(set.name+' · '+locked,true)
      else tell('Wearing '+set.name+' '+kindOf(set)+' — the only outfit worn')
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
    } else if (selected.id === 'hood') {
      // Over a suit the hood stays down and the stored jacket preference
      // is left untouched, to return with the next jacket.
      if (hoodState(wardrobe.worn,wardrobe.hood).disabled)
        tell('Hood is for jackets — it stays down over a suit',true)
      else wardrobe.toggleHood?.()
    } else wardrobe.toggleStyle?.()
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

  // Dragging the preview window turns the live figure (the hologram
  // overlay is pointer-events:none, so a drag still turns it).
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

  // Into the menu's panel: frame the figure, Outfits first, on the worn set.
  function open(panel, done) {
    back = done
    open_ = true
    panel.append(node)
    name?.fill()
    paint()
    tell('')
    wardrobe.framePreview?.(true)
    selected = {kind:'outfit', id:null}
    showTab('outfits',true)
  }
  // Leaving by any route: the equipped look goes back on and the camera
  // returns to the game.
  function close() {
    if (!open_) return
    open_ = false
    hologram.stop()
    wardrobe.restorePreview?.()
    wardrobe.framePreview?.(false)
  }
  // A gamepad: bumpers switch tabs (+-3 from gamepad.js), the D-pad walks
  // the grid, A selects. In the name's section its own steps first.
  function navigate(step_) {
    if (step_ === 4) return wardrobe.rotate?.(.6)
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

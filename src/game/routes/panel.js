// The results card and the leaderboard. Both live in the pause dialog, on a
// still frame of the finish, and work by mouse, touch, keyboard and gamepad.
// A finished run goes on the board by itself under the player's name; the
// card gives the time, the rank and the name, which can be changed in place.
import './race.css'
import { icon, stubMarkup } from '../input/ink.js'
import { fill } from '../input/stub.js'
import { course } from './chosen.js'
import { time } from './hud.js'
import { check, reasons, suggest, longest, plain } from './names.js'
import { typing, tidied, refusal, spun } from './entry.js'
import { shown, counted, everyone, emptyBoard } from './board.js'
import { cityName } from '../../map.js'
import { css } from '../../player/wardrobe.js'

const glyph = path => '<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>'
const marks = {
  trophy:glyph('<path d="M6 2.6 18.3 2l-.6 5.2c3.9-1.7 4.8 2.9-.9 5.3-1 1.6-2.2 2.7-3.6 3.2l.3 2.8 3.3.4.3 2.6-10.5.3.2-2.8 3.5-.4.1-2.8C8.9 15.1 7.7 14 6.8 12.3 1.3 10.1 1.9 5.3 5.8 7.2zm-.1 6.7C4.6 8.3 4 9.2 6 10.4zm12 .2-.1 1.2c1.8-1.1 1.5-2.1.1-1.2z"/>'),
  back:glyph('<path d="M10.4 4.3 12.6 6 8.3 10.6l12.6-.5.1 3.4-12.8.3 4.6 4.3-2 2.1L2.7 12z"/>'),
  close:glyph('<path d="m4.8 3.2 7.4 7.1 7-7.4 2 2.1-6.9 7.4 7 7-2.4 2.3-6.8-7.2-7.2 7.3-2-2.3 6.9-7-7.3-7z"/>'),
  tick:glyph('<path d="m2.6 12.6 2.3-2.2 4.6 4.5L19.4 4l2.2 2.3L9.6 19.8z"/>')
}
const button = (cls,label,mark,more='')=>`<button type="button" class="${cls}" ${more}>${mark}<span>${label}</span></button>`
const date = iso=>{
  const d = new Date(iso+'T00:00:00Z')
  return isNaN(d) ? '' : d.toLocaleDateString('en',{day:'numeric',month:'short',timeZone:'UTC'})
}
const place = rank=>rank ? '#'+rank : '#1000+'

// Each board by name, and after a rank.
const boards = {day:['Today',' today'],all:['All time',' all time']}
// Tabs only when there is more than one board to show.
const switched = shown.length > 1
const tabs = cls=>switched ? `
    <div class="tabs ${cls}" role="tablist" aria-label="Board">
      ${shown.map((b,i)=>`<button type="button" role="tab" data-tab="${b}" aria-selected="${!i}">${boards[b][0]}</button>`).join('')}
    </div>` : ''
const panel = switched ? 'tabpanel' : 'region'
const markup = title => `
  <section class="results" aria-labelledby="race-title">
    <header>
      <h2 id="race-title">Finish<small class="where"></small></h2>
      ${button('trophy','Board',marks.trophy,'data-go="board" aria-label="Leaderboard"')}
    </header>
    <div class="clock"><time></time></div>
    <div class="standing" role="status"><span class="place"></span><span class="versus"></span></div>
    <p class="prize" role="status" hidden></p>
    <ol class="slice" aria-label="Around you on the board" hidden></ol>
    <form class="who" novalidate hidden>
      <span class="as">Racing as <b></b></span>
      <input id="race-name" name="name" ${typing} aria-label="Your name on the board" hidden>
      <button type="button" class="change">Change</button>
      <button type="submit" class="keep" aria-label="Save name" hidden>${marks.tick}<span>Save</span></button>
    </form>
    <div class="say" id="race-say" role="status"></div>
    <footer>
      <button type="button" class="again" data-do="reset">${icon('reset')}<span>Retry</span><kbd>R</kbd></button>
      <button type="button" class="roam" data-do="resume">${icon('play')}<span>Free roam</span><kbd>Esc</kbd></button>
    </footer>
  </section>
  <section class="board" aria-labelledby="board-title" hidden>
    <header>
      <h2 id="board-title">Leaderboard</h2>
      <div class="ways">${button('back','Back',marks.back)}
      <button type="button" class="close" data-do="resume" aria-label="Close, back to the game" hidden>${marks.close}</button></div>
    </header>
    <p class="everyone" hidden></p>
    ${tabs('full')}
    <div class="over"><span class="course"></span><span class="count" hidden></span></div>
    <div class="list" tabindex="0" role="${panel}" aria-label="${title} times">
      <ol></ol>
      <div class="state" role="status"></div>
    </div>
    <div class="mine" hidden></div>
    <div class="unsent" hidden><span></span><button type="button" class="offer">Submit it</button></div>
    <form class="rename" novalidate hidden>
      <span class="as">Racing as <b></b></span>
      <input name="name" ${typing} aria-label="Leaderboard name" hidden>
      <button type="button" class="change">Change</button>
      <button type="submit" class="keep" hidden>Save</button>
    </form>
  </section>
  ${stubMarkup(__SIGNUP__)}`

const stale = 'The game has been updated. Reload the page to race for the board. This time is saved on this device.'
const waiting = 'Couldn’t reach the leaderboard. Your time is kept and goes on the board when it’s back.'
const today = ()=>new Date().toISOString().slice(0,10)
const pause = ms=>new Promise(go=>setTimeout(go,ms))

// `board`: the city's. A published course raced in its place brings its own
// (use(), courses/): the card and the board are then that course's, and the
// city's again when it is done.
export function racePanel({host,board:own,view,device,outfits}) {
  host.innerHTML = markup(course.title)
  const get = q=>host.querySelector(q)
  let board = own, title = ()=>course.title
  // The city and the course, on the card and over the board's rows. A
  // published course's name can arrive after the course.
  const where = ()=>cityName()+'  ·  '+title()
  get('.where').textContent = where()
  const results = get('.results'), table = get('.board')
  const clock = get('.clock time'), spot = get('.standing .place'), versus = get('.versus'), prize = get('.prize')
  const who = get('.who'), field = get('#race-name'), keep = who.querySelector('.keep'), change = who.querySelector('.change')
  const slice = get('.slice'), say = get('.say'), again = get('.again'), trophy = get('.trophy')
  const list = get('.list ol'), state = get('.list .state'), pinned = get('.mine'), scroller = get('.list')
  const unsent = get('.unsent'), count = get('.board .count'), all = get('.board .everyone')
  // The stub under the results (the board has none): Get Updates, in a
  // build that has it, and the four links (input/stub.js).
  const signup = __SIGNUP__ ? fill(get(':scope > .stub'), 'results') : null
  const rename = get('.board .rename'), renameField = rename.elements.name
  let result, data, loading, tab = shown[0], origin = 'menu'
  // Names this browser has had on the board, for a list read before a change.
  const former = new Set()
  let refused = false, saving = false, opened = 0, caret = 0, typed = false, suggested = ''
  // The player's name on the board, or one picked for a first run. The board
  // keeps whichever goes with the first run as the player's name.
  const named = ()=>board.name || (suggested ||= suggest())

  // Every name on screen is set as text, never as markup.
  const cell = (cls,value)=>{
    const e = document.createElement('span')
    e.className = cls
    e.textContent = value
    return e
  }
  function row(rank,entry,own) {
    const li = document.createElement('li')
    if (own) li.className = entry.would ? 'own would' : 'own'
    li.append(cell('rank',rank),cell('name',entry.name),cell('time',time(entry.time)),
      cell('date',entry.would ? 'this run' : date(entry.date)))
    return li
  }

  // The list as it stands with the player in it: at their best on the
  // board, or, before this run is sent, at this run's time if it is better.
  // This browser's entry may also be newer than the shared, briefly cached
  // list. Returns the rows, where the player's row is, and its rank (null
  // beyond a full list when the server has not said).
  function placed(name,forRun=result) {
    const given = data?.boards[name]
    const rows = (given?.rows || []).slice()
    const full = rows.length >= 50
    const own = board.own[name], mine = board.name
    let time = own && mine ? own.time : undefined, when = own?.date, would = false, spelled = mine
    // The list holds each name once, as plain() reads it. The player's row
    // is their name's row: another browser under the same name may hold it
    // with a better time, and then it stays as it is, marked as theirs.
    if (own && mine) {
      let i = rows.findIndex(r=>plain(r.name) === plain(mine))
      // A list read just before a change of name still has the old one.
      if (i < 0) i = rows.findIndex(r=>former.has(plain(r.name)) && r.time === own.time)
      if (i >= 0) {
        const [r] = rows.splice(i,1)
        if (r.time < time) { time = r.time; when = r.date; spelled = r.name }
      }
    }
    if (forRun && !forRun.sent && board.available && board.status !== 'stale' && !(time <= forRun.time)) {
      time = forRun.time
      when = today()
      would = true
    }
    if (time === undefined) return {rows,at:-1,rank:null}
    let at = rows.findIndex(r=>r.time > time)
    if (at < 0) at = rows.length
    let rank = at+1
    if (full && at >= rows.length) rank = would ? null : given?.rank ?? own?.rank ?? null
    rows.splice(at,0,{name:would ? named() : spelled,time,date:when,would})
    return {rows,at,rank}
  }

  function fetchBoard() {
    loading ??= board.load().then(d=>{
      loading = null
      if (d) data = d
      return d
    })
    return loading
  }

  function tell(text,tone='') {
    say.textContent = text
    say.className = 'say '+tone
  }

  // The rank line: where the board put this run, or that it is on its way.
  // A placeholder holds the line's place, so the card does not move.
  function standing() {
    if (!result) return
    const on = board.status === undefined || board.available && board.status !== 'stale'
    let text = '', tone = ''
    if (result.sent) {
      // The ranks the board gave when it took the run, or as it reads now.
      text = shown.filter(b=>board.own[b]).map(b=>place(data && placed(b).rank || board.own[b].rank)+boards[b][1]).join('  ·  ')
      tone = 'rank'
    } else if (on && !refused && !result.refused) {
      text = result.failed ? 'Not on the board yet' : 'Sending…'
      tone = 'wait'
    }
    spot.textContent = text
    spot.className = 'place '+tone
  }

  // A few rows of the board around the player: two above and two below, or
  // the five nearest at either end. Beyond the list the board sends, the
  // last rows it holds and the player's own.
  function around() {
    slice.hidden = !result || !board.available || board.status === 'stale'
    if (slice.hidden || !data) return
    const {rows,at,rank} = placed(shown[0])
    const from = Math.max(0,Math.min(at-2,rows.length-5))
    // A short screen shows only the three rows nearest the player.
    const near = Math.max(0,Math.min(at-1,rows.length-3))
    slice.replaceChildren(...rows.slice(from,from+5).map((r,i)=>{
      const li = row(from+i === at ? rank ?? '50+' : from+i+1,r,from+i === at)
      if (from+i < near || from+i >= near+3) li.classList.add('far')
      return li
    }))
    standing()
  }
  // The board read again, once the run or a new name is on it.
  function reread() {
    const current = result
    data = null
    loading = null
    fetchBoard().then(()=>{ if (current === result) around() })
  }

  // The name the run goes under, wherever there is a board to take it.
  function paintWho() {
    who.hidden = !result || !board.available || board.status === 'stale'
    who.querySelector('b').textContent = named()
    trophy.hidden = !board.available
  }

  // The name on the card, or the field to change it in.
  function naming(on) {
    paintWho()
    field.hidden = keep.hidden = !on
    who.querySelector('.as').hidden = change.hidden = on
    if (on) {
      field.value = named()
      typed = false
      caret = 0
      field.focus()
      field.select()
    }
  }

  // A line for the outfits this run opened, if it opened any. The names
  // open the Outfit panel.
  function reward(sets) {
    prize.hidden = !sets.length
    prize.replaceChildren()
    if (!sets.length) return
    const mark = document.createElement('i')
    mark.style.setProperty('--main',css(sets[0].jacket))
    mark.style.setProperty('--accent',css(sets[0].lining))
    const names = document.createElement(outfits ? 'button' : 'b')
    names.textContent = sets.map(s=>s.name).join(' & ')
    if (outfits) {
      names.type = 'button'
      names.className = 'wear'
      names.setAttribute('aria-haspopup','dialog')
      names.onclick = () => outfits()
    }
    prize.append(mark,(sets.length > 1 ? 'New outfits unlocked: ' : 'New outfit unlocked: '),names)
  }

  function openResults(next,sets=[]) {
    result = next
    reward(sets)
    board.keep(result)
    refused = false
    opened = performance.now()
    origin = 'results'
    host.dataset.from = 'results'
    get(':scope > .stub').hidden = false
    get('.where').textContent = where()
    clock.textContent = time(result.time)
    const {previous} = result
    versus.textContent = !previous ? 'First finish' : result.record ? 'New best' : 'Best '+time(previous.at(-1))
    versus.className = 'versus'+(previous && result.record ? ' ahead' : '')
    tell('')
    signup?.paint(true)
    naming(false)
    slice.replaceChildren()
    results.hidden = false
    table.hidden = true
    view('race')
    around()
    if (board.available) fetchBoard().then(()=>{ if (next === result) around() })
    if (result.sent) standing()
    else submit()
    // Enter retries. Keys a player is still holding from the run do nothing here.
    queueMicrotask(()=>again.focus({preventScroll:true}))
  }

  // Every finished run goes on the board at once, under the player's name.
  async function submit(name=named()) {
    const current = result
    standing()
    if (board.status === undefined) await board.retry()
    if (current !== result) return
    if (!board.available || board.status === 'stale') {
      if (board.status === 'stale') tell(stale,'bad')
      standing()
      return paintWho()
    }
    const sending = board.submit(name,current,device())
    standing()
    const reply = await sending
    if (current === result) answer(reply)
  }

  // The board's answer to this run, on arrival or from a retry by itself.
  function answer(reply) {
    result.failed = false
    if (!reply.error) {
      refused = false
      tell('')
      reread()
    } else if (reply.error === 'name') {
      // A name the board will not take: the run waits to go under another.
      refused = true
      naming(true)
      tell(reasons[reply.reason] || reasons.blocked,'bad')
    } else if (reply.error === 'sent') {
      tell('This run is already on the board.')
    } else if (reply.error === 'run') {
      result.refused = true
      tell('The board can’t take this run: the times don’t fit the course. It is saved on this device.','bad')
    } else if (reply.error === 'version') {
      tell(stale,'bad')
    } else {
      // Out of reach: the run and the name stay, and go by themselves when the board is back.
      result.failed = true
      tell(waiting,'quiet')
    }
    standing()
    paintWho()
  }

  // A new name. A run the board turned away for its name is sent under it;
  // otherwise the player's entries are renamed.
  async function save() {
    if (saving || performance.now()-opened < 450) return
    const picked = check(field.value)
    if (picked.error) {
      tell(reasons[picked.error],'bad')
      field.focus()
      return
    }
    field.value = picked.name
    const current = result
    if (refused && !current.sent) {
      refused = false
      naming(false)
      tell('')
      return submit(picked.name)
    }
    if (picked.name === board.name) return cancel()
    const was = board.name
    saving = true
    who.classList.add('busy')
    tell('Saving…')
    if (current.sending) await current.sending
    let reply
    // A name changed moments after the run went on the board waits a few seconds.
    for (let tries = 0; ; tries++) {
      reply = await board.rename(picked.name)
      if (reply.error !== 'busy' || tries === 3) break
      await pause(3000)
    }
    saving = false
    who.classList.remove('busy')
    if (current !== result) return
    if (reply.error) {
      tell(refusal(reply),'bad')
      field.focus()
      return
    }
    former.add(plain(was))
    reread()
    cancel()
  }
  function cancel() {
    tell('')
    naming(false)
    change.focus({preventScroll:true})
  }

  // A run the player asked to send, sent by itself once the board came back.
  const heard = new WeakSet
  const hear = b=>heard.has(b) || heard.add(b) && b.on(event=>{
    if (b !== board) return
    if (event.type === 'sent' && event.result === result && result.failed) answer(event.reply)
    else if (event.type === 'status') {
      // Only a card or a board on screen reads the board again.
      if (!host.closest('[hidden]') && host.offsetParent) {
        if (result && !results.hidden) {
          if (event.status === 'stale') tell(stale,'bad')
          standing()
          paintWho()
        } else if (!table.hidden && event.status === 'on' && !data && !loading) fetchBoard().then(paint)
      }
    }
  })
  hear(board)

  function use(next) {
    const b = next?.board ?? own
    if (b === board) return
    board = b
    title = next?.title ?? (()=>course.title)
    hear(b)
    result = data = loading = null
    get('.where').textContent = where()
  }

  // The words for a board with nothing to show: loading, out of reach,
  // older than the game on the server, or no board on this site at all
  // (board.js emptyBoard, which also says which way out to offer).
  function empty(node) {
    const {text,action} = emptyBoard(board.status,!!loading)
    node.textContent = text
    if (!action) return
    const again = document.createElement('button')
    again.type = 'button'
    again.className = action === 'reload' ? 'refresh' : 'reload'
    again.textContent = action === 'reload' ? 'Reload the page' : 'Try again'
    node.append(' ',again)
  }

  // The board's line over its rows: the city and the course, and how many
  // names it holds. Over that, how many have played the game, in either
  // city: one count, whichever board told it.
  const heading = get('.board .course')
  const over = d=>{
    heading.textContent = where()
    scroller.setAttribute('aria-label',title()+' times')
    count.textContent = d ? counted(d.boards[tab]?.total,d.boards[tab]?.rows?.length ?? 0) : ''
    count.hidden = !count.textContent
    all.textContent = everyone(Number.isSafeInteger(data?.players) ? data.players : d?.players)
    all.hidden = !all.textContent
  }

  function paint() {
    for (const t of table.querySelectorAll('[role="tab"]'))
      t.setAttribute('aria-selected',String(t.dataset.tab === tab))
    list.replaceChildren()
    over(data)
    pinned.replaceChildren()
    pinned.hidden = true
    const named = board.name
    // No board on this site: nothing to rename on, and no run to offer up.
    rename.hidden = !named || board.status === 'none'
    rename.querySelector('b').textContent = named
    // A finished run of this visit that is not on the board yet.
    const held = origin === 'menu' ? board.held : null
    unsent.hidden = !held || !board.available || board.status === 'stale'
    if (held) unsent.firstChild.textContent = 'Your '+time(held.result.time)+' isn’t on the board yet.'
    if (!data) {
      empty(state)
      return
    }
    const forRun = origin === 'results' ? result : null
    const {rows,at,rank} = placed(tab,forRun)
    rows.slice(0,50).forEach((r,i)=>list.append(row(i+1,r,i === at)))
    state.textContent = rows.length ? '' : tab === 'day' ? 'No times yet today. Set the first.' : 'No times yet.'
    // Below the rows the board sends, the player's best is pinned under them.
    if (at >= 50 && named && !rows[at].would) {
      const ol = document.createElement('ol')
      ol.append(row(rank ?? '50+',rows[at],true))
      pinned.append(cell('label','Your best'),ol)
      pinned.hidden = false
    }
    // Open on the player's row, in the middle of its neighbours; the top is a scroll away.
    const own = list.querySelector('.own')
    scroller.scrollTop = own ? own.offsetTop-list.offsetTop-(scroller.clientHeight-own.offsetHeight)/2 : 0
  }

  // `direct`: opened straight from the game (Tab), with an X back to it in
  // place of Back, which goes to the menu or the results it came from.
  function openBoard(from=origin,direct=false) {
    origin = from
    host.dataset.from = from
    get('.board .close').hidden = !direct
    get('.board .back').hidden = direct
    get(':scope > .stub').hidden = true
    results.hidden = true
    table.hidden = false
    view('race')
    editing(false)
    data = null
    // A site known to have no board is not asked again (board.retry's
    // rule too): the panel paints its 'none' words at once, with no
    // loading flash. Every other state is asked, so a board still
    // unknown on opening loads, or says why it cannot.
    if (board.status !== 'none') fetchBoard().then(paint)
    paint()
    // The board's own tab when it has two, else its rows.
    queueMicrotask(()=>(table.querySelector('.tabs [aria-selected="true"]') || scroller).focus({preventScroll:true}))
  }

  function editing(on) {
    renameField.hidden = rename.querySelector('.keep').hidden = !on
    rename.querySelector('.as').hidden = rename.querySelector('.change').hidden = on
    if (on) {
      renameField.value = board.name
      renameField.focus()
      renameField.select()
    }
  }

  function back() {
    if (origin === 'results' && result) {
      table.hidden = true
      results.hidden = false
      // The results' stub, put away for the board, comes back with them.
      get(':scope > .stub').hidden = false
      standing()
      paintWho()
      around()
      again.focus({preventScroll:true})
    } else view('menu')
  }

  host.addEventListener('click',e=>{
    const hit = e.target.closest('button')
    if (!hit) return
    if (hit.dataset.go === 'board') openBoard('results')
    else if (hit.classList.contains('back')) back()
    else if (hit.dataset.tab) { tab = hit.dataset.tab; paint() }
    else if (hit.classList.contains('reload')) {
      board.retry()
      fetchBoard().then(paint)
      paint()
    }
    else if (hit.classList.contains('refresh')) location.reload()
    else if (hit.classList.contains('offer') && board.held) openResults(board.held.result)
    else if (hit === change) naming(true)
    else if (hit.classList.contains('change')) editing(true)
  })
  // A key held down from the run does not press the button that has the focus.
  host.addEventListener('keydown',e=>{ if (e.repeat && e.target.matches('button')) e.preventDefault() })
  who.addEventListener('submit',e=>{ e.preventDefault(); save() })
  rename.addEventListener('submit',async e=>{
    e.preventDefault()
    const picked = check(renameField.value)
    if (picked.error) { state.textContent = reasons[picked.error]; return }
    const was = board.name
    const reply = await board.rename(picked.name)
    if (reply.error) {
      state.textContent = refusal(reply)
      return
    }
    former.add(plain(was))
    editing(false)
    data = null
    fetchBoard().then(paint)
    paint()
  })
  tidied(field,()=>{ typed = true })
  tidied(renameField)
  // Escape leaves the name as it was, and the card open.
  for (const input of [field,renameField]) input.addEventListener('keydown',e=>{
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    if (input === field) cancel()
    else editing(false)
  })
  // Keep the field in view above an on-screen keyboard without moving the card.
  for (const input of signup ? [field,signup.field] : [field])
    input.addEventListener('focus',()=>setTimeout(()=>input.scrollIntoView({block:'nearest',behavior:'smooth'}),250))

  // Gamepad: 0 presses, +-1 moves left or right, +-2 up or down.
  function spin(input,step) {
    // The first turn of the wheel replaces a suggested name, not just its first letter.
    input.value = spun(input.value,caret,step,!typed)
    typed = true
    input.setSelectionRange(caret,caret+1)
  }
  function navigate(step) {
    if (Math.abs(step) > 3) return
    if (performance.now()-opened < 450) return
    const focus = document.activeElement
    const visible = [...host.querySelectorAll('button,input:not([tabindex="-1"]),.list,a[data-pad]')].filter(b=>b.offsetParent && !b.disabled)
    if (focus === field || focus === renameField) {
      if (Math.abs(step) === 2) return spin(focus,step < 0 ? 1 : -1)
      if (step === 1 && caret < Math.min(longest-1,focus.value.length)) {
        caret++
        if (caret >= focus.value.length) focus.value += 'A'
        return focus.setSelectionRange(caret,caret+1)
      }
      if (step === -1 && caret > 0) return focus.setSelectionRange(--caret,caret+1)
      if (!step) {
        focus.value = focus.value.trimEnd()
        return (focus === field ? keep : rename.querySelector('.keep')).focus()
      }
    }
    const scrolls = focus === scroller
    if (scrolls && Math.abs(step) === 2) {
      const before = focus.scrollTop
      focus.scrollTop += Math.sign(step)*96
      if (focus.scrollTop !== before) return
    }
    const i = Math.max(0,visible.indexOf(focus))
    if (!step) {
      if (focus === field || scrolls || !visible.includes(focus)) return
      return focus.click()
    }
    let next
    if (Math.abs(step) === 1) next = visible[(i+step+visible.length)%visible.length]
    else {
      // Move to the nearest control on the row above or below.
      const y = visible[i].getBoundingClientRect(), dir = Math.sign(step)
      const rowsOf = visible.filter(b=>(b.getBoundingClientRect().top-y.top)*dir > 6)
      const edge = rowsOf.length ? (dir > 0 ? Math.min : Math.max)(...rowsOf.map(b=>b.getBoundingClientRect().top)) : null
      next = rowsOf.filter(b=>Math.abs(b.getBoundingClientRect().top-edge) < 6)
        .sort((a,b)=>Math.abs(a.getBoundingClientRect().left-y.left)-Math.abs(b.getBoundingClientRect().left-y.left))[0] ||
        visible[(i+dir+visible.length)%visible.length]
    }
    next.focus()
    if (next === field || next === renameField) {
      caret = 0
      next.setSelectionRange(0,1)
    }
  }

  return {results:openResults,board:openBoard,back,navigate,use,
    get subject(){return board},
    get open(){return !results.hidden || !table.hidden},
    get showing(){return !host.hidden && !table.hidden}}
}

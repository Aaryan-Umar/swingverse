// The game's side of the leaderboard. Everything here is optional: with no
// database behind the Worker the board reports itself absent and the race
// keeps to local best times. A finished run is sent from its results card,
// under the player's name; nothing about a player is sent before.
import { course } from './chosen.js'
import { check } from './names.js'

const racerKey = 'swing-racer'
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const today = ()=>new Date().toISOString().slice(0,10)
// The boards the game shows, of the two the server keeps: 'day', today's,
// and 'all'. The first is the one shown on opening and on the summit; with
// two, the leaderboard and the results card switch between them with tabs,
// and the card gives the run's rank on each.
export const shown = ['all']
// The line above a board's rows: "Top 50" when the board holds more names
// than it shows, else how many it holds, "12 players", and nothing when the
// server does not say.
export const counted = (total,rows)=>!Number.isSafeInteger(total) || total < 1 ? '' :
  total > rows ? 'Top '+rows : total.toLocaleString('en-US')+(total === 1 ? ' player' : ' players')
// The line at the top of the leaderboard, over its course: "17,573 total
// players", every browser that has played, in either city, when the server
// says (`players`, one count for the whole game).
export const everyone = players=>!Number.isSafeInteger(players) || players < 1 ? '' :
  players.toLocaleString('en-US')+(players === 1 ? ' total player' : ' total players')
// The words for a board with nothing to show, and the way out it offers:
// 'again' asks the board once more, 'reload' reloads the page, null is
// words only. A site with no board ('none') says so plainly and offers no
// retry, which could never succeed; a board still being asked after
// (status undefined, loading) says it is loading, so opening the board
// before the first answer is never a silent nothing.
export const emptyBoard = (status,loading)=>
  status === 'none' ? {text:'No leaderboard on this site.',action:null} :
  status === 'stale' ? {text:'The game has been updated.',action:'reload'} :
  loading ? {text:'Loading…',action:null} :
  {text:'Can’t reach the leaderboard right now.',action:'again'}
// While the board is out of reach, look again this often; sooner while a
// run the player has asked to send is waiting for it. Each look that finds
// it still out of reach doubles the wait, up to the longest, and every wait
// is drawn a little either side, so pages that lost the board together do
// not all come back at the same moment.
const slow = 30000, soon = 10000, slowest = 300000, soonest = 30000
export function later(misses,waiting,random = Math.random()) {
  const base = waiting ? soon : slow, most = waiting ? soonest : slowest
  return Math.round(Math.min(most,base * 2 ** Math.min(misses,10)) * (0.75 + 0.5 * random))
}

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}
function write(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)) } catch { /* This page only. */ }
}

// A server that answers for another course altogether (not a newer key of
// this one) keeps no board for this one.
const family = route=>String(route).replace(/-\d.*$/,'')
// This browser's best time on the boards, in hundredths, or null. Only read.
// The city's course as chosen (chosen.js), under the same key its board
// writes (leaderboard's mineKey): this once read a bare `mineKey` that
// only exists inside leaderboard(), so it threw and the closet's catch
// silently dropped board-earned unlocks.
export function ownBest() {
  const m = read('swing-race-'+course.version)
  const times = [m?.all?.time,m?.day?.time].filter(t=>Number.isSafeInteger(t) && t > 0)
  return times.length ? Math.min(...times) : null
}

async function call(path,body) {
  const control = new AbortController()
  const timer = setTimeout(()=>control.abort(),15000)
  try {
    const response = await fetch(path,{
      ...(body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
      credentials:'omit',referrerPolicy:'origin',signal:control.signal})
    const data = response.status === 204 ? null : await response.json().catch(()=>null)
    return {status:response.status,data}
  } catch {
    return {status:0,data:null}
  } finally {
    clearTimeout(timer)
  }
}

// The player on the boards, {id, name}, as this browser keeps it, or null.
const valid = r=>r && uuid.test(r.id) && !check(r.name).error ? {id:r.id,name:check(r.name).name} : null
export const player = ()=>valid(read(racerKey))
// Every board keeps the player in memory. A change through one, or a first
// name given before any run (publishing a course, courses/), counts here,
// and the others read the player again. So does anyone following: follow(f)
// calls f after every such change, and returns a function that stops it.
let changes = 0
const followers = new Set()
export const follow = f=>{ followers.add(f); return ()=>followers.delete(f) }
function changed() {
  changes++
  for (const f of followers) f()
}
// A first name, taken as a first run's would be, under `id` if given.
// Returns the player.
export function named(name,id = crypto.randomUUID()) {
  const known = player()
  if (known) return known
  const fresh = {id,name}
  write(racerKey,fresh)
  changed()
  return fresh
}

// `subject`: the course this board is for, the city's unless another is
// given (a published course's, courses/).
export function leaderboard(subject = course) {
  const { version, physics } = subject
  const mineKey = 'swing-race-'+version
  const other = route=>typeof route === 'string' && family(route) !== family(version)
  // undefined until the first answer, then 'on', 'none' (the site has no
  // board), 'down' (a board that cannot be reached right now) or 'stale'
  // (this page is older than the Worker).
  let status, racer, seen = 0, mine, probing, timer = 0, latest = null, misses = 0
  // The fastest finished run of this visit not yet on the board. `wanted`
  // holds the name once it has been sent: it is sent again by itself when
  // the board can be reached again.
  let held = null
  const listeners = new Set()
  const emit = event=>{ for (const f of listeners) f(event) }

  const saved = ()=>{
    if (racer === undefined || seen !== changes) {
      seen = changes
      racer = valid(read(racerKey))
    }
    return racer
  }
  const remember = next=>{
    racer = next
    write(racerKey,racer)
    seen = changes+1
    changed()
  }
  // This browser's own best entries, so its row can be shown without asking who it is.
  const own = ()=>{
    if (mine === undefined) {
      const m = read(mineKey)
      mine = m && typeof m === 'object' ? m : {}
    }
    if (mine.day && mine.day.date !== today()) delete mine.day
    return mine
  }

  function become(next) {
    // The waits start again from the shortest once the board is back and no
    // run waits to go (a run that went clears it before this).
    if (next !== 'down' && !held?.wanted) misses = 0
    if (next !== status) {
      status = next
      emit({type:'status',status})
    }
    schedule()
    return status
  }
  function learn(code,data) {
    if (code === 200 && data?.boards) latest = data
    return become(code === 200 && data?.boards ? 'on' : code === 204 ? 'none' :
      data?.error === 'version' ? other(data.route) ? 'none' : 'stale' : 'down')
  }

  // Look again later while the board is out of reach, or a run waits to go.
  function schedule() {
    clearTimeout(timer)
    timer = 0
    const waiting = held?.wanted && status !== 'stale' && status !== 'none'
    if (status !== 'down' && !waiting) return
    const wait = later(misses,waiting)
    timer = setTimeout(async ()=>{
      timer = 0
      misses++
      if (await probe() && status === 'on' && held?.wanted) send(held.wanted,held.result,held.input)
    },wait)
  }

  // One small read tells the menu whether there is a board at all. Only a
  // site without one hides it: a board out of reach is still offered, and
  // asked again at the next natural moment.
  function probe() {
    probing ??= call('/race/board?route='+version).then(({status:code,data})=>{
      probing = null
      return learn(code,data) !== 'none'
    })
    return probing
  }
  // Ask again now unless the answer is already known to be good.
  const retry = ()=>status === 'on' || status === 'none' || status === 'stale' ? Promise.resolve(status !== 'none') : probe()

  async function load() {
    const o = own(), known = !!saved()
    // Only a player already on the board asks where their time stands.
    const ask = known && (o.day || o.all) ? '&mine='+(o.day?.time||0)+','+(o.all?.time||0) : ''
    const {status:code,data} = await call('/race/board?route='+version+ask)
    return learn(code,data) === 'on' ? data : null
  }

  // A finished run, kept for this visit in case it is not sent from its card.
  function keep(result) {
    if (!held || result.time < held.result.time) held = {result}
  }

  // A ticket for one run. Asked for at the finish, so nothing is sent before.
  async function ticket(result) {
    const {status:code,data} = await call('/race/start',{v:1,route:version})
    if (code === 200 && typeof data?.token === 'string') return result.ticket = data.token
    if (data?.error === 'version') learn(code,data)
    return null
  }

  // Send a finished run. Resolves to {name,rank,best}, or {error,reason}.
  // A board out of reach answers {error:'offline'} or {error:'busy'}: the
  // run and the name are kept and sent again by themselves.
  async function send(name,result,input) {
    if (result.sending) return result.sending
    result.sending = (async ()=>{
      const id = saved()?.id || crypto.randomUUID()
      // A first name is kept for the next run whatever the board answers.
      // One already on the board changes when the board takes the new one.
      if (!own().day && !own().all) {
        remember({id,name})
      }
      let reply
      for (let tries = 0; tries < 2; tries++) {
        if (!result.ticket && !await ticket(result)) {
          reply = {status:0,data:{error:status === 'stale' ? 'version' : 'offline'}}
          break
        }
        reply = await call('/race/submit',{v:1,route:version,id,name,token:result.ticket,splits:result.splits,input,physics})
        // A ticket from before a server restart, or two hours old: a new one.
        if (reply.data?.error !== 'token') break
        result.ticket = null
      }
      const {status:code,data} = reply
      if (code === 200 && data?.name) {
        remember({id,name:data.name})
        const at = today()
        mine = {...own(),day:{time:data.best.day,date:data.day,rank:data.rank.day},
          all:{time:data.best.all,rank:data.rank.all,date:data.best.all === result.time ? at : own().all?.date || at}}
        write(mineKey,mine)
        result.sent = true
        if (held && (held.result === result || held.result.time >= result.time)) held = null
        become('on')
        const out = {name:data.name,rank:data.rank,best:data.best}
        emit({type:'sent',result,reply:out})
        return out
      }
      if (data?.error === 'version') learn(400,data)
      const error = data?.error === 'sent' ? 'sent' : data?.error === 'name' ? 'name' : data?.error === 'run' ? 'run' :
        data?.error === 'version' ? 'version' : code === 429 ? 'busy' : 'offline'
      if (error === 'offline' || error === 'busy') {
        // Out of reach: keep the run and the name, and send them when the board is back.
        if (error === 'offline' && status !== 'stale') become('down')
        if (!held || held.result === result || result.time <= held.result.time) held = {result,wanted:name,input}
        schedule()
      } else {
        // Already on the board: the answer to an earlier try was lost.
        if (error === 'sent') result.sent = true
        if (held?.result === result) {
          if (error === 'sent') held = null
          else held.wanted = null
        }
      }
      return {error,reason:data?.reason}
    })()
    try { return await result.sending } finally { result.sending = null }
  }

  // A new name for the player. One who has no name yet takes it as their
  // first, under a new key, as a first run's would be: the board checks it
  // as it checks a change, and has no times to rename.
  async function rename(name) {
    const r = saved() || {id:crypto.randomUUID()}
    const {status:code,data} = await call('/race/name',{v:1,id:r.id,name})
    if (code === 200 && data?.name) {
      remember({id:r.id,name:data.name})
      // A run still waiting for the board goes under the new name.
      if (held?.wanted) held.wanted = data.name
      return {name:data.name}
    }
    // A site with no board has no one to ask: the name is kept on this
    // device if it passes the checks made here, and a reserved name, which
    // only a board can grant, does not.
    if (code === 204) {
      const picked = check(name)
      if (picked.error || picked.reserved) return {error:'name',reason:picked.error || 'blocked'}
      remember({id:r.id,name:picked.name})
      return {name:picked.name}
    }
    return {error:data?.error || 'offline',reason:data?.reason}
  }

  return {probe,retry,load,keep,submit:send,rename,
    on(f){ listeners.add(f); return ()=>listeners.delete(f) },
    // Offered unless the site has said it has no board.
    get available(){return !!status && status !== 'none'},
    get status(){return status},
    get name(){return saved()?.name || ''},
    get own(){return own()},
    // The fastest run of this visit not on the board, if it would better an entry.
    get held(){
      const o = own(), t = held?.result.time
      return held && !held.result.sent && !(t >= (o.day?.time ?? Infinity) && t >= (o.all?.time ?? Infinity)) ? held : null
    },
    // The last board read: the top of the first board shown, for the summit.
    get latest(){return latest}}
}

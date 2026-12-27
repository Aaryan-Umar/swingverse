import { DANCES } from '../player/dance.js'

// G (LT+Y on a pad, the Dance button on touch) dances at once: the dance
// last chosen in this browser, else the first. While it plays, Left and
// Right switch to the one before or after it, round the list, and a short
// note names it. The same press again stops it, and so does anything that
// already ends a dance: a step, a jump or a swing.
const key = 'swing-dance'

// Whether this tick's input ends a dance: a step, a jump or a swing.
export const ends = input => !!(input.x || input.y || input.jump || input.grip || input.dive)

// The keys that switch the dance while one plays, and the action each asks.
export const switches = {ArrowLeft:'previousDance', ArrowRight:'nextDance'}

// How the arrow keys turn the view, as signs: Left and Right are the
// dance's while one plays, and Up and Down still look up and down.
export function arrows(keys, dancing) {
  return {
    x: dancing ? 0 : keys.has('ArrowLeft') - keys.has('ArrowRight'),
    y: keys.has('ArrowDown') - keys.has('ArrowUp')
  }
}

// `actor()`: whoever plays now. `say(text)` shows a short note and returns
// a function that takes it back. `hint()` says how this device switches
// the dance, for that note.
export function dancer({actor, say=()=>()=>{}, storage=()=>localStorage, hint=()=>'← → to switch'}) {
  let hush = null
  function chosen() {
    let id = null
    try { id = storage().getItem(key) } catch { /* Storage unavailable. */ }
    return DANCES.find(d => d.id === id) ?? DANCES[0]
  }
  function start(dance) {
    actor().playDance(dance.id)
    try { storage().setItem(key, dance.id) } catch { /* This page only. */ }
    hush?.()
    hush = say(`${dance.label} · ${hint()}`)
  }
  function stop() {
    if (actor().dancing) actor().toggleDance()
    watch()
  }
  // Once the dance has ended, however it did, its note goes with it.
  function watch() {
    if (hush && !actor().dancing) {
      hush()
      hush = null
    }
  }
  return {
    get on() { return !!actor().dancing },
    // G: start the chosen dance, or stop the one playing.
    toggle() {
      if (actor().dancing) stop()
      else start(chosen())
    },
    // Left or Right while dancing: the dance before or after, round the list.
    step(by) {
      if (!actor().dancing) return
      const i = DANCES.findIndex(d => d.id === actor().danceName)
      start(DANCES[((i+by) % DANCES.length + DANCES.length) % DANCES.length])
    },
    stop,
    watch
  }
}

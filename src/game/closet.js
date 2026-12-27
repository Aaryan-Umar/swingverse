// How this browser's character looks: who they are, the outfit, the rope
// color, and the outfits its races have earned. Kept in one key, read before the first
// frame. None of it leaves the browser: what is earned comes from the
// race's own records here.
import { outfits, outfit, dusk, visibleOutfits } from '../player/wardrobe.js'
import { webs, web, plain } from './fiber/webs.js'
import { people, person, rook } from '../player/people/index.js'

export const closetKey = 'swing-character'
// Hundredths of a second, as the race keeps time: 1:30.00.
export const goldTime = 9000
// What a locked set asks for, in words.
export const asks = {finish:'Finish the race', gold:'Finish under 1:30',
  lvl4:'Reach level 4 — stop crimes, find backpacks, take photos',
  lvl9:'Reach level 9 — keep the city safe'}

// What a best time earns. `best` is in hundredths, or null without a finish.
export function earned(best) {
  const won = new Set()
  if (Number.isFinite(best) && best > 0) {
    won.add('finish')
    if (best < goldTime) won.add('gold')
  }
  return won
}
export const open = (set,won) => !set.unlock || won.has(set.unlock)
// The visible V2 successor of a dev-only set: each original suit moves
// to its own rebuild; the FFH A-Q variants (and Far From Home) to FFH
// V2; Black Symbiote, like the original Symbiote, to Symbiote V2 --
// the only Symbiote shown with Dev Mode off.
const successors = {homecoming:'homecomingv2',upgraded:'ffhv2',across:'acrossv2',
  iron:'ironv2',classic:'classicv2',symbiote:'symbiotev2','black-symbiote':'symbiotev2',homecomingv3:'homecomingv2',ironv3:'ironv2',classicv3:'classicv2',integrated:'ironv2',acrossv3:'acrossv2',symbiotev3:'symbiotev2'}
export const v2Successor = id => outfit(successors[id] ?? 'ffhv2')

// The stored record, made safe: known ids or none, and known unlocks.
export function parse(text) {
  let value
  try { value = JSON.parse(text) } catch { value = null }
  if (!value || typeof value !== 'object') value = {}
  const id = typeof value.outfit === 'string' && outfit(value.outfit) ? value.outfit : null
  // The rope color is kept as `rope`, written only once picked. A record from
  // before kept it as `web`, written whether picked or not, as `silver` when
  // the rope was white: any other color there was a pick, and stays.
  const rope = [value.rope, value.web !== 'silver' && value.web].find(id => typeof id === 'string' && web(id))
  const line = rope ?? null
  // Own keys only: `w in asks` also passes inherited names
  // ('toString', 'constructor'), which would then be kept forever.
  const won = Array.isArray(value.won) ? value.won.filter(w=>Object.hasOwn(asks,w)) : []
  // Unlocks whose set has been worn since it opened: the rest are
  // "new" in the customizer, so a level/race unlock can be found
  // again after its toast has gone.
  const seen = Array.isArray(value.seen) ? value.seen.filter(w=>Object.hasOwn(asks,w)) : []
  const who = typeof value.person === 'string' && person(value.person) ? value.person : null
  return {outfit:id,rope:line,won:[...new Set(won)],seen:[...new Set(seen)],person:who}
}

const browser = {
  get(key) { try { return localStorage.getItem(key) } catch { return null } },
  set(key,value) { try { localStorage.setItem(key,value) } catch { /* This page only. */ } }
}

// `best()` gives the fastest finish this browser knows of, in hundredths, or
// null. A stored outfit that is not, or no longer, open falls back to the
// person's own.
// `extraUnlocks()` gives unlock keys earned outside the race (progression
// levels, progression.js). They open sets exactly like race wins but
// are never written into this record, and Dev Mode neither grants
// them nor is granted by them.
export function closet({store = browser, best = ()=>null, devMode = ()=>false,
    extraUnlocks = ()=>new Set()} = {}) {
  let text = null
  try { text = store.get(closetKey) } catch { /* Storage blocked: the defaults. */ }
  const saved = parse(text)
  const won = new Set(saved.won)
  const seen = new Set(saved.seen)
  let fastest = null
  try { fastest = best() } catch { /* No record to read. */ }
  for (const w of earned(fastest)) won.add(w)
  const wonNow = () => {
    let extra = new Set()
    try { extra = extraUnlocks() ?? new Set() } catch { /* no progression */ }
    return new Set([...won,...extra])
  }
  let line = web(saved.rope) || plain, dyed = !!saved.rope
  // Spidermiles is who a fresh player starts as; anyone picked stays picked.
  const fallback = person('spidermiles') || rook
  let who = person(saved.person) || fallback
  // Each person has an outfit of their own, worn until the player picks one;
  // a picked outfit then stays on whoever plays.
  const own = p => {
    let set = outfit(p.outfit)
    if (set?.dev && !devMode()) set = v2Successor(set.id)
    return set && open(set,wonNow()) ? set : dusk
  }
  let worn = outfit(saved.outfit)
  let picked = !!worn && open(worn,wonNow())
  if (!picked) worn = own(who)
  // A hidden dev-only suit cannot remain the clean player's worn suit:
  // move to its own V2 successor. Turning Dev Mode on makes it selectable again.
  let migrated=false
  if (worn.dev && !devMode()) { worn=v2Successor(worn.id); picked=true; migrated=true }
  // The default person is not written down, so a record from before people
  // stays the same; anyone else picked (Rook included) is, so they stick.
  // Nor is an outfit or a rope color nobody picked.
  // Already wearing an unlockable set means it was found (records
  // from before `seen` existed); it is not new.
  if (worn.unlock && open(worn,wonNow())) seen.add(worn.unlock)
  const keep = () => {
    const record = {won:[...won]}
    if (seen.size) record.seen = [...seen]
    if (picked) record.outfit = worn.id
    if (dyed) record.rope = line.id
    if (who !== fallback) record.person = who.id
    try { store.set(closetKey,JSON.stringify(record)) } catch { /* This page only. */ }
  }
  // Write back only what this browser has learnt since: no key for a player
  // who never changes or earns anything.
  if (migrated || won.size > saved.won.length || seen.size > saved.seen.length ||
      (saved.outfit && saved.outfit !== worn.id)) keep()

  return {
    get worn() { return worn },
    people,
    get person() { return who },
    // Choose who plays; every person is open.
    cast(id) {
      const next = person(id)
      if (next && next !== who) {
        who = next
        if (!picked) worn = own(who)
        keep()
      }
      return who
    },
    get web() { return line },
    webs,
    // Choose a rope color; every one is open.
    dye(id) {
      const next = web(id)
      if (next && (next !== line || !dyed)) {
        line = next
        dyed = true
        keep()
      }
      return line
    },
    get won() { return new Set(won) },
    // Every set, in order, with whether it is open, what it asks,
    // and whether it opened since it was last worn (`fresh`).
    get list() { const now=wonNow(); return visibleOutfits(outfits,devMode()).map(set=>({set,open:open(set,now),ask:set.unlock ? asks[set.unlock] : '',fresh:!!set.unlock && open(set,now) && !seen.has(set.unlock)})) },
    // Choose a set. A locked one changes nothing and says what it asks.
    choose(id) {
      const set = outfit(id)
      if (!set) return {set:worn}
      if (set.dev && !devMode()) return {set:worn,locked:'Turn on Dev Mode'}
      if (!open(set,wonNow())) return {set:worn,locked:asks[set.unlock]}
      // Wearing it is finding it: the new marker clears, and stays
      // cleared across visits.
      const fresh = !!set.unlock && !seen.has(set.unlock)
      if (fresh) seen.add(set.unlock)
      if (set !== worn || !picked || fresh) {
        worn = set
        picked = true
        keep()
      }
      return {set}
    },
    // A finished run, in hundredths. Returns the sets it opened, if any.
    finish(time) {
      const fresh = []
      for (const w of earned(time)) if (!won.has(w)) {
        won.add(w)
        fresh.push(...outfits.filter(set=>set.unlock === w))
      }
      if (fresh.length) keep()
      return fresh
    }
  }
}

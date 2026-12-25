// How the player looks, in three short ids: who plays, the outfit and the
// rope color. Each race attempt and play session record carries them, and
// nothing else about the character. The Worker accepts only these ids.
import { outfits } from '../player/wardrobe.js'
import { webs } from './fiber/webs.js'

// The people's ids, as a plain list the Worker can read without the people
// themselves (a test keeps it equal to people/index.js).
export const looks = {
  person:['rook','tam','nia','kai','spidermiles','peter'],
  outfit:outfits.map(set=>set.id),
  rope:webs.map(r=>r.id),
}
const keys = Object.keys(looks)

// The look of a wardrobe (closet.js), as sent.
export const lookOf = ({person,worn,web}) => ({person:person.id,outfit:worn.id,rope:web.id})

// A record's look: all three ids, each one known, or none at all, from a
// page loaded before looks were sent (stored as nulls). Anything else is
// refused: null.
export function lookIn(record) {
  const sent = keys.filter(k=>k in record)
  if (!sent.length) return {person:null,outfit:null,rope:null}
  if (sent.length !== keys.length || !keys.every(k=>looks[k].includes(record[k]))) return null
  return {person:record.person,outfit:record.outfit,rope:record.rope}
}

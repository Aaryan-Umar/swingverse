// Which city the page builds: the player's last, kept in this browser, else
// Manhattan, which is also what a browser that keeps nothing gets. The
// address names it only in a link to a course a player made, whose city it
// is (#c=..., game/courses/code.js), or in an invite to a room of a city
// (#room=..., crowd/rooms.js). A capture build alone takes ?map= (its
// tools and the film pick a city with it), and with ?proof and no map keeps
// Sunset City, the city its tools were made for. Changing city reloads the
// page, so only one city is ever in memory.
import { invited } from './crowd/rooms.js'

const key = 'swing-map'
export const cities = [
  {name:'manhattan',label:'Manhattan'},
  {name:'sunset',label:'Sunset City'}
]
const names = cities.map(c=>c.name)
const capture = () => typeof __CAPTURE__ !== 'undefined' && !!__CAPTURE__
const here = () => typeof location === 'undefined' ? '' : location.search
const fragment = () => typeof location === 'undefined' ? '' : location.hash
// The city of a course in a link: its first letters, `#c=1m.` or `#c=1s.`.
const course = /^#c=1([ms])\./
export const linkedMap = (hash=fragment()) => ({m:'manhattan',s:'sunset'})[course.exec(hash)?.[1]] ?? null

export function chosenMap(search=here(),hash=fragment()) {
  try {
    const asked = capture() ? new URLSearchParams(search) : null
    if (names.includes(asked?.get('map'))) return asked.get('map')
    if (linkedMap(hash)) return linkedMap(hash)
    const room = invited(hash,names)
    if (room) return room.city
    const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
    if (names.includes(stored)) return stored
    return 'sunset'
  } catch {
    return 'sunset'
  }
}

// Keep the city the page was opened in as the player's last.
export function remember(name=mapName) {
  try { localStorage.setItem(key,name) } catch {}
}

// The address to reload into a city: this page's own, with no city in it,
// nor a course from a link, which belongs to its own city. A capture page
// that was given ?map= has it changed to the new city.
export function cityAddress(name,href=location.href) {
  const url = new URL(href)
  if (capture() && url.searchParams.has('map')) url.searchParams.set('map',name)
  else url.searchParams.delete('map')
  if (course.test(url.hash) || invited(url.hash,names)) url.hash = ''
  return url.href
}

export function chooseMap(name) {
  if (!names.includes(name) || name === mapName) return
  remember(name)
  const next = cityAddress(name)
  if (next === location.href) location.reload()
  else location.replace(next)
}

export const mapName = chosenMap()
export const island = mapName === 'manhattan'
export const cityName = (name=mapName)=>cities.find(c=>c.name === name)?.label ?? ''

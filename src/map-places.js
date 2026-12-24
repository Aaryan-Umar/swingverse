// Places the expansion adds to the city — explorable buildings and
// subway entrances — published for the maps. The corner minimap and
// the big atlas both read this registry, so a place is marked in
// both, and the atlas's existing pick-to-travel lands the player at
// the marked spot. Neutral module: neither the game nor the
// expansion imports the other through it.
let places = []

// Each place: {name, kind:'building'|'subway'|'exit', x, z} in world
// metres. Explorable buildings publish x/z at their actual street
// lift door (not the rooftop centre), and may also carry
// door:{x,y,z} / entry:{...} so guidance can target the door itself.
// Replaced wholesale when a city (re)builds its expansion.

// How entry works, in one line, for the big map's legend. The atlas
// canvas legend is drawn elsewhere; the entry guide (hud.js) shows
// this over the open map so the marker's meaning is never a guess.
export const MAP_ENTRY_LEGEND =
  '◆ explorable building — the marker is its street door: ' +
  'explore the ground floor, then jump at the lift/stairs to ride up. ' +
  'On the roof, enter via the glowing door or drop through the roof hatch.'

export function entryHint(place) {
  if (!place) return null
  if (place.kind === 'building')
    return `Enter ${place.name} via the glowing street door, ` +
      'explore its ground floor, then jump at the lift/stairs to ride up — or use the rooftop door / roof hatch.'
  if (place.kind === 'subway') return `Enter ${place.name} via the station stairs.`
  return null
}

// The exact spot guidance should aim at: the door when the place
// publishes one, else the place itself.
export function waypointTarget(place) {
  const d = place?.door ?? place?.entry?.streetDoor ?? place?.entry?.door
  if (d && Number.isFinite(d.x) && Number.isFinite(d.z))
    return {x: d.x, y: Number.isFinite(d.y) ? d.y : (place.y ?? 0), z: d.z}
  return place ? {x: place.x, y: place.y ?? 0, z: place.z} : null
}
export function setMapPlaces(list) {
  places = Array.isArray(list) ? list.filter(p =>
    p && Number.isFinite(p.x) && Number.isFinite(p.z)) : []
  return places
}

export function mapPlaces() { return places }

// The place the player picked on the big map to be guided to.
let waypoint = null
// Store the waypoint aimed at the actual door, so the HUD guide
// arrow/distance lead to the entrance, not the building's middle.
export function setWaypoint(place) {
  if (!place) { waypoint = null; return waypoint }
  const t = waypointTarget(place)
  waypoint = {...place, x: t.x, y: t.y, z: t.z, door: place.door ?? t}
  return waypoint
}
export function getWaypoint() { return waypoint }

// Nearest place of a kind (or any), for HUD guidance.
export function nearestMapPlace(x,z,kind=null) {
  let best = null, bestDist = Infinity
  for (const p of places) {
    if (kind && p.kind !== kind) continue
    const d = Math.hypot(p.x-x,p.z-z)
    if (d < bestDist) { bestDist = d; best = p }
  }
  return best ? {...best,dist:bestDist} : null
}

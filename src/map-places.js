// Places the expansion adds to the city — explorable landmark
// interiors and subway entrances — published for the maps. The corner minimap and
// the big atlas both read this registry, so a place is marked in
// both, and the atlas's existing pick-to-travel lands the player at
// the marked spot. Neutral module: neither the game nor the
// expansion imports the other through it.
let places = []
const dynamic = new Map()

// Street datum in world metres: the city's roads/sidewalks sit at
// y=-19.2, not y=0. Ground floors, street doors, lift triggers and
// map markers all hang off this; anything built at y=0 floats ~19 m
// above the street. (landmarks.js exports the same value.)
export const STREET_Y = -19.2

// Each place: {name, kind:'building'|'subway'|'exit'|'landmark'|'crime', x, z}
// in world metres. Explorable landmarks publish x/z at their actual
// street door, and may also carry door:{x,y,z} / entry:{...} so
// guidance can target the door itself.
// Replaced wholesale when a city (re)builds its expansion.

// How entry works, in one line, for the big map's legend. The atlas
// canvas legend is drawn elsewhere; the entry guide (hud.js) shows
// this over the open map so the marker's meaning is never a guess.
export const MAP_ENTRY_LEGEND =
  '◆ explorable landmark — the marker is its street door: ' +
  'walk in at ground level to explore the concourse / reading room / lobby, ' +
  'and back out the same doorway.'

export function entryHint(place) {
  if (!place) return null
  if (place.kind === 'building')
    return `Enter ${place.name} via the glowing street door at ground level ` +
      'to explore its interior, and leave back out the same doorway.'
  if (place.kind === 'subway') return `Enter ${place.name} via the station stairs.`
  return null
}

// The exact spot guidance should aim at: the door when the place
// publishes one, else the place itself.
export function waypointTarget(place) {
  const d = place?.door ?? place?.entry?.streetDoor ?? place?.entry?.door
  if (d && Number.isFinite(d.x) && Number.isFinite(d.z))
    return {x: d.x, y: Number.isFinite(d.y) ? d.y : (place.y ?? STREET_Y), z: d.z}
  return place ? {x: place.x, y: place.y ?? STREET_Y, z: place.z} : null
}
export function setMapPlaces(list) {
  // Places are street-level unless they publish their own y: a
  // missing y means the street datum, never y=0 (19 m in the air).
  places = Array.isArray(list) ? list.filter(p =>
    p && Number.isFinite(p.x) && Number.isFinite(p.z))
    .map(p => Number.isFinite(p.y) ? p : {...p, y: STREET_Y}) : []
  return places
}

export function mapPlaces() { return dynamic.size ? [...places,...dynamic.values()] : places }

// A transient place (a crime in progress) marked on both maps while
// it lasts, without disturbing the static registry a city rebuild
// replaces. Pass null to clear that kind.
export function setDynamicMapPlace(kind,place) {
  if (!place) dynamic.delete(kind)
  else dynamic.set(kind,Number.isFinite(place.y) ? place : {...place,y:STREET_Y})
  return dynamic.get(kind) ?? null
}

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

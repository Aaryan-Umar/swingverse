// Places the expansion adds to the city — explorable buildings and
// subway entrances — published for the maps. The corner minimap and
// the big atlas both read this registry, so a place is marked in
// both, and the atlas's existing pick-to-travel lands the player at
// the marked spot. Neutral module: neither the game nor the
// expansion imports the other through it.
let places = []

// Each place: {name, kind:'building'|'subway'|'exit', x, z} in world
// metres. Replaced wholesale when a city (re)builds its expansion.
export function setMapPlaces(list) {
  places = Array.isArray(list) ? list.filter(p =>
    p && Number.isFinite(p.x) && Number.isFinite(p.z)) : []
  return places
}

export function mapPlaces() { return places }

// The place the player picked on the big map to be guided to.
let waypoint = null
export function setWaypoint(place) { waypoint = place ?? null; return waypoint }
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

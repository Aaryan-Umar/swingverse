// Places the expansion adds to the city — explorable landmark
// interiors, subway entrances and the helicopter fleet — published
// for the maps. The corner minimap and the big atlas both read this
// registry, so a place is marked in both, and the atlas's existing
// pick-to-travel lands the player at the marked spot (the moving
// helicopter markers are the exception: they are there to follow,
// not to pick). Neutral module: neither the game nor the expansion
// imports the other through it.
let places = []
const dynamic = new Map()
// The place the player picked on the big map to be guided to.
let waypoint = null

// Street datum in world metres: the city's roads/sidewalks sit at
// y=-19.2, not y=0. Ground floors, street doors, lift triggers and
// map markers all hang off this; anything built at y=0 floats ~19 m
// above the street. (landmarks.js exports the same value.)
export const STREET_Y = -19.2

// Each place: {name, kind:'building'|'subway'|'exit'|'landmark'|'crime'|'helicopter', x, z}
// in world metres; a crime also carries `brief`, its one-line
// briefing (waves/hostiles/threats, combat.js crimeBrief) for the
// atlas label. Explorable landmarks publish x/z at their actual
// street door, and may also carry door:{x,y,z} / entry:{...} so
// guidance can target the door itself.
// Replaced wholesale when a city (re)builds its expansion.

// How entry works, in one line, for the big map's legend. The atlas
// canvas legend is drawn elsewhere; the entry guide (hud.js) shows
// this over the open map so the marker's meaning is never a guess.
export const MAP_ENTRY_LEGEND =
  '◆ explorable landmark — the marker is its street door: ' +
  'walk in at ground level to explore the concourse / reading room / lobby, ' +
  'and back out the same doorway. ' +
  '● M subway station — walk down the stairs between the green globes, ' +
  'then board a stopped K line train with Jump. ' +
  '● amber emergency exit — a street exit from the tunnels; ' +
  'for trains use a green M station entrance instead. ' +
  '● H helicopter — a live marker that moves with each helicopter, ' +
  'in the sky or on its pad; follow it to swing from the skids. ' +
  'Pick a ◆ or M marker to be guided to its door / stairs.'

// The atlas canvas legend pill, one shorthand entry per marker kind
// it draws. Picking itself is explained by the line under the map
// and by MAP_ENTRY_LEGEND above, so the pill stays short enough to
// fit a phone when the atlas shrinks it to the sheet's width.
export const MAP_PLACES_LEGEND =
  '◆ landmark ● M subway ● amber exit ● ! crime ' +
  '● B backpack ● ◉ photo ● H helicopter'

export function entryHint(place) {
  if (!place) return null
  if (place.kind === 'building')
    return `Enter ${place.name} via the glowing street door at ground level ` +
      'to explore its interior, and leave back out the same doorway.'
  if (place.kind === 'subway')
    return `Enter ${place.name} down the station stairs between the green ` +
      'globes, follow the signs to the platform, and board a stopped ' +
      'K line train with Jump.'
  if (place.kind === 'exit')
    return 'Emergency exit to the street — for trains, use a green M ' +
      'station entrance instead.'
  return null
}

// Short destination name for the HUD guide arrow, so a picked
// marker still says where the arrow leads after the map closes:
// the room / "ride trains" suffixes are map-label detail.
export function waypointLabel(place) {
  if (!place?.name) return ''
  return place.name.split(' · ')[0]
}

// The lines the big atlas writes under a marker: its name, and for
// a crime its briefing under the name, so the map that sends the
// player there says what the fight asks before they pick it. The
// brief rides in its own field, not in `name`, so the HUD guide
// label (waypointLabel) stays the short destination name. Any
// other place, or a crime published without a brief, is one line.
export function mapPlaceLabelLines(place) {
  if (!place?.name) return []
  const brief = place.kind === 'crime' && typeof place.brief === 'string'
    ? place.brief.trim() : ''
  return brief ? [place.name,brief] : [place.name]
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
  // A picked crime is guidance to that crime, not to its empty
  // street corner forever: when the crime stops, escapes or is
  // replaced by one elsewhere, drop the waypoint with its marker
  // instead of leaving the HUD/minimap guiding to "… in progress"
  // at a spot where nothing is happening. Re-publishing the same
  // crime at the same spot keeps the pick; an unrelated waypoint
  // (landmark, subway, collectible) is never touched.
  if (kind === 'crime' && waypoint?.kind === 'crime' &&
      (!place || place.x !== waypoint.x || place.z !== waypoint.z))
    waypoint = null
  if (!place) dynamic.delete(kind)
  else dynamic.set(kind,Number.isFinite(place.y) ? place : {...place,y:STREET_Y})
  return dynamic.get(kind) ?? null
}

// Whether the atlas may pick a place for guidance / Go here. A
// helicopter marker is a snapshot of a moving ship: picking it
// would guide to where it was, not where it is, so it is follow-
// only. Everything else keeps the existing pick behaviour.
export function isPickableMapPlace(place) {
  return !!place && place.kind !== 'helicopter'
}

// Helicopter markers: one dynamic place per present ship, refreshed
// on a throttle rather than every frame. The corner map redraws a
// dozen times a second and a cruising ship moves only a few metres
// between refreshes at this rate, so 4 Hz reads as live without
// republishing (and reallocating) the fleet on every tick. The
// atlas opens over a paused frame, so its marker is the snapshot
// from when it opened, like the player arrow beside it.
export const HELICOPTER_MARKER_INTERVAL = .25
const HELICOPTER_NAMES = {
  news:'News helicopter', police:'Police helicopter',
  ems:'Air EMS helicopter',
}

// One ship's state (helicopter.js) as a map place, or null when it
// is absent or its position is not usable, so its marker clears
// instead of lingering where it despawned.
export function helicopterMapPlace(state) {
  const p = state?.position
  if (!state?.present || !p ||
      !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null
  return {name:HELICOPTER_NAMES[state.id] ?? 'Helicopter',
    kind:'helicopter',x:p.x,y:Number.isFinite(p.y) ? p.y : STREET_Y,z:p.z}
}

// A throttled publisher for the fleet: call it every tick with the
// fleet state (an array of ship states, or the primary state with
// `.fleet` attached) and the game clock; it republishes at most
// once per interval and says whether it did. Every ship it has ever
// seen is republished each time — present ones at their position,
// absent or missing ones as null — so a despawn, a city rebuild or
// a clock reset never leaves a stale marker behind.
export function createHelicopterMarkerPublisher(
    publish = setDynamicMapPlace, interval = HELICOPTER_MARKER_INTERVAL) {
  let last = -Infinity
  const seen = new Set(Object.keys(HELICOPTER_NAMES))
  return (states,t) => {
    if (Number.isFinite(t) && t >= last && t-last < interval) return false
    last = Number.isFinite(t) ? t : -Infinity
    const list = Array.isArray(states) ? states
      : states?.fleet ?? (states ? [states] : [])
    for (const s of list) if (s?.id) seen.add(s.id)
    for (const id of seen)
      publish('helicopter:'+id,
        helicopterMapPlace(list.find(s => s?.id === id)))
    return true
  }
}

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

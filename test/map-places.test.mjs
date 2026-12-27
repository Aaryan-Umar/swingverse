import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setMapPlaces,mapPlaces,nearestMapPlace,STREET_Y} from '../src/map-places.js'

test('map places registry filters, replaces and finds nearest', () => {
  setMapPlaces([
    {name:'Grand Central Terminal',kind:'building',x:10,z:0},
    {name:'Harbor station',kind:'subway',x:100,z:0},
    {name:'bad',kind:'building',x:NaN,z:0},
    null
  ])
  assert.equal(mapPlaces().length,2)
  // No published y means the street datum (-19.2), never y=0.
  assert.equal(STREET_Y,-19.2)
  assert.ok(mapPlaces().every(p => p.y === STREET_Y))
  assert.equal(nearestMapPlace(0,0).name,'Grand Central Terminal')
  assert.equal(nearestMapPlace(0,0,'subway').name,'Harbor station')
  assert.equal(nearestMapPlace(0,0,'exit'),null)
  setMapPlaces([])
  assert.equal(mapPlaces().length,0)
})

import {setWaypoint, getWaypoint, waypointTarget, entryHint, MAP_ENTRY_LEGEND, MAP_PLACES_LEGEND, waypointLabel, mapPlaceLabelLines, setDynamicMapPlace, isPickableMapPlace, helicopterMapPlace, createHelicopterMarkerPublisher, HELICOPTER_MARKER_INTERVAL} from '../src/map-places.js'

test('waypoint targets the actual door, not the building centre', () => {
  const place = {name: 'Chrysler Building', kind: 'building', x: 30, y: STREET_Y, z: 0,
    door: {x: 33.5, y: STREET_Y, z: 1.3}}
  assert.deepEqual(waypointTarget(place), {x: 33.5, y: STREET_Y, z: 1.3})
  const wp = setWaypoint(place)
  assert.equal(wp.x, 33.5); assert.equal(wp.z, 1.3); assert.equal(wp.name, 'Chrysler Building')
  assert.equal(getWaypoint(), wp)
  // Entry record form, and plain places, fall back sensibly.
  assert.deepEqual(waypointTarget({x: 1, z: 2,
    entry: {streetDoor: {x: 5, y: STREET_Y, z: 6}}}), {x: 5, y: STREET_Y, z: 6})
  assert.deepEqual(waypointTarget({x: 1, y: 3, z: 2}), {x: 1, y: 3, z: 2})
  // Missing y falls back to the street datum, not floating y=0.
  assert.deepEqual(waypointTarget({x: 1, z: 2}), {x: 1, y: STREET_Y, z: 2})
  assert.deepEqual(waypointTarget({x: 1, z: 2, door: {x: 5, z: 6}}),
    {x: 5, y: STREET_Y, z: 6})
  setWaypoint(null)
  assert.equal(getWaypoint(), null)
})

test('map legend and hint explain how entry works', () => {
  assert.match(MAP_ENTRY_LEGEND, /explorable landmark — the marker is its street door/)
  assert.match(MAP_ENTRY_LEGEND, /concourse \/ reading room \/ lobby/)
  assert.match(entryHint({name: 'Grand Central Terminal', kind: 'building'}), /glowing street door at ground level/)
  assert.equal(entryHint(null), null)
  // The legend and hints cover the subway too, not just landmarks:
  // where the stairs are and how boarding works.
  assert.match(MAP_ENTRY_LEGEND, /M subway station/)
  assert.match(MAP_ENTRY_LEGEND, /board a stopped K line train with Jump/)
  assert.match(entryHint({name: 'Harbor station', kind: 'subway'}),
    /down the station stairs between the green globes/)
  assert.match(entryHint({name: 'Harbor station', kind: 'subway'}),
    /board a stopped K line train with Jump/)
  // An emergency exit is not sold as the way in.
  assert.match(entryHint({name: 'Emergency exit', kind: 'exit'}),
    /green M station entrance instead/)
  // The atlas draws the exits as unlabeled amber discs; the legend
  // shown over the map must say what they are, or they read as
  // another station entrance.
  assert.match(MAP_ENTRY_LEGEND, /amber emergency exit/)
  assert.match(MAP_ENTRY_LEGEND,
    /for trains use a green M station entrance instead/)
  // The guide arrow names its destination without the map suffixes.
  assert.equal(waypointLabel({name: 'Grand Central Terminal · Main Concourse'}),
    'Grand Central Terminal')
  assert.equal(waypointLabel({name: 'Harbor station · ride trains'}),
    'Harbor station')
  assert.equal(waypointLabel(null), '')
})

test('atlas label lines brief a crime under its name', () => {
  const brief='CLEAR 3 WAVES · 11 HOSTILES · WATCH: BRUTE + SHIELD + GUNNER'
  assert.deepEqual(
    mapPlaceLabelLines({name:'Gang hideout in progress',kind:'crime',brief}),
    ['Gang hideout in progress',brief],
    'crime marker label carries the briefing')
  // The brief stays out of the name, so the HUD guide label is short.
  assert.equal(waypointLabel({name:'Gang hideout in progress',kind:'crime',brief}),
    'Gang hideout in progress')
  // No brief, a blank brief, a non-crime brief and no place at all
  // all fall back to the plain name (or nothing).
  assert.deepEqual(mapPlaceLabelLines({name:'Mugging in progress',kind:'crime'}),
    ['Mugging in progress'])
  assert.deepEqual(mapPlaceLabelLines({name:'Mugging in progress',kind:'crime',brief:'  '}),
    ['Mugging in progress'])
  assert.deepEqual(mapPlaceLabelLines({name:'Harbor station',kind:'subway',brief}),
    ['Harbor station'])
  assert.deepEqual(mapPlaceLabelLines(null),[])
  assert.deepEqual(mapPlaceLabelLines({kind:'crime',brief}),[])
  // Wired in: the atlas draws these lines, not just the name.
  const atlas = readFileSync(
    new URL('../src/game/routes/atlas.js',import.meta.url),'utf8')
  assert.match(atlas,/mapPlaceLabelLines\(place\)/)
})

test('picked crime waypoint clears with its crime marker', () => {
  // The atlas lets the player pick the red crime marker and be
  // guided to it. When that crime ends (stopped or gang got away)
  // combat clears the dynamic place; the guide must not keep
  // pointing at the empty corner labelled "in progress".
  setDynamicMapPlace('crime',
    {name:'Mugging in progress',kind:'crime',x:120,z:-40})
  const crime = mapPlaces().find(p => p.kind === 'crime')
  setWaypoint(crime)
  assert.equal(getWaypoint().name,'Mugging in progress')
  // Re-publishing the same crime at the same spot keeps the pick.
  setDynamicMapPlace('crime',
    {name:'Mugging in progress',kind:'crime',x:120,z:-40})
  assert.equal(getWaypoint()?.name,'Mugging in progress')
  setDynamicMapPlace('crime',null)
  assert.equal(getWaypoint(),null,'waypoint drops with the marker')
  assert.ok(!mapPlaces().some(p => p.kind === 'crime'))

  // A later crime elsewhere does not inherit the old pick.
  setDynamicMapPlace('crime',
    {name:'Robbery in progress',kind:'crime',x:10,z:10})
  setWaypoint(mapPlaces().find(p => p.kind === 'crime'))
  setDynamicMapPlace('crime',
    {name:'Gang hideout in progress',kind:'crime',x:500,z:500})
  assert.equal(getWaypoint(),null,'replaced crime clears the old pick')
  setDynamicMapPlace('crime',null)

  // An unrelated waypoint survives a crime ending.
  setWaypoint({name:'Harbor station',kind:'subway',x:100,z:0})
  setDynamicMapPlace('crime',
    {name:'Mugging in progress',kind:'crime',x:120,z:-40})
  setDynamicMapPlace('crime',null)
  assert.equal(getWaypoint()?.name,'Harbor station')
  setWaypoint(null)
})

test('helicopter markers publish throttled, and clear when a ship goes', () => {
  const ship = (id,x,z,present=true) =>
    ({id,present,position:{x,y:260,z}})
  // A ship becomes a named H place at its real height; an absent or
  // broken one becomes nothing, so its marker clears.
  assert.deepEqual(helicopterMapPlace(ship('police',10,-20)),
    {name:'Police helicopter',kind:'helicopter',x:10,y:260,z:-20})
  assert.equal(helicopterMapPlace(ship('news',0,0,false)),null)
  assert.equal(helicopterMapPlace({id:'ems',present:true,
    position:{x:NaN,y:260,z:0}}),null)
  assert.equal(helicopterMapPlace(null),null)

  const published = []
  const publish = createHelicopterMarkerPublisher(
    (key,place) => published.push([key,place]))
  const fleet = {fleet:[ship('news',100,200),ship('police',-50,60),
    ship('ems',0,0,false)]}
  // First call publishes every ship: present ones marked, the
  // absent one cleared.
  assert.equal(publish(fleet,10),true)
  assert.deepEqual(published.map(([k,p]) => [k,p?.name ?? null]),[
    ['helicopter:news','News helicopter'],
    ['helicopter:police','Police helicopter'],
    ['helicopter:ems',null]])
  // Inside the interval nothing republishes, however far they flew.
  published.length = 0
  fleet.fleet[0].position.x = 999
  assert.equal(publish(fleet,10+HELICOPTER_MARKER_INTERVAL/2),false)
  assert.equal(published.length,0)
  // At the interval the moved position lands.
  assert.equal(publish(fleet,10+HELICOPTER_MARKER_INTERVAL),true)
  assert.equal(published.find(([k]) => k === 'helicopter:news')[1].x,999)
  // A ship missing from the fleet altogether clears too, and a
  // clock reset (new city / run) republishes at once instead of
  // waiting out an interval measured against the old clock.
  published.length = 0
  assert.equal(publish({fleet:[ship('news',1,2)]},0),true)
  assert.deepEqual(published.map(([k,p]) => [k,!!p]),[
    ['helicopter:news',true],['helicopter:police',false],
    ['helicopter:ems',false]])
})

test('the helicopter legend entry and follow-only pick rule', () => {
  assert.match(MAP_ENTRY_LEGEND,/H helicopter — a live marker that moves/)
  assert.match(MAP_ENTRY_LEGEND,/follow it to swing from the skids/)
  assert.match(MAP_PLACES_LEGEND,/● H helicopter/)
  // Moving markers are followed, not picked for guidance/travel;
  // the static kinds keep their pick.
  assert.equal(isPickableMapPlace({kind:'helicopter'}),false)
  assert.equal(isPickableMapPlace({kind:'building'}),true)
  assert.equal(isPickableMapPlace({kind:'subway'}),true)
  assert.equal(isPickableMapPlace({kind:'crime'}),true)
  assert.equal(isPickableMapPlace(null),false)
})

test('the fleet markers are wired into the expansion tick and the atlas', () => {
  // The publisher only helps if the expansion feeds it the live
  // fleet every tick (it throttles itself), and the atlas only
  // explains the H if it draws the shared legend and honours the
  // follow-only pick rule.
  const expansion = readFileSync(
    new URL('../src/expansion/index.js',import.meta.url),'utf8')
  assert.match(expansion,/createHelicopterMarkerPublisher\(\)/)
  assert.match(expansion,/publishHelicopters\(helicopter\.state,t\)/)
  const atlas = readFileSync(
    new URL('../src/game/routes/atlas.js',import.meta.url),'utf8')
  assert.match(atlas,/MAP_PLACES_LEGEND/)
  assert.match(atlas,/isPickableMapPlace\(place\)/)
  assert.match(atlas,/place\.kind === 'helicopter'/)
})

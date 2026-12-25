import test from 'node:test'
import assert from 'node:assert/strict'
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

import {setWaypoint, getWaypoint, waypointTarget, entryHint, MAP_ENTRY_LEGEND} from '../src/map-places.js'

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
})

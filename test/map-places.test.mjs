import test from 'node:test'
import assert from 'node:assert/strict'
import {setMapPlaces,mapPlaces,nearestMapPlace} from '../src/map-places.js'

test('map places registry filters, replaces and finds nearest', () => {
  setMapPlaces([
    {name:'Cafe',kind:'building',x:10,z:0},
    {name:'Harbor station',kind:'subway',x:100,z:0},
    {name:'bad',kind:'building',x:NaN,z:0},
    null
  ])
  assert.equal(mapPlaces().length,2)
  assert.equal(nearestMapPlace(0,0).name,'Cafe')
  assert.equal(nearestMapPlace(0,0,'subway').name,'Harbor station')
  assert.equal(nearestMapPlace(0,0,'exit'),null)
  setMapPlaces([])
  assert.equal(mapPlaces().length,0)
})

import {setWaypoint, getWaypoint, waypointTarget, entryHint, MAP_ENTRY_LEGEND} from '../src/map-places.js'

test('waypoint targets the actual door, not the building centre', () => {
  const place = {name: 'Cafe', kind: 'building', x: 30, y: 0, z: 0,
    door: {x: 33.5, y: 0, z: 1.3}}
  assert.deepEqual(waypointTarget(place), {x: 33.5, y: 0, z: 1.3})
  const wp = setWaypoint(place)
  assert.equal(wp.x, 33.5); assert.equal(wp.z, 1.3); assert.equal(wp.name, 'Cafe')
  assert.equal(getWaypoint(), wp)
  // Entry record form, and plain places, fall back sensibly.
  assert.deepEqual(waypointTarget({x: 1, z: 2,
    entry: {streetDoor: {x: 5, y: 0, z: 6}}}), {x: 5, y: 0, z: 6})
  assert.deepEqual(waypointTarget({x: 1, y: 3, z: 2}), {x: 1, y: 3, z: 2})
  setWaypoint(null)
  assert.equal(getWaypoint(), null)
})

test('map legend and hint explain how entry works', () => {
  assert.match(MAP_ENTRY_LEGEND, /street door: explore the ground floor/)
  assert.match(MAP_ENTRY_LEGEND, /roof hatch/)
  assert.match(entryHint({name: 'Gym', kind: 'building'}), /glowing street door/)
  assert.equal(entryHint(null), null)
})

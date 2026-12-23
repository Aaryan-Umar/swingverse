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

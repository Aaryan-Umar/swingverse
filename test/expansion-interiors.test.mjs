import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseRoofs, glassBreaks, INTERIOR_TYPES} from '../src/expansion/interiors.js'
test('four spaced large roofs are chosen', () => {
  const roof = (x,z,maxY=50) => ({tag:'building',roof:true,w:34,d:30,x,z,maxY,dynamic:false})
  const shapes = [roof(0,0),roof(40,0),roof(300,0),roof(0,320),roof(-330,80),roof(900,900),
    {tag:'building',roof:true,w:10,d:10,x:20,z:20,maxY:40}]
  const chosen = chooseRoofs(shapes,[0,400,0])
  assert.equal(chosen.length,4)
  assert.equal(INTERIOR_TYPES.length,4)
})
test('glass breaks only at speed', () => {
  assert.equal(glassBreaks(4),false)
  assert.equal(glassBreaks(14),true)
})

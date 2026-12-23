import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseRoofs, glassBreaks, INTERIOR_TYPES, INTERIOR_LOD} from '../src/expansion/interiors.js'
test('four spaced large roofs are chosen', () => {
  const roof = (x,z,maxY=50) => ({tag:'building',roof:true,w:34,d:30,x,z,maxY,dynamic:false})
  const shapes = [roof(0,0),roof(40,0),roof(300,0),roof(0,320),roof(-330,80),roof(900,900),
    {tag:'building',roof:true,w:10,d:10,x:20,z:20,maxY:40}]
  const chosen = chooseRoofs(shapes,[0,400,0])
  assert.equal(chosen.length,4)
  assert.equal(INTERIOR_TYPES.length,6)
})
test('glass breaks only at speed', () => {
  assert.equal(glassBreaks(4),false)
  assert.equal(glassBreaks(14),true)
})

test('six interior types can be placed with tighter spacing', () => {
  const roof = (x,z) => ({tag:'building',roof:true,w:34,d:30,x,z,maxY:50,dynamic:false})
  const shapes = Array.from({length:8},(_,i)=>roof(i*130,0))
  assert.equal(chooseRoofs(shapes,[0,400,0],6,115).length,6)
  assert.ok(INTERIOR_LOD.detail < INTERIOR_LOD.building)
  assert.ok(INTERIOR_LOD.npcDetail < INTERIOR_LOD.detail)
})

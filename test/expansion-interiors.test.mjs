import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseRoofs, glassBreaks, INTERIOR_TYPES, INTERIOR_LOD} from '../src/expansion/interiors.js'
test('four spaced large roofs are chosen', () => {
  const roof = (x,z,maxY=50) => ({tag:'building',roof:true,w:34,d:30,x,z,maxY,dynamic:false})
  const shapes = [roof(0,0),roof(40,0),roof(300,0),roof(0,320),roof(-330,80),roof(900,900),
    {tag:'building',roof:true,w:10,d:10,x:20,z:20,maxY:40}]
  const chosen = chooseRoofs(shapes,[0,400,0])
  assert.equal(chosen.length,4)
  assert.equal(INTERIOR_TYPES.length,10)
})
test('glass breaks only at speed', () => {
  assert.equal(glassBreaks(4),false)
  assert.equal(glassBreaks(14),true)
})

test('ten interior types can be placed with tighter spacing', () => {
  const roof = (x,z) => ({tag:'building',roof:true,w:34,d:30,x,z,maxY:50,dynamic:false})
  const shapes = Array.from({length:12},(_,i)=>roof(i*130,0))
  assert.equal(chooseRoofs(shapes,[0,400,0],10,115).length,10)
  assert.deepEqual(INTERIOR_TYPES.slice(6),['Bakery','Clinic','Arcade','Hotel'])
  assert.ok(INTERIOR_LOD.detail < INTERIOR_LOD.building)
  assert.ok(INTERIOR_LOD.npcDetail < INTERIOR_LOD.detail)
})

import {hatchStairs, entryPoints, paneDistance, guideState, GROUND_FLOOR, groundFloorRoute, HATCH_W, HATCH_D} from '../src/expansion/interiors.js'
import {entryPrompt, ENTRY_TOAST} from '../src/hud.js'

// W=19, D=15, H=4.4 for every placed building (roofs are >=24x20).
test('hatch stairs climb to under the hatch with head clearance', () => {
  const steps = hatchStairs(19, 15, 4.4)
  assert.equal(steps.length, 9)
  const hatchSouth = 15 / 2, hatchNorth = hatchSouth - HATCH_D
  const top = steps.at(-1)
  // Top step sits under the hatch gap, near roof height: climb out.
  assert.ok(top.dz > hatchNorth && top.dz < hatchSouth)
  assert.ok(top.dy + .11 > 4.4 - .3)
  assert.ok(top.dx > 19 / 2 - HATCH_W && top.dx < 19 / 2)
  // Every step still under the solid slab leaves headroom to the
  // slab underside (H - .14); steps rise monotonically southward.
  for (const [i, st] of steps.entries()) {
    if (st.dz < hatchNorth) assert.ok(4.4 - .14 - (st.dy + .11) > 1.8, `step ${i}`)
    if (i) assert.ok(st.dy > steps[i - 1].dy && st.dz > steps[i - 1].dz)
  }
  // Bottom step is a low step up from the floor, clear of the door.
  assert.ok(steps[0].dy < .5 && Math.abs(steps[0].dx) > 1.2)
})

test('entry points name the actual doors, hatch and lift', () => {
  const e = entryPoints({cx: 100, cz: 200, floorY: 50, W: 19, D: 15,
    pavilion: {x: 130, z: 200}, lift: {x: 92.6, z: 205.4}})
  assert.deepEqual(e.door, {x: 100, y: 50, z: 207.5})
  assert.deepEqual(e.streetDoor, {x: 133.5, y: 0, z: 201.3})
  assert.ok(e.hatch.x > 100 && e.hatch.z > 200 && e.hatch.y > 50)
  assert.deepEqual(e.lift, {x: 92.6, y: 50, z: 205.4})
})

test('windows break from a fast hit anywhere on the pane', () => {
  const pane = {x: 0, y: 52, z: -7.5, w: 18, d: .12}
  // Off-centre hit: far from the pane centre, on the glass.
  assert.ok(paneDistance(pane, {x: 8, y: 51.1, z: -7.5}) < .2)
  assert.ok(paneDistance(pane, {x: 8, y: 51.1, z: -4}) > 3)
  const side = {x: -9.5, y: 52, z: 0, w: .12, d: 10.6}
  assert.ok(paneDistance(side, {x: -9.5, y: 51.1, z: 5}) < .2)
})

const fakeBuilding = () => {
  const entry = entryPoints({cx: 0, cz: 0, floorY: 50, W: 19, D: 15,
    pavilion: {x: 30, z: 0}, lift: {x: -7.4, z: 5.4}})
  return {type: 'Cafe', centre: {x: 0, z: 0}, floorY: 50, W: 19, D: 15, entry}
}
test('guide state picks the prompt for where the player stands', () => {
  const b = [fakeBuilding()]
  assert.equal(guideState(b, {x: 38, y: 0, z: 1.3}).kind, 'streetDoor')
  assert.equal(guideState(b, {x: 30, y: 0, z: 0}).kind, 'ground')
  assert.equal(guideState(b, {x: 30+GROUND_FLOOR.lift.dx, y: 0, z: GROUND_FLOOR.lift.dz}).kind, 'groundLift')
  assert.equal(guideState(b, {x: 0, y: 50, z: 11}).kind, 'door')
  assert.equal(guideState(b, {x: 7.2, y: 55, z: 4.7}).kind, 'hatch')
  assert.equal(guideState(b, {x: -7.4, y: 50, z: 5.4}).kind, 'lift')
  assert.equal(guideState(b, {x: 0, y: 50, z: 0}).kind, 'inside')
  assert.equal(guideState(b, {x: 0, y: 50, z: 26}).kind, 'near')
  assert.equal(guideState(b, {x: 400, y: 0, z: 400}), null)
  // Street level under the rooftop building is not "near" the roof.
  assert.equal(guideState(b, {x: 0, y: 0, z: 26}), null)
})

test('prompt wording tells the player how to get in and out', () => {
  assert.match(entryPrompt({kind: 'door', name: 'Cafe'}), /glowing door/)
  assert.match(entryPrompt({kind: 'streetDoor', name: 'Cafe'}), /ground floor/)
  assert.match(entryPrompt({kind: 'ground', name: 'Cafe'}), /stairs and lift/)
  assert.match(entryPrompt({kind: 'groundLift', name: 'Cafe'}), /ride up/)
  assert.match(entryPrompt({kind: 'hatch', name: 'Cafe'}), /drop in/)
  assert.match(entryPrompt({kind: 'inside', name: 'Cafe'}), /lift cab/)
  assert.match(entryPrompt({kind: 'lift', name: 'Cafe'}), /jump to ride down/)
  assert.equal(entryPrompt(null), null)
  assert.match(ENTRY_TOAST, /glowing door/)
})

import {choosePavilionSpot} from '../src/expansion/interiors.js'
test('pavilion spot avoids neighbouring buildings', () => {
  const host = {x: 0, z: 0, w: 30, d: 26, maxY: 60, tag: 'building'}
  // Clear east side: default spot.
  assert.deepEqual(choosePavilionSpot([host], host), {x: 22, z: 0})
  // Neighbour sealing the default spot: move along the street.
  const neighbour = {x: 30, z: 0, w: 24, d: 20, maxY: 40, tag: 'building'}
  const spot = choosePavilionSpot([host, neighbour], host)
  assert.ok(Math.abs(spot.z) >= 9 || spot.x > 22)
  // Low shapes (props/kerbs) do not block; taken spots are avoided.
  const low = {x: 22, z: 0, w: 10, d: 10, maxY: 2, tag: 'building'}
  assert.deepEqual(choosePavilionSpot([host, low], host), {x: 22, z: 0})
  assert.notDeepEqual(choosePavilionSpot([host], host, [{x: 22, z: 0}]), {x: 22, z: 0})
})


test('every ground floor has a walkable lobby-room and lobby-stairs-lift route',()=>{
  assert.ok(GROUND_FLOOR.w>=7.5 && GROUND_FLOOR.d>=9.5)
  const route=groundFloorRoute()
  for(const path of [route.room,route.lift]) for(const [x,z] of path){
    assert.ok(Math.abs(z)<GROUND_FLOOR.d/2+.01 || x>GROUND_FLOOR.w/2)
    if(Math.abs(z-GROUND_FLOOR.partitionZ)<.25) assert.ok(Math.abs(x-GROUND_FLOOR.doorwayX)<.8,'partition crossed at doorway')
  }
  assert.deepEqual(route.room[0],[5.8,1.3])
  assert.ok(route.room.at(-1)[1]<GROUND_FLOOR.partitionZ)
  assert.deepEqual(route.lift.at(-1),[GROUND_FLOOR.lift.dx,GROUND_FLOOR.lift.dz])
})

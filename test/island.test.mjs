import test from 'node:test'
import {heightAt} from '../src/island/scale.js'
import assert from 'node:assert/strict'
import {encodeTile,decodeTile} from '../src/island/format.js'
import {WALKUP,PREWAR} from '../src/island/classify.js'
import {landMask} from '../src/island/land.js'
import {chosenMap} from '../src/map.js'
import {buildTile} from '../src/island/build.js'

const buffer = bytes => bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
const near = (a,b,e,message) => assert.ok(Math.abs(a-b) <= e,`${message}: ${a} vs ${b}`)
test('the land mask answers inside and out',() => {
  const land = landMask([[0,0,1000,0,1000,400,0,400],[100,100,100,200,200,200,200,100]],[0,0,1000,400])
  assert.ok(land(500,300))
  assert.ok(!land(150,150),'a lake is water')
  assert.ok(!land(-50,10) && !land(1200,10))
})

test('the map defaults to Sunset City, and the address does not change it',() => {
  assert.equal(chosenMap(''),'sunset')
  assert.equal(chosenMap('?map=manhattan'),'sunset')
  assert.equal(chosenMap('?map=atlantis'),'sunset')
})

test('a tile builds into three geometries and collision boxes on its footprints',() => {
  const ring = [10,10,40,10,40,30,10,30]
  const t = decodeTile(buffer(encodeTile(0,0,[{id:5,height:60,floors:15,year:1928,family:PREWAR,cls:'D1',rings:[ring]},
    {id:6,height:12,floors:3,year:1900,family:WALKUP,cls:'C0',rings:[[50,10,58,10,58,30,50,30]]}])))
  const r = buildTile(t,[{name:'all',from:null}])
  assert.ok(r.walls && r.decks && r.solid)
  for (const g of [r.walls,r.decks,r.solid]) assert.equal(g.index.count%3,0)
  assert.ok(r.walls.attributes.bay && r.walls.attributes.house)
  const shapes = []
  for (let k = 0; k < r.shapes.length; k += 8) shapes.push(r.shapes.subarray(k,k+8))
  // The main block's collision box spans the footprint and rises to the roof.
  const main = shapes.find(s => Math.abs(s[3]-30) < .01 && Math.abs(s[5]-20) < .01)
  assert.ok(main,'one box for the rectangular block')
  near(main[0],25,1e-3,'x')
  near(main[2],20,1e-3,'z')
  near(main[1]+main[4]/2,-19.2+heightAt(60),1e-3,'roof height')
})

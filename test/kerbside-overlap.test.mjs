import test from 'node:test'
import assert from 'node:assert/strict'
import {kerbside} from '../src/island/traffic/routes.js'

// A street wide enough for a parking lane each side, in a plan of its
// own: no circuits, so nothing passes and only the kerbs contend.
const street = points => ({points,width:16,lanes:[1,1],oneway:0,cls:0,band:0,fronts:[0,0],a:0,b:1})
const made = {list:[],units:[],loops:[]}
const park = streets => kerbside(
  {streets,junctions:[{x:0,z:0,streets:streets.map((_,i) => i).slice(0,2)}],zones:[]},
  made,{passing:() => false})

// Overlapping pairs of car outlines (half width, half length by type),
// found by 6 m squares: a van's diagonal is under 5.9 m.
const HALF = {sedan:[.94,2.3],taxi:[.94,2.3],wagon:[.94,2.3],van:[1.06,2.75]}
function pairs(cars) {
  const cells = new Map()
  cars.forEach((car,i) => {
    const k = Math.floor(car.x/6)+','+Math.floor(car.z/6)
    if (!cells.has(k)) cells.set(k,[])
    cells.get(k).push(i)
  })
  const overlap = (p,q) => {
    for (const [ax,az] of [[p.dx,p.dz],[-p.dz,p.dx],[q.dx,q.dz],[-q.dz,q.dx]]) {
      const span = c => {
        const [hw,hl] = HALF[c.type], m = c.x*ax+c.z*az
        const r = Math.abs(c.dx*ax+c.dz*az)*hl+Math.abs(-c.dz*ax+c.dx*az)*hw
        return [m-r,m+r]
      }
      const [a0,a1] = span(p), [b0,b1] = span(q)
      if (a1 <= b0 || b1 <= a0) return false
    }
    return true
  }
  let n = 0
  cars.forEach((car,i) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const j of cells.get((Math.floor(car.x/6)+a)+','+(Math.floor(car.z/6)+b)) ?? [])
        if (j > i && overlap(car,cars[j])) n++
  })
  return n
}

test('parked cars keep out of each other where kerbs meet at a sharp corner or a joint', () => {
  const along = street([-100,0,100,0])
  // A second street crossing the first at about fifteen degrees, and a
  // third bending at a joint: their kerbs cross the first's, and cars
  // spaced along each kerb alone land on one another there.
  const c = Math.cos(.26), s = Math.sin(.26)
  const crossing = street([-100*c,-100*s,100*c,100*s])
  const bent = street([-100,60,0,60,30,75])
  const cars = park([along,crossing,bent])
  assert.ok(cars.length > 80,cars.length+' cars')
  assert.equal(pairs(cars),0,'no two parked cars in one place')
})

test('a kerb laid over another fills only its gaps, and a lone kerb keeps every car', () => {
  const one = park([street([-100,0,100,0])])
  assert.equal(pairs(one),0)
  // The same street twice: the second kerb's cars mostly land on the
  // first's and are turned away, the rest fill the gaps between them.
  const twice = park([street([-100,0,100,0]),street([-100,0,100,0])])
  assert.equal(pairs(twice),0)
  assert.ok(twice.length > one.length,one.length+' -> '+twice.length)
  assert.ok(twice.length < one.length*1.5,one.length+' -> '+twice.length)
})

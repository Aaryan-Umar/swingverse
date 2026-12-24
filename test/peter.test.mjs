import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {people, person} from '../src/player/people/index.js'
import {looks} from '../src/player/people/all.js'
import {outfit} from '../src/player/wardrobe.js'
import {looks as recordLooks} from '../src/game/look.js'
import {V} from '../src/player/atelier.js'

test('Peter Parker is selectable like the others, on his own person pack', () => {
  const peter = person('peter')
  assert.ok(peter)
  assert.equal(peter.name, 'Peter Parker')
  assert.equal(peter.base, undefined, 'no base rig: his person pack is built')
  assert.equal(peter.outfit, 'classicv2')
  assert.equal(people[0].id, 'rook')
  assert.ok(recordLooks.person.includes('peter'))
  assert.deepEqual(recordLooks.person, people.map(p=>p.id),
    'the record list stays equal to the people list')
  const set = outfit(peter.outfit)
  assert.ok(set)
  assert.equal(set.jacket, 0xc1272d)
  assert.equal(set.lining, 0x1d4e6e)
  assert.ok(!set.dev, 'his own outfit is not dev-hidden')
  assert.ok(!set.unlock, 'his own outfit is open from the start')
  assert.match(peter.picture, /peter\.svg/)
})

test('Peter look is a fair-skinned face with expressive brown brows and eyes', () => {
  const look = looks.peter
  for (const key of ['face','hair','skin','shade','portrait']) assert.ok(look[key], key)
  assert.equal(look.skin, 0xf4be94)
  // Warm enough to survive the violet skin fill in layers.js without
  // turning lavender: red well clear of blue.
  assert.ok((look.skin & 255) / (look.skin >> 16) < .62, 'skin stays warm under the fill')
  assert.match(look.portrait, /vec3\(1\.3,1\.05,\.6\)/, 'painted face is de-violeted')
  assert.match(look.portrait, /look\.z/) // blink
  assert.match(look.portrait, /look\.w/) // brows knit with effort
  assert.match(look.portrait, /recognition\.z/) // and set with the jaw
  assert.match(look.portrait, /vec3\(\.42,\.24,\.1\)/) // brown iris
  assert.match(look.portrait, /freckle/)
  // No GLSL reserved words as identifiers in the shader string.
  assert.doesNotMatch(look.portrait, /\b(patch|sample|filter|input|output)\b/)
})

test('the FaceKit config builds his own head', () => {
  const config = JSON.parse(readFileSync(new URL('../scripts/people/peter.json',import.meta.url)))
  assert.equal(config.macro.gender, 1)
  assert.ok(config.macro.age < 0.5, 'young adult')
  assert.ok(config.macro.caucasian > config.macro.african)
  assert.ok(config.macro.caucasian > config.macro.asian)
  assert.equal(config.face.identity.length, 100)
  assert.ok(config.face.identity.every(w=>Number.isFinite(w) && Math.abs(w) <= 2))
  const svg = readFileSync(new URL('../art/people/peter.svg',import.meta.url),'utf8')
  assert.match(svg, /<svg/)
  assert.match(svg, /#f4be94/) // fair warm skin
  assert.match(svg, /#5a3517/) // chestnut hair
})

// A cutting table just real enough for the hair: one head vertex for the
// skull to read, and every put/panel/cord recorded (as in the Spidermiles
// test).
function fakeTable() {
  const puts = [], cords = []
  return {
    puts, cords,
    index:{head:0},
    source:{geometry:{attributes:{
      skinIndex:{count:1,getComponent:()=>0},
      skinWeight:{getComponent:()=>1}}}},
    vertex:() => V(0,1750,10),
    put(p,weights,col,group){ puts.push({p,weights,col,group}); return puts.length-1 },
    panel(cols,rows,sample){
      for (const j of [0,rows>>1,rows]) for (const i of [0,cols>>1,cols])
        sample(i/cols,j/rows,i,j)
    },
    cord(points,width,weights,col,group){ cords.push({points,col,group}) },
  }
}
const COIL = 4

test('his hair cuts a swept brown shell with strands over it', () => {
  const table = fakeTable()
  looks.peter.hair(table)
  assert.ok(table.puts.length > 0, 'the shell')
  assert.ok(table.puts.every(v=>v.group===COIL))
  assert.ok(table.cords.length > 200, 'wavy clumps, fringe locks and sides')
  assert.ok(table.cords.every(c=>c.group===COIL && c.points.length > 2))
  const browns = new Set([0x3a2110,0x5a3517,0x7a4a22,0xa06a35,0xc08a4e])
  assert.ok(table.cords.every(c=>browns.has(c.col)), 'all brown')
  assert.ok(Math.max(...table.puts.map(v=>v.p.y)) > 1700, 'over the crown')
  for (const v of [...table.puts, ...table.cords.flatMap(c=>c.points.map(p=>({p})))])
    assert.ok([v.p.x,v.p.y,v.p.z].every(Number.isFinite), 'finite geometry')
})

test('face narrows the jaw and shade paints the roots above the hairline', () => {
  const look = looks.peter
  const jaw = V(60,1520,40), n = V(0,0,1), w = []
  look.face(jaw,n,w)
  assert.ok(jaw.x < 60, 'slimmer jaw')
  const eye = V(29,1615,80)
  look.face(eye,n,w)
  assert.deepEqual(w, ['head',1], 'the eye dome is bound to the head')
  assert.equal(look.shade(V(0,1560,95)), look.skin, 'bare forehead stays skin')
  assert.notEqual(look.shade(V(0,1740,6)), look.skin, 'roots painted on the crown')
})

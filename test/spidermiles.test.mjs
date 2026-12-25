import test from 'node:test'
import assert from 'node:assert/strict'
import {people, person} from '../src/player/people/index.js'
import {looks} from '../src/player/people/all.js'
import {outfit} from '../src/player/wardrobe.js'
import {looks as recordLooks} from '../src/game/look.js'

test('Spidermiles is selectable like the others, on his own person.py body', () => {
  const miles = person('spidermiles')
  assert.ok(miles)
  assert.equal(miles.name, 'Spidermiles')
  assert.equal(miles.base, undefined, 'his own pack loads when chosen')
  assert.equal(people[0].id, 'rook')
  assert.ok(recordLooks.person.includes('spidermiles'))
  const set = outfit(miles.outfit)
  assert.ok(set)
  assert.equal(set.lining, 0xd90429)
  assert.ok(set.jacket < 0x202028)
})

test('Spidermiles look has a mask shell and expressive lenses', () => {
  const look = looks.spidermiles
  for (const key of ['face','hair','skin','portrait']) assert.ok(look[key], key)
  assert.equal(look.skin, 0x0b0b10)
  assert.match(look.portrait, /look\.z/) // blink
  assert.match(look.portrait, /motion\.w/) // narrow at speed
  assert.match(look.portrait, /vec3\(\.42,\.015,\.045\)/) // red trim
})

import {createExpansionSettings, HOODS} from '../src/expansion/settings.js'
import {dress, NONE, GONE} from '../src/player/wardrobe.js'
import {V} from '../src/player/atelier.js'

test('the hood setting persists and validates', () => {
  assert.deepEqual(HOODS, ['down','up'])
  const data = {}
  const store = {getItem:k=>data[k] ?? null, setItem:(k,v)=>{data[k]=v}}
  const first = createExpansionSettings(store)
  assert.equal(first.hood, 'down')
  assert.equal(first.hoodUp, false)
  assert.equal(first.toggleHood(), 'up')
  assert.equal(first.hoodUp, true)
  assert.equal(JSON.parse(data['swing-expansion']).hood, 'up')
  const again = createExpansionSettings(store)
  assert.equal(again.hood, 'up', 'kept in this browser')
  assert.equal(again.cycle('hood'), 'down')
  assert.equal(again.set('hood','up'), 'up')
  assert.equal(again.set('hood','sideways'), 'down', 'anything else is down')
  const garbage = {getItem:()=>'{"hood":"sideways"}', setItem:()=>{}}
  assert.equal(createExpansionSettings(garbage).hood, 'down')
})

// A cutting table just real enough for the mask and hood: one head vertex
// for the skull to read, and every put/panel/cord recorded.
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
const JACKET=9, HOOD=10, CLOTH=0

test('the raised hood shell is always cut, shown or hidden live', () => {
  const look = looks.spidermiles
  assert.equal(typeof look.hood, 'function')
  // As cut in play (page or worker): the shell is always there, so the
  // toggle is a repaint, never a re-cut or reload.
  const always = fakeTable(); look.hair(always)
  assert.ok(always.puts.some(v=>v.group===JACKET)&&
    always.puts.some(v=>v.group===HOOD),'shell cut by default')
  const down = fakeTable(); look.hair(down,false)
  assert.ok(down.puts.length > 0)
  assert.equal(down.puts.filter(v=>v.group===JACKET||v.group===HOOD).length, 0,
    'no raised hood when down')
  const up = fakeTable(); look.hair(up,true)
  const shell = up.puts.filter(v=>v.group===JACKET)
  const lining = up.puts.filter(v=>v.group===HOOD)
  assert.ok(shell.length > 0 && lining.length > 0, 'shell and lining')
  assert.ok(up.cords.some(c=>c.group===HOOD && c.points.length > 20), 'a rolled rim')
  // Over the crown, and the opening clears the lenses: nothing of the
  // shell hangs in front of the face below the brow.
  assert.ok(Math.max(...shell.map(v=>v.p.y)) > 1700, 'over the crown')
  for (const v of shell)
    if (v.p.z > 80 && Math.abs(v.p.x) < 70)
      assert.ok(v.p.y > 1660, 'brow above the lenses: '+v.p.y)
  // Painted in the first outfit's keys, so the wardrobe can recolour it.
  assert.ok(shell.every(v=>v.col===0x21213f || v.col===0x2c2c52 ||
    (v.col>>16) < 0x40), 'jacket key')
  assert.ok(lining.every(v=>v.col===0xed3523), 'lining key')
})

test('the raised hood follows the outfit: shell the jacket, rim the lining', () => {
  const unit = hex => [(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]
  const source = Float32Array.from([...unit(0x21213f),JACKET,...unit(0xed3523),HOOD])
  const target = source.slice()
  dress(target,source,Uint8Array.from([NONE,NONE]),outfit('miles'))
  // Miles: a black shell; the rim's dye sits behind the hood filter, red-led.
  assert.ok(Math.max(target[0],target[1],target[2]) < .12, 'black shell')
  assert.ok(target[4] > target[5] && target[4] > .5, 'red rim')
  // Over a suit the raised hood is removed outright, shell and rim.
  const suit = source.slice()
  dress(suit,source,Uint8Array.from([NONE,NONE]),outfit('classic'))
  assert.equal(suit[3],GONE,'no raised hood shell over a suit')
  assert.equal(suit[7],GONE,'no raised hood rim over a suit')
  assert.equal(CLOTH,0)
})

import {applyRaisedHood,hoodShown} from '../src/player/hood.js'
import {readFileSync} from 'node:fs'

test('hood toggle repaints the shell live: jacket, suit and Ghost rules', () => {
  // One raised-shell vertex, one rim vertex, one folded-hood vertex
  // (TRIM part: never the raised shell's to hide).
  const unit = hex => [(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]
  const source = Float32Array.from([
    ...unit(0x21213f),JACKET, ...unit(0xed3523),HOOD, ...unit(0xed3523),HOOD])
  const parts = Uint8Array.from([NONE,NONE,4])
  const kinds = a => [a[3],a[7],a[11]]
  const jacket = outfit('miles'), suit = outfit('classic'),
    ghost = outfit('ghost-spider')
  for (const [set,up,want] of [
    [jacket,true,[JACKET,HOOD,HOOD]],
    [jacket,false,[GONE,GONE,HOOD]],
    [suit,true,[GONE,GONE,GONE]],
    [suit,false,[GONE,GONE,GONE]],
    [ghost,true,[JACKET,HOOD,GONE]],
    [ghost,false,[JACKET,HOOD,GONE]],
  ]) {
    const target = source.slice()
    dress(target,source,parts,set)
    assert.equal(applyRaisedHood(target,source,parts,set,up),2)
    assert.deepEqual(kinds(target),want,`${set.id} hood ${up?'up':'down'}`)
    assert.equal(hoodShown(set,up),want[0]!==GONE)
  }
  // Toggling back restores the shell kinds on the same buffer: the
  // exact live path player/index.js setHood takes, no reload.
  const target = source.slice()
  dress(target,source,parts,jacket)
  applyRaisedHood(target,source,parts,jacket,false)
  assert.deepEqual(kinds(target),[GONE,GONE,HOOD])
  applyRaisedHood(target,source,parts,jacket,true)
  assert.deepEqual(kinds(target),[JACKET,HOOD,HOOD])
  // And main.js no longer reloads the page to toggle the hood.
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const toggle = main.match(/toggleHood\(\)\{[^}]*\}/)?.[0] ?? ''
  assert.match(toggle,/setHood/)
  assert.doesNotMatch(toggle,/location\.reload/)
})

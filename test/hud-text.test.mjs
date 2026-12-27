import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {text,timed,mapped,tipLabel} from '../src/game/routes/hud.js'

// A label with the few parts of an element that text() touches.
function label(words) {
  const node={kids:[],writes:0,swaps:0,
    get firstChild() { return node.kids[0]??null },
    get textContent() { return node.kids.map(k=>k.data).join('') },
    set textContent(value) {
      node.swaps++
      node.kids=value ? [{nodeType:3,data:value,get nextSibling() { return node.kids[1]??null }}] : []
    }}
  if (words) node.textContent=words, node.swaps=0
  return node
}

// The clock and the distance change every frame: their words change in the
// same text node, with nothing put into or taken out of the page.
test('a label keeps its text node as its words change', () => {
  const clock=label('0:01.20'), words=clock.firstChild
  for (const value of ['0:01.21','0:01.22','↓ 120 m']) {
    text(clock,value)
    assert.equal(clock.textContent,value)
    assert.equal(clock.firstChild,words)
  }
  assert.equal(clock.swaps,0)
})

test('a label still empties, fills, and leaves the same words alone', () => {
  const note=label('')
  text(note,'Free roam')
  assert.equal(note.textContent,'Free roam')
  assert.equal(note.swaps,1)
  text(note,'Free roam')
  assert.equal(note.swaps,1)
  text(note,'')
  assert.equal(note.textContent,'')
  assert.equal(note.firstChild,null)
  // More than one node inside: replaced whole, as before.
  const mixed=label('a')
  mixed.kids.push({nodeType:1,data:'b'})
  text(mixed,'c')
  assert.equal(mixed.textContent,'c')
  assert.equal(mixed.kids.length,1)
})

// The clock shows by the map in a run, at its finish and as a run is called
// off; out of one the map is alone, with no word for the mode.
test('the clock shows in a run, and no mode is named out of one', () => {
  for (const state of ['run','done','left']) assert.equal(timed({state}),true,state)
  for (const state of ['ready','idle']) assert.equal(timed({state}),false,state)
  const source=readFileSync(new URL('../src/game/routes/hud.js',import.meta.url),'utf8')
  assert.doesNotMatch(source,/class="mode"|Free roam<\/b>|>Ready</)
})

// The corner map stays in free roam however it was reached: after a finish
// (roaming), after Go here, and after a run is called off, which goes from
// 'left' to 'idle'. Only the results card hides it.
test('the corner map shows in every state but the results', () => {
  for (const state of ['ready','run','left','idle']) assert.equal(mapped({state}),true,state)
  assert.equal(mapped({state:'idle',roaming:true}),true)
  assert.equal(mapped({state:'done'}),false)
})

// A checkpoint hidden behind a building shows only as a faint outline
// through it (the ghost draw): the pointer names that outline, so it
// reads as the checkpoint to head for. In plain sight it needs no
// name, and a label of its own (the finish, a picked map marker) is
// kept either way.
test('the pointer names a checkpoint only while a building hides it', () => {
  assert.equal(tipLabel({},false),'Next checkpoint')
  assert.equal(tipLabel({},true),'')
  assert.equal(tipLabel({label:'Finish'},false),'Finish')
  assert.equal(tipLabel({label:'Finish'},true),'Finish')
  assert.equal(tipLabel({label:'Grand Central'},false),'Grand Central')
  // Wired to the occlusion the pointer already tests, not a guess.
  const source=readFileSync(new URL('../src/game/routes/hud.js',import.meta.url),'utf8')
  assert.match(source,/const seen=!motor \|\| motor\.cast\(camera\.position,point,\.03\)>d-\.4/)
  assert.match(source,/text\(dest,tipLabel\(target,seen\)\)/)
})

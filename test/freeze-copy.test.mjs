// The Freeze log copy outcome is an explicit state ('idle' / 'copied'
// / 'failed'), not a boolean: a refused clipboard used to be
// indistinguishable from never having tried, so the tile silently
// stayed on "Copy report" and the player had no failure to act on.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createFreezeCapture} from '../src/freeze-capture.js'
import {SETTINGS,setting} from '../src/game/input/menu.js'

class FakeObserver{observe(){}disconnect(){}}
const capture=clipboard=>createFreezeCapture({enabled:true,Observer:FakeObserver,clipboard})

test('freeze log copy starts idle and a successful copy says copied',async()=>{
  let written=''
  const cap=capture({writeText:async t=>{written=t}})
  assert.equal(cap.copyState,'idle','never tried is its own state')
  const result=await cap.copy()
  assert.equal(result.ok,true)
  assert.equal(result.state,'copied')
  assert.equal(cap.copyState,'copied')
  assert.equal(written,result.text)
  assert.match(result.text,/Swingverse freeze report/)
  cap.stop()
})

test('a rejected clipboard is an explicit failed state, not a throw or a silent idle',async()=>{
  let refuse=true
  const cap=capture({writeText:async()=>{
    if(refuse)throw new Error('Document is not focused')
  }})
  const failed=await cap.copy()
  assert.equal(failed.ok,false)
  assert.equal(failed.state,'failed')
  assert.equal(failed.reason,'rejected')
  assert.equal(cap.copyState,'failed','failure persists for the tile to show')
  assert.match(failed.text,/Swingverse freeze report/,'report still returned')
  // Retrying after the refusal clears (focus regained) flips the
  // same state to copied; it is not stuck on failed.
  refuse=false
  assert.equal((await cap.copy()).state,'copied')
  assert.equal(cap.copyState,'copied')
  cap.stop()
  // A synchronous throw from writeText is the same refusal.
  const syncThrow=capture({writeText:()=>{throw new Error('denied')}})
  assert.deepEqual(
    (({ok,state,reason})=>({ok,state,reason}))(await syncThrow.copy()),
    {ok:false,state:'failed',reason:'rejected'})
  assert.equal(syncThrow.copyState,'failed')
  syncThrow.stop()
})

test('no clipboard API at all is failed/unavailable, kept apart from a refusal',async()=>{
  for(const clipboard of [null,undefined,{}, {writeText:undefined}]){
    const cap=capture(clipboard)
    const result=await cap.copy()
    assert.equal(result.ok,false,String(clipboard))
    assert.equal(result.state,'failed')
    assert.equal(result.reason,'unavailable')
    assert.equal(cap.copyState,'failed')
    assert.match(result.text,/Swingverse freeze report/)
    cap.stop()
  }
})

test('a newer hitch makes the last copy outcome stale and returns to idle',async()=>{
  const cap=capture({writeText:async()=>{}})
  await cap.copy()
  assert.equal(cap.copyState,'copied')
  cap.frame({ms:16})
  assert.equal(cap.copyState,'copied','an ordinary frame changes nothing')
  assert.equal(cap.simulate(250),true)
  assert.equal(cap.copyState,'idle','the log grew past the copied report')
  cap.stop()
  const refused=capture({writeText:async()=>{throw new Error('denied')}})
  await refused.copy()
  assert.equal(refused.copyState,'failed')
  refused.simulate(250)
  assert.equal(refused.copyState,'idle')
  refused.stop()
})

test('the Freeze log tile names idle, copied and failed, and falls back on unknown state',()=>{
  const freeze=SETTINGS.find(s=>s.do==='copyFreezeReport')
  assert.equal(freeze.show({freezeCopy:'idle',freezeHitches:0}).value,'Copy report')
  assert.equal(freeze.show({freezeCopy:'idle',freezeHitches:3}).value,'3 · copy')
  assert.equal(freeze.show({freezeCopy:'copied',freezeHitches:3}).value,'Copied ✓')
  assert.equal(freeze.show({freezeCopy:'failed',freezeHitches:3}).value,'Copy failed · retry')
  assert.equal(freeze.show({freezeCopy:'failed',freezeHitches:0}).value,'Copy failed · retry')
  // The failure is also what a screen reader hears, not only the tile.
  assert.match(setting(freeze,{devMode:true,freezeCopy:'failed'}),
    /aria-label="Copy freeze report: Copy failed · retry"[^>]*>[\s\S]*<span>Freeze log<\/span><b>Copy failed · retry<\/b>/)
  // Legacy/unknown values (the old boolean included) render as idle,
  // never as a false copied or a blank row.
  for(const bad of [undefined,true,false,'nope','toString'])
    assert.equal(freeze.show({freezeCopy:bad,freezeHitches:0}).value,'Copy report',String(bad))
})

test('main derives the tile state from the capture, controls seed it as a choice',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const controls=readFileSync(new URL('../src/game/controls.js',import.meta.url),'utf8')
  const menu=readFileSync(new URL('../src/game/input/menu.js',import.meta.url),'utf8')
  // One source of truth: no parallel freezeCopied boolean anywhere.
  for(const [name,source] of [['main',main],['controls',controls],['menu',menu]])
    assert.doesNotMatch(source,/freezeCopied/,name)
  assert.match(main,/freezeCopy:freezeCapture\?\.copyState\?\?'idle'/,
    'Dev mode off (no capture) reads as idle')
  assert.match(main,/await freezeCapture\.copy\(\)\s+sync\(\)/,
    'copy records its outcome, then the tile re-reads it')
  // Seeded as a string, so controls sync passes it through instead
  // of coercing it to a boolean like the switches.
  assert(controls.includes("freezeCopy:'idle'"),'seeded at idle')
})

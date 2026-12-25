import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// The loading bar's last stretch, as written in main.js: the character
// slice, the staged-construction ticks, and the paint yield they wait on.
// main.js needs a page, so these read its source and check the numbers
// and guards the bar's behaviour follows from.

const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')

test('loadTick spreads its band over the ~45 ticks, not 24',()=>{
  const band=main.match(/loadShare=\(\)=>Math\.min\((\.[\d]+),(\.[\d]+)\+loadStep\*\((\.[\d]+)\/(\d+)\)\)/)
  assert(band,'loadShare keeps the capped linear form')
  const [,cap,start,width,steps]=band
  const share=step=>Math.min(Number(cap),Number(start)+step*(Number(width)/Number(steps)))
  // The old .0032 a step from .87 hit the .945 cap at step 24 of ~45,
  // and the percentage sat at 95% for the second half of construction.
  assert(share(24)<.92,`step 24 is ${share(24)}, well under the cap`)
  assert(share(44)<Number(cap),'still moving on the second-to-last tick')
  assert.equal(share(45),Number(cap),'the cap lands at the expected last tick')
  assert.equal(Math.round(share(24)*100),91)
  // No milestone between play and the prime jumps ahead of the ticks:
  // dressing and compiling report where the ticks have reached.
  assert.doesNotMatch(main,/progress\(\.932\)|progress\(\.94\)/)
  assert.match(main,/progress\(loadShare\(\)\);stage\('Dressing character…'\)/)
  assert.match(main,/progress\(loadShare\(\)\);stage\('Compiling shaders…'\)/)
})

test('the character slice moves while joining waits',()=>{
  // join() forwards the pack download share, and the wait at 87% shows
  // it (with a creep for the parts that report nothing) in 87–88%.
  assert.match(main,/person\(who\.id,onProgress\)/)
  assert.match(main,/joinShare=Math\.max\(joinShare,Math\.min\(1,n\/\.71\)\)/)
  assert.match(main,/while\(!joined\)\{/)
  assert.match(main,/progress\(\.87\+\.01\*Math\.max\(joinShare,creep\*\.99\)\)/)
  assert.match(main,/Promise\.race\(\[joining,new Promise\(resolve=>setTimeout\(resolve,150\)\)\]\)/)
})

test('later() cannot hang on a hidden tab',()=>{
  const later=main.match(/const later=\(\)=>new Promise\(resolve=>\{[\s\S]*?\n\}\)/)
  assert(later,'later is defined')
  // Hidden: no rAF is awaited at all. Visible: two frames, but a timer
  // settles the yield if frames stall.
  assert.match(later[0],/if\(document\.hidden\)return setTimeout\(resolve,0\)/)
  assert.match(later[0],/const timer=setTimeout\(finish,200\)/)
  assert.match(later[0],/requestAnimationFrame\(\(\)=>requestAnimationFrame\(finish\)\)/)
  assert.match(later[0],/clearTimeout\(timer\)/)
})

test('the dial moves by the raw share, the percentage stays whole',()=>{
  assert.match(main,/shown=Math\.max\(shown,Math\.min\(1,value\)\)/)
  assert.match(main,/dial\.style\.setProperty\('--fraction',shown\)/)
  assert.match(main,/const v=Math\.round\(shown\*100\)/)
  assert.match(main,/percent\.textContent=v\+'%'/)
})

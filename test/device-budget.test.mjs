import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as made from '../src/budget.js'
import {MB,BUILDER,CLASSES,classOf,crew,budget} from '../src/budget.js'

const PHONE = [440,956], TABLET = [820,1180], DESK = [1920,1080]

// What each device held before there was a budget, as the page worked it
// out then: the city's room from the tier, the pointer and the memory told,
// the workers from the tier and the cores, and one worker in play on an
// Apple card behind a touch screen.
const before = ({low,coarse,memory,apple,cores}) => {
  const hired = Math.max(1,Math.min(low ? 2 : 3,(cores || 2)-1))
  return {
    room:(!low ? 700 : !coarse ? 400 : memory <= 4 ? 260 : 300)*MB,
    hired,first:low ? 1 : hired,
    play:low && apple && coarse ? 1 : hired
  }
}

test('with nothing asked, every device holds what it did',() => {
  let seen = 0
  for (const low of [false,true]) for (const coarse of [false,true]) for (const apple of [false,true])
    for (const memory of [undefined,.5,2,4,8]) for (const cores of [undefined,1,2,4,6,8,16]) for (const screen of [PHONE,TABLET,DESK]) {
      // An Apple card's browser tells no memory.
      if (apple && memory !== undefined) continue
      const was = before({low,coarse,memory,apple,cores})
      const b = budget({low,coarse,memory,cores,gpu:apple ? 'apple' : 'adreno',screen}), hired = crew({low,cores})
      const who = JSON.stringify({low,coarse,apple,memory,cores,screen})
      assert.equal(b.bytes,was.room,who)
      assert.deepEqual(hired,{most:was.hired,first:was.first},who)
      assert.equal(b.workers,was.play,who)
      assert.equal(b.scale,1,who)
      assert.equal(b.asked,false)
      assert.deepEqual(b.own,{bytes:was.room,workers:Math.min(was.play,was.hired)},who)
      seen++
    }
  assert(seen > 300)
})

test('each class by name: its bytes, its builders and what tells it apart',() => {
  const of = given => { const b = budget({cores:8,...given}); return [b.kind,b.bytes/MB,b.workers] }
  assert.deepEqual(of({}),['full',700,3],'a computer')
  assert.deepEqual(of({memory:8,screen:DESK}),['full',700,3])
  assert.deepEqual(of({memory:32,screen:DESK}),['full',700,3],'more memory told is no more held')
  assert.deepEqual(of({low:true,memory:4}),['light',400,2],'a computer of 4 GB')
  assert.deepEqual(of({low:true,memory:8}),['light',400,2],'or one on Low, or back from a lost context')
  assert.deepEqual(of({low:true,coarse:true,memory:8,gpu:'adreno',screen:PHONE}),['phone',300,2])
  assert.deepEqual(of({low:true,coarse:true,gpu:'mali',screen:PHONE}),['phone',300,2],'a phone that tells no memory')
  assert.deepEqual(of({low:true,coarse:true,memory:4,gpu:'mali',screen:PHONE}),['small',260,2])
  assert.deepEqual(of({low:true,coarse:true,memory:2,gpu:'powervr',screen:TABLET}),['small',260,2])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple',screen:PHONE}),['iphone',300,1])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple',screen:TABLET}),['ipad',300,1])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple'}),['iphone',300,1],'no screen told')
  // A Mac is an Apple card too, and no phone.
  assert.deepEqual(of({gpu:'apple',screen:DESK}),['full',700,3])
  assert.deepEqual(of({low:true,gpu:'apple',screen:DESK}),['light',400,2])
  assert.deepEqual(Object.keys(CLASSES).sort(),['full','ipad','iphone','light','phone','small'])
  for (const kind of Object.keys(CLASSES)) assert(CLASSES[kind].city > 0 && CLASSES[kind].builders >= 1)
  assert.equal(classOf(),'full')
})

test('the builders a device starts are one fewer than its cores, and no more than its class keeps',() => {
  assert.deepEqual(crew({cores:8}),{most:3,first:3})
  assert.deepEqual(crew({cores:3}),{most:2,first:2})
  assert.deepEqual(crew({cores:1}),{most:1,first:1})
  assert.deepEqual(crew({low:true,cores:8}),{most:2,first:1},'the light tier loads with one')
  assert.deepEqual(crew({low:true,cores:2}),{most:1,first:1})
  assert.deepEqual(crew(),{most:1,first:1},'cores untold count as two')
  // Two cores leave a phone one builder whatever its class keeps.
  assert.equal(budget({low:true,coarse:true,memory:8,cores:2}).workers,1)
  assert.equal(BUILDER,160*MB)
})

test('?budget asks for its megabytes whatever the class says',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple',screen:PHONE}
  const half = budget({...iphone,ask:'150'})
  assert.equal(half.bytes,150*MB)
  assert.equal(half.scale,.5)
  assert.equal(half.asked,true)
  assert.equal(half.own.bytes,300*MB)
  assert.equal(budget({...iphone,ask:225}).bytes,225*MB)
  // More than its class holds: more room, and no more builders than its class keeps.
  const more = budget({...iphone,ask:'900'})
  assert.deepEqual([more.bytes,more.scale,more.workers],[900*MB,3,1])
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'900'}).workers,2)
  // Fewer bytes on a phone with two builders leave it one.
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'299'}).workers,1)
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'300'}).workers,2)
  for (const ask of [null,undefined,'','0','-5','lots'])
    assert.deepEqual(budget({...iphone,ask}),budget(iphone),'nothing asked: '+ask)
})

// What the pages before went through is never asked: a device holds what
// its class does on every visit, after a page the browser ended, a lost
// graphics context or a reload as on the first.
test('nothing a page went through makes the pages after it hold less',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple',screen:PHONE}
  for (const past of [{step:1},{step:2},{died:1},{died:2},{ended:2},{lost:true},{returned:{run:true}}])
    assert.deepEqual(budget({...iphone,...past}),budget(iphone),JSON.stringify(past))
  // The budget keeps no note in the browser of what a page went through,
  // and reads none: only the arm of the comparison a browser drew.
  assert.deepEqual(Object.keys(made).sort(),['ARMS','BUILDER','CLASSES','FRAME_BUDGET','MB','TRIAL','armKey','armOf','budget','classOf','crew'])
  const page = ['../src/budget.js','../src/main.js','../src/island/spare.js','../src/island/reach.js']
    .map(f => readFileSync(new URL(f,import.meta.url),'utf8')).join('\n')
  assert.doesNotMatch(page,/swing-budget|history\(\(\)=>localStorage|past\?\.(step|played)/)
})

test('the page reads the device\'s budget once and the city reads it from there',() => {
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.equal(main.match(/budget\(\{/g)?.length,1,'made once')
  assert.match(main,/ctx\.room=params\.has\('room'\)\?Number\(params\.get\('room'\)\)\*1048576:proof&&!means\.asked\?0:means\.bytes/)
  assert.match(main,/ctx\.builders=params\.has\('single'\)\?params\.get\('single'\)!=='0'\?1:Infinity:means\.workers/)
  const city = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(city,/low && !ctx\.keep \? regrowth\(shop,GROW_AFTER,ctx\.builders \?\? Infinity,stayed\)/)
  assert.match(city,/if \(!ctx\.keep\) stayed = !shop\.retire\(\)/)
  assert.match(main,/ctx\.keep=means\.keep\n\s*ctx\.tight=means\.tight/)
  // An arm's smaller sheets are said before the stage paints its own.
  assert.match(main,/if\(island&&means\.sheets\)sheets\.atMost\(means\.sheets\)\n\s*const ctx=makeStage\(/)
  // The governor is told to keep still, and a bare page starts at the plainest step in place of its measure.
  assert.match(main,/ctx\.still=means\.still\n\s*ctx\.frees=means\.frees/)
  // A silent page says so before the city's sounds would be asked for.
  assert.match(main,/if\(means\.silent\)sound\.silence\(\)\n\s*else if\(!proof&&!TRIAL\.includes\(means\.kind\)\)sound\.ahead\(\)/)
  assert.equal(main.match(/sound\.ahead\(\)/g).length,1)
  assert.match(main,/gfx\.pace\(ctx\.renderer,\(\)=>\{resize=true\},\(\)=>ctx\.island\?\.pending>0,\{still:ctx\.still,frees:ctx\.frees\}\)/)
  assert.match(main,/if\(!proof&&means\.bare\)gfx\.barest\(w,h\)\n\s*else if\(!proof\)\{progress\(\.99\);stage\('Checking graphics…'\);await later\(\);gfx\.measure\(/)
  assert.match(city,/const waits = ctx\.tight > 0 \? ctx\.tight : low \? WAITING\.low : WAITING\.high\n\s*const inbox = gate\(waits\)\n\s*const bases = gate\(waits\/2,inbox\)/)
  assert.match(city,/const \{most,first\} = crew\(/)
  assert.doesNotMatch(main+city,/ctx\.single/)
})

// The page's address bar is rewritten through the browser's own history
// (an invitation's link, a room left): a module bound to that name, or to
// another of the browser's the page uses, would take its place unseen.
test('the page binds none of the browser\'s own names it calls',() => {
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const bound = new Set()
  for (const [,names] of main.matchAll(/^import\s*\{([^}]*)\}\s*from/gm))
    for (const name of names.split(',')) bound.add(name.trim().split(/\s+as\s+/).pop())
  for (const [,name] of main.matchAll(/^import\s+(?:\*\s+as\s+)?(\w+)[\s,]/gm)) bound.add(name)
  assert.ok(bound.has('budget'))
  for (const name of ['history','location','navigator','document','window','localStorage','sessionStorage','performance','screen','fetch'])
    assert.ok(!bound.has(name),name)
  assert.match(main,/\nif\(invite\)history\.replaceState\(history\.state,/)
})

test('an iPhone or iPad keeps the arm of the comparison its browser drew, and other devices draw none',() => {
  const {ARMS,TRIAL,armOf,armKey} = made
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple',screen:PHONE}
  const ipad = {...iphone,screen:TABLET}
  assert.deepEqual(TRIAL,['iphone','ipad'])
  assert.equal(ARMS.length,1)
  // One arm, least, for every iPhone and iPad. With no arm a page is the
  // class's own.
  assert.deepEqual(ARMS[0],{city:100,tight:12,sheets:.5})
  assert.deepEqual([budget(iphone).arm,budget(iphone).keep,budget(iphone).tight],[null,false,null])
  for (const device of [iphone,ipad]) {
    const own = budget(device)
    const b = budget({...device,arm:0})
    assert.deepEqual([b.arm,b.bytes,b.keep,b.tight,b.sheets,b.still,b.bare,b.frees,b.silent,b.asked,b.workers,b.kind],
      [0,100*made.MB,false,12*made.MB,.5,false,false,null,false,false,1,own.kind])
    // An arm that is not on the table is none.
    assert.equal(budget({...device,arm:1}).arm,null)
    assert.deepEqual([own.keep,own.tight,own.sheets,own.still,own.bare,own.frees,own.silent],[false,null,null,false,false,null,false])
  }
  // ?budget chooses the bytes over the arm; a class not compared draws none.
  assert.equal(budget({...iphone,ask:'150',arm:0}).bytes,150*made.MB)
  let asked = 0
  const draw = () => { asked++; return 0 }
  for (const other of [{low:true,coarse:true,memory:8,cores:8},{low:true,coarse:true,memory:4},{low:true},{}]) {
    const b = budget({...other,arm:draw})
    assert.deepEqual([b.arm,b.keep,b.tight],[null,false,null])
    assert.deepEqual(b,budget(other))
  }
  assert.equal(asked,0)
  assert.equal(budget({...iphone,arm:draw}).arm,0)
  assert.equal(asked,1)
  for (const bad of [1,5,-1,1.5,'0',NaN,null]) assert.equal(budget({...iphone,arm:bad}).arm,null,String(bad))
  // ?arm asks for it on any phone or tablet, and on nothing else.
  assert.equal(budget({low:true,coarse:true,memory:8,pick:'0'}).bytes,100*made.MB)
  assert.equal(budget({low:true,coarse:true,memory:8,pick:'0'}).tight,12*made.MB)
  assert.equal(budget({low:true,coarse:true,memory:8,pick:'0'}).sheets,.5)
  assert.equal(budget({low:true,coarse:true,memory:8,pick:'1'}).arm,null)
  assert.equal(budget({pick:'0'}).arm,null)
  assert.equal(budget({low:true,pick:'0'}).arm,null)
  assert.equal(budget({...iphone,pick:'9',arm:0}).arm,0)
  // Drawn once in a browser and kept; a number kept from a longer table is
  // drawn again, and the one arm is all there is to draw.
  const kept = new Map(), store = {getItem:k => kept.get(k) ?? null,setItem:(k,v) => kept.set(k,v)}
  kept.set(armKey,'3')
  assert.equal(armOf(store,.7),0)
  assert.equal(kept.get(armKey),'0')
  assert.equal(armOf(store,.1),0)
  assert.deepEqual([0,.5,.999].map(c => armOf(null,c)),[0,0,0])
  assert.equal(armOf({getItem() { throw new Error('refused') },setItem() { throw new Error('refused') }},.5),0)
})

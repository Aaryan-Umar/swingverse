import test from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {outfits,outfit,dusk,slots,tailoring,dress,restain,garment,spiderCoverage,webCoverage,COAT,SHOE,CUFF,NONE,TRIM,UNDER,SUIT,SUITMETAL,SUITGLOSS,SUITLEG,SUITLEGWEB,EMBLEMDARK,EMBLEMRED,EMBLEMGOLD,EMBLEMWHITE,EMBLEMBOLD,MASK,MASKRED,MASKGOLD,MASKWHITE,GONE,GLOVE,BAKEDTORSO,BAKEDARM,BAKEDLEG,BAKEDGLOVE,BAKEDBOOT,BAKEDMASK} from '../src/player/wardrobe.js'
import {closet,closetKey,earned,parse,goldTime,asks,v2Successor} from '../src/game/closet.js'

import {webs,web,white,plain,swatch} from '../src/game/fiber/webs.js'
import {people,person,rook} from '../src/player/people/index.js'
import {looks,lookOf} from '../src/game/look.js'

// The panel imports its own style sheet, which Node does not read.
register('data:text/javascript,export async function load(u,c,n){return u.endsWith(".css")?{format:"module",source:"",shortCircuit:true}:n(u,c)}')
const {markup,webMarkup,personMarkup,step,COLUMNS,TABS,tabStep,coloursOf,torso,kindOf,orderedOutfits,hoodState,previewHologram,characterGate}=await import('../src/game/input/outfits.js')

const INK=1,METAL=2,JACKET=9,HOOD=10,FACE=6
const unit=hex=>[(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]

test('every outfit defines every garment, under a unique id and a name',()=>{
  assert.ok(outfits.length>=13,'the jackets, Miles and six suits')
  assert.equal(new Set(outfits.map(o=>o.id)).size,outfits.length)
  for(const o of outfits){
    assert.match(o.name,/^([A-Z][a-z]+|FFH)( [A-Z][a-z]*)?( [A-Z][a-z]+)*( V[23])?$|^Ghost-Spider$/)
    for(const slot of slots)assert.ok(Number.isInteger(o[slot])&&o[slot]>=0&&o[slot]<=0xffffff,o.id+' '+slot)
    assert.ok(o.unlock===undefined||o.unlock in asks)
    assert.equal(outfit(o.id),o)
  }
  // Race locks (finish/gold) and progression level locks; the rest are free.
  assert.deepEqual(outfits.filter(o=>o.unlock).map(o=>o.unlock).sort(),['finish','gold','lvl4','lvl9'])
  assert.equal(outfit('nothing'),undefined)
})

test('the default outfit is the figure as first cut',()=>{
  assert.equal(outfits[0],dusk)
  assert.equal(dusk.unlock,undefined)
  assert.deepEqual({jacket:dusk.jacket,lining:dusk.lining,trousers:dusk.trousers,shoes:dusk.shoes},
    {jacket:0x21213f,lining:0xed3523,trousers:0x333359,shoes:0xf44828})
  // It changes no colour, and dressing in it restores the colours exactly.
  const paint=tailoring(dusk)
  for(const c of [0x21213f,0xed3523,0x777498,0xffe6ba])for(const part of [COAT,SHOE,CUFF])assert.equal(paint(part,JACKET,unit(c)),null)
  const source=Float32Array.from([...unit(0x21213f),JACKET,...unit(0xed3523),HOOD,...unit(0xb95841),FACE,...unit(0x0c0b1a),INK])
  const parts=Uint8Array.from([COAT,COAT,NONE,COAT])
  const target=source.slice()
  dress(target,source,parts,outfit('tide'))
  assert.notDeepEqual(target,source)
  dress(target,source,parts,dusk)
  assert.deepEqual(target,source)
  const pixels=Uint8ClampedArray.from([51,51,89,255,12,200,180,255])
  assert.deepEqual(restain(pixels.slice(),dusk),pixels)
})

test('an outfit moves the garments and leaves skin, ink, metal and the small details alone',()=>{
  // Shell and its stitching, the lining and its warm trims, the leather, the cuffs.
  assert.equal(garment(COAT,JACKET,unit(0x21213f)),'jacket')
  assert.equal(garment(COAT,JACKET,unit(0x777498)),'jacket')
  assert.equal(garment(COAT,HOOD,unit(0x2c102b)),'lining')
  assert.equal(garment(COAT,JACKET,unit(0xf34826)),'lining')
  assert.equal(garment(SHOE,0,unit(0xf44828)),'shoes')
  assert.equal(garment(CUFF,0,unit(0x55527a)),'trousers')
  // Turquoise and cream details, ink lines, metal, the cream sole, skin.
  for(const [part,kind,c] of [[COAT,JACKET,0x3cded3],[COAT,JACKET,0xffe6ba],[COAT,INK,0x0c0b1a],[COAT,METAL,0xbfc0c9],
    [SHOE,0,0xffdfb6],[SHOE,0,0x291933],[NONE,FACE,0xb95841]])assert.equal(garment(part,kind,unit(c)),null,c.toString(16))
  for(const o of outfits.slice(1)){
    const paint=tailoring(o)
    const shell=paint(COAT,JACKET,unit(0x21213f))
    // The key colour lands on the outfit's own, within rounding: a suit's
    // sleeves are its arms colour, its boots toned from the shoe leather.
    unit(o.suit?o.suit.arms:o.jacket).forEach((v,i)=>assert.ok(Math.abs(shell[i]-v)<.01,o.id+' jacket'))
    if(!o.suit)unit(o.shoes).forEach((v,i)=>assert.ok(Math.abs(paint(SHOE,0,unit(0xf44828))[i]-v)<.01,o.id+' shoes'))
    else assert.ok(paint(SHOE,0,unit(0xf44828)).every(v=>Number.isFinite(v)&&v>=0),o.id+' boots')
    for(const c of [0x9f1a26,0x777498,0x2c102b,0xff8452])
      for(const kind of [JACKET,HOOD])for(const v of paint(COAT,kind,unit(c))??[0])assert.ok(Number.isFinite(v)&&v>=0,o.id)
    // Ink lines stay ink on a jacket; on a suit the jacket's ink seams
    // are gone with the jacket, and the leg cuff's take the web colour.
    if(o.suit)unit(o.suit.web??0x23232c).forEach((v,i)=>
      assert.ok(Math.abs(paint(CUFF,INK,unit(0x0c0b1a))[i]-v)<.01,o.id+' seams'))
    else assert.equal(paint(COAT,INK,unit(0x0c0b1a)),null)
  }
})

test('a finish opens one set, and a finish under 1:30.00 the gold one',()=>{
  assert.equal(goldTime,9000)
  assert.deepEqual([...earned(null)],[])
  assert.deepEqual([...earned(undefined)],[])
  assert.deepEqual([...earned(NaN)],[])
  assert.deepEqual([...earned(0)],[])
  assert.deepEqual([...earned(12345)],['finish'])
  assert.deepEqual([...earned(9000)],['finish'])
  assert.deepEqual([...earned(8999)].sort(),['finish','gold'])
  assert.equal(asks.finish,'Finish the race')
  assert.equal(asks.gold,'Finish under 1:30')
})

// A stand-in for localStorage.
function storage(initial={}){
  const data={...initial}
  return {data,get:k=>k in data?data[k]:null,set:(k,v)=>{data[k]=String(v)}}
}
const goldSet=outfits.find(o=>o.unlock==='gold'),finishSet=outfits.find(o=>o.unlock==='finish')
// What a new player wears: Spidermiles, the default person, in his own outfit.
const miles=person('spidermiles')
const start=outfit(miles.outfit)
const free=outfits.find(o=>!o.unlock&&o!==start)

test('without a finish, the locked sets stay locked and say what they ask',()=>{
  const store=storage()
  const c=closet({store})
  assert.equal(c.worn,start)
  // Race locks plus the two progression-level locks (progression.test.mjs).
  assert.deepEqual(c.list.filter(o=>!o.open).map(o=>o.ask).sort(),
    ['Finish the race','Finish under 1:30',
     'Reach level 4 — stop crimes, find backpacks, take photos',
     'Reach level 9 — keep the city safe'].sort())
  assert.deepEqual(c.choose(goldSet.id),{set:start,locked:'Finish under 1:30'})
  assert.deepEqual(c.choose(finishSet.id),{set:start,locked:'Finish the race'})
  assert.equal(c.worn,start)
  // A player who neither chooses nor earns leaves nothing behind.
  assert.deepEqual(store.data,{})
  assert.deepEqual(c.choose(free.id),{set:free})
  assert.equal(JSON.parse(store.data[closetKey]).outfit,free.id)
  assert.deepEqual(c.choose('nothing'),{set:free})
})

test('one finish opens its set at once, once; a sub-1:30 best the gold one',()=>{
  const store=storage()
  const c=closet({store})
  assert.deepEqual(c.finish(9000),[finishSet])
  assert.deepEqual(c.finish(9500),[])
  assert.deepEqual(c.choose(finishSet.id),{set:finishSet})
  assert.equal(c.choose(goldSet.id).locked,'Finish under 1:30')
  assert.deepEqual(c.finish(8999),[goldSet])
  assert.deepEqual(c.finish(8000),[])
  assert.deepEqual(c.choose(goldSet.id),{set:goldSet})
  assert.deepEqual(JSON.parse(store.data[closetKey]),{outfit:goldSet.id,won:['finish','gold'],seen:['finish','gold']})
  // Both at once on a first finish that fast.
  assert.deepEqual(closet({store:storage()}).finish(8999),[finishSet,goldSet])
})

test('a best this browser already has opens the sets on load',()=>{
  assert.deepEqual([...closet({store:storage(),best:()=>12000}).won],['finish'])
  assert.deepEqual([...closet({store:storage(),best:()=>8999}).won].sort(),['finish','gold'])
  assert.deepEqual([...closet({store:storage(),best:()=>9000}).won],['finish'])
  assert.deepEqual([...closet({store:storage(),best:()=>null}).won],[])
  // The gold set chosen with a stored sub-1:30 best is worn on load.
  const c=closet({store:storage({[closetKey]:JSON.stringify({outfit:goldSet.id})}),best:()=>8999})
  assert.equal(c.worn,goldSet)
  // And unlocks once earned are kept, even when the best is gone (a new course).
  const store=storage()
  closet({store,best:()=>8999})
  assert.deepEqual(JSON.parse(store.data[closetKey]).won.sort(),['finish','gold'])
  assert.equal(closet({store}).choose(goldSet.id).set,goldSet)
})

test('storage: a round trip, garbage, blocked, and a stored set that is locked or gone',()=>{
  const store=storage()
  closet({store}).choose(free.id)
  assert.equal(closet({store}).worn,free)
  for(const text of ['{','null','42','"tide"','[]','{"outfit":7,"won":"gold"}','{"outfit":"nothing","won":["gold","x","gold"]}'])
    assert.ok(closet({store:storage({[closetKey]:text})}).worn,text)
  assert.deepEqual(parse('{"outfit":"nothing","won":["gold","x","gold"]}'),{outfit:null,rope:null,won:['gold'],seen:[],person:null})
  assert.deepEqual(parse('{'),{outfit:null,rope:null,won:[],seen:[],person:null})
  assert.deepEqual(parse('{"rope":"gold"}'),{outfit:null,rope:'gold',won:[],seen:[],person:null})
  assert.deepEqual(parse('{"rope":"plaid"}'),{outfit:null,rope:null,won:[],seen:[],person:null})
  // A rope color from before, kept as `web`: any but silver, the white rope then, was picked.
  assert.deepEqual(parse('{"web":"gold"}'),{outfit:null,rope:'gold',won:[],seen:[],person:null})
  assert.deepEqual(parse('{"web":"silver"}'),{outfit:null,rope:null,won:[],seen:[],person:null})
  assert.deepEqual(parse('{"web":"gold","rope":"white"}'),{outfit:null,rope:'white',won:[],seen:[],person:null})
  assert.equal(closet({store:storage({[closetKey]:'{"outfit":"nothing"}'})}).worn,start)
  // A locked set stored without its unlock falls back to the default.
  assert.equal(closet({store:storage({[closetKey]:JSON.stringify({outfit:goldSet.id})})}).worn,start)
  assert.equal(closet({store:storage({[closetKey]:JSON.stringify({outfit:goldSet.id})}),best:()=>9000}).worn,start)
  // Storage that throws, as in some private windows: the defaults, and choosing still works for the page.
  const blocked={get(){throw new Error('blocked')},set(){throw new Error('blocked')}}
  const c=closet({store:blocked,best:()=>{throw new Error('blocked')}})
  assert.equal(c.worn,start)
  assert.deepEqual(c.choose(free.id),{set:free})
  assert.deepEqual(c.finish(8000),[finishSet,goldSet])
})

test('the Outfit swatches: suits then jackets in one grid, each labelled, locks showing their requirement, the worn set pressed',()=>{
  const c=closet({store:storage(),devMode:()=>true})
  const html=markup(c.list,c.worn.id)
  const buttons=html.match(/<button[^>]*>/g)
  assert.equal(buttons.length,outfits.length)
  // One grid, grouped: every suit first, then every jacket.
  const ordered=orderedOutfits(c.list).map(o=>o.set)
  assert.deepEqual(ordered,[...outfits.filter(o=>o.suit),...outfits.filter(o=>!o.suit)])
  assert.deepEqual([...html.matchAll(/<h4 class="cz-group">([^<]+)<\/h4>/g)].map(m=>m[1]),['Suits','Jackets'])
  assert.ok(html.indexOf('>Suits<')<html.indexOf('data-outfit="'+ordered[0].id+'"'))
  assert.ok(html.indexOf('>Jackets<')>html.lastIndexOf('data-kind="suit"'))
  ordered.forEach((o,i)=>{
    assert.match(buttons[i],new RegExp(`data-outfit="${o.id}"`))
    assert.match(buttons[i],new RegExp(`data-kind="${o.suit?'suit':'jacket'}"`))
    assert.match(buttons[i],/type="button"/)
    assert.match(buttons[i],new RegExp(`aria-pressed="${o===start}"`))
    if(o.unlock){
      assert.match(buttons[i],/aria-disabled="true"/)
      assert.match(buttons[i],new RegExp(`aria-label="${o.name}, ${kindOf(o)}, locked: ${asks[o.unlock]}"`))
    }else{
      assert.doesNotMatch(buttons[i],/aria-disabled/)
      assert.match(buttons[i],new RegExp(`aria-label="${o.name}, ${kindOf(o)}"`))
    }
    assert.match(buttons[i],/--main:#[\da-f]{6};--accent:#[\da-f]{6}/)
  })
  // The name and kind under every swatch, and the requirement in words under a locked one.
  assert.deepEqual([...html.matchAll(/<b>([^<]+)<\/b>/g)].map(m=>m[1]),ordered.map(o=>o.name))
  assert.deepEqual([...html.matchAll(/<span class="kind">([^<]+)<\/span>/g)].map(m=>m[1]),ordered.map(o=>kindOf(o)))
  assert.deepEqual([...html.matchAll(/<small>([^<]+)<\/small>/g)].map(m=>m[1]),
    ['Finish the race','Finish under 1:30',
     'Reach level 4 — stop crimes, find backpacks, take photos',
     'Reach level 9 — keep the city safe'])
  assert.equal((html.match(/class="lock"/g)||[]).length,4)
  // Race-earned, the race locks go; the progression locks stay until
  // the levels are earned (progression.test.mjs).
  c.finish(8000)
  assert.equal((markup(c.list,c.worn.id).match(/class="lock"/g)||[]).length,2)
  // Arrows: along the swatches and round the ends, a row up or down, up off the top to Back.
  assert.equal(COLUMNS,4)
  assert.equal(step(6,0,-1),5)
  assert.equal(step(6,5,1),0)
  assert.equal(step(9,1,COLUMNS),5)
  assert.equal(step(9,5,-COLUMNS),1)
  assert.equal(step(6,1,-COLUMNS),-1)
})

test('a newly unlocked set is marked new in the customizer until worn',()=>{
  const store=storage()
  let earned=new Set()
  const c=closet({store,extraUnlocks:()=>earned})
  const entry=()=>c.list.find(o=>o.set.id==='night-patrol')
  // Locked is not new, and free sets never are.
  assert.equal(entry().fresh,false)
  assert.ok(c.list.filter(o=>!o.set.unlock).every(o=>!o.fresh))
  assert.doesNotMatch(markup(c.list,c.worn.id),/class="new"/)
  // Reaching level 4 opens it fresh: badge on the card, named so.
  earned=new Set(['lvl4'])
  assert.equal(entry().open,true)
  assert.equal(entry().fresh,true)
  const html=markup(c.list,c.worn.id)
  assert.equal((html.match(/class="new"/g)||[]).length,1)
  assert.match(html,/aria-label="Night Patrol, Jacket, newly unlocked"/)
  assert.match(html,/data-outfit="night-patrol"[^]*?<span class="new" aria-hidden="true">NEW<\/span>/)
  // Still new on a later visit (the toast is long gone); wearing it
  // clears the marker for good, across reloads.
  assert.equal(closet({store,extraUnlocks:()=>earned}).list
    .find(o=>o.set.id==='night-patrol').fresh,true)
  c.choose('night-patrol')
  assert.equal(entry().fresh,false)
  assert.doesNotMatch(markup(c.list,c.worn.id),/class="new"/)
  assert.equal(closet({store,extraUnlocks:()=>earned}).list
    .find(o=>o.set.id==='night-patrol').fresh,false)
  assert.deepEqual(JSON.parse(store.data[closetKey]).seen,['lvl4'])
  // A race unlock is fresh the same way; a record from before `seen`
  // wearing its unlockable set is not nagged as new.
  const race=closet({store:storage()})
  race.finish(8999)
  assert.deepEqual(race.list.filter(o=>o.fresh).map(o=>o.set.id).sort(),
    [finishSet.id,goldSet.id].sort())
  const old=closet({store:storage({[closetKey]:JSON.stringify(
    {outfit:goldSet.id,won:['finish','gold']})})})
  assert.equal(old.worn,goldSet)
  assert.equal(old.list.find(o=>o.set.id===goldSet.id).fresh,false)
  // Garbage in `seen` is dropped like garbage in `won`.
  assert.deepEqual(parse('{"seen":["lvl4","x","lvl4"]}').seen,['lvl4'])
})

test('rope colors: white first, blue by default, each named, kept with the outfit',()=>{
  assert.equal(webs[0],white)
  assert.equal(plain,web('blue'))
  assert.equal(white.name,'White')
  assert.equal(white.id,'white')
  assert.deepEqual(white.tint,[1,1,1])
  assert.ok(web('blue'))
  assert.ok(webs.length>=4&&webs.length<=6)
  assert.equal(new Set(webs.map(r=>r.id)).size,webs.length)
  for(const r of webs){
    assert.match(r.name,/^[A-Z][a-z]+$/)
    assert.equal(web(r.id),r)
    // Bright enough to read in a dark street: no channel is dimmed below
    // half, and at least one is at full strength or above.
    assert.ok(Math.min(...r.tint)>=.4&&Math.max(...r.tint)>=1,r.id)
    // And within a tenth of white's brightness, weighted as the eye sees it.
    const tone=r=>[.2126,.7152,.0722].reduce((s,w,i)=>s+w*[.74,.86,.98][i]*r.tint[i],0)
    assert.ok(tone(r)>=.9*tone(white),r.id)
    assert.match(swatch(r),/^#[\da-f]{6}$/)
  }
  // No player-facing word for the line but rope.
  for(const r of webs)assert.doesNotMatch(r.name,/web|rope/i)
  const store=storage()
  const c=closet({store})
  assert.equal(c.web,plain)
  assert.deepEqual(store.data,{})
  assert.equal(c.dye('gold'),web('gold'))
  assert.equal(c.dye('plaid'),web('gold'))
  assert.equal(JSON.parse(store.data[closetKey]).rope,'gold')
  assert.equal(closet({store}).web,web('gold'))
  assert.equal(closet({store:storage({[closetKey]:'{"rope":"plaid"}'})}).web,plain)
  // White picked is kept, as a pick.
  c.dye('white')
  assert.equal(closet({store}).web,white)
  assert.equal(JSON.parse(store.data[closetKey]).rope,'white')
  const again=storage(),d=closet({store:again})
  d.dye('white')
  assert.equal(JSON.parse(again.data[closetKey]).rope,'white')
  // Nobody loses a pick from before: a stored color other than white stays,
  // and the white every record carried then was no pick, so the default.
  assert.equal(closet({store:storage({[closetKey]:'{"web":"violet","won":["finish"]}'})}).web,web('violet'))
  const old=storage({[closetKey]:'{"web":"silver","won":["finish"]}'}),e=closet({store:old})
  assert.equal(e.web,plain)
  e.finish(8000)
  assert.deepEqual(JSON.parse(old.data[closetKey]),{won:['finish','gold']})
  const html=webMarkup(webs.map(r=>({id:r.id,name:r.name,swatch:swatch(r)})),'gold')
  assert.equal((html.match(/data-web=/g)||[]).length,webs.length)
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1)
  assert.match(html,/data-web="gold" aria-pressed="true"/)
})

test('people: Rook first, Spidermiles by default, each named and kept, default never written',()=>{
  assert.equal(people[0],rook)
  assert.equal(rook.id,'rook')
  assert.ok(!rook.look,'Rook comes with the scene, not a pack of their own')
  assert.equal(new Set(people.map(p=>p.id)).size,people.length)
  for(const p of people){
    assert.match(p.id,/^[a-z]+$/)
    assert.match(p.name,/^[A-Z][a-z]+( [A-Z][a-z]+)?$/)
    assert.equal(person(p.id),p)
    if(p!==rook)assert.equal(typeof p.look,'function')
  }
  const store=storage()
  const c=closet({store})
  assert.equal(c.person,miles)
  assert.equal(miles.name,'Spidermiles')
  assert.equal(c.cast('spidermiles'),miles)
  assert.deepEqual(store.data,{})
  const other=people[1]
  assert.equal(c.cast(other.id),other)
  assert.equal(c.cast('nobody'),other)
  assert.equal(JSON.parse(store.data[closetKey]).person,other.id)
  assert.equal(closet({store}).person,other)
  c.cast('rook')
  assert.equal(JSON.parse(store.data[closetKey]).person,'rook','an explicit Rook pick sticks')
  assert.equal(closet({store}).person,rook)
  c.cast('spidermiles')
  assert.equal(JSON.parse(store.data[closetKey]).person,undefined)
  assert.equal(closet({store:storage({[closetKey]:'{"person":"nobody"}'})}).person,miles)
  assert.deepEqual(parse('{"person":"'+other.id+'"}'),{outfit:null,rope:null,won:[],seen:[],person:other.id})
  const html=personMarkup(people,other.id)
  assert.equal((html.match(/data-person=/g)||[]).length,people.length)
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1)
  assert.match(html,new RegExp('data-person="'+other.id+'" aria-pressed="true"'))
  // Each with their own portrait, a small picture in this repository, loaded with the panel.
  for(const p of people){
    assert.match(html,new RegExp('data-person="'+p.id+'"[^>]*><i class="portrait"><img src="'+p.picture.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'" alt="" width="112" height="112" loading="lazy"'))
    const file=fileURLToPath(p.picture)
    assert.match(file,new RegExp('/art/people/'+p.id+'\\.(webp|svg)$'))
    const bytes=readFileSync(file)
    if(file.endsWith('.webp')) assert.equal(bytes.toString('latin1',8,12),'WEBP')
    else assert.match(bytes.toString('utf8'),/<svg[\s>]/)
    assert.ok(bytes.length<=15000,p.id+' portrait is '+bytes.length+' bytes')
  }
})

test('people: each wears their own outfit until the player picks one, then the pick stays on whoever plays',()=>{
  for(const p of people){
    assert.ok(outfit(p.outfit)&&!outfit(p.outfit).unlock,p.id+' wears an open outfit of their own')
  }
  assert.equal(miles.outfit,'miles','a new player starts as Spidermiles in Miles')
  const store=storage()
  const c=closet({store})
  assert.equal(c.worn,start)
  const other=people.find(p=>p.outfit!==rook.outfit)
  c.cast(other.id)
  assert.equal(c.worn,outfit(other.outfit))
  assert.equal(JSON.parse(store.data[closetKey]).outfit,undefined,'nothing picked, nothing written')
  assert.equal(closet({store}).worn,outfit(other.outfit))
  c.cast('rook')
  assert.equal(c.worn,outfit(rook.outfit))
  c.cast('spidermiles')
  assert.equal(c.worn,start)
  // Picking the outfit a person already wears still counts as a pick.
  c.choose(start.id)
  assert.equal(JSON.parse(store.data[closetKey]).outfit,start.id)
  c.cast(other.id)
  assert.equal(c.worn,start)
  assert.equal(closet({store}).worn,start)
  // A record from before people, with an outfit in it, keeps that outfit for everyone.
  const old=closet({store:storage({[closetKey]:JSON.stringify({outfit:free.id})})})
  for(const p of people)assert.equal((old.cast(p.id),old.worn),free)
})

test('character gate: only the latest preview, equip or restore may swap the figure',()=>{
  // Hover Kai (still loading), then Tam: Kai's late arrival is stale.
  let gate=characterGate()
  const kai=gate.begin('preview'),tam=gate.begin('preview')
  assert.equal(gate.current(kai),false)
  assert.equal(gate.current(tam),true)
  // Hover Kai, then browse outfits or close: the preview never lands.
  gate=characterGate()
  const hovered=gate.begin('preview')
  gate.cancel()
  assert.equal(gate.current(hovered),false)
  gate=characterGate()
  const closed=gate.begin('preview'),restore=gate.begin('restore')
  assert.equal(gate.current(closed),false)
  assert.equal(gate.current(restore),true)
  // Equip Kai, then close or browse outfits: the choice still lands.
  for(const after of ['restore','cancel']){
    gate=characterGate()
    const cast=gate.begin('cast')
    if(after==='restore')gate.begin('restore');else gate.cancel()
    assert.equal(gate.current(cast),true,'equip lands after '+after)
  }
  // Equip Kai, then preview Tam: Tam owns the figure; closing restores
  // to the equipped Kai, whose equip may then land, but a newer equip
  // supersedes an older one however it ends.
  gate=characterGate()
  const castKai=gate.begin('cast'),previewTam=gate.begin('preview')
  assert.equal(gate.current(castKai),false)
  assert.equal(gate.current(previewTam),true)
  gate.begin('restore')
  assert.equal(gate.current(castKai),true)
  assert.equal(gate.current(previewTam),false)
  gate=characterGate()
  const first=gate.begin('cast'),second=gate.begin('cast')
  gate.begin('restore')
  assert.equal(gate.current(first),false,'older equip never lands over a newer one')
  assert.equal(gate.current(second),true)
  // A restore superseded by reopening and previewing is stale.
  gate=characterGate()
  const staleRestore=gate.begin('restore')
  gate.begin('preview')
  assert.equal(gate.current(staleRestore),false)
  // The wiring: main gates all three swaps and rolls a failed equip
  // back only over itself, to the previously equipped person; the
  // panel cancels a loading preview when browsing moves off characters.
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/personGate\.begin\('preview'\)[\s\S]*?personGate\.current\(mine\)/)
  assert.match(main,/personGate\.begin\('restore'\)[\s\S]*?personGate\.current\(mine\)/)
  assert.match(main,/personGate\.begin\('cast'\)[\s\S]*?personGate\.current\(mine\)/)
  assert.match(main,/wardrobe\.person===who\?wardrobe\.cast\(before\.id\)/)
  assert.doesNotMatch(main,/wardrobe\.cast\(game\.playing\)/)
  const panel=readFileSync(new URL('../src/game/input/outfits.js',import.meta.url),'utf8')
  assert.ok((panel.match(/cancelPreviewPerson/g)||[]).length>=4,
    'outfit, web and extra browsing all cancel a loading character preview')
})

test('the look a record carries names the people, outfits and ropes the game has',()=>{
  assert.deepEqual(looks.person,people.map(p=>p.id))
  assert.deepEqual(looks.outfit,outfits.map(o=>o.id))
  assert.deepEqual(looks.rope,webs.map(r=>r.id))
  assert.deepEqual(lookOf({person:people[2],worn:outfits[0],web:webs[1]}),
    {person:people[2].id,outfit:outfits[0].id,rope:webs[1].id})
})

const PRINT=11,DENIM=8,HAND=7
const suits=outfits.filter(o=>['homecoming','upgraded','across','iron','classic','symbiote'].includes(o.id))
const variants=outfits.filter(o=>o.id.startsWith('ffh')&&o.id!=='ffhv2'&&o.id!=='ffhv3')
// Dress synthetic vertices: [part,kind,colour,posMm] in, colours and kinds out.
function dressed(set,verts,withPos=true){
  const source=Float32Array.from(verts.flatMap(([,kind,hex])=>[...unit(hex),kind]))
  const parts=Uint8Array.from(verts.map(v=>v[0]))
  const positions=withPos?Float32Array.from(verts.flatMap(v=>v[3].map(n=>n/1000))):null
  const target=source.slice()
  dress(target,source,parts,set,positions)
  return verts.map((_,i)=>({rgb:[target[4*i],target[4*i+1],target[4*i+2]],kind:target[4*i+3]}))
}
const near=(rgb,hex,what)=>unit(hex).forEach((v,i)=>
  assert.ok(Math.abs(rgb[i]-v)<.03,what+' channel '+i+': '+rgb+' vs '+hex.toString(16)))

test('the six original suits are dev-only, distinct, and fully specified',()=>{
  assert.deepEqual(suits.map(o=>o.id),
    ['homecoming','upgraded','across','iron','classic','symbiote'])
  const c=closet({store:storage(),devMode:()=>true})
  for(const o of suits){
    assert.equal(o.unlock,undefined,o.id+' is open')
    assert.equal(o.dev,true,o.id+' hidden unless Dev Mode (V2 is the visible set)')
    assert.deepEqual(c.choose(o.id),{set:o},o.id+' can be worn in Dev Mode')
    for(const field of ['arms','side','emblem','back','gloves','hood','mask'])
      assert.ok(Number.isInteger(o.suit[field]),o.id+' '+field)
    assert.ok(['dark','red','gold','white'].includes(o.suit.trim),o.id+' trim')
    assert.ok(o.suit.web===null||Number.isInteger(o.suit.web),o.id+' web')
    assert.ok(o.suit.stripe===null||Number.isInteger(o.suit.stripe),o.id+' stripe')
  }
  // No two sets share a trousers colour: the leg cloth repaints on change.
  assert.equal(new Set(outfits.map(o=>o.trousers)).size,outfits.length)
  // Distinct colour stories, not one suit recoloured.
  const story=o=>[o.jacket,o.suit.side,o.suit.web,o.suit.emblem,o.suit.back].join()
  assert.equal(new Set(suits.map(story)).size,suits.length)
  const byId=id=>outfit(id)
  assert.equal(byId('homecoming').suit.side,byId('homecoming').trousers,'blue sides and legs')
  assert.equal(byId('upgraded').suit.arms,byId('upgraded').suit.side,'black arms and sides')
  assert.ok(byId('across').suit.legWeb&&byId('across').suit.web!==null,'red webbing to the legs')
  assert.ok(byId('iron').suit.metallic,'iron is metallic')
  assert.equal(byId('classic').suit.back,byId('classic').jacket,'a red spider on the back')
  assert.equal(byId('symbiote').suit.web,null,'no webbing on the symbiote')
  assert.ok(byId('symbiote').suit.scale>1,'one large white spider')
})

test('a spider and webbing, as coverage',()=>{
  assert.equal(spiderCoverage(0,0),1)
  assert.ok(spiderCoverage(88,50)>.8,'a leg tip')
  assert.equal(spiderCoverage(-88,50),spiderCoverage(88,50),'symmetric')
  assert.equal(spiderCoverage(220,0),0)
  assert.ok(spiderCoverage(107,-133,1.45)>.8&&spiderCoverage(107,-133,1)===0,'scale grows it')
  assert.equal(webCoverage(29,0),1,'on a line')
  assert.equal(webCoverage(0,0),0,'between lines')
})

test('a suit paints torso, sides, arms, legs, gloves and boots, with spiders',()=>{
  for(const o of suits){
    const [chest,back,side,sleeve,hand,leg,cuff]=dressed(o,[
      [COAT,PRINT,0x21213f,[0,1290,140]],
      [COAT,PRINT,0x21213f,[0,1275,-140]],
      [COAT,PRINT,0x21213f,[175,1150,0]],
      [COAT,JACKET,0x21213f,[420,1120,0]],
      [NONE,HAND,0xb95841,[560,1010,40]],
      [NONE,DENIM,0x312e54,[95,600,60]],
      [CUFF,0,0x333359,[95,210,50]],
    ])
    // Spiders/webbing are fragment-drawn now: torso dye stays the panel
    // colour and the paint group names the emblem family.
    near(chest.rgb,o.jacket,o.id+' chest panel')
    near(back.rgb,o.jacket,o.id+' back panel')
    near(side.rgb,o.suit.side,o.id+' side')
    // A sleeve may carry webbing over the arms colour, never another hue family.
    assert.ok(sleeve.rgb.every(v=>Number.isFinite(v)&&v>=0),o.id+' sleeve')
    near(hand.rgb,o.suit.gloves,o.id+' gloves')
    near(leg.rgb,o.trousers,o.id+' legs')
    near(cuff.rgb,o.trousers,o.id+' cuff')
    // The print's bird is not sampled over a suit.
    const emblemKind=BAKEDTORSO // all suits Q-method baked now
    assert.equal(chest.kind,emblemKind,o.id+' torso emblem group')
    assert.equal(leg.kind,o.suit.baked?BAKEDLEG:o.suit.legWeb?SUITLEGWEB:SUITLEG,o.id+' suit leg group')
  }
  // Webbing crosses the torso where the suit has it, and not where it has none.
  const across=outfit('across')
  const [on]=dressed(across,[[COAT,PRINT,0x21213f,[0,1045,140]]])
  assert.equal(on.kind,BAKEDTORSO,'across torso carries baked group')
  const [plain]=dressed(outfit('symbiote'),[[COAT,PRINT,0x21213f,[0,1045,140]]])
  assert.ok(Math.max(...plain.rgb)<.12,'the symbiote stays plain black')
  assert.equal(plain.kind,BAKEDTORSO)
  // Without positions a suit still colour-blocks; only the pattern waits.
  const [flat]=dressed(across,[[COAT,PRINT,0x21213f,[0,1290,140]]],false)
  near(flat.rgb,across.jacket,'no positions, torso colour')
  assert.equal(flat.kind,BAKEDTORSO)
})

test('Miles wears a red spider on his back instead of the print',()=>{
  const milesSet=outfit('miles')
  const [back,front]=dressed(milesSet,[
    [COAT,PRINT,0x21213f,[0,1185,-140]],[COAT,PRINT,0x21213f,[0,1185,140]]])
  near(back.rgb,0xd90429,'back spider')
  assert.equal(back.kind,JACKET,'the bird is not sampled')
  near(front.rgb,milesSet.jacket,'the front stays the black jacket')
  // Every jacket drops the print for its back logo now.
  const [tideBack]=dressed(outfit('tide'),[[COAT,PRINT,0x21213f,[0,1185,-140]]])
  assert.equal(tideBack.kind,JACKET)
  near(tideBack.rgb,0xd90429,'dark jacket, red elongated logo')
})

test('suit legs: webbing and stripe painted into the cloth, banded or whole',()=>{
  const canvas=()=>{const px=new Uint8ClampedArray(1024*1024*4)
    for(let i=0;i<px.length;i+=4){px[i]=0x33;px[i+1]=0x33;px[i+2]=0x59;px[i+3]=255}return px}
  const at=(px,x,y)=>[px[(y*1024+x)*4],px[(y*1024+x)*4+1],px[(y*1024+x)*4+2]]
  const across=outfit('across')
  const whole=restain(canvas(),across)
  assert.deepEqual(at(whole,80,0),[0x0d,0x0d,0x12],'black leg')
  assert.ok(at(whole,96,0)[0]>0x90,'red web line: '+at(whole,96,0))
  assert.ok(at(whole,24,40)[0]>0x90,'red outer stripe: '+at(whole,24,40))
  // denim.js dyes a band of rows at a time; the web must not shift.
  const banded=canvas(),rows=128*1024*4
  restain(banded.subarray(rows,2*rows),across)
  assert.deepEqual([...banded.subarray(rows,2*rows)],[...whole.subarray(rows,2*rows)])
  // Blue legs without webbing stay blue where a web line would fall.
  const home=restain(canvas(),outfit('homecoming'))
  assert.deepEqual(at(home,96,0),[0x1d,0x3f,0x8f])
})


test('customizer tabs wrap with Q/E and bumpers, Outfits first, no separate Suits/Jackets tabs',()=>{
  assert.deepEqual(TABS.map(t=>t.id),['outfits','characters','extras'])
  assert.deepEqual(TABS.map(t=>t.label),['Outfits','Characters','Extras'])
  assert.equal(tabStep('outfits',1),'characters')
  assert.equal(tabStep('outfits',-1),'extras')
  assert.equal(tabStep('extras',1),'outfits')
  assert.equal(tabStep('characters',-1),'outfits')
})

test('suit and jacket are mutually exclusive, and the hood is jacket-only',()=>{
  const c=closet({store:storage(),devMode:()=>true})
  const suit=outfits.find(o=>o.suit),jacket=outfits.find(o=>!o.suit&&!o.unlock)
  // Equipping either replaces the other: one worn outfit, one check.
  c.choose(suit.id)
  assert.equal(c.worn,suit)
  assert.equal((markup(c.list,c.worn.id).match(/class="check"/g)||[]).length,1)
  c.choose(jacket.id)
  assert.equal(c.worn,jacket)
  assert.equal((markup(c.list,c.worn.id).match(/class="check"/g)||[]).length,1)
  // Over a suit the hood is forced down and disabled whatever the stored
  // preference; the preference itself is untouched, so a jacket restores it.
  assert.deepEqual(hoodState(suit,true),{up:false,disabled:true})
  assert.deepEqual(hoodState(suit,false),{up:false,disabled:true})
  assert.deepEqual(hoodState(jacket,true),{up:true,disabled:false})
  assert.deepEqual(hoodState(jacket,false),{up:false,disabled:false})
})

test('customizer cards carry suit colours and a spider, jackets a zip',()=>{
  const iron=outfit('iron'), miles=outfit('miles'), tide=outfit('tide')
  assert.equal(coloursOf(iron).emblem,'#e3b34e')
  assert.equal(coloursOf(miles).emblem,'#d90429')
  assert.match(torso(iron),/class="torso suit"/)
  assert.match(torso(iron),/class="spider"/)
  assert.match(torso(miles),/class="spider"/)
  assert.match(torso(tide),/class="torso jacket"/)
  assert.match(torso(tide),/class="zip"/)
  // The worn card, and only it, carries the equipped check.
  const c=closet({store:storage(),devMode:()=>true})
  const html=markup(c.list,c.worn.id)
  assert.equal((html.match(/class="check"/g)||[]).length,1)
})

test('a suit is full-body geometry: jacket trim, hood, hair and headwear gone, mask on',()=>{
  const CLOTH=0,COIL=4,RIB=3,LEATHER=12,HOODK=10
  const maskKindOf={dark:MASK,red:MASKRED,gold:MASKGOLD,white:MASKWHITE}
  for(const o of suits){
    const [zip,hoodFold,lining,raised,raisedRim,hair,beanie,phones,face,milesFace,shell,seam,hand,collar,sleeve]=dressed(o,[
      [TRIM,JACKET,0x2a2c53,[10,1200,150]],       // zipper tape
      [TRIM,HOODK,0xed3523,[0,1330,-180]],        // folded hood
      [UNDER,RIB,0x0c0b1a,[0,1100,90]],           // knit under the jacket
      [NONE,JACKET,0x21213f,[80,1650,-40]],       // raised hood shell
      [NONE,HOODK,0xed3523,[70,1620,60]],         // raised hood rim
      [NONE,COIL,0x4c3018,[0,1720,-30]],          // hair
      [NONE,CLOTH,0xf03c80,[0,1700,20]],          // a beanie
      [NONE,LEATHER,0x221a30,[95,1610,0]],        // headphones
      [NONE,FACE,0xf2c9a4,[20,1600,95]],          // a fair face (Peter)
      [NONE,FACE,0x0b0b10,[20,1600,95]],          // Spidermiles' own mask
      [NONE,CLOTH,0x111118,[60,1680,-60]],        // his mask shell
      [NONE,CLOTH,0xc8102e,[60,1660,-70]],        // its red seams
      [NONE,HAND,0xf2c9a4,[560,1010,40]],
      [COAT,RIB,0x0c0b1a,[0,1460,60]],            // collar -> neck seal
      [COAT,JACKET,0x21213f,[420,1120,0]],        // sleeve -> arm
    ])
    for(const [what,v] of [['zipper',zip],['folded hood',hoodFold],['lining',lining],
      ['raised hood',raised],['raised rim',raisedRim],['hair',hair],['beanie',beanie],
      ['headphones',phones]])
      assert.equal(v.kind,GONE,o.id+' '+what+' is removed, not recoloured')
    // The mask is always on, in the suit's colour and trim family.
    near(face.rgb,o.suit.mask,o.id+' mask colour')
    assert.equal(face.kind,o.suit.baked?BAKEDMASK:maskKindOf[o.suit.trim],o.id+' mask trim')
    // Spidermiles keeps his black/red mask in every suit.
    assert.equal(milesFace.kind,FACE,o.id+' Spidermiles portrait kept')
    near(milesFace.rgb,0x0b0b10,o.id+' Spidermiles mask stays black')
    assert.equal(shell.kind,CLOTH,o.id+' mask shell kept')
    near(seam.rgb,0xc8102e,o.id+' mask seams stay red')
    assert.equal(hand.kind,o.suit.baked?BAKEDGLOVE:GLOVE,o.id+' gloves, no nails')
    assert.equal(collar.kind,o.suit.baked?BAKEDARM:o.suit.material==='metal'?SUITMETAL:o.suit.material==='gloss'?SUITGLOSS:SUIT,o.id+' neck seal')
    assert.equal(sleeve.kind,o.suit.baked?BAKEDARM:o.suit.material==='metal'?SUITMETAL:o.suit.material==='gloss'?SUITGLOSS:SUIT,o.id+' arm')
  }
  // Mask colours as specified: red classic/homecoming/upgraded, black
  // across/symbiote, red iron (gold trim).
  assert.equal(outfit('classic').suit.mask,0xc1272d)
  assert.equal(outfit('homecoming').suit.mask,0xb5121b)
  assert.equal(outfit('upgraded').suit.mask,0xc01622)
  assert.ok(Math.max(...unit(outfit('across').suit.mask))<.1)
  assert.ok(Math.max(...unit(outfit('symbiote').suit.mask))<.1)
  assert.equal(outfit('iron').suit.trim,'gold')
  assert.equal(outfit('symbiote').suit.trim,'white')
})

test('switching suit -> jacket -> suit restores each exactly, faces included',()=>{
  const verts=[
    [COAT,PRINT,0x21213f,[0,1290,140]],[TRIM,JACKET,0x2a2c53,[10,1200,150]],
    [TRIM,10,0xed3523,[0,1330,-180]],[NONE,FACE,0xf2c9a4,[20,1600,95]],
    [NONE,4,0x4c3018,[0,1720,-30]],[NONE,HAND,0xf2c9a4,[560,1010,40]],
  ]
  const source=Float32Array.from(verts.flatMap(([,kind,hex])=>[...unit(hex),kind]))
  const parts=Uint8Array.from(verts.map(v=>v[0]))
  const positions=Float32Array.from(verts.flatMap(v=>v[3].map(n=>n/1000)))
  const target=source.slice()
  const jacket=outfit('tide'),suit=outfit('classic')
  dress(target,source,parts,jacket,positions)
  const jacketOnce=target.slice()
  // A jacket shows the face and hair and keeps its trim.
  assert.equal(target[4*3+3],FACE)
  assert.notEqual(target[4*1+3],GONE)
  for(let i=0;i<3;i++){
    dress(target,source,parts,suit,positions)
    assert.equal(target[4*3+3],BAKEDMASK)
    assert.equal(target[4*1+3],GONE)
    dress(target,source,parts,jacket,positions)
    assert.deepEqual(target,jacketOnce,'jacket restored on switch '+(i+1))
  }
})


test('suit materials are specified and sourced tiles are documented',async()=>{
  const {readFileSync}=await import('node:fs')
  for(const o of suits){
    assert.ok(['fabric','metal','gloss'].includes(o.suit.material),o.id+' material')
    assert.ok(['fine','bold','spray','etched','none'].includes(o.suit.webStyle),o.id+' web style')
  }
  assert.equal(outfit('iron').suit.material,'metal')
  assert.equal(outfit('symbiote').suit.material,'gloss')
  const licences=readFileSync(new URL('../ASSET-LICENCES.md',import.meta.url),'utf8')
  for(const name of ['Fabric085','Metal032','Leather009','CC0'])
    assert.match(licences,new RegExp(name))
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  assert.match(layers,/suitDetail/)
  assert.match(layers,/suitFabric/)
  assert.doesNotMatch(layers,/\b(?:float|int|vec[234])\s+(?:patch|sample|filter|input|output)\b/)
})

test('layers shader declares every paint-group constant it uses',async()=>{
  const {readFileSync}=await import('node:fs')
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  const groups={SUIT,SUITMETAL,SUITGLOSS,SUITLEG,SUITLEGWEB,EMBLEMDARK,EMBLEMRED,
    EMBLEMGOLD,EMBLEMWHITE,EMBLEMBOLD,MASK,MASKRED,MASKGOLD,MASKWHITE,GONE,GLOVE,
    BAKEDTORSO,BAKEDARM,BAKEDLEG,BAKEDGLOVE,BAKEDBOOT,BAKEDMASK}
  for(const [name,value] of Object.entries(groups))
    assert.match(layers,new RegExp('\\b'+name+' = '+value+'\\b'),name+' declared as '+value)
})

test('layers shader has no ternary sampler or undeclared shoe kind',async()=>{
  const {readFileSync}=await import('node:fs')
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  assert.doesNotMatch(layers,/texture2D\([^)]*\?/)
  assert.doesNotMatch(layers,/\bSHOE\b/)
})


test('no model suits: every suit is procedural paint on the person',()=>{
  assert.ok(suits.every(o=>!o.suit.model))
  assert.equal(outfit('nowayhome'),undefined)
})

test('Spidermiles and Peter Parker are person.py people with their own model',async()=>{
  const {readFileSync,existsSync}=await import('node:fs')
  const milesWho=people.find(p=>p.id==='spidermiles')
  assert.ok(milesWho&&!milesWho.base,'Spidermiles loads his own pack, not Rook\'s rig')
  for(const id of ['spidermiles','peter'])
    assert.ok(existsSync(new URL('../scripts/people/'+id+'.json',import.meta.url)),id+' person config')
  const miles=JSON.parse(readFileSync(new URL('../scripts/people/spidermiles.json',import.meta.url),'utf8'))
  assert.ok(miles.macro.muscle>=.5,'athletic build')
  const peter=JSON.parse(readFileSync(new URL('../scripts/people/peter.json',import.meta.url),'utf8'))
  assert.ok(peter.face?.identity?.length>50,'Peter takes a FaceKit head')
})

test('Far From Home is the baked reference-projection suit',async()=>{
  const ffh=outfit('upgraded')
  assert.equal(ffh.name,'Far From Home')
  assert.equal(ffh.suit.baked,'ffh')
  assert.equal(ffh.suit.back,0xf4f4f6,'white back spider')
  const LEATHER=12,RIB=3
  const [boot,cuff]=dressed(ffh,[
    [SHOE,LEATHER,0x9a6a58,[95,60,120]],
    [SHOE,RIB,0x333359,[95,210,50]],
  ])
  assert.equal(boot.kind,BAKEDBOOT,'red boots from the atlas')
  assert.equal(cuff.kind,BAKEDLEG,'boot shaft on the leg chart')
  const {FFH_DATA}=await import('../src/player/ffh-data.js')
  for(const key of ['albedo1024','normal1024','albedo512','normal512']){
    assert.ok(FFH_DATA[key].length>10000,key+' texture set present')
    assert.equal(Buffer.from(FFH_DATA[key].slice(0,16),'base64').subarray(0,4).toString(),'RIFF',key+' is WebP')
  }
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  assert.match(layers,/ffhUV/)
  assert.match(layers,/ffhReady/)
  const loader=readFileSync(new URL('../src/player/ffh-suit.js',import.meta.url),'utf8')
  assert.ok(loader.includes("import('./ffh-data.js')"),'lazy chunk')
})

test('suit shell is fitted skin-tight, not a slimmed jacket',()=>{
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  // Torso: hips/waist drawn in far more than the chest, hem flattened.
  assert.match(layers,/float fx=\(\.70\+/)
  assert.match(layers,/torso\.y=mix\(torso\.y,945\./)
  // Sleeves pulled hard toward the arm axis, extra in depth.
  assert.match(layers,/float f=\.62-\.10\*smoothstep/)
  assert.match(layers,/off\.z\*=\.72/)
  // Legs let out to an athletic thigh/calf, ankle cuff tapered.
  assert.match(layers,/float f=1\.02\+\.10\*exp/)
  assert.match(layers,/bootShape/)
  // The render harness mirrors the shader shaping.
  const harness=readFileSync(new URL('../scripts/suit-bake/render-figure.mjs',import.meta.url),'utf8')
  assert.match(harness,/const f = \.62 - \.10/)
  assert.match(harness,/1\.02 \+ \.10/)
})


test('FFH method variants are selectable suits for comparison',()=>{
  assert.deepEqual(variants.map(o=>o.id),['ffha','ffhb','ffhc','ffhd','ffhe','ffhf','ffhg','ffhh','ffhi','ffhj','ffhk','ffhl','ffhm','ffhn','ffho','ffhp','ffhq'])
  assert.deepEqual(variants.map(o=>o.suit.baked),['a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q'])
  const c=closet({store:storage(),devMode:()=>true})
  for(const o of variants){
    assert.equal(o.unlock,undefined,o.id+' is open')
    assert.deepEqual(c.choose(o.id),{set:o},o.id+' can be worn at once')
  }
})


test('Dev mode hides FFH A-Q and the original suits; V2 is visible and worn migrates',()=>{
  const v2=['ffhv2','homecomingv2','classicv2','acrossv2','ironv2','symbiotev2']
  for(const id of v2)assert.equal(outfit(id).dev,undefined,id+' is a visible default suit')
  let dev=false
  const store=storage({[closetKey]:JSON.stringify({outfit:'ffhq'})})
  const c=closet({store,devMode:()=>dev})
  assert.equal(c.worn.id,'ffhv2')
  assert(!c.list.some(o=>o.set.dev))
  for(const id of v2)assert(c.list.some(o=>o.set.id===id),id+' listed without Dev Mode')
  // Black Symbiote is Dev Mode only too: Symbiote V2 is the only
  // Symbiote a clean player is offered, and neither the original nor
  // Black is deleted.
  assert.equal(outfit('black-symbiote').dev,true)
  assert(!c.list.some(o=>o.set.id==='black-symbiote'),'Black Symbiote hidden without Dev Mode')
  assert.deepEqual(c.list.filter(o=>o.set.name.includes('Symbiote')).map(o=>o.set.id),
    ['symbiotev2'],'only Symbiote V2 visible without Dev Mode')
  assert.equal(c.choose('black-symbiote').locked,'Turn on Dev Mode')
  assert.equal(outfit('homecomingv3').dev,true)
  assert(!c.list.some(o=>o.set.id==='homecomingv3'),'Homecoming V3 proof hidden without Dev Mode')
  assert.equal(c.choose('homecomingv3').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('homecomingv3').id,'homecomingv2')
  assert.equal(outfit('ironv3').dev,true)
  assert(!c.list.some(o=>o.set.id==='ironv3'),'Iron Spider V3 proof hidden without Dev Mode')
  assert.equal(c.choose('ironv3').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('ironv3').id,'ironv2')
  assert.equal(outfit('integrated').dev,true)
  assert(!c.list.some(o=>o.set.id==='integrated'),'Integrated suit hidden without Dev Mode')
  assert.equal(c.choose('integrated').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('integrated').id,'ironv2')
  assert.equal(outfit('classicv3').dev,true)
  assert(!c.list.some(o=>o.set.id==='classicv3'),'Classic V3 proof hidden without Dev Mode')
  assert.equal(c.choose('classicv3').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('classicv3').id,'classicv2')
  assert.equal(outfit('acrossv3').dev,true)
  assert(!c.list.some(o=>o.set.id==='acrossv3'),'Across V3 proof hidden without Dev Mode')
  assert.equal(c.choose('acrossv3').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('acrossv3').id,'acrossv2')
  assert.equal(outfit('ffhv3').dev,true)
  assert(!c.list.some(o=>o.set.id==='ffhv3'),'FFH V3 proof hidden without Dev Mode')
  assert.equal(c.choose('ffhv3').locked,'Turn on Dev Mode')
  assert.equal(outfit('symbiotev3').dev,true)
  assert(!c.list.some(o=>o.set.id==='symbiotev3'),'Symbiote V3 proof hidden without Dev Mode')
  assert.equal(c.choose('symbiotev3').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('symbiotev3').id,'symbiotev2')
  assert.equal(c.choose('symbiote').locked,'Turn on Dev Mode')
  assert.equal(v2Successor('black-symbiote').id,'symbiotev2')
  assert.equal(v2Successor('symbiote').id,'symbiotev2')
  assert.equal(c.choose('ffhq').locked,'Turn on Dev Mode')
  assert.equal(c.choose('iron').locked,'Turn on Dev Mode','originals locked without Dev Mode')
  dev=true
  assert.deepEqual(c.list.filter(o=>o.set.dev).map(o=>o.set.id),
    [...suits.map(o=>o.id),...variants.map(o=>o.id),'ffhv3','homecomingv3','classicv3','acrossv3','ironv3','integrated','symbiotev3','black-symbiote'])
  assert.equal(c.choose('ffhq').set.id,'ffhq')
  assert.equal(c.choose('iron').set.id,'iron','originals wearable in Dev Mode')
  assert.equal(c.choose('black-symbiote').set.id,'black-symbiote','Black Symbiote wearable in Dev Mode')
  // A stored worn original migrates to its own V2 successor on load.
  for(const [from,to] of [['homecoming','homecomingv2'],['upgraded','ffhv2'],
    ['across','acrossv2'],['iron','ironv2'],['classic','classicv2'],['symbiote','symbiotev2'],
    ['black-symbiote','symbiotev2']]){
    const migrated=closet({store:storage({[closetKey]:JSON.stringify({outfit:from})})})
    assert.equal(migrated.worn.id,to,from+' migrates to '+to)
    assert(!migrated.worn.dev)
  }
  const blackStore=storage({[closetKey]:JSON.stringify({outfit:'black-symbiote'})})
  assert.equal(closet({store:blackStore}).worn.id,'symbiotev2',
    'worn Black Symbiote migrates to Symbiote V2 with Dev Mode off')
  assert.equal(JSON.parse(blackStore.data[closetKey]).outfit,'symbiotev2',
    'the migration is stored, so it does not come back')
  assert.equal(closet({store:storage({[closetKey]:JSON.stringify({outfit:'black-symbiote'})}),
    devMode:()=>true}).worn.id,'black-symbiote','but stays worn in Dev Mode')
  // Peter's own outfit is the visible Classic V2, worn unpicked on cast.
  const cast=closet({store:storage()})
  cast.cast('peter')
  assert.equal(cast.worn.id,'classicv2')
  // Dev off in main migrates worn and previewed suits per-suit, and the
  // customizer moves a stale dev-only selection to its successor.
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/wardrobe\.choose\(v2Successor\(wardrobe\.worn\.id\)\.id\)/)
  assert.match(main,/previewSet\?\.dev\)previewSet=v2Successor\(previewSet\.id\)/)
  const panel=readFileSync(new URL('../src/game/input/outfits.js',import.meta.url),'utf8')
  assert.match(panel,/!entryOf\(selected\.id\)[\s\S]*?v2Successor\(selected\.id\)/)
})

test('Black Symbiote reference spider/rim/lenses and Iron Spider V2 gold',()=>{
  const black=outfit('black-symbiote'),ironV2=outfit('ironv2'),ghost=outfit('ghost-spider')
  assert.ok(black.suit.scale>1.6,'routes to EMBLEMBLACK')
  assert.equal(black.suit.web,null,'no webbing')
  assert.equal(ironV2.suit.trim,'gold','gold mask trim, not dark')
  assert.ok(ironV2.suit.emblem>0xe00000,'bright gold emblem spec')
  const [torso,face]=dressed(black,[
    [COAT,PRINT,0x21213f,[0,1290,140]],
    [NONE,FACE,0xf2c9a4,[20,1600,95]],
  ])
  assert.equal(torso.kind,44,'EMBLEMBLACK torso')
  assert.equal(face.kind,MASKWHITE,'plain black mask, white lenses')
  const [ghostTorso]=dressed(ghost,[[COAT,PRINT,0x21213f,[0,1290,140]]])
  assert.equal(ghostTorso.kind,42,'EMBLEMPINK preserved')
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  // Solid long body, chevron legs wrapping to arc ~228mm, blue rim,
  // large angular lenses, and no webbing/seams on the black suit.
  assert.match(layers,/float blackSpiderD/)
  assert.match(layers,/vec2\(228\.,34\.\)/)
  assert.match(layers,/vec3\(\.10,\.34,\.62\)/)
  assert.match(layers,/blackMask\?length\(vec2\(q\.x\*taper\/32\.,q\.y\/\(54\./)
  assert.match(layers,/kind==MASKWHITE\?0\./)
  // Iron V2 (ffhMethod 27): gold lift plus drawn spider/piping/bands.
  assert.match(layers,/ffhMethod>26\.5&&ffhMethod<27\.5/)
  assert.match(layers,/vec3 gold=vec3\(1\.02,\.70,\.20\)/)
  assert.match(layers,/spiderD\(vec2\(arcC,rest\.y-\(rest\.z>0\.\?1300\.:1258\.\)\)/)
})

test('customizer hologram holds only for an uncached suit load, then materializes',async()=>{
  // A hand-cranked clock/timer queue, so the timing is exact.
  let t=0,id=0;const jobs=new Map()
  const clock={now:()=>t,
    setTimeout:(fn,ms)=>{const i=++id;jobs.set(i,{at:t+ms,fn});return i},
    clearTimeout:i=>jobs.delete(i),
    advance(ms){t+=ms
      for(const [i,j] of [...jobs].sort((a,b)=>a[1].at-b[1].at))
        if(j.at<=t){jobs.delete(i);j.fn()}}}
  const seen=[]
  const holo=previewHologram({onChange:(state,name)=>seen.push(state+':'+name),
    minShow:350,materialize:420,...clock})
  const deferred=()=>{let resolve;const ready=new Promise(r=>resolve=r);return {cached:false,ready,resolve}}
  const flush=async()=>{await null;await null}
  // Cached (and jacket/procedural, painted at once): no hologram, ever.
  holo.start({cached:true,ready:Promise.resolve(true)},'Symbiote V2')
  holo.start(null,'Dusk')
  assert.deepEqual(seen,['idle:Symbiote V2','idle:Dusk'])
  // Uncached: loading at once, held to the minimum even when the
  // load lands early, then a brief materialize, then clear.
  const load=deferred()
  holo.start(load,'Symbiote V2')
  holo.start(load,'Symbiote V2') // mouseover within the card: no restart
  assert.equal(seen.at(-1),'loading:Symbiote V2')
  clock.advance(100);load.resolve(true);await flush()
  clock.advance(249);assert.equal(holo.state,'loading','minimum hold, no flash')
  clock.advance(1);assert.equal(holo.state,'materializing')
  clock.advance(419);assert.equal(holo.state,'materializing')
  clock.advance(1);assert.equal(holo.state,'idle')
  // A stale load landing after another suit was hovered changes
  // nothing; the current suit's own landing materializes it.
  const stale=deferred(),current=deferred()
  holo.start(stale,'Iron Spider V2');holo.start(current,'Classic V2')
  stale.resolve(true);await flush();clock.advance(5000)
  assert.equal(holo.state,'loading')
  assert.equal(seen.at(-1),'loading:Classic V2')
  current.resolve(true);await flush();clock.advance(0)
  assert.equal(holo.state,'materializing')
  clock.advance(420);assert.equal(holo.state,'idle')
  // Equipping reveals a landed suit at once, skipping the rest of
  // the minimum hold and the materialize; a suit still loading
  // keeps its placeholder, so the reveal never shows the fallback.
  const quick=deferred()
  holo.start(quick,'Classic V2')
  holo.reveal();assert.equal(holo.state,'loading','not landed yet')
  clock.advance(100);quick.resolve(true);await flush()
  assert.equal(holo.state,'loading','landed, minimum hold still running')
  holo.reveal();assert.equal(holo.state,'idle','equip reveals the actual suit')
  clock.advance(5000);assert.equal(holo.state,'idle','hold timers cleared')
  const slow=deferred()
  holo.start(slow,'Classic V2');clock.advance(400);slow.resolve(true);await flush()
  clock.advance(0);assert.equal(holo.state,'materializing')
  holo.reveal();assert.equal(holo.state,'idle','equip cuts the materialize short')
  // Stopping (another tab, panel close) clears it for good.
  const stopped=deferred()
  holo.start(stopped,'Across V2');holo.stop()
  stopped.resolve(true);await flush();clock.advance(5000)
  assert.equal(holo.state,'idle')
  assert.equal(seen.at(-1),'idle:')
})

test('hologram overlay is wired to the real suit load, accessibly',()=>{
  const panel=readFileSync(new URL('../src/game/input/outfits.js',import.meta.url),'utf8')
  // Decorative projection, announced loading state, busy preview.
  assert.match(panel,/class="cz-hologram" hidden aria-hidden="true"/)
  assert.match(panel,/cz-holo-cone/)
  assert.match(panel,/cz-holo-pedestal/)
  assert.match(panel,/cz-holo-scan/)
  assert.match(panel,/class="cz-holo-status" role="status" aria-live="polite"/)
  assert.match(panel,/aria-busy="false"/)
  assert.match(panel,/hologram\.start\(load, entry\.set\.name\)/)
  assert.match(panel,/hologram\.stop\(\)/)
  const css=readFileSync(new URL('../src/game/input/outfits.css',import.meta.url),'utf8')
  assert.match(css,/\.cz-hologram \{[^}]*position:absolute;inset:0[^}]*pointer-events:none/,
    'absolute overlay: no layout shift, drag still works')
  assert.match(css,/\.cz-hologram\[hidden\] \{display:none\}/)
  assert.match(css,/repeating-linear-gradient\(180deg,transparent 0 3px/,
    'scanlines')
  assert.match(css,/\.cz-holo-cone \{[^}]*clip-path:polygon/,
    'light cone from the pedestal')
  assert.match(css,/\.cz-holo-ring \{[^}]*border-radius:50%/,'pedestal rings')
  assert.match(css,/is-materializing[^}]*cz-holo-materialize \.42s/)
  assert.match(css,/@media \(prefers-reduced-motion:reduce\)/)
  assert.match(panel,/if \(!locked\) hologram\.reveal\(\)/,
    'equipping a landed suit reveals it at once')
  // The load state is the suit's own: preview returns wear()'s
  // {cached, ready}, cached only when textures and shell are decoded.
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/preview\(set\)\{previewSet=set;return wearAndRefresh\(set\)\}/)
  // Hover and equip share the one wear path, and it redraws the
  // paused frame when the load lands: without that, the preview
  // stayed on the procedural fallback drawn at hover time (blurry
  // and low) until a click happened to refresh it.
  assert.match(main,/const wearAndRefresh=\(set,actor=game\.actor,equipped=false\)=>\{/)
  assert.match(main,/load\?\.ready\?\.then\(\(\)=>\{refresh=true\}/,
    'paused preview redraws with the actual suit when its load lands')
  assert.match(main,/wearAndRefresh\(answer\.set,game\.actor,true\)/,
    'equip wears through the same redraw-on-landing path as hover')
  // Equipping (and restoring on close) pins the chosen suit's atlas
  // so hover previews cannot evict it; preview itself never pins.
  assert.match(main,/wearAndRefresh\(wardrobe\.worn,game\.actor,true\)/,
    'restore wears the equipped suit as equipped')
  const player=readFileSync(new URL('../src/player/index.js',import.meta.url),'utf8')
  assert.match(player,/if \(equipped\) pinFfh\(set\.suit\?\.baked \?\? null\)/,
    'pin set even when equipping the suit just hovered')
  assert.match(player,/cached:textures\.cached && shell\.cached/)
  assert.match(player,/wearLoad && !wearLoad\.settled \? wearLoad/,
    're-hovering the loading suit keeps its pending load')
  const ffh=readFileSync(new URL('../src/player/ffh-suit.js',import.meta.url),'utf8')
  assert.match(ffh,/if \(entry\?\.result\) \{\s+apply\(entry\.result\)/,
    'cached textures re-apply at once')
  assert.match(ffh,/uniforms\.ffhReady\.value = 0/,
    'previous atlas not sampled while the new suit loads')
  // No preview-only lower LOD: hover and equip load the same atlas
  // at the same size, sampled with anisotropy 8 for the close
  // customizer framing.
  assert.match(ffh,/tex\.anisotropy = 8/)
  assert.doesNotMatch(ffh,/anisotropy[ =:]+4\b/)
  const shell=readFileSync(new URL('../src/player/suit-shell.js',import.meta.url),'utf8')
  assert.match(shell,/export function suitShellReady/)
})

// Save/persistence audit: every synced or stored field passes through
// whole -- settings, outfit, progress -- with sane defaults and legacy
// saves migrating. The bug class is fpCam (2026-12-25): a field added
// in one place and silently dropped or coerced in another.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createExpansionSettings} from '../src/expansion/settings.js'
import {closet,closetKey,parse} from '../src/game/closet.js'
import {outfits} from '../src/player/wardrobe.js'
import {createProgression,parseProgression,collectiblesFor} from '../src/progression.js'
import {ownBest} from '../src/game/routes/board.js'
import {course} from '../src/game/routes/chosen.js'
import {SETTINGS} from '../src/game/input/menu.js'

const memStore = (initial={}) => {
  const v = {...initial}
  return {v,getItem:k=>v[k]??null,setItem:(k,value)=>{v[k]=String(value)}}
}

test('every expansion setting round-trips, none dropped by validation',()=>{
  // A non-default valid value for every field. The key set must match
  // the defaults exactly: a field added to defaults without a row
  // here (or without validation in settings.js) fails this test.
  const chosen = {health:false,weather:'rain',sky:'night',traffic:'low',
    people:'off',style:'comic',hood:'up',view:'first',fpFov:90,
    fpSensitivity:1.5,fpBob:false,fpMotionBlur:false,fpCameraFlip:false,
    devMode:true,devStats:true,animLab:'stride',expressiveLenses:true,
    fpCam:'bodycam',reducedShake:true,combatTutorial:true}
  const store = memStore()
  const s = createExpansionSettings(store)
  assert.deepEqual(Object.keys(s.values).sort(),Object.keys(chosen).sort(),
    'the table covers every setting there is')
  for (const [name,value] of Object.entries(chosen)) {
    assert.equal(s.set(name,value),value,name+' is accepted as set')
    assert.equal(s[name],value,name+' reads back through its getter')
  }
  const again = createExpansionSettings(store)
  assert.deepEqual(again.values,chosen,'all of it survives a reload')
  // Cycling every choice lands on a listed value and persists it.
  for (const name of ['weather','sky','traffic','people','style','hood','view','animLab','fpCam']) {
    const before = again[name]
    again.cycle(name)
    assert.notEqual(again[name],before,name+' cycles')
    assert.equal(createExpansionSettings(store)[name],again[name],name+' cycle persists')
  }
})

test('legacy and corrupt expansion saves migrate to sane defaults',()=>{
  // A save from before most switches existed, with a retired FP cam.
  const old = memStore({'swing-expansion':JSON.stringify({health:false,fpCam:'viewmodel'})})
  const s = createExpansionSettings(old)
  assert.equal(s.health,false,'what the old save holds is kept')
  assert.equal(s.fpCam,'body','retired fpCam falls back to A')
  assert.equal(s.view,'third'); assert.equal(s.hood,'down')
  assert.equal(s.devMode,false); assert.equal(s.expressiveLenses,false)
  assert.equal(s.fpFov,75); assert.equal(s.fpSensitivity,1)
  // Out-of-range numbers clamp; wrong types fall back, field by field.
  const wild = memStore({'swing-expansion':JSON.stringify(
    {fpFov:500,fpSensitivity:99,weather:'hail',health:'yes',devMode:1})})
  const w = createExpansionSettings(wild)
  assert.equal(w.fpFov,100); assert.equal(w.fpSensitivity,2)
  assert.equal(w.weather,'auto'); assert.equal(w.health,true); assert.equal(w.devMode,false)
  // Corrupt, non-object and unreadable saves still get the reduced-
  // motion comfort seeding a first run gets; it used to sit inside
  // the parse's try and be lost with the record.
  const kept = globalThis.matchMedia
  globalThis.matchMedia = ()=>({matches:true})
  try {
    for (const raw of ['{broken','null','42','"text"']) {
      const c = createExpansionSettings(memStore({'swing-expansion':raw}))
      assert.equal(c.reducedShake,true,raw); assert.equal(c.fpBob,false,raw)
      assert.equal(c.fpMotionBlur,false,raw); assert.equal(c.fpCameraFlip,false,raw)
    }
    const blocked = createExpansionSettings({getItem(){throw new Error('blocked')},setItem(){}})
    assert.equal(blocked.reducedShake,true,'unreadable storage seeds too')
    // A saved boolean is the player's choice and is never overridden.
    const mine = createExpansionSettings(memStore({'swing-expansion':
      JSON.stringify({reducedShake:false,fpBob:true})}))
    assert.equal(mine.reducedShake,false); assert.equal(mine.fpBob,true)
    assert.equal(mine.fpMotionBlur,false,'the unset ones still seed')
  } finally {
    if (kept === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = kept
  }
})

test('the closet record round-trips outfit, person, rope, unlocks and seen',()=>{
  const data = {}
  const store = {get:k=>data[k]??null,set:(k,v)=>{data[k]=v}}
  const jacket = outfits.find(o=>!o.suit && !o.unlock && o.id !== 'dusk')
  const goldSet = outfits.find(o=>o.unlock === 'gold')
  const c = closet({store})
  c.cast('tam'); c.dye('gold'); c.choose(jacket.id)
  c.finish(8000) // finish + gold
  c.choose(goldSet.id) // wearing it marks the unlock seen
  const again = closet({store})
  assert.equal(again.worn.id,goldSet.id,'outfit persists')
  assert.equal(again.person.id,'tam','person persists')
  assert.equal(again.web.id,'gold','rope persists')
  assert.deepEqual([...again.won].sort(),['finish','gold'],'unlocks persist')
  assert.equal(again.list.find(e=>e.set.id === goldSet.id).fresh,false,'seen persists')
  // Inherited Object names are not unlocks and are not kept.
  assert.deepEqual(parse('{"won":["toString","constructor","gold"],"seen":["__proto__"]}'),
    {outfit:null,rope:null,won:['gold'],seen:[],person:null})
})

test('progression round-trips every field of its record',()=>{
  const record = {xp:500,crimes:{'sunset:downtown':3},crimeTypes:{robbery:2},
    collected:['sunset:downtown:backpack-1'],photos:['sunset:downtown:photo'],
    districtsDone:['sunset:downtown']}
  assert.deepEqual(parseProgression(JSON.stringify(record)),record,
    'no field dropped by parsing')
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  prog.crimeStopped({type:'robbery',styleRank:'A',x:150,z:150})
  const pack = collectiblesFor('sunset').find(i=>i.kind === 'backpack')
  const photo = collectiblesFor('sunset').find(i=>i.kind === 'photo')
  prog.collect(pack); prog.photo(photo)
  const again = createProgression({city:'sunset',store})
  assert.deepEqual(again.state,prog.state,'xp, crimes, types, finds and districts survive')
  assert.ok(again.state.crimeTypes.robbery >= 1)
  assert.ok(again.state.collected.includes(pack.id))
  assert.ok(again.state.photos.includes(photo.id))
})

test('ownBest reads the board record its board writes',()=>{
  // Regression: it read a bare `mineKey` that only exists inside
  // leaderboard(), threw, and the closet's catch dropped the unlocks
  // a board best had earned.
  const kept = globalThis.localStorage
  const data = {}
  globalThis.localStorage = {getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=v}}
  try {
    assert.equal(ownBest(),null,'no record, no best')
    data['swing-race-'+course.version] = JSON.stringify(
      {day:{time:7000,date:'2000-01-01'},all:{time:6500,rank:3}})
    assert.equal(ownBest(),6500,'the fastest kept entry')
    data['swing-race-'+course.version] = '{broken'
    assert.equal(ownBest(),null,'a corrupt record is no best, not a throw')
  } finally {
    if (kept === undefined) delete globalThis.localStorage
    else globalThis.localStorage = kept
  }
})

test('every field the pause menu shows is synced by main',()=>{
  // The fields each row's show() reads, gathered by watching it read.
  const shown = new Set()
  for (const entry of SETTINGS) {
    const probe = new Proxy({},{get:(target,field)=>{
      if (typeof field === 'string') shown.add(field)
      return undefined
    }})
    entry.show(probe)
  }
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const sync = main.slice(main.indexOf('function sync(){'),main.indexOf('sound.update',main.indexOf('function sync(){')))
  for (const field of shown) {
    // Fullscreen is derived in overlay.js from the document, not synced.
    if (field === 'fullscreen') continue
    assert(new RegExp('\\b'+field+'\\s*[:},]').test(sync),
      field+' is sent by main sync, not left at its seed')
  }
  // The Controls page's camera fields are all wired in main too.
  const camera = main.slice(main.indexOf('const cameraSettings={'),
    main.indexOf("ui.menu.offer(controlsPanel"))
  for (const field of ['invert','speed','view','fpFov','fpSensitivity','fpBob',
      'fpMotionBlur','fpCameraFlip','reducedShake'])
    assert(camera.includes('get '+field+'()'),field+' is wired to its setting')
})

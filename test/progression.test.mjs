import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  MAX_LEVEL,xpForLevel,levelForXp,levelProgress,titleForLevel,
  crimeXp,CRIME_XP,STYLE_XP,BACKPACK_XP,PHOTO_XP,DISTRICT_COMPLETE_XP,
  GADGET_UPGRADES,SUIT_UNLOCKS,unlockKeysForLevel,nextUnlock,unlocksBetween,
  DISTRICTS,districtsFor,districtAt,collectiblesFor,
  parseProgression,createProgression,progressionUnlockKeys,PROGRESSION_KEY,
} from '../src/progression.js'
import {createCombat,GADGETS,tripTrigger} from '../src/expansion/combat.js'
import {createProgress} from '../src/expansion/progress.js'
import {closet,asks} from '../src/game/closet.js'
import {outfits} from '../src/player/wardrobe.js'
import {places as sunsetPlaces} from '../src/game/routes/places/sunset.js'
import {places as manhattanPlaces} from '../src/game/routes/places/manhattan.js'
import {mapPlaces} from '../src/map-places.js'

const memStore = (initial=null) => {
  let value = initial
  return {getItem:() => value,setItem:(k,v) => { value = v },
    get value() { return value }}
}

test('level curve: monotonic, level 2 after one good crime, capped', () => {
  assert.equal(xpForLevel(1),0)
  for (let l = 2; l <= MAX_LEVEL; l++)
    assert.ok(xpForLevel(l) > xpForLevel(l-1), 'level '+l)
  assert.equal(levelForXp(0),1)
  assert.equal(levelForXp(xpForLevel(2)-1),1)
  assert.equal(levelForXp(xpForLevel(2)),2)
  assert.equal(levelForXp(10**9),MAX_LEVEL)
  const p = levelProgress(xpForLevel(5)+10)
  assert.equal(p.level,5); assert.equal(p.into,10)
  assert.ok(p.fraction > 0 && p.fraction < 1)
  assert.equal(levelProgress(10**9).fraction,1)
  assert.equal(titleForLevel(1),'Friendly Neighbourhood')
  assert.equal(titleForLevel(MAX_LEVEL),'Legend of the City')
})

test('crime XP scales with crime type and style rank', () => {
  assert.ok(CRIME_XP.hideout > CRIME_XP.armsDeal)
  assert.ok(CRIME_XP.armsDeal > CRIME_XP.witness)
  assert.ok(CRIME_XP.witness > CRIME_XP.robbery,
    'defend pays over robbery: same count, but failable')
  assert.ok(CRIME_XP.robbery > CRIME_XP.mugging)
  assert.equal(crimeXp('mugging','D'),CRIME_XP.mugging)
  assert.equal(crimeXp('hideout','SSS'),CRIME_XP.hideout+STYLE_XP.SSS)
  assert.ok(crimeXp('robbery','S') > crimeXp('robbery','B'))
  assert.equal(crimeXp('bogus','bogus'),CRIME_XP.mugging)
  assert.equal(crimeXp('mugging','D',true),CRIME_XP.mugging+15)
})

test('gadget upgrades apply by level over the base table', () => {
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  assert.deepEqual(prog.gadgetStats(GADGETS).impact,{...GADGETS.impact})
  prog._setXp(xpForLevel(3))
  let stats = prog.gadgetStats(GADGETS)
  assert.equal(stats.impact.max,GADGETS.impact.max+1)
  assert.ok(stats.impact.regen < GADGETS.impact.regen)
  assert.equal(stats.trip.max,GADGETS.trip.max)
  prog._setXp(xpForLevel(MAX_LEVEL))
  stats = prog.gadgetStats(GADGETS)
  assert.equal(stats.impact.max,5)
  assert.equal(stats.trip.max,4)
  assert.ok(stats.impact.radius > GADGETS.impact.radius)
  assert.ok(stats.trip.radius > GADGETS.trip.radius)
  // Base table untouched.
  assert.equal(GADGETS.impact.max,3)
  assert.equal(nextUnlock(1).level,2)
  assert.equal(nextUnlock(MAX_LEVEL),null)
  assert.ok(unlocksBetween(1,4).some(u => u.kind === 'outfit'))
  assert.ok(GADGET_UPGRADES.every(u => u.label && u.level <= MAX_LEVEL))
})

test('suit unlock hooks: level keys, outfits exist, never Dev sets', () => {
  assert.deepEqual(unlockKeysForLevel(1),[])
  assert.deepEqual(unlockKeysForLevel(4),['lvl4'])
  assert.deepEqual(unlockKeysForLevel(9),['lvl4','lvl9'])
  for (const unlock of SUIT_UNLOCKS) {
    const set = outfits.find(o => o.id === unlock.outfit)
    assert.ok(set,unlock.outfit)
    assert.equal(set.unlock,unlock.key)
    assert.ok(!set.dev,unlock.outfit+' must not be Dev-only')
    assert.ok(asks[unlock.key],'closet says what '+unlock.key+' asks')
  }
  // No Dev-only set carries a progression unlock: levelling can
  // never reveal the A-Q variants, originals or Black Symbiote.
  for (const set of outfits)
    if (set.dev) assert.ok(!set.unlock || !set.unlock.startsWith('lvl'),set.id)
})

test('closet opens progression outfits only when earned; Dev stays Dev', () => {
  const store = {v:null,get(k) { return this.v },set(k,v) { this.v = v }}
  let earned = new Set()
  const c = closet({store,extraUnlocks:() => earned})
  const locked = c.list.find(o => o.set.id === 'night-patrol')
  assert.equal(locked.open,false)
  assert.match(locked.ask,/level 4/i)
  assert.equal(c.choose('night-patrol').locked,locked.ask)
  assert.notEqual(c.worn.id,'night-patrol')
  // Dev Mode alone does not grant it, and does not show in clean list.
  const dev = closet({store,devMode:() => true,extraUnlocks:() => earned})
  assert.equal(dev.list.find(o => o.set.id === 'night-patrol').open,false)
  assert.ok(dev.list.some(o => o.set.dev),'dev sets show in Dev Mode')
  assert.ok(!c.list.some(o => o.set.dev),'dev sets hidden clean')
  earned = new Set(['lvl4'])
  assert.equal(c.list.find(o => o.set.id === 'night-patrol').open,true)
  // And it reads as newly unlocked in the customizer until worn.
  assert.equal(c.list.find(o => o.set.id === 'night-patrol').fresh,true)
  assert.equal(c.choose('night-patrol').set.id,'night-patrol')
  // Progression keys are not written into the closet record.
  assert.ok(!JSON.parse(store.v).won.includes('lvl4'))
})

test('district anchors match the big-map place names', () => {
  for (const [city,places] of [['sunset',sunsetPlaces],
      ['manhattan',manhattanPlaces]]) {
    for (const d of districtsFor(city)) {
      const place = places.find(p => p[0] === d.name && p[3] === 'area')
      assert.ok(place,`${city} ${d.name} is a named area on the map`)
      assert.equal(place[1],d.x,d.name+' x')
      assert.equal(place[2],d.z,d.name+' z')
    }
  }
  assert.equal(districtAt('sunset',150,150).id,'downtown')
  assert.equal(districtAt('sunset',-726,1441).id,'mills')
  assert.equal(districtAt('manhattan',696,-221).id,'midtown')
  assert.equal(DISTRICTS.sunset.length,6)
  assert.ok(DISTRICTS.manhattan.length >= 12)
})

test('collectibles: stable, unique, per-district sets in both cities', () => {
  for (const city of ['sunset','manhattan']) {
    const items = collectiblesFor(city)
    assert.deepEqual(items,collectiblesFor(city),'seeded positions stable')
    assert.equal(new Set(items.map(i => i.id)).size,items.length)
    for (const d of districtsFor(city)) {
      const packs = items.filter(i => i.district === d.id && i.kind === 'backpack')
      const photos = items.filter(i => i.district === d.id && i.kind === 'photo')
      assert.ok(packs.length >= 2,d.name+' backpacks')
      assert.equal(photos.length,1,d.name+' one photo spot')
      for (const item of [...packs,photos[0]])
        assert.ok(Math.hypot(item.x-d.x,item.z-d.z) < 900,
          item.id+' near its district')
    }
  }
})

test('progression persists, validates, and tracks districts', () => {
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  const first = prog.crimeStopped({type:'robbery',styleRank:'A',x:150,z:150})
  assert.equal(first.district.id,'downtown')
  assert.equal(first.debut,true)
  assert.equal(first.xp,crimeXp('robbery','A',true))
  const second = prog.crimeStopped({type:'mugging',styleRank:'D',x:160,z:140})
  assert.equal(second.debut,false)
  assert.equal(prog.crimesIn('downtown'),2)
  assert.equal(prog.totalCrimes,2)
  assert.ok(store.value.includes('"xp"'))
  // Reload from the same store: everything survives.
  const again = createProgression({city:'sunset',store})
  assert.equal(again.xp,prog.xp)
  assert.equal(again.crimesIn('downtown'),2)
  assert.equal(again.level,prog.level)
  // Corrupt / hostile records degrade to a fresh start.
  assert.equal(parseProgression('not json').xp,0)
  assert.equal(parseProgression('{"xp":-5}').xp,0)
  assert.deepEqual(parseProgression('{"collected":[1,"a","a"]}').collected,['a'])
  assert.equal(progressionUnlockKeys(memStore()).size,0)
  const rich = memStore(JSON.stringify({xp:xpForLevel(9)}))
  assert.deepEqual([...progressionUnlockKeys(rich)].sort(),['lvl4','lvl9'])
})

test('backpacks/photos pay once; district set pays a bonus once', () => {
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  const items = collectiblesFor('sunset').filter(i => i.district === 'downtown')
  let bonus = null
  for (const item of items) {
    const result = item.kind === 'photo' ? prog.photo(item) : prog.collect(item)
    assert.ok(result,item.id)
    assert.equal(result.xp,item.kind === 'photo' ? PHOTO_XP : BACKPACK_XP)
    if (result.bonus) bonus = result.bonus
    // Second time pays nothing.
    assert.equal(item.kind === 'photo' ? prog.photo(item) : prog.collect(item),null)
  }
  assert.ok(bonus,'completing the set pays the district bonus')
  assert.equal(bonus.xp,DISTRICT_COMPLETE_XP)
  const row = prog.tracker().find(r => r.id === 'downtown')
  assert.equal(row.complete,true)
  assert.equal(row.backpacks,row.backpacksTotal)
  assert.equal(row.photo,true)
  // Level-ups are reported with their unlocks.
  const store2 = memStore()
  const prog2 = createProgression({city:'sunset',store:store2})
  prog2._setXp(xpForLevel(4)-BACKPACK_XP)
  const pack = collectiblesFor('sunset').find(i => i.kind === 'backpack')
  const result = prog2.collect(pack)
  assert.deepEqual(result.levelUps,[4])
  assert.ok(result.unlocks.some(u => u.outfit === 'night-patrol'))
})

test('combat pays crime XP through the hook and uses upgraded gadgets', () => {
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  prog._setXp(xpForLevel(5)) // impact 4 charges, trip 3
  const motor = {position:new T.Vector3(150,-19.05,150),
    velocity:new T.Vector3(),yaw:0,action:{mode:'ground'}}
  const ctx = {scene:new T.Scene(),camera:new T.PerspectiveCamera()}
  const stopped = []
  const combat = createCombat(ctx,{motor,settings:{},hurt:()=>{},
    gadgets:base => prog.gadgetStats(base),
    onCrimeStopped:info => { stopped.push(info)
      return prog.crimeStopped(info) }})
  assert.equal(combat.charges.impact,4)
  assert.equal(combat.charges.trip,3)
  assert.equal(combat.gadgetStats.impact.max,4)
  combat.spawnNow({x:150,y:-19.05,z:164},'robbery')
  assert.equal(combat.encounter.type,'robbery')
  combat.encounter.aggro = true
  // Clear both waves the direct way: down everyone, step, repeat.
  for (let wave = 0; wave < 4 && combat.encounter; wave++) {
    for (const e of combat.enemies) { e.hp = 0; e.state = 'down' }
    for (let i = 0; i < 120 && combat.encounter; i++)
      combat.step(1/60,motor.position,true)
    if (combat.encounter) combat.encounter.aggro = true
  }
  assert.equal(combat.encounter,null,'crime stopped')
  assert.equal(stopped.length,1)
  assert.equal(stopped[0].type,'robbery')
  assert.equal(prog.crimesIn('downtown'),1)
  assert.ok(prog.xp > xpForLevel(5),'XP paid')
  assert.match(combat.note,/XP/)
  // Refill at the upgraded maximum after a level-up.
  prog._setXp(xpForLevel(15))
  combat.refillGadgets()
  assert.equal(combat.charges.impact,5)
  // Trip radius upgrade reaches the trigger test.
  const mine = {x1:-1.7,z1:0,x2:1.7,z2:0,y:0}
  const e = {hp:10,state:'chase',x:0,z:2.8,y:0}
  assert.equal(tripTrigger(e,mine),false)
  assert.equal(tripTrigger(e,mine,3.2),true)
})

test('progress world: items snap to roofs, collect + photo by standing', () => {
  const store = memStore()
  // Fake city: one big roof under everything.
  const roof = {dynamic:false,roof:true,player:true,tag:'building',
    minX:-3000,maxX:3000,minZ:-3000,maxZ:3000,maxY:20}
  const motor = {position:new T.Vector3(150,20.2,150),
    velocity:new T.Vector3(),yaw:0,action:{mode:'ground'},
    geo:{query:(x0,z0,x1,z1,out) => { out.length = 0; out.push(roof); return out }}}
  const ctx = {scene:new T.Scene(),island:false}
  const progress = createProgress(ctx,{motor})
  assert.equal(progress.city,'sunset')
  assert.ok(progress.items.length >= 24)
  assert.ok(progress.items.every(i => i.y === 20),'snapped onto the roof')
  assert.ok(mapPlaces().some(p => p.kind === 'backpack'),'backpacks on maps')
  assert.ok(mapPlaces().some(p => p.kind === 'photo'),'photo spots on maps')
  progress.revealed = true
  // Walk onto a backpack: collected, XP paid, marker cleared.
  const pack = progress.items.find(i => i.kind === 'backpack' && !i.done)
  motor.position.set(pack.x,pack.y+.2,pack.z)
  progress.step(1/60,motor.position,true)
  assert.equal(pack.done,true)
  assert.ok(progress.progression.xp >= BACKPACK_XP)
  assert.ok(!mapPlaces().some(p => p.name === pack.name))
  // Running through a photo ring does not take the photo; standing
  // in it for a second does.
  const photo = progress.items.find(i => i.kind === 'photo' && !i.done)
  motor.position.set(photo.x,photo.y+.2,photo.z)
  motor.velocity.set(9,0,0)
  for (let i = 0; i < 70; i++) progress.step(1/60,motor.position,true)
  assert.equal(photo.done,false,'hold still means it')
  motor.velocity.set(0,0,0)
  for (let i = 0; i < 70; i++) progress.step(1/60,motor.position,true)
  assert.equal(photo.done,true)
  assert.ok(progress.progression.isPhotoDone(photo.id))
  // District tracker reflects both.
  const rows = progress.tracker()
  assert.equal(rows.length,6)
  assert.ok(rows.reduce((n,r) => n+r.backpacks,0) >= 1)
  assert.ok(rows.some(r => r.photo))
})

// One Sound switch: the effects and the radio on and off together, kept in
// one setting, and a browser that muted either of the two old switches
// starts muted. The radio's switch (M) turns the radio alone off and on.
import test from 'node:test'
import assert from 'node:assert/strict'

function storage(entries={}) {
  const map = new Map(Object.entries(entries))
  return {getItem:k=>map.has(k)?map.get(k):null, setItem:(k,v)=>map.set(k,String(v)), removeItem:k=>map.delete(k), map}
}

async function sound(entries) {
  const before = {localStorage:globalThis.localStorage, document:globalThis.document}
  const store = storage(entries)
  globalThis.localStorage = store
  globalThis.document = {hidden:false, addEventListener(){}}
  try {
    const {createSound} = await import('../src/sound.js')
    return {sound:createSound(), store, restore:()=>Object.assign(globalThis,before)}
  } catch (e) { Object.assign(globalThis,before); throw e }
}

test('sound starts on, and one switch turns it off and on, kept in one setting',async()=>{
  const {sound:s, store, restore} = await sound()
  try {
    assert.equal(s.on,true)
    s.toggle()
    assert.equal(s.on,false)
    assert.deepEqual([...store.map],[['swing-sound','off']])
    s.toggle()
    assert.equal(s.on,true)
    assert.equal(store.map.size,0)
  } finally { restore() }
})

test('a browser that muted the sound or the music starts muted',async()=>{
  for (const entries of [{'swing-sound':'off'},{'swing-music':'off'},{'swing-sound':'off','swing-music':'off'}]) {
    const {sound:s, store, restore} = await sound(entries)
    try {
      assert.equal(s.on,false,JSON.stringify(entries))
      // Turned on again, the old music setting goes with it.
      s.toggle()
      assert.equal(s.on,true)
      assert.equal(store.map.size,0)
    } finally { restore() }
  }
})

test('M and the radio switch turn off the radio alone, and the browser keeps it',async()=>{
  const {sound:s, store, restore} = await sound()
  try {
    assert.equal(s.music,true)
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,false])
    assert.deepEqual([...store.map],[['swing-tune','off']])
    // The Sound switch leaves the radio off.
    s.toggle()
    s.toggle()
    assert.deepEqual([s.on,s.music],[true,false])
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,true])
    assert.equal(store.map.size,0)
  } finally { restore() }
})

test('a browser starts with the radio as it was left, and asking for it turns the sound on',async()=>{
  const {sound:s, store, restore} = await sound({'swing-tune':'off'})
  try {
    assert.deepEqual([s.on,s.music],[true,false])
    s.toggle()
    assert.deepEqual([s.on,s.music],[false,false])
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,true])
    assert.equal(store.map.size,0)
  } finally { restore() }
})

test('first person hears wind, rope and web at the ear, under a ceiling',async()=>{
  const {createScene}=await import('../src/sound/scene.js')
  // Collect the loudest level submitted per cue id over a short
  // scripted sequence, third person against first.
  const levels=(fp,script)=>{
    const cue=createScene(),loudest=new Map()
    for(const state of script)
      cue({x:0,y:60,z:0,yaw:0,wind:.5,hand:1,fp,...state},
        (id,name,at,rate,loop,left,right)=>{
          const level=Math.hypot(left,right)
          if(level>(loudest.get(id)??0))loudest.set(id,level)
        })
    return loudest
  }
  // A full-plunge swing catch: cast transients plus the continuous
  // wind/tension layers under load.
  const swing=[
    {t:1,mode:'air',speed:108,vy:-40,age:1},
    {t:1.016,mode:'swing',speed:108,vy:-40,age:0,tension:1},
    {t:1.07,mode:'swing',speed:108,vy:-92,age:.054,tension:1}]
  const tp=levels(0,swing),fp=levels(1,swing)
  const ratio=id=>fp.get(id)/tp.get(id)
  for(const id of ['windL','windR','pull','pressure','shear'])
    assert(Math.abs(ratio(id)-1.5)<.02,id+' at the ear: '+ratio(id))
  // Casts are boosted less: snap/spool/whip peak near -3dB in the
  // sheet and overlap, so 1.5x could sum past full scale.
  const casts=[...fp.keys()].filter(id=>/^(snap|spool|whip)/.test(id))
  assert(casts.length>=3,'cast trio submitted: '+casts)
  for(const id of casts){
    assert(Math.abs(ratio(id)-1.3)<.02,id+' cast boost: '+ratio(id))
    assert(fp.get(id)<=.75,id+' under the ceiling: '+fp.get(id))
  }
  // Ambient city wind is not the body: no proximity boost.
  assert(Math.abs(ratio('gust')-1)<.02,'gust unboosted: '+ratio('gust'))
  // A point cast (web thrown flat) is a web sound too.
  const point=[
    {t:1,mode:'air',speed:60,vy:0,age:1,act:null},
    {t:1.016,mode:'air',speed:60,vy:0,age:1.016,act:'point'},
    {t:1.06,mode:'air',speed:60,vy:0,age:1.06,act:'point'}]
  const pTp=levels(0,point),pFp=levels(1,point)
  const snaps=[...pFp.keys()].filter(id=>id.startsWith('snap'))
  assert(snaps.length>=1,'point snap submitted')
  for(const id of snaps)
    assert(Math.abs(pFp.get(id)/pTp.get(id)-1.3)<.02,
      id+' point cast boost: '+pFp.get(id)/pTp.get(id))
})

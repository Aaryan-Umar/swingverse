// The master limiter: the music and effects levels run through one
// DynamicsCompressor before the master gain, so a cast over full wind
// and the score cannot sum past full scale, while muting and the
// master fade stay last and silence everything. Wiring only: what it
// sounds like is for a listener, not this graph.
import test from 'node:test'
import assert from 'node:assert/strict'
import {fakeAudio,settle} from './audio.mjs'

async function page(options={}){
  const audio=fakeAudio(options), restore=audio.install()
  const storage=globalThis.localStorage
  globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}}
  const {createSound}=await import('../src/sound.js')
  let t=0
  return {audio,createSound,
    frame(sound){
      t+=.05
      if(audio.ctx)audio.ctx.currentTime+=.05
      sound.update({t,x:0,y:60,z:0,mode:'air',age:1,speed:40,peak:0,paused:false})
    },
    // The master gains made so far: the only gains into the destination.
    masters:()=>audio.gains.filter(g=>g.out===audio.ctx.destination),
    // The two mix levels feeding a node, music first (its level starts
    // at 0 until the score is chosen, the effects at 1).
    levels:into=>audio.gains.filter(g=>g.out===into)
      .sort((a,b)=>a.gain.value-b.gain.value),
    close(){globalThis.localStorage=storage;restore()}}
}

test('both mix levels run through one limiter into the master gain, and nothing bypasses it',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    assert.equal(p.audio.limiters.length,0,'A limiter was made before any tap')
    assert.equal(sound.start(),true)
    assert.equal(p.audio.limiters.length,0,'A limiter was made before anything sounded')
    p.frame(sound)
    assert.equal(p.audio.limiters.length,1)
    const [limiter]=p.audio.limiters, [master]=p.masters()
    assert.equal(p.masters().length,1)
    assert.equal(limiter.out,master,'The limiter does not feed the master gain')
    // Conservative: only peaks over -2 dB are held, at 20:1, fast
    // enough for a cast transient, released over 150 ms.
    assert.deepEqual(
      [limiter.threshold.value,limiter.knee.value,limiter.ratio.value,
       limiter.attack.value,limiter.release.value],
      [-2,0,20,.002,.15])
    const [music,effects]=p.levels(limiter)
    assert.deepEqual([music.gain.value,effects.gain.value],[0,1])
    assert.equal(p.levels(limiter).length,2,'A mix level bypasses the limiter')
    assert.deepEqual(p.audio.gains.filter(g=>g.out===master),[],
      'A gain feeds the master directly, around the limiter')
    // Every voice reaches a channel pair, and each pair its level.
    assert(p.audio.started.length>0,'Nothing sounded')
    for(const source of p.audio.started){
      assert.equal(source.out.kind,'gain')
      assert.equal(source.out.out.kind,'merger')
      assert([music,effects].includes(source.out.out.out),
        'A voice does not reach a mix level')
    }
    for(const pair of p.audio.mergers)
      assert([music,effects].includes(pair.out),'A pair does not reach a mix level')
    // The master fade is unchanged: from silence up to full.
    assert.equal(master.gain.value,0)
    assert.equal(master.gain.target,1)
  }finally{p.close()}
})

test('muting silences both levels and the master, and unmuting builds a fresh limited chain',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    sound.start()
    p.frame(sound)
    const [first]=p.audio.limiters, [master]=p.masters()
    const [music,effects]=p.levels(first)
    // The score chosen, the music level is up; the radio switch alone
    // brings it back down and leaves the effects and limiter alone.
    sound.soundtrack(true)
    assert.deepEqual([music.gain.target,effects.gain.target],[1,1])
    sound.toggleMusic()
    assert.deepEqual([music.gain.target,effects.gain.target],[0,1])
    assert.equal(p.audio.limiters.length,1)
    // The Sound switch: both levels and the master gain go to zero,
    // the voices are stopped, and the old master is disconnected.
    sound.set(false)
    assert.deepEqual([music.gain.target,effects.gain.target],[0,0])
    assert.equal(master.gain.target,0,'Muting did not silence the master')
    for(const source of p.audio.started)
      assert(Number.isFinite(source.stopped),'A voice was left sounding')
    await new Promise(done=>setTimeout(done,170))
    assert.equal(master.disconnected,true,'The muted master stayed connected')
    // Back on, a new limiter and master are made and wired the same.
    sound.set(true)
    p.frame(sound)
    assert.equal(p.audio.limiters.length,2)
    const second=p.audio.limiters[1], masters=p.masters()
    assert.equal(masters.length,2)
    assert.equal(second.out,masters[1])
    assert.equal(second.threshold.value,-2)
    assert.equal(second.ratio.value,20)
    assert.deepEqual(p.levels(second).map(level=>level.gain.value),[0,1])
    assert.equal(masters[1].gain.target,1)
  }finally{p.close()}
})

test('a browser with no compressor gets the mix as it was, and muting still works',async()=>{
  const p=await page({compressor:false})
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    assert.equal(sound.start(),true)
    p.frame(sound)
    assert.equal(p.audio.limiters.length,0)
    const [master]=p.masters()
    assert.equal(p.levels(master).length,2,'The levels do not feed the master')
    assert(p.audio.started.length>0,'Nothing sounded')
    sound.set(false)
    assert.equal(master.gain.target,0)
  }finally{p.close()}
})

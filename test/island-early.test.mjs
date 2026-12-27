import test from 'node:test'
import assert from 'node:assert/strict'
import {pool,keyOf,hiring,regrowth} from '../src/island/pool.js'
import {earlyMode,androidPhone,arms} from '../src/island/perf/early.js'
import {gate} from '../src/gate.js'

// Workers the test answers by hand: each keeps the messages it was sent.
function crew() {
  const made = []
  const make = () => {
    const w = {sent:[],ended:false,postMessage(m) { this.sent.push(m) },terminate() { this.ended = true }}
    made.push(w)
    return w
  }
  // The worker's answer to its last job: parts first, then the end.
  const answer = (w,data) => w.onmessage({data:{id:w.sent.at(-1).id,...data}})
  return {made,make,answer}
}
const tick = () => new Promise(resolve => setTimeout(resolve))

test('a job asked ahead is taken over by the same message, its parts before and after in order',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'far',url:'far.bin',regions:[[0,8,0,8]]},{pin:0})
  assert.equal(made[0].sent.length,1,'sent to the worker at once')
  answer(made[0],{part:true,n:1})
  answer(made[0],{part:true,n:2})
  const parts = []
  // The same message, its keys in another order.
  const taken = shop.run({regions:[[0,8,0,8]],url:'far.bin',kind:'far'},{part:d => parts.push(d.n)})
  assert.deepEqual(parts,[1,2],'the parts that came before, handed on at once')
  answer(made[0],{part:true,n:3})
  answer(made[0],{done:true})
  assert.equal((await taken).done,true)
  assert.deepEqual(parts,[1,2,3])
  assert.equal(made[0].sent.length,1,'never asked twice')
})

test('a job asked ahead that has already ended is taken over with its answer',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'base',url:'base.bin'})
  answer(made[0],{parcel:'land'})
  await tick()
  assert.equal((await shop.run({kind:'base',url:'base.bin'})).parcel,'land')
  assert.equal(made[0].sent.length,1)
})

test('an early job that failed before sending anything is asked again when taken over',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'tile',url:'t0_0.bin'})
  answer(made[0],{error:'network'})
  await tick()
  const taken = shop.run({kind:'tile',url:'t0_0.bin'})
  await tick()
  assert.equal(made[0].sent.length,2,'asked again')
  answer(made[0],{parcel:'tile'})
  assert.equal((await taken).parcel,'tile')
})

test('an early job that failed after sending parts fails for whoever takes it over',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'far',url:'far.bin'})
  answer(made[0],{part:true,n:1})
  answer(made[0],{error:'broken'})
  await tick()
  const parts = []
  await assert.rejects(shop.run({kind:'far',url:'far.bin'},{part:d => parts.push(d.n)}),/broken/)
  assert.deepEqual(parts,[1])
  assert.equal(made[0].sent.length,1)
})

test('jobs asked ahead and never asked for are let go; a message that differs is not taken over',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'tile',url:'a.bin'},{priority:() => 1})
  shop.ahead({kind:'tile',url:'b.bin'},{priority:() => 2})
  shop.ahead({kind:'tile',url:'b.bin'},{priority:() => 2})
  assert.equal(made[0].sent.length,1,'one worker: one job at a time')
  assert.equal(shop.pending(),2,'the same message asked ahead twice is one job')
  // Not the same message: a job of its own.
  const other = shop.run({kind:'tile',url:'a.bin',detail:'mid'},{priority:() => 0})
  assert.equal(shop.pending(),3)
  shop.forget()
  assert.equal(shop.pending(),2,'the queued early job is dropped; the one under way runs out')
  answer(made[0],{parcel:'a'})
  assert.equal(made[0].sent.at(-1).detail,'mid')
  answer(made[0],{parcel:'mid'})
  assert.equal((await other).parcel,'mid')
  // After forget, the same message is a job of its own again.
  const again = shop.run({kind:'tile',url:'b.bin'})
  assert.equal(made[0].sent.at(-1).url,'b.bin')
  answer(made[0],{parcel:'b'})
  assert.equal((await again).parcel,'b')
})

test('closing the workers ends every job and lets every worker go',async () => {
  const {made,make} = crew()
  const shop = pool(2,1,make)
  shop.ahead({kind:'far',url:'far.bin'},{pin:0})
  const queued = shop.run({kind:'tile',url:'a.bin'})
  shop.close()
  await assert.rejects(queued,/closed/)
  assert.equal(made.every(w => w.ended),true)
  assert.equal(shop.size,0)
  assert.equal(shop.pending(),0)
})

test('a pool notes when a worker has started',() => {
  const {made,make} = crew()
  const shop = pool(1,1,make)
  assert.equal(shop.started,false)
  made[0].onmessage({data:{ready:true}})
  assert.equal(shop.started,true)
})

test('a message is the same whatever the order of its keys; an array keeps its order',() => {
  assert.equal(keyOf({a:1,b:{c:2,d:[3,{e:4,f:5}]}}),keyOf({b:{d:[3,{f:5,e:4}],c:2},a:1}))
  assert.notEqual(keyOf({a:[1,2]}),keyOf({a:[2,1]}))
  assert.equal(keyOf({kind:'tile',id:7},'id'),keyOf({kind:'tile'}))
  assert.notEqual(keyOf({kind:'tile',grid:{id:7}},'id'),keyOf({kind:'tile',grid:{}}),'only the message\'s own key is left out')
})

test('Android phones start the island\'s workers early; elsewhere half of pages do, counted',() => {
  for (const chance of [.2,.9]) assert.deepEqual(earlyMode(null,true,false,chance),{on:true,drawn:false},'settled: uncounted')
  assert.deepEqual(earlyMode(null,false,false,.2),{on:true,drawn:true})
  assert.deepEqual(earlyMode(null,false,false,.7),{on:false,drawn:true})
  for (const asked of arms) for (const android of [true,false]) for (const proof of [true,false])
    assert.deepEqual(earlyMode(asked,android,proof,.2),{on:asked === 'on',drawn:false},'asked: uncounted')
  assert.deepEqual(earlyMode('sideways',true,true,.2),{on:false,drawn:false},'a capture takes off')
  assert.deepEqual(earlyMode(null,false,true),{on:false,drawn:false})
})

test('an Android phone is told from a tablet, an iPhone and a computer with a touch screen',() => {
  const pixel = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1'
  assert.equal(androidPhone({agent:pixel,coarse:true,width:412,height:915}),true)
  assert.equal(androidPhone({agent:pixel,coarse:true,width:915,height:412}),true,'on its side')
  assert.equal(androidPhone({agent:pixel,coarse:true,width:800,height:1280}),false,'a tablet')
  assert.equal(androidPhone({agent:pixel,coarse:false,width:412,height:915}),false,'a mouse')
  assert.equal(androidPhone({agent:iphone,coarse:true,width:393,height:852}),false)
  assert.equal(androidPhone({agent:undefined,coarse:true,width:393,height:852}),false)
})

test('workers hired early are handed to a build of their tier that wants them, else let go',() => {
  const made = []
  const staff = low => { const shop = {low,closed:false,close() { this.closed = true }}; made.push(shop); return shop }
  const a = hiring(staff)
  a.hire(true)
  a.hire(true)
  assert.equal(made.length,1,'hired once')
  assert.equal(a.take(true,true),made[0])
  assert.equal(made[0].closed,false)
  assert.equal(a.take(true,true),null,'handed over once')
  const b = hiring(staff)
  b.hire(false)
  assert.equal(b.take(true,true),null,'another tier')
  assert.equal(made[1].closed,true)
  const c = hiring(staff)
  c.hire(true)
  assert.equal(c.take(true,false),null,'a build that does not want them')
  assert.equal(made[2].closed,true)
  const d = hiring(staff)
  d.hire(false)
  d.dismiss()
  assert.equal(made[3].closed,true,'a build that never began')
  assert.equal(d.take(false,true),null)
  d.dismiss()
  assert.equal(hiring(staff).take(false,true),null,'none hired')
})

test('workers let go start again one at a time, a wait apart, and no more than asked',() => {
  // A phone's pool: two workers, one to load with, let go once loaded.
  const phone = () => {
    const {made,make} = crew()
    const shop = pool(2,1,make)
    assert.equal(shop.retire(),true)
    assert.equal(shop.size,0)
    return {made,shop}
  }
  const both = phone(), step = regrowth(both.shop,4000)
  assert.equal(step(1000),false,'the wait starts at the first call')
  assert.equal(step(4999),false)
  assert.equal(both.shop.size,0)
  assert.equal(step(5000),false,'one, and another to come')
  assert.equal(both.shop.size,1)
  assert.equal(step(8999),false)
  assert.equal(both.shop.size,1)
  assert.equal(step(9000),true,'both')
  assert.equal(both.shop.size,2)
  // Kept to one: done as soon as it has started, and no second after.
  const one = phone(), single = regrowth(one.shop,4000,1)
  assert.equal(single(0),false)
  assert.equal(single(4000),true)
  assert.equal(one.shop.size,1)
  assert.equal(single(60000),true)
  assert.equal(one.shop.size,1,'never a second')
  assert.equal(one.made.length,2,'the one it loaded with and the one in play')
})

test('workers kept because they had work are let go at the first step that finds them with none',() => {
  const busy = () => {
    const {made,make} = crew()
    const shop = pool(2,1,make)
    const job = shop.run({kind:'tile'})
    assert.equal(shop.retire(),false,'at work')
    return {made,shop,job,done:() => made[0].onmessage({data:{id:0}})}
  }
  const late = busy(), step = regrowth(late.shop,4000,Infinity,true)
  assert.equal(step(1000),false)
  assert.equal(late.shop.size,1,'still at work')
  late.done()
  assert.equal(step(3000),false)
  assert.equal(late.shop.size,0,'let go')
  assert.equal(step(6999),false,'the wait is counted from then')
  assert.equal(late.shop.size,0)
  assert.equal(step(7000),false)
  assert.equal(late.shop.size,1)
  assert.equal(step(11000),true)
  assert.equal(late.shop.size,2)
  assert.equal(late.made.length,3,'the one it loaded with and two fresh')
  // At work through the whole wait, it stays, and the second starts as it would have.
  const kept = busy(), on = regrowth(kept.shop,4000,Infinity,true)
  assert.equal(on(0),false)
  assert.equal(on(3999),false)
  assert.equal(kept.shop.size,1)
  assert.equal(on(4000),true)
  assert.equal(kept.shop.size,2)
  kept.done()
  assert.equal(kept.shop.size,2,'not let go later, in the middle of play')
  assert.equal(kept.made.length,2)
  // Told `grow` just before the workers are let go and before each is
  // started, and at no step before or between.
  const told = busy(), heard = [], sizes = []
  const tell = name => { heard.push(name); sizes.push(told.shop.size) }
  const each = regrowth(told.shop,4000,Infinity,true)
  assert.equal(each(1000,tell),false)
  assert.deepEqual(heard,[],'at work: nothing is let go')
  told.done()
  assert.equal(each(3000,tell),false)
  assert.deepEqual([heard,sizes],[['grow'],[1]],'before they are let go')
  assert.equal(each(6999,tell),false)
  assert.equal(heard.length,1)
  assert.equal(each(7000,tell),false)
  assert.deepEqual([heard,sizes],[['grow','grow'],[1,0]],'before one is started')
  assert.equal(each(11000,tell),true)
  assert.deepEqual([heard,sizes],[['grow','grow','grow'],[1,0,1]])
})

test('surplus workers idle are let go but one, which stays warm, and start again as work queues past it',async () => {
  const {made,make,answer} = crew()
  const shop = pool(3,3,make)
  assert.equal(shop.retire(1),true)
  assert.equal(shop.size,1,'one kept')
  assert.deepEqual(made.map(w => w.ended),[false,true,true],'worker 0, the far jobs are pinned to it, stays')
  // The first job goes to the warm worker at once; no worker is started for it.
  const first = shop.run({kind:'tile',n:1})
  assert.equal(made.length,3,'none started for the first job')
  assert.equal(made[0].sent.at(-1).n,1)
  // Work past the one kept starts fresh workers, one a job, up to the crew.
  const second = shop.run({kind:'tile',n:2})
  assert.equal(made.length,4,'one started for the second job')
  assert.equal(made[3].sent.at(-1).n,2,'and handed it at once')
  const third = shop.run({kind:'tile',n:3})
  assert.equal(made.length,5)
  assert.equal(shop.size,3,'the whole crew again')
  const fourth = shop.run({kind:'tile',n:4})
  assert.equal(made.length,5,'never past the crew: the fourth waits')
  assert.equal(shop.pending(),4)
  answer(made[0],{parcel:'a'})
  assert.equal(made[0].sent.at(-1).n,4,'the waiting job takes the worker that frees')
  answer(made[0],{parcel:'d'}); answer(made[3],{parcel:'b'}); answer(made[4],{parcel:'c'})
  assert.deepEqual((await Promise.all([first,second,third,fourth])).map(d => d.parcel),['a','b','c','d'])
  // Idle again, the surplus go again.
  assert.equal(shop.retire(1),true)
  assert.equal(shop.size,1)
  assert.deepEqual(made.map(w => w.ended),[false,true,true,true,true])
})

test('a job pinned to the kept worker, or held by its gate, starts no fresh worker',async () => {
  const {made,make,answer} = crew()
  const shop = pool(3,3,make)
  shop.retire(1)
  const far = shop.run({kind:'far',n:1},{pin:0})
  const far2 = shop.run({kind:'far',n:2},{pin:0})
  assert.equal(made.length,3,'pinned work waits for its own worker, however long the queue')
  assert.equal(shop.size,1)
  answer(made[0],{done:true})
  assert.equal(made[0].sent.at(-1).n,2)
  answer(made[0],{done:true})
  await Promise.all([far,far2])
  // A gated kind none has come of yet is built one at a time (pool.js,
  // blind): the second waits on the gate, not on a worker, so none starts.
  const room = gate(100)
  const gated = shop.run({kind:'tile',n:3},{gate:room})
  const waiting = shop.run({kind:'tile',n:4},{gate:room})
  assert.equal(made.length,3,'gate-held work starts no worker')
  answer(made[0],{bytes:10})
  assert.equal(made[0].sent.at(-1).n,4,'room in the gate: the kept worker takes it')
  answer(made[0],{bytes:10})
  await Promise.all([gated,waiting])
})

test('letting every worker go does not arm respawn, and surplus are not let go with work in hand',async () => {
  const {made,make,answer} = crew()
  // A phone's pool, let go after loading: its queue must not undo the
  // staggered regrowth by starting workers on its own.
  const phone = pool(2,1,make)
  assert.equal(phone.retire(),true)
  const queued = phone.run({kind:'tile',n:1})
  assert.equal(phone.size,0,'jobs wait for grow(), as before')
  assert.equal(made.length,1)
  phone.grow(true)
  assert.equal(made[1].sent.at(-1).n,1)
  answer(made[1],{parcel:'a'})
  await queued
  // Busy or queued: retire(keep) lets nobody go.
  const busy = pool(3,3,make)
  const job = busy.run({kind:'tile',n:2})
  assert.equal(busy.retire(1),false,'at work')
  assert.equal(busy.size,3)
  answer(made.at(-3),{parcel:'b'})
  await job
  assert.equal(busy.retire(1),true,'idle: the surplus go')
  assert.equal(busy.size,1)
})

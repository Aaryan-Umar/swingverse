import assert from 'node:assert/strict'
import test from 'node:test'
import {perf,createSliceQueue,stableLights,warmPrograms,warmTextures,warmFirstSight,prefetch,watchLongTasks,HITCH_MS,FREEZE_MS,SLICE_MS} from '../src/perf.js'
import {FRAME_BUDGET} from '../src/budget.js'
import {bytesFromBase64} from '../src/load.js'
import {createQuality,createGovernor} from '../src/quality.js'

// A freeze is one long frame, not a low rate. These cover the tools that
// keep work out of frames: sliced idle work, a light count that never
// changes (three.js recompiles every lit material when it does), chunked
// base64 for lazy asset chunks, and a governor that does not answer a
// freeze with a resize of its own.

test('idle work runs in slices, dedupes by key, and continues cut-up jobs',async()=>{
  let clock=0
  const scheduled=[]
  const queue=createSliceQueue({sliceMs:4,clock:()=>clock,
    schedule:fn=>scheduled.push(fn)})
  const order=[]
  // One job in three pieces, each piece costing 3 ms of the 4 ms slice.
  let pieces=0
  const cut=()=>{order.push('piece'+pieces);clock+=3;return ++pieces<3?cut:pieces}
  const a=queue.enqueue('a',cut)
  const again=queue.enqueue('a',()=>{throw new Error('ran twice')})
  assert.equal(a,again,'the same key is the same work')
  const b=queue.enqueue('b',()=>{order.push('b');return 2})
  // Nothing runs until the scheduler yields: enqueueing is free.
  assert.deepEqual(order,[])
  while(scheduled.length)scheduled.shift()()
  assert.equal(await a,3)
  assert.equal(await b,2)
  assert.deepEqual(order,['piece0','piece1','piece2','b'])
  assert.equal(queue.pending,0)
  // A failing job rejects its promise and does not jam the queue.
  const bad=queue.enqueue('bad',()=>{throw new Error('no')})
  const after=queue.enqueue('after',()=>7)
  while(scheduled.length)scheduled.shift()()
  await assert.rejects(bad,/no/)
  assert.equal(await after,7)
})

test('a light pool never changes size or visibility, only intensity',()=>{
  const made=[]
  const parent={added:[],add(o){this.added.push(o)}}
  const pool=stableLights(()=>{
    const light={visible:false,intensity:99,
      position:{set(x,y,z){this.at=[x,y,z]}},
      color:{set(c){this.value=c}},
      target:{position:{set(x,y,z){this.at=[x,y,z]}}}}
    made.push(light)
    return light
  },3,parent)
  assert.equal(pool.count,3)
  assert(parent.added.length>=3,'lights and targets join the scene once')
  for(const light of made){
    assert.equal(light.visible,true,'always visible: the count is constant')
    assert.equal(light.intensity,0,'dark until placed')
  }
  // More places than lights: the nearest three win, the rest wait.
  pool.set([
    {x:1,y:2,z:3,intensity:50,color:0xff0000,distance:40,decay:1.6,tx:4,ty:0,tz:6},
    {x:7,y:8,z:9,intensity:30},
    {x:0,y:0,z:0,intensity:10},
    {x:99,y:99,z:99,intensity:99}
  ])
  assert.deepEqual(made[0].position.at,[1,2,3])
  assert.deepEqual(made[0].target.position.at,[4,0,6])
  assert.equal(made[0].intensity,50)
  assert.equal(made[2].intensity,10)
  // Fewer places: the spare lights go dark in place, never invisible.
  pool.set([{x:5,y:5,z:5,intensity:20}])
  assert.deepEqual(made.map(l=>l.intensity),[20,0,0])
  assert(made.every(l=>l.visible))
  pool.dark()
  assert(made.every(l=>l.intensity===0&&l.visible))
})

test('hitches are counted apart from the frame rate',()=>{
  const before=perf.hitchStats()
  assert.equal(perf.frameDone(1/60,4),false)
  assert.equal(perf.frameDone((HITCH_MS+10)/1000,55),true)
  assert.equal(perf.frameDone((FREEZE_MS+50)/1000,240),true)
  const after=perf.hitchStats()
  assert.equal(after.frames-before.frames,3)
  assert.equal(after.hitches-before.hitches,2)
  assert.equal(after.freezes-before.freezes,1)
  assert(after.worst>=FREEZE_MS+50)
  assert.equal(after.recent[0].ms,FREEZE_MS+50)
  assert.equal(after.recent[0].cpuMs,240)
})

test('base64 chunks decode to the same bytes, sliced when large',async()=>{
  for(const size of [0,1,2,3,100,65535,300001,1048577]){
    const source=Buffer.alloc(size)
    for(let i=0;i<size;i++)source[i]=(i*31+7)%256
    const text=source.toString('base64')
    // As one string and as the lines a generated chunk exports.
    assert.deepEqual(Buffer.from(await bytesFromBase64(text,`t${size}`)),source,`size ${size}`)
    const lines=text.match(/.{1,76}/g)??[]
    assert.deepEqual(Buffer.from(await bytesFromBase64(lines,`l${size}`)),source,`lines ${size}`)
  }
})

test('warming compiles and uploads ahead of first sight',async()=>{
  const calls=[]
  const renderer={
    compileAsync:(scene,camera)=>{calls.push(['compile',scene,camera]);return Promise.resolve()},
    initTexture:t=>calls.push(['texture',t.id])
  }
  const shared={isTexture:true,id:1,image:{}},texture=id=>({isTexture:true,id,image:{}})
  const root={uuid:'root',traverse(fn){
    fn({material:{map:shared,normalMap:texture(2)}})
    fn({material:[{map:shared},{uniforms:{u:{value:texture(3)}}}]})
    fn({})
  }}
  assert.equal(await warmPrograms(renderer,'scene','camera'),true)
  assert.equal(await warmTextures(renderer,root,'warm-test'),3,'each texture once')
  assert.deepEqual(calls[0],['compile','scene','camera'])
  assert.deepEqual(calls.slice(1).map(c=>c[1]).sort(),[1,2,3])
  assert.equal(await warmPrograms(null,null,null),false)
  assert.equal(await warmTextures(null,null),0)
})

test('a freeze and its catch-up do not make the governor shed or resize',()=>{
  const quality=createQuality({tier:'high'})
  let clock=0,resizes=0
  const governor=createGovernor(quality,{now:()=>clock*1000})
  governor.fit(.6)
  // A steady 60, then a 300 ms freeze every two seconds followed by
  // heavy catch-up frames: none of it is the governor's to fix.
  for(let t=0;t<30;t+=1/60){
    clock=t
    const phase=t%2
    const dt=phase<1/60?.3:phase<.25?.05:1/60
    const cpu=phase<.25?45:3
    if(governor.frame(dt,cpu))resizes++
  }
  assert.equal(resizes,0)
  assert.equal(quality.level,0)
  assert.equal(quality.scale,1)
  assert.equal(quality.effort,0)
})

test('the frame budget is one set of numbers, shared',()=>{
  assert.equal(SLICE_MS,FRAME_BUDGET.sliceMs)
  assert.equal(HITCH_MS,FRAME_BUDGET.hitchMs)
  assert.equal(FREEZE_MS,FRAME_BUDGET.freezeMs)
  assert(FRAME_BUDGET.sliceMs<HITCH_MS&&HITCH_MS<FREEZE_MS)
})

test('prefetch loads a chunk once, at idle, and frees the key on failure',async()=>{
  let loads=0
  const loader=async()=>{loads++;return 'chunk'}
  const [a,b]=await Promise.all([prefetch('chunk-a',loader),prefetch('chunk-a',loader)])
  assert.equal(a,'chunk');assert.equal(b,'chunk');assert.equal(loads,1)
  await assert.rejects(prefetch('chunk-b',async()=>{throw new Error('offline')}),/offline/)
  assert.equal(await prefetch('chunk-b',loader),'chunk','a failed prefetch can be retried')
})

test('warmFirstSight uploads then compiles',async()=>{
  const calls=[]
  const renderer={compileAsync:async()=>calls.push('compile'),
    initTexture:t=>calls.push('texture'+t.id)}
  const root={uuid:'sight',traverse:fn=>fn({material:{map:{isTexture:true,id:1,image:{}}}})}
  assert.deepEqual(await warmFirstSight(renderer,root,{},'sight'),
    {uploaded:1,compiled:true})
  assert.deepEqual(calls,['texture1','compile'])
})

test('long tasks join the hitch ring once, with attribution',()=>{
  const before=perf.hitchStats()
  let callback
  class FakeObserver{
    constructor(fn){callback=fn}
    observe(){}
    disconnect(){}
  }
  const stop=watchLongTasks(FakeObserver)
  callback({getEntries:()=>[
    {duration:30,startTime:0},
    {duration:320,startTime:performance.now()+10000,
      attribution:[{name:'script'}]}
  ]})
  stop()
  const after=perf.hitchStats()
  assert.equal(after.hitches-before.hitches,1,'only the long one, once')
  assert.equal(after.frames,before.frames,'a long task is not a frame')
  assert.equal(perf.spans['longtask:script'],320)
})

test('an urgent enqueue jumps preloads, including its own preload',async()=>{
  const scheduled=[],order=[]
  const queue=createSliceQueue({sliceMs:0,clock:()=>0,schedule:fn=>scheduled.push(fn)})
  const slow=queue.enqueue('slow',()=>{order.push('slow')})
  const wanted=queue.enqueue('wanted',()=>{order.push('wanted')})
  queue.enqueue('other',()=>{order.push('other')})
  // The preload of 'wanted' is now needed: it moves ahead of 'slow'.
  assert.equal(queue.enqueue('wanted',()=>{},true),wanted)
  while(scheduled.length)scheduled.shift()()
  await Promise.all([slow,wanted])
  assert.equal(order[0],'wanted')
})

test('buildStaggered builds everything, yielding between builds',async()=>{
  const {buildStaggered}=await import('../src/perf.js')
  const built=[],seen=[]
  const done=buildStaggered('spawn-test',5,i=>built.push(i),i=>seen.push(i))
  assert.deepEqual(built,[],'nothing built inside the asking frame')
  assert.equal(await done,5)
  assert.deepEqual(built,[0,1,2,3,4])
  assert.deepEqual(seen,[0,1,2,3,4])
})

test('a light pool lights the nearest places',()=>{
  const pool=stableLights(()=>({visible:false,intensity:0,
    position:{set(x,y,z){this.at=[x,y,z]}},color:{set(){}}}),2)
  pool.setNearest([
    {x:100,y:0,z:0,intensity:1},{x:3,y:0,z:4,intensity:2},
    {x:1,y:0,z:0,intensity:3}],0,0)
  assert.deepEqual(pool.lights.map(l=>l.intensity),[3,2])
})

test('warmGeometry sends each geometry once, drawing nothing',async()=>{
  const {warmGeometry}=await import('../src/load.js')
  const rendered=[]
  const renderer={sortObjects:true,autoClear:true,
    getRenderTarget:()=>null,setRenderTarget(){},
    render:pass=>rendered.push(pass.children.length)}
  const geometry={id:1},other={id:2}
  const root={uuid:'geo',traverse(fn){
    fn({isMesh:true,geometry});fn({isMesh:true,geometry});fn({isMesh:true,geometry:other});fn({})
  }}
  assert.equal(await warmGeometry(renderer,root,'geo-test'),2)
  assert.deepEqual(rendered,[2])
  assert.equal(renderer.sortObjects,true,'renderer state restored')
  assert.equal(await warmGeometry(null,null),0)
})

// The adoption target for stableLights: no system toggles a light's
// visibility by distance, because each toggle recompiles every lit
// material. Todo until subway/interiors/helicopter move to a shared pool;
// the scan then becomes a hard assertion by dropping {todo:true}.
test('no light visibility is toggled by distance',async()=>{
  const {readFileSync,readdirSync}=await import('node:fs')
  const offenders=[]
  for(const file of readdirSync(new URL('../src/expansion',import.meta.url))){
    if(!file.endsWith('.js')||file==='subway-assets.js')continue
    const text=readFileSync(new URL('../src/expansion/'+file,import.meta.url),'utf8')
    for(const [i,line] of text.split('\n').entries())
      if(/(light|spot|glow|ambient)\.visible\s*=/i.test(line)&&
         !/visible\s*=\s*(false|true)\b/.test(line))
        offenders.push(`${file}:${i+1}`)
  }
  assert.deepEqual(offenders,[])
})

test('idle slices grow only with real idle time',async()=>{
  let clock=0
  const scheduled=[]
  const queue=createSliceQueue({sliceMs:4,clock:()=>clock,
    schedule:fn=>scheduled.push(fn)})
  let pieces=0
  const cut=()=>{clock+=3;return ++pieces<6?cut:pieces}
  const done=queue.enqueue('idle-cut',cut)
  // First slice: 12 ms of idle time, so four 3 ms pieces run.
  scheduled.shift()({timeRemaining:()=>12})
  assert.equal(pieces,4)
  // Next: no idle time promised, the 4 ms frame slice applies.
  scheduled.shift()()
  assert.equal(pieces,6)
  assert.equal(await done,6)
})

test('warmGroup warms an invisible group by probe, skipping imageless textures',async()=>{
  const {warmGroup}=await import('../src/load.js')
  const calls=[]
  const renderer={
    compileAsync:(scene,camera,target)=>{
      calls.push(['compile',scene.children.map(o=>
        [o.isPoints?'points':o.isInstancedMesh?'instanced':'mesh',
         o.material.uuid]),target])
      return Promise.resolve()},
    initTexture:t=>calls.push(['texture',t.id]),
    sortObjects:true,autoClear:true,
    getRenderTarget:()=>null,setRenderTarget(){},
    render:pass=>calls.push(['send',pass.children.length])
  }
  const mat=(uuid,extra={})=>({uuid,...extra})
  const shared=mat('a',{map:{isTexture:true,id:1,image:{}},
    normalMap:{isTexture:true,id:2,image:null}})
  const g1={id:'g1'}
  const root={uuid:'room',traverse(fn){
    fn({isMesh:true,material:shared,geometry:g1})
    fn({isMesh:true,material:shared,geometry:g1})
    fn({isInstancedMesh:true,isMesh:true,material:shared,geometry:{id:'g2'}})
    fn({isPoints:true,material:mat('b'),geometry:{id:'g3'}})
    fn({})
  }}
  // Same material as mesh and instanced is two program keys; the
  // imageless placeholder texture is not uploaded (it would warn).
  assert.deepEqual(await warmGroup(renderer,root,{},'page','room-test'),
    {materials:3,textures:1,geometries:3})
  assert.deepEqual(calls[0],
    ['compile',[['mesh','a'],['instanced','a'],['points','b']],'page'])
  assert.deepEqual(calls.slice(1),[['texture',1],['send',3]])
  assert.equal(await warmGroup(null,root,{}),false)
  assert.equal(await warmGroup(renderer,null,{}),false)
})

import {FRAME_BUDGET} from './budget.js'

// Named spans for loading and for the systems inside a frame. Spans use the
// User Timing API, so they also show up in a browser's performance panel.
//
// This file also holds the anti-freeze toolkit. A freeze is not a low frame
// rate: it is one long frame, and its usual causes here are a shader program
// compiled on first sight, a texture or buffer first uploaded, a chunk
// decoded in one synchronous run, or a light count changing (three.js puts
// NUM_POINT_LIGHTS/NUM_SPOT_LIGHTS in every lit material's program key, so
// toggling one light's `visible` recompiles every standard material in the
// scene). The helpers below move that work to idle time, cut it into slices
// no frame can feel, or keep the light count constant so it never happens.
//
// Adopting it for a lazy system (the subway is the worked example): one
// shared stableLights pool for the whole expansion, created before the
// first frame so its count is in every program from the start; prefetch
// the chunk at idle well before its trigger distance; decode its base64
// with bytesFromBase64 (load.js); build and spawn with buildStaggered;
// warmGeometry + warmFirstSight against the page scene; only then show
// it. Each step removes one named freeze, and hitchStats says whether
// freezes actually fell.
const now=()=>performance.now()
const origin=now()
const spans=new Map()

// Long frames, kept in a preallocated ring so recording one allocates
// nothing: the recorder must never be a cause of the thing it records.
// A frame over HITCH_MS is felt as a stutter; over FREEZE_MS as a freeze.
export const HITCH_MS=FRAME_BUDGET.hitchMs,FREEZE_MS=FRAME_BUDGET.freezeMs
const RING=64,ringMs=new Float64Array(RING),ringCpu=new Float64Array(RING)
let ringAt=0,frames=0,hitches=0,freezes=0,worst=0,lastHitchEnd=-Infinity

function frameDone(seconds,cpuMs=0){
  frames++
  return record(seconds*1000,cpuMs)
}
// One long task or frame in the ring. Long tasks are not frames, so they
// are recorded without counting as one, and one the frame loop already
// recorded (its window contains that frame's end) is not counted twice.
function record(ms,cpuMs=0){
  if(ms<HITCH_MS)return false
  hitches++
  if(ms>=FREEZE_MS)freezes++
  if(ms>worst)worst=ms
  ringMs[ringAt]=ms;ringCpu[ringAt]=cpuMs;ringAt=(ringAt+1)%RING
  lastHitchEnd=now()
  // On the timeline for a performance panel, but the entries are not kept
  // forever: a long session of hitches must not grow the buffer it records.
  try{
    if(hitches%RING===0)performance.clearMeasures?.('hitch')
    performance.measure('hitch',{start:now()-ms,end:now()})
  }catch{/* Timeline unavailable. */}
  return true
}
function hitchStats(){
  const recent=[]
  for(let i=0;i<Math.min(hitches,RING);i++){
    const at=(ringAt-1-i+RING)%RING
    recent.push({ms:Math.round(ringMs[at]),cpuMs:Math.round(ringCpu[at])})
  }
  return {frames,hitches,freezes,worst:Math.round(worst),
    // Freezes per thousand frames: the number that says whether the
    // game feels like it freezes, apart from its frame rate.
    freezeRate:frames?Math.round(freezes/frames*1000*10)/10:0,recent}
}

// Work that must happen but not inside a frame: decoding a chunk, uploading
// textures, compiling programs for a place the player is heading towards.
// Tasks run one slice at a time, at most `sliceMs` of main thread between
// yields, so a 100 ms decode becomes twenty 4 ms pieces no frame notices.
// A task that returns a function is continued next slice (it is one job cut
// into pieces); a task that returns a promise is awaited, and the slice ends
// there, since what it waits on may land at any moment. Enqueueing a key
// that is already queued returns the same promise, so asking twice (a
// preload and then the real need) does the work once.
export const SLICE_MS=FRAME_BUDGET.sliceMs
const yieldNow=typeof requestIdleCallback==='function'
  ?fn=>requestIdleCallback(fn,{timeout:250})
  :fn=>setTimeout(fn,0)
export function createSliceQueue({sliceMs=SLICE_MS,schedule=yieldNow,clock=now}={}){
  const queue=[],byKey=new Map()
  let running=false
  function pump(deadline){
    // Genuinely idle time may take a longer slice, up to 12 ms: the
    // budget is what a frame can spare, and an idle callback with time
    // remaining is not a frame. The timeout path keeps the small slice.
    const spare=deadline?.timeRemaining?.()??0
    const until=clock()+Math.max(sliceMs,Math.min(12,spare))
    while(queue.length){
      const job=queue[0]
      let out
      try{out=job.task()}catch(error){queue.shift();byKey.delete(job.key);job.reject(error);continue}
      if(typeof out==='function'){job.task=out}
      else if(out&&typeof out.then==='function'){
        queue.shift()
        out.then(value=>{byKey.delete(job.key);job.resolve(value)},
          error=>{byKey.delete(job.key);job.reject(error)})
        break
      }else{queue.shift();byKey.delete(job.key);job.resolve(out)}
      if(clock()>=until)break
    }
    if(queue.length)schedule(pump)
    else running=false
  }
  return {
    // front: this is needed now, not a preload — it jumps the queue, and
    // asking urgently for a key already queued as a preload moves that
    // job to the front instead of waiting behind other preloads.
    enqueue(key,task,front=false){
      const held=byKey.get(key)
      if(held){
        if(front){
          const at=queue.findIndex(job=>job.key===key)
          if(at>0)queue.unshift(queue.splice(at,1)[0])
        }
        return held.promise
      }
      let resolve,reject
      const promise=new Promise((res,rej)=>{resolve=res;reject=rej})
      byKey.set(key,{promise})
      const job={key,task,resolve,reject}
      if(front)queue.unshift(job);else queue.push(job)
      if(!running){running=true;schedule(pump)}
      return promise
    },
    get pending(){return queue.length},
    has:key=>byKey.has(key)
  }
}
// The page's one queue: preloads from different systems share the slice
// budget instead of each taking a slice of its own in the same frame.
export const idle=createSliceQueue()

// A fixed set of lights that never changes size. Systems that light only
// what is near (a station, a shop, a train) used to toggle each light's
// `visible` by distance; every crossing changed the scene's point/spot
// light count and recompiled every lit material — a freeze at each
// threshold, in both directions. A pool keeps `count` lights visible for
// the whole session and moves them to the nearest places that want light,
// dimming the unused ones to zero intensity, which costs a uniform update
// and no recompile. The count is the most lights of this kind ever lit at
// once, so the shader loop is bounded by design, not by how many lights
// happen to be near. `make` builds one light (a THREE.PointLight or
// SpotLight); the pool only sets position/intensity/color/distance/decay
// and, for spots, target position, so it needs no three.js import.
export function stableLights(make,count,parent=null){
  const lights=[],scratch=[],dist=[]
  for(let i=0;i<count;i++){
    const light=make(i)
    light.visible=true
    light.intensity=0
    parent?.add(light)
    if(light.target)parent?.add(light.target)
    lights.push(light)
  }
  const apply=(light,place)=>{
    if(!place){light.intensity=0;return}
    light.position.set(place.x,place.y,place.z)
    light.intensity=place.intensity
    if(place.color!==undefined)light.color?.set?.(place.color)
    if(place.distance!==undefined)light.distance=place.distance
    if(place.decay!==undefined)light.decay=place.decay
    if(light.target&&place.tx!==undefined)
      light.target.position.set(place.tx,place.ty,place.tz)
  }
  return {
    lights,
    get count(){return count},
    // places: the spots that want light this frame, nearest first. Only
    // the first `count` are lit; the rest of the pool goes dark in place.
    // Each place: {x,y,z,intensity,color?,distance?,decay?,tx?,ty?,tz?}.
    set(places){
      for(let i=0;i<count;i++)apply(lights[i],places[i])
    },
    dark(){for(const light of lights)light.intensity=0},
    // As set(), from every place that wants light: the nearest `count`
    // to (x,z) are lit. Selection reuses scratch lists, so calling this
    // every frame allocates nothing beyond the caller's own places.
    setNearest(places,x,z){
      scratch.length=0
      for(let i=0;i<places.length;i++){
        const dx=places[i].x-x,dz=places[i].z-z
        scratch.push(i)
        dist[i]=dx*dx+dz*dz
      }
      scratch.sort((a,b)=>dist[a]-dist[b])
      for(let i=0;i<count;i++)apply(lights[i],places[scratch[i]])
    }
  }
}
// Compile every program a scene will need, and upload its textures, before
// the player can see it: a material first drawn mid-swing compiles and
// uploads inside that frame. compileAsync lets the driver link in parallel
// where it can; textures go up a slice at a time through the idle queue.
// Both are safe to call on a scene that is not yet added or not visible —
// that is the point — and neither changes what is drawn.
// three's compile(root,camera,targetScene) gathers lights from BOTH
// trees. A root already in the target scene (a prime batch of scene
// children, a lazy group warmed in place) therefore counts its lights
// twice, and every material in it compiles a second program under the
// doubled count that no real frame ever uses -- measured at 37 of 325
// programs (1/40/5/3 and 2/46/6/4 against the real 1/23/3/2). Hiding
// the root lights does not help: they are the same objects the scene
// counts. Detach the roots for the synchronous compile instead: the
// scene then counts every light outside them, the root counts its own,
// and the total is the frame's. Restore puts each root back at its
// recorded index, so scene order (transparent sorting) is unchanged.
// compileAsync prepares materials before it returns its promise, so
// restoring straight after the call is safe.
export function detachRoots(holder,roots){
  const placed=roots.map(root=>({root,parent:root.parent,
    index:root.parent?root.parent.children.indexOf(root):-1}))
  // Callers may have pushed roots into holder.children already (the
  // prime batch does); drop those entries or add() would list each
  // root twice and compile would count its lights twice within the
  // batch -- the exact doubling this exists to prevent.
  if(holder)holder.children=holder.children.filter(c=>!roots.includes(c))
  for(const {root,parent} of placed){
    parent?.remove(root)
    if(holder&&holder!==root)holder.add(root)
  }
  return ()=>{
    for(const {root,parent,index} of placed){
      root.parent?.remove(root)
      if(parent){
        parent.add(root)
        parent.children.splice(parent.children.indexOf(root),1)
        parent.children.splice(Math.min(index,parent.children.length),0,root)
      }
    }
    if(holder)holder.children.length=0
  }
}
export function warmPrograms(renderer,scene,camera,targetScene=null){
  if(!renderer||!scene||!camera)return Promise.resolve(false)
  let node=scene,inTarget=false
  while(node){if(node===targetScene){inTarget=true;break}node=node.parent}
  const restore=targetScene&&scene!==targetScene&&inTarget
    ?detachRoots(null,[scene]):null
  try{
    // targetScene is the scene whose lights the programs must match: a
    // root compiled apart from the page's scene, under a different light
    // count, recompiles on first real draw and the warming bought nothing.
    // With a stable light pool the count is final before warming starts.
    const done=renderer.compileAsync
      ?renderer.compileAsync(scene,camera,targetScene)
      :Promise.resolve(renderer.compile?.(scene,camera,targetScene))
    restore?.()
    return Promise.resolve(done).then(()=>true,()=>false)
  }catch{restore?.();return Promise.resolve(false)}
}
export function warmTextures(renderer,root,key){
  if(!renderer?.initTexture||!root?.traverse)return Promise.resolve(0)
  const textures=new Set()
  // A texture with no image yet (a placeholder adopted in place when
  // its picture lands, interiors' PBR) cannot upload: initTexture
  // warns and does nothing, and the landed image still uploads on
  // first draw. Skip it here so warming stays silent and honest.
  const take=value=>{
    if(value?.isTexture&&value.image&&!value.isRenderTargetTexture)
      textures.add(value)
  }
  root.traverse(object=>{
    for(const material of [object.material??[]].flat()){
      for(const value of Object.values(material??{}))take(value)
      for(const uniform of Object.values(material?.uniforms??{}))
        for(const value of [uniform?.value].flat())take(value)
    }
  })
  const list=[...textures]
  let at=0
  const slice=()=>{
    const until=now()+SLICE_MS
    while(at<list.length&&now()<until)renderer.initTexture(list[at++])
    return at<list.length?slice:list.length
  }
  return idle.enqueue(key??`warm-textures:${root.uuid??list.length}`,slice)
}

// The browser's own long-task entries (main-thread tasks over 50 ms),
// folded into the same hitch ring with their attribution where it gives
// one. This catches freezes the frame loop cannot see itself causing — a
// chunk parse, a collection, a layout — between frames. Unsupported
// browsers simply never call back. Returns a stop function.
let longTasks=null
export function watchLongTasks(Observer=globalThis.PerformanceObserver){
  if(longTasks||typeof Observer!=='function')return()=>{}
  try{
    longTasks=new Observer(list=>{
      for(const entry of list.getEntries()){
        if(entry.duration<HITCH_MS)continue
        const name=entry.attribution?.[0]?.name
        if(name&&name!=='unknown')spans.set('longtask:'+name,
          (spans.get('longtask:'+name)??0)+entry.duration)
        if(!(entry.startTime<=lastHitchEnd&&
            lastHitchEnd<=entry.startTime+entry.duration+50))
          record(entry.duration,entry.duration)
      }
    })
    longTasks.observe({entryTypes:['longtask']})
  }catch{longTasks=null;return()=>{}}
  return ()=>{longTasks?.disconnect();longTasks=null}
}

export const perf={
  // One finished span from an earlier timestamp (default: page start) to now.
  span(name,since=origin){
    const end=now()
    spans.set(name,(spans.get(name)??0)+end-since)
    try{performance.measure(name,{start:since,end})}catch{/* Timeline unavailable. */}
    return end
  },
  now,
  get spans(){return Object.fromEntries(spans)},
  // Milliseconds spent in each system during the frame being drawn.
  frame:{step:0,world:0,shadow:0,draw:0,render:0},
  frameDone,hitchStats,idle
}

// Fetch a lazy chunk at idle time, before it is needed: the import itself
// (download, parse of a multi-megabyte module) then happens off the frame
// that first wants it. Deduped by key through the idle queue, so the real
// need can enqueue the same key and share the one load. Resolves to
// whatever the loader resolves to; a failed prefetch rejects only its own
// promise and frees the key for a real attempt.
export function prefetch(key,loader){
  return idle.enqueue(key,()=>loader())
}

// Everything first sight would otherwise do inside one frame, done ahead:
// upload the textures a slice at a time, then compile the programs. Call
// when a place or character is loaded but not yet shown (a subway chunk
// landed, a suit shell parsed, an interior built), with the camera that
// will draw it. Safe on a scene not yet added to the page's scene.
export async function warmFirstSight(renderer,root,camera,key,targetScene=null){
  const uploaded=await warmTextures(renderer,root,key?key+':textures':undefined)
  const compiled=await warmPrograms(renderer,root,camera,targetScene)
  return {uploaded,compiled}
}

// Build `count` things a slice at a time instead of in one synchronous
// burst: spawning a crowd, furnishing interiors, placing props. Each
// make(i) may itself cost more than a slice (a detailed figure is ~15 ms
// of geometry), so the queue yields after each one and the burst becomes
// a few arrivals a frame. Resolves when all are built; onEach hears each
// index as it lands, for systems that show them as they come.
export function buildStaggered(key,count,make,onEach){
  let at=0
  const step=()=>{
    if(at>=count)return count
    make(at)
    onEach?.(at)
    at++
    return at<count?step:count
  }
  return idle.enqueue(key,step)
}

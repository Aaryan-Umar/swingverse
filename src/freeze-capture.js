// Dev-mode-only freeze capture. This module is inert until
// createFreezeCapture({enabled:true}) is called: no observer, ring,
// timer or DOM work exists while Dev mode is off. The caller keeps a
// null reference in that state, so the frame loop does no capture work.
const round=(value,places=1)=>{
  const n=Number(value)
  return Number.isFinite(n)?Math.round(n*10**places)/10**places:null
}
const point=p=>p?{x:round(p.x),y:round(p.y),z:round(p.z)}:null

export function freezeReport({city='unknown',hitches=[],frames=[],longTasks=[],
  context=null,stats=null,generatedAt=new Date().toISOString()}={}){
  const lines=[
    'Swingverse freeze report',
    `Generated: ${generatedAt}`,
    `City: ${city}`,
  ]
  if(stats)lines.push(`Frames: ${stats.frames} · hitches: ${stats.hitches} · freezes: ${stats.freezes} · worst: ${stats.worst} ms`)
  if(context){
    lines.push(`Location: ${JSON.stringify(point(context.position))}`)
    if(context.mode||context.speed!==undefined)
      lines.push(`Player: mode=${context.mode??'unknown'} speed=${round(context.speed)} m/s yaw=${round(context.yaw,2)}`)
    if(context.nearby?.length)lines.push(`Nearby systems: ${context.nearby.join('; ')}`)
    if(context.systems)lines.push(`Systems: ${JSON.stringify(context.systems)}`)
  }
  lines.push('',`Hitches (${hitches.length}, newest last):`)
  if(!hitches.length)lines.push('- none captured yet')
  for(const h of hitches){
    lines.push(`- ${round(h.ms)} ms frame · cpu ${round(h.cpuMs)} ms · step ${round(h.stepMs)} ms · render ${round(h.renderMs)} ms`+
      (h.at?` · at ${h.at}`:'')+
      (h.position?` · ${JSON.stringify(point(h.position))}`:'')+
      (h.nearby?.length?` · nearby: ${h.nearby.join('; ')}`:''))
  }
  if(longTasks.length){
    lines.push('',`Long tasks (${longTasks.length}, newest last):`)
    // Buffered entries can predate Dev mode by minutes, so each carries
    // when it happened, as seconds since the page began.
    for(const t of longTasks)lines.push(`- ${round(t.ms)} ms${t.name?` · ${t.name}`:''}`+
      (Number.isFinite(t.startTime)?` · at +${round(t.startTime/1000)}s`:''))
  }
  if(frames.length){
    const values=frames.map(f=>f.ms).filter(Number.isFinite)
    const sorted=[...values].sort((a,b)=>a-b)
    const pick=q=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))]
    lines.push('',`Recent frame times (${values.length}): avg ${round(values.reduce((a,b)=>a+b,0)/values.length)} ms · p95 ${round(pick(.95))} ms · max ${round(sorted.at(-1))} ms`)
    lines.push(`Last frames ms: ${values.slice(-30).map(v=>round(v)).join(', ')}`)
  }
  return lines.join('\n')
}

export function createFreezeCapture({enabled=false,city='unknown',context=()=>null,
  stats=()=>null,thresholdMs=50,Observer=globalThis.PerformanceObserver,
  clipboard=globalThis.navigator?.clipboard,now=()=>performance.now()}={}){
  if(!enabled)return null
  const frames=[],hitches=[],longTasks=[]
  let observer=null,lastFrameAt=null,stopped=false
  // Explicit copy outcome: 'idle' (never tried, or a newer hitch has
  // made the last copy stale), 'copied', or 'failed'. A boolean could
  // not tell a refused clipboard from never having tried, so the
  // Freeze log tile silently kept saying "Copy report" on failure.
  let copyState='idle'
  const push=(list,item,limit)=>{list.push(item);if(list.length>limit)list.shift()}
  try{
    if(typeof Observer==='function'){
      observer=new Observer(list=>{
        if(stopped)return
        for(const entry of list.getEntries()){
          if(entry.duration<thresholdMs)continue
          push(longTasks,{ms:entry.duration,startTime:entry.startTime,
            name:entry.attribution?.[0]?.name},40)
        }
      })
      // Buffered, so long tasks from before Dev mode was switched on —
      // the load itself, the freeze that prompted switching it on — are
      // in the report too, not only ones from now on. The entryTypes
      // form has no buffered flag; it is the fallback where the typed
      // form is refused, and no longtask support at all (Safari,
      // Firefox) simply leaves the observer out.
      try{observer.observe({type:'longtask',buffered:true})}
      catch{observer.observe({entryTypes:['longtask']})}
    }
  }catch{observer=null}
  const capture={
    get enabled(){return !stopped},
    get counts(){return {frames:frames.length,hitches:hitches.length,longTasks:longTasks.length}},
    get copyState(){return copyState},
    // Called once per drawn frame only while Dev mode is on. Stores
    // numbers in small bounded rings; context is sampled only for a
    // hitch, never for an ordinary frame.
    frame({ms,cpuMs=0,stepMs=0,renderMs=0}={}){
      if(stopped||!Number.isFinite(ms))return false
      push(frames,{ms,cpuMs,stepMs,renderMs},180)
      if(ms<thresholdMs)return false
      const at=now()
      // A long task and the frame it delayed can describe one freeze;
      // keep one hitch entry for the frame itself.
      if(lastFrameAt!==null&&at-lastFrameAt<ms)return false
      lastFrameAt=at
      let sampled=null
      try{sampled=context()}catch{/* report still carries timings */}
      push(hitches,{ms,cpuMs,stepMs,renderMs,
        at:new Date().toISOString(),position:sampled?.position,
        nearby:sampled?.nearby},40)
      // The log changed under any earlier copy, so its outcome no
      // longer describes what a copy would now produce.
      copyState='idle'
      return true
    },
    // Deterministic verification hook for Dev mode / tests: records a
    // synthetic hitch through exactly the same path as a real frame.
    simulate(ms=250){
      lastFrameAt=null
      return capture.frame({ms,cpuMs:ms*.92,stepMs:ms*.55,renderMs:ms*.37})
    },
    report(){
      let sampled=null
      try{sampled=context()}catch{/* timings still useful */}
      let totals=null
      try{totals=stats()}catch{/* optional */}
      return freezeReport({city,hitches,frames,longTasks,context:sampled,stats:totals})
    },
    // Never throws for a clipboard problem: unavailable (no API, e.g.
    // an insecure page) and rejected (permission/focus refused) both
    // land in the explicit 'failed' state, with the reason kept apart
    // and the report text returned either way.
    async copy(){
      const text=capture.report()
      if(!clipboard?.writeText){
        copyState='failed'
        return {ok:false,state:copyState,reason:'unavailable',text}
      }
      try{await clipboard.writeText(text)}
      catch{
        copyState='failed'
        return {ok:false,state:copyState,reason:'rejected',text}
      }
      copyState='copied'
      return {ok:true,state:copyState,text}
    },
    // Stopping disables capture, not just the observer: a held reference
    // (the console hook, a stale closure) records nothing more, and any
    // observer callback already queued is ignored. What was captured
    // stays readable through report()/copy().
    stop(){stopped=true;observer?.disconnect();observer=null}
  }
  return capture
}

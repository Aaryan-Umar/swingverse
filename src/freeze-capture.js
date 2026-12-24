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
    for(const t of longTasks)lines.push(`- ${round(t.ms)} ms${t.name?` · ${t.name}`:''}`)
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
  let observer=null,lastFrameAt=null
  const push=(list,item,limit)=>{list.push(item);if(list.length>limit)list.shift()}
  try{
    if(typeof Observer==='function'){
      observer=new Observer(list=>{
        for(const entry of list.getEntries()){
          if(entry.duration<thresholdMs)continue
          push(longTasks,{ms:entry.duration,
            name:entry.attribution?.[0]?.name},40)
        }
      })
      observer.observe({entryTypes:['longtask']})
    }
  }catch{observer=null}
  const capture={
    get enabled(){return true},
    get counts(){return {frames:frames.length,hitches:hitches.length,longTasks:longTasks.length}},
    // Called once per drawn frame only while Dev mode is on. Stores
    // numbers in small bounded rings; context is sampled only for a
    // hitch, never for an ordinary frame.
    frame({ms,cpuMs=0,stepMs=0,renderMs=0}={}){
      if(!Number.isFinite(ms))return false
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
    async copy(){
      const text=capture.report()
      if(!clipboard?.writeText)return {ok:false,text}
      await clipboard.writeText(text)
      return {ok:true,text}
    },
    stop(){observer?.disconnect();observer=null}
  }
  return capture
}

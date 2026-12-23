import {createQuality,createGovernor,resolution,modes,levels} from './quality.js'
import {keep,kept,store,startFrom} from './start.js'
import {createHud} from './hud.js'
import {perf,idle,watchLongTasks} from './perf.js'

// The page's side of live quality: the saved Graphics choice, the reload
// after a lost context, and the governor and HUD for the frame loop.
// A page the browser killed (a phone out of memory ends the tab with no
// word) or one that lost its graphics context is not followed by a lighter
// one: every load opens at its device's own settings, so those must be ones
// it can hold.
const modeKey='swing-quality',lostKey='swing-lost'

// A page that lost its graphics context reloads by itself once the browser
// gives the context back, as long as this tab has lost no more than this many
// within `window`, the one just lost included. Past that, the button.
//   load  while loading: one, since the next load could end the same way;
//   play  in play: two, since the load before it was fine.
export const returns={window:10*60e3,load:1,play:2,
  // Reloads by itself of every kind together, the one after a block included.
  most:2,
  // How long a page in sight waits for the context before it shows the button.
  wait:6e3,
  // Chrome gives a site no context for two minutes after its second loss.
  // This long after it, with a margin, a page refused one loads again.
  blocked:125e3}

// What this tab keeps: when its recent losses were (`at`) and its recent
// reloads by itself (`own`), and what the last loss ended, for the next page
// to say, once. Older pages kept a bare 1.
function losses(text,now){
  let kept=null
  try{kept=JSON.parse(text)}catch{/* Not ours. */}
  const ended=kept?.ended,recent=list=>Array.isArray(list)?list.filter(t=>now-t>=0&&now-t<returns.window):[]
  return {at:recent(kept?.at),own:recent(kept?.own),
    ended:ended&&typeof ended==='object'?{run:ended.run===true,maker:ended.maker===true}:null}
}

function stored(store,key,value){
  try{
    if(value===undefined)return store().getItem(key)
    if(value===null)store().removeItem(key)
    else store().setItem(key,value)
  }catch{/* Storage unavailable. */}
  return null
}
const local=()=>localStorage,session=()=>sessionStorage

// capPhoneHigh: on a touch device, High draws no more pixels and no more
// samples than the light tier. Off by default.
export function graphics(params,proof,{capPhoneHigh=false,city=''}={}){
  const now=Date.now()
  const coarse=matchMedia('(pointer:coarse)').matches
  // ?quality=auto|high|low overrides the saved pause-menu choice for one visit.
  let mode=[params.get('quality'),proof?null:stored(local,modeKey)].find(m=>modes.includes(m))??'auto'
  // What this tab's earlier pages lost, to count and to say: it changes
  // nothing this page draws.
  const noted=proof?null:stored(session,lostKey),before=losses(noted,now)
  if(before.ended)stored(session,lostKey,JSON.stringify({at:before.at,own:before.own}))
  const low=proof?params.has('low'):
    coarse||navigator.deviceMemory<=4||mode==='low'
  // In the capture build ?level=0..3 pins one quality level and ?effort=0..2
  // one main-thread effort, for measurements.
  const pin=proof&&params.has('level')?Number(params.get('level')):undefined
  const hold=proof&&params.has('effort')?Number(params.get('effort')):undefined
  const light=createQuality({tier:'low'})
  const limit=!proof&&capPhoneHigh&&coarse?{most:light.budget.most,samples:light.samples}:undefined
  const quality=createQuality({tier:low?'low':'high',mode,pin,hold,limit})
  // Where Auto starts (start.js): on a phone or tablet from the step kept
  // for this city, else from a measure of the first view; on a desktop as
  // before. ?climb=on|kept asks for it anywhere, ?climb=off turns it off.
  const asked=params.get('climb')
  const wanted=['on','kept','off'].includes(asked)?asked:coarse?'on':'off'
  const climb=!proof&&mode==='auto'&&wanted!=='off'?wanted:null
  const place=city+':'+quality.tier
  const known=climb?kept(local,place):null
  // How this load's Auto started, for the frame-rate tally: the step kept,
  // a measure that started lower, or one that left the top.
  let started=known?'kept':null
  if(known){
    quality.setLevel(known.level)
    quality.setEffort(known.effort)
    quality.scale=known.scale
  }

  // The lowest scale of the last level open to this page, at w by h CSS pixels.
  const floor=(w,h)=>{
    const {lowest}=resolution(quality,w,h,devicePixelRatio)
    return Math.max(lowest*.8,1-(1-lowest)*levels[quality.range[1]].floor)
  }

  return {
    quality,low,
    // Whether the card gets the city a piece at a time while the page loads
    // (render/portions.js):
    // on the light tier of a phone or tablet, and in the light capture build.
    portions:low&&(coarse||!!proof),
    // On the first page after a loss, what it ended: {run, maker}, a run
    // under way and the course maker. Else null.
    returned:before.ended,
    // Whether this tab has lost a context before this page.
    before:noted!==null,
    // 'kept', 'lower' or 'top' where Auto chose its own start, else null.
    get started(){return started},
    // Drawing-buffer pixels per CSS pixel at full scale.
    nominal(w,h){return resolution(quality,w,h,devicePixelRatio).nominal},
    // Where Auto ends for a canvas of w by h CSS pixels: its last level at
    // that level's lowest scale. Null where the level is not Auto's to move.
    bottom(w,h){
      const [first,last]=quality.range
      if(quality.mode!=='auto'||first===last)return null
      return {level:last,scale:floor(w,h)}
    },
    // Whether the page draws as little as it may by now, whatever the mode.
    lowest(w,h){return quality.level===quality.range[1]&&quality.scale<=floor(w,h)+.01},
    // The pause menu's Graphics button: Auto, High, Low, and round again.
    cycle(){
      const next=modes[(modes.indexOf(quality.mode)+1)%modes.length]
      quality.setMode(next)
      stored(local,modeKey,next==='auto'?null:next)
    },
    // Note a lost context, in play or while loading, and what it ended.
    // Returns whether the page may reload by itself. Where nothing can
    // be stored the losses cannot be counted, so it may not.
    lost({playing=false,run=false,maker=false}={}){
      const now=Date.now()
      const {own,...kept}=losses(stored(session,lostKey),now),at=[...kept.at,now]
      const text=JSON.stringify({at,own,ended:{run,maker}})
      stored(session,lostKey,text)
      if(stored(session,lostKey)!==text)return false
      return own.length<returns.most&&at.length<=(playing?returns.play:returns.load)
    },
    // Whether the page may still reload by itself: at most `most` times in
    // `window` in this tab, whatever for.
    get spare(){return losses(stored(session,lostKey),Date.now()).own.length<returns.most},
    // How long a page refused a context waits before it loads again: until
    // the pause that followed this tab's last loss is over. A page opened
    // meanwhile makes the browser's pause no longer, so its own wait is only
    // what is left. All of it where this tab knows of no loss that recent.
    get pause(){
      const left=(losses(stored(session,lostKey),Date.now()).at.at(-1)??0)+returns.blocked-Date.now()
      return left>0?left:returns.blocked
    },
    // Count one, just before it. Returns whether to go ahead: not past the
    // limit, nor where it cannot be counted.
    reload(){
      const now=Date.now(),kept=losses(stored(session,lostKey),now)
      if(kept.own.length>=returns.most)return false
      const text=JSON.stringify({...kept,own:[...kept.own,now]})
      stored(session,lostKey,text)
      return stored(session,lostKey)===text
    },
    // With climb=on and no step kept: time the first view's frames at full
    // scale (render draws one), and start the scale and level from them
    // (start.js).
    measure(render,gl,w,h){
      if(climb!=='on'||known)return null
      const pixel=new Uint8Array(4),gpu=[],cpu=[]
      const median=list=>(list.sort((a,b)=>a-b),(list[1]+list[2])/2)
      render()
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      for(let k=0;k<4;k++){
        const a=performance.now()
        render()
        const b=performance.now()
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        cpu.push(b-a)
        gpu.push(performance.now()-b)
      }
      const ms=median(gpu),cpuMs=median(cpu)
      const {lowest}=resolution(quality,w,h,devicePixelRatio)
      const floorOf=l=>Math.max(lowest*.8,1-(1-lowest)*levels[l].floor)
      const from=startFrom(ms,{cpuMs,level:quality.level,last:quality.range[1],floorOf})
      started=from.level>quality.level||from.scale<1?'lower':'top'
      quality.setLevel(from.level)
      quality.scale=from.scale
      return {ms,cpuMs,...from}
    },
    // An arm of the comparison (budget.js): start where Auto ends, at its
    // last level and that level's lowest scale for a canvas of w by h CSS
    // pixels, whatever a measure or an earlier visit would start from.
    barest(w,h){
      quality.setLevel(quality.range[1])
      quality.scale=floor(w,h)
    },
    // The frame loop's part. resized() is called whenever the buffers must
    // change size: a new scale, level or mode. arriving() says whether a
    // streamed world is still arriving: no step is judged while it does, and
    // on the light tier the render scale and the level wait for it too
    // (quality.js, arrival). still: the governor moves neither (budget.js,
    // ARMS), and a step it could not move is not kept for other visits.
    // frees: it is let go that many seconds after its first frame, and is
    // the tier's own governor from then on.
    pace(renderer,resized,arriving=null,{still=false,frees=null}={}){
      // A desktop that started low on climb=on climbs while the world arrives.
      // The world's arrival as the governor last asked about it.
      let late=false
      const ask=arriving&&(()=>late=!!arriving())
      const governor=createGovernor(quality,{arriving:ask,waits:low,climbs:climb==='on'&&!low,still})
      const hud=params.has('hud')?createHud(quality,renderer,governor):null
      watchLongTasks()
      quality.on(resized)
      // With climb, a level and scale held for keep.settle seconds of play
      // with the world arrived are kept for the next visit, at full
      // main-thread effort: the governor sheds that again at once if it
      // must, with nothing resized. Seconds while the world arrives, when
      // no step is taken up, do not count, so a step started low is kept
      // only once it had the chance to climb; a later settled step
      // replaces it.
      // Compared as numbers, not a string built every frame.
      let heldLevel=-1,heldScale=-1,since=0,keptLevel=-1,keptScale=-1,born=null
      const watch=seconds=>{
        if(!climb||still)return
        if(quality.level!==heldLevel||Math.abs(quality.scale-heldScale)>.0005){
          heldLevel=quality.level;heldScale=quality.scale;since=0;return
        }
        if((quality.level===keptLevel&&Math.abs(quality.scale-keptScale)<=.0005)||late)return
        since+=Math.min(seconds,.25)
        if(since>=keep.settle){
          keptLevel=quality.level;keptScale=quality.scale
          store(local,place,{level:quality.level,scale:quality.scale,effort:0})
        }
      }
      return {
        // The drawing-buffer size for a canvas of w by h CSS pixels.
        size(w,h){
          const {nominal,lowest}=resolution(quality,w,h,devicePixelRatio)
          governor.fit(lowest)
          governor.reset()
          const f=nominal*quality.scale
          return [w*f,h*f]
        },
        reset:governor.reset,
        // Long frames this page has taken (perf.js): a freeze is counted
        // here even though the governor rightly ignores it for the rate.
        get hitches(){return perf.hitchStats()},
        // Queue work for idle time, a slice at a time (perf.js): preload
        // a chunk, decode it, compile its programs before they are seen.
        idle(key,task){return idle.enqueue(key,task)},
        // Once per drawn frame: seconds since the last one, main-thread
        // milliseconds spent on it, and the frame's timestamp.
        frame(seconds,cpu,now){
          perf.frameDone(seconds,cpu)
          if(still&&frees!==null){
            born??=now
            if(now-born>=frees*1000){still=false;governor.free()}
          }
          if(governor.frame(seconds,cpu))resized()
          watch(seconds)
          hud?.frame(seconds,now)
        }
      }
    }
  }
}

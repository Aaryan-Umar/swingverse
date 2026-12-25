import {FRAME_BUDGET} from './budget.js'

// Live quality control. One object describes what the renderer and the
// world may spend this frame. A governor moves it along a single ladder from
// frame times: resolution first, then whole features, and back up again when
// there is room. Nothing here touches the DOM or WebGL, so it runs in tests.

// Each level is a complete description. Render and world code read the flags
// and never look at the level number, so levels can be retuned in one place.
//   samples      multisample count of the scene buffer
//   softShadows  four-tap shadow filtering instead of one
//   shaftDivisor the light-shaft buffer is 1/n of the frame on each side
//   detail       multiplier on the distance at which small props are drawn
//   crowd        multiplier on how far away people and traffic are animated
//   motionBlur   first-person motion-blur taps in the finish pass (0 = off:
//                the bare level never pays for it, whatever the setting)
//   floor        lowest render scale of this level, as a fraction of the way
//                from full resolution (0) to the pixel floor (1)
export const levels=[
  {name:'full',samples:4,softShadows:true,shaftDivisor:3,detail:1,crowd:1,motionBlur:6,floor:.4},
  {name:'trim',samples:2,softShadows:true,shaftDivisor:3,detail:.85,crowd:1,motionBlur:5,floor:.7},
  {name:'lean',samples:0,softShadows:false,shaftDivisor:5,detail:.7,crowd:.8,motionBlur:4,floor:1},
  {name:'bare',samples:0,softShadows:false,shaftDivisor:6,detail:.5,crowd:.6,motionBlur:0,floor:1.18}
]
export const modes=['auto','high','low']
// Main-thread effort: a device bound by its CPU rather than its GPU gains
// nothing from fewer pixels or plainer shading. It sheds work on the main
// thread instead, by drawing small detail and animating people and traffic
// over a shorter distance. Each step multiplies the level's detail and crowd.
export const efforts=[1,.8,.62]

// Pixels drawn per frame: the most a tier asks for, and the least that
// still keeps the linework, street signs and the rope legible.
export const budgets={high:{most:3110400,least:695000},low:{most:1100000,least:430000}}

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))

// pin and hold fix the level and the effort, for measurements. limit, when
// given, caps what any mode may spend: most, the pixels drawn per frame, and
// samples, the scene buffer's multisample count. Without it nothing is capped.
export function createQuality({tier='high',mode='auto',pin,hold,limit}={}){
  const listeners=new Set()
  // Auto keeps a phone-class device on the two cheapest levels: its shaders
  // and shadow maps were already built for them at load.
  const range=()=>pin>=0&&pin<levels.length?[pin,pin]:mode==='high'?[0,0]:mode==='low'?[3,3]:tier==='low'?[2,3]:[0,3]
  // High asks for everything, and a pinned level is a measurement.
  const held=hold>=0&&hold<efforts.length
  const lightest=()=>held?hold:pin>=0&&pin<levels.length||mode==='high'?0:efforts.length-1
  const capped=level=>limit?.samples>=0?{...levels[level],samples:Math.min(levels[level].samples,limit.samples)}:levels[level]
  const quality={
    tier,mode,level:range()[0],scale:1,effort:0,...capped(range()[0]),
    // Called with the quality object after a level or mode change, never for
    // a resolution change alone.
    on(fn){listeners.add(fn);return()=>listeners.delete(fn)},
    get range(){return range()},
    get budget(){
      const budget=budgets[mode==='auto'?tier:mode]
      return limit?.most<budget.most?{most:limit.most,least:Math.min(budget.least,limit.most)}:budget
    },
    setLevel(level){
      const [low,high]=range()
      level=clamp(level,low,high)
      if(level===quality.level&&quality.name===levels[level].name)return false
      apply(level,quality.effort)
      return true
    },
    // 0 is full effort. Returns true when it changed.
    setEffort(effort){
      effort=clamp(effort,held?hold:0,lightest())
      if(effort===quality.effort)return false
      apply(quality.level,effort)
      return true
    },
    setMode(next){
      if(!modes.includes(next))return false
      mode=quality.mode=next
      const moved=quality.setLevel(quality.level)
      if(!quality.setEffort(Math.min(quality.effort,lightest()))&&!moved)listeners.forEach(fn=>fn(quality))
      return true
    }
  }
  function apply(level,effort){
    const f=efforts[effort]
    Object.assign(quality,capped(level),{level,effort,detail:levels[level].detail*f,crowd:levels[level].crowd*f})
    for(const fn of listeners)fn(quality)
  }
  if(held)apply(quality.level,hold)
  return quality
}

// The size of the drawing buffer for a canvas of w by h CSS pixels: the
// nominal size at full scale and the lowest scale each level may reach.
export function resolution(quality,w,h,dpr=1){
  const {most,least}=quality.budget
  const nominal=Math.min(dpr,Math.sqrt(most/(w*h)))
  // A half-size buffer is still legible on a large display. On a small
  // window it erases the linework, street signs and even the rope.
  const lowest=Math.max(.54,Math.min(1,Math.sqrt(least/(w*h))/nominal))
  return {nominal,lowest}
}

// While a streamed world arrives (tiles built, sent to the card and drawn
// for the first time), a phone's frames slow for reasons fewer pixels do not
// fix, and each resize costs a long frame of its own. So when the governor
// is told what is arriving, a step of the render scale or the level waits
// until nothing has arrived for `quiet` seconds, and is taken then if the
// frame rate still asks for it. A step down asked for over `most` seconds
// is taken while the world still arrives: a device that needs fewer pixels
// still gets them, a step at a time. Main-thread effort resizes nothing and
// still moves.
export const arrival={quiet:1.5,most:10}

// Feed one call per drawn frame. The return value is true when the render
// scale changed and the caller must resize its buffers. arriving, if given,
// says whether a streamed world is still arriving (see arrival): no step is
// judged while it does, and with waits the steps themselves wait for it. A
// desktop that needs fewer pixels takes them at once; a phone, whose frames
// the arrival itself slows, waits. climbs: a step up need not wait for the
// world either, on clear headroom (for a device that started low). still:
// the render scale and the level are left where they are, so nothing is
// resized; only the main thread's effort moves. free() lets such a
// governor go: from then on it takes its steps as any other.
export function createGovernor(quality,{goal=50,now=()=>performance.now(),arriving=null,waits=true,climbs=false,still=false}={}){
  // peak is the best rate this device has shown lately. A display capped at
  // 30 Hz, or a frame bound by something quality cannot change, lowers it, so
  // the governor settles for what is achievable instead of shedding forever.
  let peak=60,lowest=.54
  let settle=20
  let good=0,trial=null,descent=null,last=0,busy=0
  let hold=0,patience=8,ceiling=null,mainUntil=0
  // When the world last arrived, and since when a step down has waited for it.
  let arrived=-Infinity,due=null
  // The frames of the window being measured: seconds and main-thread ms.
  const spans=[],works=[],sorted=[]

  // The ladder is one path: resolution falls to a level's floor before the
  // next level is shed, and features return once resolution has climbed back
  // to where they were dropped. A frame bound by the main thread leaves the
  // GPU ladder alone, which could not help it, and sheds main-thread effort.
  const floorOf=level=>Math.max(lowest*.8,1-(1-lowest)*levels[level].floor)
  const state=()=>({level:quality.level,scale:quality.scale,effort:quality.effort})
  function place(level,scale,effort=quality.effort){
    const moved=quality.setLevel(level)
    const lighter=quality.setEffort(effort)
    scale=clamp(scale,floorOf(quality.level),1)
    const resized=Math.abs(scale-quality.scale)>.004
    if(resized)quality.scale=scale
    if(moved||lighter||resized)settle=3
    return resized
  }
  function down(fps,bound){
    const {level,scale,effort}=quality,low=floorOf(level),[,last]=quality.range
    if(bound)return quality.setEffort(effort+1)?(settle=3,false):null
    if(still)return null
    if(scale>low+.004)
      return place(level,Math.max(low,scale*clamp(Math.sqrt(fps/(goal+4)),.8,.94)))
    if(level<last)return place(level+1,scale)
    return null
  }
  function up(){
    const {level,scale,effort}=quality,[first]=quality.range
    // Main-thread work comes back first: it was the last thing shed.
    if(effort>0)return place(level,scale,effort-1)
    if(still)return null
    if(level>first&&scale>=floorOf(level-1)-.004)return place(level-1,scale)
    if(scale<.996)return place(level,Math.min(1,scale+.075))
    return null
  }
  function reset(){
    spans.length=works.length=0
  }
  // The rate a descent must reach to have bought anything: four percent a
  // step, for its first three steps.
  const gained=()=>descent.start*1.04**Math.min(3,descent.steps)
  // Undo steps that bought nothing, and settle for the rate seen where they
  // began: the whole descent when the rate is no better than where it began,
  // however many single windows seemed to gain on the way down; otherwise
  // the steps after the last one that helped.
  function undo(time,whole){
    const at=whole?descent.from:descent.at,best=whole?descent.start:descent.best
    // Fewer pixels did not help, and the main thread is a good part of the
    // frame: treat it as the limit. A frame the main thread leaves mostly
    // idle is set by neither, and sheds nothing for it.
    if(at.effort===quality.effort&&busy>.4)mainUntil=time+30
    peak=Math.max(24,best)
    descent=trial=null
    good=0
    return place(at.level,at.scale,at.effort)
  }

  function frame(seconds,cpuMs=0){
    if(arriving?.())arrived=now()/1000
    // A freeze (a shader link, a chunk decode, a collection) is followed
    // by catch-up work the frame loop owes, which reads as a main thread
    // setting the rate and sheds effort or resolution — another resize,
    // another long frame, for a cause quality cannot shorten. The window
    // holding the freeze and the frames after it are not judged at all.
    if(seconds*1000>=FRAME_BUDGET.freezeMs){reset();settle=Math.max(settle,8);return false}
    if(settle>0){settle--;return false}
    spans.push(Math.min(.28,seconds));works.push(cpuMs)
    let duration=0
    for(const s of spans)duration+=s
    if(spans.length<9||duration<1.05)return false
    // The steady rate: a frame over two and a half times the window's median
    // is a stall (a shader link, an upload, a collection), which fewer pixels
    // or features would not shorten. It is left out of the rate.
    sorted.length=0
    for(const s of spans)sorted.push(s)
    sorted.sort((a,b)=>a-b)
    const stall=2.5*sorted[sorted.length>>1]
    let kept=0,span=0,cpu=0
    for(let i=0;i<spans.length;i++)if(spans[i]<=stall){kept++;span+=spans[i];cpu+=works[i]}
    reset()
    const fps=kept/span
    busy=cpu/kept/1000*fps
    // The best rate is raised by two windows in a row, not by one lucky one.
    const prev=last||fps,pair=(fps+prev)/2
    last=fps
    if(Math.min(fps,prev)>peak)peak=Math.min(fps,prev)
    const shed=Math.min(goal,.88*peak),raise=Math.min(57,.96*peak)
    const time=now()/1000
    let resized=false
    // The world is still arriving: the scale and the level stay put, and a
    // step is not judged, since the arrival rather than the step sets the rate.
    const waiting=time-arrived<arrival.quiet

    // Three steps or more that have not raised the rate, over two windows
    // against the two the descent began from, bought nothing at all.
    if(descent&&!waiting&&descent.steps>=3&&pair<gained())return undo(time,true)
    if(trial&&!waiting){
      // Did the last step down buy anything? Two in a row that did not mean
      // the rate is set elsewhere: go back (see undo).
      if(fps>=trial.fps*1.04){descent.best=fps;descent.at=state();descent.misses=0}
      else if(++descent.misses>=2)return undo(time,pair<descent.start*1.04)
      trial=null
    }
    if(fps<shed){
      good=0
      if(ceiling&&time-ceiling.since<6){
        // The last step up did not hold. Wait longer before trying it again.
        hold=time+patience
        patience=Math.min(120,patience*2)
        ceiling=null
      }
      const bound=busy>.5||time<mainUntil
      if(waiting&&waits&&!bound){
        // A step down the scale or the level: it waits for the world,
        // and once taken, the next waits again.
        due??=time
        if(time-due<arrival.most)return false
        due=time
      }else due=null
      // A descent begins on two slow windows in a row, not one: a single
      // slow window is as likely chance as cause, and the rate it would be
      // judged against would be that chance.
      if(!descent&&prev>=shed)return false
      const before=state()
      const moved=down(fps,bound)
      // Nothing left to shed but what waits for the world.
      if(moved===null&&waiting)return false
      if(moved===null&&descent&&descent.misses)return undo(time,pair<descent.start*1.04)
      if(moved===null){
        // Nothing left to shed. Let the expected rate drift down to this one.
        peak=Math.max(24,peak-(peak-fps)*.3)
        descent=null
      }else{
        descent??={at:before,best:fps,from:before,start:pair,misses:0,steps:0}
        descent.steps++
        descent.calm=0
        trial={fps:pair}
        resized=moved
      }
    }else{
      // At the goal, a descent is kept once three calm windows show it bought
      // its gain. Without this, windows that fall short of the goal by chance
      // would take a step each and the ones that clear it would keep them.
      if(descent&&!trial&&!waiting&&++descent.calm>=3){
        if(pair<gained())return undo(time,true)
        descent=null
      }
      if(fps>=raise&&(busy<.5||quality.effort>0)){
        due=null
        if(++good>3&&time>=hold){
          // Resolution and features come back once the world has arrived:
          // the first good measure after that takes the step. With climbs,
          // six good windows in a row take it while the world still arrives.
          if(waiting&&!quality.effort&&!(climbs&&good>5))return false
          good=0
          const moved=up()
          if(moved!==null){
            ceiling={since:time}
            resized=moved
          }
        }
        if(ceiling&&time-ceiling.since>patience){ceiling=null;patience=8}
      }else{good=0;due=null}
    }
    return resized
  }

  return {
    frame,reset,
    free(){
      still=false
      good=0
      descent=trial=null
      reset()
    },
    // Call when the canvas or the mode changes: the lowest scale is new.
    fit(least){lowest=least;return place(quality.level,quality.scale)},
    get peak(){return peak}
  }
}

import { minimap } from './minimap.js'
import { cityName } from '../../map.js'
import { getWaypoint,setWaypoint,waypointLabel } from '../../map-places.js'
import { Vector3 } from 'three'

const style = `
/* Top left, where you are: the corner map, the race clock on it, and the
   radio under them (radio/radio.css). The clock is the map's: beside it on
   a wide or a short screen, under it on an upright phone. Read-outs are
   plates cut with a brush; the map, pressed to open the big map, is round.
   The edges and the map's size are shared (screen.css). */
.ink-route {
  --left:env(safe-area-inset-left,0px);
  --right:env(safe-area-inset-right,0px);
  --top:env(safe-area-inset-top,0px);
  --x0:calc(var(--left) + var(--gx));
  --y0:calc(var(--top) + var(--gy));
  --paper:#ffedcf;
  --light:#ffbd75;
  --ink:#201b34;
  position:fixed;
  inset:0;
  z-index:1;
  color:var(--paper);
  font:500 14px/1.2 Barlow,sans-serif;
  pointer-events:none;
  user-select:none;
  -webkit-user-select:none;
}
.ink-route[hidden], .ink-route [hidden] {display:none!important}
.ink-route .map {
  position:absolute;
  top:var(--y0);
  left:var(--x0);
  width:var(--map);
  height:var(--map);
  border-radius:50%;
  filter:drop-shadow(0 3px 0 #161328a0);
}
/* The clock: the time, large, and the bird that marks it; under them the
   leg and the count of checkpoints. The split against the best run and
   the note sit to its right, the split level with the time. */
.ink-route .watch {
  position:absolute;
  top:var(--y0);
  left:calc(var(--x0) + var(--map) + 8px);
  display:grid;
  grid-template-columns:auto auto;
  grid-template-rows:auto 1fr;
  align-items:start;
  column-gap:6px;
  white-space:nowrap;
}
.ink-route .face {
  grid-row:1/span 2;
  min-width:146px;
  max-width:200px;
  box-sizing:border-box;
  padding:7px 14px 8px 13px;
  display:grid;
  grid-template-columns:minmax(0,1fr) auto;
  grid-template-areas:"time quill" "leg total";
  align-items:center;
  gap:1px 8px;
  background:#161328eb;
  clip-path:polygon(2% 3%,91% 0,84% 2%,100% 1%,97% 87%,98% 83%,97% 95%,52% 100%,0 95%,1% 52%,0 60%);
}
.ink-route time {
  grid-area:time;
  font:italic 800 30px/1 'Barlow Condensed',sans-serif;
  font-variant-numeric:tabular-nums;
  letter-spacing:.015em;
}
.ink-route time.long {font-size:26px}
.ink-route .quill {grid-area:quill;width:33px;height:22px;justify-self:end}
.ink-route .leg, .ink-route .total {
  font:italic 800 15px/1.05 'Barlow Condensed',sans-serif;
  text-transform:uppercase;
  letter-spacing:.02em;
}
.ink-route .leg {grid-area:leg;color:var(--light);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ink-route .total {grid-area:total;justify-self:end;color:var(--paper);font-variant-numeric:tabular-nums}
.ink-route .split {
  grid-column:2;
  grid-row:1;
  justify-self:start;
  margin-top:4px;
  padding:5px 10px 6px 9px;
  font:italic 800 21px/1 'Barlow Condensed',sans-serif;
  font-variant-numeric:tabular-nums;
  color:var(--ink);
  background:var(--paper);
  clip-path:polygon(0 9%,100% 0,97% 88%,3% 100%);
  transform:rotate(-2deg);
}
.ink-route .split.ahead {background:#5fe3cb}
.ink-route .split.behind {background:#ff8f7c}
.ink-route .note {
  grid-column:2;
  grid-row:2;
  justify-self:start;
  align-self:end;
  margin:3px 0 0;
  padding:4px 11px 6px;
  font-size:14px;
  color:var(--ink);
  background:var(--paper);
  clip-path:polygon(1% 8%,100% 0,99% 57%,100% 45%,99% 93%,12% 100%,15% 97%,0 100%);
}
.ink-route .note:empty {display:none}
/* With no split, the note takes the row by the time. */
.ink-route .split[hidden]+.note {grid-row:1/span 2;align-self:center}
/* An upright phone: the clock under the map, at the same left edge. */
@media (max-width:599px) and (min-height:480px) {
  .ink-route .watch {top:calc(var(--y0) + var(--map) + 8px);left:var(--x0)}
}
/* A large screen: the clock a little larger, as the map is. */
@media (min-width:1200px) and (min-height:700px) {
  .ink-route .face {min-width:164px;padding:8px 16px 9px 15px}
  .ink-route time {font-size:34px}
  .ink-route time.long {font-size:29px}
  .ink-route .leg, .ink-route .total {font-size:16px}
}
/* The X card's frame: smaller, beside the smaller map, its note under it. */
@media (max-height:300px) {
  .ink-route .face {min-width:124px;padding:5px 11px 6px 10px}
  .ink-route time {font-size:24px}
  .ink-route time.long {font-size:21px}
  .ink-route .leg, .ink-route .total {font-size:13px}
  .ink-route .quill {width:26px;height:17px}
  .ink-route .watch {grid-template-columns:auto}
  .ink-route .face {grid-row:auto}
  .ink-route :is(.split,.note) {grid-column:1;grid-row:auto}
  .ink-route .split {position:absolute;left:calc(100% + 6px);top:0}
}
/* Top centre, the news: the title card, the city's name or a player
   course's, large, and the line under it, on every load and change of
   course, for a few seconds of play. A long name is smaller, and on a
   narrow screen takes two lines. */
.ink-route .hint {
  position:absolute;
  top:calc(var(--top) + 20vh);
  left:50%;
  display:flex;
  flex-direction:column;
  align-items:center;
  width:max-content;
  max-width:calc(100% - 24px);
  white-space:nowrap;
  font:italic 800 21px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  transform:translateX(-50%) rotate(-1deg);
  animation:ink-hint .5s ease both;
}
.ink-route .hint .city {
  padding:10px 28px 12px;
  font-size:clamp(40px,7.5vmin,66px);
  color:var(--paper);
  background:#161328eb;
  clip-path:polygon(2% 3%,91% 0,84% 2%,100% 1%,97% 87%,98% 83%,97% 95%,52% 100%,0 95%,1% 52%,0 60%);
}
.ink-route .hint .city.long {
  font-size:clamp(30px,6vmin,52px);
  white-space:normal;
  overflow-wrap:anywhere;
  text-align:center;
  text-wrap:balance;
}
.ink-route .hint .line {
  margin-top:-3px;
  padding:7px 18px 9px;
  color:var(--ink);
  background:var(--light);
  clip-path:polygon(1% 8%,100% 0,99% 57%,100% 45%,99% 93%,12% 100%,15% 97%,0 100%);
}
/* Gone, it fades for a moment. */
.ink-route .hint.fading[hidden] {display:flex!important;animation:ink-hint-out .6s ease both}
@keyframes ink-hint {from {opacity:0;transform:translateX(-50%) translateY(8px) rotate(-1deg)}}
@keyframes ink-hint-out {to {opacity:0}}
/* The course list open (live.js): the card steps aside until it closes. */
.ink-route .hint > * {transition:opacity .25s}
body:has(.ink-city.open) .ink-route .hint > * {opacity:0}
/* Paused, the map and the clock stay, and these give way to the card. */
body:has(.ink-controls dialog[open]) .ink-route :is(.hint,.tip) {visibility:hidden}
@media(prefers-reduced-motion:reduce){
  .ink-route .hint {animation:none}
  .ink-route .hint.fading[hidden] {display:none!important}
  .ink-route .hint > * {transition:none}
}
/* A large screen: a quarter larger, growing up from its foot. */
@media(min-width:1280px) and (min-height:640px){
  .ink-route .hint {scale:1.25;transform-origin:0 100%}
}
@media(max-height:480px),(max-width:450px){
  .ink-route .hint {font-size:18px}
}
/* A phone held upright: the card below the map and the clock under it. */
@media(max-aspect-ratio:3/4){
  .ink-route .hint {top:calc(var(--top) + max(20vh,168px))}
}
/* A short screen (a phone on its side): up in the top row, between the map
   and the row at the right, to stay above the player's head, a little
   smaller and leaning left, where the row leaves more room. */
@media(max-height:480px) and (min-aspect-ratio:3/2){
  .ink-route .hint {top:calc(var(--y0) + 4px);left:calc(50% - 60px);scale:.86;transform-origin:50% 0}
}
/* The X card's frame: smaller again, to fit between the map and the row. */
@media (max-width:419px) and (max-height:300px) {
  body:has(>#open-full) .ink-route .hint {scale:.68;transform-origin:0 0;left:calc(50% + 6px)}
}
/* The arrow to the coming checkpoint, at the edge of the screen when it is
   out of view, kept clear of the map, the clock and the top row. */
.ink-route .tip {
  --l:29px;--r:29px;--b:42px;--t:22px;
  position:absolute;
  width:96px;
  margin:-26px 0 0 -48px;
  left:clamp(calc(var(--left) + var(--l)),var(--x),calc(100% - env(safe-area-inset-right,0px) - var(--r)));
  top:calc(clamp(calc(var(--top) + var(--t)),var(--y),calc(100% - env(safe-area-inset-bottom,0px) - var(--b))) + var(--dy,0px));
  text-align:center;
  filter:drop-shadow(0 1px 1px #160e23aa);
}
.ink-route .tip.thumbs {
  --edge:clamp(18px,5vw,60px);
  --base:clamp(20px,6vh,64px);
  --l:calc(var(--edge) + 138px);
  --r:calc(var(--edge) + 122px);
  --b:calc(var(--base) + 172px);
  --t:87px;
}
/* By the map and the clock, below them; by the row, below it. */
.ink-route .tip.by-watch {--t:calc(var(--gy) + var(--map) + 30px)}
.ink-route .tip.by-clock {--t:84px}
@media (max-width:599px) and (min-height:480px) {
  .ink-route .tip.by-watch {--t:calc(var(--gy) + var(--map) + 128px)}
}
@media(max-aspect-ratio:1/1),(max-width:500px) {
  .ink-route .tip.thumbs {--l:29px;--r:29px;--b:calc(var(--base) + 276px)}
}
.ink-route .tip svg {display:block;width:62px;height:54px;margin:auto;overflow:visible}
.ink-route .tip .pulse {animation:ink-pulse 1.1s ease-in-out infinite}
@keyframes ink-pulse {50% {scale:1.12}}
@media(prefers-reduced-motion:reduce){.ink-route .tip .pulse {animation:none}}
.ink-route .tip.past svg {filter:drop-shadow(0 1px 2px #130c24)}
.ink-route .tip .chevron {display:none;width:44px;height:30px;margin:2px auto 0}
.ink-route .tip.mark {translate:0 -100%;margin-top:-6px}
.ink-route .tip.mark .chevron {display:block}
.ink-route .tip.mark .quill {display:none!important}
.ink-route .tip.ready {translate:0 0;margin-top:calc(8vmin - 14px)}
.ink-route .tip.ready svg {display:none!important}
/* Where a picked map marker leads, named over the distance so the
   arrow still says what it points at after the map closes. A race
   checkpoint in plain sight shows nothing; one hidden behind a
   building is named, so its faint outline through the building
   (the ghost in spheres.js/columns.js) reads as the checkpoint to
   head for, not as part of the building. Empty shows nothing. */
.ink-route .dest {
  display:block;
  width:fit-content;
  color:var(--paper);
  font:700 13px/1.2 Barlow,sans-serif;
  padding:3px 9px;
  margin:0 auto 3px;
  border:1.5px solid #ffb03a;
  border-radius:99px;
  white-space:nowrap;
  max-width:70vw;
  overflow:hidden;
  text-overflow:ellipsis;
  background:#161328df;
}
.ink-route .dest:empty {display:none}
.ink-route .range {
  display:inline-block;
  color:var(--paper);
  font:italic 800 25px/1 'Barlow Condensed',sans-serif;
  padding:4px 10px 5px;
  border:2px solid #47d8c7;
  white-space:nowrap;
  background:#161328df;
  clip-path:polygon(0 8%,100% 0,96% 91%,3% 100%);
}
`

const markup = `<style>${style}</style>
  <div class="watch">
    <div class="face">
      <span class="leg"></span>
      <span class="total" aria-live="polite"></span>
      <time role="timer"></time>
      <svg class="quill" viewBox="0 0 38 24" aria-hidden="true">
        <path fill="#39d7be" d="M4 9Q13 10 16 17Q9 16 7 13L13 14Q6 12 4 9M22 17Q25 11 34 9L27 14L32 13Q26 17 22 17M12 18L16 19L12 20Z M21 19L27 18L25 20Z"/>
        <path fill="#ffbd75" d="M1 2C6 6 17 3 17 17Q14 11 10 10L14 10Q6 9 1 2M21 17C20 4 29 9 37 2L31 9L24 12L30 10Z"/>
        <path fill="#fff1d6" d="M2 3Q16 5 16 12Q13 8 2 3M22 12Q24 7 35 4Z"/>
      </svg>
    </div>
    <span class="split" hidden></span>
    <span class="note" role="status"></span>
  </div>
  <div class="hint" role="status" hidden><span class="city"></span><span class="line">Hit every checkpoint</span></div>
  <div class="tip" aria-hidden="true">
    <svg class="arrow pulse" viewBox="0 0 32 28">
      <path fill="#47d8c7" stroke="#161328" stroke-width="3" stroke-linejoin="round" d="M2 2L31 14L2 26L9 14Z"/>
      <path fill="#d8fff8" d="M6 5L26 14L11 13Z"/>
    </svg>
    <span class="dest"></span>
    <span class="range"></span>
    <svg class="chevron pulse" viewBox="0 0 28 18">
      <path fill="#47d8c7" stroke="#161328" stroke-width="2.6" stroke-linejoin="round" d="M2 2L14 8L26 2L14 16Z"/>
    </svg>
  </div>`

const two = n=>String(n).padStart(2,'0')
export const time = n=>Math.floor(n/6000)+':'+two(Math.floor(n/100)%60)+'.'+two(n%100)
export const gap = n=>(n>0?'+':n<0?'\u2212':'')+(Math.abs(n)/100).toFixed(2)
// Change a label's words in place. Setting textContent swaps its text node
// for a new one, and a node put into the page makes every body:has() rule
// restyle the whole page: with the clock and the distance, every frame.
export const text = (node,value)=>{
  if (node.textContent===value) return
  const words=node.firstChild
  if (value && words?.nodeType===3 && words.data && !words.nextSibling) words.data=value
  else node.textContent=value
}

// When the run last arrived on the summit, on the run's own clock. A new
// arrival is what brings the board's best back on the summit for a while.
let arrival = null
export const arrived = ()=>arrival

// Whether the clock shows by the map: in a run, at its finish and as it is
// called off. Out of one, the map is alone: no word for the mode, as the
// title card and the arrow to the first checkpoint say what to do.
export const timed = ({state}) => state==='run' || state==='done' || state==='left'
// Whether the corner map shows: always but on the results card, however
// free roam was reached (a finish, Go here, a run called off, a teleport).
export const mapped = ({state}) => state!=='done'

export function note(run) {
  const {state,mark,elapsed,best}=run
  if (state==='left') return 'Free roam'
  if (state==='run' && run.t-run.missed < 2.5 && run.missed > run.passed) return 'Missed: turn back'
  if (state==='run' && mark<=1 && elapsed<4) return best ? 'Best  '+time(best.at(-1)) : 'Hit the checkpoints'
  return ''
}

// The name over the pointer's distance: a picked marker's or the
// finish's own label always; a race checkpoint's only while a
// building hides it, naming the faint outline seen through it.
export const tipLabel = (target,seen) =>
  target.label || (seen ? '' : 'Next checkpoint')

// The clock's leg: the leg the next checkpoint ends, but the last
// checkpoint is the finish and is named so while it is still to reach,
// not only once the run is done. A course of one checkpoint is its
// finish from the start.
export function legName({state,mark,course,legs,record}) {
  if (state==='done') return record ? 'New best' : 'Finish'
  if (mark >= course.length-1) return 'Finish'
  return (legs.find(l=>l.end>=mark)||legs.at(-1)).name
}

export function hud(blocks,water,north) {
  const root = document.createElement('aside')
  let controls = null
  root.className='ink-route'
  root.setAttribute('aria-label','Race')
  root.innerHTML=markup
  const get = s=>root.querySelector(s)
  const watch=get('.watch'),leg=get('.leg'),total=get('.total'),timer=get('time'),caption=get('.note')
  const split=get('.split'),hint=get('.hint')
  const named=get('.hint .city')
  const calm=matchMedia('(prefers-reduced-motion: reduce)')
  let fade=0
  const tip=get('.tip'),arrow=get('.tip .arrow'),range=get('.range'),dest=get('.dest')
  const ghost=get('.quill').cloneNode(true)
  tip.insertBefore(ghost,range)
  const local = new Vector3(), head = new Vector3(), feet = new Vector3()
  const map = minimap(root,blocks,water,north)
  document.body.append(root)

  // On a touch screen keep the pointer and its distance off the controls
  // and the map: slide it up off the stick and buttons, down off the pause
  // button and the map, still pointing the same way. On any screen, keep
  // it off the strip of controls while that shows, and off the count of
  // who is playing (live.js).
  const zone=Object.assign([],{at:-1e9})
  function clear() {
    const thumbs=tip.classList.contains('thumbs')
    const strip=controls?.querySelector('.play:not([hidden]) .cue:not([hidden])')
    const cue=strip && +getComputedStyle(strip).opacity>.05 ? strip.getBoundingClientRect() : null
    const pill=document.querySelector('.ink-live.on .chip'),live=pill&&getComputedStyle(pill).visibility==='visible'?pill.getBoundingClientRect():null
    // The city's name and Course beside it, as one.
    const city=document.querySelector('.ink-city.on'),place=city&&getComputedStyle(city).visibility==='visible'?city.getBoundingClientRect():null
    const near=[cue,live,place].filter(r=>r?.width)
    if (!thumbs && !near.length) { if (shift) tip.style.setProperty('--dy','0px'); shift=0; return }
    // The controls move only on a resize or under a thumb: measure them
    // about once a second, leaving out a stick that follows the thumb.
    const now=performance.now()
    if (!thumbs) zone.length=0, zone.at=-1e9
    else if (zone.width!==innerWidth || zone.height!==innerHeight || now-zone.at>1000) {
      zone.length=0
      zone.width=innerWidth; zone.height=innerHeight; zone.at=now
      for (const node of controls.querySelectorAll(':is(.stick:not(.moving),[data-hold],.pause)'))
        zone.push(node.getBoundingClientRect())
      if (!map.canvas.hidden) zone.push(map.canvas.getBoundingClientRect())
    }
    tip.style.setProperty('--dy','0px')
    const box=tip.getBoundingClientRect()
    let dy=0
    for (let pass=0;pass<2;pass++) for (const r of [...zone,...near]) {
      if (!r.width || r.right<box.left-6 || r.left>box.right+6) continue
      const top=box.top+dy, bottom=box.bottom+dy
      if (bottom<r.top-6 || top>r.bottom+6) continue
      dy=r.top+r.bottom>innerHeight ? r.top-6-box.bottom : r.bottom+6-box.top
    }
    shift=dy
    tip.style.setProperty('--dy',Math.round(dy)+'px')
  }
  let shift=0

  // Keep the direction to the next column on screen, including directly
  // behind the camera. With the light in sight the pointer disappears.
  function guide(camera,target,motor,ready=false) {
    if (!target) { tip.hidden=true; return }
    const {point}=target
    const d=camera.position.distanceTo(point)
    const projection=camera.projectionMatrix.elements
    local.copy(point).applyMatrix4(camera.matrixWorldInverse)
    let x=local.x*projection[0], y=-local.y*projection[5]
    const inView=local.z<0 && Math.abs(x)<-.91*local.z && Math.abs(y)<-.88*local.z
    // How big the checkpoint looks: its radius as a share of half the
    // picture's height. Big and in plain sight, it needs no marker. Small,
    // far, or behind a building, a chevron and the distance sit over it.
    const size=(target.r||0)*projection[5]/Math.max(.001,-local.z)
    const seen=!motor || motor.cast(camera.position,point,.03)>d-.4
    // On the summit the tag stays on the first one and says how far down
    // it is, so it reads as a dive and not as a target up in the sky.
    tip.hidden=!ready && inView && seen && size>.14
    if (tip.hidden) return
    tip.classList.toggle('mark',inView && !ready)
    if (inView && !ready) y-=Math.min(size,.5)*-local.z
    if (local.z>0) {
      x+=Math.sign(x||1)*local.z
      y*=.23
    }
    const scale=inView ? -local.z : Math.max(.0001,Math.hypot(x/.83,y/.69))
    const px=.5+.5*x/scale
    let py=.5+.5*y/scale
    // The marker over a small sphere never sits on Rook: when the sphere is
    // behind him, it goes above his head.
    if (inView && !ready && motor) {
      head.copy(motor.position).y+=2.6
      feet.copy(motor.position).y-=.3
      head.project(camera); feet.project(camera)
      const hx=.5+.5*head.x, top=.5-.5*head.y, bottom=.5-.5*feet.y
      const wide=70/Math.max(1,innerWidth), tall=80/Math.max(1,innerHeight)
      if (head.z<1 && Math.abs(px-hx)<wide && py>top && py-tall<bottom) py=top-.01
    }
    tip.style.setProperty('--x',px*100+'%')
    tip.style.setProperty('--y',py*100+'%')
    controls ??= document.querySelector('.ink-controls')
    tip.classList.toggle('thumbs',!!controls?.classList.contains('touch'))
    tip.classList.toggle('by-watch',px*innerWidth<246)
    tip.classList.toggle('by-clock',px*innerWidth>innerWidth-246)
    tip.classList.toggle('past',inView)
    tip.classList.toggle('ready',ready && inView)
    arrow.style.display=inView?'none':''
    ghost.style.display=inView?'':'none'
    if (!inView) arrow.style.transform='rotate('+Math.atan2(y,x*camera.aspect)+'rad)'
    clear()
    text(dest,tipLabel(target,seen))
    const meters=motor ? motor.position.distanceTo(point) : d
    const drop=motor ? Math.round(motor.position.y-point.y) : 0
    text(range,ready && drop>20 ? '\u2193 '+drop+' m' : Math.round(meters)+' m')
  }

  // `others`: the crowd, if there is one, for the map (minimap.js).
  function draw(camera,run,others) {
    root.hidden=false
    const {state,mark,elapsed,course,best,splits,t,passed}=run
    const racing=timed(run)
    watch.hidden=!racing
    if (run.hint) {
      const name=run.named?.() || cityName()
      text(named,name)
      if (named.classList.contains('long')!==name.length>14) named.classList.toggle('long')
    }
    // The card goes at once, for whatever reads it, and fades out on screen.
    if (hint.hidden!==!run.hint) {
      hint.hidden=!run.hint
      clearTimeout(fade)
      hint.classList.toggle('fading',!run.hint && !calm.matches)
      if (!run.hint) fade=setTimeout(()=>hint.classList.remove('fading'),650)
    }
    if (state==='ready') arrival=passed
    // The map in every state but the results: the course on it on the
    // start and in a run, and anywhere else the city alone, with no marks
    // of the course.
    const shows=mapped(run)
    map.canvas.hidden=!shows
    root.classList.toggle('mapped',shows)
    if (shows) map.draw(run,camera,t,!run.roaming && (state==='ready' || state==='run'),others)
    if (!racing) {
      // Free roam: guide to the building/subway picked on the big
      // map, clearing on arrival.
      let target = state==='ready' ? course[mark] : null
      const wp = !target && run.roaming ? getWaypoint() : null
      if (wp && run.motor) {
        const d = Math.hypot(wp.x-run.motor.position.x,
          wp.z-run.motor.position.z)
        if (d < 12) setWaypoint(null)
        else target = {point:new Vector3(wp.x,wp.y??0,wp.z),r:3,
          label:waypointLabel(wp)}
      }
      guide(camera,target,run.motor,state==='ready')
      return
    }
    const done=state==='done'
    text(leg,legName(run))
    text(total,mark+' / '+course.length)
    const clock=done ? splits.at(-1) : Math.round(elapsed*100)
    timer.classList.toggle('long',clock>=60000)
    text(timer,time(clock))
    // Against your best run, at the ring just passed: green ahead, red behind.
    // Nothing on a first run, so there is only ever one clock.
    const i=splits.length-1
    const delta=i>=0 && best && !(done && run.record) ? splits[i]-best[i] : null
    const fresh=delta!==null && state!=='left' && (done || t-passed<2.6)
    split.hidden=!fresh
    if (fresh) {
      split.classList.toggle('ahead',delta<0)
      split.classList.toggle('behind',delta>0)
      text(split,gap(delta))
    }
    text(caption,note(run))
    guide(camera,state==='run' ? course[mark] : null,run.motor)
  }
  return {draw,hide(){root.hidden=true},dispose(){root.remove()}}
}

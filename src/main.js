import {Texture,Color,Mesh,RingGeometry,MeshBasicMaterial} from 'three'
import {expansionSettings} from './expansion/settings.js'
import {EYES_INTRO,INTRO_WARM_POSES,INTRO_FADE,INTRO_FOV_LIFT,createSettleGate,introPose,lensSpec,lensPaths,lensCamera,eyesOpacity} from './title-transition.js'
import {load,person} from './load.js'
import {makeStage,makeRenderer} from './render/index.js'
import {openContext,stillborn} from './render/open.js'
import {release} from './render/release.js'
import {sheetBudget} from './render/budget.js'
import {play,beat,preloadExpansion} from './game/play.js'
import {controls} from './game/controls.js'
import {outfitPanel,characterGate} from './game/input/outfits.js'
import {createSound} from './sound.js'
import {cameraAssist} from './game/input/assist.js'
import {lookSettings} from './game/input/sense.js'
import {multiplayer} from './game/multiplayer.js'
import {haptics} from './game/input/haptics.js'
import {study} from './study.js'
import {playStats} from './game/stats.js'
import {raceAttempts} from './game/attempts.js'
import {course as chosen} from './game/routes/chosen.js'
import {lookOf,looks} from './game/look.js'
import {perf} from './perf.js'
import {createReleaseChip} from './hud.js'
import {createFreezeCapture} from './freeze-capture.js'
import {createDevStats} from './dev-stats.js'
import {firstView,atBottom,picked,probe} from './probe.js'
import {figureShadows} from './player/shade.js'
import {graphics,returns} from './graphics.js'
import {looker} from './render/fault.js'
import {vitals,refusal,family} from './vitals.js'
import {installErrorReporting} from './error-report.js'
import {leaderboard,ownBest,player,follow} from './game/routes/board.js'
import {savedBest} from './game/routes.js'
import {closet,v2Successor} from './game/closet.js'
import {progressionUnlockKeys} from './progression.js'
import {webs,swatch} from './game/fiber/webs.js'
import {racePanel} from './game/routes/panel.js'
import {usernameSection} from './game/routes/username.js'
import {island,remember,linkedMap,mapName,cities} from './map.js'
import {multiplayerPanel} from './crowd/panel.js'
import {invited} from './crowd/rooms.js'
import {armOf,budget,TRIAL} from './budget.js'
import {splitMode,wideMode} from './island/perf/runs.js'
import {earlyMode,androidPhone} from './island/perf/early.js'
import {livePill,courseButton,mapPanel,hold} from './game/live.js'
import {controlsPanel} from './game/input/guide.js'
import {fpCamValue} from './game/input/menu.js'
import {dancer} from './game/dances.js'
import {atlas} from './game/routes/atlas.js'
import {door} from './game/routes/plot.js'
import {free,ends,aim,landing,arrived,grounds} from './game/routes/travel.js'

let canvas=document.getElementById('scene')
const screen=document.getElementById('dawn')
const dial=document.getElementById('dawn-progress')
const message=document.getElementById('dawn-message')
const percent=document.getElementById('dawn-percent')
const stageLine=document.getElementById('dawn-stage')
// The loading lenses wear the worn mask's real outline, so the
// fade lands shape-on-shape, not just box-on-box.
function setDawnEyes(personId,outfit){
  const el=document.getElementById('dawn-eyes')
  if(!el)return null
  const spec=lensSpec(personId,outfit)
  const paths=lensPaths(spec)
  el.querySelectorAll('.lens').forEach((g,i)=>{
    g.querySelector('.rim').setAttribute('d',paths[i].rim)
    g.querySelector('.rim').setAttribute('fill',spec.trim)
    g.querySelector('.white').setAttribute('d',paths[i].white)
  })
  return spec
}
const params=new URLSearchParams(location.search)
const proof=__CAPTURE__&&params.has('proof')
// Uncaught errors go to the Worker's /errors log (error-report.js);
// never from a capture, and ?errors=off opts a page out.
installErrorReporting({enabled:!proof,city:mapName})
// The capture target can also run the real loop and menus, to test them step by step.
const live=proof&&params.has('live')
// The radio, the game's music (radio/index.js), loads once play begins;
// ?radio=0 leaves it out, as a capture does, and the score is the music.
// ?radio=1 brings it into a capture, to see where it sits.
const tuner=params.get('radio')==='1'||params.get('radio')!=='0'&&!proof
let lost=false,again=false,refused='silent'
// Everyone else in the city, once joined (crowd/): left at once when the
// graphics are lost, so a page that reloads to get them back is one player.
let people=null
// Multiplayer or single player (the Multiplayer panel), kept in this browser.
const online=multiplayer()
// A friend's room, from an invite's link (#room=manhattan-2, crowd/rooms.js),
// joined when the crowd is: the link leaves the address at once, so a
// reload or a link copied from here is the page's own.
let invite=invited(location.hash,cities.map(c=>c.name))
if(invite?.city!==mapName)invite=null
if(invite)history.replaceState(history.state,'',location.pathname+location.search)
// Whether a page in this tab lost its graphics, or died, with the crowd on
// or, on a phone, on its way (crowd/index.js, mark()): then this tab does
// not join again by itself.
const shy=(()=>{try{return sessionStorage.getItem('swing-crowd')==='in'}catch{return false}})()
// Whether a context has lived, whether the game has drawn its first frame, and
// what a loss now would end (realtime): a run under way, the course maker.
// While the first one is being opened, its loss is not the page's.
let opening=false,lived=false,started=false,ending=()=>({})
// What the GPU holds, once there is a renderer: told on the performance
// timeline as the graphics are lost (gfx:lost), with what the crowd drew.
let holding=()=>null
// A paint yield: resolving inside rAF continues before the browser paints,
// so progress set just before a chunk would never be seen. Two frames let
// the loading screen actually update. But rAF never fires in a hidden tab,
// so a load started (or left) in the background would hang on the first
// yield forever: hidden, there is no paint to wait for and a timer yields
// instead; visible, a timeout still rescues a page whose frames have
// stalled (occluded, throttled) so loading always makes progress.
const later=()=>new Promise(resolve=>{
  if(document.hidden)return setTimeout(resolve,0)
  let settled=false
  const finish=()=>{if(!settled){settled=true;clearTimeout(timer);resolve()}}
  const timer=setTimeout(finish,200)
  requestAnimationFrame(()=>requestAnimationFrame(finish))
})
// How long the way to a spot picked on the big map waits at most for the
// city there to arrive, in seconds, as the way to a course's start does.
const TRIP=14
// In Manhattan a phone's High stays within the light tier's pixels and samples.
const gfx=graphics(params,proof,{capPhoneHigh:island,city:mapName}),{low,quality,portions}=gfx
const report=proof?null:vitals()
// A step of the level of detail is told before anything is made again for
// it (alive.js, acts): this hears of it first.
quality.on(()=>report?.act('size'))
// Whether the island starts its workers with the page (island/perf/early.js):
// chosen once, here, before they could be: always on an Android phone, else
// half of pages each way, counted.
const early=island?earlyMode(params.get('early'),androidPhone({agent:navigator.userAgent,
  coarse:matchMedia('(pointer:coarse)').matches,width:window.screen.width,height:window.screen.height}),proof):null
if(early?.drawn)report?.early(early.on?'on':'off')
// Each city's builder is a module of its own, and a page loads only its
// city's, asked for as the page starts: it arrives beside the scene. Started
// early, the island's workers start as soon as it has come, to be ready for
// its build.
const islandModule=island?import('./island/index.js').then(m=>{if(early.on)m.hire(low);return m}):null
const builder=island?islandModule.then(m=>m.island):import('./world.js').then(m=>m.city)
preloadExpansion()

// The percentage is whole numbers, but the dial moves by the raw share:
// late loading advances in steps of a tenth of a percent or so, and a
// dial quantised to the percentage would sit still for several of them.
// Neither ever goes backwards.
let shown=0
function progress(value){
  shown=Math.max(shown,Math.min(1,value))
  const v=Math.round(shown*100)
  dial.setAttribute('aria-valuenow',v)
  dial.style.setProperty('--fraction',shown)
  percent.textContent=v+'%'
}
// What the loading is at, in words, on its own line under the percentage,
// set once a stage: it is read out too. It goes quiet once the graphics are
// lost or the load has failed.
const stage=text=>{
  if(lost||screen.classList.contains('error')||stageLine.textContent===text)return
  stageLine.textContent=text
}

// Set by realtime(): plays the Eyes Open intro on the live character.
let introApi=null

function failed(reason,error){
  if(error)report?.error(error)
  report?.stage('failed')
  screen.classList.remove('ready')
  screen.classList.add('error')
  message.textContent=reason
  screen.querySelector('button').hidden=false
}

function watch(scene){
  scene.addEventListener('webglcontextlost',e=>{
    // A canvas tried or given up while opening (render/open.js). Nothing else
    // hears of it either, or the browser would go on trying to restore it.
    if(opening||scene!==canvas)return e.stopImmediatePropagation()
    gone(e)
  })
  scene.addEventListener('webglcontextcreationerror',e=>{refused=refusal(e.statusMessage)})
  // When the browser hands the context back, reload by itself, a few times at
  // most (graphics.js, returns). After that the button does.
  scene.addEventListener('webglcontextrestored',()=>{
    if(scene!==canvas)return
    report?.restored()
    if(again)inSight(anew)
  })
}
function gone(e){
  e?.preventDefault()
  if(lost)return
  lost=true
  try{
    const s=people?.stats
    performance.mark('gfx:lost',{detail:{playing:started,memory:holding(),
      crowd:s&&{tier:s.tier,others:s.others,figures:s.figures,full:s.full,lines:s.lines}}})
  }catch{/* No timeline. */}
  report?.lost(gfx.before,gfx.lowest(canvas.clientWidth,canvas.clientHeight))
  // Nothing of the crowd's may keep the page from coming back.
  try{people?.stop()}catch{}
  // The scene's source data is released after upload, so it cannot be
  // restored in place. Reload, at the same settings.
  const ended=ending()
  again=gfx.lost({playing:started,...ended})
  // Where every context was lost at birth (render/open.js), nothing the page
  // can ask for helps: the browser must start afresh.
  const button=()=>failed(lived?'The graphics connection was lost. Try again.':
    'The browser’s graphics have stopped. Close the browser completely, then open it again.')
  // A page that shows an error already keeps its button.
  if(!again||!lived||screen.classList.contains('error'))return button()
  screen.classList.remove('ready')
  percent.textContent=''
  stageLine.textContent=''
  message.textContent='Restarting the graphics.'+over(ended)
  // The browser most often gives the context back within a second or two.
  inSight(()=>setTimeout(button,returns.wait))
}
// Reload by itself, counted (graphics.js, returns.most).
const anew=()=>{if(gfx.reload())location.reload()}
const over=({run})=>run?' Your run has ended.':''
// Now, or when the player comes back to a page out of sight.
function inSight(then){
  if(!document.hidden)return then()
  document.addEventListener('visibilitychange',function seen(){
    if(document.hidden)return
    document.removeEventListener('visibilitychange',seen)
    then()
  })
}
watch(canvas)
function fresh(old){
  canvas=old.cloneNode(false)
  watch(canvas)
  old.replaceWith(canvas)
  return canvas
}
screen.querySelector('button').onclick=()=>location.reload()

// Someone other than Rook: their model and their module, fetched together,
// once. Without them, for any reason, Rook plays.
const arrivals=new Map()
function join(who,onProgress){
  if(!who.look)return Promise.resolve(null)
  if(!arrivals.has(who.id))arrivals.set(who.id,Promise.all([who.base?Promise.resolve(null):person(who.id,onProgress),who.look()])
    .then(([asset,look])=>({id:who.id,asset,look})).catch(()=>{
      arrivals.delete(who.id)
      return null
    }))
  return arrivals.get(who.id)
}

// The fastest finish this browser knows of: its own best splits, or its
// best on the boards, in hundredths.
function fastest(){
  const times=[savedBest()?.at(-1),ownBest()].filter(t=>t>0)
  return times.length?Math.min(...times):null
}

// Someone else's person, built as the player is, for the others in the
// city (crowd/actors.js), by their place in looks.person.
function castOf(game,wardrobe){
  return place=>{
    const who=wardrobe.people.find(p=>p.id===looks.person[place])
    if(!who)return null
    if(!who.look)return game.castLater(who.id).then(made=>made.pattern())
    return join(who).then(joined=>joined&&game.castLater(joined.id,joined.asset,joined.look).then(made=>made.pattern()))
  }
}

function realtime(ctx,game,wardrobe){
  const assist=cameraAssist(),pulse=haptics(),sense=lookSettings()
  // Sound and the radio are on by default. Browsers let them start on the first key or tap.
  for(const type of ['keydown','pointerdown','pointerup','touchend'])addEventListener(type,()=>{sound.start()},{capture:true})
  // Both records carry the look played in: three short ids, nothing more.
  const looking=()=>lookOf(wardrobe)
  const stats=playStats(looking)
  const {state,race}=game
  // One record per race attempt, beside the play counts and under their switch.
  const attempts=raceAttempts(stats,race,()=>({course:chosen.version,physics:chosen.physics,input:ui.device,
    assist:assist.on,tier:low?'low':'high',veteran:!!savedBest()}),looking)
  // A finished run goes on the board from its results card.
  const board=leaderboard()
  let card=0,tabbed=false,prize=[]
  // Courses players make (game/courses), once loaded, and the attempts at a
  // published one, recorded as the city's are, under its key.
  let courses=null,coming=null,courseRace=null,courseKey=null,courseAttempts=null
  ending=()=>{
    const run=race.state==='run'||!!courses?.running
    attempts?.lost()
    courseAttempts?.lost()
    // The maker, or a test run from it. A course from a link is in the address.
    return {run,maker:!!courses?.current&&!linkedMap()}
  }
  // G dances on whoever plays, and Left and Right switch the dance (dances.js);
  // on touch the Dance button dances and Emote switches. Its name shows a
  // moment in the note at the foot of the screen, naming that device's switch.
  const dancing=dancer({actor:()=>game.actor,say:text=>ui.say(text,1800),
    hint:()=>ui.device==='touch'?'Emote button for the next dance':'← → to switch'})
  // Freeze capture exists only in Dev mode. Off: freezeCapture stays null,
  // no observer/ring/DOM is created and paint does no capture work.
  let freezeCapture=null
  // Dev stats overlay, same rule as freeze capture: it exists only with
  // Dev Mode + Stats on. Off: no DOM, no ring, no per-frame work.
  let devStats=null
  const devStatsSample=()=>{
    const info=ctx.renderer.info,exp=game.expansion,mem=performance.memory
    const hitch=perf.hitchStats()
    return {calls:info.render.calls,triangles:info.render.triangles,
      programs:info.programs?.length??0,geometries:info.memory.geometries,
      textures:info.memory.textures,gpu:ctx.held(),merged:ctx.island?.merged??null,
      heap:mem?{used:mem.usedJSHeapSize,total:mem.totalJSHeapSize,limit:mem.jsHeapSizeLimit}:null,
      people:exp?.streetLife?.people?.length,cars:exp?.streetLife?.trafficStates?.size,
      enemies:exp?.combat?.enemies?.filter(e=>e.hp>0).length,
      heli:!!exp?.helicopter?.state?.present,
      width:canvas.width,height:canvas.height,dpr:devicePixelRatio,
      quality:quality.mode,qualityLevel:quality.name,qualityScale:quality.scale,
      qualityEffort:quality.effort,city:mapName,position:game.motor.position,
      speed:game.motor.velocity.length(),mode:game.motor.action.mode,
      hitches:hitch.hitches,freezes:hitch.freezes,worstHitch:hitch.worst}
  }
  const setDevStats=()=>{
    if(expansionSettings.devMode&&expansionSettings.devStats&&!devStats)
      devStats=createDevStats({sample:devStatsSample})
    else if((!expansionSettings.devMode||!expansionSettings.devStats)&&devStats){
      devStats.stop();devStats=null
    }
  }
  const freezeContext=()=>{
    const p=game.motor.position,nearby=[]
    const places=[...(game.expansion?.places??[])]
      .map(place=>({place,d:Math.hypot(place.x-p.x,place.z-p.z)}))
      .sort((a,b)=>a.d-b.d).slice(0,4)
    for(const {place,d} of places)nearby.push(`${place.kind}:${place.name} ${Math.round(d)}m`)
    const sub=game.expansion?.subway
    if(sub?.ride)nearby.push(`subway:riding dir ${sub.ride.dir}`)
    else if(sub?.boardable)nearby.push('subway:boardable train')
    const heli=game.expansion?.helicopter?.state
    if(heli?.present)nearby.push(`helicopter:${Math.round(Math.hypot(heli.position.x-p.x,heli.position.z-p.z))}m`)
    return {position:{x:p.x,y:p.y,z:p.z},mode:game.motor.action.mode,
      speed:game.motor.velocity.length(),yaw:game.motor.yaw,nearby,
      systems:{city:mapName,quality:quality.mode,view:game.lens.view,
        weather:expansionSettings.weather,sky:expansionSettings.sky,
        traffic:expansionSettings.traffic,people:expansionSettings.people,
        outfit:wardrobe.worn.id,person:game.playing}}
  }
  const setFreezeCapture=()=>{
    if(expansionSettings.devMode&&!freezeCapture){
      freezeCapture=createFreezeCapture({enabled:true,city:mapName,
        context:freezeContext,stats:()=>perf.hitchStats()})
      window.__swingFreezeCapture=freezeCapture
    }else if(!expansionSettings.devMode&&freezeCapture){
      freezeCapture.stop();freezeCapture=null
      delete window.__swingFreezeCapture
    }
  }
  let flipQueue=null
  const heldFlip=dir=>{flipQueue=dir}
  const actions={
    sound,
    toggleNight(){state.night=!state.night;sync()},
    toggleHealth(){expansionSettings.toggleHealth();sync()},
    toggleDevMode(){
      expansionSettings.toggleDevMode()
      setFreezeCapture();setDevStats()
      game.actor.setExpressiveLenses?.(expansionSettings.expressiveLenses);game.actor.setAnimSource?.(expansionSettings.devMode?expansionSettings.animLab:'hybrid')
      // Dev off: a worn or merely previewed dev-only suit moves to its
      // own V2 successor, so neither stays on the figure hidden.
      if(!expansionSettings.devMode&&(wardrobe.worn.dev||previewSet?.dev)){
        if(wardrobe.worn.dev)wardrobe.choose(v2Successor(wardrobe.worn.id).id)
        if(previewSet?.dev)previewSet=v2Successor(previewSet.id)
        wearAndRefresh(previewSet||wardrobe.worn,game.actor,!previewSet)
      }
      character.paint();sync()
    },
    async copyFreezeReport(){
      if(!expansionSettings.devMode||!freezeCapture)return
      // copy() records 'copied'/'failed' on the capture itself and
      // does not throw for a clipboard refusal; sync() reads that
      // state back, so the tile names the failure instead of
      // silently staying on "Copy report".
      await freezeCapture.copy()
      sync()
    },
    cycleWeather(){expansionSettings.cycle('weather');sync()},
    cycleSky(){expansionSettings.cycle('sky');sync()},
    cycleTraffic(){expansionSettings.cycle('traffic');sync()},
    cyclePeople(){expansionSettings.cycle('people');sync()},
    cycleStyle(){expansionSettings.cycle('style');sync()},
    toggleDevStats(){if(expansionSettings.devMode){expansionSettings.toggleDevStats();setDevStats();sync()}},
    cycleAnimLab(){if(expansionSettings.devMode){expansionSettings.cycle('animLab');game.actor.setAnimSource?.(expansionSettings.animLab);
      // Like FP cam: the comparison only shows back in play, where
      // the pause row is gone, so name the source now playing.
      ui.say('Anim lab '+({hybrid:'Best mix',mixamo:'Mixamo',supavoxel:'SupaVoxel',stride:'Stride'}[expansionSettings.animLab]||'Best mix'),2600);sync()}},
    toggleExpressiveLenses(){expansionSettings.toggleExpressiveLenses();game.actor.setExpressiveLenses?.(expansionSettings.expressiveLenses);
      // Like FP cam: the effect is on the mask, subtle in third
      // person and unseen in first, and the pause row naming it is
      // gone back in play, so toast the state now playing.
      ui.say('Expressive lenses '+(expansionSettings.expressiveLenses?'on':'off'),2600);sync()},
    cycleFpCam(){expansionSettings.cycle('fpCam');
      ui.say('FP cam '+fpCamValue(expansionSettings.fpCam),2600);sync()},
    // The raised hood is always cut and shown/hidden live by a pigment
    // repaint (player/hood.js): toggling saves the choice and applies
    // it to the figure at once, with no reload. The hood belongs to a
    // jacket: over a suit it cannot be raised, and the stored jacket
    // preference is left as it was for the next jacket.
    toggleHood(){if(wardrobe.worn.suit)return;expansionSettings.toggleHood();
      game.actor.setHood?.(expansionSettings.hoodUp);refresh=true;sync()},
    togglePause(){
      // The course maker and a course's own cards hold the game until done.
      if(courses?.holds)return
      // Escape, B or a click outside the big map opened from the menu goes
      // back to the page it was opened from.
      if(chart.showing&&chart.from!=='play')return shut(chart.from)
      state.paused=!state.paused
      // Opening the menu is a moment to look for a board that was out of reach.
      if(state.paused){stats?.idle();board.retry()}
      // Closing the results card returns the city to free roam, with no
      // course until a restart.
      else{
        tabbed=false
        if(race.finished)race.roam()
        // The same for a published course's run, which ends the course.
        courses?.roam()
      }
      sync()
    },
    quality(){gfx.cycle();sync()},
    toggleSound(){sound.toggle();sync()},
    // M, and the tuner's power switch: the music on or off, the radio or the
    // game's own score.
    toggleMusic(){sound.toggleMusic();sync()},
    // U: the tuner, as a tap on its pill (on a gamepad, the pill is on the
    // pause menu's way round).
    openRadio(){radio?.toggle(true)},
    assist,
    sense,
    haptics:pulse,
    multiplayer:online,
    toggleAssist(){assist.set(!assist.on);sync()},
    // V, a tap of a gamepad's View button, or the pause menu's View switch:
    // step between the boom and the eyes (game/first-person.js). Kept.
    toggleView(){
      const view=game.lens.toggleView()
      ui.say(view==='first'?'First person':'Third person',1400)
      sync()
    },
    // Off leaves the room at once and lets go of all of it; on begins as
    // a new page would.
    toggleMultiplayer(){
      online.set(!online.on)
      if(online.on)together(0)
      else apart()
      sync()
    },
    toggleHaptics(){pulse.set(!pulse.on);sync()},
    board(){tabbed=false;panel.board('menu')},
    // Tab, from play or the pause menu: the leaderboard, and Tab again to leave it.
    // It opens whatever the board's state -- still loading, out of reach,
    // stale, or no board on this site -- and the panel says which, rather
    // than Tab silently doing nothing (routes/board.js emptyBoard).
    leaderboard(){
      if(panel.showing){
        panel.back()
        if(tabbed)this.togglePause()
      }else{
        tabbed=!state.paused
        if(tabbed)this.togglePause()
        panel.board(race.finished||courses?.finished?'results':'menu',tabbed)
      }
    },
    // The map's key, a click or tap on the corner map, Y on a gamepad,
    // or the big map's Close: the big
    // map over a still frame, as the leaderboard opens from play. Again, it
    // goes back to play, or to the menu it was opened from. Not on the
    // results card, nor in the moment before it comes up.
    map(){
      if(courses?.holds)return
      const step=door({showing:chart.showing,from:chart.from,paused:state.paused,viewing:ui.menu.viewing,
        finished:race.finished,able:!!race.chart})
      if(step?.close==='play')this.togglePause()
      else if(step?.close)shut(step.close)
      else if(step?.open){
        if(step.open==='play')this.togglePause()
        chart.open(step.open)
      }
    },
    // View map, on the Map page: the big map, and back to the page as it closes.
    look(){
      if(courses?.holds||!race.chart||race.finished||!state.paused)return
      chart.open('map')
    },
    // T, a tap on the race's arrow or a click of the right stick turns the
    // view to the sphere the race leads to.
    face(){if(!state.paused)game.lens.face()},
    airborne(){const m=game.motor.action.mode;return m==='air'||m==='swing'||m==='jump'},
    // G: a dance, never in the menu or the course maker. The arrows switch
    // it only while one plays (controls.js).
    dance(){if(!state.paused&&!courses?.holds)dancing.toggle()},
    flipFront(){if(state.paused)return;if(this.airborne())heldFlip('front');else this.face()},
    flipBack(){if(state.paused)return;if(this.airborne())heldFlip('back');else this.toggleHood()},
    introSkip(){if(typeof intro!=='undefined'&&intro)intro.skip=true},
    get dancing(){return dancing.on},
    previousDance(){if(!state.paused)dancing.step(-1)},
    nextDance(){if(!state.paused)dancing.step(1)},
    // R always goes back to the summit. During a run or on its results
    // card that clears the race too, for a clean retry from the start.
    // During a course a player made, its own start; in the maker, nothing.
    reset(){
      trip?.note?.()
      trip=null
      if(courses?.holds)return
      if(courses?.racing)courseAttempts?.restart()
      if(courses?.retry())return resume()
      heard();attempts?.restart();stats?.reset();game.summit();resume()
    },
    // Make a course, from the pause menu (game/courses).
    maker(){making().then(c=>{if(!c)return;resume();c.make()})},
    // Out of a course from a link, into free roam where the player is.
    leaveCourse(){courses?.leave()},
    // On a course this browser published, its page, with its link.
    ownCourse(){courses?.page()},
    // The course list: this city's own race, from its start, out of the
    // maker or any course; or a community course, raced as its link would
    // be, in its own city.
    mainCourse(){
      const away=!!courses?.current
      courses?.home()
      if(away||race.roaming||race.finished||race.state==='idle')this.reset()
      if(away)race.retitle()
    },
    pickCourse(entry){
      if(entry.city&&entry.city!==mapName){location.hash='c='+entry.code+'&p='+entry.id;return}
      making().then(c=>{if(c?.choose(entry))resume()})
    }
  }
  const ui=controls(canvas,actions)
  const releaseChip=createReleaseChip()
  // Without the radio, the game's own score is the music.
  let radio=null
  if(!tuner)sound.soundtrack(true)
  else import('./radio/index.js').then(m=>{
    radio=m.radio({sound,paused:()=>state.paused,
      hold(on){if(on!==state.paused)actions.togglePause()},
      music:()=>actions.toggleMusic(),
      keep:(node,back)=>ui.menu.keep(node,back)})
    // Where there are no stations, the pause menu's switch is the music's.
    if(!radio.offered)ui.menu.rename?.('toggleMusic','Music')
    sync()
  }).catch(()=>{sound.soundtrack(true);sync()})
  // The Character panel, offered to the pause menu: a person, an outfit or a
  // rope color applies at once, on the figure behind it.
  // The player's name, the leaderboard's, is its first section: changed
  // there, and told to the others in the city as it changes.
  // Customizer preview state: what is being tried on without equipping,
  // and the camera/yaw to restore when the screen closes.
  let previewSet=null,previewPersonId=null,previewFrame=null
  // A character model lands whenever it lands; only the latest preview,
  // equip or restore may swap the figure then (characterGate).
  const personGate=characterGate()
  // Wear a set and draw it, now and again when its load lands. The
  // customizer runs paused, and a paused frame is drawn only when
  // refresh is set (paint below): the hover frame alone is drawn
  // before an uncached baked suit's textures and shell arrive, so it
  // shows the procedural fallback on the tailored figure -- blurry
  // and low beside the clicked suit, whose choose() happened to set
  // refresh again after the load had landed. Redrawing on ready
  // (textures applied and shell swapped in, player/index.js) makes
  // the hover preview the same actual suit, at the same quality, as
  // equipping it, with no click needed; the hologram then dissolves
  // over that frame instead of revealing the stale fallback. A stale
  // load landing after another hover only redraws the current figure
  // (the atlas and shell swaps are guarded to the wanted suit), and
  // a failed load redraws its fallback the same way.
  // `equipped` pins the chosen suit's atlas in the texture cache
  // (player/index.js wear), so hover previews cannot evict it and
  // restoring it on close shows the actual suit, not the fallback.
  const wearAndRefresh=(set,actor=game.actor,equipped=false)=>{
    const load=actor.wear(set,equipped)
    refresh=true
    load?.ready?.then(()=>{refresh=true},()=>{refresh=true})
    return load
  }
  const standPose=()=>{
    const a=game.motor.action
    game.actor.update(game.t,0,0,true,{mode:'ground',age:1,velocity:a.velocity,hand:0,
      anchor:null,wall:null,impact:0,tension:0,moveAge:0})
  }
  const character=outfitPanel({name:usernameSection({board}),wardrobe:{
    get list(){return wardrobe.list},
    get worn(){return wardrobe.worn},
    choose(id){
      const answer=wardrobe.choose(id)
      previewSet=null
      wearAndRefresh(answer.set,game.actor,true)
      return answer
    },
    // Returns the suit's load state ({cached, ready}, player/index.js)
    // so the customizer can hold its hologram placeholder until a
    // not-yet-decoded baked suit has actually landed -- and, via
    // wearAndRefresh, redraws the paused preview with that suit the
    // moment it lands, hovered or clicked alike.
    preview(set){previewSet=set;return wearAndRefresh(set)},
    cancelPreviewPerson(){personGate.cancel()},
    async previewPerson(id){
      const mine=personGate.begin('preview')
      const who=wardrobe.people.find(p=>p.id===id)
      if(!who)return wardrobe.person
      if(game.playing===id){previewPersonId=null;return who}
      const joined=who.look?await join(who):null
      // Superseded while loading (another character, an outfit, the
      // panel closing): the figure stays whoever the newer choice made
      // it, never this late arrival.
      if(!personGate.current(mine))return wardrobe.person
      if(who.look&&!joined)return wardrobe.person
      previewPersonId=id
      const prev=game.actor,next=game.swap(who.id,joined?.asset,joined?.look)
      if(previewFrame){prev.studio?.(false);next.studio?.(true)}
      next.setExpressiveLenses?.(expansionSettings.expressiveLenses);next.setAnimSource?.(expansionSettings.devMode?expansionSettings.animLab:'hybrid')
      wearAndRefresh(previewSet||wardrobe.worn,next,!previewSet)
      release(ctx,next.root)
      standPose()
      refresh=true
      return who
    },
    previewWeb(id){
      const line=webs.find(r=>r.id===id)
      if(line){game.web(line);refresh=true}
    },
    async restorePreview(){
      // Closing supersedes a preview still loading, so it cannot swap
      // in during play; an equip already made still lands (gate).
      const mine=personGate.begin('restore')
      previewSet=null
      wearAndRefresh(wardrobe.worn,game.actor,true)
      game.web(wardrobe.web)
      if(previewPersonId&&game.playing!==wardrobe.person.id){
        previewPersonId=null
        const who=wardrobe.person
        const joined=who.look?await join(who):null
        // Reopened and browsing again, or the equipped model could not
        // load: leave the figure as the newer choice made it rather
        // than swapping in a model-less figure over it.
        if(!personGate.current(mine)||(who.look&&!joined)){refresh=true;return}
        const prev=game.actor,next=game.swap(who.id,joined?.asset,joined?.look)
        if(previewFrame){prev.studio?.(false);next.studio?.(true)}
        next.setExpressiveLenses?.(expansionSettings.expressiveLenses);next.setAnimSource?.(expansionSettings.devMode?expansionSettings.animLab:'hybrid')
        wearAndRefresh(wardrobe.worn,next,true)
        release(ctx,next.root)
      }
      previewPersonId=null
      refresh=true
    },
    // Frame the figure full-body in the customizer's preview window, in
    // a studio instead of the city: everything else in the scene is
    // hidden over a dark backdrop and the figure takes its own key+rim
    // light (player/layers.js), bright and true-coloured whatever the
    // hour or weather. Camera, heading, scene and light return on close.
    framePreview(on){
      const cam=ctx.camera
      if(on){
        if(previewFrame)return
        const hidden=ctx.scene.children.map(o=>[o,o.visible])
        for(const [o] of hidden)o.visible=o===game.actor.root
        previewFrame={pos:cam.position.clone(),quat:cam.quaternion.clone(),yaw:game.motor.yaw,
          fov:cam.fov,near:cam.near,hidden,background:ctx.scene.background}
        // The preview is framed for the boom's lens, whatever view play
        // is in: first person's wide field would shrink the figure.
        cam.fov=44;cam.near=.097;cam.updateProjectionMatrix()
        ctx.scene.background=new Color(0x050b14)
        game.actor.studio?.(true)
        standPose()
        const p=game.actor.root.position,yaw=game.motor.yaw
        const fwd={x:Math.sin(yaw),z:Math.cos(yaw)}
        const right={x:fwd.z,z:-fwd.x}
        const dist=cam.aspect<1?5.8:4.4
        cam.position.set(p.x+fwd.x*dist-right.x*.55,p.y+1.30,p.z+fwd.z*dist-right.z*.55)
        cam.lookAt(p.x-right.x*1.05,p.y+.90,p.z-right.z*1.05)
        refresh=true
      }else if(previewFrame){
        cam.position.copy(previewFrame.pos)
        cam.quaternion.copy(previewFrame.quat)
        cam.fov=previewFrame.fov;cam.near=previewFrame.near;cam.updateProjectionMatrix()
        game.motor.yaw=previewFrame.yaw
        game.actor.root.rotation.y=previewFrame.yaw
        game.actor.studio?.(false)
        for(const [o,visible] of previewFrame.hidden)o.visible=visible
        ctx.scene.background=previewFrame.background
        previewFrame=null
        refresh=true
      }
    },
    // Only the people whose models were packed with this build.
    people:wardrobe.people.filter(p=>!p.look||p.base||__PEOPLE__[p.id]),
    get person(){return wardrobe.person},
    // Rook changes at once; anyone else once their model has arrived.
    async cast(id){
      const mine=personGate.begin('cast')
      const before=wardrobe.person
      const who=wardrobe.cast(id)
      const joined=who.look?await join(who):null
      // Could not load: back to whoever was equipped before, unless a
      // newer equip has already superseded this one -- rolling back
      // then would undo that pick (and game.playing may only be a
      // preview, never equipped at all).
      if(who.look&&!joined)
        return wardrobe.person===who?wardrobe.cast(before.id):wardrobe.person
      if(wardrobe.person!==who)return wardrobe.person
      // Equipped and kept, but a newer preview owns the figure now:
      // closing the panel restores to this person. Closing or browsing
      // outfits does not supersede an equip (gate), so it lands here.
      if(!personGate.current(mine))return who
      previewPersonId=null
      const prev=game.actor,next=game.swap(who.id,joined?.asset,joined?.look)
      if(previewFrame){prev.studio?.(false);next.studio?.(true)}
      next.setExpressiveLenses?.(expansionSettings.expressiveLenses);next.setAnimSource?.(expansionSettings.devMode?expansionSettings.animLab:'hybrid')
      // Their own outfit, unless the player has picked one.
      wearAndRefresh(previewSet||wardrobe.worn,next,!previewSet)
      standPose()
      release(ctx,next.root)
      refresh=true
      return who
    },
    get hood(){return expansionSettings.hoodUp&&!wardrobe.worn.suit},
    toggleHood(){actions.toggleHood()},
    get style(){return expansionSettings.style},
    toggleStyle(){actions.cycleStyle();refresh=true},
    rotate(angle){game.actor.root.rotation.y+=angle;game.motor.yaw+=angle;refresh=true},
    webs:webs.map(r=>({id:r.id,name:r.name,swatch:swatch(r)})),
    get web(){return wardrobe.web},
    dye(id){
      game.web(wardrobe.dye(id))
      refresh=true
    }
  }})
  ui.menu.offer(character)
  follow(()=>people?.rename())
  const panel=racePanel({host:ui.menu.raceCard,board,view:ui.menu.view,device:()=>ui.device,
    outfits:()=>ui.menu.openPanel('race')})
  ui.menu.raceKeys=panel.navigate
  // Back from the big map to the page it was opened from: the Map page, or
  // the menu's main page.
  function shut(from){
    if(from==='map')ui.menu.openPanel('menu','map')
    else ui.menu.view('menu')
  }
  const chart=atlas({host:ui.menu.atlasCard,view:ui.menu.view,race,routes:()=>game.routes,camera:ctx.camera,
    motor:game.motor,low,device:()=>ui.device,trip:{free:roams,ends:running,aim:(x,z)=>aim(x,z,city()),go:travel}})
  ui.menu.atlasKeys=chart.navigate; ui.menu.atlasAxes=chart.padAxes

  // Going somewhere from the big map (routes/travel.js), at any time in
  // play: never in the course maker, on the way to a course's start or on
  // a course's own card. A run under way ends as it goes, with nothing
  // recorded. The city round the spot arrives first, in a streamed city,
  // then the player stands there, still, the view behind them, with the
  // course off until a restart, so no run can start but from its own start.
  let trip=null,here=null
  const city=()=>here??=grounds(ctx,game.motor)
  function roams(){
    return !trip&&free({holds:!!courses?.holds})
  }
  // Whether going now ends a run, on the city's course or a player's.
  function running(){
    return ends({state:race.state,racing:!!courses?.running})
  }
  function travel(x,z){
    if(!roams())return
    // A run under way ends here, its attempt sent as a restart, as leaving
    // the course sends it, with no time and no board entry, and the course
    // turned off. A player's course is left where the player
    // is, its start too, so that no run of it starts from the spot.
    if(running()||courses?.racing){
      heard()
      if(race.state==='run')attempts?.restart()
      if(courses?.racing)courseAttempts?.restart()
      courses?.leave()
      race.roam()
    }
    // Facing the way the view looks now, with the view behind.
    const e=ctx.camera.matrixWorld.elements,fx=-e[8],fz=-e[10]
    trip={x,z,y:120,yaw:fx||fz?Math.atan2(-fx,-fz):0,t:0,calm:0,note:null}
    resume()
    if(ctx.island)trip.note=ui.say('On the way…',(TRIP+1)*1000)
  }
  // A frame of the way there: the city drawn from over the spot while it
  // arrives, then the player put down in it.
  function travelling(dt){
    const w=trip,cam=ctx.camera
    w.t+=dt
    if(ctx.island){
      cam.position.set(w.x+40,w.y+30,w.z+40)
      cam.lookAt(w.x,w.y-30,w.z)
      ctx.render(game.t+w.t,dt,cam.position.clone().set(w.x,w.y,w.z),game.actor)
      w.calm=w.t>.25&&arrived(ctx.island.tiles,w)?w.calm+1:0
      if(w.calm<=4&&w.t<=TRIP)return
    }
    trip=null
    w.note?.()
    ctx.cut?.()
    // Asked again as the city stands now: still free to go, and a place to stand.
    const spot=free({holds:!!courses?.holds})&&landing(w.x,w.z,city())
    if(!spot){
      ui.say('Nowhere to stand there',2200)
      refresh=true
      return
    }
    heard()
    game.reset({position:spot,heading:Math.PI+w.yaw,view:{yaw:w.yaw,pitch:.32,zoom:6.1},start:game.t})
    race.roam()
    sync()
  }
  board.on(e=>{if(e.type==='status')sync()})
  board.probe()
  // The pages of the pause menu the top row opens straight from play:
  // Multiplayer (crowd/panel.js), from its count, and Map, from the course.
  // Paused already, on the main page or the results card, the same page
  // opens there, and its Back returns.
  function page(at){
    if(courses?.holds)return
    if(state.paused)return ui.menu.openPanel(ui.menu.raceCard.hidden?'menu':'race',at)
    actions.togglePause()
    if(state.paused)ui.menu.openPanel('play',at)
  }
  const crowdPanel=multiplayerPanel({online,toggle:()=>actions.toggleMultiplayer(),people:()=>people,
    live:()=>playing.count,city:mapName,cities})
  ui.menu.offer(crowdPanel,'crowd')
  const playing=livePill({open:()=>page('crowd')})
  ui.menu.dock(playing.node)
  // The course raced now, which opens Map: the big map, the Course
  // Builder and every course, each city's own course (the way to the other
  // city; this one is the player's last), then the community's
  // (courses/pick.js).
  const course=courseButton({open:()=>page('map')})
  ui.menu.dock(course.node)
  ui.menu.offer(mapPanel({courses:{load:()=>import('./game/courses/pick.js'),host:{
    current:()=>courses?.current??null,main:()=>actions.mainCourse(),race:entry=>actions.pickCourse(entry),
    make:()=>actions.maker()}},look:()=>actions.look(),resume}),'map')
  // Controls: every control, for the device in use first.
  // The Controls page's camera settings: the look's own (sense.js) and
  // first person's (expansion/settings.js, through the lens for the view).
  const cameraSettings={
    get invert(){return sense.invert},setInvert:v=>sense.setInvert(v),
    get speed(){return sense.speed},setSpeed:v=>sense.setSpeed(v),
    get view(){return game.lens.chosenView},setView:v=>{game.lens.setView(v);sync()},
    get fpFov(){return expansionSettings.fpFov},setFpFov:v=>expansionSettings.set('fpFov',Number(v)),
    get fpSensitivity(){return expansionSettings.fpSensitivity},
    setFpSensitivity:v=>expansionSettings.set('fpSensitivity',Number(v)),
    get fpBob(){return expansionSettings.fpBob},setFpBob:v=>expansionSettings.set('fpBob',!!v),
    get fpMotionBlur(){return expansionSettings.fpMotionBlur},
    setFpMotionBlur:v=>expansionSettings.set('fpMotionBlur',!!v),
    get fpCameraFlip(){return expansionSettings.fpCameraFlip},
    setFpCameraFlip:v=>expansionSettings.set('fpCameraFlip',!!v),
    get reducedShake(){return expansionSettings.reducedShake},
    setReducedShake:v=>expansionSettings.set('reducedShake',!!v)}
  ui.menu.offer(controlsPanel({device:()=>ui.device,sense:cameraSettings}),'controls')
  if(!proof)remember()
  // Courses players make: the maker, and a course a link brings, loaded the
  // first time either is wanted and never before.
  // Offline, it comes to nothing and is asked for again next time.
  const making=()=>coming??=import('./game/courses/index.js').then(m=>courses??=m.courses({ctx,game,resume,
    home:()=>actions.reset(),input:()=>ui.device,
    bell(index,last){
      sound.effect((bell,out)=>chime(bell,out,index,last))
      ui.rumble?.(last?.55:.2,last?.85:.5,last?140:65)
    },
    // The city's race gives way: a run under way ends as a restart would,
    // and `all` turns its course off until the next restart.
    leave(all){
      if(race.state==='run')attempts?.restart()
      if(all||race.state==='run')race.roam()
    },
    // A published course races for its own board, on the city's results
    // card and leaderboard, and its finish comes up as the city's does.
    board(use){panel.use(use)},
    finish(result){
      state.paused=true
      stats?.idle()
      panel.results(result,[])
      sync()
    },
    // Its race, and its key, for the attempts at it; none when it is done.
    track(other,key){
      courseAttempts?.restart()
      courseRace=other
      courseKey=key
      if(other)courseAttempts??=raceAttempts(stats,{get elapsed(){return courseRace?.elapsed??0},get state(){return courseRace?.state??'idle'}},
        ()=>({course:courseKey,physics:chosen.physics,input:ui.device,assist:assist.on,
          tier:low?'low':'high',veteran:!!courseRace?.best}),looking)
    },
    heard(news){if(courseRace)courseAttempts?.heard(news)}})).catch(()=>coming=null)
  if(linkedMap())making().then(c=>c?.arrived(location.hash))
  // Back in the maker after a lost graphics context, the course on its bench.
  else if(gfx.returned?.maker)actions.maker()
  // A course's link pasted over this page's address: load it.
  addEventListener('hashchange',()=>{
    if(linkedMap())return location.reload()
    // An invite's link pasted over this page's address: its room, here and
    // now in this city, else the other city loads with it.
    const asked=invited(location.hash,cities.map(c=>c.name))
    if(!asked)return
    if(asked.city!==mapName)return location.reload()
    history.replaceState(history.state,'',location.pathname+location.search)
    if(people)return people.join(asked.index)
    invite=asked
    if(!online.on)playSolo()
  })

  // In-world title intro: the camera holds the pose where the real
  // lenses sit exactly behind the static drawn pair while those
  // fade by opacity alone, then one continuous move arcs around
  // the actual playable character and ends on the gameplay camera
  // so control handoff has no cut. It always plays third person
  // (lens.holdThirdPerson): a saved first person engages only
  // after it completes, as play begins. Input is held neutral
  // while it plays; a tap/key fast-forwards the tail.
  let intro=null
  const introRing=new Mesh(new RingGeometry(.55,.72,48),
    new MeshBasicMaterial({color:0x7fd4ff,transparent:true,opacity:0,depthWrite:false}))
  introRing.rotation.x=-Math.PI/2
  introRing.visible=false
  ctx.scene.add(introRing)
  const introApiLocal={
    play({reduced=false}={}){
      if(intro)return intro.promise
      let resolve,resolveReady
      const promise=new Promise(r=>resolve=r)
      // Resolves when the settle buffer ends; start() keeps the
      // eyes screen opaque until then, does its last DOM writes,
      // and calls reveal() to start the animation itself, so no
      // animation time is spent hidden behind the opaque screen.
      const ready=new Promise(r=>resolveReady=r)
      const eyesEl=document.getElementById('dawn-eyes')
      const spec=setDawnEyes(wardrobe.person.id,wardrobe.worn)
      // The animation is always third person, even with first
      // person saved: hold the boom (real body drawn, third-person
      // field for the lens alignment, boom as the arc's target)
      // before the field below is captured. The saved view waits
      // in the lens/settings untouched until the handoff.
      game.lens.holdThirdPerson()
      intro={t:0,duration:reduced?.5:EYES_INTRO.duration/1000,
        fov:ctx.camera.fov,promise,resolve,ready,resolveReady,skip:false,reduced,
        // Buffer first: warm the arc's poses behind the opaque
        // eyes, then hold the aligned pose for stable frame times
        // with streaming drained (title-transition
        // createSettleGate), so no first-frame spike lands in the
        // animation. Reduced motion buffers briefly, no warm tour.
        settling:true,held:false,heldSince:0,warm:reduced?INTRO_WARM_POSES.length:0,
        gate:createSettleGate(reduced?{minMs:350,maxMs:2000,stableFrames:6}:{}),
        eyesEl,spec,align:null,target:null,targetQuat:null,opacity:1}
      // The blink stops now, while the screen is still opaque, and
      // the drawn lenses settle fully open; from the reveal on,
      // only their opacity ever changes.
      screen.classList.add('eyes-held')
      // The real lenses stay open and centred behind the drawn
      // pair; a blink mid-fade would shear the match.
      game.actor.holdEyesOpen?.(true)
      introRing.visible=true
      return promise
    },
    // start() has lifted the opaque screen: the fade and the arc
    // begin on the next frame, from t=0.
    reveal(){if(intro?.held){intro.held=false;intro.t=0}},
    get playing(){return !!intro},
    ready(){return intro?intro.ready:Promise.resolve()}
  }
  // The sim freezes while the drawn lenses are on screen, so the
  // head cannot sway the real pair out from behind them and no
  // gameplay work competes with the fade. It resumes as the arc
  // begins, with no catch-up burst (paint clears the backlog).
  const introFrozen=()=>!!intro&&!intro.settling&&!intro.held&&intro.t<INTRO_FADE.to
  // The alignment solve for this frame: the drawn pair's box and
  // the canvas's size. The box is read once per viewport size —
  // reading it every frame after the HUD sync could force layout
  // inside the fade — and re-read when the window changes size,
  // which is when the drawn pair can actually move.
  function introAlign(){
    if(!intro.eyesEl||!intro.spec)return null
    if(!intro.rect||intro.rect.w!==innerWidth||intro.rect.h!==innerHeight){
      const r=intro.eyesEl.getBoundingClientRect()
      intro.rect={w:innerWidth,h:innerHeight,
        left:r.left,top:r.top,width:r.width,height:r.height}
    }
    return lensCamera(intro.spec,intro.rect,
      {width:innerWidth,height:innerHeight},intro.fov+INTRO_FOV_LIFT)
  }
  introApi=introApiLocal
  const introSkip=()=>{if(intro)intro.skip=true}
  addEventListener('pointerdown',introSkip)
  addEventListener('keydown',introSkip)
  // One rendered settle frame, fed from paint after the draw: the
  // warm tour's frames are spent, the rest go to the gate, told
  // whether streamed tiles are still arriving. When it opens the
  // intro holds the aligned pose until start() reveals it.
  function introSample(frameMs){
    if(!intro?.settling)return
    if(intro.warm<INTRO_WARM_POSES.length){intro.warm++;return}
    if(intro.gate.sample(performance.now(),frameMs,
      {hurry:intro.skip,busy:(ctx.island?.pending??0)>0})){
      intro.settling=false
      intro.held=true
      intro.heldSince=performance.now()
      intro.t=0
      intro.resolveReady()
    }
  }
  function introFrame(elapsed){
    if(!intro)return
    const cam=ctx.camera
    if(intro.settling||intro.held){
      // Behind the opaque eyes: walk the camera through the arc's
      // poses so its frustum's uploads and links happen now, then
      // hold the exact aligned pose — the same frame the reveal
      // starts from, rendered at full resolution until frame times
      // settle. The gameplay camera the lens just computed is kept
      // as the arc's destination; once the sim freezes for the
      // fade it stops being recomputed, and the stored copy is
      // where play resumes. No ring, input held neutral by paint.
      intro.target=cam.position.clone()
      intro.targetQuat=cam.quaternion.clone()
      // A held intro whose reveal never comes (a changed start
      // path) lets itself go rather than holding the screen.
      if(intro.held&&performance.now()-intro.heldSince>1500)
        introApiLocal.reveal()
      const warmT=intro.held?0:(INTRO_WARM_POSES[intro.warm]??0)
      if(warmT<INTRO_FADE.to)intro.align=introAlign()
      const pose=introPose(warmT,game.motor.position,game.motor.yaw,
        intro.target,game.actor.eyes,intro.align)
      cam.position.set(pose.position.x,pose.position.y,pose.position.z)
      cam.up.set(0,1,0)
      cam.lookAt(pose.look.x,pose.look.y,pose.look.z)
      const fov=intro.fov+pose.fov
      if(Math.abs(cam.fov-fov)>.01){cam.fov=fov;cam.updateProjectionMatrix()}
      game.actor.root.rotation.y=game.motor.yaw+pose.turn
      introRing.material.opacity=0
      return
    }
    intro.t+=elapsed/(intro.skip?.35:intro.duration)
    const t=Math.min(1,intro.t)
    const anchor=game.motor.position
    // While the drawn lenses are on screen the camera stays glued
    // to the aligned pose (the sim is frozen, so the eye it is
    // solved from does not move); the arc then blends onto the
    // stored gameplay camera, exactly where play continues.
    if(t<INTRO_FADE.to)intro.align=introAlign()
    const pose=introPose(t,anchor,game.motor.yaw,intro.target,game.actor.eyes,intro.align)
    cam.position.set(pose.position.x,pose.position.y,pose.position.z)
    cam.up.set(0,1,0)
    cam.lookAt(pose.look.x,pose.look.y,pose.look.z)
    if(pose.roll)cam.rotateZ(pose.roll)
    // Orientation blends onto the gameplay quaternion over the tail;
    // position already ends on target, so frame t=1 is plain play.
    if(intro.targetQuat)cam.quaternion.slerp(intro.targetQuat,pose.blend)
    const fov=intro.fov+pose.fov
    if(Math.abs(cam.fov-fov)>.01){cam.fov=fov;cam.updateProjectionMatrix()}
    // The drawn lenses fade by opacity alone. They do not move,
    // scale or morph; the real pair is already exactly behind them.
    if(intro.eyesEl){
      const opacity=eyesOpacity(t)
      if(Math.abs(opacity-intro.opacity)>.001||(opacity===0&&intro.opacity!==0)){
        intro.opacity=opacity
        intro.eyesEl.style.opacity=opacity
      }
    }
    game.actor.root.rotation.y=game.motor.yaw+pose.turn
    if(pose.crouch)game.actor.root.position.y-=pose.crouch
    introRing.position.set(anchor.x,anchor.y+.04,anchor.z)
    introRing.material.opacity=t<INTRO_FADE.to?0
      :.55*Math.sin(Math.PI*Math.min(1,(t-INTRO_FADE.to)/(1-INTRO_FADE.to)*1.15))
    const s=1+.25*Math.sin(Math.PI*t)
    introRing.scale.set(s,s,1)
    if(t>=1){
      if(intro.target)cam.position.copy(intro.target)
      if(intro.targetQuat)cam.quaternion.copy(intro.targetQuat)
      if(cam.fov!==intro.fov){cam.fov=intro.fov;cam.updateProjectionMatrix()}
      game.actor.root.rotation.y=game.motor.yaw
      game.actor.holdEyesOpen?.(false)
      if(intro.eyesEl)intro.eyesEl.style.opacity=''
      introRing.visible=false;introRing.material.opacity=0
      // Only now, animation complete on the third-person gameplay
      // camera and control handing over, may a saved/chosen first
      // person engage: it blends in from the boom as play begins.
      game.lens.releaseHeldView()
      const done=intro;intro=null;done.resolve()
    }
  }
  let prev=performance.now(),lastStep=prev,pending=0,refresh=false,resize=false,moved=false
  // A streamed city is arriving while it has tiles or layers on their way in.
  const pace=gfx.pace(ctx.renderer,()=>{resize=true},()=>ctx.island?.pending>0,{still:ctx.still,frees:ctx.frees})

  function fit(){
    const {clientWidth:w,clientHeight:h,width,height}=canvas
    ctx.resize(...pace.size(w,h))
    if(canvas.width!==width||canvas.height!==height)report?.did('size')
    resize=refresh=false
  }

  // What the race has said since the last frame.
  function heard(){
    for(let news;(news=race.poll());){
      attempts?.heard(news)
      radio?.hear(news)
      if(news.type==='start'){card=0;prize=[]}
      else if(news.type==='pass'){
        sound.effect((bell,out)=>chime(bell,out,news.index,news.last))
        ui.rumble?.(news.last?.55:.2,news.last?.85:.5,news.last?140:65)
      }
      else if(news.type==='finish'){
        card=game.t+.2
        // Any finish opens what it earns, board or no board.
        prize=wardrobe.finish(race.result.time)
      }
    }
  }

  function resume(){
    tabbed=false
    ui.reset()
    state.paused=false
    sync()
  }
  function sync(){
    ui.sync({...state,sound:sound.on,music:sound.music,assist:assist.on,haptics:pulse.on,multiplayer:online.on,
      boundary:game.motor.action.boundary,quality:quality.mode,qualityLevel:quality.name,qualityScale:quality.scale,qualityEffort:quality.effort,board:board.available,
      health:expansionSettings.health,weather:expansionSettings.weather,sky:expansionSettings.sky,
      traffic:expansionSettings.traffic,people:expansionSettings.people,style:expansionSettings.style,
      hood:expansionSettings.hoodUp&&!wardrobe.worn.suit,view:game.lens.chosenView,devMode:expansionSettings.devMode,devStats:expansionSettings.devStats,animLab:expansionSettings.animLab,expressiveLenses:expansionSettings.expressiveLenses,fpCam:expansionSettings.fpCam,
      freezeHitches:freezeCapture?.counts.hitches??0,freezeCopy:freezeCapture?.copyState??'idle'})
    sound.update(game.listen())
    radio?.sync()
    pending=0;lastStep=prev=performance.now()
    refresh=true
  }

  addEventListener('resize',()=>{resize=true})
  document.addEventListener('visibilitychange',()=>{
    lastStep=prev=performance.now()
    pending=0
    pace.reset()
  })
  setFreezeCapture();setDevStats()
  game.actor.setExpressiveLenses?.(expansionSettings.expressiveLenses);game.actor.setAnimSource?.(expansionSettings.devMode?expansionSettings.animLab:'hybrid')
  fit()
  sync()
  function paint(now){
    if(lost)return
    const called=performance.now()
    requestAnimationFrame(paint)
    if(document.hidden)return
    report?.turn()
    // The row and the radio show in play (paused, the menu has them), and
    // are asked here, before a paused frame returns, for a pause draws no
    // frames.
    playing.show(!ui.hide)
    course.show(!ui.hide)
    radio?.show(!ui.hide)
    course.name(courses?.title)
    // A queued callback may predate a reset or resume.
    now=Math.max(now,prev)
    const elapsed=(now-prev)*.001
    prev=now
    if((state.paused||!elapsed)&&!refresh&&!resize)return
    // The way to a spot picked on the big map draws the frame, until there.
    if(trip&&courses?.holds){trip.note?.();trip=null}
    if(trip){
      if(resize)fit()
      refresh=false
      travelling(elapsed)
      return
    }
    // The course maker, or the way to a course's start, draws the frame.
    if(courses?.holds){
      // No dance goes on into the maker.
      dancing.stop()
      const again=resize||refresh
      if(resize)fit()
      refresh=false
      courses.frame(elapsed,again)
      return
    }
    // Frozen for the drawn-lens fade (introFrozen): no sim steps,
    // and no backlog for the resume to catch up in a burst.
    const frozen=introFrozen()
    if(frozen)pending=0
    else if(!state.paused)pending+=Math.min(elapsed,12*beat)
    // Rounded timestamps can alternate missed and double ticks at 60 Hz.
    // Within 1 ms of a tick, favour a regular cadence and carry the error.
    const span=(now-lastStep)*.001
    const expected=Math.max(1,Math.round(elapsed/beat))
    const regular=Math.abs(span-beat)<=.001||Math.abs(elapsed-expected*beat)<=.001
    const slack=regular?.001:0
    // Cap physics catch-up to avoid a spiral on slow devices. Apportion
    // the visible wall time across those ticks for actual playtime and FPS.
    const clock=Math.max(beat,Math.min(elapsed,3)/12)
    // How many ticks this frame runs. The pointer is read once, on the
    // first: the view draws what it read over all of them (camera.js).
    let due=0
    for(let left=pending;left+1e-8+(due<expected?slack:-slack)>=beat&&due<12;left-=beat)due++
    let n=0
    const began=perf.now()
    while(pending+1e-8+(n<expected?slack:-slack)>=beat&&n<12){
      // The view follows by itself, when the player has asked it to.
      game.lens.assist=assist.on
      const input=ui.read()
      if(flipQueue){input.flip=flipQueue;flipQueue=null}
      if(intro){input.x=input.y=0;input.jump=input.grip=input.dive=false}
      if(!moved&&(input.x||input.y||input.jump||input.grip||input.dive)){
        moved=true
        report?.stage('input')
      }
      const look=ui.look(beat)
      if(intro){look.dx=look.dy=0}
      look.span=due-n
      game.step(input,look)
      // A dance ended by a step, a jump or a swing takes its note with it.
      dancing.watch()
      ui.feel?.(game.motor.action)
      releaseChip.step(game.motor.action)
      stats?.step(input,ui.device,game.motor.action,game.challengeOn,game.finished,beat,clock)
      attempts?.step(!!(input.x||input.y||input.jump||input.grip||input.dive),beat)
      if(courseRace)courseAttempts?.step(!!(input.x||input.y||input.jump||input.grip||input.dive),beat)
      pending-=beat
      n++
      if(sound.enabled)sound.update(game.listen())
    }
    const {frame}=perf
    frame.step=perf.now()-began
    // Count new game frames. Fast displays may call paint several times per tick.
    if(n){
      stats?.painted()
      lastStep=now
    }
    heard()
    courses?.heard()
    // The card comes up as the finish is crossed, once its flash has cleared.
    if(card&&!state.paused&&game.t>=card){
      card=0
      if(race.finished){
        state.paused=true
        stats?.idle()
        panel.results(race.result,prize)
        prize=[]
        sync()
      }
    }
    if(!n&&!refresh&&!resize&&!frozen)return
    if(resize)fit()
    refresh=false
    ui.sync({sound:sound.on,music:sound.music,boundary:game.motor.action.boundary,dancing:dancing.on})
    // The intro advances by the frame's real time, capped: a hitch
    // slows the animation a little instead of skipping a slice of
    // it. Frozen frames render every paint, so they use the raw
    // interval; stepped frames keep the beat floor that matches
    // the 60Hz step cadence on faster displays.
    if(intro)introFrame(Math.min(frozen?elapsed:Math.max(elapsed,beat),2.5*beat))
    const drawing=perf.now()
    game.render(n*beat,ui.hide)
    frame.render=perf.now()-drawing
    // The intro's settle buffer judges this frame (interval or
    // main-thread work, whichever ran longer) before the reveal.
    if(intro?.settling)introSample(Math.max(elapsed*1000,frame.step+frame.render))
    if(n){
      // The governor sees the wall time between drawn frames and how much
      // of it the main thread used. A new scale applies from the next frame.
      // It is not fed during the intro animation: a scale change
      // there reallocates the drawing buffer inside the fade/arc.
      // (Buffering frames still feed it, so it settles beforehand.)
      if(!intro||intro.settling)pace.frame(span,frame.step+frame.render,now)
      freezeCapture?.frame({ms:span*1000,cpuMs:frame.step+frame.render,
        stepMs:frame.step,renderMs:frame.render})
      devStats?.frame(span*1000,frame.step,frame.render,now)
      report?.played(span,performance.now()-called)
    }
  }
  requestAnimationFrame(paint)
  // Everyone else in the city (crowd/), a few seconds into play, and never
  // with ?crowd=off. ?crowd=N asks the room for N stand-in players. On a
  // phone they wait for the city to settle first (crowd/calm.js).
  // Not in single player, nor by itself in a tab whose
  // graphics were lost or whose page died with the crowd on (`shy`).
  const asked=params.get('crowd')
  let session=null
  function together(wait){
    if(asked==='off'||lost||session)return
    const mine=session={on:true,people:null}
    const wanted=()=>mine.on&&!lost
    const join=()=>{
      if(!wanted())return
      // Not inside the title intro: the crowd chunk's parse and
      // first figures would land in the fade/arc. Ask again shortly.
      if(introApi?.playing)return setTimeout(join,600)
      // An invite's room, asked for once.
      const room=invite?.index??null
      invite=null
      import('./crowd/index.js').then(m=>wanted()?m.crowd({ctx,game,city:mapName,who:player,
        bots:/^\d{1,3}$/.test(asked??'')?Number(asked):null,perf,report:params.has('crowdstats'),
        look:looking,paused:()=>state.paused,cast:castOf(game,wardrobe),wanted,away:apart,
        room,told(text){
          if(!text)return
          crowdPanel.tell(text)
          ui.say(text,3200)
        }}):null).then(joined=>{
        if(!joined)return
        if(!wanted())return joined.stop(true)
        // The map shows where the others are (routes/minimap.js).
        people=ctx.others=mine.people=joined
      }).catch(()=>{})
    }
    setTimeout(join,wait)
  }
  // Out of the room and rid of everything of it, as if never joined.
  function apart(){
    const mine=session
    session=null
    if(!mine)return
    mine.on=false
    mine.people?.stop(true)
    if(people===mine.people)people=ctx.others=null
    for(const id of game.uncast())if(id!==wardrobe.person.id)arrivals.delete(id)
  }
  // An invite while playing single player: the Multiplayer panel, where
  // Play multiplayer joins the room.
  function playSolo(){
    if(online.on)return
    ui.say('Play multiplayer to join the room',3200)
    if(ui.menu.viewing!=='panel')openCrowd()
  }
  if(online.on&&!shy&&!gfx.returned)together(3000)
  else if(invite&&!online.on)setTimeout(playSolo,3000)
}

// The sound, made with the page. Nothing of it plays before a key or tap.
const sound=createSound({act:name=>report?.act(name)})

async function start(){
  progress(.018)
  stage('Downloading city…')
  if(gfx.returned){
    message.textContent='Graphics restarted.'+over(gfx.returned)
    report?.returned()
  }
  // Materials can compile while their paintings and the actor download.
  // Keep the same texture objects when the decoded images arrive. The
  // flight mural hangs in the roof studio (world/studio.js), which only
  // Sunset City has: Manhattan leaves it undecoded.
  const sky=new Texture(),art={east:new Texture(),flight:new Texture()}
  // What share of its painted size each kind of sheet is sent to the card
  // at (render/budget.js), from the tier and the most real pixels the
  // canvas can have along a side: a window can grow to its screen after the
  // sheets are sent. ?textures=full|0.5|ground:0.5,... asks for others, to compare.
  const sheets=sheetBudget({low,ask:params.get('textures'),
    longest:Math.max(innerWidth,innerHeight,window.screen.width,window.screen.height)*devicePixelRatio})
  // Who this browser plays, their outfit and rope color, read before loading:
  // anyone but Rook brings a model of their own.
  const wardrobe=closet({best:fastest,devMode:()=>expansionSettings.devMode,extraUnlocks:()=>progressionUnlockKeys()})
  setDawnEyes(wardrobe.person.id,wardrobe.worn)
  // The character's own download share (person() reports the pack's bytes
  // as 0 to .71, delivery.js), kept for the loading bar's last slice
  // below: it usually finishes behind the city, but when it does not the
  // bar can show its real progress instead of sitting at 87%.
  let joinShare=0,joined=false
  const joining=join(wardrobe.person,n=>{
    joinShare=Math.max(joinShare,Math.min(1,n/.71))
  }).then(first=>{joined=true;return first})
  let downloaded=0,built=0,loadError
  const loading=load(n=>{
    downloaded=.2*n
    progress(built+downloaded)
  },low,{sundown:sky,...art,...(island&&{flight:null})},sheets).then(scene=>{
    report?.stage('scene')
    return scene
  }).catch(error=>{loadError=error})
  async function checkpoint(){
    await later()
    if(loadError)throw loadError
  }
  await checkpoint()
  let mark=perf.span('boot')
  let opened
  try{
    opening=true
    opened=await openContext(canvas,makeRenderer,fresh)
  }finally{
    opening=false
    // Tally the visit with its GPU family, or with none when WebGL 2 is missing.
    report?.gpu(opened?.renderer.getContext())
    report?.stage('page')
  }
  lived=true
  report?.opened(opened.tried)
  // On an iPhone or iPad vertex fields are padded (render/pad.js). In the
  // light capture build ?pads asks for it.
  const apple=!proof&&family(opened.renderer.getContext())==='apple'
  const pads=portions&&(apple||!!proof&&params.has('pads'))
  // What this device gives the city to hold (budget.js), now that its card
  // is known: the same on every visit, whatever pages before it went
  // through. ?budget=N asks for N MB.
  const means=budget({low,coarse:matchMedia('(pointer:coarse)').matches,memory:navigator.deviceMemory,
    cores:navigator.hardwareConcurrency,gpu:apple?'apple':'',screen:[window.screen.width,window.screen.height],
    ask:params.get('budget'),pick:params.get('arm'),arm:proof?null:()=>{
      let store=null
      try{store=localStorage}catch{/* Storage can be refused. */}
      return armOf(store)
    }})
  // The city's sounds are fetched and decoded from here, behind the scene's
  // own download and waited for by nothing: decoding them takes the most
  // memory the sound ever does, and here the page holds almost none. At the
  // first key or tap, where they were decoded before, the city is coming in
  // round the player and the page holds most. A capture leaves them to its
  // first key, as it did. An arm of the comparison makes no sound at all,
  // which is why they wait for the budget: the card is opened as the page
  // starts, and nothing is downloaded by then.
  // Not on an iPhone or iPad. There the load lost its graphics twice as
  // often once the sounds were decoded during it (one page in seventeen, from
  // one in thirty-five), and one page in ten failed to open where one in
  // twenty-five had: their sounds are decoded at the first touch again.
  if(means.silent)sound.silence()
  else if(!proof&&!TRIAL.includes(means.kind))sound.ahead()
  // An arm of the comparison sends the island's painted sheets smaller:
  // said before the stage paints its own and before any reaches the card.
  if(island&&means.sheets)sheets.atMost(means.sheets)
  const ctx=makeStage(opened.renderer,{sky,art,low,portions,pads,quality,sheets})
  ctx.budget=means
  // Counted at the first frame (vitals.js).
  report?.budget(means)
  // How many of the city's workers stay in play (island/index.js): one on
  // an iPhone or iPad. ?single=1 or 0 asks for one or for all.
  ctx.builders=params.has('single')?params.get('single')!=='0'?1:Infinity:means.workers
  // An arm of the comparison (budget.js): the load's builder stays, fewer
  // of its answers wait on the page, and the governor leaves the picture's
  // size and level alone in play, for good or for its first seconds
  // (graphics.js, pace).
  ctx.keep=means.keep
  ctx.tight=means.tight
  ctx.still=means.still
  ctx.frees=means.frees
  // The bytes of the streamed city the page keeps on the card before it
  // lets go of what is behind the player (island/spare.js). ?room=N asks
  // for N MB, and the capture builds keep all unless it or ?budget does.
  ctx.room=params.has('room')?Number(params.get('room'))*1048576:proof&&!means.asked?0:means.bytes
  holding=()=>({...opened.renderer.info.memory,programs:opened.renderer.info.programs?.length??0})
  // And their bytes (render/held.js): the band they fall in is counted with
  // the frame rate, and with a page the browser ends (vitals.js).
  report?.holds(()=>ctx.held().total)
  // Where the load's time goes (vitals.js): what goes to the card while the
  // city is built counts as uploads.
  if(report){
    // What the page is about to do that is heavy, told before it begins
    // (alive.js, acts).
    ctx.act=report.act
    ctx.phase=name=>report.phase(name)
    const send=ctx.send
    ctx.send=meshes=>{
      const was=report.phase('uploads')
      report.did('tile')
      report.act('tile')
      try{send(meshes)}finally{report.phase(was)}
    }
    const {rebake}=ctx
    ctx.rebake=part=>{
      report.did('bake')
      report.act('light')
      rebake(part)
    }
  }
  // There too, a loss in the load is counted under the step that failed
  // (render/fault.js).
  const look=report&&apple&&matchMedia('(pointer:coarse)').matches?looker(opened.renderer.getContext(),report):null
  if(look){
    ctx.step=look
    report.begin('made')
  }
  // How the island draws its squares (island/perf/runs.js).
  ctx.split=splitMode(params.get('split'),!!opened.renderer.getContext().getExtension('WEBGL_multi_draw'),apple,
    matchMedia('(pointer:coarse)').matches)
  // And its wide scenery and the far blocks round the player: on a computer
  // with Apple graphics as they were drawn before (island/perf/runs.js).
  ctx.wide=wideMode(params.get('wide'),apple,matchMedia('(pointer:coarse)').matches)
  const w=canvas.clientWidth,h=canvas.clientHeight
  const factor=proof?1:gfx.nominal(w,h)
  ctx.resize(w*factor,h*factor)
  built=.06
  progress(built+downloaded)
  mark=perf.span('stage',mark)
  await checkpoint()
  ctx.early=!!early?.on
  report?.phase('city')
  const build=await builder
  await build(ctx,async n=>{
    built=.06+n*.60
    progress(built+downloaded)
    stage(n===1?'Baking sunset…':'Building skyline…')
    // The last checkpoint precedes source release and the shadow bake.
    if(n===1){
      const was=report?.phase('download')
      await loading
      report?.phase(was)
    }
    await checkpoint()
  })
  mark=perf.span('city',mark)
  await ctx.step('player')
  report?.stage('world')
  report?.phase('download')
  const {asset}=await loading
  report?.phase('rest')
  stage('Loading character…')
  progress(.87);await later()
  mark=perf.now()
  // The character gets the 87–88% slice: its download share when it has
  // one, otherwise a slow creep that never claims the whole slice (the
  // module fetch and model parse report nothing). Either way the bar
  // moves while this waits, instead of dwelling at 87%.
  const joinWait=performance.now()
  while(!joined){
    const creep=1-Math.exp(-(performance.now()-joinWait)/6000)
    progress(.87+.01*Math.max(joinShare,creep*.99))
    await Promise.race([joining,new Promise(resolve=>setTimeout(resolve,150))])
  }
  const first=await joining
  if(!first&&wardrobe.person.look)wardrobe.cast('rook')
  // Staged construction: every system yields to paint and advances the
  // bar, instead of player+expansion+prime running as one task at 87%.
  // Play and the shader prime tick about 45 times between them, so the
  // 88–94.5% band is spread over 45 steps: the old .0032 a step hit the
  // cap at step 24 and the percentage sat at 95% for the second half.
  let loadStep=0
  const loadShare=()=>Math.min(.945,.88+loadStep*(.065/45))
  const loadTick=async name=>{
    loadStep++
    progress(loadShare())
    stage(name.startsWith('interior:')?`Opening landmark interior · ${name.slice(9)}…`:
      name.startsWith('subway:station:')?`Building subway · ${name.slice(15)} station…`:
      name.startsWith('subway')?'Building subway…':
      name.startsWith('helicopter')?'Launching helicopters…':
      name.startsWith('prime')?'Compiling shaders…':'Warming up…')
    await later()
  }
  const game=await play(ctx,asset,first,loadTick)
  // No jump ahead here or before the prime: a milestone past where the
  // ticks have reached would hold the percentage still while they catch
  // up, which is the saturation loadShare's spread exists to avoid.
  progress(loadShare());stage('Dressing character…');await later()
  // The outfit and rope color this browser chose, on before the first frame.
  game.actor.wear(wardrobe.worn,true)
  game.web(wardrobe.web)
  ctx.shapes.length=0
  if(!proof)game.summit()
  report?.phase('draws')
  await ctx.step('programs')
  progress(loadShare());stage('Compiling shaders…');await later()
  if(ctx.primeAsync)await ctx.primeAsync(loadTick)
  else ctx.prime()
  progress(.945);stage('Preparing first frame…');await later()
  release(ctx,game.actor.root)
  mark=perf.span('player',mark)
  // A linked shader can still stall the first turn when its geometry and
  // samplers reach the driver for the first time. Exercise the other sides
  // on a small buffer under the loading screen, without advancing the game.
  if(!proof){
    const {camera}=ctx, q=camera.quaternion.clone()
    const spot=camera.position.clone(),pivot=game.motor.position
    const yAxis=pivot.clone().set(0,1,0)
    const scale=Math.min(factor,320/Math.max(1,w,h))
    await ctx.step('drawn',()=>ctx.resize(w*scale,h*scale))
    for(const turn of [1,2,3]){
      progress(.947+.01*turn);stage('Warming up…');await later()
      const yaw=turn*Math.PI/2
      camera.position.copy(spot).sub(pivot).applyAxisAngle(yAxis,yaw).add(pivot)
      camera.quaternion.copy(q)
      camera.rotateOnWorldAxis(yAxis,yaw)
      game.render(0,true)
      if(turn===1)await ctx.step('turned')
      progress(.95+.01*turn)
      await later()
    }
    camera.position.copy(spot)
    camera.quaternion.copy(q)
    await ctx.step('picture',()=>ctx.resize(w*factor,h*factor))
    ctx.cut?.()
  }
  progress(.982);stage('First frame…');await later()
  game.render(0,proof)
  progress(.986);await later()
  // Eyes Open: pose the camera face-to-face with the character behind
  // the still-opaque blinking-eyes loading screen, while the last
  // checks finish. When it lifts, the drawn lenses crossfade onto
  // this face and the camera arcs out — same character, no cut.
  if(!proof){
    const pose=introPose(0,game.motor.position,game.motor.yaw,ctx.camera.position,game.actor.eyes)
    ctx.camera.position.set(pose.position.x,pose.position.y,pose.position.z)
    ctx.camera.up.set(0,1,0)
    ctx.camera.lookAt(pose.look.x,pose.look.y,pose.look.z)
    game.render(0)
  }
  // On some pages in Manhattan, how the first view's frame splits between work of a fixed
  // size and work that goes with pixels (probe.js), for the frame-rate tally.
  if(!proof&&mapName==='manhattan'&&picked({coarse:matchMedia('(pointer:coarse)').matches,
    side:Math.min(window.screen.width,window.screen.height),lost:gfx.before})){
    // Half of them where Auto ends, then back to their own level and buffer
    // before anything is shown.
    const render=()=>game.render(0),gl=ctx.renderer.getContext(),size=(a,b)=>ctx.resize(a,b)
    const bottom=Math.random()<probe.bottom?gfx.bottom(w,h):null
    if(bottom){
      const was={level:quality.level,scale:quality.scale}
      const level=(l,scale)=>{quality.setLevel(l);quality.scale=scale}
      report?.probe(atBottom(render,gl,size,level,w*factor,h*factor,bottom,was),'bottom')
    }
    else report?.probe(firstView(render,gl,size,w*factor,h*factor))
    ctx.cut?.()
  }
  // An arm of the comparison starts at the plainest the tier draws.
  if(!proof&&means.bare)gfx.barest(w,h)
  else if(!proof){progress(.99);stage('Checking graphics…');await later();gfx.measure(()=>game.render(0),ctx.renderer.getContext(),w,h)}
  report?.started(gfx.started)
  if(lost)return
  started=true
  // The figures' shadows from fewer triangles, now that loading is over:
  // in Manhattan, where the city's shade hides most of the difference, and
  // never in a capture, which must draw the same every time.
  if(!proof&&mapName==='manhattan')figureShadows.begin()
  // From here a shadow bake is small enough to go to the card in one piece
  // again (render/portions.js).
  ctx.portions=false
  perf.span('first frames',mark)
  perf.span('ready')
  report?.stage('frame')
  stage('Starting…')
  progress(.995)
  await later()
  if(proof){
    screen.hidden=true
    game.expansion?.revealHealth()
    window.study=study(ctx,game)
    if(live){
      game.summit()
      realtime(ctx,game,wardrobe)
    }
  }else{
    // Controls/panels are built under the loading screen, not after 100%.
    realtime(ctx,game,wardrobe)
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
    if(introApi){
      // Arm before yielding, so the first realtime frame is already
      // the intro camera. Then buffer behind the opaque eyes while
      // the arc warms, streaming drains and frame times settle at
      // the exact aligned pose; only then does the screen lift
      // (.eyes-out), so the animation itself never carries the
      // first-frame spike. The last DOM writes happen while the
      // intro is held, before reveal() starts its clock.
      progress(.995);stage('Buffering…')
      const playing=introApi.play({reduced})
      await introApi.ready()
      progress(1);stage('')
      await later()
      // The background and title fade; the drawn lenses stay put
      // and fade by opacity onto the real pair behind them.
      screen.classList.add('ready','eyes-out')
      introApi.reveal()
      await playing
      screen.classList.remove('eyes-out','eyes-held')
      screen.classList.add('done')
    }else{
      progress(1);stage('')
      screen.classList.add('done')
    }
    // The health bar appears only once fully loaded and handed control.
    game.expansion?.revealHealth()
    setTimeout(()=>document.getElementById('made-with')?.classList.add('folded'),hold)
  }
}

start().catch(error=>{
  console.error(error)
  // Workers hired for a build that never began go.
  islandModule?.then(m=>m.dismiss()).catch(()=>{})
  // No try gave a context that works. Its own word of that may have come, and
  // been passed over, while it was being tried.
  if(!lived&&stillborn(canvas))gone()
  if(lost)return
  // With no context at all, tally why, beside the error itself.
  if(String(error).includes('Error creating WebGL')){
    report?.error('WebGL 2 refused: '+refused)
    // Chrome's two minutes after a second loss: this browser can play.
    if(refused==='blocked'){
      const again=gfx.spare
      if(again)setTimeout(()=>inSight(anew),gfx.pause)
      return failed('The browser has paused the graphics for two minutes. '+
        (again?'The game starts again by itself.':'Try again after that.'),error)
    }
  }
  failed(String(error).includes('WebGL')?
    'This scene needs a browser with WebGL 2 enabled.':'The scene could not load.',error)
})

// The cue for a checkpoint: a bright bell, a step up a five-note scale each time,
// and a rising chord at the last one. Played with the other sounds, through out.
const step=index=>12*Math.floor(index/5)+[0,2,4,7,9][index%5]
function chime(bell,out,index,last){
  const at=bell.currentTime, root=293.66, loud=last ? .55 : 1
  const notes=last ? [0,4,7,12].map((n,i)=>[root*2**((step(index)+n-12)/12),i*.07,.9]) : [[root*2**(step(index)/12),0,.5]]
  for(const [pitch,delay,length] of notes) for(const [type,ratio,level] of [['triangle',1,.2],['sine',2,.09],['sine',3.01,.04]]){
    const tone=bell.createOscillator(), gain=bell.createGain()
    tone.type=type; tone.frequency.value=pitch*ratio
    gain.gain.setValueAtTime(0,at+delay)
    gain.gain.linearRampToValueAtTime(level*loud,at+delay+.006)
    gain.gain.exponentialRampToValueAtTime(.0001,at+delay+length)
    tone.connect(gain).connect(out)
    tone.start(at+delay); tone.stop(at+delay+length+.05)
  }
}

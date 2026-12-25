// Browser acceptance checks against the shipped client. No capture mode or game hooks.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import worker from '../worker/index.js'
import { start as island } from '../src/game/routes/manhattan.js'
import { leaving } from './leaving.mjs'
import { stations } from '../src/radio/stations.js'

const {values:{edge,local,minimal,keys,touch,help},positionals}=parseArgs({allowPositionals:true,options:{
  edge:{type:'boolean'},local:{type:'boolean'},minimal:{type:'boolean'},keys:{type:'boolean'},touch:{type:'boolean'},
  help:{type:'boolean'}
}})
if(help||positionals.length>1||touch&&(minimal||keys)||local&&(edge||positionals.length)){
  console.log(`Usage: node test/browser.mjs [--local | [URL] [--edge]] [--minimal | --keys | --touch]
Default: http://127.0.0.1:4173/ serving out/build. Start npm run preview first.
--local    Serve out/test on a temporary loopback port. Used by npm test.
--edge     Check a deployment of out/edge, with Cloudflare Web Analytics enabled.
--minimal  Keyboard visits with gameplay, pause and reset only. Skips the touch visits.
--keys     The keyboard half: both cities by keyboard and mouse.
--touch    The touch half: link previews and the framed poster, then both cities on a
           phone, upright and on its side.
The halves can run side by side; with neither, one run does both.
Set CHROME to override Chromium. Screenshots go to out/shots/.`)
  process.exit(help?0:1)
}
const root=new URL(positionals[0]||'http://127.0.0.1:4173/')
assert.equal(root.href,root.origin+'/','Supply the site root without query parameters')
assert(edge||['127.0.0.1','localhost','[::1]'].includes(root.hostname),'Pass --edge for a public deployment')
const out=fileURLToPath(new URL('../out/',import.meta.url))
const target=local?'test':edge?'edge':'build'
const build=join(out,target)
const shots=join(out,'shots',target)
mkdirSync(shots,{recursive:true})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const blocks=readdirSync(join(build,'scene')).sort().map(name=>'/scene/'+name)
const assets=readdirSync(join(build,'assets')).map(name=>'/assets/'+name)
assert(blocks.length && blocks.every(path=>/^\/scene\/[a-f0-9]{16}-\d+$/.test(path)))
// The scene's blocks load at the start; each other person's only when chosen.
const prefix='/scene/'+sha(readFileSync(join(out,'pack.bin'))).slice(0,16)+'-'
const first=blocks.filter(path=>path.startsWith(prefix))
assert(first.length,'The build does not hold out/pack.bin')
// Every file the build puts in assets/ goes out through the Worker, whole,
// as its own type and kept for good: scripts, styles, fonts, music and the
// people's small faces. A kind of file not named here fails the test.
const types={'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff',
  '.mp3':'audio/mpeg','.webp':'image/webp'}
const faces=assets.filter(path=>path.endsWith('.webp'))
for(const path of assets){
  assert(Object.hasOwn(types,extname(path)),'Unexpected public asset '+path)
  const disk=readFileSync(join(build,path))
  const ASSETS={fetch:async input=>new URL(input.url||input).pathname===path?new Response(disk):new Response(null,{status:404})}
  for(const method of ['GET','HEAD']){
    const res=await worker.fetch(new Request('https://example.com'+path,{method}),{ASSETS})
    assert.equal(res.status,200,method+' '+path)
    assert.equal(res.headers.get('content-type'),types[extname(path)],path)
    assert.match(res.headers.get('cache-control'),/immutable/,path)
    if(method==='GET')assert(Buffer.from(await res.arrayBuffer()).equals(disk),'Content mismatch '+path)
  }
}
const sizes=new Map(blocks.map(path=>[path,statSync(join(build,path)).size]))
const hashes=new Map(assets.map(path=>[path,sha(readFileSync(join(build,path)))]))
// The radio's stations, played from their own servers: here each answers
// with the city's own sounds, as a stream would, open to any page.
const radio=new Set(stations.flatMap(s=>s.streams.map(x=>new URL(x.url).origin)))
const air=readFileSync(join(build,assets.find(path=>path.endsWith('.mp3'))))
const tuneIn=route=>route.fulfill({status:200,body:air,
  headers:{'Content-Type':'audio/mpeg','Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}})
const cache=join(homedir(),'.cache/ms-playwright')
const executablePath=process.env.CHROME||(existsSync(cache)&&readdirSync(cache)
  .filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync))||undefined
const args=['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']
const browser=await chromium.launch({executablePath,args})
const start=performance.now()
const log=(...items)=>console.log(((performance.now()-start)/1000).toFixed(1)+'s',...items)
const pathOf=res=>new URL(res.url()).pathname
const isBeacon=url=>url.origin==='https://static.cloudflareinsights.com'&&url.pathname.startsWith('/beacon.min.js')
const rum='/cdn-cgi/rum'

// Observe values actually sent to WebGL and tap the final mix in parallel
// with the speakers. Keep the renderer, audio graph and frame clock live.
function observe(){
  const q=window.qa={progress:[],buffers:new Set(),voices:new Set()}
  const observer=new MutationObserver(()=>{
    const dial=document.getElementById('dawn-progress')
    if(dial)q.progress.push(+dial.getAttribute('aria-valuenow'))
    // The percentage under the bar says the bar's own value.
    const shown=document.getElementById('dawn-percent')?.textContent
    if(dial&&shown!==dial.getAttribute('aria-valuenow')+'%')q.percent=shown
    if(document.querySelector('#dawn.ready,#dawn.error'))observer.disconnect()
  })
  observer.observe(document,{subtree:true,attributes:true,attributeFilter:['aria-valuenow','class']})
  const gl=WebGL2RenderingContext.prototype
  const names=new WeakMap(),get=gl.getUniformLocation
  gl.getUniformLocation=function(program,name){
    const loc=get.apply(this,arguments)
    // The sky receives the clock phase. Buildings and the character
    // also get a variable amount of shade from the surrounding towers.
    if(loc)names.set(loc,name==='night'&&get.call(this,program,'leeward')?'skyNight':name)
    return loc
  }
  const scalar=gl.uniform1f,vector=gl.uniform3f
  gl.uniform1f=function(loc,value){
    const key=names.get(loc)
    if(['time','focus','paint','night','skyNight'].includes(key))q[key]=value
    return scalar.apply(this,arguments)
  }
  gl.uniform3f=function(loc,x,y,z){
    if(names.get(loc)==='cameraPosition')q.eye=[x,y,z]
    return vector.apply(this,arguments)
  }
  const play=AudioBufferSourceNode.prototype.start,connect=AudioNode.prototype.connect
  AudioBufferSourceNode.prototype.start=function(){
    const result=play.apply(this,arguments)
    // The radio's static (src/radio/grain.js): short, one
    // channel, made on the spot, and heard in the pause menu too.
    if(this.buffer.numberOfChannels===1&&this.buffer.duration<2)return result
    // The city's sheet is mono and the score's phrases, the radio's
    // Soundtrack, stereo.
    q.buffers.add(this.buffer.numberOfChannels)
    q.voices.add(this)
    this.addEventListener('ended',()=>q.voices.delete(this),{once:true})
    return result
  }
  AudioNode.prototype.connect=function(destination){
    const result=connect.apply(this,arguments)
    if(destination===this.context.destination){
      q.context=this.context
      q.meter=this.context.createAnalyser()
      connect.call(this,q.meter)
    }
    return result
  }
  q.audible=()=>{
    if(!q.meter||q.context.state!=='running'||!q.buffers.has(1)||!q.voices.size)return false
    const wave=new Float32Array(q.meter.fftSize)
    q.meter.getFloatTimeDomainData(wave)
    return wave.some(v=>Math.abs(v)>.0001)
  }
}

async function checkDelivery(page,main,responses){
  const html=await main.text()
  assert.match(html,/<title>swingverse<\/title>/)
  assert.doesNotMatch(html,/\/scene\/|\.(?:glb|gltf|bin|fbx)\b/i)
  assert.equal(main.headers()['x-content-type-options'],'nosniff')
  const downloaded=responses.filter(res=>blocks.includes(pathOf(res)))
  assert.deepEqual(downloaded.map(pathOf).sort(),first)
  for(const res of downloaded){
    const req=res.request(),headers=res.headers()
    assert.equal(req.method(),'POST')
    assert.equal(req.headers().origin,root.origin)
    assert.equal(req.postDataBuffer()?.length,65)
    assert.equal(headers['cross-origin-resource-policy'],'same-origin')
    assert.match(headers['cache-control'],/no-store/)
    assert.match(headers['content-type'],/^application\/octet-stream/)
    // P-256 public point, IV and authentication tag add 65 + 12 + 16 bytes.
    assert.equal((await res.body()).length,sizes.get(pathOf(res))+93)
  }
  // The city's sheet of sounds comes as the page starts; the score waits
  // for its turn on the radio.
  assert.equal(responses.filter(r=>/\/rooftops-\d+[^/]*\.mp3$/.test(pathOf(r))).length,0,'The score was fetched before the first input')
  if(edge){
    assert.equal(await page.locator('script[src^="https://static.cloudflareinsights.com/beacon.min.js"]').count(),1)
    assert.equal(responses.filter(r=>isBeacon(new URL(r.url()))).length,1)
    const posted=r=>pathOf(r)===rum && r.request().method()==='POST'
    const report=responses.find(posted)||await page.waitForResponse(posted)
    assert(report.ok(),'Analytics RUM returned HTTP '+report.status())
  }
  // Negative requests run outside the page so any failing page request is
  // still a test failure. Check one real URL from this exact release.
  const direct=options=>page.request.fetch(new URL(blocks[0],root).href,{...options,maxRedirects:0})
  assert.equal((await direct({method:'GET'})).status(),404,'Raw scene block was public')
  if(!minimal){
    const post={method:'POST',data:downloaded[0].request().postDataBuffer()}
    assert.equal((await direct(post)).status(),404,'POST without Origin')
    assert.equal((await direct({...post,headers:{Origin:'null'}})).status(),404,'POST with opaque Origin')
  }
}

// Each person besides Rook has a script of their own, fetched only when chosen,
// and so is any script only they share, which the page itself never names.
const people=existsSync(join(out,'people'))?readdirSync(join(out,'people')).filter(f=>f.endsWith('.bin')).map(f=>f.slice(0,-4)):[]
const own=assets.filter(path=>people.some(id=>path.startsWith('/assets/'+id+'-')))
const front=readFileSync(join(build,'index.html'),'utf8')
const shared=assets.filter(path=>path.endsWith('.js')&&!own.includes(path)&&!front.includes(path)&&
  own.some(f=>readFileSync(join(build,f),'utf8').includes(path.slice('/assets/'.length))))
// The island's view of its collision loads only with ?hits=1 in the address,
// for development: no visit asks for it.
const debug=assets.filter(path=>path.startsWith('/assets/hits-')&&path.endsWith('.js'))
// The course maker, and a course a link brings, load the first time either
// is wanted, which no visit does; and so does the course list, the first
// time Course is pressed.
const making=assets.filter(path=>/^\/assets\/(courses|pick|net)-/.test(path))
// The other players' characters and lines, the worker that cuts their
// figures, and the crowd's own measuring, load only on a site that says it
// has a crowd, which this one does not.
const crowding=assets.filter(path=>/^\/assets\/(actors|strands|measure|cut-worker)-/.test(path))
// The crowd's own script: loaded only in multiplayer (main.js).
const crowdScript=assets.find(path=>path.endsWith('.js')&&readFileSync(join(build,path),'utf8').includes('/crowd?city='))
// Whether a page asked anything of the crowd: its script, or the site
// whether it has one.
const crowdAsked=paths=>paths.filter(path=>path==='/crowd'||path===crowdScript)
// The big map's place names load the first time it opens, which not every
// visit does: one small script per city, named after it.
const places=assets.filter(path=>/^\/assets\/(manhattan|sunset)-[\w-]+\.js$/.test(path))
const later=path=>own.includes(path)||shared.includes(path)||debug.includes(path)||making.includes(path)||crowding.includes(path)||places.includes(path)
// The scripts the Manhattan visit fetched: a city's own parts load only in
// that city, so between them the two cities fetch the whole release.
const fetched=new Set()

async function checkAssets(responses){
  for(const path of assets.filter(p=>/\.(js|css)$/.test(p)&&!later(p))){
    assert(responses.some(r=>pathOf(r)===path)||fetched.has(path),'Missing release asset '+path)
  }
  for(const res of responses.filter(r=>pathOf(r).startsWith('/assets/'))){
    assert(assets.includes(pathOf(res)),'Wrong release asset '+pathOf(res))
    assert.match(res.headers()['cache-control'],/immutable/)
    // A worker's script is gone with the worker: fetch it again.
    const body=await res.body().catch(()=>null)??Buffer.from(await (await fetch(res.url())).arrayBuffer())
    assert.equal(sha(body),hashes.get(pathOf(res)),'Content mismatch '+pathOf(res))
  }
}

async function screen(page,name){
  await page.waitForFunction(()=>{
    const canvas=document.getElementById('scene')
    const rect=canvas.getBoundingClientRect()
    return !rect.left&&!rect.top&&rect.width===innerWidth&&rect.height===innerHeight&&
      Math.abs(canvas.width/canvas.height-innerWidth/innerHeight)<.01
  })
  const gl=await page.evaluate(()=>{
    const ctx=document.getElementById('scene').getContext('webgl2')
    return {lost:ctx.isContextLost(),error:ctx.getError()}
  })
  assert.deepEqual(gl,{lost:false,error:0},(name||'Final')+' WebGL')
  if(!name)return
  const png=await page.screenshot({path:join(shots,(edge?'edge-':'')+name+'.png')})
  const {default:sharp}=await import('sharp')
  const {channels}=await sharp(png).removeAlpha().stats()
  assert(channels.some(c=>c.stdev>20),name+' is blank')
}

const eye=page=>page.evaluate(()=>qa.eye)
// Until the view is at rest: within a millimetre of where it was a third
// of a second of game time before.
async function still(page){
  await page.evaluate(()=>{qa.rest=null})
  await page.waitForFunction(()=>{
    const rest=qa.rest
    if(!rest||Math.hypot(...qa.eye.map((v,i)=>v-rest.eye[i]))>.001)qa.rest={eye:qa.eye,time:qa.time}
    return qa.time-qa.rest.time>=.3
  })
}
// The pause menu's own options, not the race card's buttons in the same dialog.
const option=(page,name)=>page.locator('dialog article:not(.race) [data-do="'+name+'"]')
async function pressed(page,name,value){
  assert.equal(await option(page,name).getAttribute('aria-pressed'),String(value),name)
}
// The Multiplayer panel's buttons, and which way it stands: Single player
// at its foot in multiplayer, Play multiplayer in single player.
const crowdCard=(page,act)=>page.locator('dialog[open] .crowd-card [data-act="'+act+'"]')
async function crowdIs(page,on){
  await crowdCard(page,on?'solo':'multi').waitFor()
  assert.equal(await crowdCard(page,on?'multi':'solo').count(),0,'Both Single player and Play multiplayer')
}
// Waits up to ten seconds for something the test itself sees.
async function expect(check,message){
  for(let i=0;i<100&&!check();i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert(check(),message)
}

// Where the HUD sits: the corner's buttons, the clock, the map, the count,
// the city and "Made with RenderBoy", each as [x,y,width,height], or null
// unseen. The credit folds, so its is the right edge.
function hud(page){
  return page.evaluate(()=>Object.fromEntries(['.corner .pause','.ink-route .watch .face','.ink-radio .radio-bar',
    '.ink-route .map','.ink-live .chip','.ink-city .toggle .chip','#made-with'].map(q=>{
    const e=document.querySelector(q),r=e?.getBoundingClientRect()
    if(!r?.width||getComputedStyle(e).visibility!=='visible'||e.closest('[hidden]'))return [q,null]
    const fold=q==='#made-with'
    return [q,[fold?Math.round(r.right):Math.round(r.x),Math.round(r.y),fold?0:Math.round(r.width),Math.round(r.height)]]
  })))
}

// Where a page of the pause menu stands: in the middle of the screen's
// height on every screen; at the right edge, the row's, on a desktop (no
// touch, 720 pixels wide or more), else in the middle across too. The
// results card stands in the middle everywhere.
async function placed(page,what,{middle=false}={}){
  const card=await page.locator('dialog[open]>article:not([hidden])').first().boundingBox()
  const {width,height}=page.viewportSize()
  const touch=await page.evaluate(()=>document.querySelector('.ink-controls').classList.contains('touch'))
  const gx=Math.min(28,Math.max(12,width*.02))
  assert(Math.abs(card.y+card.height/2-height/2)<=4||card.height>=height-24,`${what}: not in the middle of the height ${JSON.stringify(card)}`)
  if(!middle&&!touch&&width>=720)
    assert(Math.abs(width-card.x-card.width-gx)<=4,`${what}: not at the right edge ${JSON.stringify(card)}`)
  else assert(Math.abs(card.x+card.width/2-width/2)<=2,`${what}: not in the middle across ${JSON.stringify(card)}`)
  return card
}
// Paused, the HUD steps back: none of it behind the card. `keep`: what
// holds the card itself (the radio, for its tuner, its bar hidden).
async function stepsBack(page,what,keep=[]){
  for(const q of ['.ink-route','.corner','.ink-live','.ink-city','.ink-radio','#made-with'].filter(q=>!keep.includes(q)))
    assert(await page.locator(q).first().isHidden(),`${what}: ${q} shows behind the card`)
}

async function pause(page){
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor()
  const t=await page.evaluate(()=>qa.time)
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await page.evaluate(()=>qa.time),t,'Time advanced during pause')
}

async function diveAfterJump(page,startHeight,down,up){
  await page.waitForFunction(y=>qa.eye[1]>y+.9,startHeight)
  const [rise,t]=await page.evaluate(()=>[qa.eye[1],qa.time])
  await down()
  try{
    // The camera keeps a steeper pitch after landing, so the eye can
    // settle about 45 cm higher than at takeoff on a portrait display.
    const floor=startHeight+.65
    await page.waitForFunction(([y,t])=>qa.eye[1]<y||qa.time>t+1.5,[floor,t])
    const landed=await eye(page)
    assert(landed[1]<floor&&landed[1]<rise-.2,'Dive failed to return to the roof')
  }finally{await up()}
}

const onSummit=page=>page.waitForFunction(()=>qa.eye[1]>459)

// The moves that have no button of their own. A second tap of Jump in
// mid-air is a rope zip, which a standing jump alone could never match
// for ground covered. The held swing button thrown to one side asks
// for a corner swing, and says so on the button until the thumb comes
// most of the way back. A thumb that lands just off a button, as one
// does when playing by feel, still presses it.
async function moves(page,send,home,jump,grip){
  const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())))
  const off={...jump,x:jump.x-42}
  await send('touchStart',off)
  await page.locator('[data-hold="jump"].down').waitFor()
  await send('touchEnd')
  // Well clear of the roof, where a second tap can no longer be a jump.
  await page.waitForFunction(y=>qa.eye[1]>y+3.6,home[1])
  await send('touchStart',jump)
  await send('touchEnd')
  await page.waitForFunction(([x,,z])=>Math.hypot(qa.eye[0]-x,qa.eye[2]-z)>12,home)
  const low={...grip,y:grip.y+56}
  await send('touchStart',low)
  await page.locator('[data-hold="grip"].down').waitFor()
  assert.equal(await page.locator('.pad .down').count(),1,'A touch below the swing button pressed something else')
  assert.equal(await page.locator('[data-hold="grip"].thrown').count(),0,'Swing button thrown at rest')
  await send('touchMove',{...low,x:low.x+52})
  await page.locator('[data-hold="grip"].down.thrown').waitFor()
  await send('touchMove',{...low,x:low.x+33})
  await settled()
  assert.equal(await page.locator('[data-hold="grip"].thrown').count(),1,'Throw ended before the thumb came back')
  await send('touchMove',{...low,x:low.x+20})
  await page.locator('[data-hold="grip"].thrown').waitFor({state:'detached'})
  await send('touchMove',{...low,x:low.x+52})
  await page.locator('[data-hold="grip"].down.thrown').waitFor()
  await send('touchMove',{...low,y:low.y-52})
  await page.locator('[data-hold="grip"].thrown').waitFor({state:'detached'})
  await send('touchMove',{...low,x:low.x-52})
  await page.locator('[data-hold="grip"].down.thrown').waitFor()
  await send('touchEnd')
  assert.equal(await page.locator('.pad .down,.pad .thrown').count(),0)
  await page.locator('.pause').tap()
  await option(page,'reset').tap()
  await page.waitForFunction(([x,,z])=>Math.hypot(qa.eye[0]-x,qa.eye[2]-z)<.5,home)
}

// The race starts by leaving the summit roof. No key starts the clock: R only
// puts the player back on the tower, facing the course.
async function trial(page){
  const press=key=>page.keyboard.press(key)
  await press('r')
  await onSummit(page)
  assert(await page.locator('.ink-route .watch').isHidden(),'Clock shown before the start ring')
  assert.equal(await option(page,'race').count(),0,'R is the one way back to the summit')
  await page.keyboard.down('w')
  await page.keyboard.down('e')
  try{
    await page.locator('.ink-route .watch').waitFor()
    await page.waitForFunction(()=>/^0 \/ \d+$/.test(document.querySelector('.ink-route .total').textContent))
    await page.waitForFunction(()=>qa.eye[1]<440)
    const flying=await eye(page)
    assert(flying[2]<290,'Expected a leap off the summit towards the river')
  }finally{
    await page.keyboard.up('e')
    await page.keyboard.up('w')
  }
  assert.notEqual(await page.locator('.ink-route time').textContent(),'0:00.00')
  const before=await hud(page)
  await pause(page)
  // Paused, the HUD steps back, and the card stands in its place.
  await stepsBack(page,'Paused in a run')
  await placed(page,'The pause card')
  // Resume, and the HUD is back just as it was.
  await page.locator('dialog[open] [data-do="resume"]').first().click()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  assert.deepEqual(await hud(page),before,'The HUD moved with the pause')
  await pause(page)
  assert.equal(await option(page,'board').locator('kbd').textContent(),'Tab')
  assert.equal(await option(page,'reset').locator('span').textContent(),'Restart')
  // During a run R restarts it: back on the tower, the clock waiting for the ring.
  await press('r')
  await page.waitForFunction(()=>!document.querySelector('dialog').open&&qa.eye[1]>459)
  await page.locator('.ink-route .watch').waitFor({state:'hidden'})
  log('Start ring, two rings by keyboard, timer, pause and restart passed')
}

// Link previews read the static HTML only: a large image, and on X a card
// that plays the game in a frame. Framed, the page waits for a tap before
// loading the game.
async function checkShare(){
  const page=await browser.newPage({viewport:{width:600,height:315},serviceWorkers:'block'})
  try{
    const metas=async path=>{
      const response=await page.request.get(new URL(path,root).href,{maxRedirects:0})
      assert.equal(response.status(),200,path)
      // The page may be framed, by itself and by X.
      assert.equal(response.headers()['x-frame-options'],undefined,path)
      assert.match(response.headers()['content-security-policy'],/^frame-ancestors 'self' https:\/\/x\.com /,path)
      const html=await response.text(),tags={}
      for(const [,key,content] of html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)">/g))tags[key]=content
      tags.canonical=html.match(/<link rel="canonical" href="([^"]+)">/)?.[1]
      assert.match(html,/<title>swingverse<\/title>/,path)
      return tags
    }
    const tags=await metas('/')
    const origin=new URL(tags['og:url']).origin
    assert.match(origin,/^https:\/\/[^/]+$/,'Share origin '+origin)
    for(const key of ['description','og:title','og:description','og:type','og:image:alt','twitter:title',
      'twitter:description','twitter:image:alt'])assert(tags[key],key)
    assert.equal(tags['og:title'],'swingverse')
    assert.equal(tags['og:type'],'website')
    assert.equal(tags['og:image:width'],'1200')
    assert.equal(tags['og:image:height'],'630')
    assert.equal(tags.canonical,origin+'/')
    assert.equal(tags['og:url'],origin+'/')
    for(const key of ['og:image','twitter:image'])assert.match(tags[key],new RegExp('^'+origin+'/share\\.jpg(\\?v=\\w+)?$'),key)
    assert.equal(tags['twitter:creator'],tags['twitter:site'])
    assert.equal(tags['twitter:card'],'player')
    assert.match(tags['twitter:site'],/^@\w+$/,'X requires twitter:site on a player card')
    assert.equal(tags['twitter:player'],origin+'/')
    assert.deepEqual([tags['twitter:player:width'],tags['twitter:player:height']],['1200','630'])
    // The image the tags name is served here, at its real size.
    const image=await page.request.get(new URL('/share.jpg',root).href)
    assert.equal(image.headers()['content-type'],'image/jpeg')
    const bytes=await image.body()
    assert(bytes.length<320*1024,'Share image is '+bytes.length+' bytes')
    // Walk the JPEG segments to the frame header: height, then width.
    let at=2
    while(at<bytes.length&&![0xc0,0xc1,0xc2].includes(bytes[at+1]))at+=2+bytes.readUInt16BE(at+2)
    assert.deepEqual([bytes.readUInt16BE(at+7),bytes.readUInt16BE(at+5)],[1200,630])
    const manifest=await (await page.request.get(new URL('/manifest.webmanifest',root).href)).json()
    assert.deepEqual([manifest.name,manifest.short_name],['swingverse','swingverse'])
    // Every icon is an opaque PNG of its stated size; favicon.ico holds 16, 32 and 48 px.
    const png=async path=>{
      const bytes=await (await page.request.get(new URL(path,root).href)).body()
      assert.equal(bytes.toString('latin1',1,4),'PNG',path)
      assert([2,3].includes(bytes[25])&&!bytes.includes('tRNS'),path+' should be opaque')
      return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)]
    }
    for(const icon of manifest.icons)assert.equal((await png(icon.src)).join('x'),icon.sizes,icon.src)
    assert.deepEqual(await png('/apple-touch-icon.png'),[180,180])
    const ico=await (await page.request.get(new URL('/favicon.ico',root).href)).body()
    assert.equal(ico.readUInt16LE(2),1)
    assert.deepEqual([0,1,2].map(i=>ico[6+16*i]),[16,32,48])
    assert.equal(ico.readUInt16LE(4),3)

    // Framed, as in a post on X, the page shows the poster and loads
    // nothing heavy until the tap. The stand-in parent is on the same origin,
    // which the page's frame-ancestors allows.
    const requests=[]
    page.on('request',r=>requests.push(pathOf(r)))
    const parent=new URL('/frame-parent',root).href
    await page.route(parent,route=>route.fulfill({contentType:'text/html',
      body:'<!doctype html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe src="/"></iframe>'}))
    await page.goto(parent)
    const frame=page.frameLocator('iframe')
    await frame.locator('#poster').waitFor()
    await page.waitForTimeout(500)
    assert(requests.includes('/'),'The frame did not load the page')
    assert.deepEqual(requests.filter(p=>p.startsWith('/scene/')||p.endsWith('.js')||p.endsWith('.mp3')),[],
      'Loaded before the tap')
    // Framed, a link in the corner opens the main page in a new tab, before
    // the tap and while the game plays.
    const full=frame.locator('#open-full')
    const link=()=>full.evaluate(a=>[a.href,a.target,a.rel,a.getAttribute('aria-label')])
    assert.deepEqual(await link(),[origin+'/','_blank','noopener','Open full game'])
    const script=page.waitForRequest(r=>/^\/assets\/index-[\w-]+\.js$/.test(pathOf(r)))
    await frame.locator('#poster').click()
    await script
    assert.equal(await frame.locator('#poster').count(),0)
    await frame.locator('#dawn-progress').waitFor()
    await frame.locator('.ink-controls').waitFor({state:'attached',timeout:120000})
    assert.deepEqual(await link(),[origin+'/','_blank','noopener','Open full game'])
    assert(await full.isVisible(),'Full-game link hidden in the game')
    log('Link preview tags, share image, icons and the framed poster passed')
  }finally{
    await page.close()
  }
}

async function visit(touch){
  const mode=touch?'touch':'desktop'
  const page=await browser.newPage({
    viewport:touch?{width:390,height:844}:{width:720,height:450},
    hasTouch:touch,isMobile:touch,serviceWorkers:'block'
  })
  page.setDefaultTimeout(120000)
  const errors=[],responses=[]
  const fail=problem=>{errors.push(problem);console.error(problem)}
  page.on('pageerror',e=>fail(e.stack||e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/WebGL: (?:INVALID|CONTEXT_LOST)|Could not load sound/i.test(m.text()))fail(m.text())
  })
  // The test's own goto and close: what they abort is let pass.
  const nav=leaving(page,fail)
  page.on('response',r=>{
    if(r.status()>=400)fail(r.status()+' '+pathOf(r))
    responses.push(r)
  })
  page.on('crash',()=>fail('Browser tab crashed'))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===root.origin||edge&&isBeacon(url))return route.continue()
    if(radio.has(url.origin))return tuneIn(route)
    fail('Unexpected external request to '+url.origin)
    return route.abort()
  })
  try{
    // These checks were made for Sunset City. A first visit opens Manhattan,
    // and the address never names the city, so ask for Sunset City the way
    // the game keeps it: as this browser's last city.
    await page.addInitScript(()=>{if(!localStorage.getItem('swing-map'))localStorage.setItem('swing-map','sunset')})
    await page.addInitScript(observe)
    const main=await nav.goto(root.href)
    assert(main.ok())
    assert.equal(await page.title(),'swingverse')
    await page.waitForFunction(()=>document.querySelector('#dawn.ready,#dawn.error'))
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('#dawn-message').textContent(),'')
    const progress=await page.evaluate(()=>qa.progress)
    assert(progress.length>2&&progress.at(-1)===100&&progress.every((v,i)=>!i||v>=progress[i-1]),
      'Loading progress '+progress)
    assert(await page.evaluate(()=>!window.study&&!window.debug),'Capture API exposed')
    // The title in the game's heading type, and the percentage, which
    // followed the bar to the end.
    assert.equal(await page.evaluate(()=>qa.percent),undefined,'The percentage parted from the bar')
    assert.equal(await page.locator('#dawn-percent').textContent(),'100%')
    assert.equal(await page.locator('#dawn').getAttribute('data-type'),'ready')
    assert.equal(await page.locator('#poster,#open-full').count(),0,'Poster or full-game link shown outside a frame')
    assert.equal(await page.locator('a[href]:not(.credit a,.renderboy,.radio-site a),img,.mark,.watermark').count(),0)
    // The radio's line to the station's own page, in a tab of its own.
    assert.deepEqual(await page.locator('.radio-site a').evaluateAll(links=>links.map(a=>[a.href,a.target,a.rel])),
      [[stations[0].listen,'_blank','noopener']])
    // No Discord in the HUD: the stub's links have it, in a tab of its own.
    assert.equal(await page.locator('a.discord,.corner a').count(),0)
    for(const link of await page.locator('.credit a.server').evaluateAll(links=>links.map(a=>[a.href,a.target,a.rel])))
      assert.deepEqual(link,['https://discord.gg/WaTgK5aXce','_blank','noopener'])
    assert.equal(await page.locator('svg.logo:not(.renderboy svg)').count(),0)
    // "Made with RenderBoy" in the corner and on the pause menu and race
    // card (there read out, the name alone on show), each leaving for its
    // page in a tab of its own.
    for(const [href,target,rel,text] of await page.locator('a.renderboy').evaluateAll(links=>links.map(a=>[a.href,a.target,a.rel,a.getAttribute('aria-label')||a.textContent])))
      assert.deepEqual([href,target,rel,text],['https://renderboy.dev/?ref=swingverse','_blank','noopener','Made with RenderBoy'])
    assert.equal(await page.locator('#made-with').count(),1)
    assert.doesNotMatch(await page.locator('body').innerText(),/\bundefined\b|\bNaN\b/)
    await page.locator('.ink-controls.'+(touch?'touch':'keys')).waitFor()
    const script=assets.find(p=>p.endsWith('.js')&&front.includes(p))
    log(mode,'ready',first.length,'scene blocks',script)
    await checkDelivery(page,main,responses)
    await page.locator('#dawn').waitFor({state:'hidden'})
    await screen(page,mode)
    const summit=await eye(page)
    assert(summit[1]>459&&Math.hypot(summit[0]-94,summit[2]-294)<9,
      'Expected first view on the summit, got '+summit)
    // One way back, to the summit. The painted look has no switch.
    assert.equal(await option(page,'reset').locator('span').textContent(),'Restart')
    assert.equal(await option(page,'reset').locator('kbd').textContent(),'R')
    assert.equal(await page.locator('dialog [data-do="summit"],dialog [data-do="togglePaint"]').count(),0)
    log('Summit start and pause menu passed')
    if(touch)await mobile(page)
    else{
      await trial(page)
      if(!minimal)await desktop(page,responses)
    }
    await screen(page)
    await checkAssets(responses)
    assert.deepEqual(errors,[])
    log(mode,'passed',edge?'with automatic analytics':'locally','SHA-256',hashes.get(script))
  }catch(error){
    console.error(mode,await page.evaluate(()=>({
      time:qa.time,eye:qa.eye,paint:qa.paint,night:qa.night,skyNight:qa.skyNight,focus:qa.focus,
      audio:qa.context?.state,voices:qa.voices.size,text:document.body.innerText
    })).catch(()=>null))
    throw error
  }finally{
    await nav.close()
  }
}

async function desktop(page,responses){
  const {keyboard,mouse}=page
  const press=k=>keyboard.press(k)
  const home=await eye(page)
  await press('h')
  assert(await page.locator('.corner .pause').isHidden())
  await press('h')
  assert(await page.locator('.corner .pause').isVisible())
  // Pause is seen on a desktop too, and the top row has no music button:
  // the radio's are under the map.
  assert(await page.locator('.corner .pause').evaluate(e=>+getComputedStyle(e).opacity)>.5,'.corner .pause cannot be seen')
  assert.equal(await page.locator('.corner .music,.corner [data-do="toggleMusic"]').count(),0,'A music button is left in the row')
  // Sound and the radio are on by default and start with the first key.
  await page.waitForFunction(()=>qa.audible())
  // The city's sheet, and none of the score's phrases until the Soundtrack
  // is chosen on the radio.
  const mp3s=()=>responses.filter(r=>new URL(r.url()).origin===root.origin).map(pathOf).filter(p=>p.endsWith('.mp3')).sort()
  const score=assets.filter(p=>/\/rooftops-\d+[^/]*\.mp3$/.test(p))
  assert.equal(score.length,16)
  assert.deepEqual(mp3s(),assets.filter(p=>p.endsWith('.mp3')&&!score.includes(p)).sort())
  log('The city\'s MP3 decoded and playing from the first key, and no score')
  // The radio is the music: its pill says it is on the air, and M turns it
  // off, the pill staying as Radio off, dimmed, and on. U opens its tuner
  // under the pill, the game paused and the pause card out of the way, and
  // Escape closes it and plays on. Off, a tap on the pill opens the tuner
  // and turns the radio back on. The tuner's Soundtrack fetches the score
  // and plays it, the station let go, and a station brings the radio back.
  // Away from Cloudflare it is on wherever the clock is not set in Europe.
  if(!edge){
    const status=()=>page.locator('.ink-radio').getAttribute('data-status')
    await page.waitForFunction(()=>document.querySelector('.ink-radio')?.dataset.status==='live')
    assert(responses.some(r=>radio.has(new URL(r.url()).origin)),'The radio did not ask its station')
    // Under the map, as wide as it and level with it: the switch, On or
    // Off in words and pressed when on, and the tuner's button.
    await page.locator('.ink-route .map').waitFor({timeout:20000}).catch(async error=>{
      console.log('map',JSON.stringify(await page.evaluate(()=>{
        const m=document.querySelector('.ink-route .map'),r=m?.closest('.ink-route')
        return {route:r?.hidden,canvas:m?.hidden,display:m&&getComputedStyle(m).display,rootDisplay:r&&getComputedStyle(r).display,
          open:[...document.querySelectorAll('dialog[open]')].map(d=>d.className),body:document.body.className,race:qa.race??null}
      })))
      throw error
    })
    const bar=await page.locator('.ink-radio .radio-bar').boundingBox(),map=await page.locator('.ink-route .map').boundingBox()
    assert(Math.abs(bar.x-map.x)<=1&&Math.abs(bar.width-map.width)<=1,`The radio is not the map's width ${JSON.stringify([bar,map])}`)
    const toggle=page.locator('.ink-radio .radio-switch')
    const said=()=>toggle.evaluate(b=>[b.getAttribute('aria-pressed'),b.getAttribute('aria-label'),b.innerText.trim().toLowerCase()])
    assert.deepEqual(await said(),['true','Radio: On','on'])
    const target=await toggle.boundingBox()
    assert(target.width>=44&&target.height>=44,'The radio switch is under 44 pixels '+JSON.stringify(target))
    await press('m')
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='off')
    assert(await page.locator('.ink-radio .radio-now').isVisible(),'The tuner\'s button went with the radio off')
    // The tuner's button, which on a narrow map is its mark alone, is named in full.
    assert.match(await page.locator('.ink-radio .radio-now').getAttribute('aria-label'),/^Radio: off, open the tuner$/)
    assert.deepEqual(await said(),['false','Radio: Off','off'])
    // From the keyboard: the switch takes the focus, shows a ring, and
    // Enter turns the radio on.
    const ring=()=>toggle.evaluate(b=>getComputedStyle(b,'::before').boxShadow)
    const unfocused=await ring()
    await toggle.focus()
    assert(await toggle.evaluate(b=>b.matches(':focus-visible')),'The switch takes the focus without its ring')
    assert.notEqual(await ring(),unfocused,'No ring round the focused switch')
    await press('Enter')
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='live')
    assert.deepEqual(await said(),['true','Radio: On','on'])
    await toggle.click()
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='off')
    await toggle.click()
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='live')
    assert.equal(await status(),'live')
    assert.equal(await page.locator('dialog .radio-tuner').count(),0,'The tuner is not in the pause menu')
    await press('u')
    await page.waitForFunction(()=>document.querySelector('dialog[open] .ink-radio .radio-tuner:not([hidden])'))
    assert(!await page.locator('dialog > article').first().isVisible(),'The pause card shows over the tuner')
    // Placed as the menu's pages are, the HUD (its bar too) stepped back,
    // wide enough for its readout, dial and stations.
    {
      const tuner=await page.locator('.radio-tuner').boundingBox(),{width,height}=page.viewportSize()
      const gx=Math.min(28,Math.max(12,width*.02))
      assert(Math.abs(tuner.y+tuner.height/2-height/2)<=4,'The tuner is not in the middle of the height '+JSON.stringify(tuner))
      assert(Math.abs(width-tuner.x-tuner.width-gx)<=4,'The tuner is not at the right edge '+JSON.stringify(tuner))
      assert(tuner.width>=300,'The tuner is squeezed '+JSON.stringify(tuner))
      await stepsBack(page,'The tuner open',['.ink-radio'])
      assert(await page.locator('.ink-radio .radio-bar').evaluate(e=>getComputedStyle(e).visibility==='hidden'),'The bar shows behind the tuner')
      for(const q of ['.radio-freq','.radio-presets button','.radio-labels'])
        for(const e of await page.locator('.radio-tuner '+q).all())
          assert(await e.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Cut short in the tuner: '+q)
    }
    await press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog[open]')&&document.querySelector('.radio-tuner').hidden)
    assert.equal(await status(),'live')
    await press('m')
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='off')
    await page.locator('.ink-radio .radio-now').click()
    await page.waitForFunction(()=>document.querySelector('dialog[open] .ink-radio .radio-tuner:not([hidden])'))
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status!=='off')
    await page.locator('.radio-presets .radio-score').click()
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.source==='score')
    assert.match(await page.locator('.ink-radio .radio-now').getAttribute('aria-label'),/Soundtrack: Live/)
    await press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog[open]')&&document.querySelector('.ink-radio').dataset.status==='live')
    await page.waitForFunction(()=>qa.buffers.has(2)&&qa.audible())
    assert.deepEqual(mp3s(),assets.filter(p=>p.endsWith('.mp3')).sort())
    await press('u')
    await page.locator('.radio-presets button:not(.radio-score)').first().click()
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.source==='radio')
    await press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog[open]')&&document.querySelector('.ink-radio').dataset.status==='live')
    log('The radio plays from the first key; its switch under the map, the map\'s width, says On or Off, is pressed when on, and M, Enter and a click turn it off and on; the tuner\'s button stays as Radio, and a tap on it turns it on; U opens its tuner over a pause, and its Soundtrack fetches and plays the score')
  }
  await pause(page)
  await page.waitForFunction(()=>!qa.voices.size)
  await stepsBack(page,'Paused')
  await placed(page,'The pause card')
  // One Sound switch for everything heard, and the browser remembers it;
  // and the radio's own, last, as under the map.
  assert.equal(await page.locator('dialog article [data-do="toggleEffects"]').count(),0)
  if(!edge){
    await pressed(page,'toggleMusic',true)
    await option(page,'toggleMusic').click()
    await pressed(page,'toggleMusic',false)
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='off')
    await option(page,'toggleMusic').click()
    await pressed(page,'toggleMusic',true)
  }
  await pressed(page,'toggleSound',true)
  await option(page,'toggleSound').click()
  await pressed(page,'toggleSound',false)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-sound')),'off')
  await option(page,'toggleSound').click()
  await pressed(page,'toggleSound',true)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-sound')),null)
  assert.equal(await page.locator('dialog [data-do="toggleTwos"],dialog [data-do="toggleStats"],dialog .sharing').count(),0)
  // Six tiles, in order: Account, Multiplayer, the Leaderboard, Map,
  // Controls and Restart. (The Leaderboard shows once the board can be
  // had, which this local server has none of.)
  assert.deepEqual(await page.locator('dialog .actions:not(.make)>button').evaluateAll(l=>l.map(b=>b.dataset.panel||b.dataset.do)),
    ['entry','crowd','board','map','controls','reset'])
  assert.deepEqual(await page.locator('dialog .actions:not(.make)>button:not([hidden]):not([data-do="board"])').evaluateAll(l=>l.map(b=>b.innerText.replace(/\s+/g,' ').trim())),
    ['Customizer','Multiplayer','Map','Controls','Restart R'])
  // Map: the big map a click away, the Course Builder, and every course,
  // this city's marked; View map opens the big map, and Escape returns to
  // the page, whose Back returns to its tile.
  await page.locator('dialog [data-panel="map"]').click()
  const mapPage=page.locator('dialog[open] article.panel .map-page')
  await mapPage.waitFor()
  await placed(page,'The Map page')
  assert.deepEqual(await mapPage.locator('[data-city]').evaluateAll(l=>l.map(b=>b.getAttribute('aria-checked'))),['false','true'])
  assert(await mapPage.locator('[data-act="make"]').isVisible(),'No Course Builder on the Map page')
  await mapPage.locator('.community h3').waitFor()
  assert.equal(await mapPage.locator('[data-act="close"]').count(),0,'An X on a page opened from the menu')
  await mapPage.locator('[data-act="view"]').click()
  await page.locator('dialog[open] article.atlas').waitFor()
  await press('Escape')
  await mapPage.waitFor()
  await mapPage.locator('[data-act="back"]').click()
  await page.waitForFunction(()=>document.querySelector('dialog article.panel').hidden&&document.activeElement?.dataset?.panel==='map')
  // Controls: the keyboard's, as it is in use, and the other devices' a tab away.
  await page.locator('dialog [data-panel="controls"]').click()
  const guide=page.locator('dialog[open] article.panel .guide')
  await guide.waitFor()
  await placed(page,'The Controls page')
  assert.equal(await guide.locator('[aria-selected="true"]').textContent(),'Keyboard')
  assert.match(await guide.locator('.binds').innerText(),/Radio on or off\s+M/)
  await guide.locator('[data-device="gamepad"]').click()
  assert.match(await guide.locator('.binds').innerText(),/Swing \(hold\)\s+RT/)
  await press('Escape')
  await page.waitForFunction(()=>document.querySelector('dialog article.panel').hidden&&document.querySelector('dialog[open]'))
  // Account (once Character) is offered from the menu: its tile opens it in
  // the card's place, on the person playing, and Back returns to the tile.
  const entry=page.locator('dialog .actions [data-panel="entry"]')
  assert.equal((await entry.textContent()).trim(),'Customizer')
  await entry.click()
  await page.locator('dialog article.panel .outfits').waitFor()
  await placed(page,'The Account page')
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.person),'rook')
  // Each person shows a face, a file of the release, loaded with the panel.
  const pictures=await page.locator('dialog article.panel [data-person] img').evaluateAll(list=>
    Promise.all(list.map(img=>img.decode().then(()=>[new URL(img.src).pathname,img.naturalWidth],()=>[img.src,0]))))
  assert.equal(pictures.length,faces.length,'One face for each person')
  for(const [path,width] of pictures)assert(faces.includes(path)&&width>0,'Face not shown '+path)
  // The menu's Character button wears the face of the person playing.
  const worn=await page.locator('dialog .actions [data-panel="entry"] .swatch').evaluate(async el=>{
    const url=getComputedStyle(el).backgroundImage.match(/url\("?([^")]+)/)?.[1]
    if(!url)return null
    const res=await fetch(url),img=new Image()
    img.src=url
    const width=await img.decode().then(()=>img.naturalWidth,()=>0)
    return {path:new URL(url).pathname,status:res.status,type:res.headers.get('content-type'),width}
  })
  assert(worn&&faces.includes(worn.path),'No face on the Account tile')
  assert.deepEqual([worn.status,worn.type,worn.width>0],[200,'image/webp',true],'Face on the button not shown '+worn.path)
  await page.locator('dialog article.panel .back').click()
  await page.waitForFunction(()=>document.querySelector('dialog article.panel').hidden)
  assert(await page.evaluate(()=>document.activeElement?.dataset?.panel==='entry'),'Back should return to the Account tile')
  // A touch screen's own switch is not offered to the keyboard.
  assert(await option(page,'toggleHaptics').isHidden(),'toggleHaptics shown for the keyboard')
  // The camera assist is, off until it is turned on, and the browser keeps it.
  await pressed(page,'toggleAssist',false)
  await option(page,'toggleAssist').click()
  await pressed(page,'toggleAssist',true)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-assist')),'on')
  await option(page,'toggleAssist').click()
  await pressed(page,'toggleAssist',false)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-assist')),'off')
  // Multiplayer is not among the switches: its tile opens its page. It is
  // on until Single player, and the browser keeps the choice. On, the page
  // asked the site for its crowd a few seconds into play; single player
  // and back, it asks once more, as a new page would.
  assert.equal(await option(page,'toggleMultiplayer').count(),0,'Multiplayer is still a switch on the pause card')
  await page.locator('dialog [data-panel="crowd"]').click()
  await crowdIs(page,true)
  await placed(page,'The Multiplayer page')
  const asks=()=>responses.filter(r=>pathOf(r)==='/crowd').length
  assert(asks()>0,'Multiplayer on did not ask for the crowd')
  await crowdCard(page,'solo').click()
  await crowdIs(page,false)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-multiplayer')),'off')
  const asked=asks()
  await crowdCard(page,'multi').click()
  await crowdIs(page,true)
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-multiplayer')),'on')
  await expect(()=>asks()>asked,'Play multiplayer did not ask for the crowd')
  // Back, to the pause card.
  await crowdCard(page,'back').click()
  await page.waitForFunction(()=>document.querySelector('dialog article.panel').hidden&&document.activeElement?.dataset?.panel==='crowd')
  // Sunset has no key: the menu's switch turns it.
  await pressed(page,'toggleNight',false)
  await option(page,'toggleNight').click()
  await pressed(page,'toggleNight',true)
  if(await page.evaluate(()=>document.fullscreenEnabled)){
    for(const on of [true,false]){
      // Fullscreen has no key of its own: the menu's button turns it on and off.
      await option(page,'fullscreen').click()
      await page.waitForFunction(on=>!!document.fullscreenElement===on,on)
      // The browser can expose fullscreenElement a frame before dispatching
      // fullscreenchange to the menu.
      await page.locator('dialog [data-do="fullscreen"][aria-pressed="'+on+'"]').waitFor()
      await pressed(page,'fullscreen',on)
    }
    log('Fullscreen entered and exited')
  }
  await option(page,'reset').click()
  await page.waitForFunction(()=>qa.skyNight===1&&qa.night===1&&qa.audible())
  // B no longer switches the painted look off: sound and the sunset are
  // the menu's switches. N opens the big map now.
  await press('b')
  // N opens the big map over a still frame, and again goes back to play;
  // from the pause menu it opens too, and Esc goes back to the menu.
  const atlas=page.locator('dialog[open] article.atlas')
  await press('n')
  await atlas.waitFor()
  await press('n')
  await page.waitForFunction(()=>!document.querySelector('dialog[open]'))
  await pause(page)
  await press('n')
  await atlas.waitFor()
  await press('Escape')
  await atlas.waitFor({state:'hidden'})
  assert(await page.locator('dialog[open]').isVisible(),'Esc on the map left the pause menu')
  await press('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog[open]'))
  log('Big map opened and closed from its key, in play and paused')
  // The row's Multiplayer and course open their pages straight from play,
  // each with an X back to the game and no Back (Back is for a page reached
  // from the menu); Escape and the X both resume.
  for(const [pill,shown] of [['.ink-live.on','.crowd-card'],['.ink-city.on .toggle','.map-page']]){
    await page.locator(pill).click()
    const there=page.locator('dialog[open] article.panel '+shown)
    await there.waitFor()
    await stepsBack(page,'Opened from '+pill)
    await placed(page,'The page from '+pill)
    assert(await there.locator('[data-act="close"]').isVisible(),'No X on a page opened from play')
    assert.equal(await there.locator('[data-act="back"]').count(),0,'Back on a page opened from play')
    await press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'))
    await page.locator(pill).click()
    await there.waitFor()
    await there.locator('[data-act="close"]').click()
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'))
  }
  log('Multiplayer and the course open their pages straight from play, with an X alone: X and Escape resume')
  // The sound comes back with the first frames of play, which a slow
  // machine can take a moment over.
  assert.equal(await page.evaluate(()=>qa.skyNight),1)
  await page.waitForFunction(()=>qa.audible())
  await pause(page)
  await option(page,'toggleSound').click()
  await page.waitForFunction(()=>!qa.voices.size&&qa.context.state==='suspended')
  await pressed(page,'toggleSound',false)
  await option(page,'toggleNight').click()
  await option(page,'reset').click()
  await page.waitForFunction(()=>qa.skyNight===0&&qa.night>=0&&qa.night<=.31)
  assert.equal(await page.evaluate(()=>qa.paint),1)
  log('Pause, mute and visual options passed')
  // Each pace starts from a standstill on the summit, and R brings the player
  // back. The summit is only a few metres across, so a run or a sprint
  // carries on off its edge: compare ground covered rather than exact
  // speeds, which test/footing.mjs checks in the capture build.
  // On a miss, what the page held: where the view is, and what had the keys.
  const back=key=>press(key).then(()=>page.waitForFunction(([x,,z])=>
    Math.hypot(qa.eye[0]-x,qa.eye[2]-z)<.1,home)).catch(async error=>{
      console.log('back',key,JSON.stringify(await page.evaluate(home=>({home,eye:qa.eye,time:qa.time,
        open:!!document.querySelector('dialog[open]'),active:document.activeElement?.outerHTML.slice(0,200)}),home)))
      throw error
    })
  async function pace(...keys){
    const wait=async(since,seconds)=>page.waitForFunction(([t,d])=>qa.time>=t+d,[since,seconds])
    const since=await page.evaluate(()=>qa.time)
    for(const key of keys)await keyboard.down(key)
    await wait(since,.20)
    const [x,z,t]=await page.evaluate(()=>[qa.eye[0],qa.eye[2],qa.time])
    await wait(t,.22)
    const speed=await page.evaluate(([x,z,t])=>Math.hypot(qa.eye[0]-x,qa.eye[2]-z)/(qa.time-t),[x,z,t])
    for(const key of keys.reverse())await keyboard.up(key)
    await back('r')
    return speed
  }
  const walking=await pace('c','w')
  const normal=await pace('w')
  const sprint=await pace('Shift','w')
  log('Walk, default, sprint in m/s',...[walking,normal,sprint].map(n=>n.toFixed(2)))
  assert(walking>2.3&&walking<2.8,'C + W should walk')
  assert(normal>2.5*walking&&normal<11,'W should move at normal speed')
  assert(sprint>1.6*normal,'Shift + W should sprint')
  await press('Space')
  await diveAfterJump(page,home[1],()=>keyboard.down('q'),()=>keyboard.up('q'))
  // V is the same as R.
  await back('v')
  await mouse.move(280,210)
  await mouse.down({button:'right'})
  await mouse.move(480,220)
  await mouse.up({button:'right'})
  await page.waitForFunction(x=>Math.abs(qa.eye[0]-x)>1.5,home[0])
  const focus=await page.evaluate(()=>qa.focus)
  await mouse.wheel(0,-250)
  await page.waitForFunction(f=>qa.focus<f-.65,focus)
  log('Jump, dive, right-drag orbit and wheel zoom passed')
  await back('r')
  // A restart sets the view down where it starts, and it then eases for
  // most of a second to where it rests, some centimetres away. Measure the
  // capture from the view at rest, just before the click: the click and
  // the capture must not move it.
  await still(page)
  const before=await eye(page)
  await mouse.click(480,220)
  await page.waitForFunction(()=>document.pointerLockElement===document.getElementById('scene'))
  await page.waitForFunction(t=>qa.time>t+.25,await page.evaluate(()=>qa.time))
  const captured=await eye(page)
  const displacement=Math.hypot(...captured.map((v,i)=>v-before[i]))
  assert(displacement<.05,'Camera jumped '+displacement.toFixed(2)+' m on pointer capture')
  await mouse.move(235,220)
  await pause(page)
  await page.waitForFunction(()=>!document.pointerLockElement)
  await option(page,'resume').click()
  await page.waitForFunction(()=>document.pointerLockElement===document.getElementById('scene'))
  await press('p')
  await page.waitForFunction(()=>!document.pointerLockElement&&document.querySelector('dialog').open)
  log('Click to capture, Escape, resume and release passed')
}

async function mobile(page){
  const driver=await page.context().newCDPSession(page)
  const send=(type,...touchPoints)=>driver.send('Input.dispatchTouchEvent',{type,touchPoints})
  const pad=async(selector,id)=>{
    const rect=await page.locator(selector).boundingBox()
    const {width,height}=page.viewportSize()
    assert(rect&&rect.width>=40&&rect.height>=40&&rect.x>=0&&rect.y>=0&&
      rect.x+rect.width<=width&&rect.y+rect.height<=height,'Clipped '+selector)
    return {x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2),id}
  }
  const buttons=()=>Promise.all(['.stick','[data-hold="grip"]','[data-hold="jump"]',
    '[data-hold="dive"]','.pause'].map((selector,i)=>pad(selector,i+1)))
  const [stick,grip,jump,dive]=await buttons()
  const active=await eye(page)
  const forward={...stick,y:stick.y-60}
  await send('touchStart',stick)
  await send('touchMove',forward)
  await page.locator('.stick.moving.run').waitFor()
  await page.waitForFunction(([x,,z])=>Math.hypot(qa.eye[0]-x,qa.eye[2]-z)>.45,active)
  await send('touchStart',forward,grip)
  await send('touchMove',forward,{...grip,x:grip.x-29})
  await page.locator('[data-hold="grip"].down').waitFor()
  await page.waitForFunction(([x,y,z])=>Math.abs(qa.eye[1]-y)>2&&Math.hypot(qa.eye[0]-x,qa.eye[2]-z)>4,active)
  await send('touchEnd')
  assert.equal(await page.locator('.pad .down,.stick.moving').count(),0)
  // The first touches started sound and music.
  await page.waitForFunction(()=>qa.audible())
  await page.locator('.pause').tap()
  await page.locator('dialog[open] .settings').waitFor()
  // On a touch screen too the HUD steps back, and the card stands in the
  // middle of the screen.
  await stepsBack(page,'Paused on a touch screen')
  await placed(page,'The pause card on a touch screen')
  // The camera assist shows on every device, and vibration on a touch
  // screen where the device has it.
  assert(await option(page,'toggleAssist').isVisible())
  assert.equal(await option(page,'toggleHaptics').isVisible(),await page.evaluate(()=>typeof navigator.vibrate==='function'))
  // A phone's screen needs no Fullscreen switch.
  assert(await option(page,'fullscreen').isHidden(),'Fullscreen shown on a touch screen')
  await option(page,'reset').tap()
  await page.waitForFunction(([x,,z])=>Math.hypot(qa.eye[0]-x,qa.eye[2]-z)<.1,active)
  await send('touchStart',jump)
  await send('touchEnd')
  await diveAfterJump(page,active[1],async()=>{
    await send('touchStart',dive)
    await page.locator('[data-hold="dive"].down').waitFor()
  },()=>send('touchEnd'))
  log('Two-thumb run and swing, jump, dive, pause and reset passed')
  await moves(page,send,active,jump,grip)
  log('Touch zip and corner flick passed in portrait')
  const a={x:245,y:303,id:1},b={x:173,y:300,id:2}
  await send('touchStart',a)
  const turn={...a,x:324}
  await send('touchMove',turn)
  await page.waitForFunction(x=>Math.abs(qa.eye[0]-x)>1.6,active[0])
  const f=await page.evaluate(()=>qa.focus)
  await send('touchStart',turn,b)
  await send('touchMove',turn,{...b,x:54})
  await page.waitForFunction(f=>qa.focus<f-.7,f)
  await send('touchEnd')
  // On its side every button is still whole on the screen and a full
  // thumb wide; the moves are the same as upright.
  await page.setViewportSize({width:844,height:390})
  await screen(page,'landscape')
  await buttons()
  // Pause is the one button in the corner: Restart in Pause's menu puts the player on the tower.
  assert.equal(await page.locator('.play>button').count(),0)
  assert.equal(await page.locator('.corner>button:not(.ink-live)').count(),1,'Pause should be the only button of the corner\'s own over the play')
  await page.locator('.pause').tap()
  await placed(page,'The pause card on its side')
  // The course opens Map straight from play, in the middle, with an X back to the game.
  await option(page,'resume').tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await page.locator('.ink-city.on .toggle').tap()
  await page.locator('dialog[open] .map-page').waitFor()
  await placed(page,'The Map page on its side')
  await page.locator('dialog[open] .map-page [data-act="close"]').tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await page.locator('.pause').tap()
  await option(page,'reset').tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open&&qa.eye[1]>459)
  assert(await page.locator('.ink-route .watch').isHidden(),'Clock shown before the start ring')
  log('Touch orbit, pinch, rotation and race controls passed')
}

// A first visit opens Manhattan on its summit and keeps it as the browser's
// city (test/cities.test.mjs checks that a kept city opens again). Runs
// before the Sunset City visits, whose release check counts what it
// fetched. A phone opens it too:
// its card takes the island its own way, a batch at a time, and must report
// no error from it (screen), on arrival and after a while of play.
async function manhattan(touch=false){
  const page=await browser.newPage({
    viewport:touch?{width:390,height:844}:{width:720,height:450},
    hasTouch:touch,isMobile:touch,serviceWorkers:'block'
  })
  page.setDefaultTimeout(120000)
  const errors=[]
  const fail=problem=>{errors.push(problem);console.error(problem)}
  page.on('pageerror',e=>fail(e.stack||e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/WebGL: (?:INVALID|CONTEXT_LOST)|Could not load sound/i.test(m.text()))fail(m.text())
  })
  // The test's own goto and close: what they abort is let pass.
  const nav=leaving(page,fail)
  page.on('response',r=>{if(r.status()>=400)fail(r.status()+' '+pathOf(r));else fetched.add(pathOf(r))})
  const requested=[]
  page.on('request',r=>requested.push(pathOf(r)))
  page.on('crash',()=>fail('Browser tab crashed'))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===root.origin||edge&&isBeacon(url))return route.continue()
    if(radio.has(url.origin))return tuneIn(route)
    fail('Unexpected external request to '+url.origin)
    return route.abort()
  })
  await page.addInitScript(observe)
  // The keyboard's visit has Multiplayer turned off in this browser. The
  // touch visit's tab had a page lose its graphics while in the room
  // (crowd/index.js): it does not join again by itself.
  if(touch)await page.addInitScript(()=>sessionStorage.setItem('swing-crowd','in'))
  else await page.addInitScript(()=>localStorage.setItem('swing-multiplayer','off'))
  try{
    assert((await nav.goto(root.href)).ok())
    await page.waitForFunction(()=>document.querySelector('#dawn.ready,#dawn.error'))
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('#dawn-message').textContent(),'')
    await page.locator('#dawn').waitFor({state:'hidden'})
    const summit=await eye(page)
    assert(summit[1]>island.y-1&&Math.hypot(summit[0]-island.x,summit[2]-island.z)<9,
      'Expected the first view on Manhattan\'s summit, got '+summit)
    assert.equal(await page.evaluate(()=>localStorage.getItem('swing-map')),'manhattan')
    if(touch){
      await screen(page,'manhattan-touch')
      await page.waitForTimeout(5000)
      await screen(page)
      assert.deepEqual(crowdAsked(requested),[],'A tab that lost its graphics in the room joined again')
      // It is still in multiplayer, and the count of players opens its
      // panel over the game: Single player then Play multiplayer joins,
      // the page asking the site for its crowd, and the X goes back to play.
      await page.locator('.ink-live.on').tap()
      await crowdIs(page,true)
      assert.equal(await crowdCard(page,'close').getAttribute('aria-label'),'Close, back to the game')
      await crowdCard(page,'solo').tap()
      await crowdIs(page,false)
      assert.equal(await page.evaluate(()=>localStorage.getItem('swing-multiplayer')),'off')
      await crowdCard(page,'multi').tap()
      await crowdIs(page,true)
      await expect(()=>requested.includes('/crowd'),'Play multiplayer did not ask for the crowd')
      assert.equal(await page.evaluate(()=>localStorage.getItem('swing-multiplayer')),'on')
      await crowdCard(page,'close').tap()
      await page.waitForFunction(()=>!document.querySelector('dialog').open)
      assert.deepEqual(errors,[])
      log('Manhattan touch visit passed')
      return
    }
    await screen(page,'manhattan')
    // With Multiplayer off, nothing of the crowd is loaded or asked, well
    // past when it would have begun.
    await page.waitForTimeout(4500)
    assert.deepEqual(crowdAsked(requested),[],'Multiplayer off, yet the crowd was asked for')
    // The count of players, with no number here, reads Multiplayer and
    // opens its panel over the game, which says this is single player.
    const live=page.locator('.ink-live.on:not(.counted)')
    await live.waitFor()
    assert.equal(await live.locator('.name').textContent(),'Multiplayer')
    assert.equal(await live.getAttribute('aria-label'),'Open multiplayer')
    await live.click()
    await crowdIs(page,false)
    assert.match(await page.locator('dialog[open] .crowd-card').textContent(),/playing single player/)
    await page.keyboard.press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog').open)
    assert.deepEqual(crowdAsked(requested),[],'Single player, yet the crowd was asked for')
    assert.deepEqual(errors,[])
    log('Manhattan first visit passed')
  }finally{
    await nav.close()
  }
}

// In the United Kingdom and the European Union the radio is not offered:
// its pill is the Soundtrack's, the game's own score, the tuner holds it
// alone, M turns it off and on, and no station is asked for.
async function europe(){
  const page=await browser.newPage({viewport:{width:720,height:450},serviceWorkers:'block'})
  page.setDefaultTimeout(120000)
  const errors=[],asked=[]
  page.on('pageerror',e=>errors.push(e.stack||e.message))
  page.on('response',r=>asked.push(pathOf(r)))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===root.origin||edge&&isBeacon(url))return route.continue()
    errors.push('Unexpected external request to '+url.origin)
    return route.abort()
  })
  try{
    await page.addInitScript(()=>{if(!localStorage.getItem('swing-map'))localStorage.setItem('swing-map','sunset')})
    await page.addInitScript(observe)
    await page.goto(new URL('/?country=GB',root).href)
    await page.locator('#dawn').waitFor({state:'hidden'})
    const press=k=>page.keyboard.press(k)
    await press('h')
    await press('h')
    await page.waitForFunction(()=>document.querySelector('.ink-radio')?.dataset.source==='score'&&
      document.querySelector('.ink-radio').dataset.status==='live')
    assert.match(await page.locator('.ink-radio .radio-now').getAttribute('aria-label'),/Soundtrack: Live/)
    await page.waitForFunction(()=>qa.buffers.has(2)&&qa.audible())
    assert.equal(asked.filter(p=>/\/rooftops-\d+[^/]*\.mp3$/.test(p)).length,16)
    await press('m')
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='off')
    assert.match(await page.locator('.ink-radio .radio-now').getAttribute('aria-label'),/^Music: off, open the tuner$/)
    assert.equal(await page.locator('.ink-radio .radio-switch').getAttribute('aria-label'),'Music: Off')
    await press('m')
    await page.waitForFunction(()=>document.querySelector('.ink-radio').dataset.status==='live')
    await press('u')
    await page.waitForFunction(()=>document.querySelector('dialog[open] .ink-radio .radio-tuner:not([hidden])'))
    assert(await page.locator('.radio-band').isHidden(),'A dial where the radio is not offered')
    assert(await page.locator('.radio-presets').isHidden(),'Stations where the radio is not offered')
    await press('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'))
    assert.deepEqual(errors,[])
    log('In the UK and EU the pill is the Soundtrack\'s, the score plays, M turns it off and on, and no station is asked for')
  }finally{
    await page.close()
  }
}

let server
try{
  if(local){
    const {serve}=await import('../scripts/serve.mjs')
    server=await serve(target,0)
    root.port=server.address().port
  }
  // Each half visits both cities, so that its release check sees every script.
  const keyboard=!touch,phone=!keys&&!minimal
  if(phone)await checkShare()
  if(keyboard)await manhattan()
  if(phone)await manhattan(true)
  if(keyboard)await visit(false)
  if(keyboard&&!edge)await europe()
  if(phone)await visit(true)
}finally{
  server?.close()
  await browser.close()
}
